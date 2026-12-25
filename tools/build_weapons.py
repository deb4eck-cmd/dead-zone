"""Weapons + attachments -> weapons.bin. Game frame for every mesh: right=+X, up=+Y, muzzle=-Z, origin = centre of the firing grip."""
import sys, os, glob, math, pickle, numpy as np, bpy
sys.path.insert(0, os.path.dirname(__file__)); from hslib import *; from pak import write_pak
SRC, CH, OUT = [os.path.abspath(a) for a in sys.argv[1:4]]
files, meta = {}, {}
def load_img(p, S, mode='RGB'): return np.asarray(Image.open(p).convert(mode).resize((S, S), Image.LANCZOS), np.float32) / 255
def tex(name, a, n, r, m, S=1024):
    files[name + '.a'] = webp(a, 90); files[name + '.n'] = jpeg(np.dstack([n[..., 0], n[..., 1], r])); files[name + '.m'] = jpeg(np.asarray(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).resize((512, 512))) / 255.)
def frame(fwd):  # source axes -> game (x right, y up, z back)
    return np.array({'y': [[1, 0, 0], [0, 0, 1], [0, -1, 0]], 'x': [[0, -1, 0], [0, 0, 1], [-1, 0, 0]]}[fwd], float)
def add(w, part, meshes):
    co, no, uv = (np.vstack([m[k] for m in meshes]) for k in ('co', 'no', 'uv')); m = index(co, no, uv); b, s = pack_mesh(m); files[f'{w}/{part}'] = b; return s
