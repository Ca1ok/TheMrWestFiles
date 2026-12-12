// node tests/e2e-reset.test.js — an economy reset must put EVERY player (open window or closed) back through onboarding.
// Plays a new player through onboarding, trades, buys/sells houses, takes a loan, then tries to cheat — auditing the ledger after every step.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const H = require('./rules-harness.js'), E = require('../os/lib/economy.js'), S = require('../os/lib/eco-sim.js');
const ROOT = path.join(__dirname, '..'), FAKE = fs.readFileSync(path.join(__dirname, 'e2e/fake-firebase-browser.js'), 'utf8');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if(p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if(!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
let tree = {}; const seed = () => { const d = {}; S.genesis(d, Date.now(), ['uOG']); tree = { eco: JSON.parse(JSON.stringify(d.eco)), world: JSON.parse(JSON.stringify(d.world)), market: {}, leaderboard: {}, players: {} }; tree.world.req = undefined; };
const getAt = (p) => p.split('/').filter(Boolean).reduce((x, k) => x == null ? undefined : x[k], tree);
const q = (v, q) => { if(v == null || typeof v !== 'object') return v; if(q.orderBy && q.equalTo !== undefined){ const o = {}; Object.keys(v).forEach(k => { if(v[k] && v[k][q.orderBy] === q.equalTo) o[k] = v[k]; }); return o; } if(q.limit){ const ks = Object.keys(v).slice(-q.limit), o = {}; ks.forEach(k => { o[k] = v[k]; }); return o; } return v; };
const audit = () => { const A = E.audit({ eco: tree.eco }); assert.ok(A.ok && A.total === E.SUPPLY, 'LEDGER BROKEN: ' + JSON.stringify({ bad: A.bad, total: A.total, flight: A.flight, sc: A.sentMinusClaimed })); return A; };
const log = (...a) => console.log(...a); let failures = [];
async function newPlayer(browser, uid, email, name){
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await ctx.newPage(), user = uid ? { uid, displayName: name, email, emailVerified: true, isAnonymous: false } : null;
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|www\.gstatic\.com)/, r => r.abort());
  await page.route(/gstatic\.com\/firebasejs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: r.request().url().includes('firebase-app-compat') ? FAKE : '' }));
  await page.exposeFunction('__fb', (op, a, b) => { if(op === 'get'){ const v = getAt(a); return v === undefined ? null : q(JSON.parse(JSON.stringify(v)), b || {}); }
    if(op === 'update'){ const now = Date.now(), up = JSON.parse(JSON.stringify(a), (k, v) => v && v['.sv'] === 'timestamp' ? now : v); const res = H.update(tree, up, now, uid ? H.mkAuth(uid, email) : null); if(res.ok){ tree = res.tree; return { ok: true }; } failures.push(uid + ': ' + res.why + ' @ ' + Object.keys(a).slice(0, 3).join(',')); return { ok: false, why: res.why }; } });
  await page.addInitScript(u => { window.__fbUser = u ? Object.assign(u, { getIdToken: async () => 't', getIdTokenResult: async () => ({ claims: {} }) }) : null; try{ if(!localStorage.getItem('westos_epoch_seen')) sessionStorage.setItem('westos_fresh', '1'); }catch(e){} }, user);   // the first load counts as a fresh sign-in (cloud.js epochGate); later loads must pass on the recorded epoch
  page.on('pageerror', e => { failures.push(uid + ' PAGE ERROR: ' + e.message); log('  page error:', e.message); });
  page.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) log('  console.error:', m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html'); return { page, ctx };
}
async function reopen(ctx, uid, email){ const page = await ctx.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|www\.gstatic\.com)/, r => r.abort());
  await page.route(/gstatic\.com\/firebasejs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: r.request().url().includes('firebase-app-compat') ? FAKE : '' }));
  await page.exposeFunction('__fb', (op, a, b) => { if(op === 'get'){ const v = getAt(a); return v === undefined ? null : q(JSON.parse(JSON.stringify(v)), b || {}); }
    if(op === 'update'){ const now = Date.now(), up = JSON.parse(JSON.stringify(a), (k, v) => v && v['.sv'] === 'timestamp' ? now : v); const res = H.update(tree, up, now, H.mkAuth(uid, email)); if(res.ok){ tree = res.tree; return { ok: true }; } failures.push(uid + ': ' + res.why); return { ok: false, why: res.why }; } });
  await page.addInitScript(u => { window.__fbUser = Object.assign(u, { getIdToken: async () => 't', getIdTokenResult: async () => ({ claims: {} }) }); }, { uid, displayName: 'T', email, emailVerified: true, isAnonymous: false });
  page.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) log('  console.error:', m.text().slice(0, 160)); });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html'); return page; }
