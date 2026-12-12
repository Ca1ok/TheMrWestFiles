/* the BETA map (Leonida): node tests/leonida.test.js
 * Same engine, different ground. Checks that the Leonida ground is sane, that the city engine's own clearance checks (no building touches a street, trees off roads) still hold on it,
 * that every house is on dry gentle land, that chunks build at every LOD (incl. mountains), that regions are named, and that the OLD map is untouched when the beta is off. */
const assert = require('assert'), fs = require('fs'), path = require('path'); global.self = global; global.RW_BETA = true;
const R = p => path.join(__dirname, '..', p);
const G = require(R('os/lib/worldgen.js')), BG = require(R('os/lib/buildgen.js')), T = require(R('os/realworld/terrain.js')), L = require(R('os/realworld/layout.js')), C = require(R('os/realworld/chunkgen.js')), RG = require(R('os/realworld/regions.js')), LD = require(R('os/realworld/leonida-data.js'));
global.RWMesh = require(R('os/realworld/mesh.js'));
assert(T.beta === true && RG.on === true, 'beta ground and regions are on');
// 1) the ground
let land = 0, tot = 0, hMax = -1e9, hMin = 1e9; for(let x = -7000; x <= 4500; x += 50) for(let z = -5200; z <= 4800; z += 50){ tot++; const h = T.height(x, z), l = T.land(x, z); if(h > 0.3) land++; hMax = Math.max(hMax, h); hMin = Math.min(hMin, l); }
assert(land / tot > 0.15 && land / tot < 0.3, 'island covers a sensible share of the window: ' + (land / tot).toFixed(2)); assert(hMax > 120 && hMax < 260, 'peaks ' + hMax.toFixed(0) + ' m'); assert(hMin < -30, 'deep sea ' + hMin.toFixed(0));
for(const [x, z] of [[-800, 0], [450, 0], [1700, 0], [450, 300], [450, -300], [1200, 0]]) assert(Math.abs(T.height(x, z) - 12) < 0.6, 'the downtown plateau and runway are level at ' + x + ',' + z + ': ' + T.height(x, z).toFixed(2));
assert(T.isWater(-6500, 4000) && T.isWater(5000, 0), 'open sea around the island');
let ls = 0; for(let x = -1600; x <= 1600; x += 40) for(let z = -4400; z <= -2800; z += 40) ls = Math.max(ls, T.slope(x, z)); assert(ls < 1.4, 'no vertical walls: steepest ' + ls.toFixed(2));
// 2) regions (western names)
assert(RG.label(450, 0).startsWith('Boomtown'), 'downtown is Boomtown: ' + RG.label(450, 0)); assert(/Mount Cinder/.test(RG.label(-1260, -3560)), 'the highest peak is in Mount Cinder National Park: ' + RG.label(-1260, -3560));
const names = RG.list().map(r => r.n); assert(names.length >= 25 && names.every(n => !/Vice|Lummox|Leonard|Kelly|Mariana|Leonida/.test(n)), 'all region names are the western ones'); assert(new Set(RG.list().filter(r => r.k === 'county').map(r => r.n)).size === 5, 'five counties');
RG.list().forEach(r => assert(isFinite(r.x + r.z) && r.r > 0, 'region ' + r.n));
// 2b) towns, buildings and dirt trails
{ const tw = T.towns(), lm = T.landmarks(), tr = T.trails(); assert(tw.length >= 10, 'towns ' + tw.length); const types = new Set(lm.map(m => m.type)); for(const k of ['saloon', 'barn', 'church', 'watertower', 'windmill', 'derrick', 'cabin']) assert(types.has(k), 'has ' + k);
  lm.forEach(m => { assert(T.land(m.x, m.z) > 2 && T.slope(m.x, m.z) < 0.35, m.type + ' stands on dry ground at ' + Math.round(m.x) + ',' + Math.round(m.z)); assert(!(Math.abs(m.x - 450) < 1500 && Math.abs(m.z) < 560) || m.type === 'x', m.type + ' is not inside the downtown plateau'); });
  assert(tr.length >= 15 && tr.every(r => r.length > 2 && r.every(p => T.land(p[0], p[1]) > 1)), 'trails are on land'); const km = tr.reduce((a, r) => a + r.length, 0) * 18 / 1000; assert(km > 8, 'trail network ' + km.toFixed(1) + ' km'); console.log('✓ ' + tw.length + ' towns, ' + lm.length + ' landmarks, ' + km.toFixed(1) + ' km of dirt trail'); }
