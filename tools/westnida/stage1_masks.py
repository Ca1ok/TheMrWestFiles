#!/usr/bin/env python3
"""stage 1 — classify every pixel of the half-resolution island mosaic by the map's own colour code.
   input : half.raw (6250 x 8750 RGB, 2 source px per pixel; made with libvips from the 32768 px map, see README)
   output: work/*.npy boolean masks: water, road (lavender+cream), cream (highway colour), bld (building footprints), urb (built-up fill), apron (paved airport/yard blobs)"""
import numpy as np, scipy.ndimage as ndi, os, sys
from skimage.morphology import disk
H, W = 8750, 6250; WORK = os.environ.get('WORK', '/home/claude/work'); RAW = os.environ.get('HALF', '/home/claude/hires/half.raw')
im = np.memmap(RAW, dtype=np.uint8, mode='r', shape=(H, W, 3))
names = ['water', 'road', 'cream', 'bld', 'urb']; out = {n: np.zeros((H, W), bool) for n in names}
def near(a, c, t): return (np.abs(a[..., 0] - c[0]) < t) & (np.abs(a[..., 1] - c[1]) < t) & (np.abs(a[..., 2] - c[2]) < t)
for y0 in range(0, H, 1000):
    a = np.asarray(im[y0:y0 + 1000]).astype(np.int16); r, g, b = a[..., 0], a[..., 1], a[..., 2]; s = slice(y0, y0 + a.shape[0])
    out['water'][s] = ((b - r) > 70) & (b > g)
    out['cream'][s] = (r >= 205) & (g >= 198) & (b >= 165) & (b <= 214) & ((r - b) >= 14) & ((r - b) <= 48)
    out['road'][s] = near(a, (209, 211, 217), 9) | out['cream'][s]
    out['bld'][s] = near(a, (179, 188, 200), 9)
    out['urb'][s] = near(a, (157, 167, 175), 9)
    print('rows', y0, flush=True)
road = out['road']
# airport aprons / paved yards: pavement blobs wider than any road (opening by a 29 px disk keeps only wide blobs)
apron = np.zeros((H, W), bool)
for y0 in range(0, H, 1500):
    a0, a1 = max(0, y0 - 40), min(H, y0 + 1500 + 40); blk = ndi.binary_opening(road[a0:a1], structure=disk(14)); blk = ndi.binary_dilation(blk, structure=disk(3)); apron[y0:min(H, y0 + 1500)] = blk[(y0 - a0):(y0 - a0) + min(1500, H - y0)]
    print('apron', y0, flush=True)
out['apron'] = apron
for n, m in out.items(): np.save(os.path.join(WORK, n + '.npy'), m); print(n, int(m.sum()), flush=True)
