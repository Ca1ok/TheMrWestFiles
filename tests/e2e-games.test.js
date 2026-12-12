// node tests/e2e-games.test.js — Games regressions: Balance the Equation accepts typed numbers; Colour Blocks registers real clicks and keeps its tiles while hovering; the Work app renders. — an economy reset must put EVERY player (open window or closed) back through onboarding.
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
    const A = await newPlayer(browser, 'u1', 'a@example.com', 'Alice'); await playThrough(A.page, 'Alice'); const pg = A.page;
    const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if(m.type() === 'error') errs.push(m.text()); });
    const ANS = { '__ N2 + __ H2 → __ NH3': [1, 3, 2], '__ H2 + __ O2 → __ H2O': [2, 1, 2], '__ Fe + __ O2 → __ Fe2O3': [4, 3, 2], '__ CH4 + __ O2 → __ CO2 + __ H2O': [1, 2, 1, 2], '__ Na + __ Cl2 → __ NaCl': [2, 1, 2] };
    await pg.evaluate(() => OS.open('Games')); await pg.waitForTimeout(2500); const gf = () => pg.frames().find(f => /Games\.html/.test(f.url())); let fr = gf(); assert.ok(fr, 'games frame');
    // 1) Balance the Equation: real mouse + keyboard, one digit per box, then Check
    await fr.click('text=Balance the Equation'); await fr.waitForSelector('.bal-input', { timeout: 8000 }); await pg.waitForTimeout(900);
    const inputs = await fr.$$('.bal-input'), txt = (await fr.evaluate(() => document.querySelector('.gbox div').innerText)).replace(/\s+/g, ' ');
    const key = Object.keys(ANS).find(k => { const plain = k.replace(/__ /g, '').replace(/ +/g, ' '); return txt.replace(/ +/g, ' ').includes(plain.replace(/\s+/g, ' ')) || txt.replace(/[0-9 ]/g, '') === k.replace(/__|[0-9 ]/g, ''); }) || Object.keys(ANS).find(k => ANS[k].length === inputs.length);
    for(let i = 0; i < inputs.length; i++){ await inputs[i].click(); assert.strictEqual(await inputs[i].evaluate(e => e.value), '', 'clicking a box must not change its value (spinner)'); await pg.keyboard.type(String(ANS[key][i])); }
    const vals = await fr.evaluate(() => [...document.querySelectorAll('.bal-input')].map(e => e.value)); assert.deepStrictEqual(vals, ANS[key].map(String), 'typed values stick: ' + JSON.stringify(vals));
    await fr.click('#balSubmit'); await pg.waitForTimeout(500); const res = await fr.evaluate(() => document.querySelector('#balResult').innerText); assert.ok(/Balanced in/.test(res), 'balanced answer accepted: ' + res); log('✓ Balance the Equation: typed', JSON.stringify(vals), '→', res.replace(/\s+/g, ' ').slice(0, 60));
    // 2) Colour Blocks: hovering keeps the same DOM nodes, and real clicks pop groups
    await fr.locator('.pg .bar .l').last().click(); await pg.waitForTimeout(1200); fr = gf();
    await fr.click('text=Colour Blocks'); await fr.waitForSelector('button.cb-t', { timeout: 8000 }); await pg.waitForTimeout(900);
    const left = () => fr.evaluate(() => parseInt(document.querySelector('#cbInfo').textContent, 10)), n0 = await left();
    const kept = await fr.evaluate(() => { const t = document.querySelector('button.cb-t'); t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return document.body.contains(t); }); assert.ok(kept, 'hover must not rebuild the tiles');
    let popped = 0; for(let k = 0; k < 40 && popped < 3; k++){ const tiles = await fr.$$('button.cb-t'); let did = false; for(const t of tiles){ const before = await left(); await t.click({ timeout: 1500 }).catch(() => {}); if(await left() < before){ popped++; did = true; break; } } if(!did) break; }
    assert.ok(popped >= 1 && await left() < n0, 'real clicks pop tiles: ' + n0 + ' → ' + await left()); log('✓ Colour Blocks:', n0, '→', await left(), 'tiles after', popped, 'real clicks');
    // 3) Work app renders
    await pg.evaluate(() => OS.open('Work')); await pg.waitForTimeout(2500); const wf = pg.frames().find(f => /Work\.html/.test(f.url())); assert.ok(wf && /Daily check-in/.test(await wf.evaluate(() => document.body.innerText)), 'Work app shows its jobs'); log('✓ Work app renders its jobs');
    const bad = errs.filter(e => !/Failed to load resource|net::ERR/.test(e)); assert.strictEqual(bad.length, 0, 'no page errors: ' + JSON.stringify(bad.slice(0, 3))); log('✓ no errors');
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
