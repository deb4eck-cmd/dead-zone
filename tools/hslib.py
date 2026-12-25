"""Hard-surface helpers: primitives with bevels, procedural worn materials, Cycles baking to one atlas, mesh export."""
import bpy, bmesh, io, math, numpy as np
from mathutils import Vector, Matrix, Euler
from PIL import Image

def link(ob): bpy.context.scene.collection.objects.link(ob); return ob
def active(ob): bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob

def _finish(bm, name, mat, at, rot, bevel, seg=2, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = link(bpy.data.objects.new(name, me))
    ob.matrix_world = Matrix.Translation(at) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4(); me.materials.append(mat)
    if bevel:
        m = ob.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(40)
    return ob
def box(size, at, mat, bevel=.001, rot=(0, 0, 0), taper=None, name='box', seg=2):
    """size (x,y,z) metres; taper (sx,sy) scales the -Z end"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        if taper and v.co.z < 0: v.co.x *= taper[0]; v.co.y *= taper[1]
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    return _finish(bm, name, mat, at, rot, bevel, seg)
def lathe(prof, at, mat, n=20, rot=(0, 0, 0), bevel=0, name='lathe', caps=True):
    """prof [(z, r)...] revolved around Z"""
    bm = bmesh.new(); rings = []
    for z, r in prof: rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * math.pi * k / n for k in range(n))])
    for a, b in zip(rings, rings[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    if caps:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return _finish(bm, name, mat, at, rot, bevel)
def tube(r0, r1, z0, z1, at, mat, n=24, rot=(0, 0, 0), name='tube'):
    """hollow cylinder, open both ends"""
    bm = bmesh.new(); R = []
    c = .0008
    for z, r in ((z0, r0), (z0, r1 - c), (z0 + c, r1), (z1 - c, r1), (z1, r1 - c), (z1, r0)): R.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * math.pi * k / n for k in range(n))])
    R.append(R[0])
    for a, b in zip(R, R[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return _finish(bm, name, mat, at, rot, 0)
def prism(pts, w, at, mat, bevel=.001, rot=(0, 0, 0), name='prism', seg=2):
    """polygon in (z,y) extruded along x, centred"""
    bm = bmesh.new(); A = [bm.verts.new((-w / 2, y, z)) for z, y in pts]; B = [bm.verts.new((w / 2, y, z)) for z, y in pts]
    bm.faces.new(A); bm.faces.new(B[::-1]); n = len(pts)
    for k in range(n): bm.faces.new((A[k], B[k], B[(k + 1) % n], A[(k + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return _finish(bm, name, mat, at, rot, bevel, seg)
def rail(length, at, mat, w=.021, rot=(0, 0, 0)):
    """picatinny rail, top at y=0, runs along z"""
    r = [box((w * .72, .006, length), (0, -.0065, 0), mat, .0006)]
    n = max(2, round(length / .010)); 
    for k in range(n): r.append(prism([(-.0028, -.0045), (.0028, -.0045), (.0028, 0), (-.0028, 0)], w, (0, 0, -length / 2 + (k + .5) * length / n), mat, .0007))
    M = Matrix.Translation(at) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    for o in r: o.matrix_world = M @ o.matrix_world
    return r
def join(obs, name):
    for o in obs:
        active(o)
        for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; return o
def smooth(ob, ang=38): active(ob); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(ang))

def material(name, col, rough, metal, wear=(.35, .34, .32), wear_amt=.6, grain=.15, scale=260, wood=False, dirt=.35, bump=.12, bevel=.0009):
    """procedural worn surface; nodes tagged so the baker can route any channel to emission"""
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; N.clear()
    def nd(ty, **k):
        n = N.new(ty)
        for a, v in k.items(): setattr(n, a, v)
        return n
    def math_(op, a, b=None, c=None, clamp=False):
        n = nd('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    def mix(f, a, b):
        n = nd('ShaderNodeMix', data_type='RGBA'); L.new(f, n.inputs[0]) if not isinstance(f, (int, float)) else setattr(n.inputs[0], 'default_value', f)
        for i, v in ((6, a), (7, b)):
            if isinstance(v, tuple): n.inputs[i].default_value = (*v, 1)
            else: L.new(v, n.inputs[i])
        return n.outputs[2]
    geo = nd('ShaderNodeNewGeometry'); pos = nd('ShaderNodeTexCoord').outputs['Object']
    def noise(s, d=4, stretch=None):
        n = nd('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = s; n.inputs['Detail'].default_value = d
        if stretch: mp = nd('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; L.new(pos, mp.inputs[0]); L.new(mp.outputs[0], n.inputs['Vector'])
        else: L.new(pos, n.inputs['Vector'])
        return n.outputs[0]
    big, fine, scr = noise(38), noise(scale * 6, 2), noise(420, 3, (1, .18, .25))
    bv = nd('ShaderNodeBevel', samples=6); bv.inputs[0].default_value = .0022
    dv = nd('ShaderNodeVectorMath', operation='DOT_PRODUCT'); L.new(bv.outputs[0], dv.inputs[0]); L.new(geo.outputs['Normal'], dv.inputs[1])
    edge = math_('MULTIPLY', math_('SUBTRACT', 1, dv.outputs['Value']), 9, clamp=True)
    ed = math_('MULTIPLY', math_('SMOOTHSTEP' if False else 'MULTIPLY', edge, math_('MULTIPLY', math_('SUBTRACT', big, .32), 4, clamp=True), clamp=True), wear_amt, clamp=True)
    sc_ = math_('MULTIPLY', math_('MULTIPLY', math_('SUBTRACT', scr, .66), 9, clamp=True), wear_amt * .45)
    w = math_('MAXIMUM', ed, sc_)
    base = tuple(col)
    if wood:
        g = noise(26, 5, (2.4, 2.4, .16)); wv = nd('ShaderNodeTexWave', wave_type='BANDS', bands_direction='Y'); wv.inputs['Scale'].default_value = 34; wv.inputs['Distortion'].default_value = 9; wv.inputs['Detail'].default_value = 3
        mp = nd('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, .12); L.new(pos, mp.inputs[0]); L.new(mp.outputs[0], wv.inputs['Vector'])
        k = math_('ADD', math_('MULTIPLY', wv.outputs[1], .55), math_('MULTIPLY', g, .5)); bc = mix(k, tuple(c * .38 for c in col), tuple(c * 1.25 for c in col))
    else: bc = mix(big, tuple(c * (1 - grain * 1.6) for c in col), tuple(c * (1 + grain * 1.6) for c in col))
    bc = mix(w, bc, tuple(wear))
    ao = nd('ShaderNodeAmbientOcclusion', samples=8); ao.inputs['Distance'].default_value = .012
    d = math_('MULTIPLY', math_('SUBTRACT', 1, ao.outputs['AO']), dirt * 1.8, clamp=True); d = math_('MAXIMUM', d, math_('MULTIPLY', math_('SUBTRACT', big, .56), dirt * 3.2, clamp=True))
    bc = mix(d, bc, (.045, .036, .027)); aoc = math_('ADD', .35, math_('MULTIPLY', ao.outputs['AO'], .65))
    mul = nd('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mul.inputs[0].default_value = 1; L.new(bc, mul.inputs[6]); L.new(aoc, mul.inputs[7]); bc = mul.outputs[2]
    r = math_('ADD', rough, math_('MULTIPLY', math_('SUBTRACT', big, .5), .35)); r = math_('ADD', r, math_('MULTIPLY', d, .3)); r = math_('SUBTRACT', r, math_('MULTIPLY', w, .22), clamp=True)
    me = math_('MULTIPLY', math_('MAXIMUM', metal, math_('MULTIPLY', w, 0 if wood or metal == 0 else 1)), math_('SUBTRACT', 1, math_('MULTIPLY', d, .8)), clamp=True)
    bp = nd('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = .001; L.new(math_('ADD', fine, math_('MULTIPLY', w, -.6)), bp.inputs['Height'])
    b2 = nd('ShaderNodeBevel', samples=6); b2.inputs[0].default_value = bevel; L.new(b2.outputs[0], bp.inputs['Normal'])
    bs = nd('ShaderNodeBsdfPrincipled'); em = nd('ShaderNodeEmission'); out = nd('ShaderNodeOutputMaterial'); L.new(bc, bs.inputs['Base Color']); L.new(r, bs.inputs['Roughness']); L.new(me, bs.inputs['Metallic']); L.new(bp.outputs[0], bs.inputs['Normal'])
    m['x'] = 1; m_ch[name] = dict(mat=m, a=bc, r=r, m=me, bs=bs, em=em, out=out); return m
m_ch = {}

def bake_atlas(obs, S=1024, samples=12):
    """smart-uv all objects into a shared atlas, bake albedo / normal / roughness / metalness"""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = obs[0]
    for o in obs:
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='u')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0015, area_weight=.2); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.002, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    res = {}
    for ch in 'anrm':
        im = bpy.data.images.new('bk_' + ch, S, S, float_buffer=True, is_data=True)
        for d in m_ch.values():
            t = d['mat'].node_tree; n = t.nodes.new('ShaderNodeTexImage'); n.image = im; t.nodes.active = n; [setattr(x, 'select', x == n) for x in t.nodes]
            if ch == 'n': t.links.new(d['bs'].outputs[0], d['out'].inputs[0])
            else: t.links.new(d[ch], d['em'].inputs[0]); t.links.new(d['em'].outputs[0], d['out'].inputs[0])
        bpy.ops.object.bake(type='NORMAL' if ch == 'n' else 'EMIT', margin=6, use_clear=True)
        a = np.zeros(S * S * 4, np.float32); im.pixels.foreach_get(a); res[ch] = a.reshape(S, S, 4)[::-1, :, :3].copy()
    return res

def grid(ob, M=None):
    """evaluated triangles -> dedup'd dict(pos,nrm,uv,idx,mat)"""
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh(); me.calc_loop_triangles(); nt = len(me.loop_triangles)
    li = np.zeros(nt * 3, int); me.loop_triangles.foreach_get('loops', li); vi = np.zeros(nt * 3, int); me.loop_triangles.foreach_get('vertices', vi); mi = np.zeros(nt, int); me.loop_triangles.foreach_get('material_index', mi)
    co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)[vi]
    no = np.zeros(len(me.loops) * 3); me.corner_normals.foreach_get('vector', no); no = no.reshape(-1, 3)[li]
    uv = np.zeros((len(vi), 2))
    if me.uv_layers: u = np.zeros(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', u); uv = u.reshape(-1, 2)[li]
    W = np.array(ob.matrix_world); co = co @ W[:3, :3].T + W[:3, 3]; R = np.linalg.inv(W[:3, :3]).T; no = no @ R.T; no /= np.linalg.norm(no, axis=1, keepdims=True) + 1e-9
    if np.linalg.det(W[:3, :3]) < 0: q = np.arange(len(co)).reshape(-1, 3)[:, ::-1].ravel(); co, no, uv = co[q], no[q], uv[q]
    ev.to_mesh_clear(); return dict(co=co, no=no, uv=uv, mat=np.repeat(mi, 3))
def index(co, no, uv, extra=None):
    cols = [np.round(co * 20000), np.round(no * 60), np.round(uv * 8192)] + ([np.round(extra)] if extra is not None else [])
    _, f, inv = np.unique(np.column_stack(cols).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    r = dict(pos=co[f], nrm=no[f], uv=uv[f], idx=inv.ravel().reshape(-1, 3)); 
    if extra is not None: r['x'] = extra[f]
    return r
def webp(a, q=88): b = io.BytesIO(); Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(b, 'WEBP', quality=q, method=6); return b.getvalue()
def jpeg(a, q=85): b = io.BytesIO(); Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(b, 'JPEG', quality=q, subsampling=0); return b.getvalue()
def srgb(a): return np.where(a < .0031308, a * 12.92, 1.055 * np.clip(a, 0, 1) ** (1 / 2.4) - .055)
def pack_mesh(m):
    """interleaving-free section blob; returns blob + [nv, ni, offsets]"""
    p = np.zeros((len(m['pos']), 3), '<f4'); p[:] = m['pos']; n = np.zeros((len(p), 4), 'i1'); n[:, :3] = np.round(np.clip(m['nrm'], -1, 1) * 127); uv = np.round(np.clip(np.column_stack([m['uv'][:, 0], 1 - m['uv'][:, 1]]), 0, 1) * 65535).astype('<u2'); ix = m['idx'].astype('<u2').ravel()
    b = p.tobytes() + n.tobytes() + uv.tobytes() + ix.tobytes(); return b, [len(p), len(ix)]
