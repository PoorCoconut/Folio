// Folio canvas controller.
//
// JS owns the pointer (pan, zoom, drag, resize, marquee, keyboard); C# owns the data.
// While a gesture runs we move DOM elements directly so it stays smooth, then report the result
// to C# once, on release. C# updates its model and re-renders to the same values.
//
// Coordinates: "world" units are what blocks are stored in. The world element is transformed by
// translate(x, y) scale(z), so screen = view + world * z.

import { filesToItems, textToItems, LIMITS } from './ingest.js';
import { createControls } from './controls.js';

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 16;
const DRAG_THRESHOLD = 3; // screen px before a press becomes a drag or marquee
const MIN_BLOCK = 16; // smallest block edge when resizing, in world units
const MAX_BOXES = 100; // above this many selected blocks, draw only the group outline

// Nudge actions: direction, and whether the step is one grid cell instead of 1 px.
const NUDGES = {
  'block.nudgeLeft': { dx: -1, dy: 0, grid: false },
  'block.nudgeRight': { dx: 1, dy: 0, grid: false },
  'block.nudgeUp': { dx: 0, dy: -1, grid: false },
  'block.nudgeDown': { dx: 0, dy: 1, grid: false },
  'block.nudgeGridLeft': { dx: -1, dy: 0, grid: true },
  'block.nudgeGridRight': { dx: 1, dy: 0, grid: true },
  'block.nudgeGridUp': { dx: 0, dy: -1, grid: true },
  'block.nudgeGridDown': { dx: 0, dy: 1, grid: true },
};

