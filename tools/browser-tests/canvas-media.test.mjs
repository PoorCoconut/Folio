import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
await page.goto('http://localhost:8765/canvas-media.html');
await page.waitForFunction('window.ready'); await page.evaluate('window.canvas.focus()');
let pass = 0, fail = 0;
const ok = (name, cond, extra='') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
const calls = () => page.evaluate('window.__calls');
const clear = () => page.evaluate('window.__calls.length = 0');
const find = async (n) => (await calls()).filter(c => c[0] === n);
const vb = await page.locator('#vp').boundingBox();
const at = (x, y) => ({ x: vb.x + x, y: vb.y + y });
const blk = (id, kind, x, y, w, h, extra = {}, inner = '') => `<div class="block" data-id="${id}" data-kind="${kind}" data-rot="${extra.rot ?? 0}" ${extra.crop ? `data-crop="${extra.crop}"` : ''} ${extra.locked ? 'data-locked="true"' : ''} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:0${extra.rot ? `;transform:rotate(${extra.rot}deg)` : ''}">${inner}</div>`;
const nSel = () => page.evaluate(() => document.querySelectorAll('.sel-box').length);
const rectOf = (id) => page.evaluate((id) => { const e = document.querySelector(`[data-id="${id}"]`); return { x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height), rot: e.dataset.rot }; }, id);
const reset = async () => { await page.evaluate("window.canvas.resetView(); window.canvas.setSelection([]); window.canvas.setCropMode(null)"); await page.evaluate('window.__calls.length = 0'); };

// ======== rotation overlay ========
await page.evaluate((h) => window.setBlocks(h), blk('r', 'text', 300, 200, 200, 100, { rot: 30 }, '<div class="text-content">hi</div>'));
await page.mouse.click(at(400, 250).x, at(400, 250).y);
ok('rotated block: selection box is rotated', await page.evaluate(() => /rotate\(30deg\)/.test(document.querySelector('.sel-box').style.transform)));
ok('rotated block: shows size chip, not dimension lines', await page.evaluate(() => !!document.querySelector('.dim-chip') && !document.querySelector('.dim-h')));
ok('rotated block: has rotate handle and resize handles', await page.evaluate(() => !!document.querySelector('.h-rot') && document.querySelectorAll('.handle:not(.h-rot)').length >= 6));

// drag rotate handle: from straight above the block centre to straight right => +90 from 0 start. Use unrotated block instead.
await page.evaluate((h) => window.setBlocks(h), blk('r', 'text', 300, 200, 200, 100, { rot: 0 }, '<div class="text-content">hi</div>'));
await page.mouse.click(at(400, 250).x, at(400, 250).y); await clear();
const rotBox = await page.locator('.h-rot').boundingBox();
const rcx = rotBox.x + rotBox.width / 2, rcy = rotBox.y + rotBox.height / 2;
const centre = at(400, 250);
await page.mouse.move(rcx, rcy); await page.mouse.down();
await page.mouse.move(centre.x + 150, centre.y, { steps: 6 }); // swing to the right of centre
await page.keyboard.down('Shift'); await page.mouse.move(centre.x + 150, centre.y + 2, { steps: 2 }); await page.keyboard.up('Shift');
await page.mouse.up();
const rt = (await find('OnRotated'))[0];
ok('rotate handle reports OnRotated', !!rt);
ok('swing to the right = 90 degrees, shift snaps to 15', rt && rt[1][0].rotation === 90, JSON.stringify(rt));
ok('live element rotation updated', (await rectOf('r')).rot === '90');

// ======== rotated resize: 90deg block, east handle (points world-south) dragged down 50 ========
await page.evaluate((h) => window.setBlocks(h), blk('q', 'image', 300, 200, 200, 100, { rot: 90, crop: '0,0,1,1' }));
await page.mouse.click(at(400, 250).x, at(400, 250).y); await clear();
const eh = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2); await page.mouse.down();
await page.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2 + 50, { steps: 5 }); await page.mouse.up();
const rr = (await find('OnResized'))[0];
ok('rotated resize: width grows 200 -> 250', rr && rr[1][0].w === 250 && rr[1][0].h === 100, JSON.stringify(rr));
ok('rotated resize: centre shifts 25 along block axis (world down)', rr && Math.abs((rr[1][0].x + rr[1][0].w / 2) - 400) < 0.1 && Math.abs((rr[1][0].y + rr[1][0].h / 2) - 275) < 0.1, JSON.stringify(rr));

