"""World props -> props.bin. Two texture arrays are used: 0 = tiling surfaces (tiles.bin layers), 1 = per-model prop layers (512 px).
Mesh blob: f32 pos*3, i8 nrm*4, f32 uv*2, u8 tint rgba, u8 (layer, ao, 0, 0), u16 index."""
import sys, os, glob, math, random, json, struct, numpy as np, bpy
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(__file__)); from hslib import *; from pak import write_pak
from scipy import ndimage as nd
SRC, TILES, OUT = [os.path.abspath(a) for a in sys.argv[1:4]]; ONLY = sys.argv[4:] 
raw = open(TILES, 'rb').read(); hl = struct.unpack('<I', raw[4:8])[0]; TM = json.loads(raw[8:8 + hl])['layers']; TI = {l['name']: i for i, l in enumerate(TM)}
def tile_img(k): h = json.loads(raw[8:8 + hl])['files'][f'a{TI[k]}']; return np.asarray(Image.open(io.BytesIO(raw[8 + hl + h[0]:8 + hl + h[0] + h[1]])).convert('RGB').resize((512, 512)), np.float32) / 255
rng = np.random.default_rng(5); files, props, layers = {}, {}, []
GOLD = (150, 105, 35)
mats = {}
def M(layer, tint=(255, 255, 255), k=1.0):
    """placeholder material carrying tile layer + tint + uv scale"""
    key = f'{layer}|{tint}|{k}'
    if key not in mats: m = bpy.data.materials.new(key[:60]); mats[key] = (m, TI[layer], tint, k); m['k'] = key
    return mats[key][0]
def begin(): 
    bpy.ops.wm.read_factory_settings(use_empty=True); mats.clear()
def collect(obs, ground=True, extra=(), ao_d=.7, thr=40):
    """evaluate bpy objects -> pieces with box-mapped uv, + ray-cast vertex AO over everything (including extra prop pieces)"""
    P = []
    for o in obs:
        smooth(o, thr) if o.type == 'MESH' and o.get('sm', 1) else None
        g = grid(o); names = [m['k'] for m in o.data.materials]
        for mi, nm in enumerate(names):
            k = g['mat'] == mi
            if not k.any(): continue
            _, lay, tint, ks = mats[nm]; co, no = g['co'][k], g['no'][k]; f = np.cross(co[1::3] - co[::3], co[2::3] - co[::3]); ax = np.repeat(np.abs(f).argmax(1), 3); s = 1 / (TM[lay]['scale'] * ks)
            uv = np.where((ax == 0)[:, None], co[:, [2, 1]], np.where((ax == 1)[:, None], co[:, [0, 2]], co[:, [0, 1]])) * s
            P.append(dict(arr=0, co=co, no=no, uv=uv, lay=lay, tint=tint))
    P += list(extra); V = np.vstack([p['co'] for p in P]); n = len(V) // 3
    vs = V.tolist(); fs = [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(n)]
    if ground: lo, hi = V.min(0) - 2, V.max(0) + 2; y = V[:, 1].min() - .002; b = len(vs); vs += [[lo[0], y, lo[2]], [hi[0], y, lo[2]], [hi[0], y, hi[2]], [lo[0], y, hi[2]]]; fs += [(b, b + 1, b + 2), (b, b + 2, b + 3)]
    T = BVHTree.FromPolygons(vs, fs); N = np.vstack([p['no'] for p in P]); key, first, inv = np.unique(np.round(np.hstack([V * 400, N * 4])).astype(int), axis=0, return_index=True, return_inverse=True)
    D = rng.normal(size=(28, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True); ao = np.zeros(len(first))
    for j, i in enumerate(first):
        nn = N[i]; o_ = V[i] + nn * .006; h = 0
        for d in D:
            d = d + nn * 1.02; r = T.ray_cast(o_.tolist(), d.tolist(), ao_d)
            if r[0] is not None: h += 1 - r[3] / ao_d * .6
        ao[j] = 1 - h / len(D)
    ao = (ao ** 1.0).clip(.12, 1)[inv.ravel()]; o = 0
    for p in P: p['ao'] = ao[o:o + len(p['co'])]; o += len(p['co'])
    return P
def blob(P):
    co, no, uv, x = np.vstack([p['co'] for p in P]), np.vstack([p['no'] for p in P]), np.vstack([p['uv'] for p in P]), np.vstack([np.column_stack([np.tile(p['tint'], (len(p['co']), 1)), np.full(len(p['co']), p['lay']), np.round(p.get('ao', np.ones(len(p['co']))) * 255 / 8) * 8]) for p in P])
    m = index(co, no, uv, x); e = m['x'].clip(0, 255); n = len(e); nr = np.zeros((n, 4), 'i1'); nr[:, :3] = np.round(m['nrm'] * 127)
    c = np.full((n, 4), 255, 'u1'); c[:, :3] = e[:, :3]; l = np.zeros((n, 4), 'u1'); l[:, :2] = e[:, 3:5]
    assert n < 65536; return m['pos'].astype('<f4').tobytes() + nr.tobytes() + m['uv'].astype('<f4').tobytes() + c.tobytes() + l.tobytes() + m['idx'].astype('<u2').tobytes(), [n, int(m['idx'].size)]
def thin_out(P, ratio, tmin=60):
    """LOD: collapse-decimate each piece, keeping uv/ao through nearest lookup"""
    out = []
    for p in P:
        n = len(p['co']) // 3
        if n < tmin: out.append(p); continue
        w, inv = np.unique(np.round(p['co'], 4), axis=0, return_inverse=True); me = bpy.data.meshes.new('t'); f = inv.ravel().reshape(-1, 3); ok = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2]); f = f[ok]; me.from_pydata(w.tolist(), [], f.tolist()); u = me.uv_layers.new(name='u'); u.data.foreach_set('uv', p['uv'].reshape(-1, 3, 2)[ok].astype(np.float32).ravel()) if len(me.loops) == 3 * len(f) else None
        o = link(bpy.data.objects.new('t', me)); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = max(ratio, 24 / n); smooth(o, 50); g = grid(o)
        if not len(g['co']): out.append(p); continue
        from scipy.spatial import cKDTree
        i = cKDTree(p['co']).query(g['co'])[1]; out.append({**p, 'co': g['co'], 'no': g['no'], 'uv': g['uv'], 'ao': p['ao'][i]}); bpy.data.objects.remove(o)
    return out
def emit(name, P, lod=.3, col=None, **kw):
    """col: list of colliders (x,y,z,hx,hy,hz) ; default = bounding box"""
    V = np.vstack([p['co'] for p in P]); lo, hi = V.min(0), V.max(0); e = dict(min=lo.round(3).tolist(), max=hi.round(3).tolist(), l=[], **kw)
    if col is None: col = [[*((lo + hi) / 2).round(3).tolist(), *((hi - lo) / 2).round(3).tolist()]]
    e['col'] = col; t = []
    for L, Q in enumerate([P] + ([thin_out(P, lod)] if lod else [])):
        r = {}
        for a in (0, 1):
            q = [p for p in Q if p['arr'] == a]
            if q: b, s = blob(q); files[f'{name}.{L}.{a}'] = b; r['tp'[a]] = s
        e['l'].append(r); t.append(sum(v[1] // 3 for v in r.values()))
    props[name] = e; print(name, t, (hi - lo).round(2), flush=True)

# ------------------------------------------------------------------ textured (scanned) models
def add_layer(a, n, rough, metal=0., ao=None):
    if ao is not None: a = a * (.35 + .65 * ao[..., None])
    i = len(layers); files[f'a{i}'] = webp(a, 84); files[f'n{i}'] = jpeg(np.dstack([n[..., 0], n[..., 1], rough]), 82); layers.append(round(float(metal), 2)); return i
Y = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
def ph(name, tris, fn=None, only=None, tint=(255, 255, 255), scale=1, base=None):
    """import a Poly Haven gltf as prop pieces in game space (y up)"""
    bpy.ops.wm.read_factory_settings(use_empty=True); d = f'{SRC}/ph/{name}/1k'; bpy.ops.import_scene.gltf(filepath=f'{d}/{name}_1k.gltf'); bpy.context.view_layer.update(); obs = [o for o in bpy.data.objects if o.type == 'MESH' and (only is None or only(o.name))]
    tot = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs); lay = {}; P = []
    for o in obs:
        if tot > tris:
            for p in o.data.polygons: pass
            w = o.modifiers.new('w', 'WELD'); w.merge_threshold = .0002; m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / tot
        g = grid(o); ms = [m for m in o.data.materials]
        for mi, m in enumerate(ms):
            k = g['mat'] == mi
            if not k.any(): continue
            im = {}
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image: 
                    f = n.image.filepath_from_user() or n.image.name; b = os.path.basename(f).lower(); im['d' if 'diff' in b or 'col' in b else 'n' if 'nor' in b else 'r'] = f
            key = im.get('d', m.name)
            if key not in lay:
                if (name, key) in LAY: lay[key] = LAY[name, key]
                else:
                    rd = lambda f: np.asarray(Image.open(f).convert('RGB').resize((512, 512), Image.LANCZOS), np.float32) / 255
                    if 'd' not in im: print('  !! no diffuse', name, m.name); lay[key] = None
                    else:
                        a = rd(im['d']); nn = rd(im['n']) if 'n' in im else np.full((512, 512, 3), [.5, .5, 1]); r = rd(im['r']) if 'r' in im else np.full((512, 512, 3), .8); arm = '_arm' in os.path.basename(im.get('r', '')).lower()
                        lay[key] = add_layer(a, nn, r[..., 1], min(.75, float(r[..., 2].mean())) if arm or True and r[..., 2].std() > .02 and abs(r[..., 2] - r[..., 1]).mean() > .02 else 0, r[..., 0] if arm else None)
                    LAY[name, key] = lay[key]
            if lay[key] is None: continue
            uv = g['uv'][k].copy(); uv[:, 1] = 1 - uv[:, 1]; P.append(dict(arr=1, co=g['co'][k] @ Y.T * scale, no=g['no'][k] @ Y.T, uv=uv, lay=lay[key], tint=tint, ob=o.name))
    V = np.vstack([p['co'] for p in P]); c = (V.min(0) + V.max(0)) / 2; c[1] = V[:, 1].min() if base is None else base
    for p in P: p['co'] = p['co'] - c; p['ao'] = np.ones(len(p['co']))
    return fn(P) if fn else P
LAY = {}
def place(P, at=(0, 0, 0), ry=0, s=1, rx=0, rz=0):
    R = np.array(Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'ZXY').to_matrix()); return [{**p, 'co': (p['co'] * s) @ R.T + np.array(at), 'no': p['no'] @ R.T} for p in P]
