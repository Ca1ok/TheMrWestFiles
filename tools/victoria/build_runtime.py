"""Victoria data pack -> game files in data/victoria. Usage: python3 -I build_runtime.py <pack dir> <out dir> <extra dir>
<extra dir> holds trees.pmtiles (release "trees-latest" of github.com/kchaisor/citycut: City of Melbourne urban forest and Vicmap Tree Urban, both CC BY 4.0;
OSM points in it are ids only and skipped) and enrich.pmtiles (public/building-enrichment.pmtiles of the same repo: real building uses, City of Melbourne area).
Needs numpy, shapely>=2, pyproj, pmtiles, mapbox-vector-tile, pillow."""
import sys, json, gzip, math, os, glob, shutil, collections, gc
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

def lines(pts, layer, head, name=None, lift=None):
    a = np.asarray(pts, float)
    if lift is not None: a = np.column_stack([a, lift])
    out = [a[0]]
    for p, q in zip(a[:-1], a[1:]):
        n = max(1, int(math.ceil(math.hypot(*(q[:2] - p[:2])) / 80)))
        for i in range(1, n + 1): out.append(p + (q - p) * i / n)
    run, key = [out[0]], None
    def flush():
        if key is None or len(run) < 2: return
        _, c = cell((key[0] + .5) * T, (key[1] + .5) * T)
        r = np.array(run)
        row = head + ([sid(c, name)] if name is not None else []) + [rel(key, r[:, :2])]
        if lift is not None and r[:, 2].max() > .2: row.append(np.round(r[:, 2] * 10).astype(int).tolist())
        add(c, layer, row)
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
overview, blds, lots, shops, roads = [], [], [], [], []
for n, f in enumerate(sorted(glob.glob(f'{P}/tiles/*.json.gz'))):
    t = json.load(gzip.open(f, 'rt', encoding='utf-8'))
    for cls, name, ref, speed, extra, pts in t.get('roads', []):
        i = ROADS.index(cls) if cls in ROADS else 11
        ow = str(extra.get('oneway', '')).lower(); ow = -1 if ow == '-1' or extra.get('reversed') and ow in ('yes', 'true', '1') else 1 if ow in ('yes', 'true', '1') else 0
        roads.append((i, (name or ref, 0, 0, 0), ow, np.asarray(pts, float)))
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
# ---- real OSM detail (optional 4th argument): replaces pack roads inside the downloaded areas ----
covered, signals, parking, aisles, street = None, np.zeros((0, 2)), [], [], (np.zeros((0, 2)), [], [])
if len(sys.argv) > 4:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import osm_import
    outline = shapely.union_all([shapely.make_valid(shapely.transform(g, proj)) for g in gj('state_outline')])
    if 'Line' in outline.geom_type or outline.geom_type == 'LinearRing': outline = shapely.union_all([shapely.Polygon(l.coords) for l in getattr(outline, 'geoms', [outline])])
    covered, osm_roads, signals, parking, aisles, street = osm_import.load(sys.argv[4], proj, outline.simplify(30))
    parts = shapely.get_parts(shapely.get_parts(covered)); covered = shapely.union_all(parts[shapely.get_type_id(parts) == 3])      # polygons only
    print('covered km2', round(covered.area / 1e6), flush=True)
    shapely.prepare(covered)
    def cut(a, op):
        g = op(shapely.LineString(a), covered)
        return [np.array(p.coords) for p in getattr(g, 'geoms', [g]) if p.geom_type == 'LineString' and p.length > 1]
    def split(rows):
        geo_ = np.array([shapely.LineString(a) for _, _, _, a in rows], object)
        return shapely.contains(covered, geo_).tolist(), shapely.intersects(covered, geo_).tolist()
    kept = []
    for (c_, nm, ow, a), i_, t_ in zip(roads, *split(roads)):
        if not t_: kept.append((c_, nm, ow, a))
        elif not i_: kept += [(c_, nm, ow, p) for p in cut(a, shapely.difference)]
    for (c_, nm, ow, a), i_, t_ in zip(osm_roads, *split(osm_roads)):
        if i_: kept.append((c_, nm, ow, a))
        elif t_: kept += [(c_, nm, ow, p) for p in cut(a, shapely.intersection)]
    edge = covered.boundary.segmentize(400).buffer(8); shapely.prepare(edge)
    signal_tree = shapely.STRtree(shapely.points(signals))
    print('osm roads', len(osm_roads), 'signals', len(signals), 'parking lots', len(parking), 'aisles', len(aisles), flush=True)
    roads = kept
