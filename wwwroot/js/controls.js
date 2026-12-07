// Folio controls: actions and bindings.
//
// canvas.js no longer asks "is this the Z key?". It asks this module "which action does this
// event mean?" and then does that action. Everything a person can trigger is an ACTION with a
// stable id. A BINDING says which input triggers it. Defaults live here, in one place. A person's
// settings store only what they CHANGED (`overrides`: action id -> list of bindings), so actions
// added later show up with their defaults, and "reset" just deletes the override.
//
// This file has no DOM access, so it can be tested in plain Node.
//
// Binding shapes (all modifier flags are optional and default to false):
//   key:      { type: 'key', code: 'KeyZ', mod, shift, alt }
//   wheel:    { type: 'wheel', mod, shift, alt }
//   pointer:  { type: 'pointer', button: 0|1|2, context: 'any'|'empty'|'block'|'handle',
//               hold: '<action id of a held key action>', mod, shift, alt }
//   modifier: { type: 'modifier', key: 'shift'|'alt'|'mod' }   (a key held DURING a gesture)
//
// `mod` means Ctrl on Windows/Linux and Cmd on Mac (either one counts).
//
// How an event is matched (this is what keeps old behaviour identical):
//   - key:     `mod` must match exactly (so Ctrl+F is never mistaken for F and never steals the
//              browser's shortcut). `shift` and `alt` are "required when set, ignored otherwise".
//   - wheel and pointer: every modifier is "required when set, ignored otherwise".
//   - If several bindings match, the most specific one wins (most modifiers, then a hold, then a
//     context). That is why Ctrl+Shift+Z means redo although Ctrl+Z also matches.
//
// Keys are stored by `event.code` (physical key), with one convenience: a letter key is read by
// the letter the person sees (so Ctrl+Z stays on the key labelled Z on AZERTY or Dvorak). On layouts
// without Latin letters it falls back to the physical position.

const K = (code, o = {}) => ({ type: 'key', code, mod: !!o.mod, shift: !!o.shift, alt: !!o.alt });
const W = (o = {}) => ({ type: 'wheel', mod: !!o.mod, shift: !!o.shift, alt: !!o.alt });
const P = (button, o = {}) => ({
  type: 'pointer',
  button,
  context: o.context || 'any',
  hold: o.hold || null,
  mod: !!o.mod,
  shift: !!o.shift,
  alt: !!o.alt,
});
const M = (key) => ({ type: 'modifier', key });

