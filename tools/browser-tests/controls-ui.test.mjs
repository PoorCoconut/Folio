// Tests for the "listening" layer in wwwroot/js/controls-ui.js, with real keyboard and mouse input.
import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8765/controls-ui.html');
await page.waitForFunction('window.ready');
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };

// start listening without waiting for it, so we can send input meanwhile
const listen = (kinds, label = 'Test action') => page.evaluate(([k, l]) => { window.__res = undefined; window.ui.capture(k, l).then((r) => { window.__res = r === null ? 'null' : r; }); }, [kinds, label]);
const result = async () => { await page.waitForFunction('window.__res !== undefined', null, { timeout: 2000 }).catch(() => {}); const r = await page.evaluate('window.__res'); return r === 'null' ? null : r === undefined ? undefined : JSON.parse(r); };
const overlay = () => page.evaluate(() => !!document.querySelector('.capture-overlay'));

await listen(['key'], 'Fit view');
ok('overlay appears and names the action', (await overlay()) && (await page.textContent('.capture-title')).includes('Fit view'));
ok('hint says what to do', /key/.test(await page.textContent('.capture-hint')) && /Esc cancels/.test(await page.textContent('.capture-hint')));
await page.keyboard.press('Control+Shift+KeyG');
let r = await result();
ok('key combination captured by physical letter with modifiers', r && r.type === 'key' && r.code === 'KeyG' && r.mod && r.shift && !r.alt, JSON.stringify(r));
ok('overlay is gone afterwards', !(await overlay()));

await listen(['key']);
await page.keyboard.down('Shift');
ok('a modifier on its own does not finish a key capture', (await page.evaluate('window.__res')) === undefined && (await overlay()));
await page.keyboard.press('ArrowLeft');
await page.keyboard.up('Shift');
r = await result();
ok('Shift then Left gives Shift+Left', r && r.code === 'ArrowLeft' && r.shift, JSON.stringify(r));

await listen(['key']);
await page.keyboard.press('Escape');
r = await result();
ok('Esc cancels (null) and is not captured', r === null && !(await overlay()), JSON.stringify(r));

await listen(['key']);
await page.keyboard.press('Space');
r = await result();
ok('Space is captured as Space', r && r.code === 'Space', JSON.stringify(r));

await listen(['key']);
await page.keyboard.press('Delete');
r = await result();
ok('Delete is captured', r && r.code === 'Delete', JSON.stringify(r));

await listen(['modifier']);
await page.keyboard.press('KeyA');
ok('a modifier action ignores ordinary keys', (await page.evaluate('window.__res')) === undefined && (await overlay()));
await page.keyboard.down('Alt'); await page.keyboard.up('Alt');
r = await result();
ok('a modifier action takes Alt on its own', r && r.type === 'modifier' && r.key === 'alt', JSON.stringify(r));

await listen(['modifier']);
await page.keyboard.down('Control'); await page.keyboard.up('Control');
r = await result();
ok('Ctrl becomes the "mod" modifier', r && r.key === 'mod', JSON.stringify(r));

await listen(['wheel']);
await page.mouse.move(450, 300);
await page.keyboard.down('Control');
await page.mouse.wheel(0, 120);
await page.keyboard.up('Control');
r = await result();
ok('wheel with Ctrl captured', r && r.type === 'wheel' && r.mod && !r.shift, JSON.stringify(r));

await listen(['wheel']);
await page.keyboard.press('KeyA');
await page.mouse.click(450, 300);
ok('a wheel action ignores keys and clicks', (await page.evaluate('window.__res')) === undefined && (await overlay()));
await page.mouse.wheel(0, 50);
r = await result();
ok('plain wheel captured', r && r.type === 'wheel' && !r.mod && !r.shift && !r.alt, JSON.stringify(r));

await listen(['pointer']);
await page.mouse.move(450, 300);
await page.keyboard.down('Alt');
await page.mouse.down();
await page.mouse.up();
await page.keyboard.up('Alt');
r = await result();
ok('Alt + left button captured', r && r.type === 'pointer' && r.button === 0 && r.alt, JSON.stringify(r));

await listen(['pointer']);
await page.mouse.down({ button: 'middle' }); await page.mouse.up({ button: 'middle' });
r = await result();
ok('middle button captured', r && r.button === 1, JSON.stringify(r));

await listen(['pointer']);
await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' });
r = await result();
ok('right button captured (no browser menu)', r && r.button === 2, JSON.stringify(r));

await listen(['key', 'wheel']);
await page.mouse.wheel(0, 50);
r = await result();
ok('an action that takes several kinds accepts any of them', r && r.type === 'wheel', JSON.stringify(r));

await listen(['key']);
await page.click('.capture-overlay [data-cancel]');
r = await result();
ok('Cancel button cancels', r === null && !(await overlay()), JSON.stringify(r));

// nothing leaks to the page while listening, and the page works again afterwards
await page.evaluate('window.__keys.length = 0');
await listen(['key']);
await page.keyboard.press('KeyZ');
await result();
ok('the page does not see keys pressed while listening', (await page.evaluate('window.__keys.length')) === 0, JSON.stringify(await page.evaluate('window.__keys')));
await page.keyboard.press('KeyQ');
ok('the page sees keys again after listening ends', (await page.evaluate('window.__keys')).includes('q'));

// the page-level helpers return the same shapes the C# side reads
const desc = JSON.parse(await page.evaluate(() => window.ui.describe('', false)));
ok('describe returns groups with rows, chips and kinds', desc[0].name === 'View' && Array.isArray(desc[0].rows[0].kinds) && desc[0].rows[0].bindings[0].text.length > 0);
const lab = JSON.parse(await page.evaluate(() => window.ui.labels('')));
ok('labels returns shortcut text', lab['block.duplicate'] === 'Ctrl+D' || lab['block.duplicate'] === 'Cmd+D', lab['block.duplicate']);
const plan = JSON.parse(await page.evaluate(() => window.ui.plan('', 'edit.undo', JSON.stringify({ type: 'key', code: 'KeyU', mod: true }), 0, false)));
ok('plan returns status and overrides text', plan.status === 'ok' && typeof plan.overrides === 'string');
ok('remove, reset and sanitize return text', typeof (await page.evaluate(() => window.ui.remove('', 'edit.redo', 0, false))) === 'string' && (await page.evaluate(() => window.ui.reset(JSON.stringify({ 'view.fit': [] }), 'view.fit'))) === '' && (await page.evaluate(() => window.ui.sanitize('{oops'))) === '');

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
