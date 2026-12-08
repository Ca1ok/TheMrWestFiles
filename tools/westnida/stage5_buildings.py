#!/usr/bin/env python3
"""stage 5 — ANALYSIS ONLY (not loaded by the game yet): every building footprint of the map, classified from its size, shape and surroundings.
   footprints = connected blobs of the building colour; type from area (m2), elongation and context (inside an airport apron, in the dense core of a city, near water...).
   output: work/buildings.json (footprints) + tools/westnida/out/buildings-summary.json (counts/areas per type) — to be verified by the owner before houses are generated in-world."""
import numpy as np, scipy.ndimage as ndi, json, os, sys, cv2
sys.path.insert(0, os.path.dirname(__file__)); from common import *
bld = np.load(WORK + '/bld.npy'); apron = np.load(WORK + '/apron.npy'); urb = np.load(WORK + '/urb.npy'); water = np.load(WORK + '/water.npy'); road = np.load(WORK + '/road.npy')
H, W = bld.shape; PX = 2 * M
urbd = cv2.resize(cv2.blur(urb.astype(np.float32), (101, 101)), (W // 8, H // 8)); bldd = cv2.resize(cv2.blur(bld.astype(np.float32), (151, 151)), (W // 8, H // 8))
apr_d = ndi.binary_dilation(cv2.resize(apron.astype(np.uint8), (W // 4, H // 4), interpolation=cv2.INTER_AREA) > 0, iterations=12)
wat_d = ndi.binary_dilation(cv2.resize(water.astype(np.uint8) * 255, (W // 4, H // 4), interpolation=cv2.INTER_AREA) > 127, iterations=6)
lab, n = ndi.label(bld, structure=np.ones((3, 3))); objs = ndi.find_objects(lab); out = []; kinds = {}
for i, sl in enumerate(objs):
    m = lab[sl] == i + 1; a = int(m.sum()); area = a * PX * PX
    if a < 6: continue
    ys, xs = np.nonzero(m); h, w = m.shape; cx = sl[1].start + xs.mean(); cy = sl[0].start + ys.mean(); bw, bh = w * PX, h * PX; elong = max(bw, bh) / max(1.0, min(bw, bh)); fill = a / float(w * h)
    ix, iy = int(cx // 4), int(cy // 4); in_airport = bool(apr_d[min(iy, apr_d.shape[0] - 1), min(ix, apr_d.shape[1] - 1)]); by_water = bool(wat_d[min(iy, wat_d.shape[0] - 1), min(ix, wat_d.shape[1] - 1)])
    core = float(bldd[min(int(cy // 8), bldd.shape[0] - 1), min(int(cx // 8), bldd.shape[1] - 1)]); dens = float(urbd[min(int(cy // 8), urbd.shape[0] - 1), min(int(cx // 8), urbd.shape[1] - 1)])
    if in_airport and area > 400: k = 'airport terminal / hangar'
    elif area > 25000: k = 'stadium / factory / large complex'
    elif area > 6000: k = 'warehouse / mall / industrial' if elong < 4 else 'long industrial / transit hall'
    elif area > 1500: k = 'apartment block / office' if core > 0.04 else 'commercial / storage'
    elif area > 350: k = 'small commercial / apartment' if dens > 0.35 else 'large house / farm building'
    elif area > 90: k = 'house' if dens > 0.12 or area > 130 else 'cabin / shed'
    else: k = 'shed / outbuilding'
    if by_water and area < 150: k = 'beach house / boathouse' if dens > 0.1 else k
    kinds.setdefault(k, [0, 0.0]); kinds[k][0] += 1; kinds[k][1] += area
    wx, wz = half_to_world(cx, cy); out.append([round(wx), round(wz), round(bw), round(bh), k])
print('footprints', len(out)); [print('%7d  %9.0f m2  %s' % (v[0], v[1], k)) for k, v in sorted(kinds.items(), key=lambda t: -t[1][0])]
json.dump(out, open(WORK + '/buildings.json', 'w'))
os.makedirs(os.path.join(os.path.dirname(__file__), 'out'), exist_ok=True)
json.dump({'footprints': len(out), 'by_type': {k: {'count': v[0], 'total_m2': round(v[1])} for k, v in kinds.items()}}, open(os.path.join(os.path.dirname(__file__), 'out', 'buildings-summary.json'), 'w'), indent=1)
