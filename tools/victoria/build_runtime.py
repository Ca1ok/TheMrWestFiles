"""Victoria data pack -> game files in data/victoria. Usage: python3 -I build_runtime.py <pack dir> <out dir> <extra dir>
<extra dir> holds trees.pmtiles (release "trees-latest" of github.com/kchaisor/citycut: City of Melbourne urban forest and Vicmap Tree Urban, both CC BY 4.0;
OSM points in it are ids only and skipped) and enrich.pmtiles (public/building-enrichment.pmtiles of the same repo: real building uses, City of Melbourne area).
Needs numpy, shapely>=2, pyproj, pmtiles, mapbox-vector-tile, pillow."""
import sys, json, gzip, math, os, glob, shutil, collections
import numpy as np, shapely
from shapely.geometry import shape
from pyproj import Transformer
from PIL import Image, ImageDraw

P, OUT, X = sys.argv[1], sys.argv[2], sys.argv[3]; T = 1000.0
F = json.load(open(f'{P}/data/frame.json')); OE, ON = F['origin']
TF = Transformer.from_crs(4326, 7899, always_xy=True); BACK = Transformer.from_crs(7899, 4326, always_xy=True)
def proj(a):
    a = np.asarray(a, float).reshape(-1, 2); e, n = TF.transform(a[:, 0], a[:, 1])
    return np.column_stack([np.asarray(e) - OE, ON - np.asarray(n)])
def gj(name): return [shape(f['geometry']) for f in json.load(open(f'{P}/data/{name}.geojson'))['features']]

