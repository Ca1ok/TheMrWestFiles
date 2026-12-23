#!/usr/bin/env python3
# Traces road centrelines + widths from the export's road_graph (zips 23 + 24) into os/realworld/westnida-data.js
# usage: python3 import_roads.py <road_graph.part*.json ...>   (all four parts)
# The graph is a navigation MESH (nodes 2-4 m apart, nearly everything tagged service_or_alley), so it is drawn at 2 m/px, skeletonised and traced.
import sys, os, re, json, base64, math, collections
import numpy as np, cv2
from scipy import ndimage
from skimage.morphology import skeletonize
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '../../os/realworld/westnida-data.js')
S, W = 2.0, 10000
N, pairs = {}, []
SIG = [f for f in sys.argv[1:] if f.endswith('.geojson')]          # roads/traffic_signals.geojson
for f in sorted([f for f in sys.argv[1:] if f not in SIG], key=os.path.basename):
    j = json.load(open(f))
    for k, v in j.get('nodes', {}).items(): N[int(k)] = (v['x'], v['y'])
    pairs.append(np.array([(e['from'], e['to']) for e in j.get('edges', [])], np.int64).reshape(-1, 2)); del j
E = np.concatenate(pairs); idx = np.full(max(max(N), int(E.max())) + 1, -1, np.int64); idx[np.fromiter(N.keys(), np.int64)] = np.arange(len(N))
P = np.array(list(N.values())); E = idx[E]; E = E[(E >= 0).all(1)]
px = np.stack([(P[:, 0] + 13000) / S, (11000 - P[:, 1]) / S], 1)          # north-up: game z = -y
seg = np.stack([px[E[:, 0]], px[E[:, 1]]], 1); seg = seg[np.linalg.norm(seg[:, 0] - seg[:, 1], axis=1) < 20]
im = np.zeros((W, W), np.uint8); cv2.polylines(im, list(np.rint(seg).astype(np.int32)), False, 1, 1)
im = cv2.morphologyEx(im, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
edt = cv2.distanceTransform(im, cv2.DIST_L2, 5)
sk = np.pad(skeletonize(im > 0), 1)
nb = ndimage.convolve(sk.astype(np.uint8), np.ones((3, 3), np.uint8), mode='constant') - sk
node_mask = sk & (nb != 2)
lab, nn = ndimage.label(node_mask, np.ones((3, 3)))
centres = np.array(ndimage.center_of_mass(node_mask, lab, range(1, nn + 1))) if nn else np.zeros((0, 2))
pix = set(zip(*[a.tolist() for a in np.nonzero(sk)])); node_of = {p: int(lab[p]) - 1 for p in zip(*[a.tolist() for a in np.nonzero(node_mask)])}
D8 = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]
used = set(); edges = []          # [a, b, [pixels]]
for p, a in node_of.items():
    for dy, dx in D8:
        q = (p[0] + dy, p[1] + dx)
        if q not in pix or q in node_of or q in used: continue
        path, prev, cur = [p], p, q
        while True:
            path.append(cur); used.add(cur)
            nxt = None; end = None
            for ey, ex in D8:
                r = (cur[0] + ey, cur[1] + ex)
                if r == prev or r not in pix: continue
                if r in node_of:
                    if not (node_of[r] == a and len(path) < 4): end = r
                elif r not in used and nxt is None: nxt = r
            if end is not None: path.append(end); edges.append([a, node_of[end], path]); break
            if nxt is None: break
            prev, cur = cur, nxt
length = lambda path: S * sum(math.hypot(u[0] - v[0], u[1] - v[1]) for u, v in zip(path, path[1:]))
for e in edges: e.append(length(e[2]))
def degrees():
    d = collections.Counter()
    for a, b, *_ in edges: d[a] += 1; d[b] += 1
    return d
