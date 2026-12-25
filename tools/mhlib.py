"""MakeHuman data access + texture baking helpers used by the character and arm builders."""
import json, os, numpy as np, bpy
from PIL import Image
from scipy import ndimage as nd

KEEP = ['root', 'spine04', 'spine02', 'neck01', 'head', 'jaw', 'clavicle.L', 'clavicle.R', 'upperarm01.L', 'upperarm01.R',
        'lowerarm01.L', 'lowerarm01.R', 'wrist.L', 'wrist.R', 'upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R']

def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
def rot(axis, a):
    x, y, z = unit(np.asarray(axis, float)); c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c+x*x*C, x*y*C-z*s, x*z*C+y*s], [y*x*C+z*s, c+y*y*C, y*z*C-x*s], [z*x*C-y*s, z*y*C+x*s, c+z*z*C]])

def hash3(i): 
    h = (i[..., 0] * 374761393 + i[..., 1] * 668265263 + i[..., 2] * 2147483647) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffff) / 65535.
def noise3(P):
    P = np.asarray(P, np.float64) + 512; i = np.floor(P).astype(np.int64); f = P - i; f = f * f * (3 - 2 * f); r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1-f[..., 0]) * (f[..., 1] if dy else 1-f[..., 1]) * (f[..., 2] if dz else 1-f[..., 2])
                r = r + w * hash3(i + [dx, dy, dz])
    return r
def fbm(P, o=4):
    a, r, t = .5, 0, 0
    P = np.asarray(P, np.float64)
    for _ in range(o): r = r + a * noise3(P); t += a; a *= .5; P = P * 2.03 + 17.3
    return r / t
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

class MH:
    def __init__(s, data, rigs):
        s.D = data; z = np.load(f'{data}/3dobjs/base.npz')
        s.coord0 = z['coord'].astype(np.float64); s.fv = z['fvert'].astype(int); s.uv = z['texco']; s.fuv = z['fuvs'].astype(int)
        s.group = z['group']; s.T = np.load(f'{data}/targets.npz', allow_pickle=True)
        s.rig = json.load(open(f'{rigs}/default.mhskel')); w = json.load(open(f'{rigs}/default_weights.mhw'))['weights']
        s.bones = list(s.rig['bones']); s.bi = {b: i for i, b in enumerate(s.bones)}
        s.W = np.zeros((len(s.coord0), len(s.bones)))
        for b, l in w.items():
            if b in s.bi:
                for v, x in l: s.W[v, s.bi[b]] = x
        s.W /= np.maximum(s.W.sum(1, keepdims=True), 1e-6)
        s.parent = [s.bi.get(s.rig['bones'][b]['parent'], -1) for b in s.bones]
        s.order = sorted(range(len(s.bones)), key=s.depth)
        R = np.zeros((len(s.bones), len(KEEP)))
        for i, b in enumerate(s.bones):
            j = i
            while s.bones[j] not in KEEP: j = s.parent[j]
            R[i, KEEP.index(s.bones[j])] = 1
        s.reduce = R
    def depth(s, i): 
        d = 0
        while s.parent[i] >= 0: i = s.parent[i]; d += 1
        return d
    def morph(s, targets):
        c = s.coord0.copy()
        for t, w in targets.items(): c[s.T[f'targets/{t}.index']] += s.T[f'targets/{t}.vector'] * 1e-3 * w
        return c
    def joint(s, c, name): return c[s.rig['joints'][name]].mean(0)
    def heads(s, c): return np.array([s.joint(c, s.rig['bones'][b]['head']) for b in s.bones])
    def tails(s, c): return np.array([s.joint(c, s.rig['bones'][b]['tail']) for b in s.bones])
    def skin_mats(s, c, rots):
        """rots: {bone: 3x3 world-axis rotation about the bone head}; returns per-bone (R, t) for LBS."""
        H = s.heads(c); R = [None] * len(s.bones); t = [None] * len(s.bones)
        for i in s.order:
            p = s.parent[i]; Rp, tp = (R[p], t[p]) if p >= 0 else (np.eye(3), np.zeros(3))
            L = rots.get(s.bones[i])
            if L is None: R[i], t[i] = Rp, tp
            else: R[i] = Rp @ L; t[i] = tp + Rp @ (H[i] - L @ H[i])
        return np.array(R), np.array(t)
    def lbs(s, c, W, rots):
        R, t = s.skin_mats(c, rots); M = np.einsum('vb,bij->vij', W, R); T = W @ t
        return np.einsum('vij,vj->vi', M, c) + T if len(c) == len(W) else None
    def hand_axes(s, c, S):
        H = s.heads(c); T = s.tails(c); b = s.bi
        idx, pky = H[b[f'finger2-1.{S}']], H[b[f'finger5-1.{S}']]; wr = H[b[f'wrist.{S}']]
        fwd = unit((idx + pky) / 2 - wr); up = unit(idx - pky); up = unit(up - fwd * (up @ fwd)); return fwd, up, H, T
    def curl(s, c, S, ang, thumb=(0, 0, 0), spread=0):
        """finger curl rotations; ang = {finger 2..5: (mcp, pip, dip)} in radians, positive closes the fist."""
        fwd, up, H, T = s.hand_axes(c, S); sg = 1 if S == 'L' else -1; r = {}
        axis = up * -sg      # rotating fwd about this axis moves it towards the palm
        for f, a in ang.items():
            for k in range(3): r[f'finger{f}-{k+1}.{S}'] = rot(axis, a[k])
        ta = unit(fwd * .35 + up * -sg * .0 + np.cross(up, fwd) * .25 * sg + up * .2)
        for k in range(3): r[f'finger1-{k+1}.{S}'] = rot(ta, thumb[k] * sg)
        return r

