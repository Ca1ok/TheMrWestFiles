#!/usr/bin/env python3
"""tools/make-leonida.py — builds os/realworld/leonida-data.js (the BETA map's ground) from a reference picture of the state of Leonida.
   usage: python3 tools/make-leonida.py path/to/map_ref.webp
   What it extracts (estimates, not survey data): the coastline (sea colour vs land), lakes, and a relief proxy (local hill-shading texture of the green land, normalised) → metres in terrain.js.
   Output: signed distance to the coast + relief + lake bits on an 8-px grid (1 px = 4 m), and the regions list (names → centres) used by regions.js."""
import sys, base64, json, numpy as np
from PIL import Image
import scipy.ndimage as ndi
src = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/map_ref.webp'
M, CP = 4.0, 8                                   # metres per source pixel, source pixels per data cell
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32); H, W = a.shape[:2]; r, g, b = a[..., 0], a[..., 1], a[..., 2]
sea = (r < 75) & (b > 185) & (g > 165)
land = ~sea
land = ndi.binary_opening(land, iterations=3)
lab, n = ndi.label(land); sizes = ndi.sum(land, lab, range(1, n + 1)); keep = np.zeros_like(land)
for i in np.argsort(sizes)[::-1][:40]:
    if sizes[i] > 3000: keep |= (lab == i + 1)
S = W / 1650.0                                    # the picture is laid out at 1650 px wide in my notes
keep[:int(450 * S) if False else 520, :470] = False                      # legend box
keep[int(2060):int(2450), int(1400):] = False                            # seal + title
keep[:75, :] = False; keep[-70:, :] = False; keep[:, :75] = False; keep[:, -70:] = False   # frame
land = keep
# water bodies: the ocean touches the border, everything else is a lake
water = ~land; wl, wn = ndi.label(water); border = set(np.unique(np.concatenate([wl[0], wl[-1], wl[:, 0], wl[:, -1]]))) - {0}
ocean = np.isin(wl, list(border)); lake = water & ~ocean
# relief proxy: texture energy of the green land (roads/labels/urban excluded), blurred, normalised
lum = (0.3 * r + 0.59 * g + 0.11 * b); greenish = (g > r + 14) & (g > b - 6) & land
mean = ndi.uniform_filter(lum, 25); var = ndi.uniform_filter(lum * lum, 25) - mean * mean; tex = np.sqrt(np.maximum(var, 0)) * greenish
dark = np.clip((170 - ndi.gaussian_filter(lum, 30)) / 80, 0, 1) * greenish          # darker green = higher on this map
rel = ndi.gaussian_filter(tex / 14.0, 40) * 0.6 + ndi.gaussian_filter(dark, 40) * 0.4
rel = ndi.gaussian_filter(rel * (ndi.gaussian_filter(greenish.astype(float), 40)), 8)
rel = np.clip(rel / np.percentile(rel[land], 98), 0, 1) * land
# origin: put the downtown plateau (2500 x 600 m) on the best stretch of mainland near Vice City / the airport
best = None; hx, hy = int(1250 / M), int(300 / M)
for cx in range(int(1100 * S), int(1450 * S), 12):
    for cy in range(int(1330 * S), int(1580 * S) if int(1580 * S) < H else H - 1, 12):
        f = land[cy - hy:cy + hy:6, cx - hx:cx + hx:6].mean()
        if best is None or f > best[0] + 1e-9: best = (f, cx, cy)
