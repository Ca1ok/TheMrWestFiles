/* REALWORLD · roads — the BETA map's road network (pure; every client and worker builds the same).
 * Source: every road traced from the high-resolution reference map by tools/westnida (westnida-data.js: rp = points in 0.5 m units, rm = [offset, count, width in 0.1 m, highway-colour flag] per road).
 * Each road is ONE long curve: the traced points are smoothed with a centripetal Catmull-Rom spline and resampled every ~8 m, so roads sweep through the landscape instead of going node to node.
 * DYNAMIC WIDTH: each road keeps the width measured on the map; lanes follow from it (a 7 m lane road has 1+1, a 15 m road 2+2, a 24 m+ highway 3+3 with a concrete median...).
 * Heights: the road follows the ground with a smoothed grade (max 13 %); over water or deep valleys it becomes a bridge (deck >= 5 m, piers); where a major road crosses a lesser one it is carried OVER it (+6.5 m hump, bridge).
 * API: init(rawHeight) · corridor(x, z, ground) → { d, h, hw, w, br } | null · EDGES · near(x0, z0, x1, z1) · geoOf(widthMetres) */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else { (root.RealWorld = root.RealWorld || {}).Roads = factory(); root.RWRoads = root.RealWorld.Roads; } })(typeof self !== 'undefined' ? self : this, function(){
  const G = typeof self !== 'undefined' ? self : globalThis, SPACING = 8, DECK = 5.6, CELL = 48, OVER = 6.5;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /* what a road of drawn width w (metres) is: lanes each way, median, shoulders, class */
  function geoOf(w){
    const sh = w < 9 ? 0.9 : w < 15 ? 1.6 : 2.6, lw = w < 9 ? 3.1 : 3.5, big = w >= 23, med = big ? 4.4 : w >= 11 ? 0.6 : 0, lanes = Math.max(1, Math.min(4, Math.round((w - 2 * sh - med) / (2 * 3.3)))), cls = w < 6 ? 0 : w < 11 ? 1 : w < 16 ? 2 : w < 23 ? 3 : 4;
    return { w, hw: w / 2, lanes, lw: (w - 2 * sh - med) / (2 * lanes), med, sh, barrier: big, cls, path: w < 5.5 };
  }
  let EDGES = null, GRID = null;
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
  function init(rawH){
    if(EDGES) return EDGES; const D = dataOf(); EDGES = []; GRID = new Map(); if(!D || !D.rm) return EDGES;
    const nE = D.rm.length / 4;
    for(let e = 0; e < nE; e++){
      const off = D.rm[e * 4], cnt = D.rm[e * 4 + 1], w = Math.max(3.4, Math.min(48, D.rm[e * 4 + 2] / 10)), cream = D.rm[e * 4 + 3], pts = []; for(let k = 0; k < cnt; k++) pts.push([D.rp[(off + k) * 2] / 2, D.rp[(off + k) * 2 + 1] / 2]);
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[0], pts[1], pts[2]) > 0.8; g++) pts.shift();                 // trace hooks at a road's ends (skeleton junction artefacts)
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]) > 0.8; g++) pts.pop();
      for(let g = 0, k = 1; g < 40 && k < pts.length - 1; ){ if(turn(pts[k - 1], pts[k], pts[k + 1]) > 1.45){ pts.splice(k, 1); k = Math.max(1, k - 1); g++; } else k++; }          // spikes and hairpins in the trace are junction artefacts, not roads
      if(pts.length < 2) continue; const sp = spline(pts); if(!sp || sp.X.length < 3) continue;
      const n = sp.X.length, X = Float32Array.from(sp.X), Z = Float32Array.from(sp.Z), raw = new Float32Array(n), h0 = new Float32Array(n), wet = new Uint8Array(n);
      for(let i = 0; i < n; i++){ raw[i] = rawH(X[i], Z[i]); wet[i] = raw[i] < 0.9 ? 1 : 0; h0[i] = wet[i] ? DECK : raw[i]; }
      let H = smoothAvg(h0, w >= 15 ? 7 : 4); H = smoothAvg(H, w >= 15 ? 4 : 2);                                           // wide roads are smoother (long ramps)
      const BR = new Uint8Array(n), SL = new Float32Array(n), GM = w >= 15 ? 0.11 : 0.14; for(let i = 1; i < n; i++) SL[i] = GM * Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
      const limit = A => { for(let i = 1; i < n; i++) A[i] = Math.max(A[i - 1] - SL[i], Math.min(A[i - 1] + SL[i], A[i])); for(let i = n - 2; i >= 0; i--) A[i] = Math.max(A[i + 1] - SL[i + 1], Math.min(A[i + 1] + SL[i + 1], A[i])); };
      limit(H); for(let i = 0; i < n; i++) if(wet[i]) H[i] = Math.max(H[i], DECK - 0.9); limit(H);
      for(let i = 0; i < n; i++) BR[i] = (wet[i] || (H[i] - raw[i]) > 2.6) ? 1 : 0;
      for(let i = 1; i < n - 1; i++) if(!BR[i] && BR[i - 1] && BR[i + 1]) BR[i] = 1;
      const TX = new Float32Array(n), TZ = new Float32Array(n); for(let i = 0; i < n; i++){ const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1; TX[i] = dx / l; TZ[i] = dz / l; }
      const rwy = cream === 2; if(rwy){ let s0 = 0; for(let i = 0; i < n; i++) s0 += raw[i]; const lv = Math.max(2.6, s0 / n); for(let i = 0; i < n; i++){ H[i] = lv; BR[i] = 0; } }       // a runway is perfectly level and never a bridge
      const g = rwy ? { w, hw: w / 2, lanes: 0, lw: 0, med: 0, sh: 0, barrier: false, cls: 5, path: false, rwy: true } : geoOf(w), edge = Object.assign({ id: EDGES.length, n, X, Z, H, TX, TZ, BR, cream, raw, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }, g);
      for(let i = 0; i < n; i++){ edge.x0 = Math.min(edge.x0, X[i]); edge.x1 = Math.max(edge.x1, X[i]); edge.z0 = Math.min(edge.z0, Z[i]); edge.z1 = Math.max(edge.z1, Z[i]); }
      EDGES.push(edge);
    }
    crossings();                                                                                          // carry the major road over the lesser one where they cross
    for(const edge of EDGES){ const reach = edge.hw + 16, n = edge.n, X = edge.X, Z = edge.Z;
      for(let i = 0; i < n - 1; i++){ const ax = Math.min(X[i], X[i + 1]) - reach, bx = Math.max(X[i], X[i + 1]) + reach, az = Math.min(Z[i], Z[i + 1]) - reach, bz = Math.max(Z[i], Z[i + 1]) + reach;
        for(let ci = Math.floor(ax / CELL); ci <= Math.floor(bx / CELL); ci++) for(let cj = Math.floor(az / CELL); cj <= Math.floor(bz / CELL); cj++){ const k = ci * 100003 + cj; let l = GRID.get(k); if(!l){ l = []; GRID.set(k, l); } l.push(edge.id, i); } } }
    return EDGES;
  }
  /* grade separation: where a road of width >= 15 m crosses a narrower one (or a cream highway crosses a non-cream one), the major road gets a +OVER m hump (flagged as bridge) over a stretch around the crossing */
  function crossings(){
    const big = EDGES.filter(e => e.w >= 15 && !e.rwy); if(!big.length) return; const cg = new Map(), cs = 64;
    for(const e of EDGES){ if(e.rwy) continue; for(let i = 0; i < e.n - 1; i++){ const mx = (e.X[i] + e.X[i + 1]) / 2, mz = (e.Z[i] + e.Z[i + 1]) / 2, k = Math.floor(mx / cs) * 100003 + Math.floor(mz / cs); let l = cg.get(k); if(!l){ l = []; cg.set(k, l); } l.push(e.id, i); } }
    const hump = new Map();
    for(const A of big){ for(let i = 0; i < A.n - 1; i++){ const mx = (A.X[i] + A.X[i + 1]) / 2, mz = (A.Z[i] + A.Z[i + 1]) / 2, cx = Math.floor(mx / cs), cz = Math.floor(mz / cs);
        for(let ci = cx - 1; ci <= cx + 1; ci++) for(let cj = cz - 1; cj <= cz + 1; cj++){ const l = cg.get(ci * 100003 + cj); if(!l) continue;
          for(let q = 0; q < l.length; q += 2){ const B = EDGES[l[q]], j = l[q + 1]; if(B === A || (B.w >= 15 && B.id < A.id)) continue; if(B.w >= A.w - 1 && !(A.cream && !B.cream) && B.w >= 15) continue;
            const ax = A.X[i], az = A.Z[i], bx = A.X[i + 1], bz = A.Z[i + 1], cx2 = B.X[j], cz2 = B.Z[j], dx2 = B.X[j + 1], dz2 = B.Z[j + 1], r = (bx - ax) * (dz2 - cz2) - (bz - az) * (dx2 - cx2); if(Math.abs(r) < 1e-6) continue;
            const t = ((cx2 - ax) * (dz2 - cz2) - (cz2 - az) * (dx2 - cx2)) / r, u = ((cx2 - ax) * (bz - az) - (cz2 - az) * (bx - ax)) / r; if(t < 0 || t > 1 || u < 0 || u > 1) continue;
            const ang = Math.abs((bx - ax) * (dx2 - cx2) + (bz - az) * (dz2 - cz2)) / (Math.hypot(bx - ax, bz - az) * Math.hypot(dx2 - cx2, dz2 - cz2) || 1); if(ang > 0.9) continue;      // nearly parallel = merging, not crossing
            let m = hump.get(A.id); if(!m){ m = []; hump.set(A.id, m); } m.push(i + t, B.hw + 14); } } } }
    for(const [id, list] of hump){ const A = EDGES[id], bump = new Float32Array(A.n);
      for(let q = 0; q < list.length; q += 2){ const c = list[q], half = list[q + 1];
        for(let i = Math.max(0, Math.floor(c - (half + 100) / SPACING) - 1); i <= Math.min(A.n - 1, Math.ceil(c + (half + 100) / SPACING) + 1); i++){ const d = Math.abs(i - c) * SPACING, f = 1 - sm(half, half + 96, d); if(f > bump[i]) bump[i] = f; } }
      for(let i = 0; i < A.n; i++) if(bump[i] > 0){ A.H[i] += OVER * bump[i]; if(bump[i] > 0.25) A.BR[i] = 1; } }
  }
  /* nearest road influence at (x, z): d = distance to the centre line, h = road surface height there, hw = half width; ground=true ignores bridge samples (the ground under an overpass belongs to the road beneath) */
  function corridor(x, z, ground){
    if(!GRID) return null; const l = GRID.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if(!l) return null; let best = null, bs = 1e9;
    for(let q = 0; q < l.length; q += 2){ const e = EDGES[l[q]], i = l[q + 1]; if(ground && (e.BR[i] || e.BR[i + 1])) continue; const ax = e.X[i], az = e.Z[i], dx = e.X[i + 1] - ax, dz = e.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz), sc = d - e.hw; if(sc < bs){ bs = sc; best = { d, h: e.H[i] + (e.H[i + 1] - e.H[i]) * t, hw: e.hw, w: e.w, cls: e.cls, br: e.BR[i] | e.BR[i + 1] }; } }
    return best;
  }
  const near = (x0, z0, x1, z1) => EDGES ? EDGES.filter(e => e.x1 + e.hw > x0 && e.x0 - e.hw < x1 && e.z1 + e.hw > z0 && e.z0 - e.hw < z1) : [];
  return { init, corridor, near, geoOf, get EDGES(){ return EDGES; }, DECK, SPACING, ready: () => !!EDGES };
});