# ---- road network: junctions, dead ends, grade separation ----
WIDTH = [22, 7, 14, 6, 13, 6, 11, 5.5, 9, 5, 7, 7.5, 5]
def key(p): return (int(round(p[0])), int(round(p[1])))
# join ways that simply continue (same class, name, direction), then round off every bend that is not a junction
def smooth_roads(rows):
    at = collections.defaultdict(list)
    for r, (_, _, _, a) in enumerate(rows): at[key(a[0])].append((r, 0)); at[key(a[-1])].append((r, 1))
    nodes = collections.Counter()
    for _, _, _, a in rows:
        ks = [key(p) for p in a]
        for u, v in zip(ks[:-1], ks[1:]):
            if u != v: nodes[u] += 1; nodes[v] += 1
    used = [False] * len(rows); out = []
    def extend(chain, head):
        while True:
            k = key(chain[-1])
            if nodes[k] != 2: return chain
            for r, end in at[k]:
                c_, nm, ow, a = rows[r]
                if used[r] or (c_, nm) != head[:2]: continue
                if ow != 0 and ow != (head[2] if end == 0 else -head[2]): continue
                if ow == 0 and head[2] != 0: continue
                used[r] = True; chain = np.vstack([chain, (a if end == 0 else a[::-1])[1:]]); break
            else: return chain
    for r, (c_, nm, ow, a) in enumerate(rows):
        if used[r]: continue
        used[r] = True; head = (c_, nm, ow)
        chain = extend(np.array(a), head)
        chain = extend(chain[::-1], (c_, nm, -ow))[::-1]
        pts = [chain[0]]
        for i in range(1, len(chain) - 1):
            u, v, w = chain[i - 1], chain[i], chain[i + 1]
            d1, d2 = v - u, w - v; l1, l2 = math.hypot(*d1), math.hypot(*d2)
            ang = math.acos(max(-1, min(1, float(d1 @ d2) / max(l1 * l2, 1e-9))))
            t = min(22.0, .47 * l1, .47 * l2)
            if nodes[key(v)] != 2 or ang < .06 or ang > 2.4 or t < 1.5: pts.append(v); continue
            p0, p2 = v - d1 / l1 * t, v + d2 / l2 * t
            n = max(2, min(int(math.ceil(ang / .09)), int(t * 2 / 2.2)))
            for k in range(n + 1):
                x = k / n; pts.append((1 - x) ** 2 * p0 + 2 * x * (1 - x) * v + x * x * p2)
        pts.append(chain[-1])
        out.append((c_, nm, ow, np.array(pts)))
    return out
n0 = len(roads); roads = smooth_roads(roads); print('roads', n0, '->', len(roads), 'after joining and smoothing', flush=True)
deg = collections.Counter()
for _, _, _, a in roads:
    ks = [key(p) for p in a]
    for u, v in zip(ks[:-1], ks[1:]):
        if u != v: deg[u] += 1; deg[v] += 1
