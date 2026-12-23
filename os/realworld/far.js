/* REALWORLD · far — the BETA map's horizon: the whole island as ONE coarse mesh (64 m grid) 9 m below the streamed chunks, plus wide far roads, so the view reaches the horizon (game.js) and WestMap can show the whole island at once (mapview.js).
 * create(gfx) → { h: gpu handle (null until built), done }; built a few rows per frame (setTimeout slices) so it never stalls. Needs terrain.js (RWTerrain) and mesh.js (RWMesh) with the beta ground on. */
(function(root){
  const RW = root.RealWorld = root.RealWorld || {};
  function create(gfx){
    const T = root.RWTerrain, M = root.RWMesh;
    const F = { h: null, hs: [], draw(){}, done: false }, LD = root.RWWestnida; if(!LD || !T || !T.beta){ F.done = true; return F; }
    const step = 64, X0 = LD.ox - 640, Z0 = LD.oz - 640, nx = Math.ceil((LD.nx * LD.cell + 1280) / step) + 1, nz = Math.ceil((LD.nz * LD.cell + 1280) / step) + 1, Hh = new Float32Array(nx * nz), Cc = new Uint8Array(nx * nz * 3), OFF = 9;
    const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], smt = T.sm;
    const col = (x, z, h, sl) => { if(h < 0.15) return [24, 104, 150]; const nn = T.vn(x / 150 + 3, z / 150 + 8); let c = mixc([88, 138, 62], [152, 142, 96], smt(0.45, 0.85, nn));
      c = mixc(c, [50, 96, 52], 0.55 * smt(0.45, 0.7, T.vn(x / 260 + 40, z / 260 + 13)) * (1 - smt(40, 100, h))); c = mixc(c, [112, 118, 92], smt(30, 75, h) * 0.7); c = mixc(c, [124, 114, 104], Math.max(smt(80, 130, h), smt(0.5, 0.9, sl)));
      if(T.veg){ c = mixc(c, [50, 96, 52], 0.8 * Math.min(1, T.veg.density(x, z) / 40)); if(T.veg.beach(x, z)) c = [214, 198, 150]; } else { c = mixc(c, [236, 239, 243], smt(150, 175, h) * smt(0.3, 0.7, 1 - sl)); if(h < 3.4) c = mixc(c, [214, 198, 150], 1 - smt(1.4, 3.4, h)); } return c; };
    let j = 0; const R = T.roadsMod && T.roadsMod();
    function slice(){
      const t0 = performance.now();
      while(j < nz && performance.now() - t0 < 10){ for(let i = 0; i < nx; i++){ const x = X0 + i * step, z = Z0 + j * step, k = j * nx + i; Hh[k] = Math.max(T.rawLand(x, z), T.SEA); } j++; }       // heights only (raw ground: cheap; the road levelling is irrelevant at this scale)
      if(j < nz){ setTimeout(slice, 0); return; }
      for(let b = 0; b < nz; b++) for(let a = 0; a < nx; a++){ const k = b * nx + a, sl = Math.hypot(Hh[b * nx + Math.min(nx - 1, a + 1)] - Hh[b * nx + Math.max(0, a - 1)], Hh[Math.min(nz - 1, b + 1) * nx + a] - Hh[Math.max(0, b - 1) * nx + a]) / (2 * step); const c = col(X0 + a * step, Z0 + b * step, Hh[k], sl); Cc[k * 3] = c[0]; Cc[k * 3 + 1] = c[1]; Cc[k * 3 + 2] = c[2]; }
      /* tiles of <= 96 x 96 cells: the renderer uses 16-bit indices (65 k vertices per mesh) */
      const TS = 96, yAt = k => Hh[k] > T.SEA + 0.01 ? Math.max(Hh[k] - OFF, 0.15) : Hh[k] - OFF; F.hs = [];
      for(let tj = 0; tj < nz - 1; tj += TS) for(let ti = 0; ti < nx - 1; ti += TS){
        const i1 = Math.min(nx - 1, ti + TS), j1 = Math.min(nz - 1, tj + TS), w = i1 - ti + 1, hgt = j1 - tj + 1, mb = new M.MB(w * hgt + 4096);
        for(let b = tj; b <= j1; b++) for(let a = ti; a <= i1; a++){ const k = b * nx + a, hl = Hh[b * nx + Math.max(0, a - 1)], hr = Hh[b * nx + Math.min(nx - 1, a + 1)], hu = Hh[Math.max(0, b - 1) * nx + a], hd = Hh[Math.min(nz - 1, b + 1) * nx + a], ex = (hl - hr) / (2 * step), ez = (hu - hd) / (2 * step), l = Math.hypot(ex, 1, ez);
          mb.v(X0 + a * step, yAt(k), Z0 + b * step, ex / l, 1 / l, ez / l, [Cc[k * 3], Cc[k * 3 + 1], Cc[k * 3 + 2]], 255); }
        for(let b = tj; b < j1; b++) for(let a = ti; a < i1; a++){ const k = b * nx + a; if(Hh[k] <= T.SEA + 0.01 && Hh[k + 1] <= T.SEA + 0.01 && Hh[k + nx] <= T.SEA + 0.01 && Hh[k + nx + 1] <= T.SEA + 0.01) continue; const q = (b - tj) * w + (a - ti); mb.tri(q, q + w, q + 1); mb.tri(q + 1, q + w, q + w + 1); }
        const tx0 = X0 + ti * step, tx1 = X0 + i1 * step, tz0 = Z0 + tj * step, tz1 = Z0 + j1 * step;
        if(R && R.EDGES) R.EDGES.forEach(e => { if(e.w < 13 || e.x1 < tx0 - 60 || e.x0 > tx1 + 60 || e.z1 < tz0 - 60 || e.z0 > tz1 + 60) return; const rwBase = e.hwMax || e.hw;
          for(let i = 0; i + 4 < e.n; i += 4){ const a = i, b = Math.min(e.n - 1, i + 4), mx = (e.X[a] + e.X[b]) / 2, mz = (e.Z[a] + e.Z[b]) / 2; if(mx < tx0 || mx >= tx1 || mz < tz0 || mz >= tz1) continue;
            const rw = Math.max((e.W[a] + e.W[b]) / 4, 11), n0 = [-e.TZ[a], e.TX[a]], n1 = [-e.TZ[b], e.TX[b]], y0 = Math.min(Math.max(e.H[a] - OFF, 0.15) + 2.2, e.H[a] - 0.7), y1 = Math.min(Math.max(e.H[b] - OFF, 0.15) + 2.2, e.H[b] - 0.7), cc = e.cream ? [226, 214, 150] : e.w >= 18 ? [200, 190, 150] : [170, 160, 130];       // far roads: drawn wider than life so they read from kilometres away
            mb.quad([e.X[a] + n0[0] * rw, y0, e.Z[a] + n0[1] * rw], [e.X[b] + n1[0] * rw, y1, e.Z[b] + n1[1] * rw], [e.X[b] - n1[0] * rw, y1, e.Z[b] - n1[1] * rw], [e.X[a] - n0[0] * rw, y0, e.Z[a] - n0[1] * rw], [0, 1, 0], cc); } });
        F.hs.push(gfx.upload(mb.finish())); }
      F.h = F.hs.length ? F.hs[0] : null; F.draw = () => { for(const h of F.hs) gfx.draw(h, 1, 1); }; F.done = true;
    }
    /* THE FAR CITY: every building of the island as a plain box (westkit.cubes), so the skyline and every house can be seen from any distance, not just inside the streamed radius.
     * Per 4 x 4 chunk "super cell" (one draw call when none of its chunks is loaded) or per chunk (when some are): a chunk that IS loaded draws its own, full-detail buildings, so nothing is ever drawn twice.
     * Meshes are built lazily, one per frame, nearest first. Call F.city(streamer, px, pz, far) each frame after F.draw(). */
    const WK = root.RWWestKit, WB = root.RWWestBuild; let cells = null, order = [], orderAt = [1e9, 1e9];
    F.city = (st, px, pz, far) => {
      if(!WK || !WB || !st) return; if(!cells){ cells = new Map(); WB.footprints().forEach(f => { const cx = Math.floor(f.x / 128), cz = Math.floor(f.z / 128), sx = Math.floor(cx / 4), sz = Math.floor(cz / 4), k = sx + ',' + sz; let c = cells.get(k); if(!c) cells.set(k, c = { sx, sz, has: new Set(), h: undefined, ch: new Map(), cx: (sx * 4 + 2) * 128, cz: (sz * 4 + 2) * 128 }); c.has.add(cx + ',' + cz); }); order = [...cells.values()]; }
      if(Math.hypot(px - orderAt[0], pz - orderAt[1]) > 300){ orderAt = [px, pz]; order.sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz)); }
      let budget = 1; const mk = (cx0, cz0, cx1, cz1) => { const mb = new M.MB(8192); const n = WK.cubes(mb, cx0, cz0, cx1, cz1); return n ? gfx.upload(mb.finish()) : null; };
      for(const c of order){ if(Math.hypot(c.cx - px, c.cz - pz) > far + 900) break;
        let loaded = 0; c.has.forEach(k => { const q = st.chunks.get(k); if(q && q.cur) loaded++; });
        if(!loaded){ if(c.h === undefined){ if(budget-- <= 0) continue; c.h = mk(c.sx * 4, c.sz * 4, c.sx * 4 + 3, c.sz * 4 + 3); } if(c.h && gfx.visible(c.h, c.sx * 512, c.sz * 512, c.sx * 512 + 512, c.sz * 512 + 512, 16)) gfx.draw(c.h, 1, 1); continue; }
        if(loaded === c.has.size) continue;
        c.has.forEach(k => { const q = st.chunks.get(k); if(q && q.cur) return; let h = c.ch.get(k); if(h === undefined){ if(budget-- <= 0) return; const [a, b] = k.split(',').map(Number); h = mk(a, b, a, b); c.ch.set(k, h); } if(h){ const [a, b] = k.split(',').map(Number); if(gfx.visible(h, a * 128, b * 128, a * 128 + 128, b * 128 + 128, 16)) gfx.draw(h, 1, 1); } }); }
    };
    setTimeout(slice, 0); return F;
  }
  function ocean(gfx){ const M = root.RWMesh, mb = new M.MB(40 * 40 * 4 + 8), c = [16, 70, 126], n = 40, w = 1000, o = -n * w / 2; for(let a = 0; a < n; a++) for(let b = 0; b < n; b++){ const x0 = o + a * w, z0 = o + b * w, k = mb.n; mb.v(x0, -0.4, z0, 0, 1, 0, c, 253); mb.v(x0 + w, -0.4, z0, 0, 1, 0, c, 253); mb.v(x0 + w, -0.4, z0 + w, 0, 1, 0, c, 253); mb.v(x0, -0.4, z0 + w, 0, 1, 0, c, 253); mb.tri(k, k + 2, k + 1); mb.tri(k, k + 3, k + 2); } return gfx.upload(mb.finish()); }
  RW.Far = { create, ocean };
})(typeof self !== 'undefined' ? self : this);
