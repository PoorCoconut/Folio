// Tests for wwwroot/js/controls.js (matching, defaults, overrides) and for rebinding through canvas.js.
// Part 1 needs no browser. Part 2 drives real mouse and keyboard input in Chromium.
import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const { createControls, normalizeBinding, ACTIONS, physicalCode } = await import('../../wwwroot/js/controls.js');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };

// ---- Part 1: matching, no browser ----------------------------------------------------------
const ev = (code, o = {}) => ({ code, key: o.key ?? (code.startsWith('Key') ? (o.shift ? code[3] : code[3].toLowerCase()) : code), ctrlKey: !!o.ctrl, metaKey: !!o.meta, shiftKey: !!o.shift, altKey: !!o.alt, button: o.button ?? 0 });
const c = createControls();
const key = (code, o) => c.matchKey(ev(code, o));

const defaultKeys = [
  ['Space', {}, 'view.panHold'], ['KeyF', {}, 'view.fit'], ['Digit0', { ctrl: true }, 'view.reset'], ['Numpad0', { ctrl: true }, 'view.reset'],
  ['KeyA', { ctrl: true }, 'select.all'], ['Escape', {}, 'ui.cancel'], ['KeyZ', { ctrl: true }, 'edit.undo'],
  ['KeyZ', { ctrl: true, shift: true }, 'edit.redo'], ['KeyY', { ctrl: true }, 'edit.redo'], ['KeyD', { ctrl: true }, 'block.duplicate'],
  ['Delete', {}, 'block.delete'], ['Backspace', {}, 'block.delete'], ['KeyH', { shift: true }, 'block.flipH'], ['KeyV', { shift: true }, 'block.flipV'],
  ['ArrowLeft', {}, 'block.nudgeLeft'], ['ArrowRight', {}, 'block.nudgeRight'], ['ArrowUp', {}, 'block.nudgeUp'], ['ArrowDown', {}, 'block.nudgeDown'],
  ['ArrowLeft', { shift: true }, 'block.nudgeGridLeft'], ['ArrowDown', { shift: true }, 'block.nudgeGridDown'],
  ['Enter', {}, 'text.edit'], ['NumpadEnter', {}, 'text.edit'],
];
for (const [code, o, want] of defaultKeys) ok(`default key ${o.ctrl ? 'Ctrl+' : ''}${o.shift ? 'Shift+' : ''}${code} -> ${want}`, key(code, o) === want, String(key(code, o)));

ok('Cmd works like Ctrl (undo)', key('KeyZ', { meta: true }) === 'edit.undo');
ok('Ctrl+F is NOT fit (browser find is left alone)', key('KeyF', { ctrl: true }) === null);
ok('Ctrl+Delete does nothing (mod must match)', key('Delete', { ctrl: true }) === null);
ok('plain Z does nothing', key('KeyZ') === null);
ok('Shift+F still fits (extra Shift ignored, as before)', key('KeyF', { shift: true }) === 'view.fit');
ok('Alt+Arrow still nudges 1 px (extra Alt ignored, as before)', key('ArrowLeft', { alt: true }) === 'block.nudgeLeft');
ok('Ctrl+Alt+Z still undoes', key('KeyZ', { ctrl: true, alt: true }) === 'edit.undo');
ok('Ctrl+Space no longer pans (known change)', key('Space', { ctrl: true }) === null);
ok('AZERTY: key "z" on physical KeyW is still Undo', c.matchKey({ code: 'KeyW', key: 'z', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }) === 'edit.undo');
ok('Cyrillic layout falls back to the physical key', c.matchKey({ code: 'KeyZ', key: '\u044f', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }) === 'edit.undo');
ok('physicalCode: Shift letter uppercase still KeyX', physicalCode({ key: 'X', code: 'KeyX' }) === 'KeyX');
ok('Space keyup releases the hold even with Ctrl down', c.isHoldKey(ev('Space', { ctrl: true }), 'view.panHold'));

const wh = (o = {}) => c.matchWheel({ ctrlKey: !!o.ctrl, metaKey: false, shiftKey: !!o.shift, altKey: !!o.alt });
ok('wheel: plain zooms', wh() === 'view.zoom');
ok('wheel: Alt zooms (extra modifier ignored, as before)', wh({ alt: true }) === 'view.zoom');
ok('wheel: Ctrl pans up and down', wh({ ctrl: true }) === 'view.panV');
ok('wheel: Shift pans left and right', wh({ shift: true }) === 'view.panH');
ok('wheel: Ctrl+Shift pans left and right', wh({ ctrl: true, shift: true }) === 'view.panH');
c.setTrackpad(true);
ok('trackpad: plain scroll pans freely', wh() === 'view.panScroll');
ok('trackpad: Ctrl (pinch) zooms', wh({ ctrl: true }) === 'view.zoomPinch');
ok('trackpad: Shift is ignored', wh({ shift: true }) === 'view.panScroll');
c.setTrackpad(false);
ok('trackpad off again: plain zooms', wh() === 'view.zoom');

