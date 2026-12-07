import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://localhost:8765/canvas-text.html');
await page.waitForFunction('window.ready');
let pass = 0, fail = 0;
const ok = (name, cond, extra='') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
const calls = () => page.evaluate('window.__calls');
const clear = () => page.evaluate('window.__calls.length = 0');
const find = async (n) => (await calls()).filter(c => c[0] === n);
const vb = await page.locator('#vp').boundingBox();
const at = (x, y) => ({ x: vb.x + x, y: vb.y + y });
const text = (id, x, y, w, h, t, { auto = false, fixedH = false, size = 24 } = {}) =>
  `<div class="block" data-id="${id}" data-kind="text" data-rot="0" ${auto ? 'data-autow="true"' : ''} ${fixedH ? 'data-fixedh="true"' : ''} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:0"><div class="text-content" style="font-size:${size}px;font-weight:400;text-align:left${auto ? ';white-space:pre;overflow-wrap:normal' : ''}">${t}</div></div>`;
const img = (id, x, y, w, h, rot = 0) => `<div class="block" data-id="${id}" data-kind="image" data-rot="${rot}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:0${rot ? `;transform:rotate(${rot}deg)` : ''}"><div class="media-frame"></div></div>`;
const reset = async () => { await page.evaluate("window.canvas.resetView(); window.canvas.setSelection([])"); await clear(); };
const rafs = () => page.waitForTimeout(60);

// ===== 1 & 2: live numbers while dragging / resizing / rotating =====
await page.evaluate((h) => window.setBlocks(h), img('a', 96, 96, 200, 100));
await page.mouse.click(at(150, 140).x, at(150, 140).y); await clear();
await page.mouse.move(at(150, 140).x, at(150, 140).y); await page.mouse.down();
await page.mouse.move(at(200, 170).x, at(200, 170).y, { steps: 5 });
await rafs();
let live = await find('OnLive');
ok('dragging reports live numbers before release', live.length > 0 && live[live.length - 1][1][0].id === 'a', JSON.stringify(live.slice(-1)));
ok('live position follows the pointer (snapped)', live.length && live[live.length - 1][1][0].x === 144 && live[live.length - 1][1][0].y === 120, JSON.stringify(live.slice(-1)));
ok('nothing is committed yet', !(await find('OnMoved')).length && !(await find('OnLiveEnd')).length);
await page.mouse.up(); await rafs();
ok('release commits, then ends the live stream', (await find('OnMoved')).length === 1 && (await find('OnLiveEnd')).length === 1);

await page.evaluate(() => { const e = document.querySelector('[data-id="a"]'); e.style.left = '144px'; e.style.top = '120px'; window.canvas.refresh(); });
await clear();
const se = await page.locator('.handle.h-se').boundingBox();
await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2); await page.mouse.down();
await page.mouse.move(se.x + se.width / 2 + 60, se.y + se.height / 2 + 5, { steps: 6 }); await rafs();
live = await find('OnLive');
const lv = live[live.length - 1][1][0];
ok('resizing reports live width and height', lv.w > 200 && lv.h > 100 && Math.abs(lv.w / lv.h - 2) < 0.05, JSON.stringify(lv));
const mid = await page.evaluate(() => { const e = document.querySelector('[data-id="a"]'); return { w: parseFloat(e.style.width), h: parseFloat(e.style.height) }; });
ok('live numbers match what is on screen', mid.w === lv.w && mid.h === lv.h, JSON.stringify({ mid, lv }));
await page.mouse.up();

await reset();
await page.evaluate((h) => window.setBlocks(h), img('b', 300, 200, 200, 100));
await page.mouse.click(at(400, 250).x, at(400, 250).y); await clear();
const rh = await page.locator('.h-rot').boundingBox();
const c = at(400, 250);
await page.mouse.move(rh.x + rh.width / 2, rh.y + rh.height / 2); await page.mouse.down();
await page.mouse.move(c.x + 150, c.y, { steps: 6 }); await rafs();
live = await find('OnLive');
ok('rotating reports the live angle', live.length && Math.abs(live[live.length - 1][1][0].r - 90) < 2, JSON.stringify(live.slice(-1)));
await page.mouse.up();

// ===== 3: text can be lengthened; hugging is the minimum =====
await reset();
await page.evaluate((h) => window.setBlocks(h), text('t', 100, 100, 260, 32, 'A short line'));
await page.mouse.click(at(120, 115).x, at(120, 115).y);
ok('text blocks have all eight resize handles again', await page.evaluate(() => [...document.querySelectorAll('.handle:not(.h-rot)')].length) === 8);
await clear();
const sh = await page.locator('.handle.h-s').boundingBox();
await page.mouse.move(sh.x + sh.width / 2, sh.y + sh.height / 2); await page.mouse.down();
await page.mouse.move(sh.x + sh.width / 2, sh.y + sh.height / 2 + 100, { steps: 6 }); await page.mouse.up();
let rz = (await find('OnResized'))[0];
ok('dragging the bottom edge makes the text box taller than its text', rz && rz[1][0].h > 100, JSON.stringify(rz));
ok('...and records that the height is the person\'s choice', rz && rz[1][0].fixedH === true && rz[1][0].fixedW === false, JSON.stringify(rz));
await page.evaluate((r) => { const e = document.querySelector('[data-id="t"]'); e.style.height = r.h + 'px'; e.dataset.fixedh = 'true'; window.canvas.refresh(); }, rz[1][0]);
ok('a taller box is left alone by auto-fit', !(await find('OnTextFit')).length);

