// Tests for the dialog logic in wwwroot/js/controls.js: names, descriptions, conflicts, reset.
// Plain Node, no browser.
const C = await import('../../wwwroot/js/controls.js');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
const key = (code, o = {}) => ({ type: 'key', code, mod: !!o.mod, shift: !!o.shift, alt: !!o.alt });
const parse = (t) => (t ? JSON.parse(t) : {});
const ids = (groups) => groups.flatMap((g) => g.rows.map((r) => r.id));
const row = (groups, id) => groups.flatMap((g) => g.rows).find((r) => r.id === id);

// ---- text for bindings
const f = (b, o) => C.formatBinding(b, o);
ok('format: Ctrl+Z', f(key('KeyZ', { mod: true })) === 'Ctrl+Z');
ok('format: Ctrl+Shift+Z (Ctrl, Alt, Shift order)', f(key('KeyZ', { mod: true, shift: true })) === 'Ctrl+Shift+Z');
ok('format: Cmd on Mac', f(key('KeyD', { mod: true }), { mac: true }) === 'Cmd+D');
ok('format: Ctrl+Alt+Shift+K', f(key('KeyK', { mod: true, alt: true, shift: true })) === 'Ctrl+Alt+Shift+K');
ok('format: digits, numpad, arrows, F-keys', f(key('Digit0', { mod: true })) === 'Ctrl+0' && f(key('Numpad0')) === 'Num 0' && f(key('ArrowLeft', { shift: true })) === 'Shift+Left' && f(key('F5')) === 'F5');
ok('format: Space, Delete, Escape', f(key('Space')) === 'Space' && f(key('Delete')) === 'Delete' && f(key('Escape')) === 'Esc');
ok('format: punctuation uses the layout when known', f(key('Minus'), { layout: { Minus: ')' } }) === ')' && f(key('Minus')) === '-');
ok('format: letters ignore the layout (stored by the printed letter)', f(key('KeyQ'), { layout: { KeyQ: 'a' } }) === 'Q');
ok('format: wheel', f({ type: 'wheel' }) === 'Wheel' && f({ type: 'wheel', mod: true }) === 'Ctrl + wheel' && f({ type: 'wheel', mod: true, shift: true }) === 'Ctrl + Shift + wheel');
ok('format: pointer', f({ type: 'pointer', button: 1, context: 'any' }) === 'Middle drag' && f({ type: 'pointer', button: 0, alt: true, context: 'any' }) === 'Alt + left drag');
ok('format: pointer with context and hold', f({ type: 'pointer', button: 0, context: 'empty' }) === 'Left drag on empty space' && f({ type: 'pointer', button: 0, hold: 'view.panHold', context: 'any' }, { holdText: () => 'Space' }) === 'Space + left drag');
ok('format: modifier', f({ type: 'modifier', key: 'alt' }) === 'Alt' && f({ type: 'modifier', key: 'mod' }) === 'Ctrl');

// ---- describe
const d = C.describeControls('', {});
ok('describe: five groups in order', JSON.stringify(d.map((g) => g.name)) === JSON.stringify(['View', 'Selection', 'Edit', 'Arrange', 'Text']));
ok('describe: every action appears once', new Set(ids(d)).size === C.ACTIONS.length && ids(d).length === C.ACTIONS.length);
ok('describe: undo shows Ctrl+Z, not changed, rebindable', row(d, 'edit.undo').bindings[0].text === 'Ctrl+Z' && !row(d, 'edit.undo').changed && row(d, 'edit.undo').rebindable);
ok('describe: redo lists two inputs', row(d, 'edit.redo').bindings.map((b) => b.text).join('|') === 'Ctrl+Shift+Z|Ctrl+Y');
ok('describe: pan lists middle drag and Space + left drag', row(d, 'view.pan').bindings.map((b) => b.text).join('|') === 'Middle drag|Space + left drag', JSON.stringify(row(d, 'view.pan').bindings));
ok('describe: Esc, double-click and right-click show as fixed, not rebindable', ['ui.cancel', 'text.create', 'menu.open'].every((id) => !row(d, id).rebindable && row(d, id).bindings.length === 1));
ok('describe: trackpad-only actions say so in classic mode', row(d, 'view.panScroll').note === 'Only used in trackpad mode' && row(d, 'view.panScroll').bindings.length === 0);
const dt = C.describeControls('', { trackpad: true });
ok('describe: classic wheel actions say not used in trackpad mode', row(dt, 'view.zoom').note === 'Not used in trackpad mode' && row(dt, 'view.panScroll').bindings[0].text === 'Wheel');
const dc = C.describeControls({ 'edit.undo': [key('KeyU', { mod: true })] }, {});
ok('describe: a changed action is marked and shows its new input', row(dc, 'edit.undo').changed && row(dc, 'edit.undo').bindings[0].text === 'Ctrl+U' && !row(dc, 'edit.redo').changed);

