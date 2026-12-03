/* REALWORLD · terrain — the ground of WestCountry as a PURE function height(x, z) (metres). Nothing is stored or downloaded.
 * WestCountry is a large ISLAND (~4.6 × 3.9 km): a ragged coastline with beaches and bays, a flat downtown plateau with the airfield, lowland plains, a mountain spine across the north and foothill valleys (see "THE LAND" below).
 * Shared by the chunk worker, the main thread (walking) and the Node tests. Map units are metres: map (x, y) = world (x, z). */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWTerrain = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hh = (x, z) => { let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul((z | 0) + 0x7F4A7C15, 0x85EBCA6B)) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0; h ^= h >>> 15; return (h >>> 0) / 4294967296; };
  const vn = (x, z) => { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf), a = hh(xi, zi), b = hh(xi + 1, zi), c = hh(xi, zi + 1), d = hh(xi + 1, zi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const nat = (x, z) => 6 * (vn(x / 400 + 3.1, z / 400 + 7.7) - 0.5) + 2.2 * (vn(x / 130 + 11, z / 130 + 5) - 0.5) + 0.35 * (vn(x / 37 + 2, z / 37 + 9) - 0.5);
  /* THE LAND — an island in the sea (sea level SEA = 0 m). All of it is ONE pure function of (x, z), independent of how big the city is:
   *   · land(x, z): a domain-warped ellipse (centre ≈ (100, -650), radii ≈ 2300 × 1950 m) gives a ragged coast with bays and headlands; > 0 = land, 0 = shoreline. Offshore the seabed falls to -60 m.
   *   · beaches rise ~12 m over the first ~200 m inland, then the lowland plain (+12 m) with gentle rolling hills (±12 m).
   *   · DOWNTOWN PLATEAU: x -800 … 1700, z -300 … 300 is flat (12 m) with a 500 m melt-out, so the 13 landmark blocks, the University Quarter / Industrial Estate and the runway (x 800 … 1600) never meet a slope.
   *   · MOUNTAINS: a ridged-multifractal spine winds across the north of the island (distance to a polyline) plus a smaller massif in the south-west and highland noise with ridges radiating from the peaks, up to ~350 m,
   *     with crags on the flanks, snow above ~170 m; foothills melt into the plain and the city's lowlands.
   * height() is the walkable / drivable / flyable surface: the sea is a flat plane at SEA. land() is the raw ground incl. the seabed (colours, depth, "is this water"). */
  const SEA = 0, RWH = 12, FLATH = 12;
  function setup(){}                                                                           // (kept for older callers — the island no longer depends on the city's size)
  const RWY = { gap: 70, len: 800, hw: 20, shoulder: 10, blend: 100, x0: 800 };
  const rwy = () => ({ x0: RWY.x0, x1: RWY.x0 + RWY.len, z: 0, hw: RWY.hw, len: RWY.len });
  /* THE TAXIWAY: a 14 m taxiway parallel to the runway, 46 m south of its centre-line, running from the apron taxiway behind the airport terminal (the block east of the industrial estate) to the far end, with four links onto the runway. All on the flat plateau (12 m). */
  const TAXI = { z: 46, w: 14, x0: 806, x1: 1710, links: [860, 1150, 1450, 1690], apronZ1: 100 };   // x0 = just behind the row of parked planes; the apron taxiway runs south from the main one along x0..x0+14
  const ridge = (x, z) => { let a = 0.5, f = 1, t = 0, nrm = 0; for(let k = 0; k < 4; k++){ const c = Math.cos(0.62 * k), sn = Math.sin(0.62 * k), u = (x * c - z * sn) * f / 820, v = (x * sn + z * c) * f / 820, n = vn(u + 13.7 * k + 2, v + 5.3 * k + 9), r = 1 - Math.abs(2 * n - 1); t += a * Math.pow(r, 2.2); nrm += a; a *= 0.42; f *= 2.05; } return t / nrm; };   // each octave is rotated so the grid never shows
  const SPINE = [[-2700, -1500], [-2000, -2150], [-900, -2550], [300, -2750], [1500, -2450], [2400, -1800], [2650, -900]];
  function spineDist(x, z){ let best = 1e9; for(let i = 0; i < SPINE.length - 1; i++){ const a = SPINE[i], b = SPINE[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return best; }
  /* > 0 land, 0 shoreline, < 0 sea (in "fraction of the island radius") */
  function fieldOld(x, z){
    const damp = sm(350, 1300, Math.abs(x - 150)) * 0.8 + 0.2, n1 = (vn(x / 1100 + 3, z / 1100 + 8) - 0.5) * 2, n2 = (vn(x / 380 + 6, z / 380 + 2) - 0.5) * 2, n3 = (vn(x / 1100 + 14, z / 1100 + 1) - 0.5) * 2, n4 = (vn(x / 380 + 1, z / 380 + 9) - 0.5) * 2;
    const wx = x + (470 * n1 + 150 * n2) * damp, wz = z + (470 * n3 + 150 * n4) * damp;                        // a ragged coast everywhere except the straight bay shore in front of downtown
    const dx = Math.abs(wx - 150) / 2950, dz = Math.abs(wz + 1700) / 1980, r = Math.pow(Math.pow(dx, 3.2) + Math.pow(dz, 3.2), 1 / 3.2);   // a super-ellipse: a long, nearly straight south shore
    return (1 - r) * 0.56 + 0.12 * (vn(x / 640 + 9, z / 640 + 4) - 0.5) * 2 * damp + 0.04 * (vn(x / 180 + 2, z / 180 + 6) - 0.5) * 2 * damp;
  }
  function landOld(x, z){
    const L = fieldOld(x, z); if(L < 0) return -60 * sm(0, 0.14, -L) * (0.6 + 0.4 * vn(x / 300 + 1, z / 300 + 5)) - 1.2 * sm(0, 0.02, -L);
    const wx = x + 85 * (vn(x / 430 + 5, z / 430 + 9) - 0.5) * 2, wz = z + 85 * (vn(x / 430 + 21, z / 430 + 2) - 0.5) * 2;
    let h = 12 * Math.pow(sm(0, 0.05, L), 1.1);                                                                                                // beach → plain
    const inl = sm(0.04, 0.16, L);
    h += inl * (10 * ((vn(wx / 640 + 7, wz / 640 + 3) - 0.5) * 1.3 + (vn(wx / 240 + 1, wz / 240 + 8) - 0.5) * 0.7) * 1.15 + 2 * (vn(wx / 70 + 4, wz / 70 + 2) - 0.5) * 2);          // rolling lowland hills
    const sd = spineDist(x, z), rg = ridge(wx, wz), spine = 1 - sm(260, 1050, sd), hi = sm(0.5, 0.7, vn(x / 1150 + 31, z / 1150 + 17)), sw = 1 - sm(0, 560, Math.hypot(x + 2000, z + 400));   // spine, noise highlands, SW massif
    const m = Math.max(spine, hi * 0.85, sw * 0.95) * sm(0.1, 0.28, L);
    if(m > 0.002) h += m * (26 + 330 * Math.pow(rg, 1.1)) + m * Math.sqrt(rg) * 7 * (vn(wx / 46 + 3, wz / 46 + 11) - 0.5) * 2 + m * rg * 2.2 * (vn(wx / 16 + 8, wz / 16 + 1) - 0.5) * 2;
    const dx = Math.max(Math.abs(x - 450) - 1250, 0), dz = Math.max(Math.abs(z) - 300, 0), pw = (1 - sm(0, 520, Math.hypot(dx, dz))) * sm(0.012, 0.045, L);                // the flat downtown plateau
    if(pw > 0) h += (FLATH + 0.1 * nat(x, z) - h) * pw;
    if(x > RWY.x0 - 170 && x < RWY.x0 + RWY.len + 170 && Math.abs(z) < RWY.hw + RWY.shoulder + RWY.blend){
      const ex = Math.max(RWY.x0 - 60 - x, x - (RWY.x0 + RWY.len + 60), 0), ez = Math.max(Math.abs(z) - (RWY.hw + RWY.shoulder), 0); h = RWH + (h - RWH) * sm(0, RWY.blend, Math.hypot(ex, ez));   // the strip is level
    }
    return h;
  }

  /* ---------- BETA MAP: the state of Westnida (admin-only, see westnida-data.js / tools/make-westnida.py) ----------
   * Same pure-function contract as the old island; only the ground differs. Off unless RW_BETA is set before this file loads (boot.js / worker.js do that for an administrator who switched the beta map on).
   * The downtown plateau + runway keep their coordinates (the whole city engine is built around them): the plateau is "reclaimed" onto the mainland east of the airport, everything else is Westnida. */
  const GL = typeof self !== 'undefined' ? self : globalThis, LD = (GL.RW_BETA && GL.RWWestnida && GL.RWWestnida.on) ? GL.RWWestnida : (typeof module === 'object' && module.exports && GL.RW_BETA ? (() => { try{ return require('./westnida-data.js'); }catch(e){ return null; } })() : null);
  const HMAX = 190;                                                                                  // metres: the highest relief on the picture (Mount Cinder) — an estimate from hill shading
  function samp(arr, x, z, scale, bias){                                                              // bilinear sample of a byte grid in world metres
    const gx = (x - LD.ox) / LD.cell - 0.5, gz = (z - LD.oz) / LD.cell - 0.5, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const at = (a, b) => { a = a < 0 ? 0 : a >= LD.nx ? LD.nx - 1 : a; b = b < 0 ? 0 : b >= LD.nz ? LD.nz - 1 : b; return arr[b * LD.nx + a]; };
    return ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fz) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fz - bias) * scale;
  }
  const isLake = (x, z) => { const i = Math.round((x - LD.ox) / LD.cell - 0.5), j = Math.round((z - LD.oz) / LD.cell - 0.5); if(i < 0 || j < 0 || i >= LD.nx || j >= LD.nz) return false; const k = j * LD.nx + i; return ((LD.lk[k >> 3] >> (7 - (k & 7))) & 1) === 1; };
  function coastD(x, z){                                                                              // signed metres to the shore (+ inland), ragged, with the plateau reclaimed
    const wx = x + 26 * (vn(x / 95 + 3, z / 95 + 8) - 0.5) * 2, wz = z + 26 * (vn(x / 95 + 14, z / 95 + 1) - 0.5) * 2;
    return samp(LD.sd, wx, wz, 8, 128);
  }
  function landBetaRaw(x, z){
    const d = coastD(x, z);
    if(d <= 0){ if(isLake(x, z)) return -(1.5 + 5 * sm(0, 90, -d)); return -60 * sm(0, 380, -d) * (0.6 + 0.4 * vn(x / 300 + 1, z / 300 + 5)) - 1.2 * sm(0, 24, -d); }
    const wx = x + 85 * (vn(x / 430 + 5, z / 430 + 9) - 0.5) * 2, wz = z + 85 * (vn(x / 430 + 21, z / 430 + 2) - 0.5) * 2;
    let h = 12 * Math.pow(sm(0, 150, d), 1.1);
    h += sm(60, 330, d) * (6 * ((vn(wx / 640 + 7, wz / 640 + 3) - 0.5) * 1.3 + (vn(wx / 240 + 1, wz / 240 + 8) - 0.5) * 0.7) + 1.2 * (vn(wx / 70 + 4, wz / 70 + 2) - 0.5) * 2);
    const rl = samp(LD.rel, x, z, 1 / 255, 0), m = sm(0.2, 0.75, rl) * sm(120, 650, d);       // only the strongly shaded country rises: the counties' lowlands stay gentle
    if(m > 0.002){ const rg = ridge(wx, wz); h += m * (HMAX * Math.pow(rl, 1.15) * (0.55 + 0.45 * rg)) + m * rg * 6 * (vn(wx / 46 + 3, wz / 46 + 11) - 0.5) * 2 + m * 1.6 * (vn(wx / 16 + 8, wz / 16 + 1) - 0.5) * 2; }
    return h;
  }
    /* BETA: western hamlets at the picture's named places + dirt trails between them (deterministic, pure — every client and worker builds the same). */
  const NOTOWN = /Lake|Mount|Slough|Bay|Keys|Airport|Boomtown|Quarry|Sands$|Beach/;
  const PLAT = (x, z, m) => Math.abs(x - 450) < 1500 + (m || 0) && Math.abs(z) < 560 + (m || 0);
  const okSite = (x, z) => { const h = landRaw(x, z); return h > 3 && h < 95 && slope(x, z) < 0.09 && !PLAT(x, z, 60); };
  let TWN = null, TRL = null;
  function towns(){
    if(TWN) return TWN; TWN = [];
    LD.regions.forEach((r, ri) => { if(r.k !== 'place' || NOTOWN.test(r.n)) return; let c = null;
      for(let k = 0; k < 40 && !c; k++){ const a = hh(ri, 900 + k) * 6.283, d = k === 0 ? 0 : Math.sqrt(hh(ri, 950 + k)) * r.r * 0.8, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; if(okSite(x, z) && okSite(x + 30, z) && okSite(x - 30, z)) c = { x, z }; }
      if(c) TWN.push({ n: r.n, x: c.x, z: c.z, r: r.r, i: ri }); });
    return TWN;
  }
  function hamlets(LM){
    const KINDS = ['saloon', 'cabin', 'barn', 'church', 'watertower', 'cabin', 'windmill', 'cabin', 'saloon', 'barn'];
    towns().forEach(t => { const th = hh(t.i, 11) * Math.PI, ux = Math.cos(th), uz = Math.sin(th), n = Math.max(3, Math.min(6, Math.round(t.r / 90))); let placed = 0;
      for(let q = 0; q < n * 2 + 2 && placed < n * 2; q++){ const i = Math.floor(q / 2) - Math.floor(n / 2), side = q % 2 ? 1 : -1, along = i * 15 + (hh(t.i, 20 + q) - 0.5) * 4, off = side * (8.5 + hh(t.i, 40 + q) * 2.5), x = t.x + ux * along - uz * off, z = t.z + uz * along + ux * off;
        if(!okSite(x, z)) continue; if(LM.some(m => Math.hypot(m.x - x, m.z - z) < 11)) continue; const type = KINDS[(q + t.i) % KINDS.length];
        LM.push({ type, x, z, y: landRaw(x, z), yaw: Math.atan2(uz, ux) + (side > 0 ? -Math.PI / 2 : Math.PI / 2), town: t.n }); placed++; }
      if(t.n === 'Hangtown' || t.n === 'Cactus Flats') { const x = t.x + ux * 60, z = t.z + uz * 60; if(okSite(x, z) && !LM.some(m => Math.hypot(m.x - x, m.z - z) < 11)) LM.push({ type: 'derrick', x, z, y: landRaw(x, z), yaw: 0, town: t.n }); } });
    LD.regions.forEach((r, ri) => { if(!/Quarry|Springs/.test(r.n)) return; for(let k = 0; k < 4; k++){ const a = hh(ri, 300 + k) * 6.283, d = 30 + hh(ri, 310 + k) * 160, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; if(okSite(x, z) && !LM.some(m => Math.hypot(m.x - x, m.z - z) < 24)) LM.push({ type: 'derrick', x, z, y: landRaw(x, z), yaw: a, town: r.n }); } });
    return LM;
  }
  function trails(){
    if(TRL) return TRL; TRL = []; if(!BETA) return TRL; const N = towns().map(t => ({ x: t.x, z: t.z })); N.push({ x: 450, z: -640 }, { x: 450, z: 640 }, { x: 1900, z: 0 }, { x: -1000, z: 0 });      // the city's own edges are the hubs
    towns().forEach(t => { const th = hh(t.i, 11) * Math.PI, ux = Math.cos(th), uz = Math.sin(th), run = []; for(let a = -80; a <= 80; a += 16){ const x = t.x + ux * a, z = t.z + uz * a; if(landRaw(x, z) > 2 && !PLAT(x, z, 0)) run.push([x, z]); else if(run.length > 2){ TRL.push(run.slice()); run.length = 0; } else run.length = 0; } if(run.length > 2) TRL.push(run); });      // every town's main street (the buildings face it)
    const seen = new Set(), edges = [];
    N.forEach((a, ia) => { N.map((b, ib) => ({ ib, d: Math.hypot(a.x - b.x, a.z - b.z) })).filter(e => e.ib !== ia).sort((u, v) => u.d - v.d).slice(0, 2).forEach(e => { const key = Math.min(ia, e.ib) + '-' + Math.max(ia, e.ib); if(!seen.has(key) && e.d < 3600){ seen.add(key); edges.push([a, N[e.ib]]); } }); });
    edges.forEach(([a, b]) => { const len = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(2, Math.round(len / 18)); let run = [], bad = 0; const runs = [];
      for(let k = 0; k <= steps; k++){ const t = k / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, h = landRaw(x, z), ok = h > 2 && h < 140 && slope(x, z) < 0.32 && !PLAT(x, z, 0);
        if(ok) run.push([x, z]); else { bad++; if(run.length > 2) runs.push(run); run = []; } }
      if(run.length > 2) runs.push(run); if(bad / (steps + 1) < 0.3) runs.forEach(r => TRL.push(r)); });
    return TRL;
  }

  /* the road network levels the ground along itself (cut and fill) so every road sits on a proper platform; bridges and open water are left alone */
  let RDM;
  function roadsMod(){ if(RDM !== undefined) return RDM; RDM = null; try{ RDM = GL.RWRoads || (typeof module === 'object' && module.exports ? require('./roads.js') : null); }catch(e){ RDM = null; } if(RDM && RDM.init) RDM.init(landBetaRaw); return RDM; }
  function landBeta(x, z){
    const h = landBetaRaw(x, z); if(h < -0.3) return h; const R = roadsMod(); if(!R) return h; const c = R.corridor(x, z); if(!c || c.br) return h;
    const w = 1 - sm(c.hw + 1.5, c.hw + 14, c.d); return w > 0 ? h + (c.h - 0.02 - h) * w : h;
  }

  /* BETA: where a player appears — on the lowland road nearest the middle of the big city on the east side, facing along it */
  let SPN = null;
  function spawn(){
    if(SPN) return SPN; const R = roadsMod(); let best = null, bd = 1e12; const TX = 590, TZ = -440;
    if(R && R.EDGES) R.EDGES.forEach(e => { if(e.cls < 1) return; for(let i = 2; i < e.n - 2; i++){ if(e.BR[i]) continue; const h = e.H[i]; if(h < 3 || h > 60) continue; const d = Math.hypot(e.X[i] - TX, e.Z[i] - TZ); if(d < bd){ bd = d; best = { e, i }; } } });
    if(best){ const e = best.e, k = best.i; SPN = { x: e.X[k] + e.TZ[k] * 3, z: e.Z[k] - e.TX[k] * 3, yaw: Math.atan2(e.TX[k], -e.TZ[k]) }; } else SPN = { x: 0, z: 0, yaw: 0 };
    return SPN;
  }
  const field = LD ? ((x, z) => Math.max(-0.14, Math.min(0.56, coastD(x, z) / 3500))) : fieldOld, landRaw = LD ? landBeta : landOld, BETA = !!LD;
  /* THE PIER: a wooden pier runs out from the beach south of downtown (walkable: it is part of the ground, 0.9 m above the sea). Found once by scanning for the shore at x = 300. */
  let PIER = null;
  function pier(){ if(!PIER){ let z = 200; while(landRaw(300, z) > 0.2 && z < 3200) z += 2; PIER = { x0: 295, x1: 305, z0: z - 18, z1: z + 64, cx: 300, shore: z }; } return PIER; }
  const onPier = (x, z) => { const p = pier(); return x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1; };
  const land = (x, z) => { const h = landRaw(x, z); return h < 0.9 && onPier(x, z) ? 0.9 : h; };
  const height = (x, z) => Math.max(land(x, z), SEA);
  const isWater = (x, z) => land(x, z) < SEA + 0.12;
  const depth = (x, z) => Math.max(0, SEA - land(x, z));
  /* steepness = rise over run (0 flat, 1 = 45°) */
  const slope = (x, z) => { const e = 1.5; return Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e); };
  /* LANDMARKS (deterministic, found by scanning the terrain once): the lighthouse on the north-east headland, the radio mast on the highest peak, cabins scattered on the foothills.
   * chunkgen builds them into the chunk that holds their anchor point. */
  let LM = null;
  function landmarks(){
    if(LM) return LM; LM = [];
    if(BETA) return LM;                                                                             // the empty Westnida map: no landmarks yet
    if(BETA){ let peak = null; for(let x = LD.ox; x < LD.ox + LD.nx * LD.cell; x += 64) for(let z = LD.oz; z < LD.oz + LD.nz * LD.cell; z += 64){ const h = landRaw(x, z), sc = h - 260 * slope(x, z); if(!peak || sc > peak.sc) peak = { x, z, h, sc }; } LM.push({ type: 'mast', x: peak.x, z: peak.z, y: peak.h });
      let n = 0; for(let k = 0; k < 6000 && n < 12; k++){ const x = LD.ox + hh(k, 77) * LD.nx * LD.cell, z = LD.oz + hh(k, 91) * LD.nz * LD.cell, h = landRaw(x, z); if(h < 22 || h > 90 || slope(x, z) > 0.07 || Math.hypot(x - 450, z) < 2500) continue; if(LM.some(m => m.type === 'cabin' && Math.hypot(m.x - x, m.z - z) < 120)) continue; LM.push({ type: 'cabin', x, z, y: h, yaw: Math.PI / 4 }); n++; } return hamlets(LM); }
    const CX = 150, CZ = -1700;
    let best = null; for(let a = -80; a <= 10; a += 1.5){ const r = a * Math.PI / 180; let rr = 600; while(rr < 4200 && landRaw(CX + Math.cos(r) * rr, CZ + Math.sin(r) * rr * 0.85) > 0.5) rr += 8; if(!best || rr > best.rr) best = { rr, r }; }
    { const x = CX + Math.cos(best.r) * (best.rr - 34), z = CZ + Math.sin(best.r) * (best.rr - 34) * 0.85; LM.push({ type: 'lighthouse', x, z, y: land(x, z) }); }
    let peak = null; for(let x = -2300; x <= 2300; x += 40) for(let z = -2200; z <= 200; z += 40){ const h = landRaw(x, z), sc = h - 260 * slope(x, z); if(!peak || sc > peak.sc) peak = { x, z, h, sc }; } LM.push({ type: 'mast', x: peak.x, z: peak.z, y: peak.h });
    let n = 0; for(let k = 0; k < 4000 && n < 9; k++){ const x = -2000 + hh(k, 77) * 4000, z = -1900 + hh(k, 91) * 1900, h = landRaw(x, z); if(h < 26 || h > 80 || slope(x, z) > 0.07) continue; if(LM.some(m => m.type === 'cabin' && Math.hypot(m.x - x, m.z - z) < 90)) continue; LM.push({ type: 'cabin', x, z, y: h, yaw: Math.PI / 4 }); n++; }
    return LM;
  }
  return { setup, height, land, isWater, depth, slope, nat, vn, hh, sm, rwy, RWY, TAXI, SEA, field, spineDist, ridge, pier, onPier, landmarks, beta: BETA, spawn: () => BETA ? spawn() : null, roadsMod: () => BETA ? roadsMod() : null, trails, towns: () => BETA ? towns() : [] };
});
