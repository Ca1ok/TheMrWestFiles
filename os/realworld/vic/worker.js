/* VICTORIA beta map: turns one 1 km data tile into meshes, a ground texture and collision lines. */
importScripts('shared.js');
let meta, W, base, cells = new Map(); const bundles = new Map();
const LANDMARKS = [{"id":"flinders","x":256,"z":488,"r":70,"wall":[214,160,70],"mat":4,"roof":[110,112,116],"h":16},{"id":"eureka","x":132,"z":888,"r":45,"wall":[66,106,150],"mat":3,"h":297},{"id":"rialto","x":-466,"z":600,"r":50,"wall":[64,92,110],"mat":3},{"id":"townhall","x":308,"z":155,"r":35,"wall":[196,180,148],"mat":4},{"id":"gpo","x":18,"z":-22,"r":40,"wall":[214,200,170],"mat":4},{"id":"parliament","x":942,"z":-289,"r":60,"wall":[190,170,136],"mat":4},{"id":"library","x":185,"z":-422,"r":60,"wall":[196,190,176],"mat":4},{"id":"exhibition","x":757,"z":-988,"r":60,"wall":[232,222,190],"mat":4},{"id":"stpauls","x":405,"z":377,"r":40,"wall":[170,144,114],"mat":4},{"id":"arts","x":476,"z":854,"r":40},{"id":"shrine","x":907,"z":1875,"r":25},{"id":"mcg","x":1788,"z":710,"r":60}];
const T = 1000, WIDTH = [22, 7, 14, 6, 13, 6, 11, 5.5, 9, 5, 7, 7.5, 5];