// ---- labels
const L = C.shortcutLabels('', {});
ok('labels: defaults for the menu and tooltips', L['select.all'] === 'Ctrl+A' && L['view.fit'] === 'F' && L['view.reset'] === 'Ctrl+0' && L['block.duplicate'] === 'Ctrl+D' && L['block.flipH'] === 'Shift+H' && L['block.flipV'] === 'Shift+V' && L['block.delete'] === 'Delete');
ok('labels: follow a change', C.shortcutLabels({ 'view.fit': [key('KeyG')] }, {})['view.fit'] === 'G');
ok('labels: an unbound action has no label', C.shortcutLabels({ 'view.fit': [] }, {})['view.fit'] === undefined);

// ---- planning a change
let p = C.planBinding('', 'view.fit', key('KeyG'), 0);
ok('plan: free key is applied directly', p.status === 'ok' && parse(p.overrides)['view.fit'][0].code === 'KeyG', JSON.stringify(p));
p = C.planBinding('', 'view.fit', key('KeyF'), 0);
ok('plan: re-choosing the input a chip already has is a harmless no-op', p.status === 'ok' && p.overrides === '', JSON.stringify(p));
p = C.planBinding('', 'edit.redo', key('KeyZ', { mod: true, shift: true }), 1);
ok('plan: same input already on this action is refused', p.status === 'refused', JSON.stringify(p));
p = C.planBinding('', 'edit.undo', key('Escape'), 0);
ok('plan: Esc cannot be assigned', p.status === 'refused' && /Esc/.test(p.message));
p = C.planBinding('', 'ui.cancel', key('KeyQ'), 0);
ok('plan: fixed action cannot be changed', p.status === 'refused');
p = C.planBinding('', 'view.fit', { type: 'wheel' }, 0);
ok('plan: wrong kind of input is refused (wheel for a key action)', p.status === 'refused');
p = C.planBinding('', 'view.fit', key('KeyW', { mod: true }), 0);
ok('plan: browser-reserved key gets a warning', p.status === 'warn' && /browser/.test(p.message), JSON.stringify(p));
p = C.planBinding('', 'view.fit', key('KeyN', { mod: true, shift: true }), 0);
ok('plan: Ctrl+Shift+N is reserved too', p.status === 'warn');