_, CX, CY = best
# data grids (cell centres), world x = (px - CX)*M + 450, z = (py - CY)*M
nx, nz = W // CP, H // CP
dl = ndi.distance_transform_edt(land); dw = ndi.distance_transform_edt(~land); sd_px = np.where(land, dl, -dw) * M          # metres, + inland
def cells(arr): return arr[:nz * CP, :nx * CP].reshape(nz, CP, nx, CP).mean(axis=(1, 3))
sd = np.clip(np.round(cells(sd_px) / 8.0) + 128, 0, 255).astype(np.uint8)
rl = np.clip(np.round(cells(rel) * 255), 0, 255).astype(np.uint8)
lk = np.packbits((cells(lake.astype(np.float32)) > 0.5).astype(np.uint8).ravel())
def dist_to_world(px, py): return [round((px - CX) * M + 450), round((py - CY) * M)]
# regions, in the picture's own 1650-px layout → world metres. Western names; (name, x, y, radius m, kind)
R = [('Silverlode County', 820, 455, 1900, 'county'), ('Tumbleweed County', 700, 895, 1700, 'county'), ('Bronco County', 1155, 815, 1500, 'county'), ('Prospect County', 1190, 1300, 1700, 'county'), ('Dry Gulch County', 680, 1650, 1700, 'county'),
 ('Boomtown', 1130, 1235, 650, 'place'), ('Sundown Beach', 1408, 1105, 520, 'place'), ('Westfield Airport', 935, 1285, 700, 'place'), ('Fort Calico', 505, 810, 520, 'place'), ('Saddle Island', 405, 678, 420, 'place'), ('Mesquite Point', 475, 1190, 420, 'place'),
 ('Cactus Flats', 915, 805, 420, 'place'), ('Hangtown', 925, 1550, 520, 'place'), ('Prairie Bend', 745, 1500, 520, 'place'), ('Dusty Gulch', 628, 492, 380, 'place'), ('Gristmill', 1088, 520, 380, 'place'), ('Sheriffs Rest', 1085, 895, 420, 'place'),
 ('Bonanza', 795, 320, 380, 'place'), ('Spur Key', 937, 1883, 520, 'place'), ('Last Chance Keys', 455, 1960, 700, 'place'), ('Sundown Sands', 1220, 730, 420, 'place'), ('Copper Springs', 760, 945, 380, 'place'), ('Mount Cinder National Park', 820, 512, 900, 'place'),
 ('Lake Sagebrush', 1000, 720, 700, 'place'), ('Buckskin Slough', 793, 1075, 520, 'place'), ('Breakwater Quarry', 715, 1318, 520, 'place'), ('Saloon Row', 1025, 1222, 300, 'place'), ('Chuckwagon Quarter', 1090, 1205, 300, 'place'), ('Tequila Flats', 1105, 1345, 400, 'place'), ('Peacock Bay', 1100, 1445, 420, 'place'), ('Bluegrass', 925, 1430, 420, 'place')]
regions = [{'n': n, 'x': dist_to_world(px * S, py * S)[0], 'z': dist_to_world(px * S, py * S)[1], 'r': rr, 'k': k} for (n, px, py, rr, k) in R]
data = {'M': M, 'cp': CP, 'nx': nx, 'nz': nz, 'ox': 450 - CX * M, 'oz': -CY * M, 'sd': base64.b64encode(sd.tobytes()).decode(), 'rel': base64.b64encode(rl.tobytes()).decode(), 'lk': base64.b64encode(lk.tobytes()).decode(), 'regions': regions}
out = """/* REALWORLD · leonida-data — GENERATED by tools/make-leonida.py from the Leonida reference picture. Do not edit by hand.
 * BETA MAP ground: signed distance to the coast (8 m units, +128), relief (0..255) and lake bits on a 32 m grid, plus the regions list. Loaded ONLY when an administrator switches the beta map on (Settings → Administrator). */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWLeonida = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const D = %s;
  const dec = s => { if(typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), u = new Uint8Array(b.length); for(let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  return { on: true, M: D.M, cp: D.cp, nx: D.nx, nz: D.nz, ox: D.ox, oz: D.oz, sd: dec(D.sd), rel: dec(D.rel), lk: dec(D.lk), regions: D.regions, cell: D.M * D.cp };
});
""" % json.dumps(data, separators=(',', ':'))
open('os/realworld/leonida-data.js', 'w').write(out)
print('plateau land fraction %.2f' % best[0], 'origin px', CX, CY, 'cells', nx, nz, 'bytes', len(out))
