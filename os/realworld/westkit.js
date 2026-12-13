/* REALWORLD · westkit — the BUILDING ASSETS of the beta map, built from nothing (no files): a kit of procedural models + the chunk emitter that stamps them. PURE.
 * Needs westbuild.js (footprints, placement, kinds) — see its header for the three layers. A model is a function (E, spec) that draws itself in its OWN frame:
 *   u = along the width, v = along the depth, FRONT = +v, y = up from the floor.  Nothing in here knows about roads; `place()` turns the frame so the front faces the street.
 * MODELS (by kind): shed · cabin · house (gable / hip, garage wing, porch, chimney, shutters) · farm (barn + silo) · shop (storefront, awning, sign, false front) · apt (balconies, canopy) ·
 *   block (office: ribbon windows, plant room) · tower (podium + setback shaft + crown + mast, curtain wall) · podium (big base + towers) · industrial (gable / sawtooth, roller doors, tanks, stack) ·
 *   bigbox (store with sign band + canopy) · hangar (barrel roof, end doors) · terminal (glass front, canopy, control tower) · any free-form footprint → extruded complex (ear-clipped roof).
 * LEVELS OF DETAIL (the chunk's lod): 0 everything · 1 walls, roofs, window bands · 2-3 plain box (3 = only buildings >= 25 m) · 4 map: plain box.
 * Colliders (stride 8, as chunkgen): rect = one turned box; free-form = a grid of 4 m boxes. */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./westbuild.js'), require('./terrain.js'), require('./mesh.js'));
  else { root.RWWestKit = factory(root.RWWestBuild, root.RWTerrain, root.RWMesh); }
})(typeof self !== 'undefined' ? self : this, function(WB, T, M){
  const { rgb, shade, mix, GLOW } = M, { rnd, hh, clamp, sm } = WB, TAU = Math.PI * 2, CH = WB.CH;
  const DAYGLASS = '#4e6a86';
  /* ------------------------------------------------------------------ the emitter: draws in a building's own frame ------------------------------------------------------------------ */
  class Em {
    constructor(mb, X, Z, yaw, base, lod, spec){ this.mb = mb; this.X = X; this.Z = Z; this.c = Math.cos(yaw); this.s = Math.sin(yaw); this.b = base; this.lod = lod; this.sp = spec; this.pal = spec.pal; this.id = spec.seed; this.r = k => rnd(this.id, k); this.kf = lod === 0 ? 1 : lod === 1 ? 2.4 : 4; }
    P(u, v, y){ return [this.X + u * this.c - v * this.s, this.b + y, this.Z + u * this.s + v * this.c]; }
    Nv(a, b){ return [a * this.c - b * this.s, 0, a * this.s + b * this.c]; }
    quad(p0, p1, p2, p3, n, col, a){ this.mb.quad(p0, p1, p2, p3, n, rgb(col), a); }
    /* a slanted / arbitrary face: the normal comes from the points, flipped to point up (roofs) */
    auto(pts, col, a){ const p0 = pts[0], p1 = pts[1], p2 = pts[2], ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; if(ny < 0){ nx = -nx; ny = -ny; nz = -nz; } this.mb.poly(pts, [nx, ny, nz], rgb(col), a); }
    /* vertical face between two local points, outward normal (nu, nv) */
    wall(u0, v0, u1, v1, y0, y1, col, nu, nv, a, ao){ const c = rgb(col), lo = shade(c, ao === undefined ? 0.8 : ao); this.mb.poly([this.P(u0, v0, y0), this.P(u1, v1, y0), this.P(u1, v1, y1), this.P(u0, v0, y1)], this.Nv(nu, nv), c, a === undefined ? 255 : a, [lo, lo, c, c]); }
    /* box with 4 walls + a flat top (opts: top colour, noTop, noWalls[]) */
    box(r, y0, y1, wallCol, topCol, o){ o = o || {}; const { u0, v0, u1, v1 } = r;
      if(!(o.skip && o.skip.F)) this.wall(u1, v1, u0, v1, y0, y1, wallCol, 0, 1); if(!(o.skip && o.skip.B)) this.wall(u0, v0, u1, v0, y0, y1, wallCol, 0, -1); if(!(o.skip && o.skip.R)) this.wall(u1, v0, u1, v1, y0, y1, wallCol, 1, 0); if(!(o.skip && o.skip.L)) this.wall(u0, v1, u0, v0, y0, y1, wallCol, -1, 0);
      if(!o.noTop) this.mb.quad(this.P(u0, v0, y1), this.P(u1, v0, y1), this.P(u1, v1, y1), this.P(u0, v1, y1), [0, 1, 0], rgb(topCol || wallCol)); }
    /* a quad lying ON a face of rect r (F +v, B -v, R +u, L -u), a0..a1 along the face, off = distance out of the wall */
    fq(r, f, a0, a1, y0, y1, col, off, alpha){ let p0, p1, p2, p3, n; off = (0.06 + (off === undefined ? 0.03 : off) * 1.3) * this.kf;          /* layers stand >= 6 cm apart (x LOD): no coplanar faces, no depth flicker */
      if(f === 'F'){ const v = r.v1 + off; p0 = this.P(a0, v, y0); p1 = this.P(a1, v, y0); p2 = this.P(a1, v, y1); p3 = this.P(a0, v, y1); n = this.Nv(0, 1); }
      else if(f === 'B'){ const v = r.v0 - off; p0 = this.P(a1, v, y0); p1 = this.P(a0, v, y0); p2 = this.P(a0, v, y1); p3 = this.P(a1, v, y1); n = this.Nv(0, -1); }
      else if(f === 'R'){ const u = r.u1 + off; p0 = this.P(u, a1, y0); p1 = this.P(u, a0, y0); p2 = this.P(u, a0, y1); p3 = this.P(u, a1, y1); n = this.Nv(1, 0); }
      else { const u = r.u0 - off; p0 = this.P(u, a0, y0); p1 = this.P(u, a1, y0); p2 = this.P(u, a1, y1); p3 = this.P(u, a0, y1); n = this.Nv(-1, 0); }
      this.mb.quad(p0, p1, p2, p3, n, rgb(col), alpha); }
    faceLen(r, f){ return f === 'F' || f === 'B' ? r.u1 - r.u0 : r.v1 - r.v0; }
    faceA0(r, f){ return f === 'F' || f === 'B' ? r.u0 : r.v0; }
    /* windows in a regular grid on one face; o: bay, ww, wh, sill, glass, trim, shutter, skip (ground floors skipped), gapAt/gapW (leave the door bay free) */
    windows(r, f, y0, floors, fh, o){ o = o || {}; const len = this.faceLen(r, f), a0 = this.faceA0(r, f), bay = o.bay || 3.2, nb = Math.max(1, Math.round((len - 1.6) / bay)), sp = len / nb, ww = Math.min(o.ww || 1.25, sp * 0.62), wh = o.wh || 1.35, sill = o.sill === undefined ? fh * 0.36 : o.sill, glass = o.glass || DAYGLASS;
      if(len < 2.4) return;
      if(this.lod >= 1){ if(f === 'F' || f === 'B' || len > 12){ for(let k = o.skip || 0; k < floors; k++){ const y = y0 + k * fh + sill; this.fq(r, f, a0 + 0.8, a0 + len - 0.8, y, y + wh, glass, 0.03, GLOW); } } return; }
      for(let k = o.skip || 0; k < floors; k++){ const y = y0 + k * fh + sill;
        for(let j = 0; j < nb; j++){ const a = a0 + (j + 0.5) * sp; if(o.gapAt !== undefined && k === 0 && Math.abs(a - o.gapAt) < (o.gapW || 1.4)) continue;
          if(o.trim) this.fq(r, f, a - ww / 2 - 0.09, a + ww / 2 + 0.09, y - 0.09, y + wh + 0.09, o.trim, 0.02);
          this.fq(r, f, a - ww / 2, a + ww / 2, y, y + wh, glass, 0.04, GLOW);
          if(o.shutter && f === 'F'){ this.fq(r, f, a - ww / 2 - 0.1 - 0.34, a - ww / 2 - 0.1, y, y + wh, o.shutter, 0.045); this.fq(r, f, a + ww / 2 + 0.1, a + ww / 2 + 0.1 + 0.34, y, y + wh, o.shutter, 0.045); } } } }
    /* continuous glass bands (offices): one strip per floor, lit window by window at night by the shader */
    ribbon(r, f, y0, floors, fh, glass, k0){ const len = this.faceLen(r, f), a0 = this.faceA0(r, f); if(len < 2.4) return; for(let k = k0 || 0; k < floors; k++){ const y = y0 + k * fh + fh * 0.22; this.fq(r, f, a0 + 0.5, a0 + len - 0.5, y, y + fh * 0.58, glass, 0.03, GLOW); } }
    /* curtain wall: the whole face is glass (lit by the shader at night), floor edges (spandrels) drawn over it */
    curtain(r, f, y0, floors, fh, glass, spandrel){ const len = this.faceLen(r, f), a0 = this.faceA0(r, f); this.fq(r, f, a0, a0 + len, y0, y0 + floors * fh, glass, 0.02, GLOW);
      if(this.lod === 0 || floors < 24) for(let k = 0; k <= floors; k++){ const y = y0 + k * fh; this.fq(r, f, a0, a0 + len, y - 0.45, y + 0.35, spandrel, 0.035); } }
    door(r, f, a, w, h, col, y0){ y0 = y0 || 0; this.fq(r, f, a - w / 2 - 0.1, a + w / 2 + 0.1, y0, y0 + h + 0.1, '#f1ece0', 0.03); this.fq(r, f, a - w / 2, a + w / 2, y0, y0 + h, col, 0.05); }
    /* ---- roofs ---- */
    gable(r, y, rise, ridgeU, oh, roofCol, endCol){ const { u0, v0, u1, v1 } = r; oh = oh === undefined ? 0.45 : oh; const rc = roofCol, ec = endCol || rc, lo = shade(rgb(rc), 0.9);
      if(ridgeU){ const vm = (v0 + v1) / 2; this.auto([this.P(u0 - oh, v1 + oh, y - 0.15), this.P(u1 + oh, v1 + oh, y - 0.15), this.P(u1 + oh, vm, y + rise), this.P(u0 - oh, vm, y + rise)], rc); this.auto([this.P(u1 + oh, v0 - oh, y - 0.15), this.P(u0 - oh, v0 - oh, y - 0.15), this.P(u0 - oh, vm, y + rise), this.P(u1 + oh, vm, y + rise)], lo);
        this.mb.poly([this.P(u0, v0, y), this.P(u0, v1, y), this.P(u0, vm, y + rise)], this.Nv(-1, 0), rgb(ec)); this.mb.poly([this.P(u1, v1, y), this.P(u1, v0, y), this.P(u1, vm, y + rise)], this.Nv(1, 0), rgb(ec)); }
      else { const um = (u0 + u1) / 2; this.auto([this.P(u1 + oh, v0 - oh, y - 0.15), this.P(u1 + oh, v1 + oh, y - 0.15), this.P(um, v1 + oh, y + rise), this.P(um, v0 - oh, y + rise)], rc); this.auto([this.P(u0 - oh, v1 + oh, y - 0.15), this.P(u0 - oh, v0 - oh, y - 0.15), this.P(um, v0 - oh, y + rise), this.P(um, v1 + oh, y + rise)], lo);
        this.mb.poly([this.P(u1, v1, y), this.P(u0, v1, y), this.P(um, v1, y + rise)], this.Nv(0, 1), rgb(ec)); this.mb.poly([this.P(u0, v0, y), this.P(u1, v0, y), this.P(um, v0, y + rise)], this.Nv(0, -1), rgb(ec)); } }
    hip(r, y, rise, oh, roofCol){ const { u0, v0, u1, v1 } = r; oh = oh === undefined ? 0.4 : oh; const w = u1 - u0, d = v1 - v0, um = (u0 + u1) / 2, vm = (v0 + v1) / 2, rc = roofCol, lo = shade(rgb(rc), 0.88), A = this.P(u0 - oh, v0 - oh, y - 0.15), B = this.P(u1 + oh, v0 - oh, y - 0.15), C = this.P(u1 + oh, v1 + oh, y - 0.15), D = this.P(u0 - oh, v1 + oh, y - 0.15);
      let e0, e1; if(w >= d){ const k = Math.min(d / 2, w / 2 - 0.2); e0 = this.P(u0 + k, vm, y + rise); e1 = this.P(u1 - k, vm, y + rise); this.auto([D, C, e1, e0], rc); this.auto([B, A, e0, e1], lo); this.auto([A, D, e0], rc); this.auto([C, B, e1], lo); }
      else { const k = Math.min(w / 2, d / 2 - 0.2); e0 = this.P(um, v0 + k, y + rise); e1 = this.P(um, v1 - k, y + rise); this.auto([B, C, e1, e0], rc); this.auto([D, A, e0, e1], lo); this.auto([A, B, e0], rc); this.auto([C, D, e1], lo); } }
    mono(r, y, rise, roofCol){ const { u0, v0, u1, v1 } = r; this.auto([this.P(u0 - 0.2, v1 + 0.25, y), this.P(u1 + 0.2, v1 + 0.25, y), this.P(u1 + 0.2, v0 - 0.2, y + rise), this.P(u0 - 0.2, v0 - 0.2, y + rise)], roofCol);
      this.mb.poly([this.P(u0, v1, y), this.P(u0, v0, y), this.P(u0, v0, y + rise)], this.Nv(-1, 0), rgb(roofCol)); this.mb.poly([this.P(u1, v0, y), this.P(u1, v1, y), this.P(u1, v0, y + rise)], this.Nv(1, 0), rgb(roofCol)); }
    /* a barrel vault along u (hangars) */
    barrel(r, y, rise, col){ const { u0, v0, u1, v1 } = r, n = 7, w = v1 - v0, vm = (v0 + v1) / 2; const pt = k => { const a = Math.PI * k / n; return [vm - Math.cos(a) * w / 2, y + Math.sin(a) * rise]; };
      for(let k = 0; k < n; k++){ const a = pt(k), b = pt(k + 1); this.auto([this.P(u0, a[0], a[1]), this.P(u1, a[0], a[1]), this.P(u1, b[0], b[1]), this.P(u0, b[0], b[1])], shade(rgb(col), 0.9 + 0.1 * Math.sin(Math.PI * (k + 0.5) / n))); }
      const ring = []; for(let k = 0; k <= n; k++){ const a = pt(k); ring.push([a[0], a[1]]); }
      this.mb.poly(ring.map(q => this.P(u1, q[0], q[1])), this.Nv(1, 0), rgb(this.pal.wall)); this.mb.poly(ring.map(q => this.P(u0, q[0], q[1])).reverse(), this.Nv(-1, 0), rgb(this.pal.wall)); }
    parapet(r, y, h, col){ const t = 0.35, { u0, v0, u1, v1 } = r; this.box({ u0, v0: v1 - t, u1, v1 }, y, y + h, col, col); this.box({ u0, v0, u1, v1: v0 + t }, y, y + h, col, col); this.box({ u0, v0: v0 + t, u1: u0 + t, v1: v1 - t }, y, y + h, col, col); this.box({ u0: u1 - t, v0: v0 + t, u1, v1: v1 - t }, y, y + h, col, col); }
    unit(u, v, y, sx, sz, sy, col){ this.box({ u0: u - sx / 2, v0: v - sz / 2, u1: u + sx / 2, v1: v + sz / 2 }, y, y + sy, col, shade(rgb(col), 1.12)); }
    cyl(u, v, y0, y1, rad, col, top, segs){ const p = this.P(u, v, 0); this.mb.cyl(p[0], p[2], this.b + y0, this.b + y1, rad, segs || 8, rgb(col), rgb(top || col)); }
    cone(u, v, y0, y1, rad, col, segs){ const p = this.P(u, v, 0); this.mb.cone(p[0], p[2], this.b + y0, this.b + y1, rad, segs || 8, rgb(col)); }
    /* rooftop clutter: AC units, a stair / lift head, a tank — scattered by the seed inside the roof rect */
    roofStuff(r, y, n, col){ if(this.lod > 0) return; const w = r.u1 - r.u0, d = r.v1 - r.v0; for(let i = 0; i < n; i++){ const u = r.u0 + 1.5 + this.r(40 + i) * Math.max(0.1, w - 3), v = r.v0 + 1.5 + this.r(60 + i) * Math.max(0.1, d - 3), k = this.r(80 + i);
      if(k < 0.5) this.unit(u, v, y, 1.8 + this.r(100 + i) * 1.2, 1.4 + this.r(120 + i), 0.9, '#9aa0a6'); else if(k < 0.75) this.unit(u, v, y, 2.6, 2.6, 2.6, col || '#b8b4aa'); else this.cyl(u, v, y, y + 2.2, 0.9, '#8a8f94', '#a0a4a8', 8); } }
  }
  /* awning: slanted striped quads over a storefront */
  function awning(E, r, a0, a1, y, col){ const n = Math.max(2, Math.round((a1 - a0) / 0.9)), w = (a1 - a0) / n, v = r.v1; for(let i = 0; i < n; i++){ const c = i % 2 ? '#f4f0e6' : col; E.auto([E.P(a0 + i * w, v, y), E.P(a0 + (i + 1) * w, v, y), E.P(a0 + (i + 1) * w, v + 1.5, y - 0.6), E.P(a0 + i * w, v + 1.5, y - 0.6)], c); } }

  /* ------------------------------------------------------------------ MODELS ------------------------------------------------------------------ */
  const Kit = {};
  Kit.shed = (E, w, d, S) => { const r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, h = S.h, p = E.pal; E.box(r, -0.3, h, p.wall, p.wall, { noTop: true }); E.mono(r, h, 0.5 + E.r(1) * 0.4, p.roof); if(E.lod === 0){ E.door(r, 'F', -w * 0.2 + E.r(2) * w * 0.4, Math.min(1.1, w * 0.4), 2.0, p.door); } };
  Kit.cabin = (E, w, d, S) => { const r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, p = E.pal, h = 2.8, wood = shade(rgb(p.wall), 0.82); E.box(r, -0.3, h, wood, wood, { noTop: true }); E.gable(r, h, Math.min(w, d) * 0.3, w >= d, 0.4, p.roof, wood);
    if(E.lod === 0){ E.door(r, 'F', w * 0.2, 0.95, 2.0, p.door); E.windows(r, 'F', 0, 1, 2.8, { glass: DAYGLASS, trim: '#f1ece0', ww: 0.9, wh: 1.0, bay: 3, gapAt: w * 0.2, gapW: 1.2 }); E.box({ u0: w * 0.1, v0: d / 2, u1: w / 2 - 0.1, v1: d / 2 + 1.4 }, -0.1, 0.25, '#8a6a46', '#9a7a52'); E.box({ u0: -w / 2 + 0.5, v0: -d / 2 + 0.4, u1: -w / 2 + 1.0, v1: -d / 2 + 0.9 }, h - 0.5, h + 1.6, '#7a6a60', '#6a5a50'); } };
  Kit.house = (E, w, d, S) => { const p = E.pal, fl = S.fl, fh = 2.9, hh0 = fl * fh, hip = E.r(3) < 0.35, wd = rgb(p.wall);
    const garage = w > 11 && d > 7 && E.r(4) < 0.7, side = E.r(5) < 0.5 ? -1 : 1, gw = garage ? clamp(w * 0.34, 4.6, 6.2) : 0;
    const mu0 = side < 0 ? -w / 2 + gw : -w / 2, mu1 = side < 0 ? w / 2 : w / 2 - gw, main = { u0: mu0, v0: -d / 2, u1: mu1, v1: d / 2 };
    E.box(main, -0.3, hh0, p.wall, p.wall, { noTop: true }); const mw = mu1 - mu0, md = d, rise = Math.min(mw, md) * (hip ? 0.22 : 0.3) + 0.3;
    if(hip) E.hip(main, hh0, rise, 0.45, p.roof); else E.gable(main, hh0, rise, mw >= md, 0.45, p.roof, p.wall);
    if(garage){ const gu0 = side < 0 ? -w / 2 : w / 2 - gw, g = { u0: gu0, v0: -d / 2 + 0.6, u1: gu0 + gw, v1: d / 2 + 0.8 }; E.box(g, -0.3, 3.0, p.wall, p.wall, { noTop: true }); E.mono(g, 3.0, 0.9, p.roof);
      if(E.lod === 0){ E.fq(g, 'F', gu0 + 0.5, gu0 + gw - 0.5, 0, 2.3, '#e9e6de', 0.04); for(let k = 1; k < 4; k++) E.fq(g, 'F', gu0 + 0.5, gu0 + gw - 0.5, k * 0.58, k * 0.58 + 0.06, '#bdb8ac', 0.06); } }
    if(E.lod === 0){ const dc = (mu0 + mu1) / 2 + (E.r(6) - 0.5) * mw * 0.3; E.door(main, 'F', dc, 1.05, 2.1, p.door);
      E.windows(main, 'F', 0, fl, fh, { trim: '#f1ece0', shutter: E.r(7) < 0.5 ? p.acc : null, gapAt: dc, gapW: 1.5, bay: 3.4 }); E.windows(main, 'B', 0, fl, fh, { trim: '#f1ece0' }); E.windows(main, 'L', 0, fl, fh, { trim: '#f1ece0', bay: 4 }); E.windows(main, 'R', 0, fl, fh, { trim: '#f1ece0', bay: 4 });
      if(mw > 6 && E.r(8) < 0.7){ const pr = { u0: dc - 1.8, v0: d / 2, u1: dc + 1.8, v1: d / 2 + 1.9 }; E.box(pr, -0.1, 0.22, '#c9c2b4', '#d6cfc0'); E.box({ u0: pr.u0, v0: pr.v0 + 0.1, u1: pr.u1, v1: pr.v1 }, 2.45, 2.65, p.roof, p.roof); [pr.u0 + 0.12, pr.u1 - 0.12].forEach(u => E.box({ u0: u - 0.07, v0: pr.v1 - 0.2, u1: u + 0.07, v1: pr.v1 - 0.06 }, 0.2, 2.45, '#f1ece0', '#f1ece0')); }
      if(E.r(9) < 0.6) E.box({ u0: mu0 + 0.8, v0: -0.4, u1: mu0 + 1.5, v1: 0.3 }, hh0 - 0.5, hh0 + rise + 0.9, '#8a5a48', '#6a4a3c'); } };
  Kit.farm = (E, w, d, S) => { const r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, red = E.r(1) < 0.65, wall = red ? '#9c3a2e' : '#d9d3c6', h = 5.2, rise = Math.min(w, d) * 0.3 + 0.6; E.box(r, -0.3, h, wall, wall, { noTop: true }); E.gable(r, h, rise, w >= d, 0.4, E.pal.roof, wall);
    if(E.lod === 0){ const f = w >= d ? 'F' : 'F'; E.fq(r, f, -1.7, 1.7, 0, 3.8, '#efe8d8', 0.04); E.fq(r, f, -1.5, 1.5, 0.1, 3.7, wall, 0.06); E.fq(r, f, -1.6, 1.6, 0, 0.14, '#efe8d8', 0.07); E.fq(r, f, -0.9, 0.9, h - 0.2, h + 1.4, '#efe8d8', 0.05); if(w > 12) E.box({ u0: -0.9, v0: -0.9, u1: 0.9, v1: 0.9 }, h + rise * 0.85, h + rise * 0.85 + 1.2, '#efe8d8', '#6a6e74'); } };
  Kit.shop = (E, w, d, S) => { const p = E.pal, fl = S.fl, fh = S.fh, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, h = S.h; const brick = E.r(2) < 0.4, wall = brick ? '#a95a40' : p.wall;
    const ff = E.r(3) < 0.35 && w > 6; E.box(r, -0.3, h, wall, '#6e6c68', { noTop: false }); E.parapet(ff ? { u0: r.u0, v0: r.v0, u1: r.u1, v1: r.v1 - 0.4 } : r, h, 0.7, shade(rgb(wall), 0.92));          // (the false front replaces the front parapet: no two faces in one plane)
    if(ff){ E.box({ u0: r.u0, v0: r.v1 - 0.45, u1: r.u1, v1: r.v1 }, h, h + 1.9, wall, wall); E.fq({ u0: r.u0, v0: r.v0, u1: r.u1, v1: r.v1 }, 'F', r.u0 + 0.3, r.u1 - 0.3, h + 0.4, h + 1.5, p.acc, 0.04); }
    if(E.lod === 0 && w > 4){ const gl = Math.min(w - 1.6, w * 0.82), a = (E.r(4) - 0.5) * (w - gl) * 0.5; E.fq(r, 'F', a - gl / 2, a + gl / 2, 0.15, 2.6, '#2a3a46', 0.03); E.fq(r, 'F', a - gl / 2 + 0.08, a + gl / 2 - 0.08, 0.2, 2.55, DAYGLASS, 0.05, GLOW); E.fq(r, 'F', a - 0.9, a - 0.2, 0.0, 2.2, p.door, 0.07);
      awning(E, r, a - gl / 2, a + gl / 2, 3.2, p.acc); E.fq(r, 'F', a - gl / 2, a + gl / 2, 3.3, 4.0 > h - 0.1 ? h - 0.05 : 4.0, shade(rgb(p.acc), 0.6), 0.05, GLOW);
      if(fl > 1) E.windows(r, 'F', 3.8 > h ? 0 : fh * 0 + 3.9, fl - 1, fh, { trim: '#f1ece0', bay: 3.0 }); E.windows(r, 'L', 0, fl, fh, { bay: 5 }); E.windows(r, 'R', 0, fl, fh, { bay: 5 }); E.roofStuff(r, h, 1 + (E.r(5) < 0.4 ? 1 : 0)); }
    else if(E.lod === 1){ E.windows(r, 'F', 0.3, fl, fh, { sill: 0.3, wh: 2.2 }); } };
  Kit.apt = (E, w, d, S) => { const p = E.pal, fl = S.fl, fh = 3.1, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, h = fl * fh + 0.4, wall = p.wall;
    E.box(r, -0.3, h, wall, '#74726e'); E.parapet(r, h, 0.6, shade(rgb(wall), 0.9)); E.fq(r, 'F', r.u0, r.u1, 0, 0.9, shade(rgb(wall), 0.7), 0.02);
    if(E.lod === 0){ const dc = (E.r(2) - 0.5) * w * 0.3; E.door(r, 'F', dc, 1.8, 2.3, '#2f3a44'); E.box({ u0: dc - 1.8, v0: d / 2, u1: dc + 1.8, v1: d / 2 + 1.7 }, 2.55, 2.75, '#5a5e66', '#6a6e76');
      E.windows(r, 'F', 0.2, fl, fh, { trim: '#f1ece0', bay: 3.2, skip: 0, gapAt: dc, gapW: 2.2 }); E.windows(r, 'B', 0.2, fl, fh, { trim: '#f1ece0', bay: 3.2 }); E.windows(r, 'L', 0.2, fl, fh, { bay: 4.5 }); E.windows(r, 'R', 0.2, fl, fh, { bay: 4.5 });
      if(fl >= 3 && w > 8){ const bn = Math.max(1, Math.floor((w - 2) / 6.4)); for(let k = 1; k < fl; k++) for(let j = 0; j < bn; j++){ const a = -w / 2 + (j + 0.5) * w / bn; E.box({ u0: a - 1.1, v0: d / 2, u1: a + 1.1, v1: d / 2 + 1.0 }, k * fh + 0.05, k * fh + 0.2, '#b9b4aa', '#c9c4ba'); E.fq({ u0: a - 1.1, v0: d / 2, u1: a + 1.1, v1: d / 2 + 1.0 }, 'F', a - 1.1, a + 1.1, k * fh + 0.2, k * fh + 1.1, '#6a727a', 0.02); } }
      E.roofStuff(r, h, 2 + (w * d > 900 ? 2 : 0)); E.box({ u0: -1.5, v0: -1.5, u1: 1.5, v1: 1.5 }, h, h + 2.6, '#aaa69c', '#8a867c'); }
    else E.windows(r, 'F', 0.2, fl, fh, {}); };
  Kit.block = (E, w, d, S) => { const p = E.pal, fl = S.fl, fh = 3.5, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, h = fl * fh + 1.2, gl = S.glassy;
    const wall = gl ? shade(rgb(p.glass), 0.8) : p.wall; const base = Math.min(2, fl); E.box(r, -0.3, h, wall, '#74726e', { noTop: false }); if(!gl) E.parapet(r, h, 0.5, shade(rgb(wall), 0.92));
    ['F', 'B', 'L', 'R'].forEach(f => { if(gl) E.curtain(r, f, 0.6, fl, fh, p.glass, '#2f3a44'); else if(E.lod === 0) E.ribbon(r, f, 0.6, fl, fh, DAYGLASS, 0); else E.ribbon(r, f, 0.6, fl, fh, DAYGLASS, 0); });
    if(E.lod === 0){ E.fq(r, 'F', r.u0, r.u1, 0, 3.6, '#2a3a46', 0.05); E.fq(r, 'F', r.u0 + 0.4, r.u1 - 0.4, 0.15, 3.4, DAYGLASS, 0.06, GLOW); const dc = (E.r(2) - 0.5) * w * 0.3; E.door(r, 'F', dc, 2.2, 2.6, '#1f2a33'); E.box({ u0: dc - 2.2, v0: d / 2, u1: dc + 2.2, v1: d / 2 + 2.2 }, 3.2, 3.4, '#c9ccd0', '#d6d9dc');
      const cr = { u0: r.u0 + w * 0.2, v0: r.v0 + d * 0.2, u1: r.u1 - w * 0.2, v1: r.v1 - d * 0.2 }; E.box(cr, h, h + 3.2, shade(rgb(wall), 0.9), '#8a8e92'); E.roofStuff(r, h, 3); } };
  Kit.tower = (E, w, d, S) => { const p = E.pal, fl = S.fl, fh = S.fh, glass = p.glass, ph = fl > 14 ? 2 : 1, podFl = ph, podH = podFl * 4.6;
    const full = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }; const gl = S.glassy || fl > 20, wall = gl ? shade(rgb(glass), 0.78) : p.wall, stoneCol = shade(rgb(p.wall), 0.95);
    E.box(full, -0.3, podH, stoneCol, '#7a7873'); E.fq(full, 'F', full.u0, full.u1, 0.0, podH - 0.8, '#2a3a46', 0.03); E.fq(full, 'F', full.u0 + 0.5, full.u1 - 0.5, 0.2, podH - 1.0, DAYGLASS, 0.05, GLOW);
    if(E.lod === 0){ E.door(full, 'F', 0, 2.4, 2.8, '#1f2a33'); E.box({ u0: -2.4, v0: d / 2, u1: 2.4, v1: d / 2 + 2.4 }, 3.4, 3.6, '#c9ccd0', '#d9dcdf'); }
    ['B', 'L', 'R'].forEach(f => E.ribbon(full, f, 0.8, podFl, 4.6, DAYGLASS, 0));
    let y = podH, tiers = fl > 30 ? 3 : fl > 18 ? 2 : 1, left = fl - podFl, cur = { u0: full.u0 + w * 0.06, v0: full.v0 + d * 0.06, u1: full.u1 - w * 0.06, v1: full.v1 - d * 0.06 };
    for(let t = 0; t < tiers; t++){ const n = t === tiers - 1 ? left : Math.max(4, Math.round(left * (t === 0 ? 0.62 : 0.6))); left -= n; const hh1 = y + n * fh; E.box(cur, y - 0.1, hh1, wall, '#6e6c68');
      ['F', 'B', 'L', 'R'].forEach(f => { if(gl) E.curtain(cur, f, y, n, fh, glass, '#27323c'); else E.ribbon(cur, f, y, n, fh, DAYGLASS, 0); });
      if(!gl && E.lod === 0){ const cw = cur.u1 - cur.u0, cd = cur.v1 - cur.v0; ['F', 'B'].forEach(f => { for(let q = 1; q < Math.floor(cw / 4); q++){ const a = cur.u0 + q * 4; E.fq(cur, f, a - 0.12, a + 0.12, y, hh1, shade(rgb(wall), 0.85), 0.08); } }); }
      y = hh1; if(t < tiers - 1){ const ix = (cur.u1 - cur.u0) * 0.1, iz = (cur.v1 - cur.v0) * 0.1; cur = { u0: cur.u0 + ix, v0: cur.v0 + iz, u1: cur.u1 - ix, v1: cur.v1 - iz }; } }
    E.box({ u0: cur.u0 - 0.2, v0: cur.v0 - 0.2, u1: cur.u1 + 0.2, v1: cur.v1 + 0.2 }, y, y + 1.0, '#c9ccd0', '#aeb2b6');
    if(E.lod <= 1){ const cu = (cur.u0 + cur.u1) / 2, cv = (cur.v0 + cur.v1) / 2, cw = (cur.u1 - cur.u0) * 0.5, cd = (cur.v1 - cur.v0) * 0.5; E.box({ u0: cu - cw / 2, v0: cv - cd / 2, u1: cu + cw / 2, v1: cv + cd / 2 }, y + 1, y + 4.6, shade(rgb(wall), 0.9), '#8a8e92');
      if(fl > 24 || E.r(9) < 0.4){ E.cyl(cu, cv, y + 4.6, y + 4.6 + 9 + E.r(11) * 14, 0.28, '#d0d3d6', '#d0d3d6', 6); E.box({ u0: cu - 0.35, v0: cv - 0.35, u1: cu + 0.35, v1: cv + 0.35 }, y + 4.6 + 9 + E.r(11) * 14, y + 5.4 + 9 + E.r(11) * 14, '#ff3a30', '#ff3a30'); } if(E.lod === 0) E.roofStuff({ u0: cur.u0, v0: cur.v0, u1: cur.u1, v1: cur.v1 }, y, 3); } };
  Kit.podium = (E, w, d, S) => { const p = E.pal, fl = S.fl, full = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, bh = 4 + Math.min(3, Math.round(w * d / 9000)) * 3.6, base = shade(rgb(p.wall), 0.96); E.box(full, -0.3, bh, base, '#7a7873'); E.parapet(full, bh, 0.9, shade(base, 0.9));
    ['F', 'B', 'L', 'R'].forEach(f => E.ribbon(full, f, 0.8, Math.max(1, Math.round((bh - 0.8) / 3.6)), 3.6, DAYGLASS, 0)); if(E.lod === 0){ E.fq(full, 'F', full.u0 + 2, full.u1 - 2, 0.1, 3.4, '#2a3a46', 0.05); E.fq(full, 'F', full.u0 + 2.3, full.u1 - 2.3, 0.2, 3.2, DAYGLASS, 0.06, GLOW); E.roofStuff({ u0: full.u0, v0: full.v0, u1: full.u1, v1: full.v1 }, bh, 5); }
    const nt = w * d > 16000 ? 3 : w * d > 9000 ? 2 : 1; for(let t = 0; t < nt; t++){ const tw = Math.max(14, Math.min(w, d) * (0.34 + E.r(20 + t) * 0.1)), th = tw * (0.9 + E.r(30 + t) * 0.3), cu = -w / 2 + tw / 2 + 4 + (nt === 1 ? (w - tw - 8) * (0.2 + E.r(25) * 0.6) : (t + 0.5) / nt * (w - tw - 8) + (E.r(26 + t) - 0.5) * 3), cv = -d / 2 + th / 2 + 4 + (d - th - 8) * (0.2 + E.r(27 + t) * 0.5), tr = { u0: cu - tw / 2, v0: cv - th / 2, u1: cu + tw / 2, v1: cv + th / 2 };
      const nfl = Math.max(6, Math.round(fl * (t === 0 ? 1 : 0.55 + 0.4 * E.r(40 + t)))), wall = shade(rgb(p.glass), 0.78); E.box(tr, bh - 0.1, bh + nfl * 3.7, wall, '#6e6c68'); ['F', 'B', 'L', 'R'].forEach(f => E.curtain(tr, f, bh, nfl, 3.7, p.glass, '#27323c')); E.box({ u0: tr.u0 + 1.5, v0: tr.v0 + 1.5, u1: tr.u1 - 1.5, v1: tr.v1 - 1.5 }, bh + nfl * 3.7, bh + nfl * 3.7 + 4, '#8a8e92', '#9a9ea2'); if(E.lod <= 1 && nfl > 22) E.cyl(cu, cv, bh + nfl * 3.7 + 4, bh + nfl * 3.7 + 20, 0.3, '#d0d3d6', '#d0d3d6', 6); } };
  Kit.industrial = (E, w, d, S) => { const p = E.pal, h = S.h, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, saw = w * d > 2500 && E.r(2) < 0.4; E.box(r, -0.3, h, p.wall, p.wall, { noTop: true });
    if(saw){ const n = Math.max(2, Math.round(w / 12)), sw = w / n; for(let i = 0; i < n; i++){ const a = r.u0 + i * sw; E.auto([E.P(a, r.v0, h), E.P(a + sw, r.v0, h), E.P(a + sw, r.v1, h + 2.4), E.P(a, r.v1, h + 2.4)], p.roof); E.wall(a, r.v1, a + sw, r.v1, h, h + 2.4, '#bfd0dc', 0, 1, GLOW); } }
    else if(w >= d * 1.2 && E.r(3) < 0.75) E.gable(r, h, Math.min(d * 0.1 + 0.8, 2.6), true, 0.3, p.roof, p.wall); else E.mb.quad(E.P(r.u0, r.v0, h), E.P(r.u1, r.v0, h), E.P(r.u1, r.v1, h), E.P(r.u0, r.v1, h), [0, 1, 0], rgb(p.roof));
    if(E.lod === 0){ const nd = Math.max(1, Math.min(8, Math.round(w / 14))); for(let i = 0; i < nd; i++){ const a = -w / 2 + (i + 0.5) * w / nd; E.fq(r, 'F', a - 1.7, a + 1.7, 0, 4.0, '#d6d2c6', 0.04); for(let k = 1; k < 6; k++) E.fq(r, 'F', a - 1.7, a + 1.7, k * 0.66, k * 0.66 + 0.06, '#9a968a', 0.06); } E.fq(r, 'F', r.u0 + 0.5, r.u1 - 0.5, h - 1.7, h - 0.6, '#bcd0dc', 0.04, GLOW);
      if(w * d > 1800){ for(let i = 0; i < 2; i++) E.cyl(r.u1 - 2 - i * 4.4, r.v0 + 3.6, 0, h + 1.5, 1.7, '#cfd2d2', '#9a9ea2', 10); } if(E.r(6) < 0.3) E.cyl(r.u0 + 2.5, r.v0 + 2.5, h, h + 11, 0.7, '#8a8680', '#6a665e', 8); for(let i = 0; i < Math.min(6, Math.floor(w / 8)); i++) E.unit(r.u0 + 4 + i * 8, 0, h + 0.3, 1.4, 1.4, 0.7, '#a8acb0'); } };
  Kit.bigbox = (E, w, d, S) => { const p = E.pal, h = S.h, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, wall = E.r(2) < 0.5 ? p.wall : '#d9d4c6'; E.box(r, -0.3, h, wall, '#76746f'); E.parapet(r, h, 1.0, shade(rgb(wall), 0.92));
    if(E.lod === 0 && w > 14){ const sw = Math.min(w * 0.5, 26); E.fq(r, 'F', -sw / 2, sw / 2, h - 3.6, h - 0.5, p.acc, 0.05, GLOW); E.fq(r, 'F', -sw / 2 + 0.6, sw / 2 - 0.6, h - 3.0, h - 1.1, '#f4f0e6', 0.07, GLOW); const ew = Math.min(14, w * 0.3); E.fq(r, 'F', -ew / 2, ew / 2, 0, 4.4, '#2a3a46', 0.05); E.fq(r, 'F', -ew / 2 + 0.3, ew / 2 - 0.3, 0.2, 4.2, DAYGLASS, 0.07, GLOW); E.box({ u0: -ew / 2 - 1, v0: d / 2, u1: ew / 2 + 1, v1: d / 2 + 3.4 }, 4.6, 4.9, '#6a6e74', '#7a7e84'); [-ew / 2, ew / 2].forEach(u => E.cyl(u, d / 2 + 3, 0, 4.6, 0.2, '#c9ccd0', '#c9ccd0', 6));
      E.roofStuff(r, h, Math.min(10, 3 + Math.round(w * d / 2500))); } };
  Kit.hangar = (E, w, d, S) => { const p = E.pal, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, wallH = 5.5, rise = Math.min(d / 2, 6.5); E.box(r, -0.3, wallH, p.wall, p.wall, { noTop: true }); E.barrel(r, wallH, rise, p.roof);
    if(E.lod === 0){ E.fq(r, 'R', r.v0 + 3, r.v1 - 3, 0, Math.min(wallH + rise * 0.6, 9), '#8a929a', 0.05); E.fq(r, 'L', r.v0 + 3, r.v1 - 3, 0, Math.min(wallH + rise * 0.6, 9), '#8a929a', 0.05); E.windows(r, 'F', wallH - 2.2, 1, 3, { bay: 6, wh: 0.8, sill: 0 }); } };
  Kit.terminal = (E, w, d, S) => { const p = E.pal, r = { u0: -w / 2, v0: -d / 2, u1: w / 2, v1: d / 2 }, h = S.fl * 5.2; E.box(r, -0.3, h, p.wall, '#8a8e92'); E.parapet(r, h, 0.8, '#cfd2d4'); E.fq(r, 'F', r.u0 + 1, r.u1 - 1, 0.5, h - 0.6, DAYGLASS, 0.05, GLOW); for(let a = r.u0 + 6; a < r.u1 - 2; a += 6) E.fq(r, 'F', a - 0.15, a + 0.15, 0, h, '#cfd2d4', 0.09);
    E.box({ u0: r.u0, v0: r.v1, u1: r.u1, v1: r.v1 + 5 }, 4.2, 4.6, '#b8bcc0', '#c4c8cc'); if(E.lod === 0 && w * d > 3500){ E.box({ u0: r.u1 - 8, v0: -3, u1: r.u1 - 2, v1: 3 }, h, h + 14, '#d6d9dc', '#9a9ea2'); E.box({ u0: r.u1 - 8.8, v0: -3.8, u1: r.u1 - 1.2, v1: 3.8 }, h + 14, h + 17.2, DAYGLASS, '#6a6e72'); E.roofStuff(r, h, 4); } };
  Kit.shed.lite = true;

  /* free-form footprints (L shapes, courtyards, curved blocks): an extruded outline with window bands, a parapet and an ear-clipped flat roof */
  function triangulate(pts){ const n = pts.length; if(n < 3) return []; let ar = 0; for(let i = 0; i < n; i++){ const a = pts[i], b = pts[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; } const idx = pts.map((_, i) => i); if(ar < 0) idx.reverse(); const out = []; let guard = 0;
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); const inTri = (p, a, b, c) => { const d1 = cross(p, a, b), d2 = cross(p, b, c), d3 = cross(p, c, a); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
    while(idx.length > 3 && guard++ < 400){ let cut = false; for(let k = 0; k < idx.length; k++){ const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length], a = pts[ia], b = pts[ib], c = pts[ic]; if(cross(a, b, c) <= 1e-9) continue; let ok = true; for(const j of idx){ if(j === ia || j === ib || j === ic) continue; if(inTri(pts[j], a, b, c)){ ok = false; break; } } if(ok){ out.push([ia, ib, ic]); idx.splice(k, 1); cut = true; break; } } if(!cut) break; }
    if(idx.length === 3) out.push([idx[0], idx[1], idx[2]]); return out; }
  function extrude(mb, pts, base, h, spec, lod, front, bottom){
    const p = spec.pal, glassy = spec.glassy, id = spec.seed, wall = glassy ? shade(rgb(p.glass), 0.8) : (spec.kind === 'industrial' || spec.kind === 'bigbox' ? p.wall : p.wall), wc = rgb(wall), lo = shade(wc, 0.8), n = pts.length, fh = spec.fh, fl = Math.max(1, spec.fl);
    let ar = 0; for(let i = 0; i < n; i++){ const a = pts[i], b = pts[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; } const sg = ar >= 0 ? 1 : -1;
    for(let i = 0; i < n; i++){ const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < 0.3) continue; const nx = dz / L * sg * -1, nz = -dx / L * sg * -1; /* outward normal */ const on = [nz * sg * -1 * -1, 0, 0];
      const outX = dz / L * sg, outZ = -dx / L * sg; const ya = bottom === undefined ? base - 1.4 : bottom, yb = base + h;
      mb.poly([[a[0], ya, a[1]], [b[0], ya, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]]], [outX, 0, outZ], wc, 255, [lo, lo, wc, wc]);
      if(lod <= 1 && L > 3.2){ const k0 = 0; if(glassy){ mb.poly([[a[0] + dx / L * 0.3 + outX * (lod === 0 ? 0.09 : 0.3), base + 0.8, a[1] + dz / L * 0.3 + outZ * (lod === 0 ? 0.09 : 0.3)], [b[0] - dx / L * 0.3 + outX * (lod === 0 ? 0.09 : 0.3), base + 0.8, b[1] - dz / L * 0.3 + outZ * (lod === 0 ? 0.09 : 0.3)], [b[0] - dx / L * 0.3 + outX * (lod === 0 ? 0.09 : 0.3), base + h - 0.3, b[1] - dz / L * 0.3 + outZ * (lod === 0 ? 0.09 : 0.3)], [a[0] + dx / L * 0.3 + outX * (lod === 0 ? 0.09 : 0.3), base + h - 0.3, a[1] + dz / L * 0.3 + outZ * (lod === 0 ? 0.09 : 0.3)]], [outX, 0, outZ], rgb(p.glass), GLOW); }
        if(glassy && lod === 0) for(let k = 0; k <= fl; k++){ const y = base + k * fh; if(y > base + h) break; const o = 0.3, sp = shade(rgb(p.glass), 0.35); mb.poly([[a[0] + dx / L * o + outX * (lod === 0 ? 0.16 : 0.4), y - 0.4, a[1] + dz / L * o + outZ * (lod === 0 ? 0.16 : 0.4)], [b[0] - dx / L * o + outX * (lod === 0 ? 0.16 : 0.4), y - 0.4, b[1] - dz / L * o + outZ * (lod === 0 ? 0.16 : 0.4)], [b[0] - dx / L * o + outX * (lod === 0 ? 0.16 : 0.4), y + 0.3, b[1] - dz / L * o + outZ * (lod === 0 ? 0.16 : 0.4)], [a[0] + dx / L * o + outX * (lod === 0 ? 0.16 : 0.4), y + 0.3, a[1] + dz / L * o + outZ * (lod === 0 ? 0.16 : 0.4)]], [outX, 0, outZ], sp); }
        else if(!glassy) for(let k = k0; k < fl; k++){ const y = base + k * fh + fh * 0.3; if(y + 1.3 > base + h) break; const o = 0.5; mb.poly([[a[0] + dx / L * o + outX * (lod === 0 ? 0.09 : 0.3), y, a[1] + dz / L * o + outZ * (lod === 0 ? 0.09 : 0.3)], [b[0] - dx / L * o + outX * (lod === 0 ? 0.09 : 0.3), y, b[1] - dz / L * o + outZ * (lod === 0 ? 0.09 : 0.3)], [b[0] - dx / L * o + outX * (lod === 0 ? 0.09 : 0.3), y + 1.4, b[1] - dz / L * o + outZ * (lod === 0 ? 0.09 : 0.3)], [a[0] + dx / L * o + outX * (lod === 0 ? 0.09 : 0.3), y + 1.4, a[1] + dz / L * o + outZ * (lod === 0 ? 0.09 : 0.3)]], [outX, 0, outZ], rgb(DAYGLASS), GLOW); } }
      if(lod === 0){ const pw = shade(wc, 0.92); mb.poly([[a[0], base + h, a[1]], [b[0], base + h, b[1]], [b[0] - outX * 0.35 * -1, base + h + 0.7, b[1] - outZ * 0.35 * -1], [a[0] - outX * 0.35 * -1, base + h + 0.7, a[1] - outZ * 0.35 * -1]], [outX, 0.2, outZ], pw); } }
    const tri = triangulate(pts), rc = rgb(p.roof === undefined ? '#777' : (glassy ? '#6e6c68' : p.roof)); for(const t of tri) mb.poly([[pts[t[0]][0], base + h, pts[t[0]][1]], [pts[t[1]][0], base + h, pts[t[1]][1]], [pts[t[2]][0], base + h, pts[t[2]][1]]], [0, 1, 0], rc);
    if(lod === 0 && n > 3){ let cx = 0, cz = 0; pts.forEach(q => { cx += q[0] / n; cz += q[1] / n; }); const m = Math.min(8, 2 + Math.floor(spec.area / 1500)); for(let i = 0; i < m; i++){ const x = cx + (rnd(id, 200 + i) - 0.5) * spec.bw * 0.6, z = cz + (rnd(id, 220 + i) - 0.5) * spec.bh * 0.6; if(!WB._internal.inPoly(pts, x, z)) continue; const s = 1.2 + rnd(id, 240 + i) * 1.6; mb.boxAA(x - s, base + h, z - s, x + s, base + h + 0.8 + rnd(id, 260 + i) * 1.8, z + s, '#a0a4a8', '#b4b8bc'); } }
  }

  /* ------------------------------------------------------------------ the chunk emitter ------------------------------------------------------------------ */
  function groundSpan(pts){ let lo = 1e9, hi = -1e9, cx = 0, cz = 0; for(const q of pts){ cx += q[0] / pts.length; cz += q[1] / pts.length; } const each = q => { const y = T.height(q[0], q[1]); if(y < lo) lo = y; if(y > hi) hi = y; }; const step = Math.max(1, Math.floor(pts.length / 40)); for(let i = 0; i < pts.length; i += step){ each(pts[i]); each([(pts[i][0] + cx) / 2, (pts[i][1] + cz) / 2]); } each([cx, cz]); return [lo, hi]; }
  const KIT = { shed: Kit.shed, cabin: Kit.cabin, house: Kit.house, farm: Kit.farm, shop: Kit.shop, apt: Kit.apt, block: Kit.block, tower: Kit.tower, podium: Kit.podium, industrial: Kit.industrial, bigbox: Kit.bigbox, hangar: Kit.hangar, terminal: Kit.terminal };
  /* a paved drive: a ribbon draped on the ground (every corner takes its own terrain height, +7 cm / +16 cm: layered above the ground mesh, below nothing) with mitred bends */
  function driveMesh(mb, dr, lod, kind){
    const col = rgb(kind === 'industrial' || kind === 'bigbox' || kind === 'block' || kind === 'tower' || kind === 'podium' || kind === 'terminal' ? '#4b4d52' : kind === 'farm' || kind === 'cabin' ? '#8e8369' : '#a9a69d'), dy = lod === 0 ? 0.07 : 0.16, P = dr.pts, n = P.length; if(n < 2) return;
    const dir = []; for(let i = 0; i < n - 1; i++){ const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz) || 1; dir.push([dx / l, dz / l]); }
    const nrm = P.map((_, i) => { const a = dir[Math.max(0, i - 1)], b = dir[Math.min(n - 2, i)]; let tx = a[0] + b[0], tz = a[1] + b[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const k = Math.min(1.6, 1 / Math.max(0.62, Math.abs(tx * b[0] + tz * b[1]))); return [-tz * k, tx * k]; });
    const pt = (i, side) => { const x = P[i][0] + nrm[i][0] * side * dr.w / 2, z = P[i][1] + nrm[i][1] * side * dr.w / 2; return [x, T.height(x, z) + dy, z]; };
    for(let i = 0; i < n - 1; i++) mb.quad(pt(i, -1), pt(i + 1, -1), pt(i + 1, 1), pt(i, 1), [0, 1, 0], col);
  }
  /* one footprint into a chunk's mesh + colliders; returns false when it is not drawn (hidden by a road now crossing it, under water, on a cliff) */
  function emit(mb, F, lod, cols){
    const pl = WB.place(F); if(pl.hidden) return false; const d = WB.describe(F);
    if(T.land(pl.X, pl.Z) < 0.2) return false;
    const ring = WB.outline(F, pl.X, pl.Z, pl.sc), [lo, hi] = groundSpan(ring); if(hi - lo > 16) return false;
    const ref = pl.near && pl.near.c < 40 ? pl.near.h : (lo + hi) / 2, base = clamp(ref + 0.18, lo + 0.1, lo + 2.4), spec = Object.assign({}, d, { area: F.area, bw: F.w, bh: F.d }), deep = lod <= 1 ? 0.9 : 3.2;       // deep = how far the walls go below the lowest ground (the coarse ground of far chunks can be metres off)
    if(F.poly){ extrude(mb, ring, base, d.h, spec, lod, pl.door, Math.min(base - 1.4, lo - deep));
      const bb = [1e9, 1e9, -1e9, -1e9]; ring.forEach(q => { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); });
      for(let z = bb[1]; z < bb[3]; z += 4){ let run = null; for(let x = bb[0]; x <= bb[2] + 4; x += 4){ const on = x <= bb[2] && WB._internal.inPoly(ring, x + 2, z + 2); if(on && !run) run = x; if(!on && run !== null){ cols.push(0, (run + x) / 2, z + 2, (x - run) / 2 + 0.2, 2.2, 1, 0, base + d.h); run = null; } } }
      return true; }
    const w = pl.w, dp = pl.d, yaw = pl.yaw;
    if(lod <= 1){ const dr = WB.driveway(F); if(dr) driveMesh(mb, dr, lod, d.kind); }          // every building has a drive to the street (re-aimed whenever the roads change)
    if(lod >= 2){ const wall = rgb(d.glassy ? shade(rgb(d.pal.glass), 0.85) : d.pal.wall), roof = rgb(d.glassy ? '#6e6c68' : d.pal.roof); mb.boxR(pl.X, pl.Z, w / 2, dp / 2, yaw, Math.min(base - 1.4, lo - deep), base + d.h, wall, roof); }
    else { const E = new Em(mb, pl.X, pl.Z, yaw, base, lod, d);
      /* foundation: a darker skirt from below the lowest ground up to the floor, so a house on a slope never floats on its downhill side */
      mb.boxR(pl.X, pl.Z, w / 2 + 0.2, dp / 2 + 0.2, yaw, lo - deep, base - 0.12, '#7d776c', '#7d776c');
      (KIT[d.kind] || Kit.house)(E, w, dp, d); }
    cols.push(0, pl.X, pl.Z, w / 2 + 0.3, dp / 2 + 0.3, Math.cos(yaw), Math.sin(yaw), base + d.h + (d.kind === 'house' ? 2 : 0)); return true;
  }
  /* FAR SKYLINE: every reference building as a plain box (no roads, no placement: cheap), a little smaller than the real thing so it hides inside it wherever the chunk is loaded.
   * far.js draws these only for chunks that are NOT loaded, so every building on the island is visible from any distance. Walls reach 12 m down (the far ground is 9 m below the chunks). */
  function cubes(mb, cx0, cz0, cx1, cz1){ let n = 0; for(let a = cx0; a <= cx1; a++) for(let b = cz0; b <= cz1; b++) for(const F of WB.list(a, b)){ const d = WB.describe(F); if(T.land(F.x, F.z) < 0.2) continue; const c = Math.cos(F.ang), s = Math.sin(F.ang); let lo = T.height(F.x, F.z); const hw = F.w / 2, hd = F.d / 2;
      if(!F.poly) for(const q of [[hw, hd], [-hw, hd], [hw, -hd], [-hw, -hd]]) lo = Math.min(lo, T.height(F.x + q[0] * c - q[1] * s, F.z + q[0] * s + q[1] * c));
      const wall = rgb(d.glassy ? shade(rgb(d.pal.glass), 0.85) : d.pal.wall), roof = rgb(d.glassy ? '#6e6c68' : d.pal.roof), top = lo + d.h - 0.25;
      if(F.poly){ const ring = WB.outline(F, F.x, F.z, 0.97); extrude(mb, ring, top - d.h, d.h - 0.25, Object.assign({}, d, { area: F.area, bw: F.w, bh: F.d }), 4, 0, lo - 12); }
      else mb.boxR(F.x, F.z, Math.max(1, hw - 0.4), Math.max(1, hd - 0.4), F.ang, lo - 12, top, wall, roof); n++; } return n; }
  function chunk(mb, x0, z0, lod, cols, stats){ const cx = Math.floor(x0 / CH), cz = Math.floor(z0 / CH); let n = 0; for(const F of WB.all(cx, cz)){ if(emit(mb, F, lod, cols)){ n++; if(stats) stats.blds = (stats.blds || 0) + 1; } } return n; }
  return { Kit, Em, emit, chunk, cubes, triangulate, extrude };
});
