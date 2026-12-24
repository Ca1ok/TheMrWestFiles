#!/usr/bin/env python3
"""Builds games/florida.data.json from public-domain data.
  Coast, lakes, urban areas, highways: Natural Earth 1:10m (github.com/nvkelso/natural-earth-vector)
  Runways and airports:                OurAirports       (github.com/davidmegginson/ourairports-data)
  Districts, named streets, landmarks, swamps: places.json (approximate, hand-entered)
Usage: python3 import_florida.py <folder holding the downloads>   (missing files are downloaded into it)"""
import csv, json, math, sys, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw
from shapely.geometry import shape, box, Polygon, LineString

# optional measured terrain: --dem image.png LOW HIGH  (greyscale image covering the bounds W,S,E,N below)
DEM = sys.argv[sys.argv.index('--dem') + 1: sys.argv.index('--dem') + 4] if '--dem' in sys.argv else None
SRC = Path(sys.argv[1]); SRC.mkdir(parents=True, exist_ok=True)
HERE = Path(__file__).resolve().parent
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
OA = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/'
def fetch(name, base):
    f = SRC / name
    if not f.exists() or f.stat().st_size == 0: urllib.request.urlretrieve(base + name, f)
    return f

SCALE, CELL = 16.0, 12.0                       # 1 game metre = 16 real metres; map grid cell in game metres
LAT0, LON0 = 25.774, -80.193                   # downtown Miami is the origin
W, S, E, N = -81.9, 24.85, -80.0, 26.56
KX, KZ = 111320 * math.cos(math.radians(25.7)) / SCALE, 111320 / SCALE
P = lambda lat, lon: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
x0, z0 = P(N, W); x1, z1 = P(S, E)
x0, z0 = math.floor(x0 / CELL) * CELL, math.floor(z0 / CELL) * CELL
NX, NZ = int((x1 - x0) // CELL) + 2, int((z1 - z0) // CELL) + 2
AREA = box(W, S, E, N)

# zone codes (engine/world.js uses the same list)
SEA, FRESH, GRASS, SAWGRASS, CYPRESS, MANGROVE, LOW, MID, DENSE, CORE, INDUSTRIAL, BEACH, AIRFIELD, FARM = range(14)
grid = Image.new('L', (NX, NZ), SEA); draw = ImageDraw.Draw(grid)
C = lambda x, z: ((x - x0) / CELL, (z - z0) / CELL)
def fill(latlon, code): draw.polygon([C(*P(a, o)) for a, o in latlon], fill=code)
def features(name):
    for f in json.loads(fetch(name + '.geojson', NE).read_text())['features']:
        if not f['geometry']: continue
        g = shape(f['geometry'])
        if not g.is_valid: g = g.buffer(0)
        if not g.intersects(AREA): continue
        g = g.intersection(AREA)
        for part in getattr(g, 'geoms', [g]):
            if not part.is_empty: yield f['properties'], part
def polys(name, code, holes=None):
    for _, g in features(name):
        if g.geom_type != 'Polygon': continue
        fill([(y, x) for x, y in g.exterior.coords], code)
        for ring in g.interiors:
            if holes is not None: fill([(y, x) for x, y in ring.coords], holes)

places = json.loads((HERE / 'places.json').read_text())
polys('ne_10m_land', GRASS, SEA); polys('ne_10m_minor_islands', GRASS)
land = grid.copy()
for kind, ring in places['swamps']:
    mask = Image.new('1', (NX, NZ)); ImageDraw.Draw(mask).polygon([C(*P(a, o)) for a, o in ring], fill=1)
    code = {'cypress': CYPRESS, 'sawgrass': SAWGRASS, 'mangrove': MANGROVE}[kind]
    gp, lp, mp = grid.load(), land.load(), mask.load()
    wob = lambda i, j, k: (math.sin(i * 0.071 + j * 0.047 + k) + math.sin(i * 0.019 - j * 0.083 + k * 2) * 1.4 + math.sin((i + j) * 0.21 + k) * 0.35) * 6
    for j in range(NZ):
        for i in range(NX):
            a, b = min(NX - 1, max(0, int(i + wob(i, j, 1)))), min(NZ - 1, max(0, int(j + wob(i, j, 4))))
            if mp[a, b] and lp[i, j] == GRASS: gp[i, j] = code
for ring in places['farms']: fill(ring, FARM)
# urban footprint from Natural Earth, then district densities on top (only on land)
urban = Image.new('1', (NX, NZ)); ud = ImageDraw.Draw(urban)
for _, g in features('ne_10m_urban_areas'):
    if g.geom_type == 'Polygon': ud.polygon([C(*P(y, x)) for x, y in g.exterior.coords], fill=1)
polys('ne_10m_lakes', FRESH)
fill(places['bay'], SEA)
for ring in places['reclaimed']: fill(ring, LOW)          # the 1:10m coastline is too coarse for the downtown waterfront
for ring in places['islands']: fill(ring, LOW)
gp, up = grid.load(), urban.load()
for j in range(NZ):
    for i in range(NX):
        if up[i, j] and gp[i, j] in (GRASS, SAWGRASS, FARM): gp[i, j] = LOW
districts = []
for name, lat, lon, kind, km in places['districts']:
    x, z = P(lat, lon); r = km * 1000 / SCALE; districts.append([name, round(x), round(z), round(r), kind])
rank = {'low': (LOW, 0), 'mid': (MID, 1), 'industrial': (INDUSTRIAL, 2), 'dense': (DENSE, 3), 'core': (CORE, 4)}
for name, x, z, r, kind in sorted(districts, key=lambda d: rank[d[4]][1]):
    r = max(r, 40); ci, cj = C(x, z)
    for j in range(int(cj - r / CELL) - 1, int(cj + r / CELL) + 2):
        for i in range(int(ci - r / CELL) - 1, int(ci + r / CELL) + 2):
            if 0 <= i < NX and 0 <= j < NZ and gp[i, j] != SEA and gp[i, j] != FRESH and math.hypot(i - ci, j - cj) * CELL < r: gp[i, j] = rank[kind][0]
# ocean-facing sand along the barrier islands
for j in range(NZ):
    for i in range(NX - 3):
        x = x0 + i * CELL
        if x > P(25.8, -80.14)[0] and gp[i, j] not in (SEA, FRESH) and gp[i + 2, j] == SEA: gp[i, j] = BEACH

# Island: a new, natural-looking north shore closes the peninsula off; ocean lies beyond it.
import random
rand = random.Random(7)
shore = [(26.33, -81.95), (26.40, -81.70), (26.36, -81.45), (26.47, -81.15), (26.43, -80.85), (26.50, -80.60), (26.42, -80.33), (26.47, -80.02)]
def rough(a, b, depth):
    if depth == 0: return [a]
    m = ((a[0] + b[0]) / 2 + rand.uniform(-1, 1) * 0.012 * depth / 3, (a[1] + b[1]) / 2 + rand.uniform(-1, 1) * 0.008)
    return rough(a, m, depth - 1) + rough(m, b, depth - 1)
coast = [p for a, b in zip(shore, shore[1:]) for p in rough(a, b, 4)] + [shore[-1]]
fill([(27.0, -82.2)] + coast + [(27.0, -79.8)], SEA)
north = Polygon([(lon, lat) for lat, lon in [(27.0, -82.2)] + coast + [(27.0, -79.8)]])

# roads: real highways, then the named streets
roads = []
for prop, g in features('ne_10m_roads'):
    if g.geom_type != 'LineString' or prop.get('type') == 'Ferry Route': continue
    major = prop.get('type') in ('Major Highway', 'Beltway') or prop.get('expressway') == 1
    kept = LineString(g.coords).difference(north.buffer(0.01))
    for piece in getattr(kept, 'geoms', [kept]):
     if piece.is_empty or len(piece.coords) < 2: continue
     pts = [P(y, x) for x, y in piece.simplify(0.0008).coords]
     label = (prop.get('label') or prop.get('name') or '').strip()
     roads.append([label and ('Route ' + label if label.isdigit() else label), 'highway2' if major else 'road', [[round(a), round(b)] for a, b in pts]])
for name, kind, line in places['roads']:
    roads.append([name, kind, [[round(v) for v in P(a, o)] for a, o in line]])

# airports: real runway ends, lengthened so they can be used at this scale
BOOST = 2.4
want = {'KMIA': 'international', 'KFLL': 'international', 'KOPF': 'general', 'KTMB': 'general', 'KFXE': 'general', 'KHWO': 'general', 'KBCT': 'general', 'KAPF': 'general', 'KHST': 'military'}
info = {r['ident']: r for r in csv.DictReader(fetch('airports.csv', OA).open(encoding='utf-8')) if r['ident'] in want}
runs = [r for r in csv.DictReader(fetch('runways.csv', OA).open(encoding='utf-8')) if r['airport_ident'] in want and r['closed'] != '1' and r['le_latitude_deg'] and r['he_latitude_deg']]
airports = []
for ident, kind in want.items():
    a = info[ident]; cx, cz = P(float(a['latitude_deg']), float(a['longitude_deg'])); strips = []
    for r in (r for r in runs if r['airport_ident'] == ident):
        ends = [P(float(r[k + '_latitude_deg']), float(r[k + '_longitude_deg'])) for k in ('le', 'he')]
        ends = [[round(cx + (x - cx) * BOOST), round(cz + (z - cz) * BOOST)] for x, z in ends]
        if math.dist(*ends) > 90: strips.append([ends[0], ends[1], 26 if float(r['length_ft'] or 0) > 8000 else 18, r['le_ident'], r['he_ident']])
    if not strips: continue
    xs = [p[0] for s in strips for p in s[:2]]; zs = [p[1] for s in strips for p in s[:2]]
    area = [min(xs) - 60, min(zs) - 60, max(xs) + 60, max(zs) + 60]
    hull = Polygon([(x, z) for s in strips for x, z in s[:2]] + [(x + 1, z + 1) for s in strips for x, z in s[:2]]).convex_hull.buffer(55)
    draw.polygon([C(x, z) for x, z in hull.exterior.coords], fill=AIRFIELD)
    airports.append({'name': a['name'], 'code': ident, 'kind': kind, 'x': round(cx), 'z': round(cz), 'area': [round(v) for v in area], 'runways': strips})

raw = grid.tobytes(); rle = []; prev, n = raw[0], 0
for v in raw:
    if v == prev: n += 1
    else: rle += [n, prev]; prev, n = v, 1
rle += [n, prev]
landmarks = [[n, *[round(v) for v in P(a, o)], h, s] for n, a, o, h, s in places['landmarks']]
out = {'scale': SCALE, 'cell': CELL, 'x0': x0, 'z0': z0, 'nx': NX, 'nz': NZ, 'zones': rle, 'roads': roads, 'airports': airports, 'districts': districts, 'landmarks': landmarks}
if DEM:
    img = Image.open(DEM[0]).convert('F'); lo, hi = float(DEM[1]), float(DEM[2]); step = 4
    ex, ez = NX // step + 1, NZ // step + 1; data = []
    for j in range(ez):
        for i in range(ex):
            lon = LON0 + (x0 + i * step * CELL) / KX; lat = LAT0 - (z0 + j * step * CELL) / KZ
            u = min(max((lon - W) / (E - W), 0), 1) * (img.width - 1); v = min(max((N - lat) / (N - S), 0), 1) * (img.height - 1)
            data.append(round(lo + img.getpixel((u, v)) / 255 * (hi - lo), 2))
    out['elevation'] = {'cell': step * CELL, 'nx': ex, 'nz': ez, 'data': data}
dest = HERE.parent.parent / 'games' / 'florida.data.json'
dest.write_text(json.dumps(out, separators=(',', ':')))
grid.point([20, 60, 120, 140, 100, 90, 170, 190, 215, 250, 180, 235, 50, 130] + [0] * 242).save(SRC / 'zones.png')
print(NX, 'x', NZ, 'cells,', len(roads), 'roads,', len(airports), 'airports,', sum(len(a['runways']) for a in airports), 'runways,', dest.stat().st_size // 1024, 'KB')
