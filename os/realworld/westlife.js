/* REALWORLD · westlife — the people and cars of the beta map (Westnida). PURE (browser + Node tests); no timetable, no stored state.
 *
 * Everything is derived from the CURRENT road network and the CURRENT building placement every time, so editing the roads (moving, rotating, reconnecting) never needs a rebuild:
 *   · PARKED CARS  at the kerb of ordinary streets (more in built-up areas), in the driveway in front of every house / shop (in the direction its front now faces), and in rows in front of
 *                  stores, offices and factories. Positions come from hash(rounded position) + road / building geometry, so they stay put while the roads around them stay put,
 *                  and re-seat themselves when a road moves (a car that would end up on a building or off the verge is simply not made).
 *   · TRAFFIC      cars that drive along the real road edges in the right-hand lane, slowing for bends, for the car in front (and for you), choosing a new road at every junction.
 *   · PEDESTRIANS  people walking the pavements (the verge on tracks), turning corners at junctions, more of them where the buildings are dense.
 * Only what is near the player exists (a few dozen of each); the rest of the island costs nothing. Rendering is done by game.js through the same instanced buffers as the old townspeople:
 *   step(dt, px, pz)  ·  fill(px, pz, npcRange, carRange, putPerson, putCar)  ·  cols() (people on foot collide with the cars)  ·  bodies() (cars collide with them)  ·  count() */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./terrain.js'), require('./westbuild.js'));
  else (root.RealWorld = root.RealWorld || {}).Life = root.RWLife = factory(root.RWTerrain, root.RWWestBuild);
})(typeof self !== 'undefined' ? self : this, function(T, WB){
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, TAU = Math.PI * 2, SP = 8, { rnd, hh } = WB;
  const R = () => (WB._internal.getR && WB._internal.getR());
  let seedN = 1; const rand = () => { seedN = (seedN * 1664525 + 1013904223) >>> 0; return seedN / 4294967296; };
  const hsl = (h, s, l) => { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0) * 255, f(8) * 255, f(4) * 255]; };
  const pack = c => Math.round(c[0]) * 65536 + Math.round(c[1]) * 256 + Math.round(c[2]);
  const yawOf = (fx, fz) => Math.atan2(fx, -fz);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  /* sample an edge at fractional index s: position, tangent, half width, height */
  function at(e, s){ const i = clamp(Math.floor(s), 0, e.n - 2), t = clamp(s - i, 0, 1), j = i + 1; const tx = e.TX[i] + (e.TX[j] - e.TX[i]) * t, tz = e.TZ[i] + (e.TZ[j] - e.TZ[i]) * t, tl = Math.hypot(tx, tz) || 1;
    return { x: e.X[i] + (e.X[j] - e.X[i]) * t, z: e.Z[i] + (e.Z[j] - e.Z[i]) * t, h: e.H[i] + (e.H[j] - e.H[i]) * t, tx: tx / tl, tz: tz / tl, hw: (e.W[i] + (e.W[j] - e.W[i]) * t) / 2, pad: e.PAD[i] | e.PAD[j], br: e.BR[i] | e.BR[j] }; }
  const turnAt = (e, s) => { const a = Math.max(0, Math.floor(s) - 1), b = Math.min(e.n - 1, Math.floor(s) + 2); return Math.abs(wrap(Math.atan2(e.TZ[b], e.TX[b]) - Math.atan2(e.TZ[a], e.TX[a]))) / Math.max(1, b - a); };   // radians per sample

  /* ---------------------------------------------------------------- road topology: which node sits at an edge end, which side streets join mid-edge ---------------------------------------------------------------- */
  let ENDN = null, MIDS = null, TOPO_E = null;
  function topo(Rr){ if(TOPO_E === Rr.EDGES) return; TOPO_E = Rr.EDGES; ENDN = new Map(); MIDS = new Map();
    Rr.NODES.forEach(nd => { if(nd.mem.length < 2) return; nd.mem.forEach(m => { const e = Rr.EDGES[m.e]; if(!e) return; if(m.s <= 0.6) ENDN.set(e.id * 2, nd); else if(m.s >= e.n - 1.6) ENDN.set(e.id * 2 + 1, nd); else { let l = MIDS.get(e.id); if(!l) MIDS.set(e.id, l = []); l.push({ s: m.s, nd }); } }); });
    MIDS.forEach(l => l.sort((a, b) => a.s - b.s)); }
  const nodeAtEnd = (Rr, e, dirSign) => { topo(Rr); return ENDN.get(e.id * 2 + (dirSign > 0 ? 1 : 0)) || null; };
  /* the ways on from a node, as { e, s, d (+1 / -1 along that edge), fx, fz (exit heading), turn (+ = right, - = left, from a heading), w } — never back onto the edge we came from */
  function exits(Rr, nd, from, fx, fz, wantCls, straightBias){
    const opts = []; for(const m of nd.mem){ const ne = Rr.EDGES[m.e]; if(!ne || ne === from || ne.rwy || ne.n < 3) continue; if(wantCls && (ne.cls < wantCls[0] || ne.cls > wantCls[1])) continue;
      const mid = m.s > 0.6 && m.s < ne.n - 1.6, dirs = mid ? [1, -1] : [m.s <= 0.6 ? 1 : -1];
      for(const d of dirs){ const i = clamp(Math.round(m.s), 0, ne.n - 1), tx = ne.TX[i] * d, tz = ne.TZ[i] * d, dot = tx * fx + tz * fz, cross = fx * tz - fz * tx; opts.push({ e: ne, s: m.s <= 0.6 ? 0 : m.s >= ne.n - 1.6 ? ne.n - 1 : m.s, d, fx: tx, fz: tz, turn: cross, w: Math.max(0.05, 0.35 + dot * straightBias + 0.3) }); } }
    return opts; }
  function pickExit(opts){ if(!opts.length) return null; let tot = 0; opts.forEach(o => { tot += o.w; }); let r = rand() * tot; for(const o of opts){ r -= o.w; if(r <= 0) return o; } return opts[0]; }
  /* a car's lane for a turn: right-hand traffic — lane 0 is next to the centre line, the highest lane is the kerb lane: turn right from the kerb lane, left from the inner lane */
  const laneFor = (e, turn, cur) => { const L = e.geo && e.geo.lanes > 1 ? e.geo.lanes : 1; if(L === 1) return 0; return turn > 0.35 ? L - 1 : turn < -0.35 ? 0 : Math.min(cur, L - 1); };

  /* ---------------------------------------------------------------- pedestrians ---------------------------------------------------------------- */
  const peds = [], cars = []; let parked = [], parkedAt = { x: 1e9, z: 1e9, rev: -1 }, pcols = null, pcolsAt = -1, tAcc = 0, ccols = null, pbodies = [];
  function spawnPoint(px, pz, r0, r1){ const a = rand() * TAU, r = r0 + rand() * (r1 - r0); return [px + Math.cos(a) * r, pz + Math.sin(a) * r]; }
  function trySpawnPed(px, pz){
    const [x, z] = spawnPoint(px, pz, 25, 125), dn = WB.density(x, z); if(rand() > 0.15 + dn * 3.2) return false;
    const n = WB.nearest(x, z, 26, 0, 3); if(!n || n.cls < 1 && rand() > 0.12) return false; const Rr = R(), e = Rr.EDGES[n.ei]; if(!e || e.rwy || e.n < 3 || e.cls > 3) return false;
    peds.push({ e, s: n.i + n.t, dir: rand() < 0.5 ? 1 : -1, side: rand() < 0.5 ? 1 : -1, v: 1.1 + rand() * 0.7, ph: rand() * 6, hue: Math.floor(rand() * 360), seed: Math.floor(rand() * 1e6), wait: 0, x, z, y: 0, yaw: 0, mv: 0 }); return true;
  }
  function stepPed(p, dt, px, pz, pyaw){
    const e = p.e, a = at(e, p.s), walk = e.geo ? e.geo.walk : 0, off = p.side * (a.hw + (walk > 0.3 ? walk * 0.55 : -0.2 - Math.min(0.3, a.hw * 0.2))), nx = -a.tz, nz = a.tx;
    const fx = a.tx * p.dir, fz = a.tz * p.dir; let v = p.v; const dx = px - p.x, dz = pz - p.z, dd = Math.hypot(dx, dz); if(dd < 1.8 && (dx * fx + dz * fz) > 0) v = 0;          // someone (you) stands in the way
    p.s += p.dir * v * dt / SP; const na = at(e, clamp(p.s, 0, e.n - 1));
    if(p.s >= e.n - 1 || p.s <= 0){ const nd = nodeAtEnd(R(), e, p.dir), h = nd ? pickExit(exits(R(), nd, e, a.tx * p.dir, a.tz * p.dir, [0, 3], 0.9)) : null; if(h){ p.e = h.e; p.s = h.s; p.dir = h.d; if(rand() < 0.5) p.side = -p.side; } else { p.dir = -p.dir; p.s = clamp(p.s, 0.01, e.n - 1.01); p.side = -p.side; } }
    const tx = na.x + (-na.tz) * off, tz = na.z + na.tx * off; const mx = tx - p.x, mz = tz - p.z; p.x = p.init ? p.x + mx * Math.min(1, dt * 8) : tx; p.z = p.init ? p.z + mz * Math.min(1, dt * 8) : tz; p.init = 1; p.y = na.h + (na.br ? 0 : 0.12);
    const ty = yawOf(fx, fz); p.yaw = p.yawInit ? p.yaw + wrap(ty - p.yaw) * Math.min(1, dt * 6) : ty; p.yawInit = 1; p.mv = clamp(v / 4, 0, 1.3); p.ph += dt * v * 2.4;
  }

  /* ---------------------------------------------------------------- traffic ---------------------------------------------------------------- */
  const CAR = { hl: 2.35, hw: 0.95 };
  const cruise = cls => cls >= 4 ? 25 : cls === 3 ? 17 : cls === 2 ? 12.5 : 9;
  function trySpawnCar(px, pz){
    const [x, z] = spawnPoint(px, pz, 80, 200); if(PH && inCone(x, z, px, pz)) return false; const n = WB.nearest(x, z, 40, 1, 4); if(!n || n.hw < 2.5) return false; const Rr = R(), e = Rr.EDGES[n.ei]; if(!e || e.rwy || e.n < 4) return false; const a = at(e, n.i + n.t); if(a.pad) return false;
    const dn = WB.density(a.x, a.z); if(rand() > 0.35 + dn * 2.4) return false; const dir = rand() < 0.5 ? 1 : -1, lane = e.geo && e.geo.lanes > 1 ? Math.floor(rand() * e.geo.lanes) : 0, c = { e, s: n.i + n.t, dir, lane, v: cruise(e.cls) * (0.4 + rand() * 0.5), vm: 0.82 + rand() * 0.3, seed: Math.floor(rand() * 1e6), x: a.x, z: a.z, y: a.h, yaw: yawOf(a.tx * dir, a.tz * dir), pitch: 0, roll: 0, stuck: 0 };
    for(const o of cars) if(Math.hypot(o.x - c.x, o.z - c.z) < 12) return false; if(Math.hypot(c.x - px, c.z - pz) < 70) return false; if(PH){ if(!spawnPhysical(c)) return false; c.body = { s: c.d, hl: c.m.drive.len / 2, hw: c.m.drive.wid / 2 }; } cars.push(c); return true;
  }
  /* TRAFFIC RULES (right-hand traffic): drive in the right lane of your direction; slow for bends and for the car in front; choose your exit before a junction, take the kerb lane to turn right and the
   * inner lane to turn left, slow down for the turn; at a junction of 3+ roads give way to (1) cars already inside it, (2) the through road at a T, (3) the higher road class, (4) the car on your right
   * (equal class); stop 7 m short of the junction, never wait more than 6 s (then edge out, so no deadlock); no U-turns except at a dead end; side streets are turned into from the main road. */
  /* TRAFFIC LIGHTS: a junction of 4+ arms with at least two real streets (class >= 2) is signalised — two phases (the roads that run along the first arm's axis, and the cross roads),
   * 14 s green, 3 s amber, 2 s all-red, offset per junction so they do not all change together. Cars stop at the line on red (and on amber when they can brake), then go. */
  let simT = 0; const CYC = 38, GREEN = 14, AMBER = 3, REDALL = 2;
  function signalised(Rr, nd){ if(nd._sig !== undefined) return nd._sig; let k = 0, major = 0, ax = null; for(const m of nd.mem){ const e = Rr.EDGES[m.e]; if(!e || e.rwy) continue; const mid = m.s > 0.6 && m.s < e.n - 1.6; k += mid ? 2 : 1; if(e.cls >= 2) major++; if(!ax){ const i = clamp(Math.round(m.s), 0, e.n - 1); ax = [e.TX[i], e.TZ[i]]; } } nd._ax = ax; nd._off = (hh(nd.id, 77) % 1000) / 1000 * CYC; const real = typeof self !== 'undefined' && self.RWWestnida ? self.RWWestnida.signals : typeof require === 'function' ? require('./westnida-data.js').signals : null;
    return nd._sig = real && real.length ? k >= 3 && major >= 1 && real.some(s => Math.abs(s[0] - nd.x) < 30 && Math.abs(s[1] - nd.z) < 30) : k >= 4 && major >= 2; }          // Westnida: only where the export has signals
  function lightFor(nd, fx, fz){ const ph = Math.abs(fx * nd._ax[0] + fz * nd._ax[1]) > 0.7 ? 0 : 1, t = ((simT + nd._off) % CYC + CYC) % CYC, a = ph * (GREEN + AMBER + REDALL), u = ((t - a) % CYC + CYC) % CYC; return u < GREEN ? 'G' : u < GREEN + AMBER ? 'Y' : 'R'; }
  const JUNC_PAD = 7, SEE = 26;
  const arms = (Rr, nd) => { if(nd._arms !== undefined) return nd._arms; let k = 0; for(const m of nd.mem){ const e = Rr.EDGES[m.e]; if(!e || e.rwy) continue; k += (m.s > 0.6 && m.s < e.n - 1.6) ? 2 : 1; } return nd._arms = k; };          // a road passing through a T counts as two arms
  function nodeAhead(c){ const Rr = R(), e = c.e, nd = nodeAtEnd(Rr, e, c.dir); if(!nd) return null; return { nd, dist: Math.max(0, (c.dir > 0 ? e.n - 1 - c.s : c.s) * SP), mid: false }; }
  function midAhead(c){ const l = MIDS.get(c.e.id); if(!l) return null; for(let k = c.dir > 0 ? 0 : l.length - 1; k >= 0 && k < l.length; k += c.dir){ const m = l[k], d = (m.s - c.s) * c.dir; if(d > 0.15) return { nd: m.nd, dist: d * SP, s: m.s, mid: true }; } return null; }
  /* who is at / inside / approaching each junction this frame */
  function indexNodes(all){ const occ = new Map(); const put = (nd, c, dist, role) => { let l = occ.get(nd.id); if(!l) occ.set(nd.id, l = []); l.push({ c, dist, role }); };
    for(const c of all){ const na = nodeAhead(c); c._na = na; c._ma = midAhead(c); if(na && na.dist < SEE) put(na.nd, c, na.dist, 'end'); if(c._ma && c._ma.dist < SEE) put(c._ma.nd, c, c._ma.dist, 'thru'); if(c.inNode && c.inDist < 11) put(c.inNode, c, -1, 'in'); } return occ; }
  function mustYield(c, nd, role, dist, occ){
    if(arms(R(), nd) < 3 || c.go > 0) return false; const l = occ.get(nd.id); if(!l) return false; const a = c._fx, b = c._fz, lit = signalised(R(), nd);
    for(const o of l){ if(o.c === c) continue; const oc = o.c, inside = o.role === 'in', near = inside || (o.dist < 17 && (oc.v > 0.4 || o.dist < 9)); if(!near) continue;
      if(inside) return true; if(lit) continue;                                                                  // on a signal the light decides, not the priority rules
      if(role === 'end' && o.role === 'thru' && nd.kind === 'T') return true;                                  // the side street gives way to the through road
      if(role === 'thru') { if(o.role === 'end' && nd.kind === 'T') continue; }
      if(oc.e.cls > c.e.cls) return true; if(oc.e.cls < c.e.cls) continue;
      const rx = -b, rz = a, rel = (oc.x - c.x) * rx + (oc.z - c.z) * rz; if(rel > 1.2 && oc.e !== c.e) return true;   // equal roads: give way to the car on your right
    } return false; }
  /* is there a car within ~9 m of where we would enter the next road (same direction)? */
  const exitBlocked = (all, c, nx) => { for(const o of all){ if(o === c || o.e !== nx.e || o.dir !== nx.d) continue; if(Math.abs(o.s - nx.s) * SP < 9) return true; } return false; };
  function stepCar(c, dt, all, px, pz, occ){
    const Rr = R(), e = c.e, a = at(e, c.s), g = e.geo || { lanes: 1, lw: 3.4, med: 0 }, fx = a.tx * c.dir, fz = a.tz * c.dir; c._fx = fx; c._fz = fz; if(c.go > 0) c.go -= dt; if(c.inNode) c.inDist += c.v * dt; if(c.inDist > 11) c.inNode = null;
    const laneOff = (g.med || 0) / 2 + (g.lw || 3.4) * (c.lane + 0.5), off = c.dir * Math.min(laneOff, Math.max(1.2, a.hw - 0.9));
    let vt = cruise(e.cls) * c.vm; const R2 = (SP / Math.max(1e-3, turnAt(e, c.s))); vt = Math.min(vt, Math.sqrt(3.2 * Math.max(6, R2)) + 2);
    /* the junction at the end of this road: choose the way on early, get into the right lane, slow for the turn, give way */
    const na = c._na, ma = c._ma; let yielding = false;
    if(na && na.dist < 44 && na.nd.mem.length >= 2){ if(!c.next || c.next.from !== e){ const op = exits(Rr, na.nd, e, fx, fz, [1, 4], 1.4); const x = pickExit(op); c.next = x ? Object.assign(x, { from: e }) : { from: e, none: true }; }
      const nx = c.next; if(nx && !nx.none){ c.lane = laneFor(e, nx.turn, c.lane); const sharp = Math.abs(nx.turn); if(na.dist < 26) vt = Math.min(vt, sharp > 0.5 ? 5.5 : sharp > 0.2 ? 8 : 12); }
      else if(nx && nx.none && na.dist < 20) vt = Math.min(vt, 4);                                                          // dead end: creep up and turn round
      if(arms(Rr, na.nd) >= 3 && na.dist < SEE && mustYield(c, na.nd, 'end', na.dist, occ)){ yielding = true; vt = Math.min(vt, Math.max(0, (na.dist - JUNC_PAD) * 0.45)); }
      if(signalised(Rr, na.nd) && na.dist < 38){ const st = lightFor(na.nd, fx, fz), room = na.dist - JUNC_PAD, need = c.v * c.v / 9; if(st === 'R' || (st === 'Y' && need <= room + 1)){ if(na.dist > JUNC_PAD - 2){ yielding = true; vt = Math.min(vt, Math.max(0, room * 0.45)); } } } }
    if(ma && ma.dist < 40 && !(c.skipMid === ma.nd.id)){ if(!c.midFor || c.midFor !== ma.nd.id + ':' + e.id){ c.midFor = ma.nd.id + ':' + e.id; c.turnX = null; if(rand() < 0.2){ const op = exits(Rr, ma.nd, e, fx, fz, [1, 3], 0.2).filter(o => Math.abs(o.s - (o.d > 0 ? 0 : o.e.n - 1)) < 1); const x = pickExit(op); if(x) c.turnX = Object.assign(x, { s0: ma.s }); } }
      if(c.turnX){ c.lane = laneFor(e, c.turnX.turn, c.lane); if(ma.dist < 24) vt = Math.min(vt, Math.abs(c.turnX.turn) > 0.5 ? 5.5 : 9); if(arms(Rr, ma.nd) >= 3 && ma.dist < SEE && c.turnX.turn < -0.35 && mustYield(c, ma.nd, 'thru', ma.dist, occ)){ yielding = true; vt = Math.min(vt, Math.max(0, (ma.dist - JUNC_PAD) * 0.45)); } } }
    const chk = (ox, oz, vo) => { const dx = ox - c.x, dz = oz - c.z, f = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx); if(f > 0 && f < 34 && side < 2.4){ const gap = f - 2 * CAR.hl; vt = Math.min(vt, Math.max(0, (gap - 1.5) * 0.7 + vo * 0.6)); if(gap < 3.2) vt = 0; } };
    for(const o of all) if(o !== c) chk(o.x, o.z, o.v); chk(px, pz, 0);
    const acc = vt > c.v ? 2.2 : 6.5; c.v += clamp(vt - c.v, -acc * dt, acc * dt); if(c.v < 0.2 && vt === 0) c.stuck += dt; else c.stuck = 0; if(yielding && c.v < 0.5){ c.hold = (c.hold || 0) + dt; if(c.hold > 6){ c.go = 4; c.hold = 0; } } else if(!yielding) c.hold = 0;
    const prevS = c.s; c.s += c.dir * c.v * dt / SP;
    if(c.turnX && (prevS - c.turnX.s0) * (c.s - c.turnX.s0) <= 0){ const x = c.turnX, nd = ma && ma.nd; c.turnX = null; c.e = x.e; c.s = x.s; c.dir = x.d; c.lane = laneFor(x.e, x.turn, c.lane); c.inNode = nd || null; c.inDist = 0; c.next = null; c.skipMid = null; }
    else if(c.s >= e.n - 1 || c.s <= 0){ const nx = c.next && c.next.from === e && !c.next.none ? c.next : null, nd = nodeAtEnd(Rr, e, c.dir);
      if(nx && exitBlocked(all, c, nx)){ c.s = clamp(c.s, 0.02, e.n - 1.02); c.v = 0; }                          // the road ahead is full right up to the junction: wait on this side (no spill-back into the box)
      else if(nx){ c.e = nx.e; c.s = nx.s; c.dir = nx.d; c.lane = laneFor(nx.e, nx.turn, c.lane); c.inNode = nd; c.inDist = 0; }
      else { c.dir = -c.dir; c.s = clamp(c.s, 0.01, e.n - 1.01); c.lane = 0; } c.next = null; c.turnX = null; c.midFor = null; }
    const na2 = at(c.e, clamp(c.s, 0, c.e.n - 1)), ng = c.e.geo || g, lo = c.dir * Math.min((ng.med || 0) / 2 + (ng.lw || 3.4) * (clamp(c.lane, 0, Math.max(0, (ng.lanes || 1) - 1)) + 0.5), Math.max(1.2, na2.hw - 0.9)), tx = na2.x + (-na2.tz) * lo, tz = na2.z + na2.tx * lo;
    const px0 = c.x, pz0 = c.z; c.x = c.init ? c.x + (tx - c.x) * Math.min(1, dt * 7) : tx; c.z = c.init ? c.z + (tz - c.z) * Math.min(1, dt * 7) : tz; c.init = 1; c.y = na2.h;
    if(Math.hypot(c.x - px0, c.z - pz0) > 0.02){ const ty = yawOf(c.x - px0, c.z - pz0); c.yaw = c.yawInit ? c.yaw + wrap(ty - c.yaw) * Math.min(1, dt * 7) : ty; c.yawInit = 1; }
    const k0 = at(c.e, clamp(c.s - 0.6, 0, c.e.n - 1)), k1 = at(c.e, clamp(c.s + 0.6, 0, c.e.n - 1)); c.pitch = clamp(Math.atan2((k1.h - k0.h) * c.dir, SP * 1.2) * 0.9, -0.3, 0.3);
  }

  /* ---------------------------------------------------------------- parked cars (pure functions of roads + buildings) ---------------------------------------------------------------- */
  function kerbCars(px, pz, rad, out){
    const I = WB._internal.roadIndex(); if(!I) return; const C = I.CELL;
    for(let a = Math.floor((px - rad) / C); a <= Math.floor((px + rad) / C); a++) for(let b = Math.floor((pz - rad) / C); b <= Math.floor((pz + rad) / C); b++){ const l = I.g.get(a * 100003 + b); if(!l) continue;
      for(let q = 0; q < l.length; q += 2){ const e = I.E[l[q]], i = l[q + 1]; if(e.cls < 1 || e.cls > 2 || e.rwy || e.PAD[i] || i < 3 || i > e.n - 4) continue; const sx = e.X[i], sz = e.Z[i]; if((sx - px) ** 2 + (sz - pz) ** 2 > rad * rad) continue;
        const key = hh(Math.round(sx * 0.5), Math.round(sz * 0.5)), dn = WB.density(sx, sz); if(dn < 0.02 && (key & 15) > 0) continue; if(rnd(key, 1) > 0.05 + dn * 1.7) continue;
        const side = rnd(key, 2) < 0.5 ? -1 : 1, hw = e.W[i] / 2, off = side * (hw - 1.15), nx = -e.TZ[i], nz = e.TX[i], x = sx + nx * off, z = sz + nz * off, dir = side > 0 ? 1 : -1;
        if(WB.inside(x, z, 1.2)) continue; if(e.W[i] < 6.2) continue; { const o = WB.nearest(x, z, 20, undefined, undefined, l[q]); if(o && o.c < 1.0) continue; } out.push({ x, y: e.H[i], z, yaw: yawOf(e.TX[i] * dir, e.TZ[i] * dir) + (rnd(key, 3) - 0.5) * 0.05, seed: key % 100000 }); } }
  }
  function lotCars(F, out){
    const pl = WB.place(F); if(pl.hidden) return; const d = WB.describe(F); if(F.poly) return; if(F._pkRev === pl && F._pk){ out.push(...F._pk); return; }
    const list = [], k = d.kind, key = F.id, N = pl.N, tx = -N[1], tz = N[0], yawN = yawOf(N[0], N[1]), push = (x, z, yaw, sd) => { if(WB.clearance(x, z) < 1.4) return; if(WB.inside(x, z, 1.0)) return; list.push({ x, y: T.height(x, z), z, yaw, seed: sd }); };
    if(k === 'house' || k === 'cabin' || k === 'farm' || k === 'shop' || k === 'apt'){ const dr = WB.driveway(F);
      if(dr && dr.pts.length > 2 && rnd(key, 50) <= (k === 'house' ? 0.62 : 0.4)){ let acc = 0, i = 1; while(i < dr.pts.length - 1 && acc < 3.6){ acc += Math.hypot(dr.pts[i][0] - dr.pts[i - 1][0], dr.pts[i][1] - dr.pts[i - 1][1]); i++; } const a = dr.pts[i - 1], b = dr.pts[i], x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, fl = rnd(key, 70) < 0.5 ? 1 : -1; const ox = x - pl.X, oz = z - pl.Z, uu = ox * Math.cos(pl.yaw) + oz * Math.sin(pl.yaw), vv = -ox * Math.sin(pl.yaw) + oz * Math.cos(pl.yaw), ownHit = Math.abs(uu) <= pl.w / 2 + 1.0 && Math.abs(vv) <= pl.d / 2 + 1.0; if(!ownHit && !WB.inside(x, z, 0.9, F) && WB.clearance(x, z) > 0.4){ list.push({ x, y: T.height(x, z), z, yaw: yawOf((b[0] - a[0]) * fl, (b[1] - a[1]) * fl), seed: hh(key, 80) % 100000 }); } F._pk = list; F._pkRev = pl; out.push(...list); return; }
      const n = k === 'apt' ? 2 : 1; for(let j = 0; j < n; j++){ if(rnd(key, 50 + j) > (k === 'house' ? 0.62 : 0.4)) continue; const u = (rnd(key, 60 + j) < 0.5 ? -1 : 1) * pl.w * (0.18 + 0.12 * j), dist = pl.d / 2 + 3.4 + j * 0.2; push(pl.X + N[0] * dist + tx * u, pl.Z + N[1] * dist + tz * u, yawN + (rnd(key, 70 + j) < 0.5 ? 0 : Math.PI) + (rnd(key, 71) - 0.5) * 0.06, hh(key, 80 + j) % 100000); } }
    else if(k === 'bigbox' || k === 'industrial' || k === 'block' || k === 'tower' || k === 'podium' || k === 'terminal'){ const rows = Math.min(3, 1 + Math.floor(F.area / 2500)), per = Math.min(16, Math.floor(pl.w / 3.3)); for(let r = 0; r < rows; r++) for(let j = 0; j < per; j++){ if(rnd(key, 100 + r * 20 + j) > 0.5) continue; const u = (j - (per - 1) / 2) * 3.3, dist = pl.d / 2 + 6 + r * 6.4; push(pl.X + N[0] * dist + tx * u, pl.Z + N[1] * dist + tz * u, yawN + Math.PI / 2 * (rnd(key, 300 + j) < 0.5 ? 0 : 0) + (rnd(key, 400 + j) < 0.5 ? 0 : Math.PI) + Math.PI / 2 * 0, hh(key, 500 + r * 20 + j) % 100000); } }
    F._pk = list; F._pkRev = pl; out.push(...list);
  }
  function refreshParked(px, pz){
    if(Math.hypot(px - parkedAt.x, pz - parkedAt.z) < 25 && parkedAt.rev === WB._internal.REVN()) return; parkedAt = { x: px, z: pz, rev: WB._internal.REVN() }; const out = [], rad = 230;
    kerbCars(px, pz, rad, out); const CH = WB.CH; for(let a = Math.floor((px - rad) / CH); a <= Math.floor((px + rad) / CH); a++) for(let b = Math.floor((pz - rad) / CH); b <= Math.floor((pz + rad) / CH); b++) for(const F of WB.all(a, b)) if((F.x - px) ** 2 + (F.z - pz) ** 2 < rad * rad) lotCars(F, out);
    parked = out; pcols = null; pbodies = null;
  }

  /* ================================================================ PHYSICAL TRAFFIC ================================================================
   * With attach({ Drive, Traffic, model, world, extra }) (game.js does it) every traffic car is a REAL car: the same tyre / suspension / collision physics (drive.js) as the one you drive, steered by
   * the same driver (traffic.js: lane keeping, IDM following, braking for bends) — so cars cannot teleport, slide through each other or ignore you; they bump you, you bump them, they can spin out.
   * What this file adds is the ROAD LAYER on top: a PLAN (the roads it will take, chosen at junctions; lane changes into the kerb / inner lane before a turn; side streets taken from the main road;
   * a U-turn at a dead end) turned into a lane-offset ROUTE polyline for the driver, and the junction RULES (give way / traffic lights) which act on a driver as a virtual stop line (a ghost body in
   * its way — an obeyed stopped car that is never overtaken). Without attach() the old kinematic cars above are used (Node tests, no models). */
  let PH = null; const attach = cfg => { PH = cfg; };
  const sm01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const laneMax = e => Math.max(0, (e.geo && e.geo.lanes > 1 ? e.geo.lanes : 1) - 1);
  const laneOffAt = (e, i, lane) => { const g = e.geo || { lanes: 1, lw: 3.4, med: 0 }; return Math.min((g.med || 0) / 2 + (g.lw || 3.4) * (lane + 0.5), Math.max(1.2, e.W[clamp(Math.round(i), 0, e.n - 1)] / 2 - 0.9)); };
  const planLen = plan => { let t = 0; for(const it of plan) t += Math.abs(it.s1 - it.s0) * SP; return t; };
  /* one stretch of one road: from s0 to where it ends (the road's end, or the mid-road side street we turn into), and what comes next */
  function planItem(Rr, e, s0, dir, lane, noBranch){
    topo(Rr); let s1 = dir > 0 ? e.n - 1 : 0, next = null; const mids = MIDS.get(e.id);
    if(mids && !noBranch){ const ord = dir > 0 ? mids : mids.slice().reverse(); for(const m of ord){ if((m.s - s0) * dir < 1.5) continue; if(rand() < 0.16){ const a = at(e, m.s), op = exits(Rr, m.nd, e, a.tx * dir, a.tz * dir, [1, 3], 0.2).filter(o => Math.abs(o.s - (o.d > 0 ? 0 : o.e.n - 1)) < 1); const x = pickExit(op); if(x){ s1 = m.s; next = x; break; } } } }
    if(!next){ const nd = nodeAtEnd(Rr, e, dir); if(nd){ const a = at(e, s1), op = exits(Rr, nd, e, a.tx * dir, a.tz * dir, [1, 4], 1.4); for(const o of op){ const far = nodeAtEnd(Rr, o.e, o.d); if(!far && o.e.n < 28) o.w *= 0.15; } next = pickExit(op); } }
    const lane1 = laneFor(e, next ? next.turn : 0, lane); return { e, dir, s0, s1, lane0: clamp(lane, 0, laneMax(e)), lane1: clamp(lane1, 0, laneMax(e)), next };
  }
  function extendPlan(c, minLen){ const Rr = R(); let tot = planLen(c.plan), last = c.plan[c.plan.length - 1], guard = 0;
    while(tot < minLen && guard++ < 14){ const nx = last.next; const it = nx ? planItem(Rr, nx.e, nx.s, nx.d, Math.min(last.lane1, laneMax(nx.e)), false) : planItem(Rr, last.e, last.s1, -last.dir, 0, true); if(!nx) it.uturn = true; c.plan.push(it); tot += Math.abs(it.s1 - it.s0) * SP; last = it; } }
  /* the plan as a polyline: lane offsets per road, blending into the turn lane over the last ~34 m of each; `from` = where the car is now (so a re-plan never moves the start) */
  function buildRoute(c, fx, fz){
    const pts = [], segs = []; let arc = 0; const push = (x, z) => { if(pts.length){ const q = pts[pts.length - 1], d = Math.hypot(x - q[0], z - q[1]); if(d < 0.6) return; arc += d; } pts.push([x, z]); };
    if(fx !== undefined) push(fx, fz);
    for(const it of c.plan){ const total = Math.abs(it.s1 - it.s0) * SP, n = Math.max(1, Math.ceil(Math.abs(it.s1 - it.s0))), seg = { it, a0: arc };
      for(let q = 0; q <= n; q++){ const s = it.s0 + (it.s1 - it.s0) * q / n, a = at(it.e, s), b = sm01((total * (1 - q / n)) / 34), off = it.dir * (laneOffAt(it.e, s, it.lane1) + (laneOffAt(it.e, s, it.lane0) - laneOffAt(it.e, s, it.lane1)) * b); push(a.x + (-a.tz) * off, a.z + a.tx * off); }
      seg.a1 = arc; segs.push(seg); }
    return { pts, segs, len: arc };
  }
  function giveRoute(c, fromPos){
    const rt = buildRoute(c, fromPos ? c.d.x : undefined, fromPos ? c.d.z : undefined); if(rt.pts.length < 2) return false; c.rt = rt; const old = c.ap, m = c.m;
    c.ap = PH.Traffic.create(rt.pts, c.seed, m); c.ap.L = PH.Traffic.lane(rt.pts, 0); c.ap.route = rt.pts; if(old){ c.ap.thr = old.thr; c.ap.brk = old.brk; c.ap.tm = old.tm; } PH.Traffic.attach(c.ap, c.d.x, c.d.z); c.k = 0; return true; }
  /* where the car is on the road graph (edge, fractional sample, direction) from how far it has driven along its route */
  function locate(c){
    const rt = c.rt, ap = c.ap, rr = ap.L.len / Math.max(1, rt.len), raw = ap.d / Math.max(1e-6, rr); let k = c.k || 0; while(k < rt.segs.length - 1 && raw > rt.segs[k].a1 + 0.5) k++; if(k !== c.k){ const prev = rt.segs[c.k || 0]; c.k = k; const nd = prev ? (prev.it.next ? (prev.it.s1 === (prev.it.dir > 0 ? prev.it.e.n - 1 : 0) ? nodeAtEnd(R(), prev.it.e, prev.it.dir) : (() => { const l = MIDS.get(prev.it.e.id) || []; const m = l.find(q => Math.abs(q.s - prev.it.s1) < 0.6); return m ? m.nd : null; })()) : nodeAtEnd(R(), prev.it.e, prev.it.dir)) : null; c.inNode = nd; c.inDist = 0; }
    const seg = rt.segs[k], it = seg.it, f = clamp((raw - seg.a0) / Math.max(0.5, seg.a1 - seg.a0), 0, 1); c.e = it.e; c.dir = it.dir; c.s = it.s0 + (it.s1 - it.s0) * f; c.seg = seg; c.lane = it.lane1;
    const a = at(it.e, c.s); c._fx = a.tx * it.dir; c._fz = a.tz * it.dir; return seg; }
  const ghostBody = (c, dAhead) => { const L = c.ap.L, d = clamp(c.ap.d + dAhead, 0, L.len), p = PH.Traffic.at(L, d); return { s: { x: p.x, z: p.z, yaw: yawOf(p.tx, p.tz), u: 0, v: 0, r: 0 }, hl: 0.5, hw: 1.6, ghost: true }; };
  /* the junction rules for a physical car: returns the distance ahead (along its route) at which it must stop, or null */
  function stopLine(c, occ, all){
    const seg = c.seg, rt = c.rt, rr = c.ap.L.len / Math.max(1, rt.len), toEnd = (seg.a1 - c.ap.d / rr) * rr; if(toEnd > SEE + 6 || toEnd < -1) return null; const it = seg.it, Rr = R();
    const nd = it.next ? (it.s1 === (it.dir > 0 ? it.e.n - 1 : 0) ? nodeAtEnd(Rr, it.e, it.dir) : ((MIDS.get(it.e.id) || []).find(q => Math.abs(q.s - it.s1) < 0.6) || {}).nd) : null; if(!nd || arms(Rr, nd) < 2) return null;
    const role = it.s1 === (it.dir > 0 ? it.e.n - 1 : 0) ? 'end' : 'thru'; if(toEnd < JUNC_PAD - 3) return null;
    if(arms(Rr, nd) >= 3){
      if(role === 'end' && signalised(Rr, nd)){ const st = lightFor(nd, c._fx, c._fz), room = toEnd - JUNC_PAD, need = c.v * c.v / 9; if(st === 'R' || (st === 'Y' && need <= room + 1)) return Math.max(0, toEnd - JUNC_PAD); }
      if(c.go > 0) return null; if(role === 'end' && mustYield(c, nd, role, toEnd, occ)) return Math.max(0, toEnd - JUNC_PAD);
      if(role === 'thru' && it.next && it.next.turn < -0.35 && mustYield(c, nd, role, toEnd, occ)) return Math.max(0, toEnd - JUNC_PAD);
      /* do not enter a road that is full */ if(toEnd < 18 && it.next){ const nx = it.next; for(const o of all){ if(o === c || o.e !== nx.e || o.dir !== nx.d) continue; if(Math.abs(o.s - nx.s) * SP < 11 && o.v < 2.5) return Math.max(0, toEnd - JUNC_PAD); } } }
    return null; }
  function spawnPhysical(c){
    const m = PH.model(c.seed); if(!m) return false; c.m = m; const dir = c.dir, lane = c.lane, a = at(c.e, c.s);
    c.plan = [planItem(R(), c.e, c.s, dir, lane, false)]; extendPlan(c, 380); const off = dir * laneOffAt(c.e, c.s, lane), x = a.x + (-a.tz) * off, z = a.z + a.tx * off, yaw = yawOf(a.tx * dir, a.tz * dir);
    c.d = PH.Drive.car(m, { x, z, yaw }); c.d.y = a.h; c.d.u = Math.min(cruise(c.e.cls) * c.vm * 0.6, m.drive.top * 0.5); c.d.__life = true;
    if(!giveRoute(c, false)) return false; c.x = x; c.z = z; c.y = a.h; c.yaw = yaw; c.v = c.d.u; c.m = m; c.wreck = 0; c.stillT = 0; locate(c); return true; }
  function stepPhysical(c, dt, all, occ, px, pz, extra){
    const d = c.d, ap = c.ap, D = d.D; c.x = d.x; c.z = d.z; c.y = d.y; c.yaw = d.yaw; c.v = Math.max(0, d.u); c.pitch = d.pitch; c.roll = d.roll;
    if(c.inDist !== undefined && c.inNode){ c.inDist += c.v * dt; if(c.inDist > 11) c.inNode = null; } if(c.go > 0) c.go -= dt;
    const seg = locate(c); ap.vc = Math.min(cruise(c.e.cls) * c.vm * (0.8 + 0.3 * ((c.seed % 97) / 97)), D.top * 0.8);
    /* give-way / signal: a ghost stop line in front of this driver (and only this driver) */
    const sl = (d.flip || c.wreck) ? null : stopLine(c, occ, all); const ghost = sl !== null ? ghostBody(c, sl) : null; if(sl !== null && c.v < 0.5){ c.hold = (c.hold || 0) + dt; if(c.hold > 7){ c.go = 5; c.hold = 0; } } else if(sl === null) c.hold = 0;
    const bodies = []; for(const o of all){ if(o !== c) bodies.push(o.body); } for(const e of extra) bodies.push(e); if(ghost) bodies.push(ghost);
    /* cheap ground for a car that is on its road: the road's own height under it + its slope (the terrain is levelled to the road, bridge decks ARE the road) — only a car that has left the road asks the terrain */
    { const a = at(c.e, c.s), a1 = at(c.e, clamp(c.s + 1, 0, c.e.n - 1)), a0 = at(c.e, clamp(c.s - 1, 0, c.e.n - 1)), gr = (a1.h - a0.h) / (Math.max(1e-3, Math.abs(clamp(c.s + 1, 0, c.e.n - 1) - clamp(c.s - 1, 0, c.e.n - 1))) * SP), hw = a.hw + 1.6, ax = a.x, az = a.z, tx = a.tx, tz = a.tz, h0 = a.h - 0.02;
      d.__gnd = (x, z) => { const dx = x - ax, dz = z - az, along = dx * tx + dz * tz, lat = Math.abs(-dx * tz + dz * tx); if(lat > hw || Math.abs(along) > 7) return NaN; return h0 + along * gr; }; }
    const world = PH.world(d); d.bump = 0; const inp = PH.Traffic.control(ap, d, dt, PH.now ? PH.now() : simT, { bodies, stopAtEnd: false }); PH.Drive.stepCar(d, inp, dt, world);
    if(d.flip > 0 || d.fl) c.wreck = (c.wreck || 0) + dt; if(c.v < 0.25) c.stillT = (c.stillT || 0) + dt; else c.stillT = 0;
    /* keep ~380 m planned ahead: re-plan from where the car IS (the remaining roads are kept, new ones appended) */
    if(ap.L.len - ap.d < 170 && !c.wreck){ const k = c.k || 0, keep = c.plan.slice(k), cur = keep[0]; cur.s0 = c.s; c.plan = keep; extendPlan(c, 420); giveRoute(c, true); locate(c); }
  }

  /* ---------------------------------------------------------------- the public face ---------------------------------------------------------------- */
  let viewYaw = null;
  /* is (x, z) inside the camera's view cone (+-62 deg of the way the player faces)? Cars are only created / removed OUT of it (or very far off), so nobody ever pops in or out in front of you */
  const inCone = (x, z, px, pz) => viewYaw !== null && ((x - px) * Math.sin(viewYaw) - (z - pz) * Math.cos(viewYaw)) > 0.47 * Math.hypot(x - px, z - pz);
  function step(dt, px, pz, pyaw){ viewYaw = typeof pyaw === 'number' && pyaw === pyaw && pyaw !== 0 ? pyaw : viewYaw;
    const Rr = R(); if(!Rr || !Rr.EDGES) return; dt = Math.min(dt, 0.1); tAcc += dt; simT += dt; refreshParked(px, pz);
    const dn = WB.density(px, pz), wantP = Math.round(10 + dn * 150), wantC = Math.round(5 + dn * 70);
    for(let i = peds.length - 1; i >= 0; i--){ const p = peds[i]; if(Math.hypot(p.x - px, p.z - pz) > 150) peds.splice(i, 1); }
    for(let i = cars.length - 1; i >= 0; i--){ const c = cars[i], dd = Math.hypot(c.x - px, c.z - pz); if(PH ? ((dd > 215 && (!inCone(c.x, c.z, px, pz) || dd > 330)) || (c.wreck > 25 && dd > 60 && !inCone(c.x, c.z, px, pz)) || (c.stillT > 60 && dd > 70 && !inCone(c.x, c.z, px, pz))) : (dd > 215 || c.stuck > 30)) cars.splice(i, 1); }
    for(let k = 0; k < 4 && peds.length < Math.min(70, wantP); k++) trySpawnPed(px, pz); for(let k = 0; k < 2 && cars.length < Math.min(34, wantC); k++) trySpawnCar(px, pz);
    for(const p of peds) stepPed(p, dt, px, pz); topo(Rr); const occ = indexNodes(cars);
    if(PH){ const extra = PH.extra ? PH.extra() : []; for(const c of cars) stepPhysical(c, dt, cars, occ, px, pz, extra); } else for(const c of cars) stepCar(c, dt, cars, px, pz, occ); ccols = null;
  }
  function fill(px, pz, npcR, carR, putPerson, putCar){
    for(const p of peds){ const dx = p.x - px, dz = p.z - pz; if(dx * dx + dz * dz > npcR * npcR) continue; putPerson(p.x, p.y, p.z, p.yaw, p.ph, p.mv, pack(hsl(p.hue, 55, 52)), pack(hsl((p.hue * 7 + 40) % 360, 30, 24))); }
    for(const c of cars){ const dx = c.x - px, dz = c.z - pz; if(dx * dx + dz * dz > carR * carR) continue; putCar(c.x, c.y, c.z, c.yaw, c.pitch, c.roll || 0, c.seed, c.d && PH && PH.pack ? PH.pack(c.d.ws || 0, c.d.sa || 0) : 0); }
    for(const c of parked){ const dx = c.x - px, dz = c.z - pz; if(dx * dx + dz * dz > carR * carR) continue; putCar(c.x, c.y, c.z, c.yaw, 0, 0, c.seed); }
  }
  /* stride-8 colliders (people on foot) for every car within 40 m of (px, pz) */
  function cols(px, pz){ const out = []; const add = c => { if((c.x - px) ** 2 + (c.z - pz) ** 2 > 1600) return; out.push(0, c.x, c.z, CAR.hw + 0.1, CAR.hl + 0.1, Math.cos(c.yaw), Math.sin(c.yaw), c.y + 1.5); }; parked.forEach(add); cars.forEach(c => { if((c.x - px) ** 2 + (c.z - pz) ** 2 > 1600) return; const D = c.m && c.m.drive; out.push(0, c.x, c.z, (D ? D.wid / 2 : CAR.hw) + 0.1, (D ? D.len / 2 : CAR.hl) + 0.1, Math.cos(c.yaw), Math.sin(c.yaw), c.y + 1.5); }); return Float32Array.from(out); }
  /* kinematic bodies (traffic.js shape) for the cars you drive: parked + moving cars within 60 m */
  function bodies(px, pz){ const out = []; const add = (c, u) => { if((c.x - px) ** 2 + (c.z - pz) ** 2 > 3600) return; out.push({ s: { x: c.x, z: c.z, yaw: c.yaw, u: u || 0, v: 0, r: 0 }, hl: CAR.hl, hw: CAR.hw, fixed: true }); }; parked.forEach(c => add(c, 0)); cars.forEach(c => { if(c.d && c.body){ if((c.x - px) ** 2 + (c.z - pz) ** 2 <= 3600) out.push(c.body); } else add(c, c.v); }); return out; }          // physical traffic cars are DYNAMIC bodies (they take and give momentum); parked cars are fixed
  const mkCar = (e, s0, dir, lane, v) => { const a = at(e, s0); return { e, s: s0, dir, lane: lane || 0, v: v || 0, vm: 1, seed: 1, x: a.x, z: a.z, y: a.h, yaw: yawOf(a.tx * dir, a.tz * dir), pitch: 0, roll: 0, stuck: 0 }; };
  const reset = () => { peds.length = 0; cars.length = 0; parked = []; parkedAt = { x: 1e9, z: 1e9, rev: -1 }; };
  /* the colour a driver approaching node `nd` along heading (hx, hz) sees: 'G' | 'Y' | 'R', or null when the junction has no signals */
  const lightState = (nd, hx, hz) => { const Rr = R(); if(!Rr || !signalised(Rr, nd)) return null; return lightFor(nd, hx, hz); };
  return { lightState, attach, _t: { signalised, spawnPhysical, stepPhysical, planItem, extendPlan, buildRoute, giveRoute, locate, lightFor, setT: v => { simT = v; }, laneFor, exits, nodeAtEnd, topo, mkCar, stepCar, indexNodes, at, yawOf }, step, fill, cols, bodies, reset, count: () => ({ peds: peds.length, cars: cars.length, parked: parked.length }), _peds: peds, _cars: cars, _parked: () => parked, seed: s => { seedN = s >>> 0; } };
});
