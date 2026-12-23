/* REALWORLD · minimap — the colour of the ground for the HUD minimap (game.js minimap()): sea / river depth, sand, grass, hills, rock with a little hill-shading, the built-up ground of the cities,
 * roads (freeways cream like the reference map, bridges light grey) and building roofs. PURE: tile(tx, tz) → RGBA bytes for a 64 m square (32 x 32 texels, 2 m each); game.js turns them into
 * small canvases, caches them and draws the ones around you under the rotating minimap. It reads the same functions the 3-D world is built from (Terrain.land, Roads.corridor, WestBuild), so the
 * minimap can never disagree with what you see; edit the roads and the next tiles show it (call RealWorld.MiniMap.clear()). */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./terrain.js'));
  else (root.RealWorld = root.RealWorld || {}).MiniMap = factory(root.RWTerrain);
})(typeof self !== 'undefined' ? self : this, function(T){
  const N = 32, CELL = 2, SPAN = N * CELL, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const SHALLOW = [128, 196, 222], DEEP = [28, 84, 148], SAND = [218, 204, 156], GRASS = [112, 156, 92], FOREST = [74, 118, 70], HILL = [118, 130, 88], ROCK = [136, 128, 116], SNOW = [226, 228, 232];
  const URBAN = [150, 152, 156], ASPHALT = [78, 80, 88], FREEWAY = [226, 214, 164], BRIDGE = [176, 178, 184], ROOF = [172, 182, 200];
  const wb = () => (typeof self !== 'undefined' && self.RWWestBuild) || (typeof module === 'object' && module.exports ? (() => { try{ return require('./westbuild.js'); }catch(e){ return null; } })() : null);
  /* the colour at one point */
  function colorAt(x, z){
    const R = T.beta && T.roadsMod ? T.roadsMod() : null, WB = T.beta ? wb() : null, h = T.land(x, z), SEA = 0;
    if(h < SEA + 0.12){                                                                   // water: shallow = pale, deep = dark; a bridge deck over it is still a road (below)
      let c = mixc(SHALLOW, DEEP, clamp((SEA - h) / 9, 0, 1)); if(R){ const cr = R.corridor(x, z, false); if(cr && cr.br && cr.d <= cr.hw + 0.4) return cr.cls >= 4 ? FREEWAY : BRIDGE; } return c; }
    const hx = T.land(x + 4, z), hz = T.land(x, z + 4), gx = (hx - h) / 4, gz = (hz - h) / 4, slope = Math.hypot(gx, gz), shadeK = clamp(1 - (gx + gz) * 0.55, 0.62, 1.32);        // light from the north-west
    let c; if(T.veg ? T.veg.beach(x, z) : h < 2.4) c = SAND; else if(h < 40) c = mixc(GRASS, FOREST, clamp((h - 6) / 34, 0, 1) * 0.55); else if(h < 130) c = mixc(HILL, FOREST, 0.35); else c = mixc(HILL, h > 260 && !T.beta ? SNOW : ROCK, clamp((h - 130) / 90, 0, 1));
    if(slope > 0.45) c = mixc(c, ROCK, clamp((slope - 0.45) / 0.5, 0, 0.85));
    c = [c[0] * shadeK, c[1] * shadeK, c[2] * shadeK];
    if(WB){ const u = WB.urbanAmt(x, z); if(u > 0.05) c = mixc(c, URBAN, clamp(u * 0.9, 0, 0.9)); }
    if(R && R.plaza && R.plaza(x, z)) c = [186, 182, 172];
    if(R && R.lot && R.lot(x, z)) c = [122, 124, 128];
    if(R){ const cr = R.corridor(x, z, false); if(cr && cr.d <= cr.hw + 0.3) c = cr.br ? BRIDGE : cr.cls >= 4 ? FREEWAY : cr.cls === 0 ? mixc(c, [150, 134, 104], 0.8) : ASPHALT; }
    if(WB && WB.inside(x, z, 0)) c = ROOF;
    return c;
  }
  /* RGBA bytes of tile (tx, tz): the 64 m square [tx * 64, tx * 64 + 64) x [tz * 64, ...) */
  function tile(tx, tz){ const out = new Uint8ClampedArray(N * N * 4), x0 = tx * SPAN, z0 = tz * SPAN; for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){ const c = colorAt(x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL), o = (j * N + i) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; } return out; }
  return { N, SPAN, CELL, tile, colorAt };
});