def aoed(P, **k): return collect([], extra=P, **k)

want = lambda n: not ONLY or n in ONLY
SC = {}
def scan(name, src, tris, lod=.3, **k):
    kw = {a: k.pop(a) for a in ('col', 'cat') if a in k}; P = ph(src, tris, **k); SC[name] = P
    if want(name): emit(name, aoed(P), lod, **kw)
scan('sofa', 'Sofa_01', 1500); scan('cabinet', 'painted_wooden_cabinet', 900); scan('desk', 'metal_office_desk', 1400); scan('table', 'WoodenTable_01', 700); scan('chair', 'WoodenChair_01', 700); scan('bed', 'vintage_day_bed', 2200); scan('tv', 'Television_01', 900)
scan('stove', 'electric_stove', 1300); scan('toolchest', 'metal_tool_chest', 1500); scan('shelf1', 'steel_frame_shelves_01', 1300); scan('shelf3', 'steel_frame_shelves_03', 1300); scan('rack', 'worn_metal_rack', 1100); scan('drawers', 'drawer_cabinet', 700); scan('wheelchair', 'wheelchair_01', 2200); scan('register', 'CashRegister_01', 1100)
scan('microwave', 'vintage_microwave', 500, lod=0); scan('boombox', 'boombox', 900, lod=0); scan('radio', 'vintage_radio_transceiver', 1300, lod=0); scan('plchair', 'plastic_monobloc_chair_01', 800); scan('medbox', 'medical_box', 700, lod=0); scan('tape', 'medical_tape', 500, lod=0); scan('toolbox', 'metal_toolbox', 900, lod=0); scan('circuit', 'circuit_board', 900, lod=0)
scan('barrelstove', 'barrel_stove', 1500); scan('vice', 'bench_vice_01', 900, lod=0); scan('compressor', 'old_military_compressor', 3200); scan('cart', 'industrial_storage_cart', 1400); scan('handtruck', 'hand_truck', 1100); scan('tyre', 'old_tyre', 500); scan('picnic', 'wooden_picnic_table', 900); scan('firepit', 'stone_fire_pit', 1500); scan('gasmask', 'old_gas_mask', 1100, lod=0); scan('binos', 'binoculars', 900, lod=0)
scan('coveredcar', 'covered_car', 3000, lod=.25); scan('trunk', 'dead_tree_trunk', 2200); scan('stump', 'tree_stump_01', 900); scan('boulder', 'boulder_01', 1300, lod=.25)
R = ph('rock_moss_set_01', 7000); nm = sorted({p['ob'] for p in R}); print('rocks', nm)
for j, n in enumerate(nm[:5]):
    q = [p for p in R if p['ob'] == n]; V = np.vstack([p['co'] for p in q]); c = (V.min(0) + V.max(0)) / 2; c[1] = V[:, 1].min() + .06 * np.ptp(V[:, 1]); emit(f'rock{j}', aoed([{**p, 'co': p['co'] - c} for p in q]), .25)
# ------------------------------------------------------------------ vehicles
CARS = f'{SRC}/oga/psx-style-cars/psx_style_cars_by_ggbot_august2023'; rust, dirt = tile_img('rust'), tile_img('mud')
def fb(seed, f): r = np.random.default_rng(seed); return sum(nd.zoom(r.random((f * 2 ** i, f * 2 ** i)), 512 / (f * 2 ** i), order=1, mode='wrap', grid_mode=True)[:512, :512] * .5 ** (i + 1) for i in range(5))
def car(name, path, tex, L, amt, seed, up='z', **kw):
    if not want(name): return
    bpy.ops.wm.open_mainfile(filepath=f'{CARS}/{path}'); obs = [o for o in bpy.data.objects if o.type == 'MESH' and 'hadow' not in o.name]
    t = Image.open(f'{CARS}/{os.path.dirname(path)}/{tex}').convert('RGB') if os.path.exists(f'{CARS}/{os.path.dirname(path)}/{tex}') else None
    if t is None: t = Image.open([f for f in glob.glob(f'{CARS}/{os.path.dirname(path)}/*.png')][0]).convert('RGB')
    a = np.asarray(t.resize((512, 512), Image.BICUBIC), np.float32) / 255; a = nd.gaussian_filter(a, (1.6, 1.6, 0)); a = (a + (a - nd.gaussian_filter(a, (3, 3, 0))) * .8).clip(0, 1); lum = a.mean(-1); sat = np.ptp(a, axis=-1); glass = nd.gaussian_filter(((lum < .2) & (sat < .12)).astype(float), 1.5)
    r = np.clip((fb(seed, 5) - .5 + (amt - .5) * .5) * 9, 0, 1) * (1 - glass * .85); d = np.clip(fb(seed + 1, 3) * 1.5 - .45, 0, 1) * .55 + .12; g = a.mean(-1, keepdims=True); a = (a * .6 + g * .4) * .72
    a = a * (1 - r[..., None]) + rust * .8 * r[..., None]; a = a * (1 - d[..., None]) + dirt * .9 * d[..., None]; h = nd.gaussian_filter(lum * .6 + r * .35 + fb(seed + 2, 24) * .12, .8); gy, gx = np.gradient(h); n = np.dstack([.5 - gx * 1.6, .5 + gy * 1.6, np.ones_like(gx)]).clip(0, 1)
    ro = (.42 * (1 - glass) + .14 * glass) + r * .42 + d * .35; i = add_layer(a, n, ro.clip(0, 1), .12); P = []
    for o in obs:
        smooth(o, 42); g = grid(o); uv = g['uv'].copy(); uv[:, 1] = 1 - uv[:, 1]; P.append(dict(arr=1, co=g['co'] @ Y.T, no=g['no'] @ Y.T, uv=uv, lay=i, tint=(255, 255, 255)))
    V = np.vstack([p['co'] for p in P]); s = np.ptp(V, axis=0); lng = 2 if s[2] > s[0] else 0
    if lng == 0: P = place(P, ry=90); V = np.vstack([p['co'] for p in P]); s = np.ptp(V, axis=0)
    k = np.array([L[0] / s[0], L[1] / s[1], L[2] / s[2]]); c = (V.min(0) + V.max(0)) / 2; c[1] = V[:, 1].min()
    for p in P: p['co'] = (p['co'] - c) * k
    begin(); hz, hy = L[2] / 2, L[1]; emit(name, aoed(P, ao_d=1.2), 0, col=[[0, hy * .32, 0, L[0] / 2 - .04, hy * .32, hz], [0, hy * .75, hz * kw.get('cz', .12), L[0] / 2 - .18, hy * .25, hz * kw.get('cl', .5)]], loot=1)
car('sedan', 'Car 02/Car2.blend', 'car2.png', (1.80, 1.42, 4.55), .42, 1); car('police', 'Car 05/Car5_Police.blend', 'car5_police.png', (1.92, 1.52, 5.2), .34, 2); car('wreck', 'Car 06/Car6.blend', 'car6.png', (1.75, 1.18, 4.5), .8, 3); car('truck', 'Car 08/Car8.blend', 'Car8.png', (2.30, 2.75, 5.9), .4, 4, cl=.99, cz=0); car('van', 'Car 04/Car4.blend', 'car4.png', (2.0, 1.95, 4.8), .45, 5, cl=.9, cz=.02); car('wagon', 'Car 01/Car.blend', 'car.png', (1.68, 1.44, 4.35), .5, 6, cl=.65, cz=.1)
if want('bus'):
    bpy.ops.wm.open_mainfile(filepath=f'{SRC}/oga/3d-bus/3DBus_by_ajanhallinta/BUS.blend'); bpy.context.view_layer.update(); mats.clear(); mp = {'Body': M('carpaint', (200, 160, 60)), 'Windows': M('metalplate', (22, 28, 32)), 'karmi': M('rubber' if 'rubber' in TI else 'carpaint', (22, 22, 22)), 'RearLights': M('carpaint', (120, 20, 15)), 'Metal': M('rust'), 'Tire': M('bitumen', (50, 50, 50)), 'Bolt': M('rust')}; obs = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in obs:
        for i, m in enumerate(o.data.materials): o.data.materials[i] = mp.get(m.name.split('.')[0], mp['karmi'])
        if 'wheel' in o.name: d = o.modifiers.new('d', 'DECIMATE'); d.ratio = .12
    P = collect(obs, ground=False, ao_d=1); V = np.vstack([p['co'] for p in P]); s = np.ptp(V, axis=0); print('bus raw', s)
    for p in P: q = p['co'].copy(); m = p['no'].copy(); p['co'] = np.column_stack([q[:, 1], q[:, 2], q[:, 0]]); p['no'] = np.column_stack([m[:, 1], m[:, 2], m[:, 0]])
    V = np.vstack([p['co'] for p in P]); c = (V.min(0) + V.max(0)) / 2; c[1] = V[:, 1].min(); k = np.array([1.15, 1.22, 1.08])
    for p in P: p['co'] = (p['co'] - c) * k
    s = np.ptp(V, axis=0) * k; emit('bus', P, .35, col=[[0, s[1] / 2, 0, s[0] / 2, s[1] / 2, s[2] / 2]], loot=1)
if want('jeep'):
    begin(); bpy.ops.import_scene.fbx(filepath=f'{SRC}/oga/lowpoly-soviet-jeep/gaz-67_lowpoly_1/GAZ 67.fbx'); bpy.context.view_layer.update(); kh = M('metalgreen', (235, 235, 215)); bk = M('carpaint', (28, 28, 28)); mp = {'GAZ 67 khaki': kh, 'GAZ 67 black metal': bk, 'GAZ 67 rubber': M('bitumen', (45, 45, 45)), 'GAZ 67 black plastic': bk, 'GAZ 67 leather': M('cloth', (70, 50, 35))}; obs = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in obs:
        for i, m in enumerate(o.data.materials): o.data.materials[i] = mp.get(m.name.split('.')[0], bk)
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = .3
    P = collect(obs, ground=False, ao_d=.8); P = [{**p, 'co': p['co'] @ Y.T, 'no': p['no'] @ Y.T} for p in P]; V = np.vstack([p['co'] for p in P]); c = (V.min(0) + V.max(0)) / 2; c[1] = V[:, 1].min()
    for p in P: p['co'] = p['co'] - c
    s = np.ptp(V, axis=0); emit('jeep', P, .35, col=[[0, .5, 0, .85, .5, s[2] / 2 - .1]], loot=1)