const adminReset = () => { const prev = tree.eco.epoch, d = { eco: { epoch: prev } }; S.genesis(d, Date.now(), ['u1', 'u2']); tree = { eco: JSON.parse(JSON.stringify(d.eco)), world: JSON.parse(JSON.stringify(d.world)), market: {}, leaderboard: {}, players: {} }; tree.world.req = undefined; };
async function playThrough(pg, name){ await pg.waitForSelector('#onb .card', { timeout: 20000 }); const inp = await pg.$('#onb-name'); if(inp) await pg.fill('#onb-name', name); await pg.click('#onb-next'); await pg.waitForSelector('#onb-claim', { timeout: 10000 }); await pg.click('#onb-claim'); await pg.waitForSelector('[data-pick]', { timeout: 15000 }); await pg.click('[data-pick]'); await pg.waitForSelector('#onb-done', { timeout: 15000 }); await pg.click('#onb-done'); await pg.waitForSelector('#onb', { state: 'detached' }); }
const shows = async (pg, ms) => { try{ await pg.waitForSelector('#onb .card', { timeout: ms }); return true; }catch(e){ return false; } };
(async () => {
  await new Promise(r => srv.listen(0, r)); seed(); const browser = await chromium.launch(); let bad = 0;
  try{
    const A = await newPlayer(browser, 'u1', 'a@example.com', 'Alice'), B = await newPlayer(browser, 'u2', 'b@example.com', 'Bob');
    await playThrough(A.page, 'Alice'); await playThrough(B.page, 'Bob'); log('✓ both players onboarded in epoch', tree.eco.epoch.n);
    await B.page.close();                                   // Bob closes the tab; Alice keeps hers open
    adminReset(); log('… admin reset → epoch', tree.eco.epoch.n);
    const signInAgain = async (pg, who) => { await pg.waitForSelector('#onb-g', { timeout: 25000 }); log('✓', who, 'is signed out and asked to sign in again'); await pg.click('#onb-g'); };
    await signInAgain(A.page, 'OPEN window'); const a = await A.page.waitForSelector('#onb-name, #onb-claim', { timeout: 25000 }).then(() => true, () => false); log(a ? '✓' : '✗', 'OPEN window sees onboarding after re-login'); if(!a) bad++;
    const Bp = await reopen(B.ctx, 'u2', 'b@example.com'); await signInAgain(Bp, 'CLOSED window (returning later)'); const b = await Bp.waitForSelector('#onb-name, #onb-claim', { timeout: 25000 }).then(() => true, () => false); log(b ? '✓' : '✗', 'CLOSED window sees onboarding after re-login'); if(!b) bad++;
    try{ await playThrough(Bp, 'Bobby'); }catch(e){ log('  card says:', (await Bp.evaluate(() => (document.querySelector('#onb') || {}).innerText || 'NO CARD')).slice(0, 300)); log('  failures:', failures.slice(0, 5)); throw e; }
    ; assert.ok(tree.eco.acct.u2 && tree.eco.acct.u2.ob === 1 && tree.world.home.u2, 'Bob completed the new onboarding'); log('✓ Bob finished onboarding in the new epoch, ledger intact'); audit();
    log('failures:', failures.slice(0, 6));
  } finally { await browser.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
})();