cells = {}
def cell(x, z):
    k = (int(x // T), int(z // T))
    c = cells.get(k)
    if c is None: c = cells[k] = {'s': [], '_s': {}}
    return k, c
def sid(c, s):
    i = c['_s'].get(s)
    if i is None: i = c['_s'][s] = len(c['s']); c['s'].append(s)
    return i
def add(c, k, v):
    a = c.get(k)
    if a is None: a = c[k] = []
    a.append(v)
def rel(k, pts):   # decimetres from the cell's corner, delta coded
    q = np.round((np.asarray(pts) - np.array(k) * T) * 10).astype(int)
    q[1:] -= q[:-1].copy()
    return q.ravel().tolist()

def lines(pts, layer, head, name=None):
    a = np.asarray(pts, float)
    out = [a[0]]
    for p, q in zip(a[:-1], a[1:]):
        n = max(1, int(math.ceil(math.hypot(*(q - p)) / 80)))
        for i in range(1, n + 1): out.append(p + (q - p) * i / n)
    run, key = [out[0]], None
    def flush():
        if key is None or len(run) < 2: return
        _, c = cell((key[0] + .5) * T, (key[1] + .5) * T)
        add(c, layer, head + ([sid(c, name)] if name is not None else []) + [rel(key, run)])
    for p, q in zip(out[:-1], out[1:]):
        m = (p + q) / 2; k = (int(m[0] // T), int(m[1] // T))
        if k != key: flush(); run, key = [p], k
        run.append(q)
    flush()

def poly_cells(g, layer):
    """clip a polygon to 1 km cells, splitting the bounding box in halves"""
    def rec(g, x0, z0, x1, z1):
        if g.is_empty: return
        if x1 - x0 == 1 and z1 - z0 == 1:
            k = (x0, z0); _, c = cell((x0 + .5) * T, (z0 + .5) * T)
            if g.area > 0.999 * T * T: c.setdefault(layer, []).append(1); return
            for part in getattr(g, 'geoms', [g]):
                if part.geom_type != 'Polygon' or part.area < 60: continue
                add(c, layer, [rel(k, np.array(r.coords)) for r in [part.exterior, *part.interiors]])
            return
        if x1 - x0 >= z1 - z0: m = (x0 + x1) // 2; halves = [(x0, z0, m, z1), (m, z0, x1, z1)]
        else: m = (z0 + z1) // 2; halves = [(x0, z0, x1, m), (x0, m, x1, z1)]
        for h in halves: rec(shapely.clip_by_rect(g, h[0] * T, h[1] * T, h[2] * T, h[3] * T), *h)
    b = g.bounds
    rec(g, int(b[0] // T), int(b[1] // T), int(b[2] // T) + 1, int(b[3] // T) + 1)

ROADS = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street']
overview, blds, lots, shops = [], [], [], []
for n, f in enumerate(sorted(glob.glob(f'{P}/tiles/*.json.gz'))):
    t = json.load(gzip.open(f, 'rt', encoding='utf-8'))
    for cls, name, ref, speed, extra, pts in t.get('roads', []):
        i = ROADS.index(cls) if cls in ROADS else 11
        lines(pts, 'r', [i], name or ref)
        if i < 7 and i % 2 == 0:
            overview.append([i, np.round(np.array(shapely.LineString(pts).simplify(120).coords)).astype(int).ravel().tolist()])
    for g, surf, flags, name, pts in t.get('tracks', []): lines(pts, 't', [])
    for kind, flags, name, pts in t.get('paths', []):
        if kind in ('footway', 'path', 'cycleway', 'pedestrian', 'bridleway', 'steps'): lines(pts, 'p', [])
    for cls, pts in t.get('waterways', []): lines(pts, 'w', [10 if cls == 'river' else 3])
    for key, layer in (('water', 'A'), ('parks', 'G'), ('urban', 'U')):
        for rings in t.get(key, []):
            if len(rings[0]) < 4: continue
            g = shapely.Polygon(rings[0], [r for r in rings[1:] if len(r) > 3])
            if not g.is_valid: g = shapely.make_valid(g)
            if g.area > 100: poly_cells(g, layer)
    blds += t.get('buildings', []); lots += t.get('lots', []); shops += [p for p in t.get('pois', [])]
    if n % 200 == 0: print('tile', n, len(cells), flush=True)

se = json.load(gzip.open(f'{X}/se.json.gz', 'rt'))
have = shapely.STRtree([shapely.Polygon(b[0]) for b in blds])
dup = set(have.query([shapely.Polygon(b[0]).centroid for b in se], predicate='intersects')[0].tolist())
blds += [b for i, b in enumerate(se) if i not in dup]; print('added footprints', len(se) - len(dup), flush=True)
KINDS = ['shed', 'house', 'commercial_or_multi_unit', 'warehouse_or_large', 'apartment_or_office', 'tower', 'commercial']
from pmtiles.reader import MmapSource, all_tiles
import mapbox_vector_tile as mvt
def decoded(path):
    for (z, x, y), data in all_tiles(MmapSource(open(path, 'rb'))):
        if data[:2] == b'\x1f\x8b': data = gzip.decompress(data)
        yield z, x, y, mvt.decode(data, default_options={'y_coord_down': True})
def tile_ll(z, x, y, ext, a):
    n = 2 ** z
    return np.column_stack([(x + a[:, 0] / ext) / n * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + a[:, 1] / ext) / n))))])

bg = [shapely.Polygon(b[0]) for b in blds]; tree = shapely.STRtree(bg)
# real building use (zoning / council land-use survey)
USES = ['', 'residential', 'commercial', 'retail', 'mixed_use', 'industrial', 'civic', 'recreation', 'outbuilding']
use = [b[8] if len(b) > 8 else 0 for b in blds]; up, uv = [], []
for z, x, y, d in decoded(f'{X}/enrich.pmtiles'):
    L = d.get('building_enrichment')
    if not L: continue
    for f in L['features']:
        u = f['properties'].get('use')
        if u not in USES or f['geometry']['type'] not in ('Polygon', 'MultiPolygon'): continue
        r = f['geometry']['coordinates'][0] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates'][0][0]
        up.append(shapely.Polygon(proj(tile_ll(z, x, y, L['extent'], np.asarray(r, float))))); uv.append(USES.index(u))
cent = shapely.centroid(np.array(bg, object))
qi = shapely.STRtree(up).query(cent, predicate='intersects')
for bi, ei in zip(*qi): use[bi] = uv[ei]
print('buildings with real use', sum(1 for u in use if u), flush=True)
for bi, (b, g) in enumerate(zip(blds, bg)):
    c0 = g.centroid; k, c = cell(c0.x, c0.y)
    add(c, 'b', [rel(k, b[0][:-1]), int(round(b[1] * 10)), KINDS.index(b[5]), use[bi]])
print('buildings done', flush=True)

lp = shapely.points([[l[0], l[1]] for l in lots])
near = np.zeros(len(lots), bool); near[tree.query(lp, predicate='dwithin', distance=9)[0]] = True
sp = shapely.STRtree(shapely.points([[s[0], s[1]] for s in shops]))
q = sp.query(lp, predicate='dwithin', distance=10)[0]; isshop = np.zeros(len(lots), bool); isshop[q] = True
seen = {}; kept = 0
for i, (x, z, yaw, num, street, sub) in enumerate(lots):
    if near[i]:
        k, c = cell(x, z); add(c, 'h', [int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), 0, sid(c, f'{num} {street}, {sub}'), 0, 0]); continue    # address label only
    gk = (int(x // 6), int(z // 6))
    if gk in seen: seen[gk][5] += 1; continue
    k, c = cell(x, z)
    row = [int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), -999 if yaw is None else yaw, sid(c, f'{num} {street}, {sub}'), int(isshop[i]), 1]
    add(c, 'h', row); seen[gk] = row; kept += 1
print('houses', kept, flush=True)
for px, pz, name, brand, cat in shops:
    if name or brand:
        k, c = cell(px, pz); add(c, 'o', [int(round((px - k[0] * T) * 10)), int(round((pz - k[1] * T) * 10)), sid(c, name or brand)])

del lots, blds, bg, tree, shops, lp, sp, seen, up, uv, cent; import gc; gc.collect()
# ---- real trees (Greater Melbourne): one per 5 m square ----
tr = np.load(f'{X}/trees.npy'); print('tree points', len(tr), flush=True)
g5 = np.floor(tr[:, :2] / 5).astype(np.int64); key = g5[:, 0] * 1000003 + g5[:, 1]
o = np.lexsort((-tr[:, 2], -tr[:, 5], key)); tr = tr[o][np.r_[True, np.diff(key[o]) != 0]]
ck = np.floor(tr[:, :2] / T).astype(np.int64); o = np.lexsort((tr[:, 0], ck[:, 1], ck[:, 0])); tr, ck = tr[o], ck[o]
del g5, key, o
cut = np.flatnonzero(np.r_[True, np.any(np.diff(ck, axis=0) != 0, axis=1), True])
for a, b in zip(cut[:-1], cut[1:]):
    kx, kz = int(ck[a, 0]), int(ck[a, 1]); _, c = cell((kx + .5) * T, (kz + .5) * T)
    q = np.column_stack([np.round((tr[a:b, 0] - kx * T) * 2), np.round((tr[a:b, 1] - kz * T) * 2), tr[a:b, 2:5]]).astype(int)
    q[1:, 0] -= q[:-1, 0].copy()
    c['T'] = q.ravel().tolist()
print('trees kept', len(tr), flush=True)
# ---- real public transport stops (PTV) ----
tj = json.load(gzip.open(f'{P}/extras/victoria-transit.json.gz'))
MODE = {'train': 1, 'tram': 2, 'bus': 3}; sm = {}
for pat in tj['patterns']:
    m_ = MODE.get(tj['routes'][pat[0]][2], 3)
    for st, _ in pat[2]: sm[st] = min(sm.get(st, 9), m_)
ids = sorted(sm); rows = [tj['stops'][i] for i in ids]
for i, (x, z), r in zip(ids, proj([[r[2], r[1]] for r in rows]), rows):
    k, c = cell(x, z); nm = tj['names'][r[0]] if isinstance(r[0], int) else str(r[0])
    add(c, 'S', [int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), sm[i], sid(c, nm)])
