"""Tiling surface textures -> assets/tiles.bin.
Each layer: albedo webp (AO multiplied in) + packed jpeg (R=nx, G=ny, B=roughness)."""
import sys, io, os, numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from pak import write_pak
SRC, OUT = sys.argv[1], sys.argv[2]

# name: (source folder, metres per repeat, metalness, options)
LAYERS = [
 ('grass',     'leafy_grass', 2.2, 0, dict(gain=.62, sat=.75)),
 ('moss',      'forrest_ground_01', 2.4, 0, dict(gain=.55, sat=.75)),
 ('forest',    'forest_ground_04', 2.4, 0, dict(gain=.8)),
 ('mud',       'mud_forest', 2.6, 0, dict(gain=1.0)),
 ('gravel',    'gravel_floor_02', 2.0, 0, dict(gain=.62)),
 ('asphalt',   'Asphalt026C', 3.2, 0, dict(gain=.95)),
 ('pavement',  'concrete_pavement', 2.0, 0, dict(gain=.72)),
 ('rubble',    'concrete_debris', 2.4, 0, dict(gain=.72)),
 ('concrete',  'concrete_wall_008', 3.0, 0, dict(gain=.85, sat=.6)),
 ('cracked',   'cracked_concrete', 2.4, 0, dict(gain=.7, sat=.7)),
 ('floorconc', 'garage_floor', 3.0, 0, dict(gain=.75)),
 ('brickred',  'red_brick_03', 1.6, 0, dict(gain=1.1, sat=.85)),
 ('brickfac',  'factory_brick', 1.8, 0, dict(gain=.72, sat=.8)),
 ('brickruin', 'red_brick_plaster_patch_02', 2.2, 0, dict(gain=.85, sat=.8)),
 ('plasterbr', 'rough_plaster_broken', 3.0, 0, dict(gain=.72, sat=.7)),
 ('plasterpl', 'worn_plaster_wall', 3.0, 0, dict(gain=.8)),
 ('paintpeel', 'peeling_painted_wall', 2.6, 0, dict(gain=1, sat=.0)),
 ('plaster',   'plastered_wall_04', 2.6, 0, dict(gain=.9, sat=.4)),
 ('corrugate', 'corrugated_iron_02', 2.0, .35, dict(gain=1.5)),
 ('rustcorr',  'rusty_corrugated_iron', 2.0, .25, dict(gain=1)),
 ('container', 'container_side', 2.4, .25, dict(gain=1.25, sat=0)),
 ('rust',      'rusty_metal_02', 2.0, .35, dict(gain=.8)),
 ('metalgreen','green_metal_rust', 2.0, .3, dict(gain=1)),
 ('carpaint',  'blue_metal_plate', 2.5, .12, dict(gain=5.5, sat=0, blur=2)),
 ('metalplate','metal_plate_02', 1.6, .5, dict(gain=1.9, sat=.15)),
 ('roofclay',  'clay_roof_tiles_02', 2.4, 0, dict(gain=.6, sat=.7)),
 ('roofgrey',  'grey_roof_01', 2.6, 0, dict(gain=.85)),
 ('siding',    'weathered_plank_siding', 2.2, 0, dict(gain=1.35, sat=.35)),
 ('planks',    'weathered_planks', 1.8, 0, dict(gain=1.7, sat=.85)),
 ('woodfloor', 'old_wooden_floor_02', 2.0, 0, dict(gain=1.8, sat=.85)),
 ('plywood',   'plywood', 1.8, 0, dict(gain=.72)),
 ('tilefloor', 'worn_tile_floor', 2.2, 0, dict(gain=1.1)),
 ('bark',      'pine_bark', 1.2, 0, dict(gain=.9)),
 ('hessian',   'hessian_230', .7, 0, dict(gain=.75)),
 ('cloth',     'rough_linen', .8, 0, dict(gain=1.3, sat=0)),
 ('shutter',   'painted_metal_shutter', 1.6, .4, dict(gain=.95)),
 ('bitumen',   'hangar_concrete_floor', 3.0, 0, dict(gain=1.0)),
]
def find(folder, *keys):
    r = []
    for d, _, fs in os.walk(os.path.join(SRC, folder)):
        for f in fs:
            if any(k in f for k in keys) and f.endswith('.jpg'): r.append(os.path.join(d, f))
    return r[0] if r else None
def load(p, mode, s=1024): return np.asarray(Image.open(p).convert(mode).resize((s, s), Image.LANCZOS), np.float32) / 255
def bake(L):
    name, folder, scale, metal, o = L
    d = load(find(folder, '_diff_', '_Color'), 'RGB'); n = load(find(folder, '_nor_gl_', '_NormalGL'), 'RGB')
    r = load(find(folder, '_rough_', '_Roughness'), 'L'); ap = find(folder, '_ao_', '_AmbientOcclusion')
    ao = load(ap, 'L') if ap else np.ones_like(r)
    lin = d ** 2.2; lum = (lin @ np.array([.2126, .7152, .0722], np.float32))[..., None]
    lin = lum + (lin - lum) * o.get('sat', 1)
    lin *= o.get('gain', 1) * (.45 + .55 * ao[..., None])
    a = (np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)
    p = (np.stack([n[..., 0], n[..., 1], r], -1) * 255 + .5).astype(np.uint8)
    A, P = io.BytesIO(), io.BytesIO()
    Image.fromarray(a).save(A, 'WEBP', quality=72, method=6)
    Image.fromarray(p).resize((512, 512), Image.LANCZOS).save(P, 'JPEG', quality=80, subsampling=0)
    avg = [round(float(x), 4) for x in np.clip(lin, 0, 1).reshape(-1, 3).mean(0)]
    return name, A.getvalue(), P.getvalue(), dict(name=name, scale=scale, metal=metal, avg=avg)
if __name__ == '__main__':
    files, meta = {}, []
    with ProcessPoolExecutor(4) as ex:
        for i, (n, a, p, m) in enumerate(ex.map(bake, LAYERS)):
            files[f'a{i}'] = a; files[f'n{i}'] = p; meta.append(m); print(n, len(a) // 1024, len(p) // 1024)
    write_pak(os.path.join(OUT, 'tiles.bin'), files, layers=meta)
