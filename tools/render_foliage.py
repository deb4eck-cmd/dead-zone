"""Renders one photoscanned plant into an albedo sprite (+alpha) and a normal sprite.
usage: render_foliage.py src.gltf outprefix W H [obj=regex] [mat=regex to drop] [view=side|top] [crop=u0,v0,u1,v1]"""
import bpy, sys, re, os, math
from mathutils import Vector
src, out, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
opt = dict(a.split('=', 1) for a in sys.argv[5:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
objs = [o for o in sc.objects if o.type == 'MESH']
if 'idx' in opt:
    keep = sorted(objs, key=lambda o: o.name)[int(opt['idx'])]
    for o in objs: o.hide_render = o is not keep
    objs = [keep]
if 'obj' in opt:
    for o in objs:
        if not re.search(opt['obj'], o.name): o.hide_render = True
    objs = [o for o in objs if not o.hide_render]
if opt.get('gather'):   # stack several clumps at the origin
    for i, o in enumerate(objs): o.location = (math.sin(i * 2.4) * float(opt['gather']), math.cos(i * 2.4) * float(opt['gather']), 0)
for m in bpy.data.materials:
    if not m.use_nodes: continue
    nt = m.node_tree; b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); o = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not b or not o: continue
    e = nt.nodes.new('ShaderNodeEmission')
    if 'mat' in opt and re.search(opt['mat'], m.name): e = nt.nodes.new('ShaderNodeBsdfTransparent')
    else:
        mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = .8
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.samples = 4; ao.inputs['Distance'].default_value = float(opt.get('ao', .4))
        l = b.inputs['Base Color'].links
        if l: nt.links.new(l[0].from_socket, mul.inputs[6])
        nt.links.new(ao.outputs['AO'], mul.inputs[7]); nt.links.new(mul.outputs[2], e.inputs[0])
    nt.links.new(e.outputs[0], o.inputs[0])
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)]); c = (lo + hi) / 2
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
cam.type = 'ORTHO'; cam.clip_end = 1000
if opt.get('view') == 'top': co.location = c + Vector((0, 0, 50)); w, h = hi.x - lo.x, hi.y - lo.y
else: co.location = c + Vector((0, -50, 0)); co.rotation_euler = (math.pi / 2, 0, 0); w, h = hi.x - lo.x, hi.z - lo.z
if 'crop' in opt:
    u0, v0, u1, v1 = map(float, opt['crop'].split(','))
    dx, dy = ((u0 + u1) / 2 - .5) * w, ((v0 + v1) / 2 - .5) * h
    co.location += Vector((dx, dy, 0)) if opt.get('view') == 'top' else Vector((dx, 0, dy)); w *= u1 - u0; h *= v1 - v0
cam.ortho_scale = max(w * 1.02, h * 1.02 * W / H) if W >= H else max(h * 1.02, w * 1.02 * H / W)
print('SIZE', os.path.basename(out), round(w, 2), round(h, 2), 'ortho', round(cam.ortho_scale, 2))
if W >= H: vw = cam.ortho_scale; vh = vw * H / W
else: vh = cam.ortho_scale; vw = vh * W / H
if opt.get('view') != 'top': co.location.z += (vh - h) / 2 - .005 * h    # plant base sits on the bottom edge
r = sc.render; r.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = False; sc.cycles.transparent_max_bounces = 16; sc.cycles.max_bounces = 0
r.film_transparent = True; r.resolution_x = W; r.resolution_y = H; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
r.threads_mode = 'FIXED'; r.threads = 2
sc.view_settings.view_transform = 'Standard'
r.filepath = out + '_a.png'; bpy.ops.render.render(write_still=True)
n = bpy.data.materials.new('n'); n.use_nodes = True; nt = n.node_tree; nt.nodes.clear()
g = nt.nodes.new('ShaderNodeNewGeometry'); vt = nt.nodes.new('ShaderNodeVectorTransform'); vt.vector_type = 'NORMAL'; vt.convert_from = 'WORLD'; vt.convert_to = 'CAMERA'
ma = nt.nodes.new('ShaderNodeVectorMath'); ma.operation = 'MULTIPLY_ADD'; ma.inputs[1].default_value = (.5, .5, -.5); ma.inputs[2].default_value = (.5, .5, .5)
e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(g.outputs['Normal'], vt.inputs[0]); nt.links.new(vt.outputs[0], ma.inputs[0]); nt.links.new(ma.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o.inputs[0])
if 'mat' not in opt: sc.view_layers[0].material_override = n
sc.view_settings.view_transform = 'Raw'
if 'mat' not in opt: r.filepath = out + '_n.png'; bpy.ops.render.render(write_still=True)