const ptr = (button, ctx, held, o = {}) => c.matchPointer({ button, ctrlKey: !!o.ctrl, metaKey: false, shiftKey: !!o.shift, altKey: !!o.alt }, ctx, new Set(held || []));
ok('pointer: middle button pans on empty, block and handle', ['empty', 'block', 'handle'].every((x) => ptr(1, x) === 'view.pan'));
ok('pointer: left on empty is marquee', ptr(0, 'empty') === 'select.marquee');
ok('pointer: left on block moves', ptr(0, 'block') === 'block.move');
ok('pointer: left on handle resizes', ptr(0, 'handle') === 'block.resize');
ok('pointer: Shift+left on block still moves (select.add is a modifier)', ptr(0, 'block', [], { shift: true }) === 'block.move');
ok('pointer: Space held + left pans, even over a block', ptr(0, 'block', ['view.panHold']) === 'view.pan');
ok('pointer: right button is not bound (context menu path)', ptr(2, 'empty') === null);

const mod = (id, o = {}) => c.modifier(id, { shiftKey: !!o.shift, altKey: !!o.alt, ctrlKey: !!o.ctrl, metaKey: false });
ok('modifier defaults: snap=Alt, free resize=Shift, rotate snap=Shift, add=Shift', mod('snap.toggle', { alt: true }) && !mod('snap.toggle', { shift: true }) && mod('resize.free', { shift: true }) && mod('rotate.snap', { shift: true }) && mod('select.add', { shift: true }));

// ---- overrides
const fresh = () => { const x = createControls(); return x; };
let r = fresh();
r.setOverrides({ 'edit.undo': [{ type: 'key', code: 'KeyU', mod: true }] });
ok('override: new key works', r.matchKey(ev('KeyU', { ctrl: true })) === 'edit.undo');
ok('override: old key no longer works', r.matchKey(ev('KeyZ', { ctrl: true })) === null);
ok('override leaves other actions at defaults', r.matchKey(ev('KeyD', { ctrl: true })) === 'block.duplicate');
r.setOverrides({ 'block.delete': [] });
ok('empty list unbinds an action', r.matchKey(ev('Delete')) === null && r.matchKey(ev('Backspace')) === null);
r.setOverrides(null);
ok('null clears every override', r.matchKey(ev('Delete')) === 'block.delete' && r.matchKey(ev('KeyZ', { ctrl: true })) === 'edit.undo');
r.setOverrides(JSON.stringify({ 'view.fit': [{ type: 'key', code: 'KeyG' }] }));
ok('JSON text is accepted', r.matchKey(ev('KeyG')) === 'view.fit');
r.setOverrides('{not json');
ok('broken JSON falls back to defaults', r.matchKey(ev('KeyF')) === 'view.fit');
r.setOverrides({ 'ui.cancel': [], 'nope.nothing': [{ type: 'key', code: 'KeyQ' }], 'view.fit': [{ type: 'wheel' }, { type: 'key' }, { type: 'key', code: 5 }, 7, null] });
ok('fixed action cannot be rebound or unbound', r.matchKey(ev('Escape')) === 'ui.cancel');
ok('unknown action ignored; wrong or malformed bindings dropped (fit ends up unbound)', r.matchKey(ev('KeyQ')) === null && r.matchKey(ev('KeyF')) === null && r.bindingsFor('view.fit').length === 0);
r.setOverrides({ 'view.pan': [{ type: 'pointer', button: 9 }, { type: 'pointer', button: 0, hold: 'edit.undo' }, { type: 'pointer', button: 2, context: 'bogus' }] });
ok('pointer bindings: bad button dropped, hold must be a hold action, bad context becomes any', JSON.stringify(r.bindingsFor('view.pan').map((b) => [b.button, b.hold, b.context])) === JSON.stringify([[0, null, 'any'], [2, null, 'any']]), JSON.stringify(r.bindingsFor('view.pan')));
r.setOverrides({ 'view.zoom': [{ type: 'wheel', alt: true }] });
r.setTrackpad(true);
ok('an override applies in trackpad mode too', r.matchWheel({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: true }) === 'view.zoom');
ok('every action has an id, label, group; ids unique', ACTIONS.every((a) => a.id && a.label && a.group) && new Set(ACTIONS.map((a) => a.id)).size === ACTIONS.length);
ok('every default binding survives normalize (valid for its action)', ACTIONS.every((a) => [...a.defaults, ...(a.trackpad || [])].every((b) => normalizeBinding(b, a.kinds))));
ok('no two defaults of different actions share the exact same key binding', (() => {
  const seen = new Map();
  for (const a of ACTIONS) for (const b of a.defaults) if (b.type === 'key') {
    const k = `${b.code}|${b.mod}|${b.shift}|${b.alt}`;
    if (seen.has(k) && seen.get(k) !== a.id) return false;
    seen.set(k, a.id);
  }
  return true;
})());

