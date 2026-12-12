#!/usr/bin/env python3
"""stage 9 — FILL what the road network is missing, straight from the reference map.
   After stage 8 the roads sit on the reference, but the owner's mask lacks some roads that the map does draw (the cream elevated freeway / ramp network downtown, some streets). This stage rasterises the current network, finds the
   reference road pixels that no road covers, skeletonises those areas (freeway colour and ordinary road colour separately), traces the skeleton into polylines (own tracer, no external deps), measures width per point (distance
   transform ridge, same convention as stage 8) and APPENDS them as new roads (resampled every 8 m). Blobs wider than 28 px (car parks, plazas) are skipped.
   usage: python3 stage9_fill.py REF_HALF_NPY IN_DATA_JS OUT_DATA_JS"""
import numpy as np, json, re, base64, sys, os, cv2, scipy.ndimage as ndi
from skimage.morphology import skeletonize
sys.path.insert(0, os.path.dirname(__file__)); from common import *
REF, INJS, OUTJS = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(INJS).read(); m = re.search(r'const D = (\{.*?\});\n', src, re.S); D = json.loads(m.group(1))
dec = lambda s, dt: np.frombuffer(base64.b64decode(s), dtype=dt); b64 = lambda a: base64.b64encode(a.tobytes()).decode()
rp = dec(D['rp'], np.int16).reshape(-1, 2).astype(np.float64) / 2.0; rm = dec(D['rm'], np.uint32).reshape(-1, 4); rw = dec(D['rw'], np.uint8).astype(np.float64) / 4.0
X0, Y0, WW, HH = 5150, 3700, 6250, 8750
a = np.load(REF, mmap_mode='r'); H = a.shape[0]; road = np.zeros((HH, WW), bool); cream = np.zeros((HH, WW), bool)
for y0 in range(Y0, Y0 + HH, 1024):
    y1 = min(Y0 + HH, y0 + 1024); b = np.asarray(a[y0:y1, X0:X0 + WW]).astype(np.int16); r, g, bl = b[..., 0], b[..., 1], b[..., 2]
    cr = (r >= 205) & (g >= 198) & (bl >= 165) & (bl <= 214) & ((r - bl) >= 14) & ((r - bl) <= 48)
    road[y0 - Y0:y1 - Y0] = ((np.abs(r - 209) < 9) & (np.abs(g - 211) < 9) & (np.abs(bl - 217) < 9)) | cr; cream[y0 - Y0:y1 - Y0] = cr