// ======== crop mode ========
await page.evaluate((h) => window.setBlocks(h), blk('c', 'image', 100, 100, 200, 100, { crop: '0,0,1,1' }, '<div class="media-frame"><img class="media-img"></div>'));
await page.mouse.click(at(200, 150).x, at(200, 150).y);
await page.evaluate("window.canvas.setCropMode('c')");
ok('crop mode styles the box', await page.evaluate(() => !!document.querySelector('.sel-box.is-crop') && !document.querySelector('.h-rot')));
await clear();
let eh2 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh2.x + eh2.width / 2, eh2.y + eh2.height / 2); await page.mouse.down();
await page.mouse.move(eh2.x + eh2.width / 2 - 50, eh2.y + eh2.height / 2, { steps: 5 }); await page.mouse.up();
const cr = (await find('OnCropped'))[0];
ok('crop drag reports OnCropped (not OnResized)', !!cr && !(await find('OnResized')).length);
ok('crop east -50: window 150 wide, shows 75% of picture', cr && cr[1].w === 150 && cr[1].cw === 0.75 && cr[1].cx === 0 && cr[1].x === 100, JSON.stringify(cr));
// simulate Blazor re-render with the new crop, then crop from the west and try to over-extend east
await page.evaluate(() => { const e = document.querySelector('[data-id="c"]'); e.style.width = '150px'; e.dataset.crop = '0,0,0.75,1'; window.canvas.refresh(); });
await clear();
let wh = await page.locator('.handle.h-w').boundingBox();
await page.mouse.move(wh.x + wh.width / 2, wh.y + wh.height / 2); await page.mouse.down();
await page.mouse.move(wh.x + wh.width / 2 + 30, wh.y + wh.height / 2, { steps: 4 }); await page.mouse.up();
const cr2 = (await find('OnCropped'))[0];
ok('crop west +30: picture stays put (x moves, crop x = 30/200)', cr2 && cr2[1].x === 130 && cr2[1].w === 120 && Math.abs(cr2[1].cx - 0.15) < 0.001 && Math.abs(cr2[1].cw - 0.6) < 0.001, JSON.stringify(cr2));
await page.evaluate(() => { const e = document.querySelector('[data-id="c"]'); e.style.left = '130px'; e.style.width = '120px'; e.dataset.crop = '0.15,0,0.6,1'; window.canvas.refresh(); });
await clear();
let eh3 = await page.locator('.handle.h-e').boundingBox();
await page.mouse.move(eh3.x + eh3.width / 2, eh3.y + eh3.height / 2); await page.mouse.down();
await page.mouse.move(eh3.x + eh3.width / 2 + 400, eh3.y + eh3.height / 2, { steps: 6 }); await page.mouse.up();
const cr3 = (await find('OnCropped'))[0];
ok('crop cannot extend past the picture edge (right edge at 300)', cr3 && cr3[1].x + cr3[1].w === 300 && Math.abs(cr3[1].cx + cr3[1].cw - 1) < 0.001, JSON.stringify(cr3));
await page.keyboard.press('Escape');
ok('escape leaves crop mode and tells C#', (await find('OnCropModeEnded')).length === 1);

