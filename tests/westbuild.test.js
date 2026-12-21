/* Westnida buildings + life: footprints, kinds / heights, placement vs roads, ROAD-EDIT ROBUSTNESS (move / rotate the roads, buildings re-face and re-seat on their own), cars and people.  node tests/westbuild.test.js */
global.self = global; global.RW_BETA = true; const P = p => require('../' + p);
P('os/lib/worldgen.js'); P('os/lib/buildgen.js'); const T = P('os/realworld/terrain.js'); global.RWMesh = P('os/realworld/mesh.js');
if(!require('../os/realworld/westnida-data.js').rm.length){ console.log('skipped: the beta map has no road data yet'); process.exit(0); }
const WB = P('os/realworld/westbuild.js'), WK = P('os/realworld/westkit.js'), LIFE = P('os/realworld/westlife.js'), RD = T.roadsMod(), { MB } = RWMesh;
let fails = 0; const ok = (c, m) => { if(!c){ fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const F = WB.footprints(); ok(F.length > 5000, 'footprints loaded: ' + F.length);
const kinds = {}; F.forEach(f => { const d = WB.describe(f); kinds[d.kind] = (kinds[d.kind] || 0) + 1; ok.n = 0; }); ok(Object.keys(kinds).length >= 10, 'building kinds: ' + JSON.stringify(kinds));
const hs = F.map(f => WB.describe(f).h); ok(Math.max(...hs) > 80 && Math.max(...hs) < 220, 'tallest ' + Math.max(...hs).toFixed(0) + ' m'); ok(hs.filter(h => h < 8).length > hs.length * 0.5, 'most buildings are low (' + hs.filter(h => h < 8).length + ')');
const dtn = F.filter(f => f.dens > 0.35).map(f => WB.describe(f).h), rur = F.filter(f => f.dens < 0.06).map(f => WB.describe(f).h), avg = a => a.reduce((s, x) => s + x, 0) / a.length; ok(avg(dtn) > 3 * avg(rur), 'downtown ' + avg(dtn).toFixed(0) + ' m vs countryside ' + avg(rur).toFixed(1) + ' m');
/* a dense neighbourhood to play with */
const cnt = new Map(); F.forEach(f => { const k = Math.floor(f.x / 128) + ',' + Math.floor(f.z / 128); cnt.set(k, (cnt.get(k) || 0) + 1); }); const [bk] = [...cnt].sort((a, b) => b[1] - a[1])[0]; const [cx, cz] = bk.split(',').map(Number), mx = (cx + 0.5) * 128, mz = (cz + 0.5) * 128;
const build = lod => { const mb = new MB(16384), cols = [], st = {}; let n = 0; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) n += WK.chunk(mb, a * 128, b * 128, lod, cols, st); return { n, v: mb.finish().n, cols }; };
for(const lod of [0, 1, 2, 3, 4]) { const r = build(lod); ok(r.v >= 0 && (lod === 3 || r.n > 10), 'lod ' + lod + ': ' + r.n + ' buildings, ' + r.v + ' vertices'); }
const audit = () => { let hidden = 0, bad = 0, faceOk = 0, faced = 0, shifted = 0; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) for(const f of WB.all(a, b)){ const pl = WB.place(f); if(pl.hidden){ hidden++; continue; } if(pl.shift > 0) shifted++;
    for(const q of WB._internal.ringPts(f, pl.X, pl.Z, pl.sc)){ const n = WB.nearest(q[0], q[1], 8); if(n && n.c < 0.1){ bad++; break; } }
    if(pl.near && pl.near.c < 40){ faced++; const tx = pl.near.px - pl.X, tz = pl.near.pz - pl.Z, l = Math.hypot(tx, tz) || 1; if((tx * pl.N[0] + tz * pl.N[1]) / l > 0.2) faceOk++; } } return { hidden, bad, faceOk, faced, shifted }; };
