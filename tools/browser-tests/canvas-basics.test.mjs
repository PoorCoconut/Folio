import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8765/canvas-basics.html');
await page.waitForFunction('window.ready'); await page.evaluate('window.canvas.focus()');
let pass = 0, fail = 0;
const ok = (name, cond, extra='') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
const calls = () => page.evaluate('window.__calls');
const clear = () => page.evaluate('window.__calls.length = 0');
const tf = () => page.evaluate(() => document.getElementById('world').style.transform);
const rect = (id) => page.evaluate((id) => { const e = document.querySelector(`[data-id="${id}"]`); return { x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) }; }, id);
const nSel = () => page.evaluate(() => document.querySelectorAll('.sel-box').length);
const nHandles = () => page.evaluate(() => document.querySelectorAll('.handle').length);
const vpBox = await page.locator('#vp').boundingBox();
const at = (wx, wy) => ({ x: vpBox.x + wx, y: vpBox.y + wy }); // screen point for world coords at zoom 1, no pan

// 1. wheel zooms toward the cursor
await page.mouse.move(at(500, 300).x, at(500, 300).y);
await page.mouse.wheel(0, -300);
let t = await tf();
const m = t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/);
const [vx, vy, z] = [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
ok('wheel up zooms in', z > 1, t);
ok('zoom keeps point under cursor fixed', Math.abs(vx + 500 * z - 500) < 0.5 && Math.abs(vy + 300 * z - 300) < 0.5, `${vx} ${vy} ${z}`);
ok('scale readout updates', (await page.textContent('#tb-scale')).endsWith('%') && (await page.textContent('#tb-scale')) !== '100%');
await page.evaluate(() => window.canvas.setGrid(24, true));
await page.keyboard.press('Control+0'); await page.waitForTimeout(50);
ok('ctrl+0 resets view', (await tf()).includes('translate(0px, 0px) scale(1)'), await tf());

// 2. click selects, handles appear
await clear();
await page.mouse.click(at(150, 140).x, at(150, 140).y);
ok('click selects block a', await nSel() === 1);
ok('single selection has 8 resize handles + rotate', await nHandles() === 9, String(await nHandles()));
ok('reports selection', JSON.stringify((await calls()).find(c => c[0] === 'OnSelectionChanged')) === '["OnSelectionChanged",["a"]]');

// 3. drag with snap: grid 24, a at 96,96 -> move +50,+30 -> expect snapped to multiples of 24
await clear();
await page.mouse.move(at(150, 140).x, at(150, 140).y);
await page.mouse.down(); await page.mouse.move(at(200, 170).x, at(200, 170).y, { steps: 6 });
let live = await rect('a');
await page.mouse.up();
const mv = (await calls()).find(c => c[0] === 'OnMoved');
ok('drag reports OnMoved', !!mv, JSON.stringify(await calls()));
ok('drag snaps to grid (24)', mv && mv[1][0].x % 24 === 0 && mv[1][0].y % 24 === 0, JSON.stringify(mv));
ok('drag moved by ~+48,+24', mv && mv[1][0].x === 144 && mv[1][0].y === 120, JSON.stringify(mv));
ok('dom matches reported position', live.x === 144 && live.y === 120, JSON.stringify(live));

// 4. alt inverts snap (free move)
await clear();
await page.mouse.move(at(200, 170).x, at(200, 170).y);
await page.keyboard.down('Alt');
await page.mouse.down(); await page.mouse.move(at(213, 177).x, at(213, 177).y, { steps: 4 });
await page.mouse.up(); await page.keyboard.up('Alt');
const mv2 = (await calls()).find(c => c[0] === 'OnMoved');
ok('alt drag is unsnapped', mv2 && mv2[1][0].x === 157 && mv2[1][0].y === 127, JSON.stringify(mv2));

// 5. escape cancels a drag
await clear();
const before = await rect('a');
await page.mouse.move(at(250, 180).x, at(250, 180).y);
await page.mouse.down(); await page.mouse.move(at(330, 260).x, at(330, 260).y, { steps: 4 });
await page.keyboard.press('Escape'); await page.mouse.up();
const after = await rect('a');
ok('escape restores position', before.x === after.x && before.y === after.y, JSON.stringify({ before, after }));
ok('escape sends no OnMoved', !(await calls()).some(c => c[0] === 'OnMoved'));

// 6. resize from SE corner keeps aspect (block a currently 157,127 200x100)
await clear();
const ra = await rect('a');
const se = await page.locator('.handle.h-se').boundingBox();
await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
await page.mouse.down(); await page.mouse.move(se.x + se.width / 2 + 100, se.y + se.height / 2 + 10, { steps: 6 });
await page.mouse.up();
const rz = (await calls()).find(c => c[0] === 'OnResized');
ok('corner resize reports OnResized', !!rz);
ok('corner resize keeps 2:1 aspect', rz && Math.abs(rz[1][0].w / rz[1][0].h - 2) < 0.02, JSON.stringify(rz));
ok('corner resize anchors top-left', rz && rz[1][0].x === ra.x && rz[1][0].y === ra.y, JSON.stringify({ ra, rz }));

// 7. shift-corner resize is free
await clear();
const se2 = await page.locator('.handle.h-se').boundingBox();
await page.mouse.move(se2.x + se2.width / 2, se2.y + se2.height / 2);
await page.keyboard.down('Shift');
await page.mouse.down(); await page.mouse.move(se2.x + se2.width / 2 + 40, se2.y + se2.height / 2 + 80, { steps: 5 });
await page.mouse.up(); await page.keyboard.up('Shift');
const rz2 = (await calls()).find(c => c[0] === 'OnResized');
ok('shift+corner resize is free', rz2 && Math.abs(rz2[1][0].w / rz2[1][0].h - 2) > 0.2, JSON.stringify(rz2));

// 8. marquee selects blocks it touches (a, b), ignores far ones; locked block can be selected but has no handles
await clear();
await page.mouse.click(at(900, 560).x, at(900, 560).y); // clear selection
ok('click empty clears selection', await nSel() === 0);
await page.mouse.move(at(60, 60).x, at(60, 60).y);
await page.mouse.down(); await page.mouse.move(at(520, 260).x, at(520, 260).y, { steps: 8 });
const marqueeShown = await page.evaluate(() => document.querySelector('.marquee').classList.contains('is-on'));
await page.mouse.up();
ok('marquee draws while dragging', marqueeShown);
const sel = (await calls()).filter(c => c[0] === 'OnSelectionChanged').pop();
ok('marquee selects a and b only', sel && JSON.stringify(sel[1].sort()) === '["a","b"]', JSON.stringify(sel));
ok('multi-selection shows no handles', await nHandles() === 0);

// 9. group drag moves both together
await clear();
const ra0 = await rect('a'), rb0 = await rect('b');
await page.mouse.move(at(400, 160).x, at(400, 160).y);
await page.mouse.down(); await page.mouse.move(at(448, 208).x, at(448, 208).y, { steps: 5 });
await page.mouse.up();
const mv3 = (await calls()).find(c => c[0] === 'OnMoved');
ok('group drag moves both blocks', mv3 && mv3[1].length === 2, JSON.stringify(mv3));
ok('group keeps relative layout', mv3 && Math.abs((mv3[1].find(i=>i.id==='b').x - mv3[1].find(i=>i.id==='a').x) - (rb0.x - ra0.x)) < 0.01);

// 10. locked block: selectable, not draggable
await clear();
await page.mouse.click(at(900, 560).x, at(900, 560).y);
await page.mouse.move(at(150, 330).x, at(150, 330).y);
await page.mouse.down(); await page.mouse.move(at(250, 430).x, at(250, 430).y, { steps: 5 }); await page.mouse.up();
ok('locked block does not move', !(await calls()).some(c => c[0] === 'OnMoved') && (await rect('c')).x === 96);
ok('locked block is selected with dashed box', await page.evaluate(() => !!document.querySelector('.sel-box.is-locked')));
ok('locked block has no handles', await nHandles() === 0);

// 11. middle-button pan
await clear();
await page.mouse.click(at(900, 560).x, at(900, 560).y);
const t0 = await tf();
await page.mouse.move(at(500, 400).x, at(500, 400).y);
await page.mouse.down({ button: 'middle' }); await page.mouse.move(at(560, 430).x, at(560, 430).y, { steps: 4 }); await page.mouse.up({ button: 'middle' });
ok('middle-drag pans by (+60,+30)', (await tf()).includes('translate(60px, 30px)'), await tf());
ok('pan reports view (debounced)', (await (async()=>{ await page.waitForTimeout(400); return (await calls()).some(c => c[0]==='OnViewChanged'); })()));

// 12. wheel modifiers: ctrl = vertical, shift = horizontal
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.mouse.move(at(500, 300).x, at(500, 300).y);
await page.keyboard.down('Control'); await page.mouse.wheel(0, 100); await page.keyboard.up('Control');
ok('ctrl+wheel pans vertically', (await tf()).includes('translate(0px, -100px)'), await tf());
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.keyboard.down('Shift'); await page.mouse.wheel(0, 100); await page.keyboard.up('Shift');
ok('shift+wheel pans horizontally', /translate\(-100px, 0px\)/.test(await tf()), await tf());
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.mouse.wheel(0, 100); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
ok('ctrl+shift+wheel pans horizontally', /translate\(-100px, 0px\)/.test(await tf()), await tf());

// 13. space + drag pans
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.keyboard.down(' ');
const ready = await page.evaluate(() => document.getElementById('vp').dataset.pan);
await page.mouse.move(at(700, 500).x, at(700, 500).y);
await page.mouse.down(); await page.mouse.move(at(740, 520).x, at(740, 520).y, { steps: 3 }); await page.mouse.up();
await page.keyboard.up(' ');
ok('space shows grab cursor state', ready === 'ready', ready);
ok('space+drag pans', (await tf()).includes('translate(40px, 20px)'), await tf());
ok('pan state clears after space up', await page.evaluate(() => !document.getElementById('vp').dataset.pan));

// 14. keyboard commands
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
const rbNow = await rect('b'); const bc = at(rbNow.x + 20, rbNow.y + 20);
await page.mouse.click(bc.x, bc.y); await clear();
ok('clicked block b before key tests', await nSel() === 1);
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+y');
await page.keyboard.press('Control+d'); await page.keyboard.press('Delete');
await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
const names = (await calls()).map(c => c[0]);
ok('ctrl+z undo', names.includes('OnUndo'));
ok('ctrl+shift+z and ctrl+y redo', names.filter(n => n === 'OnRedo').length === 2, JSON.stringify(names));
ok('ctrl+d duplicates', names.includes('OnDuplicate'));
ok('delete deletes', names.includes('OnDelete'));
const nudges = (await calls()).filter(c => c[0] === 'OnNudged');
ok('arrow nudges 1px, shift+arrow nudges a grid cell', nudges.length === 2 && nudges[0][2] === 1 && nudges[1][3] === 24, JSON.stringify(nudges));

// 15. ctrl+a selects all; f fits
await page.keyboard.press('Control+a');
ok('ctrl+a selects all three', await nSel() === 3, String(await nSel()));
await page.keyboard.press('f');
const tfFit = await tf();
ok('f fits view to selection', !tfFit.includes('translate(0px, 0px)'), tfFit);

// 16. dblclick on empty creates; dblclick on a block does not
await page.keyboard.press('Control+0'); await page.waitForTimeout(30); await clear();
await page.mouse.dblclick(at(700, 400).x, at(700, 400).y);
const cr = (await calls()).find(c => c[0] === 'OnCreateAt');
ok('dblclick empty -> OnCreateAt at world coords', cr && Math.abs(cr[1] - 700) < 1 && Math.abs(cr[2] - 400) < 1, JSON.stringify(cr));
await clear();
const raNow = await rect('a'); const ac = at(raNow.x + 20, raNow.y + 20);
await page.mouse.dblclick(ac.x, ac.y);
ok('dblclick on block does not create', !(await calls()).some(c => c[0] === 'OnCreateAt'));

// 17. trackpad mode: wheel pans, ctrl+wheel (pinch) zooms
await page.evaluate(() => window.canvas.setTrackpad(true));
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
await page.mouse.move(at(500, 300).x, at(500, 300).y);
await page.mouse.wheel(30, 50);
ok('trackpad: scroll pans', /translate\(-30px, -50px\)/.test(await tf()), await tf());
await page.keyboard.down('Control'); await page.mouse.wheel(0, -50); await page.keyboard.up('Control');
ok('trackpad: ctrl+wheel (pinch) zooms', !/scale\(1\)/.test(await tf()), await tf());
await page.evaluate(() => window.canvas.setTrackpad(false));

// 18. refresh prunes selection of removed blocks
await page.keyboard.press('Control+0'); await page.waitForTimeout(30);
const rb2 = await rect('b'); await page.mouse.click(at(rb2.x + 20, rb2.y + 20).x, at(rb2.x + 20, rb2.y + 20).y);
ok('selected b before removal', await nSel() === 1);
await page.evaluate(() => { document.querySelector('[data-id="b"]').remove(); window.canvas.refresh(); });
ok('removed block leaves selection', await nSel() === 0);

// visual: screenshot with a selection
await page.evaluate(() => { document.getElementById('world').insertAdjacentHTML('beforeend', '<div class="block" data-id="b" style="left:360px;top:120px;width:120px;height:120px;z-index:1"><div class="placeholder"><span class="placeholder-size">120 × 120</span></div></div>'); });
await page.mouse.click(at(150, 130).x, at(150, 130).y);
await page.screenshot({ path: '/tmp/shot1.png' });

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
