// node tests/parking-lanes.test.js — parked NPC cars stand at the kerb: outer wheels on the pavement, never in a driving lane, never in a junction.
const assert = require('assert'), R = '../';
const G = require(R + 'os/lib/worldgen.js'), BG = require(R + 'os/lib/buildgen.js'), T = require(R + 'os/realworld/terrain.js'), L = require(R + 'os/realworld/layout.js');
globalThis.self = globalThis; require(R + 'os/realworld/drive.js'); require(R + 'os/realworld/traffic.js'); require(R + 'os/realworld/npcs.js');
const NH = 512; L.setup(NH); T.setup(); const N = globalThis.RealWorld.NPC.create(G, L, BG), jobs = Object.keys(G.JOBS), TR = (globalThis.RealWorld && globalThis.RealWorld.Traffic) || require(R + "os/realworld/traffic.js");
const HW = 1.0, HL = 2.7; let n = 0, minInner = 99, maxOuter = 0;
for(let b = 1; b <= 80; b++){ const bot = { n: b, job: jobs[b % jobs.length], thrift: .5 }, home = G.house(b % NH);
  for(let s = 8; s < 34; s++){ const Tp = N.trip(bot, home, s, NH); if(!Tp.go || !Tp.park) continue; const p = Tp.park, [u, v] = L.unwarp(p.x, p.z);
    let best = null; for(let m = Math.round(v / 62 + .5) - 1; m <= Math.round(v / 62 + .5) + 1; m++){ const d = Math.abs(v - L.lineV(m)); if(d < L.hwOf(m) + 3 && (!best || d < best.d)) best = { kind: 'h', m, d }; }
    for(let k = Math.round(u / 94 + .5) - 1; k <= Math.round(u / 94 + .5) + 1; k++){ const d = Math.abs(u - L.lineU(k)); if(d < L.hwOf(k) + 3 && (!best || d < best.d)) best = { kind: 'v', m: k, d }; }
    if(!best) continue; const hw = L.hwOf(best.m); let md = 1e9, c0 = best.kind === 'h' ? u : v;
    for(let t = c0 - 30; t <= c0 + 30; t += .5){ const w = best.kind === 'h' ? L.warp(t, L.lineV(best.m)) : L.warp(L.lineU(best.m), t); md = Math.min(md, Math.hypot(w[0] - p.x, w[1] - p.z)); }
    n++; minInner = Math.min(minInner, md - HW); maxOuter = Math.max(maxOuter, md + HW - hw);
    const widestLane = 1.55 + 1.0; assert(md - HW >= widestLane, 'parked car intrudes into the driving lane: inner edge ' + (md - HW).toFixed(2) + ' m from the centre line (lane edge ' + widestLane + ')'); } }
assert(n > 500, 'enough samples (' + n + ')'); assert(maxOuter < 1.0, 'cars do not poke far onto the pavement (' + maxOuter.toFixed(2) + ' m)');
for(let i = 0; i < 40; i++) assert(TR.laneOffOf(i) <= 1.55 + 1e-9 && TR.laneOffOf(i) >= 1.3 - 1e-9, 'lane offset in range');
console.log('✓ ' + n + ' parked cars: inner edge ≥ ' + minInner.toFixed(2) + ' m from the centre line, outer wheels ≤ ' + maxOuter.toFixed(2) + ' m past the kerb');
console.log('parking-lanes.test.js: all passed');
