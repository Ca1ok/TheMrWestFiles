/* the BETA map (Westnida): real ground from the world export, chunks build, old island untouched. node tests/westnida.test.js */
const path = require('path'), assert = require('assert'), R = p => path.join(__dirname, '..', p);
global.self = global; global.RW_BETA = true;
global.RWWorldGen = require(R('os/lib/worldgen.js')); global.RWBuildGen = require(R('os/lib/buildgen.js'));
const T = require(R('os/realworld/terrain.js')), C = require(R('os/realworld/chunkgen.js'));
let land = 0, tot = 0, hi = 0, lo = 0; for(let x = -13000; x < 7000; x += 100) for(let z = -11000; z < 9000; z += 100){ const h = T.rawLand(x, z); tot++; if(h > 0) land++; hi = Math.max(hi, h); lo = Math.min(lo, h); }
assert(T.beta && T.veg, 'export terrain is on'); assert(land / tot > 0.15 && land / tot < 0.4, 'land share ' + land / tot); assert(hi > 300 && hi < 420, 'peaks ' + hi); assert(lo < -30, 'deep sea ' + lo);
const s = T.spawn(); assert(T.land(s.x, s.z) > 1, 'spawn is dry');
for(let lod = 0; lod < 5; lod++) assert(C.build(Math.floor(s.x / C.CH || s.x / 128), Math.floor(s.z / 128), lod, 99).mesh.n > 0, 'chunk lod ' + lod);
console.log('westnida.test.js: passed (' + Math.round(land / tot * 100) + '% land, peaks ' + hi.toFixed(0) + ' m, ' + T.veg.plants(-13000, -11000, 20000).length + ' plants)');
{ const S = require(R('os/realworld/westnida-struct.js')), M = require(R('os/realworld/mesh.js')); let best = null; for(const [k, c] of S.index()) if(!best || c.segs.length > best[1].segs.length) best = [k, c];
  const cx = Math.round(best[0] / 100003), cz = best[0] - cx * 100003, mb = new M.MB(64), t = Date.now(), n = S.chunk(mb, cx * 128, cz * 128, 128, 0, T, null);
  assert(n > 0 && mb.n > 0, 'structures draw'); console.log('westnida structures: densest chunk ' + n + ' pieces, ' + mb.n + ' vertices, ' + (Date.now() - t) + ' ms'); }
{ const O = require(R('os/realworld/westnida-objects.js')); let got = 0, seen = 0, props = []; const ex = { put: (k, x, z) => props.push(k), bench: () => props.push(2) };
  for(const [k, l] of O.index()){ const cx = Math.round(k / 100003), cz = k - cx * 100003; seen += l.length; got += O.chunk(ex, cx * 128, cz * 128, 128, 0, T, null); }
  assert(got > seen * 0.5, 'most objects sit on the ground: ' + got + ' of ' + seen); console.log('westnida objects: ' + got + ' of ' + seen + ' placed'); }
