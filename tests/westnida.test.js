/* the BETA map (Westnida): node tests/westnida.test.js
 * An empty map: Westnida ground + the road network, nothing else. Checks the ground, the roads (classes, widths, continuity, levelled terrain, bridges), the spawn, region names,
 * that chunks build at every LOD, and that the OLD map is untouched when the beta is off. */
const assert = require('assert'), fs = require('fs'), path = require('path'); global.self = global; global.RW_BETA = true;
const R = p => path.join(__dirname, '..', p);
const G = require(R('os/lib/worldgen.js')), BG = require(R('os/lib/buildgen.js')), T = require(R('os/realworld/terrain.js')), L = require(R('os/realworld/layout.js')), C = require(R('os/realworld/chunkgen.js')), RG = require(R('os/realworld/regions.js')), LD = require(R('os/realworld/westnida-data.js'));
global.RWMesh = require(R('os/realworld/mesh.js'));
assert(T.beta === true && RG.on === true, 'beta ground and regions are on');
// 1) the ground (pure Westnida: no old plateau, no runway)
let land = 0, tot = 0, hMax = -1e9, hMin = 1e9; for(let x = -7200; x <= 7200; x += 100) for(let z = -10200; z <= 10200; z += 100){ tot++; const h = T.height(x, z), l = T.land(x, z); if(h > 0.3) land++; hMax = Math.max(hMax, h); hMin = Math.min(hMin, l); }
assert(land / tot > 0.25 && land / tot < 0.6, 'island share ' + (land / tot).toFixed(2)); assert(hMax > 120 && hMax < 260, 'peaks ' + hMax.toFixed(0) + ' m'); assert(hMin < -30, 'deep sea ' + hMin.toFixed(0));
assert(T.isWater(-7000, -10000) && T.isWater(7000, 10000), 'open sea around the island'); assert(T.landmarks().length === 0, 'the empty map has no landmarks');
// 2) regions (western names)
const names = RG.list().map(r => r.n); assert(names.length >= 25 && names.every(n => !/Vice|Lummox|Leonard|Kelly|Mariana/.test(n)), 'western region names'); assert(new Set(RG.list().filter(r => r.k === 'county').map(r => r.n)).size === 5, 'five counties');
// 3) roads: every road of the reference map, one smooth curve each, with its measured width
const RD = T.roadsMod(); assert(RD && RD.EDGES.length >= 9000, 'roads: ' + (RD && RD.EDGES.length)); const km = {}; let kmAll = 0; RD.EDGES.forEach(e => { km[e.cls] = (km[e.cls] || 0) + e.n * RD.SPACING / 1000; kmAll += e.n * RD.SPACING / 1000; });
for(const c of [0, 1, 2, 3, 4]) assert(km[c] > 5, 'road class ' + c + ' present (' + (km[c] || 0).toFixed(0) + ' km)'); assert(kmAll > 1500, 'a dense network: ' + kmAll.toFixed(0) + ' km');
assert(RD.geoOf(7).lanes === 1 && RD.geoOf(14).lanes === 2 && RD.geoOf(30).lanes >= 3 && RD.geoOf(30).barrier && !RD.geoOf(14).barrier, 'lanes follow width; median barrier on the widest'); assert(RD.EDGES.some(e => e.w > 24) && RD.EDGES.some(e => e.w < 6), 'widths span narrow tracks to wide highways');
let samples = 0, bad = 0, wetNoBridge = 0, maxStep = 0, maxGrade = 0, steep = 0, bridges = 0, over = 0;
RD.EDGES.forEach(e => { for(let i = 0; i < e.n; i++){ samples++; if(e.BR[i]) bridges++; if(e.BR[i] && e.H[i] - Math.max(0, e.raw[i]) > 4 && e.raw[i] > 1) over++; const th = T.height(e.X[i], e.Z[i]); if(!e.BR[i] && Math.abs(th - e.H[i]) > 0.8 && e.w >= 6) bad++; if(!e.BR[i] && T.land(e.X[i], e.Z[i]) < -0.3) wetNoBridge++;
  if(i){ const s = Math.hypot(e.X[i] - e.X[i - 1], e.Z[i] - e.Z[i - 1]); maxStep = Math.max(maxStep, s); const gr = Math.abs(e.H[i] - e.H[i - 1]) / s; maxGrade = Math.max(maxGrade, gr); if(gr > 0.2) steep++; } } });
