/* REALWORLD · roads — the BETA map's road network (pure; every client and worker builds the same).
 * Source: every road traced from the high-resolution reference map by tools/westnida (westnida-data.js: rp = points in 0.5 m units, rm = [offset, count, width in 0.1 m, highway-colour flag] per road).
 *
 * v2 — a NETWORK, not a pile of independent curves (the "Cities: Skylines" approach):
 *   1. every traced road is ONE centripetal-spline curve resampled every 8 m (as before);
 *   2. SNAP: a road that ends near another road is extended onto it (T-junction) or fused with the other road's end (continuation) — the ends are moved with a smooth ramp, so there are no gaps or kinks;
 *   3. NODES: every junction (T, continuation, at-grade crossing) is a node that owns ONE height: all roads meeting there are pulled to it with a graded ramp (never steeper than ~5.5 %);
 *   4. GRADE SEPARATION: where a much bigger road (or two freeways) cross without a junction, the upper road is lifted to the lower road's FINAL surface + CLEAR (deck + headroom) with a smooth ramp, so an overpass is never too low and never a wall;
 *   5. DYNAMIC WIDTH: every sample has its own width W[i]. Two roads that continue into each other taper to a common width over 20-70 m; a side street flares out (kerb returns) where it meets a bigger road, and its asphalt is drawn as one junction pad (no lines / shoulders across the main road);
 *   6. the terrain is levelled to the road with a wide flat platform (hw + 4.6 m) so the ground mesh can never poke through the ribbon, and blended between neighbouring roads.
 * Lanes follow the width (1+1 … 4+4), concrete median from 23 m. Heights: smoothed ground, bridges over water / valleys, decks over lesser roads.
 *
 * API (unchanged unless noted): init(rawHeight) · corridor(x, z, ground) → { d, h, hw, w, cls, br, e, i, t } | null · EDGES · near(x0, z0, x1, z1) · geoOf(widthMetres)
 * NEW (for houses / sidewalks / driveways — the next stage):
 *   NODES  = [{ id, kind: 'T'|'J'|'X', x, z, h, mem: [{ e, s }] }]  (s = float sample index on that edge)
 *   per edge: W[i] (width), BR[i] (bridge), PAD[i] (junction pad), H[i], X/Z/TX/TZ, nodes: [node ids], geo.walk (sidewalk width of the class)
 *   locate(x, z) → { e, i, t, x, z, h, d, off, side, hw, walk } | null — nearest road incl. signed lateral offset (side = +1 left of travel direction (-TZ, TX), -1 right) and its sidewalk width
 *   frame(e, i, off) → [x, h, z] — the point `off` metres to the left of sample i (use W[i] / 2 + walk for the outer edge of a sidewalk) */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else { (root.RealWorld = root.RealWorld || {}).Roads = factory(); root.RWRoads = root.RealWorld.Roads; } })(typeof self !== 'undefined' ? self : this, function(){
  const G = typeof self !== 'undefined' ? self : globalThis, SPACING = 8, DECK = 5.6, CELL = 48, CLEAR = 7.0, GRADE = 0.055, PLAT = 4.6;
  try{ if(typeof module === 'object' && module.exports && !G.RWRoadFix) require('./roadfix.js'); }catch(e){}          // the manual road fixes (os/realworld/roadfix.js), optional
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /* what a road of drawn width w (metres) is: lanes each way, median, shoulders, class, sidewalk */
  function geoOf(w){
    const sh = w < 9 ? 0.9 : w < 15 ? 1.6 : 2.6, lw = w < 9 ? 3.1 : 3.5, big = w >= 23, med = big ? 4.4 : w >= 11 ? 0.6 : 0, lanes = Math.max(1, Math.min(4, Math.round((w - 2 * sh - med) / (2 * 3.3)))), cls = w < 6 ? 0 : w < 11 ? 1 : w < 16 ? 2 : w < 23 ? 3 : 4;
    return { w, hw: w / 2, lanes, lw: (w - 2 * sh - med) / (2 * lanes), med, sh, barrier: big, cls, path: w < 5.5, walk: [0, 1.8, 2.2, 2.6, 0][cls] };
  }
  let EDGES = null, GRID = null, NODES = null, OVERS = [];
  function dataOf(){ return G.RWWestnida || (() => { try{ return require('./westnida-data.js'); }catch(e){ return null; } })(); }
  const turn = (a, b, c) => { const u = Math.atan2(b[0] - a[0], b[1] - a[1]), v = Math.atan2(c[0] - b[0], c[1] - b[1]); let d = Math.abs(u - v); if(d > Math.PI) d = 2 * Math.PI - d; return d; };
  function spline(P){                                                                                 // centripetal Catmull-Rom (Barry-Goldman) through every traced point, resampled by arc length every SPACING m -> Float64 arrays
    const n = P.length, xs = [], zs = []; if(n < 2) return null;
    const lerp = (a, b, ta, tb, t) => { const d = tb - ta || 1e-6, u = (t - ta) / d; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
    for(let i = 0; i < n - 1; i++){
      const p1 = P[i], p2 = P[i + 1]; let p0 = P[Math.max(0, i - 1)], p3 = P[Math.min(n - 1, i + 2)]; if(i === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]]; if(i === n - 2) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const d = (a, b) => Math.sqrt(Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]))), t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), k = Math.max(1, Math.ceil(L / 3));
      for(let s = 0; s < k; s++){ const t = t1 + (t2 - t1) * s / k, A1 = lerp(p0, p1, t0, t1, t), A2 = lerp(p1, p2, t1, t2, t), A3 = lerp(p2, p3, t2, t3, t), B1 = lerp(A1, A2, t0, t2, t), B2 = lerp(A2, A3, t1, t3, t), c = lerp(B1, B2, t1, t2, t); xs.push(c[0]); zs.push(c[1]); }
    }
    xs.push(P[n - 1][0]); zs.push(P[n - 1][1]);
    const X = [xs[0]], Z = [zs[0]]; let acc = 0;
    for(let i = 1; i < xs.length; i++){ let ax = xs[i - 1], az = zs[i - 1]; const bx = xs[i], bz = zs[i]; let L = Math.hypot(bx - ax, bz - az); while(acc + L >= SPACING){ const t = (SPACING - acc) / L; ax += (bx - ax) * t; az += (bz - az) * t; X.push(ax); Z.push(az); L = Math.hypot(bx - ax, bz - az); acc = 0; } acc += L; }
    if(Math.hypot(xs[xs.length - 1] - X[X.length - 1], zs[zs.length - 1] - Z[Z.length - 1]) > SPACING * 0.3){ X.push(xs[xs.length - 1]); Z.push(zs[zs.length - 1]); }
    return { X, Z };
  }
  function smoothAvg(a, r){ const o = new Float32Array(a.length); for(let i = 0; i < a.length; i++){ let s = 0, c = 0; for(let k = -r; k <= r; k++){ const j = i + k; if(j < 0 || j >= a.length) continue; s += a[j]; c++; } o[i] = s / c; } return o; }
  const hAt = (e, s) => { const i = clamp(Math.floor(s), 0, e.n - 2), t = clamp(s - i, 0, 1); return e.H[i] + (e.H[i + 1] - e.H[i]) * t; };
  const rankOf = e => e.rwy ? 9 : e.w + (e.cream ? 2 : 0);

  /* ---------------- 1. trace -> smooth curves ---------------- */
  function trace(D){
    const out = [], nE = D.rm.length / 4;
    for(let e = 0; e < nE; e++){
      const off = D.rm[e * 4], cnt = D.rm[e * 4 + 1], w = Math.max(3.4, Math.min(48, D.rm[e * 4 + 2] / 10)), cream = D.rm[e * 4 + 3] & 3, walkSides = D.rm[e * 4 + 3] >> 2, pts = [], pw = []; for(let k = 0; k < cnt; k++){ pts.push([D.rp[(off + k) * 2] / 2, D.rp[(off + k) * 2 + 1] / 2]); pw.push(D.rw ? D.rw[off + k] / 4 : w); }
      for(let g = 0; g < 3 && !D.exact && pts.length > 4 && turn(pts[0], pts[1], pts[2]) > 0.8; g++){ pts.shift(); pw.shift(); }                 // trace hooks at a road's ends (skeleton junction artefacts)
      for(let g = 0; g < 3 && !D.exact && pts.length > 4 && turn(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]) > 0.8; g++){ pts.pop(); pw.pop(); }
      for(let g = 0, k = 1; g < 40 && !D.exact && k < pts.length - 1; ){ if(turn(pts[k - 1], pts[k], pts[k + 1]) > 1.45){ pts.splice(k, 1); pw.splice(k, 1); k = Math.max(1, k - 1); g++; } else k++; }          // spikes and hairpins in the trace are junction artefacts, not roads
      if(pts.length < 2) continue; const sp = spline(pts); if(!sp) continue;
      if(D.exact){ const a = pts[0], b = pts[pts.length - 1]; if(sp.X.length < 3){ sp.X = [a[0], (a[0] + b[0]) / 2, b[0]]; sp.Z = [a[1], (a[1] + b[1]) / 2, b[1]]; } sp.X[sp.X.length - 1] = b[0]; sp.Z[sp.Z.length - 1] = b[1]; }          // ends stay exactly on the shared junction point
      if(sp.X.length < 3) continue;
      const X = Float64Array.from(sp.X), Z = Float64Array.from(sp.Z), n = X.length;
      let Wm = null; if(D.rw && cream !== 2){                                                                                        // measured width per point -> per resampled sample (by arc-length fraction)
        const cl = [0]; for(let k = 1; k < pts.length; k++) cl.push(cl[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); const rl = [0]; for(let k = 1; k < n; k++) rl.push(rl[k - 1] + Math.hypot(X[k] - X[k - 1], Z[k] - Z[k - 1])); Wm = new Float32Array(n);
        for(let k = 0, j = 0; k < n; k++){ const tt = rl[n - 1] > 0 ? rl[k] / rl[n - 1] * cl[cl.length - 1] : 0; while(j < cl.length - 2 && cl[j + 1] < tt) j++; const f = cl[j + 1] > cl[j] ? clamp((tt - cl[j]) / (cl[j + 1] - cl[j]), 0, 1) : 0; Wm[k] = clamp(pw[j] + (pw[j + 1] - pw[j]) * f, 3.4, 48); } } if(cream !== 2) for(let pass = 0; pass < 3; pass++){ const ox = Float64Array.from(X), oz = Float64Array.from(Z); for(let i = 1; i < n - 1; i++){ X[i] = 0.25 * ox[i - 1] + 0.5 * ox[i] + 0.25 * ox[i + 1]; Z[i] = 0.25 * oz[i - 1] + 0.5 * oz[i] + 0.25 * oz[i + 1]; } }       // rounds off the angular corners of the trace
      out.push({ id: out.length, w, cream, walkSides, rwy: cream === 2, Wm, X, Z, n, snapTo: [new Set(), new Set()], nodes: [] });
    }
    return D.exact ? out : dedupe(splitByClass(out));
  }



  /* A long road whose measured width wanders through several classes (a track that widens into a street, a street that becomes a collector) used to get ONE class from its median. It is now cut where the width settles into another class
     (bands 5.5 / 10.5 / 15.5 / 22.5 m, 8 % hysteresis, runs under 5 samples are absorbed), so every stretch has the right lanes, markings and surface; the pieces share their end sample and are re-joined by the snap stage. */
  function splitByClass(list){
    const BND = [5.5, 10.5, 15.5, 22.5], out = [], band = (w, cur) => { let c = cur; if(c < 0){ c = 0; while(c < 4 && w >= BND[c]) c++; return c; } while(c < 4 && w > BND[c] * 1.08) c++; while(c > 0 && w < BND[c - 1] * 0.92) c--; return c; };
    for(const b of list){
      if(!b.Wm || b.rwy || b.n < 12){ out.push(b); continue; }
      const n = b.n, sw = new Float32Array(n); for(let i = 0; i < n; i++){ const t = []; for(let k = -3; k <= 3; k++) t.push(b.Wm[Math.min(n - 1, Math.max(0, i + k))]); t.sort((p, q) => p - q); sw[i] = t[3]; }
      const cls = new Int8Array(n); let cur = -1; for(let i = 0; i < n; i++){ cur = band(sw[i], cur); cls[i] = cur; }
      let runs = []; for(let i = 0; i < n; i++){ if(runs.length && runs[runs.length - 1].c === cls[i]) runs[runs.length - 1].b = i; else runs.push({ a: i, b: i, c: cls[i] }); }
      for(let again = true; again && runs.length > 1;){ again = false; for(let r = 0; r < runs.length; r++){ if(runs[r].b - runs[r].a + 1 < 5){ const t = r > 0 ? r - 1 : r + 1; if(t < r){ runs[t].b = runs[r].b; } else { runs[t].a = runs[r].a; } runs.splice(r, 1); again = true; break; } } }
      let merged = []; for(const r of runs){ if(merged.length && merged[merged.length - 1].c === r.c) merged[merged.length - 1].b = r.b; else merged.push(r); } runs = merged;
      if(runs.length === 1){ out.push(b); continue; }
      for(let r = 0; r < runs.length; r++){ const a = runs[r].a, e = Math.min(n - 1, r < runs.length - 1 ? runs[r].b + 1 : runs[r].b), len = e - a + 1; if(len < 2) continue; const Wm = b.Wm.slice(a, e + 1), srt = Array.from(Wm).sort((p, q) => p - q), w = srt[srt.length >> 1];
        out.push({ id: 0, w: clamp(w, 3.4, 48), cream: b.cream, rwy: false, Wm, X: b.X.slice(a, e + 1), Z: b.Z.slice(a, e + 1), n: len, snapTo: [new Set(), new Set()], nodes: [] }); } }
    out.forEach((b, k) => { b.id = k; }); return out;
  }

  /* The trace contains the same road several times (a carriageway traced twice, a street running along a bigger road). Where a road lies ON a bigger / longer one and runs the same way, that stretch is deleted; what remains is kept as separate pieces
     (short slivers are dropped) and the snap stage joins the pieces back to the road they used to share. */
  function dedupe(B){
    const SC = 16, grid = new Map(), K = (a, b) => a * 100003 + b, tan = (b, i) => { const a = Math.max(0, i - 1), c = Math.min(b.n - 1, i + 1), dx = b.X[c] - b.X[a], dz = b.Z[c] - b.Z[a], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    for(const b of B){ if(b.rwy) continue; for(let i = 0; i < b.n; i++){ const k = K(Math.floor(b.X[i] / SC), Math.floor(b.Z[i] / SC)); let l = grid.get(k); if(!l){ l = []; grid.set(k, l); } l.push(b.id, i); } }
    const beats = (O, A) => O.w > A.w + 0.5 || (Math.abs(O.w - A.w) <= 0.5 && (O.n > A.n || (O.n === A.n && O.id < A.id))), out = [];
    for(const A of B){
      if(A.rwy){ out.push(A); continue; } const sh = new Uint8Array(A.n);
      for(let i = 0; i < A.n; i++){ const cx = Math.floor(A.X[i] / SC), cz = Math.floor(A.Z[i] / SC), ta = tan(A, i); let hit = false;
        for(let a = cx - 2; a <= cx + 2 && !hit; a++) for(let b = cz - 2; b <= cz + 2 && !hit; b++){ const l = grid.get(K(a, b)); if(!l) continue; for(let q = 0; q < l.length; q += 2){ const O = B[l[q]]; if(O === A || !beats(O, A)) continue; const j = l[q + 1];
          if(Math.hypot(O.X[j] - A.X[i], O.Z[j] - A.Z[i]) > (A.w + O.w) * 0.5 * 0.7 + 1.5) continue; const to = tan(O, j); if(Math.abs(to[0] * ta[0] + to[1] * ta[1]) < 0.8) continue; hit = true; break; } }
        sh[i] = hit ? 1 : 0; }
      let i = 0; while(i < A.n){ if(sh[i]){ i++; continue; } let j = i; while(j < A.n && !sh[j]) j++; const len = j - i, whole = len === A.n; if(len >= 4 || (whole && len >= 3)){ if(whole) out.push(A); else out.push({ id: 0, w: A.w, cream: A.cream, rwy: false, X: A.X.slice(i, j), Z: A.Z.slice(i, j), Wm: A.Wm ? A.Wm.slice(i, j) : null, n: len, snapTo: [new Set(), new Set()], nodes: [] }); } i = j; }
    }
    out.forEach((b, k) => { b.id = k; }); return out;
  }

  /* ---------------- MANUAL ROAD FIXES (roadfix.js) ----------------
   * Position-based edits, applied while the roads are built, so they survive any change of the underlying data. See os/realworld/roadfix.js for the list and the vocabulary:
   *   remove { at, r }            delete the traced roads that lie entirely within r m of `at` (debris stubs)
   *   smooth { at, r, iter }      ease the bends of the road samples within r of `at` (tight hairpins)
   *   width  { at, r, w }         set the measured width of the samples within r of `at`
   *   link   { a, b }             extend the road END nearest a onto the road nearest b (see snap)
   *   class  { at, r, cls }       after the build: set the class (0-4) of every road whose middle is within r of `at` */
  const FIX = () => (G.RWRoadFix && G.RWRoadFix.ops) || [];
  function applyTraceFix(B){
    let out = B; const within = (b, at, r) => { for(let i = 0; i < b.n; i++) if(Math.hypot(b.X[i] - at[0], b.Z[i] - at[1]) > r) return false; return true; };
    for(const op of FIX()){
      if(op.op === 'remove') out = out.filter(b => b.rwy || !within(b, op.at, op.r));
      else if(op.op === 'width'){ for(const b of out){ if(!b.Wm) continue; for(let i = 0; i < b.n; i++) if(Math.hypot(b.X[i] - op.at[0], b.Z[i] - op.at[1]) < op.r) b.Wm[i] = op.w; } }
      else if(op.op === 'smooth'){ for(const b of out){ if(b.rwy || b.n < 5) continue; const idx = []; for(let i = 1; i < b.n - 1; i++) if(Math.hypot(b.X[i] - op.at[0], b.Z[i] - op.at[1]) < op.r) idx.push(i); if(!idx.length) continue;
          for(let it = 0; it < (op.iter || 20); it++){ const nx = idx.map(i => 0.5 * b.X[i] + 0.25 * (b.X[i - 1] + b.X[i + 1])), nz = idx.map(i => 0.5 * b.Z[i] + 0.25 * (b.Z[i - 1] + b.Z[i + 1])); idx.forEach((i, k) => { b.X[i] = nx[k]; b.Z[i] = nz[k]; }); } } }
    }
    out.forEach((b, k) => { b.id = k; }); return out;
  }
  /* ---------------- 2. snap: close the gaps, fuse continuations, make T-junctions ---------------- */
  function snap(B){
    const nodes = [], SC = 32, grid = new Map(), K = (a, b) => a * 100003 + b;
    for(const b of B){ if(b.rwy) continue; for(let i = 0; i < b.n; i++){ const k = K(Math.floor(b.X[i] / SC), Math.floor(b.Z[i] / SC)); let l = grid.get(k); if(!l){ l = []; grid.set(k, l); } l.push(b.id, i); } }
    const endP = (b, end) => end ? [b.X[b.n - 1], b.Z[b.n - 1]] : [b.X[0], b.Z[0]];
    const outDir = (b, end) => { const i = end ? b.n - 1 : 0, j = end ? Math.max(0, b.n - 3) : Math.min(b.n - 1, 2), dx = b.X[i] - b.X[j], dz = b.Z[i] - b.Z[j], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const links = [], uf = new Map(); const find = a => { while(uf.get(a) !== a){ uf.set(a, uf.get(uf.get(a))); a = uf.get(a); } return a; }, uni = (a, c) => { if(!uf.has(a)) uf.set(a, a); if(!uf.has(c)) uf.set(c, c); uf.set(find(a), find(c)); };
    for(const A of B){ if(A.rwy || A.n < 3) continue;
      for(let end = 0; end < 2; end++){
        const [px, pz] = endP(A, end), od = outDir(A, end); let best = null; const cx = Math.floor(px / SC), cz = Math.floor(pz / SC);
        for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++){ const l = grid.get(K(a, b)); if(!l) continue;
          for(let q = 0; q < l.length; q += 2){ const O = B[l[q]], i = l[q + 1]; if(O === A || i >= O.n - 1) continue; const ax = O.X[i], az = O.Z[i], dx = O.X[i + 1] - ax, dz = O.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / L2; t = clamp(t, 0, 1);
            const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(px - qx, pz - qz), R = Math.min(52, 20 + O.w / 2); if(d > R || (best && d >= best.d)) continue;
            if(d > 8){ const hx = (qx - px) / d, hz = (qz - pz) / d, need = d - O.w / 2 > 9 ? 0.35 : d - O.w / 2 > 3 ? 0.0 : -1; if(hx * od[0] + hz * od[1] < need) continue; }                                   // a road only reaches for something it is heading to
            best = { O, s: i + t, d, qx, qz }; } }
        if(!best) continue;
        const O = best.O, endO = best.s <= 1.3 ? 0 : best.s >= O.n - 2.3 ? 1 : -1;
        if(endO >= 0){ const [ox, oz] = endP(O, endO); links.push({ A, end, O, endO, x: ox, z: oz }); uni(A.id * 2 + end, O.id * 2 + endO); }
        else links.push({ A, end, O, s: best.s, x: best.qx, z: best.qz });
      } }
    /* join road A's end to road O at (qx, qz): a short gap moves the end, a longer one adds straight samples first */
    const joinEnd = (A, end, O, sIdx, qx, qz, d) => { if(d > 22){ const k = Math.ceil(d / SPACING), [px, pz] = endP(A, end), nn = A.n + k, X = new Float64Array(nn), Z = new Float64Array(nn), Wm = A.Wm ? new Float32Array(nn) : null, off = end ? 0 : k;
        for(let j = 0; j < A.n; j++){ X[j + off] = A.X[j]; Z[j + off] = A.Z[j]; if(Wm) Wm[j + off] = A.Wm[j]; } for(let j = 1; j <= k; j++){ const f = j / k, idx = end ? A.n - 1 + j : k - j; X[idx] = px + (qx - px) * f; Z[idx] = pz + (qz - pz) * f; if(Wm) Wm[idx] = A.Wm[end ? A.n - 1 : 0]; }
        if(!end) links.forEach(l => { if(l.O === A && l.s !== undefined) l.s += k; }); A.X = X; A.Z = Z; A.n = nn; if(Wm) A.Wm = Wm; } links.push({ A, end, O, s: sIdx, x: qx, z: qz }); };
    /* ISLANDS: a group of roads that reaches nothing else, yet lies within 110 m of the main network, gets ONE link (a straight extension of its nearest end onto the nearest main road) */
    { const cu = new Map(), cf = a => { while(cu.get(a) !== a){ cu.set(a, cu.get(cu.get(a))); a = cu.get(a); } return a; }; B.forEach(b => cu.set(b.id, b.id)); links.forEach(l => { cu.set(cf(l.A.id), cf(l.O.id)); });
      const tot = new Map(); B.forEach(b => { if(!b.rwy) tot.set(cf(b.id), (tot.get(cf(b.id)) || 0) + b.n); }); let main = -1, mx = 0; tot.forEach((v, r) => { if(v > mx){ mx = v; main = r; } });
      const linked = new Set(links.map(l => l.A.id * 2 + l.end)), bestFor = new Map();
      for(const A of B){ if(A.rwy || A.n < 4 || cf(A.id) === main) continue; const root = cf(A.id);
        for(let end = 0; end < 2; end++){ if(linked.has(A.id * 2 + end)) continue; const [px, pz] = endP(A, end), od = outDir(A, end), cx = Math.floor(px / SC), cz = Math.floor(pz / SC);
          for(let a = cx - 4; a <= cx + 4; a++) for(let b = cz - 4; b <= cz + 4; b++){ const l = grid.get(K(a, b)); if(!l) continue;
            for(let q = 0; q < l.length; q += 2){ const O = B[l[q]], i = l[q + 1]; if(O.rwy || i >= O.n - 1 || cf(O.id) !== main) continue; const ax = O.X[i], az = O.Z[i], dx = O.X[i + 1] - ax, dz = O.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1; let t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1);
              const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(px - qx, pz - qz); if(d > 110) continue; const hx = (qx - px) / (d || 1), hz = (qz - pz) / (d || 1); if(d > 10 && hx * od[0] + hz * od[1] < 0.0) continue;
              const cur = bestFor.get(root); if(!cur || d < cur.d) bestFor.set(root, { A, end, O, s: i + t, d, qx, qz }); } } } }
      bestFor.forEach(c => { joinEnd(c.A, c.end, c.O, c.s, c.qx, c.qz, c.d); });
      /* MANUAL LINKS (roadfix.js): { op: 'link', a: [x, z] = near the road END to extend, b: [x, z] = near where it should join } — the end nearest `a` (within 40 m) is extended straight onto the road nearest `b` (within 45 m; without `b`, the nearest road to the end within 120 m) */
      for(const op of FIX().filter(o => o.op === 'link')){ let bA = null; for(const A of B){ if(A.rwy || A.n < 3) continue; for(let end = 0; end < 2; end++){ const [px, pz] = endP(A, end), d = Math.hypot(px - op.a[0], pz - op.a[1]); if(d < (op.ra || 40) && (!bA || d < bA.d)) bA = { A, end, d, px, pz }; } } if(!bA) continue;
        const tx = op.b ? op.b[0] : bA.px, tz = op.b ? op.b[1] : bA.pz, R2 = op.b ? (op.rb || 45) : 120; let best = null; const cx = Math.floor(tx / SC), cz = Math.floor(tz / SC), rc = Math.ceil(R2 / SC) + 1;
        for(let a2 = cx - rc; a2 <= cx + rc; a2++) for(let b2 = cz - rc; b2 <= cz + rc; b2++){ const l = grid.get(K(a2, b2)); if(!l) continue; for(let q = 0; q < l.length; q += 2){ const O = B[l[q]], i = l[q + 1]; if(O === bA.A || O.rwy || i >= O.n - 1) continue; const ax = O.X[i], az = O.Z[i], dx = O.X[i + 1] - ax, dz = O.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1, t = clamp(((tx - ax) * dx + (tz - az) * dz) / L2, 0, 1), qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(tx - qx, tz - qz); if(d < R2 && (!best || d < best.d)) best = { O, s: i + t, qx, qz, d }; } }
        if(best) joinEnd(bA.A, bA.end, best.O, best.s, best.qx, best.qz, Math.hypot(bA.px - best.qx, bA.pz - best.qz)); }
    }
    const moveEnd = (b, end, tx, tz) => { const p = endP(b, end), dx = tx - p[0], dz = tz - p[1], dist = Math.hypot(dx, dz); if(dist < 0.05) return; const L = clamp(dist * 6, 20, 70);
      for(let k = 0; k < b.n; k++){ const idx = end ? b.n - 1 - k : k, f = 1 - sm(0, L, k * SPACING); if(f <= 0) break; b.X[idx] += dx * f; b.Z[idx] += dz * f; } };
    const tfix = new Map(); links.forEach(l => { if(l.endO === undefined) tfix.set(find2(l.A.id * 2 + l.end), l); });                      // clusters that contain a T-snapped end take that end's target
    function find2(a){ return uf.has(a) ? find(a) : a; }
    const cl = new Map(); links.forEach(l => { if(l.endO === undefined) return; const r = find(l.A.id * 2 + l.end); let c = cl.get(r); if(!c){ c = { m: new Map(), x: 0, z: 0 }; cl.set(r, c); } c.m.set(l.A.id * 2 + l.end, l); const o = l.O.id * 2 + l.endO; if(!c.m.has(o)) c.m.set(o, null); });
    cl.forEach(c => { let sx = 0, sz = 0, n = 0; c.m.forEach((_, key) => { const b = B[key >> 1], p = endP(b, key & 1); sx += p[0]; sz += p[1]; n++; }); c.x = sx / n; c.z = sz / n; });
    const done = new Set();
    for(const l of links){
      if(l.endO !== undefined){ const c = cl.get(find(l.A.id * 2 + l.end)); if(!c) continue; const key = find(l.A.id * 2 + l.end); if(done.has(key)) continue; done.add(key);
        const mem = []; c.m.forEach((_, k) => { const b = B[k >> 1], end = k & 1; moveEnd(b, end, c.x, c.z); mem.push({ e: b.id, s: end ? b.n - 1 : 0 }); });
        c.m.forEach((_, k) => { const b = B[k >> 1], end = k & 1; c.m.forEach((__, k2) => { if((k2 >> 1) !== b.id) b.snapTo[end].add(k2 >> 1); }); });
        const nd = { id: nodes.length, kind: 'J', x: c.x, z: c.z, mem }; nodes.push(nd); mem.forEach(m => B[m.e].nodes.push(nd.id));
      } else { if(cl.has(find2(l.A.id * 2 + l.end))) continue;                                                                          // an end that was fused with another end is not also a T
        moveEnd(l.A, l.end, l.x, l.z); l.A.snapTo[l.end].add(l.O.id); const nd = { id: nodes.length, kind: 'T', x: l.x, z: l.z, mem: [{ e: l.A.id, s: l.end ? l.A.n - 1 : 0 }, { e: l.O.id, s: l.s }], branch: l.A.id, through: l.O.id }; nodes.push(nd); l.A.nodes.push(nd.id); l.O.nodes.push(nd.id); }
    }
    return nodes;
  }

  /* EXACT data (import_roads.py): roads that meet share the very same end point, so junctions are exactly those — nothing is stretched, guessed or deleted */
  function joinExact(B){
    const at = new Map(), nodes = [];
    for(const b of B) for(let end = 0; end < 2; end++){ const i = end ? b.n - 1 : 0, k = Math.round(b.X[i] * 4) + ',' + Math.round(b.Z[i] * 4); let l = at.get(k); if(!l){ l = []; at.set(k, l); } l.push([b, end]); }
    at.forEach(l => { if(l.length < 2) return; const [b0, e0] = l[0], i0 = e0 ? b0.n - 1 : 0, nd = { id: nodes.length, kind: 'J', x: b0.X[i0], z: b0.Z[i0], mem: l.map(([b, end]) => ({ e: b.id, s: end ? b.n - 1 : 0 })) }; nodes.push(nd);
      l.forEach(([b, end]) => { b.nodes.push(nd.id); l.forEach(([o]) => { if(o !== b) b.snapTo[end].add(o.id); }); }); });
    return nodes;
  }

  /* ---------------- init ---------------- */

  /* THE SHARED ROAD SURFACE. Road height is a function of POSITION, not something stored per road: a smoothed copy of the ground on a 12 m lattice (two 1-2-1 blurs of the real land height, values memoised).
   * Every road that passes the same spot therefore has exactly the same height there — junctions, forks, doubled lanes and crossings can never end up at different levels, and no solver is needed.
   * Only two things lift a road off this surface: a bridge deck over water, and the deck of an overpass (a smooth ramp-plateau-ramp over the road beneath). */
  const LAT = 12; let RAWF = null, L1 = null, L2 = null;
  const latKey = (i, j) => (i + 100000) * 200003 + (j + 100000);
  const rawL = (i, j) => { const k = latKey(i, j); let v = L0.get(k); if(v === undefined){ v = Math.max(RAWF(i * LAT, j * LAT), 0.9); L0.set(k, v); } return v; };
  let L0 = new Map();
  const blur = (get, i, j) => (get(i - 1, j - 1) + 2 * get(i, j - 1) + get(i + 1, j - 1) + 2 * get(i - 1, j) + 4 * get(i, j) + 2 * get(i + 1, j) + get(i - 1, j + 1) + 2 * get(i, j + 1) + get(i + 1, j + 1)) / 16;
  const s1 = (i, j) => { const k = latKey(i, j); let v = L1.get(k); if(v === undefined){ v = blur(rawL, i, j); L1.set(k, v); } return v; };
  const s2 = (i, j) => { const k = latKey(i, j); let v = L2.get(k); if(v === undefined){ v = blur(s1, i, j); L2.set(k, v); } return v; };
  let L3 = null, L4 = null, LF = null;
  const s3 = (i, j) => { const k = latKey(i, j); let v = L3.get(k); if(v === undefined){ v = blur(s2, i, j); L3.set(k, v); } return v; };
  const s4 = (i, j) => { const k = latKey(i, j); let v = L4.get(k); if(v === undefined){ v = blur(s3, i, j); L4.set(k, v); } return v; };
  /* on steep ground the surface is smoothed much more (a road cuts across a slope instead of climbing every bump) — still a pure function of position */
  const fin = (i, j) => { const k = latKey(i, j); let v = LF.get(k); if(v === undefined){ const g = Math.hypot(s2(i + 1, j) - s2(i - 1, j), s2(i, j + 1) - s2(i, j - 1)) / (2 * LAT), a = sm(0.07, 0.2, g); v = s2(i, j) * (1 - a) + s4(i, j) * a; LF.set(k, v); } return v; };
  /* the lattice cells under the road network are then made GRADE-LIMITED as a 2D field (neighbouring cells may differ by at most 9 % of the cell size, corrections shared symmetrically), so the surface itself can never be steeper than ~12 % in any direction — and it is still one surface for every road */
  let SOLV = null;
  function buildField(B){
    const idx = new Map(), ci = [], cj = [], add = (i, j) => { const k = latKey(i, j); if(!idx.has(k)){ idx.set(k, ci.length); ci.push(i); cj.push(j); } };
    for(const b of B) for(let q = 0; q < b.n; q++){ const i = Math.floor(b.X[q] / LAT), j = Math.floor(b.Z[q] / LAT); add(i, j); add(i + 1, j); add(i, j + 1); add(i + 1, j + 1); }
    const N = ci.length, val = new Float32Array(N), RT = new Int32Array(N).fill(-1), UP = new Int32Array(N).fill(-1);
    for(let k = 0; k < N; k++){ val[k] = fin(ci[k], cj[k]); const r = idx.get(latKey(ci[k] + 1, cj[k])), u = idx.get(latKey(ci[k], cj[k] + 1)); if(r !== undefined) RT[k] = r; if(u !== undefined) UP[k] = u; }
    const ini = Float32Array.from(val), gnd = new Float32Array(N), lim = 0.075 * LAT; for(let k = 0; k < N; k++) gnd[k] = rawL(ci[k], cj[k]);                       // grade-limited, but never more than DEV metres away from the real ground (on a steep mountain the road then follows the slope instead of floating hundreds of metres off it)
    const clampAll = () => { for(let k = 0; k < N; k++){ const lo = gnd[k] - 4, hi = gnd[k] + 10; if(val[k] < lo) val[k] = lo; else if(val[k] > hi) val[k] = hi; } };          // at most 4 m of cut into a ridge and 10 m of fill / viaduct over a ravine, measured against the REAL ground
    const gradePass = rev => { for(let q = 0; q < N; q++){ const k = rev ? N - 1 - q : q; for(let t = 0; t < 2; t++){ const o = t ? UP[k] : RT[k]; if(o < 0) continue; const d = val[o] - val[k]; if(d > lim || d < -lim){ const ex = (Math.abs(d) - lim) / 2 * Math.sign(d); val[o] -= ex; val[k] += ex; } } } };
    for(let it = 0; it < 120; it++){ clampAll(); gradePass(it & 1); }                             // the grade limit has the LAST word: where the ground is a cliff the road becomes a viaduct / cut instead of a wall
    SOLV = { idx, val };
  }
  const solved = (i, j) => { const k = SOLV.idx.get(latKey(i, j)); return k === undefined ? fin(i, j) : SOLV.val[k]; };
  function shared(x, z){ const fx = x / LAT, fz = z / LAT, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j; return (solved(i, j) * (1 - u) + solved(i + 1, j) * u) * (1 - v) + (solved(i, j + 1) * (1 - u) + solved(i + 1, j + 1) * u) * v; }
  function init(rawH){
    RAWF = rawH; L0 = new Map(); L1 = new Map(); L2 = new Map(); L3 = new Map(); L4 = new Map(); LF = new Map();
    if(EDGES) return EDGES; const D = dataOf(); EDGES = []; GRID = new Map(); NODES = []; if(!D || !D.rm) return EDGES;
    const T0 = trace(D), B = D.exact ? T0 : applyTraceFix(T0); NODES = D.exact ? joinExact(B) : snap(B); buildField(B);
    for(const b of B){
      const n = b.n, w = b.w, X = Float32Array.from(b.X), Z = Float32Array.from(b.Z), raw = new Float32Array(n), h0 = new Float32Array(n), wet = new Uint8Array(n);
      for(let i = 0; i < n; i++){ raw[i] = rawH(X[i], Z[i]); wet[i] = raw[i] < 0.9 ? 1 : 0; h0[i] = wet[i] ? DECK : raw[i]; }
      const dk = Uint8Array.from(wet); for(let r = 0; r < 2; r++) for(let i = 1; i < n - 1; i++) if(dk[i] && !(dk[i - 1] && dk[i + 1])) dk[i] = 0;                 // runs of fewer than 3 wet samples are creek banks, not bridges (the 2 passes drop 1- and 2-sample runs)                  // a single wet sample is a creek bank, not a bridge
      const H = new Float32Array(n), dw = new Float32Array(n).fill(99), dd = new Float32Array(n).fill(DECK);
      /* a bridge deck is as high as its span needs (a 24 m creek crossing ~3 m, a 100 m+ river or bay the full DECK), and the approach climbs it at no more than ~6 % */
      for(let i = 0; i < n; ){ if(!dk[i]){ i++; continue; } let j = i; while(j + 1 < n && dk[j + 1]) j++; const span = (j - i + 1) * SPACING, D = clamp(2.6 + span * 0.03, 3.0, DECK); for(let k = i; k <= j; k++){ dw[k] = 0; dd[k] = D; } i = j + 1; }
      for(let i = 1; i < n; i++) if(dw[i - 1] + 1 < dw[i]){ dw[i] = dw[i - 1] + 1; dd[i] = dd[i - 1]; } for(let i = n - 2; i >= 0; i--) if(dw[i + 1] + 1 < dw[i]){ dw[i] = dw[i + 1] + 1; dd[i] = dd[i + 1]; }
      for(let i = 0; i < n; i++){ const sg = shared(X[i], Z[i]), D = dd[i], rs = Math.max(5, Math.ceil(Math.max(0, D - sg) / 0.06 / SPACING)); H[i] = dk[i] ? D : dw[i] < rs ? sg + (D - sg) * (1 - sm(0, rs, dw[i])) : sg; }          // dry land: THE shared road surface; water: a deck with graded approaches
      if(b.rwy){ let s0 = 0; for(let i = 0; i < n; i++) s0 += raw[i]; const lv = Math.max(2.6, s0 / n); for(let i = 0; i < n; i++) H[i] = lv; }           // a runway is perfectly level and never a bridge
      const g = b.rwy ? { w, hw: w / 2, lanes: 0, lw: 0, med: 0, sh: 0, barrier: false, cls: 5, path: false, rwy: true, walk: 0 } : geoOf(w);
      const edge = Object.assign({ id: b.id, n, X, Z, H, TX: new Float32Array(n), TZ: new Float32Array(n), BR: new Uint8Array(n), PAD: new Uint8Array(n), W: b.Wm ? Float32Array.from(b.Wm) : new Float32Array(n).fill(w), cream: b.cream, walkSides: b.walkSides, measured: !!b.Wm, raw, wet, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, nodes: b.nodes, snapTo: b.snapTo, geo: g }, g);
      EDGES.push(edge); tangents(edge);
    }
    NODES.forEach(nd => nd.mem.forEach(m => { const e = EDGES[m.e]; if(m.s === 0 || m.s === e.n - 1) m.s = clamp(m.s, 0, e.n - 1); }));
    /* ---- road QUALITY pass (after the nodes exist) ----
     * 1. manual class fixes (roadfix.js `class`)   2. a short street / connector (<= 112 m) that meets a freeway is a RAMP (class 3)   3. where a road continues into a road of another width the width eases across 5 samples
     * (a step of 5 m at the node looked like a block pasted on the end) */
    for(const op of FIX()){ if(op.op !== 'class') continue; for(const e of EDGES){ const i = e.n >> 1; if(Math.hypot(e.X[i] - op.at[0], e.Z[i] - op.at[1]) < op.r){ e.cls = op.cls; if(e.geo) e.geo.cls = op.cls; } } }
    NODES.forEach(nd => { if(nd.mem.length < 2) return; let fw = false; for(const m of nd.mem) if(EDGES[m.e] && EDGES[m.e].cls >= 4) fw = true; if(!fw) return; for(const m of nd.mem){ const e = EDGES[m.e]; if(e && !e.rwy && e.cls >= 1 && e.cls <= 2 && e.n <= 14){ e.cls = 3; if(e.geo) e.geo.cls = 3; e.ramp = true; } } });
    NODES.forEach(nd => { if(nd.mem.length !== 2) return; const [ma, mb] = nd.mem, ea = EDGES[ma.e], eb = EDGES[mb.e]; if(!ea || !eb || ea === eb || ea.rwy || eb.rwy) return; const ia = ma.s <= 0.6 ? 0 : ma.s >= ea.n - 1.6 ? ea.n - 1 : -1, ib = mb.s <= 0.6 ? 0 : mb.s >= eb.n - 1.6 ? eb.n - 1 : -1; if(ia < 0 || ib < 0) return;
      const wa = ea.W[ia], wb = eb.W[ib]; if(Math.abs(wa - wb) < 1.5) return; const mid = (wa + wb) / 2, K = 5; for(let k = 0; k < K; k++){ const f = sm(0, K, k), ja = ia === 0 ? k : ea.n - 1 - k, jb = ib === 0 ? k : eb.n - 1 - k; if(ja >= 0 && ja < ea.n) ea.W[ja] = mid + (ea.W[ja] - mid) * f; if(jb >= 0 && jb < eb.n) eb.W[jb] = mid + (eb.W[jb] - mid) * f; } });
    for(const e of EDGES){ if(e.rwy) continue; for(let it = 0; it < 240; it++){ let ch = 0; for(let q = 1; q < e.n; q++){ const b = it & 1 ? e.n - q : q, a = b - 1, lim = 0.18 * (Math.hypot(e.X[b] - e.X[a], e.Z[b] - e.Z[a]) || SPACING), d = e.H[b] - e.H[a]; if(Math.abs(d) > lim){ const ex = (Math.abs(d) - lim) / 2 * Math.sign(d); e.H[b] -= ex; e.H[a] += ex; ch = 1; } } if(!ch) break; } }          // (before the overpass lifts, which keep the last word) a road face on a sea cliff becomes a steep ramp, never a wall — was: a road face on a sea cliff becomes a steep ramp (<= 45 %), never a wall
    const cross = findCrossings(); OVERS = cross.sep.map(c => ({ u: c.U.id, l: c.L.id, su: c.sU, sl: c.sL, x: c.x, z: c.z }));
    for(let pass = 0; pass < 3; pass++) for(const c of cross.sep){ const d = hAt(c.L, c.sL) + CLEAR - hAt(c.U, c.sU); if(d <= 0.15) continue; const plateau = c.hwL + 10 + c.U.w / 2, rl = clamp(d * 1.5 / 0.06, 40, 260), a = Math.max(0, Math.floor(c.sU - (plateau + rl) / SPACING) - 1), b = Math.min(c.U.n - 1, Math.ceil(c.sU + (plateau + rl) / SPACING) + 1);
      for(let i = a; i <= b; i++){ const f = 1 - sm(plateau, plateau + rl, Math.abs(i - c.sU) * SPACING); if(f > 0) c.U.H[i] += d * f; } }          // guarantee: every deck ends up CLEAR above the road beneath it
    for(const e of EDGES){ if(e.rwy) continue; const n = e.n; for(let i = 0; i < n; i++){ let R = 1e9; const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); if(b - a >= 2){ const ax = e.X[a], az = e.Z[a], bx = e.X[i], bz = e.Z[i], cx = e.X[b], cz = e.Z[b], ab = Math.hypot(bx - ax, bz - az), bc = Math.hypot(cx - bx, cz - bz), ca = Math.hypot(ax - cx, az - cz), ar = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2; if(ar > 1e-3) R = ab * bc * ca / (4 * ar); } const cap = Math.max(3.4, R * 1.7); if(e.W[i] > cap) e.W[i] = cap; }
      const len = n * SPACING; if(len < e.w * 4){ const cap = Math.max(3.4, len / 4); for(let i = 0; i < n; i++) e.W[i] = Math.min(e.W[i], cap); }
      for(let pass = 0; pass < 2; pass++){ const o = Float32Array.from(e.W); for(let i = 1; i < n - 1; i++) e.W[i] = Math.min(o[i], 0.25 * o[i - 1] + 0.5 * o[i] + 0.25 * o[i + 1] + 0.01); } }          // a fat road cannot fold over its own bend (the pie-shaped discs)
    for(const e of EDGES){ if(e.rwy || !e.measured) continue; const n = e.n, o = Float32Array.from(e.W); for(let i = 1; i < n - 1; i++){ const a = o[i - 1], b = o[i], c = o[i + 1]; e.W[i] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)); }          // measured widths: median of 3, then at most 1.4 m of change per 8 m (a road narrows and widens smoothly)
      for(let pass = 0; pass < 3; pass++){ for(let i = 1; i < n; i++) e.W[i] = Math.max(e.W[i - 1] - 1.4, Math.min(e.W[i - 1] + 1.4, e.W[i])); for(let i = n - 2; i >= 0; i--) e.W[i] = Math.max(e.W[i + 1] - 1.4, Math.min(e.W[i + 1] + 1.4, e.W[i])); } }
    widths(cross.flat);
    for(const e of EDGES){ for(let i = 0; i < e.n; i++) e.BR[i] = (e.wet[i] || (e.H[i] - e.raw[i]) > 3.2) && !e.rwy ? 1 : 0; if(e.rwy) continue;
      for(let i = 1; i < e.n - 1; i++) if(!e.BR[i] && e.BR[i - 1] && e.BR[i + 1]) e.BR[i] = 1; }
    for(const c of cross.sep) for(const e of [c.U]){ const hl = Math.ceil(c.hwL / SPACING) + 2; for(let i = Math.max(0, Math.floor(c.sU) - hl); i <= Math.min(e.n - 1, Math.ceil(c.sU) + hl); i++) e.BR[i] = 1; }     // the deck over a crossing is always a bridge
    /* MATERIAL: the reference draws a 4-5 m lane in a town exactly like a street, so a narrow road is only a dirt TRACK out in the country: it becomes asphalt when it sits in a built-up area (many junctions around) or is a short link between two real roads */
    { const dg = new Map(), K = (a, b) => a * 100003 + b; for(const nd of NODES){ const k = K(Math.floor(nd.x / 100), Math.floor(nd.z / 100)); dg.set(k, (dg.get(k) || 0) + 1); }
      const dens = (x, z) => { let c = 0; const cx = Math.floor(x / 100), cz = Math.floor(z / 100); for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) c += dg.get(K(a, b)) || 0; return c; };
      for(const e of EDGES){ if(!e.path || e.rwy) continue; const m = e.n >> 1; let big = 0; for(const id of e.nodes){ const nd = NODES[id]; for(const q of nd.mem) if(q.e !== e.id && !EDGES[q.e].path) { big++; break; } }
        if(dens(e.X[m], e.Z[m]) >= 9 || (big >= 2 && e.n * SPACING < 260)) e.path = false; } }
    buildJunctions();
    for(const e of EDGES){ for(let i = 0; i < e.n; i++){ e.x0 = Math.min(e.x0, e.X[i]); e.x1 = Math.max(e.x1, e.X[i]); e.z0 = Math.min(e.z0, e.Z[i]); e.z1 = Math.max(e.z1, e.Z[i]); } }
    for(const e of EDGES){ let mx = 0; for(let i = 0; i < e.n; i++) mx = Math.max(mx, e.W[i]); e.hwMax = mx / 2; const reach = e.hwMax + 16, n = e.n, X = e.X, Z = e.Z;
      for(let i = 0; i < n - 1; i++){ const ax = Math.min(X[i], X[i + 1]) - reach, bx = Math.max(X[i], X[i + 1]) + reach, az = Math.min(Z[i], Z[i + 1]) - reach, bz = Math.max(Z[i], Z[i + 1]) + reach;
        for(let ci = Math.floor(ax / CELL); ci <= Math.floor(bx / CELL); ci++) for(let cj = Math.floor(az / CELL); cj <= Math.floor(bz / CELL); cj++){ const k = ci * 100003 + cj; let l = GRID.get(k); if(!l){ l = []; GRID.set(k, l); } l.push(e.id, i); } } }
    return EDGES;
  }
  function tangents(e){ const n = e.n; for(let i = 0; i < n; i++){ const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = e.X[b] - e.X[a], dz = e.Z[b] - e.Z[a], l = Math.hypot(dx, dz) || 1; e.TX[i] = dx / l; e.TZ[i] = dz / l; } }

  /* ---------------- 3. crossings without a junction: at-grade nodes or grade separations ---------------- */
  function findCrossings(){
    const cg = new Map(), cs = 64, sep = [], flat = [], seen = new Map(), D = dataOf(), OV = D.exact ? (D.over || []) : null;          // exact data says where the overpasses are and which road is on top: [x, z, dirX, dirZ, gap]
    for(const e of EDGES){ if(e.rwy) continue; for(let i = 0; i < e.n - 1; i++){ const mx = (e.X[i] + e.X[i + 1]) / 2, mz = (e.Z[i] + e.Z[i + 1]) / 2, k = Math.floor(mx / cs) * 100003 + Math.floor(mz / cs); let l = cg.get(k); if(!l){ l = []; cg.set(k, l); } l.push(e.id, i); } }
    for(const A of EDGES){ if(A.rwy) continue;
      for(let i = 0; i < A.n - 1; i++){ const mx = (A.X[i] + A.X[i + 1]) / 2, mz = (A.Z[i] + A.Z[i + 1]) / 2, cx = Math.floor(mx / cs), cz = Math.floor(mz / cs);
        for(let ci = cx - 1; ci <= cx + 1; ci++) for(let cj = cz - 1; cj <= cz + 1; cj++){ const l = cg.get(ci * 100003 + cj); if(!l) continue;
          for(let q = 0; q < l.length; q += 2){ const Bq = EDGES[l[q]], j = l[q + 1]; if(Bq.id <= A.id) continue;
            const ax = A.X[i], az = A.Z[i], bx = A.X[i + 1], bz = A.Z[i + 1], cx2 = Bq.X[j], cz2 = Bq.Z[j], dx2 = Bq.X[j + 1] - cx2, dz2 = Bq.Z[j + 1] - cz2, r = (bx - ax) * dz2 - (bz - az) * dx2; if(Math.abs(r) < 1e-6) continue;
            const t = ((cx2 - ax) * dz2 - (cz2 - az) * dx2) / r, u = ((cx2 - ax) * (bz - az) - (cz2 - az) * (bx - ax)) / r; if(t < 0 || t > 1 || u < 0 || u > 1) continue;
            const cosA = Math.abs((bx - ax) * dx2 + (bz - az) * dz2) / (Math.hypot(bx - ax, bz - az) * Math.hypot(dx2, dz2) || 1); if(cosA > 0.93) continue;       // nearly parallel = merging, not crossing
            const sA = i + t, sB = j + u;
            if(A.snapTo[0].has(Bq.id) && sA < 2.4 || A.snapTo[1].has(Bq.id) && sA > A.n - 3.4 || Bq.snapTo[0].has(A.id) && sB < 2.4 || Bq.snapTo[1].has(A.id) && sB > Bq.n - 3.4) continue;     // that is the junction itself
            const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, key = A.id * 30011 + Bq.id; let prev = seen.get(key); if(!prev){ prev = []; seen.set(key, prev); } if(prev.some(p => Math.hypot(p[0] - px, p[1] - pz) < 40)) continue; prev.push([px, pz]);
            const hi = rankOf(A) >= rankOf(Bq) ? A : Bq, lo = hi === A ? Bq : A, sHi = hi === A ? sA : sB, sLo = hi === A ? sB : sA, fw = hi.cls === 4 && lo.cls === 4, sepOK = hi.w >= 15 && (fw || lo.w < 15 || lo.w < hi.w - 1 || (hi.cream && !lo.cream));
            if(OV){ const o = OV.find(v => Math.abs(v[0] - px) < 22 && Math.abs(v[1] - pz) < 22);
              if(o){ const al = e => { const s = e === A ? i : j, dx = e.X[s + 1] - e.X[s], dz = e.Z[s + 1] - e.Z[s]; return Math.abs(dx * o[2] + dz * o[3]) / (Math.hypot(dx, dz) || 1); }, U = al(A) >= al(Bq) ? A : Bq, L = U === A ? Bq : A;
                sep.push({ U, L, sU: U === A ? sA : sB, sL: U === A ? sB : sA, hwL: L.w / 2, x: px, z: pz, cosA }); continue; } }
            const hA = hAt(A, sA), hB = hAt(Bq, sB), bigGap = Math.abs(hA - hB) > 4;                       // roads whose ground differs by more than 4 m cannot meet at grade: one passes over the other
            if(!OV && (sepOK || bigGap)){ let U = bigGap ? (hA > hB ? A : Bq) : fw ? (A.id < Bq.id ? A : Bq) : hi; const pk = 'o' + key; let po = seen.get(pk); if(!po){ po = []; seen.set(pk, po); } const same = po.find(p => Math.hypot(p.x - px, p.z - pz) < 600); if(same && !bigGap) U = same.U === A.id ? A : Bq; else po.push({ x: px, z: pz, U: U.id });          // one road stays on top along a stretch where two roads keep crossing
              const L = U === A ? Bq : A, sUc = U === A ? sA : sB, nearNode = !bigGap && U.nodes.some(id => { const nd = NODES[id]; const m = nd.mem.find(q => q.e === U.id); return nd.kind !== 'X' && m && Math.abs(m.s - sUc) < 4; });          // a crossing right next to a junction of the upper road is a junction complex, not an overpass: lifting would tear the junction apart
              if(!nearNode) sep.push({ U, L, sU: U === A ? sA : sB, sL: U === A ? sB : sA, hwL: L.w / 2, x: px, z: pz, cosA }); else { const nd = { id: NODES.length, kind: 'X', x: px, z: pz, mem: [{ e: hi.id, s: hi === A ? sA : sB }, { e: lo.id, s: hi === A ? sB : sA }], major: hi.id, minor: lo.id, cosA }; NODES.push(nd); hi.nodes.push(nd.id); lo.nodes.push(nd.id); flat.push(nd); } }          // the ground decides who is on top when it differs a lot, else the bigger road
            else { const nd = { id: NODES.length, kind: 'X', x: px, z: pz, mem: [{ e: hi.id, s: sHi }, { e: lo.id, s: sLo }], major: hi.id, minor: lo.id, cosA }; NODES.push(nd); hi.nodes.push(nd.id); lo.nodes.push(nd.id); flat.push(nd); }
          } } } }
    NODES.forEach(nd => { if(nd.kind !== 'X') flat.push(nd); });
    const uniq = new Set(); const all = []; flat.forEach(nd => { if(!uniq.has(nd)){ uniq.add(nd); all.push(nd); } });
    return { sep, flat: all };
  }

  /* ---------------- 4. heights: every node owns one height; roads ramp to it ---------------- */
  /* ---------------- 5. width: tapers between roads that continue into each other, flares + pads at side streets ---------------- */
  function widths(nodes){
    for(const nd of nodes){ if(nd.skip || nd.kind !== 'J' || nd.mem.length !== 2) continue; const a = EDGES[nd.mem[0].e], b = EDGES[nd.mem[1].e]; if(a.rwy || b.rwy) continue; const wa = a.W[Math.round(nd.mem[0].s)], wb = b.W[Math.round(nd.mem[1].s)]; const d = Math.abs(wa - wb); if(d < (a.measured && b.measured ? 2.5 : 0.6)) continue; const nw = (wa + wb) / 2;
      for(const m of nd.mem){ const e = EDGES[m.e], L = clamp(d * 7, 22, 80); for(let i = 0; i < e.n; i++){ const dist = Math.abs(i - m.s) * SPACING; if(dist >= L) continue; const f = 1 - sm(0, L, dist); e.W[i] = e.W[i] + (nw - e.W[i]) * f; } } }
  }
  /* ---------------- 6. JUNCTIONS: real intersection geometry ----------------
   * Every node with three or more arms (T, crossing, fork) becomes ONE intersection: the arms are cut back to a common boundary, and the gap is filled with a polygon whose corners are rounded kerb returns
   * (a quadratic fillet between the edge lines of neighbouring arms). Arm lengths follow from the widths and the angles — a wide road meeting a narrow one, a sharp fork and a square crossing all get their own shape.
   * Output: JUNCS = [{ id, x, z, cls, pts: [x, z, …] (boundary, counter-clockwise), arms: [{ e, sign, dx, dz, hw, r, cls }] }];  edge.cuts = [[sFrom, sTo], …] (sample ranges that the junction replaces). */
  function walkS(e, s, sign, dist){ let cur = s, rem = dist; const X = e.X, Z = e.Z;
    for(let guard = 0; guard < 200 && rem > 0; guard++){ const i0 = Math.floor(cur + 1e-9), i1 = Math.min(e.n - 2, Math.max(0, i0)), t = cur - i1, px = X[i1] + (X[i1 + 1] - X[i1]) * t, pz = Z[i1] + (Z[i1 + 1] - Z[i1]) * t, nxt = sign > 0 ? Math.floor(cur + 1e-9) + 1 : Math.ceil(cur - 1e-9) - 1; if(nxt < 0) return 0; if(nxt > e.n - 1) return e.n - 1;
      const len = Math.hypot(X[nxt] - px, Z[nxt] - pz) || 1e-3; if(len >= rem) return cur + sign * (rem / len) * Math.abs(nxt - cur); rem -= len; cur = nxt; }
    return clamp(cur, 0, e.n - 1); }
  let JUNCS = [], JGRID = new Map();
  function buildJunctions(){
    JUNCS = []; JGRID = new Map(); EDGES.forEach(e => { e.cuts = []; });
    /* 1. nodes closer than 22 m are ONE intersection (a staggered junction, a slip road, a double crossing): union-find over a grid */
    const live = NODES.filter(nd => nd.mem.length >= 2), uf = live.map((_, i) => i), f = a => { while(uf[a] !== a){ uf[a] = uf[uf[a]]; a = uf[a]; } return a; }, gr = new Map();
    live.forEach((nd, i) => { const k = Math.floor(nd.x / 24) * 100003 + Math.floor(nd.z / 24); let l = gr.get(k); if(!l){ l = []; gr.set(k, l); } l.push(i); });
    live.forEach((nd, i) => { const cx = Math.floor(nd.x / 24), cz = Math.floor(nd.z / 24); for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++){ const l = gr.get(a * 100003 + b); if(!l) continue; for(const j of l) if(j > i && Math.hypot(live[j].x - nd.x, live[j].z - nd.z) < 22) uf[f(j)] = f(i); } });
    const clusters = new Map(); live.forEach((nd, i) => { const r = f(i); let c = clusters.get(r); if(!c){ c = []; clusters.set(r, c); } c.push(nd); });
    for(const nodes of clusters.values()){
      /* 2. per edge: the first and last place it touches the cluster -> the road continues beyond them as an ARM (or ends there) */
      const per = new Map(); let bad = false;
      for(const nd of nodes) for(const m of nd.mem){ const e = EDGES[m.e]; if(e.rwy){ bad = true; break; } const i = clamp(Math.floor(m.s), 0, e.n - 2); if(e.BR[i] || e.BR[i + 1] || e.wet[i] || e.wet[i + 1]){ bad = true; break; } let o = per.get(m.e); if(!o){ o = { lo: m.s, hi: m.s }; per.set(m.e, o); } o.lo = Math.min(o.lo, m.s); o.hi = Math.max(o.hi, m.s); }
      if(bad) continue; const arms = [], edgeInfo = [];
      for(const [eid, o] of per){ const e = EDGES[eid]; const mk = (s, sg) => { const i = clamp(Math.floor(s), 0, e.n - 2), t = s - i; let tx = e.TX[i] + (e.TX[i + 1] - e.TX[i]) * t, tz = e.TZ[i] + (e.TZ[i + 1] - e.TZ[i]) * t; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const arm = { e: eid, s, sign: sg, dx: tx * sg, dz: tz * sg, ax: e.X[i] + (e.X[i + 1] - e.X[i]) * t, az: e.Z[i] + (e.Z[i + 1] - e.Z[i]) * t, hw: (e.W[i] + (e.W[i + 1] - e.W[i]) * t) / 2, cls: e.path ? 0 : Math.max(1, e.cls) }; arms.push(arm); return arm; };
        const info = { e, lo: o.lo, hi: o.hi, fwd: null, bwd: null }; if(o.hi < e.n - 1.6) info.fwd = mk(o.hi, 1); if(o.lo > 0.6) info.bwd = mk(o.lo, -1); edgeInfo.push(info); }
      if(arms.length < 3 || arms.length > 10 || arms.every(a => a.cls === 0)) continue;                        // dirt tracks just cross each other (a pad would only make a spiky star)
      if(nodes.length === 1){ const thr = arms.find(a => arms.some(b => b !== a && b.e === a.e && b.sign !== a.sign)); if(thr && thr.hw >= 8 && arms.every(o => o.e === thr.e || o.hw <= 0.62 * thr.hw)){            // a small road meeting a much wider through road just ENDS at its edge: the big road stays one continuous ribbon
          for(const o of arms){ if(o.e === thr.e) continue; const sinT = Math.max(0.45, Math.abs(o.dx * thr.dz - o.dz * thr.dx)), d = Math.max(0, thr.hw / sinT - 0.3), e = EDGES[o.e]; e.cuts.push(o.sign > 0 ? [o.s, walkS(e, o.s, 1, d)] : [walkS(e, o.s, -1, d), o.s]); } continue; } }
      let cx = 0, cz = 0; arms.forEach(a => { cx += a.ax; cz += a.az; }); cx /= arms.length; cz /= arms.length;
      arms.forEach(a => { a.ang = Math.atan2(a.az + a.dz * 6 - cz, a.ax + a.dx * 6 - cx); a.nx = -a.dz; a.nz = a.dx; a.r = Math.max(4, a.hw * 0.35 + 2.5); }); arms.sort((p, q) => p.ang - q.ang); const N = arms.length;
      let tight = N > 7; for(let k = 0; k < N && !tight; k++) for(let j = k + 1; j < N; j++){ const a = arms[k], b = arms[j]; if(a.dx * b.dx + a.dz * b.dz > 0.94 && Math.hypot(a.ax - b.ax, a.az - b.az) < 30){ tight = true; break; } }          // tight forks and tangles get the safe convex-hull pad below
      const corners = []; for(let k = 0; k < N; k++){ const a = arms[k], b = arms[(k + 1) % N], cr = a.dx * b.dz - a.dz * b.dx; let c = { fillet: false };
        if(!tight && cr > 0.7 && (a.dx * b.dx + a.dz * b.dz) > -0.26){ const rx = (b.ax - b.nx * b.hw) - (a.ax + a.nx * a.hw), rz = (b.az - b.nz * b.hw) - (a.az + a.nz * a.hw), u = (rx * b.dz - rz * b.dx) / cr, v = (rx * a.dz - rz * a.dx) / cr;
          if(u > 0.2 && v > 0.2 && u < 14 && v < 14){ const phi = Math.acos(clamp(a.dx * b.dx + a.dz * b.dz, -1, 1)), Rf = clamp(0.35 * Math.min(a.hw, b.hw) + 1.5, 2, 4.5), tl = clamp(Rf / Math.tan(phi / 2), 1, 7); c = { fillet: true, u, v, tl }; a.r = Math.max(a.r, u + tl + 0.8); b.r = Math.max(b.r, v + tl + 0.8); } }
        corners.push(c); }
      arms.forEach(a => { a.r = Math.min(a.r, 22); }); const pts = [];
      for(let k = 0; k < N; k++){ const a = arms[k], b = arms[(k + 1) % N], c = corners[k];
        pts.push(a.ax - a.nx * a.hw + a.dx * a.r, a.az - a.nz * a.hw + a.dz * a.r, a.ax + a.nx * a.hw + a.dx * a.r, a.az + a.nz * a.hw + a.dz * a.r);
        if(c.fillet){ const px = a.ax + a.nx * a.hw + a.dx * (c.u + c.tl), pz = a.az + a.nz * a.hw + a.dz * (c.u + c.tl), qx = b.ax - b.nx * b.hw + b.dx * (c.v + c.tl), qz = b.az - b.nz * b.hw + b.dz * (c.v + c.tl), kx = a.ax + a.nx * a.hw + a.dx * c.u, kz = a.az + a.nz * a.hw + a.dz * c.u;
          pts.push(px, pz); for(let q = 1; q < 6; q++){ const t = q / 6, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t; pts.push(w0 * px + w1 * kx + w2 * qx, w0 * pz + w1 * kz + w2 * qz); } pts.push(qx, qz); } }
      { /* a junction polygon must be a simple, plausible shape (on rough ground / odd clusters it can fold over itself): else the roads are simply left as they are */
        const n = pts.length / 2; let area = 0; for(let i = 0; i < n; i++){ const j = (i + 1) % n; area += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1]; } area /= 2; let want = 0; arms.forEach(a => { want += 2 * a.hw * a.r; });
        let simple = area > 0 && area < 3.0 * want + 150; const seg = (i) => [pts[2 * i], pts[2 * i + 1], pts[2 * ((i + 1) % n)], pts[2 * ((i + 1) % n) + 1]], ccw = (ax, az, bx, bz, cx2, cz2) => (cz2 - az) * (bx - ax) > (bz - az) * (cx2 - ax);
        for(let i = 0; i < n && simple; i++) for(let j = i + 2; j < n; j++){ if(i === 0 && j === n - 1) continue; const p1 = seg(i), p2 = seg(j); if(ccw(p1[0], p1[1], p2[0], p2[1], p2[2], p2[3]) !== ccw(p1[2], p1[3], p2[0], p2[1], p2[2], p2[3]) && ccw(p1[0], p1[1], p1[2], p1[3], p2[0], p2[1]) !== ccw(p1[0], p1[1], p1[2], p1[3], p2[2], p2[3])){ simple = false; break; } }
        if(!simple || tight){ const P = []; for(const a of arms) for(const sg of [-1, 1]){ P.push([a.ax + sg * a.nx * a.hw, a.az + sg * a.nz * a.hw], [a.ax + sg * a.nx * a.hw + a.dx * a.r, a.az + sg * a.nz * a.hw + a.dz * a.r]); }
          P.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
          for(const p of P){ while(lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for(let i = P.length - 1; i >= 0; i--){ const p = P[i]; while(up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
          const H = lo.slice(0, -1).concat(up.slice(0, -1)); let ha = 0; for(let i = 0; i < H.length; i++){ const j = (i + 1) % H.length; ha += H[i][0] * H[j][1] - H[j][0] * H[i][1]; } ha /= 2;
          if(ha > 0 && ha < 6 * want + 300){ pts.length = 0; for(const q of H) pts.push(q[0], q[1]); } else continue; } }
      let cls = 0; arms.forEach(a => { cls = Math.max(cls, a.cls); });
      const jn = { id: JUNCS.length, x: cx, z: cz, cls, pts: Float32Array.from(pts), arms: arms.map(a => ({ e: a.e, sign: a.sign, dx: a.dx, dz: a.dz, ax: a.ax, az: a.az, hw: a.hw, r: a.r, cls: a.cls })) }; JUNCS.push(jn);
      /* 3. the road inside the cluster (between its first and last contact) and the first r metres of every arm are replaced by the polygon */
      for(const info of edgeInfo){ const e = info.e; const lo = info.bwd ? walkS(e, info.lo, -1, info.bwd.r) : 0, hi = info.fwd ? walkS(e, info.hi, 1, info.fwd.r) : e.n - 1; e.cuts.push([lo, hi]); }
      const k = Math.floor(cx / 64) * 100003 + Math.floor(cz / 64); let l = JGRID.get(k); if(!l){ l = []; JGRID.set(k, l); } l.push(jn); }
    for(const e of EDGES){ if(!e.cuts.length) continue; e.cuts.sort((a, b) => a[0] - b[0]); const m = [e.cuts[0].slice()]; for(let i = 1; i < e.cuts.length; i++){ const c = e.cuts[i], l = m[m.length - 1]; if(c[0] <= l[1] + 0.02) l[1] = Math.max(l[1], c[1]); else m.push(c.slice()); } e.cuts = m; }
  }
  const junctions = (x0, z0, x1, z1) => { const out = []; for(let a = Math.floor((x0 - 40) / 64); a <= Math.floor((x1 + 40) / 64); a++) for(let b = Math.floor((z0 - 40) / 64); b <= Math.floor((z1 + 40) / 64); b++){ const l = JGRID.get(a * 100003 + b); if(l) out.push(...l); } return out; };

  /* ---------------- queries ---------------- */
  /* every road near (x, z): per edge the closest approach. ground=true ignores bridge samples (the ground under an overpass belongs to the road beneath) */
  function probe(x, z, ground){
    if(!GRID) return null; const l = GRID.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if(!l) return null; let a = null, b = null, c = null;
    for(let q = 0; q < l.length; q += 2){ const e = EDGES[l[q]], i = l[q + 1]; if(ground && (e.BR[i] || e.BR[i + 1])) continue; const ax = e.X[i], az = e.Z[i], dx = e.X[i + 1] - ax, dz = e.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz), hw = (e.W[i] + (e.W[i + 1] - e.W[i]) * t) / 2, sc = d - hw; let r = null;
      if(a && a.e === e){ if(sc >= a.sc) continue; r = a; } else if(b && b.e === e){ if(sc >= b.sc) continue; r = b; } else if(c && c.e === e){ if(sc >= c.sc) continue; r = c; }
      const rec = { e, i, t, d, sc, hw, px, pz, h: e.H[i] + (e.H[i + 1] - e.H[i]) * t, br: e.BR[i] | e.BR[i + 1] };
      if(r){ Object.assign(r, rec); } else if(!a || sc < a.sc){ c = b; b = a; a = rec; } else if(!b || sc < b.sc){ c = b; b = rec; } else if(!c || sc < c.sc) c = rec;
      if(r){ const arr = [a, b, c].filter(Boolean).sort((p, q2) => p.sc - q2.sc); a = arr[0] || null; b = arr[1] || null; c = arr[2] || null; } }
    return a ? [a, b, c] : null;
  }
  /* nearest road influence: d = distance to the centre line, h = ground height the road wants here (blended with neighbouring roads outside the road surface), hw = half width */
  function corridor(x, z, ground){
    const p = probe(x, z, ground); if(!p) return null; const a = p[0];
    let h = a.h; const t = sm(-1.0, 2.5, a.sc);
    if(t > 0 && (p[1] || p[2])){ let sw = 0, sh = 0; for(const r of p){ if(!r) continue; const g = 1 - sm(0, 7, r.sc); if(g <= 0) continue; sw += g; sh += g * r.h; } if(sw > 0) h = a.h + (sh / sw - a.h) * t; }
    return { d: a.d, h, hw: a.hw, w: a.hw * 2, cls: a.e.cls, br: a.br, e: a.e.id, i: a.i, t: a.t };
  }
  /* BRIDGE DECK under (x, z) for something whose feet are at height y: the highest bridge deck whose asphalt (or rail line) covers the point and that is at most 0.6 m above y (a step).
   * Roads on the ground need nothing: the terrain is levelled to them. Returns { h, hw, off, nx, nz, px, pz, e, i } or null; `off` = signed metres from the centre line (+ = left of travel, (-TZ, TX)). */
  function deckAt(x, z, y){
    const p = probe(x, z, false); if(!p) return null; let best = null;
    for(const a of p){ if(!a || !a.br || a.sc > 0.35) continue; if(a.h > y + 0.6) continue; if(!best || a.h > best.h) best = a; }
    if(!best) return null; const e = best.e, i = best.i, nx = -e.TZ[i], nz = e.TX[i]; return { h: best.h, hw: best.hw, off: (x - best.px) * nx + (z - best.pz) * nz, nx, nz, px: best.px, pz: best.pz, e: e.id, i };
  }
  /* is there a LOWER road where a support of radius r would stand? (piers and abutments are never built in a carriageway) */
  function blocked(x, z, r, self, below){
    if(!GRID) return false; const l = GRID.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if(!l) return false;
    for(let q = 0; q < l.length; q += 2){ const e = EDGES[l[q]], i = l[q + 1]; if(e.id === self || e.H[i] > below) continue; const ax = e.X[i], az = e.Z[i], dx = e.X[i + 1] - ax, dz = e.Z[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if(Math.hypot(x - ax - dx * t, z - az - dz * t) < e.W[i] / 2 + r) return true; }
    return false;
  }
  /* is (x, z) on the asphalt of ANOTHER road at about height y? (its lines, kerbs and shoulders must not be painted across it) */
  function covered(x, z, y, self){
    if(!GRID) return false; const l = GRID.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if(!l) return false;
    for(let q = 0; q < l.length; q += 2){ const e = EDGES[l[q]], i = l[q + 1]; if(e.id === self) continue; const ax = e.X[i], az = e.Z[i], dx = e.X[i + 1] - ax, dz = e.Z[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if(Math.abs(e.H[i] + (e.H[i + 1] - e.H[i]) * t - y) > 1.5) continue; if(Math.hypot(x - ax - dx * t, z - az - dz * t) < e.W[i] / 2 - 0.5) return true; }
    return false;
  }
  /* parking lots / aprons (import_roads.py): paved ground, not road. Runs [row, x0, x1] on a 4 m grid. */
  let PLAZA = null;
  const runsAt = (map, D, x, z) => { const l = map.get(Math.floor((z - D.oz) / 4)); if(!l) return false; const c = (x - D.ox) / 4; for(let i = 0; i < l.length; i += 2) if(c >= l[i] && c < l[i + 1]) return true; return false; };
  const runMap = a => { const m = new Map(); for(let i = 0; i < a.length; i += 3){ let l = m.get(a[i]); if(!l){ l = []; m.set(a[i], l); } l.push(a[i + 1], a[i + 2]); } return m; };
  function plaza(x, z){ const D = dataOf(); if(!D || !D.plaza) return false; if(!PLAZA) PLAZA = runMap(D.plaza); return runsAt(PLAZA, D, x, z); }
  let LOTS = null;
  function lot(x, z){
    const D = dataOf(); if(!D || !D.lots) return false; if(!LOTS){ LOTS = new Map(); for(let i = 0; i < D.lots.length; i += 3){ let l = LOTS.get(D.lots[i]); if(!l){ l = []; LOTS.set(D.lots[i], l); } l.push(D.lots[i + 1], D.lots[i + 2]); } }
    const l = LOTS.get(Math.floor((z - D.oz) / 4)); if(!l) return false; const c = (x - D.ox) / 4; for(let i = 0; i < l.length; i += 2) if(c >= l[i] && c < l[i + 1]) return true; return false;
  }
  function locate(x, z){
    const p = probe(x, z, false); if(!p) return null; const a = p[0], e = a.e, nx = -e.TZ[a.i], nz = e.TX[a.i], off = (x - a.px) * nx + (z - a.pz) * nz;
    return { e: e.id, i: a.i, t: a.t, x: a.px, z: a.pz, h: a.h, d: a.d, off, side: off >= 0 ? 1 : -1, hw: a.hw, walk: e.geo.walk, cls: e.cls };
  }
  const frame = (e, i, off) => { const nx = -e.TZ[i], nz = e.TX[i]; return [e.X[i] + nx * off, e.H[i], e.Z[i] + nz * off]; };
  const near = (x0, z0, x1, z1) => EDGES ? EDGES.filter(e => e.x1 + e.hwMax > x0 && e.x0 - e.hwMax < x1 && e.z1 + e.hwMax > z0 && e.z0 - e.hwMax < z1) : [];
  return { init, covered, plaza, lot, blocked, corridor, locate, deckAt, surface: shared, junctions, get JUNCTIONS(){ return JUNCS; }, frame, near, geoOf, get EDGES(){ return EDGES; }, get NODES(){ return NODES; }, get OVERPASSES(){ return OVERS; }, clearance: o => hAt(EDGES[o.u], o.su) - hAt(EDGES[o.l], o.sl), DECK, SPACING, CLEAR, GRADE, PLAT, ready: () => !!EDGES };
});
