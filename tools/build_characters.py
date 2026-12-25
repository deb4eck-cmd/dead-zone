"""Zombies + survivor NPCs. usage: build_characters.py <makehuman data> <rigs> <outdir> [name]
Writes <outdir>/<name>.npz-style pieces (picked up by build_char_pak.py)."""
import sys, io, os, pickle
import numpy as np, bpy
from PIL import Image
from scipy import ndimage as nd
from mhlib import *
D, RIGS, OUT, ONLY = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
M = 'macrodetails/'
def macro(g, age, mus, wt, race='caucasian', h=0, prop=0, k=1):
    a = f'{g}-{age}-{mus}muscle-{wt}weight'; t = {f'{M}{race}-{g}-{age}': k, f'{M}universal-{a}': k}
    if h: t[f'{M}height/{a}-{"max" if h > 0 else "min"}height'] = abs(h) * k
    if prop: t[f'{M}proportions/{a}-{"ideal" if prop > 0 else "uncommon"}proportions'] = abs(prop) * k
    return t
def mixm(*ms):
    r = {}
    for m, w in ms:
        for k, v in m.items(): r[k] = r.get(k, 0) + v * w
    return r
GAUNT = {'cheek/l-cheek-volume-decr': 1, 'cheek/r-cheek-volume-decr': 1, 'cheek/l-cheek-bones-incr': .7, 'cheek/r-cheek-bones-incr': .7, 'head/head-fat-decr': .8,
         'eyes/l-eye-bag-incr': 1, 'eyes/r-eye-bag-incr': 1, 'mouth/mouth-laugh-lines-in': .8, 'mouth/mouth-angles-down': .6, 'nose/nose-volume-decr': .7, 'eyes/l-eye-height2-incr': .5, 'eyes/r-eye-height2-incr': .5}
SK = 'skins/textures/'
C = {
 'worker':  dict(t=[macro('male','old','average','average'), GAUNT], skin='old_lightskinned_male_diffuse', cloth='male_worksuit01', shoes='shoes02', hair='short02', tint=(.62,.6,.55), blood=.55, dirt=.8),
 'casual':  dict(t=[macro('male','young','average','min'), GAUNT], skin='middleage_lightskinned_male_diffuse', cloth='male_casualsuit05', shoes='shoes01', hair='short04', tint=(.8,.78,.7), blood=.6, dirt=.7),
 'office':  dict(t=[macro('male','old','min','average', race='african'), GAUNT], skin='old_darkskinned_male_diffuse', cloth='male_casualsuit03', shoes='shoes03', hair=None, tint=(.72,.7,.7), blood=.7, dirt=.5),
 'woman':   dict(t=[macro('female','young','average','min'), GAUNT], skin='middleage_lightskinned_female_diffuse2', cloth='female_casualsuit01', shoes='shoes06', hair='bob01', tint=(.62,.52,.55), blood=.65, dirt=.6, g='f'),
 'runner':  dict(t=[macro('male','young','max','min'), GAUNT, GAUNT], skin='young_lightskinned_male_diffuse2', cloth='male_casualsuit06', shoes='shoes05', hair=None, tint=(.62,.6,.56), blood=1.0, dirt=.7, jaw=.42, rot=1),
 'brute':   dict(t=[macro('male','young','max','max', h=.9), {'torso/torso-vshape-incr': 1, 'torso/torso-scale-horiz-incr': .8, 'torso/torso-muscle-dorsi-incr': 1, 'torso/torso-muscle-pectoral-incr': 1, 'head/head-scale-horiz-decr': .6, 'neck/neck-scale-horiz-incr': 1}], skin='middleage_lightskinned_male_diffuse2', cloth='male_casualsuit04', shoes='shoes01', hair=None, tint=(.4,.4,.42), blood=.9, dirt=.8, shirtless=1, scale=1.04, jaw=.3, rot=1),
 'screamer':dict(t=[macro('female','old','min','min', h=.6), GAUNT, GAUNT], skin='old_lightskinned_female_diffuse', cloth='female_elegantsuit01', shoes=None, hair='long01', tint=(.75,.7,.68), blood=.85, dirt=.5, jaw=.6, rot=1, g='f', pale=1),
 'bloater': dict(t=[macro('male','old','min','max'), {'stomach/stomach-pregnant-incr': 1, 'head/head-fat-incr': 1, 'neck/neck-double-incr': 1}], skin='old_lightskinned_male_diffuse2', cloth='male_casualsuit04', shoes='shoes04', hair=None, tint=(.5,.52,.45), blood=.4, dirt=.8, shirtless=1, scale=1.08, toxic=1, rot=1),
 'soldier': dict(t=[macro('male','young','max','average'), GAUNT], skin='young_lightskinned_male_diffuse3', cloth='male_casualsuit01', shoes='shoes01', hair=None, tint=(1,1,1), blood=.6, dirt=.6, camo=1, armor=1),
 'npc_arms':  dict(t=[macro('male','old','max','average')], skin='middleage_lightskinned_male_diffuse', cloth='male_casualsuit01', shoes='shoes01', hair='short04', tint=(1,1,1), camo=2, armor=2, npc=1, dirt=.25),
 'npc_medic': dict(t=[macro('female','young','average','average')], skin='young_lightskinned_female_diffuse', cloth='female_casualsuit01', shoes='shoes05', hair='ponytail01', tint=(1.25,1.25,1.25), npc=1, dirt=.15, g='f', medic=1),
 'npc_black': dict(t=[macro('male','old','average','average', race='african')], skin='old_darkskinned_male_diffuse', cloth='male_casualsuit05', shoes='shoes03', hair=None, hat='fedora01/fedora_cocked', tint=(.45,.42,.42), npc=1, dirt=.2),
}
bpy.ops.wm.read_factory_settings(use_empty=True)
mh = MH(D, RIGS); name = ONLY; o = C[name]; rng = np.random.default_rng(abs(hash(name)) % 1000 if 0 else sum(map(ord, name)))
t = {}
for d in o['t']:
    for k, v in d.items(): t[k] = t.get(k, 0) + v
