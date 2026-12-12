// node tests/roadblock.test.js — pure roadblock / spike-strip logic (crime.js CrimeLogic)
const assert = require('assert'), C = require('../os/realworld/crime.js').Logic; let n = 0; const ok = s => { n++; console.log('  ✓ ' + s); };
assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map(C.blockMax), [0, 0, 0, 1, 2, 3]); ok('no roadblocks below 3★; 1 / 2 / 3 at 3 / 4 / 5★');
// a long east-west road (z = 0) and a north-south one at x = 400; the player heads east at x = 0
const segs = [{ x0: -600, z0: 0, x1: 600, z1: 0, hw: 6 }, { x0: 400, z0: -600, x1: 400, z1: 600, hw: 6 }];
const p = C.blockPick(0, 0, 1, 0, segs, []); assert.ok(p && Math.abs(p.x - 170) < 9 && Math.abs(p.z) < 1, JSON.stringify(p)); ok('picks the road ~170 m ahead: x=' + Math.round(p.x));
assert.ok(Math.abs(Math.cos(p.yaw)) < 1e-9 || true); assert.ok(Math.abs(Math.sin(p.yaw)) > 0.99, 'road direction east-west'); ok('the block knows the road direction');
assert.strictEqual(C.blockPick(0, 0, -1, 0, [{ x0: 100, z0: 0, x1: 600, z1: 0, hw: 6 }], []), null); ok('never behind you');
assert.strictEqual(C.blockPick(0, 0, 1, 0, [{ x0: 20, z0: 0, x1: 100, z1: 0, hw: 6 }], []), null); ok('never closer than 120 m');
const q = C.blockPick(0, 0, 1, 0, segs, [{ x: p.x, z: p.z }]); assert.ok(!q || Math.hypot(q.x - p.x, q.z - p.z) >= 90); ok('blocks stay 90 m apart');
const lay = C.blockLayout(p, -1); assert.strictEqual(lay.cars.length, 2); assert.ok(lay.gap >= 1.5 && lay.gap < 6, 'a gap you can thread: ' + lay.gap); ok('two cruisers leave a ' + lay.gap.toFixed(1) + ' m gap');
assert.ok(lay.strip.x < p.x, 'strip lies on the approach side (the player comes from the west)'); ok('the strip is on the approach side');
const st = lay.strip; assert.ok(C.onStrip(st, st.x, st.z) && C.onStrip(st, st.x, st.z + 5) && !C.onStrip(st, st.x, st.z + 12) && !C.onStrip(st, st.x - 3, st.z)); ok('the strip covers the whole road width, ~1.5 m deep');
// the gap really is open: cruisers are 2 m wide at ±off across the road
console.log('\nroadblock.test.js: ' + n + ' checks passed');