arms = collections.defaultdict(list); ends = {}
for c_, nm_, ow, a in roads:
    lanes_ = nm_[1]
    for i in range(len(a)):
        k = key(a[i])
        if deg[k] < 3 and deg[k] != 1: continue
        for j, out_ in ((i + 1, 1), (i - 1, -1)):
            if 0 <= j < len(a):
                d = a[j] - a[i]
                if math.hypot(*d) > .5:
                    arrive = ow == 0 or ow == -out_          # can traffic drive INTO the node along this arm
                    arms[k].append((int(round(math.degrees(math.atan2(d[1], d[0])))) % 360, c_, int(arrive) + (2 if ow else 0) + 4 * lanes_))
                    if deg[k] == 1: ends[k] = (c_, a[i], d)
print('junction nodes', sum(1 for v in arms.values() if len(v) > 2), flush=True)
# crossings with no shared node = one road passes over the other
geo = [shapely.LineString(a) for _, _, _, a in roads]; rtree = shapely.STRtree(geo)
qa, qb = rtree.query(np.array(geo, object), predicate='crosses')
crossings = []
for i, j in zip(qa.tolist(), qb.tolist()):
    if j <= i: continue
    ci, cj = roads[i][0], roads[j][0]
    real = roads[i][1][3] or roads[j][1][3]; li, lj = roads[i][1][2], roads[j][1][2]
    if real and li == lj: continue                     # mapped data: same level means no bridge there
    if not real and min(ci, cj) > 5: continue                       # two small streets crossing without a node is usually a data artefact
    pt = shapely.intersection(geo[i], geo[j])
    for q in getattr(pt, 'geoms', [pt]):
        if q.geom_type != 'Point': continue
        P_ = np.array([q.x, q.y])
        if min(np.hypot(*(roads[i][3] - P_).T).min(), np.hypot(*(roads[j][3] - P_).T).min()) < 2.5: continue
        def seg(r):
            a = roads[r][3]; u = a[:-1]; v = a[1:] - u; l2 = (v * v).sum(1); t = np.clip(((P_ - u) * v).sum(1) / np.maximum(l2, 1e-9), 0, 1); k = int(np.argmin(np.hypot(*(u + v * t[:, None] - P_).T))); return v[k] / max(math.sqrt(l2[k]), 1e-9)
        if abs(float(np.dot(seg(i), seg(j)))) > .94: continue
        # which is on top: the other road goes over a freeway, a ramp goes over a mainline, otherwise the busier road
        m_i, m_j = ci in (0, 2), cj in (0, 2)
        if real: top = i if li > lj else j
        elif m_i != m_j: top = j if m_i else i
        elif (ci % 2 == 1 and ci < 10) != (cj % 2 == 1 and cj < 10): top = i if ci % 2 == 1 else j
        else: top = i if (ci, roads[i][1][0]) <= (cj, roads[j][1][0]) else j      # by name on ties, so both carriageways agree
        crossings.append((top, j if top == i else i, P_))
print('grade separations', len(crossings), flush=True)
def densify(a, step=20):
    out = [a[0]]
    for p, q in zip(a[:-1], a[1:]):
        n = max(1, int(math.ceil(math.hypot(*(q - p)) / step)))
        out += [p + (q - p) * k / n for k in range(1, n + 1)]
    return np.array(out)