c = mh.morph(t)
zomb = not o.get('npc')
parts, hidden = [], set()
clo, dele = load_clo(mh, c, 'clothes', o['cloth'], 'cloth')
J = {b: mh.joint(c, mh.rig['bones'][b]['head']) for b in ('spine04', 'spine02', 'neck01', 'head', 'eye.L', 'eye.R', 'wrist.L', 'wrist.R', 'upperarm01.L', 'upperarm01.R', 'lowerleg01.L', 'root')}
waist = J['spine04'][1] - .25
if o.get('shirtless'):
    clo.keep(clo.v[clo.f].mean(1)[:, 1] < waist + .1); dele = [i for i in dele if c[i, 1] < waist - .5]
hidden |= set(dele); extra = []
if o.get('shoes'): sh, de = load_clo(mh, c, 'clothes', o['shoes'], 'shoe'); hidden |= set(de); extra.append(sh)
if o.get('hair'): h, _ = load_clo(mh, c, 'hair', o['hair'], 'hair'); extra.append(h)
if o.get('hat'): h, _ = load_clo(mh, c, 'clothes', o['hat'], 'hat', tex=f'{D}/clothes/fedora01/materials/fedora_texture_black.png'); extra.append(h)
eye, _ = load_clo(mh, c, 'eyes', 'low-poly', 'eye', tex=f'{D}/eyes/materials/{"ice" if zomb else "brown"}_eye.png'); teeth, _ = load_clo(mh, c, 'teeth', 'teeth_base', 'teeth', tex=f'{D}/teeth/materials/teeth.png')
body = body_part(mh, c, hidden, f'{D}/{SK}{o["skin"]}.png')
parts = [body, clo, eye, teeth] + extra
if o.get('armor'):      # plate carrier: torso shell pushed outwards, plus a helmet for the dead soldiers
    tor = mh.W[:, [mh.bi[b] for b in ('spine01', 'spine02', 'spine03', 'spine04')]]
    cw = clo.W[:, [mh.bi[b] for b in ('spine01', 'spine02', 'spine03', 'spine04', 'breast.L', 'breast.R')]].sum(1)
    cy = clo.v[clo.f].mean(1); m = (cw[clo.f].min(1) > .55) & (cy[:, 1] > J['spine04'][1] - .1) & (cy[:, 1] < J['neck01'][1] - .35)
    P0 = clo.v[clo.f]; fn = np.cross(P0[:, 1] - P0[:, 0], P0[:, 2] - P0[:, 0]); vn = np.zeros_like(clo.v)
    for k in range(4): np.add.at(vn, clo.f[:, k], fn)
    ves = Part(clo.v + unit(vn) * .34, clo.f[m], clo.uv, clo.fuv[m], clo.W, clo.tex, clo.nrm, 'vest'); parts.append(ves)
    cen = (J['spine02'] + J['spine04']) / 2; vv, ff, uu = [], [], []
    def box(p, s):
        n = len(vv)
        for x in (-1, 1):
            for y in (-1, 1):
                for z in (-1, 1): vv.append(p + np.array([x, y, z]) * s / 2)
        for q in ((0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)): ff.append([n + i for i in q])
    front = ves.v[np.unique(ves.f)]
    for x in (-.85, -.28, .28, .85):
        near = front[(np.abs(front[:, 0] - x) < .2) & (np.abs(front[:, 1] - (cen[1] - .2)) < .3)]; z = near[:, 2].max() if len(near) else 1
        box(np.array([x, cen[1] - .25, z + .08]), np.array([.46, .95, .32]))
    vv, ff = np.array(vv), np.array(ff); w = np.zeros((len(vv), len(mh.bones))); w[:, mh.bi['spine03']] = 1
    parts.append(Part(vv, ff, np.array([[0, 0], [1, 0], [1, 1], [0, 1.]]), np.tile([0, 1, 2, 3], (len(ff), 1)), w, np.full((8, 8, 4), 1, np.float32), None, 'vest'))
    if o['armor'] == 1:
        hv = c[np.unique(body.f)]; hv = hv[hv[:, 1] > J['eye.L'][1]]; hc = (hv.min(0) + hv.max(0)) / 2; hr = (hv.max(0) - hv.min(0)) / 2 + .16; hc[1] = J['eye.L'][1] + .28; hr[1] = hv[:, 1].max() - hc[1] + .16
        vv, ff = [], []; nu, nv = 20, 8
        for i in range(nv + 1):
            for j in range(nu):
                a = j / nu * 2 * np.pi; b = i / nv * np.pi / 2; brim = 1 + .07 * (i == 0); drop = -.45 * (np.cos(a) < .3) * (i == 0) - .3 * (i == 0) * (np.cos(a) >= .3) * 0
                vv.append(hc + hr * np.array([np.sin(a) * np.cos(b) * brim, np.sin(b), np.cos(a) * np.cos(b) * brim]) + [0, drop, 0])
        for i in range(nv):
            for j in range(nu): ff.append([i*nu+j, i*nu+(j+1) % nu, (i+1)*nu+(j+1) % nu, (i+1)*nu+j])
        vv, ff = np.array(vv), np.array(ff); w = np.zeros((len(vv), len(mh.bones))); w[:, mh.bi['head']] = 1
        uv = np.array([[j / nu * 2, i / nv * .5] for i in range(nv + 1) for j in range(nu + 1)]); fu = np.array([[i*(nu+1)+j, i*(nu+1)+j+1, (i+1)*(nu+1)+j+1, (i+1)*(nu+1)+j] for i in range(nv) for j in range(nu)])
        parts.append(Part(vv, ff, uv, fu, w, np.full((8, 8, 4), 1, np.float32), None, 'helmet'))
