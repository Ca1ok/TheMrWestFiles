#!/usr/bin/env python3
"""tools/make-westnida.py — builds os/realworld/westnida-data.js (the BETA map's ground) from a reference picture of the state of Westnida.
   usage: python3 tools/make-westnida.py path/to/map_ref.webp
   What it extracts (estimates, not survey data): the coastline (sea colour vs land), lakes, and a relief proxy (local hill-shading texture of the green land, normalised) → metres in terrain.js.
   Output: signed distance to the coast + relief + lake bits on an 8-px grid (1 px = 4 m), and the regions list (names → centres) used by regions.js."""
import sys, base64, json, numpy as np
from PIL import Image
import scipy.ndimage as ndi
import cv2
from skimage.filters import sato, apply_hysteresis_threshold
from skimage.morphology import skeletonize
src = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/map_ref.webp'
M, CP = 4.0, 8                                   # metres per source pixel, source pixels per data cell
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32); H, W = a.shape[:2]; r, g, b = a[..., 0], a[..., 1], a[..., 2]
sea = (r < 75) & (b > 185) & (g > 165)
land = ~sea
land = ndi.binary_opening(land, iterations=3)
lab, n = ndi.label(land); sizes = ndi.sum(land, lab, range(1, n + 1)); keep = np.zeros_like(land)
for i in np.argsort(sizes)[::-1][:40]:
    if sizes[i] > 3000: keep |= (lab == i + 1)
S = W / 1650.0                                    # the picture is laid out at 1650 px wide in my notes
keep[:int(450 * S) if False else 520, :470] = False                      # legend box
keep[int(2060):int(2450), int(1400):] = False                            # seal + title
keep[:75, :] = False; keep[-70:, :] = False; keep[:, :75] = False; keep[:, -70:] = False   # frame
land = keep
# water bodies: the ocean touches the border, everything else is a lake
water = ~land; wl, wn = ndi.label(water); border = set(np.unique(np.concatenate([wl[0], wl[-1], wl[:, 0], wl[:, -1]]))) - {0}
ocean = np.isin(wl, list(border)); lake = water & ~ocean
# relief proxy: texture energy of the green land (roads/labels/urban excluded), blurred, normalised
lum = (0.3 * r + 0.59 * g + 0.11 * b); greenish = (g > r + 14) & (g > b - 6) & land
mean = ndi.uniform_filter(lum, 25); var = ndi.uniform_filter(lum * lum, 25) - mean * mean; tex = np.sqrt(np.maximum(var, 0)) * greenish
dark = np.clip((170 - ndi.gaussian_filter(lum, 30)) / 80, 0, 1) * greenish          # darker green = higher on this map
rel = ndi.gaussian_filter(tex / 14.0, 40) * 0.6 + ndi.gaussian_filter(dark, 40) * 0.4
rel = ndi.gaussian_filter(rel * (ndi.gaussian_filter(greenish.astype(float), 40)), 8)
rel = np.clip(rel / np.percentile(rel[land], 98), 0, 1) * land
# origin: put the downtown plateau (2500 x 600 m) on the best stretch of mainland near Vice City / the airport
best = None; hx, hy = int(1250 / M), int(300 / M)
for cx in range(int(1100 * S), int(1450 * S), 12):
    for cy in range(int(1330 * S), int(1580 * S) if int(1580 * S) < H else H - 1, 12):
        f = land[cy - hy:cy + hy:6, cx - hx:cx + hx:6].mean()
        if best is None or f > best[0] + 1e-9: best = (f, cx, cy)
_, CX, CY = best
# data grids (cell centres), world x = (px - CX)*M + 450, z = (py - CY)*M
nx, nz = W // CP, H // CP
dl = ndi.distance_transform_edt(land); dw = ndi.distance_transform_edt(~land); sd_px = np.where(land, dl, -dw) * M          # metres, + inland
def cells(arr): return arr[:nz * CP, :nx * CP].reshape(nz, CP, nx, CP).mean(axis=(1, 3))
sd = np.clip(np.round(cells(sd_px) / 8.0) + 128, 0, 255).astype(np.uint8)
rl = np.clip(np.round(cells(rel) * 255), 0, 255).astype(np.uint8)
lk = np.packbits((cells(lake.astype(np.float32)) > 0.5).astype(np.uint8).ravel())
def dist_to_world(px, py): return [round((px - CX) * M + 450), round((py - CY) * M)]

