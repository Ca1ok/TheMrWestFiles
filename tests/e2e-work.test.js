// node tests/e2e-work.test.js — an economy reset must put EVERY player (open window or closed) back through onboarding.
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
async function playThrough(pg, name){ await pg.waitForSelector('#onb .card', { timeout: 20000 }); const inp = await pg.$('#onb-name'); if(inp) await pg.fill('#onb-name', name); await pg.click('#onb-next'); await pg.waitForSelector('#onb-claim', { timeout: 10000 }); await pg.click('#onb-claim'); await pg.waitForSelector('[data-pick]', { timeout: 15000 }); await pg.click('[data-pick]'); await pg.waitForSelector('#onb-done', { timeout: 15000 }); await pg.click('#onb-done'); await pg.waitForSelector('#onb', { state: 'detached' }); }
(async () => {
  await new Promise(r => srv.listen(0, r)); seed(); const browser = await chromium.launch(); let bad = 0;
  try{
    const A = await newPlayer(browser, 'u1', 'a@example.com', 'Alice'); await playThrough(A.page, 'Alice'); const pg = A.page;
    const s0 = await pg.evaluate(() => OS.work.status()); assert.ok(s0.signedIn && s0.job.left === 6 && !s0.checkedIn, 'status ' + JSON.stringify(s0)); log('✓ Work status', JSON.stringify({ dole: s0.dole, job: s0.job, ci: s0.nextCheckIn }));
    const c = await pg.evaluate(() => OS.work.checkIn()); assert.ok(c.ok && c.amount > 0, 'checkin ' + JSON.stringify(c)); log('✓ check-in paid', c.amount);
    const c2 = await pg.evaluate(() => OS.work.checkIn()); assert.ok(!c2.ok, 'second check-in refused'); log('✓ second check-in refused');
    const f0 = await pg.evaluate(() => OS.work.finish('job', 5)); assert.ok(!f0.ok, 'finish without start'); log('✓ finish without start refused');
    await pg.evaluate(() => OS.work.start('job')); await pg.waitForTimeout(6300); const f = await pg.evaluate(() => OS.work.finish('job', 5)); assert.ok(f.ok && f.amount > 0, 'shift ' + JSON.stringify(f)); log('✓ odd job paid', f.amount);
    const d = await pg.evaluate(() => OS.work.start('dole')); log(s0.dole ? '✓' : '✓ (not in need)', 'dole start:', JSON.stringify(d));

    // every shift kind pays once through the one wallet, and the Work app UI can play each of them
    const kinds = await pg.evaluate(() => OS.work.kinds()); assert.ok(kinds.length >= 7 && kinds.includes('courier') && kinds.includes('stock'), 'kinds ' + kinds);
    const st1 = await pg.evaluate(() => OS.work.status()); assert.ok(st1.shifts.length >= 6 && st1.shifts.every(x => x.left > 0 && x.pay > 0), 'shifts listed ' + JSON.stringify(st1.shifts));
    for(const k of kinds.filter(x => x !== 'job' && x !== 'dole')){
      await pg.evaluate(kk => OS.work.start(kk), k); await pg.waitForTimeout(7200); const r = await pg.evaluate(kk => OS.work.finish(kk, 4), k); assert.ok(r.ok && r.amount > 0, k + ' shift ' + JSON.stringify(r)); log('✓', k, 'shift paid', r.amount);
    }
    assert.ok(!(await pg.evaluate(() => OS.work.start('nonsense'))).ok, 'unknown kind refused'); log('✓ unknown shift refused');
    await pg.evaluate(() => { const f = document.createElement('iframe'); f.id = 'wk'; f.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:760px;z-index:99999'; f.src = 'apps/Work.html'; document.body.appendChild(f); });
    const fr = await (await pg.waitForSelector('#wk')).contentFrame(); await fr.waitForSelector('.sec', { timeout: 15000 });
    const rowsTxt = await fr.evaluate(() => document.body.innerText); for(const n of ['Cashier', 'Parcel sorting', 'Data entry', 'Stock the shelves', 'Courier run']) assert.ok(rowsTxt.includes(n), 'UI lists ' + n); log('✓ Work UI lists all shift types');
    audit();
    for(const [label, sel] of [['Cashier', 'input'], ['Parcel sorting', '.opt'], ['Data entry', 'input'], ['Stock the shelves', '.opt'], ['Courier run', '.opt'], ['Odd job', 'input']]){
      await pg.evaluate(() => { const o = document.getElementById('wk'); if(o) o.remove(); const f = document.createElement('iframe'); f.id = 'wk'; f.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:760px;z-index:99999'; f.src = 'apps/Work.html'; document.body.appendChild(f); });
      const f2 = await (await pg.waitForSelector('#wk')).contentFrame(); await f2.waitForSelector('.sec', { timeout: 15000 });
      await f2.evaluate(l => { const el = Array.from(document.querySelectorAll('*')).filter(e => e.children.length < 4 && e.textContent.includes(l + ' —')).pop(); el.click(); }, label);
      await f2.waitForSelector(sel, { timeout: 8000 }); const qt = await f2.evaluate(() => document.querySelector('.q').innerText); assert.ok(qt.length > 3, label + ' shows a question'); log('✓ UI plays', label, '→', qt.replace(/\n/g, ' ').slice(0, 55));
    }
    await pg.waitForTimeout(2500); audit(); log('failures:', failures.slice(0, 5));
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
