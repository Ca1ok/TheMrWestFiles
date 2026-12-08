#!/usr/bin/env python3
"""stage 4 — write os/realworld/westnida-data.js (the BETA map's data) from the work/ files.
   ground grid : cell = 3 x 8.8 m = 26.4 m : E (elevation, 0.1 m units, u16), sd (signed coast distance, 8 m units + 128, u8), lk (lake bits)
   roads       : every road as ONE polyline in world metres (0.5 m units, i16 pairs) + its measured width (0.1 m) and 'highway colour' flag
   regions     : the named places, re-placed by registering the first picture onto the high-res map"""
import numpy as np, json, base64, os, sys, cv2
sys.path.insert(0, os.path.dirname(__file__)); from common import *
T = np.load(os.path.join(WORK, 'terrain.npz')); E8 = T['E'].astype(np.float32); SD8 = T['sd'].astype(np.float32); LK8 = T['lake']; F = 3
h8, w8 = E8.shape; nz, nx = h8 // F, w8 // F
cellm = lambda a: a[:nz * F, :nx * F].reshape(nz, F, nx, F).mean(axis=(1, 3))
E = np.clip(np.round(cellm(E8) * 10), 0, 65535).astype(np.uint16); SD = np.clip(np.round(cellm(SD8) / 8.0) + 128, 0, 255).astype(np.uint8); LK = np.packbits((cellm(LK8.astype(np.float32)) > 0.5).astype(np.uint8).ravel())
def eighth_to_world(xe, ye): return ((REG_X + 8.0 * xe + 4 - OX) * M, (REG_Y + 8.0 * ye + 4 - OY) * M)
ox, oz = eighth_to_world(F / 2.0 - 0.5, F / 2.0 - 0.5); cell = 8 * F * M
# ---- roads
R = json.load(open(os.path.join(WORK, 'roads.json'))); pts = []; meta = []
for r in R:
    P = r['p']; w_m = r['w'] * 2 * M
    if r['c'] > 0.5: w_m = min(44.0, max(16.0, w_m * 1.9))        # the map draws freeways (cream) only ~1.3x as wide as ordinary roads; real freeways are 3+ lanes each way, so they are scaled up (documented in the README)
    if len(P) < 2: continue
    off = len(pts)
    for (x, y) in P: wx, wz = half_to_world(x, y); pts.append((int(round(wx * 2)), int(round(wz * 2))))
    meta.append((off, len(P), int(round(w_m * 10)), 1 if r['c'] > 0.5 else 0))
# runways (stage 7): straight 2-point roads flagged kind 2 (4th field), measured width; airports (stage 6): named + typed (international = the larger, military = the smaller)
airports = []
AJ = os.path.join(WORK, 'airports.json'); RJ = os.path.join(WORK, 'runways.json')
if os.path.exists(RJ):
    for r in json.load(open(RJ)):
        off = len(pts)
        for (x, y) in (r['a'], r['b']): wx, wz = half_to_world(x, y); pts.append((int(round(wx * 2)), int(round(wz * 2))))
        meta.append((off, 2, int(round(r['w_px'] * 2 * M * 0.9 * 10)), 2))
if os.path.exists(AJ):
    for a in json.load(open(AJ))['airports']:
        wx, wz = half_to_world(*a['centre_half']); airports.append({'n': a['name'], 'kind': a['kind'], 'x': round(wx), 'z': round(wz)})