await clear();
const sh2 = await page.locator('.handle.h-s').boundingBox();
await page.mouse.move(sh2.x + sh2.width / 2, sh2.y + sh2.height / 2); await page.mouse.down();
await page.mouse.move(sh2.x + sh2.width / 2, sh2.y + sh2.height / 2 - 400, { steps: 8 }); await page.mouse.up();
rz = (await find('OnResized'))[0];
ok('it cannot shrink below the height of its text', rz && rz[1][0].h >= 31 && rz[1][0].h <= 36, JSON.stringify(rz));
ok('...and at the text size it goes back to hugging (not fixed)', rz && rz[1][0].fixedH === false, JSON.stringify(rz));

// widening a tall box keeps the chosen height
await page.evaluate(() => { const e = document.querySelector('[data-id="t"]'); e.style.height = '160px'; e.dataset.fixedh = 'true'; window.canvas.refresh(); });
await clear();
const eh = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2); await page.mouse.down();
await page.mouse.move(eh.x + eh.width / 2 + 80, eh.y + eh.height / 2, { steps: 5 }); await page.mouse.up();
rz = (await find('OnResized'))[0];
ok('widening keeps the height the person set', rz && rz[1][0].h === 160 && rz[1][0].w > 260, JSON.stringify(rz));
ok('side handle marks the width as chosen', rz && rz[1][0].fixedW === true && rz[1][0].fixedH === true);

// drag on the bottom of a "grows as you type" note must not turn off auto width
await reset();
await page.evaluate((h) => window.setBlocks(h), text('n', 100, 100, 60, 32, 'Note', { auto: true }));
await page.evaluate(() => window.canvas.refresh());
const nw = await page.evaluate(() => parseFloat(document.querySelector('[data-id="n"]').style.width));
await page.evaluate((w) => { document.querySelector('[data-id="n"]').style.width = w + 'px'; }, (await find('OnTextFit'))[0] ? (await find('OnTextFit'))[0][1][0].w : nw);
await page.mouse.click(at(110, 112).x, at(110, 112).y); await clear();
const bs = await page.locator('.handle.h-s').boundingBox();
await page.mouse.move(bs.x + bs.width / 2, bs.y + bs.height / 2); await page.mouse.down();
await page.mouse.move(bs.x + bs.width / 2, bs.y + bs.height / 2 + 60, { steps: 5 }); await page.mouse.up();
rz = (await find('OnResized'))[0];
ok('bottom-edge drag leaves auto width on', rz && rz[1][0].fixedW === false && rz[1][0].fixedH === true, JSON.stringify(rz));

// ===== 4: wrapping preview from the very first drag =====
await reset();
await page.evaluate((h) => window.setBlocks(h), text('w', 100, 100, 300, 32, 'wide word here and more words follow', { auto: true }));
await page.evaluate(() => { const e = document.querySelector('[data-id="w"]'); e.style.height = '32px'; });
await page.mouse.click(at(120, 115).x, at(120, 115).y); await clear();
const e1 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(e1.x + e1.width / 2, e1.y + e1.height / 2); await page.mouse.down();
await page.mouse.move(e1.x + e1.width / 2 - 170, e1.y + e1.height / 2, { steps: 8 });
const during = await page.evaluate(() => { const b = document.querySelector('[data-id="w"]'); const t = b.querySelector('.text-content'); return { ws: getComputedStyle(t).whiteSpace, blockH: parseFloat(b.style.height), textH: t.getBoundingClientRect().height, overflowsBox: t.scrollHeight > b.offsetHeight + 1 }; });
ok('while dragging (first time), the text is wrapping', during.ws === 'pre-wrap', JSON.stringify(during));
ok('and the box is taller to hold the new lines', during.blockH > 60, JSON.stringify(during));
ok('and nothing overflows the box mid-drag', !during.overflowsBox, JSON.stringify(during));
await page.mouse.up();
// cancelling restores the one-line look
await reset();
await page.evaluate((h) => window.setBlocks(h), text('w2', 100, 100, 300, 32, 'wide word here and more words follow', { auto: true }));
await page.mouse.click(at(120, 115).x, at(120, 115).y); await clear();
const e2 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(e2.x + e2.width / 2, e2.y + e2.height / 2); await page.mouse.down();
await page.mouse.move(e2.x + e2.width / 2 - 150, e2.y + e2.height / 2, { steps: 5 });
await page.keyboard.press('Escape'); await page.mouse.up();
ok('Escape mid-drag puts the one-line look back', await page.evaluate(() => getComputedStyle(document.querySelector('[data-id="w2"] .text-content')).whiteSpace) === 'pre');
// a click on a handle without moving also leaves things as they were
await clear();
const e3 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.click(e3.x + e3.width / 2, e3.y + e3.height / 2);
ok('click without dragging changes nothing', await page.evaluate(() => getComputedStyle(document.querySelector('[data-id="w2"] .text-content')).whiteSpace) === 'pre' && !(await find('OnResized')).length);

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
