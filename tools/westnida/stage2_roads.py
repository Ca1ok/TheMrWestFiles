#!/usr/bin/env python3
"""stage 2 — every road of the map as a graph of long continuous curves.
   road mask (minus airport aprons) → skeleton → branches (skan) → measure each branch's real drawn width + highway colour → join branches straight through junctions (a road continues where it goes straight on)
   → drop trace artefacts → simplify.   output: work/roads.json  [{p: [[x,y]...] (half-res px), w: width_px, c: cream_fraction, a: junction id at start/end}]"""
import numpy as np, scipy.ndimage as ndi, os, json, cv2, time
from skimage.morphology import skeletonize
from skan import Skeleton
WORK = os.environ.get('WORK', '/home/claude/work'); t0 = time.time()
road = np.load(WORK + '/road.npy') & ~np.load(WORK + '/apron.npy'); cream = np.load(WORK + '/cream.npy')
H, W = road.shape
road = ndi.binary_closing(road, structure=np.ones((3, 3)))                                  # close 1 px pin-holes (casing, anti-aliasing)
dt = np.zeros((H, W), np.float32)
for y0 in range(0, H, 1500):                                                                  # distance transform in bands (with margin) to keep memory low
    a0, a1 = max(0, y0 - 60), min(H, y0 + 1500 + 60); d = ndi.distance_transform_edt(road[a0:a1]).astype(np.float32); dt[y0:min(H, y0 + 1500)] = d[(y0 - a0):(y0 - a0) + min(1500, H - y0)]
print('dt', time.time() - t0, flush=True)
sk = np.zeros((H, W), bool)
for y0 in range(0, H, 1500):
    a0, a1 = max(0, y0 - 30), min(H, y0 + 1500 + 30); s = skeletonize(road[a0:a1]); sk[y0:min(H, y0 + 1500)] = s[(y0 - a0):(y0 - a0) + min(1500, H - y0)]
print('skeleton', int(sk.sum()), time.time() - t0, flush=True)
S = Skeleton(sk, keep_images=False); n = S.n_paths; print('branches', n, time.time() - t0, flush=True)
cream_d = ndi.binary_dilation(cream, iterations=2)
edges = []; nodes = {}                                                                         # node = junction pixel cluster (by skan node id)
deg = S.degrees
for i in range(n):
    c = S.path_coordinates(i)                                                                  # (k, 2) rows, cols
    if len(c) < 2: continue
    ys, xs = c[:, 0], c[:, 1]; w = float(np.median(dt[ys, xs]) * 2); cf = float(cream_d[ys, xs].mean())
    edges.append({'p': np.stack([xs, ys], 1).astype(np.float32), 'w': w, 'c': cf, 'a': int(S.paths.indices[S.paths.indptr[i]]), 'b': int(S.paths.indices[S.paths.indptr[i + 1] - 1])})
print('edges', len(edges), time.time() - t0, flush=True)
# ---- join straight through junctions (pixel ids of the end points identify the junction cluster; merge clusters by proximity)
pts_end = {}
for k, e in enumerate(edges):
    pts_end.setdefault(e['a'], []).append((k, 'a')); pts_end.setdefault(e['b'], []).append((k, 'b'))
def tang(e, side, k=12):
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
                if cs < -0.80 and (best is None or cs < best[0]) and abs(edges[k1]['w'] - edges[k2]['w']) < 0.45 * max(edges[k1]['w'], edges[k2]['w']) + 2: best = (cs, k1, s1, k2, s2)
        if best:
            _, k1, s1, k2, s2 = best; e1, e2 = edges[k1], edges[k2]
            p1 = e1['p'] if s1 == 'b' else e1['p'][::-1]; a1 = e1['a'] if s1 == 'b' else e1['b']; p2 = e2['p'] if s2 == 'a' else e2['p'][::-1]; b2 = e2['b'] if s2 == 'a' else e2['a']
            n1, n2 = len(e1['p']), len(e2['p']); edges.append({'p': np.concatenate([p1, p2[1:]]), 'w': (e1['w'] * n1 + e2['w'] * n2) / (n1 + n2), 'c': (e1['c'] * n1 + e2['c'] * n2) / (n1 + n2), 'a': a1, 'b': b2}); alive.discard(k1); alive.discard(k2); alive.add(len(edges) - 1); changed = True
    print('join round', rounds, len(alive), time.time() - t0, flush=True)
out = []
for k in alive:
    e = edges[k]; P = e['p']
    if len(P) < 6: continue
    ap = cv2.approxPolyDP(P.reshape(-1, 1, 2), 1.1, False).reshape(-1, 2)
    if len(ap) < 2: continue
    L = float(np.sum(np.hypot(*np.diff(ap, axis=0).T)))
    if L < 14 and e['w'] < 4: continue                                                         # specks
    out.append({'p': ap.round(1).tolist(), 'w': round(e['w'], 2), 'c': round(e['c'], 2), 'L': round(L, 1)})
print('roads kept', len(out), 'px length', sum(o['L'] for o in out), time.time() - t0, flush=True)
json.dump(out, open(WORK + '/roads.json', 'w')); np.save(WORK + '/dt.npy', dt.astype(np.float16))