# ================= ROADS: ridge-detect the white road lines, skeletonise, trace into a graph, simplify =================
lumn = lum / 255.0; satn = (a.max(axis=2) - a.min(axis=2)) / 255.0
land3 = ndi.binary_dilation(land, iterations=3); land3[:110, :] = False; land3[-110:, :] = False; land3[:, :110] = False; land3[:, -110:] = False      # inside the frame (its highway shields are not roads)
ridge = sato(lumn, sigmas=[1.5, 2.2, 3.2], black_ridges=False); cm = land3 & (satn < 0.35) & (lumn > 0.5)
road = apply_hysteresis_threshold(ridge * cm, np.percentile(ridge[land3], 88), np.percentile(ridge[land3], 94))
LABELS = [(690, 955, 428, 482), (590, 812, 873, 917), (1018, 1292, 788, 838), (1038, 1178, 1162, 1198), (1322, 1492, 1088, 1128), (1048, 1338, 1272, 1322), (543, 818, 1628, 1672), (428, 578, 782, 838), (868, 982, 1532, 1568), (898, 972, 1274, 1306), (691, 797, 1486, 1512), (678, 748, 1568, 1612), (836, 1010, 1288, 1316), (1112, 1235, 708, 752), (1040, 1135, 880, 910), (1145, 1285, 1212, 1236), (415, 525, 905, 1075)]   # big headings + the race-track loops (1650-px layout)
for x0, x1, y0, y1 in LABELS: road[int(y0 * S) - 6:int(y1 * S) + 6, int(x0 * S) - 6:int(x1 * S) + 6] = False
rl_, rn_ = ndi.label(road, structure=np.ones((3, 3))); rs_ = ndi.sum(road, rl_, range(1, rn_ + 1)); road = np.isin(rl_, [i + 1 for i, v in enumerate(rs_) if v > 320])
rdt = ndi.distance_transform_edt(road); sk = skeletonize(road); l2, n2 = ndi.label(sk, structure=np.ones((3, 3))); ln2 = ndi.sum(sk, l2, range(1, n2 + 1)); sk = np.isin(l2, [i + 1 for i, v in enumerate(ln2) if v > 160])
nbc = (ndi.convolve(sk.astype(np.uint8), np.ones((3, 3)), mode='constant') - sk) * sk; jn_ = (nbc >= 3) & sk; jd_ = ndi.binary_dilation(jn_, structure=np.ones((3, 3))) & sk
jl_, jc_n = ndi.label(jd_, structure=np.ones((3, 3))); jcent = [(float(xx), float(yy)) for yy, xx in [ndi.center_of_mass(jl_ == i + 1) for i in range(jc_n)]]
rest_ = sk & ~jd_; rl2, rn2 = ndi.label(rest_, structure=np.ones((3, 3))); objs = ndi.find_objects(rl2); D8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]; redges = []
for i, sl in enumerate(objs):
    ys, xs = np.nonzero(rl2[sl] == i + 1); pix = set(zip((ys + sl[0].start).tolist(), (xs + sl[1].start).tolist()))
    nb_ = lambda q: [(q[0] + dy, q[1] + dx) for dy, dx in D8 if (q[0] + dy, q[1] + dx) in pix]
    ends = [q for q in pix if len(nb_(q)) <= 1]; cur = ends[0] if ends else next(iter(pix)); path = [cur]; seen = {cur}
    while True:
        nx_ = sorted([q for q in nb_(cur) if q not in seen], key=lambda q: abs(q[0] - cur[0]) + abs(q[1] - cur[1]))
        if not nx_: break
        cur = nx_[0]; path.append(cur); seen.add(cur)
    def jat(q):
        for dy, dx in D8 + [(0, 0)]:
            yy, xx = q[0] + dy, q[1] + dx
            if 0 <= yy < H and 0 <= xx < W and jl_[yy, xx] > 0: return int(jl_[yy, xx]) - 1
        return None
    redges.append({'p': [(xx, yy) for yy, xx in path], 'a': jat(path[0]), 'b': jat(path[-1]), 't': float(np.median([rdt[q] for q in path]) * 2)})
