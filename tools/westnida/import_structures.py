#!/usr/bin/env python3
# Bakes the export's structures (zip 24: fences, walls, grandstands) into os/realworld/westnida-struct.js
# usage: python3 import_structures.py <folder holding structures/> [out.js]
import sys, os, re, json, base64, math
import numpy as np
src = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '../../os/realworld/westnida-struct.js')
load = lambda n: json.load(open(os.path.join(src, 'structures', n + '.geojson')))['features']
junk = lambda x, y: abs(x) < 60 and abs(y) < 60          # interior props parked at the origin
lines = []                                               # (style, height, [(x, z)...])   style 0 metal, 1 wood, 2 low barrier, 3 wall, 
def add(style, h, pts):
    if len(pts) > 1: lines.append((style, h, pts))
for name in ('fences', 'walls'):
    for f in load(name):
        p = f['properties']; m = p.get('model_sample', '')
        style = 3 if name == 'walls' else 2 if re.search('rope|barrier', m) else 1 if re.search('wood|fence_rail', m) else 0
        h = min(2.6, max(0.8, p.get('height_m') or 1.2)); h = 1.0 if style == 2 else h
        run = []
        for x, y, *_ in f['geometry']['coordinates']:
            if junk(x, y): continue
            q = (x, -y)
            if run and math.dist(run[-1], q) > 7: add(style, h, run); run = []     # a jump is a gap, not a fence
            if not run or math.dist(run[-1], q) > 0.6: run.append(q)
        add(style, h, run)
# rail.geojson is NOT used: its points are unordered and carry no heading, so no clean track can be rebuilt (try again with the placements file)
stands = []
for f in load('stadiums'):
    if not re.search('grandstand_[a-z]_|bleachers', f['properties']['model']): continue
    r = f['geometry']['coordinates'][0]; xs = [p[0] for p in r]; zs = [-p[1] for p in r]
    w, d = max(xs) - min(xs), max(zs) - min(zs)
    if w > 2 and d > 2 and not junk(xs[0], zs[0]): stands.append([round((max(xs) + min(xs)) / 2, 1), round((max(zs) + min(zs)) / 2, 1), round(w, 1), round(d, 1)])
b = bytearray()
for style, h, q in lines:
    b += bytes((style, int(round(h * 10)))) + len(q).to_bytes(2, 'little') + np.rint(np.array(q) * 2).astype('<i2').tobytes()
tpl = open(os.path.join(here, 'struct_runtime.js')).read()
open(out, 'w').write(tpl.replace('__LINES__', base64.b64encode(bytes(b)).decode()).replace('__STANDS__', json.dumps(stands, separators=(',', ':'))))
print(out, os.path.getsize(out), 'bytes;', len(lines), 'lines,', sum(len(q) - 1 for _, _, q in lines), 'segments, stands', len(stands))