// group, id, label, kinds a person may bind it to, defaults. `fixed` actions cannot be rebound.
// `trackpad` is the default wheel set used while Trackpad mode is on (replaces the classic set).
export const ACTIONS = [
  // View
  { id: 'view.zoom', group: 'View', label: 'Zoom', kinds: ['wheel'], defaults: [W()], trackpad: [] },
  { id: 'view.zoomPinch', group: 'View', label: 'Zoom (pinch)', kinds: ['wheel'], defaults: [], trackpad: [W({ mod: true })] },
  { id: 'view.panV', group: 'View', label: 'Pan up and down', kinds: ['wheel'], defaults: [W({ mod: true })], trackpad: [] },
  { id: 'view.panH', group: 'View', label: 'Pan left and right', kinds: ['wheel'], defaults: [W({ shift: true }), W({ mod: true, shift: true })], trackpad: [] },
  { id: 'view.panScroll', group: 'View', label: 'Pan (scroll)', kinds: ['wheel'], defaults: [], trackpad: [W()] },
  { id: 'view.panHold', group: 'View', label: 'Hold to pan', kinds: ['key'], hold: true, defaults: [K('Space')] },
  { id: 'view.pan', group: 'View', label: 'Pan by dragging', kinds: ['pointer'], defaults: [P(1), P(0, { hold: 'view.panHold' })] },
  { id: 'view.fit', group: 'View', label: 'Fit view to blocks', kinds: ['key'], defaults: [K('KeyF')] },
  { id: 'view.reset', group: 'View', label: 'Reset view', kinds: ['key'], defaults: [K('Digit0', { mod: true }), K('Numpad0', { mod: true })] },

  // Selection
  { id: 'select.all', group: 'Selection', label: 'Select all', kinds: ['key'], defaults: [K('KeyA', { mod: true })] },
  { id: 'select.marquee', group: 'Selection', label: 'Select by dragging a box', kinds: ['pointer'], defaults: [P(0, { context: 'empty' })] },
  { id: 'select.add', group: 'Selection', label: 'Add to selection (hold)', kinds: ['modifier'], defaults: [M('shift')] },
  { id: 'ui.cancel', group: 'Selection', label: 'Cancel, leave crop, clear selection', kinds: ['key'], fixed: true, defaults: [K('Escape')] },

  // Edit
  { id: 'edit.undo', group: 'Edit', label: 'Undo', kinds: ['key'], defaults: [K('KeyZ', { mod: true })] },
  { id: 'edit.redo', group: 'Edit', label: 'Redo', kinds: ['key'], defaults: [K('KeyZ', { mod: true, shift: true }), K('KeyY', { mod: true })] },
  { id: 'block.duplicate', group: 'Edit', label: 'Duplicate', kinds: ['key'], defaults: [K('KeyD', { mod: true })] },
  { id: 'block.delete', group: 'Edit', label: 'Delete', kinds: ['key'], defaults: [K('Delete'), K('Backspace')] },

  // Arrange
  { id: 'block.move', group: 'Arrange', label: 'Move by dragging', kinds: ['pointer'], defaults: [P(0, { context: 'block' })] },
  { id: 'block.resize', group: 'Arrange', label: 'Resize or rotate by dragging a handle', kinds: ['pointer'], defaults: [P(0, { context: 'handle' })] },
  { id: 'snap.toggle', group: 'Arrange', label: 'Flip snapping (hold while dragging)', kinds: ['modifier'], defaults: [M('alt')] },
  { id: 'resize.free', group: 'Arrange', label: 'Resize freely (hold while dragging a corner)', kinds: ['modifier'], defaults: [M('shift')] },
  { id: 'rotate.snap', group: 'Arrange', label: 'Snap rotation to 15 degrees (hold)', kinds: ['modifier'], defaults: [M('shift')] },
  { id: 'block.flipH', group: 'Arrange', label: 'Flip horizontally', kinds: ['key'], defaults: [K('KeyH', { shift: true })] },
  { id: 'block.flipV', group: 'Arrange', label: 'Flip vertically', kinds: ['key'], defaults: [K('KeyV', { shift: true })] },
  { id: 'block.nudgeLeft', group: 'Arrange', label: 'Nudge left 1 px', kinds: ['key'], defaults: [K('ArrowLeft')] },
  { id: 'block.nudgeRight', group: 'Arrange', label: 'Nudge right 1 px', kinds: ['key'], defaults: [K('ArrowRight')] },
  { id: 'block.nudgeUp', group: 'Arrange', label: 'Nudge up 1 px', kinds: ['key'], defaults: [K('ArrowUp')] },
  { id: 'block.nudgeDown', group: 'Arrange', label: 'Nudge down 1 px', kinds: ['key'], defaults: [K('ArrowDown')] },
  { id: 'block.nudgeGridLeft', group: 'Arrange', label: 'Nudge left one grid cell', kinds: ['key'], defaults: [K('ArrowLeft', { shift: true })] },
  { id: 'block.nudgeGridRight', group: 'Arrange', label: 'Nudge right one grid cell', kinds: ['key'], defaults: [K('ArrowRight', { shift: true })] },
  { id: 'block.nudgeGridUp', group: 'Arrange', label: 'Nudge up one grid cell', kinds: ['key'], defaults: [K('ArrowUp', { shift: true })] },
  { id: 'block.nudgeGridDown', group: 'Arrange', label: 'Nudge down one grid cell', kinds: ['key'], defaults: [K('ArrowDown', { shift: true })] },

  // Text
  { id: 'text.edit', group: 'Text', label: 'Edit selected text (also leaves crop mode)', kinds: ['key'], defaults: [K('Enter'), K('NumpadEnter')] },

  // Fixed for now (shown in help lists, not rebindable yet): double-click and right-click.
  { id: 'text.create', group: 'Text', label: 'New text note (double-click empty space)', kinds: [], fixed: true, defaults: [] },
  { id: 'menu.open', group: 'Selection', label: 'Context menu (right-click)', kinds: [], fixed: true, defaults: [] },
];