class Part:
    """verts (N,3), faces (M,4) quads, uv + fuv, weights (N,B), source image arrays"""
    def __init__(s, v, f, uv, fuv, W, tex, nrm=None, kind='cloth'): s.v, s.f, s.uv, s.fuv, s.W, s.tex, s.nrm, s.kind = v, f, uv, fuv, W, tex, nrm, kind
    def keep(s, mask): s.f = s.f[mask]; s.fuv = s.fuv[mask]; return s

def ranges(tok):
    out, i = [], 0
    while i < len(tok):
        if i + 2 < len(tok) and tok[i+1] == '-': out += range(int(tok[i]), int(tok[i+2]) + 1); i += 3
        else: out.append(int(tok[i])); i += 1
    return out
def img(p, mode='RGB', size=None):
    im = Image.open(p).convert(mode)
    if size: im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255
def load_clo(mh, c, folder, name, kind, tex=None, tex_nrm=None):
    base = f'{mh.D}/{folder}/{name}'; stem = name.split('/')[-1]
    if not os.path.exists(f'{base}.mhclo'): base = f'{mh.D}/{folder}/{name}/{stem}'
    sc, V, dele, mode = {}, [], [], None
    for l in open(base + '.mhclo'):
        t = l.split()
        if not t or t[0][0] == '#': continue
        if t[0] in ('x_scale', 'y_scale', 'z_scale'): sc[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
        elif t[0] == 'verts': mode = 'v'
        elif t[0] == 'delete_verts': mode = 'd'
        elif t[0][0].isalpha(): continue
        elif mode == 'v': V.append([float(x) for x in t] if len(t) > 3 else [float(t[0])] * 3 + [1, 0, 0, 0, 0, 0])
        elif mode == 'd': dele += ranges(t)
    V = np.array(V); ix = V[:, :3].astype(int); w = V[:, 3:6]
    S = np.array([abs(c[sc[a][0]][i] - c[sc[a][1]][i]) / sc[a][2] if a in sc else 1 for i, a in enumerate('xyz')])
    v = np.einsum('ni,nij->nj', w, c[ix]) + V[:, 6:9] * S
    W = np.maximum(np.einsum('ni,nib->nb', w, mh.W[ix]), 0); W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
    z = np.load(base + '.npz'); d = os.path.dirname(base)
    tex = tex or f'{d}/{stem}_diffuse.png'; nr = tex_nrm or f'{d}/{stem}_normal.png'
    p = Part(v, z['fvert'].astype(int), z['texco'], z['fuvs'].astype(int), W, img(tex, 'RGBA'), img(nr) if os.path.exists(nr) else None, kind)
    return p, dele
def body_part(mh, c, hidden, tex):
    m = mh.group == list_body(mh); vis = np.ones(len(c), bool); vis[list(hidden)] = False
    m &= vis[mh.fv].any(1)
    return Part(c, mh.fv[m], mh.uv, mh.fuv[m], mh.W, img(tex, 'RGBA'), None, 'skin')
def list_body(mh):
    z = np.load(f'{mh.D}/3dobjs/base.npz'); s = z['fgstr'].tobytes().decode(); i = list(z['fgidx']) + [len(s)]
    return [s[a:b] for a, b in zip(i, i[1:])].index('body')

# ---------- Blender: uv packing + decimation ----------
def to_mesh(v, f, fuvc, name='m'):
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], [list(dict.fromkeys(q)) for q in f.tolist()])
    ul = me.uv_layers.new(name='uv'); u = []
    for q, uvq in zip(f.tolist(), fuvc):
        seen = set()
        for k, i in enumerate(q):
            if i not in seen: seen.add(i); u.extend(uvq[k])
    ul.data.foreach_set('uv', np.array(u, np.float32)); return me
