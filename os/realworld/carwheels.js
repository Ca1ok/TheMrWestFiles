/* REALWORLD · carwheels — spinning, steering wheels for every car. PURE (browser + Node tests).
 *
 * The baked Kenney car meshes (assets/world/kenney/car_*.glb) have the four wheels fused into the body, so a car could never roll its wheels. This module takes a baked mesh and
 *   split(mesh)     → { body, wheels, r, w }   the body WITHOUT the wheels (their triangles are dropped from the index buffer: the tyres are the dark vertex colours near the four corners, and
 *                    anything else that lies inside a wheel's cylinder — hub caps, brake discs — goes with them) plus where the four wheels were (mesh units, FL FR RL RR: x/y/z of the
 *                    axle centre, `front` = the steering pair), their radius and width;
 *   wheelMesh()     → one wheel (axle along x, centred on (0, 0.4, 0) — the tilt pivot of the instanced-prop shader), tread blocks and five spokes so the spin and the steering are visible;
 *   pack / unpack   the spin angle and the front-wheel steer angle in ONE float (the 7th slot of a car's instance record).
 * game.js draws the body (near LOD only — the far LOD keeps its fused wheels) and four instances of the wheel per car, each turned by the car's real wheel angle: drive.js keeps `ws` (rolling
 * angle, from the car's speed and its tyre radius) and `sa` (steering angle) for the player's car and every NPC car alike. */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./mesh.js'));
  else (root.RealWorld = root.RealWorld || {}).CarWheels = factory(root.RWMesh);
})(typeof self !== 'undefined' ? self : this, function(M){
  const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const R_DEF = 0.45, W_DEF = 0.45, PIVOT = 0.4;
  function split(m){
    const f = new Float32Array(m.vb), u8 = new Uint8Array(m.vb), n = m.n, dark = new Uint8Array(n);
    for(let i = 0; i < n; i++){ const y = f[i * 5 + 1], x = f[i * 5]; dark[i] = (u8[i * 20 + 16] < 80 && u8[i * 20 + 17] < 80 && u8[i * 20 + 18] < 90 && y < 0.97 && Math.abs(x) > 0.42) ? 1 : 0; }
    const tris = []; for(let t = 0; t + 2 < m.ni; t += 3){ const a = m.ib[t], b = m.ib[t + 1], c = m.ib[t + 2]; tris.push([a, b, c, dark[a] && dark[b] && dark[c] ? 1 : 0]); }
    /* the tyre triangles → four clusters (left / right x front / rear) → axle centres */
    let zl = 1e9, zh = -1e9; for(const t of tris) if(t[3]) for(let k = 0; k < 3; k++){ const z = f[t[k] * 5 + 2]; zl = Math.min(zl, z); zh = Math.max(zh, z); } if(zl > zh) return { body: m, wheels: [], r: R_DEF, w: W_DEF };
    const zm = (zl + zh) / 2, q = {}; for(const t of tris) if(t[3]) for(let k = 0; k < 3; k++){ const i = t[k], x = f[i * 5], y = f[i * 5 + 1], z = f[i * 5 + 2], key = (x < 0 ? 'L' : 'R') + (z < zm ? 'F' : 'B'), o = q[key] || (q[key] = { x0: 9, x1: -9, y0: 9, y1: -9, z0: 9, z1: -9 }); o.x0 = Math.min(o.x0, x); o.x1 = Math.max(o.x1, x); o.y0 = Math.min(o.y0, y); o.y1 = Math.max(o.y1, y); o.z0 = Math.min(o.z0, z); o.z1 = Math.max(o.z1, z); }
    const order = ['LF', 'RF', 'LB', 'RB'], wheels = []; let rs = 0, ws = 0, cnt = 0;
    for(const k of order){ const o = q[k]; if(!o) continue; const r = Math.min((o.y1 - o.y0) / 2, (o.z1 - o.z0) / 2) || R_DEF; wheels.push({ x: (o.x0 + o.x1) / 2, y: Math.min(o.y0 + r, 0.9), z: (o.z0 + o.z1) / 2, front: k[1] === 'F', left: k[0] === 'L', w: o.x1 - o.x0, r }); rs += r; ws += o.x1 - o.x0; cnt++; }
    const r = cnt ? rs / cnt : R_DEF, w = cnt ? ws / cnt : W_DEF;
    /* anything wholly inside a wheel's cylinder goes too (hub caps, discs) */
    const inWheel = i => { const x = f[i * 5], y = f[i * 5 + 1], z = f[i * 5 + 2]; for(const wl of wheels){ if(Math.abs(x - wl.x) <= wl.w / 2 + 0.03 && Math.hypot(y - wl.y, z - wl.z) <= wl.r * 1.03) return true; } return false; };
    const keep = []; for(const t of tris){ if(t[3] || (inWheel(t[0]) && inWheel(t[1]) && inWheel(t[2]))) continue; keep.push(t[0], t[1], t[2]); }
    const ib = n < 65536 ? new Uint16Array(keep) : new Uint32Array(keep);
    return { body: { vb: m.vb, n: m.n, ib, ni: ib.length, minY: m.minY, maxY: m.maxY }, wheels, r, w };
  }
  /* one wheel: radius R_DEF, width W_DEF, axle along x. Shaded dark rubber with lighter tread blocks, a dark sidewall, a silver rim with five spokes. */
  function wheelMesh(){
    const mb = new M.MB(2048), c = M.rgb, R = R_DEF, W = W_DEF, N = 16, y0 = PIVOT, rim = R * 0.62, hub = R * 0.16;
    const P = (x, a, r) => [x, y0 + Math.cos(a) * r, Math.sin(a) * r], nrm = a => [0, Math.cos(a), Math.sin(a)];
    for(let i = 0; i < N; i++){ const a0 = i / N * TAU, a1 = (i + 1) / N * TAU, am = (a0 + a1) / 2, tread = c(i & 1 ? '#262629' : '#1b1b1e');
      mb.quad(P(-W / 2, a0, R), P(W / 2, a0, R), P(W / 2, a1, R), P(-W / 2, a1, R), nrm(am), tread);                                                        // tread (alternating blocks)
      for(const sd of [-1, 1]){ const x = sd * W / 2, nx = [sd, 0, 0];
        mb.quad(P(x, a0, R), P(x, a1, R), P(x, a1, rim), P(x, a0, rim), nx, c('#2b2b2f'));                                                                 // sidewall
        mb.quad(P(x + sd * 0.012, a0, rim), P(x + sd * 0.012, a1, rim), P(x + sd * 0.012, a1, hub), P(x + sd * 0.012, a0, hub), nx, c('#6f7178')); } }          // rim disc, a hair outside the sidewall
    for(let k = 0; k < 5; k++){ const a = k / 5 * TAU, hw = 0.2; for(const sd of [-1, 1]){ const x = sd * (W / 2 + 0.02), nx = [sd, 0, 0], p = (aa, r) => P(x, aa, r);
      mb.quad(p(a - hw, rim * 0.97), p(a + hw, rim * 0.97), p(a + hw * 0.35, hub), p(a - hw * 0.35, hub), nx, c('#c9ccd2')); } }                               // spokes (silver on the grey disc)
    for(const sd of [-1, 1]) mb.quad(P(sd * (W / 2 + 0.03), 0, hub), P(sd * (W / 2 + 0.03), TAU / 4, hub), P(sd * (W / 2 + 0.03), TAU / 2, hub), P(sd * (W / 2 + 0.03), TAU * 0.75, hub), [sd, 0, 0], c('#e3e5ea'));   // hub cap
    return mb.finish();
  }
  /* spin (rad) + steer (rad, ±0.6) in one exactly-representable float: spin in 2048 steps, steer in 127 */
  /* 0 = "no wheel data" (parked cars): wheels straight, not turning */
  const pack = (spin, steer) => Math.floor((((spin % TAU) + TAU) % TAU) / TAU * 2047.999) + 2048 * (Math.round(clamp((steer || 0) / 0.6, -1, 1) * 63) + 64);
  const unpack = v => { if(!v) return { spin: 0, steer: 0 }; const s = Math.floor(v / 2048), sp = (v - s * 2048) / 2048 * TAU; return { spin: sp, steer: (s - 64) / 63 * 0.6 }; };
  return { split, wheelMesh, pack, unpack, R: R_DEF, W: W_DEF, PIVOT };
});
