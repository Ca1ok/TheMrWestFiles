// node tests/e2e-beta.test.js — the admin-only beta map (Westnida)
// (copied harness) node tests/e2e-games.test.js — Games regressions: Balance the Equation accepts typed numbers; Colour Blocks registers real clicks and keeps its tiles while hovering; the Work app renders. — an economy reset must put EVERY player (open window or closed) back through onboarding.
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
  await new Promise(r => srv.listen(0, r)); seed(); const browser = await chromium.launch();
  try{
    // 1) a NORMAL player can never reach the beta map, even by setting the preference by hand
    const P = await newPlayer(browser, 'u1', 'a@example.com', 'Alice'); await playThrough(P.page, 'Alice'); const pg = P.page;
    await pg.evaluate(() => localStorage.setItem('wosBetaMap', '1')); assert.strictEqual(await pg.evaluate(() => OS.realworld.beta()), false, 'player: beta refused'); 
    await pg.evaluate(async () => { await OS.realworld.enter(); }); await pg.waitForTimeout(3500);
    assert.strictEqual(await pg.evaluate(() => !!window.RW_BETA || !!(window.RWTerrain && window.RWTerrain.beta)), false, 'player: old terrain'); log('✓ player with the pref set by hand still gets the old map');
    await pg.waitForTimeout(3000); assert.ok(getAt('world/rt') !== undefined, 'player presence is written as before'); log('✓ live players still publish presence');

    // 2) the ADMIN with the toggle on: Westnida ground, regions banner, sandbox economy, invisible to players
    const A = await newPlayer(browser, 'adm', 'kirattdhaliwal@gmail.com', 'Boss'); await playThrough(A.page, 'Boss'); const ap = A.page;
    assert.strictEqual(await ap.evaluate(() => OS.auth.isAdmin()), true, 'admin signed in');
    const rtBefore = JSON.stringify(getAt('world/rt') || {}), cashBefore = await ap.evaluate(() => OS.bank ? JSON.stringify(OS.bank.summary ? OS.bank.summary() : {}) : '');
    await ap.evaluate(() => localStorage.setItem('wosBetaMap', '1')); assert.strictEqual(await ap.evaluate(() => OS.realworld.beta()), true, 'admin: beta wanted');
    const ok = await ap.evaluate(async () => OS.realworld.enter()); assert.ok(ok, 'admin enters the world'); await ap.waitForTimeout(6000);
    assert.strictEqual(await ap.evaluate(() => window.RW_BETA === true && window.RWTerrain.beta === true && !!window.RWWestnida), true, 'admin: Westnida ground loaded'); log('✓ admin with the toggle on is on the Westnida ground');
    const h = await ap.evaluate(() => { let mx = 0; for(let x = -4500; x < 4500; x += 150) for(let z = -8000; z < 8000; z += 150) mx = Math.max(mx, RWTerrain.height(x, z)); return [RWTerrain.height(-6900, -9800), mx]; }); assert.ok(h[0] < 0.2 && h[1] > 100, 'ground heights ' + h.join(','));
    const vis = await ap.evaluate(() => { const b = document.getElementById('rwBeta'), f = document.getElementById('rwBetaFrame'); return [b && getComputedStyle(b).display, f && getComputedStyle(f).display, b && b.textContent]; }); assert.ok(vis[0] === 'flex' && vis[1] === 'flex' && /BETA MAP/.test(vis[2]), 'beta badge + amber frame are visible in the world: ' + JSON.stringify(vis)); log('✓ visual distinction: badge + amber frame');
    assert.ok(await ap.evaluate(() => { const R = RWTerrain.roadsMod(), sp = RWTerrain.spawn(), c = R.corridor(sp.x, sp.z); return R.EDGES.length >= 100 && c && c.d < c.hw && window.RealWorld.config.far >= 30000; }), 'roads exist, spawn is on a road, view distance is huge'); log('✓ roads + spawn on a road + 30 km view distance');
    const loc = await ap.evaluate(() => (document.querySelector('#rwLoc') || {}).textContent || ''); assert.ok(/County|Westnida|Boomtown|[A-Z]/.test(loc), 'region banner: "' + loc + '"'); log('✓ region banner:', loc);
    const buy = await ap.evaluate(async () => { const r = await OS.homes.buy('h5', false); const v = await OS.homes.buyVehicle('wren', 0); const p = await OS.homes.buyPlot('f'); return [r, v, p]; }); assert.ok(buy.every(r => r.ok === false && /beta map/i.test(r.msg)), 'purchases refused in the beta: ' + JSON.stringify(buy)); log('✓ buying/selling is switched off in the beta (nothing charged)');
    await ap.waitForTimeout(3500); const rtAfter = getAt('world/rt') || {}; assert.ok(!JSON.stringify(rtAfter).includes('adm'), 'the beta tester never publishes presence'); log('✓ beta tester is invisible to live players');
    const cashAfter = await ap.evaluate(() => OS.bank ? JSON.stringify(OS.bank.summary ? OS.bank.summary() : {}) : ''); assert.strictEqual(cashAfter, cashBefore, 'the admin wallet did not move');
    // WestMap shows the beta map for the admin who switched it on, and the old map for everybody else
    await ap.evaluate(() => OS.open('WestMap')); await ap.waitForTimeout(4000); const wf = ap.frames().find(f => /WestMap\.html/.test(f.url())); await wf.waitForFunction(() => window.RealWorld && RealWorld.Far && document.getElementById('betaTag'), null, { timeout: 40000 }); const wv = await wf.evaluate(() => [!!window.RW_BETA, !!document.getElementById('betaTag'), !!(window.RealWorld && RealWorld.Far), RWTerrain.beta]); assert.ok(wv[0] && wv[1] && wv[2] && wv[3], 'WestMap runs on the beta map for the admin: ' + JSON.stringify(wv)); log('✓ WestMap shows the beta map (badge + Westnida ground)');
    await pg.evaluate(() => OS.open('WestMap')); await pg.waitForTimeout(7000); const pf = pg.frames().find(f => /WestMap\.html/.test(f.url())); const pv = await pf.evaluate(() => [!!window.RW_BETA, !!document.getElementById('betaTag')]); assert.ok(!pv[0] && !pv[1], 'a player never sees the beta in WestMap: ' + JSON.stringify(pv)); log('✓ players still get the old WestMap');
    const keys = await ap.evaluate(() => { OS.prefs.set('rwPosB', { x: 1, z: 2, yaw: 0 }); return [OS.prefs.get('rwPos'), OS.prefs.get('rwPosB')]; }); assert.ok(!(keys[0] && keys[0].x === 1), 'beta positions are saved under their own key');
    audit(); log('✓ economy audit clean'); log('e2e-beta.test.js: all passed');
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