print('stops', len(ids), flush=True)

# ---- global grids in game metres ----
os.makedirs(OUT, exist_ok=True)
for f in glob.glob(f'{OUT}/*'): os.remove(f)
xs = [k[0] for k in cells]; zs = [k[1] for k in cells]
outline = shapely.union_all(gj('state_outline')); outline = shapely.transform(outline, proj)
x0, z0, x1, z1 = [math.floor(v / 1000) * 1000 for v in outline.bounds]; x1 += 1000; z1 += 1000
# land mask, 100 m
M = 100; mw, mh = int((x1 - x0) / M), int((z1 - z0) / M)
im = Image.new('L', (mw, mh), 0); d = ImageDraw.Draw(im)
for part in getattr(outline, 'geoms', [outline]):
    d.polygon([((x - x0) / M, (z - z0) / M) for x, z in part.exterior.coords], fill=1)
    for h in part.interiors: d.polygon([((x - x0) / M, (z - z0) / M) for x, z in h.coords], fill=0)
# ground beyond the state border is land (the player just cannot go there)
border = [shapely.transform(g, proj) for g in gj('land_border')]
for b in border:
    for part in getattr(b, 'geoms', [b]):
        for poly in getattr(part.buffer(6000).difference(outline.buffer(1)), 'geoms', []):
            if poly.area > 3e6: d.polygon([((x - x0) / M, (z - z0) / M) for x, z in poly.exterior.coords], fill=1)
