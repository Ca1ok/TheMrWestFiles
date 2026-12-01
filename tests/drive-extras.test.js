// node tests/drive-extras.test.js — wet-road grip (world.grip), nitro and burst tyres in drive.js
const assert = require('assert'), Dr = require('../os/realworld/drive.js'), VD = require('../data/vehicle-data.js');
const m = VD.get('alder'); let n = 0; const ok = s => { n++; console.log('  ✓ ' + s); };
const open = { ground: () => 0, push: (x, z) => ({ x, z }) };
const run = (inp, secs, world, s) => { s = s || Dr.car(m, { x: 0, z: 0, yaw: 0 }); for(let t = 0; t < secs * 60; t++) Dr.stepCar(s, typeof inp === 'function' ? inp(s, t / 60) : inp, 1 / 60, world || open); return s; };
// braking distance from 30 m/s: wet is longer
const stop = grip => { const s = Dr.car(m, { x: 0, z: 0, yaw: 0 }); s.u = 30; const w = Object.assign({}, open, { grip }); let d = 0; for(let i = 0; i < 60 * 15 && s.u > 0.1; i++){ Dr.stepCar(s, { thr: 0, brake: 1, steer: 0 }, 1 / 60, w); d += s.u / 60; } return d; };
const dry = stop(1), wet = stop(0.7); assert.ok(wet > dry * 1.3, `wet ${wet} vs dry ${dry}`); ok(`braking 108 km/h: ${dry.toFixed(0)} m dry, ${wet.toFixed(0)} m at grip 0.70`);
// cornering: same steering at speed → a wet road holds less, so the car turns less (wider arc) and slides at least as much
const corner = grip => { const s = Dr.car(m, { x: 0, z: 0, yaw: 0 }); s.u = 22; const w = Object.assign({}, open, { grip }); let sl = 0; for(let t = 0; t < 180; t++){ Dr.stepCar(s, { thr: 0.3, steer: 0.6 }, 1 / 60, w); sl = Math.max(sl, Math.abs(s.v)); } return { yaw: Math.abs(s.yaw), sl, x: Math.abs(s.x) }; };
const cd = corner(1), cw = corner(0.65); assert.ok(cw.yaw < cd.yaw - 0.05 || cw.sl > cd.sl + 0.2, JSON.stringify([cd, cw])); ok(`a wet corner turns less / slides more (yaw ${cd.yaw.toFixed(2)} → ${cw.yaw.toFixed(2)}, slip ${cd.sl.toFixed(1)} → ${cw.sl.toFixed(1)})`);
// no grip field = unchanged behaviour
const a = run({ thr: 1 }, 5), b = run({ thr: 1 }, 5, Object.assign({}, open, { grip: 1 })); assert.ok(Math.abs(a.u - b.u) < 1e-9); ok('grip 1 / missing = identical physics');
// nitro: faster, drains, refills, lock-out
const base = run({ thr: 1 }, 4), nit = run({ thr: 1, boost: 1 }, 4); assert.ok(nit.u > base.u * 1.12, `${nit.u} vs ${base.u}`); assert.ok(nit.nitro < 0.2); ok(`nitro: ${(nit.u * 3.6) | 0} km/h vs ${(base.u * 3.6) | 0} after 4 s, tank ${nit.nitro.toFixed(2)}`);
const s2 = run({ thr: 1, boost: 1 }, 6); assert.ok(s2.nitro < 0.12 && s2.nlock); const u0 = s2.u; run({ thr: 1, boost: 1 }, 0.5, null, s2); assert.ok(s2.boost < 0.3); ok('an empty tank cuts out and stays locked until it recovers');
const s3 = run({ thr: 1 }, 40, null, s2); assert.ok(s3.nitro > 0.95 && !s3.nlock); ok('refills in ~25 s');
const s4 = Dr.car(m, { x: 0, z: 0, yaw: 0 }); run({ thr: 0, boost: 1 }, 2, null, s4); assert.strictEqual(s4.nitro, 1); ok('no boost without throttle');
// burst tyres: slower, pulls to a side, repair clears
const t0 = run({ thr: 1 }, 14), t1 = Dr.car(m, { x: 0, z: 0, yaw: 0 }); Dr.puncture(t1, 1, -1); run({ thr: 1, steer: 0 }, 14, null, t1);
assert.ok(t1.u < t0.u * 0.85, 'slower'); assert.ok(t1.yaw < -0.3 || t1.x < -5 || Math.abs(t1.yaw) > 0.3, 'pulls: yaw ' + t1.yaw); ok(`burst tyres: ${(t1.u * 3.6) | 0} vs ${(t0.u * 3.6) | 0} km/h, yaw ${t1.yaw.toFixed(2)}`);
assert.strictEqual(Dr.puncture(t1, 5), 0); Dr.repair(t1); assert.strictEqual(t1.tyre, 0); ok('puncture caps at 1, repair clears');
console.log('\ndrive-extras.test.js: ' + n + ' checks passed');