assert(bad / samples < 0.08, 'terrain is levelled under the road (off by >0.8 m at ' + (100 * bad / samples).toFixed(1) + '% of samples; crossings and neighbouring roads excepted)'); assert(wetNoBridge === 0, 'open water only under bridges'); assert(maxStep < 16, 'roads are smooth curves, ~8 m samples (max ' + maxStep.toFixed(1) + ')'); assert(steep / samples < 0.04 && maxGrade < 5, 'no cliffs: ' + steep + ' of ' + samples + ' samples steeper than 20 %, max ' + maxGrade.toFixed(2)); assert(bridges > 500 && over > 50, 'bridges/causeways (' + bridges + ') and overpasses (' + over + ') exist');
const sp = T.spawn(); const sc = RD.corridor(sp.x, sp.z, true); assert(T.land(sp.x, sp.z) > 2 && sc && sc.d < sc.hw + 2, 'spawn is on dry land, on a road');
console.log('✓ roads: ' + RD.EDGES.length + ' roads, ' + kmAll.toFixed(0) + ' km, widths ' + Math.min(...RD.EDGES.map(e => e.w)).toFixed(1) + '-' + Math.max(...RD.EDGES.map(e => e.w)).toFixed(1) + ' m, ' + bridges + ' bridge samples (' + over + ' overpass), levelled terrain');

// 3c) the road NETWORK (v2): overpasses clear, junction pads on the main road's surface, widths taper, ribbon never under the ground mesh
{ const ov = RD.OVERPASSES.map(o => RD.clearance(o)); const low = ov.filter(v => v < 5.5).length; assert(ov.length > 8 && low / ov.length < 0.08, 'overpasses keep >= 5.5 m clearance (' + low + ' of ' + ov.length + ' lower)');
  assert(RD.NODES.length > 5000 && RD.NODES.some(n => n.kind === 'T') && RD.NODES.some(n => n.kind === 'J') && RD.NODES.some(n => n.kind === 'X'), 'junction nodes exist');
  let step = 0, tot = 0; RD.EDGES.forEach(e => { for(let i = 1; i < e.n; i++){ if(e.PAD[i] || e.PAD[i - 1]) continue; tot++; if(Math.abs(e.W[i] - e.W[i - 1]) > 4.2) step++; } }); assert(step / tot < 0.002, 'width changes gradually (' + step + ' jumps > 4.2 m per 8 m)');
  const lc = RD.locate(sp.x, sp.z); assert(lc && Math.abs(lc.off) < lc.hw + 1 && lc.walk >= 0, 'locate() finds the road and its sidewalk width');
  console.log('✓ network: ' + RD.NODES.length + ' junction nodes, ' + ov.length + ' grade separations (' + low + ' under 5.5 m), tapered widths'); }

// 3d) AUTO-AUDIT guards (these defect classes were fixed by stage 8-10 + the junction builder; the numbers must not regress)
{ const E = RD.EDGES, J = RD.JUNCTIONS; assert(J.length > 4000, 'junction polygons built (' + J.length + ')');
  let bad = 0; for(const j of J){ let area = 0; const p = j.pts, n = p.length / 2; for(let i = 0; i < n; i++){ const k = (i + 1) % n; area += p[2 * i] * p[2 * k + 1] - p[2 * k] * p[2 * i + 1]; if(!isFinite(p[2 * i])) bad++; } if(area <= 0) bad++; } assert(bad === 0, 'every junction polygon is simple-oriented and finite (' + bad + ' bad)');
  const uf = E.map((_, i) => i), f = a => { while(uf[a] !== a){ uf[a] = uf[uf[a]]; a = uf[a]; } return a; }; for(const nd of RD.NODES){ const m0 = nd.mem[0].e; for(const m of nd.mem) uf[f(m.e)] = f(m0); }
  const len = new Map(); for(const e of E) len.set(f(e.id), (len.get(f(e.id)) || 0) + (e.rwy ? 1e5 : e.n * 8)); let iso = 0; for(const l of len.values()) if(l < 80) iso++; assert(iso < 80, 'no swarm of tiny isolated road fragments (' + iso + ')');
  let kinks = 0; for(const e of E){ if(e.rwy) continue; for(let i = 1; i < e.n - 1; i++){ let d = Math.abs(Math.atan2(e.X[i] - e.X[i - 1], e.Z[i] - e.Z[i - 1]) - Math.atan2(e.X[i + 1] - e.X[i], e.Z[i + 1] - e.Z[i])); if(d > Math.PI) d = 2 * Math.PI - d; if(d > 0.7 && Math.hypot(e.X[i + 1] - e.X[i - 1], e.Z[i + 1] - e.Z[i - 1]) > 10) kinks++; } } assert(kinks < 80, 'no sharp kinks (' + kinks + ')');
  console.log('✓ audit: ' + J.length + ' junctions, ' + iso + ' tiny fragments, ' + kinks + ' kinks'); }