# ------------------------------------------------------------------ custom hard-surface props
V_ = (-90, 0, 0)
def cyl(r, h, at, m, n=14, r2=None, bevel=0, rot=None): return lathe([(0, r), (h, r if r2 is None else r2)], at, m, n, rot=rot or V_, bevel=bevel)
def bar(a, b, w, m, n=4, r=None):
    """beam between two points"""
    a, b = Vector(a), Vector(b); d = b - a; q = d.to_track_quat('Z', 'Y'); o = box((w, w, d.length), (0, 0, 0), m, 0) if r is None else lathe([(-d.length / 2, r), (d.length / 2, r)], (0, 0, 0), m, n)
    o.matrix_world = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4(); return o
def bx(x, y, z, w, h, d, m, b=0, **k): return box((w, h, d), (x, y + h / 2, z), m, b, seg=1, **k)     # y = bottom
def prop(name, lod=.4, thr=40, ao_d=.7, extra=None, **kw):
    def deco(fn):
        if not want(name): return fn
        begin(); r = fn(); P = collect(r, extra=extra() if extra else [], ao_d=ao_d, thr=thr); emit(name, P, lod, **kw); return fn
    return deco
def container(open_):
    m = M('container'); fr = M('rustcorr' if 0 else 'container', (225, 225, 225)); fl = M('planks', (120, 105, 90)); L, W, H = 6.06, 2.44, 2.59; o = [bx(0, .0, 0, W, .16, L, fr, 0), bx(0, .16, 0, W - .1, .03, L - .1, fl)]
    for sx in (-1, 1):
        o += [bx(sx * (W / 2 - .06), .1, sz * (L / 2 - .06), .12, H - .1, .12, fr, .01) for sz in (-1, 1)] + [bx(sx * (W / 2 - .05), H - .1, 0, .1, .1, L, fr, .01)]; n = 26
        pts = []; 
        for i in range(n): z0 = -L / 2 + .12 + i * (L - .24) / n; w = (L - .24) / n; x = sx * (W / 2 - .02 - (.045 if i % 2 else 0)); pts.append(bx(x, .16, z0 + w / 2, .02, H - .26, w * 1.02, m))
        o += pts
    o += [bx(0, H - .06, 0, W - .1, .04, L - .1, m), bx(0, H - .1, L / 2 - .05, W, .1, .1, fr, .01), bx(0, H - .1, -L / 2 + .05, W, .1, .1, fr, .01)]; o += [bx(-W / 2 + .12 + (i + .5) * (W - .24) / 10, .16, -L / 2 + (.03 if i % 2 else .07), (W - .24) / 10 * 1.02, H - .26, .02, m) for i in range(10)]
    for s in (-1, 1):
        d = [bx(s * .565, .17, L / 2 - .04, 1.08, H - .3, .05, m, .008), *[lathe([(0, .018), (H - .4, .018)], (s * x, .2, L / 2 + .02), M('metalplate', (170, 170, 170)), 6, rot=V_) for x in (.25, .85)], bx(s * .55, 1.0, L / 2 + .03, .5, .05, .02, M('metalplate', (160, 160, 160)))]
        if open_:
            R = Matrix.Translation((s * 1.13, 0, L / 2)) @ Matrix.Rotation(math.radians(s * (112 if s > 0 else 95)), 4, 'Y') @ Matrix.Translation((-s * 1.13, 0, -L / 2))
            for q in d: q.matrix_world = R @ q.matrix_world
        o += d
    return o
W2, L2, H2 = 1.22, 3.03, 2.59
prop('container', .5, ao_d=1.2, tintable=1)(lambda: container(False)); prop('container_open', .5, ao_d=1.6, tintable=1, loot=1, col=[[-W2 + .05, 1.3, 0, .06, 1.3, L2], [W2 - .05, 1.3, 0, .06, 1.3, L2], [0, 1.3, -L2 + .05, W2, 1.3, .06], [0, H2 - .05, 0, W2, .06, L2], [0, .09, 0, W2, .09, L2]])(lambda: container(True))
@prop('barrel', .45, tintable=1, col=[[0, .44, 0, .28, .44, .28]])
def _(): m = M('container'); return [lathe([(0, .29), (.02, .295), (.29, .285), (.30, .297), (.32, .285), (.57, .285), (.585, .297), (.60, .285), (.86, .285), (.88, .295), (.88, .275), (.865, .27)], (0, 0, 0), m, 16, rot=V_), cyl(.035, .02, (.16, .865, 0), M('metalplate'), 8)]
@prop('barrel_rust', .45, col=[[0, .44, 0, .28, .44, .28]])
def _(): m = M('rust'); return [lathe([(0, .29), (.02, .295), (.29, .285), (.30, .297), (.32, .285), (.57, .285), (.585, .297), (.60, .285), (.86, .285), (.88, .295), (.88, .275), (.865, .27)], (0, 0, 0), m, 16, rot=V_)]
@prop('crate_wood', .5, loot=1)
def _():
    p, f = M('plywood'), M('planks', (190, 170, 140)); o = [bx(0, .04, 0, .92, .84, .92, p)]
    for y in (0, .84): o += [bx(s * .44, y, 0, .1, .08, .98, f, .004) for s in (-1, 1)] + [bx(0, y, s * .44, .80, .08, .1, f, .004) for s in (-1, 1)]
    return o + [bx(sx * .45, .06, sz * .45, .09, .80, .09, f, .004) for sx in (-1, 1) for sz in (-1, 1)] + [box((.09, 1.1, .03), (0, .46, s * .47), f, .003, rot=(0, 0, 45 * s)) for s in (-1, 1)]
@prop('crate_mil', .5, loot=1)
def _():
    g, s = M('metalgreen'), M('metalplate', (130, 130, 120)); return [bx(0, 0, 0, 1.1, .36, .56, g, .012), bx(0, .365, 0, 1.13, .10, .59, g, .015)] + [bx(x, .01, 0, .06, .44, .60, g, .006) for x in (-.36, .36)] + [bx(x, .30, .29, .07, .10, .03, s, .005) for x in (-.36, .36)] + [bar((x, .22, -.1), (x, .22, .1), .02, s) for x in (-.575, .575)]
def lootcrate(kind):
    """returns (base objects, lid objects); hinge at z=-0.36,y=0.50"""
    T = dict(basic=(M('planks', (200, 175, 140)), M('rust'), M('plywood')), military=(M('metalgreen'), M('metalplate', (110, 112, 95)), M('metalgreen', (200, 205, 180))), tactical=(M('carpaint', (38, 40, 44)), M('metalplate', (80, 84, 90)), M('carpaint', (52, 56, 60))), elite=(M('carpaint', (28, 42, 78)), M('metalplate', (165, 175, 190)), M('carpaint', (40, 62, 110))), legendary=(M('carpaint', (24, 20, 18)), M('metalplate', GOLD), M('carpaint', (60, 44, 20))))[kind]; a, t, c = T; W, D = 1.15, .72; b = .02
    B = [bx(0, .03, 0, W, .03, D, a, .004)] + [bx(0, .03, s * (D / 2 - .02), W, .47, .04, a, .006) for s in (-1, 1)] + [bx(s * (W / 2 - .02), .03, 0, .04, .47, D, a, .006) for s in (-1, 1)]; Ld = [bx(0, .505, 0, W, .13, D, a, .02), ]
    corners = [(sx, sz) for sx in (-1, 1) for sz in (-1, 1)]
    B += [bx(sx * (W / 2 - .03), 0, sz * (D / 2 - .03), .10, .50, .10, t, .012) for sx, sz in corners]; Ld += [bx(sx * (W / 2 - .03), .50, sz * (D / 2 - .03), .10, .15, .10, t, .012) for sx, sz in corners]
    B += [bx(s * (W / 2 + .015), .27, 0, .03, .05, .24, t, .008) for s in (-1, 1)]; Ld += [bx(x, .47, D / 2 + .005, .10, .12, .04, t, .008) for x in (-.32, .32)]
    if kind == 'basic': B += [bx(0, y, s * (D / 2 + .004), W - .1, .05, .02, c, .003) for y in (.08, .38) for s in (-1, 1)]; Ld += [bx(x, .63, 0, .09, .025, D, c, .003) for x in (-.35, 0, .35)]
    else:
        B += [bx(x, .06, D / 2 + .002, .20, .36, .02, c, .008) for x in (-.26, 0, .26)]; Ld += [bx(x, .625, 0, .22, .025, D * .74, c, .01) for x in (-.28, 0, .28)]
    if kind in ('elite', 'legendary'): B += [bx(0, y, s * (D / 2 + .012), W * .84, .022, .02, t, .004) for y in (.05, .44) for s in (-1, 1)]; Ld += [bx(0, .56, s * (D / 2 + .008), W * .84, .022, .02, t, .004) for s in (-1, 1)]
    if kind == 'legendary': Ld += [lathe([(0, .10), (.02, .10), (.035, .07), (.035, .045), (.05, .03)], (0, .64, 0), t, 8, rot=V_), *[box((.03, .02, .30), (0, .652, 0), t, .006, rot=(0, r, 0)) for r in (45, -45)]]
    return B, Ld
for k in ('basic', 'military', 'tactical', 'elite', 'legendary'):
    for part in (0, 1):
        if want(f'lc_{k}'): begin(); r = lootcrate(k); P = collect(r[part], ground=part == 0, ao_d=.4); emit(f'lc_{k}_{"bl"[part]}', P, 0)
def bag(x, y, z, ry, m, s=1): o = lathe([(-.34, .02), (-.31, .085), (-.22, .115), (0, .125), (.22, .115), (.31, .085), (.34, .02)], (0, 0, 0), m, 8); o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Diagonal((1.35, .72, 1, 1)) @ Matrix.Rotation(rng.uniform(0, .7), 4, 'Z'); return o
@prop('sandbags', .45, col=[[0, .42, 0, 1.25, .42, .24]])
def _():
    m = M('hessian', (205, 195, 165)); o = []
    for r in range(6): n = 4 if r % 2 == 0 else 3; o += [bag((i - (n - 1) / 2) * .62 + rng.normal(0, .015), .08 + r * .145, d + rng.normal(0, .015), math.pi / 2 + rng.normal(0, .07), m) for i in range(n) for d in ((-.13, .13) if r < 5 else (0,))]
    return o
