/* REALWORLD · chunkgen — turns one 128 m square of WestCountry into a mesh. PURE (runs in the chunk Web Worker, on the main thread as a fallback, and in Node tests).
 *   RWChunk.build(cx, cz, lod, nh) → { cx, cz, lod, mesh, cols, doors, stats }      nh = number of houses that exist (= number of keys in world/own)
 * WHERE things go comes from layout.js (the street lattice: streets, lots, landmarks, trees, lamps — all inside fixed margins, so nothing can overlap); WHAT buildings look like comes from
 * BuildGen (the same pure shape generator as the 2D map and the house previews); the ground from terrain.js. Nothing is downloaded or stored.
 * LEVELS OF DETAIL (chosen by the streamer from the distance to the player):
 *   0  everything: windows and doors, trees, lamps, lane markings, kerbs         1  buildings without windows, simple trees, kerbs
 *   2  plain boxes + asphalt, no trees                                          3  terrain and tall buildings only            4  (map view) every road + every building as a plain box, parks, no props
 * Each chunk is ONE mesh (one draw call). A building / road piece / tree belongs to the chunk that contains its centre, so nothing is drawn twice.
 * Colliders (stride 8): [type 0=box 1=circle, x, z, halfW|radius, halfD, cos, sin, top y]. Doors: { k:'house'|'poi', id, x, z, nx, nz, y }. */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(require('../lib/worldgen.js'), require('../lib/buildgen.js'), require('./terrain.js'), require('./mesh.js'), require('./layout.js')); else root.RWChunk = factory(root.WorldGen, root.BuildGen, root.RWTerrain, root.RWMesh, root.RWLayout); })(typeof self !== 'undefined' ? self : this, function(G, BG, T, M, L){
  const CH = 128, { MB, rgb, shade, mix, GLOW } = M, f01 = G.f01, h32 = G.h32, sm = T.sm;
  const KIND = { tree: 0, lamp: 1, bench: 2, pine: 3, palm: 4, bush: 5, rock: 6, spire: 7, flowers: 8, hydrant: 9, bin: 10, mailbox: 11, sign: 12, busstop: 13, boat: 14, oak: 15, palm2: 16, hedge: 17, grass: 18, signal: 19, lens: 20 };   // = Props.KINDS order
  const RAISE = [0.07, 0.13, 0.32, 0.8, 0.9], SK = [2, 4, 7, 12, 14], RES = [32, 16, 8, 4, 4];   // LOD 4 = the MAP level: every road and building as a plain shape, flat colours, used only by the map view
  const C = { asphalt: [58, 60, 66], taxi: [78, 80, 86], hwy: [70, 72, 78], kerb: [172, 170, 162], mark: [228, 222, 190], plaza: [186, 178, 164], park: [88, 158, 70], pad: [150, 148, 142], water: [76, 150, 190], bark: [96, 70, 48], lamp: [70, 74, 82], lampGlow: [255, 224, 160],
    leaf: [[70, 130, 62], [88, 148, 66], [58, 112, 70], [104, 150, 58], [150, 130, 52]], grass: [98, 150, 76], dry: [136, 150, 84], urban: [152, 152, 148], forest: [58, 106, 54], alpine: [112, 140, 84], rock: [124, 119, 112], rock2: [92, 88, 87], scree: [150, 143, 132], snow: [206, 214, 226], sand: [216, 199, 153], wet: [170, 156, 118], shallow: [86, 184, 190], deep: [16, 70, 126] };
  const SLOT = BG.SLOT;
  /* BETA map only: the building kit (westbuild.js + westkit.js, loaded after this file in the worker / page; see their headers) */
  const GLB = typeof self !== 'undefined' ? self : globalThis; let WKIT;
  const wkit = () => { if(WKIT !== undefined) return WKIT; try{ WKIT = (T.beta && (GLB.RWWestKit || (typeof module === 'object' && module.exports ? require('./westkit.js') : null))) || null; }catch(e){ WKIT = null; } return WKIT; };
  let STRUCT; const wstruct = () => { if(STRUCT !== undefined) return STRUCT; try{ STRUCT = (T.beta && (GLB.RWWestStruct || (typeof module === 'object' && module.exports ? require('./westnida-struct.js') : null))) || null; }catch(e){ STRUCT = null; } return STRUCT; };
  let OBJS; const wobjs = () => { if(OBJS !== undefined) return OBJS; try{ OBJS = (T.beta && (GLB.RWWestObjects || (typeof module === 'object' && module.exports ? require('./westnida-objects.js') : null))) || null; }catch(e){ OBJS = null; } return OBJS; };
  let FLORA; const wflora = () => { if(FLORA !== undefined) return FLORA; try{ FLORA = (T.beta && (GLB.RWWestFlora || (typeof module === 'object' && module.exports ? require('./westflora.js') : null))) || null; }catch(e){ FLORA = null; } return FLORA; };
  const wbld = () => { const k = wkit(); return k ? (GLB.RWWestBuild || require('./westbuild.js')) : null; };

  /* ---------------- ground ---------------- */
  /* h = ground height, ny = the surface normal's y (1 flat … 0 vertical): forests stop at the tree line (~60-105 m up) and on steep faces */
  const built = (x, z) => T.beta ? 0 : L.builtAt(x, z);       // the empty Westnida map has no built-up land
  function noTree(x, z){ const R = T.roadsMod && T.roadsMod(), c = R && R.corridor(x, z, true); return !!(c && c.d < c.hw + 4) || !!(T.beta && R && R.lot(x, z)); }
  function forestAmt(x, z, b, h, ny){ if(T.veg) return Math.min(1, T.veg.density(x, z) / 40); let f = sm(0.5, 0.7, T.vn(x / 70 + 40, z / 70 + 13)) * (1 - sm(0.04, 0.3, b)); if(h !== undefined) f *= (1 - sm(55, 105, h)) * sm(0.62, 0.82, ny === undefined ? 1 : ny); return f; }
  function groundColor(x, z, b, h, ny, lr){
    if(lr !== undefined && lr < 5 && T.onPier(x, z)) return shade([158, 120, 82], 0.9 + 0.12 * (Math.floor(z * 1.6) % 2));                                       // the pier's boards
    if(lr !== undefined && lr < 0.12){ const dd = Math.max(0, -lr); return mix(C.shallow, C.deep, Math.min(1, Math.pow(sm(0, 34, dd), 0.8))); }        // the sea: colour by depth (the surface itself is the flat plane at sea level)
    const n1 = T.vn(x / 23 + 5, z / 23 + 1), n2 = T.vn(x / 5 + 2, z / 5 + 8); let c = mix(C.grass, C.dry, sm(0.5, 0.85, T.vn(x / 90, z / 90 + 3)));
    const fa = forestAmt(x, z, b, h, ny); if(fa > 0) c = mix(c, C.forest, fa * 0.8);
    const u = T.beta ? 0 : 1 - sm(110, 270, Math.hypot(x, z * 1.35)); if(u > 0.02) c = mix(c, C.urban, u * 0.55);
    if(T.beta){ const WBg = wbld(); if(WBg){ const u = WBg.urbanAmt(x, z) * (1 - sm(0.2, 0.5, b || 0)); if(u > 0.02 && (lr === undefined || lr > 0.6)){ c = mix(c, C.urban, 0.82 * u); } } }          // Westnida: the city fill of the reference paves the ground under the towns
    let k = 0.9 + 0.17 * n1 + 0.05 * n2;
    if(h !== undefined && b < 0.9){                                                      // the mountains: alpine meadow → bare rock (and rock on every steep face) → snow above the snow line, never on cliffs
      const hn = h + 22 * (T.vn(x / 120 + 9, z / 120 + 4) - 0.5), y = ny === undefined ? 1 : ny;
      c = mix(c, C.alpine, sm(28, 75, hn) * 0.75 * (1 - fa));
      const rock = Math.max(sm(78, 138, hn), 1 - sm(0.66, 0.9, y)), rn = T.vn(x / 11 + 6, z / 11 + 2);
      if(rock > 0.01){ c = mix(c, mix(C.rock, C.rock2, sm(0.35, 0.8, rn)), Math.min(1, rock)); if(y > 0.75 && y < 0.93) c = mix(c, C.scree, 0.35 * rn); k = 0.86 + 0.2 * n1 + 0.1 * rn; }
      const line = 150 + 34 * (T.vn(x / 85 + 1, z / 85 + 14) - 0.5), snow = T.beta ? 0 : sm(line, line + 30, hn) * sm(0.5, 0.78, y); if(snow > 0.01){ c = mix(c, C.snow, snow); k = (0.86 + 0.14 * n1 + 0.04 * n2) * (0.93 + 0.1 * T.vn(x / 2.5 + 4, z / 7 + 1)); }   // wind-sculpted ripples
    }
    if(lr !== undefined && (T.veg ? (lr < 0.9 || T.veg.beach(x, z)) : lr < 5)){ const sand = T.veg ? 1 : 1 - sm(1.4, 5, lr); c = mix(c, lr < 0.9 ? C.wet : C.sand, sand); k = lr < 0.9 ? 0.86 : 0.94 + 0.08 * n2; }   // beach: wet sand at the waterline, dry sand above
    if(T.beta && T.roadsMod && T.roadsMod() && T.roadsMod().lot(x, z)) c = [84, 86, 90];          // parking lot / apron
    else if(T.beta && T.roadsMod && T.roadsMod() && T.roadsMod().plaza(x, z)) c = [168, 165, 158];          // plazas and wide paving
    if(T.beta && T.roadsMod){ const R = T.roadsMod(), rc = R && R.corridor(x, z, true); if(rc && rc.d < rc.hw + 4){ c = mix(c, [112, 106, 94], 0.85 * (1 - sm(rc.hw, rc.hw + 4, rc.d))); k = 0.95; } }       // gravel verge along every road
    return shade(c, k);
  }
  let GRID0 = null;
  function terrain(mb, x0, z0, lod){
    const res = RES[lod], st = CH / res, rows = res + 1, H = new Float32Array(rows * rows), base = mb.n;
    const LR = new Float32Array(rows * rows); for(let j = 0; j < rows; j++) for(let i = 0; i < rows; i++){ const lv = T.land(x0 + i * st, z0 + j * st); LR[j * rows + i] = lv; H[j * rows + i] = Math.max(lv, T.SEA); }
    const hAt = (i, j) => (i >= 0 && j >= 0 && i < rows && j < rows) ? H[j * rows + i] : T.height(x0 + i * st, z0 + j * st);
    GRID0 = { x0, z0, st, res, rows, H };                                                                // kept for betaRoads: the road ribbon is lifted above THIS mesh (it is only a 4-16 m grid)
    for(let j = 0; j < rows; j++) for(let i = 0; i < rows; i++){
      const x = x0 + i * st, z = z0 + j * st, nx = (hAt(i - 1, j) - hAt(i + 1, j)) / (2 * st), nz = (hAt(i, j - 1) - hAt(i, j + 1)) / (2 * st), l = Math.hypot(nx, 1, nz);
      const lr = LR[j * rows + i]; mb.v(x, H[j * rows + i], z, nx / l, 1 / l, nz / l, groundColor(x, z, built(x, z), H[j * rows + i], 1 / l, lr), lr < 0.12 ? 253 : 255);   // alpha 253 = water: the shader ripples and glints it
    }
    for(let j = 0; j < res; j++) for(let i = 0; i < res; i++){ const a = base + j * rows + i, b = a + 1, c = a + rows, d = c + 1; mb.tri(a, c, b); mb.tri(b, c, d); }
    const sk = SK[lod];   // skirts hide the cracks between neighbouring levels of detail
    for(let i = 0; i < res; i++){ const xa = x0 + i * st, xb = xa + st, ha = H[i], ca = groundColor(xa, z0, built(xa, z0), ha, 0.85, T.land(xa, z0)), hb = H[i + 1], hc = H[res * rows + i], hd = H[res * rows + i + 1];
      mb.quad([xa, ha, z0], [xb, hb, z0], [xb, hb - sk, z0], [xa, ha - sk, z0], [0, 0, -1], ca); mb.quad([xa, hc, z0 + CH], [xb, hd, z0 + CH], [xb, hd - sk, z0 + CH], [xa, hc - sk, z0 + CH], [0, 0, 1], ca);
      const za = z0 + i * st, zb = za + st, he = H[i * rows], hf = H[(i + 1) * rows], hg = H[i * rows + res], hh = H[(i + 1) * rows + res];
      mb.quad([x0, he, za], [x0, hf, zb], [x0, hf - sk, zb], [x0, he - sk, za], [-1, 0, 0], ca); mb.quad([x0 + CH, hg, za], [x0 + CH, hh, zb], [x0 + CH, hh - sk, zb], [x0 + CH, hg - sk, za], [1, 0, 0], ca); }
  }

  /* ---------------- roads ---------------- */
  /* THE ROADS ARE 3-D AND LAID ON THE GROUND. Near the camera (LOD 0-1) a street is built from cross-sections every 4.5 m (8 m at LOD 1): EVERY vertex — asphalt, the raised kerb faces, the pavements, the
   * painted lines — takes its height from the real terrain at its own (x, z) plus a fixed offset, so the road follows slopes across its width, nothing floats and nothing sinks:
   *   asphalt  +4.5 cm  (laid slightly into the ground)    pavement  +16 cm (a 11.5 cm kerb face rises between them)    lines  +4.5 cm above the asphalt.
   * The pavements and kerbs run only between the crossings (the cross street's own half-width is left clear), so junctions are plain asphalt with the corner pavements meeting square.
   * Farther away (LOD 2-4) a single flat ribbon is enough. */
  const RA = 0.045, RP = 0.16, RL = 0.09;
  const down = (x, z, dy) => [x, T.height(x, z) + dy, z];
  /* a draped strip between lateral offsets a and b (metres to the left of travel) along centre points P with unit normals N; ra / rb = the lift above the ground at each edge */
  function strip(mb, P, N, a, b, ra, rb, col){ for(let q = 0; q < P.length - 1; q++){ const p = P[q], r = P[q + 1], n0 = N[q], n1 = N[q + 1];
      mb.quad(down(p[0] + n0[0] * a, p[1] + n0[1] * a, ra), down(p[0] + n0[0] * b, p[1] + n0[1] * b, rb), down(r[0] + n1[0] * b, r[1] + n1[1] * b, rb), down(r[0] + n1[0] * a, r[1] + n1[1] * a, ra), [0, 1, 0], col); } }
  /* the vertical face of a kerb at lateral offset a, rising from lift r0 to lift r1 (n = +1 / -1 = which way it faces) */
  function wall(mb, P, N, a, r0, r1, side, col){ for(let q = 0; q < P.length - 1; q++){ const p = P[q], r = P[q + 1], n0 = N[q], n1 = N[q + 1], nn = [n0[0] * side, 0, n0[1] * side];
      mb.quad(down(p[0] + n0[0] * a, p[1] + n0[1] * a, r0), down(r[0] + n1[0] * a, r[1] + n1[1] * a, r0), down(r[0] + n1[0] * a, r[1] + n1[1] * a, r1), down(p[0] + n0[0] * a, p[1] + n0[1] * a, r1), nn, col); } }
  function roads(mb, x0, z0, lod){
    const R = RAISE[lod], inC = (x, z) => x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH, segs = L.streetsNear(x0, z0, x0 + CH, z0 + CH);
    segs.forEach(sg => {
      if(lod === 3 && !sg.ave) return; const len = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]), step = lod === 0 ? 4.5 : 8, n = Math.max(2, Math.ceil(len / step)), d = [], W = [];
      for(let q = 0; q <= n; q++){ const u = sg.a[0] + (sg.b[0] - sg.a[0]) * q / n, v = sg.a[1] + (sg.b[1] - sg.a[1]) * q / n, p = L.warp(u, v); d.push([p[0], T.height(p[0], p[1]), p[1]]); }
      const col = sg.ave ? C.hwy : C.asphalt, w = sg.hw * 2 * (lod === 4 ? 1.5 : 1); let run = null;
      const flush = () => { if(!run) return; const a = Math.max(0, run[0] - 1), b = Math.min(n, run[1] + 1);
        if(lod >= 2){ if(lod <= 1) mb.ribbon(d.slice(a, b + 1).map(p => [p[0], p[1] + R * 0.5, p[2]]), w + 2 * L.SIDE, C.kerb); mb.ribbon(d.slice(a, b + 1).map(p => [p[0], p[1] + R, p[2]]), w, col); run = null; return; }
        const P = [], N = [], S = []; for(let q = a; q <= b; q++){ P.push([d[q][0], d[q][2]]); S.push(q * len / n); }
        for(let k = 0; k < P.length; k++){ const p0 = P[Math.max(0, k - 1)], p1 = P[Math.min(P.length - 1, k + 1)], dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1; N.push([-dz / l, dx / l]); }   // left-hand normal
        const hw = sg.hw, half = [-hw, 0, hw];
        if(hw > 5) { strip(mb, P, N, -hw, 0, RA, RA, col); strip(mb, P, N, 0, hw, RA, RA, col); } else strip(mb, P, N, -hw, hw, RA, RA, col);                                                   // the asphalt (two lateral cells so it follows a cross-slope)
        const sA = L.hwOf(sg.m), sB = len - L.hwOf(sg.m + 1), keep = []; for(let k = 0; k < P.length; k++) if(S[k] >= sA - 1e-6 && S[k] <= sB + 1e-6) keep.push(k);
        if(keep.length > 1){ const Pk = keep.map(k => P[k]), Nk = keep.map(k => N[k]), SIDE = L.SIDE;                                          // kerbs + pavements between the crossings
          strip(mb, Pk, Nk, hw, hw + SIDE, RP, RP, C.kerb); strip(mb, Pk, Nk, -hw - SIDE, -hw, RP, RP, C.kerb); wall(mb, Pk, Nk, hw, RA, RP, -1, [150, 148, 140]); wall(mb, Pk, Nk, -hw, RA, RP, 1, [150, 148, 140]);
        }
        if(lod === 0){ const xs = (s) => s; const sMin = Math.max(sA, L.hwOf(sg.m) + 4.5), sMax = Math.min(sB, len - L.hwOf(sg.m + 1) - 4.5), at = s => { const f = Math.max(0, Math.min(P.length - 1.0001, (s - S[0]) / (S[P.length - 1] - S[0]) * (P.length - 1))), k = Math.floor(f), t = f - k; return { p: [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t], nn: [N[k][0] + (N[k + 1][0] - N[k][0]) * t, N[k][1] + (N[k + 1][1] - N[k][1]) * t] }; };
          const line = (s0, s1, lat, wd, col2) => { const PP = [], NN = [], m = Math.max(1, Math.ceil((s1 - s0) / 1.4)); for(let q = 0; q <= m; q++){ const o = at(s0 + (s1 - s0) * q / m); PP.push(o.p); NN.push(o.nn); } strip(mb, PP, NN, lat - wd / 2, lat + wd / 2, RL, RL, col2); };
          if(sMax > sMin){
            if(sg.ave){ for(const sd of [-1, 1]) line(Math.max(S[0], sMin), Math.min(S[S.length - 1], sMax), sd * 0.3, 0.13, [235, 190, 60]); for(const sd of [-1, 1]) line(Math.max(S[0], sMin), Math.min(S[S.length - 1], sMax), sd * (hw - 0.55), 0.14, C.mark); }
            else for(let s0 = Math.ceil(sMin / 8) * 8; s0 + 5.2 < sMax; s0 += 8){ if(s0 + 1.2 < S[0] || s0 + 5.2 > S[S.length - 1]) continue; line(s0 + 1.2, s0 + 5.2, 0, 0.16, C.mark); } } }
        run = null; };
      for(let q = 0; q < n; q++){ const mx = (d[q][0] + d[q + 1][0]) / 2, mz = (d[q][2] + d[q + 1][2]) / 2; if(inC(mx, mz)){ if(run) run[1] = q + 1; else run = [q, q + 1]; } else flush(); } flush();
    });
  }
  /* a patch of ground-hugging pavement/grass between four world points (cells of ~8 m so it follows the hills) */
  function patch(mb, quad, col, raise, cell){
    const A = quad[0], B = quad[1], Cc = quad[2], D = quad[3], nu = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / cell)), nv = Math.max(1, Math.ceil(Math.hypot(D[0] - A[0], D[1] - A[1]) / cell)), g = [];
    for(let j = 0; j <= nv; j++){ const r = []; for(let i = 0; i <= nu; i++){ const s = i / nu, t = j / nv, x = (A[0] * (1 - s) + B[0] * s) * (1 - t) + (D[0] * (1 - s) + Cc[0] * s) * t, z = (A[1] * (1 - s) + B[1] * s) * (1 - t) + (D[1] * (1 - s) + Cc[1] * s) * t; r.push([x, T.height(x, z) + raise, z]); } g.push(r); }
    for(let j = 0; j < nv; j++) for(let i = 0; i < nu; i++) mb.quad(g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i], [0, 1, 0], col);
  }

  /* ---------------- buildings ---------------- */
  const sh = (S) => { if(S._rgb) return S._rgb; S._rgb = SLOT.map(n => rgb(S.pal[n] || '#cccccc')); if(!S._kd){ S._kd = true; S.F.forEach(f => { if(f.k) f.k.forEach(k => { k._kid = true; }); }); } return S._rgb; };
  function bakeShape(mb, S, X, Z, ang, side, base, lod, key){
    const V = S.V, F = S.F, pal = sh(S), c0 = Math.cos(ang), s0 = Math.sin(ang), sd = side > 0 ? 1 : -1, pts = [], hc = [];
    for(let fi = 0; fi < F.length; fi++){ const f = F[fi]; if(lod >= 1 && f._kid) continue; if(lod >= 1 && (f.c === 5 || f.c === 6)) continue; const vi = f.v, n = f.n; pts.length = 0; hc.length = 0;
      const base3 = pal[f.c] || [200, 200, 200], roof = f.c === 1 || f.c === 8, glow = f.c === 3;
      for(let i = 0; i < vi.length; i++){ const lx = V[vi[i] * 3], ly = V[vi[i] * 3 + 1] * sd, lz = V[vi[i] * 3 + 2]; pts.push([X + lx * c0 - ly * s0, base + lz + (f.c === 5 || f.c === 6 ? 0.03 : 0), Z + lx * s0 + ly * c0]); const ao = roof ? 1 : 0.78 + 0.22 * sm(0, 4.5, lz); hc.push(shade(base3, ao)); }
      mb.poly(pts, [n[0] * c0 - n[1] * sd * s0, n[2], n[0] * s0 + n[1] * sd * c0], base3, glow ? GLOW : 255, hc);
    }
    mb.boxR(X, Z, S.w / 2 + 0.25, S.d / 2 + 0.25, ang, base - 1.6, base + 0.04, shade(pal[0], 0.62), shade(pal[0], 0.62));
  }
  function bakeBox(mb, X, Z, w, d, ang, base, h, wall, roof, lod){ if(lod === 3 && h < 25) return; mb.boxR(X, Z, w / 2, d / 2, ang, base - 1.4, base + h, wall, roof); }
  /* a stone plinth from the lowest corner of the footprint up to the floor, so houses on slopes (hill estates, the bay's edge) never float */
  function plinth(mb, X, Z, w, d, ang, base){ if(!mb) return; const c = Math.cos(ang), s = Math.sin(ang); let lo = 1e9; for(const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) lo = Math.min(lo, T.height(X + c * w / 2 * a - s * d / 2 * b, Z + s * w / 2 * a + c * d / 2 * b)); if(lo < base - 1.3) mb.boxR(X, Z, w / 2 + 0.08, d / 2 + 0.08, ang, lo - 0.35, base - 1.2, '#8a8478', '#8a8478'); }
  function footBase(X, Z, ang, w, d){ const c = Math.cos(ang), s = Math.sin(ang); let m = T.height(X, Z); for(const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]){ const x = X + c * w / 2 * a - s * d / 2 * b, z = Z + s * w / 2 * a + c * d / 2 * b; m = Math.max(m, T.height(x, z)); } return m + 0.12; }
  /* the door of a shape: the lowest door-coloured face looking out of the front (local +y) */
  function doorOf(S, X, Z, ang, side, base){
    const c0 = Math.cos(ang), s0 = Math.sin(ang), sd = side > 0 ? 1 : -1, V = S.V; let best = null;
    S.F.forEach(f => { if(f.c !== 4 || Math.abs(f.n[2]) > 0.2 || f.n[1] < 0.7) return; let cx = 0, cy = 0, zmin = 1e9; f.v.forEach(i => { cx += V[i * 3]; cy += V[i * 3 + 1]; zmin = Math.min(zmin, V[i * 3 + 2]); }); cx /= f.v.length; cy /= f.v.length; if(!best || zmin < best.z) best = { x: cx, y: cy, z: zmin }; });
    const lx = best ? best.x : 0, ly = best ? best.y : S.d / 2, ly2 = ly + 1.7, nx = -sd * s0 * 1, nz = sd * c0;   // outward = local +y turned
    return { x: X + lx * c0 - ly2 * sd * s0, z: Z + lx * s0 + ly2 * sd * c0, nx, nz, y: base, lx, ly };
  }
  const LMF = { bank: 1, exchange: 1, shop: 1, arcade: 1, agency: 1, hall: 1, uni: 1, lab: 1, ind: 1, plant: 1, dealer: 1, airport: 1, police: 1 };


  /* ---------------- baked models (Kenney city kits via models.js) ---------------- */
  const MD = () => { const R = (typeof self !== 'undefined' ? self : globalThis).RWModels; return R && R.ready ? R : null; };
  const POOL = { house: 'house', townhouse: 'house', villa: 'house', mansion: 'house', studio: 'house', apartment: 'mid' };
  /* first model of the list whose footprint can hold the landmark's interior (cells.js shrinks a room down to about ×0.55) wins */
  const POI_MODEL = { bank: ['m_j', 'm_k', 'm_n'], exchange: ['t_d', 't_c', 'm_n', 'm_j'], shop: ['m_e', 'm_k', 'm_j'], arcade: ['m_i', 'm_k', 'm_e', 'm_j', 'm_n'], agency: ['m_c', 'm_e', 'm_k', 'm_j'], hall: ['m_m', 'm_n', 'm_j', 'm_l'], uni: ['m_n', 'm_j'], lab: ['i_q', 'i_l'], ind: ['i_q', 'i_l', 'i_s'], plant: ['i_l', 'i_q'] };   // all at ×1; first that holds the room wins
  const POI_ROOM = { bank: [22, 16], exchange: [28, 20], shop: [20, 16], arcade: [24, 18], agency: [18, 14], hall: [26, 20], uni: [22, 16], lab: [22, 16], ind: [24, 18], plant: [24, 18] };
  const roomFits = (pk, id) => { const r = POI_ROOM[id] || [14, 10]; return pk && pk.w >= r[0] * 0.55 + 1 && pk.d >= r[1] * 0.55 + 1 ? pk : null; };
  /* a model's placement: centred on (X, Z), its front (−Z) turned to the outward normal (nx, nz). th turns the model about Y (mesh.addMesh convention); `ang` is the matching collider/box angle;
   * door = the approach point 1.7 m in front of the model's real entrance (same convention as doorOf) */
  function placeModel(pk, X, Z, nx, nz){ const th = Math.atan2(-nx, -nz), c = Math.cos(th), s = Math.sin(th), lz = -pk.d / 2 - 1.7; return { th, ang: -th, nx, nz, door: { x: X + pk.dx * c + lz * s, z: Z - pk.dx * s + lz * c } }; }
  /* an interior needs headroom: a model lower than its room is stretched up (at most x1.5 of its own scale, else the procedural building is used). Room heights mirror interiors.js. */
  const POI_H = { bank: 4.4, exchange: 5.4, shop: 4, arcade: 4.2, agency: 3.8, hall: 6, uni: 7.4, lab: 4, ind: 5.2, plant: 7 };
  const homeH = g => { const big = g.type === 'mansion' || g.type === 'villa', lv = (g.type === 'apartment' || g.type === 'studio') ? 1 : Math.max(1, Math.min(g.type === 'mansion' ? 3 : 2, g.fl || 2)); return lv > 1 ? lv * (big ? 3.2 : 2.9) : (big ? 3.8 : 3); };
  function headroom(pk, need){ if(!pk) return null; return pk.h >= need * 1.03 ? pk : null; }   // models are NEVER stretched: one scale (×1) everywhere keeps doors the same height; too short → procedural building
  const PLINTH = [118, 116, 110];
  function stampModel(mb, pk, X, Z, pl, base, lod){ mb.addMesh(lod === 0 ? pk.m.m0 : pk.m.m1, X, base, Z, pl.th, pk.k, null, pk.ky); mb.boxR(X, Z, pk.w / 2 + 0.25, pk.d / 2 + 0.25, pl.ang, base - 1.6, base + 0.04, PLINTH, PLINTH); }

  /* ---------------- scenery ---------------- */
  /* trees, lamps and benches are INSTANCED (props.js): the worker only records where they stand; kind 0 tree · 1 lamp · 2 bench */
  function makeExtra(lod, cols, props){
    return {
      tree(x, z, s, seed){ if(lod > 1) return; const y = T.height(x, z); s = s || 1; props.push(0, x, y, z, (seed | 0) * 2.399, s, ((Math.abs(seed | 0) * 7919) % 997) / 997, 0); cols.push(1, x, z, 0.4 * s, 0, 0, 0, y + 5); },
      lamp(x, z, yaw){ if(lod > 1) return; props.push(1, x, T.height(x, z), z, yaw || 0, 1, 0, 0); },
      /* any of the island's new props: kind id (see Props.KINDS), size, seed → per-instance colour, optional collider radius and height */
      put(kind, x, z, s, seed, yaw, cr, ch){ if(lod > 1) return; const y = T.height(x, z); props.push(kind, x, y, z, yaw || 0, s, seed, 0); if(cr && lod === 0) cols.push(1, x, z, cr * s, 0, 0, 0, y + (ch || 1) * s); },
      bench(x, z, yaw){ if(lod > 1) return; const y = T.height(x, z); props.push(2, x, y, z, yaw, 1, 0, 0); if(lod === 0) cols.push(0, x, z, 0.95, 0.32, Math.cos(yaw), Math.sin(yaw), y + 0.5); }
    };
  }

  /* the airfield runway (terrain.js RWY): asphalt, edge lines, centre dashes, threshold bars and aiming blocks. Pieces are clipped to this chunk, markings belong to the chunk holding their centre. */
  function runway(mb, x0, z0, lod){
    const R = T.rwy && T.rwy(); if(!R || lod === 3 || x0 > R.x1 || x0 + CH < R.x0 || z0 > R.z + R.hw || z0 + CH < R.z - R.hw) return;
    const xa = Math.max(x0, R.x0), xb = Math.min(x0 + CH, R.x1), za = Math.max(z0, R.z - R.hw), zb = Math.min(z0 + CH, R.z + R.hw), y = T.height((xa + xb) / 2, (za + zb) / 2) + 0.06 * (lod + 1);
    mb.boxR((xa + xb) / 2, (za + zb) / 2, (xb - xa) / 2, (zb - za) / 2, 0, y, y + 0.05, C.hwy, C.hwy);
    if(lod > 1) return; const yy = y + 0.05, bar = (x, z, hl, hw) => { if(x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH) mb.boxR(x, z, hl, hw, 0, yy, yy + 0.03, C.mark, C.mark); };
    for(const s of [-1, 1]) for(let x = R.x0; x < R.x1; x += 40) bar(x + 10, R.z + s * (R.hw - 0.8), 10, 0.18);        // edge lines
    for(let x = R.x0 + 90; x < R.x1 - 90; x += 50) bar(x + 12, R.z, 12, 0.3);                                         // centre dashes
    for(const e of [0, 1]){ const x = e ? R.x1 - 8 : R.x0 + 8; for(let k = -4; k <= 4; k++) if(k) bar(x, R.z + k * 2.0, 6, 0.7);   // threshold bars
      const ax = e ? R.x1 - 150 : R.x0 + 150; bar(ax, R.z - 8, 10, 1.6); bar(ax, R.z + 8, 10, 1.6); }                 // aiming blocks
  }

  /* the taxiway: asphalt, a yellow centre-line, and hold-short bars where each link meets the runway. Flat ground, so plain slabs like the runway. */
  function taxiways(mb, x0, z0, lod){
    const X = T.TAXI, R = T.rwy && T.rwy(); if(!X || !R || lod >= 3) return; const Y = [235, 190, 60], zl = R.z + R.hw + 3, zt = X.z - X.w / 2;
    const pieces = [[X.x0, X.x1, X.z - X.w / 2, X.z + X.w / 2], [X.x0, X.x0 + X.w, X.z - X.w / 2, X.apronZ1]]; X.links.forEach(lx => pieces.push([lx - X.w / 2, lx + X.w / 2, R.z + R.hw, zt + 0.3]));
    pieces.forEach(p => { const xa = Math.max(x0, p[0]), xb = Math.min(x0 + CH, p[1]), za = Math.max(z0, p[2]), zb = Math.min(z0 + CH, p[3]); if(xa >= xb || za >= zb) return; const y = T.height((xa + xb) / 2, (za + zb) / 2) + 0.058 * (lod + 1); mb.boxR((xa + xb) / 2, (za + zb) / 2, (xb - xa) / 2, (zb - za) / 2, 0, y, y + 0.045, C.taxi, C.taxi); });
    if(lod > 1) return; const bar = (x, z, hl, hw, col) => { if(x < x0 || x >= x0 + CH || z < z0 || z >= z0 + CH) return; const y = T.height(x, z) + 0.058 * (lod + 1) + 0.045; mb.boxR(x, z, hl, hw, 0, y, y + 0.02, col, col); };
    for(let x = X.x0 + 6; x < X.x1 - 6; x += 30) bar(x + 15, X.z, 15, 0.09, Y);
    for(let z = X.z; z < X.apronZ1 - 4; z += 30){ const zc = Math.min(z + 15, (z + X.apronZ1) / 2), hl = Math.min(15, (X.apronZ1 - z) / 2), x = X.x0 + X.w / 2; if(x >= x0 && x < x0 + CH && zc >= z0 && zc < z0 + CH){ const y = T.height(x, zc) + 0.058 * (lod + 1) + 0.045; mb.boxR(x, zc, 0.09, hl, 0, y, y + 0.02, Y, Y); } }                    // the apron taxiway's centre-line                                                                // taxiway centre-line
    X.links.forEach(lx => { for(let z = zl; z < zt + 2; z += 12) bar(lx, z + 6, 0.09, 6, Y); bar(lx, zl, X.w / 2, 0.15, Y); bar(lx, zl + 0.6, X.w / 2, 0.06, Y); bar(lx, zl + 1.3, X.w / 2, 0.06, Y); });   // link centre-lines + hold-short bars
  }


  /* BETA MAP roads (roads.js): continuous pavement that follows the terrain, with the width measured on the reference map. Lanes follow from the width (1+1 ... 4+4), a concrete median on the widest highways,
     lane lines, shoulders, bridges over water / valleys / lesser roads. Each ~8 m segment belongs to the chunk holding its middle; cross-sections are computed per sample, so neighbouring segments (and chunks) meet exactly. */
  const R_ASPH = '#3b3d41', R_PATH = '#8d7f66', R_SHLD = '#6c6c68', R_WHT = '#e9e9e3', R_YEL = '#e3b524', R_CONC = '#aaa9a3', R_RAIL = '#c8c6be', R_UNDER = '#6a6965', R_GRAV = '#7a705f', R_WALK = '#b4b2ac', clamp01 = v => Math.max(0, Math.min(1, v)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), RDY = [0.03, 0.06, 0.1, 0.14, 0.16];          // the ribbon hugs the ground mesh at EVERY level of detail (it used to be lifted 1-2.6 m far away: roads hovered)
  function betaRoads(mb, x0, z0, lod){
    const R = T.roadsMod && T.roadsMod(); if(!R) return; const inC = (x, z) => x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH, GR = GRID0;
    /* the ground mesh exactly as terrain() built it (two triangles per cell, diagonal b-c) */
    const gh = (a, b) => (GR && a >= 0 && b >= 0 && a < GR.rows && b < GR.rows && GR.x0 === x0 && GR.z0 === z0) ? GR.H[b * GR.rows + a] : Math.max(T.land(x0 + a * (CH / RES[lod]), z0 + b * (CH / RES[lod])), T.SEA);
    const meshY = (x, z) => { const st = CH / RES[lod], fx = (x - x0) / st, fz = (z - z0) / st, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, a = gh(i, j), b = gh(i + 1, j), c = gh(i, j + 1), d = gh(i + 1, j + 1); return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); };
    R.near(x0 - 16, z0 - 16, x0 + CH + 16, z0 + CH + 16).forEach(e => {
      const nL = e.lanes, sh = e.sh, surf = e.path ? R_PATH : R_ASPH, cl = Math.min(e.cls, 5), cdy = 0.014 * (5 - cl), cuts = e.cuts || [];       // smaller roads ride a hair above bigger ones where they overlap
      const at = (A, s) => { const i = Math.min(e.n - 2, Math.max(0, Math.floor(s))), t = s - i; return A[i] + (A[i + 1] - A[i]) * t; };
      const herm = (A, TA, s) => { const i = Math.min(e.n - 2, Math.max(0, Math.floor(s))), t = s - i, t2 = t * t, t3 = t2 * t, L = Math.hypot(e.X[i + 1] - e.X[i], e.Z[i + 1] - e.Z[i]) || 1;          // cubic Hermite through the samples with the road's own tangents: curves, not chords
        return (2 * t3 - 3 * t2 + 1) * A[i] + (t3 - 2 * t2 + t) * TA[i] * L + (-2 * t3 + 3 * t2) * A[i + 1] + (t3 - t2) * TA[i + 1] * L; };
      const tanAt = (TA, s) => { const i = Math.min(e.n - 2, Math.max(0, Math.floor(s))), t = s - i; return TA[i] + (TA[i + 1] - TA[i]) * t; };
      for(let i = 0; i < e.n - 1; i++){
        if(!inC((e.X[i] + e.X[i + 1]) / 2, (e.Z[i] + e.Z[i + 1]) / 2)) continue;
        let ivs = [[i, i + 1]]; for(const c of cuts){ if(c[1] <= i || c[0] >= i + 1) continue; const nx = []; for(const iv of ivs){ if(c[1] <= iv[0] || c[0] >= iv[1]){ nx.push(iv); continue; } if(c[0] > iv[0]) nx.push([iv[0], c[0]]); if(c[1] < iv[1]) nx.push([c[1], iv[1]]); } ivs = nx; }          // junctions replace the stretch of road inside them
        for(const iv of ivs){ if(iv[1] - iv[0] < 0.02) continue; const t0 = Math.atan2(e.TX[i], e.TZ[i]), t1 = Math.atan2(e.TX[i + 1], e.TZ[i + 1]); let turn = Math.abs(t1 - t0); if(turn > Math.PI) turn = 2 * Math.PI - turn;
          const n = lod <= 1 ? clamp(Math.ceil(turn / 0.1), 1, 7) : 1, a = iv[0], d = (iv[1] - iv[0]) / n; for(let q = 0; q < n; q++) seg(i, a + d * q, a + d * (q + 1)); }          // bends are drawn as smooth curves: a tight turn is cut into up to 7 pieces
      }
      function seg(i, sa, sb){
        const sv = [sa, sb], bridge = e.BR[i] && e.BR[i + 1], dy = RDY[lod] + cdy;
        const tx = sv.map(q => tanAt(e.TX, q)), tz = sv.map(q => tanAt(e.TZ, q)), tl = [0, 1].map(k => Math.hypot(tx[k], tz[k]) || 1), nx = [-tz[0] / tl[0], -tz[1] / tl[1]], nz = [tx[0] / tl[0], tx[1] / tl[1]], Wk = sv.map(q => at(e.W, q)), hwk = [Wk[0] / 2, Wk[1] / 2];
        const mdk = e.barrier ? [e.med * clamp01((Wk[0] - 15) / 6), e.med * clamp01((Wk[1] - 15) / 6)] : [0, 0], lwk = [0, 1].map(k => Math.max(2.4, (Wk[k] - 2 * sh - mdk[k]) / (2 * nL))), px = sv.map(q => herm(e.X, e.TX, q)), pz = sv.map(q => herm(e.Z, e.TZ, q)), py = sv.map(q => at(e.H, q));
        /* offset functions: a strip is given as (k) => offset at the start (k=0) / end (k=1) of the piece */
        const P = (k, off, up) => { const ox = px[k] + nx[k] * off, oz = pz[k] + nz[k] * off; let y = py[k] + dy; if(!bridge){ const my = meshY(ox, oz) + 0.025 * (lod + 1); if(my > y) y = my; } return [ox, y + (up || 0), oz]; };
        const O = (f, k) => typeof f === 'function' ? f(k) : f;
        const onOther = (fa, fb) => { if(bridge && false) return false; const a0 = P(0, O(fa, 0), 0), a1 = P(1, O(fa, 1), 0), b0 = P(0, O(fb, 0), 0), b1 = P(1, O(fb, 1), 0); return R.covered((a0[0] + a1[0] + b0[0] + b1[0]) / 4, (a0[2] + a1[2] + b0[2] + b1[2]) / 4, (py[0] + py[1]) / 2, e.id); };
        const strip = (fa, fb, col, up) => { if(col !== surf && col !== R_WALK && onOther(fa, fb)){ if(col !== R_SHLD) return; col = surf; } mb.quad(P(0, O(fa, 0), up), P(1, O(fa, 1), up), P(1, O(fb, 1), up), P(0, O(fb, 0), up), [0, 1, 0], col); };
        const wall = (fo, up0, up1, side, col) => { if(up1 > 0 && onOther(fo, fo)) return; mb.quad(P(0, O(fo, 0), up0), P(1, O(fo, 1), up0), P(1, O(fo, 1), up1), P(0, O(fo, 0), up1), [nx[0] * side, 0, nz[0] * side], col); };
        const HW = k => hwk[k], NHW = k => -hwk[k];
        /* an embankment skirt down to the ground mesh on both sides (>= 0.45 m, deeper where the road is on a fill): no daylight under a ribbon, whatever the level of detail */
        const skirt = side => { const o = k => side * hwk[k], A0 = P(0, o(0), 0), A1 = P(1, o(1), 0), d0 = Math.max(0.45, A0[1] - meshY(A0[0], A0[2]) + 0.3), d1 = Math.max(0.45, A1[1] - meshY(A1[0], A1[2]) + 0.3), dd = Math.min(7, Math.max(d0, d1));
          mb.quad(A0, A1, [A1[0], A1[1] - Math.min(7, d1), A1[2]], [A0[0], A0[1] - Math.min(7, d0), A0[2]], [nx[0] * side, 0, nz[0] * side], R_GRAV); };
        if(lod >= 2){ strip(NHW, HW, surf); if(bridge){ wall(NHW, 0, -1.4, -1, R_CONC); wall(HW, 0, -1.4, 1, R_CONC); if(sa === i && lod <= 3) pier(i); } else if(!e.rwy){ skirt(-1); skirt(1); } return; }
        if(e.rwy){ const hw = e.hw; strip(-hw, hw, '#2e3034'); strip(-hw + 1.2, -hw + 1.6, R_WHT, 0.02); strip(hw - 1.6, hw - 1.2, R_WHT, 0.02); if(i % 6 < 3) strip(-0.5, 0.5, R_WHT, 0.02); if(i < 2 || i >= e.n - 3){ for(let q = -4; q <= 4; q++) if(q) strip(q * (hw / 5.5) - 0.7, q * (hw / 5.5) + 0.7, R_WHT, 0.02); } return; }
        if(e.path){ strip(NHW, HW, surf); }
        else {
          const EG = k => hwk[k] - sh, NEG = k => -(hwk[k] - sh), MD = k => mdk[k] / 2, NMD = k => -mdk[k] / 2;
          strip(NHW, NEG, R_SHLD); strip(EG, HW, R_SHLD);
          if(e.barrier && mdk[0] + mdk[1] > 2.4){ strip(NEG, NMD, surf); strip(MD, EG, surf); strip(NMD, MD, R_CONC, 0.01); strip(-0.4, 0.4, '#bdbcb5', 0.85); wall(-0.4, 0, 0.85, -1, R_CONC); wall(0.4, 0, 0.85, 1, R_CONC); }
          else { strip(NEG, EG, surf); if(e.w >= 11){ strip(-0.3, -0.12, R_YEL, 0.02); strip(0.12, 0.3, R_YEL, 0.02); } else if(e.w >= 7 && i % 3 !== 2) strip(-0.1, 0.1, R_YEL, 0.02); }
          strip(k => NEG(k) + 0.12, k => NEG(k) + 0.3, R_WHT, 0.02); strip(k => EG(k) - 0.3, k => EG(k) - 0.12, R_WHT, 0.02);
          if(i % 3 !== 2) for(let j = 1; j < nL; j++){ const o = k => MD(k) + j * lwk[k]; strip(k => o(k) - 0.1, k => o(k) + 0.1, R_WHT, 0.02); strip(k => -o(k) - 0.1, k => -o(k) + 0.1, R_WHT, 0.02); }          // dashed lane lines (lanes widen / narrow smoothly with the road)
        }
        if(e.walkSides && !bridge && lod <= 1){ for(const [bit, sg] of [[1, 1], [2, -1]]) if(e.walkSides & bit){ const a = k => sg * (hwk[k] + 0.05), b = k => sg * (hwk[k] + 2.4); if(!onOther(a, b)){ if(sg > 0) strip(a, b, R_WALK, 0.1); else strip(b, a, R_WALK, 0.1); } } }          // sidewalks, where the reference has them
        if(!bridge){ skirt(-1); skirt(1); }          // an edge skirt: no daylight between the ribbon and the verge
        if(bridge){ wall(NHW, 0, -1.4, -1, R_CONC); wall(HW, 0, -1.4, 1, R_CONC); mb.quad(P(0, -hwk[0], -1.4), P(0, hwk[0], -1.4), P(1, hwk[1], -1.4), P(1, -hwk[1], -1.4), [0, -1, 0], R_UNDER);
          const rl = k => hwk[k] - 0.05, rl2 = k => hwk[k] - 0.2; wall(rl, 0, 0.95, 1, R_RAIL); wall(rl2, 0, 0.95, -1, R_RAIL); strip(rl2, rl, R_RAIL, 0.95); wall(k => -rl(k), 0, 0.95, -1, R_RAIL); wall(k => -rl2(k), 0, 0.95, 1, R_RAIL); strip(k => -rl(k), k => -rl2(k), R_RAIL, 0.95);
          if(sa === i) pier(i); }
      }
      /* the bridge's supports: a cross-beam under the deck every ~24 m with 1-3 round columns down to the river / valley bed (not just a single stub), concrete abutments where it meets the road, parapet posts */
      function pier(i){
        const first = !(i > 0 && e.BR[i - 1]), last = !(e.BR[i + 2] || i + 2 >= e.n), qx = e.X[i], qz = e.Z[i], W = e.W[i], tx0 = e.TX[i], tz0 = e.TZ[i], ax = -tz0, az = tx0, under = e.H[i] - 1.4, yaw = Math.atan2(az, ax), base = T.land(qx, qz) - 0.6;
        if(lod <= 1 && i % 2 === 0) for(const sd of [-1, 1]){ const o = sd * (W / 2 - 0.12); mb.boxAA(qx + ax * o - 0.07, e.H[i], qz + az * o - 0.07, qx + ax * o + 0.07, e.H[i] + 0.95, qz + az * o + 0.07, R_RAIL, R_RAIL); }          // parapet posts
        if(lod > 2) return;
        if(under - base > 1.0 && (i % 3 === 0 || first || last)){
          mb.boxR(qx, qz, W / 2 - 0.25, 0.7, yaw, under - 1.15, under, R_CONC, R_CONC);                                                                             // the cross-beam
          const cols = W < 9 ? [0] : W < 18 ? [-W / 4, W / 4] : [-W / 3, 0, W / 3], r = clamp(0.5 + 0.03 * W, 0.55, 1.35); for(const o of cols) if(!R.blocked(qx + ax * o, qz + az * o, r + 0.5, e.id, under - 2)) mb.cyl(qx + ax * o, qz + az * o, base, under - 1.1, r, lod === 0 ? 12 : 8, R_CONC, R_CONC); }
        if((first || last) && lod <= 1){ const sg = first ? -1 : 1, g = T.land(qx + tx0 * sg * 2, qz + tz0 * sg * 2); const bx = qx + tx0 * sg * 1.2, bz = qz + tz0 * sg * 1.2; if(e.H[i] - g > 0.8 && ![-W / 2, -W / 4, 0, W / 4, W / 2].some(o => R.blocked(bx + ax * o, bz + az * o, 1.6, e.id, e.H[i] - 3))) mb.boxR(qx + tx0 * sg * 1.2, qz + tz0 * sg * 1.2, W / 2 + 0.6, 1.3, yaw, Math.min(g, T.land(qx, qz)) - 0.5, e.H[i] - 0.2, R_CONC, R_CONC); }          // abutment
      }
    });
    /* ---- junctions: one rounded asphalt polygon per intersection, stop lines and zebra crossings on the arms ---- */
    (R.junctions ? R.junctions(x0, z0, x0 + CH, z0 + CH) : []).forEach(j => {
      if(!inC(j.x, j.z)) return; const dy = RDY[lod] + 0.014 * (5 - Math.min(j.cls, 5)) - 0.002;
      const Y = (x, z, up) => { let y = R.surface(x, z) + dy; if(lod <= 1){ const my = meshY(x, z) + 0.025 * (lod + 1); if(my > y) y = my; } return [x, y + (up || 0), z]; };
      const ring = []; for(let q = 0; q < j.pts.length; q += 2) ring.push(Y(j.pts[q], j.pts[q + 1])); ring.push(ring[0]);
      mb.poly([Y(j.x, j.z)].concat(ring), [0, 1, 0], j.cls === 0 ? R_PATH : R_ASPH);
      if(lod > 0) return;
      for(const a of j.arms){ if(a.cls < 1 || a.hw < 3) continue; const nxv = -a.dz, nzv = a.dx, sh = a.hw < 4.5 ? 0.9 : a.hw < 7.5 ? 1.6 : 2.6, q = (al, off, up) => Y(a.ax + a.dx * al + nxv * off, a.az + a.dz * al + nzv * off, up);
        const st = a.r + 0.7; mb.quad(q(st, 0.2, 0.02), q(st + 0.45, 0.2, 0.02), q(st + 0.45, a.hw - sh, 0.02), q(st, a.hw - sh, 0.02), [0, 1, 0], R_WHT);          // stop line across the incoming lanes (right-hand traffic)
        if(a.cls >= 2 && a.hw >= 3.4){ for(let off = -a.hw + 1.0; off < a.hw - 0.8; off += 1.2) mb.quad(q(st + 1.6, off, 0.02), q(st + 3.8, off, 0.02), q(st + 3.8, off + 0.55, 0.02), q(st + 1.6, off + 0.55, 0.02), [0, 1, 0], R_WHT); } }          // zebra crossing
    });
  }
  function build(cx, cz, lod, nh){
    L.setup(nh); T.setup(L.radius());
    const x0 = cx * CH, z0 = cz * CH, inC = (x, z) => x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH;
    const mb = new MB(lod === 0 ? 16384 : 4096), cols = [], doors = [], props = [], stats = { houses: 0, blds: 0 }, ex = makeExtra(lod, cols, props), fine = lod === 0 ? 8 : 16;
    terrain(mb, x0, z0, lod); if(T.beta) betaRoads(mb, x0, z0, lod); else { roads(mb, x0, z0, lod);
      runway(mb, x0, z0, lod); taxiways(mb, x0, z0, lod); }
    const box = (X, Z, w, d, ang, top) => cols.push(0, X, Z, w / 2 + 0.3, d / 2 + 0.3, Math.cos(ang), Math.sin(ang), top);
    (T.beta ? [] : L.blocksNear(x0, z0, x0 + CH, z0 + CH)).forEach(b => {
      // ground covers
      if(lod <= 2 || lod === 4){ b.greens.forEach(q => { const m = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); if(inC(m[0], m[1])) patch(mb, q, C.park, 0.07 * (lod + 1), fine * 1.5); });
        b.paved.forEach(q => { const m = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); if(inC(m[0], m[1])) patch(mb, q, b.role === 'plaza' ? C.plaza : C.pad, 0.06 * (lod + 1), fine * 1.5); }); }
      if(lod <= 1) b.ponds.forEach(p => { if(inC(p.x, p.z)){ const y = T.height(p.x, p.z); mb.cyl(p.x, p.z, y + 0.1, y + 0.16, p.r, 18, C.water); } });
      if(b.fountain && lod <= 1 && inC(b.fountain[0], b.fountain[1])){ const [fx, fz] = b.fountain, y = T.height(fx, fz); mb.cyl(fx, fz, y + 0.06, y + 1.0, 4.2, 18, [150, 146, 138], C.plaza); mb.cyl(fx, fz, y + 0.95, y + 1.02, 3.7, 18, C.water); mb.cyl(fx, fz, y + 0.95, y + 3.4, 0.35, 6, [190, 186, 176]); cols.push(1, fx, fz, 4.5, 0, 0, 0, y + 1); }
      // houses
      b.houses.forEach(h => { if(h.idx >= nh) return; const g = h.g; if(!inC(g.x, g.y)) return; stats.houses++; const base = footBase(g.x, g.y, g.ang, g.w, g.dp), R = lod <= 3 ? MD() : null, sd = g.side > 0 ? 1 : -1; if(lod <= 2) plinth(mb, g.x, g.y, g.w, g.dp, g.ang, base);
        const pk = R && headroom(R.pick(R.ofKind(POOL[g.type] || 'house'), g.w, g.dp, g.ht * 1.35, G.h32(h.idx, 21), { maxK: 1, minK: 1 }), homeH(g));
        if(pk){ const pl = placeModel(pk, g.x, g.y, -sd * Math.sin(g.ang), sd * Math.cos(g.ang)); box(g.x, g.y, pk.w, pk.d, pl.ang, base + pk.h);
          if(lod <= 1){ stampModel(mb, pk, g.x, g.y, pl, base, lod); doors.push({ k: 'house', id: g.id, i: h.idx, x: pl.door.x, z: pl.door.z, nx: pl.nx, nz: pl.nz, y: base, addr: g.addr, type: g.type, beds: g.beds, w: g.w, dp: g.dp, bx: g.x, bz: g.y, rw: pk.w, rd: pk.d, fl: g.fl, bh: pk.h, model: pk.m.id }); }
          else bakeBox(mb, g.x, g.y, pk.w, pk.d, pl.ang, base, pk.h, rgb(BG.WALL[G.h32(h.idx, 3) % BG.WALL.length]), rgb(BG.ROOF[G.h32(h.idx, 4) % BG.ROOF.length]), lod); return; }
        box(g.x, g.y, g.w, g.dp, g.ang, base + g.ht);
        if(lod <= 1){ const S = BG.shape(g); bakeShape(mb, S, g.x, g.y, g.ang, g.side, base, lod); const dr = doorOf(S, g.x, g.y, g.ang, g.side, base); doors.push({ k: 'house', id: g.id, i: h.idx, x: dr.x, z: dr.z, nx: dr.nx, nz: dr.nz, y: base, addr: g.addr, type: g.type, beds: g.beds, w: g.w, dp: g.dp, bx: g.x, bz: g.y, rw: S.w, rd: dr.ly + S.d / 2, fl: S.fl, bh: S.h }); }
        else bakeBox(mb, g.x, g.y, g.w, g.dp, g.ang, base, g.ht, rgb(BG.WALL[G.h32(h.idx, 3) % BG.WALL.length]), rgb(BG.ROOF[G.h32(h.idx, 4) % BG.ROOF.length]), lod); });
      // landmarks
      b.pois.forEach(p => { if(!inC(p.x, p.z)) return; const S = BG.landmark(p.id), base = footBase(p.x, p.z, p.ang, S.w, S.d), R = lod <= 3 ? MD() : null;
        let pk = null; if(R) for(const mid of POI_MODEL[p.id] || []){ pk = roomFits(headroom(R.pick([mid], S.w, S.d, 0, 0, { maxK: 1, minK: 1, minCover: 0.3 }), POI_H[p.id] || 4), p.id); if(pk) break; }
        if(pk){ const pl = placeModel(pk, p.x, p.z, -Math.sin(p.ang), Math.cos(p.ang)); box(p.x, p.z, pk.w, pk.d, pl.ang, base + pk.h);
          if(lod <= 1){ stampModel(mb, pk, p.x, p.z, pl, base, lod); doors.push({ k: 'poi', id: p.id, x: pl.door.x, z: pl.door.z, nx: pl.nx, nz: pl.nz, y: base, name: G.POIS[p.id] && G.POIS[p.id].n, bx: p.x, bz: p.z, rw: pk.w, rd: pk.d, fl: S.fl, bh: pk.h, model: pk.m.id }); }
          else bakeBox(mb, p.x, p.z, pk.w, pk.d, pl.ang, base, pk.h, rgb(S.pal.wall), rgb(S.pal.roof), lod); return; }
        box(p.x, p.z, S.w, S.d, p.ang, base + S.h);
        if(lod <= 1){ bakeShape(mb, S, p.x, p.z, p.ang, 1, base, lod); const dr = doorOf(S, p.x, p.z, p.ang, 1, base); doors.push({ k: 'poi', id: p.id, x: dr.x, z: dr.z, nx: dr.nx, nz: dr.nz, y: base, name: G.POIS[p.id] && G.POIS[p.id].n, bx: p.x, bz: p.z, rw: S.w, rd: dr.ly + S.d / 2, fl: S.fl, bh: S.h }); }
        else bakeBox(mb, p.x, p.z, S.w, S.d, p.ang, base, S.h, rgb(S.pal.wall), rgb(S.pal.roof), lod); });
      // painted markings on the dealership forecourt / airport apron (layout c.strips: flat boxes just above the paving)
      if(lod <= 1 && b.strips) b.strips.forEach(q => { if(!inC(q.x, q.z)) return; const y = T.height(q.x, q.z) + 0.07 * (lod + 1) + 0.03; mb.boxR(q.x, q.z, q.w / 2, q.l / 2, q.ang, y, y + 0.03, q.col, q.col); });
      // downtown infill towers
      b.fillers.forEach((f, fi) => { if(!inC(f.x, f.z)) return; stats.blds++; const base = footBase(f.x, f.z, f.ang, f.w, f.d); if(lod <= 2) plinth(mb, f.x, f.z, f.w, f.d, f.ang, base); const hgt = f.fl * 3.1 + 2, R = lod <= 3 ? MD() : null, sd = f.side > 0 ? 1 : -1;
        const pk = R && R.pick(R.ofKind('tower').concat(R.ofKind('mid')), f.w, f.d, 0, G.h32(f.v, 31), { maxK: 1, minK: 1, minCover: 0.45 });
        if(pk){ pk.ky = Math.max(0.7 * pk.k, Math.min(1.7 * pk.k, hgt / pk.m.h)); pk.h = pk.m.h * pk.ky; const pl = placeModel(pk, f.x, f.z, -sd * Math.sin(f.ang), sd * Math.cos(f.ang)); box(f.x, f.z, pk.w, pk.d, pl.ang, base + pk.h);
          if(lod <= 1) stampModel(mb, pk, f.x, f.z, pl, base, lod); else bakeBox(mb, f.x, f.z, pk.w, pk.d, pl.ang, base, pk.h, rgb(BG.WALL[G.h32(f.v, 9) % BG.WALL.length]), rgb(BG.GLASSW[G.h32(f.v, 10) % BG.GLASSW.length]), lod); return; }
        box(f.x, f.z, f.w, f.d, f.ang, base + hgt);
        if(lod <= 1) bakeShape(mb, BG.proto(f.kind, f.w, f.d, f.fl, f.v), f.x, f.z, f.ang, f.side, base, lod); else bakeBox(mb, f.x, f.z, f.w, f.d, f.ang, base, hgt, rgb(BG.WALL[G.h32(f.v, 9) % BG.WALL.length]), rgb(BG.GLASSW[G.h32(f.v, 10) % BG.GLASSW.length]), lod); });
      if(lod === 0) b.plots.forEach(p => { if(inC(p.x, p.z)){ const y = T.height(p.x, p.z); mb.boxR(p.x, p.z, p.w / 2 + 1.5, p.d / 2 + 1.5, p.ang, y - 0.3, y + 0.1, [176, 174, 168], [176, 174, 168]); } });
      b.trees.forEach(t => { if(t[4] >= nh) return; if(inC(t[0], t[1])) ex.tree(t[0], t[1], t[2], t[3]); });
      b.lamps.forEach(l => { if(!inC(l[0], l[1])) return; ex.lamp(l[0], l[1], l[2]);
        if(lod > 0) return; const q = f01(Math.round(l[0] * 3.1), Math.round(l[1] * 3.1)), ox = Math.cos(l[2] || 0) * 1.1, oz = Math.sin(l[2] || 0) * 1.1;     // street furniture beside some lamps
        if(q < 0.12) ex.put(KIND.hydrant, l[0] + ox, l[1] + oz, 1, 0, 0, 0.18, 0.7); else if(q < 0.22) ex.put(KIND.bin, l[0] - ox, l[1] - oz, 1, 0, (l[2] || 0) + 0.5, 0.3, 1); else if(q < 0.29) ex.put(KIND.mailbox, l[0] + ox, l[1] + oz, 1, 0, l[2] || 0, 0.2, 1.3); else if(q < 0.35) ex.put(KIND.sign, l[0] - ox, l[1] - oz, 1, 0, l[2] || 0, 0.1, 2.7); else if(q < 0.38) ex.put(KIND.busstop, l[0] + ox * 2.2, l[1] + oz * 2.2, 1, 0, (l[2] || 0) + 1.5708, 0, 0); });
      b.benches.forEach(q => { if(inC(q[0], q[1])) ex.bench(q[0], q[1], q[2]); });
    });
    if(T.beta){ const WK = wkit(); if(WK) WK.chunk(mb, x0, z0, lod, cols, stats); }
    if(T.beta){ const FL = wflora(); if(FL) FL.chunk(ex, KIND, x0, z0, lod); }          // Westnida's streets, yards and junction signals (westflora.js)     // Westnida: the reference map's real buildings (height / style from density, front turned to the nearest street)
    if(T.beta){ const WS = wstruct(); if(WS){ const R = T.roadsMod && T.roadsMod(); WS.chunk(mb, x0, z0, CH, lod, T, R && R.corridor ? (x, z) => { const k = R.corridor(x, z, false); return !!k && k.d < k.hw + 0.6; } : null); } }          // the export's fences, walls and grandstands
    if(T.beta){ const WO = wobjs(); if(WO){ const R = T.roadsMod && T.roadsMod(); WO.chunk(ex, x0, z0, CH, lod, T, R && R.corridor ? (x, z) => { const k = R.corridor(x, z, false); return !!k && k.d < k.hw; } : null); } }          // the export's street furniture
    // wild trees outside the built-up area (never inside the city: the plateau and its streets end well before)
    /* THE WILD: every 16 m a jittered sample decides what grows / lies there by altitude, slope and the coast —
     *   beach: palms · lowland meadow: broadleaf woods, shrubs, flowers, the odd rock · foothills: conifer forest + boulders · bare mountain: rocks and crags · steep faces: rock · shallows: moored boats */
    const WB = T.beta ? wbld() : null, WFL = T.beta ? wflora() : null;
    if(lod <= 1) for(let i = 0; i < 8; i++) for(let j = 0; j < 8; j++){
      const x = x0 + i * 16 + f01(cx * 8 + i, cz * 8 + j) * 14, z = z0 + j * 16 + f01(cz * 8 + j, cx * 8 + i + 99) * 14, bl = T.beta ? 0 : built(x, z); if(bl > 0.12 || (T.beta && (noTree(x, z) || (WB && (WB.inside(x, z, 3.5) || WB.clearance(x, z) < 1.2)) || (WFL && WFL.nearDrive(x, z, 2.2)))) || (T.rwy && (rw => rw && x > rw.x0 - 70 && x < rw.x1 + 70 && Math.abs(z - rw.z) < rw.hw + 45)(T.rwy()))) continue;
      const th = T.land(x, z), r = f01(cx * 8 + i + 400, cz * 8 + j), r2 = f01(cx * 8 + i + 900, cz * 8 + j + 7), sd = f01(i * 13 + cx, j * 7 + cz); if(th < 0.15){ if(th < -2.5 && th > -12 && r2 < 0.012 && lod === 0) ex.put(KIND.boat, x, z, 1, sd, f01(i, j) * 6.28, 0, 0); continue; }
      const tn = 1 / Math.hypot(1, T.slope(x, z)), fa = forestAmt(x, z, bl, th, tn), yaw = f01(i + 7, j + cz) * 6.28;
      if(T.veg ? T.veg.beach(x, z) : th < 3.6){ if(!T.veg && r < 0.07) ex.put(r2 < 0.3 ? KIND.palm2 : KIND.palm, x, z, 0.8 + f01(i, j + cx) * 0.5, sd, yaw, 0.3, 7); else if(r2 < 0.02) ex.put(KIND.rock, x, z, 0.5 + f01(j, i) * 0.6, sd, yaw, 0.7, 1); continue; }
      if(tn < 0.8 || th > 108){ if(r < (th > 108 ? 0.05 : 0.09)) ex.put(r2 < 0.28 && th > 70 ? KIND.spire : KIND.rock, x, z, (r2 < 0.28 && th > 70 ? 0.7 : 0.9) + f01(j, i + cz) * 1.4, sd, yaw, 0.75, 1.1); continue; }
      const alt = sm(45, 95, th), want = T.veg ? 0 : (0.06 + fa * 0.6) * (1 - sm(55, 108, th));
      if(r < want){ if(alt > 0.15 && f01(i * 3 + 5, j + cx) < alt + 0.25) ex.put(KIND.pine, x, z, 0.85 + f01(i, j + cx) * 0.7, sd, yaw, 0.32, 7); else if(f01(i * 5 + 1, j + cz * 3) < 0.32) ex.put(KIND.oak, x, z, 0.8 + f01(i, j + cx) * 0.6, sd, yaw, 0.35, 7); else ex.tree(x, z, 0.8 + f01(i, j + cx) * 0.7, i * 8 + j); if(lod === 0) for(let g = 0; g < 3; g++) if(f01(i * 7 + g, j + cx * 5) < 0.6) ex.put(KIND.grass, x + (f01(g, i + j) - 0.5) * 7, z + (f01(j, g + i) - 0.5) * 7, 1.5 + f01(g + 2, i) * 0.8, sd, yaw + g, 0, 0); }
      else if(lod === 0){ if(r2 > 0.5 && r2 < 0.5 + 0.22 * (1 - fa) && th < 70) { for(let g = 0; g < 4; g++) ex.put(KIND.grass, x + (f01(g, i) - 0.5) * 6, z + (f01(j, g) - 0.5) * 6, 1.6 + f01(g, j) * 0.8, sd, yaw + g, 0, 0); } if(r2 < 0.10 + 0.12 * fa) ex.put(KIND.bush, x, z, 0.7 + f01(j, i + 3) * 0.8, sd, yaw, 0.35, 1); else if(r2 < 0.16 + 0.12 * fa && th < 60) ex.put(KIND.flowers, x, z, 0.9 + f01(i + 2, j) * 0.5, sd, yaw, 0, 0); else if(r2 < 0.185 + 0.12 * fa && (tn < 0.93 || alt > 0.3)) ex.put(KIND.rock, x, z, 0.5 + f01(j + 1, i) * 0.9, sd, yaw, 0.7, 1); }
    }
    if(T.veg && lod <= 1){          // Westnida: trees where the export's density map puts them (palm share + canopy height), then its individual plants
      const V = T.veg, free = (x, z, pad) => T.land(x, z) > 0.4 && !noTree(x, z) && !(WB && (WB.inside(x, z, pad) || WB.clearance(x, z) < 1.2)) && !(WFL && WFL.nearDrive(x, z, 2.2));
      for(let i = 0; i < 8; i++) for(let j = 0; j < 8; j++){
        const bx = x0 + i * 16, bz = z0 + j * 16, n = Math.min(6, Math.floor(V.density(bx + 8, bz + 8) * 0.0256 + f01(cx * 8 + i + 51, cz * 8 + j)));
        for(let q = 0; q < n; q++){ const x = bx + f01(cx * 8 + i + q * 17, cz * 8 + j) * 16, z = bz + f01(cz * 8 + j + q * 29, cx * 8 + i) * 16; if(!free(x, z, 3.5)) continue;
          const ch = V.canopy(x, z), k = ch ? clamp(ch / 9, 0.6, 1.9) : 0.8 + f01(i + q, j + cx) * 0.6, sd = f01(i * 13 + q + cx, j * 7 + cz), yaw = sd * 6.28;
          if(f01(i * 5 + q, j + cz * 3) * 255 < V.palm(x, z)) ex.put(sd < 0.4 ? KIND.palm2 : KIND.palm, x, z, k, sd, yaw, 0.3, 7); else if(sd < 0.3) ex.put(KIND.oak, x, z, k, sd, yaw, 0.35, 7); else ex.tree(x, z, k, i * 8 + j + q); }
      }
      for(const p of V.plants(x0, z0, CH)){ const x = p[0], z = p[1], t = p[2], h = p[3]; if(!free(x, z, 0.3)) continue; const sd = f01(Math.round(x * 2), Math.round(z * 2)), yaw = sd * 6.28;
        if(t === 3){ if(lod === 0) ex.put(KIND.grass, x, z, clamp(h * 2.5, 0.8, 2.4), sd, yaw, 0, 0); }
        else if(t === 1 && h > 2) ex.put(KIND.palm, x, z, clamp(h / 7, 0.4, 1.4), sd, yaw, 0.3, 7);
        else if(t === 2 && h > 2) ex.put(KIND.pine, x, z, clamp(h / 8, 0.4, 1.6), sd, yaw, 0.32, 7);
        else if(t === 4 && h > 2.5) ex.tree(x, z, clamp(h / 7, 0.5, 1.6), Math.round(sd * 63));
        else if(lod === 0) ex.put(KIND.bush, x, z, clamp(h, 0.4, 2.2), sd, yaw, h > 1 ? 0.35 : 0, h > 1 ? 1 : 0); }
    }
    /* LANDMARKS: the pier's railings, the lighthouse, the radio mast and the foothill cabins are built into the chunk that holds their anchor point */
    { const WOOD = '#6a4c32', P = T.pier();
      if(lod <= 1 && inC(P.cx, (P.z0 + P.z1) / 2)){ const y = 0.9, xl = P.x0 + 0.25, xr = P.x1 - 0.25;
        for(let zz = P.z0 + 2; zz <= P.z1; zz += 3){ mb.boxAA(xl - 0.07, y, zz - 0.07, xl + 0.07, y + 1.0, zz + 0.07, WOOD); mb.boxAA(xr - 0.07, y, zz - 0.07, xr + 0.07, y + 1.0, zz + 0.07, WOOD); }
        mb.boxAA(xl - 0.05, y + 0.85, P.z0 + 2, xl + 0.05, y + 0.95, P.z1, '#7d5c3e'); mb.boxAA(xr - 0.05, y + 0.85, P.z0 + 2, xr + 0.05, y + 0.95, P.z1, '#7d5c3e'); mb.boxAA(xl - 0.05, y + 0.45, P.z0 + 2, xl + 0.05, y + 0.52, P.z1, '#7d5c3e'); mb.boxAA(xr - 0.05, y + 0.45, P.z0 + 2, xr + 0.05, y + 0.52, P.z1, '#7d5c3e');
        mb.boxAA(xl - 0.05, y, P.z1 - 0.1, xr + 0.05, y + 0.95, P.z1 + 0.05, '#7d5c3e'); for(let zz = P.z0 + 10; zz < P.z1; zz += 18){ mb.cyl(xl, zz, y, y + 3.6, 0.06, 4, '#464a52'); mb.boxAA(xl - 0.3, y + 3.55, zz - 0.3, xl + 0.3, y + 3.8, zz + 0.3, '#ffe0a0', '#ffe0a0', GLOW); }
        mb.boxAA(P.cx - 3.2, y, P.z1 - 0.4, P.cx + 3.2, y + 0.35, P.z1 + 0.5, '#5a3f28');     // end platform with the mooring bollards
        ex.put(KIND.boat, P.cx - 9.5, P.z1 - 16, 1, 0.1, 0, 0, 0); ex.put(KIND.boat, P.cx + 9.5, P.z1 - 34, 1, 0.7, 0.05, 0, 0); ex.put(KIND.boat, P.cx - 9.5, P.z1 - 46, 1, 0.4, -0.04, 0, 0); }
      T.landmarks().forEach(m => { if(!inC(m.x, m.z)) return; const x = m.x, z = m.z, y = m.y;
        // BETA MAP western hamlet buildings (terrain.js hamlets()). Local frame: (a, b) = metres along / across the yaw.
        if(m.town){ const co = Math.cos(m.yaw), si = Math.sin(m.yaw), L2 = (a, b) => [x + co * a - si * b, z + si * a + co * b], WD = '#8a5a36', WD2 = '#a77446', RF = '#4f3322', PAINT = ['#b5483a', '#c9a24a', '#5c7aa0', '#7a8f5a'][Math.abs(Math.round(x + z)) % 4]; const fy = y - 0.7;
          if(m.type === 'saloon' && lod <= 1){ mb.boxR(x, z, 3.3, 4.6, m.yaw, fy, y + 5.4, WD2, WD2); const f = L2(0, 4.7); mb.boxR(f[0], f[1], 3.4, 0.2, m.yaw, y + 2, y + 7.4, PAINT, PAINT);   // false front
            const pr = L2(0, 6.3); mb.boxR(pr[0], pr[1], 3.4, 1.6, m.yaw, y + 3.2, y + 3.45, RF, RF); [-3, 3].forEach(a => { const q = L2(a, 7.7); mb.cyl(q[0], q[1], y - 0.2, y + 3.3, 0.14, 5, WD, WD); });
            [-1.7, 1.7].forEach(a => { const q = L2(a, 4.95); mb.boxR(q[0], q[1], 0.7, 0.06, m.yaw, y + 0.9, y + 2.3, '#2c3a4a', '#9fd0ff'); mb.boxR(q[0], q[1], 0.7, 0.06, m.yaw, y + 3.9, y + 5.0, '#2c3a4a', '#9fd0ff'); }); const d = L2(0, 4.95); mb.boxR(d[0], d[1], 0.55, 0.06, m.yaw, y, y + 2.1, '#3a2418', '#3a2418'); cols.push(0, x, z, 3.6, 4.9, co, si, y + 5.6); }
          else if(m.type === 'barn' && lod <= 1){ mb.boxR(x, z, 4.2, 6, m.yaw, fy, y + 5, '#a8382c', '#a8382c'); mb.cone(x, z, y + 5, y + 8.2, 7.4, 4, '#6a6e74'); const d = L2(0, 6.05); mb.boxR(d[0], d[1], 1.6, 0.06, m.yaw, y, y + 3.6, '#e8e0d0', '#e8e0d0'); cols.push(0, x, z, 4.5, 6.3, co, si, y + 6); }
          else if(m.type === 'church' && lod <= 1){ mb.boxR(x, z, 3.2, 5.2, m.yaw, fy, y + 4.6, '#ece6da', '#ece6da'); mb.cone(x, z, y + 4.6, y + 7.2, 5.6, 4, RF); const t = L2(0, 4.6); mb.boxR(t[0], t[1], 1.3, 1.3, m.yaw, y, y + 8, '#ece6da', '#ece6da'); mb.cone(t[0], t[1], y + 8, y + 12.5, 2.2, 4, '#3d3d44'); mb.boxR(t[0], t[1], 0.08, 0.5, m.yaw, y + 12.4, y + 13.6, '#d8d2c0', '#d8d2c0'); cols.push(0, x, z, 3.5, 5.5, co, si, y + 5); }
          else if(m.type === 'watertower' && lod <= 2){ [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]].forEach(q => { const c = L2(q[0], q[1]); mb.cyl(c[0], c[1], y - 0.5, y + 9, 0.16, 5, '#5a4636', '#5a4636'); }); mb.cyl(x, z, y + 9, y + 12.6, 2.5, 10, '#8a6d4a', '#9a7b55'); mb.cone(x, z, y + 12.6, y + 14.2, 2.7, 10, '#4a3a2c'); cols.push(1, x, z, 2.2, 0, 0, 0, y + 9); }
          else if(m.type === 'windmill' && lod <= 2){ mb.cyl(x, z, y - 0.5, y + 11, 0.55, 6, '#9ca3ab', '#c4cad1'); const h2 = L2(0, 0.7); for(let k = 0; k < 4; k++){ const a = m.yaw + k * Math.PI / 2 + 0.4; mb.boxR(h2[0] + Math.cos(a) * 1.6, h2[1] + Math.sin(a) * 1.6, 1.6, 0.18, a, y + 10.7, y + 11.1, '#e6e1d6', '#e6e1d6'); } mb.cyl(h2[0], h2[1], y + 10.4, y + 11.4, 0.28, 6, '#555a62', '#555a62'); cols.push(1, x, z, 0.8, 0, 0, 0, y + 11); }
          else if(m.type === 'derrick' && lod <= 2){ mb.cone(x, z, y - 0.4, y + 14, 2.6, 4, '#2d2f35'); mb.boxR(x, z, 2.7, 2.7, m.yaw, y - 0.4, y + 0.5, '#3b3d44', '#3b3d44'); const pm = L2(5, 0); mb.boxR(pm[0], pm[1], 1.8, 0.35, m.yaw, y + 1.4, y + 1.9, '#9a3b2e', '#9a3b2e'); mb.cyl(pm[0], pm[1], y - 0.4, y + 1.5, 0.2, 5, '#555'); cols.push(1, x, z, 2.2, 0, 0, 0, y + 10); }
          else if(m.type === 'cabin' && lod <= 1){ mb.boxR(x, z, 2.6, 3.2, m.yaw, fy, y + 2.8, WD, WD); mb.cone(x, z, y + 2.8, y + 5.1, 4.3, 4, RF); const d = L2(0, 3.25); mb.boxR(d[0], d[1], 0.5, 0.05, m.yaw, y, y + 2, '#2b1d14', '#2b1d14'); cols.push(0, x, z, 2.9, 3.5, co, si, y + 3); }
          return; }
        if(m.type === 'lighthouse' && lod <= 2){ mb.boxAA(x - 4.2, y - 1.2, z - 4.2, x + 4.2, y + 3.4, z + 4.2, '#d9d4c8', '#7a4a3a'); mb.cyl(x, z, y, y + 9, 2.7, 10, '#f4f4f4'); mb.cyl(x, z, y + 9, y + 13, 2.45, 10, '#c0392b'); mb.cyl(x, z, y + 13, y + 18, 2.2, 10, '#f4f4f4'); mb.cyl(x, z, y + 18, y + 21, 1.95, 10, '#c0392b'); mb.boxAA(x - 3.1, y + 21, z - 3.1, x + 3.1, y + 21.4, z + 3.1, '#33373d', '#4a4f57'); mb.cyl(x, z, y + 21.4, y + 24, 1.45, 8, '#ffe9a8', '#ffe9a8', GLOW); mb.cone(x, z, y + 24, y + 27.5, 1.95, 8, '#c0392b'); mb.boxAA(x - 0.6, y, z + 2.55, x + 0.6, y + 1.9, z + 2.8, '#3b2a20'); cols.push(1, x, z, 3.0, 0, 0, 0, y + 26); }
        else if(m.type === 'mast' && lod <= 2){ mb.cyl(x, z, y - 1, y + 38, 0.4, 6, '#c9ccd2'); mb.boxAA(x - 2.4, y + 31, z - 0.1, x + 2.4, y + 31.35, z + 0.1, '#c9ccd2'); mb.boxAA(x - 0.1, y + 25, z - 2.0, x + 0.1, y + 25.3, z + 2.0, '#c9ccd2'); mb.boxAA(x - 0.45, y + 38, z - 0.45, x + 0.45, y + 39.2, z + 0.45, '#ff3030', '#ff3030', GLOW); mb.boxAA(x + 2, y - 1, z + 2, x + 5.4, y + 2.4, z + 5.4, '#6b6f78', '#80858f'); cols.push(1, x, z, 0.8, 0, 0, 0, y + 20); cols.push(0, x + 3.7, z + 3.7, 1.7, 1.7, 1, 0, y + 2.4); }
        else if(m.type === 'cabin' && lod <= 1){ const w = 2.9, wc = '#8a5a36', rc = '#4f3322'; mb.boxR(x, z, w, w, m.yaw, y - 0.6, y + 2.7, wc, wc); mb.cone(x, z, y + 2.7, y + 4.9, 4.5, 4, rc); mb.boxR(x + Math.cos(m.yaw + 1.5708) * 0, z + 0, 0.5, 0.05, m.yaw, y, y + 2.0, '#2b1d14'); mb.boxAA(x + 1.0, y + 2.2, z - 1.4, x + 1.6, y + 5.2, z - 0.8, '#6a6f78'); mb.boxR(x + 1.6, z + 1.6, 0.9, 0.12, m.yaw, y + 0.9, y + 1.6, '#cfe3ef', '#cfe3ef'); cols.push(1, x, z, 3.5, 0, 0, 0, y + 4); }
      }); }
    return { cx, cz, lod, mesh: mb.finish(), cols: new Float32Array(cols), doors, props: new Float32Array(props), stats };
  }
  return { CH, build, RES };
});
