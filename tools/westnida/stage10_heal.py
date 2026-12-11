#!/usr/bin/env python3
"""stage 10 — AUTO-HEAL the road network against the reference map (run after stage 8 + 9; deterministic, no hand edits).
   1. GAPS: a road end that touches nothing but lies within 32 m of another road is joined to it IF the reference map really draws road along the whole straight bridge (>= 88 % of the 1-px samples on road pixels) — so real gaps are closed
      and real dead ends / cul-de-sacs are kept. The road is extended with one point on the target road (the runtime then makes the T-junction).
   2. JUNK: a short (< 70 m) road that touches nothing at either end and is barely supported by the reference (< 50 % of its points on road pixels) is deleted.
   usage: python3 stage10_heal.py REF_HALF_NPY IN_DATA_JS OUT_DATA_JS"""
import numpy as np, json, re, base64, sys, os, cv2
sys.path.insert(0, os.path.dirname(__file__)); from common import *
REF, INJS, OUTJS = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(INJS).read(); m = re.search(r'const D = (\{.*?\});\n', src, re.S); D = json.loads(m.group(1))
dec = lambda s, dt: np.frombuffer(base64.b64decode(s), dtype=dt); b64 = lambda a: base64.b64encode(a.tobytes()).decode()
rp = dec(D['rp'], np.int16).reshape(-1, 2).astype(np.float64) / 2.0; rm = dec(D['rm'], np.uint32).reshape(-1, 4); rw = dec(D['rw'], np.uint8)
X0, Y0, WW, HH = 5150, 3700, 6250, 8750
a = np.load(REF, mmap_mode='r'); road = np.zeros((HH, WW), bool)
for y0 in range(Y0, Y0 + HH, 1024):
    y1 = min(Y0 + HH, y0 + 1024); b = np.asarray(a[y0:y1, X0:X0 + WW]).astype(np.int16); r, g, bl = b[..., 0], b[..., 1], b[..., 2]
    cr = (r >= 205) & (g >= 198) & (bl >= 165) & (bl <= 214) & ((r - bl) >= 14) & ((r - bl) <= 48)
    road[y0 - Y0:y1 - Y0] = ((np.abs(r - 209) < 9) & (np.abs(g - 211) < 9) & (np.abs(bl - 217) < 9)) | cr
ap = cv2.dilate(cv2.morphologyEx(road.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))), np.ones((7, 7), np.uint8)) > 0
roadd = cv2.dilate((road).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0                   # apron pixels count as road here (a street may end on an apron)
to_px = lambda wx, wz: ((wx / M + OX) / 2 - X0, (wz / M + OY) / 2 - Y0)
def on_road(p):
    x, y = to_px(p[0], p[1]); xi, yi = int(round(x)), int(round(y)); return 0 <= xi < WW and 0 <= yi < HH and roadd[yi, xi]
roads = [(rp[o:o + c].copy(), rw[o:o + c].copy(), int(w10), int(k)) for (o, c, w10, k) in rm]
SC = 32.0; grid = {}
def build():
    grid.clear()
    for ri, (P, _, _, k) in enumerate(roads):
        if k == 2: continue
        for i, p in enumerate(P): grid.setdefault((int(p[0] // SC), int(p[1] // SC)), []).append((ri, i))
build()
def nearest(ri, pt, rad):
    cx, cz = int(pt[0] // SC), int(pt[1] // SC); best = None
    for ax in range(cx - 2, cx + 3):
        for az in range(cz - 2, cz + 3):
            for (rj, j) in grid.get((ax, az), []):
                if rj == ri: continue
                P = roads[rj][0]
                for jj in (j - 1, j):                                                  # nearest point on the two segments around sample j
                    if jj < 0 or jj + 1 >= len(P): continue
                    p0, p1 = P[jj], P[jj + 1]; d = p1 - p0; L2 = float(d @ d) or 1e-9; t = min(1, max(0, float((pt - p0) @ d) / L2)); q = p0 + d * t; dist = float(np.hypot(*(pt - q)))
                    if dist < rad and (best is None or dist < best[0]): best = (dist, rj, q)
    return best
touch = lambda ri, pt: (lambda b: b is not None and b[0] < 5.0)(nearest(ri, pt, 5.0))
healed = 0; tried = 0
for ri in range(len(roads)):
    P, Wd, w10, k = roads[ri]
    if k == 2 or len(P) < 2: continue
    for end in (0, 1):
        P, Wd, w10, k = roads[ri]; e = P[-1] if end else P[0]; prev = P[-3] if (end and len(P) > 2) else P[-2] if end else P[2] if len(P) > 2 else P[1]
        if touch(ri, e): continue
        od = e - prev; od = od / (np.hypot(*od) or 1); b = nearest(ri, e, 32.0)
        if b is None: continue
        dist, rj, q = b; dirv = (q - e) / (dist or 1)
        behind = dist > 8 and float(dirv @ od) < 0.1                                          # something behind / beside the end needs a stricter reference check
        tried += 1; n = max(2, int(dist / 1.1 / 2)); ok = 0
        for t in np.linspace(0, 1, n):
            if on_road(e + (q - e) * t): ok += 1
        need = 0.97 if behind else (0.0 if dist <= 12 else 0.7 if dist <= 22 else 0.88)                    # forward gap <= 12 m: closed outright; 12-22 m: the reference must draw 70 % of the bridge; longer: 88 %
        if ok / n < need: continue
        if end: roads[ri] = (np.vstack([P, q]), np.append(Wd, Wd[-1]), w10, k)
        else: roads[ri] = (np.vstack([q, P]), np.insert(Wd, 0, Wd[0]), w10, k)
        healed += 1
build()
print('gap candidates', tried, 'healed', healed, flush=True)
keep = []; dropped = 0
for ri, (P, Wd, w10, k) in enumerate(roads):
    if k == 2: keep.append(ri); continue
    L = float(np.sum(np.hypot(*np.diff(P, axis=0).T)))
    if L < 70 and not touch(ri, P[0]) and not touch(ri, P[-1]):
        sup = np.mean([on_road(p) for p in P]) if len(P) else 0
        if sup < 0.5: dropped += 1; continue
    keep.append(ri)
print('junk roads dropped', dropped, flush=True)
newP, newW, meta, o = [], [], [], 0
for ri in keep: P, Wd, w10, k = roads[ri]; newP.append(P); newW.append(Wd); meta.append((o, len(P), w10, k)); o += len(P)
P = np.concatenate(newP); D['rp'] = b64(np.round(P * 2).astype(np.int16)); D['rm'] = b64(np.array(meta, dtype=np.uint32)); D['rw'] = b64(np.concatenate(newW).astype(np.uint8))
open(OUTJS, 'w').write(src[:m.start(1)] + json.dumps(D, separators=(',', ':')) + src[m.end(1):]); print('wrote', OUTJS, 'roads', len(keep))
