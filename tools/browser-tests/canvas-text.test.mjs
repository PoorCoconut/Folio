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
const text = (id, x, y, w, h, t, { auto = false, size = 24 } = {}) =>
  `<div class="block" data-id="${id}" data-kind="text" data-rot="0" ${auto ? 'data-autow="true"' : ''} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:0"><div class="text-content" style="font-size:${size}px;font-weight:400;text-align:left${auto ? ';white-space:pre;overflow-wrap:normal' : ''}">${t}</div></div>`;
const rectOf = (id) => page.evaluate((id) => { const e = document.querySelector(`[data-id="${id}"]`); return { x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) }; }, id);
const taBox = () => page.evaluate(() => { const t = document.querySelector('textarea.text-editor'); return t ? { w: parseFloat(t.style.width), h: parseFloat(t.style.height) } : null; });
const reset = async () => { await page.evaluate("window.canvas.resetView(); window.canvas.setSelection([])"); await clear(); };

// ======== text hugging ========
await page.evaluate((h) => window.setBlocks(h), text('f', 100, 100, 200, 20, 'The quick brown fox jumps over the lazy dog again and again'));
let fit = (await find('OnTextFit'))[0];
ok('too-short text block is reported taller', fit && fit[1][0].id === 'f' && fit[1][0].h >= 3 * 31, JSON.stringify(fit));
ok('wrapped text keeps its width', fit && fit[1][0].w === 200, JSON.stringify(fit));

await clear();
await page.evaluate((h) => window.setBlocks(h), text('n', 100, 100, 30, 20, 'extraordinary'));
fit = (await find('OnTextFit'))[0];
ok('box narrower than its longest word is widened to fit it', fit && fit[1][0].w > 100, JSON.stringify(fit));

await clear();
await page.evaluate((h) => window.setBlocks(h), text('a', 100, 100, 280, 80, 'Hello', { auto: true }));
fit = (await find('OnTextFit'))[0];
ok('auto-width block shrinks to its text', fit && fit[1][0].w < 100 && fit[1][0].w > 40 && fit[1][0].h >= 30 && fit[1][0].h <= 36, JSON.stringify(fit));

// applying the fix and refreshing must not produce another fix
const fx = fit[1][0];
await clear();
await page.evaluate((f) => { const e = document.querySelector('[data-id="a"]'); e.style.width = f.w + 'px'; e.style.height = f.h + 'px'; window.canvas.refresh(); }, fx);
ok('once fitted, nothing more is reported', !(await find('OnTextFit')).length);
await page.evaluate(() => { document.querySelector('[data-id="a"] .text-content').textContent = 'Hello there everyone'; window.canvas.refresh(); });
fit = (await find('OnTextFit'))[0];
ok('changing the text re-fits the box', fit && fit[1][0].w > fx.w + 40, JSON.stringify(fit));

await clear();
await page.evaluate((h) => window.setBlocks(h), text('z', 100, 100, 300, 31, 'Line\nBreak', { auto: true }));
fit = (await find('OnTextFit'))[0];
ok('explicit line breaks make auto-width text taller, not wider', fit && fit[1][0].h >= 60 && fit[1][0].w < 100, JSON.stringify(fit));

