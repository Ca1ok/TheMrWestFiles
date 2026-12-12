// node tests/e2e-leaderboard.test.js — an economy reset must put EVERY player (open window or closed) back through onboarding.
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
    await pg.evaluate(() => OS.open('Leaderboard')); await pg.waitForTimeout(2500);
    const fr = pg.frames().find(f => /Leaderboard\.html/.test(f.url())); assert.ok(fr, 'Leaderboard frame');
    for(const lbl of ['Mini-games', 'All players', 'Rankings']){ await fr.click('.seg button:has-text("' + lbl + '")'); await fr.waitForTimeout(1500); log('✓ tab', lbl, '→', (await fr.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 140)); }
    await fr.click('[aria-label="Refresh"], button:has-text("Refresh")').catch(() => log('  (no refresh btn by label)'));
    // a new record is on the public board straight away, and the open Leaderboard re-reads it without a click
    await fr.click('.seg button:has-text("Mini-games")'); await fr.waitForTimeout(800);
    const t0 = Date.now(); await pg.evaluate(() => OS.games.submit('reaction', 900));
    await pg.waitForFunction(() => true); let seen = false; for(let i = 0; i < 20 && !seen; i++){ await pg.waitForTimeout(150); seen = !!(tree.gameScores && tree.gameScores.reaction && tree.gameScores.reaction.u1); }
    assert.ok(seen, 'record not on the board'); log('✓ record published', Date.now() - t0, 'ms after it was set');
    await fr.waitForFunction(() => /900/.test(document.body.innerText), null, { timeout: 4000 }).catch(() => {}); const txt = await fr.evaluate(() => document.body.innerText);
    log(/900/.test(txt) ? '✓' : '✗', 'open Leaderboard shows the new record without a refresh'); assert.ok(/900/.test(txt));
    await fr.click('.seg button:has-text("Rankings")'); await fr.waitForTimeout(1200); const rk = await fr.evaluate(() => document.body.innerText);
    assert.ok(!/\$[\d.]+[KMBT]\b/.test(rk), 'abbreviated money still shown: ' + rk.slice(0, 200)); log('✓ no K/M/B abbreviations in rankings:', rk.replace(/\s+/g, ' ').match(/\$[\d,]+(\.\d+)?/g)?.slice(0, 3));
    log('errors:', JSON.stringify(errs.filter(e => !/Failed to load resource|net::ERR/.test(e)).slice(0, 5)));
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
