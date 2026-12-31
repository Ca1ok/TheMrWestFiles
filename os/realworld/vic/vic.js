/* VICTORIA beta map (admin only, loaded by ../boot.js). 1 unit = 1 metre, eye height 1.7 m. Self contained: WebGL2, no libraries.
 * Data: data/victoria/ (built by tools/victoria/build_runtime.py). Map data © OpenStreetMap contributors (ODbL); buildings: Umbra / Overture / Microsoft (ODbL); transit and boundaries CC BY 4.0. */
(function(){
  const HERE = 'os/realworld/vic/', DATA = 'data/victoria/', T = 1000, EYE = 1.7;
  const add = src => new Promise((res, rej) => { const e = document.createElement('script'); e.src = src; e.onload = res; e.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(e); });
  const SPAWN = [300, 560];
  function create(K){
    const OS = K.facade, screen = document.getElementById('screen'), coarse = matchMedia('(pointer:coarse)').matches;
    let sprog, signs, root, cv, gl, prog, gprog, farProg, skyProg, iprog, mprog, depth, idepth, smTex, smFb, treeModels, carBody, wheel, spin = 0, steer = 0, W, meta, ov, barrier, running = false, raf = 0, ready = null, last = 0, held = false, mapOpen = false;
    const tiles = new Map(), pending = new Map(), workers = []; let far = null;
    const P = { x: SPAWN[0], z: SPAWN[1], y: 0, vy: 0, yaw: Math.PI, pitch: -.02, car: false, speed: 0, fly: false, third: false, noWarn: 0, snap: true };
    const keys = new Set(), stick = { x: 0, y: 0 }; let radius = coarse ? 2 : 3;
    const $ = s => root.querySelector(s);

    /* ---------- GL ---------- */
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if(!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const program = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nprecision highp float;' + v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; precision highp sampler2DShadow;' + f)); gl.linkProgram(p); if(!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      p.u = {}; for(const n of ['mvp', 'off', 'fog', 'tex', 'sm', 'smat', 'model', 'fwd', 'right', 'up', 'det']) p.u[n] = gl.getUniformLocation(p, n); return p; };
    const SUN = 'const vec3 L=vec3(.452,.713,.536);';
    const COMMON = SUN + `uniform float fog; uniform sampler2DShadow sm; uniform mat4 smat;
const vec3 SKY=vec3(.72,.81,.90);
vec3 haze(vec3 c,float d){ return mix(c,SKY,clamp(d/170000.,0.,.85)); }
float shadow(vec3 w, vec3 n){ vec4 q=smat*vec4(w+n*.18,1.); vec3 s=q.xyz*.5+.5; if(s.x<=0.||s.x>=1.||s.y<=0.||s.y>=1.||s.z>=1.) return 1.; float a=0., t=1./2048.; for(int i=0;i<4;i++) a+=texture(sm,vec3(s.xy+vec2(float(i&1)-.5,float(i>>1)-.5)*t*1.6, s.z-.0006)); float edge=clamp((max(abs(s.x-.5),abs(s.y-.5))-.4)*10.,0.,1.); return mix(a*.25,1.,edge); }
vec3 light(vec3 c, vec3 n, vec3 w){ float d=max(dot(n,L),0.); float sh=d>0.?shadow(w,n):0.; vec3 amb=mix(vec3(.46,.43,.40),vec3(.56,.62,.72),n.y*.5+.5); return c*(amb+vec3(.72,.66,.54)*d*sh); }
float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }`;
    const SURFACE = `
uniform mediump sampler2DArray det;
float dtl(float layer, vec2 q){ return texture(det, vec3(q, layer)).r*2.; }
/* procedural facades and roofs. uv: metres along the wall / above the ground; p: tile-local position. fade: 1 near, 0 far */
vec3 surface(vec3 c, float m, vec2 uv, vec3 p, vec3 n, vec3 view, float d, out float gloss){
  gloss=0.; float fade=clamp(1.-(d-60.)/220.,0.,1.), wfade=clamp(1.-(d-300.)/500.,0.,1.);
  vec3 sky = mix(vec3(.30,.37,.45), vec3(.70,.82,.95), clamp(reflect(view,n).y*1.6+.35,0.,1.));
  int M=int(m+.5);
  if(M>=1 && M<=6 || M==10){
    if(uv.y<0.) return c*.72;
    c*=mix(1., .93+.14*noise(uv*.7), fade);
    if(M==1) c*=mix(1., dtl(0., vec2(uv.x, -uv.y)/1.5), fade);
    else if(M!=3 && M!=6) c*=mix(1., dtl(1., uv/2.5), .5*fade);
    if(M==2){ float f=fract(uv.y/.18); c*=mix(1., .80+.24*smoothstep(0.,.3,f), fade); }
    if(M==6){ c*=mix(1., .88+.14*sin(uv.x*25.), fade); vec2 g=vec2(uv.x/9., uv.y/3.6); if(uv.y<3.2 && abs(fract(g.x)-.5)<.19) c=vec3(.34,.36,.39)*(.85+.2*step(.5,fract(uv.y/.35))); return c; }
    vec2 cell = M==3 ? vec2(1.5,3.3) : M==4 ? vec2(2.4,3.3) : M==5 ? vec2(2.6,3.1) : M==10 ? vec2(3.2,3.0) : vec2(3.1,3.0);
    vec2 q=uv/cell, f=fract(q), id=floor(q);
    vec4 r = M==3 ? vec4(.03,.97,.14,.99) : M==4 ? vec4(.14,.86,.28,.82) : M==10 ? vec4(.12,.88,.14,.80) : vec4(.27,.73,.32,.80);
    if(M==5 && uv.y<3.0){ r=vec4(.05,.95,.10,.86); f.y=uv.y/3.0; }
    float inX=step(r.x,f.x)*step(f.x,r.y), inY=step(r.z,f.y)*step(f.y,r.w), win=inX*inY;
    float fx=step(r.x-.025,f.x)*step(f.x,r.y+.025), fy=step(r.z-.03,f.y)*step(f.y,r.w+.03), frame=fx*fy*(1.-win);
    if(M!=3){ c=mix(c, (M==4||M==10) ? c*.78 : vec3(.90,.89,.86), frame*fade); float sill=fx*step(r.z-.09,f.y)*step(f.y,r.z-.03); c=mix(c, vec3(.80,.78,.73), sill*fade); c*=1.-.22*fx*step(r.w+.03,f.y)*step(f.y,r.w+.10)*fade; }
    else c=mix(c*.55, c, step(.12,f.y));
    if(M==10 && uv.y>3.){ float slab=step(f.y,.08); c=mix(c, vec3(.62,.62,.60), slab*wfade); if(f.y>.08 && f.y<.36 && mod(id.x,2.)<1.) { c=mix(c, sky*.8, .45*wfade); win*=.4; } }
    if(win>0.){
      float room=hh(id+floor(p.xz*.05));
      vec3 glass = mix(c*.35, vec3(.09,.12,.16), M==3?.25:.85);
      if(M!=3 && room>.68) glass=mix(glass, vec3(.55,.52,.45), .5*step(.45+room*.3, f.y));       /* blinds */
      float fres = .22 + .55*pow(1.-abs(dot(view,n)),3.);
      glass=mix(glass, sky, M==3? fres+.18 : fres);
      vec2 mid=abs(f-vec2((r.x+r.y)*.5,(r.z+r.w)*.5));
      if(M!=3 && mid.x<.012) glass=vec3(.82,.82,.80);
      c=mix(c, glass, win*wfade + win*(1.-wfade)*.35); gloss=.6*win*wfade;
    }
    c*=1.-.25*clamp(1.-uv.y/.7,0.,1.);
    return c;
  }
  if(M==7){ vec2 g=vec2((p.x+p.z)/.3, p.y/.14); g.x+=step(1.,mod(floor(g.y),2.))*.5; vec2 f=fract(g); c*=mix(1., (.82+.3*hh(floor(g)))*(1.-.35*step(f.y,.18)), fade); }
  else if(M==8){ float a=abs(n.x)>abs(n.z)? p.z : p.x; c*=mix(1., .86+.18*sin(a*48.), clamp(1.-(d-20.)/60.,0.,1.)); gloss=.18; }
  else if(M==9) c*=mix(1., dtl(1., p.xz/3.), fade);
  else if(M==11) c*=.90+.20*noise(p.xz*.23)*fade+.14*(noise(p.xz*9.)-.5)*clamp(1.-d/45.,0.,1.)+.05;
  if(M==11) c*=mix(1., dtl(2., p.xz/3.), fade);
  if(M==16) c*=mix(1., .92+.16*noise(p.xz*5.+p.y*5.), fade);
  return c;
}`;
    function detailTexture(){
      const tex = gl.createTexture(), set = (size, src) => { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGB, size, size, 4, 0, gl.RGB, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.activeTexture(gl.TEXTURE0); };
      set(1, new Uint8Array([128,128,128,0, 128,128,128,0, 128,128,128,0, 128,128,128,0].filter((v, i) => i % 4 < 3)));
      const img = new Image(); img.onload = () => set(256, img); img.src = HERE + 'detail.jpg';
    }
    function initGL(){
      gl = cv.getContext('webgl2', { antialias: true }); if(!gl) throw new Error('This browser has no WebGL2');
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); detailTexture();
      prog = program('layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 c; layout(location=3) in vec2 t; uniform mat4 mvp; uniform vec3 off; out vec3 col; out vec2 uv; out float mat; out vec3 w; out vec3 lp; out vec3 nn;\nvoid main(){ w=p+off; lp=p; nn=n; gl_Position=mvp*vec4(w,1); col=c.rgb/255.; mat=c.a; uv=t/10.; }',
        'in vec3 col; in vec2 uv; in float mat; in vec3 w; in vec3 lp; in vec3 nn; out vec4 o;' + COMMON + SURFACE + '\nvoid main(){ float d=length(w); vec3 v=w/d, n=normalize(nn); if(dot(n,v)>0.) n=-n; float gloss_; vec3 c=surface(col,mat,uv,lp,n,v,length(w.xz),gloss_); c=light(c,n,w); c+=vec3(1.,.93,.75)*pow(max(dot(reflect(v,n),L),0.),60.)*gloss_; o=vec4(haze(c,length(w.xz)),1); }');
      gprog = program('layout(location=0) in vec3 p; layout(location=1) in vec2 t; uniform mat4 mvp; uniform vec3 off; out vec2 uv; out vec3 w; out vec3 lp;\nvoid main(){ w=p+off; lp=p; gl_Position=mvp*vec4(w,1); uv=t; }',
        'in vec2 uv; in vec3 w; in vec3 lp; uniform sampler2D tex; out vec4 o;' + COMMON + '\nvoid main(){ float d=length(w.xz); vec3 c=texture(tex,uv).rgb; float near=clamp(1.-d/70.,0.,1.), mid=clamp(1.-d/350.,0.,1.); float green=step(c.b,c.g)*step(c.r,c.g*1.04); c*=1.+(noise(lp.xz*.35)-.5)*.22*mid+(noise(lp.xz*7.)-.5)*(.16+.26*green)*near+(noise(lp.xz*1.7)-.5)*.14*near; float water=step(c.r*1.35,c.b); vec3 v=normalize(w); if(water>0.){ vec3 n=normalize(vec3((noise(lp.xz*.5)-.5)*.12,1.,(noise(lp.zx*.55+7.)-.5)*.12)); vec3 r=reflect(v,n); c=mix(c, vec3(.66,.78,.92), .18+.6*pow(1.-abs(v.y),4.)); c+=vec3(1.,.9,.7)*pow(max(dot(r,L),0.),120.)*.8; } o=vec4(haze(light(c,vec3(0,1,0),w),d),1); }');
      farProg = program('layout(location=0) in vec3 p; layout(location=1) in vec3 c; uniform mat4 mvp; uniform vec3 off; uniform vec4 map; out vec3 col; out vec2 uv; out float d;\nvoid main(){ vec3 w=p+off; gl_Position=mvp*vec4(w,1); col=c; uv=(p.xz+map.xy)*map.zw; d=length(w.xz); }',
        'in vec3 col; in vec2 uv; in float d; uniform sampler2D tex; out vec4 o; float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); } void main(){ vec3 c=col.z>.5 ? vec3(.66,.69,.74)*col.x : mix(texture(tex,uv).rgb*col.x, vec3(.25,.45,.58), clamp(col.y,0.,1.)); vec2 q=uv*vec2(20375.,14225.); float k=clamp(1.5-max(fwidth(q.x),fwidth(q.y)),0.,1.); if(col.z<.5 && col.y<.5 && c.b<c.g) c*=1.+(hh(floor(q))-.5)*.34*k; o=vec4(mix(c,vec3(.72,.81,.90),clamp(d/170000.,0.,.85)),1); }');
      farProg.u.map = gl.getUniformLocation(farProg, 'map');
      skyProg = program('out vec2 q; void main(){ q=vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.; gl_Position=vec4(q,1,1); }',
        'in vec2 q; uniform vec3 fwd, right, up; out vec4 o;' + SUN + 'float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); } float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }\nvoid main(){ vec3 d=normalize(fwd+right*q.x+up*q.y); vec3 c=mix(vec3(.72,.81,.90), vec3(.30,.52,.83), pow(clamp(d.y,0.,1.),.6)); float s=max(dot(d,L),0.); c+=vec3(1.,.92,.70)*(pow(s,900.)*1.2+pow(s,12.)*.10); if(d.y>.01){ vec2 p=d.xz/(d.y+.12)*2.2; float n=noise(p)*.55+noise(p*2.3)*.3+noise(p*5.1)*.15; c=mix(c, vec3(.97,.97,.98), smoothstep(.52,.80,n)*clamp(d.y*5.,0.,1.)*.85); } o=vec4(c,1); }');
      /* instanced trees */
      iprog = program('layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=4) in vec3 at; layout(location=5) in vec2 sz; uniform mat4 mvp; uniform vec3 off; out vec3 col; out vec3 w; out vec3 nn;\nvoid main(){ float a=fract(at.x*.137+at.z*.291)*6.2832, co=cos(a), si=sin(a); mat2 R=mat2(co,si,-si,co); vec3 q=vec3(p.x*sz.y, p.y*sz.x, p.z*sz.y); q.xz=R*q.xz; w=q+at+off; vec3 m=vec3(n.x/sz.y, n.y/sz.x, n.z/sz.y); m.xz=R*m.xz; nn=m; col=c*(.88+.24*fract(at.x*.71+at.z*.37)); gl_Position=mvp*vec4(w,1); }',
        'in vec3 col; in vec3 w; in vec3 nn; out vec4 o;' + COMMON + '\nvoid main(){ float d=length(w.xz); vec3 n=normalize(nn); vec3 c=col*(1.+(noise(w.xy*9.+w.z*5.)-.5)*.30*clamp(1.-d/60.,0.,1.)); o=vec4(haze(light(c,n,w),d),1); }');
      /* car */
      mprog = program('layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in float m; uniform mat4 mvp, model; out vec3 col; out vec3 w; out vec3 nn; out float mat;\nvoid main(){ vec4 q=model*vec4(p,1); w=q.xyz; nn=mat3(model)*n; col=c; mat=m; gl_Position=mvp*q; }',
        'in vec3 col; in vec3 w; in vec3 nn; in float mat; out vec4 o;' + COMMON + '\nvoid main(){ vec3 v=normalize(w), n=normalize(nn); if(dot(n,v)>0.) n=-n; vec3 r=reflect(v,n); vec3 env=mix(vec3(.22,.22,.21), vec3(.66,.79,.95), smoothstep(-.1,.45,r.y)); vec3 c=light(col,n,w); float f=pow(1.-abs(dot(v,n)),3.); if(mat>12.5 && mat<13.5) c=mix(c,env,.14+.5*f)+vec3(1.,.95,.8)*pow(max(dot(r,L),0.),80.); else if(mat>13.5 && mat<14.5) c=mix(c,env,.40+.5*f)+vec3(1.,.95,.8)*pow(max(dot(r,L),0.),200.)*1.5; else if(mat>14.5) c=col; o=vec4(haze(c,length(w.xz)),1); }');
      depth = program('layout(location=0) in vec3 p; uniform mat4 mvp; uniform vec3 off; void main(){ gl_Position=mvp*vec4(p+off,1); }', 'void main(){}');
      idepth = program('layout(location=0) in vec3 p; layout(location=4) in vec3 at; layout(location=5) in vec2 sz; uniform mat4 mvp; uniform vec3 off; void main(){ float a=fract(at.x*.137+at.z*.291)*6.2832; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)); vec3 q=vec3(p.x*sz.y, p.y*sz.x, p.z*sz.y); q.xz=R*q.xz; gl_Position=mvp*vec4(q+at+off,1); }', 'void main(){}');
      sprog = program('layout(location=0) in vec3 p; layout(location=1) in vec2 t; uniform mat4 mvp; out vec2 uv; void main(){ uv=t; gl_Position=mvp*vec4(p,1); }', 'in vec2 uv; uniform sampler2D tex; out vec4 o; void main(){ o=texture(tex,uv); }');
      signs = { vao: gl.createVertexArray(), buf: gl.createBuffer(), tex: gl.createTexture(), list: [], at: null, cv: document.createElement('canvas') }; signs.cv.width = signs.cv.height = 1024;
      gl.bindVertexArray(signs.vao); gl.bindBuffer(gl.ARRAY_BUFFER, signs.buf); attr(0, 3, gl.FLOAT, false, 20, 0); attr(1, 2, gl.FLOAT, false, 20, 12); gl.bindVertexArray(null);
      /* shadow map */
      smTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, smTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
      for(const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      smFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, smFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, smTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      /* models */
      const mesh = v => { const o = { vao: gl.createVertexArray(), n: v.length / 10 }; gl.bindVertexArray(o.vao); o.buf = vbo(new Float32Array(v)); attr(0, 3, gl.FLOAT, false, 40, 0); attr(1, 3, gl.FLOAT, false, 40, 12); attr(2, 3, gl.FLOAT, false, 40, 24); attr(3, 1, gl.FLOAT, false, 40, 36); gl.bindVertexArray(null); return o; };
      treeModels = [0, 1].map(hi => [0, 1, 2, 3, 4, 5].map(k => mesh(VicModels.tree(k, hi))));
      const c = VicModels.car(); carBody = mesh(c.body); wheel = mesh(c.wheel);
    }
    const vbo = (data, target) => { const b = gl.createBuffer(); gl.bindBuffer(target || gl.ARRAY_BUFFER, b); gl.bufferData(target || gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const attr = (i, n, type, norm, stride, off) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, stride, off); };
    function gridIndex(n){ const a = new Uint32Array(n * n * 6); let k = 0; for(let j = 0; j < n; j++) for(let i = 0; i < n; i++){ const p = j * (n + 1) + i; a.set([p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2], k); k += 6; } return a; }
    let gIdx = null, gIdxBuf = null;
    function upload(m){
      const t = { decks: m.decks, signs: m.signs, x: m.x, z: m.z, lod: m.lod, names: m.names, labels: m.labels, segs: new Float32Array(m.segs), n: m.mesh.byteLength / 24 };
      t.vao = gl.createVertexArray(); gl.bindVertexArray(t.vao); t.buf = vbo(m.mesh);
      attr(0, 3, gl.FLOAT, false, 24, 0); attr(1, 3, gl.BYTE, true, 24, 12); attr(2, 4, gl.UNSIGNED_BYTE, false, 24, 16); attr(3, 2, gl.SHORT, false, 24, 20);
      t.inst = vbo(m.inst); t.runs = m.runs; t.tv = treeModels.map(set => set.map(o => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); attr(0, 3, gl.FLOAT, false, 40, 0); attr(1, 3, gl.FLOAT, false, 40, 12); attr(2, 3, gl.FLOAT, false, 40, 24); gl.enableVertexAttribArray(4); gl.enableVertexAttribArray(5); gl.vertexAttribDivisor(4, 1); gl.vertexAttribDivisor(5, 1); return vao; }));
      t.gvao = gl.createVertexArray(); gl.bindVertexArray(t.gvao); t.gbuf = vbo(m.ground); attr(0, 3, gl.FLOAT, false, 20, 0); attr(1, 2, gl.FLOAT, false, 20, 12);
      if(!gIdxBuf){ gIdx = gridIndex(32); gIdxBuf = vbo(gIdx, gl.ELEMENT_ARRAY_BUFFER); } else gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gIdxBuf);
      gl.bindVertexArray(null);
      t.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, m.tex); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const an = gl.getExtension('EXT_texture_filter_anisotropic'); if(an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); m.tex.close();
      const col = new Float32Array(m.col); t.grid = new Map();
      for(let i = 0; i < col.length; i += 4) for(let a = Math.floor(Math.min(col[i], col[i+2]) / 12); a <= Math.floor(Math.max(col[i], col[i+2]) / 12); a++) for(let b = Math.floor(Math.min(col[i+1], col[i+3]) / 12); b <= Math.floor(Math.max(col[i+1], col[i+3]) / 12); b++){ const k = a + ',' + b; let l = t.grid.get(k); if(!l) t.grid.set(k, l = []); l.push(col.subarray(i, i + 4)); }
      return t;
    }
    function drop(t){ gl.deleteVertexArray(t.vao); gl.deleteVertexArray(t.gvao); gl.deleteBuffer(t.buf); gl.deleteBuffer(t.gbuf); gl.deleteTexture(t.tex); gl.deleteBuffer(t.inst); t.tv.forEach(set => set.forEach(v => gl.deleteVertexArray(v))); }

    /* ---------- streaming ---------- */
    function stream(){
      const cx = Math.floor(P.x / T), cz = Math.floor(P.z / T), want = [];
      for(let a = -radius; a <= radius; a++) for(let b = -radius; b <= radius; b++){ if(a * a + b * b > radius * radius + 1) continue; want.push([cx + a, cz + b, Math.max(Math.abs(a), Math.abs(b)) <= 1 ? 0 : 1, a * a + b * b]); }
      for(const q of want) q[3] -= (Math.sin(P.yaw) * (q[0] - cx) - Math.cos(P.yaw) * (q[1] - cz)) * 1.2;   // what you face loads first
      want.sort((p, q) => p[3] - q[3]);
      for(const [x, z, lod] of want){ const k = x + ',' + z, t = tiles.get(k); if((t && t.lod <= lod) || pending.has(k)) continue; if(pending.size >= workers.length * 2) break; pending.set(k, 1); workers[(x * 7 + z * 13 >>> 0) % workers.length].postMessage({ x, z, lod }); }
      for(const [k, t] of tiles) if(Math.abs(t.x - cx) > radius + 1 || Math.abs(t.z - cz) > radius + 1){ drop(t); tiles.delete(k); }
    }
    function onTile(e){
      const m = e.data, k = m.x + ',' + m.z; if(m.plan) return onPlan(m); pending.delete(k);
      if(m.error){ console.warn('[vic] tile', k, m.error); return; }
      if(!running){ m.tex.close(); return; }
      const old = tiles.get(k); if(old) drop(old); tiles.set(k, upload(m));
    }
    /* everything beyond the streets, out to about 140 km: three rings of coarser and coarser ground painted with far.jpg, plus the tall buildings */
    let farTex = null, sky = null;
    function farImage(img){
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE); if(img && img.width > max){ const c = document.createElement('canvas'); c.width = max; c.height = Math.round(img.height * max / img.width); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); img = c; }
      if(!farTex) farTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, farTex);
      if(img){ gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if(an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
      else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 138, 88])); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.activeTexture(gl.TEXTURE0);
    }
    function loadFar(){
      const img = new Image(); img.onload = () => farImage(img); img.src = DATA + 'far.jpg';
      VicShared.gz(DATA + 'sky.bin').then(b => { sky = new Float32Array(b); if(far) far.stale = true; }).catch(e => console.warn('[vic]', e.message));
    }
    function farMesh(){
      const cx = Math.round(P.x / 4000) * 4000, cz = Math.round(P.z / 4000) * 4000, v = [], ix = [];
      // [cell size, half width, hole half width, drop]. Each ring runs one cell under the finer one so no gap shows.
      for(const [S, R, hole, drop] of [[200, 8000, 0, 6], [1000, 32000, 7000, 14], [4000, 144000, 28000, 40]]){
        const N = 2 * R / S, base = v.length / 6;
        for(let j = 0; j <= N; j++) for(let i = 0; i <= N; i++){
          const x = cx - R + i * S, z = cz - R + j * S, h = W.height(x, z), land = W.isLand(x, z), e = Math.min(S, 1000);
          const shade = Math.max(.7, Math.min(1.25, 1 + ((W.height(x + e, z + e) - h) / e) * 1.6));
          v.push(x - cx, land ? h - drop : -2 - drop * .1, z - cz, shade, land ? 0 : 1, 0);
        }
        for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
          if(Math.max(Math.abs(-R + (i + .5) * S), Math.abs(-R + (j + .5) * S)) < hole) continue;
          const a = base + j * (N + 1) + i, b = a + 1, c = a + N + 1; ix.push(a, c, b, b, c, c + 1);
        }
      }
      if(sky) for(let k = 0; k < sky.length; k += 5){
        const x = sky[k] - cx, z = sky[k+1] - cz, w = sky[k+2] * .35, d = sky[k+3] * .35; if(Math.abs(x) > 140000 || Math.abs(z) > 140000) continue;
        const y = W.height(sky[k], sky[k+1]) - 6, top = y + sky[k+4], c = [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
        const quad = (pts, sh) => { const a = v.length / 6; for(const p of pts) v.push(p[0], p[1], p[2], sh, 0, 1); ix.push(a, a + 1, a + 2, a, a + 2, a + 3); };
        for(let i = 0; i < 4; i++){ const p = c[i], q = c[(i + 1) % 4]; quad([[p[0], y, p[1]], [q[0], y, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]], [1, .82, .72, .9][i]); }
        quad(c.map(p => [p[0], top, p[1]]), 1.08);
      }
      if(far){ gl.deleteVertexArray(far.vao); gl.deleteBuffer(far.buf); gl.deleteBuffer(far.ib); }
      far = { cx, cz, vao: gl.createVertexArray(), n: ix.length }; gl.bindVertexArray(far.vao); far.buf = vbo(new Float32Array(v)); attr(0, 3, gl.FLOAT, false, 24, 0); attr(1, 3, gl.FLOAT, false, 24, 12); far.ib = vbo(new Uint32Array(ix), gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null);
    }

    /* ---------- the player ---------- */
    function collide(p, r){
      const cx = Math.floor(p.x / T), cz = Math.floor(p.z / T); let hit = false;
      for(let pass = 0; pass < 2; pass++) for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++){
        const t = tiles.get((cx + a) + ',' + (cz + b)); if(!t) continue;
        for(const s of t.grid.get(Math.floor(p.x / 12) + ',' + Math.floor(p.z / 12)) || []){
          const dx = s[2] - s[0], dz = s[3] - s[1], u = Math.max(0, Math.min(1, ((p.x - s[0]) * dx + (p.z - s[1]) * dz) / (dx * dx + dz * dz || 1))), ex = p.x - s[0] - dx * u, ez = p.z - s[1] - dz * u, d = Math.hypot(ex, ez);
          if(d < r && d > 1e-4){ p.x += ex / d * (r - d); p.z += ez / d * (r - d); hit = true; }
        }
      }
      return hit;
    }
    function floorAt(x, z, cur){
      let y = W.height(x, z);
      const t = tiles.get(Math.floor(x / T) + ',' + Math.floor(z / T)); if(!t) return y;
      for(const [ox, oz] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){ const n = tiles.get((t.x + ox) + ',' + (t.z + oz)); if(!n) continue; const d = n.decks, lx = x - n.x * T, lz = z - n.z * T;
        for(let i = 0; i < d.length; i += 7){ const dx = d[i+3] - d[i], dz = d[i+4] - d[i+1], u = Math.max(0, Math.min(1, ((lx - d[i]) * dx + (lz - d[i+1]) * dz) / (dx * dx + dz * dz || 1))); if(Math.hypot(lx - d[i] - dx * u, lz - d[i+1] - dz * u) > d[i+6] / 2 + .6) continue; const h = d[i+2] + (d[i+5] - d[i+2]) * u + .1; if(h > y && h <= cur + 1.3) y = h; } }
      return y;
    }
    function step(dt){
      const k = c => keys.has(c) ? 1 : 0, fwd = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - stick.y, side = k('KeyD') - k('KeyA') + stick.x, turn = k('ArrowRight') - k('ArrowLeft');
      const prev = { x: P.x, z: P.z }; let mx = 0, mz = 0; const run = k('ShiftLeft') || k('ShiftRight');
      if(P.car){
        const max = run ? 55 : 30;
        P.speed += fwd * (fwd * P.speed < 0 ? 24 : 9) * dt; if(!fwd) P.speed *= Math.pow(.55, dt); if(keys.has('Space')) P.speed *= Math.pow(.04, dt);
        P.speed = Math.max(-12, Math.min(max, P.speed));
        P.yaw += (side + turn) * Math.min(1, Math.abs(P.speed) / 6) * Math.sign(P.speed || 1) * 1.5 * dt / (1 + Math.abs(P.speed) / 40);
        mx = Math.sin(P.yaw) * P.speed * dt; mz = -Math.cos(P.yaw) * P.speed * dt;
        spin = (spin + P.speed * dt / .34) % (Math.PI * 2); steer += ((side + turn) * .45 / (1 + Math.abs(P.speed) / 25) - steer) * Math.min(1, dt * 8);
      } else {
        P.yaw += turn * 2 * dt;
        const sp = P.fly ? (run ? 900 : 90) : (run ? 5.5 : 2.2), l = Math.max(1, Math.hypot(fwd, side));
        mx = (Math.sin(P.yaw) * fwd + Math.cos(P.yaw) * side) * sp * dt / l; mz = (-Math.cos(P.yaw) * fwd + Math.sin(P.yaw) * side) * sp * dt / l;
      }
      const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / .3));
      if(P.fly){ P.x += mx; P.z += mz; }
      else for(let i = 0; i < n; i++){ P.x += mx / n; P.z += mz / n; if(collide(P, P.car ? 1.15 : .35) && P.car) P.speed *= .9; }
      if(!P.fly && !tiles.has(Math.floor(P.x / T) + ',' + Math.floor(P.z / T))){ P.x = prev.x; P.z = prev.z; }
      /* the sea stops you; the state border turns you around */
      if(!P.fly && !W.isLand(P.x, P.z) && W.isLand(prev.x, prev.z)){ P.x = prev.x; P.z = prev.z; P.speed = 0; }
      const hit = barrier(prev, P, P.yaw);
      if(hit){ P.x = hit.x; P.z = hit.z; P.yaw = hit.heading; P.x += Math.sin(P.yaw) * 10; P.z -= Math.cos(P.yaw) * 10; P.speed = 0; P.noWarn = 2.5; }
      const g = P.fly ? W.height(P.x, P.z) : floorAt(P.x, P.z, P.y);
      if(P.fly){ P.y += ((keys.has('Space') ? 1 : 0) - k('KeyC')) * (run ? 300 : 40) * dt; P.y = Math.max(g, P.y); P.vy = 0; }
      else { if(keys.has('Space') && !P.car && P.y <= g + .01) P.vy = 4.2; P.vy -= 12 * dt; P.y += P.vy * dt; if(P.y < g || (P.car)){ P.y = g; P.vy = 0; } }
      P.noWarn = Math.max(0, P.noWarn - dt);
    }
    function car(){ if(P.fly) return; if(P.car && Math.abs(P.speed) > 3) return; P.car = !P.car; P.speed = 0; if(!P.car){ P.x += Math.cos(P.yaw) * 1.7; P.z += Math.sin(P.yaw) * 1.7; } root.classList.toggle('driving', P.car); }
    function fly(){ P.fly = !P.fly; if(P.fly){ P.car = false; root.classList.remove('driving'); P.y = W.height(P.x, P.z) + 60; } }

    /* ---------- drawing ---------- */
    function mvpFor(eye, near, farZ){
      const w = cv.width, h = cv.height, f = 1 / Math.tan((P.car ? 66 : 70) * Math.PI / 360), a = w / h;
      const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw), cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
      const F = [sy * cp, sp, -cy * cp], R = [cy, 0, sy], U = [-sy * sp, cp, cy * sp];
      const V = [R[0], U[0], -F[0], 0, R[1], U[1], -F[1], 0, R[2], U[2], -F[2], 0, -(R[1] * eye), -(U[1] * eye), F[1] * eye, 1];
      const Pm = [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (farZ + near) / (near - farZ), -1, 0, 0, 2 * farZ * near / (near - farZ), 0], o = new Float32Array(16);
      for(let c = 0; c < 4; c++) for(let r = 0; r < 4; r++) o[c * 4 + r] = Pm[r] * V[c * 4] + Pm[4 + r] * V[c * 4 + 1] + Pm[8 + r] * V[c * 4 + 2] + Pm[12 + r] * V[c * 4 + 3];
      return o;
    }
    let carMesh = null;
    /* business names: the 64 nearest are painted into one atlas, refreshed as you move */
    function drawSigns(rel, mvp){
      if(!signs.at || Math.hypot(P.x - signs.at[0], P.z - signs.at[1]) > 20 || signs.n !== tiles.size){
        signs.at = [P.x, P.z]; signs.n = tiles.size; const all = [];
        for(const t of tiles.values()) for(const q of t.signs){ const d = Math.hypot(q[0] - P.x, q[2] - P.z); if(d < 160) all.push([d, q]); }
        signs.list = all.sort((a, b) => a[0] - b[0]).slice(0, 64).map(a => a[1]);
        const g = signs.cv.getContext('2d'); g.clearRect(0, 0, 1024, 1024); g.textAlign = 'center'; g.textBaseline = 'middle';
        signs.list.forEach((q, i) => { const x = (i % 2) * 512, y = (i >> 1) * 32; g.fillStyle = ['#1d2b4a', '#f4f1e8', '#7d1f1c', '#154a37', '#222428'][q[6].length % 5]; g.fillRect(x + 2, y + 1, 508, 30); g.fillStyle = q[6].length % 5 === 1 ? '#1b1b1b' : '#fff'; g.font = '700 23px system-ui'; g.fillText(q[6], x + 256, y + 17, 490); });
        gl.bindTexture(gl.TEXTURE_2D, signs.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, signs.cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      if(!signs.list.length) return;
      const data = new Float32Array(signs.list.length * 30);
      signs.list.forEach(([x, y, z, nx, nz, w], i) => { const rx = nz * w / 2, rz = -nx * w / 2, u = (i % 2) * .5, v = (i >> 1) / 32, c = [[x - rx, y - .28, z - rz, u, v + 1 / 32], [x + rx, y - .28, z + rz, u + .5, v + 1 / 32], [x + rx, y + .28, z + rz, u + .5, v], [x - rx, y + .28, z - rz, u, v]];
        [0, 1, 2, 0, 2, 3].forEach((k, j) => { const p = c[k]; data.set([...rel(p[0], p[1], p[2]), p[3], p[4]], i * 30 + j * 5); }); });
      gl.useProgram(sprog); gl.uniformMatrix4fv(sprog.u.mvp, false, mvp); gl.bindTexture(gl.TEXTURE_2D, signs.tex); gl.bindVertexArray(signs.vao); gl.bindBuffer(gl.ARRAY_BUFFER, signs.buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); gl.drawArrays(gl.TRIANGLES, 0, signs.list.length * 6);
    }
    function boxes(list){ const a = []; for(const [x0, y0, z0, x1, y1, z1, c] of list){ const v = [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]]; for(const [i, j, k, l, n] of [[0,1,2,3,[0,0,-1]],[5,4,7,6,[0,0,1]],[4,0,3,7,[-1,0,0]],[1,5,6,2,[1,0,0]],[3,2,6,7,[0,1,0]]]) for(const q of [i, j, k, i, k, l]) a.push({ p: v[q], n, c }); } return a; }
    function dynamic(verts, m){   // verts in local space -> camera relative, drawn with the building shader
      const b = new ArrayBuffer(verts.length * 24), f = new Float32Array(b), n = new Int8Array(b), u = new Uint8Array(b);
      verts.forEach((v, i) => { const [p, nn] = m(v.p, v.n); f.set(p, i * 6); n.set([nn[0] * 127, nn[1] * 127, nn[2] * 127], i * 24 + 12); u.set([...v.c, 0], i * 24 + 16); });
      if(!carMesh){ carMesh = { vao: gl.createVertexArray(), buf: gl.createBuffer() }; gl.bindVertexArray(carMesh.vao); gl.bindBuffer(gl.ARRAY_BUFFER, carMesh.buf); attr(0, 3, gl.FLOAT, false, 24, 0); attr(1, 3, gl.BYTE, true, 24, 12); attr(2, 4, gl.UNSIGNED_BYTE, false, 24, 16); attr(3, 2, gl.SHORT, false, 24, 20); }
      gl.bindVertexArray(carMesh.vao); gl.bindBuffer(gl.ARRAY_BUFFER, carMesh.buf); gl.bufferData(gl.ARRAY_BUFFER, b, gl.STREAM_DRAW); gl.drawArrays(gl.TRIANGLES, 0, verts.length);
    }
    /* trees: detailed models close by, simple ones further out */
    function trees(rel, hiDist, maxDist, shadowPass){
      for(const t of tiles.values()){
        const ox = t.x * T - P.x, oz = t.z * T - P.z; if(Math.hypot(Math.max(ox, 0, -ox - T), Math.max(oz, 0, -oz - T)) > maxDist) continue;
        const u = (shadowPass ? idepth : iprog).u; gl.uniform3fv(u.off, rel(t.x * T, 0, t.z * T));
        for(const [key, first, n] of t.runs){
          const bin = key >> 3, sp = key & 7, d = Math.hypot(ox + (bin % 8) * 125 + 62, oz + (bin >> 3) * 125 + 62); if(d > maxDist + 90) continue;
          const hi = d < hiDist ? 1 : 0; gl.bindVertexArray(t.tv[hi][sp]); gl.bindBuffer(gl.ARRAY_BUFFER, t.inst); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 20, first * 20); gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 20, first * 20 + 12);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, treeModels[hi][sp].n, n);
        }
      }
    }
    function model(x, y, z, yaw, pitch){   // yaw as the player's (0 = north), then a spin about the local x axis
      const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch || 0), sp = Math.sin(pitch || 0);
      return new Float32Array([c, 0, s, 0, -s * -sp, cp, c * -sp, 0, -s * cp, sp, c * cp, 0, x, y, z, 1]);
    }
    function drawCar(rel, mvp){
      const c = Math.cos(P.yaw), s = Math.sin(P.yaw), at = (lx, ly, lz) => rel(P.x + lx * c - lz * s, P.y + ly, P.z + lx * s + lz * c);
      gl.useProgram(mprog); gl.uniformMatrix4fv(mprog.u.mvp, false, mvp); shade(mprog);
      let q = at(0, 0, 0); gl.uniformMatrix4fv(mprog.u.model, false, model(q[0], q[1], q[2], P.yaw)); gl.bindVertexArray(carBody.vao); gl.drawArrays(gl.TRIANGLES, 0, carBody.n);
      gl.bindVertexArray(wheel.vao);
      for(const [lx, lz] of [[-.82, -1.42], [.82, -1.42], [-.82, 1.38], [.82, 1.38]]){ q = at(lx, .34, lz); gl.uniformMatrix4fv(mprog.u.model, false, model(q[0], q[1], q[2], P.yaw + (lz < 0 ? steer : 0), spin)); gl.drawArrays(gl.TRIANGLES, 0, wheel.n); }
    }
    let lightVP = new Float32Array(16);
    const shade = p => { gl.uniform1f(p.u.fog, fogNow); gl.uniformMatrix4fv(p.u.smat, false, lightVP); gl.uniform1i(p.u.sm, 1); if(p.u.det) gl.uniform1i(p.u.det, 2); }; let fogNow = 3000;
    function shadows(rel){
      /* orthographic view along the sun, 190 m around the player, camera-relative like everything else */
      const R = 95, L = [.452, .713, .536], rx = [L[2], 0, -L[0]].map(v => v / Math.hypot(L[0], L[2])), up = [L[1] * rx[2] - L[2] * rx[1], L[2] * rx[0] - L[0] * rx[2], L[0] * rx[1] - L[1] * rx[0]], c = rel(P.x, P.y, P.z);
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], D = 500;
      lightVP = new Float32Array([rx[0] / R, up[0] / R, -L[0] / D, 0, rx[1] / R, up[1] / R, -L[1] / D, 0, rx[2] / R, up[2] / R, -L[2] / D, 0, -dot(rx, c) / R, -dot(up, c) / R, dot(L, c) / D, 1]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, smFb); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
      gl.useProgram(depth); gl.uniformMatrix4fv(depth.u.mvp, false, lightVP);
      for(const t of tiles.values()){ const ox = t.x * T - P.x, oz = t.z * T - P.z; if(!t.n || Math.hypot(Math.max(ox, 0, -ox - T), Math.max(oz, 0, -oz - T)) > 150) continue; gl.uniform3fv(depth.u.off, rel(t.x * T, 0, t.z * T)); gl.bindVertexArray(t.vao); gl.drawArrays(gl.TRIANGLES, 0, t.n); }
      gl.useProgram(idepth); gl.uniformMatrix4fv(idepth.u.mvp, false, lightVP); trees(rel, 110, 130, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, smTex); gl.activeTexture(gl.TEXTURE0);
    }
    function draw(){
      const dpr = Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.5), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if(!w || !h) return;
      if(cv.width !== w || cv.height !== h){ cv.width = w; cv.height = h; }
      /* camera: eyes when walking, chase view in the car */
      let camX = P.x, camZ = P.z, camY = P.y + EYE;
      if(P.car){ camX -= Math.sin(P.yaw) * 7; camZ += Math.cos(P.yaw) * 7; camY = Math.max(P.y + 2.9, W.height(camX, camZ) + 1.5); }
      const rel = (x, y, z) => [x - camX, y - camY, z - camZ]; fogNow = P.fly ? radius * 1100 + 2000 : radius * 1000 + 200;
      shadows(rel);
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
      /* sky */
      { const tn = Math.tan((P.car ? 66 : 70) * Math.PI / 360), a = w / h, cy = Math.cos(P.yaw), sy = Math.sin(P.yaw), cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
        gl.disable(gl.DEPTH_TEST); gl.useProgram(skyProg); gl.uniform3f(skyProg.u.fwd, sy * cp, sp, -cy * cp); gl.uniform3f(skyProg.u.right, cy * tn * a, 0, sy * tn * a); gl.uniform3f(skyProg.u.up, -sy * sp * tn, cp * tn, cy * sp * tn); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); }
      if(!far || far.stale || Math.abs(P.x - far.cx) > 3000 || Math.abs(P.z - far.cz) > 3000) farMesh();
      gl.useProgram(farProg); gl.uniformMatrix4fv(farProg.u.mvp, false, mvpFor(0, 40, 220000)); gl.uniform3fv(farProg.u.off, rel(far.cx, 0, far.cz)); gl.uniform4f(farProg.u.map, far.cx - meta.grid[0], far.cz - meta.grid[1], 1 / (meta.grid[2] - meta.grid[0]), 1 / (meta.grid[3] - meta.grid[1])); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, farTex); gl.uniform1i(farProg.u.tex, 3); gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(far.vao); gl.drawElements(gl.TRIANGLES, far.n, gl.UNSIGNED_INT, 0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const mvp = mvpFor(0, P.fly ? 2 : .15, 12000);
      gl.useProgram(gprog); gl.uniformMatrix4fv(gprog.u.mvp, false, mvp); shade(gprog); gl.uniform1i(gprog.u.tex, 0);
      for(const t of tiles.values()){ gl.uniform3fv(gprog.u.off, rel(t.x * T, 0, t.z * T)); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.bindVertexArray(t.gvao); gl.drawElements(gl.TRIANGLES, gIdx.length, gl.UNSIGNED_INT, 0); }
      gl.useProgram(prog); gl.uniformMatrix4fv(prog.u.mvp, false, mvp); shade(prog);
      for(const t of tiles.values()){ if(!t.n) continue; gl.uniform3fv(prog.u.off, rel(t.x * T, 0, t.z * T)); gl.bindVertexArray(t.vao); gl.drawArrays(gl.TRIANGLES, 0, t.n); }
      /* the border wall, when you are near it */
      const posts = [];
      for(const l of ov.border) for(let i = 1; i < l.length; i++){ const [ax, az] = l[i-1], [bx, bz] = l[i]; if(Math.min(ax, bx) > P.x + 600 || Math.max(ax, bx) < P.x - 600 || Math.min(az, bz) > P.z + 600 || Math.max(az, bz) < P.z - 600) continue;
        const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 6)); for(let j = 0; j < n; j++){ const x = ax + (bx - ax) * j / n, z = az + (bz - az) * j / n; if(Math.hypot(x - P.x, z - P.z) > 500 || Math.hypot(x - camX, z - camZ) < 2.5) continue; const y = W.height(x, z); posts.push([x - .25, y, z - .25, x + .25, y + 3.2, z + .25, j % 2 ? [230, 60, 40] : [245, 240, 230]]); } }
      if(posts.length){ gl.uniform3fv(prog.u.off, [0, 0, 0]); dynamic(boxes(posts.slice(0, 600)), (p, n) => [rel(p[0], p[1], p[2]), n]); }
      gl.useProgram(iprog); gl.uniformMatrix4fv(iprog.u.mvp, false, mvp); shade(iprog); trees(rel, P.fly ? 120 : coarse ? 90 : 160, P.fly ? 2500 : coarse ? 700 : 1300, false);
      drawSigns(rel, mvp);
      if(P.car) drawCar(rel, mvp);
      gl.bindVertexArray(null);
    }

    /* ---------- HUD + map ---------- */
    let hudT = 0, savedT = 0;
    function hud(now){
      if(now - hudT < 200) return; hudT = now;
      const t = tiles.get(Math.floor(P.x / T) + ',' + Math.floor(P.z / T)); let street = '', addr = '';
      if(t){ const x = P.x - t.x * T, z = P.z - t.z * T; let best = 30; const s = t.segs;
        for(let i = 0; i < s.length; i += 6){ const dx = s[i+2] - s[i], dz = s[i+3] - s[i+1], u = Math.max(0, Math.min(1, ((x - s[i]) * dx + (z - s[i+1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - s[i] - dx * u, z - s[i+1] - dz * u); if(d < best && t.names[s[i+5]]){ best = d; street = t.names[s[i+5]]; } }
        best = 14; for(const [lx, lz, l] of t.labels){ const d = Math.hypot(x - lx, z - lz); if(d < best){ best = d; addr = l; } } }
      let town = '', bd = 1e12; for(const [n, x, z] of ov.towns){ const d = (x - P.x) ** 2 + (z - P.z) ** 2; if(d < bd){ bd = d; town = n; } }
      $('.vw').textContent = [street, town].filter(Boolean).join(' · ') || 'Victoria'; $('.va').textContent = addr;
      $('.vs').textContent = P.car ? Math.round(Math.abs(P.speed) * 3.6) + ' km/h' : P.fly ? 'Flying · ' + Math.round(P.y - W.height(P.x, P.z)) + ' m up' : '';
      $('.vload').textContent = pending.size && !t ? 'Loading the streets…' : '';
      $('.vturn').style.display = P.noWarn > 0 ? 'block' : 'none';
      if(now - savedT > 3000){ savedT = now; save(); }
    }
    const save = () => { try{ localStorage.setItem('rwPosVic', JSON.stringify({ x: Math.round(P.x), z: Math.round(P.z), yaw: +P.yaw.toFixed(2) })); }catch(e){} };
    /* stand exactly on the chosen spot (stepping out of a building if needed), looking at the nearest street */
    function standAt(x, z){ P.exact = true; P.snap = true; P.x = x; P.z = z; P.speed = 0; P.vy = 0; }
    /* put the player on the nearest street, looking along it (spawn, map travel) */
    function snap(){
      const t = tiles.get(Math.floor(P.x / T) + ',' + Math.floor(P.z / T)); if(!t) return;
      P.snap = false; const x = P.x - t.x * T, z = P.z - t.z * T, s = t.segs; let best = 600, hit = null;
      for(let i = 0; i < s.length; i += 6){ const dx = s[i+2] - s[i], dz = s[i+3] - s[i+1], u = Math.max(0, Math.min(1, ((x - s[i]) * dx + (z - s[i+1]) * dz) / (dx * dx + dz * dz || 1))), px = s[i] + dx * u, pz = s[i+1] + dz * u, d = Math.hypot(x - px, z - pz); if(d < best && (dx || dz)){ best = d; hit = [px, pz, dx, dz, s[i+4]]; } }
      if(P.exact){
        P.exact = false; if(hit){ const [hx, hz] = hit; P.yaw = Math.atan2(t.x * T + hx - P.x, -(t.z * T + hz - P.z)); }
        /* inside a footprint? walk to its nearest wall and step through */
        const segs = [...new Set([].concat(...[-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => t.grid.get((Math.floor(P.x / 12) + a) + ',' + (Math.floor(P.z / 12) + b)) || []))))];
        let n = 0, near = null, nd = 1e9; for(const q of segs){ const dx = q[2] - q[0], dz = q[3] - q[1]; if((q[1] > P.z) !== (q[3] > P.z) && P.x < q[0] + (P.z - q[1]) / dz * dx) n++; const u = Math.max(0, Math.min(1, ((P.x - q[0]) * dx + (P.z - q[1]) * dz) / (dx * dx + dz * dz || 1))), px = q[0] + dx * u, pz = q[1] + dz * u, d = Math.hypot(P.x - px, P.z - pz); if(d < nd){ nd = d; near = [px, pz]; } }
        if(n % 2 && hit){ const [hx, hz, dx, dz] = hit, l = Math.hypot(dx, dz); P.x = t.x * T + hx; P.z = t.z * T + hz; P.yaw = Math.atan2(dx / l, -dz / l); }     // clicked on a building: stand on the street beside it
        else if(n % 2 && near && nd > .01){ P.x = near[0] + (near[0] - P.x) / nd * .8; P.z = near[1] + (near[1] - P.z) / nd * .8; }
        P.y = W.height(P.x, P.z) + (P.fly ? 60 : 0); return;
      }
      if(!hit) return;
      const [px, pz, dx, dz, w] = hit, l = Math.hypot(dx, dz), off = P.fly ? 0 : Math.max(0, w / 2 - 1.8);
      P.x = t.x * T + px + dz / l * off; P.z = t.z * T + pz - dx / l * off; P.yaw = Math.atan2(dx, -dz); P.y = W.height(P.x, P.z) + (P.fly ? 60 : 0);
    }
    function goTo(x, z){ P.snap = true; P.x = x; P.z = z; P.speed = 0; P.vy = 0; P.y = W.height(x, z) + (P.fly ? 60 : 0); }

    const view = { x: 0, z: 0, s: 0 };
    /* street-level plan tiles for the map, fetched on demand by the first worker */
    const plans = new Map(); let hover = null;
    function needPlan(x, z){ const k = x + ',' + z; if(!plans.has(k)){ plans.set(k, null); workers[0].postMessage({ x, z, plan: true }); } return plans.get(k); }
    function onPlan(m){ plans.set(m.x + ',' + m.z, m.plan); if(plans.size > 80) plans.delete(plans.keys().next().value); if(mapOpen) paintMap(); }
    function paintMap(){
      const c = $('.vmapc'), g = c.getContext('2d'), k = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, s = view.s; c.width = w * k; c.height = h * k; g.setTransform(k, 0, 0, k, 0, 0);
      const X = x => (x - view.x) * s + w / 2, Z = z => (z - view.z) * s + h / 2;
      g.fillStyle = '#35607c'; g.fillRect(0, 0, w, h);
      const path = a => { for(let i = 0; i < a.length; i += 2) i ? g.lineTo(X(a[i]), Z(a[i+1])) : g.moveTo(X(a[0]), Z(a[1])); };
      g.fillStyle = '#d9d5c3'; for(const o of ov.outline){ g.beginPath(); path(o); g.fill(); }
      for(const [cls, a] of ov.roads){ if(cls > 3 && s < .004) continue; g.strokeStyle = cls === 0 ? '#e0792f' : cls < 4 ? '#c9952c' : '#8b877a'; g.lineWidth = cls === 0 ? 2.5 : 1.2; g.beginPath(); path(a); g.stroke(); }
      g.strokeStyle = '#d8402c'; g.lineWidth = 3; for(const b of ov.border){ g.beginPath(); path(b.flat()); g.stroke(); }
      g.fillStyle = '#22252b'; g.font = '600 12px system-ui'; const used = [];
      const rank = { city: 0, town: 1, suburb: 2, village: 3 };
      for(const [n, x, z, p] of ov.towns.slice().sort((a, b) => rank[a[3]] - rank[b[3]])){ if((p === 'suburb' && s < .02) || (p === 'village' && s < .008)) continue; const px = X(x), pz = Z(z); if(px < 0 || pz < 0 || px > w || pz > h || used.some(([a, b]) => Math.abs(a - px) < 80 && Math.abs(b - pz) < 16)) continue; used.push([px, pz]); g.fillRect(px - 2, pz - 2, 4, 4); g.fillText(n, px + 5, pz + 4); }
      if(s > .25){
        const x0 = Math.floor((view.x - w / 2 / s) / T), x1 = Math.floor((view.x + w / 2 / s) / T), z0 = Math.floor((view.z - h / 2 / s) / T), z1 = Math.floor((view.z + h / 2 / s) / T), ps = [];
        for(let a = x0; a <= x1; a++) for(let b = z0; b <= z1; b++){ const p = needPlan(a, b); if(p) ps.push([a * T, b * T, p]); }
        const line = (ox, oz, pts, close) => { g.beginPath(); pts.forEach(([x, z], i) => i ? g.lineTo(X(ox + x), Z(oz + z)) : g.moveTo(X(ox + x), Z(oz + z))); if(close) g.closePath(); };
        for(const [ox, oz, p] of ps){ g.strokeStyle = '#fff'; g.lineCap = 'round'; for(const [wd, pts] of p.roads){ g.lineWidth = Math.max(1, wd * s); line(ox, oz, pts); g.stroke(); } }
        for(const [ox, oz, p] of ps){ g.fillStyle = '#b9a892'; for(const r of p.blds){ line(ox, oz, r, true); g.fill(); } }
        g.textAlign = 'center';
        for(const [ox, oz, p] of ps){ g.font = '600 11px system-ui'; g.fillStyle = '#333'; const done = new Set(); for(const [, pts, n] of p.roads){ if(!n || done.has(n) || pts.length < 2) continue; done.add(n); const i = pts.length >> 1, [ax, az] = pts[i - 1], [bx, bz] = pts[i]; let an = Math.atan2(bz - az, bx - ax); if(an > 1.5708) an -= 3.1416; if(an < -1.5708) an += 3.1416; g.save(); g.translate(X(ox + (ax + bx) / 2), Z(oz + (az + bz) / 2)); g.rotate(an); g.fillText(n, 0, 4); g.restore(); }
          if(s > 1.2){ g.font = '10px system-ui'; g.fillStyle = '#1a55a8'; for(const [x, z, n] of p.shops) g.fillText(n, X(ox + x), Z(oz + z)); }
          if(s > 3){ g.fillStyle = '#665'; for(const [x, z, n] of p.nums) g.fillText(n, X(ox + x), Z(oz + z)); } }
        g.textAlign = 'left';
      }
      g.fillStyle = '#111'; g.fillRect(8, h - 22, 100 , 3); g.font = '600 11px system-ui'; g.fillText((100 / s >= 1000 ? (100 / s / 1000).toFixed(1) + ' km' : Math.round(100 / s) + ' m') + (s > .5 ? '  ·  click to stand there' : '  ·  click to zoom in'), 8, h - 28);
      if(hover && s > .5){ g.strokeStyle = '#1763ff'; g.lineWidth = 2; g.beginPath(); g.arc(hover[0], hover[1], 6, 0, 7); g.stroke(); }
      g.save(); g.translate(X(P.x), Z(P.z)); g.rotate(P.yaw); g.fillStyle = '#1763ff'; g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(-7, 8); g.fill(); g.restore();
    }
    function openMap(){ if(!running) return; mapOpen = !mapOpen; $('.vmap').style.display = mapOpen ? 'flex' : 'none'; keys.clear(); if(mapOpen){ document.exitPointerLock && document.exitPointerLock(); view.x = P.x; view.z = P.z; view.s = view.s || .5; paintMap(); } }

    /* ---------- page ---------- */
    function dom(){
      const st = document.createElement('style'); st.textContent = `#vic{position:absolute;inset:0;z-index:6;background:#b3ccE6;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none;font:13px system-ui;color:#fff;display:none}#vic canvas.vmain{width:100%;height:100%;display:block}
#vic .box{position:absolute;background:rgba(15,18,24,.62);border-radius:10px;padding:7px 11px}#vic button{background:rgba(15,18,24,.72);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:9px 13px;font:700 12px system-ui;cursor:pointer}
#vic .vtop{position:absolute;right:10px;top:10px;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:70%}#vic .vturn{display:none;position:absolute;left:50%;top:30%;transform:translateX(-50%);background:#c8321f;padding:14px 22px;border-radius:12px;font-weight:800;font-size:18px}
#vic .vstick{display:none;position:absolute;left:24px;bottom:60px;width:120px;height:120px;border-radius:50%;background:rgba(255,255,255,.18);border:2px solid rgba(255,255,255,.4)}#vic.touch .vstick{display:block}
#vic .vmap{display:none;position:absolute;inset:4%;flex-direction:column;background:#14171d;border-radius:14px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.6);z-index:3}#vic .vmapc{flex:1;min-height:0;width:100%;cursor:crosshair}#vic .vbar{display:flex;gap:6px;padding:8px;align-items:center}#vic input{flex:1;min-width:0;padding:8px;border-radius:8px;border:0;font:14px system-ui}`;
      document.head.appendChild(st);
      root = document.createElement('div'); root.id = 'vic'; if(coarse) root.className = 'touch';
      root.innerHTML = `<canvas class="vmain"></canvas><div class="box" style="left:10px;top:10px"><b class="vw">Victoria</b><div class="va"></div><div class="vs"></div></div>
<div class="vtop"><button data-a="car">Car (E)</button><button data-a="fly">Fly (F)</button><button data-a="jump">Jump / brake</button><button data-a="map">Map (M)</button><button data-a="far">View</button><button data-a="exit">Back to WestOS</button></div>
<div class="box vload" style="left:50%;bottom:52px;transform:translateX(-50%);background:none"></div><div class="vturn">State border. Turning you back.</div><div class="vstick"></div>
<div style="position:absolute;right:6px;bottom:3px;font-size:10px;opacity:.85">© OpenStreetMap contributors · Overture · Microsoft · ABS · PTV · City of Melbourne · Vicmap</div>
<div class="vmap"><div class="vbar"><input placeholder="Search a town or suburb, or click the map to go there"><button data-a="zin">+</button><button data-a="zout">−</button><button data-a="map">Close</button></div><canvas class="vmapc"></canvas></div>`;
      screen.appendChild(root); cv = $('.vmain');
      root.addEventListener('click', e => { const a = e.target.dataset && e.target.dataset.a; if(!a) return; e.target.blur();
        if(a === 'car') car(); if(a === 'fly') fly(); if(a === 'map') openMap(); if(a === 'exit') OS.realworld.exit(); if(a === 'far'){ radius = radius >= 5 ? 1 : radius + 1; OS.toast('View distance: ' + radius + ' km'); }
        if(a === 'zin' || a === 'zout'){ view.s = Math.max(.0008, Math.min(8, view.s * (a === 'zin' ? 2 : .5))); paintMap(); } });
      const jump = $('[data-a=jump]'); jump.onpointerdown = () => keys.add('Space'); jump.onpointerup = jump.onpointerleave = () => keys.delete('Space');
      const inp = $('input'); inp.addEventListener('keydown', e => { e.stopPropagation(); if(e.key !== 'Enter') return; const q = inp.value.trim().toLowerCase(), hit = ov.towns.find(t => t[0].toLowerCase() === q) || ov.towns.find(t => t[0].toLowerCase().startsWith(q)); if(hit){ goTo(hit[1], hit[2]); inp.value = ''; openMap(); } else OS.toast('No town or suburb by that name'); });
      const mc = $('.vmapc'); let md = null;
      mc.onpointerdown = e => { md = { x: e.clientX, y: e.clientY, vx: view.x, vz: view.z, moved: false }; mc.setPointerCapture(e.pointerId); };
      mc.onpointermove = e => { if(!md){ const r = mc.getBoundingClientRect(); hover = [e.clientX - r.left, e.clientY - r.top]; if(view.s > .5) paintMap(); return; } const dx = e.clientX - md.x, dy = e.clientY - md.y; if(Math.hypot(dx, dy) > 6) md.moved = true; if(md.moved){ view.x = md.vx - dx / view.s; view.z = md.vz - dy / view.s; paintMap(); } };
      mc.onpointerup = e => { if(md && !md.moved){ const r = mc.getBoundingClientRect(), x = view.x + (e.clientX - r.left - r.width / 2) / view.s, z = view.z + (e.clientY - r.top - r.height / 2) / view.s; if(!W.isLand(x, z) || barrierCrossed(x, z)) OS.toast('That is outside Victoria'); else if(view.s < .5){ view.x = x; view.z = z; view.s = Math.min(1.5, view.s * 5); paintMap(); } else { standAt(x, z); openMap(); } } md = null; };
      mc.addEventListener('wheel', e => { e.preventDefault(); const r = mc.getBoundingClientRect(), mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2, px = view.x + mx / view.s, pz = view.z + my / view.s; view.s = Math.max(.0008, Math.min(8, view.s * (e.deltaY < 0 ? 1.3 : 1 / 1.3))); view.x = px - mx / view.s; view.z = pz - my / view.s; paintMap(); }, { passive: false });
      /* look: pointer lock with a mouse, drag on touch; left stick to move */
      let look = null, sk = null; const st2 = $('.vstick');
      const turn = (dx, dy, k) => { P.yaw += dx * k; P.pitch = Math.max(-1.4, Math.min(1.4, P.pitch - dy * k)); };
      cv.onpointerdown = e => { if(e.pointerType === 'mouse'){ try{ const p = cv.requestPointerLock(); if(p && p.catch) p.catch(() => {}); }catch(x){} } look = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
      cv.onpointermove = e => { if(document.pointerLockElement === cv) return turn(e.movementX, e.movementY, .0024); if(look && look.id === e.pointerId){ turn(e.clientX - look.x, e.clientY - look.y, .005); look.x = e.clientX; look.y = e.clientY; } };
      cv.onpointerup = cv.onpointercancel = () => look = null;
      const move = e => { const r = st2.getBoundingClientRect(); stick.x = Math.max(-1, Math.min(1, (e.clientX - r.left - 60) / 50)); stick.y = Math.max(-1, Math.min(1, (e.clientY - r.top - 60) / 50)); };
      st2.onpointerdown = e => { sk = e.pointerId; st2.setPointerCapture(sk); move(e); }; st2.onpointermove = e => { if(e.pointerId === sk) move(e); }; st2.onpointerup = st2.onpointercancel = () => { sk = null; stick.x = stick.y = 0; };
      window.addEventListener('keydown', e => { if(!running || held || e.ctrlKey || e.metaKey || e.target.tagName === 'INPUT') return; if(e.code === 'KeyM'){ openMap(); return; } if(mapOpen){ if(e.code === 'Escape') openMap(); return; } if(!e.repeat && e.code === 'KeyE') car(); if(!e.repeat && e.code === 'KeyF') fly(); keys.add(e.code); if(/Space|Arrow/.test(e.code)) e.preventDefault(); });
      window.addEventListener('keyup', e => keys.delete(e.code)); window.addEventListener('blur', () => keys.clear());
    }
    let barrierCrossed = () => false;
    async function load(){
      dom(); await add(HERE + 'models.js'); initGL();
      await add(HERE + 'shared.js');
      const [ib, eb, lb, ob, bm] = await Promise.all(['index', 'elev', 'land', 'overview'].map(n => VicShared.gz(DATA + n + '.bin')).concat(import(new URL(HERE + 'barrier.js', document.baseURI).href)));
      const json = b => JSON.parse(new TextDecoder().decode(b));
      meta = json(ib); ov = json(ob); const elev = new Int16Array(eb);
      if(meta.elevDelta){ const [, ew, eh] = meta.elev; for(let j = 0; j < eh; j++) for(let i = 1; i < ew; i++) elev[j * ew + i] += elev[j * ew + i - 1]; }
      const land = new Uint8Array(lb); W = VicShared.world(meta, elev, land);
      farImage(null); loadFar();
      barrier = bm.makeBarrier(ov.border);
      barrierCrossed = (x, z) => { let n = 0; const sx = 300, sz = 560; for(const l of ov.border) for(let i = 1; i < l.length; i++){ const [ax, az] = l[i-1], [bx, bz] = l[i], d = (x - sx) * (bz - az) - (z - sz) * (bx - ax); if(!d) continue; const t = ((ax - sx) * (bz - az) - (az - sz) * (bx - ax)) / d, u = ((ax - sx) * (z - sz) - (az - sz) * (x - sx)) / d; if(t > 0 && t < 1 && u >= 0 && u < 1) n++; } return n % 2 === 1; };
      const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
      for(let i = 0; i < count; i++){ const w = new Worker(HERE + 'worker.js'); w.onmessage = onTile; w.postMessage({ init: true, meta, elev, land, base: new URL(DATA, document.baseURI).href }); workers.push(w); }
      try{ const s = JSON.parse(localStorage.getItem('rwPosVic')); if(s && W.isLand(s.x, s.z)){ P.x = s.x; P.z = s.z; P.yaw = s.yaw; P.snap = false; } }catch(e){}
      P.y = W.height(P.x, P.z);
    }
    function loop(now){
      if(!running) return; raf = requestAnimationFrame(loop);
      const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
      if(P.snap) snap(); else if(!held && !mapOpen) step(dt);
      stream(); draw(); hud(now);
    }
    async function enter(){
      if(running) return true;
      if(!ready) ready = load().catch(e => { ready = null; if(root) root.remove(); throw e; });
      await ready;
      running = true; held = false; screen.classList.add('rw-on'); screen.classList.remove('rw-phone'); root.style.display = 'block'; last = performance.now(); raf = requestAnimationFrame(loop); return true;
    }
    function exit(){ if(!running) return; save(); running = false; cancelAnimationFrame(raf); keys.clear(); if(mapOpen){ mapOpen = false; $('.vmap').style.display = 'none'; } document.exitPointerLock && document.exitPointerLock(); root.style.display = 'none'; screen.classList.remove('rw-on'); for(const t of tiles.values()) drop(t); tiles.clear(); }
    return { enter, exit, active: () => running, inPhone: () => false, phone: () => {}, hold: on => { held = !!on; keys.clear(); }, openMap, unstuck: () => { if(running) goTo(SPAWN[0], SPAWN[1]); },
      travelTo: (x, z) => { if(!running) return false; goTo(x, z); return true; }, at: () => false, vehicles: null, drive: () => false, driveState: () => null, driveSet: () => false, quality: () => radius, cycleQuality: () => radius, state: () => ({ x: P.x, y: P.y, z: P.z, yaw: P.yaw, car: P.car, fly: P.fly, tiles: tiles.size, pending: pending.size }),
      debug: { P, step, standAt, view, goTo, keys, car, fly, openMap } };
  }
  window.VicWorld = { create };
})();