def merge(edges=None):
    edges = globals()['edges'] if edges is None else edges
    at = collections.defaultdict(list)
    for i, e in enumerate(edges): at[e[0]].append(i); at[e[1]].append(i)
    alive = [True] * len(edges)
    for n, l in at.items():
        l = [i for i in l if alive[i]]
        if len(l) != 2 or l[0] == l[1]: continue
        i, j = l; A, B = edges[i], edges[j]
        if A[1] != n: A[0], A[1], A[2] = A[1], A[0], A[2][::-1]
        if B[0] != n: B[0], B[1], B[2] = B[1], B[0], B[2][::-1]
        A[1] = B[1]; A[2] = A[2] + B[2]; A[3] += B[3]; alive[j] = False
        at[B[1]] = [i if k == j else k for k in at[B[1]]]
    return [e for i, e in enumerate(edges) if alive[i]]
for spur in (20, 45):          # dead-end stubs are artefacts of the mesh outline (and driveways)
    d = degrees(); edges = [e for e in edges if not (e[3] < spur and (d[e[0]] == 1) != (d[e[1]] == 1))]
    edges = merge()
# short connectors are CONTRACTED (their two junctions become one), never just dropped: dropping them left gaps
pos = {i: centres[i] for i in range(nn)}
while True:
    up = {}
    def root(a):
        while up.setdefault(a, a) != a: up[a] = up[up[a]]; a = up[a]
        return a
    short = [e for e in edges if e[3] < 12 and e[0] != e[1]]
    if not short: break
    for e in short: up[root(e[0])] = root(e[1])
    grp = collections.defaultdict(list)
    for a in list(up): grp[root(a)].append(pos[a])
    for r, l in grp.items(): pos[r] = np.mean(l, 0)
    for e in edges: e[0], e[1] = root(e[0]) if e[0] in up else e[0], root(e[1]) if e[1] in up else e[1]
    edges = merge([e for e in edges if not (e[0] == e[1] and e[3] < 60)])
edges = [e for e in edges if not (e[0] == e[1] and e[3] < 60)]
par = {}
def find(a):
    while par.setdefault(a, a) != a: par[a] = par[par[a]]; a = par[a]
    return a
for e in edges: par[find(e[0])] = find(e[1])
comp = collections.Counter()
for e in edges: comp[find(e[0])] += e[3]
# NEAR MISSES: a dead end that stops just short of a road is carried on into it (split there, shared junction); separate groups may reach 40 m
from scipy.spatial import cKDTree
nid = max(pos) + 1
for reach, other_only in ((16.0, False), (40.0, True)):
    par = {}
    for e in edges: par[find(e[0])] = find(e[1])
    refs = [(i, k) for i, e in enumerate(edges) for k in range(len(e[2]))]
    XY = np.array([edges[i][2][k] for i, k in refs], float); tree = cKDTree(XY); d = degrees(); cuts = collections.defaultdict(list); links = []
    for i, e in enumerate(edges):
        for end in (0, 1):
            n = e[end]; path = e[2]
            if d[n] != 1 or len(path) < 2: continue
            p0 = np.array(path[0] if end == 0 else path[-1], float); q = np.array(path[min(8, len(path) - 1)] if end == 0 else path[max(0, len(path) - 9)], float); head = p0 - q; head /= (np.linalg.norm(head) or 1)
            best = None
            for r in tree.query_ball_point(p0, reach / S):
                j, k = refs[r]
                if j == i or (other_only and find(edges[j][0]) == find(n)): continue
                v = XY[r] - p0; dist = np.linalg.norm(v)
                if dist > 4 and v @ head / dist < 0.2: continue
                if best is None or dist < best[0]: best = (dist, j, k)
            if best: links.append((n, p0, best[1], best[2])); par[find(n)] = find(edges[best[1]][0])
    for n, p0, j, k in links:
        a0, b0, path = edges[j][:3]
        if S * k < 12: t, at = a0, 0
        elif S * (len(path) - 1 - k) < 12: t, at = b0, len(path) - 1
        else: cuts[j].append(k); t, at = (j, k), k
        links_to = path[at]
        cuts.setdefault('l', []).append((n, t, tuple(p0.astype(int)), links_to))
    cutid = {}; add = []
    for j, ks in [(j, v) for j, v in cuts.items() if j != 'l']:
        a0, b0, path, L = edges[j]; prev, last = a0, 0
        for k in sorted(set(ks)):
            cutid[(j, k)] = nid; pos[nid] = np.array(path[k], float); add.append([prev, nid, path[last:k + 1], 0]); prev, last = nid, k; nid += 1
        add.append([prev, b0, path[last:], 0])
    for n, t, p0, p1 in cuts.get('l', []):
        t = cutid[t] if isinstance(t, tuple) else t
        if t != n: add.append([n, t, [(int(p0[0]), int(p0[1])), p1], 0])
    cutj = {j for j in cuts if j != 'l'}
    edges = [e for i, e in enumerate(edges) if i not in cutj] + add
    for e in edges: e[3] = length(e[2])
    edges = merge(edges)
    print('linked', len(cuts.get('l', [])), 'dead ends within', reach, 'm')
