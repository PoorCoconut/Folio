// Browser side of the settings dialog's Controls tab.
//
// The logic (describe, plan, remove, reset) lives in controls.js and is plain data in, plain data out.
// This file adds the two things that need the browser: reading the keyboard layout, and "listening"
// for the next key, click or scroll when someone presses Change.
//
// Every function takes and returns text (JSON), so the C# side stays thin.

import { describeControls, planBinding, removeBinding, resetAction, shortcutLabels, sanitizeOverrides, physicalCode } from './controls.js';

const parse = (text) => {
  try {
    return text && String(text).trim() ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};

const isMac = () => /mac|iphone|ipad/i.test(navigator.platform || '');

let layoutPromise = null;
/** { code: character } for punctuation keys, when the browser can say (Chromium can). */
function layout() {
  if (!layoutPromise) {
    layoutPromise = (async () => {
      try {
        const map = await navigator.keyboard.getLayoutMap();
        return Object.fromEntries(map.entries());
      } catch {
        return {};
      }
    })();
  }
  return layoutPromise;
}

const options = async (trackpad) => ({ trackpad: !!trackpad, mac: isMac(), layout: await layout() });

export async function describe(overrides, trackpad) {
  return JSON.stringify(describeControls(parse(overrides), await options(trackpad)));
}

export async function labels(overrides) {
  return JSON.stringify(shortcutLabels(parse(overrides), await options(false)));
}

export async function plan(overrides, actionId, binding, index, trackpad) {
  return JSON.stringify(planBinding(parse(overrides), actionId, parse(binding), index, await options(trackpad)));
}

export async function remove(overrides, actionId, index, trackpad) {
  return removeBinding(parse(overrides), actionId, index, { trackpad: !!trackpad });
}

export function reset(overrides, actionId) {
  return resetAction(parse(overrides), actionId);
}

export function sanitize(overrides) {
  return sanitizeOverrides(parse(overrides));
}

// ---- listening for the next input --------------------------------------------------------------

const HINTS = {
  key: 'press a key or key combination',
  wheel: 'scroll the wheel (hold Ctrl, Shift or Alt if you want)',
  pointer: 'click a mouse button (hold Ctrl, Shift or Alt if you want)',
  modifier: 'press Shift, Alt or Ctrl on its own',
};

const MODIFIER_CODES = { Shift: 'shift', Alt: 'alt', Control: 'mod', Meta: 'mod' };

/**
 * Wait for the next key, click or scroll that fits `kinds`. Resolves with the binding as JSON text,
 * or null if cancelled (Esc, or the Cancel button). While listening nothing else on the page reacts.
 */
export function capture(kinds, label) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'capture-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Listening for a new input');
    overlay.tabIndex = -1;

    const box = document.createElement('div');
    box.className = 'capture-box';
    const title = document.createElement('p');
    title.className = 'capture-title';
    title.textContent = `New input for "${label}"`;
    const hint = document.createElement('p');
    hint.className = 'capture-hint';
    const wanted = kinds.map((k) => HINTS[k]).filter(Boolean);
    hint.textContent = (wanted.length ? wanted[0].charAt(0).toUpperCase() + wanted[0].slice(1) + (wanted.length > 1 ? ', or ' + wanted.slice(1).join(', or ') : '') : 'Nothing can be assigned here') + '. Esc cancels.';
    const cancel = document.createElement('button');
    cancel.className = 'btn';
    cancel.type = 'button';
    cancel.dataset.cancel = 'true';
    cancel.textContent = 'Cancel';
    box.append(title, hint, cancel);
    overlay.append(box);

    const previous = document.activeElement;

    function finish(binding) {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', swallow, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('pointerup', swallow, true);
      window.removeEventListener('click', swallow, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('contextmenu', swallow, true);
      overlay.remove();
      if (previous && previous.focus) previous.focus({ preventScroll: true });
      resolve(binding ? JSON.stringify(binding) : null);
    }

    const stop = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const swallow = (e) => stop(e);
    const mods = (e) => ({ mod: !!(e.ctrlKey || e.metaKey), shift: !!e.shiftKey, alt: !!e.altKey });

    function onKey(e) {
      stop(e);
      if (e.repeat) return;
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) return finish(null);
      const lone = MODIFIER_CODES[e.key];
      if (lone) {
        if (kinds.includes('modifier')) finish({ type: 'modifier', key: lone });
        return; // a modifier on its own is just the start of a combination
      }
      if (kinds.includes('key')) finish({ type: 'key', code: physicalCode(e), ...mods(e) });
    }

    function onPointer(e) {
      if (e.target.closest && e.target.closest('[data-cancel]')) {
        stop(e);
        return finish(null);
      }
      stop(e);
      if (kinds.includes('pointer')) finish({ type: 'pointer', button: e.button, ...mods(e) });
    }

    function onWheel(e) {
      stop(e);
      if (kinds.includes('wheel')) finish({ type: 'wheel', ...mods(e) });
    }

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', swallow, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('pointerup', swallow, true);
    window.addEventListener('click', swallow, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('contextmenu', swallow, true);

    document.body.append(overlay);
    overlay.focus({ preventScroll: true });
  });
}
