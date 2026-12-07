import { createRequire } from 'module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext();
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://localhost:8765/guest-storage.html'); await page.waitForFunction('window.ready');
let pass = 0, fail = 0;
const ok = (name, cond, extra='') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };

ok('IndexedDB is available', await page.evaluate(() => window.g.isAvailable()));
await page.evaluate(() => window.g.clearAll());
ok('starts empty', await page.evaluate(async () => (await window.g.getAll('boards')) === '[]'));

await page.evaluate(async () => {
  await window.g.put('folders', JSON.stringify({ id: 'f1', parentId: null, name: 'Characters', sortOrder: 0 }));
  await window.g.putMany('boards', JSON.stringify([{ id: 'b1', name: 'One' }, { id: 'b2', name: 'Two' }]));
  await window.g.putMany('blocks', JSON.stringify([{ id: 'k1', boardId: 'b1', x: 1 }, { id: 'k2', boardId: 'b1', x: 2 }, { id: 'k3', boardId: 'b2', x: 3 }]));
});
ok('stores and reads back records', await page.evaluate(async () => JSON.parse(await window.g.getAll('boards')).length === 2 && JSON.parse(await window.g.getAll('folders'))[0].name === 'Characters'));
ok('blocks are looked up per board', await page.evaluate(async () => JSON.parse(await window.g.getBlocks('b1')).length === 2 && JSON.parse(await window.g.getBlocks('b2')).length === 1));
await page.evaluate(() => window.g.put('blocks', JSON.stringify({ id: 'k1', boardId: 'b1', x: 99 })));
ok('put replaces an existing record', await page.evaluate(async () => JSON.parse(await window.g.getBlocks('b1')).find(b => b.id === 'k1').x === 99));
await page.evaluate(() => window.g.removeMany('blocks', JSON.stringify(['k2'])));
ok('removes specific records', await page.evaluate(async () => JSON.parse(await window.g.getBlocks('b1')).length === 1));
await page.evaluate(() => window.g.removeBlocksOfBoard('b1'));
ok('removes every block of a board, leaving others', await page.evaluate(async () => JSON.parse(await window.g.getBlocks('b1')).length === 0 && JSON.parse(await window.g.getBlocks('b2')).length === 1));

// media round trip
const item = await page.evaluate(async () => { const f = new File([await window.png(40, 30, '#c33')], 'a.png', { type: 'image/png' }); const r = await window.ing.filesToItems([f]); return r.items[0]; });
ok('stores media blobs', await page.evaluate((id) => window.g.putMedia(id), item.mediaId));
ok('unknown media is reported as not stored', await page.evaluate(() => window.g.putMedia('nope')) === false);

await page.reload(); await page.waitForFunction('window.ready');
ok('data survives a page reload', await page.evaluate(async () => JSON.parse(await window.g.getAll('boards')).length === 2 && JSON.parse(await window.g.getBlocks('b2')).length === 1));
const urls = JSON.parse(await page.evaluate((id) => window.g.mediaUrls(JSON.stringify([id, 'missing'])), item.mediaId));
ok('after reload, stored media gets fresh working URLs', !!urls[item.mediaId] && !urls.missing);
ok('...and they load as the original picture', await page.evaluate((u) => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth === 40 && i.naturalHeight === 30); i.onerror = () => r(false); i.src = u; }), urls[item.mediaId].full));
ok('media can be loaded back for upload', await page.evaluate((id) => window.g.loadMedia(id).then(async (ok) => ok && !!window.ing.getMedia(id)), item.mediaId));

await page.evaluate(() => window.g.clearAll());
ok('clearAll wipes everything', await page.evaluate(async () => (await window.g.getAll('boards')) === '[]' && (await window.g.getAll('folders')) === '[]' && JSON.parse(await window.g.mediaUrls(JSON.stringify(['x']))).x === undefined));

// ---- upload helper with a fake network ----
await page.evaluate(async () => {
  window.__reqs = []; window.__fail = false;
  window.fetch = async (url, init) => { window.__reqs.push({ url, headers: init.headers, method: init.method, type: init.body.type, size: init.body.size }); return window.__fail ? new Response(JSON.stringify({ message: 'Bucket quota exceeded' }), { status: 413 }) : new Response('{}', { status: 200 }); };
});
const big = await page.evaluate(async () => { const f = new File([await window.png(1600, 900, '#36c')], 'big pic.png', { type: 'image/png' }); const r = await window.ing.filesToItems([f]); return r.items[0]; });
const cfg = { url: 'https://abc.supabase.co', anonKey: 'ANON', token: 'TOKEN', ownerId: 'user-1' };
const up = await page.evaluate(([id, cfg]) => window.ing.uploadMedia(id, cfg), [big.mediaId, cfg]);
const reqs = await page.evaluate(() => window.__reqs);
ok('uploads full and thumbnail under the person\'s own folder', up && up.path === `user-1/${big.mediaId}/full.png` && up.thumbPath === `user-1/${big.mediaId}/thumb.webp`, JSON.stringify(up));
ok('two requests, to the private media bucket', reqs.length === 2 && reqs.every(r => r.url.startsWith('https://abc.supabase.co/storage/v1/object/media/user-1/')), JSON.stringify(reqs.map(r => r.url)));
ok('sends the sign-in token and key', reqs[0].headers.Authorization === 'Bearer TOKEN' && reqs[0].headers.apikey === 'ANON' && reqs[0].method === 'POST');
ok('keeps the content type', reqs[0].type === 'image/png' && reqs[1].type === 'image/webp', JSON.stringify(reqs.map(r => r.type)));
await page.evaluate(() => { window.__reqs.length = 0; });
const small = await page.evaluate(async () => { const f = new File([await window.png(30, 30, '#999')], 's.png', { type: 'image/png' }); return (await window.ing.filesToItems([f])).items[0]; });
const up2 = await page.evaluate(([id, cfg]) => window.ing.uploadMedia(id, cfg), [small.mediaId, cfg]);
ok('a small image (thumbnail is the original) uploads once', up2 && up2.thumbPath === null && (await page.evaluate(() => window.__reqs.length)) === 1, JSON.stringify(up2));
ok('linked or unknown media uploads nothing', await page.evaluate((cfg) => window.ing.uploadMedia('unknown', cfg), cfg) === null);
await page.evaluate(() => { window.__fail = true; });
const err = await page.evaluate(([id, cfg]) => window.ing.uploadMedia(id, cfg).then(() => null, (e) => e.message), [big.mediaId, cfg]);
ok('upload failures surface the server\'s message', err === 'Bucket quota exceeded', String(err));

console.log(`\n${pass} passed, ${fail} failed`);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
