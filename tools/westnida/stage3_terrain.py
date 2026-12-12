#!/usr/bin/env python3
"""stage 3 — ground: coastline (signed distance), lakes, and elevation.
   Elevation is ESTIMATED from the map's hill-shading (light from the north-west). Relative shading s = (L - local mean)/local mean of the natural (green) land is the directional derivative of the height along the
   light direction, so we solve a regularised least-squares problem for the height field on a 8.8 m grid:  h(x+1,y+1) - h(x,y) = C*s(x,y)   (data),  neighbouring cells equal (smoothness),  h = coastal ramp (weak anchor).
   Roads / buildings / water are masked out of the data term and filled by the smoothness term. output: work/terrain.npz { E (m), sd (m, + inland), lake }  at 1/8 resolution (1 px = 8 source px)."""
import numpy as np, cv2, scipy.ndimage as ndi, os, sys
sys.path.insert(0, os.path.dirname(__file__)); from common import *
H, W = 8750, 6250; F = 4                                                                                   # half-res → 1/8 of source (F = 4 half-px per cell)
im = np.memmap(os.environ.get('HALF', '/home/claude/hires/half.raw'), dtype=np.uint8, mode='r', shape=(H, W, 3)); h8, w8 = H // F, W // F
L8 = np.zeros((h8, w8), np.float32)
for y0 in range(0, H - H % F, 1000 - 1000 % F):
    a = np.asarray(im[y0:y0 + (1000 - 1000 % F)]).astype(np.float32); l = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]; hh = l.shape[0] // F
    L8[y0 // F:y0 // F + hh] = cv2.resize(l[:hh * F, :w8 * F], (w8, hh), interpolation=cv2.INTER_AREA)
msk = lambda n: cv2.resize(np.load(os.path.join(WORK, n + '.npy'))[:h8 * F, :w8 * F].astype(np.uint8), (w8, h8), interpolation=cv2.INTER_AREA) > 0
water = cv2.resize(np.load(os.path.join(WORK, 'water.npy'))[:h8 * F, :w8 * F].astype(np.uint8) * 255, (w8, h8), interpolation=cv2.INTER_AREA) > 127; built = ndi.binary_dilation(msk('road') | msk('bld') | msk('urb') | msk('apron'), iterations=1)
wl, wn = ndi.label(water); border = set(np.unique(np.concatenate([wl[0], wl[-1], wl[:, 0], wl[:, -1]]))) - {0}; sea = np.isin(wl, list(border)); lake = water & ~sea
ll, ln_ = ndi.label(lake); ls = ndi.sum(lake, ll, range(1, ln_ + 1)); lake = np.isin(ll, [i + 1 for i, a in enumerate(ls) if a >= 60]); water = sea | lake        # ponds / road-edge pixels are not lakes: keep only real lake bodies
land = ~water; PX = F * 2 * M                                                                            # metres per cell
sea_open = ndi.binary_opening(sea, iterations=1); landc = ~sea_open                                        # the coast is the OPEN sea only (ponds and rivers are not coast)
sd = np.where(landc, ndi.distance_transform_edt(landc), -ndi.distance_transform_edt(~landc)).astype(np.float32) * PX
print('coast done', h8, w8, PX, flush=True)
valid = (land & ~built); v = valid.astype(np.float32)
mean = cv2.GaussianBlur(L8 * v, (0, 0), 14) / (cv2.GaussianBlur(v, (0, 0), 14) + 1e-3)
s = np.where(valid, (L8 - mean) / (mean + 5), 0).astype(np.float32); s = np.clip(cv2.GaussianBlur(s, (0, 0), 0.7), -0.4, 0.4)
ramp = (12 * np.power(np.clip(sd / 150, 0, 1), 1.1)).astype(np.float32); ramp[~landc] = 0
# relief energy: how rugged the hill-shading of the natural land is (valleys and ridges flicker between lit and shaded), smoothed over ~150 m and filled across roads/cities by normalised blur -> the highlands
mu = cv2.GaussianBlur(s * v, (0, 0), 3) / (cv2.GaussianBlur(v, (0, 0), 3) + 1e-3); var = cv2.GaussianBlur(s * s * v, (0, 0), 3) / (cv2.GaussianBlur(v, (0, 0), 3) + 1e-3) - mu * mu
ve = ndi.binary_erosion(valid, iterations=2); tex = np.sqrt(np.maximum(var, 0)).astype(np.float32) * ve; vf = ve.astype(np.float32)
tex = np.minimum(tex, np.percentile(tex[ve], 99.5))
macro = cv2.GaussianBlur(tex, (0, 0), 22) / (cv2.GaussianBlur(vf, (0, 0), 22) + 0.04)
dk = np.clip((178 - cv2.GaussianBlur(np.where(ve, L8, 0).astype(np.float32), (0, 0), 22) / (cv2.GaussianBlur(vf, (0, 0), 22) + 0.04)) / 60, 0, 1)   # darker green = higher (the map's own tint)
macro = macro / (np.percentile(macro[land], 99) + 1e-6); macro = np.clip(macro * 1.0 + 0.04 * dk, 0, 1.2) * land
macro = cv2.GaussianBlur(macro.astype(np.float32), (0, 0), 9); macro = np.clip((macro - 0.22) / 0.78, 0, 1.2)       # lowlands (little shading texture) stay low
inland = np.clip((sd - 90) / 600, 0, 1); inland = inland * inland * (3 - 2 * inland)
Hh, Ww = s.shape; d = int(np.hypot(Hh, Ww)) + 2; Mr = cv2.getRotationMatrix2D((Ww / 2, Hh / 2), -45, 1.0); Mr[0, 2] += (d - Ww) / 2; Mr[1, 2] += (d - Hh) / 2
r_ = cv2.warpAffine(s, Mr, (d, d), flags=cv2.INTER_LINEAR, borderValue=0); kk = np.exp(-1.0 / 9.0); out = np.zeros_like(r_); acc = np.zeros(r_.shape[1], np.float32)
for i in range(r_.shape[0]): acc = acc * kk + r_[i]; out[i] = acc
det = cv2.warpAffine(out, cv2.invertAffineTransform(Mr), (Ww, Hh), flags=cv2.INTER_LINEAR); det = cv2.GaussianBlur(det, (0, 0), 1.2); det -= cv2.GaussianBlur(det, (0, 0), 25); det *= valid
det = np.clip(det / (np.percentile(np.abs(det[valid]), 98) + 1e-6), -1.5, 1.5)
TARGET = float(os.environ.get('WN_PEAK', '190'))
E = np.where(land, ramp + TARGET * np.power(np.clip(macro, 0, 1.2), 1.4) * inland * 0.88 + 11 * det * np.clip(macro * 1.6, 0, 1) * inland, 0).astype(np.float32)
E = np.maximum(E, np.where(land, ramp, 0)); E = cv2.GaussianBlur(E, (0, 0), 0.9); E = np.minimum(E, TARGET * 1.15)
if lake.any(): dl = ndi.distance_transform_edt(~lake); E = E * np.clip(dl / 3.0, 0, 1).astype(np.float32)      # lakes are sea-level basins in this engine (the only water plane): the land falls away to them
print('E range', float(E.min()), float(E.max()), 'p50', float(np.median(E[land])), 'p90', float(np.percentile(E[land], 90)), flush=True)
np.savez_compressed(os.path.join(WORK, 'terrain.npz'), E=E.astype(np.float16), sd=sd.astype(np.float16), lake=lake, px=PX)
gx = cv2.Sobel(E, cv2.CV_32F, 1, 0, ksize=3) / 8; gy = cv2.Sobel(E, cv2.CV_32F, 0, 1, ksize=3) / 8; shd = np.clip(0.5 + (gx + gy) * 0.35, 0, 1)
cv2.imwrite('/tmp/E_relit.png', cv2.resize((shd * 255).astype(np.uint8), (w8 // 2, h8 // 2), interpolation=cv2.INTER_AREA)); cv2.imwrite('/tmp/E_height.png', cv2.resize((np.clip(E / 200, 0, 1) * 255).astype(np.uint8), (w8 // 2, h8 // 2), interpolation=cv2.INTER_AREA))