// ======== text resize limits ========
await clear();
await page.evaluate((h) => window.setBlocks(h), text('r', 100, 100, 300, 64, 'wide word here and more words follow'));
await page.evaluate(() => { const e = document.querySelector('[data-id="r"]'); e.style.height = '64px'; });
await page.mouse.click(at(150, 115).x, at(150, 115).y);
ok('text blocks get all eight resize handles (plus rotate)', await page.evaluate(() => document.querySelectorAll('.handle:not(.h-rot)').length) === 8);
await clear();
const eh = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2); await page.mouse.down();
await page.mouse.move(eh.x + eh.width / 2 - 280, eh.y + eh.height / 2, { steps: 8 });
const live = await rectOf('r');
await page.mouse.up();
const rz = (await find('OnResized'))[0];
ok('shrinking never goes below the longest word', rz && rz[1][0].w >= 50 && rz[1][0].w < 130, JSON.stringify(rz));
ok('height grows to hold the re-wrapped text', rz && rz[1][0].h > 64 + 30, JSON.stringify(rz));
ok('top edge stays put', rz && rz[1][0].y === 100 && rz[1][0].x === 100, JSON.stringify(rz));
ok('live element matches while dragging', live.w === rz[1][0].w && live.h === rz[1][0].h);
// widening: height shrinks to hug
await page.evaluate((r) => { const e = document.querySelector('[data-id="r"]'); e.style.width = r.w + 'px'; e.style.height = r.h + 'px'; window.canvas.refresh(); }, rz[1][0]);
await page.mouse.click(at(800, 500).x, at(800, 500).y); await page.mouse.click(at(120, 120).x, at(120, 120).y); await clear();
const eh2 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh2.x + eh2.width / 2, eh2.y + eh2.height / 2); await page.mouse.down();
await page.mouse.move(eh2.x + eh2.width / 2 + 500, eh2.y + eh2.height / 2, { steps: 8 }); await page.mouse.up();
const rz2 = (await find('OnResized'))[0];
ok('widening makes the box hug a single line again', rz2 && rz2[1][0].h <= 36, JSON.stringify(rz2));

// ======== editing grows as you type ========
await reset();
await page.evaluate((h) => window.setBlocks(h), text('e', 100, 100, 48, 32, 'Hi', { auto: true }));
await page.evaluate(() => window.canvas.beginTextEdit('e', false));
ok('selection box and handles are hidden while editing', await page.evaluate(() => !document.querySelector('.sel-box') && !document.querySelector('.handle') && !document.querySelector('.dim')));
const t0 = await taBox();
await page.keyboard.press('End'); await page.keyboard.type(' there, this is a much longer line');
const t1 = await taBox();
ok('auto-width editor grows sideways as you type', t1.w > t0.w + 150, JSON.stringify([t0, t1]));
ok('single line does not grow taller', Math.abs(t1.h - t0.h) < 3, JSON.stringify([t0, t1]));
await page.keyboard.press('Enter'); await page.keyboard.type('second');
const t2 = await taBox();
ok('a line break grows the editor taller', t2.h > t1.h + 25, JSON.stringify([t1, t2]));
ok('typed text is fully visible (editor tall enough for its content)', await page.evaluate(() => { const t = document.querySelector('textarea.text-editor'); return t.scrollHeight <= t.clientHeight + 1 && t.scrollWidth <= t.clientWidth + 1; }));
await clear();
await page.keyboard.press('Control+Enter');
const te = (await find('OnTextEdited'))[0];
ok('commit reports final text and its fitted size', te && te[2].startsWith('Hi there') && te[3] > 200 && te[4] >= 60, JSON.stringify(te));
ok('selection returns after editing ends', await page.evaluate(() => !document.querySelector('textarea.text-editor')));

// the "Hello" newline "World" case from the bug report: both lines must be visible
await reset();
await page.evaluate((h) => window.setBlocks(h), text('w', 100, 100, 48, 32, '', { auto: true }));
await page.evaluate(() => window.canvas.beginTextEdit('w', true));
await page.keyboard.type('Hello'); await page.keyboard.press('Enter'); await page.keyboard.type('World');
ok('Hello / World: editor holds both lines', await page.evaluate(() => { const t = document.querySelector('textarea.text-editor'); return t.value === 'Hello\nWorld' && t.scrollHeight <= t.clientHeight + 1 && t.clientHeight >= 60; }));
await page.screenshot({ path: '/tmp/edit-growth.png', clip: { x: 60, y: 70, width: 420, height: 160 } });
await page.keyboard.press('Escape');

// fixed width: wraps, grows taller, never wider
await reset();
await page.evaluate((h) => window.setBlocks(h), text('x', 100, 100, 160, 32, 'Short'));
await page.evaluate(() => window.canvas.beginTextEdit('x', false));
const f0 = await taBox();
await page.keyboard.press('End'); await page.keyboard.type(' and now a much longer sentence that must wrap onto several lines');
const f1 = await taBox();
ok('fixed-width editor keeps its width', Math.abs(f1.w - f0.w) < 2, JSON.stringify([f0, f1]));
ok('fixed-width editor grows taller as text wraps', f1.h > f0.h + 60, JSON.stringify([f0, f1]));
await page.keyboard.press('Escape');