def weapon(name, fwd, grip, parts, tx, A, **kw):
    """grip/anchors as (forward, up[, right]) in source units; parts: {name: [mesh dicts in source frame]}"""
    F = frame(fwd); g = np.array([0, grip[1], -grip[0]]); P = {}
    for k, ms in parts.items(): P[k] = add(name, k, [dict(co=m['co'] @ F.T - g, no=m['no'] @ F.T, uv=m['uv']) for m in ms])
    an = {k: [round(v[2] if len(v) > 2 else 0, 4), round(v[1] - grip[1], 4), round(-(v[0] - grip[0]), 4)] for k, v in A.items()}
    meta[name] = dict(tex=tx, parts=P, a=an, **kw); print(name, {k: v[1] // 3 for k, v in P.items()}, an)
def sel(m, f):
    c = m['co'].reshape(-1, 3, 3).mean(1); k = np.repeat(f(c), 3); return {q: v[k] for q, v in m.items()}
def dec(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris: d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n
    return o
def mv(m, d): return {**m, 'co': m['co'] + np.array(d)}
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True); m_ch.clear()
CP = lambda *a: np.concatenate(a)

# ---------------------------------------------------------------- service pistol
reset(); bpy.ops.import_scene.gltf(filepath=f'{SRC}/ph/service_pistol/1k/service_pistol_1k.gltf'); bpy.context.view_layer.update(); O = bpy.data.objects; q = lambda n, t=99999: grid(dec(O['service_pistol_' + n], t))
fr = q('pistol_a', 4300); mag = mv(q('magazine_loaded', 1500), (.099, 0, 0)); T = f'{SRC}/ph/service_pistol/1k/textures/'; t = lambda k: glob.glob(T + f'*{k}*')[0]
arm = load_img(t('arm'), 1024); tex('pistol', load_img(t('diff'), 1024), load_img(t('nor'), 1024), arm[..., 1], arm[..., 2])
ext = {**mag, 'co': mag['co'].copy()}; z = ext['co'][:, 2]; k = np.clip((-.02 - z) / .03, 0, 1); ext['co'] += np.column_stack([-.0085 * k, 0 * k, -.034 * k])
weapon('pistol', 'x', (-.004, .004), dict(body=[sel(fr, lambda c: c[:, 0] < .1075)], barrel=[sel(fr, lambda c: c[:, 0] >= .1075)], slide=[q('slide_a')], mag=[mag], magx=[ext], hammer=[q('hammer_a')], trigger=[q('trigger_a')]), 'pistol',
       dict(cut=(.106, .064), muzzle=(.174, .064), sight=(-.03, .0795), front=(.166, .0795), rail=(.0, .0785), under=(.085, .044), light=(.085, .041), eject=(.045, .072, .012), support=(-.004, -.012), mag=(-.012, -.05), hammer=(-.028, .052), trigger=(.052, .042)), travel=.032, lean=14, r=.0075, magdir=[0, -.97, .24])
# ---------------------------------------------------------------- casing for ejection + sniper
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{SRC}/ph/bolt_action_rifle_7_62/1k/bolt_action_rifle_7_62_1k.gltf'); bpy.context.view_layer.update(); O = bpy.data.objects; q = lambda n, t=99999: grid(dec(O['bolt_action_rifle_7_62' + n], t))
T = f'{SRC}/ph/bolt_action_rifle_7_62/1k/textures/'; print(os.listdir(T)); t = lambda k, a=False: [p for p in glob.glob(T + f'*{k}*') if ('acces' in p) == a][0]
A2 = [np.concatenate([load_img(t(k), 1024), load_img(t(k, True), 1024)[::2, ::2].repeat(1, 0)] if False else [load_img(t(k), 1024), load_img(t(k, True), 1024)], 1) for k in ('diff', 'nor', 'arm')]   # rifle left, accessories right (2048 x 1024)
files['sniper.a'] = webp(A2[0], 90); files['sniper.n'] = jpeg(np.dstack([A2[1][..., 0], A2[1][..., 1], A2[2][..., 1]])); files['sniper.m'] = jpeg(A2[2][::2, ::2, 2])
half = lambda m, r: {**m, 'uv': np.column_stack([(m['uv'][:, 0] % 1) * .5 + r * .5, m['uv'][:, 1]])}
b = half(q(''), 0); inmag = lambda c: (c[:, 0] > -.245) & (c[:, 0] < -.155) & (c[:, 2] < -.001) & (c[:, 2] > -.045)
sc = q('_scope', 3200); glass = sc['mat'] == 1; g = lambda m, k: {a: v[k] for a, v in m.items()}
mag = sel(b, inmag); ext = {**mag, 'co': mag['co'] + np.outer(np.clip((-.012 - mag['co'][:, 2]) / .01, 0, 1), [0, 0, -.03])}
weapon('sniper', 'x', (-.325, .017), dict(body=[sel(b, lambda c: ~inmag(c) & (c[:, 0] < .5)), half(q('_wrap', 1100), 1)], barrel=[sel(b, lambda c: ~inmag(c) & (c[:, 0] >= .5))], mag=[mag], magx=[ext], bolt=[half(q('_bolt_a', 1500), 0)], striker=[half(q('_bolt_b', 700), 0)], trigger=[half(q('_trigger'), 0)], optic=[half(g(sc, ~glass), 1)], opticglass=[half(g(sc, glass), 1)], round=[half(mv(q('_bullet_54mm', 300), (0, 0, 0)), 0)]), 'sniper',
       dict(cut=(.5, .0525), muzzle=(.596, .0525), sight=(-.02, .082), front=(.572, .0785), rail=(-.21, .064), under=(.05, .013), light=(.09, .035), eject=(-.2, .058, .012), support=(-.03, .012), mag=(-.2, -.04), bolt=(-.215, .0525), scope=(-.207, .081), trigger=(-.288, .004), round=(-.2, -.054)), travel=.075, lean=38, r=.0078, magdir=[0, -1, 0])
# ---------------------------------------------------------------- AKM
bpy.ops.wm.open_mainfile(filepath=f'{SRC}/oga/akm/akm54.blend'); 
for o in list(bpy.data.objects):
    if o.name != 'AKM': bpy.data.objects.remove(o)
im = {}
for i in bpy.data.images:
    if i.name.startswith('Material_'): a = np.zeros(i.size[0] * i.size[1] * 4, np.float32); i.pixels.foreach_get(a); a = a.reshape(i.size[1], i.size[0], 4)[::-1, :, :3]; k = i.size[0] // 1024; im[i.name[9:-4]] = a.reshape(1024, k, 1024, k, 3).mean((1, 3))
tex('akm', im['BaseColor'], im['Normal'], im['Roughness'][..., 0], im['Metallic'][..., 0]); 
o = bpy.data.objects['AKM']; o.hide_set(False); active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.update(); P = {k: [] for k in ('body', 'mag', 'slide', 'barrel', 'trigger')}
for o in bpy.context.selected_objects:
    m = grid(o); c = m['co']; lo, hi = c.min(0), c.max(0)
    if lo[2] < -.2: P['mag'].append(m)
    elif lo[1] > .443: P['barrel'].append(m)
    elif abs(hi[0] - .036) < .002 and lo[1] < -.05: P['slide'].append(m)
    elif abs(lo[1] + .143) < .002 and abs(lo[2] + .064) < .002: P['trigger'].append(m)
    else: P['body'].append(m)
mg = P['mag'][0]; e = {**mg, 'co': mg['co'].copy()}; k = np.clip((-.06 - e['co'][:, 2]) / .16, 0, 1) ** 1.2; e['co'] += np.column_stack([0 * k, .05 * k, -.052 * k]); P['magx'] = [e]
weapon('akm', 'y', (-.194, -.088), P, 'akm', dict(cut=(.445, 0), muzzle=(.49, 0), sight=(.03, .0505), front=(.437, .0505), rail=(-.09, .048), under=(.15, -.04), light=(.21, -.012), eject=(-.02, .025, .018), support=(.135, -.022), mag=(.0, -.05), trigger=(-.13, -.035)), travel=.075, lean=18, r=.009, magdir=[0, -.9, -.42])
# ---------------------------------------------------------------- M4A1 and the AR-9 built from its parts
bpy.ops.wm.read_factory_settings(use_empty=True); D = f'{SRC}/oga/m4a1-assault-rifle/m4a1_0/M4A1/'; bpy.ops.import_scene.fbx(filepath=D + 'M4A1.fbx'); bpy.context.view_layer.update()
I = lambda k: load_img(D + f'M4A1_{k}.png', 1024); n = I('Normal'); tex('m4', I('Base_Color'), n, I('Roughness')[..., 0], I('Metallic')[..., 0])
M = {o.name: grid(o) for o in bpy.data.objects if o.type == 'MESH'}; bar = M['Barrel']; irons = [M[k] for k in ('Sight', 'Sight_2', 'Switch1', 'Switch2')]; low = [M[k] for k in ('Base', 'Ejector_Lid', 'Firemode_Selector')]
ax = np.array([0, .20, -.98]); mg = M['Magazine']
def longer(m, d, at=-.09, over=.05): return {**m, 'co': m['co'] + np.outer(np.clip((at - m['co'][:, 2]) / over, 0, 1), d)}
AN = dict(cut=(.362, .0215), muzzle=(.536, .0215), sight=(-.069, .0735), front=(.335, .0735), rail=(.02, .049), under=(.19, -.011), light=(.255, .021), eject=(.04, .024, .015), support=(.2, -.006), mag=(.055, -.09), trigger=(-.027, -.028))
weapon('m4', 'y', (-.087, -.078), dict(body=low + [M['Stock'], sel(bar, lambda c: c[:, 1] < .362)], barrel=[sel(bar, lambda c: c[:, 1] >= .362)], mag=[mg], magx=[longer(mg, (0, .017, -.062))], slide=[M['Ejector_2']], charge=[M['Charging_Handle']], irons=irons, trigger=[M['Trigger']]), 'm4', AN, travel=.055, lean=25, r=.0085, magdir=[0, -.98, -.2])
def sq(m):  # compress the handguard + front sight: 0.1..0.362 -> 0.1..0.265
    c = m['co'].copy(); y = c[:, 1]; c[:, 1] = np.where(y > .3, y - .097, .1 + (y - .1) * .515); return {**m, 'co': c}
def thin(m): c = m['co'].copy(); c[:, 1] = .06 + (c[:, 1] - .06 - (-.03 - c[:, 2]) * .2) * .52; c[:, 0] *= .92; c[:, 2] = np.where(c[:, 2] < -.05, c[:, 2] * 1.12 + .006, c[:, 2]); return {**m, 'co': c}
S = sel(bar, lambda c: c[:, 1] < .362); hg = sq({k: v[np.repeat(S['co'].reshape(-1, 3, 3)[:, :, 1].min(1) >= .0999, 3)] for k, v in S.items()}); rest = sel(S, lambda c: np.zeros(len(c), bool)); bb = sel(bar, lambda c: c[:, 1] >= .362)
bb = {**bb, 'co': np.column_stack([bb['co'][:, 0], .265 + (bb['co'][:, 1] - .362) * np.where(bb['co'][:, 1] < .49, .25, .25) + np.where(bb['co'][:, 1] > .49, (bb['co'][:, 1] - .49) * .75, 0), bb['co'][:, 2]])}; tm = thin(mg)
end = bb['co'][:, 1].max()
weapon('smg', 'y', (-.087, -.078), dict(body=low + [mv(M['Stock'], (0, .055, 0)), hg], barrel=[bb], mag=[tm], magx=[longer(tm, (0, 0, -.07))], slide=[M['Ejector_2']], charge=[M['Charging_Handle']], irons=irons, trigger=[M['Trigger']]), 'm4', {**AN, 'cut': (.265, .0215), 'muzzle': (float(end), .0215), 'front': (.24, .0735), 'under': (.15, -.011), 'light': (.175, .021), 'support': (.152, -.006), 'mag': (.055, -.1)}, travel=.045, lean=25, r=.0085, magdir=[0, -1, 0], tint=[1.25, 1.2, 1.0])

# ---------------------------------------------------------------- shotgun + attachments, baked into one atlas
bpy.ops.wm.open_mainfile(filepath=f'{SRC}/oga/shotgun-1/Shotgun_2/Shotgun.blend'); m_ch.clear()
for o in list(bpy.data.objects):
    if o.name != 'Cube': bpy.data.objects.remove(o)
blk = material('blk', (.030, .031, .034), .46, .85); steel = material('steel', (.20, .20, .205), .36, 1, wear=(.5, .5, .5)); poly = material('poly', (.030, .031, .030), .72, 0, wear=(.09, .09, .088), wear_amt=.5, bump=.35); fde = material('fde', (.21, .155, .095), .68, 0, wear=(.33, .26, .18), wear_amt=.45, bump=.3)
rub = material('rub', (.018, .018, .018), .9, 0, wear=(.05, .05, .05), bump=.5); wood = material('wood', (.20, .085, .032), .42, 0, wear=(.33, .2, .1), wear_amt=.5, wood=True); brass = material('brass', (.62, .40, .14), .3, 1, wear=(.8, .6, .3)); red = material('red', (.42, .03, .02), .5, 0, wear=(.55, .2, .15)); lens = material('lens', (.02, .03, .045), .06, .3, wear_amt=0, dirt=.1, bump=0)
cop = material('cop', (.55, .25, .12), .35, 1, wear=(.7, .4, .25))
o = bpy.data.objects['Cube']; active(o); o.hide_set(False); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o.data.materials.clear(); [o.data.materials.append(m) for m in (blk, wood)]
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
R = {}
G = lambda *p: (p[2] if len(p) > 2 else 0, p[1] - .030, -(p[0] + .325))      # source (fwd, up, right) -> game
SG = {'Cube': 'body', 'Cube.006': 'body', 'Cube.003': 'body', 'Cube.009': 'body', 'Cube.007': 'trigger', 'Cube.001': 'slide', 'Cube.008': 'slide', 'Cube.004': 'barrel', 'Cube.002': 'barrel', 'Cube.005': 'barrel'}
buckets = {}
for o in list(bpy.data.objects):
    me = o.data; F = frame('y'); 
    for v in me.vertices: c = F @ np.array(v.co) - [0, .030, .325]; v.co = c
    if o.name == 'Cube.004': pass
    b = o.modifiers.new('b', 'BEVEL'); b.width = .0035 if o.name == 'Cube.001' else .0012 if o.name in ('Cube', 'Cube.006') else .0003; b.segments = 2; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(28)
    buckets.setdefault(SG[o.name], []).append(o)
s2 = buckets['slide']; [s2.append(box((.0425, .0022, .004), G(.02 + k * .013, .030 + .0, 0), wood, .0008)) for k in range(16)]
s2.append(box((.004, .017, .066), G(-.115, .074, .0212), steel, .0008)); s2.append(box((.0025, .0035, .012), G(-.075, .067, .0235), steel, .0006))
buckets['body'] += [box((.003, .022, .075), G(-.112, .074, .0202), blk, .0006), lathe([(0, .0045), (.044, .0045)], G(-.265, .043, -.022), steel, 10, rot=(0, 90, 0))]
bb = buckets.pop('barrel'); full = join(bb, 'sg_barrel')
def cutz(ob, z, keep):  # split barrel at the pump end
    d = ob.copy(); d.data = ob.data.copy(); link(d); bm = bmesh.new(); bm.from_mesh(d.data); r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_outer=keep == 'far', clear_inner=keep == 'near')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary]); bm.to_mesh(d.data); bm.free(); return d
