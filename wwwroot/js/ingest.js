// Folio import pipeline.
//
// Turns files, image links and pasted text into "items" that canvas.js hands to C#.
// Everything heavy happens here, in the browser: reading sizes, making a small thumbnail so boards
// load fast, grabbing a poster frame from videos, and downscaling huge images.
//
// The original blobs stay in `media` so a later phase can upload them to storage.

export const LIMITS = {
  imageBytes: 15 * 1024 * 1024,
  videoBytes: 50 * 1024 * 1024,
  maxEdge: 4096, // images larger than this are downscaled before use
  thumbEdge: 512, // longest edge of a thumbnail or video poster
};

/** mediaId -> { full: Blob, thumb: Blob }. Read by the uploader in phase 4. */
const media = new Map();
export const getMedia = (id) => media.get(id);
export const registerMedia = (id, full, thumb) => media.set(id, { full, thumb });

const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

const mb = (bytes) => Math.round(bytes / (1024 * 1024));

function drawToBlob(source, width, height, type, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Resolves on the first of `ok` or `fail`, or rejects after `ms`. */
function once(target, ok, fail, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(`timed out waiting for ${ok}`)), ms);
    function done(err) {
      clearTimeout(timer);
      target.removeEventListener(ok, onOk);
      target.removeEventListener(fail, onFail);
      if (err) reject(err);
      else resolve();
    }
    const onOk = () => done();
    const onFail = () => done(new Error(fail));
    target.addEventListener(ok, onOk);
    target.addEventListener(fail, onFail);
  });
}

// ---- images ----------------------------------------------------------------------------

async function readImage(file, limits) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }

  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (!w || !h) {
    w = 512; // an SVG with no intrinsic size
    h = 384;
  }

  // Animated and vector images are used as they are. Everything else may be resized.
  const resizable = file.type !== 'image/gif' && file.type !== 'image/svg+xml';

  let fullBlob = file;
  let fullUrl = url;
  if (resizable && Math.max(w, h) > limits.maxEdge) {
    const s = limits.maxEdge / Math.max(w, h);
    const nw = Math.round(w * s);
    const nh = Math.round(h * s);
    const blob = await drawToBlob(img, nw, nh, 'image/webp', 0.92);
    if (blob) {
      URL.revokeObjectURL(url);
      fullBlob = blob;
      fullUrl = URL.createObjectURL(blob);
      w = nw;
      h = nh;
    }
  }

  let thumbBlob = fullBlob;
  let thumbUrl = fullUrl;
  if (resizable && Math.max(w, h) > limits.thumbEdge) {
    const s = limits.thumbEdge / Math.max(w, h);
    const blob = await drawToBlob(img, Math.round(w * s), Math.round(h * s), 'image/webp', 0.82);
    if (blob) {
      thumbBlob = blob;
      thumbUrl = URL.createObjectURL(blob);
    }
  }

  const mediaId = uid();
  media.set(mediaId, { full: fullBlob, thumb: thumbBlob });
  return {
    kind: 'image',
    mediaId,
    name: file.name || 'image',
    mime: fullBlob.type || file.type,
    bytes: fullBlob.size,
    width: w,
    height: h,
    duration: 0,
    fullUrl,
    thumbUrl,
    linked: false,
    text: null,
  };
}

// ---- video -----------------------------------------------------------------------------