if crossings:
    zone = shapely.STRtree(shapely.points([c[2] for c in crossings]))
    nearby = set(zone.query(np.array(geo, object), predicate='dwithin', distance=170)[0].tolist())
    dense = {}
    for r in nearby:
        a = densify(roads[r][3])
        # put an exact vertex at every crossing on the upper road
        dense[r] = a
    for top, under, P_ in crossings:
        a = dense[top]; u = a[:-1]; v = a[1:] - u; l2 = (v * v).sum(1); t = np.clip(((P_ - u) * v).sum(1) / np.maximum(l2, 1e-9), 0, 1); k = int(np.argmin(np.hypot(*(u + v * t[:, None] - P_).T)))
        dense[top] = np.insert(a, k + 1, P_, axis=0)
    adj = collections.defaultdict(set); klass = collections.defaultdict(set)
    for r, a in dense.items():
        ks = [key(p) for p in a]
        for u, v in zip(ks[:-1], ks[1:]):
            if u != v:
                l = math.hypot(u[0] - v[0], u[1] - v[1]); adj[u].add((v, l, r)); adj[v].add((u, l, r))
    lift = {}; unders = collections.defaultdict(set)
    for top, under, P_ in crossings: unders[key(P_)].add(under)
    import heapq
    H, FLAT, RAMP, DECK = 6.8, 18.0, 150.0, 1.3
    def raise_at(top, under, P_, H):
        s0 = key(P_); best = {s0: 0.0}; h = [(0.0, s0)]
        while h:
            d, n_ = heapq.heappop(h)
            if d > best[n_]: continue
            x = min(1.0, max(0.0, (d - FLAT) / (RAMP - FLAT))); z = H * (1 - x * x * (3 - 2 * x))
            if z > lift.get(n_, 0): lift[n_] = z
            for m_, l, r in adj[n_]:
                if r in unders[s0]: continue
                nd = d + l
                if nd < RAMP and nd < best.get(m_, 1e9): best[m_] = nd; heapq.heappush(h, (nd, m_))
    def height_on(r, P_):
        a = dense[r]; u = a[:-1]; v = a[1:] - u; l2 = (v * v).sum(1); t = np.clip(((P_ - u) * v).sum(1) / np.maximum(l2, 1e-9), 0, 1); k = int(np.argmin(np.hypot(*(u + v * t[:, None] - P_).T)))
        za, zb = lift.get(key(a[k]), 0.0), lift.get(key(a[k + 1]), 0.0); return za + (zb - za) * t[k]
    for top, under, P_ in crossings: raise_at(top, under, P_, H)
    def press_down():       # keep the road underneath on the ground, unless it is itself a bridge right there
        tops = collections.defaultdict(list)
        for t_, u_, P_ in crossings: tops[t_].append(P_)
        for t_, u_, P_ in crossings:
            if any(math.hypot(*(q - P_)) < 60 for q in tops[u_]): continue
            for p in dense[u_]:
                d = math.hypot(*(p - P_))
                if d < RAMP and key(p) in lift:
                    x = min(1.0, max(0.0, (d - 30) / (RAMP - 30))); lift[key(p)] = min(lift[key(p)], H * x * x * (3 - 2 * x))
    for again in range(4):
        press_down()
        for t_, u_, P_ in crossings:           # anything still tight: lift the upper road again, over whatever is below
            below = height_on(u_, P_)
            if height_on(t_, P_) - below < H - .6: raise_at(t_, u_, P_, min(20.0, below + H))
if crossings:
    gaps = np.array([height_on(t_, P_) - height_on(u_, P_) for t_, u_, P_ in crossings]) - DECK
    print('clearance under decks: >=5 m', int((gaps >= 5).sum()), ' 3.5-5 m', int(((gaps >= 3.5) & (gaps < 5)).sum()), ' under 3.5 m', int((gaps < 3.5).sum()), flush=True)
for idx, (c_, nm, ow, a) in enumerate(roads):
    z = None
    if crossings and idx in dense:
        a = dense[idx]; under_here = [P_ for t_, u_, P_ in crossings if u_ == idx] if False else None
        z = np.array([lift.get(key(p), 0.0) for p in a])
    lines(a, 'r', [c_ + (16 if ow == 1 else 32 if ow == -1 else 0) + 64 * nm[1]], nm[0], z)      # +16 one-way along the points, +32 against
