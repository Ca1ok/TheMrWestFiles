/* VICTORIA beta map: turns one 1 km data tile into meshes, a ground texture and collision lines. */
importScripts('shared.js');
let meta, W, base, cells = new Map(); const bundles = new Map();
const T = 1000, WIDTH = [22, 7, 14, 6, 13, 6, 11, 5.5, 9, 5, 7, 7.5, 5];

onmessage = async e => {
  const m = e.data;
  if(m.init){ meta = m.meta; base = m.base; W = VicShared.world(meta, m.elev, m.land); const a = meta.index; for(let i = 0; i < a.length; i += 5) cells.set(a[i] + ',' + a[i + 1], [a[i + 2], a[i + 3], a[i + 4]]); return; }
  try{ const r = await build(m.x, m.z, m.lod); postMessage(r.msg, r.transfer); }
  catch(err){ postMessage({ x: m.x, z: m.z, lod: m.lod, error: String(err && err.message || err) }); }
};

async function load(x, z){
  const c = cells.get(x + ',' + z); if(!c) return { s: [] };
  const [b, off, len] = c, url = base + 't' + String(b).padStart(2, '0') + '.bin';
  let buf;
  if(bundles.has(url)) buf = (await bundles.get(url)).slice(off, off + len);
  else {
    const r = await fetch(url, { headers: { Range: 'bytes=' + off + '-' + (off + len - 1) } });
    if(r.status === 206) buf = await r.arrayBuffer();
    else if(r.ok){ const all = r.arrayBuffer(); bundles.set(url, all); buf = (await all).slice(off, off + len); }   // host without byte ranges
    else throw new Error('tile ' + r.status);
  }
  return JSON.parse(new TextDecoder().decode(await VicShared.gunzip(buf)));
}

const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const unrel = a => { const p = []; let x = 0, z = 0; for(let i = 0; i < a.length; i += 2){ x += a[i]; z += a[i + 1]; p.push([x / 10, z / 10]); } return p; };

function Mesh(){
  let cap = 1 << 16, n = 0, buf = new ArrayBuffer(cap * 24), f = new Float32Array(buf), b = new Int8Array(buf), u = new Uint8Array(buf), s = new Int16Array(buf);
  return {
    v(x, y, z, nx, ny, nz, c, mat, tu, tv){
      if(n === cap){ cap *= 2; const nb = new ArrayBuffer(cap * 24); new Uint8Array(nb).set(u); buf = nb; f = new Float32Array(buf); b = new Int8Array(buf); u = new Uint8Array(buf); s = new Int16Array(buf); }
      const o = n * 24; f[o / 4] = x; f[o / 4 + 1] = y; f[o / 4 + 2] = z; b[o + 12] = nx * 127; b[o + 13] = ny * 127; b[o + 14] = nz * 127;
      u[o + 16] = c[0]; u[o + 17] = c[1]; u[o + 18] = c[2]; u[o + 19] = mat || 0; s[o / 2 + 10] = Math.min(32000, (tu || 0) * 10); s[o / 2 + 11] = Math.min(32000, (tv || 0) * 10); n++;
    },
    done(){ return buf.slice(0, n * 24); }
  };
}
function tri(M, a, b, c, col, mat){
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; if(ny < 0){ nx = -nx; ny = -ny; nz = -nz; }
  for(const p of [a, b, c]) M.v(p[0], p[1], p[2], nx / l, ny / l, nz / l, col, mat);
}
const quad = (M, a, b, c, d, col, mat) => { tri(M, a, b, c, col, mat); tri(M, a, c, d, col, mat); };

function earcut(p){
  const n = p.length, idx = [...Array(n).keys()]; let area = 0; for(let i = 0, j = n - 1; i < n; j = i++) area += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  if(area < 0) idx.reverse();
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), out = [];
  let guard = 0;
  while(idx.length > 3 && guard++ < n * 3){
    let cut = false;
    for(let i = 0; i < idx.length; i++){
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length], a = p[ia], b = p[ib], c = p[ic];
      if(cr(a, b, c) <= 0) continue;
      let ok = true; for(const k of idx){ if(k === ia || k === ib || k === ic) continue; const q = p[k]; if(cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0){ ok = false; break; } }
      if(ok){ out.push([ia, ib, ic]); idx.splice(i, 1); cut = true; break; }
    }
    if(!cut) break;
  }
  if(idx.length === 3) out.push(idx.slice());
  return out;
}