par = {}
for e in edges: par[find(e[0])] = find(e[1])
comp = collections.Counter()
for e in edges: comp[find(e[0])] += e[3]
edges = [e for e in edges if comp[find(e[0])] > 200]
rp, rm, rw, km = [], [], [], 0
for a, b, path, L in edges:
    path = [path[0]] + [p for i, p in enumerate(path[1:], 1) if p != path[i - 1]]
    pts = np.array([(c - 1, r - 1) for r, c in path], np.float32)          # (x, z) pixels; -1 undoes the padding
    pts[0] = pos[a][::-1] - 1; pts[-1] = pos[b][::-1] - 1
    keep = cv2.approxPolyDP(pts.reshape(-1, 1, 2), 1.0, False).reshape(-1, 2)
    if len(keep) < 2: continue
    wid = np.array([min(40.0, max(4.5, float(edt[min(W - 1, max(0, int(round(y)))), min(W - 1, max(0, int(round(x))))]) * S * 2)) for x, y in keep])
    wid = np.minimum(wid, np.percentile(wid, 60) * 1.25)          # junction mouths are not road width
    off = len(rp) // 2
    for (x, y), w in zip(keep, wid):
        rp += [int(round((x * S - 13000 + S / 2) * 2)), int(round((y * S - 11000 + S / 2) * 2))]; rw.append(int(round(w * 4)))
    med = float(np.median(wid)); rm += [off, len(keep), int(round(med * 10)), 0]; km += L / 1000
old = open(out).read()
heads = sorted({(round(h[0]), round(-h[1])) for f in SIG for q in json.load(open(f))['features'] for h in q['properties']['signal_heads']})
if not SIG: heads = json.loads((re.search(r'signals: (\[.*?\]),\n', old) or [0, '[]'])[1])
regions = re.search(r'regions: (\[.*?\]) \};', old, re.S).group(1)
b64 = lambda a, t: base64.b64encode(np.array(a, t).tobytes()).decode()
open(out, 'w').write("""/* REALWORLD - westnida-data - GENERATED by tools/westnida/import_roads.py. The BETA map's extent, road network (traced from the export's road graph) and region names.
 * Game coordinates: x = X (east), z = -Y, metres, 1:1. Ground and vegetation live in westnida-terrain.js. */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWWestnida = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const dec = s => { if(typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')).slice(); const t = atob(s), u = new Uint8Array(t.length); for(let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  return { on: true, exact: true, M: 1, cell: 40, nx: 500, nz: 500, ox: -13000, oz: -11000, rp: new Int16Array(dec('%s').buffer), rm: new Uint32Array(dec('%s').buffer), rw: dec('%s'), airports: [],
    signals: %s,
    regions: %s };
});
""" % (b64(rp, '<i2'), b64(rm, '<u4'), b64(rw, 'u1'), json.dumps(heads, separators=(',', ':')), regions))
print(out, os.path.getsize(out), 'bytes;', len(rm) // 4, 'roads,', len(rp) // 2, 'points,', round(km), 'km')