onmessage = async e => {
  const m = e.data;
  if(m.init){ meta = m.meta; base = m.base; W = VicShared.world(meta, m.elev, m.land); const a = meta.index; for(let i = 0; i < a.length; i += 5) cells.set(a[i] + ',' + a[i + 1], [a[i + 2], a[i + 3], a[i + 4]]); return; }
  if(m.plan){ try{ const d = await load(m.x, m.z), S = d.s;
      postMessage({ x: m.x, z: m.z, plan: { roads: (d.r || []).map(([c, n, a]) => [widthOf(c & 15, c & 48, c >> 6), unrel(a), S[n]]),
        blds: (d.b || []).map(b => unrel(b[0])).concat((d.h || []).filter(h => h[5]).map(h => { const x = h[0] / 10, z = h[1] / 10; return [[x-4,z-5],[x+4,z-5],[x+4,z+5],[x-4,z+5]]; })),
        shops: (d.o || []).map(o => [o[0] / 10, o[1] / 10, S[o[2]]]), nums: (d.h || []).map(h => [h[0] / 10, h[1] / 10, S[h[3]].split(' ')[0]]) } }); }catch(err){ console.warn(err); } return; }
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
  const n = p.length, idx = [...Array(n).keys()];
  for(let i = idx.length - 1; i >= 0 && idx.length > 3; i--){ const a = p[idx[(i + idx.length - 1) % idx.length]], b = p[idx[i]], c = p[idx[(i + 1) % idx.length]]; if(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < .05) idx.splice(i, 1); } let area = 0; for(let i = 0, j = n - 1; i < n; j = i++) area += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  if(area < 0) idx.reverse();
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), out = [];
  let guard = 0;
  while(idx.length > 3 && guard++ < n * 3){
    let cut = false;
    for(let i = 0; i < idx.length; i++){
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length], a = p[ia], b = p[ib], c = p[ic];
      if(cr(a, b, c) <= 0) continue;
      let ok = true; for(const k of idx){ if(k === ia || k === ib || k === ic) continue; const q = p[k]; if(cr(a, b, q) > 1e-6 && cr(b, c, q) > 1e-6 && cr(c, a, q) > 1e-6){ ok = false; break; } }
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
const rgb = v => [v >> 16 & 255, v >> 8 & 255, v & 255];
function building(M, col, ring, h, kind, use, ox, oz, roadDist, look){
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
  let seen = ring.length <= 24; for(let i = 0; seen && i < ring.length; i++){ const a = ring[i], b = ring[(i + 1) % ring.length]; if(((b[0] - a[0]) * (cz - a[1]) - (b[1] - a[1]) * (cx - a[0])) * area < -Math.abs(area) * .2) seen = false; }
  const [wc, rc, rs] = look || [-1, -1, 0];                      // mapped wall colour, roof colour, roof shape
  if(wc >= 0) wall = rgb(wc); if(rc >= 0) roof = rgb(rc);
  const hip = seen && (rs >= 2 ? h <= 14 : home && rs !== 1), eave = hip ? Math.max(2.5, h - 1.4) : h;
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
  /* front door on the side nearest the street, and a chimney on some older homes */
  if(home){
    let best = null;
    for(let i = 0; i < ring.length; i++){ const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if(l < 2.4) continue; const nx = out * dz / l, nz = -out * dx / l, d = roadDist((a[0] + b[0]) / 2 + nx * 3, (a[1] + b[1]) / 2 + nz * 3)[0]; if(!best || d < best.d) best = { d, a, nx, nz, tx: dx / l, tz: dz / l, l }; }
    if(best && best.d < 30){ const { a, nx, nz, tx, tz, l } = best, P = (s, o, hh) => [a[0] + tx * s + nx * o, y + hh, a[1] + tz * s + nz * o], s = l * (.25 + r2 * .5);
      quad(M, P(s - .55, .03, 0), P(s + .55, .03, 0), P(s + .55, .03, 2.25), P(s - .55, .03, 2.25), [236,234,228], 16);
      quad(M, P(s - .46, .05, 0), P(s + .46, .05, 0), P(s + .46, .05, 2.15), P(s - .46, .05, 2.15), pick([[96,56,40],[52,60,70],[132,44,40],[66,84,72],[206,200,190]], r3), 16);
      quad(M, P(s - .9, 0, 2.45), P(s + .9, 0, 2.45), P(s + .9, 1, 2.3), P(s - .9, 1, 2.3), roof, rmat); }
    if(hip && r3 > .55) box(M, cx + 1.2, y, cz + .8, 1, 0, .28, .4, eave - .3, eave + 2.5, pick(BRICK, r), 1);
  }
  if(!hip) for(const t of earcut(ring)) tri(M, ...t.map(i => [ring[i][0], y + eave, ring[i][1]]), roof, rmat);
}

/* city landmarks, modelled by hand from general knowledge of the buildings (not from plans or photos). Positions are game metres. */
function styled(M, col, f, ox, oz){
  const { ring, mark: m } = f; let cx = 0, cz = 0; for(const p of ring){ cx += p[0]; cz += p[1]; } cx /= ring.length; cz /= ring.length;
  const y = W.height(ox + cx, oz + cz), h = m.h || f.h;
  walls(M, col, ring, ox, oz, y, y + h, m.wall, m.mat); for(const t of earcut(ring)) tri(M, ...t.map(i => [ring[i][0], y + h, ring[i][1]]), m.roof || [128,130,132], 9);
  if(m.id === 'eureka'){ walls(M, [], ring, ox, oz, y + h - 9, y + h + .05, [212,170,70], 16); walls(M, [], ring, ox, oz, y + h * .80, y + h * .80 + 2, [180,40,40], 16); }
}
function cyl(M, x, y, z, r0, r1, h, col, mat, n = 12){ for(let i = 0; i < n; i++){ const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, P = (t, r, q) => [x + Math.cos(t) * r, y + q, z + Math.sin(t) * r]; quad(M, P(a, r0, 0), P(b, r0, 0), P(b, r1, h), P(a, r1, h), col, mat); } }
function dome(M, x, y, z, r, h, col){ for(let k = 0; k < 5; k++){ const a = k / 5 * 1.5708, b = (k + 1) / 5 * 1.5708; cyl(M, x, y + Math.sin(a) * h, z, Math.cos(a) * r, Math.cos(b) * r, (Math.sin(b) - Math.sin(a)) * h, col, 16, 16); } }
function landmark(M, col, m, ox, oz, f){
  const x = m.x - ox, z = m.z - oz, y = W.height(m.x, m.z), top = y + (m.h || (f ? f.h : 14)), STONE_ = [206,192,160], COPPER = [96,150,128];
  if(m.id === 'flinders'){ cyl(M, x, top, z, 9, 9, 5, [214,160,70], 4); dome(M, x, top + 5, z, 9, 9, COPPER); cyl(M, x, top + 14, z, 1.4, 1, 4, [214,160,70], 16); dome(M, x, top + 18, z, 1.2, 2, COPPER);
    box(M, x + 55, y, z - 18, 1, 0, 3.2, 3.2, 0, 30, [206,150,70], 4); box(M, x + 55, y, z - 18, 1, 0, 3.4, 1, 24, 27, [244,240,228], 16); dome(M, x + 55, y + 30, z - 18, 3.4, 4, COPPER); }
  if(m.id === 'arts'){ for(let i = 0; i < 12; i++){ const t = i / 12, t1 = (i + 1) / 12, r = q => 22 * Math.pow(1 - q, 2.6) + 1.2; for(let k = 0; k < 8; k++){ const a = k / 8 * 6.2832, b = a + .11; quad(M, [x + Math.cos(a) * r(t), y + t * 100, z + Math.sin(a) * r(t)], [x + Math.cos(b) * r(t), y + t * 100, z + Math.sin(b) * r(t)], [x + Math.cos(b) * r(t1), y + t1 * 100, z + Math.sin(b) * r(t1)], [x + Math.cos(a) * r(t1), y + t1 * 100, z + Math.sin(a) * r(t1)], [236,236,232], 16); } cyl(M, x, y + t * 100, z, r(t) * .98, r(t) * .98, .5, [220,190,110], 16, 16); } cyl(M, x, y + 100, z, 1.2, .1, 62, [236,236,232], 16, 6); }
  if(m.id === 'library' || m.id === 'exhibition'){ const R = m.id === 'library' ? 17 : 13, base = m.id === 'library' ? top : y + 34; cyl(M, x, base - 2, z, R, R, m.id === 'library' ? 6 : 8, STONE_, 4); dome(M, x, base + (m.id === 'library' ? 4 : 6), z, R, R * .8, m.id === 'library' ? [150,170,176] : [140,146,150]); cyl(M, x, base + R * .8 + 4, z, 2.4, 2, 5, STONE_, 16); dome(M, x, base + R * .8 + 9, z, 2.4, 3, COPPER); }
  if(m.id === 'stpauls'){ for(const [dx, dz, h] of [[0, 0, 95], [-28, 8, 62], [-28, -8, 62]]){ box(M, x + dx, y, z + dz, 1, 0, 3.6, 3.6, 0, h * .55, [176,150,118], 4); cyl(M, x + dx, y + h * .55, z + dz, 4.4, .15, h * .45, [168,146,116], 16, 8); } }
  if(m.id === 'shrine'){ for(let i = 0; i < 4; i++) box(M, x, y, z, 1, 0, 30 - i * 4, 30 - i * 4, i * 1.4, (i + 1) * 1.4, [178,172,160], 16); box(M, x, y, z, 1, 0, 14, 14, 5.6, 17, [190,184,170], 16); for(const s of [-1, 1]){ for(let i = -3.5; i <= 3.5; i++){ cyl(M, x + i * 3.2, y + 5.6, z + s * 17, .8, .7, 9, [206,200,186], 16, 8); } box(M, x, y, z + s * 17, 1, 0, 13, 1.4, 14.6, 16.4, [190,184,170], 16); tri(M, [x - 13, y + 16.4, z + s * 18], [x + 13, y + 16.4, z + s * 18], [x, y + 21, z + s * 18], [190,184,170], 16); }
    for(let i = 0; i < 6; i++) box(M, x, y, z, 1, 0, 11 - i * 1.7, 11 - i * 1.7, 17 + i * 1.6, 18.6 + i * 1.6, [172,166,152], 16); col.push(x-14,z-14,x+14,z-14, x+14,z-14,x+14,z+14, x+14,z+14,x-14,z+14, x-14,z+14,x-14,z-14); }
  if(m.id === 'mcg'){ for(let i = 0; i < 8; i++){ const a = i / 8 * 6.2832 + .4, px = x + Math.cos(a) * 108, pz = z + Math.sin(a) * 100; cyl(M, px, y, pz, 1.4, .8, 75, [200,202,204], 16, 8); box(M, px, y, pz, Math.sin(a), -Math.cos(a), 6, 1, 72, 80, [236,238,240], 16); } }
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

/* a road: asphalt ribbon following the ground (plus bridge lift), kerbs, footpaths, Australian line marking (white; keep left) */
function densifyRoad(pts, lift){
  const P = [], L = [];
  for(let i = 0; i < pts.length; i++){
    if(i){ const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 8); for(let k = 1; k < n; k++){ P.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); L.push(lift ? (lift[i-1] + (lift[i] - lift[i-1]) * k / n) / 10 : 0); } }
    P.push(pts[i]); L.push(lift ? lift[i] / 10 : 0);
  }
  return { P, L };
}
/* a one-way row is a single carriageway, so it is narrower than a two-way road of the same class */
const ONEWAY_W = [14,7,11,6,9,5.5,8,5.5,7,5,6,6,5], widthOf = (cls, oneway, lanes) => lanes ? Math.max(cls >= 11 ? 6 : 4.5, lanes * 3.3 + (oneway ? .8 : 1.2)) : oneway ? ONEWAY_W[cls] : WIDTH[cls];
const DECK = 1.3, CONC = [178,176,170], KERB = [168,167,160], PATH = [184,180,172], GRASS = [104,128,70];
function road(M, P, L, cls, oneway, ox, oz, clear, onDeck, nl){
  const w = widthOf(cls, oneway, nl), lift = .05 + (12 - cls) * .004;
  const N = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; });
  const at = (i, off, up) => { const x = P[i][0] + N[i][0] * off, z = P[i][1] + N[i][1] * off; return [x, W.height(ox + x, oz + z) + L[i] + up, z]; };
  const band = (i, a, b, up, col, mat) => quad(M, at(i, a, up), at(i, b, up), at(i + 1, b, up), at(i + 1, a, up), col, mat);
  const wall = (i, o, lo, hi, col) => quad(M, at(i, o, lo), at(i + 1, o, lo), at(i + 1, o, hi), at(i, o, hi), col, 16);
  const asphalt = cls === 10 ? [104,98,92] : [66,68,72], white = [222,222,216];
  let run = 0;
  for(let i = 0; i < P.length - 1; i++){
    const l = Math.hypot(P[i+1][0] - P[i][0], P[i+1][1] - P[i][1]), mx = (P[i][0] + P[i+1][0]) / 2, mz = (P[i][1] + P[i+1][1]) / 2, high = Math.max(L[i], L[i+1]);
    const free = (s, o) => clear(mx + N[i][0] * s * o, mz + N[i][1] * s * o);
    band(i, -w/2, w/2, lift, asphalt, 11);
    /* kerbs: gutter, raised kerb, then nature strip and footpath in streets, or a paved verge on main roads */
    if(high < .5 && cls >= 4 && cls !== 10) for(const s of [-1, 1]){
      if(!free(s, w/2 + .9)) continue;
      const e = s * w / 2;
      band(i, e - s * .35, e, lift + .008, [150,149,144], 16);
      wall(i, e, lift, .2, KERB); band(i, e, e + s * .18, .2, KERB, 16);
      const street = cls >= 8;
      if(street){
        if(free(s, w/2 + 1.6)) band(i, e + s * .18, e + s * 1.7, .17, GRASS, 16);
        if(free(s, w/2 + 2.5)){ band(i, e + s * 1.7, e + s * 3.2, .18, PATH, 16); wall(i, e + s * 3.2, -.05, .18, KERB); }
      } else if(free(s, w/2 + 2)){ band(i, e + s * .18, e + s * 2.8, .19, PATH, 16); wall(i, e + s * 2.8, -.05, .19, KERB); }
    }
    /* freeways and highways: sealed shoulder and a guard rail */
    if(high < .5 && cls <= 3) for(const s of [-1, 1]){
      const o = s * (w/2 + .9); band(i, s * w/2, o, lift, [88,88,90], 11);
      if((cls === 0 || cls === 2) && free(s, w/2 + 1.1)){ quad(M, at(i, o, .45), at(i + 1, o, .45), at(i + 1, o, .8), at(i, o, .8), [168,172,176], 6); box(M, P[i][0] + N[i][0] * o, at(i, o, 0)[1], P[i][1] + N[i][1] * o, -N[i][1], N[i][0], .06, .06, 0, .8, [120,122,126], 16); }
    }
    const dash = Math.floor(run / 9) % 2 === 0, line = (o, hw) => band(i, o - hw, o + hw, lift + .014, white);
    if(oneway){ const lanes = nl || Math.max(1, Math.round(w / 3.5)); for(let k = 1; k < lanes; k++) if(Math.floor(run / 6) % 2 === 0) line(-w/2 + w * k / lanes, .06); if(cls <= 3){ line(-w/2 + .4, .09); line(w/2 - .4, .09); } }
    else if(cls <= 6){ line(-.14, .05); line(.14, .05); if(w >= 13){ if(dash){ line(-w/4, .06); line(w/4, .06); } } line(-w/2 + .5, .06); line(w/2 - .5, .06); }
    else if(cls <= 9){ line(0, .06); }
    else if(cls === 11 && w > 7){ if(dash) line(0, .045); }
    /* raised road: a solid deck with depth on bridges, an earth-retaining wall on the low end of the ramps */
    if(high > .25){
            for(const s of [-1, 1]){
        const e = s * w / 2, o = s * (w/2 + .55), y = at(i, e, lift)[1];
        if(onDeck(mx + N[i][0] * (e + s * .3), mz + N[i][1] * (e + s * .3), y)) continue;   // two decks merging: no wall between them
        band(i, e, s * (w/2 + .2), lift, [160,158,152], 16);
        wall(i, s * (w/2 + .2), lift, 1.05, CONC); band(i, s * (w/2 + .2), o, 1.05, [196,194,188], 16);
        wall(i, o, high < 3 ? -L[i] - .2 : -DECK, 1.05, CONC);
        if(high >= 3){ wall(i, s * (w/2 + .62), -.42, -.2, [120,118,114]); }
      }
      if(high >= 3){
        band(i, -w/2 - .55, w/2 + .55, -DECK, [112,110,106], 16);
        for(const o of [-w * .3, 0, w * .3]){ wall(i, o - .3, -DECK - .35, -DECK, [126,124,118]); wall(i, o + .3, -DECK - .35, -DECK, [126,124,118]); band(i, o - .3, o + .3, -DECK - .35, [104,102,98], 16); }
        if(Math.floor(run / 30) !== Math.floor((run + l) / 30) && L[i] > 4 && clear(P[i][0], P[i][1], cls)){
          const g = W.height(ox + P[i][0], oz + P[i][1]), top = L[i] - DECK - .35;
          box(M, P[i][0], g, P[i][1], N[i][1], -N[i][0], .7, .7, 0, top - .6, [170,168,162], 16);
          box(M, P[i][0], g, P[i][1], N[i][1], -N[i][0], w * .42, .9, top - .6, top, [176,174,168], 16);
        }
      }
    }
    run += l;
  }
}