ZC = -(.30 + .325); buckets['body'].append(cutz(full, ZC, 'near')); far = cutz(full, ZC, 'far'); bpy.data.objects.remove(full); buckets['barrel'] = [far]
for k, v in buckets.items(): R['shotgun/' + k] = join(v, 'sg_' + k)
R['shotgun/magx'] = join([lathe([(0, .0125), (-.17, .0125), (-.178, .0148), (-.2, .0148), (-.204, .012)], G(.238, .0535), blk, 18, bevel=.0008), box((.012, .038, .014), G(.40, .072), blk, .002)], 'sg_magx')
R['shotgun/railpiece'] = join(rail(.11, G(-.13, .1175), blk), 'sg_rail')
R['shotgun/shell'] = join([lathe([(0, .0101), (.016, .0101)], (0, 0, 0), brass, 14, bevel=.0008), lathe([(.016, .0098), (.062, .0098), (.064, .0085)], (0, 0, 0), red, 14)], 'shell')
R['x/rail'] = join(rail(.10, (0, 0, 0), blk) + [box((.004, .05, .05), (-.0155, -.03, 0), blk, .001), box((.014, .006, .05), (-.0095, -.0075, 0), blk, .001)], 'rail')      # side mount for the AKM
R['x/railflat'] = join(rail(.05, (0, 0, 0), blk), 'railflat')
R['x/case'] = join([lathe([(0, .0048), (.0015, .0048), (.002, .0041), (.003, .0048), (.032, .0045), (.036, .0032), (.044, .0032)], (0, 0, 0), brass, 10)], 'case')
R['x/case9'] = join([lathe([(0, .0049), (.0015, .0049), (.002, .0042), (.003, .0048), (.019, .0047)], (0, 0, 0), brass, 10)], 'case9')
# red dot: micro sight on a riser
R['x/reddot'] = join([box((.024, .010, .040), (0, .005, 0), blk, .0015), box((.017, .012, .030), (0, .014, 0), blk, .0015), tube(.0118, .0150, -.026, .026, (0, .033, 0), blk, 32), tube(.0135, .0160, -.031, -.023, (0, .033, 0), rub, 32), tube(.0125, .0160, .024, .031, (0, .033, 0), rub, 32), lathe([(0, .0075), (.006, .0075), (.007, .0065)], (.014, .035, .004), blk, 16, rot=(0, 90, 0)), lathe([(0, .0065), (.005, .0065)], (0, .047, -.004), blk, 16, rot=(-90, 0, 0)), lathe([(0, .004), (.005, .004)], (.0115, .006, .01), steel, 6, rot=(0, 90, 0))], 'reddot')
# holographic sight with hood
R['x/holo'] = join([box((.030, .011, .075), (0, .0055, .002), blk, .0015), box((.034, .014, .052), (0, .0165, .012), blk, .002), prism([(-.030, .010), (.012, .010), (.006, .054), (-.026, .054)], .0035, (.0195, 0, 0), blk, .001), prism([(-.030, .010), (.012, .010), (.006, .054), (-.026, .054)], .0035, (-.0195, 0, 0), blk, .001), box((.042, .0035, .032), (0, .054, -.010), blk, .0012), box((.040, .004, .010), (0, .0235, -.024), blk, .001), *[lathe([(0, .0042), (.004, .0042)], (x, .018, .038), rub, 12) for x in (-.008, .008)], lathe([(0, .0055), (.006, .0055)], (-.017, .007, .02), steel, 8, rot=(0, -90, 0))], 'holo')
# 4x prism scope
R['x/scope4'] = join([box((.022, .010, .070), (0, .005, 0), blk, .0015), prism([(-.040, .008), (.042, .008), (.050, .020), (.040, .024), (-.045, .024), (-.05, .02)], .026, (0, 0, 0), blk, .002), lathe([(-.075, .0175), (-.052, .0175), (-.030, .0150), (.040, .0150), (.055, .0165), (.068, .0165)], (0, .036, 0), blk, 28, bevel=.0006), tube(.0145, .0190, -.082, -.072, (0, .036, 0), rub, 28), tube(.0125, .0180, .064, .078, (0, .036, 0), rub, 28), box((.026, .024, .060), (0, .032, .005), blk, .003), lathe([(0, .0075), (.009, .0075)], (0, .050, .0), blk, 14, rot=(-90, 0, 0)), lathe([(0, .0075), (.009, .0075)], (.013, .036, 0), blk, 14, rot=(0, 90, 0)), box((.004, .003, .060), (0, .0525, -.035), red, .001), lathe([(0, .0142), (.001, .0142)], (0, .036, -.0765), lens, 24), lathe([(0, .0122), (.001, .0122)], (0, .036, .0690), lens, 24)], 'scope4')
# 8x sniper scope
ring = lambda z: [tube(.0150, .0195, -.007, .007, (0, .040, z), blk, 24), box((.020, .026, .014), (0, .013, z), blk, .0015), box((.007, .010, .012), (.0185, .040, z), blk, .001)]
R['x/scope8'] = join([lathe([(-.185, .0265), (-.125, .0265), (-.095, .0150), (.075, .0150), (.100, .0195), (.150, .0195)], (0, .040, 0), blk, 32, bevel=.0008), tube(.0230, .0285, -.192, -.180, (0, .040, 0), rub, 32), tube(.0155, .0215, .144, .162, (0, .040, 0), rub, 32), *ring(-.055), *ring(.045), lathe([(0, .0125), (.012, .0125), (.013, .0095), (.024, .0095)], (0, .053, -.005), blk, 20, rot=(-90, 0, 0), bevel=.0006), lathe([(0, .0125), (.012, .0125), (.013, .0095), (.024, .0095)], (.013, .040, -.005), blk, 20, rot=(0, 90, 0), bevel=.0006), tube(.0150, .0205, .080, .094, (0, .040, 0), rub, 20), lathe([(0, .0228), (.001, .0228)], (0, .040, -.183), lens, 24), lathe([(0, .0152), (.001, .0152)], (0, .040, .150), lens, 24)], 'scope8')
# muzzle devices
R['x/suppressor'] = join([lathe([(.012, .0125), (0, .0125), (-.002, .0195), (-.165, .0195), (-.169, .0175)], (0, 0, 0), blk, 28, bevel=.0006), *[tube(.0190, .0202, -z - .003, -z, (0, 0, 0), steel, 28) for z in (.018, .152)], tube(.0052, .0150, -.171, -.168, (0, 0, 0), blk, 24)], 'supp')
R['x/suppressor9'] = join([lathe([(.006, .0105), (0, .0105), (-.002, .0155), (-.122, .0155), (-.125, .0140)], (0, 0, 0), blk, 26, bevel=.0006), tube(.0050, .0125, -.1265, -.124, (0, 0, 0), blk, 22), tube(.0150, .0163, -.024, -.012, (0, 0, 0), rub, 26)], 'supp9')
br = [lathe([(.010, .0115), (-.012, .0115), (-.014, .0145), (-.062, .0145), (-.064, .013)], (0, 0, 0), steel, 24, bevel=.0005)]; br += [box((.0300, .0110, .0065), (0, 0, -.024 - k * .013), blk, .0008) for k in range(3)] + [box((.007, .004, .0065), (0, .0135, -.024 - k * .013), blk, .0006) for k in range(3)]
R['x/brake'] = join(br, 'brake')
# barrels (unit length 0.2 m from the cut; the game places the muzzle at their tip)
R['x/barrel_long'] = join([lathe([(.012, .0088), (-.050, .0088), (-.055, .0080), (-.255, .0080), (-.257, .0098), (-.288, .0098), (-.290, .0085)], (0, 0, 0), steel, 20, bevel=.0005), *[box((.0205, .0035, .004), (0, 0, -.262 - k * .007), blk, .0006) for k in range(3)]], 'blong')
fl = [lathe([(.012, .0125), (-.150, .0125), (-.155, .0095), (-.176, .0095), (-.178, .0085)], (0, 0, 0), blk, 24, bevel=.0006)] + [box((.0035, .0035, .120), (.0118 * math.cos(a), .0118 * math.sin(a), -.078), steel, .0012, rot=(0, 0, math.degrees(a))) for a in (k * math.pi / 4 for k in range(8))]
R['x/barrel_heavy'] = join(fl, 'bheavy')
R['x/barrel_short'] = join([lathe([(.012, .0088), (-.030, .0088), (-.031, .0112), (-.066, .0118), (-.070, .0100)], (0, 0, 0), blk, 20, bevel=.0006), *[box((.0245, .0035, .010), (0, 0, -.042 - k * .013), steel, .0006, rot=(0, 0, 90 * j)) for k in range(2) for j in range(2)]], 'bshort')
# fore grips
gv = [box((.024, .009, .046), (0, -.0045, 0), poly, .0015), lathe([(0, .0145), (-.012, .0160), (-.030, .0142), (-.050, .0152), (-.072, .0142), (-.088, .0165), (-.092, .0150)], (0, -.008, 0), poly, 20, rot=(-90, 0, 0), bevel=.0008)]; gv += [tube(.0140, .0160, -z - .002, -z, (0, -.008, 0), rub, 20, rot=(-90, 0, 0)) for z in (.022, .034, .046, .058, .070)]
R['x/grip_vert'] = join(gv, 'gv')
R['x/grip_angle'] = join([box((.024, .008, .110), (0, -.004, -.005), fde, .0015), prism([(-.062, -.006), (.050, -.006), (.050, -.014), (.030, -.040), (.012, -.044), (-.030, -.020), (-.060, -.011)], .027, (0, 0, 0), fde, .0045, seg=3), *[box((.0285, .0025, .004), (0, -.020 - k * .005, .022 - k * .0045), rub, .0008, rot=(35, 0, 0)) for k in range(4)]], 'ga')
# weapon light, mounted on the left side
R['x/light'] = join([box((.006, .020, .040), (.003, 0, 0), blk, .001), box((.012, .013, .026), (-.005, 0, 0), blk, .0015), lathe([(.058, .0100), (.052, .0125), (-.020, .0125), (-.030, .0165), (-.050, .0165), (-.052, .0155)], (-.019, 0, 0), blk, 24, bevel=.0006), *[tube(.0120, .0136, z, z + .002, (-.019, 0, 0), rub, 24) for z in (.0, .006, .012, .018, .024)], lathe([(0, .0142), (-.001, .0142)], (-.019, 0, -.0518), lens, 24), box((.010, .012, .008), (-.019, 0, .061), rub, .002)], 'light')
# hand-held things used by the player rig
R['x/torch'] = join([lathe([(.09, .0135), (.085, .0155), (-.045, .0155), (-.065, .0230), (-.092, .0230), (-.095, .0215)], (0, 0, 0), blk, 24, bevel=.0008), *[tube(.0150, .0168, z, z + .003, (0, 0, 0), blk, 24) for z in np.arange(-.02, .07, .008)], lathe([(0, .0205), (-.001, .0205)], (0, 0, -.0945), lens, 24)], 'torch')
R['x/syringe'] = join([lathe([(0, .0085), (.075, .0085), (.078, .006)], (0, 0, 0), poly, 16), lathe([(.02, .0089), (.055, .0089)], (0, 0, 0), red, 16), lathe([(0, .005), (-.012, .004), (-.013, .0008), (-.045, .0006)], (0, 0, 0), steel, 10), lathe([(.078, .004), (.1, .004), (.101, .009), (.105, .009)], (0, 0, 0), poly, 12)], 'syringe')
obs = list(R.values()); [smooth(o) for o in obs]; bk = bake_atlas(obs, 1536, 10); dn = lambda a: np.asarray(a)
files['kit.a'] = webp(srgb(bk['a']), 90); files['kit.n'] = jpeg(np.dstack([bk['n'][..., 0], bk['n'][..., 1], bk['r'][..., 0]])); files['kit.m'] = jpeg(bk['m'][::2, ::2, 0])
P = {k.split('/')[1]: [grid(o)] for k, o in R.items() if k[0] == 's'}; ident = {k: add('shotgun', k, v) for k, v in P.items()}
ga = lambda f, u, r=0: [r, round(u - .030, 4), round(-(f + .325), 4)]
meta['shotgun'] = dict(tex='kit', parts=ident, a=dict(cut=ga(.30, .088), muzzle=ga(.612, .088), sight=ga(-.05, .1085), front=ga(.603, .106), rail=ga(-.13, .1175), under=ga(.13, .026), light=ga(.262, .062), eject=ga(-.112, .074, .022), support=ga(.12, .034), mag=ga(-.12, .028), trigger=ga(-.233, .042)), travel=.095, lean=40, r=.0118, magdir=[0, -1, 0])
meta['x'] = dict(tex='kit', parts={k.split('/')[1]: add('x', k.split('/')[1], [grid(o)]) for k, o in R.items() if k[0] == 'x'}, a={}); print('kit', {k: v[1] // 3 for k, v in {**ident, **meta['x']['parts']}.items()})
# ---------------------------------------------------------------- melee: blade up (+Y), edge forward (-Z)
for nm, src, gz, flip, t_ in (('machete', 'machete', -.135, 1, 3000), ('crowbar', 'crowbar_01', -.17, 1, 2300), ('hatchet', 'hatchet', -.005, 1, 2600), ('bat', 'baseball_bat', -.17, 1, 1600)):
    reset(); bpy.ops.import_scene.gltf(filepath=f'{SRC}/ph/{src}/1k/{src}_1k.gltf'); bpy.context.view_layer.update(); o = [o for o in bpy.data.objects if o.type == 'MESH'][0]; m = grid(dec(o, t_)); T = f'{SRC}/ph/{src}/1k/textures/'; f = lambda k: glob.glob(T + f'*{k}*')
    F = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float); F = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], float)
    co = m['co'] @ F.T - [0, gz, 0]; S = 1024; a = load_img(f('diff')[0], S); ar = load_img((f('arm') or f('rough'))[0], S); mt = ar[..., 2] if f('arm') else (load_img(f('metal')[0], S)[..., 0] if f('metal') else np.zeros((S, S))); tex(nm, a, load_img(f('nor')[0], S), ar[..., 1], mt)
    meta[nm] = dict(tex=nm, parts=dict(body=add(nm, 'body', [dict(co=co, no=m['no'] @ F.T, uv=m['uv'] % 1.0000001)])), a=dict(tip=[0, round(float(co[:, 1].max()), 3), 0]), melee=1); print(nm, co.min(0).round(3), co.max(0).round(3))
# ---------------------------------------------------------------- first-person arms
arms = pickle.load(open(f'{CH}/arms.pk', 'rb')); files['arms.a'] = arms['tex']; files['arms.n'] = arms['nrm']; meta['arms'] = dict(tex='arms', parts={}, a={})
for k, m in arms['meshes'].items(): b, s = pack_mesh(m); files['arms/' + k] = b; meta['arms']['parts'][k] = s
write_pak(f'{OUT}/weapons.bin', files, w=meta)