def pack_uv(parts, weights):
    """density-normalise each (part, region) then pack everything into one 0..1 square. Returns per-part per-corner uvs."""
    V, F, U, n = [], [], [], 0
    for p, wfn in zip(parts, weights):
        uvc = p.uv[p.fuv].astype(np.float64); P = p.v[p.f]
        a3 = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1); e = uvc[:, 1:3] - uvc[:, :1]
        a2 = np.abs(e[:, 0, 0] * e[:, 1, 1] - e[:, 0, 1] * e[:, 1, 0]); w = wfn(P.mean(1))
        for val in np.unique(w):
            m = w == val; uvc[m] *= np.sqrt(a3[m].sum() / max(a2[m].sum(), 1e-9)) * val; uvc[m] += val * 100   # offset separates regions into islands
        V.append(p.v); F.append(p.f + n); U.append(uvc); n += len(p.v)
    me = to_mesh(np.vstack(V), np.vstack(F), np.vstack(U)); ob = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=False, scale=True, margin=.004, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    out = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', out); out = out.reshape(-1, 2)
    st = np.array([p.loop_start for p in me.polygons]); ct = np.array([p.loop_total for p in me.polygons])
    li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li); res, k = [], 0
    allf = np.vstack(F)
    corner = np.zeros((len(allf), 4, 2), np.float32)
    for i in range(len(allf)):
        m = {li[j]: out[j] for j in range(st[i], st[i] + ct[i])}
        for c4 in range(4): corner[i, c4] = m[allf[i, c4]]
    for p in parts: res.append(corner[k:k+len(p.f)]); k += len(p.f)
    bpy.data.objects.remove(ob); return res
