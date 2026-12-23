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
PAVE = [f for f in sys.argv[1:] if f.endswith('.png')]
SIG = [f for f in sys.argv[1:] if f.endswith('.geojson')]          # roads/traffic_signals.geojson
for f in sorted([f for f in sys.argv[1:] if f not in SIG and f not in PAVE], key=os.path.basename):
    j = json.load(open(f))
    for k, v in j.get('nodes', {}).items(): N[int(k)] = (v['x'], v['y'], v['z'])
    pairs.append(np.array([(e['from'], e['to']) for e in j.get('edges', [])], np.int64).reshape(-1, 2)); del j
E = np.concatenate(pairs); idx = np.full(max(max(N), int(E.max())) + 1, -1, np.int64); idx[np.fromiter(N.keys(), np.int64)] = np.arange(len(N))
P3 = np.array(list(N.values())); P = P3[:, :2]; E = idx[E]; E = E[(E >= 0).all(1)]
px = np.stack([(P[:, 0] + 13000) / S, (11000 - P[:, 1]) / S], 1)          # north-up: game z = -y
seg = np.stack([px[E[:, 0]], px[E[:, 1]]], 1); seg = seg[np.linalg.norm(seg[:, 0] - seg[:, 1], axis=1) < 20]
im = np.zeros((W, W), np.uint8); cv2.polylines(im, list(np.rint(seg).astype(np.int32)), False, 1, 1)
im = cv2.morphologyEx(im, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
# sidewalks and plazas (tools: extract_pavement.py -> pavement_mask.png, same 2 m grid); pass the .png on the command line
pave = None
if PAVE:
    from PIL import Image; Image.MAX_IMAGE_PIXELS = None
    pave = (np.array(Image.open(PAVE[0])) > 0).astype(np.uint8)
# SYSTEMATIC CLEAN-UP of the paving before tracing:
#  1. pinholes under 1500 m2 (parking aisles, slivers between lanes) are filled, so they do not become little road loops
hl, _ = ndimage.label(im == 0, np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]]))
area = np.bincount(hl.ravel()); small = area < 1500 / (S * S); small[0] = False; im[small[hl]] = 1
#  2. paving wider than 42 m in every direction is a parking lot / apron / yard, not a road
lot = cv2.morphologyEx(im, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
del hl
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
for spur in (20, 45, 60):          # dead-end stubs are artefacts of the mesh outline (and driveways)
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
from scipy.spatial import cKDTree
ztree = cKDTree(px); ZZ = P3[:, 2]
def zs(rc, r=4.0):          # road heights found around a skeleton pixel (padded row, col)
    return ZZ[ztree.query_ball_point((rc[1] - 1, rc[0] - 1), r / S)]
def same_level(a, b):
    u, v = zs(a), zs(b)
    return not len(u) or not len(v) or np.abs(u[:, None] - v[None, :]).min() < 3.0
#  3. aisles inside a lot go, unless the network needs them to stay connected
def inlot(e): return np.mean([lot[min(W - 1, max(0, r - 1)), min(W - 1, max(0, c - 1))] for r, c in e[2]]) > 0.6
def onpave(e): return pave is not None and np.mean([pave[min(W - 1, max(0, r - 1)), min(W - 1, max(0, c - 1))] for r, c in e[2]]) > 0.65          # a walkway traced as a road
def still_joined(adj, a, b, skip):
    seen, todo = {a}, [a]
    while todo and len(seen) < 400:
        u = todo.pop()
        for v, i in adj[u]:
            if i == skip or i in gone: continue
            if v == b: return True
            if v not in seen: seen.add(v); todo.append(v)
    return False
adj = collections.defaultdict(list); gone = set()
for i, e in enumerate(edges): adj[e[0]].append((e[1], i)); adj[e[1]].append((e[0], i))
d = degrees()
for i in sorted(range(len(edges)), key=lambda i: -edges[i][3]):
    a, b, path, L = edges[i]
    if L < 300 and (inlot(edges[i]) or onpave(edges[i])) and (a == b or d[a] == 1 or d[b] == 1 or still_joined(adj, a, b, i)): gone.add(i)
print('lot aisles removed', len(gone)); edges = merge([e for i, e in enumerate(edges) if i not in gone])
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
                if not same_level(p0, XY[r]): continue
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
# OVERPASSES: tracing is flat, so a road over a road came out as a junction. Where a junction has two road heights more than 3.5 m apart, pair up the arms that run straight through
# at the same height and let the pairs cross without a junction; the game raises the recorded upper one (ramps, deck, collisions).
ztree2 = ztree; over = []
def arm_path(e, end): return e[2] if end == 0 else e[2][::-1]
def arm_at(path, dist):
    acc = 0.0
    for u, v in zip(path, path[1:]):
        acc += S * math.hypot(u[0] - v[0], u[1] - v[1])
        if acc >= dist: return v
    return path[-1]
at = collections.defaultdict(list)
for i, e in enumerate(edges): at[e[0]].append((i, 0)); at[e[1]].append((i, 1))
def spread(n):
    h = np.sort(zs((pos[n][0], pos[n][1]), 10.0)); return len(h) > 1 and np.diff(h).max() > 3.5
stacked = [n for n in at if len(at[n]) >= 3 and spread(n)]
sset = set(stacked); up = {}
def uroot(a):
    while up.setdefault(a, a) != a: up[a] = up[up[a]]; a = up[a]
    return a
for e in edges:
    if (e[0] in sset and e[1] in sset and e[3] < 60) or ((e[0] in sset or e[1] in sset) and e[3] < 22): up[uroot(e[0])] = uroot(e[1])
clusters = collections.defaultdict(list)
roots = {uroot(q) for q in stacked}
for n in list(at):
    if uroot(n) in roots: clusters[uroot(n)].append(n)
drop, joins, done = set(), [], set()
why = collections.Counter()
for members in clusters.values():
    mem = set(members); inner = {i for n in mem for i, _ in at[n] if edges[i][0] in mem and edges[i][1] in mem and edges[i][3] < 60}
    arms = [(i, end) for n in mem for i, end in at[n] if i not in inner]
    if len(arms) < 4 or len(arms) > 10 or any(i in done for i, _ in arms) or len({i for i, _ in arms}) != len(arms): why['arms%d'%min(len(arms),11)] += 1; continue
    centre = np.mean([pos[n] for n in mem], 0); info = []
    for i, end in arms:
        path = arm_path(edges[i], end); q = np.array(arm_at(path, 28.0), float); v = q - centre; h = zs(q, 6.0)
        if not len(h) or not np.linalg.norm(v): break
        info.append((v / np.linalg.norm(v), float(np.median(h))))
    if len(info) != len(arms): why['noz'] += 1; continue
    cand = sorted((info[a][0] @ info[b][0] + 0.05 * abs(info[a][1] - info[b][1]), a, b) for a in range(len(arms)) for b in range(a + 1, len(arms))
                  if info[a][0] @ info[b][0] < -0.55 and abs(info[a][1] - info[b][1]) < 3.5)
    used_a, pairs = set(), []
    for _, a, b in cand:
        if a not in used_a and b not in used_a: pairs.append((a, b)); used_a |= {a, b}
    if len(pairs) < 2: why['pairs'] += 1; continue
    level = [(info[a][1] + info[b][1]) / 2 for a, b in pairs]
    if max(level) - min(level) < 3.5: why['level'] += 1; continue
    hi, lo = int(np.argmax(level)), int(np.argmin(level))
    done |= {i for i, _ in arms}; drop |= inner
    rest = [k for k in range(len(arms)) if k not in used_a]
    ends = {}
    for pi, (a, b) in enumerate(pairs):
        ha = [arm_at(arm_path(edges[arms[k][0]], arms[k][1]), 14.0) for k in (a, b)]
        ends[pi] = ha
    cuts = {}
    for k, (i, end) in enumerate(arms):          # trim each arm back 14 m from the old junction
        path = arm_path(edges[i], end); cut = arm_at(path, 14.0); cuts[k] = path[path.index(cut):]
    for pi, (a, b) in enumerate(pairs):
        mine = [r for r in rest if min(range(len(pairs)), key=lambda q: abs(level[q] - info[r][1])) == pi]
        if mine:          # side arms stay joined to the road on their own level
            m = (cuts[a][0][0] + cuts[b][0][0]) // 2, (cuts[a][0][1] + cuts[b][0][1]) // 2
            joins.append((arms, pi, [a, b] + mine, m, cuts))
        else: joins.append((arms, pi, [a, b], None, cuts))
    a, b = pairs[hi]; d = np.array(cuts[b][0], float) - np.array(cuts[a][0], float); d /= np.linalg.norm(d) or 1
    over.append((int(round((centre[1] - 1) * S - 13000 + S / 2)), int(round((centre[0] - 1) * S - 11000 + S / 2)), round(float(d[1]), 3), round(float(d[0]), 3), round(level[hi] - level[lo], 1)))
# apply: an arm may belong to two clusters' edges (one per end), so each was accepted only once above
new_edges = []; repl = {}
for arms, pi, ks, m, cuts in joins:
    if m is None:
        a, b = ks; (i, ei), (j, ej) = arms[a], arms[b]
        na, nb_ = edges[i][1 - ei], edges[j][1 - ej]
        new_edges.append([na, nb_, cuts[a][::-1] + cuts[b], 0]); repl[i] = repl[j] = True
    else:
        nid += 1; pos[nid] = np.array(m, float)
        for k in ks:
            i, end = arms[k]; new_edges.append([nid, edges[i][1 - end], [m] + cuts[k], 0]); repl[i] = True
edges = [e for i, e in enumerate(edges) if i not in repl and i not in drop] + new_edges
for e in edges: e[3] = length(e[2])
print('overpasses', len(over), 'stacked', len(clusters), dict(why))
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
    m = float(np.median(wid)); wid = np.full(len(wid), 6.0 if m < 7.5 else 9.0 if m < 11.5 else 13.0 if m < 16 else 18.0 if m < 22 else 24.0)          # one steady width per road (junction mouths and ragged paving made it lumpy)
    off = len(rp) // 2
    for (x, y), w in zip(keep, wid):
        rp += [int(round((x * S - 13000 + S / 2) * 2)), int(round((y * S - 11000 + S / 2) * 2))]; rw.append(int(round(w * 4)))
    med = float(np.median(wid)); walk = 0
    if pave is not None:          # a sidewalk on a side where the reference has paving beside the road
        hit = [0, 0]; tot = 0
        for (x0, y0), (x1, y1) in zip(keep, keep[1:]):
            dx, dy = x1 - x0, y1 - y0; l = math.hypot(dx, dy)
            if not l: continue
            for t in np.arange(0.5, l, 3.0):
                mx, my = x0 + dx * t / l, y0 + dy * t / l; tot += 1
                for side, sg in ((0, 1), (1, -1)):
                    nx_, ny_ = -dy / l * sg, dx / l * sg
                    for off_ in (1.0, 3.0, 5.0):
                        cx_, cy_ = int(mx + nx_ * (med / 2 + off_) / S), int(my + ny_ * (med / 2 + off_) / S)
                        if 0 <= cx_ < W and 0 <= cy_ < W and pave[cy_, cx_]: hit[side] += 1; break
        walk = sum(1 << s for s in (0, 1) if tot and hit[s] / tot > 0.45)
    rm += [off, len(keep), int(round(med * 10)), walk << 2]; km += L / 1000
lm = lot[1::2, 1::2]; lots = []
for r in range(lm.shape[0]):
    d_ = np.flatnonzero(np.diff(np.concatenate([[0], lm[r], [0]]).astype(np.int8)))
    for a_, b_ in zip(d_[::2], d_[1::2]): lots += [r, a_, b_]
print('lot runs', len(lots) // 3)
plaza = []
if pave is not None:
    pm = cv2.morphologyEx(pave, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))[1::2, 1::2]
    for r in range(pm.shape[0]):
        d_ = np.flatnonzero(np.diff(np.concatenate([[0], pm[r], [0]]).astype(np.int8)))
        for a_, b_ in zip(d_[::2], d_[1::2]): plaza += [r, a_, b_]
    print('plaza runs', len(plaza) // 3, 'roads with sidewalks', sum(1 for k in rm[3::4] if k), 'of', len(rm) // 4)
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
    over: %s,
    lots: new Uint16Array(dec('%s').buffer),
    plaza: new Uint16Array(dec('%s').buffer),
    regions: %s };
});
""" % (b64(rp, '<i2'), b64(rm, '<u4'), b64(rw, 'u1'), json.dumps(heads, separators=(',', ':')), json.dumps(over, separators=(',', ':')), b64(lots, '<u2'), b64(plaza, '<u2'), regions))
print(out, os.path.getsize(out), 'bytes;', len(rm) // 4, 'roads,', len(rp) // 2, 'points,', round(km), 'km')