const px = (v) => `${v}px`;
const r2 = (v) => Math.round(v * 100) / 100;
const clampZoom = (z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

function div(className, css) {
  const d = document.createElement('div');
  d.className = className;
  if (css) Object.assign(d.style, css);
  return d;
}

function label(text) {
  const s = document.createElement('span');
  s.textContent = String(text);
  return s;
}

export function create(vp, world, overlay, dotNet, opts) {
  const st = {
    x: Number.isFinite(opts.x) ? opts.x : 0,
    y: Number.isFinite(opts.y) ? opts.y : 0,
    z: clampZoom(Number.isFinite(opts.zoom) && opts.zoom > 0 ? opts.zoom : 1),
    gridSize: Math.max(1, opts.gridSize || 24),
    snap: opts.snap !== false,
    selection: new Set(),
    mode: null,
    held: new Set(), // hold-type key actions currently down (e.g. 'view.panHold' = Space)
    cropId: null, // block currently in crop mode
    edit: null, // text edit in progress
  };

  // Which input means which action lives in controls.js. This file only does the actions.
  const ctl = createControls();
  ctl.setTrackpad(!!opts.trackpad);
  ctl.setOverrides(opts.controls);
  const isHeld = (id) => st.held.has(id);

  const selLayer = div('sel-layer');
  const marquee = div('marquee');
  overlay.replaceChildren(selLayer, marquee);

  const scaleEl = document.getElementById('tb-scale');
  const cursorEl = document.getElementById('tb-cursor');

  let viewTimer = 0;
  let liveFrame = 0;
  let livePending = null;
  let liveActive = false;
  let lodTimer = 0;
  let cursorFrame = 0;
  let lastPointer = null;
  let dragDepth = 0;

  // ---- plumbing -------------------------------------------------------------------------

  function call(method, ...args) {
    dotNet.invokeMethodAsync(method, ...args).catch((err) => console.error(`Folio: ${method} failed`, err));
  }

  /** Streams the current numbers of the block being moved, resized or rotated to the inspector. */
  function liveReport(info) {
    liveActive = true;
    livePending = info;
    if (liveFrame) return;
    liveFrame = requestAnimationFrame(() => {
      liveFrame = 0;
      if (livePending) call('OnLive', [livePending]);
      livePending = null;
    });
  }

  function liveEnd() {
    if (!liveActive) return;
    liveActive = false;
    livePending = null;
    if (liveFrame) cancelAnimationFrame(liveFrame);
    liveFrame = 0;
    call('OnLiveEnd');
  }

  function notifySelection() {
    call('OnSelectionChanged', Array.from(st.selection));
  }

  const blockEl = (id) => world.querySelector(`[data-id="${id}"]`);

  function readRect(el) {
    return {
      x: parseFloat(el.style.left) || 0,
      y: parseFloat(el.style.top) || 0,
      w: parseFloat(el.style.width) || 0,
      h: parseFloat(el.style.height) || 0,
      r: parseFloat(el.dataset.rot) || 0,
    };
  }

  /** Axis-aligned box around a block, allowing for its rotation. */
  function aabb(it) {
    if (!it.r) return { x: it.x, y: it.y, w: it.w, h: it.h };
    const t = (it.r * Math.PI) / 180;
    const c = Math.abs(Math.cos(t));
    const s = Math.abs(Math.sin(t));
    const w = it.w * c + it.h * s;
    const h = it.w * s + it.h * c;
    const cx = it.x + it.w / 2;
    const cy = it.y + it.h / 2;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }

  function writeRect(el, r) {
    el.style.left = px(r.x);
    el.style.top = px(r.y);
    el.style.width = px(r.w);
    el.style.height = px(r.h);
  }

  /** Selected blocks that still exist in the DOM. Quietly forgets ones C# has removed. */
  function selectedItems() {
    const items = [];
    let pruned = false;
    for (const id of st.selection) {
      const el = blockEl(id);
      if (!el) {
        st.selection.delete(id);
        pruned = true;
        continue;
      }
      items.push({ id, el, kind: el.dataset.kind, locked: el.dataset.locked === 'true', ...readRect(el) });
    }
    if (pruned) notifySelection();
    return items;
  }

  const toScreen = (r) => ({ x: st.x + r.x * st.z, y: st.y + r.y * st.z, w: r.w * st.z, h: r.h * st.z });
  const place = (s) => ({ left: px(s.x), top: px(s.y), width: px(s.w), height: px(s.h) });

  function toWorld(clientX, clientY) {
    const b = vp.getBoundingClientRect();
    return { x: (clientX - b.left - st.x) / st.z, y: (clientY - b.top - st.y) / st.z };
  }

  const snapV = (v) => Math.round(v / st.gridSize) * st.gridSize;
  // The 'snap.toggle' modifier (Alt by default) flips snapping for the gesture in progress.
  const snapOn = (e) => st.snap !== ctl.modifier('snap.toggle', e);

  // ---- view -----------------------------------------------------------------------------

  function applyView(report = true) {
    world.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.z})`;

    // Keep grid marks from turning into a grey haze when zoomed far out: double the spacing
    // until it is at least 12 screen pixels.
    const base = st.gridSize * st.z;
    let cell = base;
    if (cell < 12) cell = base * Math.pow(2, Math.ceil(Math.log2(12 / base)));
    vp.style.setProperty('--gs', px(cell));
    vp.style.setProperty('--gx', px(st.x));
    vp.style.setProperty('--gy', px(st.y));

    if (scaleEl) scaleEl.textContent = `${Math.round(st.z * 100)}%`;
    if (st.edit) endTextEdit(true);
    syncOverlay();
    scheduleLod();

    if (report) {
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => call('OnViewChanged', st.x, st.y, st.z), 250);
    }
  }

  function zoomAt(sx, sy, factor) {
    const nz = clampZoom(st.z * factor);
    if (nz === st.z) return;
    const wx = (sx - st.x) / st.z;
    const wy = (sy - st.y) / st.z;
    st.z = nz;
    st.x = sx - wx * nz;
    st.y = sy - wy * nz;
    applyView();
  }

  function panBy(dx, dy) {
    st.x += dx;
    st.y += dy;
    applyView();
  }

  function setView(v) {
    st.x = v.x;
    st.y = v.y;
    st.z = clampZoom(v.zoom);
    applyView();
  }

  function fit() {
    let items = selectedItems();
    if (!items.length) {
      items = Array.from(world.querySelectorAll('.block')).map((el) => ({ el, ...readRect(el) }));
    }
    if (!items.length) {
      setView({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const b = bounds(items);
    const pad = 80;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    const z = clampZoom(Math.min((vw - pad * 2) / Math.max(b.w, 1), (vh - pad * 2) / Math.max(b.h, 1), 2));
    st.z = z;
    st.x = (vw - b.w * z) / 2 - b.x * z;
    st.y = (vh - b.h * z) / 2 - b.y * z;
    applyView();
  }

  function bounds(items) {
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (const item of items) {
      const it = aabb(item);
      x1 = Math.min(x1, it.x);
      y1 = Math.min(y1, it.y);
      x2 = Math.max(x2, it.x + it.w);
      y2 = Math.max(y2, it.y + it.h);
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  // ---- text measuring -----------------------------------------------------------------
  // A hidden element with the same font tells us how big a piece of text really is, so text
  // blocks can hug their text. Layout sizes ignore the board's zoom, so they are world units.

  let measurer = null;

  function getMeasurer() {
    if (!measurer) {
      measurer = document.createElement('div');
      measurer.className = 'text-measure';
      overlay.appendChild(measurer); // JS-owned, so Blazor never sees it
    }
    return measurer;
  }

  /**
   * natural: width of the text on one line per paragraph.
   * longest: width of its longest unbreakable word, the narrowest the box may ever be.
   * heightAt(w): height the text needs when laid out w wide.
   */
  function textMetrics(textEl, auto, text) {
    const cs = getComputedStyle(textEl);
    const m = getMeasurer();
    Object.assign(m.style, {
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontFamily: cs.fontFamily,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
    });
    const value = text === undefined ? textEl.textContent : text;
    m.textContent = value.length ? value : ' ';

    m.style.whiteSpace = 'pre';
    m.style.overflowWrap = 'normal';
    m.style.width = 'max-content';
    const natural = Math.ceil(m.offsetWidth) + 2;

    m.style.whiteSpace = 'normal';
    m.style.width = 'min-content';
    const longest = Math.ceil(m.offsetWidth) + 2;

    return {
      natural,
      longest,
      heightAt(w) {
        m.style.whiteSpace = auto ? 'pre' : 'pre-wrap';
        m.style.overflowWrap = auto ? 'normal' : 'anywhere';
        m.style.width = auto ? 'max-content' : `${w}px`;
        return Math.ceil(m.scrollHeight);
      },
    };
  }

  /** Text blocks always hug their text. Report any whose size is off so C# can correct it. */
  function fitTextBlocks() {
    if (st.mode) return;
    const fixes = [];
    for (const el of world.querySelectorAll('.block[data-kind="text"]')) {
      if (el.dataset.editing) continue;
      const textEl = el.querySelector('.text-content');
      if (!textEl) continue;

      const r = readRect(el);
      const auto = el.dataset.autow === 'true';
      const fixedH = el.dataset.fixedh === 'true';
      const stamp = `${textEl.textContent}|${textEl.getAttribute('style')}|${auto}|${fixedH}`;
      if (el._fit === `${stamp}|${r.w}|${r.h}`) continue; // nothing changed since we last checked

      const m = textMetrics(textEl, auto);
      const w = auto ? m.natural : Math.max(r.w, m.longest);
      const need = m.heightAt(w);
      const h = fixedH ? Math.max(r.h, need) : need;
      el._fit = `${stamp}|${w}|${h}`;
      if (Math.abs(w - r.w) > 1 || Math.abs(h - r.h) > 1) fixes.push({ id: el.dataset.id, w, h });
    }
    if (fixes.length) call('OnTextFit', fixes);
  }

  // ---- selection overlay (screen space, rebuilt whenever anything moves) ------------------

  function syncOverlay() {
    selLayer.replaceChildren();
    if (!st.selection.size || st.edit) return; // the text editor has its own outline
    const items = selectedItems();
    if (!items.length) return;

    const b = bounds(items);
    const bb = toScreen(b);
    const one = items.length === 1 ? items[0] : null;
    const rot = one ? one.r : 0;
    const cropping = !!one && st.cropId === one.id;
    const dragging = st.mode && (st.mode.type === 'drag' || st.mode.type === 'rotate');

    if (one && rot) {
      const s = toScreen(one);
      const cls = 'sel-box' + (one.locked ? ' is-locked' : '') + (cropping ? ' is-crop' : '');
      selLayer.appendChild(div(cls, { ...place(s), transform: `rotate(${rot}deg)` }));
    } else if (items.length > 1) {
      if (items.length <= MAX_BOXES) {
        for (const it of items) {
          const s = toScreen(it);
          const css = it.r ? { ...place(s), transform: `rotate(${it.r}deg)` } : place(s);
          selLayer.appendChild(div('sel-box' + (it.locked ? ' is-locked' : ''), css));
        }
      }
      selLayer.appendChild(div('sel-bbox', place(bb)));
    } else {
      const cls = 'sel-box' + (one.locked ? ' is-locked' : '') + (cropping ? ' is-crop' : '');
      selLayer.appendChild(div(cls, place(bb)));
    }

    const vw = vp.clientWidth;
    const vh = vp.clientHeight;

    if (!rot) {
      // Dimension lines, like on a drawing. They flip to the other side near the viewport edge.
      const hy = bb.y + bb.h + 36 < vh ? bb.y + bb.h + 14 : bb.y - 14;
      const vx = bb.x + bb.w + 36 < vw ? bb.x + bb.w + 14 : bb.x - 14;
      const dh = div('dim dim-h', { left: px(bb.x), top: px(hy), width: px(bb.w) });
      dh.appendChild(label(Math.round(b.w)));
      const dv = div('dim dim-v', { left: px(vx), top: px(bb.y), height: px(bb.h) });
      dv.appendChild(label(Math.round(b.h)));
      selLayer.append(dh, dv);
    } else {
      const chip = div('dim-chip', { left: px(bb.x + bb.w / 2), top: px(Math.min(bb.y + bb.h + 10, vh - 24)) });
      chip.textContent = `${Math.round(one.w)} × ${Math.round(one.h)}   ${Math.round(rot * 10) / 10}°`;
      selLayer.appendChild(chip);
    }

    if (one && !one.locked && !dragging) {
      const s = toScreen(one);
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const t = (rot * Math.PI) / 180;
      const cos = Math.cos(t);
      const sin = Math.sin(t);
      const at = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });

      const dirs = ['nw', 'ne', 'se', 'sw'];
      if (s.w >= 40) dirs.push('n', 's');
      // A line of text is short but still needs its side handles, since that is how you set its width.
      if (s.h >= 40 || one.kind === 'text') dirs.push('w', 'e');
      for (const d of dirs) {
        const lx = d.includes('w') ? -s.w / 2 : d.includes('e') ? s.w / 2 : 0;
        const ly = d.includes('n') ? -s.h / 2 : d.includes('s') ? s.h / 2 : 0;
        const p = at(lx, ly);
        const h = div('handle h-' + d + (cropping ? ' is-crop' : ''), { left: px(p.x), top: px(p.y) });
        h.dataset.handle = d;
        selLayer.appendChild(h);
      }

      if (!cropping) {
        // Rotate handle on a short stem above the top edge.
        const top = at(0, -s.h / 2);
        const end = at(0, -s.h / 2 - 28);
        const stem = div('rot-stem', { left: px(end.x), top: px(end.y), transform: `rotate(${rot}deg)` });
        const handle = div('handle h-rot', { left: px(end.x), top: px(end.y) });
        handle.dataset.handle = 'rot';
        selLayer.append(stem, handle);
        void top;
      }
    }
  }

  // ---- gestures -------------------------------------------------------------------------

  function endMode() {
    const m = st.mode;
    if (m) {
      try {
        vp.releasePointerCapture(m.id);
      } catch {
        /* already released */
      }
    }
    st.mode = null;
    if (isHeld('view.panHold')) vp.dataset.pan = 'ready';
    else delete vp.dataset.pan;
  }

  function setRotation(el, deg) {
    el.dataset.rot = String(deg);
    const t = el.style.transform || '';
    el.style.transform = /rotate\([^)]*\)/.test(t)
      ? t.replace(/rotate\([^)]*\)/, `rotate(${deg}deg)`)
      : `rotate(${deg}deg) ${t}`.trim();
  }

  function cancelMode() {
    const m = st.mode;
    if (!m) return;
    if (m.type === 'drag') {
      for (const it of m.items) {
        it.el.style.left = px(it.x);
        it.el.style.top = px(it.y);
      }
    } else if (m.type === 'resize') {
      writeRect(m.el, m.rect0);
      restoreTextWrap(m);
    } else if (m.type === 'rotate') {
      setRotation(m.el, m.r0);
    } else if (m.type === 'marquee') {
      marquee.classList.remove('is-on');
      st.selection = new Set(m.base);
      notifySelection();
    }
    endMode();
    liveEnd();
    syncOverlay();
  }

  function restoreTextWrap(m) {
    if (!m.textPrev) return;
    m.textPrev.el.style.whiteSpace = m.textPrev.ws;
    m.textPrev.el.style.overflowWrap = m.textPrev.ow;
  }

  function onPointerDown(e) {
    if (st.mode) return;
    if (e.target.closest && e.target.closest('textarea')) return; // editing text

    vp.focus({ preventScroll: true });

    const handle = e.target.closest ? e.target.closest('[data-handle]') : null;
    const el = e.target.closest ? e.target.closest('.block') : null;
    const onBlock = !!el && world.contains(el);
    const action = ctl.matchPointer(e, handle ? 'handle' : onBlock ? 'block' : 'empty', st.held);

    // Pan (middle button, or Space + left button, by default).
    if (action === 'view.pan') {
      e.preventDefault();
      st.mode = { type: 'pan', id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: st.x, vy: st.y };
      vp.setPointerCapture(e.pointerId);
      vp.dataset.pan = 'active';
      return;
    }

    // Right-click opens the context menu (see onContextMenu). Anything unbound is ignored.
    if (!action) return;

    if (st.edit) endTextEdit(true);

    if (action === 'block.resize' && handle) {
      e.preventDefault();
      if (handle.dataset.handle === 'rot') beginRotate(e);
      else beginResize(e, handle.dataset.handle);
      return;
    }

    if (action === 'block.move' && onBlock) {
      beginPress(e, el);
      return;
    }

    if (action === 'select.marquee') {
      const add = ctl.modifier('select.add', e);
      st.mode = {
        type: 'marquee',
        id: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        shift: add,
        base: add ? new Set(st.selection) : new Set(),
        moved: false,
        rects: null,
      };
      vp.setPointerCapture(e.pointerId);
    }
  }

  function beginPress(e, el) {
    const id = el.dataset.id;
    const had = st.selection.has(id);
    const playBtn = e.target.closest ? e.target.closest('.play-btn') : null;

    const add = ctl.modifier('select.add', e);
    if (add) {
      if (had) st.selection.delete(id);
      else st.selection.add(id);
      syncOverlay();
      notifySelection();
      if (!st.selection.has(id)) return; // toggled off: nothing to drag
    } else if (!had) {
      st.selection = new Set([id]);
      syncOverlay();
      notifySelection();
    }

    st.mode = {
      type: 'press',
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      targetId: id,
      play: playBtn ? el.querySelector('video') : null,
      // Clicking one block of a multi-selection (without dragging) narrows the selection to it.
      collapse: !add && had && st.selection.size > 1,
    };
    vp.setPointerCapture(e.pointerId);
  }

  function beginDrag(m) {
    const items = selectedItems().filter((it) => !it.locked);
    if (!items.length) {
      endMode();
      return;
    }
    const b = bounds(items);
    st.mode = {
      type: 'drag',
      id: m.id,
      sx: m.sx,
      sy: m.sy,
      bx: b.x,
      by: b.y,
      moved: false,
      items: items.map((it) => ({ id: it.id, el: it.el, x: it.x, y: it.y, nx: it.x, ny: it.y, w: it.w, h: it.h, r: it.r })),
    };
  }

  function parseCrop(el) {
    const p = (el.dataset.crop || '').split(',').map(parseFloat);
    if (p.length !== 4 || p.some((v) => !Number.isFinite(v))) return { cx: 0, cy: 0, cw: 1, ch: 1 };
    return { cx: p[0], cy: p[1], cw: Math.max(p[2], 0.02), ch: Math.max(p[3], 0.02) };
  }

  function beginResize(e, dir) {
    const items = selectedItems();
    if (items.length !== 1 || items[0].locked) return;
    const it = items[0];
    const crop = st.cropId === it.id ? parseCrop(it.el) : null;
    const textEl = it.kind === 'text' ? it.el.querySelector('.text-content') : null;
    let textPrev = null;
    if (textEl) {
      // A note that grows sideways cannot wrap. Switch it to wrapping for the drag so the preview
      // shows the new line breaks from the very first move.
      textPrev = { el: textEl, ws: textEl.style.whiteSpace, ow: textEl.style.overflowWrap };
      textEl.style.whiteSpace = 'pre-wrap';
      textEl.style.overflowWrap = 'anywhere';
    }
    st.mode = {
      tm: textEl ? textMetrics(textEl, false) : null,
      textPrev,
      fixedH: it.el.dataset.fixedh === 'true',
      needH: 0,
      type: 'resize',
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      dir,
      el: it.el,
      itemId: it.id,
      r: it.r,
      crop,
      rect0: { x: it.x, y: it.y, w: it.w, h: it.h },
      result: null,
      changed: false,
    };
    vp.setPointerCapture(e.pointerId);
  }

  /**
   * Resizing happens in the block's own (possibly rotated) frame, around its centre, so a rotated
   * block grows along its own edges. In crop mode the picture stays put and only the window moves.
   */
  function computeResize(m, e) {
    const { x, y, w, h } = m.rect0;
    const t = (m.r * Math.PI) / 180;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const ddx = (e.clientX - m.sx) / st.z;
    const ddy = (e.clientY - m.sy) / st.z;
    const dx = ddx * cos + ddy * sin;
    const dy = -ddx * sin + ddy * cos;

    const west = m.dir.includes('w');
    const east = m.dir.includes('e');
    const north = m.dir.includes('n');
    const south = m.dir.includes('s');
    const cx0 = x + w / 2;
    const cy0 = y + h / 2;

    let x1 = -w / 2;
    let x2 = w / 2;
    let y1 = -h / 2;
    let y2 = h / 2;
    if (west) x1 += dx;
    if (east) x2 += dx;
    if (north) y1 += dy;
    if (south) y2 += dy;

    // Snapping only makes sense when the block's edges line up with the grid.
    if (!m.r && !m.crop && snapOn(e)) {
      if (west) x1 = snapV(cx0 + x1) - cx0;
      if (east) x2 = snapV(cx0 + x2) - cx0;
      if (north) y1 = snapV(cy0 + y1) - cy0;
      if (south) y2 = snapV(cy0 + y2) - cy0;
    }

    let L0;
    let T0;
    let imgW;
    let imgH;
    if (m.crop) {
      // Where the whole picture sits, in this same frame. The window may not leave it.
      imgW = w / m.crop.cw;
      imgH = h / m.crop.ch;
      L0 = -w / 2 - m.crop.cx * imgW;
      T0 = -h / 2 - m.crop.cy * imgH;
      if (west) x1 = Math.max(x1, L0);
      if (east) x2 = Math.min(x2, L0 + imgW);
      if (north) y1 = Math.max(y1, T0);
      if (south) y2 = Math.min(y2, T0 + imgH);
    }

    if (x2 - x1 < MIN_BLOCK) {
      if (west) x1 = x2 - MIN_BLOCK;
      else x2 = x1 + MIN_BLOCK;
    }
    if (y2 - y1 < MIN_BLOCK) {
      if (north) y1 = y2 - MIN_BLOCK;
      else y2 = y1 + MIN_BLOCK;
    }

    if (m.tm) {
      // Text can never be narrower than its longest word, nor shorter than the text needs.
      if (x2 - x1 < m.tm.longest) {
        if (west) x1 = x2 - m.tm.longest;
        else x2 = x1 + m.tm.longest;
      }
      const needH = m.tm.heightAt(x2 - x1);
      m.needH = needH;
      if (north || south) {
        if (y2 - y1 < needH) {
          if (north) y1 = y2 - needH;
          else y2 = y1 + needH;
        }
      } else {
        // Only the width changed. Keep a height the person chose, unless the text now needs more.
        y1 = -h / 2;
        y2 = y1 + Math.max(m.fixedH ? h : needH, needH);
      }
    }

    // Corners keep the block's proportions unless Shift is held (never in crop mode).
    if (m.dir.length === 2 && !ctl.modifier('resize.free', e) && !m.crop && !m.tm) {
      const s = Math.max((x2 - x1) / w, (y2 - y1) / h, MIN_BLOCK / w, MIN_BLOCK / h);
      const nw = w * s;
      const nh = h * s;
      if (west) x1 = x2 - nw;
      else x2 = x1 + nw;
      if (north) y1 = y2 - nh;
      else y2 = y1 + nh;
    }

    const lw = x2 - x1;
    const lh = y2 - y1;
    const lcx = (x1 + x2) / 2;
    const lcy = (y1 + y2) / 2;
    const ncx = cx0 + lcx * cos - lcy * sin;
    const ncy = cy0 + lcx * sin + lcy * cos;
    const rect = { x: r2(ncx - lw / 2), y: r2(ncy - lh / 2), w: r2(lw), h: r2(lh) };

    const result = { rect };
    if (m.tm) {
      // A height taller than the text is the person's choice and sticks; one that hugs the text keeps tracking it.
      result.text = { fixedH: lh - m.needH > 1, fixedW: west || east };
    }
    if (m.crop) {
      const round4 = (v) => Math.round(v * 10000) / 10000;
      result.crop = {
        cx: round4((x1 - L0) / imgW),
        cy: round4((y1 - T0) / imgH),
        cw: round4(lw / imgW),
        ch: round4(lh / imgH),
      };
    }
    return result;
  }

  function beginRotate(e) {
    const items = selectedItems();
    if (items.length !== 1 || items[0].locked) return;
    const it = items[0];
    const vr = vp.getBoundingClientRect();
    const s = toScreen(it);
    const cxClient = vr.left + s.x + s.w / 2;
    const cyClient = vr.top + s.y + s.h / 2;
    st.mode = {
      type: 'rotate',
      id: e.pointerId,
      el: it.el,
      itemId: it.id,
      cx: cxClient,
      cy: cyClient,
      r0: it.r,
      rect: { x: it.x, y: it.y, w: it.w, h: it.h },
      a0: Math.atan2(e.clientY - cyClient, e.clientX - cxClient),
      r: it.r,
      changed: false,
    };
    vp.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e) {
    lastPointer = e;
    if (!cursorFrame) {
      cursorFrame = requestAnimationFrame(() => {
        cursorFrame = 0;
        if (!cursorEl || !lastPointer) return;
        const w = toWorld(lastPointer.clientX, lastPointer.clientY);
        cursorEl.textContent = `${Math.round(w.x)}, ${Math.round(w.y)}`;
      });
    }

    const m = st.mode;
    if (!m || e.pointerId !== m.id) return;

    switch (m.type) {
      case 'pan':
        st.x = m.vx + (e.clientX - m.sx);
        st.y = m.vy + (e.clientY - m.sy);
        applyView();
        break;

      case 'press':
        if (Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < DRAG_THRESHOLD) return;
        beginDrag(m);
        if (st.mode && st.mode.type === 'drag') onPointerMove(e);
        break;

      case 'drag': {
        let dx = (e.clientX - m.sx) / st.z;
        let dy = (e.clientY - m.sy) / st.z;
        if (snapOn(e)) {
          dx = snapV(m.bx + dx) - m.bx;
          dy = snapV(m.by + dy) - m.by;
        }
        for (const it of m.items) {
          it.nx = r2(it.x + dx);
          it.ny = r2(it.y + dy);
          it.el.style.left = px(it.nx);
          it.el.style.top = px(it.ny);
        }
        m.moved = dx !== 0 || dy !== 0;
        if (m.items.length === 1) {
          const it = m.items[0];
          liveReport({ id: it.id, x: it.nx, y: it.ny, w: it.w, h: it.h, r: it.r });
        }
        syncOverlay();
        break;
      }

      case 'resize': {
        const res = computeResize(m, e);
        m.result = res;
        const r = res.rect;
        m.changed = r.x !== m.rect0.x || r.y !== m.rect0.y || r.w !== m.rect0.w || r.h !== m.rect0.h;
        writeRect(m.el, r);
        liveReport({ id: m.itemId, x: r.x, y: r.y, w: r.w, h: r.h, r: m.r });
        syncOverlay();
        break;
      }

      case 'rotate': {
        const a = Math.atan2(e.clientY - m.cy, e.clientX - m.cx);
        let deg = m.r0 + ((a - m.a0) * 180) / Math.PI;
        if (ctl.modifier('rotate.snap', e)) deg = Math.round(deg / 15) * 15; // Shift snaps to 15 degrees
        deg = ((Math.round(deg * 10) / 10) % 360 + 360) % 360;
        m.r = deg;
        m.changed = deg !== m.r0;
        setRotation(m.el, deg);
        liveReport({ id: m.itemId, x: m.rect.x, y: m.rect.y, w: m.rect.w, h: m.rect.h, r: deg });
        syncOverlay();
        break;
      }

      case 'marquee': {
        if (!m.moved && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < DRAG_THRESHOLD) return;
        if (!m.rects) {
          m.rects = Array.from(world.querySelectorAll('.block')).map((el) => ({
            id: el.dataset.id,
            ...aabb(readRect(el)),
          }));
        }
        m.moved = true;

        const vr = vp.getBoundingClientRect();
        const left = Math.min(m.sx, e.clientX) - vr.left;
        const top = Math.min(m.sy, e.clientY) - vr.top;
        const width = Math.abs(e.clientX - m.sx);
        const height = Math.abs(e.clientY - m.sy);
        Object.assign(marquee.style, { left: px(left), top: px(top), width: px(width), height: px(height) });
        marquee.classList.add('is-on');

        const wx1 = (left - st.x) / st.z;
        const wy1 = (top - st.y) / st.z;
        const wx2 = (left + width - st.x) / st.z;
        const wy2 = (top + height - st.y) / st.z;
        const next = new Set(m.base);
        for (const r of m.rects) {
          if (r.x < wx2 && r.x + r.w > wx1 && r.y < wy2 && r.y + r.h > wy1) next.add(r.id);
        }
        st.selection = next;
        syncOverlay();
        break;
      }
    }
  }

  function togglePlay(video) {
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  function onPointerUp(e) {
    const m = st.mode;
    if (!m || e.pointerId !== m.id) return;

    switch (m.type) {
      case 'press':
        if (m.collapse) {
          st.selection = new Set([m.targetId]);
          notifySelection();
        }
        if (m.play) togglePlay(m.play);
        break;

      case 'drag':
        if (m.moved) call('OnMoved', m.items.map((it) => ({ id: it.id, x: it.nx, y: it.ny })));
        break;

      case 'resize':
        if (m.changed && m.result) {
          const r = m.result.rect;
          if (m.result.crop) {
            call('OnCropped', { id: m.itemId, x: r.x, y: r.y, w: r.w, h: r.h, ...m.result.crop });
          } else {
            const t = m.result.text || {};
            call('OnResized', [{ id: m.itemId, x: r.x, y: r.y, w: r.w, h: r.h, fixedH: t.fixedH, fixedW: t.fixedW }]);
          }
        } else {
          restoreTextWrap(m);
        }
        break;

      case 'rotate':
        if (m.changed) call('OnRotated', [{ id: m.itemId, rotation: m.r }]);
        break;

      case 'marquee':
        marquee.classList.remove('is-on');
        if (m.moved) {
          notifySelection();
        } else if (!m.shift && st.selection.size) {
          st.selection.clear();
          notifySelection();
        }
        break;
    }

    endMode();
    liveEnd();
    syncOverlay();
  }

  function onPointerCancel() {
    cancelMode();
  }

  // ---- wheel ----------------------------------------------------------------------------

  function onWheel(e) {
    e.preventDefault();

    let dx = e.deltaX;
    let dy = e.deltaY;
    if (e.deltaMode === 1) {
      dx *= 16;
      dy *= 16;
    } else if (e.deltaMode === 2) {
      dx *= vp.clientWidth;
      dy *= vp.clientHeight;
    }

    const b = vp.getBoundingClientRect();
    const sx = e.clientX - b.left;
    const sy = e.clientY - b.top;

    // Which action the wheel means depends on the modifiers held (and Trackpad mode).
    switch (ctl.matchWheel(e)) {
      case 'view.zoom':
        zoomAt(sx, sy, Math.exp(-dy * 0.0015));
        break;
      case 'view.zoomPinch': // a trackpad pinch arrives as ctrl + wheel
        zoomAt(sx, sy, Math.exp(-dy * 0.01));
        break;
      case 'view.panV':
        panBy(0, -dy);
        break;
      case 'view.panH': // browsers may report shift + wheel as deltaX
        panBy(-(dx || dy), 0);
        break;
      case 'view.panScroll': // two-finger scroll
        panBy(-dx, -dy);
        break;
      default:
        break;
    }
  }

  // ---- text editing ---------------------------------------------------------------------
  // A textarea floats over the block while editing and grows as you type. The block's own
  // text stays Blazor's; it is updated when the edit is committed.

  function sizeEditor() {
    const ed = st.edit;
    if (!ed) return;
    const { ta } = ed;
    const value = ta.value.endsWith('\n') ? ta.value + '\u200b' : ta.value;

    // What the finished block will measure (world units), reported to C# on commit.
    const m = textMetrics(ed.textEl, ed.auto, value);
    const minAuto = parseFloat(getComputedStyle(ed.textEl).fontSize) * 2;
    ed.w = ed.auto ? Math.max(m.natural, minAuto) : Math.max(ed.rect.w, m.longest);
    const need = m.heightAt(ed.w);
    ed.h = ed.fixedH ? Math.max(ed.rect.h, need) : need;

    // What the editor itself needs on screen, so what you type is always fully visible.
    ta.style.width = px(ed.w * st.z);
    ta.style.height = '0px';
    if (ed.auto) {
      ta.style.width = '0px';
      ta.style.width = px(Math.max(ed.w * st.z, ta.scrollWidth + 2));
    }
    ta.style.height = px(Math.max(ed.h * st.z, ta.scrollHeight));
  }

  function beginTextEdit(id, isNew) {
    const el = blockEl(id);
    if (!el || el.dataset.kind !== 'text' || el.dataset.locked === 'true') return;
    const textEl = el.querySelector('.text-content');
    if (!textEl) return;
    if (st.edit) endTextEdit(true);

    const r = readRect(el);
    const s = toScreen(r);
    const cs = getComputedStyle(textEl);
    const lineHeight = parseFloat(cs.lineHeight);
    const auto = el.dataset.autow === 'true';
    const fixedH = el.dataset.fixedh === 'true';

    const ta = document.createElement('textarea');
    ta.className = 'text-editor';
    ta.value = textEl.textContent;
    ta.spellcheck = false;
    ta.wrap = auto ? 'off' : 'soft';
    Object.assign(ta.style, {
      left: px(s.x),
      top: px(s.y),
      fontSize: px(parseFloat(cs.fontSize) * st.z),
      fontWeight: cs.fontWeight,
      textAlign: cs.textAlign,
      color: cs.color,
      lineHeight: Number.isFinite(lineHeight) ? px(lineHeight * st.z) : '1.3',
      whiteSpace: auto ? 'pre' : 'pre-wrap',
      overflowWrap: auto ? 'normal' : 'anywhere',
      transform: r.r ? `rotate(${r.r}deg)` : '',
    });

    st.edit = { id, el, textEl, ta, auto, fixedH, rect: r, w: r.w, h: r.h, original: textEl.textContent, isNew: !!isNew, cancelled: false };
    el.dataset.editing = 'true';
    syncOverlay(); // hides the selection box; the editor has its own outline

    ta.addEventListener('input', sizeEditor);
    ta.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        st.edit.cancelled = true;
        endTextEdit(false);
      } else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        endTextEdit(true);
      }
    });
    ta.addEventListener('blur', () => endTextEdit(true));
    ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    ta.addEventListener('dblclick', (ev) => ev.stopPropagation());

    overlay.appendChild(ta);
    sizeEditor();
    ta.focus();
    ta.select();
  }

  function endTextEdit(commit) {
    const ed = st.edit;
    if (!ed) return;
    st.edit = null; // first, so the blur caused by removing the textarea does nothing

    const value = ed.ta.value;
    ed.ta.remove();
    delete ed.el.dataset.editing;

    if (commit && !ed.cancelled) {
      if (value !== ed.original || ed.isNew) call('OnTextEdited', ed.id, value, ed.w, ed.h);
    } else if (ed.isNew) {
      call('OnTextEdited', ed.id, '', 0, 0); // an abandoned new note is removed
    }
    syncOverlay();
    vp.focus({ preventScroll: true });
  }

  // ---- keyboard -------------------------------------------------------------------------

  const selectedIds = () => Array.from(st.selection);

  function selectAll() {
    st.selection = new Set(Array.from(world.querySelectorAll('.block')).map((el) => el.dataset.id));
    syncOverlay();
    notifySelection();
  }

  function onKeyDown(e) {
    if (e.target !== vp) return; // ignore typing inside anything nested (e.g. the text editor)

    const action = ctl.matchKey(e);
    if (!action) return;
    const has = st.selection.size > 0;

    switch (action) {
      case 'view.panHold':
        e.preventDefault();
        if (!isHeld(action)) {
          st.held.add(action);
          if (!st.mode) vp.dataset.pan = 'ready';
        }
        return;
      case 'edit.undo':
        e.preventDefault();
        call('OnUndo');
        return;
      case 'edit.redo':
        e.preventDefault();
        call('OnRedo');
        return;
      case 'select.all':
        e.preventDefault();
        selectAll();
        return;
      case 'block.duplicate':
        e.preventDefault();
        if (has) call('OnDuplicate', selectedIds());
        return;
      case 'view.reset':
        e.preventDefault();
        setView({ x: 0, y: 0, zoom: 1 });
        return;
      case 'block.flipH':
      case 'block.flipV':
        e.preventDefault();
        if (has) call('OnFlip', selectedIds(), action === 'block.flipH' ? 'flipH' : 'flipV');
        return;
      case 'block.delete':
        if (has) {
          e.preventDefault();
          call('OnDelete', selectedIds());
        }
        return;
      case 'ui.cancel':
      case 'text.edit':
        if (st.cropId) {
          st.cropId = null;
          syncOverlay();
          call('OnCropModeEnded');
        } else if (action === 'ui.cancel') {
          if (st.mode) cancelMode();
          else if (has) {
            st.selection.clear();
            syncOverlay();
            notifySelection();
          }
        } else if (st.selection.size === 1) {
          // Enter on a selected text block starts editing it.
          beginTextEdit(selectedIds()[0], false);
        }
        return;
      case 'view.fit':
        fit();
        return;
      default:
        break;
    }

    const nudge = NUDGES[action];
    if (nudge && has) {
      e.preventDefault();
      const step = nudge.grid ? st.gridSize : 1;
      call('OnNudged', selectedIds(), nudge.dx * step, nudge.dy * step);
    }
  }

  function onKeyUp(e) {
    for (const id of ctl.holdActions) {
      if (isHeld(id) && ctl.isHoldKey(e, id)) {
        st.held.delete(id);
        if (!st.mode) delete vp.dataset.pan;
      }
    }
  }

  function onBlur() {
    st.held.clear();
    if (!st.mode) delete vp.dataset.pan;
  }

  // ---- double-click and context menu ----------------------------------------------------

  function onDblClick(e) {
    // After a press the canvas holds pointer capture, so e.target is the canvas itself.
    // Hit-test by position instead to find what is really under the pointer.
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    if (hit && hit.closest && hit.closest('textarea')) return;
    if (hit && hit.closest && hit.closest('[data-handle]')) return;

    const block = hit && hit.closest ? hit.closest('.block') : null;
    if (block && world.contains(block)) {
      if (block.dataset.kind === 'text') beginTextEdit(block.dataset.id, false);
      return;
    }

    const w = toWorld(e.clientX, e.clientY);
    call('OnCreateAt', w.x, w.y);
  }

  function onContextMenu(e) {
    if (e.target.closest && e.target.closest('textarea')) return; // keep the native menu while typing
    e.preventDefault();
    if (st.mode) return;

    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const el = hit && hit.closest ? hit.closest('.block') : null;
    const block = el && world.contains(el) ? el : null;

    if (block && !st.selection.has(block.dataset.id)) {
      st.selection = new Set([block.dataset.id]);
      syncOverlay();
      notifySelection();
    } else if (!block && st.selection.size) {
      st.selection.clear();
      syncOverlay();
      notifySelection();
    }

    const vr = vp.getBoundingClientRect();
    const w = toWorld(e.clientX, e.clientY);
    call('OnContextMenu', e.clientX - vr.left, e.clientY - vr.top, w.x, w.y, block ? block.dataset.id : null);
  }

  // ---- paste and drop -------------------------------------------------------------------

  function pointerWorld() {
    const vr = vp.getBoundingClientRect();
    if (lastPointer) {
      const inside =
        lastPointer.clientX >= vr.left &&
        lastPointer.clientX <= vr.right &&
        lastPointer.clientY >= vr.top &&
        lastPointer.clientY <= vr.bottom;
      if (inside) return toWorld(lastPointer.clientX, lastPointer.clientY);
    }
    return toWorld(vr.left + vr.width / 2, vr.top + vr.height / 2);
  }

  function send(result, at) {
    for (const n of result.notices) call('OnNotice', n);
    if (result.items.length) call('OnIngested', { x: at.x, y: at.y, items: result.items });
  }

  async function ingestFiles(files, at) {
    send(await filesToItems(files, LIMITS), at);
  }

  async function ingestText(text, at) {
    send(await textToItems(text, LIMITS), at);
  }

  function onPaste(e) {
    const a = document.activeElement;
    if (a && a !== vp && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
    const dt = e.clipboardData;
    if (!dt) return;

    // Every file goes to the importer, which skips unsupported ones with a notice.
    const files = Array.from(dt.files || []);
    if (files.length) {
      e.preventDefault();
      ingestFiles(files, pointerWorld());
      return;
    }
    const text = dt.getData('text/plain');
    if (text && text.trim()) {
      e.preventDefault();
      ingestText(text, pointerWorld());
    }
  }

  const hasPayload = (dt) =>
    dt && Array.from(dt.types || []).some((t) => t === 'Files' || t === 'text/uri-list' || t === 'text/plain');

  function onDragEnter(e) {
    if (!hasPayload(e.dataTransfer)) return;
    dragDepth++;
    vp.dataset.drop = 'over';
  }

  function onDragLeave() {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) delete vp.dataset.drop;
  }

  function onDragOver(e) {
    if (!hasPayload(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  function onDrop(e) {
    e.preventDefault();
    dragDepth = 0;
    delete vp.dataset.drop;
    const dt = e.dataTransfer;
    if (!dt) return;

    const at = toWorld(e.clientX, e.clientY);
    const files = Array.from(dt.files || []);
    if (files.length) {
      ingestFiles(files, at);
      return;
    }
    const text = dt.getData('text/uri-list') || dt.getData('text/plain');
    if (text && text.trim()) ingestText(text.split('\n').find((l) => l.trim() && !l.startsWith('#')) || text, at);
  }

  // ---- level of detail and video --------------------------------------------------------
  // Boards show small thumbnails. A picture swaps to its full version only when it is both
  // on screen and big enough that the thumbnail would look soft.

  function scheduleLod() {
    clearTimeout(lodTimer);
    lodTimer = setTimeout(updateLod, 120);
  }

  function updateLod() {
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const margin = 200;

    for (const img of world.querySelectorAll('img[data-full]')) {
      const full = img.dataset.full;
      const thumb = img.dataset.thumb;
      if (!full || !thumb || full === thumb) continue;

      const block = img.closest('.block');
      if (!block) continue;
      const r = readRect(block);
      const sx = st.x + r.x * st.z;
      const sy = st.y + r.y * st.z;
      const sw = r.w * st.z;
      const sh = r.h * st.z;
      const visible = sx < vw + margin && sx + sw > -margin && sy < vh + margin && sy + sh > -margin;

      const { cw } = parseCrop(block);
      const deviceWidth = (sw * dpr) / cw; // pixels the whole picture would need across
      const want = visible && deviceWidth > LIMITS.thumbEdge * 1.05 ? full : thumb;
      if (img.getAttribute('src') !== want) img.setAttribute('src', want);
    }
  }

  function syncVideos() {
    for (const v of world.querySelectorAll('video[data-muted]')) {
      const muted = v.dataset.muted !== 'false';
      if (v.muted !== muted) v.muted = muted;
    }
  }

  function onMediaState(e) {
    const el = e.target.closest ? e.target.closest('.block') : null;
    if (!el) return;
    if (e.type === 'play') el.dataset.playing = 'true';
    else delete el.dataset.playing;
  }

  const onDragStart = (e) => e.preventDefault(); // stop images being dragged out as ghosts

  vp.addEventListener('pointerdown', onPointerDown);
  vp.addEventListener('pointermove', onPointerMove);
  vp.addEventListener('pointerup', onPointerUp);
  vp.addEventListener('pointercancel', onPointerCancel);
  vp.addEventListener('wheel', onWheel, { passive: false });
  vp.addEventListener('keydown', onKeyDown);
  vp.addEventListener('keyup', onKeyUp);
  vp.addEventListener('blur', onBlur);
  vp.addEventListener('dblclick', onDblClick);
  vp.addEventListener('contextmenu', onContextMenu);
  vp.addEventListener('dragstart', onDragStart);
  vp.addEventListener('dragenter', onDragEnter);
  vp.addEventListener('dragleave', onDragLeave);
  vp.addEventListener('dragover', onDragOver);
  vp.addEventListener('drop', onDrop);
  document.addEventListener('paste', onPaste);
  for (const type of ['play', 'pause', 'ended']) world.addEventListener(type, onMediaState, true);

  const resizeObserver = new ResizeObserver(() => syncOverlay());
  resizeObserver.observe(vp);

  applyView(false);

  // ---- API used by BoardCanvas.razor ----------------------------------------------------

  return {
    focus() {
      vp.focus({ preventScroll: true });
    },

    setGrid(size, snap) {
      st.gridSize = Math.max(1, size || 24);
      st.snap = !!snap;
      applyView(false);
    },

    setTrackpad(on) {
      ctl.setTrackpad(!!on);
    },

    /** The person's changed controls: { actionId: [binding, ...] } or its JSON text. Empty = defaults. */
    setControls(config) {
      ctl.setOverrides(config);
    },

    setSelection(ids) {
      st.selection = new Set(ids);
      syncOverlay();
    },

    setCropMode(id) {
      st.cropId = id || null;
      syncOverlay();
    },

    beginTextEdit,
    selectAll,
    fit,

    resetView() {
      setView({ x: 0, y: 0, zoom: 1 });
    },

    /** Called after every Blazor render: re-read block positions and drop vanished selections. */
    refresh() {
      syncOverlay();
      syncVideos();
      fitTextBlocks();
      scheduleLod();
    },

    dispose() {
      if (st.edit) st.edit.ta.remove();
      clearTimeout(viewTimer);
      clearTimeout(lodTimer);
      cancelAnimationFrame(cursorFrame);
      resizeObserver.disconnect();
      vp.removeEventListener('pointerdown', onPointerDown);
      vp.removeEventListener('pointermove', onPointerMove);
      vp.removeEventListener('pointerup', onPointerUp);
      vp.removeEventListener('pointercancel', onPointerCancel);
      vp.removeEventListener('wheel', onWheel);
      vp.removeEventListener('keydown', onKeyDown);
      vp.removeEventListener('keyup', onKeyUp);
      vp.removeEventListener('blur', onBlur);
      vp.removeEventListener('dblclick', onDblClick);
      vp.removeEventListener('contextmenu', onContextMenu);
      vp.removeEventListener('dragstart', onDragStart);
      vp.removeEventListener('dragenter', onDragEnter);
      vp.removeEventListener('dragleave', onDragLeave);
      vp.removeEventListener('dragover', onDragOver);
      vp.removeEventListener('drop', onDrop);
      document.removeEventListener('paste', onPaste);
      for (const type of ['play', 'pause', 'ended']) world.removeEventListener(type, onMediaState, true);
      if (scaleEl) scaleEl.textContent = '-';
      if (cursorEl) cursorEl.textContent = '-';
    },
  };
}