@prop('tbarrier', .6, col=[[0, .5, 0, .75, .5, .25]])
def _(): return [prism([(-.30, 0), (.30, 0), (.30, .10), (.16, .32), (.09, .95), (-.09, .95), (-.16, .32), (-.30, .10)], 1.5, (0, 0, 0), M('concrete'), .012, seg=1)]
@prop('twall', .6)
def _(): return [prism([(-.6, 0), (.6, 0), (.6, .22), (.14, .55), (.10, 3.6), (-.10, 3.6), (-.14, .55), (-.6, .22)], 1.5, (0, 0, 0), M('concrete', (230, 230, 225)), .02, seg=1)]
@prop('lamppost', .5, col=[[0, 3, 0, .1, 3, .1]])
def _(): m = M('metalplate', (95, 100, 100)); return [cyl(.14, .5, (0, 0, 0), m, 10), cyl(.075, 6.3, (0, .4, 0), m, 10, .05), bar((0, 6.6, 0), (0, 7.0, 1.4), .06, m, 6, .035), box((.22, .10, .62), (0, 7.02, 1.65), m, .02, seg=1), box((.17, .02, .5), (0, 6.965, 1.65), M('metalplate', (235, 230, 200)), 0)]
@prop('powerpole', .5, col=[[0, 3, 0, .16, 3, .16]])
def _(): m = M('planks', (120, 100, 85)); c = M('concrete', (90, 80, 75)); return [cyl(.16, 9, (0, 0, 0), m, 9, .11), bx(0, 8.1, 0, 2.6, .14, .12, m, .01), bx(0, 7.3, 0, 1.8, .12, .1, m, .01)] + [cyl(.045, .16, (x, 8.24, 0), c, 7) for x in (-1.2, -.7, .7, 1.2)] + [cyl(.22, .75, (.32, 6.2, 0), M('metalplate', (120, 125, 125)), 10)]
@prop('trafficlight', .5, col=[[0, 2.5, 0, .1, 2.5, .1]])
def _(): m = M('metalplate', (90, 95, 92)); return [cyl(.09, 5.4, (0, 0, 0), m, 10, .07), bar((0, 5.2, 0), (0, 5.4, 4.2), .1, m, 8, .05)] + [q for z in (2.4, 4.1) for q in [box((.3, .9, .26), (0, 4.9, z), M('carpaint', (150, 110, 25)), .02, seg=1)] + [cyl(.095, .05, (.15, 4.9 + d, z), M('metalplate', c), 10, rot=(0, 90, 0)) for d, c in ((.28, (90, 20, 15)), (0, (95, 70, 10)), (-.28, (15, 70, 25)))]]
@prop('tent', .6, thr=20, ao_d=2.2, col=[[-2.95, 1.0, 0, .08, 1.0, 4], [2.95, 1.0, 0, .08, 1.0, 4], [0, 1.4, -3.95, 3, 1.4, .08], [-2.1, 1.2, 3.95, .85, 1.2, .08], [2.1, 1.2, 3.95, .85, 1.2, .08]])
def _():
    m = M('hessian', (96, 108, 74)); W, L, H, E = 6, 8, 3.1, 1.95; o = []
    for s in (-1, 1): o += [bx(s * W / 2, 0, 0, .04, E, L, m), bar((s * W / 2, E, 0), (0, H, 0), .001, m)]; r = box((math.hypot(W / 2, H - E) + .25, .04, L + .3), (s * W / 4 + s * .08, (H + E) / 2 - .04, 0), m, 0, rot=(0, 0, -s * math.degrees(math.atan2(H - E, W / 2)))); o.append(r)
    def gable(z, door): pts = [(-W / 2, 0), (-W / 2, E), (0, H), (W / 2, E), (W / 2, 0)]; pts = pts[:-1] + [(W / 2, 0), (1.25, 0), (1.25, 2.05), (-1.25, 2.05), (-1.25, 0)] if door else pts; q = prism([(a, b) for a, b in pts], .04, (0, 0, 0), m, 0); q.matrix_world = Matrix.Translation((0, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'); return q
    w = M('metalplate', (110, 115, 110)); return [q for q in o if q] + [gable(-L / 2, 0), gable(L / 2, 1)] + [cyl(.03, H - .06, (0, 0, z), w, 6) for z in (-3.6, 0, 3.6)] + [bar((s * 3, 1.9, z), (s * 4.1, 0, z * 1.05), .012, w, 4, .008) for s in (-1, 1) for z in (-3.6, 0, 3.6)]
@prop('watchtower', .6, ao_d=1.6, col=[[x, 2.4, z, .12, 2.4, .12] for x in (-1.4, 1.4) for z in (-1.4, 1.4)] + [[0, 4.9, 0, 1.7, .08, 1.7], [0, 5.4, -1.65, 1.7, .5, .06], [-1.65, 5.4, 0, .06, .5, 1.7], [1.65, 5.4, 0, .06, .5, 1.7], [-1.05, 5.4, 1.65, .65, .5, .06]])
def _():
    m, c = M('planks', (150, 130, 105)), M('corrugate'); o = [bx(x, 0, z, .18, 7.2, .18, m, .01) for x in (-1.4, 1.4) for z in (-1.4, 1.4)] + [bx(0, 4.82, 0, 3.4, .1, 3.4, m), box((4.0, .05, 4.0), (0, 7.35, 0), c, 0, rot=(6, 0, 0))]
    for h in (.3, 2.6):
        for s in (-1, 1): o += [bar((-1.4, h, s * 1.48), (1.4, h + 2.1, s * 1.48), .09, m), bar((s * 1.48, h, -1.4), (s * 1.48, h + 2.1, 1.4), .09, m)]
    o += [bx(0, 4.95 + k * .25, -1.65, 3.4, .2, .04, m) for k in range(4)] + [bx(s * 1.65, 4.95 + k * .25, 0, .04, .2, 3.4, m) for k in range(4) for s in (-1, 1)] + [bx(-1.05, 4.95 + k * .25, 1.65, 1.3, .2, .04, m) for k in range(4)]
    return o + [bx(x, 0, 1.78, .07, 5.9, .07, m) for x in (.35, 1.05)] + [bx(.7, .3 + k * .33, 1.78, .7, .05, .05, m) for k in range(17)]
@prop('dumpster', .5, tintable=1, loot=1)
def _():
    m = M('container'); k = M('carpaint', (35, 38, 36)); return [prism([(-.55, .12), (.55, .12), (.62, 1.1), (-.62, 1.35)], 1.9, (0, 0, 0), m, .012, seg=1), box((1.94, .05, .68), (0, 1.36, -.28), k, .01, rot=(-11, 0, 0), seg=1), box((1.94, .05, .62), (0, 1.24, .35), k, .01, rot=(-11, 0, 0), seg=1)] + [bx(x, .0, z, .07, .14, .12, k) for x in (-.8, .8) for z in (-.42, .42)] + [bx(s * .98, .75, 0, .06, .1, 1.0, m, .01) for s in (-1, 1)] + [bx(x, .2, .60, .05, .9, .06, m) for x in (-.6, 0, .6)]
@prop('trashbags', .5, loot=1, col=[[0, .25, 0, .5, .25, .4]])
def _():
    o = []
    for x, z, s in ((-.3, 0, .36), (.25, .1, .42), (.02, -.28, .33), (.0, .32, .28)):
        b = lathe([(0, .02), (.02, s * .75), (s * .5, s), (s * 1.0, s * .82), (s * 1.3, s * .3), (s * 1.45, s * .10), (s * 1.6, s * .2)], (x, 0, z), M('carpaint', (26, 28, 30)), 11, rot=V_); d = b.data
        for v in d.vertices: v.co *= 1 + rng.normal(0, .07)
        o.append(b)
    return o
@prop('bin', .5, loot=1)
def _(): m = M('metalplate', (70, 90, 75)); return [cyl(.24, .82, (0, 0, 0), m, 12, .28), lathe([(0, .30), (.05, .30), (.16, .16), (.17, .05)], (0, .82, 0), m, 12, rot=V_)]
@prop('bench', .6)
def _(): w, i = M('planks', (150, 125, 95)), M('metalplate', (60, 62, 60)); return [bx(0, .42, z, 1.7, .04, .11, w, .004) for z in (-.14, 0, .14)] + [box((1.7, .11, .04), (0, y, -.27 - (y - .6) * .25), w, .004, seg=1) for y in (.6, .76)] + [q for x in (-.7, .7) for q in (bx(x, 0, -.18, .05, .84, .06, i, .004), bx(x, 0, .16, .05, .42, .06, i, .004), bx(x, .38, 0, .05, .05, .4, i))]
@prop('busstop', .6, ao_d=1.5, col=[[0, 1.2, -.75, 1.9, 1.2, .04], [-1.85, 1.2, 0, .04, 1.2, .7], [0, 2.45, 0, 2, .08, .9], [0, .25, -.45, 1.2, .25, .2]])
def _(): m, g = M('metalplate', (85, 95, 100)), M('metalplate', (150, 170, 172)); return [bx(x, 0, z, .08, 2.4, .08, m, .006) for x in (-1.85, 1.85) for z in (-.75, .7)] + [bx(0, 2.4, 0, 4.0, .1, 1.8, m, .01), bx(0, .3, -.75, 3.6, 1.8, .02, g), bx(-1.85, .3, 0, .02, 1.8, 1.3, g), bx(0, .44, -.45, 2.4, .05, .38, M('planks', (150, 125, 95)), .005)] + [bx(x, 0, -.45, .05, .44, .3, m) for x in (-1, 1)]
@prop('mailbox', .6)
def _(): m = M('carpaint', (45, 65, 120)); return [bx(0, .25, 0, .5, .75, .48, m, .02), lathe([(-.25, .24), (.25, .24)], (0, 1.0, 0), m, 14, rot=(0, 90, 0)), *[bx(x, 0, z, .05, .27, .05, m) for x in (-.2, .2) for z in (-.18, .18)]]
@prop('hydrant', .6)
def _(): m = M('container', (170, 45, 30)); return [cyl(.17, .06, (0, 0, 0), m, 12), cyl(.12, .52, (0, .06, 0), m, 12), lathe([(0, .16), (.04, .16), (.12, .11), (.17, .04), (.21, .035)], (0, .56, 0), m, 12, rot=V_), lathe([(-.2, .055), (.2, .055)], (0, .45, 0), m, 10, rot=(0, 90, 0)), lathe([(0, .07), (.19, .07)], (0, .42, 0), m, 10)]
@prop('fridge', .6, loot=1)
def _(): m = M('carpaint', (205, 200, 185)); h = M('metalplate', (160, 160, 160)); return [bx(0, .04, -.02, .7, 1.72, .62, m, .015), bx(0, .06, .31, .69, 1.1, .05, m, .012), bx(0, 1.18, .31, .69, .56, .05, m, .012), bx(-.27, .85, .36, .03, .28, .03, h, .005), bx(-.27, 1.24, .36, .03, .22, .03, h, .005), bx(0, 0, 0, .64, .05, .56, M('carpaint', (30, 30, 30)))]
@prop('counter', .6, loot=1)
def _(): w, t = M('paintpeel', (190, 185, 170)), M('floorconc', (150, 140, 130)); return [bx(0, .08, 0, 1.2, .78, .56, w, .004), bx(0, .86, .02, 1.22, .04, .62, t, .006), bx(0, 0, -.03, 1.2, .08, .48, M('carpaint', (30, 28, 26)))] + [bx(x, .12, .285, .56, .70, .02, w, .006) for x in (-.3, .3)] + [bx(x, .62, .305, .10, .02, .02, M('metalplate')) for x in (-.3, .3)]
@prop('toilet', .6)
def _(): m = M('tilefloor' if 0 else 'carpaint', (215, 212, 200)); return [lathe([(0, .13), (.12, .11), (.28, .15), (.38, .20), (.42, .20), (.42, .15), (.36, .13)], (0, 0, .05), m, 14, rot=V_), bx(0, .38, -.24, .40, .36, .18, m, .02), bx(0, .74, -.24, .43, .04, .21, m, .01)]
@prop('bathtub', .6)
def _():
    m = M('carpaint', (210, 205, 190)); return [bx(0, 0, s * .36, 1.6, .55, .06, m, .02) for s in (-1, 1)] + [bx(s * .77, 0, 0, .06, .55, .74, m, .02) for s in (-1, 1)] + [bx(0, 0, 0, 1.5, .12, .7, m)]
def shelf_goods(o, y, z, w, n, seed):
    r = np.random.default_rng(seed); cs = [(170, 60, 45), (60, 90, 130), (190, 165, 90), (90, 120, 80), (200, 195, 180), (140, 90, 60)]
    for x in np.linspace(-w / 2 + .1, w / 2 - .1, n):
        if r.random() < .55: continue
        c = cs[r.integers(6)]; h = r.uniform(.09, .24); o.append(bx(x + r.normal(0, .02), y, z + r.normal(0, .03), r.uniform(.07, .15), h, .1, M('carpaint', c), 0) if r.random() < .6 else cyl(r.uniform(.035, .05), h * .7, (x, y, z), M('metalplate', c), 7))
@prop('gondola', .5, loot=1)
def _():
    m = M('metalplate', (190, 190, 180)); o = [bx(0, .0, 0, 2.0, .14, .9, m, .005), bx(0, .1, 0, 2.0, 1.6, .05, m)]
    for y in (.14, .55, .95, 1.32):
        for s in (-1, 1):
            if y > .2: o.append(bx(0, y, s * .23, 2.0, .025, .40, m))
            shelf_goods(o, y + .025, s * .25, 1.9, 9, int(y * 100) + s)
    return o
@prop('shopcounter', .6, loot=1)
def _(): return [bx(0, 0, 0, 2.2, .95, .65, M('paintpeel', (120, 105, 85)), .006), bx(0, .95, 0, 2.3, .05, .75, M('woodfloor', (140, 120, 100)), .008)]
@prop('bookshelf', .6, loot=1)
def _():
    w = M('woodfloor', (125, 95, 70)); o = [bx(s * .5, 0, 0, .04, 1.9, .3, w) for s in (-1, 1)] + [bx(0, 0, -.14, 1.0, 1.9, .02, w)]; r = np.random.default_rng(3)
    for y in (.05, .5, .95, 1.4, 1.86):
        o.append(bx(0, y, 0, 1.0, .03, .3, w)); x = -.46
        while x < .4 and y < 1.8:
            if r.random() < .22: x += r.uniform(.08, .3); continue
            t = r.uniform(.025, .05); h = r.uniform(.2, .33); o.append(bx(x + t / 2, y + .03, -.02, t * .94, h, .2, M('cloth', [(120, 45, 35), (50, 70, 90), (90, 85, 55), (140, 120, 90), (50, 60, 45)][r.integers(5)]))); x += t
    return o
@prop('locker', .6, loot=1, tintable=1)
def _():
    m = M('container'); o = [bx(0, .06, 0, 1.2, 1.8, .5, m, .006)]
    for i in range(4): x = -.45 + i * .3; o += [bx(x, .09, .255, .285, 1.74, .02, m, .004), bx(x + .1, .95, .275, .025, .12, .02, M('metalplate'))] + [bx(x, 1.55 + k * .05, .267, .16, .015, .006, M('carpaint', (20, 20, 20))) for k in range(4)]
    return o
@prop('hospitalbed', .5)
def _():
    m, c = M('metalplate', (190, 195, 195)), M('cloth', (185, 195, 190)); return [bx(0, .50, 0, .85, .14, 1.95, c, .03), box((.6, .1, .36), (0, .69, -.75), c, .04, rot=(8, 0, 0), seg=1), bx(0, .42, 0, .9, .06, 2.0, m, .01)] + [bar((x, .0, z), (x, .45, z), .04, m, 6, .018) for x in (-.4, .4) for z in (-.85, .85)] + [q for z, h in ((-1.0, 1.0), (1.0, .85)) for q in ([bar((x, .4, z), (x, h, z), .03, m, 6, .015) for x in (-.4, -.13, .13, .4)] + [bar((-.42, h, z), (.42, h, z), .03, m, 6, .016)])]
@prop('bunk', .5)
def _():
    m, c = M('metalgreen'), M('hessian', (130, 135, 105)); return [bx(x, 0, z, .06, 1.75, .06, m) for x in (-.45, .45) for z in (-1, 1)] + [q for y in (.4, 1.3) for q in (bx(0, y, 0, .9, .05, 2.0, m), bx(0, y + .05, 0, .86, .12, 1.9, c, .03), box((.5, .09, .3), (0, y + .2, -.78), M('cloth', (190, 185, 170)), .035, seg=1))] + [bx(0, y, z, .9, .04, .04, m) for y in (.8, 1.7) for z in (-1, 1)]
@prop('generator', .5, ao_d=.4)
def _():
    y, k, s = M('carpaint', (185, 120, 25)), M('carpaint', (30, 30, 32)), M('metalplate', (140, 140, 140)); return [bx(x, 0, z, .05, .80, .05, k, .006) for x in (-.52, .52) for z in (-.34, .34)] + [bar((-.52, .8, z), (.52, .8, z), .05, k, 8, .024) for z in (-.34, .34)] + [bx(0, .06, 0, 1.04, .05, .68, k), bx(-.12, .11, 0, .62, .42, .5, k, .02), bx(0, .56, 0, .9, .2, .56, y, .04), cyl(.05, .05, (.2, .76, 0), k, 10), bx(.38, .14, 0, .22, .36, .44, s, .02), lathe([(0, .13), (.05, .13)], (-.45, .33, 0), s, 14, rot=(0, -90, 0)), lathe([(0, .055), (.3, .055)], (.1, .42, -.29), M('rust'), 10, rot=(0, 90, 0))]
@prop('raincollector', .5, ao_d=.8, col=[[0, .9, 0, .75, .9, .75]])
def _():
    w, b, t = M('planks', (165, 140, 110)), M('container', (45, 85, 130)), M('cloth', (60, 95, 125)); o = [bx(x, 0, z, .08, 2.0 if z < 0 else 1.75, .08, w) for x in (-.8, .8) for z in (-.8, .8)] + [box((1.8, .02, 1.8), (0, 1.86, 0), t, 0, rot=(-8, 0, 0))]
    return o + [lathe([(0, .29), (.30, .297), (.32, .285), (.585, .297), (.60, .285), (.88, .295)], (x, 0, .1), b, 14, rot=V_) for x in (-.32, .32)] + [bar((0, 1.75, .75), (0, .9, .2), .05, M('metalplate'), 7, .03)]
@prop('planter', .5, ao_d=.5)
def _(): w = M('planks', (150, 125, 95)); return [bx(0, 0, s * .5, 2.2, .38, .05, w) for s in (-1, 1)] + [bx(s * 1.08, 0, 0, .05, .38, .95, w) for s in (-1, 1)] + [bx(0, .0, 0, 2.1, .31, .95, M('mud', (170, 150, 130))), *[bx(x, 0, z, .07, .42, .07, w) for x in (-1.08, 1.08) for z in (-.5, .5)]]
def scx(n, *a, **k): return lambda: place(SC[n], *a, **k)
@prop('workbench', .4, ao_d=.6, extra=lambda: place(SC['vice'], (.78, .92, .16), 180) + place(SC['toolbox'], (-.72, .92, -.05), 15) + place(SC['tape'], (.2, .92, .1), 0))
def _():
    w, m = M('planks', (175, 150, 120)), M('metalplate', (100, 105, 100)); o = [bx(0, .86, 0, 2.2, .07, .8, w, .008), bx(0, .22, 0, 2.05, .04, .66, w), bx(0, .93, -.39, 2.2, 1.0, .03, M('plywood'))] + [bx(x, 0, z, .08, .86, .08, m, .005) for x in (-1.02, 1.02) for z in (-.33, .33)]
    o += [bx(x, 1.25 + (i % 2) * .22, -.36, .035, .26, .02, M('metalplate' if i % 2 else 'planks', (170, 170, 165)), .003) for i, x in enumerate(np.linspace(-.95, -.25, 6))] + [bx(x + .02, 1.5 + (i % 2) * .22, -.35, .11, .05, .025, M('rust')) for i, x in enumerate(np.linspace(-.95, -.4, 4))]; return o
@prop('stash', .5, loot=0)
def _():
    g, s = M('metalgreen'), M('metalplate', (140, 140, 130)); return [bx(0, .05, 0, 1.3, .62, .7, g, .015), bx(0, .67, 0, 1.34, .13, .74, g, .025)] + [bx(x, .03, 0, .08, .79, .76, s, .006) for x in (-.42, .42)] + [bx(0, .55, .37, .16, .16, .03, s, .008)] + [bx(x, 0, z, .12, .06, .12, M('planks')) for x in (-.5, .5) for z in (-.25, .25)]
@prop('gunrack', .6)
def _(): w = M('planks', (160, 135, 105)); return [bx(0, .0, 0, 2.0, .10, .34, w), bx(0, .1, -.15, 2.0, 1.75, .03, M('plywood')), bx(0, .18, .06, 2.0, .06, .16, w), bx(0, .95, -.04, 2.0, .06, .18, w), bx(0, 1.82, -.05, 2.04, .05, .28, w)] + [bx(s * 1.0, 0, 0, .05, 1.85, .34, w) for s in (-1, 1)]
@prop('stall_arms', .5, ao_d=1, col=[[0, .5, .6, 1.6, .5, .4], [-1.7, 1.2, 0, .06, 1.2, .06], [1.7, 1.2, 0, .06, 1.2, .06], [0, 1.0, -1.35, 1.7, 1.0, .2]])
def _():
    w, t, g = M('planks', (150, 130, 105)), M('hessian', (100, 110, 78)), M('metalgreen'); o = [bx(x, 0, z, .09, 2.5 if z < 0 else 2.2, .09, w) for x in (-1.7, 1.7) for z in (-1.35, 1.1)] + [box((3.8, .03, 2.9), (0, 2.42, -.1), t, 0, rot=(6.5, 0, 0)), bx(0, 0, -1.40, 3.4, 2.0, .04, t), bx(0, .88, .6, 3.2, .07, .8, w, .008), bx(0, .1, .97, 3.1, .78, .03, t)]
    return o + [bx(x, 0, z, .08, .88, .08, w) for x in (-1.5, 1.5) for z in (.28, .92)] + [bx(-1.0, 0, -.95, .9, .38, .5, g, .01), bx(-1.0, .38, -.95, .85, .34, .48, g, .01), bx(.95, 0, -1.0, 1.0, .4, .55, g, .01), bx(1.15, .95, .55, .32, .18, .18, g, .006), bx(1.12, 1.13, .55, .3, .17, .17, g, .006), bx(-1.25, .95, .7, .3, .17, .16, M('carpaint', (60, 60, 45)), .005)]
@prop('stall_med', .5, ao_d=1, extra=lambda: place(SC['medbox'], (-1.0, .92, .55), 10) + place(SC['medbox'], (1.05, .92, .5), -25, .8), col=[[0, .5, .6, 1.6, .5, .35], [0, 1.0, -1.2, 1.7, 1.0, .3]])
def _():
    w, m = M('cloth', (205, 205, 198)), M('metalplate', (190, 195, 195)); r = M('carpaint', (150, 25, 20)); o = [bx(0, .86, .6, 3.0, .06, .7, m, .008), bx(0, .1, .93, 2.9, .74, .03, w), bx(0, .3, .955, .5, .15, .01, r), bx(0, .125, .955, .15, .5, .01, r)] + [bx(x, 0, z, .06, .86, .06, m) for x in (-1.42, 1.42) for z in (.32, .88)]
    for y in (.1, .55, 1.0, 1.45): o.append(bx(0, y, -1.2, 3.0, .03, .45, m)); shelf_goods(o, y + .03, -1.2, 2.8, 14, int(y * 77))
    return o + [bx(x, 0, z, .05, 1.8, .05, m) for x in (-1.5, 1.5) for z in (-1.4, -1.0)]
@prop('stall_black', .5, ao_d=1, extra=lambda: place(SC['radio'], (-.9, .86, .5), 200), col=[[0, .5, .6, 1.5, .5, .4], [0, 1.1, -1.3, 1.7, 1.1, .1]])
def _():
    k, c, w = M('carpaint', (30, 30, 34)), M('cloth', (62, 30, 34)), M('plywood'); o = [bx(0, 0, .6, 2.8, .82, .75, w, .01), bx(0, .82, .6, 2.9, .04, .85, c, .01), bx(0, 0, -1.35, 3.4, 2.3, .06, M('corrugate', (120, 100, 90)))] + [box((3.6, .03, 2.9), (0, 2.35, -.1), c, 0, rot=(4, 0, 0))] + [bx(x, 0, z, .08, 2.3, .08, M('rust')) for x in (-1.65, 1.65) for z in (-1.3, 1.1)]
    return o + [bx(.95, .86, .55, .55, .16, .36, k, .02), bx(-1.1, 0, -.95, .8, .5, .55, k, .02), bx(-1.1, .5, -.95, .7, .3, .5, k, .02), bx(1.1, 0, -.95, .7, .9, .5, k, .02)]
@prop('pallet', .7)
def _(): w = M('planks', (175, 150, 120)); return [bx(x, .11, 0, .13, .022, 1.2, w) for x in np.linspace(-.43, .43, 6)] + [bx(0, .02, z, 1.0, .09, .09, w) for z in (-.55, 0, .55)]
@prop('box', .7, loot=1)
def _(): c = M('plywood', (205, 170, 125)); return [bx(0, 0, 0, .55, .42, .42, c, .004), box((.26, .008, .42), (-.33, .47, 0), c, 0, rot=(0, 0, -35)), box((.26, .008, .42), (.33, .46, 0), c, 0, rot=(0, 0, 28)), bx(0, .30, .213, .12, .08, .004, M('carpaint', (160, 40, 30)))]
@prop('gaspump', .6)
def _(): r, k = M('carpaint', (150, 40, 30)), M('carpaint', (28, 28, 30)); return [bx(0, 0, 0, .95, .15, .6, M('concrete'), .01), bx(0, .15, 0, .75, 1.5, .45, M('carpaint', (200, 195, 180)), .02), bx(0, 1.65, 0, .85, .3, .5, r, .02), bx(0, 1.1, .23, .5, .35, .02, k), bx(.41, .8, 0, .08, .4, .18, k, .01)] + [bar((.43, 1.2, .05), (.52, .5, .12), .03, k, 6, .015)]
@prop('tyrestack', .3, extra=lambda: [q for i in range(4) for q in place([{**p, 'co': p['co'] - [0, np.ptp(p['co'][:, 1]) / 2, 0]} for p in SC['tyre']], (rng.normal(0, .04), .11 + i * .2, rng.normal(0, .04)), i * 70, 1, 90, 0)])
def _(): begin; return [bx(0, 0, 0, .1, .01, .1, M('mud'))]
@prop('concpipe', .6, ao_d=1.2, col=[[-.72, .75, 0, .12, .6, 1.2], [.72, .75, 0, .12, .6, 1.2], [0, 1.45, 0, .7, .1, 1.2], [0, .06, 0, .7, .06, 1.2]])
def _(): return [tube(.62, .75, -1.2, 1.2, (0, .74, 0), M('concrete'), 20), tube(.62, .82, 1.0, 1.25, (0, .74, 0), M('concrete'), 20)]
@prop('scaffold', .7, col=[[x, 2, z, .05, 2, .05] for x in (-1.25, 1.25) for z in (-.55, .55)])
def _():
    m, w = M('rust'), M('planks', (160, 140, 110)); o = [bar((x, 0, z), (x, 4.2, z), .05, m, 6, .024) for x in (-1.25, 1.25) for z in (-.55, .55)] + [bx(0, y, 0, 2.5, .04, 1.0, w) for y in (2.0, 4.0)]
    for y in (.3, 2.1, 4.1): o += [bar((-1.25, y, z), (1.25, y, z), .04, m, 6, .02) for z in (-.55, .55)] + [bar((x, y, -.55), (x, y, .55), .04, m, 6, .02) for x in (-1.25, 1.25)]
    return o + [bar((-1.25, .3, -.55), (1.25, 2.1, -.55), .04, m, 6, .018), bar((1.25, 2.1, .55), (-1.25, 4.1, .55), .04, m, 6, .018)]
@prop('tank_h', .5, ao_d=2)
def _(): m, c = M('container', (205, 205, 195)), M('concrete'); return [lathe([(-3.1, .3), (-3.0, .8), (-2.6, 1.15), (2.6, 1.15), (3.0, .8), (3.1, .3)], (0, 1.75, 0), m, 18), bx(0, 0, -1.8, 2.0, .95, .4, c), bx(0, 0, 1.8, 2.0, .95, .4, c), cyl(.3, .3, (0, 2.85, 0), M('rust'), 12)] + [lathe([(z, 1.17), (z + .06, 1.17)], (0, 1.75, 0), M('rust'), 18, caps=False) for z in (-1.8, 0, 1.8)]
@prop('silo', .5, ao_d=2, col=[[0, 6, 0, 1.75, 6, 1.75]])
def _():
    m, r = M('corrugate', (225, 222, 215)), M('rust'); return [cyl(2.2, 11, (0, .3, 0), m, 24), lathe([(0, 2.35), (.1, 2.3), (1.3, .5), (1.6, .45), (1.65, .1)], (0, 11.3, 0), r, 24, rot=V_), cyl(2.35, .35, (0, 0, 0), M('concrete'), 24)] + [bx(x, .4, 2.3, .05, 11, .05, r) for x in (-.22, .22)] + [bx(0, .6 + k * .4, 2.3, .44, .03, .03, r) for k in range(27)]
@prop('bigtank', .5, ao_d=2.5, col=[[0, 3, 0, 3.9, 3, 3.9]])
def _(): m, r = M('rustcorr' if 0 else 'container', (190, 195, 190)), M('rust'); return [cyl(4.6, 6, (0, 0, 0), m, 32), lathe([(0, 4.7), (.12, 4.7), (.9, .4), (1.0, .1)], (0, 6, 0), m, 32, rot=V_)] + [lathe([(y, 4.63), (y + .08, 4.63)], (0, 0, 0), r, 32, rot=V_, caps=False) for y in (1.9, 3.9)] + [box((.9, .05, .28), (4.75 * math.cos(a), .3 + i * .28, 4.75 * math.sin(a)), r, 0, rot=(0, -math.degrees(a), 0)) for i, a in enumerate(np.linspace(0, 1.9, 21))]
@prop('chimney', .5, col=[[0, 12, 0, 1.6, 12, 1.6]])
def _(): b = M('brickred'); return [cyl(1.9, 26, (0, 0, 0), b, 20, 1.15), *[lathe([(y, r), (y + .3, r)], (0, 0, 0), M('rust'), 20, rot=V_, caps=False) for y, r in ((8, 1.72), (16, 1.49), (24, 1.26))], cyl(1.35, .6, (0, 25.6, 0), M('concrete'), 20)]
@prop('pipes', .5, col=[[0, 2.6, 0, 1.1, .35, 3], [-1.0, 1.2, 0, .1, 1.2, .1], [1.0, 1.2, 0, .1, 1.2, .1]])
def _(): m, c = M('rust'), M('container', (190, 170, 90)); return [bar((x, y, -3), (x, y, 3), .1, (m if i % 2 else c), 10, r) for i, (x, y, r) in enumerate(((-.7, 2.62, .2), (-.15, 2.58, .15), (.3, 2.55, .12), (.75, 2.63, .2)))] + [bx(0, 2.3, 0, 2.3, .12, .16, m), bx(-1, 0, 0, .14, 2.3, .14, m), bx(1, 0, 0, .14, 2.3, .14, m)] + [lathe([(-.05, .27), (.05, .27)], (-.7, 2.62, z), m, 10) for z in (-2.9, 2.9)]
def lattice(h, b, t, m, w, step):
    o = []; f = lambda y: b + (t - b) * y / h; y = 0; C = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    while y < h - .1:
        y2 = min(h, y + step(y)); a, c = f(y), f(y2)
        for i in range(4):
            p, q = C[i], C[(i + 1) % 4]; o.append(bar((p[0] * a, y, p[1] * a), (p[0] * c, y2, p[1] * c), w, m)); o.append(bar((p[0] * a, y, p[1] * a), (q[0] * c, y2, q[1] * c), w * .6, m)); o.append(bar((p[0] * c, y2, p[1] * c), (q[0] * c, y2, q[1] * c), w * .6, m))
        y = y2
    return o
@prop('radiotower', .8, thr=20, col=[[x, 2, z, .15, 2, .15] for x in (-1.6, 1.6) for z in (-1.6, 1.6)])
def _(): m = M('container', (180, 60, 45)); g = M('metalplate', (200, 200, 200)); return lattice(34, 1.6, .35, m, .13, lambda y: 3.4 - y * .045) + [cyl(.04, 6, (0, 34, 0), g, 6)] + [lathe([(0, .1), (.12, .6), (.3, .95), (.32, .95), (.14, .55), (.05, .05)], (d[0], h, d[1]), g, 14, rot=(0, r, 0)) for h, d, r in ((24, (.7, 0), 90), (28, (0, .6), 0), (20, (-.9, 0), -90))]
@prop('watertower', .6, thr=30, ao_d=2, col=[[x, 5, z, .16, 5, .16] for x in (-2.4, 2.4) for z in (-2.4, 2.4)] + [[0, 5, 0, .3, 5, .3]])
def _(): m, r = M('container', (175, 190, 185)), M('rust'); return [lathe([(0, .5), (.6, 2.2), (1.4, 3.1), (4.6, 3.1), (4.7, 3.25), (6.3, .4), (6.6, .05)], (0, 11, 0), m, 24, rot=V_), cyl(.35, 11.2, (0, 0, 0), r, 12)] + [q for sx in (-1, 1) for sz in (-1, 1) for q in (bar((sx * 2.6, 0, sz * 2.6), (sx * 1.9, 12, sz * 1.9), .22, r),)] + [bar((a * 2.4, 4, b * 2.4), (c * 2.4, 4, d * 2.4), .1, r) for a, b, c, d in ((-1, -1, 1, -1), (1, -1, 1, 1), (1, 1, -1, 1), (-1, 1, -1, -1))] + [bar((a * 2.45, 0.5, b * 2.45), (c * 2.05, 8, d * 2.05), .06, r) for a, b, c, d in ((-1, -1, 1, -1), (1, -1, 1, 1), (1, 1, -1, 1), (-1, 1, -1, -1))]
@prop('tombstone', .7)
def _(): return [prism([(-.09, 0), (.09, 0), (.08, .85), (-.08, .85)], .55, (0, 0, 0), M('concrete', (190, 190, 185)), .03, seg=1), bx(0, 0, 0, .75, .12, .3, M('concrete', (180, 180, 172)), .01)]
@prop('bodybag', .5, loot=1, col=[])
def _():
    b = lathe([(-.95, .05), (-.85, .16), (-.4, .22), (.2, .25), (.55, .2), (.75, .17), (.92, .12), (.97, .03)], (0, .12, 0), M('carpaint', (34, 38, 36)), 10); 
    for v in b.data.vertices: v.co.y *= .72; v.co += Vector(rng.normal(0, .008, 3))
    return [b, bx(0, .275, .0, .02, .01, 1.5, M('metalplate'))]
@prop('wirecoil', .5, thr=80, col=[[0, .4, 0, 1.5, .4, .4]])
def _():
    m = M('rust'); o = []; pr = None
    for i in range(121): a = i * math.pi / 5; p = (-1.5 + i * .025, .42 + .4 * math.sin(a), .4 * math.cos(a)); o += [bar(pr, p, .012, m)] if pr else []; pr = p
    return o + [bar((x, 0, -.3), (x, .95, 0), .05, M('planks')) for x in (-1.4, 1.4)] + [bar((x, 0, .3), (x, .95, 0), .05, M('planks')) for x in (-1.4, 1.4)]
@prop('heli', .5, ao_d=1.6, thr=35, loot=1, col=[[0, 1.2, 0, 1.15, 1.2, 2.6], [0, 1.6, -5.6, .35, .5, 3.2]])
def _():
    g, k, w = M('metalgreen', (150, 155, 135)), M('carpaint', (18, 20, 22)), M('metalplate', (70, 72, 70)); hull = lathe([(-2.8, .75), (-2.4, 1.0), (-1, 1.15), (1.2, 1.15), (2.2, 1.0), (3.0, .62), (3.35, .2)], (0, 1.3, 0), g, 14); hull.matrix_world = hull.matrix_world @ Matrix.Diagonal((1, .95, 1, 1)); o = [hull, lathe([(-9.0, .22), (-2.5, .62)], (0, 1.75, 0), g, 10), lathe([(1.35, 1.17), (2.2, 1.03), (2.85, .72)], (0, 1.36, .02), k, 14, caps=False), bx(0, 2.25, -.6, 1.0, .55, 2.6, g, .12), cyl(.12, .55, (0, 2.8, -.3), w, 8), box((.09, 1.9, 1.0), (0, 2.6, -8.9), g, .02, rot=(-28, 0, 0), seg=1), box((2.6, .06, .6), (0, 1.8, -8.3), g, .01, seg=1)]
    o += [box((.40, .05, 6.8), (math.sin(math.radians(a)) * 3.4, 3.3 - d * .28, -.3 + math.cos(math.radians(a)) * 3.4), k, 0, rot=(d * 5, a, 0)) for a, d in ((25, 1), (115, 2), (205, 1), (298, 4))]; o += [bx(s * 1.14, .55, -.2, .05, 1.5, 1.7, k, .02) for s in (-1, 1)] + [cyl(.32, .2, (s * 1.25, .3, .9), k, 12, rot=(0, 90, 0)) for s in (-1, 1)]
    return o
@prop('signpost', .7, col=[[0, 1.2, 0, .04, 1.2, .04]])
def _(): return [cyl(.035, 2.7, (0, 0, 0), M('metalplate', (140, 140, 140)), 7)]
@prop('billboard', .7, col=[[x, 2, 0, .15, 2, .15] for x in (-2.2, 2.2)])
def _(): m = M('rust'); return [bx(x, 0, 0, .22, 3.2, .22, m) for x in (-2.2, 2.2)] + [bx(0, 3.0, 0, 7.0, 3.4, .18, m, .01)] + [bx(0, 2.75, .5, 7.0, .05, .8, m)]
# ------------------------------------------------------------------ small loot items (also used for the inventory icons)
def item(n, **k): return prop('i_' + n, 0, ao_d=.12, thr=35, **k)
@item('beans')
def _(): return [lathe([(0, .036), (.004, .038), (.106, .038), (.11, .036)], (0, 0, 0), M('metalplate', (190, 190, 185)), 18, rot=V_), lathe([(.012, .0385), (.098, .0385)], (0, 0, 0), M('carpaint', (165, 55, 30)), 18, rot=V_, caps=False), lathe([(.04, .0389), (.07, .0389)], (0, 0, 0), M('carpaint', (225, 200, 130)), 18, rot=V_, caps=False)]
@item('mre')
def _(): return [bx(0, 0, 0, .20, .045, .27, M('hessian', (150, 125, 85), .3), .012), bx(0, .012, .137, .19, .02, .02, M('hessian', (120, 100, 70), .3)), bx(0, .045, 0, .13, .002, .07, M('carpaint', (45, 40, 30)))]
@item('water')
def _(): b = M('carpaint', (95, 140, 165)); return [lathe([(0, .030), (.006, .034), (.05, .034), (.055, .031), (.06, .034), (.15, .034), (.185, .016), (.2, .014)], (0, 0, 0), b, 16, rot=V_), cyl(.017, .02, (0, .2, 0), M('carpaint', (30, 70, 140)), 12), lathe([(.07, .0345), (.13, .0345)], (0, 0, 0), M('carpaint', (215, 220, 225)), 16, rot=V_, caps=False)]
@item('soda')
def _(): return [lathe([(0, .025), (.006, .032), (.108, .032), (.118, .027), (.12, .027), (.119, .024)], (0, 0, 0), M('metalplate', (180, 40, 35)), 16, rot=V_), lathe([(.04, .0325), (.06, .0325)], (0, 0, 0), M('carpaint', (230, 225, 210)), 16, rot=V_, caps=False)]
@item('bandage')
def _(): return [lathe([(-.035, .034), (.035, .034)], (0, .034, 0), M('cloth', (225, 218, 200), .25), 18), lathe([(-.036, .012), (.036, .012)], (0, .034, 0), M('cloth', (170, 160, 145), .25), 10), bx(.028, 0, 0, .06, .004, .068, M('cloth', (225, 218, 200), .25))]
@item('pills')
def _(): return [lathe([(0, .021), (.06, .021), (.066, .017)], (0, 0, 0), M('carpaint', (200, 105, 30)), 14, rot=V_), cyl(.023, .018, (0, .064, 0), M('carpaint', (225, 225, 220)), 14), lathe([(.012, .0214), (.048, .0214)], (0, 0, 0), M('carpaint', (225, 225, 215)), 14, rot=V_, caps=False)]
@item('ammo')
def _(): g = M('metalgreen'); return [bx(0, 0, 0, .15, .17, .28, g, .006), bx(0, .165, 0, .158, .022, .288, g, .006), bx(0, .19, 0, .025, .012, .12, M('metalplate', (110, 110, 100)), .003), bx(0, .05, .1405, .09, .05, .002, M('carpaint', (200, 180, 90))), bx(0, .1, .142, .04, .09, .008, M('metalplate', (110, 110, 100)), .002)]
@item('ammosmall')
def _(): b = M('metalplate', (205, 150, 60)); return [bx(0, 0, 0, .10, .055, .07, M('plywood', (180, 120, 70)), .002), bx(0, .012, .0355, .08, .03, .001, M('carpaint', (150, 35, 25)))] + [cyl(.0052, .02, (x, .052, z), b, 8, .0045) for x in np.linspace(-.038, .038, 6) for z in (-.02, 0, .02)]
@item('shells')
def _(): return [bx(0, 0, 0, .13, .06, .10, M('carpaint', (145, 35, 25)), .002), bx(0, .015, .0505, .1, .03, .001, M('carpaint', (220, 200, 140)))] + [q for x in (-.04, -.013, .013, .04) for z in (-.025, .02) for q in (cyl(.0105, .02, (x, .055, z), M('metalplate', (210, 155, 60)), 10),)]
@item('battery')
def _(): return [bx(0, 0, 0, .17, .13, .12, M('carpaint', (28, 30, 34)), .006), bx(0, .13, 0, .172, .018, .122, M('carpaint', (150, 35, 28)), .004), cyl(.011, .02, (-.055, .148, .03), M('metalplate', (180, 170, 140)), 10), cyl(.011, .02, (.055, .148, .03), M('metalplate', (150, 150, 150)), 10), bx(0, .03, .0605, .12, .06, .001, M('carpaint', (215, 180, 50)))]
@item('scrap')
def _(): r, m = M('rust', k=.35), M('metalplate', (150, 150, 150), .4); return [box((.22, .006, .13), (0, .025, 0), r, 0, rot=(8, 12, 5)), box((.17, .005, .1), (.03, .045, .02), m, 0, rot=(-6, 50, -8)), bar((-.12, .03, .05), (.1, .075, -.05), .018, r), bar((-.05, .02, -.08), (.13, .03, .03), .02, m, 8, .012), lathe([(0, .035), (.012, .035)], (-.05, .05, -.01), m, 8, rot=(-70, 0, 0)), box((.05, .03, .05), (.07, .06, -.03), r, .003, rot=(20, 30, 0), seg=1)]
@item('cloth')
def _(): c = M('cloth', (120, 130, 140), .4); return [bx(0, i * .024, 0, .22 - i * .006, .024, .16 - i * .005, M('cloth', [(105, 120, 135), (140, 130, 110), (90, 100, 85), (150, 140, 130)][i], .4), .009) for i in range(4)]
@item('wood')
def _(): w = M('planks', (195, 170, 135), .5); return [box((.07, .022, .55), (x, .012 + y, 0), w, .002, rot=(0, r, 0), seg=1) for x, y, r in ((-.08, 0, 0), (0, 0, 2), (.08, 0, -1), (-.04, .023, 4), (.045, .023, -5))]
@item('parts')
def _():
    m, k = M('metalplate', (165, 165, 165), .3), M('carpaint', (45, 47, 50)); g = [box((.012, .012, .018), (.034 * math.cos(a), .012, .034 * math.sin(a)), m, .001, rot=(0, -math.degrees(a), 0), seg=1) for a in np.arange(0, 6.28, .52)]
    return [cyl(.034, .012, (0, .006, 0), m, 18)] + g + [bx(.075, 0, .01, .035, .03, .12, k, .003), bar((-.09, .012, -.06), (-.05, .012, .08), .02, m, 10, .009), lathe([(i * .009, .010 if i % 2 else .013) for i in range(9)], (.0, .013, .075), m, 10, rot=(0, 90, 0)), cyl(.011, .016, (.02, 0, -.06), M('metalplate', (200, 150, 70)), 6)]
@item('chem')
def _(): return [lathe([(0, .045), (.005, .048), (.14, .048), (.17, .02), (.19, .018)], (0, 0, 0), M('carpaint', (215, 215, 205)), 16, rot=V_), cyl(.021, .025, (0, .188, 0), M('carpaint', (170, 40, 30)), 12), lathe([(.03, .0485), (.11, .0485)], (0, 0, 0), M('carpaint', (210, 150, 30)), 16, rot=V_, caps=False)]
@item('fuel')
def _(): r = M('carpaint', (150, 32, 24)); return [bx(0, 0, 0, .32, .40, .15, r, .02), bx(0, .42, 0, .16, .025, .03, r, .006), bx(-.07, .39, 0, .02, .05, .03, r), bx(.07, .39, 0, .02, .05, .03, r), cyl(.024, .05, (.12, .395, 0), M('carpaint', (30, 30, 30)), 10)] + [box((.34, .02, .004), (0, .2, s * .076), r, 0, rot=(0, 0, a)) for s in (-1, 1) for a in (50, -50)]
@item('dogtag')
def _(): m = M('metalplate', (190, 190, 190), .2); return [bx(0, 0, 0, .029, .0025, .05, m, .001), box((.029, .0025, .05), (.018, .004, .012), m, .001, rot=(0, 28, 4), seg=1)] + [cyl(.0022, .003, (.05 * math.cos(a) * .8 - .01, 0, -.05 + .035 * math.sin(a)), m, 6) for a in np.arange(0, 6.28, .16)]
@item('intel')
def _(): return [bx(0, 0, 0, .23, .018, .31, M('plywood', (175, 140, 90), .4), .003), box((.21, .002, .29), (.008, .021, 0), M('carpaint', (220, 215, 200)), 0, rot=(0, 3, 0)), bx(.02, .022, -.05, .10, .002, .035, M('carpaint', (150, 30, 25)))]
@item('coins')
def _(): g = M('metalplate', (225, 170, 60), .2); return [cyl(.014, .003, (x, y * .0032, z), g, 14) for x, z, n in ((0, 0, 7), (.031, .004, 4), (.012, .029, 5), (-.024, .02, 2)) for y in range(n)]
# ------------------------------------------------------------------ text/sign layer
from PIL import ImageDraw, ImageFont
FT = [f for f in glob.glob('/usr/share/fonts/**/*.ttf', recursive=True) if f.endswith('Sans-Bold.ttf')][0]; print('font', FT)
S = Image.new('RGB', (1024, 1024), (90, 90, 88)); d = ImageDraw.Draw(S); signs = {}
def sg(name, x, y, w, h, bg, fg, txt, size, border=None):
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=bg); 
    if border: d.rectangle([x + 5, y + 5, x + w - 6, y + h - 6], outline=border, width=5)
    ls = txt.split('\n'); f = ImageFont.truetype(FT, size); H = size * 1.12
    for i, l in enumerate(ls): b = d.textlength(l, font=f); d.text((x + w / 2 - b / 2, y + h / 2 - H * len(ls) / 2 + i * H - size * .06), l, font=f, fill=fg)
    signs[name] = [x / 1024, y / 1024, (x + w) / 1024, (y + h) / 1024]
sg('market', 0, 0, 512, 128, (150, 30, 25), (240, 230, 210), 'MARKET', 96); sg('pharmacy', 512, 0, 512, 128, (20, 95, 60), (235, 240, 230), '+ PHARMACY', 74); sg('diner', 0, 128, 512, 128, (25, 60, 95), (245, 215, 120), "RUBY'S DINER", 66); sg('hardware', 512, 128, 512, 128, (175, 120, 25), (25, 22, 18), 'HARDWARE', 82); sg('police', 0, 256, 512, 128, (28, 38, 70), (230, 230, 230), 'POLICE', 98); sg('hotel', 512, 256, 512, 128, (70, 25, 30), (240, 205, 140), 'HOTEL ASHFORD', 58)
sg('clinic', 0, 384, 512, 128, (225, 225, 220), (165, 30, 30), '+ CITY CLINIC', 66); sg('gas', 512, 384, 512, 128, (190, 65, 25), (245, 240, 225), 'KESSLER GAS', 70); sg('welcome', 0, 512, 512, 192, (25, 80, 50), (235, 235, 225), 'ASHFORD\nPOP. 0', 72, (235, 235, 225)); sg('warning', 512, 512, 256, 192, (215, 170, 25), (20, 20, 20), 'WARNING\nINFECTED\nZONE', 46, (20, 20, 20)); sg('keepout', 768, 512, 256, 192, (225, 222, 212), (165, 25, 20), 'KEEP OUT\nMILITARY\nAREA', 44, (165, 25, 20))
sg('fort', 0, 704, 512, 160, (62, 68, 48), (225, 220, 195), 'FORT RAVEN\nCHECKPOINT', 60, (225, 220, 195)); sg('evac', 512, 704, 512, 160, (230, 228, 220), (30, 30, 30), 'EVACUATION\nPOINT  >>>', 62); sg('arms', 0, 864, 256, 160, (45, 42, 36), (225, 150, 50), 'ARMS\n& AMMO', 58); sg('medic', 256, 864, 256, 160, (228, 226, 220), (165, 30, 30), '+\nMEDIC', 58); sg('kessler', 512, 864, 512, 160, (60, 74, 84), (225, 225, 220), 'KESSLER\nINDUSTRIES', 62)
a = np.asarray(S, np.float32) / 255; big = np.kron(fb(9, 6), np.ones((2, 2)))[..., None]; r2 = np.kron(np.clip((fb(11, 5) - .52) * 9, 0, 1), np.ones((2, 2)))[..., None]; ru = np.kron(rust, np.ones((2, 2, 1))); a = a * (.55 + .55 * big); a = a * (1 - r2) + ru * .75 * r2; files['signs'] = webp(a, 88)
write_pak(f'{OUT}/props.bin', files, props=props, metals=layers, signs=signs, tiles=len(TM))
