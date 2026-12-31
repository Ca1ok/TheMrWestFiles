"""Overpass JSON downloads -> real road detail for build_runtime.py.
Folder holds *.json(.gz) files plus coverage.json {file name: [south, west, north, east] of its query}.
Inside those boxes OSM replaces the data pack's roads. Data (c) OpenStreetMap contributors, ODbL."""
import json, gzip, os, glob, re, sys, pickle
import numpy as np, shapely

ROADS = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street']

def num(v):
    m = re.match(r'\s*(-?\d+)', str(v)); return int(m.group(1)) if m else 0

def extract(path):
    """one download -> the parts we use, cached beside it (the raw JSON is far too big to hold 30 of at once)"""
    cache = path + '.v2.pkl'
    if os.path.exists(cache) and os.path.getmtime(cache) > os.path.getmtime(path): return pickle.load(open(cache, 'rb'))
    data = json.load((gzip.open if path.endswith('.gz') else open)(path, 'rt', encoding='utf-8'))
    if data.get('remark'): raise SystemExit(f"{path}: download incomplete: {data['remark']}")
    out = {'roads': [], 'signals': [], 'parking': [], 'aisles': [], 'poles': [], 'lines': []}
    KIND = {'fence': 0, 'wall': 1, 'retaining_wall': 1, 'hedge': 2, 'guard_rail': 3}
    ll = lambda g: np.array([(p['lon'], p['lat']) for p in g if p])
    for el in data['elements']:
        t = el.get('tags') or {}; i = (el['type'], el['id'])
        if not t: continue
        if el['type'] == 'node':
            if t.get('highway') == 'traffic_signals': out['signals'].append((i, (el['lon'], el['lat'])))
            elif t.get('highway') == 'street_lamp': out['poles'].append((i, (el['lon'], el['lat'], 0)))
            elif t.get('power') == 'pole': out['poles'].append((i, (el['lon'], el['lat'], 1)))
            continue
        if t.get('amenity') == 'parking':
            if t.get('parking') in ('underground', 'multi-storey', 'rooftop', 'street_side', 'lane', 'on_kerb', 'half_on_kerb'): continue
            rings = [el.get('geometry') or []] if el['type'] == 'way' else [m.get('geometry') or [] for m in el.get('members', []) if m.get('role') == 'outer']
            for n, r in enumerate(rings):
                if len(r) > 3 and r[0] == r[-1]: out['parking'].append(((i, n), ll(r)))
            continue
        g = el.get('geometry')
        if el['type'] == 'way' and g and len(g) > 1:
            if t.get('barrier') in KIND: out['lines'].append((i, ll(g), KIND[t['barrier']]))
            elif t.get('power') in ('line', 'minor_line'): out['lines'].append((i, ll(g), 4))
        if el['type'] != 'way' or 'highway' not in t or not g or len(g) < 2: continue
        if t.get('tunnel') not in (None, 'no', 'culvert', 'building_passage'): continue        # underground: nothing on the surface
        if t.get('service') == 'parking_aisle': out['aisles'].append((i, ll(g))); continue
        h = t['highway']
        if h not in ROADS: continue
        ow = str(t.get('oneway', '')).lower()
        ow = -1 if ow == '-1' else 1 if ow in ('yes', 'true', '1') or (ow != 'no' and (t.get('junction') == 'roundabout' or h == 'motorway')) else 0
        level = num(t.get('layer', 0)) or (1 if t.get('bridge') not in (None, 'no') else 0)
        out['roads'].append((i, ll(g), ROADS.index(h), sys.intern(t.get('name') or t.get('ref') or ''), min(8, num(t.get('lanes', 0))), level, ow))
    pickle.dump(out, open(cache, 'wb'), 4)
    return out

def load(folder, proj, outline=None):
    cov = json.load(open(f'{folder}/coverage.json'))
    files = [f for f in sorted(glob.glob(f'{folder}/*.json*')) if not f.endswith('.pkl') and os.path.basename(f) != 'coverage.json']
    boxes, roads, signals, parking, aisles, seen = [], [], [], [], [], set()
    poles, fences = [], []
    for f in files:
        name = os.path.basename(f)
        if name not in cov: raise SystemExit(f'{name}: add its bbox to coverage.json')
        s, w, n, e = cov[name]
        ring = [(w + (e - w) * i / 20, s) for i in range(20)] + [(e, s + (n - s) * i / 20) for i in range(20)] + [(e - (e - w) * i / 20, n) for i in range(20)] + [(w, n - (n - s) * i / 20) for i in range(20)]
        boxes.append(shapely.Polygon(proj(ring)))
        d = extract(f)
        def fresh(key):
            for row in d[key]:
                if row[0] not in seen: seen.add(row[0]); yield row
        roads += [(c, (nm, lanes, level, 1), ow, proj(g)) for _, g, c, nm, lanes, level, ow in fresh('roads')]
        signals += [p for _, p in fresh('signals')]
        parking += [proj(g) for _, g in fresh('parking')]
        aisles += [proj(g) for _, g in fresh('aisles')]
        poles += [p for _, p in fresh('poles')]
        fences += [(proj(g), k) for _, g, k in fresh('lines')]
        print('read', name, len(roads), flush=True)
    area = shapely.union_all(boxes).buffer(2).buffer(-2)
    if outline is not None: area = area.intersection(outline)
    return area, roads, proj(np.array(signals)) if signals else np.zeros((0, 2)), parking, aisles, (proj(np.array(poles)[:, :2]), [int(p[2]) for p in poles], fences)