redges = [e for e in redges if not ((e['a'] is None) != (e['b'] is None) and len(e['p']) < 16) and len(e['p']) >= 4]
for e in redges:
    if e['a'] is not None: e['p'] = [jcent[e['a']]] + e['p']
    if e['b'] is not None: e['p'] = e['p'] + [jcent[e['b']]]
from collections import defaultdict
def tangent(e, side, k=9):                                                         # unit direction leaving the junction at end `side` of edge e
    P = e['p'] if side == 'a' else e['p'][::-1]; q = P[min(k, len(P) - 1)]; v = np.array([q[0] - P[0][0], q[1] - P[0][1]], dtype=np.float64); n = np.linalg.norm(v); return v / n if n else v
def join(e1, s1, e2, s2):                                                           # e1 ends (side s1) where e2 starts (side s2): one longer road
    p1 = e1['p'] if s1 == 'b' else e1['p'][::-1]; a1 = e1['a'] if s1 == 'b' else e1['b']; p2 = e2['p'] if s2 == 'a' else e2['p'][::-1]; b2 = e2['b'] if s2 == 'a' else e2['a']
    n1, n2 = len(e1['p']), len(e2['p']); return {'p': p1 + p2[1:], 'a': a1, 'b': b2, 't': (e1['t'] * n1 + e2['t'] * n2) / (n1 + n2)}
chg = True
while chg:                                                                         # a road continues straight through a junction: pair the two edges that leave it in opposite directions (turn < 35°), until nothing more joins
    chg = False; inc = defaultdict(list)
    for k, e in enumerate(redges):
        if e['a'] is not None: inc[e['a']].append((k, 'a'))
        if e['b'] is not None: inc[e['b']].append((k, 'b'))
    bj = None
    for j, l in inc.items():
        for x in range(len(l)):
            for y in range(x + 1, len(l)):
                (k1, s1), (k2, s2) = l[x], l[y]
                if k1 == k2: continue
                cosang = float(np.dot(tangent(redges[k1], s1), tangent(redges[k2], s2)))            # -1 = perfectly straight through
                if cosang < -0.82 and (bj is None or cosang < bj[0]): bj = (cosang, k1, s1, k2, s2)
    if bj:
        _, k1, s1, k2, s2 = bj; new_e = join(redges[k1], s1, redges[k2], s2) if s1 == 'b' else join(redges[k2], s2, redges[k1], s1) if s2 == 'b' else join(redges[k1], 'a', redges[k2], s2)
        redges = [e for q, e in enumerate(redges) if q not in (k1, k2)] + [new_e]; chg = True
redges = [e for e in redges if len(e['p']) >= 30]
for e in redges: e['s'] = cv2.approxPolyDP(np.array(e['p'], dtype=np.float32).reshape(-1, 1, 2), 1.3, False).reshape(-1, 2).tolist()
ths = np.array([e['t'] for e in redges]); T1, T2 = np.percentile(ths, 60), np.percentile(ths, 40)                # class by drawn thickness: widest = interstate (3+3 lanes), middle = highway (2+2), rest = county route (1+1)
# the route SHIELDS printed on the picture decide what a road is (Interstate 297/404/97/397 = 3+3 lanes with a median, U.S./state routes 35/628/183/82/1A = 2+2, county route 62 = 1+1); (x, y, class) in the picture's 1650-px layout
SHIELDS = [(690, 605, 2), (938, 601, 2), (541, 858, 2), (543, 1116, 2), (826, 1182, 2), (1190, 659, 2), (1236, 859, 2), (1120, 1093, 2), (1069, 1361, 2), (1157, 1262, 2),
           (920, 666, 1), (908, 892, 1), (908, 1160, 1), (1017, 1497, 1), (968, 381, 1), (686, 505, 1), (695, 1016, 1), (521, 1210, 1), (663, 1377, 1), (1144, 1563, 1), (624, 1971, 1), (815, 1966, 1), (1027, 1768, 1), (583, 933, 0), (971, 918, 0)]
