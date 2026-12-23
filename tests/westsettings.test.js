/* distance / LOD settings, the minimap's ground colours.  node tests/westsettings.test.js */
global.self = global; global.RW_BETA = true; const P = p => require('../' + p);
P('os/lib/worldgen.js'); P('os/lib/buildgen.js'); const T = P('os/realworld/terrain.js'); global.RWMesh = P('os/realworld/mesh.js'); global.RWWestBuild = P('os/realworld/westbuild.js'); const GP = P('os/realworld/gfxprefs.js'), MM = P('os/realworld/minimap.js'), RD = T.roadsMod();
let fails = 0; const ok = (c, m) => { if(!c){ fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
if(!require('../os/realworld/westnida-data.js').rm.length){ console.log('skipped: the beta map has no road data yet'); process.exit(0); }
const keys = GP.FIELDS.map(f => f.k); ok(['view', 'lod', 'sky'].every(k => keys.includes(k)), 'settings has view distance, detail distance (LOD) and horizon distance');
ok(GP.TIERS.every(t => GP.PRESETS[t].lod > 0 && GP.PRESETS[t].sky >= 4 && GP.PRESETS[t].view >= 4), 'every preset sets them'); ok(GP.TIERS.every((t, i) => !i || (GP.PRESETS[t].lod >= GP.PRESETS[GP.TIERS[i - 1]].lod && GP.PRESETS[t].sky >= GP.PRESETS[GP.TIERS[i - 1]].sky)), 'presets grow with the tier');
const c = GP.clean({ view: 999, lod: 9, sky: 1 }, GP.PRESETS.high); ok(c.view === 64 && c.lod === 4 && c.sky === 4, 'out-of-range values are clamped (view max 8.2 km, LOD x4, horizon 4 km min): ' + c.view + '/' + c.lod + '/' + c.sky);
ok(GP.matches(GP.PRESETS.ultra) === 'ultra', 'a preset still matches itself');
/* minimap ground */
const rgb = (x, z) => MM.colorAt(x, z).map(Math.round); let sea = null, land = null; for(let x = 0; x < 9000 && !(sea && land); x += 53) for(let z = 0; z < 6000 && !(sea && land); z += 59){ const h = T.land(x, z); if(h < -8 && !sea) sea = [x, z]; if(h > 30 && h < 80 && !land && !WB().inside(x, z, 3) && !RD.corridor(x, z, false)) land = [x, z]; }
function WB(){ return global.RWWestBuild; }
const s = rgb(...sea), l = rgb(...land); ok(s[2] > s[0] + 40 && s[2] > s[1], 'deep water is blue: ' + s); ok(l[1] > l[2] && l[1] > l[0] - 5, 'grass / hills are green: ' + l);
let br = null; RD.EDGES.forEach(e => { if(e.cls < 1) return; for(let i = 3; i < e.n - 3; i++) if(e.BR[i] && T.rawLand(e.X[i], e.Z[i]) < -1 && !br) br = [e.X[i], e.Z[i]]; }); const b = rgb(...br); ok(Math.abs(b[0] - b[2]) < 25 && b[0] > 150, 'a bridge over water shows as a grey deck: ' + b);
let rd = null; RD.EDGES.forEach(e => { if(e.cls === 2 && !rd){ const i = e.n >> 1; if(!e.BR[i] && T.rawLand(e.X[i], e.Z[i]) > 3) rd = [e.X[i], e.Z[i]]; } }); const r = rgb(...rd); ok(r[0] < 110 && r[2] < 120 && Math.abs(r[0] - r[2]) < 30, 'roads are dark asphalt: ' + r);
const fp = global.RWWestBuild.footprints().find(f => !f.poly && f.area > 300), fr = rgb(fp.x, fp.z); ok(fr[2] > fr[0] && fr[0] > 140, 'a building roof is pale blue-grey: ' + fr);
const t0 = Date.now(), tl = MM.tile(Math.floor(fp.x / 64), Math.floor(fp.z / 64)); ok(tl.length === 32 * 32 * 4 && Date.now() - t0 < 120, 'a tile is 32x32 RGBA and builds in ' + (Date.now() - t0) + ' ms');
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
