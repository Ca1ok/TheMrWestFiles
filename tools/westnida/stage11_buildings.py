#!/usr/bin/env python3
"""stage 11 — REAL building footprints from the reference map (replaces stage 5's analysis-only pass).
   input : half.raw (6250 x 8750 RGB, see README step 0) + work/{urb,apron,water,road}.npy from stage 1
   output: work/bld11.json  = { rects: [[x,z,w,d,angDeg,shade,dens,kind0]...], polys: [[x,z,[x0,z0,x1,z1...],shade,dens,area,kind0]...] }
   Every footprint keeps its place, size and orientation from the picture; HEIGHT and STYLE are decided later (westbuild.js) from
   kind / area / shade / local density, so roads can change without touching a single building asset.
   shade: the picture paints buildings in two blues (luma ~170 = darker, large / commercial; ~189 = lighter, small) — kept as a hint.
   dens : share of built-up pixels within ~330 m (0..1) — the downtown cores score high, villages low."""
import numpy as np, scipy.ndimage as ndi, json, os, sys, cv2
sys.path.insert(0, os.path.dirname(__file__)); from common import *
H, W = 8750, 6250; RAW = os.environ.get('HALF', '/home/claude/hires/half.raw'); PX = 2 * M
im = np.memmap(RAW, dtype=np.uint8, mode='r', shape=(H, W, 3)); bld = np.zeros((H, W), bool); luma = np.zeros((H, W), np.uint8)
for y0 in range(0, H, 1000):
    a = np.asarray(im[y0:y0 + 1000]).astype(np.int16); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = (r >= 135) & (r <= 200) & (b - r >= 18) & (b - r <= 50) & (g - r >= 6) & (b <= 220)
    bld[y0:y0 + 1000] = m; luma[y0:y0 + 1000] = ((r + g + b) // 3).astype(np.uint8)
bld = cv2.morphologyEx(bld.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
urb = np.load(WORK + '/urb.npy') | bld; apron = np.load(WORK + '/apron.npy'); water = np.load(WORK + '/water.npy')
dens = cv2.resize(cv2.blur(bld.astype(np.float32), (151, 151)), (W // 8, H // 8), interpolation=cv2.INTER_AREA)       # ~330 m window
udens = cv2.resize(cv2.blur(urb.astype(np.float32), (151, 151)), (W // 8, H // 8), interpolation=cv2.INTER_AREA)
apr = ndi.binary_dilation(cv2.resize(apron.astype(np.uint8), (W // 4, H // 4), interpolation=cv2.INTER_AREA) > 0, iterations=10)
n, lab, stats, cent = cv2.connectedComponentsWithStats(bld.astype(np.uint8), connectivity=8)
print('components', n - 1, flush=True)
rects, polys, drop = [], [], 0
for i in range(1, n):
    x, y, w, h, a = stats[i]
    if a < 5: continue
    sub = (lab[y:y + h, x:x + w] == i).astype(np.uint8)
    cs, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs: continue
    c = max(cs, key=cv2.contourArea); c = c + np.array([[[x, y]]])
    (rx, ry), (rw, rh), ang = cv2.minAreaRect(c); L, S = max(rw, rh) * PX, min(rw, rh) * PX
    if S < 3.6 or (S < 6.5 and L > 45): drop += 1; continue                                                                    # thin lines = rail / transit viaduct strokes, not buildings
    area = a * PX * PX; fill = a / max(1.0, rw * rh); cxp, cyp = cent[i]
    sh = float(np.median(luma[y:y + h, x:x + w][lab[y:y + h, x:x + w] == i])); shade = 1 if sh < 180 else 0                       # 1 = darker blue
    d = float(dens[min(int(cyp // 8), dens.shape[0] - 1), min(int(cxp // 8), dens.shape[1] - 1)]); ud = float(udens[min(int(cyp // 8), udens.shape[0] - 1), min(int(cxp // 8), udens.shape[1] - 1)])
    inap = bool(apr[min(int(cyp // 4), apr.shape[0] - 1), min(int(cxp // 4), apr.shape[1] - 1)])
    wx, wz = half_to_world(rx, ry)
    if fill >= 0.80 or area < 160:
        if rw < rh: rw, rh, ang = rh, rw, ang + 90                                                                             # w = long side, angle of the long side
        rects.append([round(wx, 1), round(wz, 1), round(max(rw, rh) * PX, 1), round(min(rw, rh) * PX, 1), round(ang % 180, 1), shade, round(d, 3), 2 if inap else 0, round(ud, 2)])
    else:
        ap = cv2.approxPolyDP(c, 0.55, True)[:, 0, :].astype(np.float64); ap = ap if len(ap) <= 16 else cv2.approxPolyDP(c, 1.4, True)[:, 0, :].astype(np.float64)
        if len(ap) < 3: continue
        pts = []; [pts.extend([round(half_to_world(px, py)[0] - wx, 1), round(half_to_world(px, py)[1] - wz, 1)]) for px, py in ap]
        polys.append([round(wx, 1), round(wz, 1), pts, shade, round(d, 3), round(area), 2 if inap else 0, round(ud, 2)])
print('rects', len(rects), 'polys', len(polys), 'dropped thin', drop)
json.dump({'rects': rects, 'polys': polys}, open(WORK + '/bld11.json', 'w'))
