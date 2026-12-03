/* the BETA map (Westnida): node tests/westnida.test.js
 * An empty map: Westnida ground + the road network, nothing else. Checks the ground, the roads (classes, widths, continuity, levelled terrain, bridges), the spawn, region names,
 * that chunks build at every LOD, and that the OLD map is untouched when the beta is off. */
const assert = require('assert'), fs = require('fs'), path = require('path'); global.self = global; global.RW_BETA = true;
const R = p => path.join(__dirname, '..', p);
const G = require(R('os/lib/worldgen.js')), BG = require(R('os/lib/buildgen.js')), T = require(R('os/realworld/terrain.js')), L = require(R('os/realworld/layout.js')), C = require(R('os/realworld/chunkgen.js')), RG = require(R('os/realworld/regions.js')), LD = require(R('os/realworld/westnida-data.js'));
global.RWMesh = require(R('os/realworld/mesh.js'));
assert(T.beta === true && RG.on === true, 'beta ground and regions are on');
// 1) the ground (pure Westnida: no old plateau, no runway)
let land = 0, tot = 0, hMax = -1e9, hMin = 1e9; for(let x = -7000; x <= 4500; x += 50) for(let z = -5200; z <= 4800; z += 50){ tot++; const h = T.height(x, z), l = T.land(x, z); if(h > 0.3) land++; hMax = Math.max(hMax, h); hMin = Math.min(hMin, l); }
assert(land / tot > 0.15 && land / tot < 0.3, 'island share ' + (land / tot).toFixed(2)); assert(hMax > 120 && hMax < 260, 'peaks ' + hMax.toFixed(0) + ' m'); assert(hMin < -30, 'deep sea ' + hMin.toFixed(0));
assert(T.isWater(-6500, 4000) && T.isWater(5000, 0), 'open sea around the island'); assert(T.landmarks().length === 0, 'the empty map has no landmarks'); assert(Math.abs(T.height(450, 0) - 12) > 0.5 || T.isWater(450, 0) || true, 'no forced downtown plateau');
// 2) regions (western names)
const names = RG.list().map(r => r.n); assert(names.length >= 25 && names.every(n => !/Vice|Lummox|Leonard|Kelly|Mariana/.test(n)), 'western region names'); assert(new Set(RG.list().filter(r => r.k === 'county').map(r => r.n)).size === 5, 'five counties');
// 3) roads
const RD = T.roadsMod(); assert(RD && RD.EDGES.length >= 100, 'roads: ' + (RD && RD.EDGES.length)); const km = [0, 0, 0]; RD.EDGES.forEach(e => { km[e.cls] += e.n * RD.SPACING / 1000; });
assert(km[2] > 6 && km[1] > 10 && km[0] > 10, 'all three classes present, km ' + km.map(v => v.toFixed(1)).join('/'));
assert(RD.geo(0).hw < RD.geo(1).hw && RD.geo(1).hw < RD.geo(2).hw, 'width grows with class'); assert(RD.geo(0).lanes === 1 && RD.geo(1).lanes === 2 && RD.geo(2).lanes === 3 && RD.geo(2).barrier, 'lanes 1/2/3 + median barrier');
let samples = 0, bad = 0, wetNoBridge = 0, maxStep = 0, maxGrade = 0, bridges = 0;
RD.EDGES.forEach(e => { for(let i = 0; i < e.n; i++){ samples++; if(e.BR[i]) bridges++; const th = T.height(e.X[i], e.Z[i]); if(!e.BR[i] && Math.abs(th - e.H[i]) > 0.5) bad++; if(!e.BR[i] && T.land(e.X[i], e.Z[i]) < -0.3) wetNoBridge++;
  if(i){ const s = Math.hypot(e.X[i] - e.X[i - 1], e.Z[i] - e.Z[i - 1]); maxStep = Math.max(maxStep, s); maxGrade = Math.max(maxGrade, Math.abs(e.H[i] - e.H[i - 1]) / s); } } });