const a0 = audit(); ok(a0.bad === 0, 'no building stands on an asphalt edge: ' + JSON.stringify(a0)); ok(a0.faceOk / Math.max(1, a0.faced) > 0.85, 'fronts face the nearest street: ' + a0.faceOk + '/' + a0.faced);
const doorBefore = new Map(); for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) for(const f of WB.list(a, b)) doorBefore.set(f.i, WB.place(f).N.slice());
const inf = []; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) inf.push(...WB.infill(a, b)); const refN = [].concat(...[-1, 0, 1].map(da => [-1, 0, 1].map(db => WB.list(cx + da, cz + db).length))).reduce((x, y) => x + y, 0);
ok(inf.length > refN * 0.4, 'infill adds buildings along built-up streets: +' + inf.length + ' on ' + refN + ' reference ones');
let ov = 0; for(const A of inf) for(const B of inf) if(A !== B && Math.hypot(A.x - B.x, A.z - B.z) < 0.5 * (Math.min(A.w, A.d) / 2 + Math.min(B.w, B.d) / 2)) ov++; ok(ov === 0, 'no two infill lots overlap');
ok(inf.every(f => !WB.footprints().some(g => Math.hypot(g.x - f.x, g.z - f.z) < 3)), 'no infill lot sits on a reference footprint');
const c1 = WB.infill(cx, cz).map(f => f.id).join(), c2 = WB.infill(cx, cz).map(f => f.id).join(); ok(c1 === c2, 'infill is deterministic');
const mbc = new MB(65536); const nc = WK.cubes(mbc, cx - 2, cz - 2, cx + 2, cz + 2); ok(nc > 20 && mbc.finish().n < 65000, 'far skyline cubes: ' + nc + ' buildings in 5x5 chunks');
/* ---- EDIT THE ROADS: rotate everything within 260 m of the block by 50 degrees and slide it 25 m, as if the roads were redrawn ---- */
const R0 = RD.EDGES.map(e => ({ X: Float32Array.from(e.X), Z: Float32Array.from(e.Z), TX: Float32Array.from(e.TX), TZ: Float32Array.from(e.TZ) })); const ang = 50 * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang); let moved = 0;
RD.EDGES.forEach(e => { let inside = true; for(let i = 0; i < e.n; i++) if(Math.hypot(e.X[i] - mx, e.Z[i] - mz) > 260){ inside = false; break; } if(!inside) return; moved++;
  for(let i = 0; i < e.n; i++){ const dx = e.X[i] - mx, dz = e.Z[i] - mz; e.X[i] = mx + dx * c - dz * s + 25; e.Z[i] = mz + dx * s + dz * c; const tx = e.TX[i], tz = e.TZ[i]; e.TX[i] = tx * c - tz * s; e.TZ[i] = tx * s + tz * c; } });
ok(moved > 3, 'edited ' + moved + ' road edges'); WB.refresh();
const a1 = audit(); ok(a1.bad === 0, 'after the edit still no building on a road (re-seated ' + a1.shifted + ', hidden ' + a1.hidden + '): ' + JSON.stringify(a1)); ok(a1.faceOk / Math.max(1, a1.faced) > 0.85, 'fronts turned to the NEW streets: ' + a1.faceOk + '/' + a1.faced);
let turned = 0, tot = 0; for(const [i, n0] of doorBefore){ const n1 = WB.place(F[i]).N; tot++; if(Math.abs(n0[0] - n1[0]) + Math.abs(n0[1] - n1[1]) > 0.5) turned++; } ok(turned > 0, 'doors that turned with the roads: ' + turned + '/' + tot);
for(const lod of [0, 1, 2]) ok(build(lod).n > 5, 'rebuild after edit, lod ' + lod + ' ok');
LIFE.reset(); LIFE.seed(3); for(let i = 0; i < 600; i++) LIFE.step(1 / 60, mx, mz, 0); const k = LIFE.count(); let off = 0; LIFE._cars.forEach(q => { const n = WB.nearest(q.x, q.z, 20); if(!n || n.c > 0.2) off++; }); ok(k.cars > 5 && off <= 1, 'fallback (kinematic) traffic on the edited roads, at most one car mid-turn off the asphalt: ' + JSON.stringify(k) + ' off-road ' + off);
let pin = 0; const inPlaced = (x, z) => { const cx0 = Math.floor(x / 128), cz0 = Math.floor(z / 128); for(let a = cx0 - 1; a <= cx0 + 1; a++) for(let b = cz0 - 1; b <= cz0 + 1; b++) for(const f of WB.all(a, b)){ const p = WB.place(f); if(p.hidden || f.poly) continue; const dx = x - p.X, dz = z - p.Z, c = Math.cos(p.yaw), s2 = Math.sin(p.yaw); if(Math.abs(dx * c + dz * s2) <= p.w / 2 && Math.abs(-dx * s2 + dz * c) <= p.d / 2) return true; } return false; };
LIFE._parked().forEach(q => { if(inPlaced(q.x, q.z)) pin++; const n = WB.nearest(q.x, q.z, 30); if(n && n.c < -0.5 && n.d < n.hw - 3) pin++; }); ok(pin === 0, 'parked cars re-seated, none in a building or mid-road');
/* put the roads back: the very same buildings come back (nothing was stored) */
RD.EDGES.forEach((e, i) => { e.X.set(R0[i].X); e.Z.set(R0[i].Z); e.TX.set(R0[i].TX); e.TZ.set(R0[i].TZ); }); WB.refresh(); const a2 = audit(); let same = 0; for(const [i, n0] of doorBefore){ const n1 = WB.place(F[i]).N; if(Math.abs(n0[0] - n1[0]) + Math.abs(n0[1] - n1[1]) < 0.01) same++; } ok(same === tot, 'roads restored -> every building faces exactly as before (' + same + '/' + tot + ')');
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
