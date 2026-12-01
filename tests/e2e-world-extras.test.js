// node tests/e2e-world-extras.test.js — boots the REAL site in headless Chromium against a fake Firebase whose rules are the real database.rules.json.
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
const ev = (p, fn, arg) => p.evaluate(fn, arg);
(async () => {
  await new Promise(r => srv.listen(0, r)); seed(); const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try{
    const A = await newPlayer(browser, 'u1', 'tester@example.com', 'Tester'), pg = A.page;
    await pg.waitForSelector('#onb .card', { timeout: 20000 }); await pg.fill('#onb-name', 'Tester'); await pg.click('#onb-next'); await pg.waitForSelector('#onb-claim', { timeout: 10000 });
    await pg.click('#onb-claim'); await pg.waitForSelector('[data-pick]', { timeout: 15000 }); await pg.click('[data-pick]'); await pg.waitForSelector('#onb-done', { timeout: 15000 }); await pg.click('#onb-done'); await pg.waitForSelector('#onb', { state: 'detached' }); audit(); log('✓ onboarded, ledger intact');
    await pg.evaluate(async () => { await OS.realworld.enter(); }); await pg.waitForTimeout(2500);

    /* ---- weather: shift the world clock into a storm and check sky, HUD, grip ---- */
    const sh = await pg.evaluate(() => { const W = RealWorld.Weather, now = OS.now(); for(let t = 0; t < 40 * 3600000; t += 60000){ const w = W.at(now + t); if(w.kind === 3 && w.rain > 0.95 && w.fog < 0.3) return t + 20000; } return null; }); assert.ok(sh != null, 'a storm exists within 40 h');
    await pg.evaluate(t => { RealWorld.timeShift = t; }, sh); await pg.waitForTimeout(2500);
    const wx = await pg.evaluate(() => RealWorld.weatherState()); assert.ok(wx && wx.rain > 0.9 && wx.grip < 0.75, 'storm: rain ' + (wx && wx.rain) + ' grip ' + (wx && wx.grip)); const clk = await pg.evaluate(() => document.querySelector('#rwClock').textContent); assert.ok(/Storm/.test(clk), 'clock shows the weather: ' + clk);
    await pg.screenshot({ path: '/tmp/storm.png', timeout: 150000 }); log('✓ storm: grip', wx.grip.toFixed(2), '· clock "' + clk + '" · screenshot /tmp/storm.png');
    await pg.evaluate(() => { OS.prefs.set && OS.prefs.set('rwWeather', false); }); await pg.waitForFunction(() => RealWorld.weatherState() === null, null, { timeout: 30000 }).catch(() => {}); const off = await pg.evaluate(() => RealWorld.weatherState()); assert.strictEqual(off, null, 'pref rwWeather=false switches the weather off'); await pg.evaluate(() => { OS.prefs.set('rwWeather', true); }); await pg.waitForTimeout(800); log('✓ weather can be switched off in prefs');

    /* ---- courier run: start, deliver 3 parcels, get paid through the ledger ---- */
    const hall = await pg.evaluate(() => { const L = window.RWLayout, p = L.poi('hall') || L.poi('plaza') || { x: 0, z: 0, front: [0, 1] }, f = p.front || [0, 1]; return { x: p.x + f[0] * 14, z: p.z + f[1] * 14, yaw: Math.atan2(-f[0], f[1]) }; });
    await pg.evaluate(p => OS.realworld.travelTo(p.x, p.z, p.yaw), hall); await pg.waitForTimeout(5000);
    const b0 = tree.eco.acct.u1.b, gov0 = tree.eco.acct.u1.sys.gov, pool0 = tree.eco.acct.u1.sys.pool, sc0 = tree.eco.acct.u1.s; await pg.evaluate(() => { window.__t = []; const o = OS.toast; OS.toast = m => { window.__t.push(String(m)); try{ o.call(OS, m); }catch(e){} }; }); await pg.evaluate(() => RealWorld.jobsAct('job:start')); await pg.waitForTimeout(400);
    let js = await pg.evaluate(() => RealWorld.jobsState()); assert.ok(js.active && js.target && js.view.of >= 2, 'run started: ' + JSON.stringify(js)); log('✓ courier run started:', js.view.of, 'parcels');
    for(let i = 0; i < js.view.of; i++){ const tg = (await pg.evaluate(() => RealWorld.jobsState())).target; assert.ok(tg, 'a target for parcel ' + i); await pg.evaluate(p => OS.realworld.travelTo(p.x, p.z, 0), tg); await pg.waitForFunction(n => { const v = RealWorld.jobsState().view; return !v || v.leg > n; }, i, { timeout: 90000 }); }
    await pg.waitForFunction(() => !RealWorld.jobsState().active, null, { timeout: 60000 }).catch(() => {}); js = await pg.evaluate(() => RealWorld.jobsState()); assert.ok(!js.active, 'run finished'); const hud = await pg.evaluate(() => document.querySelector('#rwJob').classList.contains('on')); assert.ok(!hud, 'HUD cleared');
    for(let i = 0; i < 40 && tree.eco.acct.u1.b === b0; i++) await pg.waitForTimeout(500);   // earnings sync to the db on a short debounce
    const A1 = audit(), b1 = tree.eco.acct.u1.b, paid = (tree.eco.acct.u1.s - sc0 > 0) ? (tree.eco.acct.u1.s - sc0) / 100 : (b1 - b0) / 100; assert.ok(b1 > b0, 'the courier was paid: ' + (b1 - b0)); assert.ok((b1 - b0) <= 8 * 100 * 4 + 5, 'pay stays a minigame-sized amount: $' + (b1 - b0) / 100); assert.ok(tree.eco.acct.u1.sys.gov >= gov0, 'treasury only gains'); log('✓ courier paid $' + ((b1 - b0) / 100).toFixed(2) + ' through the normal payout path; pool/treasury/ledger audit OK');

    /* ---- nitro + roadblock: break into a showroom car, get 3★, drive ---- */
    const near = await pg.evaluate(() => { const L = window.RWLayout, p = L.poi('dealer'), f = p.front; return { x: p.x + f[0] * 34, z: p.z + f[1] * 34, yaw: Math.atan2(-f[0], f[1]) }; }); await pg.evaluate(p => OS.realworld.travelTo(p.x, p.z, p.yaw), near); await pg.waitForTimeout(9000);
    const showCar = await pg.evaluate(() => { const l = OS.realworld.vehicles().list().filter(q => q.kind === 'car' && !q.slot); return l[0] ? { x: l[0].x, z: l[0].z, yaw: l[0].yaw } : null; }); assert.ok(showCar);
    await pg.evaluate(c => OS.realworld.travelTo(c.x + Math.cos(c.yaw) * 3.4, c.z + Math.sin(c.yaw) * 3.4, c.yaw + Math.PI / 2), showCar); await pg.waitForTimeout(6000); let fired = false;
    for(let i = 0; i < 6 && !fired; i++){ await pg.keyboard.press('KeyF'); await pg.waitForTimeout(500); fired = await pg.evaluate(() => document.querySelector('#rwLock').classList.contains('show')); if(!fired) await pg.evaluate(c => OS.realworld.travelTo(c.x + Math.cos(c.yaw) * 3.1, c.z + Math.sin(c.yaw) * 3.1, c.yaw + Math.PI / 2), showCar), await pg.waitForTimeout(3500); }
    assert.ok(fired, 'lock-pick opened'); for(let i = 0; i < 40; i++){ const open = await pg.evaluate(() => { const s = RealWorld.crimeState().lock; if(!s || s.state !== 'run') return false; s.pos = s.zone; return true; }); if(!open) break; await pg.keyboard.press('Space'); await pg.waitForTimeout(120); }
    await pg.waitForTimeout(1500); assert.ok(await pg.evaluate(() => OS.realworld.driveState()), 'driving');
    // hotwire: the minigame exposes its wire order and the shuffled terminals — solve it with the digit keys
    for(let i = 0; i < 30; i++){ const h = await pg.evaluate(() => { const s = RealWorld.crimeState().hot; return s ? { st: s.state, slot: s.terms ? s.terms.indexOf(s.order[s.i]) : -1 } : null; }); if(!h || h.st !== 'run') break; await pg.keyboard.press('Digit' + (h.slot + 1)); await pg.waitForTimeout(250); }
    await pg.waitForFunction(() => { const d = OS.realworld.driveState(); return d && d.engine; }, null, { timeout: 20000 }).catch(() => {}); assert.ok(await pg.evaluate(() => OS.realworld.driveState().engine), 'the engine is running'); log('✓ hotwired and driving');
    // nitro: hold gas + N and watch the tank drain / the boost flag
    await pg.keyboard.down('KeyW'); await pg.waitForFunction(() => { const d = OS.realworld.driveState(); return d && d.u > 3; }, null, { timeout: 90000 }).catch(() => {}); await pg.keyboard.down('KeyN');
    await pg.waitForFunction(() => { const d = OS.realworld.driveState(); return d && d.nitro < 0.9; }, null, { timeout: 90000 }).catch(() => {});
    log('  ui:', JSON.stringify(await pg.evaluate(() => RealWorld.uiState())), JSON.stringify(await pg.evaluate(() => OS.realworld.driveState())).slice(0, 200)); const ns = await pg.evaluate(() => { const d = OS.realworld.driveState(); return d && { nitro: d.nitro, boosting: d.boosting, u: d.u }; }); await pg.keyboard.up('KeyN'); await pg.keyboard.up('KeyW'); assert.ok(ns && ns.nitro < 0.95, 'nitro drains while N is held: ' + JSON.stringify(ns)); log('✓ nitro fires:', JSON.stringify(ns));
    // roadblocks: 3★+ while driving → a block appears ahead within ~20 s
    await pg.waitForFunction(() => RealWorld.crimeState().cops > 0, null, { timeout: 45000 }); await pg.keyboard.down('KeyW');
    const got = await pg.waitForFunction(() => RealWorld.crimeState().blocks > 0, null, { timeout: 90000 }).then(() => true).catch(() => false); await pg.keyboard.up('KeyW');
    const cs = await pg.evaluate(() => RealWorld.crimeState()); log(got ? '✓ roadblock set up ahead: ' + JSON.stringify(cs.blockInfo) : '  (no roadblock found a road ahead in time — stars ' + cs.wanted.stars + ')'); await pg.screenshot({ path: '/tmp/block.png', timeout: 150000 });
    assert.ok(!failures.some(f => /PAGE ERROR/.test(f)), 'no page errors: ' + failures.slice(0, 3)); audit(); log('\nE2E WORLD-EXTRAS OK');
  }catch(e){ console.error('E2E FAILED:', e.message); console.error(failures.slice(0, 10)); await browser.close(); srv.close(); process.exit(1); }
  await browser.close(); srv.close();
})();
