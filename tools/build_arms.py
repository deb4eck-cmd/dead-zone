"""First-person arms: gloved hands + jacket sleeves in several grip poses.
Local frame of every mesh: origin = centre of the closed grip, -Z = where the knuckles point, +Y = thumb side."""
import sys, io, pickle, numpy as np, bpy
from PIL import Image
from mhlib import *
D, RIGS, OUT = sys.argv[1:4]
bpy.ops.wm.read_factory_settings(use_empty=True); mh = MH(D, RIGS)
g = 'male-young-averagemuscle-averageweight'; c = mh.morph({'macrodetails/caucasian-male-young': 1, f'macrodetails/universal-{g}': 1})
clo, _ = load_clo(mh, c, 'clothes', 'male_casualsuit05', 'cloth')
kids = {S: [i for i, b in enumerate(mh.bones) if b.endswith('.' + S) and (b.startswith(('wrist', 'finger', 'metacarpal')))] for S in 'LR'}
H = mh.heads(c); parts, tag = [], []
for S in 'LR':
    wr = H[mh.bi[f'wrist.{S}']]; el = H[mh.bi[f'lowerarm01.{S}']]; ax = unit(el - wr)
    d = lambda v: (v - wr) @ ax; low = [i for i, b in enumerate(mh.bones) if b.endswith('.' + S) and b.startswith(('lowerarm', 'upperarm'))] + kids[S]
    body = body_part(mh, c, [], f'{D}/skins/textures/young_lightskinned_male_diffuse.png')
    f = body.f; m = (mh.W[:, low].sum(1)[f].min(1) > .6) & (d(c)[f].max(1) < .9); body.keep(m)
    vn = np.zeros_like(c); P = c[mh.fv]; fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); fn[mh.group != list_body(mh)] = 0
    for k in range(4): np.add.at(vn, mh.fv[:, k], fn)
    body.v = c + unit(vn) * .025; body.kind = 'glove'
    sl = Part(clo.v.copy(), clo.f, clo.uv, clo.fuv, clo.W, clo.tex, clo.nrm, 'cloth'); m = (clo.W[:, low].sum(1)[clo.f].min(1) > .8) & (d(clo.v)[clo.f].max(1) < 5.2); sl.keep(m)
    parts += [body, sl]; tag += [S, S]
uvcs = pack_uv(parts, [(lambda P: np.full(len(P), 1.5)) if p.kind == 'glove' else (lambda P: np.full(len(P), .8)) for p in parts])
S2 = 2048; A, P, I, N = bake(parts, uvcs, S2); mask = I >= 0; gl = np.isin(I, [0, 2]); a = A[..., :3] ** 2.2; Pm = P / 10
def put(fn): r = np.zeros((S2, S2)); r[mask] = fn(P[mask] / 10); return r
n1, n2 = put(lambda p: fbm(p * 14, 4)), put(lambda p: fbm(p * 60, 3)); grey = (a @ [.3, .6, .1])[..., None]
weave = put(lambda p: np.sin(p[:, 0] * 2600) * np.sin(p[:, 1] * 2600) * np.sin(p[:, 2] * 2600))
base = np.array([.020, .021, .019]) * (.7 + .9 * n1[..., None]); knuck = np.zeros((S2, S2)); rough = np.full((S2, S2), .85)
for S in 'LR':
    fwd, up, Hh, Tt = mh.hand_axes(c, S); sg = 1 if S == 'L' else -1; pn = np.cross(fwd, up) * sg
    for f in (2, 3, 4, 5):
        q = Hh[mh.bi[f'finger{f}-1.{S}']] / 10; r = Pm - q; k = 1 - smooth(.010, .0125, np.sqrt((r @ fwd * .8) ** 2 + (r @ up) ** 2)); back = (r @ (-pn if False else pn)); knuck = np.maximum(knuck, k * (np.abs(back) > .006) * 1.)
