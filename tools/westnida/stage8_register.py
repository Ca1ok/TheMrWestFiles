#!/usr/bin/env python3
"""stage 8 — REGISTER every road onto the reference map.
   The owner's road mask (stage 6) is the geometry, but it is a few pixels off the reference map (measured: ~2-3 half-res px = 5 m, a different offset in different places). This stage re-measures every road against the
   reference's own road pixels (lavender + cream, as stage 1): each road is densified (one point per ~8 m), every point is moved along its normal onto the ridge (centre line) of the reference road, the shifts are median-filtered and
   smoothed along the road (so a road never kinks), and the road's drawn WIDTH is measured per point (distance-transform ridge, median-filtered, so a junction blob does not widen the road). Roads with no support in the reference
   (tracks, paths the map does not draw as road) are left where the mask put them.
   usage: python3 stage8_register.py REF_HALF_NPY(16384x16384x3 uint8 = the reference at half resolution) IN_DATA_JS OUT_DATA_JS
   output: a westnida-data.js whose 'rp' is the dense registered polylines, 'rm' as before, plus 'rw' = width per point (0.25 m, u8)."""
import numpy as np, json, re, base64, sys, os, cv2, scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(__file__)); from common import *
REF, INJS, OUTJS = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(INJS).read(); m = re.search(r'const D = (\{.*?\});\n', src, re.S); D = json.loads(m.group(1))
dec = lambda s, dt: np.frombuffer(base64.b64decode(s), dtype=dt); b64 = lambda a: base64.b64encode(a.tobytes()).decode()
rp = dec(D['rp'], np.int16).reshape(-1, 2).astype(np.float64) / 2.0; rm = dec(D['rm'], np.uint32).reshape(-1, 4)
a = np.load(REF, mmap_mode='r'); H, W = a.shape[:2]; road = np.zeros((H, W), bool)
for y0 in range(0, H, 1024):
    b = np.asarray(a[y0:y0 + 1024]).astype(np.int16); r, g, bl = b[..., 0], b[..., 1], b[..., 2]
    cr = (r >= 205) & (g >= 198) & (bl >= 165) & (bl <= 214) & ((r - bl) >= 14) & ((r - bl) <= 48)
    road[y0:y0 + 1024] = ((np.abs(r - 209) < 9) & (np.abs(g - 211) < 9) & (np.abs(bl - 217) < 9)) | cr
X0, Y0, WW, HH = 5150, 3700, 6250, 8750                                    # the island window (half-res px) — same as the stage 1 mosaic
road = road[Y0:Y0 + HH, X0:X0 + WW]
ap = cv2.dilate(cv2.morphologyEx(road.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))), np.ones((7, 7), np.uint8)) > 0
road &= ~ap; dt = cv2.distanceTransform(road.astype(np.uint8), cv2.DIST_L2, 5).astype(np.float32); print('reference road px', int(road.sum()), flush=True)
to_px = lambda wx, wz: ((wx / M + OX) / 2 - X0, (wz / M + OY) / 2 - Y0); to_w = lambda px, py: (((px + X0) * 2 - OX) * M, ((py + Y0) * 2 - OY) * M)
S = np.arange(-6.0, 6.01, 0.5); STEP = 8.0                                       # search +-6 px (13 m) across, one point per 8 m along
out_p, out_w, meta = [], [], []; stats = {'moved': 0, 'kept': 0}; shifts_all = []
for (off, cnt, w10, kind) in rm:
    P = rp[off:off + cnt]; 
    if kind == 2 or cnt < 2: out_p.append(P); out_w.append(np.full(len(P), min(255, int(round(w10 / 2.5))), np.uint8)); meta.append((sum(len(q) for q in out_p[:-1]), len(P), int(w10), int(kind))); continue
    seg = np.hypot(*np.diff(P, axis=0).T); L = np.concatenate([[0], np.cumsum(seg)]); n = max(2, int(L[-1] / STEP) + 1); t = np.linspace(0, L[-1], n)
    Q = np.stack([np.interp(t, L, P[:, 0]), np.interp(t, L, P[:, 1])], 1)           # densified (world m)
    px, py = to_px(Q[:, 0], Q[:, 1]); tx = np.gradient(px); ty = np.gradient(py); tl = np.hypot(tx, ty) + 1e-9; nx, ny = -ty / tl, tx / tl
    xs = px[:, None] + nx[:, None] * S[None, :]; ys = py[:, None] + ny[:, None] * S[None, :]
    prof = ndi.map_coordinates(dt, [ys.ravel(), xs.ravel()], order=1, mode='constant').reshape(len(Q), len(S))
    score = prof - 0.06 * np.abs(S)[None, :]; k = score.argmax(1); pk = prof[np.arange(len(Q)), k]
    ok = pk >= 0.9; sh = np.where(ok, S[k], np.nan)
    # sub-pixel refine
    for i in np.nonzero(ok)[0]:
        j = k[i]
        if 0 < j < len(S) - 1:
            y0_, y1_, y2_ = prof[i, j - 1], prof[i, j], prof[i, j + 1]; den = y0_ - 2 * y1_ + y2_
            if den < -1e-6: sh[i] = S[j] + 0.5 * 0.5 * (y0_ - y2_) / den
    wid = np.where(ok, pk, np.nan)
    if np.isfinite(sh).mean() < 0.35: stats['kept'] += 1; sh = np.zeros(len(Q)); wid = np.full(len(Q), w10 / 10.0 / (2 * M * 2)); okc = False
    else:
        stats['moved'] += 1; idx = np.arange(len(Q)); good = np.isfinite(sh)
        sh = np.interp(idx, idx[good], sh[good]); wid = np.interp(idx, idx[good], wid[good])                                  # gaps: carried from the nearest support
        sh = ndi.median_filter(sh, size=7, mode='nearest'); sh = ndi.gaussian_filter1d(sh, 1.6, mode='nearest')              # no kinks
        wid = ndi.median_filter(wid, size=9, mode='nearest'); wid = ndi.gaussian_filter1d(wid, 1.5, mode='nearest')
    npx, npy = px + nx * sh, py + ny * sh; wx, wz = to_w(npx, npy); shifts_all.append(np.abs(sh).mean())
    wm = wid * 2 * 2 * M                                                                 # EDT ridge value (px) -> drawn width in metres (same convention as stage 6)
    if kind == 1: wm = np.clip(wm * 1.9, 16.0, 44.0)                                    # freeways: the map draws them ~1.3x an ordinary road; real ones are wider (see README)
    wm = np.clip(wm, 3.4, 48.0)
    start = sum(len(q) for q in out_p); out_p.append(np.stack([wx, wz], 1)); out_w.append(np.clip(np.round(wm * 4), 0, 255).astype(np.uint8)); meta.append((start, len(Q), int(round(np.median(wm) * 10)), int(kind)))
print('registered', stats, 'mean |shift| px', float(np.mean(shifts_all)), flush=True)
P = np.concatenate(out_p); RW = np.concatenate(out_w); RM = np.array(meta, dtype=np.uint32)
D['rp'] = b64(np.round(P * 2).astype(np.int16)); D['rm'] = b64(RM); D['rw'] = b64(RW.astype(np.uint8))
new = src[:m.start(1)] + json.dumps(D, separators=(',', ':')) + src[m.end(1):]
new = new.replace("rm: new Uint32Array(dec(D.rm).buffer),", "rm: new Uint32Array(dec(D.rm).buffer), rw: D.rw ? dec(D.rw) : null,")
open(OUTJS, 'w').write(new); print('wrote', OUTJS, len(new) // 1024, 'KB; points', len(P))
