/* REALWORLD · roads — the BETA map's road network (pure; every client and worker builds the same).
 * Source: the roads traced from the reference picture by tools/make-westnida.py (westnida-data.js: rp = points, rm = [class, offset, count] per road). Each road is ONE long curve:
 * the traced points are smoothed with a Catmull-Rom spline into ~8 m samples, so roads sweep through the landscape instead of going node to node.
 * Classes: 0 county route (1+1 lanes) · 1 highway (2+2) · 2 interstate (3+3 with a concrete median).
 * Heights: the road follows the ground with a smoothed grade; over water or deep valleys it becomes a bridge (deck ≥ 5 m, piers). Terrain is levelled along the road (corridor()), so the surface always sits on a proper platform.
 * API: init(rawHeight) · corridor(x, z) → { d, h, hw, cls } | null · EDGES (samples X,Z,H,TX,TZ,BR) · geo(cls) · near(x0,z0,x1,z1) → edges whose bounds touch the box. */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else { (root.RealWorld = root.RealWorld || {}).Roads = factory(); root.RWRoads = root.RealWorld.Roads; } })(typeof self !== 'undefined' ? self : this, function(){
  const G = typeof self !== 'undefined' ? self : globalThis;
  const GEO = [
    { name: 'county route', lanes: 1, lane: 3.5, med: 0.5, sh: 1.4 },
    { name: 'highway', lanes: 2, lane: 3.6, med: 1.0, sh: 2.1 },
    { name: 'interstate', lanes: 3, lane: 3.7, med: 4.4, sh: 3.2 }
  ];
  GEO.forEach(g => { g.hw = g.lanes * g.lane + g.med / 2 + g.sh; g.barrier = g.med > 3; });
  const geo = c => GEO[c] || GEO[0], SPACING = 8, DECK = 5.6, CELL = 48;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const PLAT = (x, z, m) => Math.abs(x - 450) < 1500 + m && Math.abs(z) < 560 + m;                     // the city engine's downtown plateau keeps its own streets
  let EDGES = null, GRID = null, BOX = null;
  function dataOf(){ return G.RWWestnida || (() => { try{ return require('./westnida-data.js'); }catch(e){ return null; } })(); }
  function catmull(P){                                                                                // centripetal Catmull-Rom (Barry–Goldman): passes through every traced point, never loops or overshoots at a tight corner
    const out = []; const n = P.length; if(n < 2) return P.slice();
    const lerp = (a, b, ta, tb, t) => { const d = tb - ta || 1e-6, u = (t - ta) / d; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
    for(let i = 0; i < n - 1; i++){
      const p1 = P[i], p2 = P[i + 1]; let p0 = P[Math.max(0, i - 1)], p3 = P[Math.min(n - 1, i + 2)]; if(i === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]]; if(i === n - 2) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const d = (a, b) => Math.sqrt(Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]))), t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), k = Math.max(1, Math.round(L / 2.5));
      for(let s = 0; s < k; s++){ const t = t1 + (t2 - t1) * s / k, A1 = lerp(p0, p1, t0, t1, t), A2 = lerp(p1, p2, t1, t2, t), A3 = lerp(p2, p3, t2, t3, t), B1 = lerp(A1, A2, t0, t2, t), B2 = lerp(A2, A3, t1, t3, t); out.push(lerp(B1, B2, t1, t2, t)); }
    }
    out.push(P[n - 1].slice()); return resample(out, SPACING);
  }
  function resample(P, step){                                                                           // even spacing along the curve (arc length), so every road sample is ~SPACING m apart
    const out = [P[0].slice()]; let acc = 0, need = step;
    for(let i = 1; i < P.length; i++){ let ax = P[i - 1][0], az = P[i - 1][1]; const bx = P[i][0], bz = P[i][1]; let L = Math.hypot(bx - ax, bz - az);
      while(acc + L >= need){ const t = (need - acc) / L; ax += (bx - ax) * t; az += (bz - az) * t; out.push([ax, az]); L = Math.hypot(bx - ax, bz - az); acc = 0; need = step; }
      acc += L; }
    const last = P[P.length - 1]; if(Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > step * 0.3) out.push(last.slice()); return out;
  }
  function smoothAvg(a, r){ const o = new Float32Array(a.length); for(let i = 0; i < a.length; i++){ let s = 0, c = 0; for(let k = -r; k <= r; k++){ const j = i + k; if(j < 0 || j >= a.length) continue; s += a[j]; c++; } o[i] = s / c; } return o; }
  function init(rawH){
    if(EDGES) return EDGES; const D = dataOf(); EDGES = []; GRID = new Map(); BOX = { x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }; if(!D || !D.rm) return EDGES;
    const nE = D.rm.length / 3;
    for(let e = 0; e < nE; e++){
      const cls = D.rm[e * 3], off = D.rm[e * 3 + 1], cnt = D.rm[e * 3 + 2], pts = []; for(let k = 0; k < cnt; k++) pts.push([D.rp[(off + k) * 2], D.rp[(off + k) * 2 + 1]]);
      const turn = (a, b, c) => { const u = Math.atan2(b[0] - a[0], b[1] - a[1]), v = Math.atan2(c[0] - b[0], c[1] - b[1]); let d = Math.abs(u - v); if(d > Math.PI) d = 2 * Math.PI - d; return d; };
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[0], pts[1], pts[2]) > 0.8; g++) pts.shift();                 // trace hooks at a road's ends (skeleton junction artefacts)
      for(let g = 0; g < 3 && pts.length > 4 && turn(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]) > 0.8; g++) pts.pop();
      for(let g = 0, k = 1; g < 40 && k < pts.length - 1; ){ if(turn(pts[k - 1], pts[k], pts[k + 1]) > 1.45){ pts.splice(k, 1); k = Math.max(1, k - 1); g++; } else k++; }          // spikes and hairpins in the trace are junction artefacts, not roads
      const sm0 = catmull(pts), runs = []; let run = [];                                                // split where the road would run through the city engine's downtown
      for(const p of sm0){ if(PLAT(p[0], p[1], 140)){ if(run.length > 2) runs.push(run); run = []; } else run.push(p); } if(run.length > 2) runs.push(run);
      for(const r of runs){
        const n = r.length, X = new Float32Array(n), Z = new Float32Array(n), raw = new Float32Array(n), h0 = new Float32Array(n), wet = new Uint8Array(n);
        for(let i = 0; i < n; i++){ X[i] = r[i][0]; Z[i] = r[i][1]; raw[i] = rawH(X[i], Z[i]); wet[i] = raw[i] < 0.9 ? 1 : 0; h0[i] = wet[i] ? DECK : raw[i]; }
        let H = smoothAvg(h0, 6); H = smoothAvg(H, 4);                                                  // gentle grade: ~100 m ramps onto bridges
        const BR = new Uint8Array(n), Hf = new Float32Array(n), SL = new Float32Array(n); for(let i = 1; i < n; i++) SL[i] = 0.13 * Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);                       // a road never climbs more than 13 %: where the ground is steeper the road cuts and fills (and bridges valleys)
        const limit = A => { for(let i = 1; i < n; i++) A[i] = Math.max(A[i - 1] - SL[i], Math.min(A[i - 1] + SL[i], A[i])); for(let i = n - 2; i >= 0; i--) A[i] = Math.max(A[i + 1] - SL[i + 1], Math.min(A[i + 1] + SL[i + 1], A[i])); };
        limit(H); for(let i = 0; i < n; i++) if(wet[i]) H[i] = Math.max(H[i], DECK - 0.9); limit(H);
        for(let i = 0; i < n; i++){ const h = H[i]; Hf[i] = h; BR[i] = (wet[i] || (h - raw[i]) > 2.6) ? 1 : 0; }
        for(let i = 1; i < n - 1; i++) if(!BR[i] && BR[i - 1] && BR[i + 1]) BR[i] = 1;                    // no 1-sample gaps in a bridge
        const TX = new Float32Array(n), TZ = new Float32Array(n);
        for(let i = 0; i < n; i++){ const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let dx = X[b] - X[a], dz = Z[b] - Z[a]; const l = Math.hypot(dx, dz) || 1; TX[i] = dx / l; TZ[i] = dz / l; }
        const edge = { id: EDGES.length, cls, n, X, Z, H: Hf, TX, TZ, BR, hw: geo(cls).hw, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 };
        for(let i = 0; i < n; i++){ edge.x0 = Math.min(edge.x0, X[i]); edge.x1 = Math.max(edge.x1, X[i]); edge.z0 = Math.min(edge.z0, Z[i]); edge.z1 = Math.max(edge.z1, Z[i]); }
        EDGES.push(edge); BOX.x0 = Math.min(BOX.x0, edge.x0); BOX.z0 = Math.min(BOX.z0, edge.z0); BOX.x1 = Math.max(BOX.x1, edge.x1); BOX.z1 = Math.max(BOX.z1, edge.z1);
        const reach = edge.hw + 16;
        for(let i = 0; i < n - 1; i++){ const ax = Math.min(X[i], X[i + 1]) - reach, bx = Math.max(X[i], X[i + 1]) + reach, az = Math.min(Z[i], Z[i + 1]) - reach, bz = Math.max(Z[i], Z[i + 1]) + reach;
          for(let ci = Math.floor(ax / CELL); ci <= Math.floor(bx / CELL); ci++) for(let cj = Math.floor(az / CELL); cj <= Math.floor(bz / CELL); cj++){ const k = ci * 100003 + cj; let l = GRID.get(k); if(!l){ l = []; GRID.set(k, l); } l.push(edge.id * 65536 + i); } }
      }
    }
    return EDGES;
  }
  /* nearest road influence at (x, z): d = distance to the centre line, h = road surface height there, hw = half width of the road (null when no road is near) */
  function corridor(x, z){
    if(!GRID) return null; const l = GRID.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if(!l) return null; let best = null, bs = 1e9;
    for(let q = 0; q < l.length; q++){ const e = EDGES[l[q] >> 16], i = l[q] & 65535, ax = e.X[i], az = e.Z[i], dx = e.X[i + 1] - ax, dz = e.Z[i + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz), sc = d - e.hw; if(sc < bs){ bs = sc; best = { d, h: e.H[i] + (e.H[i + 1] - e.H[i]) * t, hw: e.hw, cls: e.cls, br: e.BR[i] }; } }
    return best;
  }
  const near = (x0, z0, x1, z1) => EDGES ? EDGES.filter(e => e.x1 + e.hw > x0 && e.x0 - e.hw < x1 && e.z1 + e.hw > z0 && e.z0 - e.hw < z1) : [];
  return { init, corridor, near, geo, GEO, get EDGES(){ return EDGES; }, DECK, SPACING, ready: () => !!EDGES };
});