def shield_class(e):
    pts = np.array(e['s'], dtype=np.float64); best = -1
    for (sx, sy, sc) in SHIELDS:
        d = np.min(np.hypot(pts[:, 0] - sx * S, pts[:, 1] - sy * S))
        if d < 46: best = max(best, sc)
    return best
rpts = []; rmeta = []
for e in redges:
    sc = shield_class(e); tc = 1 if e['t'] >= T1 else 0       # without a shield: at most a 2+2 highway if it is drawn thick, else a county route
    cls = sc if sc >= 0 else tc
    rmeta.append((cls, len(rpts), len(e['s'])))
    for (px, py) in e['s']: rpts.append(dist_to_world(px, py))
rp = np.array(rpts, dtype=np.int16)
print('roads: %d edges, %d points, %.0f km, thickness classes at %.1f / %.1f px' % (len(redges), len(rpts), sum(np.sum(np.hypot(*np.diff(np.array(e['s']), axis=0).T)) for e in redges) * M / 1000, T2, T1))

# ================= URBAN ZONES: the grey city fill → density grid + one street-grid orientation per city =================
urb = (lum > 140) & (lum < 232) & ((b - r) > 7) & ((b - r) < 36) & ((g - r) > 3) & ((g - r) < 20) & (b >= g - 4) & land                      # the grey-blue fill the picture uses for built-up land
urb &= ~(ndi.binary_dilation(road, iterations=2))                                        # road lines are not fill
for (x0, x1, y0, y1) in [(815, 1000, 1235, 1385), (385, 530, 1830, 1990)]: urb[int(y0 * S):int(y1 * S), int(x0 * S):int(x1 * S)] = False        # the two airports are paved, not towns
dens = ndi.uniform_filter(urb.astype(np.float32), 40); dens = ndi.gaussian_filter(dens, 14)
core = dens > 0.30; core = ndi.binary_opening(core, iterations=2); ul, un = ndi.label(core); areas = ndi.sum(core, ul, range(1, un + 1))
order = [i for i in np.argsort(areas)[::-1] if areas[i] > 2200]; ids = np.zeros(core.shape, np.uint8); comps = []
gy, gx = np.gradient(ndi.gaussian_filter(lum, 1.2))
for rank, i in enumerate(order[:60]):
    m = ul == i + 1; ids[m] = rank + 1; ys, xs = np.nonzero(m); cxp, cyp = xs.mean(), ys.mean()
    gxx = (gx[m] ** 2).sum(); gyy = (gy[m] ** 2).sum(); gxy = (gx[m] * gy[m]).sum(); th = 0.5 * np.arctan2(2 * gxy, gxx - gyy) + np.pi / 2           # dominant street direction from the picture's own line work
    wc = dist_to_world(cxp, cyp); comps.append({'x': wc[0], 'z': wc[1], 'a': int(areas[i] * M * M / 1e4), 'th': round(float(th), 3), 'r': round(float(np.sqrt(areas[i] / np.pi) * M))})
ucell = lambda arr: arr[:nz * CP, :nx * CP].reshape(nz, CP, nx, CP)
dcell = np.clip(np.round(ucell(dens).mean(axis=(1, 3)) * 255 / 0.9), 0, 255).astype(np.uint8)
icell = np.zeros((nz, nx), np.uint8); blk = ucell(ids)
for j in range(nz):
    for i in range(nx):
        v = blk[j, :, i, :].ravel(); v = v[v > 0]
        if len(v) > CP * CP * 0.35: icell[j, i] = np.bincount(v).argmax()