print('roads written', flush=True)
for k, v in arms.items():
    if len(v) < 3 or any(c_ == 0 for _, c_, _ in v): continue
    major = sum(1 for _, c_, _ in v if c_ in (2, 4, 6, 8))
    signal = int(len(v) >= 4 and major >= 4 and any(c_ <= 6 for _, c_, _ in v) or major >= 3 and sum(1 for _, c_, _ in v if c_ <= 6) >= 3)
    if covered is not None and covered.contains(shapely.Point(k)):
        signal = int(len(signal_tree.query(shapely.Point(k), predicate='dwithin', distance=32)) > 0)      # mapped lights only
    _, c = cell(*k)
    cx, cz = int(k[0] // T), int(k[1] // T)
    add(c, 'J', [int((k[0] - cx * T) * 10), int((k[1] - cz * T) * 10), int(round((lift.get(k, 0) if crossings else 0) * 10)), signal, [x for arm in v for x in arm]])
# dead-end streets get a turning bowl
cand = [(k, v) for k, v in ends.items() if v[0] in (11, 12)]
if cand:
    ep = shapely.points([v[1] for _, v in cand]); hit = rtree.query(ep, predicate='dwithin', distance=14)
    count = collections.Counter(hit[0].tolist())
    for n_, (k, (c_, p, d)) in enumerate(cand):
        if count[n_] > 1: continue
        if covered is not None and edge.contains(shapely.Point(p)): continue
        _, c = cell(*p); cx, cz = int(p[0] // T), int(p[1] // T)
        add(c, 'C', [int((p[0] - cx * T) * 10), int((p[1] - cz * T) * 10), int(round(math.degrees(math.atan2(d[1], d[0])))) % 360])
del arms, deg, geo, rtree, adj
for a in aisles: lines(a, 'Q', [])
for (x, z), kind in zip(street[0], street[1]):
    k, c = cell(x, z); add(c, 'P', [int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), kind])
for a, kind in street[2]: lines(a, 'F', [kind])
for a in parking:
    m = a.mean(0); k, c = cell(*m)
    if 60 < shapely.Polygon(a).area < 150000: add(c, 'K', rel(k, np.array(shapely.Polygon(a).simplify(.4).exterior.coords)))
for name_ in ('roads', 'dense', 'lift', 'ends', 'qa', 'qb', 'crossings', 'zone', 'klass', 'unders', 'nearby', 'osm_roads', 'kept', 'parking', 'aisles', 'signals', 'signal_tree', 'edge', 'covered', 'inside', 'geo_', 'cand', 'hit', 'count', 'ep'): globals().pop(name_, None)
import gc; gc.collect()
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
# ---- real heights, colours and roof shapes: Overture, then City of Melbourne survey (takes priority) ----
look = {}
if len(sys.argv) > 5:
    import pyarrow as pa, pyarrow.parquet as pq
    from scipy.spatial import cKDTree
    cxy = np.column_stack([shapely.get_x(cent), shapely.get_y(cent)]); ct = cKDTree(cxy)
    COLOURS = {'white': 0xe8e6e0, 'black': 0x303032, 'grey': 0x8c8e90, 'gray': 0x8c8e90, 'red': 0x9c4a3c, 'brown': 0x7c5a44, 'beige': 0xd2c4a4, 'yellow': 0xd8c46c, 'blue': 0x4c6c9c, 'green': 0x5c7c5c, 'orange': 0xc47c44, 'cream': 0xe4dcc0, 'silver': 0xb8bcc0, 'tan': 0xc4a47c, 'maroon': 0x6c3034, 'pink': 0xd4a4a4}
    def colour(v):
        if not v: return -1
        v = v.strip().lower()
        if v.startswith('#') and len(v) == 7:
            try: return int(v[1:], 16)
            except ValueError: return -1
        return COLOURS.get(v, -1)
    SHAPES = {'flat': 1, 'gabled': 2, 'hipped': 3, 'pyramidal': 3, 'half_hipped': 3, 'skillion': 1}
    hgt = np.array([b[1] for b in blds], float); got = 0
    def match(lon, lat):
        d, i = ct.query(proj(np.column_stack([lon, lat])), distance_upper_bound=5)
        ok = np.flatnonzero(np.isfinite(d)); return ok, i[ok]
    pf = pq.ParquetFile(f'{sys.argv[5]}/overture_building.parquet')
    for t in pf.iter_batches(200000, columns=['height', 'num_floors', 'facade_color', 'roof_color', 'roof_shape', 'bbox']):
        bb = t.column('bbox')
        lon = (bb.field('xmin').to_numpy(zero_copy_only=False) + bb.field('xmax').to_numpy(zero_copy_only=False)) / 2
        lat = (bb.field('ymin').to_numpy(zero_copy_only=False) + bb.field('ymax').to_numpy(zero_copy_only=False)) / 2
        rows, mine = match(lon, lat)
        cols = [t.column(n).take(rows).to_pylist() for n in ('height', 'num_floors', 'facade_color', 'roof_color', 'roof_shape')]
        for bi, h, fl, fc, rc, rs in zip(mine.tolist(), *cols):
            if h and 2 < h < 340: hgt[bi] = h; got += 1
            elif fl and 0 < fl < 100: hgt[bi] = fl * 3.2 + .5; got += 1
            row = (colour(fc), colour(rc), SHAPES.get(rs, 0))
            if row != (-1, -1, 0): look[bi] = row
    for f in json.load(gzip.open(f'{sys.argv[5]}/com_buildings.geojson.gz'))['features']:
        p = f['properties']; h = p.get('structure_extrusion'); g = p.get('geo_point_2d')
        if not g or not h or not 2.5 < h < 340: continue
        rows, mine = match([g['lon']], [g['lat']])
        if len(mine): hgt[int(mine[0])] = max(h, hgt[int(mine[0])] if p.get('footprint_type') != 'Structure' else h); got += 1
    for bi, b in enumerate(blds): b[1] = float(hgt[bi])
    print('real heights', got, 'looks', len(look), flush=True)
    del ct, cxy, hgt, pf, t, bb, cols, rows, mine, lon, lat; gc.collect(); pa.default_memory_pool().release_unused()
for bi, (b, g) in enumerate(zip(blds, bg)):
    c0 = g.centroid; k, c = cell(c0.x, c0.y)
    add(c, 'b', [rel(k, b[0][:-1]), int(round(b[1] * 10)), KINDS.index(b[5]), use[bi], *look.get(bi, ())])
print('buildings done', flush=True)
import ctypes
def trim(): gc.collect(); ctypes.CDLL('libc.so.6').malloc_trim(0)

lp = shapely.points([[l[0], l[1]] for l in lots])
near = np.zeros(len(lots), bool); near[tree.query(lp, predicate='dwithin', distance=9)[0]] = True
sp = shapely.STRtree(shapely.points([[s[0], s[1]] for s in shops]))
q = sp.query(lp, predicate='dwithin', distance=10)[0]; isshop = np.zeros(len(lots), bool); isshop[q] = True
del blds, bg, tree, sp, cent, look; trim()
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

del lots, shops, lp, seen; import gc; gc.collect()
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
    c['T'] = q.ravel().astype(np.int32)        # kept as an array until written: tens of millions of numbers
print('trees kept', len(tr), flush=True)
del tr, ck, cut; gc.collect()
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
del tj, sm, rows, ids; gc.collect()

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
ncells = len(cells)
for k in sorted(cells, key=lambda k: (k[0] // 20, k[1] // 20, k)):
    c = cells.pop(k); del c['_s']
    blob = gzip.compress(json.dumps(c, separators=(',', ':'), ensure_ascii=False, default=np.ndarray.tolist).encode(), 9)
    if size + len(blob) > 18 * 2**20: write()
    index += [k[0], k[1], bundle, size, len(blob)]; chunks.append(blob); size += len(blob)
write()
meta = {'tile': T, 'grid': [x0, z0, x1, z1], 'land': [M, mw, mh], 'elev': [E, ew, eh, 0.25], 'origin': [OE, ON], 'bundles': bundle, 'index': index}
open(f'{OUT}/index.bin', 'wb').write(gzip.compress(json.dumps(meta, separators=(',', ':')).encode(), 9))
print('cells', ncells, 'bundles', bundle)