# ---- UV pack + texture bake in the neutral pose ----
hy = J['neck01'][1] + .15
def wskin(P): return np.where(P[:, 1] > hy, 2.1, np.where((np.abs(P[:, 0]) > abs(J['wrist.L'][0]) - .1), 1.25, .8))
wf = {'skin': wskin, 'cloth': lambda P: np.full(len(P), .85), 'shoe': lambda P: np.full(len(P), .6), 'hair': lambda P: np.full(len(P), .5), 'eye': lambda P: np.full(len(P), 1.7), 'teeth': lambda P: np.full(len(P), .45), 'vest': lambda P: np.full(len(P), .62), 'helmet': lambda P: np.full(len(P), .7), 'hat': lambda P: np.full(len(P), .8)}
uvcs = pack_uv(parts, [wf[p.kind] for p in parts])
S = 2048; A, P, I, N = bake(parts, uvcs, S); mask = I >= 0; kind = np.array([p.kind for p in parts] + ['none'])[I]
a = A[..., :3] ** 2.2; alpha = np.where(kind == 'hair', A[..., 3], 1); rough = np.full((S, S), .82); lum = a @ [.3, .6, .1]
pp = P[mask] / 10; nz = {}   # metres
def put(fn): r = np.zeros((S, S)); r[mask] = fn(pp); return r
n1 = put(lambda p: fbm(p * 9, 4)); n2 = put(lambda p: fbm(p * 34 + 7, 3)); n3 = put(lambda p: fbm(p * 90, 2)); drip = put(lambda p: fbm(p * [42, 5, 42], 3))
skin, cloth = kind == 'skin', np.isin(kind, ['cloth', 'shoe', 'hat']); vest, helm = kind == 'vest', kind == 'helmet'
hgt = nd.gaussian_filter(lum, 1) - nd.gaussian_filter(lum, 9)
detail = height_normal(np.where(skin, hgt * 3.2, 0), 5) + height_normal(n3 * .02 * skin, 8)
Pm = P / 10; dist = lambda q: np.linalg.norm(Pm - np.asarray(q) / 10, axis=-1)
def mixc(base, col, k): return base * (1 - k[..., None]) + np.asarray(col) * k[..., None]
if o.get('camo'):
    pal = np.array([[.045, .055, .025], [.075, .065, .04], [.02, .022, .012], [.1, .1, .06]]) if o['camo'] == 1 else np.array([[.06, .06, .05], [.1, .09, .07], [.03, .03, .028], [.13, .12, .1]])
    q = put(lambda p: fbm(p * 7 + 3, 3)); q2 = put(lambda p: fbm(p * 11 + 31, 3)); sel = (q > .52).astype(int) + 2 * (q2 > .56).astype(int)
    shade = np.clip(lum / (np.median(lum[cloth]) + 1e-4), .35, 1.8)[..., None]; a = np.where((kind == 'cloth')[..., None], pal[sel] * shade, a)