print('urban zones: %d cities, largest %d ha' % (len(comps), comps[0]['a'] if comps else 0))
# regions, in the picture's own 1650-px layout → world metres. Western names; (name, x, y, radius m, kind)
R = [('Silverlode County', 820, 455, 1900, 'county'), ('Tumbleweed County', 700, 895, 1700, 'county'), ('Bronco County', 1155, 815, 1500, 'county'), ('Prospect County', 1190, 1300, 1700, 'county'), ('Dry Gulch County', 680, 1650, 1700, 'county'),
 ('Boomtown', 1130, 1235, 650, 'place'), ('Sundown Beach', 1408, 1105, 520, 'place'), ('Westfield Airport', 935, 1285, 700, 'place'), ('Fort Calico', 505, 810, 520, 'place'), ('Saddle Island', 405, 678, 420, 'place'), ('Mesquite Point', 475, 1190, 420, 'place'),
 ('Cactus Flats', 915, 805, 420, 'place'), ('Hangtown', 925, 1550, 520, 'place'), ('Prairie Bend', 745, 1500, 520, 'place'), ('Dusty Gulch', 628, 492, 380, 'place'), ('Gristmill', 1088, 520, 380, 'place'), ('Sheriffs Rest', 1085, 895, 420, 'place'),
 ('Bonanza', 795, 320, 380, 'place'), ('Spur Key', 937, 1883, 520, 'place'), ('Last Chance Keys', 455, 1960, 700, 'place'), ('Sundown Sands', 1220, 730, 420, 'place'), ('Copper Springs', 760, 945, 380, 'place'), ('Mount Cinder National Park', 820, 512, 900, 'place'),
 ('Lake Sagebrush', 1000, 720, 700, 'place'), ('Buckskin Slough', 793, 1075, 520, 'place'), ('Breakwater Quarry', 715, 1318, 520, 'place'), ('Saloon Row', 1025, 1222, 300, 'place'), ('Chuckwagon Quarter', 1090, 1205, 300, 'place'), ('Tequila Flats', 1105, 1345, 400, 'place'), ('Peacock Bay', 1100, 1445, 420, 'place'), ('Bluegrass', 925, 1430, 420, 'place')]
regions = [{'n': n, 'x': dist_to_world(px * S, py * S)[0], 'z': dist_to_world(px * S, py * S)[1], 'r': rr, 'k': k} for (n, px, py, rr, k) in R]
data = {'M': M, 'cp': CP, 'nx': nx, 'nz': nz, 'ox': 450 - CX * M, 'oz': -CY * M, 'sd': base64.b64encode(sd.tobytes()).decode(), 'rel': base64.b64encode(rl.tobytes()).decode(), 'lk': base64.b64encode(lk.tobytes()).decode(), 'regions': regions, 'rp': base64.b64encode(rp.tobytes()).decode(), 'rm': base64.b64encode(np.array(rmeta, dtype=np.uint32).tobytes()).decode(), 'ud': base64.b64encode(dcell.tobytes()).decode(), 'ui': base64.b64encode(icell.tobytes()).decode(), 'comps': comps}
out = """/* REALWORLD · westnida-data — GENERATED by tools/make-westnida.py from the Westnida reference picture. Do not edit by hand.
 * BETA MAP ground: signed distance to the coast (8 m units, +128), relief (0..255) and lake bits on a 32 m grid, plus the regions list. Loaded ONLY when an administrator switches the beta map on (Settings → Administrator). */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWWestnida = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const D = %s;
  const dec = s => { if(typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), u = new Uint8Array(b.length); for(let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  return { on: true, M: D.M, cp: D.cp, nx: D.nx, nz: D.nz, ox: D.ox, oz: D.oz, sd: dec(D.sd), rel: dec(D.rel), lk: dec(D.lk), regions: D.regions, cell: D.M * D.cp, rp: new Int16Array(dec(D.rp).buffer.slice(0)), rm: new Uint32Array(dec(D.rm).buffer.slice(0)), ud: dec(D.ud), ui: dec(D.ui), comps: D.comps };
});
""" % json.dumps(data, separators=(',', ':'))
open('os/realworld/westnida-data.js', 'w').write(out)
print('plateau land fraction %.2f' % best[0], 'origin px', CX, CY, 'cells', nx, nz, 'bytes', len(out))
