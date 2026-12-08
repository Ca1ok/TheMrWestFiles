#!/usr/bin/env python3
"""stage 7 — runways. The runway strips are drawn in a pale cream-green on the original map (aprons/taxiways are lavender, terminals blue); inside the two airports found by stage 6
   (the larger = international, the smaller = military) every long thin strip of that colour becomes a runway centre line with its measured width.   output: work/runways.json (half-res px)"""
import numpy as np, cv2, json, os, sys, scipy.ndimage as ndi
from skimage.morphology import skeletonize
from skan import Skeleton
sys.path.insert(0, os.path.dirname(__file__)); from common import *
H, W = 8750, 6250; im = np.memmap(os.environ.get('HALF', '/home/claude/hires/half.raw'), dtype=np.uint8, mode='r', shape=(H, W, 3))
AP = json.load(open(os.path.join(WORK, 'airports.json'))); s = AP['scale_half_per_mask']; out = []
for ap in AP['airports']:
    cx, cy = ap['centre_half']; x0, y0, x1, y1 = ap['bbox_mask']; hw = int((x1 - x0) / 2 * s) + 60; hh = int((y1 - y0) / 2 * s) + 60
    X0, Y0 = max(0, int(cx) - hw), max(0, int(cy) - hh); crop = np.asarray(im[Y0:int(cy) + hh, X0:int(cx) + hw]).astype(np.int16); r, g, b = crop[..., 0], crop[..., 1], crop[..., 2]
    run = (np.abs(r - 217) <= 7) & (np.abs(g - 222) <= 7) & (np.abs(b - 218) <= 7) & ((g - b) >= 2) & (g >= r)               # runway strips: pale grey-green (215-221, 220-226, 216-222); aprons/taxiways are lavender (b > g), terminals blue
    run = cv2.morphologyEx(run.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)); run = cv2.morphologyEx(run, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)) > 0
    dtr = ndi.distance_transform_edt(run); sk = skeletonize(run); S = Skeleton(sk, keep_images=False); found = []
    for i in range(S.n_paths):
        c = S.path_coordinates(i)
        if len(c) < 120: continue
        p0, p1 = c[0], c[-1]; chord = float(np.hypot(*(p1 - p0))); w = float(np.median(dtr[c[:, 0], c[:, 1]]) * 2)
        if chord < 150 or chord / len(c) < 0.97 or w < 14: continue
        found.append((chord, p0, p1, w))
    for chord, p0, p1, w in found: out.append({'airport': ap['kind'], 'a': [float(p0[1] + X0), float(p0[0] + Y0)], 'b': [float(p1[1] + X0), float(p1[0] + Y0)], 'w_px': round(w, 1), 'len_px': round(chord, 1)})
# a runway crossed by another is cut into pieces by the skeleton: join collinear pieces (same airport, direction within 5 deg, collinear within 15 px, ends within 190 px)
def unit(r): d = np.array(r['b']) - np.array(r['a']); return d / np.linalg.norm(d)
changed = True
while changed:
    changed = False
    for i in range(len(out)):
        for j in range(i + 1, len(out)):
            A, B = out[i], out[j]
            if A['airport'] != B['airport']: continue
            ua, ub = unit(A), unit(B)
            if abs(float(np.dot(ua, ub))) < np.cos(np.deg2rad(5)): continue
            pts = [np.array(A['a']), np.array(A['b']), np.array(B['a']), np.array(B['b'])]; best = None
            for x in range(2):
                for y in range(2, 4):
                    gap = np.linalg.norm(pts[x] - pts[y])
                    if best is None or gap < best[0]: best = (gap, x, y)
            n0 = np.array([-ua[1], ua[0]]); off = abs(float(np.dot(pts[2] - pts[0], n0)))
            if best[0] > 190 or off > 22: continue
            allp = sorted(pts, key=lambda q: float(np.dot(q, ua))); a_, b_ = allp[0], allp[-1]
            out[i] = {'airport': A['airport'], 'a': a_.round(1).tolist(), 'b': b_.round(1).tolist(), 'w_px': round((A['w_px'] + B['w_px']) / 2, 1), 'len_px': round(float(np.linalg.norm(b_ - a_)), 1)}; out.pop(j); changed = True; break
        if changed: break
print('runways', [(r['airport'], r['len_px'], r['w_px']) for r in out]); json.dump(out, open(os.path.join(WORK, 'runways.json'), 'w'), indent=1)