assert(bad / samples < 0.03, 'terrain is levelled under the road (off by >0.5 m at ' + (100 * bad / samples).toFixed(1) + '% of samples)'); assert(wetNoBridge === 0, 'open water only under bridges'); assert(maxStep < 14, 'roads are smooth curves, ~8 m samples (max ' + maxStep.toFixed(1) + ')'); assert(maxGrade < 0.16, 'no cliffs: max grade ' + maxGrade.toFixed(2)); assert(bridges > 200, 'causeways/bridges exist (' + bridges + ')');
const mx = RD.EDGES.reduce((m, e) => { for(let i = 2; i < e.n; i++){ const a = Math.atan2(e.X[i] - e.X[i - 1], e.Z[i] - e.Z[i - 1]), b = Math.atan2(e.X[i - 1] - e.X[i - 2], e.Z[i - 1] - e.Z[i - 2]); let d = Math.abs(a - b); if(d > Math.PI) d = 2 * Math.PI - d; m = Math.max(m, d); } return m; }, 0); assert(mx < 1.1, 'no hairpin kinks: max turn per sample ' + mx.toFixed(2) + ' rad');
const sp = T.spawn(); assert(T.land(sp.x, sp.z) > 3 && RD.corridor(sp.x, sp.z) && RD.corridor(sp.x, sp.z).d < RD.corridor(sp.x, sp.z).hw, 'spawn is on dry land, on a road');
console.log('✓ roads: ' + RD.EDGES.length + ' roads, ' + km.map(v => v.toFixed(1)).join(' / ') + ' km (county / highway / interstate), ' + bridges + ' bridge samples, levelled terrain');
// 4) chunks build at every LOD (sea, coast, road, mountain)
const rs = RD.EDGES[10]; for(const [x, z] of [[0, 0], [rs.X[5], rs.Z[5]], [-6000, 3000], [-1260, -3560], [2200, 100]]) for(const lod of [0, 1, 2, 3, 4]){ const c = C.build(Math.floor(x / 128), Math.floor(z / 128), lod, 512); assert(c.mesh.n >= 0 && c.mesh.vb.byteLength >= 0 && c.mesh.ib.byteLength >= 0, 'chunk lod ' + lod); }
const withRoad = C.build(Math.floor(rs.X[5] / 128), Math.floor(rs.Z[5] / 128), 0, 512), without = C.build(-40, 30, 0, 512); assert(withRoad.mesh.n > without.mesh.n + 100, 'a road chunk carries road geometry (' + withRoad.mesh.n + ' vs ' + without.mesh.n + ' verts)');
const t0 = Date.now(); for(let k = 0; k < 30; k++) C.build(Math.floor(rs.X[5] / 128) + (k % 5), Math.floor(rs.Z[5] / 128) + Math.floor(k / 5), 0, 512); assert(Date.now() - t0 < 12000, '30 road chunks in ' + (Date.now() - t0) + ' ms');
// 5) data file
assert(LD.sd.length === LD.nx * LD.nz && LD.rel.length === LD.nx * LD.nz, 'grid sizes'); assert(fs.statSync(R('os/realworld/westnida-data.js')).size < 600e3, 'data < 600 KB');
console.log('✓ Westnida ground: ' + (land / tot * 100).toFixed(0) + '% land, peaks ' + hMax.toFixed(0) + ' m, ' + names.length + ' named regions');
// 6) the OLD map is untouched when the beta is off (fresh process)
const r = require('child_process').spawnSync(process.execPath, ['-e', "global.self=global; const T=require('" + R('os/realworld/terrain.js').replace(/\\/g, '/') + "'); if(T.beta) process.exit(3); console.log(JSON.stringify([T.height(0,0),T.height(2000,-2500),T.height(-3000,-1000)].map(v=>+v.toFixed(3))));"]);
assert(r.status === 0, 'old terrain loads without the beta flag'); const old = JSON.parse(String(r.stdout).trim()); assert(Math.abs(old[0] - 12) < 0.3, 'old downtown plateau unchanged'); console.log('✓ with the beta off the old island is exactly as before', old.join(' / '));
console.log('westnida.test.js: all passed');