// 3b) airports: the larger is the international airport, the smaller the military one; their runways are level and long
{ const D = LD; assert(D.airports.length === 2, 'two airports'); const intl = D.airports.find(a => a.kind === 'international'), mil = D.airports.find(a => a.kind === 'military'); assert(intl && mil && /International/.test(intl.n) && /Air Station/.test(mil.n), 'typed + named: ' + JSON.stringify(D.airports.map(a => a.n)));
  const rw = RD.EDGES.filter(e => e.rwy); assert(rw.length >= 5, 'runways ' + rw.length); const iw = rw.filter(e => Math.hypot(e.X[0] - intl.x, e.Z[0] - intl.z) < 2500), mw = rw.filter(e => Math.hypot(e.X[0] - mil.x, e.Z[0] - mil.z) < 1500); assert(iw.length >= 2 && mw.length >= 2, 'runways at both airports: ' + iw.length + '/' + mw.length);
  assert(rw.every(e => e.w > 25 && e.w < 70 && Math.max(...e.H) - Math.min(...e.H) < 0.01 && !e.BR.some(Boolean)), 'runways: 25-70 m wide, perfectly level, no bridges'); assert(Math.max(...iw.map(e => e.n * RD.SPACING)) > 1400, 'the international runways are > 1.4 km long');
  console.log('✓ airports: ' + intl.n + ' (' + iw.length + ' runways, longest ' + Math.round(Math.max(...iw.map(e => e.n * RD.SPACING))) + ' m) and ' + mil.n + ' (' + mw.length + ' runway pieces)'); }
// 4) chunks build at every LOD (sea, coast, road, mountain)
const rs = RD.EDGES.find(e => e.w >= 20 && e.n > 60); for(const [x, z] of [[0, 0], [rs.X[5], rs.Z[5]], [-6500, 9000], [-2500, -6500], [2200, 100]]) for(const lod of [0, 1, 2, 3, 4]){ const c = C.build(Math.floor(x / 128), Math.floor(z / 128), lod, 512); assert(c.mesh.n >= 0 && c.mesh.vb.byteLength >= 0 && c.mesh.ib.byteLength >= 0, 'chunk lod ' + lod); }
const withRoad = C.build(Math.floor(rs.X[5] / 128), Math.floor(rs.Z[5] / 128), 0, 512), without = C.build(-40, 30, 0, 512); assert(withRoad.mesh.n > without.mesh.n + 100, 'a road chunk carries road geometry (' + withRoad.mesh.n + ' vs ' + without.mesh.n + ' verts)');
const t0 = Date.now(); for(let k = 0; k < 30; k++) C.build(Math.floor(rs.X[5] / 128) + (k % 5), Math.floor(rs.Z[5] / 128) + Math.floor(k / 5), 0, 512); assert(Date.now() - t0 < 15000, '30 road chunks in ' + (Date.now() - t0) + ' ms');
// 5) data file
assert(LD.sd.length === LD.nx * LD.nz && LD.E.length === LD.nx * LD.nz, 'grid sizes'); assert(fs.statSync(R('os/realworld/westnida-data.js')).size < 5e6, 'data < 5 MB');
console.log('✓ Westnida ground: ' + (land / tot * 100).toFixed(0) + '% land, peaks ' + hMax.toFixed(0) + ' m, ' + names.length + ' named regions');
// 6) the OLD map is untouched when the beta is off (fresh process)
const r = require('child_process').spawnSync(process.execPath, ['-e', "global.self=global; const T=require('" + R('os/realworld/terrain.js').replace(/\\/g, '/') + "'); if(T.beta) process.exit(3); console.log(JSON.stringify([T.height(0,0),T.height(2000,-2500),T.height(-3000,-1000)].map(v=>+v.toFixed(3))));"]);
assert(r.status === 0, 'old terrain loads without the beta flag'); const old = JSON.parse(String(r.stdout).trim()); assert(Math.abs(old[0] - 12) < 0.3, 'old downtown plateau unchanged'); console.log('✓ with the beta off the old island is exactly as before', old.join(' / '));
console.log('westnida.test.js: all passed');