async function readVideo(file, limits) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await once(video, 'loadeddata', 'error', 10000);
    const w = video.videoWidth;
    const h = video.videoHeight;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (!w || !h) throw new Error('no video track');

    // A frame a little way in is usually better than the black first frame.
    const t = duration > 0 ? Math.min(1, duration * 0.1) : 0;
    if (t > 0) {
      video.currentTime = t;
      await once(video, 'seeked', 'error', 5000);
    }

    const s = Math.min(1, limits.thumbEdge / Math.max(w, h));
    const poster = await drawToBlob(video, Math.round(w * s), Math.round(h * s), 'image/webp', 0.82);
    const posterUrl = poster ? URL.createObjectURL(poster) : '';

    const mediaId = uid();
    media.set(mediaId, { full: file, thumb: poster });
    return {
      kind: 'video',
      mediaId,
      name: file.name || 'video',
      mime: file.type,
      bytes: file.size,
      width: w,
      height: h,
      duration,
      fullUrl: url,
      thumbUrl: posterUrl,
      linked: false,
      text: null,
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

// ---- public: files ---------------------------------------------------------------------

export async function filesToItems(files, limits = LIMITS) {
  const items = [];
  const notices = [];

  for (const file of files) {
    const name = file.name || 'That file';
    try {
      if (file.type.startsWith('image/')) {
        if (file.size > limits.imageBytes) {
          notices.push(`${name} is over ${mb(limits.imageBytes)} MB, so it was skipped`);
          continue;
        }
        items.push(await readImage(file, limits));
      } else if (file.type.startsWith('video/')) {
        if (file.size > limits.videoBytes) {
          notices.push(`${name} is over ${mb(limits.videoBytes)} MB, so it was skipped`);
          continue;
        }
        items.push(await readVideo(file, limits));
      } else {
        notices.push(`${name} is not an image or a video, so it was skipped`);
      }
    } catch (err) {
      console.error('Folio: import failed', err);
      notices.push(`${name} could not be read by this browser`);
    }
  }

  return { items, notices };
}

// ---- public: text and links ------------------------------------------------------------

const URL_RE = /^(https?:\/\/[^\s]+|data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=]+)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i;

function looksLikeImage(url) {
  return url.startsWith('data:image/') || IMAGE_EXT_RE.test(url);
}

function fileNameFromUrl(url) {
  try {
    const name = new URL(url).pathname.split('/').pop();
    return name || 'image';
  } catch {
    return 'image';
  }
}

async function linkToItems(url, limits) {
  // Best case: the site allows us to read the picture, so we can keep our own copy.
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith('image/')) {
        const file = new File([blob], fileNameFromUrl(url), { type: blob.type });
        return await filesToItems([file], limits);
      }
    }
  } catch {
    /* blocked by the other site; fall through to a plain link */
  }

  // Otherwise show it straight from the other site. It can disappear if that site removes it.
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const item = {
      kind: 'image',
      mediaId: uid(),
      name: fileNameFromUrl(url),
      mime: '',
      bytes: 0,
      width: img.naturalWidth || 512,
      height: img.naturalHeight || 384,
      duration: 0,
      fullUrl: url,
      thumbUrl: url,
      linked: true,
      text: null,
    };
    return {
      items: [item],
      notices: ['That picture is linked from its original site and may stop loading if they remove it'],
    };
  } catch {
    return {
      items: [{ kind: 'text', text: url }],
      notices: ['That image link could not be loaded, so it was added as text'],
    };
  }
}

export async function textToItems(text, limits = LIMITS) {
  const t = (text || '').trim();
  if (!t) return { items: [], notices: [] };

  if (URL_RE.test(t) && looksLikeImage(t)) return linkToItems(t, limits);

  return { items: [{ kind: 'text', text: t.slice(0, 10000) }], notices: [] };
}

// ---- upload to Supabase Storage ---------------------------------------------------------

const EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
  'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
};

async function putObject(cfg, path, blob) {
  const res = await fetch(`${cfg.url}/storage/v1/object/media/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST',
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.token}`,
      'x-upsert': 'true',
      'Content-Type': blob.type || 'application/octet-stream',
    },
    body: blob,
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json()).message || '';
    } catch {
      /* not json */
    }
    throw new Error(detail || `Upload failed (${res.status})`);
  }
}

/**
 * Uploads a picture or video (and its thumbnail) to the private "media" bucket, under the person's
 * own folder. Returns the storage paths, or null for a link with nothing to upload.
 */
export async function uploadMedia(mediaId, cfg) {
  const m = media.get(mediaId);
  if (!m || !m.full) return null;

  const base = `${cfg.ownerId}/${mediaId}`;
  const path = `${base}/full.${EXT[m.full.type] || 'bin'}`;
  await putObject(cfg, path, m.full);

  let thumbPath = null;
  if (m.thumb && m.thumb !== m.full) {
    thumbPath = `${base}/thumb.${EXT[m.thumb.type] || 'webp'}`;
    await putObject(cfg, thumbPath, m.thumb);
  }
  return { path, thumbPath };
}
