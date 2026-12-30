/* VICTORIA beta map: tree and car meshes, built in code. Vertex = [x,y,z, nx,ny,nz, r,g,b, material] floats. */
(function(G){
  const TAU = Math.PI * 2;
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
  function Builder(){ const v = []; return { v, tri(a, b, c, col, mat, na, nb, nc){
    if(!na){ const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], w = [c[0]-a[0], c[1]-a[1], c[2]-a[2]]; na = nb = nc = norm([u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]]); }
    v.push(...a, ...na, ...col, mat || 0, ...b, ...nb, ...col, mat || 0, ...c, ...nc, ...col, mat || 0); },
    quad(a, b, c, d, col, mat){ this.tri(a, b, c, col, mat); this.tri(a, c, d, col, mat); } }; }
  function tube(B, seg, y0, y1, r0, r1, col, cx = 0, cz = 0, tx = cx, tz = cz){
    for(let i = 0; i < seg; i++){ const a = i / seg * TAU, b = (i + 1) / seg * TAU, na = [Math.cos(a), 0, Math.sin(a)], nb = [Math.cos(b), 0, Math.sin(b)];
      const p = [cx + na[0]*r0, y0, cz + na[2]*r0], q = [cx + nb[0]*r0, y0, cz + nb[2]*r0], s = [tx + nb[0]*r1, y1, tz + nb[2]*r1], t = [tx + na[0]*r1, y1, tz + na[2]*r1];
      B.tri(p, q, s, col, 0, na, nb, nb); B.tri(p, s, t, col, 0, na, nb, na); }
  }
  const ICO = (() => { const t = (1 + Math.sqrt(5)) / 2, v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(norm);
    let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]].map(a => a.map(i => v[i]));
    const sub = f => f.flatMap(([a, b, c]) => { const m = (p, q) => norm([p[0]+q[0], p[1]+q[1], p[2]+q[2]]), ab = m(a,b), bc = m(b,c), ca = m(c,a); return [[a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]]; });
    return [f, sub(f)]; })();
  const rnd = i => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
  /* a lumpy leaf clump; normals point out of the clump so it shades softly */
  function blob(B, c, rx, ry, col, detail, seed){
    for(const f of ICO[detail]){ const P = f.map(d => { const k = .82 + .36 * rnd(seed + Math.round(d[0]*50) * 3 + Math.round(d[1]*50) * 7 + Math.round(d[2]*50) * 11); return [c[0] + d[0]*rx*k, c[1] + d[1]*ry*k, c[2] + d[2]*rx*k]; });
      const shade = .82 + .3 * rnd(seed + f[0][0]*91 + f[0][1]*57 + f[0][2]*33);
      B.tri(P[0], P[1], P[2], col.map(x => x * shade), 12, f[0], f[1], f[2]); }
  }
  /* unit trees: height 1, crown diameter 1 */
  function tree(kind, hi){
    const B = Builder(), d = hi ? 1 : 0, seg = hi ? 7 : 3, bark = [[.34,.27,.20],[.70,.66,.58],[.52,.50,.42],[.30,.22,.16],[.45,.36,.26],[.36,.30,.22]][kind];
    if(kind === 3){ tube(B, seg, 0, .25, .045, .035, bark); const n = hi ? 5 : 2; for(let i = 0; i < n; i++){ const y = .18 + i * .8 / n, r = .5 * (1 - i / (n + .6)), s = hi ? 9 : 5; for(let k = 0; k < s; k++){ const a = k / s * TAU, b = (k+1) / s * TAU; B.tri([Math.cos(a)*r, y, Math.sin(a)*r], [Math.cos(b)*r, y, Math.sin(b)*r], [0, Math.min(1, y + 1.7 / n), 0], [.13,.27,.18], 12); } } return B.v; }
    if(kind === 4){ tube(B, seg, 0, .86, .07, .05, bark); const n = hi ? 11 : 6; for(let i = 0; i < n; i++){ const a = i / n * TAU, ca = Math.cos(a), sa = Math.sin(a), mid = [ca*.3, .97, sa*.3], end = [ca*.55, .8, sa*.55], w = .09; B.tri([0,.86,0], [mid[0]-sa*w, mid[1], mid[2]+ca*w], [mid[0]+sa*w, mid[1], mid[2]-ca*w], [.20,.38,.16], 12); B.tri([mid[0]-sa*w, mid[1], mid[2]+ca*w], end, [mid[0]+sa*w, mid[1], mid[2]-ca*w], [.24,.42,.18], 12); } return B.v; }
    const leaf = [[.25,.40,.18],[.34,.43,.30],[.33,.47,.19],null,null,[.29,.44,.20]][kind];
    if(kind === 5){ tube(B, seg, 0, .25, .05, .04, bark); blob(B, [0,.6,0], .46, .42, leaf, d, 7); return B.v; }
    const trunkTop = kind === 1 ? .58 : .36;
    tube(B, seg, -.02, trunkTop, kind === 1 ? .045 : .065, .03, bark);
    const clumps = kind === 1 ? [[0,.86,0,.26,.14],[.27,.72,.08,.22,.11],[-.24,.68,-.14,.23,.12],[.04,.62,-.27,.18,.10],[-.1,.78,.24,.19,.11]]
      : kind === 2 ? [[0,.72,0,.36,.27],[.27,.60,.10,.24,.18],[-.26,.62,-.08,.25,.19],[.02,.58,-.27,.23,.17],[-.06,.56,.27,.23,.17],[.08,.84,.04,.22,.16]]
      : [[0,.70,0,.36,.28],[.22,.56,.12,.25,.19],[-.22,.58,-.12,.26,.20],[.03,.82,-.05,.23,.17]];
    if(!hi){ blob(B, [0, kind === 1 ? .76 : .68, 0], .46, kind === 1 ? .22 : .30, leaf, 0, kind * 9); return B.v; }
    clumps.forEach(([x,y,z,r,h], i) => { if(i) tube(B, 3, trunkTop - .1, y, .022, .008, bark, 0, 0, x, z); blob(B, [x,y,z], r, h, leaf, 1, kind * 31 + i); });
    return B.v;
  }
  /* sedan, length 4.5 m, nose toward -z. Returns body and one wheel. material 13 paint, 14 glass, 15 lamps */
  function car(){
    const B = Builder(), paint = [.62,.05,.05], glass = [.07,.10,.14], trim = [.05,.05,.06];
    /* lower body: cross sections [z, half width, bottom, shoulder] */
    const S = [[-2.25,.62,.42,.62],[-2.12,.80,.30,.72],[-1.75,.90,.26,.80],[-1.0,.93,.26,.90],[-.55,.93,.26,.96],[.9,.93,.26,.98],[1.5,.92,.27,1.02],[2.05,.86,.33,.98],[2.25,.70,.45,.82]];
    const ring = ([z, w, y0, y1]) => [[-w*.82, y0, z], [-w, y0 + .16, z], [-w, y1 - .14, z], [-w*.86, y1, z], [-w*.4, y1 + .045, z], [w*.4, y1 + .045, z], [w*.86, y1, z], [w, y1 - .14, z], [w, y0 + .16, z], [w*.82, y0, z]];
    const smooth = (pts, cy) => pts.map(p => norm([p[0] * 1.1, (p[1] - cy) * 1.6, 0]));
    for(let i = 0; i < S.length - 1; i++){ const a = ring(S[i]), b = ring(S[i+1]), na = smooth(a, (S[i][2] + S[i][3]) / 2), nb = smooth(b, (S[i+1][2] + S[i+1][3]) / 2);
      for(let k = 0; k < 10; k++){ const j = (k + 1) % 10, col = k === 9 || k === 0 || k === 8 ? trim : paint, mat = col === paint ? 13 : 0; B.tri(a[k], b[k], b[j], col, mat, na[k], nb[k], nb[j]); B.tri(a[k], b[j], a[j], col, mat, na[k], nb[j], na[j]); } }
    for(const [e, flip] of [[S[0], 1], [S[S.length-1], 0]]){ const r = ring(e); for(let k = 1; k < 9; k++) flip ? B.tri(r[0], r[k+1], r[k], paint, 13) : B.tri(r[0], r[k], r[k+1], paint, 13); }
    /* cabin: glass sides with painted roof and pillars */
    const C = [[-.72,.84,.93],[-.05,.70,1.43],[.45,.69,1.47],[1.05,.70,1.40],[1.68,.80,1.00]];
    for(let i = 0; i < C.length - 1; i++){ const [z0,w0,y0] = C[i], [z1,w1,y1] = C[i+1], windscreen = i === 0 || i === 3;
      B.quad([-.86,.94,z0], [-w0,y0,z0], [-w1,y1,z1], [-.86,.94,z1], glass, 14); B.quad([.86,.94,z1], [w1,y1,z1], [w0,y0,z0], [.86,.94,z0], glass, 14);
      B.quad([-w0,y0,z0], [w0,y0,z0], [w1,y1,z1], [-w1,y1,z1], windscreen ? glass : paint, windscreen ? 14 : 13);
      if(!windscreen) for(const s of [-1,1]) B.quad([s*(w0+.006),y0-.07,z0], [s*(w0+.006),y0,z0], [s*(w1+.006),y1,z1], [s*(w1+.006),y1-.07,z1], paint, 13); }
    for(const s of [-1,1]){ B.quad([s*.87,.94,.42], [s*.71,1.45,.42], [s*.71,1.45,.54], [s*.87,.94,.54], trim);
      B.quad([s*.93,.98,-.72], [s*1.12,1.0,-.68], [s*1.12,1.14,-.68], [s*.93,1.12,-.72], paint, 13);
      B.quad([s*.36,.60,-2.262], [s*.62,.60,-2.235], [s*.62,.72,-2.215], [s*.36,.72,-2.235], [.95,.95,.86], 15);
      B.quad([s*.34,.72,2.262], [s*.66,.72,2.235], [s*.66,.84,2.235], [s*.34,.84,2.262], [.85,.04,.03], 15);
      for(const z of [-1.42, 1.38]) for(let i = 0; i < 10; i++){ const a = i / 10 * Math.PI, b = (i + 1) / 10 * Math.PI; B.quad([s*.936, .34 + Math.sin(a)*.40, z - Math.cos(a)*.40], [s*.936, .34 + Math.sin(b)*.40, z - Math.cos(b)*.40], [s*.936, .34 + Math.sin(b)*.46, z - Math.cos(b)*.46], [s*.936, .34 + Math.sin(a)*.46, z - Math.cos(a)*.46], trim); } }
    B.quad([-.3,.46,-2.265], [.3,.46,-2.265], [.3,.58,-2.262], [-.3,.58,-2.262], [.9,.9,.9]); B.quad([-.3,.60,2.266], [.3,.60,2.266], [.3,.72,2.266], [-.3,.72,2.266], [.92,.92,.9]);
    const W = Builder(), n = 18;
    for(let i = 0; i < n; i++){ const a = i / n * TAU, b = (i+1) / n * TAU, p = (t, r, x) => [x, Math.sin(t) * r, Math.cos(t) * r];
      W.quad(p(a,.34,-.11), p(b,.34,-.11), p(b,.34,.11), p(a,.34,.11), [.04,.04,.045]);
      for(const x of [-.11,.11]){ W.quad(p(a,.22,x), p(b,.22,x), p(b,.34,x), p(a,.34,x), [.06,.06,.065]); W.tri([x*1.08,0,0], p(a,.22,x), p(b,.22,x), i % 3 ? [.62,.64,.68] : [.20,.21,.23], 13); } }
    return { body: B.v, wheel: W.v };
  }
  G.VicModels = { tree, car };
})(self);
