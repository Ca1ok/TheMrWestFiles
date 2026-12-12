// node tests/e2e-games2.test.js (rewritten arcade minigames)
// (old header) node tests/e2e-games.test.js — Games regressions: Balance the Equation accepts typed numbers; Colour Blocks registers real clicks and keeps its tiles while hovering; the Work app renders. — an economy reset must put EVERY player (open window or closed) back through onboarding.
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
    await pg.evaluate(() => OS.open('Games')); await pg.waitForTimeout(2500); const gf = () => pg.frames().find(f => /Games\.html/.test(f.url())); let fr = gf(); assert.ok(fr, 'games frame');
    const back = async () => { await fr.locator('.pg .bar .l').last().click(); await pg.waitForTimeout(900); fr = gf(); };
    const result = async (ms) => { await fr.waitForSelector('.game-result', { timeout: ms }); return fr.evaluate(() => document.querySelector('.game-result').innerText); };
    const canvasPt = async (sel, x, y, W, H) => { const b = await (await fr.$(sel)).boundingBox(); const f = await (await pg.$('iframe[src*="Games"]')).boundingBox(); return { x: b.x + x * b.width / W, y: b.y + y * b.height / H }; };

    // 1) Whack-an-Atom: real mouse clicks on the beakers, only when an atom is out; decoys are left alone
    await fr.click('text=Whack-an-Atom'); await fr.waitForSelector('#waCv', { timeout: 8000 });
    const t0 = Date.now(); let swings = 0;
    while(Date.now() - t0 < 17000 && !(await fr.$('.game-result'))){
      const d = await fr.evaluate(() => { const c = document.querySelector('#waCv'); return c && c.parentElement.__dbg ? c.parentElement.__dbg() : null; }); if(!d) break;
      const h = d.holes.find(h => h.a && !h.a.bad && !h.a.hit && h.a.t > .2);
      if(h){ const p = await (async () => { const b = await (await fr.$('#waCv')).boundingBox(); return { x: b.x + h.x * b.width / 360, y: b.y + (h.y - 14 - 46) * b.height / 380 }; })(); await pg.mouse.click(p.x, p.y); swings++; }
      await pg.waitForTimeout(60);
    }
    const r1 = await result(8000); const hitsNow = await fr.evaluate(() => 0); assert.ok(/Hit \d+ atom/.test(r1), 'whack result: ' + r1); const nh = +(r1.match(/Hit (\d+)/) || [])[1]; assert.ok(nh >= 8, 'whack: real clicks hit atoms (' + nh + ' hits from ' + swings + ' swings)'); log('✓ Whack-an-Atom:', r1.replace(/\n/g, ' ').slice(0, 80));
    await back();

    // 2) Falling Elements Catch: tap the right symbol each round (read from the debug hook)
    await fr.click('text=Falling Elements Catch'); await fr.waitForSelector('#fcCv', { timeout: 8000 }); let got = 0, guard = 0;
    while(!(await fr.$('.game-result')) && guard++ < 400){
      const d = await fr.evaluate(() => document.querySelector('#fcCv').parentElement.__dbg()); const tl = d.state === 'play' && d.tiles.find(t => t.ok && !t.dead && t.y > 60 && t.y < 300);
      if(tl){ const b = await (await fr.$('#fcCv')).boundingBox(); await pg.mouse.click(b.x + tl.x * b.width / 360, b.y + tl.y * b.height / 400); await pg.waitForTimeout(150); }
      await pg.waitForTimeout(60);
    }
    const r2 = await result(8000); assert.ok(/6\/6 caught/.test(r2), 'fallingCatch caught all six: ' + r2); log('✓ Falling Elements Catch:', r2.replace(/\n/g, ' ').slice(0, 80));
    await back();

    // 3) Reaction Timer: wait for the green light, click, three rounds
    await fr.click('text=Reaction Timer'); await fr.waitForSelector('#rtBox', { timeout: 8000 });
    for(let i = 0; i < 3; i++){ await fr.click('#rtBox'); await fr.waitForSelector('#rtBox.go', { timeout: 9000 }); await pg.waitForTimeout(90); await fr.click('#rtBox'); await pg.waitForTimeout(1100); }
    const r3 = await result(6000); assert.ok(/average/i.test(r3), 'reaction result: ' + r3); log('✓ Reaction Timer:', r3.replace(/\n/g, ' ').slice(0, 80));
    await back();

    // 4) Memory Match: pair symbols with names read from the DOM
    await fr.click('text=Element Memory Match'); await fr.waitForSelector('.mm-c', { timeout: 8000 });
    const pairs = await fr.evaluate(() => { const sym = {}; ELEMENTS.forEach(e => { sym[e[1]] = e[2]; }); const cards = [...document.querySelectorAll('.mm-c')].map((c, i) => ({ i, t: c.querySelector('.mm-fr').textContent })); const by = {}; cards.forEach(c => { const key = sym[c.t] ? c.t : Object.keys(sym).find(k => sym[k] === c.t); (by[key] = by[key] || []).push(c.i); }); return Object.values(by); });
    assert.strictEqual(pairs.length, 6, 'six pairs found'); const cards = await fr.$$('.mm-c');
    for(const [a, b] of pairs){ await cards[a].click(); await pg.waitForTimeout(120); await cards[b].click(); await pg.waitForTimeout(800); }
    const r4 = await result(6000); assert.ok(/matched in 6 tries/.test(r4), 'memory perfect run: ' + r4); log('✓ Memory Match:', r4.replace(/\n/g, ' ').slice(0, 80));
    await back();

    // 5) Lucky Assay: pick a vial
    await fr.click('text=Lucky Assay'); await fr.waitForSelector('.la-v', { timeout: 8000 }); await (await fr.$$('.la-v'))[2].click(); const r5 = await result(5000); assert.ok(/empty|Found/.test(r5), 'assay: ' + r5); log('✓ Lucky Assay:', r5.replace(/\n/g, ' ').slice(0, 60));
    audit();
    const bad = errs.filter(e => !/Failed to load resource|net::ERR/.test(e)); assert.strictEqual(bad.length, 0, 'no page errors: ' + JSON.stringify(bad.slice(0, 3))); log('✓ no errors');
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