// ======== text editing ========
await reset();
await page.evaluate((h) => window.setBlocks(h), blk('t', 'text', 100, 100, 240, 40, {}, '<div class="text-content" style="font-size:24px">Hello</div>'));
await page.mouse.dblclick(at(150, 115).x, at(150, 115).y);
ok('dblclick on text opens an editor', await page.evaluate(() => !!document.querySelector('textarea.text-editor')));
ok('editor starts with the block text', await page.evaluate(() => document.querySelector('textarea.text-editor').value === 'Hello'));
ok('original text hidden while editing', await page.evaluate(() => document.querySelector('[data-id="t"]').dataset.editing === 'true'));
ok('dblclick on a block never creates a new block', !(await find('OnCreateAt')).length);
await page.keyboard.press('Control+a'); await page.keyboard.type('Line one\nLine two');
await page.keyboard.press('Control+Enter');
const te = (await find('OnTextEdited'))[0];
ok('ctrl+enter commits text with fitted size', te && te[1] === 't' && te[2] === 'Line one\nLine two' && te[3] === 240 && te[4] >= 60, JSON.stringify(te));
ok('editor removed after commit', await page.evaluate(() => !document.querySelector('textarea.text-editor') && !document.querySelector('[data-id="t"]').dataset.editing));
await clear();
await page.evaluate(() => window.canvas.beginTextEdit('t', false));
await page.keyboard.type('xyz'); await page.keyboard.press('Escape');
ok('escape cancels without a call', !(await find('OnTextEdited')).length);
await page.evaluate(() => window.canvas.beginTextEdit('t', false));
await page.keyboard.type('!'); await page.mouse.click(at(800, 500).x, at(800, 500).y);
ok('clicking away commits', (await find('OnTextEdited')).length === 1);
await clear();
await page.evaluate(() => window.canvas.beginTextEdit('t', true)); await page.keyboard.press('Escape');
const abandoned = (await find('OnTextEdited'))[0];
ok('abandoned new note is reported empty so C# removes it', abandoned && abandoned[2] === '' && abandoned[3] === 0, JSON.stringify(abandoned));
await clear();
await page.mouse.click(at(150, 115).x, at(150, 115).y); await page.keyboard.press('Enter');
ok('Enter on a selected text block edits it', await page.evaluate(() => !!document.querySelector('textarea.text-editor')));
await page.keyboard.press('Escape');
// zooming while editing commits
await page.evaluate(() => window.canvas.beginTextEdit('t', false)); await page.keyboard.type('z'); await clear();
await page.mouse.move(at(500, 300).x, at(500, 300).y); await page.mouse.wheel(0, -100);
ok('zooming while editing commits the edit', (await find('OnTextEdited')).length === 1 && await page.evaluate(() => !document.querySelector('textarea.text-editor')));
await reset();

// ======== level of detail ========
const thumb = await page.evaluate(async () => URL.createObjectURL(await window.png(100, 100, '#c33')));
const full = await page.evaluate(async () => URL.createObjectURL(await window.png(1200, 1200, '#c33')));
await page.evaluate(([t, f, h]) => window.setBlocks(h.replace(/THUMB/g, t).replace(/FULL/g, f)), [thumb, full,
  blk('i', 'image', 100, 100, 300, 300, { crop: '0,0,1,1' }, '<div class="media-frame"><img class="media-img" src="THUMB" data-thumb="THUMB" data-full="FULL" style="left:0%;top:0%;width:100%;height:100%"></div>')]);
await page.waitForTimeout(300);
ok('small on screen: thumbnail', await page.evaluate(() => document.querySelector('img').getAttribute('src') === document.querySelector('img').dataset.thumb));
await page.mouse.move(at(250, 250).x, at(250, 250).y); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
await page.waitForTimeout(400);
ok('zoomed in: swaps to the full picture', await page.evaluate(() => document.querySelector('img').getAttribute('src') === document.querySelector('img').dataset.full));
await page.keyboard.press('Control+Shift+ArrowLeft'); // no-op key, keeps focus
await page.keyboard.down('Shift'); await page.mouse.wheel(0, 9000); await page.keyboard.up('Shift'); // pan far away
await page.waitForTimeout(400);
ok('panned off screen: back to the thumbnail', await page.evaluate(() => document.querySelector('img').getAttribute('src') === document.querySelector('img').dataset.thumb));
await reset();