const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));
const MODIFIER_KEYS = new Set(['shift', 'alt', 'mod']);
const CONTEXTS = new Set(['any', 'empty', 'block', 'handle']);

export const actionInfo = (id) => BY_ID.get(id) || null;

/** Plain copy of a binding with every field present, or null if it is not valid for `kinds`. */
export function normalizeBinding(b, kinds) {
  if (!b || typeof b !== 'object' || !kinds.includes(b.type)) return null;
  const flags = { mod: b.mod === true, shift: b.shift === true, alt: b.alt === true };
  switch (b.type) {
    case 'key':
      return typeof b.code === 'string' && b.code.length > 0 && b.code.length <= 32 ? { type: 'key', code: b.code, ...flags } : null;
    case 'wheel':
      return { type: 'wheel', ...flags };
    case 'pointer': {
      if (![0, 1, 2].includes(b.button)) return null;
      const context = CONTEXTS.has(b.context) ? b.context : 'any';
      const hold = typeof b.hold === 'string' && BY_ID.get(b.hold)?.hold ? b.hold : null;
      return { type: 'pointer', button: b.button, context, hold, ...flags };
    }
    case 'modifier':
      return MODIFIER_KEYS.has(b.key) ? { type: 'modifier', key: b.key } : null;
    default:
      return null;
  }
}

/** Parse, validate and normalize a person's overrides. Returns a Map of action id -> bindings. */
export function cleanOverrides(input) {
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = input.trim() ? JSON.parse(input) : null;
    } catch {
      obj = null;
    }
  }
  const next = new Map();
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [id, list] of Object.entries(obj)) {
      const a = BY_ID.get(id);
      if (!a || a.fixed || !Array.isArray(list)) continue;
      next.set(id, list.map((b) => normalizeBinding(b, a.kinds)).filter(Boolean));
    }
  }
  return next;
}

/** The letter a person sees on the key, or the physical code when there is no Latin letter. */
export function physicalCode(e) {
  const k = e.key;
  if (typeof k === 'string' && k.length === 1 && /[a-z]/i.test(k)) return 'Key' + k.toUpperCase();
  return e.code;
}

const isMod = (e) => !!(e.ctrlKey || e.metaKey);

