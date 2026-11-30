// Guest storage: boards kept in this browser's IndexedDB so a guest's work is still there next visit,
// without touching the database. Unlike localStorage it can hold the pictures and videos themselves.
//
// Everything crosses to C# as JSON strings, so both sides serialise the same way.

import { getMedia, registerMedia } from './ingest.js';

const DB_NAME = 'folio-guest';
const VERSION = 1;
let opening = null;

function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not available'));
        return;
      }
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('folders', { keyPath: 'id' });
        db.createObjectStore('boards', { keyPath: 'id' });
        db.createObjectStore('blocks', { keyPath: 'id' }).createIndex('boardId', 'boardId');
        db.createObjectStore('media', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
    opening.catch(() => {
      opening = null; // allow a retry next time
    });
  }
  return opening;
}

const wrap = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export async function isAvailable() {
  try {
    await open();
    return true;
  } catch {
    return false;
  }
}

export async function getAll(store) {
  const db = await open();
  return JSON.stringify(await wrap(db.transaction(store).objectStore(store).getAll()));
}

export async function getBlocks(boardId) {
  const db = await open();
  const index = db.transaction('blocks').objectStore('blocks').index('boardId');
  return JSON.stringify(await wrap(index.getAll(boardId)));
}

export async function put(store, json) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(JSON.parse(json));
  await done(tx);
}

export async function putMany(store, json) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const item of JSON.parse(json)) os.put(item);
  await done(tx);
}

export async function removeMany(store, idsJson) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const id of JSON.parse(idsJson)) os.delete(id);
  await done(tx);
}

export async function removeBlocksOfBoard(boardId) {
  const db = await open();
  const tx = db.transaction('blocks', 'readwrite');
  const os = tx.objectStore('blocks');
  const keys = await wrap(os.index('boardId').getAllKeys(boardId));
  for (const key of keys) os.delete(key);
  await done(tx);
}

export async function clearAll() {
  const db = await open();
  const names = ['folders', 'boards', 'blocks', 'media'];
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await done(tx);
}

// ---- media: the original and thumbnail blobs, kept so pictures survive a refresh ----------

export async function putMedia(mediaId) {
  const m = getMedia(mediaId);
  if (!m || !m.full) return false;
  const db = await open();
  const tx = db.transaction('media', 'readwrite');
  tx.objectStore('media').put({ id: mediaId, full: m.full, thumb: m.thumb && m.thumb !== m.full ? m.thumb : null });
  await done(tx);
  return true;
}

/** Fresh blob: URLs for stored media. Old URLs from a previous visit are dead, so blocks get these. */
export async function mediaUrls(idsJson) {
  const db = await open();
  const out = {};
  for (const id of JSON.parse(idsJson)) {
    const rec = await wrap(db.transaction('media').objectStore('media').get(id));
    if (!rec) continue;
    const full = URL.createObjectURL(rec.full);
    out[id] = { full, thumb: rec.thumb ? URL.createObjectURL(rec.thumb) : full };
  }
  return JSON.stringify(out);
}

/** Puts stored media back into the import registry so it can be uploaded to an account. */
export async function loadMedia(mediaId) {
  const db = await open();
  const rec = await wrap(db.transaction('media').objectStore('media').get(mediaId));
  if (!rec) return false;
  registerMedia(mediaId, rec.full, rec.thumb || rec.full);
  return true;
}
