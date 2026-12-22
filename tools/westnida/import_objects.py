#!/usr/bin/env python3
# Bakes street furniture from the export's placements (raw/placements_all.part*.jsonl) into os/realworld/westnida-objects.js
# usage: python3 import_objects.py <part.jsonl | street_furniture.geojson> [more...]   Parts may be imported one at a time: existing records are kept.
import sys, os, re, json, base64, math
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '../../os/realworld/westnida-objects.js')
REC = np.dtype([('k', 'u1'), ('x', '<i2'), ('z', '<i2'), ('y', '<i2'), ('a', 'u1')])
# game prop kind (chunkgen KIND) by model name
PATS = [(1, r'^prop_am_streetlight_'), (2, r'^prop_am_bench(_\d|_garden|_wood)'), (9, r'firehydrant'), (10, r'^prop_am_(bin(_\d+|_paper|_[0-9]+[a-z])|dumpster)'),
        (11, r'^prop_am_mailbox'), (12, r'^prop_am_sign_(reg_|busstop|yield|board_yield)')]
PATS = [(k, re.compile(p)) for k, p in PATS]
seen = {}
if os.path.exists(out):
    old = re.search(r"DATA = '([^']*)'", open(out).read())
    for r in np.frombuffer(base64.b64decode(old.group(1)), REC): seen[(int(r['k']), int(r['x']), int(r['z']))] = r.item()
for f in sys.argv[1:]:
    if f.endswith('.geojson'): rows = ({'model': q['properties']['model'], 'yaw_deg': q['properties'].get('yaw_deg', 0), 'x': q['geometry']['coordinates'][0], 'y': q['geometry']['coordinates'][1], 'z': q['geometry']['coordinates'][2]} for q in json.load(open(f))['features'])          # furniture/street_furniture.geojson
    else: rows = map(json.loads, open(f))
    for r in rows:
        m = r['model']
        k = next((k for k, p in PATS if p.search(m)), None)
        if k is None or (abs(r['x']) < 60 and abs(r['y']) < 60): continue
        x, z = int(round(r['x'] * 2)), int(round(-r['y'] * 2))
        # export yaw is counter-clockwise with y north; game z = -y, so the angle changes sign
        seen[(k, x, z)] = (k, x, z, int(round(r['z'] * 10)), int(round((-r['yaw_deg'] % 360) / 360 * 256)) % 256)
a = np.array(sorted(seen.values()), dtype=REC)
tpl = open(os.path.join(here, 'objects_runtime.js')).read()
open(out, 'w').write(tpl.replace('__DATA__', base64.b64encode(a.tobytes()).decode()))
print(out, os.path.getsize(out), 'bytes;', len(a), 'objects', {int(k): int((a['k'] == k).sum()) for k in np.unique(a['k'])})
