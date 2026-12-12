#!/usr/bin/env python3
"""stage 6 — the road network from the owner's hand-made road MASK (Untitled.png, 7680 x 4320, white lines on black; the island is mirrored+rotated, see half2mask.npy).
   The mask is the geometry (clean, no labels); the original map supplies each road's drawn width and freeway colour; gaps in the mask are filled from stage 1/2's own extraction of the original map, and the
   remaining end-to-end gaps are bridged along the road's direction. Filled blobs of the mask are airports/aprons: the two big ones are classified (international vs military) and their runways extracted.
   usage: python3 stage6_mask_roads.py [mask.png]     output: work/roads.json (half-res px, same format as stage 2), work/airports.json"""
import numpy as np, cv2, json, os, sys, scipy.ndimage as ndi
from skimage.morphology import skeletonize
from scipy.spatial import cKDTree
from skan import Skeleton
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
sys.path.insert(0, os.path.dirname(__file__)); from common import *
MASK = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/Untitled.png'
A = np.load(os.path.join(os.path.dirname(__file__), 'half2mask.npy')); Ai = np.linalg.inv(A)          # half-res px -> mask px (and back)
m = (np.asarray(Image.open(MASK).convert('L')) > 40).astype(np.uint8); Hm, Wm = m.shape
cl = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
# ---- filled blobs = airports / aprons / car parks
op = cv2.morphologyEx(cl, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))); lab, n = ndi.label(op); sz = ndi.sum(op, lab, range(1, n + 1)); blobs = []
for i in np.argsort(sz)[::-1][:40]:
    if sz[i] < 1500: break
    ys, xs = np.nonzero(lab == i + 1); blobs.append({'id': int(i + 1), 'area': int(sz[i]), 'x0': int(xs.min()), 'x1': int(xs.max()), 'y0': int(ys.min()), 'y1': int(ys.max())})
