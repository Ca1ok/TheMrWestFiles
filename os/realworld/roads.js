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
      const off = D.rm[e * 4], cnt = D.rm[e * 4 + 1], w = Math.max(3.4, Math.min(48, D.rm[e * 4 + 2] / 10)), cream = D.rm[e * 4 + 3], pts = []; for(let k = 0; k < cnt; k++) pts.push([D.rp[(off + k) * 2] / 2, D.rp[(off + k) * 2 + 1] / 2]);
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[0], pts[1], pts[2]) > 0.8; g++) pts.shift();                 // trace hooks at a road's ends (skeleton junction artefacts)
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]) > 0.8; g++) pts.pop();
      for(let g = 0, k = 1; g < 40 && k < pts.length - 1; ){ if(turn(pts[k - 1], pts[k], pts[k + 1]) > 1.45){ pts.splice(k, 1); k = Math.max(1, k - 1); g++; } else k++; }          // spikes and hairpins in the trace are junction artefacts, not roads
      if(pts.length < 2) continue; const sp = spline(pts); if(!sp || sp.X.length < 3) continue;
      const X = Float64Array.from(sp.X), Z = Float64Array.from(sp.Z), n = X.length; if(cream !== 2) for(let pass = 0; pass < 3; pass++){ const ox = Float64Array.from(X), oz = Float64Array.from(Z); for(let i = 1; i < n - 1; i++){ X[i] = 0.25 * ox[i - 1] + 0.5 * ox[i] + 0.25 * ox[i + 1]; Z[i] = 0.25 * oz[i - 1] + 0.5 * oz[i] + 0.25 * oz[i + 1]; } }       // rounds off the angular corners of the trace
      out.push({ id: out.length, w, cream, rwy: cream === 2, X, Z, n, snapTo: [new Set(), new Set()], nodes: [] });
    }
    return dedupe(out);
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
      let i = 0; while(i < A.n){ if(sh[i]){ i++; continue; } let j = i; while(j < A.n && !sh[j]) j++; const len = j - i, whole = len === A.n; if(len >= 4 || (whole && len >= 3)){ if(whole) out.push(A); else out.push({ id: 0, w: A.w, cream: A.cream, rwy: false, X: A.X.slice(i, j), Z: A.Z.slice(i, j), n: len, snapTo: [new Set(), new Set()], nodes: [] }); } i = j; }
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
            const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(px - qx, pz - qz), R = Math.min(34, 13 + 0.8 * (O.w / 2)); if(d > R || (best && d >= best.d)) continue;
            if(d > 5){ const hx = (qx - px) / d, hz = (qz - pz) / d; if(hx * od[0] + hz * od[1] < 0.35) continue; }                                   // a road only reaches for something it is heading to
            best = { O, s: i + t, d, qx, qz }; } }
        if(!best) continue;
        const O = best.O, endO = best.s <= 1.3 ? 0 : best.s >= O.n - 2.3 ? 1 : -1;
        if(endO >= 0){ const [ox, oz] = endP(O, endO); links.push({ A, end, O, endO, x: ox, z: oz }); uni(A.id * 2 + end, O.id * 2 + endO); }
        else links.push({ A, end, O, s: best.s, x: best.qx, z: best.qz });
      } }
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

  /* ---------------- init ---------------- */
  function init(rawH){
    if(EDGES) return EDGES; const D = dataOf(); EDGES = []; GRID = new Map(); NODES = []; if(!D || !D.rm) return EDGES;
    const B = trace(D); NODES = snap(B);
    for(const b of B){
      const n = b.n, w = b.w, X = Float32Array.from(b.X), Z = Float32Array.from(b.Z), raw = new Float32Array(n), h0 = new Float32Array(n), wet = new Uint8Array(n);
      for(let i = 0; i < n; i++){ raw[i] = rawH(X[i], Z[i]); wet[i] = raw[i] < 0.9 ? 1 : 0; h0[i] = wet[i] ? DECK : raw[i]; }
      const r1 = Math.min(w >= 15 ? 7 : 4, Math.floor(n / 3)), r2 = Math.min(w >= 15 ? 4 : 2, Math.floor(n / 4)); let H = smoothAvg(h0, r1); H = smoothAvg(H, r2);                                           // wide roads are smoother (long ramps)
      const SL = new Float32Array(n), GM = w >= 15 ? 0.11 : 0.14; for(let i = 1; i < n; i++) SL[i] = GM * Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
      const limit = A => { for(let i = 1; i < n; i++) A[i] = Math.max(A[i - 1] - SL[i], Math.min(A[i - 1] + SL[i], A[i])); for(let i = n - 2; i >= 0; i--) A[i] = Math.max(A[i + 1] - SL[i + 1], Math.min(A[i + 1] + SL[i + 1], A[i])); };
      limit(H); for(let i = 0; i < n; i++) if(wet[i]) H[i] = Math.max(H[i], DECK - 0.9); limit(H);
      if(!b.rwy) for(let k = 0; k < 3; k++){ const wgt = [0.95, 0.65, 0.3][k]; for(const i of [k, n - 1 - k]) if(!wet[i] && Math.abs(raw[i] - H[i]) < 6) H[i] = H[i] * (1 - wgt) + raw[i] * wgt; }          // a road's ends sit on the ground: two roads that meet start from the same height
      if(b.rwy){ let s0 = 0; for(let i = 0; i < n; i++) s0 += raw[i]; const lv = Math.max(2.6, s0 / n); for(let i = 0; i < n; i++) H[i] = lv; }           // a runway is perfectly level and never a bridge
      const g = b.rwy ? { w, hw: w / 2, lanes: 0, lw: 0, med: 0, sh: 0, barrier: false, cls: 5, path: false, rwy: true, walk: 0 } : geoOf(w);
      const edge = Object.assign({ id: b.id, n, X, Z, H, TX: new Float32Array(n), TZ: new Float32Array(n), BR: new Uint8Array(n), PAD: new Uint8Array(n), W: new Float32Array(n).fill(w), cream: b.cream, raw, wet, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, nodes: b.nodes, snapTo: b.snapTo, geo: g }, g);
      EDGES.push(edge); tangents(edge);
    }
    NODES.forEach(nd => nd.mem.forEach(m => { const e = EDGES[m.e]; if(m.s === 0 || m.s === e.n - 1) m.s = clamp(m.s, 0, e.n - 1); }));
    const cross = findCrossings(); OVERS = cross.sep.map(c => ({ u: c.U.id, l: c.L.id, su: c.sU, sl: c.sL, x: c.x, z: c.z }));
    classifyNodes(); solveHeights(NODES, [], cross.sep);
    for(let pass = 0; pass < 3; pass++) for(const c of cross.sep){ const d = hAt(c.L, c.sL) + CLEAR - hAt(c.U, c.sU); if(d <= 0.15) continue; const plateau = c.hwL + 10 + c.U.w / 2, rl = clamp(d * 1.5 / 0.06, 40, 260), a = Math.max(0, Math.floor(c.sU - (plateau + rl) / SPACING) - 1), b = Math.min(c.U.n - 1, Math.ceil(c.sU + (plateau + rl) / SPACING) + 1);
      for(let i = a; i <= b; i++){ const f = 1 - sm(plateau, plateau + rl, Math.abs(i - c.sU) * SPACING); if(f > 0) c.U.H[i] += d * f; } }          // guarantee: every deck ends up CLEAR above the road beneath it
    widths(cross.flat); pads(cross.flat);
    for(const e of EDGES){ if(e.rwy) continue; for(let it = 0; it < 80; it++){ let ch = 0; for(let q = 1; q < e.n; q++){ const b = it & 1 ? e.n - q : q, a = b - 1, lim = 0.16 * (Math.hypot(e.X[b] - e.X[a], e.Z[b] - e.Z[a]) || SPACING), d = e.H[b] - e.H[a]; if(Math.abs(d) > lim){ const ex = (Math.abs(d) - lim) / 2 * Math.sign(d); e.H[b] -= ex; e.H[a] += ex; ch = 1; } } if(!ch) break; } }          // last word: no cliffs
    for(const e of EDGES){ for(let i = 0; i < e.n; i++) e.BR[i] = (e.wet[i] || (e.H[i] - e.raw[i]) > 2.6) && !e.rwy ? 1 : 0; if(e.rwy) continue;
      for(let i = 1; i < e.n - 1; i++) if(!e.BR[i] && e.BR[i - 1] && e.BR[i + 1]) e.BR[i] = 1; }
    for(const c of cross.sep) for(const e of [c.U]){ const hl = Math.ceil(c.hwL / SPACING) + 2; for(let i = Math.max(0, Math.floor(c.sU) - hl); i <= Math.min(e.n - 1, Math.ceil(c.sU) + hl); i++) e.BR[i] = 1; }     // the deck over a crossing is always a bridge
    for(const e of EDGES){ for(let i = 0; i < e.n; i++){ e.x0 = Math.min(e.x0, e.X[i]); e.x1 = Math.max(e.x1, e.X[i]); e.z0 = Math.min(e.z0, e.Z[i]); e.z1 = Math.max(e.z1, e.Z[i]); } }
    for(const e of EDGES){ let mx = 0; for(let i = 0; i < e.n; i++) mx = Math.max(mx, e.W[i]); e.hwMax = mx / 2; const reach = e.hwMax + 16, n = e.n, X = e.X, Z = e.Z;
      for(let i = 0; i < n - 1; i++){ const ax = Math.min(X[i], X[i + 1]) - reach, bx = Math.max(X[i], X[i + 1]) + reach, az = Math.min(Z[i], Z[i + 1]) - reach, bz = Math.max(Z[i], Z[i + 1]) + reach;
        for(let ci = Math.floor(ax / CELL); ci <= Math.floor(bx / CELL); ci++) for(let cj = Math.floor(az / CELL); cj <= Math.floor(bz / CELL); cj++){ const k = ci * 100003 + cj; let l = GRID.get(k); if(!l){ l = []; GRID.set(k, l); } l.push(e.id, i); } } }
    return EDGES;
  }
  function tangents(e){ const n = e.n; for(let i = 0; i < n; i++){ const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = e.X[b] - e.X[a], dz = e.Z[b] - e.Z[a], l = Math.hypot(dx, dz) || 1; e.TX[i] = dx / l; e.TZ[i] = dz / l; } }

  /* ---------------- 3. crossings without a junction: at-grade nodes or grade separations ---------------- */
  function findCrossings(){
    const cg = new Map(), cs = 64, sep = [], flat = [], seen = new Map();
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
            const hA = hAt(A, sA), hB = hAt(Bq, sB), bigGap = Math.abs(hA - hB) > 4;                       // roads whose ground differs by more than 4 m cannot meet at grade: one passes over the other
            if(sepOK || bigGap){ let U = bigGap ? (hA > hB ? A : Bq) : fw ? (A.id < Bq.id ? A : Bq) : hi; const pk = 'o' + key; let po = seen.get(pk); if(!po){ po = []; seen.set(pk, po); } const same = po.find(p => Math.hypot(p.x - px, p.z - pz) < 600); if(same && !bigGap) U = same.U === A.id ? A : Bq; else po.push({ x: px, z: pz, U: U.id });          // one road stays on top along a stretch where two roads keep crossing
              const L = U === A ? Bq : A; sep.push({ U, L, sU: U === A ? sA : sB, sL: U === A ? sB : sA, hwL: L.w / 2, x: px, z: pz, cosA }); }          // the ground decides who is on top when it differs a lot, else the bigger road
            else { const nd = { id: NODES.length, kind: 'X', x: px, z: pz, mem: [{ e: hi.id, s: sHi }, { e: lo.id, s: sLo }], major: hi.id, minor: lo.id, cosA }; NODES.push(nd); hi.nodes.push(nd.id); lo.nodes.push(nd.id); flat.push(nd); }
          } } } }
    NODES.forEach(nd => { if(nd.kind !== 'X') flat.push(nd); });
    const uniq = new Set(); const all = []; flat.forEach(nd => { if(!uniq.has(nd)){ uniq.add(nd); all.push(nd); } });
    return { sep, flat: all };
  }

  /* ---------------- 4. heights: every node owns one height; roads ramp to it ---------------- */
  const spreadOf = nd => { let lo = 1e9, hi = -1e9; for(const m of nd.mem){ const h = hAt(EDGES[m.e], m.s); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; };
  /* a junction whose roads sit at very different heights is not a junction (a ramp over a valley, a tracing error): it is left alone instead of dragging a road up a cliff */
  function classifyNodes(){ for(const nd of NODES){ if(nd.mem.length < 2){ nd.skip = true; continue; } let lo = 1e9, hi = -1e9; for(const m of nd.mem){ const e = EDGES[m.e], r = Math.max(e.raw[clamp(Math.round(m.s), 0, e.n - 1)], 0); lo = Math.min(lo, r); hi = Math.max(hi, r); } nd.skip = hi - lo > (nd.kind === 'J' ? 8 : 3.5); } }        // judged on the GROUND under the junction, not on the (smoothed) road heights
  /* Roads that run side by side (a fork, a doubled trace, a road hugging another) must share one height there, so the ground between them can never step: returns tie pairs */
  function parallelTies(){
    const SC = 16, grid = new Map(), K = (a, b) => a * 100003 + b, out = []; for(const e of EDGES){ if(e.rwy) continue; for(let i = 0; i < e.n; i++){ const k = K(Math.floor(e.X[i] / SC), Math.floor(e.Z[i] / SC)); let l = grid.get(k); if(!l){ l = []; grid.set(k, l); } l.push(e.id, i); } }
    for(const A of EDGES){ if(A.rwy) continue;
      for(let i = 0; i < A.n; i += 3){ const cx = Math.floor(A.X[i] / SC), cz = Math.floor(A.Z[i] / SC), seenE = new Set();
        for(let a = cx - 2; a <= cx + 2; a++) for(let b = cz - 2; b <= cz + 2; b++){ const l = grid.get(K(a, b)); if(!l) continue; for(let q = 0; q < l.length; q += 2){ const O = EDGES[l[q]]; if(O.id <= A.id || seenE.has(O.id)) continue; const j = l[q + 1];
          const d = Math.hypot(O.X[j] - A.X[i], O.Z[j] - A.Z[i]); if(d > (A.w + O.w) * 0.5 * 0.95 + 1) continue; if(Math.abs(O.TX[j] * A.TX[i] + O.TZ[j] * A.TZ[i]) < 0.88) continue; if(Math.abs(A.H[i] - O.H[j]) > 1.5) continue; seenE.add(O.id); out.push([A.id, i, O.id, j]); } } } }
    return out;
  }
  /* THE HEIGHT SOLVE. One relaxation over the whole network (a "membrane" with pins):
   *   · every sample is pulled back toward its own ground-following height (so roads stay on the land),
   *   · neighbouring samples pull each other straight (so a correction is spread into a long smooth ramp instead of a step),
   *   · every junction and every side-by-side overlap is a TIE: all its samples take one common height (the bigger road wins),
   *   · an overpass is a lower bound: the upper road's deck must be CLEAR above the lower road's current surface, with a smooth plateau-and-ramp profile (<= 6 % grade),
   * then the grade is limited (11 % wide roads, 14 % small ones), ties are re-applied and the bounds enforced last. */
  function solveHeights(nodes, par, over){
    const H0 = EDGES.map(e => Float32Array.from(e.H)), GL = EDGES.map(e => e.w >= 15 ? 0.11 : 0.14), WT = EDGES.map(e => e.rwy ? 1e9 : Math.pow(e.w, 3.2)), AL = 0.05, OM = 1.0;
    const mk = (nd, g) => ({ nd, g, ge: Int32Array.from(g.map(x => x[0])), gi: Int32Array.from(g.map(x => x[1])), off: false }), ties = nodes.filter(nd => !nd.skip).map(nd => mk(nd, nd.mem.map(m => [m.e, clamp(Math.round(m.s), 0, EDGES[m.e].n - 1)]))).concat(par.map(p => mk(null, [[p[0], p[1]], [p[2], p[3]]])));
    const HS = EDGES.map(e => e.H), TW = WT, tie = () => { for(let q = 0; q < ties.length; q++){ const t = ties[q]; if(t.off) continue; const ge = t.ge, gi = t.gi; let sw = 0, sh = 0; for(let k = 0; k < ge.length; k++){ const w = TW[ge[k]]; sw += w; sh += w * HS[ge[k]][gi[k]]; } const h = sh / sw; for(let k = 0; k < ge.length; k++) HS[ge[k]][gi[k]] = h; } };
    const bounds = () => { for(const c of over){ const U = c.U, L = c.L, base = H0[U.id], i0 = clamp(Math.round(c.sU), 0, U.n - 1), need = Math.min(hAt(L, c.sL), H0[L.id][clamp(Math.round(c.sL), 0, L.n - 1)] + 9) + CLEAR, delta = Math.min(need - base[i0], 16); if(delta <= 0.02) continue;
        const plateau = c.hwL + 10 + U.w / 2, rl = clamp(delta * 1.5 / 0.06, 50, 300), a = Math.max(0, Math.floor(c.sU - (plateau + rl) / SPACING) - 1), b = Math.min(U.n - 1, Math.ceil(c.sU + (plateau + rl) / SPACING) + 1);
        for(let i = a; i <= b; i++){ const f = 1 - sm(plateau, plateau + rl, Math.abs(i - c.sU) * SPACING), lb = base[i] + delta * f; if(f > 0 && U.H[i] < lb) U.H[i] = lb; } } };
    const membrane = e => { const H = e.H, h0 = H0[e.id], n = e.n; for(let pass = 0; pass < 2; pass++) for(let q = 0; q < n; q++){ const i = pass ? n - 1 - q : q, l = i > 0 ? H[i - 1] : H[i + 1], r = i < n - 1 ? H[i + 1] : H[i - 1]; H[i] += OM * ((AL * h0[i] + l + r) / (AL + 2) - H[i]); } };
    const grade = e => { const H = e.H, g = GL[e.id]; for(let pass = 0; pass < 2; pass++) for(let q = 1; q < e.n; q++){ const b = pass ? e.n - q : q, a = b - 1, lim = g * (Math.hypot(e.X[b] - e.X[a], e.Z[b] - e.Z[a]) || SPACING), d = H[b] - H[a]; if(Math.abs(d) > lim){ const ex = (Math.abs(d) - lim) / 2 * Math.sign(d); H[b] -= ex; H[a] += ex; } } };
    const run = () => { for(const e of EDGES) e.H.set(H0[e.id]); for(let it = 0; it < 150; it++){ for(const e of EDGES) if(!e.rwy) membrane(e); tie(); bounds(); } };
    run();
    /* repair: a tie that forces a ramp steeper than 17 % (a short connector between a deck and the ground, a tracing clash) is dropped and the network is solved again */
    const steepAt = new Map(); for(const e of EDGES){ if(e.rwy) continue; for(let i = 1; i < e.n; i++){ const d = Math.hypot(e.X[i] - e.X[i - 1], e.Z[i] - e.Z[i - 1]) || SPACING; if(Math.abs(e.H[i] - e.H[i - 1]) / d > 0.22){ let m = steepAt.get(e.id); if(!m){ m = []; steepAt.set(e.id, m); } m.push(i); } } }
    let dropped = 0; for(const t of ties){ for(const [e, i] of t.g){ const m = steepAt.get(e); if(m && m.some(k => Math.abs(k - i) <= 2)){ t.off = true; dropped++; if(t.nd) t.nd.rep = true; break; } } }
    if(dropped) run();
    for(let it = 0; it < 6; it++){ for(const e of EDGES) if(!e.rwy) grade(e); tie(); bounds(); }
    /* junctions the relaxation could not tie without a steep ramp still MUST meet: the roads are pulled together locally (ramp length from the gap, <= ~9 %), the final grade cap spreads any rest */
    for(let pass = 0; pass < 2; pass++) for(const nd of nodes){ if(!nd.rep) continue; let sw = 0, sh = 0; for(const m of nd.mem){ const e = EDGES[m.e], wt = WT[m.e]; sw += wt; sh += wt * hAt(e, m.s); } const tg = sh / sw;
      for(const m of nd.mem){ const e = EDGES[m.e]; if(e.rwy) continue; const d = tg - hAt(e, m.s); if(Math.abs(d) < 0.01) continue; const L = clamp(Math.abs(d) * 1.5 / 0.09, 24, 160), a = Math.max(0, Math.floor(m.s - L / SPACING) - 1), b = Math.min(e.n - 1, Math.ceil(m.s + L / SPACING) + 1); for(let i = a; i <= b; i++){ const f = 1 - sm(0, L, Math.abs(i - m.s) * SPACING); if(f > 0) e.H[i] += d * f; } } }
  }
  /* ---------------- 5. width: tapers between roads that continue into each other, flares + pads at side streets ---------------- */
  function widths(nodes){
    for(const nd of nodes){ if(nd.skip || nd.kind !== 'J' || nd.mem.length !== 2) continue; const a = EDGES[nd.mem[0].e], b = EDGES[nd.mem[1].e]; if(a.rwy || b.rwy) continue; const d = Math.abs(a.w - b.w); if(d < 0.6) continue; const nw = (a.w + b.w) / 2;
      for(const m of nd.mem){ const e = EDGES[m.e], L = clamp(d * 7, 22, 80); for(let i = 0; i < e.n; i++){ const dist = Math.abs(i - m.s) * SPACING; if(dist >= L) continue; const f = 1 - sm(0, L, dist); e.W[i] = e.W[i] + (nw - e.W[i]) * f; } } }
  }
  function pads(nodes){
    const FL = EDGES.map(e => new Float32Array(e.n));
    for(const nd of nodes){ if(nd.skip || nd.kind === 'J') continue; const mj = EDGES[nd.kind === 'T' ? nd.through : nd.major], mn = EDGES[nd.kind === 'T' ? nd.branch : nd.minor]; if(mj.rwy || mn.rwy) continue; const sMn = nd.mem.find(m => m.e === mn.id).s, sMj = nd.mem.find(m => m.e === mj.id).s;
      const i0 = clamp(Math.floor(sMj), 0, mj.n - 1), tx = mj.TX[i0], tz = mj.TZ[i0], i1 = clamp(Math.round(sMn), 0, mn.n - 1), sinT = Math.max(0.4, Math.abs(mn.TX[i1] * tz - mn.TZ[i1] * tx)), hwJ = mj.W[i0] / 2 + 1.5, along = hwJ / sinT, fl = Math.min(2.5, mn.w * 0.25), reach = along + 20, hM = hAt(mj, sMj);
      for(let i = Math.max(0, Math.floor(sMn - reach / SPACING) - 1); i <= Math.min(mn.n - 1, Math.ceil(sMn + reach / SPACING) + 1); i++){ const dist = Math.abs(i - sMn) * SPACING; if(nd.kind === 'T' && ((sMn < 1 && i > sMn + reach / SPACING) || (sMn > mn.n - 2 && i < sMn - reach / SPACING))) continue;
        if(dist <= along) mn.PAD[i] = 1; const f = 1 - sm(along - 2, reach, dist); FL[mn.id][i] = Math.max(FL[mn.id][i], 2 * fl * f); mn.H[i] += (hM - mn.H[i]) * f; } }                // the side street's pad lies exactly on the main road's surface and flares out into kerb returns
    for(const e of EDGES) for(let i = 0; i < e.n; i++) e.W[i] += FL[e.id][i];
  }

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
  function locate(x, z){
    const p = probe(x, z, false); if(!p) return null; const a = p[0], e = a.e, nx = -e.TZ[a.i], nz = e.TX[a.i], off = (x - a.px) * nx + (z - a.pz) * nz;
    return { e: e.id, i: a.i, t: a.t, x: a.px, z: a.pz, h: a.h, d: a.d, off, side: off >= 0 ? 1 : -1, hw: a.hw, walk: e.geo.walk, cls: e.cls };
  }
  const frame = (e, i, off) => { const nx = -e.TZ[i], nz = e.TX[i]; return [e.X[i] + nx * off, e.H[i], e.Z[i] + nz * off]; };
  const near = (x0, z0, x1, z1) => EDGES ? EDGES.filter(e => e.x1 + e.hwMax > x0 && e.x0 - e.hwMax < x1 && e.z1 + e.hwMax > z0 && e.z0 - e.hwMax < z1) : [];
  return { init, corridor, locate, frame, near, geoOf, get EDGES(){ return EDGES; }, get NODES(){ return NODES; }, get OVERPASSES(){ return OVERS; }, clearance: o => hAt(EDGES[o.u], o.su) - hAt(EDGES[o.l], o.sl), DECK, SPACING, CLEAR, GRADE, PLAT, ready: () => !!EDGES };
});