/* an intersection: one clean slab of asphalt over the meeting roads, rounded kerbs, stop / give-way lines, crossings and signals */
function junction(M, J, ox, oz, free){
  const { x, z, lift, signal, arms } = J, y = (px, pz, up) => [px, W.height(ox + px, oz + pz) + lift + up, pz];
  const A = arms.map(a => ({ ...a, hw: widthOf(a.cls, a.oneway, a.lanes) / 2, dx: Math.cos(a.ang), dz: Math.sin(a.ang) })).sort((p, q) => p.ang - q.ang);
  for(const a of A) a.r = J.reach(a);
  const up = .112, edge = (a, side, d) => [x + a.dx * d - a.dz * a.hw * side, z + a.dz * d + a.dx * a.hw * side];   // side -1 / +1
  const ring = [];
  for(let i = 0; i < A.length; i++){
    const a = A[i], b = A[(i + 1) % A.length], s = edge(a, -1, a.r), e = edge(a, 1, a.r), n = edge(b, -1, b.r);
    ring.push(s, e);
    /* corner between this arm and the next, a curve through where their kerb lines meet */
    const den = a.dx * b.dz - a.dz * b.dx; let c = [(e[0] + n[0]) / 2, (e[1] + n[1]) / 2];
    if(Math.abs(den) > .2){ const t = ((n[0] - e[0]) * b.dz - (n[1] - e[1]) * b.dx) / den; if(t < 0 && t > -30) c = [e[0] + a.dx * t, e[1] + a.dz * t]; }
    const curve = []; for(let k = 0; k <= 6; k++){ const t = k / 6, u = 1 - t; curve.push([u*u*e[0] + 2*u*t*c[0] + t*t*n[0], u*u*e[1] + 2*u*t*c[1] + t*t*n[1]]); }
    ring.push(...curve.slice(1, -1));
    if(a.cls >= 4 && a.cls !== 10 && b.cls >= 4 && b.cls !== 10 && lift < .5) for(let k = 0; k < 6; k++){
      const p = curve[k], q = curve[k + 1], out = (v, d) => { const ex = v[0] - x, ez = v[1] - z, l = Math.hypot(ex, ez) || 1; return [v[0] + ex / l * d, v[1] + ez / l * d]; };
      if(![.6, 1.6, 2.6].every(d => free(...out([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d)))) continue;       // another carriageway runs there
      const P = (v, d, h) => y(...out(v, d), h);
      quad(M, P(p, 0, .1), P(q, 0, .1), P(q, 0, .2), P(p, 0, .2), KERB, 16); quad(M, P(p, 0, .2), P(q, 0, .2), P(q, .2, .2), P(p, .2, .2), KERB, 16); quad(M, P(p, .2, .19), P(q, .2, .19), P(q, 2.6, .19), P(p, 2.6, .19), PATH, 16); quad(M, P(p, 2.6, -.05), P(q, 2.6, -.05), P(q, 2.6, .19), P(p, 2.6, .19), KERB, 16);
    }
  }
  for(let i = 0; i < ring.length; i++) tri(M, y(x, z, up), y(...ring[i], up), y(...ring[(i + 1) % ring.length], up), [66,68,72], 11);
  if(lift > .5) for(let i = 0; i < ring.length; i++){ const p = ring[i], q = ring[(i + 1) % ring.length], d = lift < 3 ? -lift - .2 : -DECK; quad(M, y(...p, d), y(...q, d), y(...q, up), y(...p, up), CONC, 16); }
  if(A.length < 3) return;
  const best = A.map(a => a.cls).sort((p, q) => p - q)[1], white = [226,226,220];
  for(const a of A){
    if(!a.arrive) continue;
    const bar = (d0, d1, o0, o1, col) => { const P = (d, o) => y(x + a.dx * d - a.dz * o, z + a.dz * d + a.dx * o, up + .012); quad(M, P(d0, o0), P(d1, o0), P(d1, o1), P(d0, o1), col || white); };
    /* traffic coming in keeps left: that is the +side of an arm that points away from the junction */
    const from = a.oneway ? -a.hw + .3 : .15, to = a.hw - .3;
    const stem = !A.some(b => b !== a && Math.cos(a.ang - b.ang) < -.85);
    if(signal){
      bar(a.r + 3.6, a.r + 4.0, from, to);
      const lanes = Math.floor((to - from) / 2.9), lw = (to - from) / Math.max(1, lanes);
      for(let k = 0; k < lanes && lanes > 1; k++){
        /* lane arrows: the centre lane turns right; kerb lane goes straight (or left when there are 3+ lanes or no road ahead) */
        const o = from + lw * (k + .5), turn = k === 0 ? -1 : k === lanes - 1 && (lanes > 2 || stem) ? 1 : stem ? 1 : 0, P = (d, q) => y(x + a.dx * d - a.dz * q, z + a.dz * d + a.dx * q, up + .014), d = a.r + 8;
        bar(d + .9, d + 3.6, o - .09, o + .09);
        if(turn){ bar(d + .9, d + 1.1, Math.min(o, o + turn * .6), Math.max(o, o + turn * .6)); tri(M, P(d + .55, o + turn * .6), P(d + 1.45, o + turn * .6), P(d + 1, o + turn * 1.15), white, 0); }
        else tri(M, P(d + .9, o - .35), P(d + .9, o + .35), P(d, o), white, 0);
      }
      for(const d of [a.r + .4, a.r + 2.8]) bar(d, d + .14, -a.hw + .2, a.hw - .2);        // pedestrian crossing lines
      const px = x + a.dx * (a.r + 3.8) - a.dz * (a.hw + .9), pz = z + a.dz * (a.r + 3.8) + a.dx * (a.hw + .9), gy = W.height(ox + px, oz + pz) + lift;
      box(M, px, gy, pz, a.dx, a.dz, .07, .07, 0, 4.2, [70,74,78], 16); box(M, px, gy, pz, a.dx, a.dz, .16, .18, 3.2, 4.3, [30,32,34], 16);
      [[[220,40,30], 4.0], [[240,170,20], 3.68], [[40,190,90], 3.36]].forEach(([c, h]) => box(M, px + a.dx * .18, gy, pz + a.dz * .18, a.dx, a.dz, .02, .09, h, h + .18, c, 16));
    } else if(a.cls > best || (stem && a.cls >= best && A.length === 3)){
      for(let o = from; o < to - .3; o += 1.2) bar(a.r + .5, a.r + .8, o, o + .6);                // give way
    }
  }
}

/* car parks from mapped outlines: asphalt, kerbed edge, marked bays either side of each mapped aisle */
function parkingLots(M, lots, aisles, ox, oz, free){
  const y = (x, z, up) => [x, W.height(ox + x, oz + z) + up, z];
  const inside = (r, x, z) => { let c = false; for(let i = 0, j = r.length - 1; i < r.length; j = i++){ const [ax, az] = r[i], [bx, bz] = r[j]; if((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; };
  const face = (a, b, c, depth) => {          // split big triangles so they follow the ground
    const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if(depth < 4 && Math.max(d(a, b), d(b, c), d(c, a)) > 14){ const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ab = m(a, b), bc = m(b, c), ca = m(c, a); face(a, ab, ca, depth + 1); face(ab, b, bc, depth + 1); face(ca, bc, c, depth + 1); face(ab, bc, ca, depth + 1); }
    else tri(M, y(...a, .04), y(...b, .04), y(...c, .04), [78,80,84], 11);
  };
  const strip = (ax, az, bx, bz, hw, up, col, mat) => { const l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * hw, nz = (bx - ax) / l * hw; quad(M, y(ax + nx, az + nz, up), y(ax - nx, az - nz, up), y(bx - nx, bz - nz, up), y(bx + nx, bz + nz, up), col, mat); };
  for(const r of lots){
    const ring = r.slice(0, -1); if(ring.length < 3) continue;
    for(const t of earcut(ring)) face(...t.map(i => ring[i]), 0);
    for(let i = 0; i < ring.length; i++){ const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for(let k = 0; k < n; k++){ const px = ax + (bx - ax) * k / n, pz = az + (bz - az) * k / n, qx = ax + (bx - ax) * (k + 1) / n, qz = az + (bz - az) * (k + 1) / n; if(free((px + qx) / 2, (pz + qz) / 2)) strip(px, pz, qx, qz, .12, .13, KERB, 16); } }
  }
  for(const a of aisles) for(let i = 0; i < a.length - 1; i++){
    const [ax, az] = a[i], [bx, bz] = a[i+1], l = Math.hypot(bx - ax, bz - az); if(l < .5) continue;
    const ux = (bx - ax) / l, uz = (bz - az) / l, lot = lots.find(r => inside(r, (ax + bx) / 2, (az + bz) / 2));
    if(!lot){ strip(ax, az, bx, bz, 3, .045, [78,80,84], 11); continue; }
    for(let s = 1.3; s < l; s += 2.6) for(const side of [-1, 1]){
      const px = ax + ux * s - uz * side * 3, pz = az + uz * s + ux * side * 3, qx = ax + ux * s - uz * side * 8, qz = az + uz * s + ux * side * 8;
      if(inside(lot, qx, qz) && free(qx, qz)) strip(px, pz, qx, qz, .05, .065, [222,222,216], 0);
    }
  }
}

/* mapped street lamps, power poles, wires and fences */
function furniture(M, poles, lines, ox, oz, free){
  for(const [px, pz, kind] of poles){
    const x = px / 10, z = pz / 10; if(!free(x, z)) continue; const y = W.height(ox + x, oz + z);
    if(kind === 0){ cyl(M, x, y, z, .11, .07, 7.5, [96,100,104], 16, 6); box(M, x, y, z, 1, 0, .55, .14, 7.45, 7.62, [70,74,78], 16); }
    else { cyl(M, x, y, z, .17, .12, 10.5, [112,88,64], 16, 6); box(M, x, y, z, 1, 0, .9, .06, 9.9, 10.05, [96,74,52], 16); }
  }
  const H = [1.6, 1.3, 1.4, .8], C = [[150,118,84], [172,160,146], [74,108,52], [170,174,178]];
  for(const [kind, pts] of lines) for(let i = 0; i < pts.length - 1; i++){
    const [ax, az] = pts[i], [bx, bz] = pts[i+1], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 5)); if(l < .3) continue;
    for(let k = 0; k < n; k++){
      const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n;
      const g0 = W.height(ox + x0, oz + z0), g1 = W.height(ox + x1, oz + z1);
      if(kind === 4){ for(const o of [-.6, .6]){ const nx = -(bz - az) / l * o, nz = (bx - ax) / l * o; quad(M, [x0 + nx, g0 + 9.98, z0 + nz], [x1 + nx, g1 + 9.98, z1 + nz], [x1 + nx, g1 + 10.02, z1 + nz], [x0 + nx, g0 + 10.02, z0 + nz], [44,44,46], 0); } continue; }
      if(!free((x0 + x1) / 2, (z0 + z1) / 2)) continue;
      const t = kind === 2 ? .45 : kind === 1 ? .12 : .03, nx = -(bz - az) / l * t, nz = (bx - ax) / l * t, h = H[kind], col = C[kind];
      for(const s of [-1, 1]) quad(M, [x0 + nx * s, g0 + (kind === 3 ? .45 : 0), z0 + nz * s], [x1 + nx * s, g1 + (kind === 3 ? .45 : 0), z1 + nz * s], [x1 + nx * s, g1 + h, z1 + nz * s], [x0 + nx * s, g0 + h, z0 + nz * s], col, kind === 0 ? 2 : 16);
      quad(M, [x0 + nx, g0 + h, z0 + nz], [x1 + nx, g1 + h, z1 + nz], [x1 - nx, g1 + h, z1 - nz], [x0 - nx, g0 + h, z0 - nz], col, 16);
    }
  }
}

/* the turning bowl at the end of a court */
function bowl(M, x, z, ang, ox, oz){
  const R = 9.5, y = (r, t, up) => { const px = x + Math.cos(t) * r, pz = z + Math.sin(t) * r; return [px, W.height(ox + px, oz + pz) + up, pz]; };
  for(let i = 0; i < 24; i++){
    const a = i / 24 * 6.2832, b = (i + 1) / 24 * 6.2832; tri(M, y(0, 0, .115), y(R, a, .115), y(R, b, .115), [66,68,72], 11);
    if(Math.cos((a + b) / 2 - ang) > .86) continue;                 // where the street comes in
    quad(M, y(R, a, .2), y(R, b, .2), y(R + .25, b, .2), y(R + .25, a, .2), KERB, 16); quad(M, y(R, a, .1), y(R, b, .1), y(R, b, .2), y(R, a, .2), KERB, 16); quad(M, y(R + .25, a, .17), y(R + .25, b, .17), y(R + 1.7, b, .17), y(R + 1.7, a, .17), GRASS, 16); quad(M, y(R + 1.7, a, .18), y(R + 1.7, b, .18), y(R + 3.2, b, .18), y(R + 3.2, a, .18), PATH, 16);
  }
}

async function build(tx, tz, lod){
  const d = await load(tx, tz), ox = tx * T, oz = tz * T, M = Mesh(), col = [], near = lod === 0, S = d.s;
  const names = [], labels = [], segs = [], decks = [];
  /* roads */
  const roads = [];
  for(const [code, name, a, z] of d.r || []){
    const cls = code & 15, oneway = (code & 48) > 0, nl = code >> 6, pts = unrel(a); let lf = z || null;
    if(code & 32){ pts.reverse(); if(lf) lf = lf.slice().reverse(); }
    const { P, L } = densifyRoad(pts, lf); roads.push({ cls, oneway, nl, P, L });
    let ni = names.indexOf(S[name]); if(ni < 0) ni = names.push(S[name]) - 1;
    for(let i = 0; i < P.length - 1; i++){ segs.push(P[i][0], P[i][1], P[i+1][0], P[i+1][1], widthOf(cls, oneway, nl), ni); if(L[i] > .3 || L[i+1] > .3) decks.push(P[i][0], P[i][1], W.height(ox + P[i][0], oz + P[i][1]) + L[i], P[i+1][0], P[i+1][1], W.height(ox + P[i+1][0], oz + P[i+1][1]) + L[i+1], widthOf(cls, oneway, nl)); }
  }
  const bowls = (d.C || []).map(c => [c[0] / 10, c[1] / 10, c[2] * Math.PI / 180]);
  if(bowls.length && !names.length) names.push('');
  for(const [x, z] of bowls) segs.push(x, z, x + .01, z, 19, 0);
  /* road segments bucketed into 32 m squares: tiles have thousands of segments and tens of thousands of queries */
  let bins = null, binned = 0; const none = [];
  const near_ = (x, z) => {
    if(!bins || binned !== segs.length){ bins = new Map(); binned = segs.length;
      for(let i = 0; i < segs.length; i += 6){ const reach = segs[i+4] / 2 + 32, x0 = Math.floor((Math.min(segs[i], segs[i+2]) - reach) / 32), x1 = Math.floor((Math.max(segs[i], segs[i+2]) + reach) / 32), z0 = Math.floor((Math.min(segs[i+1], segs[i+3]) - reach) / 32), z1 = Math.floor((Math.max(segs[i+1], segs[i+3]) + reach) / 32);
        for(let u = x0; u <= x1; u++) for(let v = z0; v <= z1; v++){ const k = u * 100003 + v; let l = bins.get(k); if(!l) bins.set(k, l = []); l.push(i); } } }
    return bins.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32)) || none;
  };
  const roadDist = (x, z) => { let best = 1e9, bx = 0, bz = 0; for(const i of near_(x, z)){ const ax = segs[i], az = segs[i+1], dx = segs[i+2] - ax, dz = segs[i+3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), ex = x - ax - dx * t, ez = z - az - dz * t, q = Math.hypot(ex, ez) - segs[i+4] / 2; if(q < best){ best = q; bx = ex; bz = ez; } } return [best, bx, bz]; };
  /* junctions, then roads (which leave footpaths out wherever asphalt already is), then bowls */
  const juncs = (d.J || []).map(([jx, jz, lf, signal, a]) => { const arms = []; for(let i = 0; i < a.length; i += 3) arms.push({ ang: a[i] * Math.PI / 180, cls: a[i+1], arrive: a[i+2] & 1, oneway: (a[i+2] >> 1) & 1, lanes: a[i+2] >> 2 }); return { x: jx / 10, z: jz / 10, lift: lf / 10, signal, arms }; });
  for(const J of juncs){
    J.reach = a => { let r = a.hw + .5; for(const b of J.arms){ const s = Math.abs(Math.sin(a.ang - b.ang)), bw = widthOf(b.cls, b.oneway, b.lanes) / 2; if(s > .25) r = Math.max(r, (bw + a.hw * Math.abs(Math.cos(a.ang - b.ang))) / s + .6); else if(b !== a && Math.cos(a.ang - b.ang) > 0) r = Math.max(r, a.hw + bw + 2); } return Math.min(r, 20); };
    J.rad = Math.max(...J.arms.map(a => J.reach({ ...a, hw: widthOf(a.cls, a.oneway, a.lanes) / 2 })));
  }
  const clear = (x, z) => roadDist(x, z)[0] > .3 && !juncs.some(J => Math.hypot(x - J.x, z - J.z) < J.rad + 1);
  const pierClear = (x, z, cls) => { for(const i of near_(x, z)){ if(segs[i+4] === cls) continue; const ax = segs[i], az = segs[i+1], dx = segs[i+2] - ax, dz = segs[i+3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if(Math.hypot(x - ax - dx * t, z - az - dz * t) < segs[i+4] / 2 + 1) return false; } return true; };
  const onDeck = (x, z, y) => { for(let i = 0; i < decks.length; i += 7){ const dx = decks[i+3] - decks[i], dz = decks[i+4] - decks[i+1], t = Math.max(0, Math.min(1, ((x - decks[i]) * dx + (z - decks[i+1]) * dz) / (dx * dx + dz * dz || 1))); if(Math.hypot(x - decks[i] - dx * t, z - decks[i+1] - dz * t) < decks[i+6] / 2 - .2 && Math.abs(decks[i+2] + (decks[i+5] - decks[i+2]) * t - y) < 1.4) return true; } return false; };
  for(const r of roads) road(M, r.P, r.L, r.cls, r.oneway, ox, oz, (x, z, c) => c === undefined ? clear(x, z) : pierClear(x, z, widthOf(c, r.oneway, r.nl)), onDeck, r.nl);
  parkingLots(M, (d.K || []).map(unrel), (d.Q || []).map(q => unrel(q[0])), ox, oz, (x, z) => roadDist(x, z)[0] > .3);
  if(near) furniture(M, d.P || [], (d.F || []).map(f => [f[0], unrel(f[1])]), ox, oz, (x, z) => roadDist(x, z)[0] > .2);
  for(const J of juncs) junction(M, J, ox, oz, (x, z) => roadDist(x, z)[0] > .4);
  for(const [x, z, ang] of bowls) bowl(M, x, z, ang, ox, oz);
  /* footprints */
  const marks = LANDMARKS.filter(m => m.x >= ox && m.x < ox + T && m.z >= oz && m.z < oz + T), foot = (d.b || []).map(([ring, h, kind, use, ...more]) => ({ ring: unrel(ring), h: h / 10, kind, use, look: more.length ? more : null }));
  for(const m of marks){ let best = null, bd = m.r; const px = m.x - ox, pz = m.z - oz;     // the footprint standing on the landmark's spot, else the nearest
    for(const f of foot){ let inside = false, d = 1e9; f.ring.forEach((p, i) => { const q = f.ring[(i + 1) % f.ring.length], dx = q[0] - p[0], dz = q[1] - p[1]; if((p[1] > pz) !== (q[1] > pz) && px < p[0] + (pz - p[1]) / dz * dx) inside = !inside; const t = Math.max(0, Math.min(1, ((px - p[0]) * dx + (pz - p[1]) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(px - p[0] - dx * t, pz - p[1] - dz * t)); }); if(inside) d = 0; if(d < bd){ bd = d; best = f; } } if(best) best.mark = m; landmark(M, col, m, ox, oz, best); }
  for(const f of foot) if(f.mark && f.mark.id === 'shrine') continue; else if(f.mark && f.mark.wall) styled(M, col, f, ox, oz); else building(M, col, f.ring, f.h, f.kind, f.use, ox, oz, roadDist, f.look);
  /* real business names, hung on the nearest wall */
  const signs = [];
  for(const [sx, sz, n] of d.o || []){ const x = sx / 10 + ox, z = sz / 10 + oz; let best = 18, hit = null; for(let i = 0; i < col.length; i += 4){ const ax = col[i] + ox, az = col[i+1] + oz, dx = col[i+2] - col[i], dz = col[i+3] - col[i+1], l2 = dx * dx + dz * dz; if(l2 < 6) continue; const t = Math.max(.15, Math.min(.85, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, q = Math.hypot(x - px, z - pz); if(q < best){ const rd = roadDist(px - ox, pz - oz)[0]; if(rd < 25){ best = q; hit = [px, pz, dx, dz, Math.min(Math.sqrt(l2) * .9, 4.2)]; } } }
    if(!hit) continue; const [px, pz, dx, dz, w] = hit, l = Math.hypot(dx, dz); let nx = dz / l, nz = -dx / l; const e = roadDist(px - ox, pz - oz); if(nx * e[1] + nz * e[2] > 0){ nx = -nx; nz = -nz; } signs.push([px + nx * .16, W.height(px, pz) + 3.55, pz + nz * .16, nx, nz, w, S[n]]); }
  /* houses on real address points */
  const hs = (d.h || []).map(a => ({ x: a[0] / 10, z: a[1] / 10, yaw: a[2], label: S[a[3]], shop: a[4], units: a[5] }));
  const grid = new Map(), gk = (x, z) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
  for(const h of hs) if(!h.units) labels.push([h.x, h.z, h.label]);     // the address belongs to a real footprint
  for(const h of hs) if(h.units){ const k = gk(h.x, h.z); if(!grid.has(k)) grid.set(k, []); grid.get(k).push(h); }
  for(const h of hs){
    if(!h.units) continue;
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
  return { msg: { decks: new Float32Array(decks), signs, x: tx, z: tz, lod, mesh, inst: inst.buffer, runs, ground: pos.buffer, tex: bmp, col: colA.buffer, segs: segA.buffer, names, labels, sea }, transfer: [mesh, inst.buffer, pos.buffer, bmp, colA.buffer, segA.buffer] };
}
