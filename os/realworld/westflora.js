/* REALWORLD · westflora — the plants and street furniture of Westnida's towns. PURE (chunk worker + Node tests).
 *
 * Everything is derived from the CURRENT roads and the CURRENT building placement (like westbuild / westlife), so redrawing the roads re-plants the streets by itself:
 *   STREETS   palm avenues downtown, broadleaf / oak / palm street trees in the suburbs on the pavement strip, a lamp post every ~40 m (arm over the road), hydrants, benches + bins downtown, bus shelters
 *   JUNCTIONS signal poles with mast arms at the approach of every signalised junction (the same junctions westlife.js runs the lights on); the live red / amber / green lenses are drawn by game.js
 *   YARDS     foundation shrubs, a front-yard and a back-yard tree, flower beds, hedges, grass tufts and a mailbox at the end of every driveway; bins / benches at shops
 * Nothing is planted on a road, inside a building, on a driveway or in the water. Positions come from hashes of ids / rounded coordinates, so a chunk always grows the same garden.
 *   chunk(ex, K, x0, z0, lod): PUT(kind, x, z, scale, seed, yaw, tilt, radius), K = the kind ids (chunkgen's KIND)         signalHeads(arm): world positions of the three lenses of each head */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./terrain.js'), require('./westbuild.js'));
  else root.RWWestFlora = factory(root.RWTerrain, root.RWWestBuild);
})(typeof self !== 'undefined' ? self : this, function(T, WB){
  const { rnd, hh, clamp, sm } = WB, CH = WB.CH, TAU = Math.PI * 2;
  const yawOf = (dx, dz) => Math.atan2(dz, dx);                                      // props: local +x -> world (cos yaw, sin yaw)
  /* ------------------------------------------------------------------ signalised junctions (shared with westlife.js by definition: 4+ arms, >= 2 streets of class >= 2) ------------------------------------------------------------------ */
  let SIG = null, SIG_E = null;
  const JP = 7;
  function signalNodes(){
    const R = WB._internal.getR(); if(!R || !R.NODES) return []; if(SIG && SIG_E === R.EDGES) return SIG; SIG_E = R.EDGES; SIG = [];
    for(const nd of R.NODES){ if(nd.mem.length < 2) continue; let k = 0, major = 0; const arms = [];
      for(const m of nd.mem){ const e = R.EDGES[m.e]; if(!e || e.rwy) continue; const mid = m.s > 0.6 && m.s < e.n - 1.6, i = clamp(Math.round(m.s), 0, e.n - 1); k += mid ? 2 : 1; if(e.cls >= 2) major++;
        const dirs = mid ? [1, -1] : [m.s <= 0.6 ? 1 : -1]; for(const d of dirs){ const j = clamp(i + d * 3, 0, e.n - 1), dx = e.X[j] - nd.x, dz = e.Z[j] - nd.z, l = Math.hypot(dx, dz) || 1; arms.push({ ox: dx / l, oz: dz / l, hw: e.W[i] / 2, cls: e.cls, e: e.id }); } }
      const real = typeof self !== 'undefined' && self.RWWestnida ? self.RWWestnida.signals : typeof require === 'function' ? require('./westnida-data.js').signals : null;
      if(real && real.length ? k >= 3 && major >= 1 && real.some(s => Math.abs(s[0] - nd.x) < 30 && Math.abs(s[1] - nd.z) < 30) : k >= 4 && major >= 2){ const ax = arms[0] ? [arms[0].ox, arms[0].oz] : [1, 0]; SIG.push({ nd, arms, ax }); } }
    return SIG;
  }
  /* an arm's pole / mast: the pole stands at the kerb JP + 3 m before the junction, to the right of the approaching traffic; the mast reaches back over the lanes; heads face the approaching cars */
  function signalPlace(sn, arm){
    const hx = -arm.ox, hz = -arm.oz, rx = -hz, rz = hx;                               // incoming heading (towards the node) and its right
    const px = sn.nd.x + arm.ox * (JP + 3) + rx * (arm.hw + 1.1), pz = sn.nd.z + arm.oz * (JP + 3) + rz * (arm.hw + 1.1);
    let x = px, z = pz; for(let t = 0; t < 8 && WB.clearance(x, z) < 0.5; t++){ x += rx * 0.8; z += rz * 0.8; }          // nudged off any asphalt (junction pads) so the pole and its live lenses always agree
    return { x, z, yaw: yawOf(rx, rz), hx, hz, rx, rz };                         // local +x = the right of the approach, local -x (the mast) = over the road, local +z = back along the approach (heads face it)
  }
  /* world position of each lens of the two heads: [head][lens 0 red, 1 amber, 2 green] -> [x, y(rel. to ground), z] */
  function signalHeads(pl){
    const c = Math.cos(pl.yaw), s = Math.sin(pl.yaw), heads = [[-1.0, 5.15], [-3.0, 5.5]], out = [];
    for(const h of heads){ const l = []; for(let k = 0; k < 3; k++){ const lx = h[0], ly = h[1] - 0.04 - k * 0.3, lz = 0.28; l.push([pl.x + lx * c - lz * s, ly, pl.z + lx * s + lz * c]); } out.push(l); }
    return out;
  }
  /* the paved drives around a chunk (3 x 3 chunks of buildings), cached until the roads change: nothing — wild trees included — is planted on one */
  const DC = new Map();
  function drivePts(cx, cz){ const key = cx * 100003 + cz, rev = WB._internal.REVN(), hit = DC.get(key); if(hit && hit.rev === rev) return hit.pts; const pts = []; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) for(const F of WB.all(a, b)){ const dr = WB.driveway(F); if(dr) for(const p of dr.pts) pts.push([p[0], p[1], dr.w / 2 + 0.6]); } DC.set(key, { rev, pts }); if(DC.size > 400) DC.delete(DC.keys().next().value); return pts; }
  function nearDrive(x, z, r){ for(const p of drivePts(Math.floor(x / CH), Math.floor(z / CH))){ const d = (x - p[0]) ** 2 + (z - p[1]) ** 2, R = p[2] + (r || 0); if(d < R * R) return true; } return false; }
  /* ------------------------------------------------------------------ the chunk ------------------------------------------------------------------ */
  function chunk(ex, K, x0, z0, lod){
    if(lod > 1 || !WB.footprints().length) return;
    /* collision: trunks, poles and bins are solid (radius, height), shrubs / flowers / grass / hedges / benches are walk-through */
    const COL = k => (k === K.tree || k === K.oak || k === K.palm || k === K.palm2) ? [0.35, 7] : k === K.lamp ? [0.15, 7] : k === K.signal ? [0.25, 5] : k === K.bin ? [0.3, 1] : k === K.hydrant ? [0.2, 0.8] : k === K.mailbox ? [0.2, 1.2] : [0, 0];
    const PUT = (kind, x, z, sc, seed, yaw) => { const c = COL(kind); ex.put(kind, x, z, sc, seed, yaw, c[0], c[1]); }; const I = WB._internal.roadIndex(); if(!I) return; const cx = Math.floor(x0 / CH), cz = Math.floor(z0 / CH), x1 = x0 + CH, z1 = z0 + CH;
    const here = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1, ok = (x, z, pad) => T.land(x, z) > 0.5 && WB.clearance(x, z) > (pad || 0.7) && !WB.inside(x, z, 0.8);
    const near = []; for(let a = cx - 1; a <= cx + 1; a++) for(let b = cz - 1; b <= cz + 1; b++) for(const F of WB.all(a, b)) near.push(F);
    const onDrive = (x, z, r) => nearDrive(x, z, r);
    /* ---------------- streets ---------------- */
    const C = I.CELL;
    for(let a = Math.floor(x0 / C); a <= Math.floor((x1 - 0.01) / C); a++) for(let b = Math.floor(z0 / C); b <= Math.floor((z1 - 0.01) / C); b++){ const l = I.g.get(a * 100003 + b); if(!l) continue;
      for(let q = 0; q < l.length; q += 2){ const e = I.E[l[q]], i = l[q + 1]; if(e.cls < 1 || e.cls > 3 || e.rwy || e.PAD[i] || e.PAD[Math.min(e.n - 1, i + 1)] || e.PAD[Math.max(0, i - 1)] || i < 2 || i > e.n - 3) continue; const sx = e.X[i], sz = e.Z[i]; if(!here(sx, sz)) continue;
        const ub = WB.urbanAmt(sx, sz), dn = WB.density(sx, sz); if(ub < 0.3 && dn < 0.06) continue; const key = hh(l[q], 31), ph = (i + key) % 30, hw = e.W[i] / 2, walk = e.geo ? e.geo.walk : 1.5, tx = e.TX[i], tz = e.TZ[i], nx = -tz, nz = tx;
        for(const side of [-1, 1]){ const kb = hh(l[q] * 3 + i, side + 7), off = hw + (walk > 0.8 ? walk * 0.55 : 1.8), x = sx + nx * side * off, z = sz + nz * side * off, outx = nx * side, outz = nz * side;
          /* trees: every 24 m on one side, alternating */
          if(ph % 3 === 0 && ((i >> 1) + (side > 0 ? 1 : 0)) % 2 === 0 && ok(x, z, 0.4) && !onDrive(x, z, 2.2)){ const r = rnd(kb, 1), downtown = dn > 0.22 && ub > 0.5; const kind = downtown ? (r < 0.6 ? K.palm2 : K.tree) : (r < 0.34 ? K.oak : r < 0.68 ? K.tree : K.palm); PUT(kind, x, z, 0.85 + rnd(kb, 2) * 0.35, rnd(kb, 3), rnd(kb, 4) * TAU, 0.3, 0.5); }
          /* lamp posts: every ~40 m on the other side, arm over the road */
          else if(ph % 5 === 1 && ((i >> 1) + (side > 0 ? 0 : 1)) % 2 === 0){ const lx = sx + nx * side * (hw + 0.7), lz = sz + nz * side * (hw + 0.7); if(ok(lx, lz, 0.3) && !onDrive(lx, lz, 0.8)) PUT(K.lamp, lx, lz, 1, rnd(kb, 5), yawOf(-outx, -outz), 0, 0.3); }
          if(dn > 0.1 && ph === 7 && side === 1){ const hx = sx + nx * side * (hw + 0.5), hz = sz + nz * side * (hw + 0.5); if(ok(hx, hz, 0.2) && !onDrive(hx, hz, 0.8)) PUT(K.hydrant, hx, hz, 1, rnd(kb, 6), rnd(kb, 7) * TAU, 0, 0.2); }
          if(dn > 0.28 && ph === 11 && side === -1){ const bx = sx + nx * side * (hw + (walk > 0.8 ? walk * 0.75 : 1.4)), bz = sz + nz * side * (hw + (walk > 0.8 ? walk * 0.75 : 1.4)); if(ok(bx, bz, 0.3) && !onDrive(bx, bz, 1.2)){ const y = Math.atan2(-outx, outz); if(rnd(kb, 8) < 0.5){ PUT(K.bench, bx, bz, 1, rnd(kb, 9), y, 0, 0.8); PUT(K.bin, bx + (-outz) * 1.4, bz + outx * 1.4, 1, rnd(kb, 10), 0, 0, 0.3); } else PUT(K.bin, bx, bz, 1, rnd(kb, 10), 0, 0, 0.3); } }
          if(e.cls >= 2 && ub > 0.45 && ph === 19 && side === 1 && (key & 3) === 0){ const bx = sx + nx * side * (hw + 2.4), bz = sz + nz * side * (hw + 2.4); if(ok(bx, bz, 1.2) && !onDrive(bx, bz, 3)) PUT(K.busstop, bx, bz, 1, 0.1, Math.atan2(-outx, outz), 0, 2.4); } } } }
    /* ---------------- signalised junctions ---------------- */
    for(const sn of signalNodes()){ if(!here(sn.nd.x, sn.nd.z)) continue; for(const arm of sn.arms){ if(arm.cls < 1) continue; const pl = signalPlace(sn, arm); let px = pl.x, pz = pl.z; if(WB.clearance(px, pz) < 0.4 || T.land(px, pz) < 0.5 || WB.inside(px, pz, 0.5)) continue; PUT(K.signal, px, pz, 1, 0.5, pl.yaw, 0, 0.3); } }
    /* ---------------- yards ---------------- */
    for(const F of near){ if(!here(F.x, F.z) || F.poly) continue; const pl = WB.place(F); if(pl.hidden) continue; const d = WB.describe(F), kind = d.kind; if(kind === 'shed' || kind === 'tower' || kind === 'podium' || kind === 'block' || kind === 'hangar' || kind === 'terminal') continue;
      const id = F.id, c = Math.cos(pl.yaw), s = Math.sin(pl.yaw), P = (u, v) => [pl.X + c * u - s * v, pl.Z + s * u + c * v], r = k => rnd(id, 400 + k), dr = WB.driveway(F), du = dr ? dr.u : 0, house = kind === 'house' || kind === 'cabin' || kind === 'farm', w = pl.w, dp = pl.d, dnF = F.dens;
      const put = (kd, u, v, sc, sd, yaw, rad, pad) => { const p = P(u, v); if(!ok(p[0], p[1], pad === undefined ? 1.6 : pad) || onDrive(p[0], p[1], 0.5)) return false; if(WB.inside(p[0], p[1], 0.6, F)) return false; PUT(kd, p[0], p[1], sc, sd, yaw, kd === K.tree || kd === K.oak ? 0.3 : 0, rad || 0); return true; };
      if(house){
        for(const sd of [-1, 1]){ if(Math.abs(sd * w * 0.36 - du) > 2.4 || !dr) put(K.bush, sd * w * 0.38, dp / 2 + 0.75, 0.75 + r(sd + 3) * 0.5, r(sd + 5), r(sd + 7) * TAU, 0, 0.8); }
        if(r(1) < 0.55) put(r(2) < 0.5 ? K.oak : K.tree, (du > 0 ? -1 : 1) * w * (0.2 + 0.2 * r(3)), dp / 2 + 3.6 + r(4) * 2.4, 0.8 + r(5) * 0.35, r(6), r(7) * TAU, 0.6, 3.8);
        if(r(8) < 0.7) put(r(9) < 0.35 ? K.palm : r(9) < 0.7 ? K.tree : K.oak, (r(10) - 0.5) * w * 0.8, -dp / 2 - 3.4 - r(11) * 4, 0.8 + r(12) * 0.4, r(13), r(14) * TAU, 0.6, 3);
        if(r(15) < 0.45) put(K.flowers, (du > 0 ? -1 : 1) * w * 0.15, dp / 2 + 1.5, 1.5, r(16), r(17) * TAU, 0, 1);
        for(let k = 0; k < 7; k++){ const u = (r(20 + k) - 0.5) * (w + 4), v = dp / 2 + 1.8 + r(30 + k) * 3.6; put(K.grass, u, v, 1.7 + r(40 + k) * 0.9, r(50 + k), r(60 + k) * TAU, 0, 1.2); }
        if(dnF < 0.22 && r(70) < 0.5){ for(const sd of [-1, 1]){ if(r(71 + sd) < 0.6) put(K.hedge, sd * (w / 2 + 3.4), -dp * 0.1, 1, r(75), pl.yaw + Math.PI / 2, 0.6, 1.2); } }
        if(dr && dr.pts.length > 1){ const e = dr.pts[dr.pts.length - 1], b = dr.pts[Math.max(0, dr.pts.length - 2)], dx = e[0] - b[0], dz = e[1] - b[1], dl = Math.hypot(dx, dz) || 1, mx = e[0] - dx / dl * 1.3 + (-dz / dl) * (dr.w / 2 + 1.4), mz = e[1] - dz / dl * 1.3 + (dx / dl) * (dr.w / 2 + 1.4); if(r(80) < 0.8 && ok(mx, mz, 0.8) && !WB.inside(mx, mz, 0.4, F)) PUT(K.mailbox, mx, mz, 1, r(81), Math.atan2(dx, -dz) + Math.PI, 0, 0.2); }
      } else if(kind === 'shop' || kind === 'apt'){
        if(r(1) < 0.5) put(K.bin, w / 2 - 0.7, dp / 2 + 0.7, 1, r(2), r(3) * TAU, 0.3, 0.8); if(r(4) < 0.18) put(K.bench, -w * 0.3, dp / 2 + 1.2, 1, r(5), pl.yaw + Math.PI, 0.8, 1.2);
        for(const sd of [-1, 1]) if(kind === 'apt' && r(6 + sd) < 0.7) put(K.bush, sd * w * 0.4, dp / 2 + 0.8, 0.8, r(8), r(9) * TAU, 0.8, 0.8);
      } else if(kind === 'industrial' || kind === 'bigbox' || kind === 'farm'){
        if(r(1) < 0.7) for(let k = 0; k < 3; k++) put(K.hedge, (k - 1) * 4.4, dp / 2 + 7.5, 1, r(2 + k), pl.yaw, 0.6, 1.5);
        if(r(10) < 0.6) put(K.tree, -w / 2 - 3, (r(11) - 0.5) * dp, 1, r(12), r(13) * TAU, 0.6, 3);
      } }
  }
  return { nearDrive, chunk, signalNodes, signalPlace, signalHeads };
});