// ---- Part 2: rebinding through canvas.js in a real browser ----------------------------------
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8765/canvas-basics.html');
await page.waitForFunction('window.ready');
await page.evaluate('window.canvas.focus()');
const calls = () => page.evaluate('window.__calls');
const clear = () => page.evaluate('window.__calls.length = 0');
const called = async (name) => (await calls()).some((x) => x[0] === name);
const tf = () => page.evaluate(() => document.getElementById('world').style.transform);
const parseTf = (t) => { const m = t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/); return { x: +m[1], y: +m[2], z: +m[3] }; };
const nSel = () => page.evaluate(() => document.querySelectorAll('.sel-box').length);
const setControls = (cfg) => page.evaluate((c) => window.canvas.setControls(c), cfg);
const vpBox = await page.locator('#vp').boundingBox();
const at = (wx, wy) => ({ x: vpBox.x + wx, y: vpBox.y + wy });
const reset = async () => { await setControls(null); await page.evaluate(() => window.canvas.setTrackpad(false)); await page.keyboard.press('Control+0'); await page.waitForTimeout(30); await page.mouse.click(at(700, 500).x, at(700, 500).y); await clear(); };

// keys
await page.mouse.click(at(150, 140).x, at(150, 140).y);
await setControls({ 'edit.undo': [{ type: 'key', code: 'KeyU', mod: true }], 'block.delete': [] });
await clear(); await page.keyboard.press('Control+z');
ok('browser: Ctrl+Z no longer undoes after rebinding', !(await called('OnUndo')));
await page.keyboard.press('Control+u');
ok('browser: Ctrl+U undoes after rebinding', await called('OnUndo'));
await clear(); await page.keyboard.press('Delete');
ok('browser: unbound Delete does nothing', !(await called('OnDelete')));
await clear(); await page.keyboard.press('Control+d');
ok('browser: untouched Ctrl+D still duplicates', await called('OnDuplicate'));
await setControls(null);
await clear(); await page.keyboard.press('Control+z'); await page.keyboard.press('Delete');
ok('browser: reset (null) restores Ctrl+Z and Delete', (await called('OnUndo')) && (await called('OnDelete')));

// a fixed action cannot be broken
await setControls({ 'ui.cancel': [] });
await page.keyboard.press('Escape');
ok('browser: Esc still clears the selection when someone tries to unbind it', (await nSel()) === 0);
await reset();

// nudge rebinding with the grid step
await page.mouse.click(at(150, 140).x, at(150, 140).y); await clear();
await setControls({ 'block.nudgeGridRight': [{ type: 'key', code: 'KeyL' }] });
await page.keyboard.press('l');
const nud = (await calls()).find((x) => x[0] === 'OnNudged');
ok('browser: rebound grid nudge moves one grid cell (24)', nud && nud[2] === 24 && nud[3] === 0, JSON.stringify(nud));
await reset();

// wheel: plain wheel pans up/down, Alt+wheel zooms
await setControls({ 'view.zoom': [{ type: 'wheel', alt: true }], 'view.panV': [{ type: 'wheel' }] });
await page.mouse.move(at(500, 300).x, at(500, 300).y);
await page.mouse.wheel(0, 100); await page.waitForTimeout(30);
let v = parseTf(await tf());
ok('browser: rebound plain wheel pans vertically and does not zoom', v.z === 1 && v.y < 0, JSON.stringify(v));
await page.keyboard.down('Alt'); await page.mouse.wheel(0, -300); await page.keyboard.up('Alt'); await page.waitForTimeout(30);
v = parseTf(await tf());
ok('browser: rebound Alt+wheel zooms', v.z > 1, JSON.stringify(v));
await reset();