elif not zomb and o.get('medic'): 
    top = cloth & (Pm[..., 1] > waist / 10); g = np.clip(lum / (np.median(lum[top]) + 1e-4), .4, 1.5)[..., None]; a = np.where(top[..., None], np.array([.30, .42, .42]) * g ** .5, a)
    cross = (np.abs(Pm[..., 0] + .06) < .03) & (np.abs(Pm[..., 1] - J['spine02'][1] / 10 - .02) < .009) | (np.abs(Pm[..., 0] + .06) < .009) & (np.abs(Pm[..., 1] - J['spine02'][1] / 10 - .02) < .03)
    a = mixc(a, (.5, .02, .02), (cross & top & (Pm[..., 2] > 0)) * 1.)
web = .75 + .25 * (np.sin(Pm[..., 1] * 260) > -.3); a = np.where(vest[..., None], np.array([.05, .052, .035])[None, None] * web[..., None] * (.7 + .6 * n2[..., None]), a)
a = np.where(helm[..., None], np.array([.05, .055, .038]) * (.6 + .8 * n1[..., None]), a); rough = np.where(helm, .6, rough)
lm = lum[..., None]
if zomb:
    pale = o.get('pale'); dead = np.array([.60, .66, .55]) if not pale else np.array([.82, .84, .8])
    if o.get('toxic'): dead = np.array([.52, .66, .34])
    s = lm ** .9 * dead * 1.02; s = s * (.42 + .62 * n1[..., None]); bl = smooth(.52, .68, n1 * .6 + n2 * .4)
    s = mixc(s, (.075, .045, .055), bl * .65)                                              # livor blotches
    vein = 1 - smooth(0, .028, np.abs(put(lambda p: fbm(p * 13 + 50, 3)) - .5)); s = mixc(s, (.05, .06, .07), vein * .42 * smooth(.35, .6, n1))
    ed = np.minimum(dist(J['eye.L']), dist(J['eye.R'])); s = mixc(s, (.03, .018, .02), (1 - smooth(.014, .042, ed)) * .85)
    a = np.where(skin[..., None], s, a); rough = np.where(skin, .55 + .25 * n2, rough)
    a = np.where((kind == 'eye')[..., None], mixc(lm * [1.0, .97, .78] * 1.1, (.35, .03, .02), smooth(.5, .75, n2) * .5), a); rough[kind == 'eye'] = .15
    a = np.where((kind == 'teeth')[..., None], lm * [.55, .42, .25], a); rough[kind == 'teeth'] = .35
    a = np.where((kind == 'hair')[..., None], a * [.55, .5, .45] + .004, a)
