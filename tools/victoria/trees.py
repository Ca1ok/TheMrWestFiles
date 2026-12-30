"""Extract real tree positions from trees.pmtiles to trees.npy. Usage: python3 -I trees.py <pack dir> <extra dir>  (run before build_runtime.py)"""
import sys, json, gzip, math
import numpy as np, mapbox_vector_tile as mvt
from pmtiles.reader import MmapSource, all_tiles
from pyproj import Transformer
P, X = sys.argv[1], sys.argv[2]
OE, ON = json.load(open(f'{P}/data/frame.json'))['origin']
TF = Transformer.from_crs(4326, 7899, always_xy=True)
def proj(a):
    e, n = TF.transform(a[:, 0], a[:, 1]); return np.column_stack([e - OE, ON - n])
def decoded(path):
    for (z, x, y), data in all_tiles(MmapSource(open(path, 'rb'))):
        if data[:2] == b'\x1f\x8b': data = gzip.decompress(data)
        yield z, x, y, mvt.decode(data, default_options={'y_coord_down': True})
def tile_ll(z, x, y, ext, a):
    n = 2 ** z
    return np.column_stack([(x + a[:, 0] / ext) / n * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + a[:, 1] / ext) / n))))])
GEN = {'eucalyptus': 1, 'corymbia': 1, 'angophora': 1, 'platanus': 2, 'ulmus': 2, 'quercus': 2, 'pinus': 3, 'cedrus': 3, 'araucaria': 3, 'cupressus': 3, 'phoenix': 4, 'washingtonia': 4, 'livistona': 4, 'populus': 5}
parts = []
for z, x, y, d in decoded(f'{X}/trees.pmtiles'):
    for name in ('com', 'vicmap'):
        L = d.get(name)
        if not L: continue
        pts, at = [], []
        for f in L['features']:
            c = f['geometry']['coordinates']
            if f['geometry']['type'] != 'Point' or not (0 <= c[0] < L['extent'] and 0 <= c[1] < L['extent']): continue
            q = f['properties']
            if name == 'vicmap': h2, c2, k = q.get('h2', 12), q.get('c2', 8), 0
            else:
                dbh = q.get('dbh') or 25; h2 = int(min(56, 8 + dbh * .5)); c2 = int(min(36, 4 + dbh * .3)); k = GEN.get(str(q.get('g', '')).lower(), 0)
            pts.append(c); at.append((max(3, min(80, h2)), max(2, min(50, c2)), k, int(name == 'com')))
        if pts: parts.append(np.column_stack([proj(tile_ll(z, x, y, L['extent'], np.asarray(pts, float))), np.asarray(at, float)]).astype('float32'))
tr = np.concatenate(parts); np.save(f'{X}/trees.npy', tr); print('tree points', len(tr))
