// node tests/jobs.test.js — courier run: pure rules + the economy contract (the only money path is OS.games.award, base ≤ 8)
const assert = require('assert'), fs = require('fs'), J = require('../os/realworld/jobs.js').Logic; let n = 0; const ok = s => { n++; console.log('  ✓ ' + s); };
const cands = []; for(let i = 0; i < 400; i++) cands.push({ i, x: (i % 20) * 60 - 600, z: Math.floor(i / 20) * 60 - 600, name: 'H' + i });
const a = J.plan(5, 0, 0, cands, 3), b = J.plan(5, 0, 0, cands, 3); assert.deepStrictEqual(a, b); assert.strictEqual(a.length, 3); ok('same seed → same run');
let px = 0, pz = 0; a.forEach(s => { const d = Math.hypot(s.x - px, s.z - pz); assert.ok(d >= 140 && d <= 480, 'leg ' + d); px = s.x; pz = s.z; }); assert.strictEqual(new Set(a.map(s => s.i)).size, 3); ok('legs are 140-480 m, no house twice');
assert.strictEqual(J.plan(1, 0, 0, [{ i: 1, x: 5, z: 5 }], 3).length, 0); ok('nothing to deliver in an empty area');
// the clock: a walker (4 m/s run) makes a 280 m leg, a leg is not trivially long
assert.ok(J.legTime(280) > 280 / 7 + 20 && J.legTime(280) > 280 / 3.2 + 20); ok('leg time ' + J.legTime(280) + ' s for 280 m: a walker (≈3 m/s) makes it with time to spare, a car easily');
// walk a run: delivered only when close AND slow
const j = J.create(a, 0, 0); let ev = J.step(j, 1, a[0].x, a[0].z, 15); assert.strictEqual(ev, ''); assert.strictEqual(j.leg, 0); ok('too fast at the door → no delivery');
ev = J.step(j, 1, a[0].x + 20, a[0].z, 2); assert.strictEqual(ev, ''); ok('too far → no delivery'); ev = J.step(j, 1, a[0].x + 4, a[0].z, 2); assert.strictEqual(ev, 'stop'); assert.strictEqual(j.leg, 1);
J.step(j, 1, a[1].x, a[1].z, 0); ev = J.step(j, 1, a[2].x, a[2].z, 0); assert.strictEqual(ev, 'done'); assert.strictEqual(j.done, 3); ok('three parcels → done');
const f = J.create(a, 0, 0); let r = ''; for(let t = 0; t < 400 && !r; t++) r = J.step(f, 1, 9999, 9999, 0); assert.strictEqual(r, 'fail'); assert.strictEqual(J.step(f, 1, a[0].x, a[0].z, 0), ''); ok('clock runs out → fail, and a failed run stays failed');
// reward: capped at the par minigame base, scaled by the stops done and the time left
const hi = J.reward(5000, 3, 1), mid = J.reward(900, 3, 0.5), two = J.reward(900, 2, 0.5), lo = J.reward(900, 3, 0); assert.ok(hi <= J.MAX_BASE && hi >= mid && mid > two && mid > lo && lo > 0, [hi, mid, two, lo].join()); assert.ok(J.reward(1e9, 3, 1) <= 8); ok('base ' + lo + ' … ' + hi + ' (≤ 8 = a par minigame run)');
// ECONOMY CONTRACT: the file may only pay through OS.games.award and never touches the ledger
const src = fs.readFileSync(__dirname + '/../os/realworld/jobs.js', 'utf8').split('\n').filter(l => !/^\s*(\/\*|\*)/.test(l)).join('\n');
assert.ok(/OS\.games\.award\('courier'/.test(src)); assert.ok(!/\b(earn|earnFrom|spend|spendTo|payFine|ledger|\.cash\s*=|sys\.)/.test(src.replace(/OS\.games\.award/g, '')), 'no other money path'); ok('jobs.js pays only through OS.games.award (shared diminishing returns, soft cap, tax, allowance)');
console.log('\njobs.test.js: ' + n + ' checks passed');