// editing at another zoom level
await reset();
await page.evaluate((h) => window.setBlocks(h), text('y', 100, 100, 60, 32, 'Zoom', { auto: true }));
await page.mouse.move(at(300, 300).x, at(300, 300).y); await page.mouse.wheel(0, -300);
await page.evaluate(() => window.canvas.beginTextEdit('y', false));
await page.keyboard.press('End'); await page.keyboard.type(' typing while zoomed in');
ok('editor stays fully visible when zoomed', await page.evaluate(() => { const t = document.querySelector('textarea.text-editor'); return t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1; }));
await page.keyboard.press('Escape');

// ======== Shift+H / Shift+V ========
await reset();
await page.evaluate((h) => window.setBlocks(h), `<div class="block" data-id="m" data-kind="image" data-rot="0" style="left:100px;top:100px;width:120px;height:80px;z-index:0"><div class="media-frame"></div></div>`);
await page.mouse.click(at(150, 130).x, at(150, 130).y); await clear();
await page.keyboard.press('Shift+H');
await page.keyboard.press('Shift+V');
const flips = await find('OnFlip');
ok('Shift+H flips horizontally', flips[0] && JSON.stringify(flips[0].slice(1)) === '[["m"],"flipH"]', JSON.stringify(flips));
ok('Shift+V flips vertically', flips[1] && JSON.stringify(flips[1].slice(1)) === '[["m"],"flipV"]', JSON.stringify(flips));
await clear();
await page.keyboard.press('Control+Shift+H'); await page.keyboard.press('h'); await page.keyboard.press('v');
ok('Ctrl+Shift+H and plain h/v do not flip', !(await find('OnFlip')).length);
await page.mouse.click(at(800, 500).x, at(800, 500).y); await clear();
await page.keyboard.press('Shift+H');
ok('nothing selected: no flip', !(await find('OnFlip')).length);
await page.evaluate((h) => window.setBlocks(h), text('k', 100, 100, 200, 32, 'abc'));
await page.evaluate(() => window.canvas.beginTextEdit('k', false)); await clear();
await page.keyboard.type('HELLO Vv');
ok('typing capital H or V into text does not flip', !(await find('OnFlip')).length && await page.evaluate(() => document.querySelector('textarea').value.includes('HELLO')));
await page.keyboard.press('Escape');

// ======== pause glyph ========
await reset();
await page.evaluate((h) => window.setBlocks(h), `<div class="block" data-id="p" data-kind="video" data-rot="0" style="left:100px;top:100px;width:200px;height:120px;z-index:0"><div class="media-frame"><video class="media-video" preload="none" muted></video><button class="play-btn"><span class="play-glyph"><svg class="icon" width="20" height="20"></svg></span><span class="pause-glyph"><svg class="icon" width="20" height="20"></svg></span></button></div></div>`);
const disp = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).display, sel);
ok('idle: shows play glyph, no pause glyph', await disp('.play-glyph') !== 'none' && await disp('.pause-glyph') === 'none');
await page.evaluate(() => document.querySelector('[data-id="p"]').dataset.playing = 'true');
ok('playing: shows pause glyph, no play glyph', await disp('.pause-glyph') !== 'none' && await disp('.play-glyph') === 'none');
await page.mouse.move(at(200, 160).x, at(200, 160).y);
await page.waitForTimeout(250);
ok('playing + hover: the pause button is visible', await page.evaluate(() => getComputedStyle(document.querySelector('.play-btn')).opacity) === '1');
await page.mouse.move(at(700, 500).x, at(700, 500).y); await page.waitForTimeout(250);
ok('playing, not hovered: button tucks away', await page.evaluate(() => getComputedStyle(document.querySelector('.play-btn')).opacity) === '0');

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