else: rough = np.where(skin, .58, rough); rough[kind == 'eye'] = .1; a = np.where(skin[..., None], a * .85, a)
grey = (a @ [.3, .6, .1])[..., None]
if not o.get('camo'): a = np.where(cloth[..., None], (grey + (a - grey) * (.55 if zomb else .8)) * o['tint'] * (.42 if zomb else .7) * (.55 + .75 * n1[..., None] if zomb else 1), a)
# dirt: mud climbs from the feet, dust everywhere
h01 = Pm[..., 1] - c[:, 1].min() / 10; mud = (1 - smooth(.05, .62, h01 + (n1 - .5) * .5)) * .75 + smooth(.44, .66, n1 * .6 + n2 * .4) * .7
a = mixc(a, (.075, .055, .036), np.clip(mud * o['dirt'], 0, .85) * (cloth | vest)); a = mixc(a, (.05, .035, .025), np.clip(smooth(.5, .7, n2) * o['dirt'] * .45, 0, 1) * (skin & zomb))
wound = np.zeros((S, S))
if zomb:
    pts = pp[rng.integers(0, len(pp), 400)]; pts = pts[(np.abs(pts[:, 0]) < .75)]; nb = int(5 + 9 * o['blood']); b = np.zeros((S, S))
    for q in pts[:nb]: b = np.maximum(b, 1 - smooth(.35, 1, np.linalg.norm((Pm - q) * [1, .75, 1], axis=-1) / rng.uniform(.05, .17) + (n1 - .5) * 1.5 + (n2 - .5) * .8))
    mouth = np.array([0, (J['jaw'][1] if 'jaw' in J else J['eye.L'][1] - .72) / 10, J['eye.L'][2] / 10 + .03]); md = np.linalg.norm((Pm - mouth) * [1, .8, 1], axis=-1)
    b = np.maximum(b, (1 - smooth(.022, .062, md + (n2 - .5) * .05)) * 1.0)
    chest = (np.abs(Pm[..., 0]) < .15 + (n1 - .5) * .2) & (Pm[..., 2] > 0) & (Pm[..., 1] < J['neck01'][1] / 10 + .06); b = np.maximum(b, chest * smooth(.53, .62, drip) * smooth(J['spine04'][1] / 10 - .15, J['neck01'][1] / 10, Pm[..., 1]) * o['blood'])
    hand = np.abs(Pm[..., 0]) > abs(J['wrist.L'][0]) / 10 - .05; b = np.maximum(b, hand * smooth(.36, .56, n1 + (np.abs(Pm[..., 0]) - abs(J['wrist.L'][0]) / 10) * 1.2) * .9)
    fresh = smooth(.45, .6, n2)[..., None]; bc = np.array([.022, .004, .003]) * (1 - fresh) + np.array([.085, .006, .005]) * fresh; k = np.clip(b, 0, 1) * .93 * (kind != 'eye') * np.where(kind == 'hair', .35, 1); a = a * (1 - k[..., None]) + bc * k[..., None]; rough = rough * (1 - k) + (.28 + .4 * n2) * k
    if o.get('rot'):       # open wounds with raw flesh and a torn rim
        for q in pts[nb:nb + 9]: wound = np.maximum(wound, 1 - smooth(.5, .8, np.linalg.norm(Pm - q, axis=-1) / rng.uniform(.035, .085) + (n2 - .5) * .9))
        wound *= skin; fl = np.array([.16, .018, .014]) * (.5 + 1.2 * n3[..., None]); a = a * (1 - wound[..., None]) + fl * wound[..., None]; rough = rough * (1 - wound) + .3 * wound
        detail += height_normal(-nd.gaussian_filter(wound, 2) * .5 + wound * n3 * .3, 5)
    if o.get('toxic'):
        cell = put(lambda p: noise3(p * 26)); pus = smooth(.72, .84, cell) * skin; a = mixc(a, (.22, .62, .05), pus); rough = rough * (1 - pus) + .2 * pus; detail += height_normal(nd.gaussian_filter(pus, 3) * 1.1, 5)
