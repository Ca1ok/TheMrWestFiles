#!/usr/bin/env python3
# Bakes world_export terrain + vegetation (zip 25 of the export) into os/realworld/westnida-terrain.js
# usage: python3 import_terrain.py <folder holding terrain/ vegetation/> [out.js]
# Export axes: x east, y NORTH, z up. Game: x = X, z = -Y, so every raster is flipped (row 0 = north).
import sys, os, re, json, base64
import numpy as np
from PIL import Image, ImageDraw
src = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '../../os/realworld/westnida-terrain.js')
img = lambda p: np.array(Image.open(os.path.join(src, p)))[::-1]
def rle(a):
    a = a.ravel(); idx = np.r_[0, np.flatnonzero(np.diff(a)) + 1, a.size]; b = bytearray()
    for s, e in zip(idx[:-1], idx[1:]):
        n, v = int(e - s), int(a[s])
        while n > 0: k = min(n, 255); b += bytes((k, v)); n -= k
    return base64.b64encode(bytes(b)).decode()
def half(a, f, how): n = a.shape[0] // f; return how(a.reshape(n, f, n, f), axis=(1, 3))
u8 = img('terrain/dem_u8_raw.png').astype(np.uint8).copy()
# The source heightmap is 8-bit, so flat city ground at sea level looks exactly like sea (value <= 23). lowland_mask.png (north-up,
# 2048 px over the export's bounds) marks where that ground is really land; the export's rivers stay water.
here = os.path.dirname(os.path.abspath(__file__))
low = np.array(Image.open(os.path.join(here, 'lowland_mask.png'))) > 0
riv = Image.new('L', (2048, 2048), 0); dr = ImageDraw.Draw(riv); P = 20000 / 2048
for f in json.load(open(os.path.join(src, 'terrain/river_centerlines.geojson')))['features']:
    pts = [((px + 13000) / P, (-py + 11000) / P) for px, py in (q[:2] for q in f['geometry']['coordinates'])]
    dr.line(pts, fill=1, width=max(1, int(round(f['properties']['width_m'] / P))))
fill = (u8 <= 23) & low & (np.array(riv) == 0)
u8[fill] = 24; print('restored low ground cells:', int(fill.sum()))
depth = np.load(os.path.join(src, 'terrain/bathymetry_depth_m_SYNTHETIC.npy'))[::-1]
D = {'n': 2048, 'x0': -13000, 'z0': -11000, 'size': 20000, 'h0': -50.0, 'hs': 550 / 255, 'sea': 23,
     'h': rle(u8), 'depth': rle(np.clip(np.rint(half(depth, 4, np.mean)), 0, 255).astype(np.uint8)),
     'beach': rle(((half(img('terrain/beach_mask.png').astype(float), 2, np.mean) > 90) & (half((u8 > 23).astype(float), 2, np.max) > 0)).astype(np.uint8)),
     'dens': rle(np.clip(np.rint(half(img('vegetation/tree_density_per_ha.png').astype(float), 4, np.mean)), 0, 255).astype(np.uint8)),
     'palm': rle(half(img('vegetation/palm_fraction.png'), 4, np.max).astype(np.uint8)),
     'canopy': rle(half(img('vegetation/canopy_height_m.png'), 4, np.max).astype(np.uint8))}
# individual plants: only real vegetation models (the export also tags streetlights, food props and wall ivy as "trees")
bad = re.compile('debris|root|support|post|ivy|kudzu|branch|seaweed|pot_|insert|cable|wall|hanging|log_pile|topedge')
F = json.load(open(os.path.join(src, 'vegetation/vegetation_points.geojson')))['features']
rec = []
for f in F:
    p = f['properties']; m = p['model']
    if not m.startswith('veg_') or bad.search(m): continue
    x, y, _ = f['geometry']['coordinates']
    t = 1 if 'palm' in m and 'bush' not in m else 2 if 'cypress' in m else 3 if 'grass' in m or 'weed' in m else 4 if '_tree_' in m else 0
    rec.append((int(round(x * 2)), int(round(-y * 2)), t, min(255, int(round((p['canopy_height_m'] or 0.5) * 10)))))
D['plants'] = base64.b64encode(np.array(rec, dtype=[('x', '<i2'), ('z', '<i2'), ('t', 'u1'), ('h', 'u1')]).tobytes()).decode()
tpl = open(os.path.join(os.path.dirname(__file__), 'terrain_runtime.js')).read()
open(out, 'w').write(tpl.replace('__DATA__', json.dumps(D, separators=(',', ':'))))
print(out, os.path.getsize(out), 'bytes,', len(rec), 'plants')