airports = [b for b in blobs if b['area'] > 30000]                                                       # the two airports (international = the larger, military = the smaller: confirmed by the owner)
airports.sort(key=lambda b: -b['area'])
for k, b in enumerate(airports): b['kind'] = 'international' if k == 0 else 'military'; b['name'] = 'Westfield International Airport' if k == 0 else 'Fort Calico Air Station'
print('airports', [(b['kind'], b['area']) for b in airports], 'blobs', len(blobs), flush=True)
apron = cv2.dilate((np.isin(lab, [b['id'] for b in blobs])).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
# ---- runways: long straight skeleton branches inside the airport blobs
runways = []
for b in airports:
    sub = (lab == b['id']); sk = skeletonize(sub); S = Skeleton(sk, keep_images=False); dtb = ndi.distance_transform_edt(sub)
    for i in range(S.n_paths):
        c = S.path_coordinates(i)
        if len(c) < 90: continue
        p0, p1 = c[0], c[-1]; chord = float(np.hypot(*(p1 - p0))); w = float(np.median(dtb[c[:, 0], c[:, 1]]) * 2)
        if chord / len(c) < 0.93 or chord < 180 or w < 10: continue
        runways.append({'airport': b['kind'], 'p': [[float(p0[1]), float(p0[0])], [float(p1[1]), float(p1[0])]], 'w_px': round(w, 1), 'len_px': round(chord, 1)})
print('runways', len(runways), [(r['airport'], r['len_px'], r['w_px']) for r in runways], flush=True)
roads_m = (cl > 0) & ~apron
# ---- skeleton of the mask + fill gaps from my own extraction of the original map
sk = skeletonize(roads_m)
mine = np.load(os.path.join(WORK, 'road.npy')) & ~np.load(os.path.join(WORK, 'apron.npy')); mine_sk = np.zeros_like(sk)
ys, xs = np.nonzero(skeletonize(mine)); pts = (A @ np.vstack([xs, ys, np.ones_like(xs)]).astype(np.float64))[:2].T.round().astype(int); ok = (pts[:, 0] >= 0) & (pts[:, 0] < Wm) & (pts[:, 1] >= 0) & (pts[:, 1] < Hm); mine_sk[pts[ok, 1], pts[ok, 0]] = True
near = ndi.distance_transform_edt(~ndi.binary_dilation(sk, iterations=1)); fill = mine_sk & (near > 8) & ~apron
print('mask skeleton px', int(sk.sum()), 'gap-fill px from the original map', int(fill.sum()), flush=True)
sk = sk | skeletonize(ndi.binary_dilation(fill, iterations=2))
# ---- bridge remaining end-to-end gaps along the road's direction
nb = ndi.convolve(sk.astype(np.uint8), np.ones((3, 3)), mode='constant') - sk; ends = np.argwhere(sk & (nb == 1)); ys_all, xs_all = np.nonzero(sk); tree = cKDTree(np.stack([ys_all, xs_all], 1)); bridged = 0
for (y, x) in ends:
    idx = tree.query_ball_point([y, x], 26); cand = [(ys_all[j], xs_all[j]) for j in idx]
    # direction of the end: from the skeleton pixels within 9 px
    near_pts = np.array([c for c in cand if np.hypot(c[0] - y, c[1] - x) <= 9], float)
    if len(near_pts) < 4: continue
    d = np.array([y, x]) - near_pts.mean(0); L = float(np.hypot(*d)); 
    if L < 0.5: continue
    d /= L; best = None
    for (cy, cx) in cand:
        v = np.array([cy - y, cx - x], float); dist = float(np.hypot(*v))
        if dist < 7 or dist > 26: continue
        if float(np.dot(v / dist, d)) < 0.8: continue
        if np.hypot(cy - near_pts[:, 0].mean(), cx - near_pts[:, 1].mean()) < 12: continue                    # not back onto its own branch
        if best is None or dist < best[0]: best = (dist, cy, cx)
    if best: cv2.line(sk_u8 := sk.view(np.uint8), (int(x), int(y)), (int(best[2]), int(best[1])), 1, 1); bridged += 1
sk = sk_u8.astype(bool) if bridged else sk; sk = skeletonize(ndi.binary_dilation(sk, iterations=1))
print('bridged gaps', bridged, 'final skeleton px', int(sk.sum()), flush=True)
# ---- graph: branches, straight-through joins
S = Skeleton(sk, keep_images=False); n = S.n_paths; edges = []
for i in range(n):
    c = S.path_coordinates(i)
    if len(c) < 2: continue
    edges.append({'p': np.stack([c[:, 1], c[:, 0]], 1).astype(np.float32), 'a': int(S.paths.indices[S.paths.indptr[i]]), 'b': int(S.paths.indices[S.paths.indptr[i + 1] - 1])})
print('branches', len(edges), flush=True)
def tang(e, side, k=14):
    P = e['p'] if side == 'a' else e['p'][::-1]; q = P[min(k, len(P) - 1)]; v = q - P[0]; l = float(np.hypot(*v)); return v / l if l else v
alive = set(range(len(edges))); changed = True; rounds = 0
while changed and rounds < 60:
    changed = False; rounds += 1; ends = {}
    for k in alive:
        for s, nid in (('a', edges[k]['a']), ('b', edges[k]['b'])): ends.setdefault(nid, []).append((k, s))
    for nid, lst in ends.items():
        if len(lst) < 2: continue
        best = None
        for x in range(len(lst)):
            for y in range(x + 1, len(lst)):
                (k1, s1), (k2, s2) = lst[x], lst[y]
                if k1 == k2: continue
                cs = float(np.dot(tang(edges[k1], s1), tang(edges[k2], s2)))
                if cs < -0.80 and (best is None or cs < best[0]): best = (cs, k1, s1, k2, s2)
        if best:
            _, k1, s1, k2, s2 = best; e1, e2 = edges[k1], edges[k2]
            p1 = e1['p'] if s1 == 'b' else e1['p'][::-1]; a1 = e1['a'] if s1 == 'b' else e1['b']; p2 = e2['p'] if s2 == 'a' else e2['p'][::-1]; b2 = e2['b'] if s2 == 'a' else e2['a']
            edges.append({'p': np.concatenate([p1, p2[1:]]), 'a': a1, 'b': b2}); alive.discard(k1); alive.discard(k2); alive.add(len(edges) - 1); changed = True
print('joined to', len(alive), 'roads', flush=True)
# ---- attributes from the original map (width + freeway colour), sampled at the road's half-res position
dt = np.load(os.path.join(WORK, 'dt.npy')).astype(np.float32); cream = np.load(os.path.join(WORK, 'cream.npy')); Hh, Wh = dt.shape
cream_d = ndi.binary_dilation(cream, iterations=2); dmax = ndi.maximum_filter(dt, size=5)
out = []
for k in alive:
    P = edges[k]['p']
    if len(P) < 6: continue
    ap = cv2.approxPolyDP(P.reshape(-1, 1, 2), 1.5, False).reshape(-1, 2)
    if len(ap) < 2: continue
    L_m = float(np.sum(np.hypot(*np.diff(ap, axis=0).T)))
    h = (Ai @ np.vstack([P[:, 0], P[:, 1], np.ones(len(P))]))[:2].T; hx = np.clip(h[:, 0].round().astype(int), 0, Wh - 1); hy = np.clip(h[:, 1].round().astype(int), 0, Hh - 1)
    wv = dmax[hy, hx].astype(np.float32) * 2; have = wv > 0.5; w = float(np.median(wv[have])) if have.mean() > 0.3 else 3.2; cf = float(cream_d[hy, hx].mean())
    hp = (Ai @ np.vstack([ap[:, 0], ap[:, 1], np.ones(len(ap))]))[:2].T                                           # polyline in half-res px
    if L_m < 12 and w < 4: continue
    out.append({'p': hp.round(1).tolist(), 'w': round(w, 2), 'c': round(cf, 2), 'L': round(L_m * float(np.hypot(Ai[0, 0], Ai[1, 0])), 1)})
print('roads kept', len(out), 'half-px length', sum(o['L'] for o in out), flush=True)
os.replace(os.path.join(WORK, 'roads.json'), os.path.join(WORK, 'roads_ownextract.json')) if os.path.exists(os.path.join(WORK, 'roads.json')) and not os.path.exists(os.path.join(WORK, 'roads_ownextract.json')) else None
json.dump(out, open(os.path.join(WORK, 'roads.json'), 'w'))
def to_half(p): v = Ai @ np.array([p[0], p[1], 1.0]); return [round(float(v[0]), 1), round(float(v[1]), 1)]
json.dump({'airports': [{'kind': b['kind'], 'name': b['name'], 'area_px': b['area'], 'bbox_mask': [b['x0'], b['y0'], b['x1'], b['y1']], 'centre_half': to_half([(b['x0'] + b['x1']) / 2, (b['y0'] + b['y1']) / 2])} for b in airports],
           'runways': [{'airport': r['airport'], 'a': to_half(r['p'][0]), 'b': to_half(r['p'][1]), 'w_px_mask': r['w_px'], 'len_px_mask': r['len_px']} for r in runways], 'scale_half_per_mask': float(np.hypot(Ai[0, 0], Ai[1, 0]))}, open(os.path.join(WORK, 'airports.json'), 'w'), indent=1)