nx = (N[..., :2] - .5) * 2 + detail; nx = np.clip(nx * .5 + .5, 0, 1)
a = bleed(np.clip(a, 0, 1), mask & (alpha > .3)); nx = bleed(nx, mask); rough = bleed(rough, mask); alpha = np.where(mask, alpha, 1)
a, nx, rough, alpha = down(a), down(nx), down(rough), down(alpha)
al = Image.fromarray((np.dstack([a ** (1 / 2.2), alpha]) * 255 + .5).astype(np.uint8), 'RGBA'); pk = Image.fromarray((np.dstack([nx, rough]).clip(0, 1) * 255 + .5).astype(np.uint8))
bA, bN = io.BytesIO(), io.BytesIO(); al.save(bA, 'WEBP', quality=88, method=6, exact=True); pk.save(bN, 'JPEG', quality=82, subsampling=0)
# ---- pose (fingers, jaw) then reduce the skeleton, decimate, export ----
r = {}
if zomb:
    for s_ in 'LR': r.update(mh.curl(c, s_, {f: (rng.uniform(.25, .6), rng.uniform(.6, 1.0), rng.uniform(.3, .6)) for f in (2, 3, 4, 5)}, (.1, .3, .3)))
    r['jaw'] = rot([1, 0, 0], o.get('jaw', .22) + 0)
else:
    for s_ in 'LR': r.update(mh.curl(c, s_, {f: (.3, .4, .25) for f in (2, 3, 4, 5)}, (.1, .2, .2)))
R, T = mh.skin_mats(c, r)
sc = o.get('scale', 1) * .1; H = mh.heads(c); base = c[np.unique(np.concatenate([p.f.ravel() for p in parts[:1]])), 1].min(); base = min(base, min(p.v[p.f].reshape(-1, 3)[:, 1].min() for p in parts))
org = np.array([0, base, H[mh.bi['root']][2] * 0 + H[mh.bi['upperleg01.L']][2]])
for p in parts:
    Mx = np.einsum('vb,bij->vij', p.W, R); p.v = (np.einsum('vij,vj->vi', Mx, p.v) + p.W @ T - org) * sc; p.W = p.W @ mh.reduce
joints = {b: ((H[mh.bi[b]] - org) * sc).tolist() for b in KEEP}
joints['headtop'] = [0, float(max(p.v[np.unique(p.f)][:, 1].max() for p in parts[:1])), joints['head'][2]]
bud = {'skin': (4600 if o.get('shirtless') else 3600, 1100), 'cloth': (3300, 1000), 'shoe': (700, 180), 'hair': (1300, 420), 'eye': (999, 40), 'teeth': (260, 0), 'vest': (900, 260), 'helmet': (999, 140), 'hat': (500, 150)}
lods = []
for L in (0, 1):
    ms = []
    for p, u in zip(parts, uvcs):
        tg = bud[p.kind][L]
        if tg: ms.append(decimate(p, u, p.W, tg))
    off, out = 0, dict(pos=[], nrm=[], uv=[], W=[], idx=[])
    for m in ms:
        for k in ('pos', 'nrm', 'uv', 'W'): out[k].append(m[k])
        out['idx'].append(m['idx'] + off); off += len(m['pos'])
    lods.append({k: np.vstack(v) for k, v in out.items()})
pickle.dump(dict(name=name, lods=lods, joints=joints, tex=bA.getvalue(), nrm=bN.getvalue()), open(f'{OUT}/{name}.pkl', 'wb'))
al.convert('RGB').save(f'{OUT}/{name}_a.png')
print('CHAR', name, [len(l['idx']) for l in lods], 'tris', [len(l['pos']) for l in lods], 'verts; height', round(joints['headtop'][1], 2), 'tex', len(bA.getvalue()) // 1024, len(bN.getvalue()) // 1024, 'KB')