// ======== import: paste and drop ========
const dims = (url) => page.evaluate((u) => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = u; }), url);
await page.mouse.move(at(300, 200).x, at(300, 200).y);
await page.evaluate(async () => window.pasteFiles([new File([await window.png(1600, 1000, '#36c')], 'big.png', { type: 'image/png' })]));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'));
let ing = (await find('OnIngested'))[0][1];
ok('paste image -> one image item at the pointer', ing.items.length === 1 && ing.items[0].kind === 'image' && Math.abs(ing.x - 300) < 1 && Math.abs(ing.y - 200) < 1, JSON.stringify(ing).slice(0, 200));
ok('image item has natural size', ing.items[0].width === 1600 && ing.items[0].height === 1000);
ok('thumbnail made (512 longest edge, separate blob)', ing.items[0].thumbUrl !== ing.items[0].fullUrl && JSON.stringify(await dims(ing.items[0].thumbUrl)) === '[512,320]', JSON.stringify(await dims(ing.items[0].thumbUrl)));
ok('item carries a media id and name', !!ing.items[0].mediaId && ing.items[0].name === 'big.png');
await clear();
await page.evaluate(async () => window.pasteFiles([new File([await window.png(5200, 2600, '#393', 'image/jpeg')], 'huge.jpg', { type: 'image/jpeg' })]));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'), null, { timeout: 15000 });
ing = (await find('OnIngested'))[0][1];
ok('huge image downscaled to 4096 longest edge', ing.items[0].width === 4096 && ing.items[0].height === 2048, `${ing.items[0].width}x${ing.items[0].height}`);
await clear();
await page.evaluate(async () => window.dropFiles([new File([await window.png(100, 80, '#c93')], 'a.png', { type: 'image/png' }), new File([await window.png(60, 60, '#93c')], 'b.png', { type: 'image/png' })], 600, 400));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'));
ing = (await find('OnIngested'))[0][1];
ok('drop two images -> two items at the drop point', ing.items.length === 2 && Math.abs(ing.x - (600 - vb.x)) < 1 && Math.abs(ing.y - (400 - vb.y)) < 1, JSON.stringify([ing.x, ing.y, ing.items.length]));
ok('small image keeps its own file as the thumbnail', ing.items[1].thumbUrl === ing.items[1].fullUrl);
await clear();
await page.evaluate(() => window.pasteFiles([new File([new Uint8Array(16 * 1024 * 1024)], 'toolarge.png', { type: 'image/png' })]));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnNotice'));
ok('oversize image is skipped with a notice', /toolarge\.png is over 15 MB/.test((await find('OnNotice'))[0][1]) && !(await find('OnIngested')).length, JSON.stringify(await calls()));
await clear();
await page.evaluate(() => window.pasteFiles([new File(['x'], 'notes.pdf', { type: 'application/pdf' })]));
ok('unsupported file is skipped with a notice', (await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnNotice') && window.__calls.find(c => c[0] === 'OnNotice')[1].includes('notes.pdf'), null, { timeout: 5000 }).then(() => true)));
await clear();
await page.evaluate(() => window.pasteText('A note\nfor the board'));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'));
ing = (await find('OnIngested'))[0][1];
ok('pasted text -> text item', ing.items[0].kind === 'text' && ing.items[0].text === 'A note\nfor the board');
await clear();
const dataUrl = await page.evaluate(async () => { const b = await window.png(30, 20, '#f60'); return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); });
await page.evaluate((u) => window.pasteText(u), dataUrl);
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'));
ing = (await find('OnIngested'))[0][1];
ok('pasted image data link -> image item', ing.items[0].kind === 'image' && ing.items[0].width === 30 && ing.items[0].height === 20, JSON.stringify(ing).slice(0, 160));
await clear();
await page.evaluate(() => window.pasteText('https://example.invalid/pic.png'));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'), null, { timeout: 15000 });
ing = (await find('OnIngested'))[0][1];
ok('unreachable image link falls back to text with a notice', ing.items[0].kind === 'text' && (await find('OnNotice')).length >= 1, JSON.stringify(ing).slice(0, 200));

// paste is ignored while typing in an input
await clear();
await page.evaluate(() => { const i = document.createElement('input'); i.id = 'tmp'; document.body.appendChild(i); i.focus(); window.pasteText('should be ignored'); });
await page.waitForTimeout(200);
ok('paste into a normal input is not hijacked', !(await find('OnIngested')).length);
await page.evaluate(() => { document.getElementById('tmp').remove(); window.canvas.focus(); });

// ======== video: import + click to play ========
await clear();
const vlen = await page.evaluate(async () => { const b = await window.makeWebm(); window.__webm = b; return b.size; });
await page.evaluate(() => window.pasteFiles([new File([window.__webm], 'clip.webm', { type: 'video/webm' })]));
await page.waitForFunction(() => window.__calls.some(c => c[0] === 'OnIngested'), null, { timeout: 15000 });
ing = (await find('OnIngested'))[0][1];
const vi = ing.items[0];
ok('video import -> video item with size and poster', vi.kind === 'video' && vi.width === 320 && vi.height === 180 && !!vi.thumbUrl && vi.thumbUrl !== vi.fullUrl, JSON.stringify(vi));
ok('video poster is a real picture', JSON.stringify(await dims(vi.thumbUrl)) === '[320,180]', JSON.stringify(await dims(vi.thumbUrl)));

await page.evaluate(([u, h]) => window.setBlocks(h.replace('SRC', u)), [vi.fullUrl,
  blk('v', 'video', 200, 150, 320, 180, {}, '<div class="media-frame"><video class="media-video" src="SRC" preload="none" loop playsinline muted data-muted="true"></video><button class="play-btn" tabindex="-1"></button></div>')]);
await clear();
const pb = await page.locator('.play-btn').boundingBox();
await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
await page.waitForTimeout(500);
ok('clicking the play button starts the video', await page.evaluate(() => !document.querySelector('video').paused));
ok('block is marked as playing', await page.evaluate(() => document.querySelector('[data-id="v"]').dataset.playing === 'true'));
ok('clicking the button also selects the block', await nSel() === 1);
await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
await page.waitForTimeout(300);
ok('clicking again pauses', await page.evaluate(() => document.querySelector('video').paused && !document.querySelector('[data-id="v"]').dataset.playing));
// dragging from the play button moves the block and does not toggle playback
await clear();
await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await page.mouse.down(); await page.mouse.move(pb.x + pb.width / 2 + 60, pb.y + pb.height / 2 + 48, { steps: 5 }); await page.mouse.up();
ok('dragging by the play button moves, does not play', (await find('OnMoved')).length === 1 && await page.evaluate(() => document.querySelector('video').paused));
// muted attribute sync
await page.evaluate(() => { const v = document.querySelector('video'); v.dataset.muted = 'false'; window.canvas.refresh(); });
ok('refresh syncs the muted property', await page.evaluate(() => document.querySelector('video').muted === false));

// ======== context menu ========
await reset();
await page.evaluate((h) => window.setBlocks(h), blk('m', 'text', 100, 100, 200, 60, {}, '<div class="text-content">menu</div>'));
await page.mouse.click(at(900, 500).x, at(900, 500).y); await clear();
await page.mouse.click(at(150, 130).x, at(150, 130).y, { button: 'right' });
const cm = (await find('OnContextMenu'))[0];
ok('right-click block -> menu for that block', cm && cm[5] === 'm' && Math.abs(cm[1] - 150) < 1 && Math.abs(cm[2] - 130) < 1, JSON.stringify(cm));
ok('right-click selects the block it opened on', await nSel() === 1);
await clear();
await page.mouse.click(at(700, 400).x, at(700, 400).y, { button: 'right' });
const cm2 = (await find('OnContextMenu'))[0];
ok('right-click empty -> menu with no block and world coords', cm2 && cm2[5] === null && Math.abs(cm2[3] - 700) < 1 && Math.abs(cm2[4] - 400) < 1, JSON.stringify(cm2));
ok('right-click empty clears selection', await nSel() === 0);
ok('right-click does not start a drag or pan', !(await find('OnMoved')).length);

// ======== drop highlight ========
await page.evaluate(() => { const vp = document.getElementById('vp'); const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.png', { type: 'image/png' })); vp.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true })); });
ok('dragging a file over shows the drop highlight', await page.evaluate(() => document.getElementById('vp').dataset.drop === 'over'));
await page.evaluate(() => { const vp = document.getElementById('vp'); vp.dispatchEvent(new DragEvent('dragleave', { bubbles: true })); });
ok('leaving clears the highlight', await page.evaluate(() => !document.getElementById('vp').dataset.drop));

// screenshot of a populated board
await page.evaluate(([t, f, h]) => window.setBlocks(h.replace(/THUMB/g, t).replace(/FULL/g, f)), [thumb, full,
  blk('s1', 'text', 80, 60, 300, 40, {}, '<div class="text-content" style="font-size:30px;font-weight:700">Main concept</div>') +
  blk('s2', 'image', 80, 120, 300, 200, { crop: '0,0,1,1' }, '<div class="media-frame"><img class="media-img" src="THUMB" data-thumb="THUMB" data-full="THUMB" style="left:0%;top:0%;width:100%;height:100%"></div>') +
  blk('s3', 'image', 420, 140, 220, 160, { rot: -8, crop: '0,0,1,1' }, '<div class="media-frame"><img class="media-img" src="THUMB" data-thumb="THUMB" data-full="THUMB" style="left:0%;top:0%;width:100%;height:100%"></div>')]);
await page.evaluate(() => window.canvas.setSelection(['s3']));
await page.screenshot({ path: '/tmp/shot-p3.png', clip: { x: 0, y: 0, width: 760, height: 420 } });

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
