/* REALWORLD · westbuild — every BUILDING of the beta map (Westnida). PURE (chunk worker, WestMap, Node tests).
 *
 * THREE LAYERS, kept apart on purpose so the roads can be redrawn at any time without rebuilding anything:
 *   1. FOOTPRINTS  westnida-bld.js: where each building stands, how big it is and how it is turned — read from the reference picture (tools/westnida stage 11). Never changes.
 *   2. PLACEMENT   (this file, `place`) a pure function of footprint + CURRENT roads: which way the front faces (towards the nearest real street), whether a road now crosses it (it is
 *                  nudged clear, or hidden if it cannot be), and the floor height (the street level in front). Re-derived on demand: edit / move / rotate / reconnect the roads (roads.js data or
 *                  `WestBuild.setRoads(...)`) and `WestBuild.refresh()` — doors turn to the new street by themselves; nothing is baked, nothing is stored.
 *   3. MODELS      (this file, `Kit`) the building assets: a library of procedural archetypes (shed, cabin, house with garage / porch / chimney, farm barn, shopfront, apartment block,
 *                  office block, glass tower with setbacks and crown, warehouse, big-box store, hangar, terminal, free-form complex). A model only knows its own width / depth / floors / palette /
 *                  seed and where its FRONT is; it knows nothing about roads. HEIGHT and STYLE come from footprint size + local building density (so downtown rises, farmland stays low).
 * Local frame of a model: u along the width, v along the depth, FRONT = +v, y up from the floor level. World = boxR's convention (u axis = (cos yaw, sin yaw), v axis = (-sin yaw, cos yaw)).
 * API: chunk(mb, x0, z0, lod, cols, stats) · inside(x, z, pad) · density(x, z) · list(cx, cz) · describe(F) · place(F) · setRoads(R) · refresh() · footprints() */