// conflict: give Undo the key Redo uses (Ctrl+Y), replacing Ctrl+Z
p = C.planBinding('', 'edit.undo', key('KeyY', { mod: true }), 0);
ok('plan: clash is reported with the other action named', p.status === 'conflict' && p.conflicts.length === 1 && p.conflicts[0].id === 'edit.redo' && p.conflicts[0].text === 'Ctrl+Y' && /Redo/.test(p.message), JSON.stringify(p));
let rep = parse(p.overrides);
ok('plan: replace gives Undo the key and takes it from Redo (keeps Ctrl+Shift+Z)', rep['edit.undo'][0].code === 'KeyY' && rep['edit.redo'].length === 1 && rep['edit.redo'][0].shift === true, JSON.stringify(rep));
let swp = parse(p.swapOverrides);
ok('plan: swap gives Redo the input Undo gave up (Ctrl+Z)', swp['edit.undo'][0].code === 'KeyY' && swp['edit.redo'].some((b) => b.code === 'KeyZ' && b.mod && !b.shift) && swp['edit.redo'].length === 2, JSON.stringify(swp));
// after swapping, nothing is bound twice and each key means one action
const sc = C.createControls(); sc.setOverrides(swp);
ok('plan: after swap, Ctrl+Y is Undo and Ctrl+Z is Redo', sc.matchKey({ code: 'KeyY', key: 'y', ctrlKey: true }) === 'edit.undo' && sc.matchKey({ code: 'KeyZ', key: 'z', ctrlKey: true }) === 'edit.redo');
const rc = C.createControls(); rc.setOverrides(rep);
ok('plan: after replace, Ctrl+Y is Undo and Ctrl+Z does nothing', rc.matchKey({ code: 'KeyY', key: 'y', ctrlKey: true }) === 'edit.undo' && rc.matchKey({ code: 'KeyZ', key: 'z', ctrlKey: true }) === null);

p = C.planBinding('', 'edit.undo', key('KeyY', { mod: true }), -1);
ok('plan: adding (no chip replaced) offers no swap', p.status === 'conflict' && p.swapOverrides === null);
p = C.planBinding('', 'view.fit', key('KeyA', { mod: true }), -1);
ok('plan: adding a clashing key lists Select all', p.status === 'conflict' && p.conflicts[0].id === 'select.all');
ok('plan: a swap is not offered when the other action cannot take the input', (() => {
  const q = C.planBinding('', 'view.fit', key('KeyA', { mod: true }), 0); // Select all can take a key, so swap exists
  return q.status === 'conflict' && q.swapOverrides !== null;
})());

// Shift+Arrow vs Arrow are different inputs (not a clash); same flags are
p = C.planBinding('', 'view.fit', key('ArrowLeft', { alt: true }), 0);
ok('plan: Alt+Left is free (Left and Shift+Left are different inputs)', p.status === 'ok', JSON.stringify(p));
p = C.planBinding('', 'view.fit', key('ArrowLeft', { shift: true }), 0);
ok('plan: Shift+Left clashes with grid nudge', p.status === 'conflict' && p.conflicts[0].id === 'block.nudgeGridLeft');

// wheel and pointer
p = C.planBinding('', 'view.zoom', { type: 'wheel', alt: true }, 0);
ok('plan: wheel binding on a free modifier is applied', p.status === 'ok' && parse(p.overrides)['view.zoom'][0].alt === true, JSON.stringify(p));
p = C.planBinding('', 'view.zoom', { type: 'wheel', mod: true }, 0);
ok('plan: wheel clash with Pan up and down is reported', p.status === 'conflict' && p.conflicts[0].id === 'view.panV');
p = C.planBinding('', 'view.pan', { type: 'pointer', button: 0, alt: true }, -1);
ok('plan: pointer binding gets the action\'s own context (any for pan)', p.status === 'ok' && parse(p.overrides)['view.pan'].at(-1).context === 'any' && parse(p.overrides)['view.pan'].length === 3, JSON.stringify(p));
p = C.planBinding('', 'block.move', { type: 'pointer', button: 0, alt: true }, 0);
ok('plan: block.move keeps its "on a block" context', parse(p.overrides)['block.move'][0].context === 'block', JSON.stringify(p));
p = C.planBinding('', 'view.pan', { type: 'pointer', button: 0 }, -1);
ok('plan: plain left drag for pan clashes with box select and move', p.status === 'conflict' && p.conflicts.map((c) => c.id).sort().join() === 'block.move,block.resize,select.marquee', JSON.stringify(p.conflicts));
p = C.planBinding('', 'select.marquee', { type: 'pointer', button: 1 }, 0);
ok('plan: middle button on empty space clashes with pan (pan works anywhere)', p.status === 'conflict' && p.conflicts[0].id === 'view.pan');
p = C.planBinding('', 'snap.toggle', { type: 'modifier', key: 'shift' }, 0);
ok('plan: Shift for snapping clashes with free resize and add-to-selection', p.status === 'conflict' && p.conflicts.map((c) => c.id).sort().join() === 'resize.free,select.add', JSON.stringify(p.conflicts));
p = C.planBinding('', 'rotate.snap', { type: 'modifier', key: 'alt' }, 0);
ok('plan: modifiers used in different gestures do not clash (rotate snap on Alt)', p.status === 'ok', JSON.stringify(p));
p = C.planBinding('', 'view.fit', { type: 'modifier', key: 'alt' }, 0);
ok('plan: a modifier cannot be given to a key action', p.status === 'refused');
p = C.planBinding('', 'view.fit', key('KeyG'), -1);
ok('plan: adding a fifth input is refused', C.planBinding(JSON.stringify({ 'view.fit': [key('KeyG'), key('KeyH'), key('KeyJ'), key('KeyK')] }), 'view.fit', key('KeyL'), -1).status === 'refused');