def decimate(p, uvc, W, target):
    """returns dict(pos,nrm,uv,W,idx) of a triangulated, decimated, indexed mesh"""
    used = np.unique(p.f); mp = np.full(len(p.v), -1); mp[used] = np.arange(len(used))
    me = to_mesh(p.v[used], mp[p.f], uvc); ob = bpy.data.objects.new('d', me); bpy.context.scene.collection.objects.link(ob)
    w = W[used]
    for b in range(w.shape[1]):
        g = ob.vertex_groups.new(name=str(b))
        for i in np.nonzero(w[:, b] > .01)[0]: g.add([int(i)], float(w[i, b]), 'REPLACE')
    tris = sum(len(q.vertices) - 2 for q in me.polygons)
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    if tris > target: m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = target / tris; m.use_collapse_triangulate = True
    ob.modifiers.new('t', 'TRIANGULATE')
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); m2 = ev.to_mesh()
    n = len(m2.vertices); co = np.zeros(n * 3); m2.vertices.foreach_get('co', co); no = np.zeros(n * 3); m2.vertices.foreach_get('normal', no)
    li = np.zeros(len(m2.loops), int); m2.loops.foreach_get('vertex_index', li); u = np.zeros(len(m2.loops) * 2); m2.uv_layers[0].data.foreach_get('uv', u); u = u.reshape(-1, 2)
    W2 = np.zeros((n, w.shape[1]))
    for v in m2.vertices:
        for g in v.groups: W2[v.index, g.group] = g.weight
    key, inv = np.unique(np.column_stack([li, np.round(u * 4096)]).astype(np.int64), axis=0, return_inverse=True); inv = inv.ravel()
    first = np.zeros(len(key), int); first[inv[::-1]] = np.arange(len(li))[::-1]
    r = dict(pos=co.reshape(-1, 3)[li[first]], nrm=no.reshape(-1, 3)[li[first]], uv=u[first], W=W2[li[first]], idx=inv.reshape(-1, 3))
    ev.to_mesh_clear(); bpy.data.objects.remove(ob); return r

def bake(parts, uvcs, S):
    """rasterise packed uvs: returns rgba, position, part id, source normal, mask"""
    A = np.zeros((S, S, 4), np.float32); P = np.zeros((S, S, 3), np.float32); I = np.full((S, S), -1, np.int8); N = np.full((S, S, 3), [.5, .5, 1], np.float32)
    for k, (p, uvc) in enumerate(zip(parts, uvcs)):
        ou = p.uv[p.fuv]; H, Wd = p.tex.shape[:2]
        for tri in ((0, 1, 2), (0, 2, 3)):
            Q = uvc[:, tri] * S; Q[..., 1] = S - Q[..., 1]; O = ou[:, tri]; X = p.v[p.f][:, tri]
            lo = np.floor(Q.min(1) - 1).astype(int).clip(0, S - 1); hi = np.ceil(Q.max(1) + 1).astype(int).clip(0, S)
            d = (Q[:, 1, 1] - Q[:, 2, 1]) * (Q[:, 0, 0] - Q[:, 2, 0]) + (Q[:, 2, 0] - Q[:, 1, 0]) * (Q[:, 0, 1] - Q[:, 2, 1])
            for i in np.nonzero(np.abs(d) > 1e-6)[0]:
                x0, y0 = lo[i]; x1, y1 = hi[i]
                yy, xx = np.mgrid[y0:y1, x0:x1] + .5; q = Q[i]
                a = ((q[1, 1] - q[2, 1]) * (xx - q[2, 0]) + (q[2, 0] - q[1, 0]) * (yy - q[2, 1])) / d[i]
                b = ((q[2, 1] - q[0, 1]) * (xx - q[2, 0]) + (q[0, 0] - q[2, 0]) * (yy - q[2, 1])) / d[i]; c = 1 - a - b
                m = (a >= -.02) & (b >= -.02) & (c >= -.02)
                if not m.any(): continue
                bc = np.stack([a[m], b[m], c[m]], 1); uv = bc @ O[i]; ys, xs = np.nonzero(m); ys += y0; xs += x0
                tx = (uv[:, 0] * Wd).astype(int) % Wd; ty = ((1 - uv[:, 1]) * H).astype(int) % H
                A[ys, xs] = p.tex[ty, tx]; P[ys, xs] = bc @ X[i]; I[ys, xs] = k
                if p.nrm is not None:
                    h, w = p.nrm.shape[:2]; N[ys, xs] = p.nrm[(ty * h // H), (tx * w // Wd)]
    return A, P, I, N
def down(a): return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
def bleed(a, mask):
    i = nd.distance_transform_edt(~mask, return_distances=False, return_indices=True); return a[i[0], i[1]]
def height_normal(h, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    return np.stack([-gx, gy], -1)