/* walls of a footprint (+ collision lines). floor = ground at the footprint centre; walls reach below it so slopes never show a gap */
function walls(M, col, ring, ox, oz, y0, y1, color, mat){
  let area = 0; for(let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  const sgn = area > 0 ? 1 : -1; let run = 0;
  for(let i = 0; i < ring.length; i++){
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if(l < .05) continue;
    const nx = sgn * dz / l, nz = -sgn * dx / l, lo = y0 - 1.5, H = y1 - y0, k = Math.max(1, Math.round(H / 3)) * 3 / H;   // whole window rows only
    const V = [[a, lo, run, -1.5 * k], [b, lo, run + l, -1.5 * k], [b, y1, run + l, H * k], [a, y1, run, H * k]];
    for(const k of [0, 1, 2, 0, 2, 3]){ const q = V[k]; M.v(q[0][0], q[1], q[0][1], nx, 0, nz, color, mat, q[2], q[3]); }
    col.push(a[0], a[1], b[0], b[1]); run += l;
  }
}

const WALLS = [[188,106,80],[205,184,152],[222,214,200],[160,92,72],[196,160,124],[174,178,180],[232,226,214],[146,116,100]];
const ROOFS = [[150,74,58],[88,92,100],[122,58,48],[70,74,80],[176,178,176],[108,96,86]];
const GLASS = [[120,146,166],[96,120,140],[160,170,178],[176,160,140],[130,138,146]];

/* use comes from real zoning / land-use data where it exists (City of Melbourne), otherwise the style follows the footprint's size and height.
   Colours are seeded by position: there is no real colour data. */
const USE = ['', 'residential', 'commercial', 'retail', 'mixed_use', 'industrial', 'civic', 'recreation', 'outbuilding'];
const BRICK = [[166,84,62],[138,72,56],[186,120,84],[196,160,124],[120,80,66],[174,104,76]], RENDER = [[222,214,198],[205,196,180],[232,228,220],[188,180,170],[214,196,164]], BOARD = [[226,224,214],[196,208,204],[220,206,170],[176,190,200],[240,236,228]];
const GLASSC = [[92,128,150],[70,100,122],[120,150,156],[150,132,108],[96,108,122]], STONE = [[196,186,164],[170,166,158],[212,204,188],[156,142,124]];
const TILE = [[158,76,56],[128,60,48],[92,70,62],[80,82,88]], IRON = [[196,198,196],[96,104,112],[150,66,52],[76,96,84],[170,174,176]];
const AWNING = [[140,40,36],[36,72,116],[40,104,72],[60,62,68],[170,120,40]];
const pick = (a, r) => a[Math.min(a.length - 1, r * a.length | 0)];
function building(M, col, ring, h, kind, use, ox, oz, roadDist){
  let cx = 0, cz = 0; for(const p of ring){ cx += p[0]; cz += p[1]; } cx /= ring.length; cz /= ring.length;
  const y = W.height(ox + cx, oz + cz), r = hash(Math.round((ox + cx) * 7), Math.round((oz + cz) * 7)), r2 = r * 97 % 1, r3 = r * 31 % 1, u = USE[use] || '';
  h = Math.max(2.4, h);
  const tall = kind === 5 || (kind === 4 && h > 20), shed = u === 'industrial' || kind === 3, shop = u === 'retail' || u === 'mixed_use' || u === 'commercial' || kind === 6;
  const home = !tall && !shed && !shop && (kind === 1 || u === 'residential') && h <= 9;
  let wall, mat, roof, rmat = 9;
  if(tall){ const glass = u === 'residential' ? r2 > .65 : r2 > .3; wall = glass ? pick(GLASSC, r) : pick(STONE, r); mat = glass ? 3 : u === 'residential' ? 10 : 4; roof = [128,130,132]; }
  else if(shed){ wall = pick([[186,188,186],[160,168,172],[204,196,180],[120,132,140]], r); mat = 6; roof = pick(IRON, r2); rmat = 8; }
  else if(home){ const b = r2 < .55; wall = b ? pick(BRICK, r) : r2 < .8 ? pick(BOARD, r) : pick(RENDER, r); mat = b ? 1 : r2 < .8 ? 2 : 10; const iron = r3 < .4; roof = iron ? pick(IRON, r) : pick(TILE, r); rmat = iron ? 8 : 7; }
  else if(kind === 0){ wall = pick(BOARD, r); mat = 6; roof = pick(IRON, r2); rmat = 8; }
  else { wall = u === 'civic' ? pick(STONE, r) : r2 < .4 ? pick(BRICK, r) : r2 < .75 ? pick(RENDER, r) : pick(STONE, r); mat = shop ? 5 : u === 'residential' ? 10 : 4; roof = [134,134,132]; }
  /* small convex houses get a hipped roof, everything else is flat with a parapet */
  let turns = 0, area = 0; for(let i = 0; i < ring.length; i++){ const a = ring[i], b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length]; turns |= (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0 ? 1 : 2; area += a[0] * b[1] - b[0] * a[1]; }
  const hip = home && turns !== 3 && ring.length <= 12, eave = hip ? Math.max(2.5, h - 1.4) : h;
  walls(M, col, ring, ox, oz, y, y + eave, wall, mat);
  const out = area > 0 ? 1 : -1;
  for(let i = 0; i < ring.length; i++){
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if(l < .6) continue;
    const nx = out * dz / l, nz = -out * dx / l, P = (p, o, hh) => [p[0] + nx * o, y + hh, p[1] + nz * o];
    if(hip){ const A = P(a, .4, eave - .12), B = P(b, .4, eave - .12); tri(M, A, B, [cx, y + eave + Math.min(2.4, .9 + l * .06), cz], roof, rmat); quad(M, A, B, P(b, .4, eave - .3), P(a, .4, eave - .3), [228,226,220]); }
    else {
      if(h > 3.5){ quad(M, P(a, .02, eave), P(b, .02, eave), P(b, .02, eave + .6), P(a, .02, eave + .6), wall.map(v => v * .86), 16); quad(M, P(a, .12, eave + .6), P(b, .12, eave + .6), P(b, -.25, eave + .6), P(a, -.25, eave + .6), [196,194,188], 16); }
      if(shop && l > 3 && h > 3.6){ const mx = (a[0] + b[0]) / 2 + nx * 2, mz = (a[1] + b[1]) / 2 + nz * 2; if(roadDist(mx, mz)[0] < 7){ const c = pick(AWNING, hash(i, Math.round(r * 999))); quad(M, P(a, 0, 3.35), P(b, 0, 3.35), P(b, 1.7, 3.05), P(a, 1.7, 3.05), c, 16); quad(M, P(a, 1.7, 3.05), P(b, 1.7, 3.05), P(b, 1.7, 2.82), P(a, 1.7, 2.82), c, 16); } }
    }
  }
  if(!hip) for(const t of earcut(ring)) tri(M, ...t.map(i => [ring[i][0], y + eave, ring[i][1]]), roof, rmat);
}

function box(M, x, y, z, ux, uz, a, b, h0, h1, col, mat){
  const P = (p, q, h) => [x + ux * p - uz * q, y + h, z + uz * p + ux * q];
  for(const [p, q, r, s] of [[-a,-b,a,-b],[a,-b,a,b],[a,b,-a,b],[-a,b,-a,-b]]) quad(M, P(p, q, h0), P(r, s, h0), P(r, s, h1), P(p, q, h1), col, mat);
  quad(M, P(-a,-b,h1), P(a,-b,h1), P(a,b,h1), P(-a,b,h1), col, mat);
}

function house(M, col, H, ox, oz){
  const { x, z, fx, fz, w, d, shop, units, r } = H, y = W.height(ox + x, oz + z), ux = fz, uz = -fx;    // u = along the street, f = toward the street
  const P = (a, b, h) => [x + ux * a + fx * b, y + h, z + uz * a + fz * b];
  const tall = shop ? 4.4 : (units > 1 || r > .82) ? 5.8 : 2.9, style = r * 57 % 1, pickw = r * 131 % 1;
  const brick = style < .55, wall = shop ? pick(RENDER, pickw) : brick ? pick(BRICK, pickw) : style < .82 ? pick(BOARD, pickw) : pick(RENDER, pickw), mat = shop ? 5 : brick ? 1 : style < .82 ? 2 : 10;
  const ring = [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([a, b]) => { const p = P(a, b, 0); return [p[0], p[2]]; });
  walls(M, col, ring, ox, oz, y, y + tall, wall, mat);
  const iron = (r * 17 % 1) < .42, roof = iron ? pick(IRON, r * 71 % 1) : pick(TILE, r * 71 % 1), rmat = iron ? 8 : 7;
  if(shop){ quad(M, P(-w/2,-d/2,tall), P(w/2,-d/2,tall), P(w/2,d/2,tall), P(-w/2,d/2,tall), [130,132,134], 9); box(M, x + fx * d/2, y, z + fz * d/2, ux, uz, w/2, .12, tall, tall + .6, wall.map(v => v * .85), 16); quad(M, P(-w/2,d/2+.04,3.3), P(w/2,d/2+.04,3.3), P(w/2,d/2+1.6,3.0), P(-w/2,d/2+1.6,3.0), pick(AWNING, r * 3 % 1), 16); }
  else {
    const e = .45, top = tall + 1.0 + d * .09, ridge = w / 2 - Math.min(w, d) * .32, gable = style >= .55 && style < .82;
    const g = gable ? w / 2 + e * .5 : ridge;
    quad(M, P(-w/2-e,-d/2-e,tall-.1), P(w/2+e,-d/2-e,tall-.1), P(g,0,top), P(-g,0,top), roof, rmat);
    quad(M, P(-g,0,top), P(g,0,top), P(w/2+e,d/2+e,tall-.1), P(-w/2-e,d/2+e,tall-.1), roof, rmat);
    if(gable){ tri(M, P(-w/2,-d/2,tall), P(-w/2,d/2,tall), P(-w/2,0,top), wall, mat); tri(M, P(w/2,-d/2,tall), P(w/2,d/2,tall), P(w/2,0,top), wall, mat); }
    else { tri(M, P(-w/2-e,-d/2-e,tall-.1), P(-w/2-e,d/2+e,tall-.1), P(-g,0,top), roof, rmat); tri(M, P(w/2+e,-d/2-e,tall-.1), P(w/2+e,d/2+e,tall-.1), P(g,0,top), roof, rmat); }
    for(const s of [-1, 1]) quad(M, P(-w/2-e,s*(d/2+e),tall-.1), P(w/2+e,s*(d/2+e),tall-.1), P(w/2+e,s*(d/2+e),tall-.3), P(-w/2-e,s*(d/2+e),tall-.3), [232,230,224], 16);   // fascia and gutter
    box(M, x + ux * w * .28, y, z + uz * w * .28, ux, uz, .25, .35, tall, top + .35, pick(BRICK, pickw), 1);                                                                          // chimney
    if(style >= .5){ quad(M, P(-w/2,d/2,2.62), P(w/2,d/2,2.62), P(w/2,d/2+1.8,2.3), P(-w/2,d/2+1.8,2.3), roof, rmat); for(const a of [-w/2+.15, 0, w/2-.15]){ const q = P(a, d/2+1.7, 0); box(M, q[0], y, q[2], ux, uz, .05, .05, 0, 2.32, [236,234,228], 16); } }
  }
  const da = w * (r - .5) * .4, door = [[92,58,40],[50,70,90],[120,40,36],[230,230,224]][(r * 23 % 1) * 4 | 0];
  quad(M, P(da-.62,d/2+.02,0), P(da+.62,d/2+.02,0), P(da+.62,d/2+.02,2.25), P(da-.62,d/2+.02,2.25), [236,234,228], 16);
  quad(M, P(da-.5,d/2+.04,0), P(da+.5,d/2+.04,0), P(da+.5,d/2+.04,2.14), P(da-.5,d/2+.04,2.14), door, 16);
  box(M, ...(q => [q[0], y, q[2]])(P(da, d/2+.35, 0)), ux, uz, .75, .35, -.1, .16, [176,172,164], 16);
}

/* a real public transport stop (PTV): pole and route sign */
function stop(M, x, y, z, fx, fz, mode){
  const c = [[0,114,206],[120,190,32],[255,130,0]][mode - 1];
  box(M, x, y, z, 1, 0, .045, .045, 0, 2.6, [120,124,128], 16); box(M, x, y, z, fz, -fx, .28, .04, 2.6, 3.2, c, 16); box(M, x, y, z, fz, -fx, .18, .05, 2.78, 3.02, [245,245,245], 16); box(M, x, y, z, fz, -fx, .14, .05, 1.35, 1.8, [236,236,232], 16);
}

/* a road: asphalt ribbon following the ground, kerbs/footpaths in town, painted lines */
function road(M, pts, cls, ox, oz){
  const w = WIDTH[cls], lift = .05 + (12 - cls) * .004, P = [];
  for(let i = 0; i < pts.length; i++){
    if(i){ const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 16); for(let k = 1; k < n; k++) P.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
    P.push(pts[i]);
  }
  const N = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; });
  const at = (i, off, up) => { const x = P[i][0] + N[i][0] * off, z = P[i][1] + N[i][1] * off; return [x, W.height(ox + x, oz + z) + up, z]; };
  const band = (i, a, b, up, col, mat) => quad(M, at(i, a, up), at(i, b, up), at(i + 1, b, up), at(i + 1, a, up), col, mat);
  const asphalt = cls === 10 ? [104,98,92] : [66,68,72];
  let run = 0;
  for(let i = 0; i < P.length - 1; i++){
    band(i, -w/2, w/2, lift, asphalt, 11);
    if(cls >= 4 && cls !== 10){ for(const s of [-1, 1]){ band(i, s < 0 ? -w/2 - 2.2 : w/2 + .2, s < 0 ? -w/2 - .2 : w/2 + 2.2, .13, [176,174,168], 16); band(i, s < 0 ? -w/2 - .2 : w/2, s < 0 ? -w/2 : w/2 + .2, .14, [150,150,146], 16); } }
    const l = Math.hypot(P[i+1][0] - P[i][0], P[i+1][1] - P[i][1]);
    if(cls % 2 === 0 && cls <= 8){ band(i, -w/2 + .3, -w/2 + .45, lift + .01, [222,222,216]); band(i, w/2 - .45, w/2 - .3, lift + .01, [222,222,216]); band(i, -.18, -.06, lift + .01, [226,190,70]); band(i, .06, .18, lift + .01, [226,190,70]); }
    else if(cls < 12 && Math.floor(run / 9) % 2 === 0) band(i, -.08, .08, lift + .01, [215,215,210]);
    run += l;
  }
  return P;
}

