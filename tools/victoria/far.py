"""After build_runtime.py: the long-range view (far.jpg = 200 m colour map, sky.bin = tall buildings) and a much smaller elev.bin.
Usage: python3 tools/victoria/far.py data/victoria"""
import sys, gzip, json
import numpy as np
from PIL import Image, ImageDraw
D = sys.argv[1]
meta = json.loads(gzip.decompress(open(f'{D}/index.bin', 'rb').read())); T = meta['tile']; x0, z0, x1, z1 = meta['grid']
P = 200; W, H = int((x1 - x0) / P), int((z1 - z0) / P)
img = Image.new('RGB', (W, H), (128, 138, 88)); dr = ImageDraw.Draw(img)
px = lambda pts: [((x - x0) / P, (z - z0) / P) for x, z in pts]
homes = np.zeros((H, W)); trees = np.zeros((H, W)); sky = []; polys = {'U': [], 'G': [], 'A': []}; I = meta['index']; files = {}
for i in range(0, len(I), 5):
    cx, cz, b, off, n = I[i:i + 5]
    f = files.get(b) or files.setdefault(b, open(f'{D}/t{b:02d}.bin', 'rb')); f.seek(off); c = json.loads(gzip.decompress(f.read(n)))
    ox, oz = cx * T, cz * T
    for key in polys:
        for row in c.get(key, []):
            if row == 1: q = np.array([(ox, oz), (ox + T, oz), (ox + T, oz + T), (ox, oz + T)])
            else: q = np.cumsum(np.array(row[0] if isinstance(row[0], list) else row).reshape(-1, 2), axis=0) / 10 + (ox, oz)
            if len(q) > 2: polys[key].append(q)
    for row in c.get('b', []):
        q = np.cumsum(np.array(row[0]).reshape(-1, 2), axis=0) / 10 + (ox, oz); m = q.mean(0); u, v = int((m[0] - x0) / P), int((m[1] - z0) / P)
        if 0 <= u < W and 0 <= v < H: homes[v, u] += 1
        if row[1] >= 300: w, d = q.max(0) - q.min(0); sky.append((m[0], m[1], min(w, 90), min(d, 90), row[1] / 10))
    t = c.get('T')
    if t:
        u, v = int((ox + 500 - x0) / P), int((oz + 500 - z0) / P)
        if 0 <= u < W - 3 and 0 <= v < H - 3: trees[v - 2:v + 3, u - 2:u + 3] += len(t) / 5 / 25
for key, col in (('U', (124, 134, 98)), ('G', (92, 120, 70))):
    for q in polys[key]: dr.polygon(px(q), fill=col)
a = np.array(img, float)
for dens, col, full in ((trees, (70, 98, 58), 60), (homes, (148, 132, 116), 22)):
    k = np.clip(dens / full, 0, 1)[..., None]; a = a * (1 - k) + np.array(col) * k
img = Image.fromarray(a.astype(np.uint8)); dr = ImageDraw.Draw(img)
for q in polys['A']: dr.polygon(px(q), fill=(70, 112, 146))
for cls, flat in json.loads(gzip.decompress(open(f'{D}/overview.bin', 'rb').read()))['roads']:
    if cls <= 2: dr.line(px(np.array(flat).reshape(-1, 2)), fill=(108, 106, 104), width=1)
img.save(f'{D}/far.jpg', quality=80)
open(f'{D}/sky.bin', 'wb').write(gzip.compress(np.array(sky, '<f4').tobytes(), 9))
# elevation: store the change from the point to the west (compresses far better)
if not meta.get('elevDelta'):
    E, ew, eh, _ = meta['elev']
    e = np.frombuffer(gzip.decompress(open(f'{D}/elev.bin', 'rb').read()), '<i2').reshape(eh, ew).copy()
    e[:, 1:] = np.diff(e, axis=1)
    open(f'{D}/elev.bin', 'wb').write(gzip.compress(e.astype('<i2').tobytes(), 9))
    meta['elevDelta'] = 1
    open(f'{D}/index.bin', 'wb').write(gzip.compress(json.dumps(meta, separators=(',', ':')).encode(), 9))
print('far view', img.size, 'tall buildings', len(sky))