open(f'{OUT}/land.bin', 'wb').write(gzip.compress(np.packbits(np.array(im).astype(bool)).tobytes(), 9))
# elevation, 250 m
m = json.load(open(f'{P}/extras/victoria-elevation.json'))
dem = np.frombuffer(gzip.open(f'{P}/extras/{m["data"]}').read(), '<i2').reshape(m['rows'], m['cols']).astype(float)
dem = np.maximum(dem, 0)
E = 250; ew, eh = int((x1 - x0) / E) + 1, int((z1 - z0) / E) + 1
gx, gz = np.meshgrid(x0 + np.arange(ew) * E, z0 + np.arange(eh) * E)
lon, lat = BACK.transform(gx + OE, ON - gz)
c = np.clip((lon - m['bbox'][0]) / m['spacing'] - .5, 0, m['cols'] - 1.001); r = np.clip((m['bbox'][3] - lat) / m['spacing'] - .5, 0, m['rows'] - 1.001)
ci, ri = c.astype(int), r.astype(int); fc, fr = c - ci, r - ri
h = (dem[ri, ci] * (1 - fc) * (1 - fr) + dem[ri, ci + 1] * fc * (1 - fr) + dem[ri + 1, ci] * (1 - fc) * fr + dem[ri + 1, ci + 1] * fc * fr)
open(f'{OUT}/elev.bin', 'wb').write(gzip.compress(np.round(h * 4).astype('<i2').tobytes(), 9))
# overview + border
tw = json.load(open(f'{P}/extras/victoria-towns.geojson'))['features']
txy = proj([f['geometry']['coordinates'] for f in tw])
bl = []
for b in border:
    for part in getattr(b, 'geoms', [b]):
        bl.append(np.round(np.array(part.simplify(5).coords), 1).tolist())
ol = [np.round(np.array(p.exterior.simplify(200).coords)).astype(int).ravel().tolist() for p in getattr(outline, 'geoms', [outline]) if p.area > 1e6]
ov = {'outline': ol, 'roads': overview, 'border': bl, 'towns': [[f['properties']['name'], int(x), int(z), f['properties']['place']] for f, (x, z) in zip(tw, txy)]}
open(f'{OUT}/overview.bin', 'wb').write(gzip.compress(json.dumps(ov, separators=(',', ':')).encode(), 9))

# ---- tile bundles (each < 20 MB, fetched by byte range) ----
index = []; bundle, size, chunks = 0, 0, []
def write():
    global bundle, size, chunks
    if chunks: open(f'{OUT}/t{bundle:02d}.bin', 'wb').write(b''.join(chunks)); bundle += 1; size, chunks = 0, []
for k in sorted(cells, key=lambda k: (k[0] // 20, k[1] // 20, k)):
    c = cells[k]; del c['_s']
    blob = gzip.compress(json.dumps(c, separators=(',', ':'), ensure_ascii=False).encode(), 9)
    if size + len(blob) > 18 * 2**20: write()
    index += [k[0], k[1], bundle, size, len(blob)]; chunks.append(blob); size += len(blob)
write()
meta = {'tile': T, 'grid': [x0, z0, x1, z1], 'land': [M, mw, mh], 'elev': [E, ew, eh, 0.25], 'origin': [OE, ON], 'bundles': bundle, 'index': index}
open(f'{OUT}/index.bin', 'wb').write(gzip.compress(json.dumps(meta, separators=(',', ':')).encode(), 9))
print('cells', len(cells), 'bundles', bundle)
