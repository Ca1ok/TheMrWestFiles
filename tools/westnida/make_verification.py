#!/usr/bin/env python3
"""road verification pictures: every extracted road drawn over the original map, coloured by its measured width class (overview + four quadrants)"""
import numpy as np, cv2, json, os, sys
sys.path.insert(0, os.path.dirname(__file__)); from common import *
H, W = 8750, 6250; im = np.memmap(os.environ.get('HALF', '/home/claude/hires/half.raw'), dtype=np.uint8, mode='r', shape=(H, W, 3)); OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/verif'
S = 2                                                                                                     # output = half-res / S  (1 px = 4.4 m)
base = np.zeros((H // S, W // S, 3), np.uint8)
for y0 in range(0, H - H % S, 1000 - 1000 % S): a = np.asarray(im[y0:y0 + 1000 - 1000 % S]); base[y0 // S:y0 // S + a.shape[0] // S] = cv2.resize(a, (W // S, a.shape[0] // S), interpolation=cv2.INTER_AREA)
base = (base * 0.55 + 90).astype(np.uint8)                                                                # wash the map out so the overlay reads
R = json.load(open(os.path.join(WORK, 'roads.json'))); CLS = [(0, 6, (110, 190, 110)), (6, 11, (40, 220, 255)), (11, 16, (0, 140, 255)), (16, 23, (30, 30, 230)), (23, 999, (220, 0, 200))]       # BGR
for r in R:
    w = r['w'] * 2 * M
    if r['c'] > 0.5: w = min(44.0, max(16.0, w * 1.9))
    col = next(c for lo, hi, c in CLS if lo <= w < hi); pts = (np.array(r['p']) / S).astype(np.int32).reshape(-1, 1, 2); cv2.polylines(base, [pts], False, col, 1 if w < 11 else 2 if w < 23 else 3, cv2.LINE_AA)
RJ = os.path.join(WORK, 'runways.json')
if os.path.exists(RJ):
    for r in json.load(open(RJ)): cv2.line(base, tuple(int(c / S) for c in r['a']), tuple(int(c / S) for c in r['b']), (255, 255, 255), 5, cv2.LINE_AA)                  # runways (white)
os.makedirs(OUT, exist_ok=True); h, w = base.shape[:2]
cv2.imwrite(OUT + '/roads_overview.png', cv2.resize(base, (w // 2, h // 2), interpolation=cv2.INTER_AREA))
for qy in range(2):
    for qx in range(2): cv2.imwrite(OUT + '/roads_quadrant_%s%s.png' % ('NS'[qy], 'WE'[qx]), base[qy * h // 2:(qy + 1) * h // 2, qx * w // 2:(qx + 1) * w // 2])
leg = np.full((260, 520, 3), 245, np.uint8)
for i, (lo, hi, c) in enumerate(CLS): cv2.line(leg, (20, 30 + i * 44), (110, 30 + i * 44), c, 6); cv2.putText(leg, ['path / track  (< 6 m)', 'street  (6-11 m, 1+1 lanes)', 'collector / county road  (11-16 m, 2+2)', 'highway  (16-23 m)', 'interstate-class  (>= 23 m, median)'][i], (130, 36 + i * 44), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (30, 30, 30), 1, cv2.LINE_AA)
cv2.imwrite(OUT + '/legend.png', leg); print('written', os.listdir(OUT))