rp = np.array(pts, dtype=np.int16); rm = np.array(meta, dtype=np.uint32)
print('roads', len(meta), 'points', len(pts), 'km', sum(r['L'] for r in R) * 2 * M / 1000)
# ---- regions: old picture (1650-px layout) -> new map via the registration affine (old px -> 1/16-of-half-res px)
A2 = np.load('/tmp/old2new16.npy') if os.path.exists('/tmp/old2new16.npy') else None
S = 1.1636
REG = [('Silverlode County', 820, 455, 'county'), ('Tumbleweed County', 700, 895, 'county'), ('Bronco County', 1155, 815, 'county'), ('Prospect County', 1190, 1300, 'county'), ('Dry Gulch County', 680, 1650, 'county'),
 ('Boomtown', 1130, 1235, 'place'), ('Sundown Beach', 1408, 1105, 'place'), ('Fort Calico', 505, 810, 'place'), ('Saddle Island', 405, 678, 'place'), ('Mesquite Point', 475, 1190, 'place'),
 ('Cactus Flats', 915, 805, 'place'), ('Hangtown', 925, 1550, 'place'), ('Prairie Bend', 745, 1500, 'place'), ('Dusty Gulch', 628, 492, 'place'), ('Gristmill', 1088, 520, 'place'), ('Sheriffs Rest', 1085, 895, 'place'),
 ('Bonanza', 795, 320, 'place'), ('Spur Key', 937, 1883, 'place'), ('Last Chance Keys', 455, 1960, 'place'), ('Sundown Sands', 1220, 730, 'place'), ('Copper Springs', 760, 945, 'place'), ('Mount Cinder National Park', 820, 512, 'place'),
 ('Lake Sagebrush', 1000, 720, 'place'), ('Buckskin Slough', 793, 1075, 'place'), ('Breakwater Quarry', 715, 1318, 'place'), ('Saloon Row', 1025, 1222, 'place'), ('Chuckwagon Quarter', 1090, 1205, 'place'), ('Tequila Flats', 1105, 1345, 'place'),
 ('Peacock Bay', 1100, 1445, 'place'), ('Bluegrass', 925, 1430, 'place')]
RADIUS = {'county': 2600}; regions = []
for n, dx, dy, k in REG:
    xo, yo = dx * S, dy * S; x16, y16 = (A2 @ np.array([xo, yo, 1.0])) if A2 is not None else (xo / 2.4, yo / 2.4)
    full = (REG_X + 16 * x16 + 8, REG_Y + 16 * y16 + 8); wx, wz = (full[0] - OX) * M, (full[1] - OY) * M
    regions.append({'n': n, 'x': round(wx), 'z': round(wz), 'r': 2600 if k == 'county' else 1100, 'k': k})
for a in airports: regions.append({'n': a['n'], 'x': a['x'], 'z': a['z'], 'r': 900 if a['kind'] == 'international' else 600, 'k': 'place'})
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
D = {'M': M, 'cell': cell, 'nx': nx, 'nz': nz, 'ox': ox, 'oz': oz, 'E': b64(E), 'sd': b64(SD), 'lk': b64(LK), 'rp': b64(rp), 'rm': b64(rm), 'regions': regions, 'airports': airports}
out = """/* REALWORLD - westnida-data - GENERATED by tools/westnida (stage4_export.py) from the high-resolution reference map. Do not edit by hand.
 * BETA MAP data: ground grid (elevation / coast distance / lake bits, 26.4 m cells), every road as one polyline with its measured width, and the named regions.
 * Loaded ONLY when an administrator switches the beta map on (Settings -> Administrator). Scale: %s m per source pixel (tools/westnida/common.py). */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWWestnida = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const D = %s;
  const dec = s => { if(typeof Buffer !== 'undefined'){ const b = Buffer.from(s, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.length).slice(); } const b = atob(s), u = new Uint8Array(b.length); for(let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  return { on: true, M: D.M, cell: D.cell, nx: D.nx, nz: D.nz, ox: D.ox, oz: D.oz, E: new Uint16Array(dec(D.E).buffer), sd: dec(D.sd), lk: dec(D.lk), rp: new Int16Array(dec(D.rp).buffer), rm: new Uint32Array(dec(D.rm).buffer), regions: D.regions, airports: D.airports || [] };
});
""" % (M, json.dumps(D, separators=(',', ':')))
dest = os.environ.get('OUT', '/home/claude/site/TheMrWestFiles-main-2/os/realworld/westnida-data.js'); open(dest, 'w').write(out)
print('wrote', dest, len(out) // 1024, 'KB; grid', nx, nz, 'cell', cell, 'origin', ox, oz)