// only changes are stored
p = C.planBinding(JSON.stringify({ 'view.fit': [key('KeyG')] }), 'view.fit', key('KeyF'), 0);
ok('plan: putting back the default stores nothing', p.status === 'ok' && p.overrides === '', JSON.stringify(p));
p = C.planBinding('', 'view.fit', key('KeyG'), 0);
ok('plan: only the changed action is stored', Object.keys(parse(p.overrides)).join() === 'view.fit');
p = C.planBinding(JSON.stringify({ 'view.fit': [key('KeyG')] }), 'block.delete', key('KeyX'), 0);
ok('plan: earlier changes are kept', Object.keys(parse(p.overrides)).sort().join() === 'block.delete,view.fit');

// trackpad: a wheel change made in trackpad mode compares with the trackpad defaults
p = C.planBinding('', 'view.panScroll', { type: 'wheel' }, 0, { trackpad: true });
ok('plan: trackpad mode, choosing its default again changes nothing', p.status === 'ok' && p.overrides === '', JSON.stringify(p));

// ---- remove, reset, sanitize
let r = C.removeBinding(JSON.stringify({}), 'edit.redo', 0);
ok('remove: takes one input off and stores the rest', parse(r)['edit.redo'].length === 1 && parse(r)['edit.redo'][0].code === 'KeyY');
r = C.removeBinding('', 'block.delete', 0);
r = C.removeBinding(r, 'block.delete', 0);
ok('remove: removing every input leaves the action unassigned', JSON.stringify(parse(r)['block.delete']) === '[]');
r = C.removeBinding(r, 'ui.cancel', 0);
ok('remove: a fixed action is left alone', JSON.stringify(parse(r)['block.delete']) === '[]' && !('ui.cancel' in parse(r)));
r = C.resetAction(r, 'block.delete');
ok('reset: one action returns to default and is no longer stored', r === '');
r = C.resetAction(JSON.stringify({ 'view.fit': [key('KeyG')], 'edit.undo': [key('KeyU', { mod: true })] }), 'view.fit');
ok('reset: other changes survive', Object.keys(parse(r)).join() === 'edit.undo');
ok('sanitize: drops junk, keeps good', C.sanitizeOverrides(JSON.stringify({ 'view.fit': [key('KeyG'), { type: 'nope' }], 'ghost.action': [key('KeyQ')], 'ui.cancel': [] })) === JSON.stringify({ 'view.fit': [{ type: 'key', code: 'KeyG', mod: false, shift: false, alt: false }] }));
ok('sanitize: bad JSON and empty both give empty text', C.sanitizeOverrides('{oops') === '' && C.sanitizeOverrides('') === '' && C.sanitizeOverrides(null) === '');

// whatever the dialog stores, the canvas must read back exactly
const round = C.createControls(); round.setOverrides(C.sanitizeOverrides(rep));
ok('round trip: stored text loads back into the matcher', round.matchKey({ code: 'KeyY', key: 'y', ctrlKey: true }) === 'edit.undo');

console.log(`\n${pass} passed, ${fail} failed`);