det = height_normal(weave * .05 + n2 * .08, 6) * gl[..., None] + height_normal(nd.gaussian_filter(knuck, 4), 6) * gl[..., None]
base = base * (1 - knuck[..., None]) + np.array([.045, .043, .036]) * knuck[..., None]; rough = np.where(gl, .78 - knuck * .3, .92)
dirt = smooth(.5, .7, n1)[..., None] * .35; cl = (grey * .75 + a * .25) * [.62, .66, .50] * .8; a = np.where(gl[..., None], base, cl); a = a * (1 - dirt) + np.array([.05, .038, .025]) * dirt
nx = np.clip(((N[..., :2] - .5) * 2 + det) * .5 + .5, 0, 1); a, nx, rough = (down(bleed(x, mask)) for x in (a, nx, rough))
bA, bN = io.BytesIO(), io.BytesIO(); Image.fromarray((a.clip(0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(bA, 'WEBP', quality=86, method=6); Image.fromarray((np.dstack([nx, rough]).clip(0, 1) * 255).astype(np.uint8)).save(bN, 'JPEG', quality=82, subsampling=0)
F = lambda a, i=None: {2: i or a, 3: a, 4: a, 5: a}
POSES = {'grip': (F((1.15, 1.3, .7), (.55, .75, .35)), (.15, .5, .5), (.28, -.42, 1)), 'fist': (F((1.2, 1.4, .8)), (.2, .6, .6), (.25, -.35, 1)),
         'support': (F((.55, .95, .55)), (-.1, .25, .3), (-.1, .1, 1)), 'cup': (F((.95, 1.15, .6)), (.0, .35, .3), (-.35, -.45, 1)), 'open': (F((.2, .3, .15)), (0, .1, .1), (0, -.3, 1))}
out = {}
for S in 'LR':
    fwd, up, Hh, Tt = mh.hand_axes(c, S); sg = 1 if S == 'L' else -1; right = np.cross(fwd, up); palm = -right * sg if S == 'R' else right * sg
    B = np.stack([right, up, -fwd])                     # rows: world -> hand frame
    # palm normal: the side the curled fingers end up on
    for pose, (ang, th, fd) in POSES.items():
        if pose in ('grip',) and S == 'L': continue
        if pose in ('cup', 'support', 'open') and S == 'R': continue
        r = mh.curl(c, S, ang, th); R, T = mh.skin_mats(c, r); wr = Hh[mh.bi[f'wrist.{S}']]; wh = lambda W: W[:, kids[S]].sum(1)
        tip = np.mean([R[mh.bi[f'finger{f}-2.{S}']] @ Tt[mh.bi[f'finger{f}-2.{S}']] + T[mh.bi[f'finger{f}-2.{S}']] for f in (3, 4)], 0); kn = np.mean([Hh[mh.bi[f'finger{f}-1.{S}']] for f in (3, 4)], 0); mc = kn * .55 + wr * .45
        org = tip * .42 + mc * .58; want = np.array(fd, float); want[0] *= 1
        el = B @ unit(Hh[mh.bi[f'lowerarm01.{S}']] - wr); v = np.cross(el, unit(want)); s = np.linalg.norm(v); Rf = B.T @ rot(v / s, np.arctan2(s, el @ unit(want))) @ B if s > 1e-4 else np.eye(3)
        ms = []
        for p, u, t in zip(parts, uvcs, tag):
            if t != S: continue
            M = np.einsum('vb,bij->vij', p.W, R); q = np.einsum('vij,vj->vi', M, p.v) + p.W @ T; w = smooth(.15, .85, wh(p.W))[:, None]
            if p.kind == 'cloth': w = w * 0
            q = q * w + ((q - wr) @ Rf.T + wr) * (1 - w); q = (q - org) @ B.T * .1
            ms.append(decimate(Part(q, p.f, p.uv, p.fuv, p.W, p.tex), u, np.ones((len(q), 1)), 2300 if p.kind == 'glove' else 700))
        off, o = 0, dict(pos=[], nrm=[], uv=[], idx=[])
        for m in ms: [o[k].append(m[k]) for k in ('pos', 'nrm', 'uv')]; o['idx'].append(m['idx'] + off); off += len(m['pos'])
        out[f'{S}_{pose}'] = {k: np.vstack(v) for k, v in o.items()}; b = out[f'{S}_{pose}']['pos']; print(S, pose, len(out[f'{S}_{pose}']['idx']), 'bbox', b.min(0).round(2), b.max(0).round(2))
pickle.dump(dict(meshes=out, tex=bA.getvalue(), nrm=bN.getvalue()), open(f'{OUT}/arms.pk', 'wb'))
