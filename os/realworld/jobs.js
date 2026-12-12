/* REALWORLD · jobs — the COURIER RUN (ported from OpenCity's mailrun / pizza / taxi jobs): take parcels from the Courier desk in the Town Hall, deliver them to 3 houses round WestCountry against a clock — on foot, or in any car you drive.
 *
 * ECONOMY (read before touching): the ONLY money this file can move is `OS.games.award('courier', base)` — the very same payout path as every minigame (K.award): the pool pays you, the treasury takes its 4 %, payouts shrink 12 % per run per day (floor 15 %),
 * soften after the daily soft cap that minigames and jobs SHARE, are halved while you are homeless, and are bounded by the lifetime earning allowance the database rules enforce. `base` is clamped to ≤ 8 here (a par minigame run is ≈ 8; AGENTS.md §6e: keep new activities ≤ 8).
 * No new sink, no new ledger op, no Firebase write: the run itself lives in memory (a refresh abandons it). Guests (no wallet) cannot start one.
 *
 *   JobLogic (pure, tests/jobs.test.js): plan · legTime · reward · create · step.      create(ctx) → { act, update, target, view, active, cancel, ver }
 * ctx: { OS, P, el, toast, houses(x, z, r) → [{ i, x, z, name }], speed(), driving(), inside() } */
