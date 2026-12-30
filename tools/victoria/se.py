"""Real footprints for Dandenong / Hallam / Narre Warren / Berwick -> <extra>/se.json.gz. Usage: python3 -I se.py <pack> <extra>
<extra>/enr_gm.pmtiles = release "building-enrichment-latest" of github.com/kchaisor/citycut (Overture footprints for Greater Melbourne with planning-zone use)."""
import sys, json, gzip, math, collections
import numpy as np, shapely, mapbox_vector_tile as mvt
from pmtiles.reader import MmapSource, all_tiles
from pyproj import Transformer
P, X = sys.argv[1], sys.argv[2]; OE, ON = json.load(open(f'{P}/data/frame.json'))['origin']
TF = Transformer.from_crs(4326, 7899, always_xy=True)
W, S_, E_, N = 145.170, -38.085, 145.400, -37.960
USES = ['', 'residential', 'commercial', 'retail', 'mixed_use', 'industrial', 'civic', 'recreation', 'outbuilding']
parts = collections.defaultdict(list); use = {}
for (z, x, y), data in all_tiles(MmapSource(open(f'{X}/enr_gm.pmtiles', 'rb'))):
    n = 2 ** z
    lon0, lon1 = x / n * 360 - 180, (x + 1) / n * 360 - 180
    lat = lambda t: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * t / n))))
    if lon1 < W or lon0 > E_ or lat(y) < S_ or lat(y + 1) > N: continue
    if data[:2] == b'\x1f\x8b': data = gzip.decompress(data)
    L = mvt.decode(data, default_options={'y_coord_down': True}).get('building_enrichment')
    if not L: continue
    ext = L['extent']
    for f in L['features']:
        g = f['geometry']
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates'] if g['type'] == 'MultiPolygon' else []):
            a = np.asarray(poly[0], float)
            if len(a) < 4: continue
            a = np.clip(a, 0, ext)
            ll_x = (x + a[:, 0] / ext) / n * 360 - 180
            ll_y = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + a[:, 1] / ext) / n))))
            e, no = TF.transform(ll_x, ll_y)
            p = shapely.Polygon(np.column_stack([e - OE, ON - no]))
            if p.area > 1:
                k = f['properties']['overture_id']; parts[k].append(p); use[k] = f['properties'].get('use')
out = []
for k, ps in parts.items():
    g = ps[0] if len(ps) == 1 else shapely.union_all([p.buffer(.4, join_style='mitre') for p in ps]).buffer(-.4, join_style='mitre')
    for p in getattr(g, 'geoms', [g]):
        p = p.simplify(.4)
        if p.geom_type != 'Polygon' or p.area < 14 or len(p.exterior.coords) < 4: continue
        u = use[k] if use[k] in USES else ''; a = p.area
        if a < 55: kind, h = 'shed', 2.7
        elif u == 'industrial': kind, h = 'warehouse_or_large', 7.0
        elif u in ('commercial', 'retail', 'mixed_use'): kind, h = 'commercial', 5.5 if a < 2500 else 9.0
        elif a <= 520: kind, h = 'house', 4.3
        else: kind, h = 'commercial_or_multi_unit', 6.0
        ring = np.round(np.array(p.exterior.coords), 1).tolist()
        out.append([ring, h, 0, 0, 'assumed', kind, None, None, USES.index(u)])
json.dump(out, gzip.open(f'{X}/se.json.gz', 'wt'), separators=(',', ':'))
print('south-east footprints', len(out))
