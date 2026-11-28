// Folio canvas controller.
//
// JS owns the pointer (pan, zoom, drag, resize, marquee, keyboard); C# owns the data.
// While a gesture runs we move DOM elements directly so it stays smooth, then report the result
// to C# once, on release. C# updates its model and re-renders to the same values.
//
// Coordinates: "world" units are what blocks are stored in. The world element is transformed by
// translate(x, y) scale(z), so screen = view + world * z.

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 16;
const DRAG_THRESHOLD = 3; // screen px before a press becomes a drag or marquee
const MIN_BLOCK = 16; // smallest block edge when resizing, in world units
const MAX_BOXES = 100; // above this many selected blocks, draw only the group outline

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
    trackpad: !!opts.trackpad,
    selection: new Set(),
    mode: null,
    space: false,
  };

  const selLayer = div('sel-layer');
  const marquee = div('marquee');
  overlay.replaceChildren(selLayer, marquee);

  const scaleEl = document.getElementById('tb-scale');
  const cursorEl = document.getElementById('tb-cursor');

  let viewTimer = 0;
  let cursorFrame = 0;
  let lastPointer = null;

  // ---- plumbing -------------------------------------------------------------------------

  function call(method, ...args) {
    dotNet.invokeMethodAsync(method, ...args).catch((err) => console.error(`Folio: ${method} failed`, err));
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
    };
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
      items.push({ id, el, locked: el.dataset.locked === 'true', ...readRect(el) });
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
  // Alt flips snapping for the gesture in progress.
  const snapOn = (e) => st.snap !== e.altKey;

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
    syncOverlay();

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
    for (const it of items) {
      x1 = Math.min(x1, it.x);
      y1 = Math.min(y1, it.y);
      x2 = Math.max(x2, it.x + it.w);
      y2 = Math.max(y2, it.y + it.h);
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  // ---- selection overlay (screen space, rebuilt whenever anything moves) ------------------

  function syncOverlay() {
    selLayer.replaceChildren();
    if (!st.selection.size) return;
    const items = selectedItems();
    if (!items.length) return;

    const b = bounds(items);
    const bb = toScreen(b);

    if (items.length > 1) {
      if (items.length <= MAX_BOXES) {
        for (const it of items) {
          selLayer.appendChild(div('sel-box' + (it.locked ? ' is-locked' : ''), place(toScreen(it))));
        }
      }
      selLayer.appendChild(div('sel-bbox', place(bb)));
    } else {
      selLayer.appendChild(div('sel-box' + (items[0].locked ? ' is-locked' : ''), place(bb)));
    }

    // Dimension lines, like on a drawing. They flip to the other side near the viewport edge.
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    const hy = bb.y + bb.h + 36 < vh ? bb.y + bb.h + 14 : bb.y - 14;
    const vx = bb.x + bb.w + 36 < vw ? bb.x + bb.w + 14 : bb.x - 14;
    const dh = div('dim dim-h', { left: px(bb.x), top: px(hy), width: px(bb.w) });
    dh.appendChild(label(Math.round(b.w)));
    const dv = div('dim dim-v', { left: px(vx), top: px(bb.y), height: px(bb.h) });
    dv.appendChild(label(Math.round(b.h)));
    selLayer.append(dh, dv);

    const dragging = st.mode && st.mode.type === 'drag';
    if (items.length === 1 && !items[0].locked && !dragging) {
      const dirs = ['nw', 'ne', 'se', 'sw'];
      if (bb.w >= 40) dirs.push('n', 's');
      if (bb.h >= 40) dirs.push('w', 'e');
      for (const d of dirs) {
        const hx = d.includes('w') ? bb.x : d.includes('e') ? bb.x + bb.w : bb.x + bb.w / 2;
        const hy2 = d.includes('n') ? bb.y : d.includes('s') ? bb.y + bb.h : bb.y + bb.h / 2;
        const h = div('handle h-' + d, { left: px(hx), top: px(hy2) });
        h.dataset.handle = d;
        selLayer.appendChild(h);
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
    if (st.space) vp.dataset.pan = 'ready';
    else delete vp.dataset.pan;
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
    } else if (m.type === 'marquee') {
      marquee.classList.remove('is-on');
      st.selection = new Set(m.base);
      notifySelection();
    }
    endMode();
    syncOverlay();
  }

  function onPointerDown(e) {
    if (st.mode) return;
    vp.focus({ preventScroll: true });

    // Middle button, or Space + left button, pans.
    if (e.button === 1 || (e.button === 0 && st.space)) {
      e.preventDefault();
      st.mode = { type: 'pan', id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: st.x, vy: st.y };
      vp.setPointerCapture(e.pointerId);
      vp.dataset.pan = 'active';
      return;
    }

    // Anything else but the left button is left alone (right-click will get a menu in phase 3).
    if (e.button !== 0) return;

    const handle = e.target.closest ? e.target.closest('[data-handle]') : null;
    if (handle) {
      e.preventDefault();
      beginResize(e, handle.dataset.handle);
      return;
    }

    const el = e.target.closest ? e.target.closest('.block') : null;
    if (el && world.contains(el)) {
      beginPress(e, el);
      return;
    }

    st.mode = {
      type: 'marquee',
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      shift: e.shiftKey,
      base: e.shiftKey ? new Set(st.selection) : new Set(),
      moved: false,
      rects: null,
    };
    vp.setPointerCapture(e.pointerId);
  }

  function beginPress(e, el) {
    const id = el.dataset.id;
    const had = st.selection.has(id);

    if (e.shiftKey) {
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
      // Clicking one block of a multi-selection (without dragging) narrows the selection to it.
      collapse: !e.shiftKey && had && st.selection.size > 1,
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
      items: items.map((it) => ({ id: it.id, el: it.el, x: it.x, y: it.y, nx: it.x, ny: it.y })),
    };
  }

  function beginResize(e, dir) {
    const items = selectedItems();
    if (items.length !== 1 || items[0].locked) return;
    const it = items[0];
    st.mode = {
      type: 'resize',
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      dir,
      el: it.el,
      itemId: it.id,
      rect0: { x: it.x, y: it.y, w: it.w, h: it.h },
      rect: { x: it.x, y: it.y, w: it.w, h: it.h },
      changed: false,
    };
    vp.setPointerCapture(e.pointerId);
  }

  function computeResize(m, e) {
    const dx = (e.clientX - m.sx) / st.z;
    const dy = (e.clientY - m.sy) / st.z;
    const { x, y, w, h } = m.rect0;
    const west = m.dir.includes('w');
    const east = m.dir.includes('e');
    const north = m.dir.includes('n');
    const south = m.dir.includes('s');
    const snap = snapOn(e);

    let x1 = x;
    let y1 = y;
    let x2 = x + w;
    let y2 = y + h;
    if (west) x1 += dx;
    if (east) x2 += dx;
    if (north) y1 += dy;
    if (south) y2 += dy;

    if (snap) {
      if (west) x1 = snapV(x1);
      if (east) x2 = snapV(x2);
      if (north) y1 = snapV(y1);
      if (south) y2 = snapV(y2);
    }

    if (x2 - x1 < MIN_BLOCK) {
      if (west) x1 = x2 - MIN_BLOCK;
      else x2 = x1 + MIN_BLOCK;
    }
    if (y2 - y1 < MIN_BLOCK) {
      if (north) y1 = y2 - MIN_BLOCK;
      else y2 = y1 + MIN_BLOCK;
    }

    // Corners keep the block's proportions unless Shift is held. Edges are always free.
    if (m.dir.length === 2 && !e.shiftKey) {
      const s = Math.max((x2 - x1) / w, (y2 - y1) / h, MIN_BLOCK / w, MIN_BLOCK / h);
      const nw = w * s;
      const nh = h * s;
      if (west) x1 = x2 - nw;
      else x2 = x1 + nw;
      if (north) y1 = y2 - nh;
      else y2 = y1 + nh;
    }

    return { x: r2(x1), y: r2(y1), w: r2(x2 - x1), h: r2(y2 - y1) };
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
        syncOverlay();
        break;
      }

      case 'resize': {
        const r = computeResize(m, e);
        m.rect = r;
        m.changed = r.x !== m.rect0.x || r.y !== m.rect0.y || r.w !== m.rect0.w || r.h !== m.rect0.h;
        writeRect(m.el, r);
        syncOverlay();
        break;
      }

      case 'marquee': {
        if (!m.moved && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < DRAG_THRESHOLD) return;
        if (!m.rects) {
          m.rects = Array.from(world.querySelectorAll('.block')).map((el) => ({ id: el.dataset.id, ...readRect(el) }));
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

  function onPointerUp(e) {
    const m = st.mode;
    if (!m || e.pointerId !== m.id) return;

    switch (m.type) {
      case 'press':
        if (m.collapse) {
          st.selection = new Set([m.targetId]);
          notifySelection();
        }
        break;

      case 'drag':
        if (m.moved) call('OnMoved', m.items.map((it) => ({ id: it.id, x: it.nx, y: it.ny })));
        break;

      case 'resize':
        if (m.changed) call('OnResized', [{ id: m.itemId, x: m.rect.x, y: m.rect.y, w: m.rect.w, h: m.rect.h }]);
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

    if (st.trackpad) {
      // Two-finger scroll pans. A pinch arrives as ctrl + wheel and zooms.
      if (e.ctrlKey) zoomAt(sx, sy, Math.exp(-dy * 0.01));
      else panBy(-dx, -dy);
      return;
    }

    if (e.shiftKey) {
      // Shift (or ctrl + shift): left and right. Browsers may report it as deltaX.
      panBy(-(dx || dy), 0);
    } else if (e.ctrlKey) {
      panBy(0, -dy);
    } else {
      zoomAt(sx, sy, Math.exp(-dy * 0.0015));
    }
  }

  // ---- keyboard -------------------------------------------------------------------------

  const selectedIds = () => Array.from(st.selection);

  function selectAll() {
    st.selection = new Set(Array.from(world.querySelectorAll('.block')).map((el) => el.dataset.id));
    syncOverlay();
    notifySelection();
  }

  function onKeyDown(e) {
    if (e.target !== vp) return; // ignore typing inside anything nested later (e.g. text blocks)

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;

    if (key === ' ') {
      e.preventDefault();
      if (!st.space) {
        st.space = true;
        if (!st.mode) vp.dataset.pan = 'ready';
      }
      return;
    }

    if (mod) {
      switch (key.toLowerCase()) {
        case 'z':
          e.preventDefault();
          call(e.shiftKey ? 'OnRedo' : 'OnUndo');
          return;
        case 'y':
          e.preventDefault();
          call('OnRedo');
          return;
        case 'a':
          e.preventDefault();
          selectAll();
          return;
        case 'd':
          e.preventDefault();
          if (st.selection.size) call('OnDuplicate', selectedIds());
          return;
        case '0':
          e.preventDefault();
          setView({ x: 0, y: 0, zoom: 1 });
          return;
        default:
          return;
      }
    }

    if (key === 'Delete' || key === 'Backspace') {
      if (st.selection.size) {
        e.preventDefault();
        call('OnDelete', selectedIds());
      }
      return;
    }

    if (key === 'Escape') {
      if (st.mode) cancelMode();
      else if (st.selection.size) {
        st.selection.clear();
        syncOverlay();
        notifySelection();
      }
      return;
    }

    if (key === 'f' || key === 'F') {
      fit();
      return;
    }

    if (key.startsWith('Arrow') && st.selection.size) {
      e.preventDefault();
      const step = e.shiftKey ? st.gridSize : 1;
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
      call('OnNudged', selectedIds(), dx, dy);
    }
  }

  function onKeyUp(e) {
    if (e.key === ' ') {
      st.space = false;
      if (!st.mode) delete vp.dataset.pan;
    }
  }

  function onBlur() {
    st.space = false;
    if (!st.mode) delete vp.dataset.pan;
  }

  // Temporary until phase 3: double-click empty canvas to drop a sample block.
  function onDblClick(e) {
    // After a press the canvas holds pointer capture, so e.target is the canvas itself.
    // Hit-test by position instead to find what is really under the pointer.
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    if (hit && hit.closest && (hit.closest('.block') || hit.closest('[data-handle]'))) return;
    const w = toWorld(e.clientX, e.clientY);
    call('OnCreateAt', w.x, w.y);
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
  vp.addEventListener('dragstart', onDragStart);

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
      st.trackpad = !!on;
    },

    setSelection(ids) {
      st.selection = new Set(ids);
      syncOverlay();
    },

    /** Called after every Blazor render: re-read block positions and drop vanished selections. */
    refresh() {
      syncOverlay();
    },

    dispose() {
      clearTimeout(viewTimer);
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
      vp.removeEventListener('dragstart', onDragStart);
      if (scaleEl) scaleEl.textContent = '-';
      if (cursorEl) cursorEl.textContent = '-';
    },
  };
}