// trackpad mode through the new path
await page.evaluate(() => window.canvas.setTrackpad(true));
await page.mouse.move(at(500, 300).x, at(500, 300).y);
await page.mouse.wheel(30, 50); await page.waitForTimeout(30);
v = parseTf(await tf());
ok('browser: trackpad mode scroll pans both ways, no zoom', v.z === 1 && v.x < 0 && v.y < 0, JSON.stringify(v));
await reset();

// pointer: pan with Alt + left drag instead of middle button
await setControls({ 'view.pan': [{ type: 'pointer', button: 0, alt: true }] });
await page.mouse.move(at(600, 450).x, at(600, 450).y);
await page.keyboard.down('Alt'); await page.mouse.down(); await page.mouse.move(at(660, 480).x, at(660, 480).y, { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Alt');
v = parseTf(await tf());
ok('browser: Alt + left drag pans after rebinding', Math.abs(v.x - 60) < 1 && Math.abs(v.y - 30) < 1, JSON.stringify(v));
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.mouse.move(at(600, 450).x, at(600, 450).y);
await page.mouse.down({ button: 'middle' }); await page.mouse.move(at(660, 480).x, at(660, 480).y, { steps: 5 }); await page.mouse.up({ button: 'middle' });
v = parseTf(await tf());
ok('browser: middle drag no longer pans after rebinding', v.x === 0 && v.y === 0, JSON.stringify(v));
await reset();

// pointer: marquee unbound -> dragging on empty space selects nothing
await setControls({ 'select.marquee': [] });
await page.mouse.move(at(60, 60).x, at(60, 60).y); await page.mouse.down(); await page.mouse.move(at(520, 260).x, at(520, 260).y, { steps: 6 }); await page.mouse.up();
ok('browser: unbound marquee selects nothing', (await nSel()) === 0);
await setControls(null);
await page.mouse.move(at(60, 60).x, at(60, 60).y); await page.mouse.down(); await page.mouse.move(at(520, 260).x, at(520, 260).y, { steps: 6 }); await page.mouse.up();
ok('browser: marquee works again after reset', (await nSel()) >= 2, String(await nSel()));
await reset();

// modifier: snapping flipped by Ctrl instead of Alt
await setControls({ 'snap.toggle': [{ type: 'modifier', key: 'mod' }] });
const drag = async (heldKey) => {
  await clear();
  await page.mouse.click(at(700, 500).x, at(700, 500).y);
  await page.mouse.move(at(150, 140).x, at(150, 140).y);
  if (heldKey) await page.keyboard.down(heldKey);
  await page.mouse.down(); await page.mouse.move(at(163, 147).x, at(163, 147).y, { steps: 4 }); await page.mouse.up();
  if (heldKey) await page.keyboard.up(heldKey);
  return (await calls()).find((x) => x[0] === 'OnMoved');
};
let mv = await drag('Control');
ok('browser: Ctrl now frees the drag from the grid', mv && mv[1][0].x % 24 !== 0, JSON.stringify(mv));
await page.keyboard.press('Control+z'); await clear();
await page.evaluate(() => { const e = document.querySelector('[data-id="a"]'); e.style.left = '96px'; e.style.top = '96px'; });
mv = await drag('Alt');
ok('browser: Alt no longer changes snapping (stays snapped)', mv && mv[1][0].x % 24 === 0 && mv[1][0].y % 24 === 0, JSON.stringify(mv));
await reset();

// Space-hold rebinding: hold X to pan
await setControls({ 'view.panHold': [{ type: 'key', code: 'KeyX' }] });
await page.mouse.move(at(600, 450).x, at(600, 450).y);
await page.keyboard.down('x'); await page.mouse.down(); await page.mouse.move(at(640, 450).x, at(640, 450).y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('x');
v = parseTf(await tf());
ok('browser: holding the rebound key + left drag pans', Math.abs(v.x - 40) < 1, JSON.stringify(v));
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.keyboard.down('Space'); await page.mouse.move(at(600, 450).x, at(600, 450).y); await page.mouse.down(); await page.mouse.move(at(640, 450).x, at(640, 450).y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Space');
v = parseTf(await tf());
ok('browser: Space no longer pans after rebinding', v.x === 0, JSON.stringify(v));
ok('browser: pan cursor flag is cleared after releasing the key', (await page.evaluate(() => document.getElementById('vp').dataset.pan)) === undefined);
await reset();

ok('browser: junk config does not throw and keeps defaults', await (async () => { await setControls('{{{'); await setControls([1, 2]); await setControls({ 'edit.undo': 'nope' }); await clear(); await page.mouse.click(at(150, 140).x, at(150, 140).y); await page.keyboard.press('Control+z'); return await called('OnUndo'); })());

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