ap = cv2.dilate(cv2.morphologyEx(road.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))), np.ones((7, 7), np.uint8)) > 0
road &= ~ap; cream &= road; cream = cv2.morphologyEx(cream.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0; cream &= road
dt = cv2.distanceTransform(road.astype(np.uint8), cv2.DIST_L2, 5).astype(np.float32)
to_px = lambda wx, wz: ((wx / M + OX) / 2 - X0, (wz / M + OY) / 2 - Y0); to_w = lambda px, py: (((px + X0) * 2 - OX) * M, ((py + Y0) * 2 - OY) * M)
mine = np.zeros((HH, WW), np.uint8)
for (off, cnt, w10, kind) in rm:
    if kind == 2: continue
    px, py = to_px(rp[off:off + cnt, 0], rp[off:off + cnt, 1])
    for i in range(cnt - 1): cv2.line(mine, (int(round(px[i])), int(round(py[i]))), (int(round(px[i + 1])), int(round(py[i + 1]))), 1, max(1, int(round(rw[off + i] / (2 * M)))))
cov = cv2.dilate(mine, np.ones((5, 5), np.uint8)) > 0; print('covered', int(cov.sum()), flush=True)
NB = np.ones((3, 3), np.uint8); NB[1, 1] = 0
def trace_skeleton(sk):
    """walk a skeleton into pixel paths: from every end / junction pixel along unvisited neighbours"""
    nb = ndi.convolve(sk.astype(np.uint8), NB, mode='constant') * sk; ys, xs = np.nonzero(sk); pix = set(zip(ys.tolist(), xs.tolist())); nodes = {p for p in pix if nb[p] != 2}; seen_edge = set(); paths = []
    def nbrs(p): return [(p[0] + dy, p[1] + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and (p[0] + dy, p[1] + dx) in pix]
    for s in list(nodes):
        for n1 in nbrs(s):
            if (s, n1) in seen_edge: continue
            path = [s, n1]; seen_edge.add((s, n1)); prev, cur = s, n1
            while cur not in nodes:
                nxt = [q for q in nbrs(cur) if q != prev and q not in path[-3:]]
                if not nxt: break
                prev, cur = cur, nxt[0]; path.append(cur)
            seen_edge.add((cur, path[-2])); paths.append(path)
    done = set(); 
    for p in paths: done.update(p)
    for p in list(pix - done):                                                                  # closed loops (roundabouts) have no end/junction pixel
        if p in done: continue
        path = [p]; prev = None; cur = p
        while True:
            nxt = [q for q in nbrs(cur) if q != prev and q not in done and q not in path]
            if not nxt: break
            prev, cur = cur, nxt[0]; path.append(cur)
        done.update(path)
        if len(path) > 8: path.append(path[0]); paths.append(path)
    return paths
new_p, new_w, new_m = [], [], []; add = {'cream': 0, 'road': 0}
cream_c = cv2.morphologyEx(cream.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8)) > 0; cream_c &= cv2.dilate(road.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0       # the freeway band with its lane-line gaps closed
core = cv2.dilate(mine, np.ones((3, 3), np.uint8)) > 0
for label, Mk, is_cream in (('cream', cream_c, 1), ('road', road & ~cream_c, 0)):
    Mk = cv2.morphologyEx(Mk.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0; dtm = cv2.distanceTransform(Mk.astype(np.uint8), cv2.DIST_L2, 5).astype(np.float32)
    sk = skeletonize(Mk); sk &= ~cov                                                                    # skeleton of the WHOLE band / road area, then only what no road covers
    sk &= ndi.maximum_filter(dtm, size=3) <= 14                                                            # not plazas / car parks
    lab, n = ndi.label(sk, structure=np.ones((3, 3))); cnt = np.bincount(lab.ravel(), minlength=n + 1); sk &= (cnt[lab] >= 12)
    # let the pieces reach the network: add skeleton pixels of the band that lie within 4 px of a kept piece
    full = skeletonize(Mk); near = cv2.dilate(sk.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; sk = sk | (full & near & ~core)
    paths = trace_skeleton(sk); print(label, 'skeleton px', int(sk.sum()), 'paths', len(paths), flush=True)
    for pth in paths:
        P = np.array(pth, np.float64)[:, ::-1]
        if len(P) < 6: continue
        k = 5; Pp = np.concatenate([np.repeat(P[:1], k, 0), P, np.repeat(P[-1:], k, 0)]); Ps = np.stack([ndi.uniform_filter1d(Pp[:, 0], k, mode='nearest'), ndi.uniform_filter1d(Pp[:, 1], k, mode='nearest')], 1)[k:-k]
        seg = np.hypot(*np.diff(Ps, axis=0).T); L = np.concatenate([[0], np.cumsum(seg)]); Lm = L[-1] * 2 * M
        if Lm < 24: continue
        nn = max(2, int(Lm / 8.0) + 1); t = np.linspace(0, L[-1], nn); Q = np.stack([np.interp(t, L, Ps[:, 0]), np.interp(t, L, Ps[:, 1])], 1)
        wid = ndi.map_coordinates(dtm, [Q[:, 1], Q[:, 0]], order=1, mode='nearest'); wid = ndi.gaussian_filter1d(ndi.median_filter(wid, size=9, mode='nearest'), 1.5, mode='nearest')
        wm = np.clip(wid * 4 * M, 6.0, 44.0) if is_cream else np.clip(wid * 4 * M, 3.4, 48.0)
        wx, wz = to_w(Q[:, 0], Q[:, 1]); new_p.append(np.stack([wx, wz], 1)); new_w.append(np.clip(np.round(wm * 4), 0, 255).astype(np.uint8)); new_m.append((len(Q), int(round(np.median(wm) * 10)), is_cream)); add[label] += 1
print('added roads', add, 'km', sum((len(q) - 1) * 8 for q in new_p) / 1000, flush=True)
off0 = len(rp); P = np.concatenate([rp] + new_p); RW = np.concatenate([np.clip(np.round(rw * 4), 0, 255), np.concatenate(new_w)]).astype(np.uint8)
meta = [tuple(int(v) for v in r) for r in rm]; o = off0
for (c, w10, cr_) in new_m: meta.append((o, c, w10, cr_)); o += c
D['rp'] = b64(np.round(P * 2).astype(np.int16)); D['rm'] = b64(np.array(meta, dtype=np.uint32)); D['rw'] = b64(RW)
open(OUTJS, 'w').write(src[:m.start(1)] + json.dumps(D, separators=(',', ':')) + src[m.end(1):]); print('wrote', OUTJS)