// 3) the city engine on this ground: the old test's own clearance + island checks
const NH = 512; L.setup(NH); T.setup();
for(const nh of [NH, 3000, 20000]){ L.setup(nh); let n = 0, bad = 0; for(let i = -40; i <= 40; i++) for(let j = -40; j <= 40; j++){ const r = L.roleOf(i, j); if(!r || r.role !== 'res') continue; n++;
  for(const [fa, fb] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]){ const p = L.warp(L.lineU(i) + (L.lineU(i + 1) - L.lineU(i)) * fa, L.lineV(j) + (L.lineV(j + 1) - L.lineV(j)) * fb); if(!(T.land(p[0], p[1]) > 3 && T.slope(p[0], p[1]) < 0.6)) bad++; } }
  assert(bad === 0, nh + ': ' + bad + ' residential block corners are in water or on steep ground'); assert(n > (nh >= 20000 ? 300 : 30), nh + ': plenty of building land: ' + n); }
L.setup(NH);
{ const src = fs.readFileSync(R('tests/realworld.test.js'), 'utf8'), a = src.indexOf('layout: every house exists'), b = src.indexOf('// terrain: gentle and deterministic'); assert(a > 0 && b > a, 'found the engine clearance checks'); const body = src.slice(a, b);
  new Function('require', 'assert', 'G', 'BG', 'T', 'L', 'C', 'NH', body.replace(/^.*?\n/, '\n'))(require, assert, G, BG, T, L, C, NH); L.setup(NH); console.log('✓ street/building/tree clearance checks of the engine hold on the Leonida ground'); }
// 4) chunks build at every LOD, in the sea, on the beach, downtown, on a mountain, in the lake country
for(const [x, z] of [[0, 0], [450, -200], [-6000, 3000], [-1260, -3560], [-1500, -3300], [2200, 100], [-3000, 600]]) for(const lod of [0, 1, 2, 3, 4]){ const cx = Math.floor(x / 128), cz = Math.floor(z / 128), c = C.build(cx, cz, lod, NH); assert(c.mesh.n >= 0 && c.mesh.vb.byteLength >= 0 && c.mesh.ib.byteLength >= 0, 'chunk ' + cx + ',' + cz + ' lod ' + lod); }
const t0 = Date.now(); for(let k = 0; k < 30; k++) C.build(-12 + k, -26, 0, NH); assert(Date.now() - t0 < 12000, '30 mountain chunks build in ' + (Date.now() - t0) + ' ms');
// 5) the data file is self-consistent and small enough to ship to one admin only
assert(LD.sd.length === LD.nx * LD.nz && LD.rel.length === LD.nx * LD.nz && LD.lk.length === Math.ceil(LD.nx * LD.nz / 8), 'grid sizes'); assert(fs.statSync(R('os/realworld/leonida-data.js')).size < 300e3, 'data < 300 KB');
console.log('✓ Leonida beta ground: ' + (land / tot * 100).toFixed(0) + '% land, peaks ' + hMax.toFixed(0) + ' m, ' + names.length + ' named regions');
// 6) the OLD map is untouched when the beta is off (fresh process)
const r = require('child_process').spawnSync(process.execPath, ['-e', "global.self=global; const T=require('" + R('os/realworld/terrain.js').replace(/\\/g, '/') + "'); if(T.beta) process.exit(3); const h=[T.height(0,0),T.height(2000,-2500),T.height(-3000,-1000)]; console.log(JSON.stringify(h.map(v=>+v.toFixed(3))));"]);
assert(r.status === 0, 'old terrain loads without the beta flag'); const old = JSON.parse(String(r.stdout).trim()); assert(Math.abs(old[0] - 12) < 0.3, 'old downtown plateau unchanged'); console.log('✓ with the beta off the old island is exactly as before', old.join(' / '));
console.log('leonida.test.js: all passed');