(function(root, factory){
  if(typeof module === 'object' && module.exports){ let D = null; try{ D = require('./westnida-bld.js'); }catch(e){} module.exports = factory(require('./terrain.js'), require('./mesh.js'), D); }
  else root.RWWestBuild = factory(root.RWTerrain, root.RWMesh, root.RWWestnidaBld);
})(typeof self !== 'undefined' ? self : this, function(T, M, DATA){
  const { rgb, shade, mix, GLOW } = M, CH = 128, TAU = Math.PI * 2, FH = 3.2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hh = (a, b) => { let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return h >>> 0; };
  const rnd = (id, k) => hh(id, k * 7919 + 13) / 4294967296;
  let ROADS = null; const getR = () => ROADS || (T.roadsMod && T.roadsMod());

  /* ============================== 1. footprints ============================== */
  let FP = null, CHK = null;
  function load(){
    if(FP) return FP; FP = []; CHK = new Map(); if(!DATA) return FP;
    const add = F => { F.id = hh(Math.round(F.x * 2), Math.round(F.z * 2)); F.i = FP.length; FP.push(F); const k = Math.floor(F.x / CH) * 100003 + Math.floor(F.z / CH); let l = CHK.get(k); if(!l) CHK.set(k, l = []); l.push(F); };
    const r = DATA.rects; for(let i = 0; i + 8 < r.length; i += 9){ const a = r[i + 4] * Math.PI / 180; add({ hM: DATA.h ? DATA.h[i / 9] : 0, x: r[i], z: r[i + 1], w: r[i + 2], d: r[i + 3], ang: a, area: r[i + 2] * r[i + 3], shade: r[i + 5], dens: r[i + 6], zone: r[i + 7], urban: r[i + 8], poly: null }); }
    for(const p of DATA.polys){ const pts = []; for(let q = 0; q < p[2].length; q += 2) pts.push([p[0] + p[2][q], p[1] + p[2][q + 1]]);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; pts.forEach(q => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); });
      add({ x: p[0], z: p[1], w: x1 - x0, d: z1 - z0, ang: 0, area: p[5], shade: p[3], dens: p[4], zone: p[6], urban: p[7], poly: pts, bb: [x0, z0, x1, z1] }); }
    return FP;
  }
  const list = (cx, cz) => { load(); return CHK.get(cx * 100003 + cz) || []; };
  /* the 4 corners / outline of the footprint as placed (world) */
  function outline(F, X, Z, sc){ sc = sc || 1; if(F.poly){ const dx = X - F.x, dz = Z - F.z; return F.poly.map(q => [F.x + (q[0] - F.x) * sc + dx, F.z + (q[1] - F.z) * sc + dz]); } const c = Math.cos(F.ang), s = Math.sin(F.ang), a = F.w / 2 * sc, b = F.d / 2 * sc; return [[-a, -b], [a, -b], [a, b], [-a, b]].map(q => [X + q[0] * c - q[1] * s, Z + q[0] * s + q[1] * c]); }
  const inPoly = (pts, x, z) => { let c = false; for(let i = 0, j = pts.length - 1; i < pts.length; j = i++){ const a = pts[i], b = pts[j]; if((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  /* is (x, z) inside (or within `pad` m of) any building? REFERENCE footprints only (see insideAny for the infill too) */
  function insideRef(x, z, pad, skip){
    load(); pad = pad || 0; const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++){ const l = CHK.get(a * 100003 + b); if(!l) continue;
      for(const F of l){ if(F === skip) continue; if(F.poly){ if(x < F.bb[0] - pad || x > F.bb[2] + pad || z < F.bb[1] - pad || z > F.bb[3] + pad) continue; if(inPoly(F.poly, x, z)) return true; if(pad > 0){ for(let i = 0; i < F.poly.length; i++){ const p = F.poly[i], q = F.poly[(i + 1) % F.poly.length]; if(segDist(x, z, p[0], p[1], q[0], q[1]) < pad) return true; } } continue; }
        const dx = x - F.x, dz = z - F.z, R = Math.hypot(F.w, F.d) / 2 + pad; if(dx * dx + dz * dz > R * R) continue; const c = Math.cos(F.ang), s = Math.sin(F.ang), u = dx * c + dz * s, v = -dx * s + dz * c; if(Math.abs(u) <= F.w / 2 + pad && Math.abs(v) <= F.d / 2 + pad) return true; } }
    return false;
  }
  function inside(x, z, pad, skip){
    if(insideRef(x, z, pad, skip)) return true; pad = pad || 0; const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) for(const F of infill(a, b)){ if(F === skip) continue; const dx = x - F.x, dz = z - F.z, R = Math.hypot(F.w, F.d) / 2 + pad; if(dx * dx + dz * dz > R * R) continue; const c = Math.cos(F.ang), s = Math.sin(F.ang), u = dx * c + dz * s, v = -dx * s + dz * c; if(Math.abs(u) <= F.w / 2 + pad && Math.abs(v) <= F.d / 2 + pad) return true; }
    return false;
  }
  function segDist(x, z, ax, az, bx, bz){ const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L; t = clamp(t, 0, 1); return Math.hypot(x - ax - dx * t, z - az - dz * t); }
  /* building density around a point (0 = empty country … ~0.5 = downtown), from the nearest footprints — the same measure the heights use */
  function density(x, z){ load(); const cx = Math.floor(x / CH), cz = Math.floor(z / CH); let best = 0, bd = 1e12; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++){ const l = CHK.get(a * 100003 + b); if(l) for(const F of l){ const d = (F.x - x) ** 2 + (F.z - z) ** 2; if(d < bd){ bd = d; best = F.dens; } } } return best * sm(900, 120, Math.sqrt(bd)) ; }

  /* ============================== 2. roads: index + placement ============================== */
  let RI = null, REV = 0;
  /* every road sample in a 24 m grid → nearest street / clearance queries without scanning edges. Rebuilt whenever the road network object changes. */
  function roadIndex(){
    const R = getR(); if(!R || !R.EDGES) return null; if(RI && RI.E === R.EDGES && RI.n === R.EDGES.length) return RI;
    const g = new Map(), CELL = 24; const E = R.EDGES;
    E.forEach((e, ei) => { for(let i = 0; i < e.n; i++){ if(e.BR && e.BR[i]) continue; const k = Math.floor(e.X[i] / CELL) * 100003 + Math.floor(e.Z[i] / CELL); let l = g.get(k); if(!l) g.set(k, l = []); l.push(ei, i); } });
    RI = { E: R.EDGES, n: R.EDGES.length, g, CELL, R }; REV++; return RI;
  }
  /* nearest road to (x, z) within `rad`: { d (to the centre line), c (to the asphalt edge), cls, e, i, px, pz, hw, h } ; opt.minCls ignores tracks / paths, opt.maxCls ignores freeways */
  function nearest(x, z, rad, minCls, maxCls, skipEi){
    const I = roadIndex(); if(!I) return null; const C = I.CELL; let best = null, bc = 1e12;
    for(let a = Math.floor((x - rad) / C); a <= Math.floor((x + rad) / C); a++) for(let b = Math.floor((z - rad) / C); b <= Math.floor((z + rad) / C); b++){ const l = I.g.get(a * 100003 + b); if(!l) continue;
      for(let q = 0; q < l.length; q += 2){ const e = I.E[l[q]], i = l[q + 1]; if(skipEi !== undefined && l[q] === skipEi) continue; if(minCls !== undefined && e.cls < minCls) continue; if(maxCls !== undefined && e.cls > maxCls) continue; if(e.rwy) continue;
        const j = Math.min(i + 1, e.n - 1), ax = e.X[i], az = e.Z[i], bx = e.X[j], bz = e.Z[j], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = clamp(t, 0, 1);
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz), hw = (e.W[i] + (e.W[j] - e.W[i]) * t) / 2, c = d - hw; if(c < bc && d < rad + hw){ bc = c; best = { d, c, cls: e.cls, e: e.id, ei: l[q], t, i, px, pz, hw, h: e.H[i] + (e.H[j] - e.H[i]) * t, walk: e.geo ? e.geo.walk : 0 }; } } }
    return best;
  }
  /* clearance of a point to the nearest asphalt edge of ANY road (negative = on the road) */
  const clearance = (x, z) => { const n = nearest(x, z, 40); return n ? n.c : 99; };
  const SIDEWALK = 1.6;
  /* the outline sampled every ~3 m: used to test a building against the roads */
  function ringPts(F, X, Z, sc){ const o = outline(F, X, Z, sc), pts = [[X, Z]]; for(let i = 0; i < o.length; i++){ const a = o[i], b = o[(i + 1) % o.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for(let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return pts; }
  /* PLACEMENT: where the building actually stands now, which way it faces. Cached per footprint until the roads change.
   * A road that now crosses it pushes it clear (<= 7 m); if that is not enough it is shrunk to 80 % / 62 % and tried again; only then is it hidden. */
  function place(F){
    roadIndex(); if(F._pl && F._plRev === REV) return F._pl;
    const pl = { X: F.x, Z: F.z, hidden: true, shift: 0, N: [0, 1], near: null, door: 0, sc: 1 };
    for(const sc of (F.infill ? [1] : [1, 0.8, 0.62])){
      pl.X = F.x; pl.Z = F.z; pl.shift = 0; pl.hidden = false; pl.sc = sc;
      for(let it = 0; it < 4; it++){ const pts = ringPts(F, pl.X, pl.Z, sc); let worst = 0, wx = 0, wz = 0;
        for(const p of pts){ const n = nearest(p[0], p[1], 14); if(!n) continue; const need = 0.6 - n.c; if(need > worst){ worst = need; const dd = Math.hypot(p[0] - n.px, p[1] - n.pz) || 1; wx = (p[0] - n.px) / dd; wz = (p[1] - n.pz) / dd; } }
        if(worst <= 0) break; pl.X += wx * (worst + 0.2); pl.Z += wz * (worst + 0.2); pl.shift = Math.hypot(pl.X - F.x, pl.Z - F.z); if(pl.shift > 7){ pl.hidden = true; break; } }
      if(!pl.hidden){ for(const p of ringPts(F, pl.X, pl.Z, sc)){ const n = nearest(p[0], p[1], 6); if(n && n.c < 0.2){ pl.hidden = true; break; } } }
      if(!pl.hidden) break; }
    /* face the nearest REAL street (not a freeway or a bare track if anything better is around): choose the building face whose outward normal points at it best */
    let nr = nearest(pl.X, pl.Z, 70, 1, 3) || nearest(pl.X, pl.Z, 90, 0, 4); if(nr && nr.cls === 0 && F.dens > 0.15){ const alt = nearest(pl.X, pl.Z, 60, 1, 3); if(alt) nr = alt; }
    pl.near = nr; let tx = nr ? nr.px - pl.X : 0, tz = nr ? nr.pz - pl.Z : 1; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl; const sc = pl.sc;
    if(F.poly){ let bi = 0, bd = 1e12; const o = outline(F, pl.X, pl.Z, sc); for(let i = 0; i < o.length; i++){ const a = o[i], b = o[(i + 1) % o.length]; const d = nr ? segDist(nr.px, nr.pz, a[0], a[1], b[0], b[1]) : 0; if(d < bd){ bd = d; bi = i; } } pl.door = bi; pl.N = [tx, tz]; pl.yaw = Math.atan2(-tz, tx); pl.w = F.w * sc; pl.d = F.d * sc; }
    else { const c = Math.cos(F.ang), s = Math.sin(F.ang), cand = [[-s, c, 0.12, 1], [s, -c, 0.12, 1], [c, s, 0, 0], [-c, -s, 0, 0]]; let best = -9, bn = cand[0]; for(const q of cand){ const scr = q[0] * tx + q[1] * tz + q[2] + (nr ? 0 : q[3] * 0.1 * (1 + (rnd(F.id, 5) > 0.5 ? 0 : -2))); if(scr > best){ best = scr; bn = q; } }
      pl.N = [bn[0], bn[1]]; const longFace = bn[3] === 1; pl.w = (longFace ? F.w : F.d) * sc; pl.d = (longFace ? F.d : F.w) * sc; pl.yaw = Math.atan2(-bn[0], bn[1]); }
    F._pl = pl; F._plRev = REV; return pl;
  }

  /* ============================== INFILL: the frontage the reference leaves empty ============================== */
  /* The reference only draws SOME buildings of a town. In the built-up ground (the picture's city fill) every ordinary street gets a row of lots on both sides: houses in the suburbs, shops and
   * flats where the reference is dense. Candidates sit at fixed steps along each road edge (hash of edge + sample), so they are a pure function of the roads: edit the roads and the rows follow.
   * A candidate is dropped if it touches a reference footprint, a road, water or a steep bank, or if a higher-priority candidate overlaps it (non-recursive, so neighbouring chunks agree). */
  /* oriented rectangles A and B closer than `gap` m (separating-axis test) */
  function rectsHit(A, B, gap){ const ax = [Math.cos(A.ang), Math.sin(A.ang)], bx = [Math.cos(B.ang), Math.sin(B.ang)], axes = [ax, [-ax[1], ax[0]], bx, [-bx[1], bx[0]]], dx = B.x - A.x, dz = B.z - A.z;
    for(const a of axes){ const pa = Math.abs(ax[0] * a[0] + ax[1] * a[1]) * A.w / 2 + Math.abs(-ax[1] * a[0] + ax[0] * a[1]) * A.d / 2, pb = Math.abs(bx[0] * a[0] + bx[1] * a[1]) * B.w / 2 + Math.abs(-bx[1] * a[0] + bx[0] * a[1]) * B.d / 2; if(Math.abs(dx * a[0] + dz * a[1]) > pa + pb + gap) return false; } return true; }
  const INF = new Map();
  function infill(cx, cz){
    const I = roadIndex(); if(!I || !DATA || !DATA.urban) return []; const key = cx * 100003 + cz, hit = INF.get(key); if(hit && hit.rev === REV) return hit.list;
    load(); const M = 44, x0 = cx * CH - M, x1 = (cx + 1) * CH + M, z0 = cz * CH - M, z1 = (cz + 1) * CH + M, cands = [], P = 12.5, E = I.E;
    for(let gi = Math.floor(x0 / P); gi * P < x1; gi++) for(let gj = Math.floor(z0 / P); gj * P < z1; gj++){ const k = hh(gi * 7 + 3, gj * 13 + 5), X = gi * P + (rnd(k, 1) - 0.5) * 9, Z = gj * P + (rnd(k, 2) - 0.5) * 9;
      if(Math.floor(X / CH) < cx - 1 || Math.floor(X / CH) > cx + 1 || Math.floor(Z / CH) < cz - 1 || Math.floor(Z / CH) > cz + 1) continue;
      const ub = urbanAmt(X, Z); if(ub < 0.5) continue; const dn = density(X, Z); if(rnd(k, 3) > 0.8 + 0.18 * sm(0.08, 0.3, dn)) continue;
      const nr = nearest(X, Z, 64, 1, 3); if(!nr || nr.c < 2.6) continue; const e = E[nr.ei]; let w, d;
      if(dn > 0.3){ w = 13 + rnd(k, 4) * 5; d = 12 + rnd(k, 5) * 5; } else if(dn > 0.15){ w = 11 + rnd(k, 4) * 4; d = 10 + rnd(k, 5) * 4; } else { w = 9 + rnd(k, 4) * 4; d = 8 + rnd(k, 5) * 3; }
      const F = { x: X, z: Z, w, d, ang: Math.atan2(e.TZ[nr.i], e.TX[nr.i]), area: w * d, shade: rnd(k, 6) < 0.4 ? 1 : 0, dens: Math.max(dn, 0.04), zone: 0, urban: ub, poly: null, id: k, infill: true, pri: hh(k, 99) };
      if(T.land(X, Z) < 0.5) continue; let bad = false; const pts = ringPts(F, X, Z, 1);
      for(const p of pts){ if(insideRef(p[0], p[1], 1.1)){ bad = true; break; } const n = nearest(p[0], p[1], 10); if(n && n.c < 0.9){ bad = true; break; } } if(bad) continue;
      let lo = 1e9, hi = -1e9; for(const p of pts){ const y = T.height(p[0], p[1]); if(y < lo) lo = y; if(y > hi) hi = y; } if(hi - lo > 3.2) continue; cands.push(F); }
    const list = []; for(const F of cands){ if(Math.floor(F.x / CH) !== cx || Math.floor(F.z / CH) !== cz) continue; let beaten = false, ra = Math.hypot(F.w, F.d) / 2;
      for(const G of cands){ if(G === F || G.pri < F.pri || (G.pri === F.pri && G.id <= F.id)) continue; const rb = Math.hypot(G.w, G.d) / 2; if((G.x - F.x) ** 2 + (G.z - F.z) ** 2 > (ra + rb + 2) ** 2) continue; if(rectsHit(F, G, 1.6)){ beaten = true; break; } } if(!beaten) list.push(F); }
    INF.set(key, { rev: REV, list }); return list;
  }
  const all = (cx, cz) => { const a = list(cx, cz), b = infill(cx, cz); return b.length ? a.concat(b) : a; };

  const setRoads = R => { ROADS = R; RI = null; refresh(); };
  function refresh(){ REV++; RI = null; if(FP) FP.forEach(F => { F._pl = null; }); }



  /* built-up ground (from the reference's city fill): 0 = open country … 1 = paved city; used by chunkgen to pave the ground under cities. Decoded lazily from the run-length mask. */
  let URB = null;
  function urbanAmt(x, z){
    if(URB === null){ URB = false; const u = DATA && DATA.urban; if(u){ const g = new Uint8Array(u.w * u.h); let p = 0, v = 0; for(const r of u.rle){ if(v) g.fill(1, p, p + r); p += r; v ^= 1; } URB = { g, w: u.w, h: u.h, x0: u.x0, z0: u.z0, cs: u.cs }; } }
    if(!URB) return 0; const fx = (x - URB.x0) / URB.cs, fz = (z - URB.z0) / URB.cs; if(fx < 0 || fz < 0 || fx >= URB.w - 1 || fz >= URB.h - 1) return 0; const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, g = URB.g, w = URB.w;
    return (g[j * w + i] * (1 - tx) + g[j * w + i + 1] * tx) * (1 - tz) + (g[(j + 1) * w + i] * (1 - tx) + g[(j + 1) * w + i + 1] * tx) * tz;
  }


  /* ============================== DRIVEWAYS ============================== */
  /* Every building that is not a shed gets a paved drive from its front to the nearest street (garage door for a house with a garage, the front door otherwise, a wide apron for shops and
   * factories). Like everything else it is derived from footprint + CURRENT roads: edit the roads and the drive re-aims. Returns { pts: [[x, z] start .. end at the asphalt edge], w, u, v } or null
   * (no street within 70 m, or something — another building, another road, water — is in the way). `u`/`v` = where it leaves the building (local frame), reused to park the car on it. */
  function driveway(F){
    const pl = place(F); if(F._dr !== undefined && F._drPl === pl) return F._dr; F._drPl = pl; F._dr = null; if(pl.hidden || F.poly || !pl.near) return null; const d = describe(F), k = d.kind; if(k === 'shed') return null;
    let u = 0, v = pl.d / 2 + 0.1, w = 3, id = F.id;
    if(k === 'house'){ const garage = pl.w > 11 && pl.d > 7 && rnd(id, 4) < 0.7; if(garage){ const side = rnd(id, 5) < 0.5 ? -1 : 1, gw = clamp(pl.w * 0.34, 4.6, 6.2); u = side * (pl.w / 2 - gw / 2); v = pl.d / 2 + 0.8; w = Math.max(3, gw - 1.2); } else { u = (rnd(id, 6) - 0.5) * pl.w * 0.3; v = pl.d / 2 + (pl.w > 6 && rnd(id, 8) < 0.7 ? 1.95 : 0.15); w = 2.6; } }
    else if(k === 'cabin' || k === 'farm'){ u = k === 'farm' ? 0 : pl.w * 0.2; w = k === 'farm' ? 4.5 : 2.4; }
    else if(k === 'shop' || k === 'apt'){ u = (rnd(id, 2) - 0.5) * pl.w * 0.3; w = k === 'apt' ? 4 : 3.4; }
    else { u = 0; w = 7; v = pl.d / 2 + 0.2; if(k === 'tower' || k === 'block' || k === 'podium' || k === 'terminal') { u = (rnd(id, 2) - 0.5) * pl.w * 0.3; w = 5.5; } }
    const ux = Math.cos(pl.yaw), uz = Math.sin(pl.yaw), sx = pl.X + ux * u + pl.N[0] * v, sz = pl.Z + uz * u + pl.N[1] * v; let nr = pl.near; const reach = k === 'house' || k === 'cabin' || k === 'farm' || k === 'industrial' ? 260 : 80;
    if(!nr || Math.hypot(sx - nr.px, sz - nr.pz) - nr.hw > 70) nr = nearest(sx, sz, reach, 0, 3) || nr; if(!nr) return null;
    /* try routes to several points along the street (the nearest first), each straight or as an L out of the front, until one is clear of other buildings, other roads and water */
    const Rr = getR(), e = Rr && Rr.EDGES[nr.ei], ownC = Math.cos(F.ang), ownS = Math.sin(F.ang);
    const clear = (line) => { const pts = []; for(let a = 0; a < line.length - 1; a++){ const A = line[a], B = line[a + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(len / 2));
        for(let q = (a ? 1 : 0); q <= n; q++){ const t = q / n, x = A[0] + (B[0] - A[0]) * t, z = A[1] + (B[1] - A[1]) * t; if(T.land(x, z) < 0.2) return null; const last = a === line.length - 2 && q === n;
          if(!last && pts.length > 1){ const ox = x - pl.X, oz = z - pl.Z, uu = ox * ownC + oz * ownS, vv = -ox * ownS + oz * ownC; if(Math.abs(uu) <= F.w / 2 * pl.sc + 0.5 && Math.abs(vv) <= F.d / 2 * pl.sc + 0.5) return null; if(inside(x, z, 0.5, F)) return null; const o = nearest(x, z, 12, undefined, undefined, nr.ei); if(o && o.c < 0.6) return null; } pts.push([x, z]); } } return pts; };
    const tryEnd = (px, pz, hw) => { const dx = sx - px, dz = sz - pz, dl = Math.hypot(dx, dz) || 1; if(dl < hw + 0.2) return null; const ex = px + dx / dl * (hw + 0.05), ez = pz + dz / dl * (hw + 0.05), L = Math.hypot(sx - ex, sz - ez); if(L > reach) return null;
      const out = Math.min(5, L * 0.45), wx = sx + pl.N[0] * out, wz = sz + pl.N[1] * out; for(const line of [[[sx, sz], [ex, ez]], out >= 1 && L - out >= 1.5 ? [[sx, sz], [wx, wz], [ex, ez]] : null]){ if(!line) continue; const pts = clear(line); if(pts) return { pts, L }; } return null; };
    let res = tryEnd(nr.px, nr.pz, nr.hw);
    if(!res && e) for(const dk of [1, -1, 2, -2, 3, -3, 4, -4]){ const i = clamp(nr.i + dk, 1, e.n - 2); if(e.PAD[i]) continue; res = tryEnd(e.X[i], e.Z[i], e.W[i] / 2); if(res) break; }
    if(!res){ for(const len of [5, 2.6, 1.4]){ const ex = sx + pl.N[0] * len, ez = sz + pl.N[1] * len, st = clear([[sx, sz], [ex, ez]]); if(st) return F._dr = { pts: st, w, u, v, L: len, stub: true }; } const ex = sx + pl.N[0] * 1.2, ez = sz + pl.N[1] * 1.2; if(T.land(ex, ez) > 0.2) return F._dr = { pts: [[sx, sz], [ex, ez]], w, u, v, L: 1.2, stub: true }; return null; }          /* no clear way to the street: at least a paved pad in front */
    const pts = res.pts, L = res.L;
    return F._dr = { pts, w, u, v, L };
  }

  /* ============================== 3. what a building IS (kind, floors, height, palette) ============================== */
  /* Chosen from footprint size, how elongated it is, the building density around it (downtown vs. village vs. farmland), the airport zone and the picture's two blues (darker = commercial /
   * civic, lighter = residential). Deterministic from the footprint alone (id = hash of its place): the same footprint is always the same building, wherever the roads go. */
  const WALL_RES = ['#e8dcc4', '#d9c7a3', '#cfa98a', '#e6e0d2', '#c9b79a', '#a9b6a0', '#9fb0c0', '#d6a99a', '#e9d9a8', '#b86f50', '#8c6a4e', '#efe9dc', '#c4b08c', '#bfa7a0'];
  const ROOF_RES = ['#6b4a3a', '#5a4a44', '#7a3b2e', '#4b4f57', '#8a5a36', '#3f3f44', '#a0522d', '#6e6a62', '#59606a'];
  const WALL_COM = ['#c8c4bb', '#d7d3c8', '#b9b4a8', '#e0d8c8', '#a9aeb4', '#c2a98a', '#9aa5ad', '#cfcac0', '#b36a4a', '#d9cdb4', '#9c9a94'];
  const GLASS = ['#5f7f9c', '#4f6f8c', '#6f8fa8', '#7a8fa0', '#46607a', '#8aa0b0', '#586c7c', '#5b7d8a'];
  const WALL_IND = ['#9aa0a4', '#b8b4a8', '#8d9a96', '#c6c2b4', '#7f8a92', '#cfd2d2', '#a8a090'];
  const ROOF_IND = ['#7e848a', '#a2a6a8', '#6f6a62', '#8f949a'];
  const ACC = ['#b5483a', '#2f6f8f', '#c9a24a', '#4f7a52', '#7a4f8a', '#d17a2e', '#3b5b8c'];
  const pick = (a, id, k) => a[(hh(id, k) % a.length)];
  function describe(F){
    if(F._d) return F._d; const id = F.id, A = F.area, S = Math.min(F.w, F.d), L = Math.max(F.w, F.d), el = L / Math.max(S, 1), dn = F.dens, r = k => rnd(id, k), city = sm(0.10, 0.42, dn);
    let kind;
    if(F.zone === 2) kind = (A >= 2600 || el > 4.5) ? (el > 2.2 && A >= 1500 ? 'hangar' : 'terminal') : A >= 140 ? 'industrial' : 'shed';
    else if(A > 25000) kind = 'bigbox';
    else if(A > 6000) kind = dn > 0.28 && r(1) < 0.75 ? 'podium' : 'bigbox';
    else if(A > 1500) kind = dn < 0.15 ? 'industrial' : dn > 0.27 ? 'tower' : (r(2) < 0.45 && dn < 0.22 ? 'bigbox' : 'block');
    else if(A > 420) kind = dn < 0.13 ? (r(3) < 0.5 ? 'farm' : 'industrial') : dn < 0.22 ? (r(4) < 0.3 ? 'shop' : 'apt') : (dn > 0.33 && A > 650 ? 'tower' : (r(5) < 0.5 ? 'block' : 'apt'));
    else if(A > 110) kind = dn < 0.2 ? 'house' : (r(6) < 0.62 ? 'shop' : 'apt');
    else if(A > 38) kind = dn < 0.18 ? 'cabin' : (r(7) < 0.5 ? 'shop' : 'cabin');
    else kind = 'shed';
    const com = F.shade === 1; let fl = 1, fh = FH; const H = F.hM || 0;
    if(H){ if(H > 30 && A > 150) kind = 'tower'; else if(H > 14 && /^(house|cabin|shop|shed)$/.test(kind)) kind = 'apt'; else if(H < 8 && /^(tower|podium|block|apt)$/.test(kind)) kind = A > 1500 ? 'bigbox' : com || A > 400 ? 'shop' : 'house'; }          // the export gives the real height: pick a model that fits it
    switch(kind){
      case 'shed': fl = 1; fh = 2.7 + r(8) * 0.6; break;
      case 'cabin': fl = 1; fh = 2.9; break;
      case 'house': fl = (A > 150 && r(9) < 0.35 + 0.4 * city) || r(10) < 0.12 ? 2 : 1; if(A > 260 && r(11) < 0.5) fl = 2; break;
      case 'farm': fl = 1; fh = 5.6 + r(12) * 1.6; break;
      case 'shop': fl = 1 + (r(13) < 0.5 ? 1 : 0) + (city > 0.45 && r(14) < 0.35 ? 1 : 0); fh = 3.6; break;
      case 'apt': fl = 3 + Math.round(city * 6 * r(15)) + (r(16) > 0.75 ? 1 : 0); if(F.poly) fl = Math.max(fl, 3); break;
      case 'block': fl = 5 + Math.round(city * 9 * (0.25 + 0.75 * r(17))); fh = 3.5; break;
      case 'tower': { fl = Math.round(clamp(9 + city * city * 36 * (0.12 + 0.88 * r(18) * r(18)) + (A > 3000 ? 3 : 0), 9, (S * 5 + 18) / 3.7)); fh = 3.7; break; }
      case 'podium': { fl = Math.round(clamp(6 + city * city * 28 * (0.2 + 0.8 * r(19) * r(19)), 6, 34)); fh = 3.7; break; }
      case 'industrial': fl = 1; fh = 7 + r(20) * 5; break;
      case 'bigbox': fl = 1; fh = 9 + r(21) * 6; if(A > 25000) fh = 14 + r(21) * 8; break;
      case 'hangar': fl = 1; fh = 11 + r(22) * 4; break;
      case 'terminal': fl = 2; fh = 5.2; break;
    }
    if(F.poly && (kind === 'tower' || kind === 'podium' || kind === 'block')) fl = Math.max(4, Math.round(fl * 0.6));          // a free-form footprint is usually a whole merged block: lower than a single tower of the same size
    if(H){ if(/^(shed|cabin|farm|industrial|bigbox|hangar)$/.test(kind)) fh = Math.max(2.4, H); else { fl = Math.max(1, Math.round(H / fh)); fh = Math.max(2.6, (H - (kind === 'house' ? 0.4 : 0.9)) / fl); } }
    const h = kind === 'shed' || kind === 'cabin' || kind === 'farm' || kind === 'industrial' || kind === 'bigbox' || kind === 'hangar' ? fh : fl * fh + (kind === 'house' ? 0.4 : 0.9);
    const glassy = (kind === 'tower' || kind === 'block' || kind === 'podium') && (com || fl > 16 || r(23) < 0.35);
    const pal = { wall: kind === 'industrial' || kind === 'hangar' || kind === 'bigbox' ? pick(WALL_IND, id, 30) : (com || kind === 'block' || kind === 'tower' || kind === 'podium' || kind === 'shop' || kind === 'terminal') ? pick(WALL_COM, id, 31) : pick(WALL_RES, id, 32), roof: kind === 'industrial' || kind === 'hangar' || kind === 'bigbox' ? pick(ROOF_IND, id, 33) : pick(ROOF_RES, id, 34), glass: pick(GLASS, id, 35), acc: pick(ACC, id, 36), trim: '#f1ece0', door: ['#5a3a24', '#2f4f6f', '#7a2f2a', '#2f5a3a', '#d8d2c4'][hh(id, 37) % 5] };
    return F._d = { kind, fl, fh, h, glassy, pal, seed: id, city, el, tall: h >= 25 };
  }

  return { driveway, infill, all, urbanAmt, describe, WALL_RES, ROOF_RES, _internal: { REVN: () => REV, hh, rnd, clamp, sm, nearest, outline, inPoly, segDist, roadIndex, TAU, FH, getR, load, ringPts }, M, T, CH, list, inside, density, place, setRoads, refresh, footprints: () => load(), clearance, nearest, outline, rnd, hh, sm, clamp };
});