async function build(tx, tz, lod){
  const d = await load(tx, tz), ox = tx * T, oz = tz * T, M = Mesh(), col = [], near = lod === 0, S = d.s;
  const names = [], labels = [], segs = [];
  /* roads */
  for(const [cls, name, a] of d.r || []){
    const P = road(M, unrel(a), cls, ox, oz);
    let ni = names.indexOf(S[name]); if(ni < 0) ni = names.push(S[name]) - 1;
    for(let i = 0; i < P.length - 1; i++) segs.push(P[i][0], P[i][1], P[i+1][0], P[i+1][1], WIDTH[cls], ni);
  }
  const roadDist = (x, z) => { let best = 1e9, bx = 0, bz = 0; for(let i = 0; i < segs.length; i += 6){ const ax = segs[i], az = segs[i+1], dx = segs[i+2] - ax, dz = segs[i+3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), ex = x - ax - dx * t, ez = z - az - dz * t, q = Math.hypot(ex, ez) - segs[i+4] / 2; if(q < best){ best = q; bx = ex; bz = ez; } } return [best, bx, bz]; };
  /* footprints */
  for(const [ring, h, kind, use] of d.b || []) building(M, col, unrel(ring), h / 10, kind, use, ox, oz, roadDist);
  /* houses on real address points */
  const hs = (d.h || []).map(a => ({ x: a[0] / 10, z: a[1] / 10, yaw: a[2], label: S[a[3]], shop: a[4], units: a[5] }));
  const grid = new Map(), gk = (x, z) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
  for(const h of hs){ const k = gk(h.x, h.z); if(!grid.has(k)) grid.set(k, []); grid.get(k).push(h); }
  for(const h of hs){
    let near2 = 14; const i = Math.floor(h.x / 16), j = Math.floor(h.z / 16);
    for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++) for(const q of grid.get((i + a) + ',' + (j + b)) || []) if(q !== h) near2 = Math.min(near2, Math.hypot(q.x - h.x, q.z - h.z));
    const r = h.r = hash(Math.round((ox + h.x) * 3), Math.round((oz + h.z) * 3));
    const yaw = (h.yaw === -999 ? r * 360 : h.yaw) * Math.PI / 180; h.fx = Math.sin(yaw); h.fz = Math.cos(yaw);
    h.w = Math.max(4.5, Math.min(8 + r * 4, near2 - 1)); h.d = 8 + (r * 7 % 1) * 5;
    const need = h.d / 2 + 3; const [q, ex, ez] = roadDist(h.x, h.z);
    if(q < need){ const l = Math.hypot(ex, ez); const push = need - q; if(l > .1){ h.x += ex / l * push; h.z += ez / l * push; } else { h.x -= h.fx * push; h.z -= h.fz * push; } if(roadDist(h.x, h.z)[0] < h.d / 2) continue; }
    house(M, col, h, ox, oz); labels.push([h.x + h.fx * h.d / 2, h.z + h.fz * h.d / 2, h.label]);
  }
  for(const [sx, sz, mode] of d.S || []){
    let x = sx / 10, z = sz / 10; const [q, ex, ez] = roadDist(x, z), l = Math.hypot(ex, ez) || 1;
    if(q < 1 && q > -12){ x += ex / l * (1 - q); z += ez / l * (1 - q); }        // stops mapped on the carriageway stand at the kerb
    stop(M, x, W.height(ox + x, oz + z) + .1, z, ex / l, ez / l, mode);
  }
  /* trees: surveyed positions, heights and crowns where the tile has them (Greater Melbourne). Elsewhere, only inside mapped parks and forest. */
  const trees = [];
  if(d.T) for(let i = 0, x = 0; i < d.T.length; i += 5){ x += d.T[i]; const px = x / 2, pz = d.T[i+1] / 2; if(roadDist(px, pz)[0] < .6) continue; trees.push([px, pz, d.T[i+2] / 2, d.T[i+3] / 2, d.T[i+4]]); }
  else {
    const parks = (d.G || []).map(p => p === 1 ? 1 : p.map(unrel));
    const inRing = (x, z, r) => { let c = false; for(let i = 0, j = r.length - 1; i < r.length; j = i++) if((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    if(parks.length){
      const water = (d.A || []).map(p => p === 1 ? 1 : p.map(unrel)), inside = (list, x, z) => list.some(p => p === 1 || (inRing(x, z, p[0]) && !p.slice(1).some(h => inRing(x, z, h))));
      const step = near ? 15 : 28;
      for(let x = step / 2; x < T; x += step) for(let z = step / 2; z < T; z += step){
        const r = hash(Math.round(ox + x), Math.round(oz + z)), px = x + (r - .5) * step * .8, pz = z + ((r * 53 % 1) - .5) * step * .8;
        if(r < .18 || !inside(parks, px, pz) || inside(water, px, pz) || !W.isLand(ox + px, oz + pz) || roadDist(px, pz)[0] < 3) continue;
        const h = 6 + (r * 7 % 1) * 12; trees.push([px, pz, h, h * (.45 + (r * 13 % 1) * .3), r * 31 % 1 < .75 ? 1 : 0]);
      }
    }
  }
  /* instances sorted into (125 m bin, species) runs so the page can pick detail by distance */
  const BIN = 125, keyOf = t => (Math.max(0, Math.min(7, t[1] / BIN | 0)) * 8 + Math.max(0, Math.min(7, t[0] / BIN | 0))) * 8 + t[4];
  trees.sort((a, b) => keyOf(a) - keyOf(b));
  const inst = new Float32Array(trees.length * 5), runs = [];
  trees.forEach((t, i) => { inst.set([t[0], W.height(ox + t[0], oz + t[1]), t[1], t[2], t[3]], i * 5); const k = keyOf(t); if(!runs.length || runs[runs.length - 1][0] !== k) runs.push([k, i, 0]); runs[runs.length - 1][2]++; });
  /* ground texture */
  const res = near ? 1024 : 256, cv = new OffscreenCanvas(res, res), g = cv.getContext('2d'), k = res / T;
  const coast = []; let sea = 0; for(let j = -1; j <= 10; j++) for(let i = -1; i <= 10; i++) if(!W.isLand(ox + i * 100 + 50, oz + j * 100 + 50)){ coast.push([i, j]); if(i >= 0 && j >= 0 && i < 10 && j < 10) sea++; }
  g.fillStyle = '#8c9a5e'; g.fillRect(0, 0, res, res);
  for(let i = 0; i < (near ? 2600 : 200); i++){ const r = hash(tx * 977 + i, tz * 571 - i); g.fillStyle = ['rgba(120,130,70,.35)','rgba(160,150,100,.30)','rgba(100,124,70,.30)'][i % 3]; g.beginPath(); g.arc(r * res, (r * 7919 % 1) * res, (2 + (r * 131 % 1) * 9) * k, 0, 7); g.fill(); }
  g.setTransform(k, 0, 0, k, 0, 0);
  const polys = (list, color) => { g.fillStyle = color; for(const p of list || []){ if(p === 1){ g.fillRect(0, 0, T, T); continue; } g.beginPath(); for(const ring of p){ unrel(ring).forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.closePath(); } g.fill('evenodd'); } };
  const strokes = (list, color, w, at) => { g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; for(const l of list || []){ g.lineWidth = at ? l[0] : w; g.beginPath(); unrel(at ? l[1] : l[0]).forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.stroke(); } };
  polys(d.U, 'rgba(168,160,142,.62)'); polys(d.G, '#6d8a4c');
  strokes(d.t, '#a5825c', 3.2); strokes(d.p, '#bdb6a4', 2); strokes(d.w, '#5d89a8', 0, true); polys(d.A, '#4f7f9f');
  if(coast.length){ g.fillStyle = '#3f7294'; for(const [i, j] of coast){ g.beginPath(); g.arc(i * 100 + 50, j * 100 + 50, 72, 0, 7); g.fill(); } }
  const bmp = cv.transferToImageBitmap();
  /* ground mesh (32 x 32) */
  const G = 32, pos = new Float32Array((G + 1) * (G + 1) * 5);
  for(let j = 0; j <= G; j++) for(let i = 0; i <= G; i++){ const x = i * T / G, z = j * T / G; pos.set([x, W.height(ox + x, oz + z), z, i / G, j / G], (j * (G + 1) + i) * 5); }
  const mesh = M.done(), colA = new Float32Array(col.map((v, i) => v + (i & 1 ? oz : ox))), segA = new Float32Array(segs);
  return { msg: { x: tx, z: tz, lod, mesh, inst: inst.buffer, runs, ground: pos.buffer, tex: bmp, col: colA.buffer, segs: segA.buffer, names, labels, sea }, transfer: [mesh, inst.buffer, pos.buffer, bmp, colA.buffer, segA.buffer] };
}