(function(root, factory){ const api = factory(); if(typeof module === 'object' && module.exports) module.exports = api; else { const RW = root.RealWorld = root.RealWorld || {}; RW.JobLogic = api.Logic; RW.Jobs = api; } })(typeof self !== 'undefined' ? self : this, function(){
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, STOPS = 3, DELIVER_R = 9, DELIVER_V = 9, MAX_BASE = 8, MIN_LEG = 140, MAX_LEG = 480;
  const rng = seed => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
  /* pick n houses one after another: each 140-480 m from the previous point, preferring ~280 m, never the same house twice. cands = [{ i, x, z, name }] */
  function plan(seed, x0, z0, cands, n){
    const R = rng(seed), out = []; let x = x0, z = z0; n = n || STOPS;
    for(let k = 0; k < n; k++){ const pool = cands.filter(c => !out.some(o => o.i === c.i)).map(c => ({ c, d: Math.hypot(c.x - x, c.z - z) })).filter(o => o.d >= MIN_LEG && o.d <= MAX_LEG); if(!pool.length) break;
      pool.sort((a, b) => Math.abs(a.d - 280) - Math.abs(b.d - 280)); const top = pool.slice(0, Math.min(6, pool.length)), pick = top[Math.floor(R() * top.length)].c; out.push(pick); x = pick.x; z = pick.z; }
    return out;
  }
  /* seconds allowed for a leg of `dist` metres: walking pace plus a minute-ish of slack (a car makes it easily) */
  const legTime = dist => Math.round(40 + dist / 3.4);
  /* the `base` handed to K.award: grows a little with distance, a time bonus up to +35 %, never above 8 */
  function reward(totalDist, stops, leftFrac){ const base = (1.6 + totalDist / 520) * (stops / STOPS) * (0.85 + 0.35 * clamp(leftFrac, 0, 1)); return Math.round(clamp(base, 0.5, MAX_BASE) * 100) / 100; }
  function create(stops, x0, z0){
    let d = 0, px = x0, pz = z0; stops.forEach(s => { d += Math.hypot(s.x - px, s.z - pz); px = s.x; pz = s.z; });
    const first = stops.length ? legTime(Math.hypot(stops[0].x - x0, stops[0].z - z0)) : 0;
    return { stops, leg: 0, left: first, legMax: first, total: d, done: 0, state: 'run', carry: [], t: 0 };
  }
  /* advance by dt. Returns 'stop' (a parcel was delivered), 'done' (the last one), 'fail' (the clock ran out) or ''. A parcel is delivered when you are within 9 m of the door and slower than 9 m/s (32 km/h). */
  function step(j, dt, px, pz, speed){
    if(j.state !== 'run') return ''; j.t += dt; j.left -= dt; const s = j.stops[j.leg];
    if(s && Math.hypot(s.x - px, s.z - pz) <= DELIVER_R && Math.abs(speed) <= DELIVER_V){ j.done++; j.carry.push(clamp(j.left / j.legMax, 0, 1)); j.leg++;
      if(j.leg >= j.stops.length){ j.state = 'done'; return 'done'; }
      const n = j.stops[j.leg], t = legTime(Math.hypot(n.x - px, n.z - pz)); j.left = Math.max(0, j.left) * 0.4 + t; j.legMax = t; return 'stop'; }
    if(j.left <= 0){ j.state = 'fail'; return 'fail'; } return '';
  }
  const leftFrac = j => j.carry.length ? j.carry.reduce((a, b) => a + b, 0) / j.carry.length : 0;
  const Logic = { STOPS, DELIVER_R, DELIVER_V, MAX_BASE, rng, plan, legTime, reward, create, step, leftFrac };

  function make(ctx){
    const { OS, P, el, toast } = ctx; let job = null, ver = 0, seedN = (Date.now() >>> 4) & 0xffff;
    const money = n => '$' + (Math.round(n * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const hud = document.createElement('div'); hud.id = 'rwJob'; hud.innerHTML = '<div class="t"></div><div class="s"></div><button type="button" title="Cancel the run">✕</button>'; el.appendChild(hud);
    hud.querySelector('button').addEventListener('click', e => { e.stopPropagation(); cancel(true); });
    const guest = () => { try{ return !!(OS.homes.guest && OS.homes.guest()) || !(OS.homes.ready && OS.homes.ready()); }catch(e){ return true; } };
    function start(){
      if(job){ toast('You already have a run — finish it or cancel it first.'); return; }
      if(guest()){ toast('Sign in to take courier runs — guests have no wallet.'); return; }
      const cands = ctx.houses(P.x, P.z, MAX_LEG + 40); if(cands.length < STOPS){ toast('No parcels to deliver round here right now — try again from a busier street.'); return; }
      const stops = plan(++seedN * 7919 + (Math.round(P.x) ^ Math.round(P.z)), P.x, P.z, cands, STOPS); if(stops.length < 2){ toast('No parcels to deliver round here right now — try again from a busier street.'); return; }
      job = create(stops, P.x, P.z); ver++; toast('Courier run: ' + stops.length + ' parcels. Reach each door (slower than 30 km/h) before the clock runs out. On foot or by car.'); draw(true);
    }
    function cancel(msg){ if(!job) return; job = null; ver++; draw(true); if(msg) toast('Courier run cancelled.'); }
    function finish(){
      const base = reward(job.total, job.done, leftFrac(job)); let got = 0;
      try{ const r = OS.games.award('courier', base); got = r && r.amount || 0; if(r && r.guest) got = 0; }catch(e){}
      toast(got > 0 ? 'All parcels delivered! +' + money(got) + ' (after tax).' : 'All parcels delivered! (No pay: you are signed out or over the daily limit.)'); job = null; ver++; draw(true);
    }
    const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    let drawAt = 0, lastHtml = '';
    function draw(force){
      const now = performance.now(); if(!force && now - drawAt < 200) return; drawAt = now; hud.classList.toggle('on', !!job); if(!job) return; const s = job.stops[job.leg]; if(!s) return;
      const d = Math.round(Math.hypot(s.x - P.x, s.z - P.z)), html = 'COURIER · parcel ' + (job.leg + 1) + ' / ' + job.stops.length + '|' + (s.name || 'the next door') + ' · ' + d + ' m · ' + mmss(job.left);
      if(html !== lastHtml){ lastHtml = html; const [a, b] = html.split('|'); hud.querySelector('.t').textContent = a; hud.querySelector('.s').textContent = b; } hud.classList.toggle('low', job.left < 15);
    }
    function update(dt){
      if(!job){ if(hud.classList.contains('on')) draw(true); return; }
      const ev = step(job, Math.min(dt, 0.1), P.x, P.z, ctx.speed());
      if(ev === 'stop'){ ver++; toast('Delivered! Next: ' + (job.stops[job.leg].name || 'the next door') + ' — ' + mmss(job.left) + ' on the clock.'); }
      else if(ev === 'done') finish(); else if(ev === 'fail'){ job = null; ver++; toast('Out of time — the parcels went back to the depot. No pay.'); draw(true); } else draw();
    }
    function act(a){ if(a === 'job:start') start(); else if(a === 'job:cancel') cancel(true); else if(a === 'job:help') toast('Pay comes from the market pool like minigames: it shrinks with every run you do in a day, and shares the daily limit with them.'); }
    return { act, update, active: () => !!job, cancel: () => cancel(false), ver: () => ver, target: () => job && job.stops[job.leg] ? { x: job.stops[job.leg].x, z: job.stops[job.leg].z, name: job.stops[job.leg].name || 'Delivery' } : null, view: () => job && { leg: job.leg, of: job.stops.length, left: job.left } };
  }
  return { Logic, create: make };
});