export function createControls() {
  let trackpad = false;
  let overrides = new Map(); // action id -> normalized bindings
  let table = []; // flat list of { action, binding } for the current mode

  function bindingsFor(id) {
    const a = BY_ID.get(id);
    if (!a) return [];
    if (!a.fixed && overrides.has(id)) return overrides.get(id);
    return trackpad && a.trackpad ? a.trackpad : a.defaults;
  }

  function rebuild() {
    table = [];
    for (const a of ACTIONS) for (const binding of bindingsFor(a.id)) table.push({ action: a.id, binding });
  }

  // Higher wins. Modifiers count most, then a held key, then a specific context.
  const score = (b) => (b.mod ? 1 : 0) * 10 + (b.shift ? 1 : 0) * 10 + (b.alt ? 1 : 0) * 10 + (b.hold ? 5 : 0) + (b.context && b.context !== 'any' ? 1 : 0);

  function best(candidates) {
    let top = null;
    let topScore = -1;
    for (const c of candidates) {
      const s = score(c.binding);
      if (s > topScore) {
        top = c;
        topScore = s;
      }
    }
    return top ? top.action : null;
  }

  rebuild();

  return {
    /** Trackpad mode swaps the default wheel set (scroll pans, pinch zooms). */
    setTrackpad(on) {
      trackpad = !!on;
      rebuild();
    },

    /**
     * Apply a person's changes. `input` is an object { actionId: [binding, ...] } or its JSON text.
     * Unknown actions, fixed actions and invalid bindings are dropped. An empty list unbinds an
     * action. Passing null, '' or nothing clears every override (all defaults).
     */
    setOverrides(input) {
      const next = cleanOverrides(input);
      overrides = next;
      rebuild();
    },

    /** Current bindings of an action (defaults or the person's override). */
    bindingsFor,

    /** Which key action does this keydown mean? Returns an action id or null. */
    matchKey(e) {
      const code = physicalCode(e);
      const mod = isMod(e);
      return best(
        table.filter(({ binding: b }) => b.type === 'key' && b.code === code && b.mod === mod && (!b.shift || e.shiftKey) && (!b.alt || e.altKey)),
      );
    },

    /** Does this key (from a keyup) release a held key action? Modifiers are ignored on release. */
    isHoldKey(e, actionId) {
      const code = physicalCode(e);
      return bindingsFor(actionId).some((b) => b.type === 'key' && b.code === code);
    },

    /** Which wheel action does this event mean? */
    matchWheel(e) {
      const mod = isMod(e);
      return best(table.filter(({ binding: b }) => b.type === 'wheel' && (!b.mod || mod) && (!b.shift || e.shiftKey) && (!b.alt || e.altKey)));
    },

    /**
     * Which pointer action does this press mean? `context` is what is under the pointer
     * ('empty', 'block' or 'handle'); `held` is a Set of held key action ids (e.g. 'view.panHold').
     */
    matchPointer(e, context, held) {
      const mod = isMod(e);
      return best(
        table.filter(
          ({ binding: b }) =>
            b.type === 'pointer' &&
            b.button === e.button &&
            (b.context === 'any' || b.context === context) &&
            (!b.hold || (held && held.has(b.hold))) &&
            (!b.mod || mod) &&
            (!b.shift || e.shiftKey) &&
            (!b.alt || e.altKey),
        ),
      );
    },

    /** Is the modifier bound to `actionId` held in this event? (e.g. 'snap.toggle' -> Alt) */
    modifier(actionId, e) {
      return bindingsFor(actionId).some((b) => b.type === 'modifier' && (b.key === 'mod' ? isMod(e) : b.key === 'shift' ? !!e.shiftKey : !!e.altKey));
    },

    /** Which key actions are "hold" actions (Space to pan). */
    holdActions: ACTIONS.filter((a) => a.hold).map((a) => a.id),
  };
}


// ============================================================================================
// Describing, labelling and changing bindings. Used by the settings dialog (through
// controls-ui.js). Still no DOM: everything here takes and returns plain data.
// ============================================================================================

