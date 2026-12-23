#!/usr/bin/env python3
"""Shrinks the export's 16 pavement files into one small image.

Setup (once):   pip install pillow
Run:            python extract_pavement.py "C:\\path\\to\\folder"
The folder holds your world_export zips (05 to 20), or the unzipped files; subfolders are searched.
Output:         pavement_mask.zip next to this script. Upload that file.
"""
import io, json, os, re, sys, zipfile
from PIL import Image, ImageDraw

WANT = re.compile(r'pavement\.part(\d+)of(\d+)\.geojson$')
S, W, X0, Y1 = 2.0, 10000, -13000.0, 11000.0          # 2 m per pixel, north up

def find(folder):
    found, total = {}, 16
    for d, _, files in os.walk(folder):
        for f in files:
            p = os.path.join(d, f)
            m = WANT.search(f)
            if m:
                found[int(m.group(1))] = (p, None); total = int(m.group(2))
            elif f.lower().endswith('.zip'):
                try:
                    with zipfile.ZipFile(p) as z:
                        for n in z.namelist():
                            m = WANT.search(n)
                            if m:
                                found[int(m.group(1))] = (p, n); total = int(m.group(2))
                except zipfile.BadZipFile:
                    print('skipped, not a readable zip:', p)
    return found, total

def load(path, member):
    if member is None:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    with zipfile.ZipFile(path) as z, z.open(member) as f:
        return json.load(io.TextIOWrapper(f, encoding='utf-8'))

def main():
    if len(sys.argv) != 2 or not os.path.isdir(sys.argv[1]):
        sys.exit(__doc__)
    found, total = find(sys.argv[1])
    missing = [i for i in range(1, total + 1) if i not in found]
    if not found:
        sys.exit('No pavement files found in that folder.')
    if missing:
        print('WARNING: missing parts', missing, '- carrying on with the rest')
    img = Image.new('1', (W, W), 0)
    draw = ImageDraw.Draw(img)
    count = 0
    for i in sorted(found):
        print('part', i, 'of', total, '...', flush=True)
        for feature in load(*found[i])['features']:
            g = feature['geometry']
            polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']] if g['type'] == 'Polygon' else []
            for poly in polys:
                pts = [((p[0] - X0) / S, (Y1 - p[1]) / S) for p in poly[0]]
                if len(pts) >= 3:
                    draw.polygon(pts, fill=1, outline=1)
                    count += 1
    here = os.path.dirname(os.path.abspath(__file__))
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True)
    out = os.path.join(here, 'pavement_mask.zip')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('pavement_mask.png', buf.getvalue())
        z.writestr('info.json', json.dumps({'metres_per_pixel': S, 'origin_x': X0, 'top_y': Y1, 'polygons': count,
                                            'parts': sorted(found), 'missing': missing}))
    print('done:', out, '(%.1f MB, %d polygons)' % (os.path.getsize(out) / 1e6, count))

if __name__ == '__main__':
    main()