const PUNCT_CODES = new Set(['Minus', 'Equal', 'Comma', 'Period', 'Slash', 'Backslash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backquote', 'IntlBackslash']);
const KEY_NAMES = {
  Space: 'Space', Escape: 'Esc', Delete: 'Delete', Backspace: 'Backspace', Enter: 'Enter', NumpadEnter: 'Num Enter', Tab: 'Tab',
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'Page up', PageDown: 'Page down', Home: 'Home', End: 'End', Insert: 'Insert',
  Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`',
};

/** Friendly name of a stored key code. `layout` is an optional { code: character } map (punctuation only). */
export function keyLabel(code, layout) {
  if (PUNCT_CODES.has(code) && layout && typeof layout[code] === 'string' && layout[code].length === 1) return layout[code];
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1]; // stored by the letter the person sees, so no layout lookup
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(\d)$/.exec(code);
  if (m) return 'Num ' + m[1];
  return code;
}

const modParts = (b, mac) => [b.mod ? (mac ? 'Cmd' : 'Ctrl') : null, b.alt ? 'Alt' : null, b.shift ? 'Shift' : null].filter(Boolean);
const CONTEXT_TEXT = { empty: ' on empty space', block: ' on a block', handle: ' on a handle' };
const BUTTON_TEXT = ['Left', 'Middle', 'Right'];

/**
 * Text for a binding, such as "Ctrl+Shift+Z", "Ctrl + wheel" or "Middle drag".
 * opts: { mac, layout, holdText(actionId) }
 */
export function formatBinding(b, opts = {}) {
  const mods = modParts(b, !!opts.mac);
  switch (b.type) {
    case 'key':
      return [...mods, keyLabel(b.code, opts.layout)].join('+');
    case 'wheel':
      return mods.length ? mods.join(' + ') + ' + wheel' : 'Wheel';
    case 'pointer': {
      const lead = [...mods];
      if (b.hold) lead.push(opts.holdText ? opts.holdText(b.hold) || 'a held key' : 'a held key');
      const button = BUTTON_TEXT[b.button] || 'Button ' + b.button;
      const text = lead.length ? lead.join(' + ') + ' + ' + button.toLowerCase() + ' drag' : button + ' drag';
      return text + (CONTEXT_TEXT[b.context] || '');
    }
    case 'modifier':
      return b.key === 'mod' ? (opts.mac ? 'Cmd' : 'Ctrl') : b.key === 'alt' ? 'Alt' : 'Shift';
    default:
      return '';
  }
}

function controlsFor(overrides, trackpad) {
  const c = createControls();
  c.setTrackpad(!!trackpad);
  c.setOverrides(overrides);
  return c;
}

function fmtWith(c, opts) {
  return {
    ...opts,
    holdText: (id) => {
      const first = c.bindingsFor(id)[0];
      return first ? formatBinding(first, { ...opts, holdText: undefined }) : '';
    },
  };
}

/** Everything the dialog shows: groups of actions with their current bindings as text. */
export function describeControls(overrides, opts = {}) {
  const c = controlsFor(overrides, opts.trackpad);
  const changed = cleanOverrides(overrides);
  const fmt = fmtWith(c, opts);
  const groups = [];
  for (const a of ACTIONS) {
    let g = groups.find((x) => x.name === a.group);
    if (!g) groups.push((g = { name: a.group, rows: [] }));
    const list = c.bindingsFor(a.id);
    const otherModeHasDefaults = a.kinds.includes('wheel') && (opts.trackpad ? a.defaults.length > 0 : (a.trackpad || []).length > 0);
    g.rows.push({
      id: a.id,
      label: a.label,
      kinds: a.kinds,
      rebindable: !a.fixed && a.kinds.length > 0,
      changed: changed.has(a.id),
      note: a.fixed ? (a.kinds.length ? 'Always on' : 'Fixed for now') : list.length === 0 && otherModeHasDefaults ? (opts.trackpad ? 'Not used in trackpad mode' : 'Only used in trackpad mode') : '',
      bindings: list.map((b, index) => ({ index, text: formatBinding(b, fmt) })),
    });
  }
  // Fixed rows show what they are always bound to, as plain text.
  const fixedText = { 'ui.cancel': 'Esc', 'text.create': 'Double-click', 'menu.open': 'Right-click' };
  for (const g of groups) for (const r of g.rows) if (r.bindings.length === 0 && fixedText[r.id]) r.bindings.push({ index: 0, text: fixedText[r.id] });
  return groups;
}

/** { actionId: "Ctrl+Z" } for the first binding of every action. Used for menu and tooltip text. */
export function shortcutLabels(overrides, opts = {}) {
  const c = controlsFor(overrides, opts.trackpad);
  const fmt = fmtWith(c, opts);
  const out = {};
  for (const a of ACTIONS) {
    const first = c.bindingsFor(a.id)[0];
    if (first) out[a.id] = formatBinding(first, fmt);
  }
  out['ui.cancel'] = 'Esc';
  return out;
}

const flagsOf = (b) => ({ mod: !!b.mod, shift: !!b.shift, alt: !!b.alt });
const sameFlags = (x, y) => x.mod === y.mod && x.shift === y.shift && x.alt === y.alt;
const MODIFIER_OVERLAP = [['snap.toggle', 'resize.free'], ['snap.toggle', 'select.add']];
const modifiersOverlap = (p, q) => MODIFIER_OVERLAP.some(([x, y]) => (x === p && y === q) || (x === q && y === p));

/** Are two bindings the same trigger, so that both on different actions would clash? */
export function sameBinding(b1, b2) {
  if (b1.type !== b2.type) return false;
  switch (b1.type) {
    case 'key':
      return b1.code === b2.code && sameFlags(flagsOf(b1), flagsOf(b2));
    case 'wheel':
      return sameFlags(flagsOf(b1), flagsOf(b2));
    case 'pointer':
      return b1.button === b2.button && (b1.hold || null) === (b2.hold || null) && sameFlags(flagsOf(b1), flagsOf(b2));
    case 'modifier':
      return b1.key === b2.key;
    default:
      return false;
  }
}

function clashes(b1, id1, b2, id2) {
  if (!sameBinding(b1, b2)) return false;
  if (b1.type === 'pointer') return b1.context === 'any' || b2.context === 'any' || b1.context === b2.context;
  if (b1.type === 'modifier') return modifiersOverlap(id1, id2);
  return true;
}

// Shortcuts the browser keeps for itself (the page often never sees them).
const RESERVED = [
  ['KeyW', { mod: true }], ['KeyT', { mod: true }], ['KeyN', { mod: true }], ['KeyQ', { mod: true }], ['KeyR', { mod: true }], ['KeyL', { mod: true }],
  ['KeyN', { mod: true, shift: true }], ['KeyT', { mod: true, shift: true }], ['KeyW', { mod: true, shift: true }], ['Tab', { mod: true }],
  ['PageUp', { mod: true }], ['PageDown', { mod: true }], ['F4', { alt: true }], ['F5', {}], ['F11', {}], ['F12', {}],
];

export function reservedWarning(b) {
  if (b.type !== 'key') return null;
  const hit = RESERVED.some(([code, f]) => code === b.code && sameFlags({ mod: !!f.mod, shift: !!f.shift, alt: !!f.alt }, flagsOf(b)));
  return hit ? 'Your browser keeps this shortcut for itself, so Folio may never see it.' : null;
}

export function serializeOverrides(map) {
  const obj = {};
  for (const [id, list] of map) obj[id] = list;
  return map.size ? JSON.stringify(obj) : '';
}

const sameList = (x, y) => x.length === y.length && x.every((b, i) => JSON.stringify(b) === JSON.stringify(y[i]));

// Set one action's list in a copy of the overrides. A list equal to the defaults is not stored.
function withList(map, a, list, trackpad) {
  const next = new Map(map);
  const defaults = (trackpad && a.trackpad ? a.trackpad : a.defaults).map((b) => normalizeBinding(b, a.kinds));
  if (sameList(list, defaults)) next.delete(a.id);
  else next.set(a.id, list);
  return next;
}

function adapt(binding, a) {
  const b = { ...binding };
  if (b.type === 'pointer') {
    b.hold = null;
    b.context = a.defaults.find((d) => d.type === 'pointer')?.context || 'any';
  }
  return normalizeBinding(b, a.kinds);
}

/**
 * Plan assigning `binding` to an action. `index` is the chip being replaced, or -1 to add another.
 * Returns JSON-ready data:
 *   { status: 'ok',       overrides }                          applied as is
 *   { status: 'warn',     overrides, message }                 works, but the browser may keep it
 *   { status: 'conflict', overrides, swapOverrides|null, message, conflicts: [{id,label,text}] }
 *   { status: 'refused',  message }
 * `overrides` is always the result of "replace" (other actions lose the clashing binding).
 */
export function planBinding(overrides, actionId, binding, index = -1, opts = {}) {
  const refused = (message) => ({ status: 'refused', message });
  const a = BY_ID.get(actionId);
  if (!a || a.fixed || !a.kinds.length) return refused('This control cannot be changed.');

  const given = binding && typeof binding === 'object' ? { ...binding } : null;
  if (given && given.type === 'pointer' && !given.context) given.context = a.defaults.find((d) => d.type === 'pointer')?.context || 'any';
  const b = normalizeBinding(given, a.kinds);
  if (!b) return refused('That input cannot be used for this action.');
  if (b.type === 'key' && b.code === 'Escape') return refused('Esc always cancels, so it cannot be used for anything else.');

  const c = controlsFor(overrides, opts.trackpad);
  const fmt = fmtWith(c, opts);
  const map = cleanOverrides(overrides);
  const mine = c.bindingsFor(actionId).map((x) => ({ ...x }));
  const old = index >= 0 && index < mine.length ? mine[index] : null;

  if (mine.some((x, i) => i !== index && sameBinding(x, b))) return refused('That input is already assigned to this action.');
  if (mine.length >= 4 && !old) return refused('An action can have up to four inputs. Remove one first.');

  const next = old ? mine.map((x, i) => (i === index ? b : x)) : [...mine, b];

  // Which other actions already use this input?
  const found = new Map(); // id -> indexes
  for (const o of ACTIONS) {
    if (o.id === actionId) continue;
    c.bindingsFor(o.id).forEach((x, i) => {
      if (clashes(b, actionId, x, o.id)) found.set(o.id, [...(found.get(o.id) || []), i]);
    });
  }

  let replaced = withList(map, a, next, opts.trackpad);
  for (const [id, idxs] of found) {
    const o = BY_ID.get(id);
    if (o.fixed) continue;
    const list = c.bindingsFor(id).filter((_, i) => !idxs.includes(i));
    replaced = withList(replaced, o, list, opts.trackpad);
  }
  const overridesOut = serializeOverrides(replaced);
  const warning = reservedWarning(b);

  if (found.size === 0) return warning ? { status: 'warn', overrides: overridesOut, message: warning } : { status: 'ok', overrides: overridesOut };

  const conflicts = [...found].map(([id, idxs]) => ({ id, label: BY_ID.get(id).label, text: formatBinding(c.bindingsFor(id)[idxs[0]], fmt) }));

  // Swap: the other action gets the input we are giving up. Only for a single clash with a valid input.
  let swapOverrides = null;
  if (old && found.size === 1) {
    const [[id, idxs]] = [...found];
    const o = BY_ID.get(id);
    const given = adapt(old, o);
    if (given) {
      const cur = c.bindingsFor(id);
      const list = cur.filter((_, i) => !idxs.includes(i));
      if (!list.some((x) => sameBinding(x, given))) list.push(given);
      swapOverrides = serializeOverrides(withList(withList(map, a, next, opts.trackpad), o, list, opts.trackpad));
    }
  }

  const names = conflicts.map((x) => x.label).join(' and ');
  const lead = `${formatBinding(b, fmt)} is already used by ${names}.`;
  const tail = swapOverrides ? ` Swap gives ${names} the input you are replacing. Replace leaves ${names} with one less.` : ` Replace takes it from ${names}.`;
  return { status: 'conflict', overrides: overridesOut, swapOverrides, message: lead + tail + (warning ? ' ' + warning : ''), conflicts };
}

/** Remove one input from an action. Returns the new overrides text. */
export function removeBinding(overrides, actionId, index, opts = {}) {
  const a = BY_ID.get(actionId);
  if (!a || a.fixed) return serializeOverrides(cleanOverrides(overrides));
  const c = controlsFor(overrides, opts.trackpad);
  const list = c.bindingsFor(actionId).filter((_, i) => i !== index);
  return serializeOverrides(withList(cleanOverrides(overrides), a, list, opts.trackpad));
}

/** Put one action back to its defaults. Returns the new overrides text. */
export function resetAction(overrides, actionId) {
  const map = cleanOverrides(overrides);
  map.delete(actionId);
  return serializeOverrides(map);
}

/** Validate and tidy saved overrides. Returns the text to store ('' when nothing is changed). */
export function sanitizeOverrides(input) {
  return serializeOverrides(cleanOverrides(input));
}
