"""CMU mocap (BVH) -> compact clips on the 20-bone character skeleton. World-space retarget; all rest rotations are identity.
Clip = {fps, frames, speed (m/s), loop, q: int16 [frames][bones][4], p: float32 [frames][3] root offset (metres, for a 1.0 m hip height)}"""
import sys, json, numpy as np, pickle, os
from scipy.spatial.transform import Rotation as R, Slerp
from mhlib import KEEP
CMU, CHARS, OUT = sys.argv[1:4]
MAP = {'root': 'Hips', 'spine04': 'LowerBack', 'spine02': 'Spine1', 'neck01': 'Neck1', 'head': 'Head', 'clavicle.L': 'LeftShoulder', 'clavicle.R': 'RightShoulder',
       'upperarm01.L': 'LeftArm', 'upperarm01.R': 'RightArm', 'lowerarm01.L': 'LeftForeArm', 'lowerarm01.R': 'RightForeArm', 'wrist.L': 'LeftHand', 'wrist.R': 'RightHand',
       'upperleg01.L': 'LeftUpLeg', 'upperleg01.R': 'RightUpLeg', 'lowerleg01.L': 'LeftLeg', 'lowerleg01.R': 'RightLeg', 'foot.L': 'LeftFoot', 'foot.R': 'RightFoot'}
PAR = {'root': None, 'spine04': 'root', 'spine02': 'spine04', 'neck01': 'spine02', 'head': 'neck01', 'jaw': 'head', 'clavicle.L': 'spine02', 'clavicle.R': 'spine02',
       'upperarm01.L': 'clavicle.L', 'upperarm01.R': 'clavicle.R', 'lowerarm01.L': 'upperarm01.L', 'lowerarm01.R': 'upperarm01.R', 'wrist.L': 'lowerarm01.L', 'wrist.R': 'lowerarm01.R',
       'upperleg01.L': 'root', 'upperleg01.R': 'root', 'lowerleg01.L': 'upperleg01.L', 'lowerleg01.R': 'upperleg01.R', 'foot.L': 'lowerleg01.L', 'foot.R': 'lowerleg01.R'}
CHILD = {'upperarm01.L': 'lowerarm01.L', 'upperarm01.R': 'lowerarm01.R', 'lowerarm01.L': 'wrist.L', 'lowerarm01.R': 'wrist.R', 'upperleg01.L': 'lowerleg01.L', 'upperleg01.R': 'lowerleg01.R', 'lowerleg01.L': 'foot.L', 'lowerleg01.R': 'foot.R'}
def bvh(path):
    names, off, par, ch, stack, cur = [], [], [], [], [], -1
    L = open(path).read().split('\n'); i = 0; end = False
    while not L[i].strip().startswith('MOTION'):
        t = L[i].split(); i += 1
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'): names.append(t[1]); par.append(cur); off.append(None); ch.append([]); cur = len(names) - 1
        elif t[0] == 'End': end = True
        elif t[0] == 'OFFSET' and not end: off[cur] = list(map(float, t[1:4]))
        elif t[0] == 'CHANNELS': ch[cur] = t[2:]
        elif t[0] == '}':
            if end: end = False
            else: cur = par[cur]
    X = np.array([list(map(float, l.split())) for l in L[i+3:] if l.strip()]); ft = float(L[i+2].split()[-1])
    G, pos, k = {}, None, 0
    for j, n in enumerate(names):
        c = ch[j]; d = X[:, k:k+len(c)]; k += len(c); r = [q for q, a in enumerate(c) if 'rot' in a.lower()]; p = [q for q, a in enumerate(c) if 'pos' in a.lower()]
        q = R.from_euler(''.join(c[a][0] for a in r).upper(), d[:, r], degrees=True)
        if p and pos is None: pos = d[:, p]
        G[n] = q if par[j] < 0 else G[names[par[j]]] * q
    return names, dict(zip(names, map(np.array, off))), G, pos, ft
def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); s = np.linalg.norm(v); c = a @ b
    return R.identity() if s < 1e-6 else R.from_rotvec(v / s * np.arctan2(s, c))
J = {k: np.array(v) for k, v in pickle.load(open(f'{CHARS}/worker.pkl', 'rb'))['joints'].items()}
BO = [b for b in KEEP]; FPS = 20
def retarget(f, t0=0, t1=None, yaw=True):
    names, off, G, pos, ft = bvh(f); n = len(pos); step = 1 / FPS / ft; idx = np.arange(t0 / ft, (t1 / ft if t1 else n - 1), step).astype(int); idx = idx[idx < n]
    A = {}
    nextj = {'LeftArm': 'LeftForeArm', 'RightArm': 'RightForeArm', 'LeftForeArm': 'LeftHand', 'RightForeArm': 'RightHand', 'LeftUpLeg': 'LeftLeg', 'RightUpLeg': 'RightLeg', 'LeftLeg': 'LeftFoot', 'RightLeg': 'RightFoot'}
    for b, m in MAP.items():
        A[b] = between(J[CHILD[b]] - J[b], off[nextj[m]]) if b in CHILD else R.identity()
    A['wrist.L'], A['wrist.R'] = A['lowerarm01.L'], A['lowerarm01.R']
    W = {b: G[m][idx] * A[b] for b, m in MAP.items()}; W['jaw'] = W['head']
    hipb = -(off['LeftUpLeg'][1] + off['LeftLeg'][1] + off['LeftFoot'][1]) if 0 else np.linalg.norm(off['LeftLeg']) + np.linalg.norm(off['LeftFoot'])
    hipt = np.linalg.norm(J['lowerleg01.L'] - J['upperleg01.L']) + np.linalg.norm(J['foot.L'] - J['lowerleg01.L'])
    p = pos[idx] * hipt / hipb
    if yaw:   # turn so that average travel (or facing) is +Z
        d = p[-1] - p[0]; d[1] = 0
        if np.linalg.norm(d) < .6: d = W['root'].apply([0, 0, 1]).mean(0); d[1] = 0
        y = R.from_euler('y', -np.arctan2(d[0], d[2])); p = y.apply(p); W = {b: y * q for b, q in W.items()}
    return W, p
def local(W):
    return {b: (W[b] if PAR[b] is None else W[PAR[b]].inv() * W[b]) for b in BO}
def feet_y(W, p):
    """drop the clip so the lowest foot touches the ground"""
    n = len(p); G = {}
    for b in ('root', 'upperleg01.L', 'lowerleg01.L', 'foot.L', 'upperleg01.R', 'lowerleg01.R', 'foot.R'):
        G[b] = p + 0 if b == 'root' else G[PAR[b]] + W[PAR[b]].apply(J[b] - J[PAR[b]])
    toe = {s: G[f'foot.{s}'] + W[f'foot.{s}'].apply([0, -J['foot.L'][1], .13]) for s in 'LR'}; heel = {s: G[f'foot.{s}'] + W[f'foot.{s}'].apply([0, -J['foot.L'][1], -.05]) for s in 'LR'}
    return np.min([toe['L'][:, 1], toe['R'][:, 1], heel['L'][:, 1], heel['R'][:, 1]], 0)
def make(f, t0=0, t1=None, loop=None, blend=6, name='', vmin=0):
    W, p = retarget(f, t0, t1); n = len(p); Q = np.stack([local(W)[b].as_quat() for b in BO], 1)      # frames,bones,4
    if loop:          # search the segment whose ends match best (pose + velocity)
        lo, hi = int(loop[0] * FPS), int(loop[1] * FPS); best = (1e9, 0, lo); F = Q[:, [i for i, b in enumerate(BO) if b[:5] in ('upper', 'lower', 'spine', 'root')]]
        for L in range(lo, min(hi, n - blend - 2) + 1):
            for s in range(1, n - L - blend):
                if vmin and np.linalg.norm((p[s + L] - p[s])[[0, 2]]) * FPS / L < vmin: continue
                d = sum((1 - np.abs((F[s + k] * F[s + L + k]).sum(-1))).sum() for k in (-1, 0, 1, 2)); 
                if d < best[0]: best = (d, s, L)
        e, s, L = best; seg = Q[s:s+L].copy(); pg = p[s:s+L].copy(); sp = (p[s+L] - p[s]); speed = np.linalg.norm(sp[[0, 2]]) * FPS / L
        for k in range(blend):
            w = .5 + .5 * k / blend; a, b_ = Q[s + k], Q[s + L + k]; sg = np.sign((a * b_).sum(-1, keepdims=True)); m = a * w + b_ * sg * (1 - w); seg[k] = m / np.linalg.norm(m, axis=-1, keepdims=True)
            j = L - blend + k; w2 = .5 * (k + 1) / blend; a, b_ = Q[s + j], Q[s + j - L] if s + j - L >= 0 else Q[s + j]; sg = np.sign((a * b_).sum(-1, keepdims=True)); m = a * (1 - w2) + b_ * sg * w2; seg[j] = m / np.linalg.norm(m, axis=-1, keepdims=True)
        tr = np.arange(L)[:, None] / L * sp; pg = pg - tr; pg[:, [0, 2]] -= pg[:, [0, 2]].mean(0); Q, p = seg, pg; print(f'{name}: loop err {e:.3f} start {s/FPS:.2f}s len {L/FPS:.2f}s speed {speed:.2f}')
    else: speed = 0; p = p - np.array([p[0, 0], 0, p[0, 2]]); print(f'{name}: {len(Q)} frames')
    W2 = {}
    for i, b in enumerate(BO): q = R.from_quat(Q[:, i]); W2[b] = q if PAR[b] is None else W2[PAR[b]] * q
    fy = feet_y(W2, p); p[:, 1] -= np.percentile(fy, 12); p[:, 1] -= J['root'][1] * 1.0; p[:, [0, 2]] -= 0
    return dict(Q=Q, p=p, speed=float(speed), loop=bool(loop))
def smoothkeys(keys, t):
    ts = [k[0] for k in keys]; i = min(max(np.searchsorted(ts, t, 'right') - 1, 0), len(ts) - 2); u = np.clip((t - ts[i]) / (ts[i+1] - ts[i]), 0, 1); u = u * u * (3 - 2 * u)
    return np.array(keys[i][1], float) * (1 - u) + np.array(keys[i+1][1], float) * u
def author(dur, spine, head, ua_l, fa_l, ua_r, fa_r, jaw=((0, (0,)), (1, (0,)))):
    """upper-body overlay. spine/head: euler xyz degrees; ua/fa: world directions of upper arm / forearm (character faces +Z, left is +X)"""
    n = int(dur * FPS) + 1; Q = np.zeros((n, len(BO), 4)); Q[..., 3] = 1
    for f in range(n):
        t = f / (n - 1); e = smoothkeys(spine, t); h = smoothkeys(head, t); W = {'root': R.identity(), 'spine04': R.from_euler('xyz', e * .5, degrees=True), 'spine02': R.from_euler('xyz', e, degrees=True)}
        W['neck01'] = R.from_euler('xyz', e + h * .5, degrees=True); W['head'] = R.from_euler('xyz', e + h, degrees=True); W['jaw'] = W['head'] * R.from_euler('x', smoothkeys(jaw, t)[0], degrees=True)
        for s, U, F in (('L', ua_l, fa_l), ('R', ua_r, fa_r)):
            W[f'clavicle.{s}'] = W['spine02']; W[f'upperarm01.{s}'] = between(J[f'lowerarm01.{s}'] - J[f'upperarm01.{s}'], smoothkeys(U, t)); W[f'lowerarm01.{s}'] = between(J[f'wrist.{s}'] - J[f'lowerarm01.{s}'], smoothkeys(F, t)); W[f'wrist.{s}'] = W[f'lowerarm01.{s}']
        for i, b in enumerate(BO):
            if b in W and b != 'root': Q[f, i] = (W[PAR[b]].inv() * W[b]).as_quat()
    return dict(Q=Q, p=np.zeros((n, 3)), speed=0., loop=False, upper=True)
if __name__ == '__main__':
    f = lambda i: f'{CMU}/data/{int(i.split("_")[0]):03d}/{i}.bvh'
    clips = {}
    spec = dict(shamble=('120_22', 1, None, (1.6, 4.2)), drunk=('91_09', 3, 24, (1.6, 3.6)), franken=('104_03', 1, 12, (1.4, 3.2)), hurt=('91_24', 3, 24, (1.4, 3.2)),
                run=('127_03', 0, None, (.6, 1.1)), run2=('09_01', 0, None, (.55, .95)), idle=('111_28', 2, 15, (4, 7)), mope=('113_21', 1, 10, (3, 5)), crawl=('111_03', 1, 11, (1.2, 3)))
    for k, (i, a, b, l) in spec.items(): clips[k] = make(f(i), a, b, l, name=k, vmin=dict(run=2.6, run2=3, idle=0, mope=0, crawl=.25).get(k, .45))
    mir = lambda ks: [(t, (-x, y, z)) for t, (x, y, z) in ks]
    fl, fr = [(0, (.25, -.8, .5)), (.3, (.5, .45, -.1)), (.52, (.1, -.15, 1)), (.7, (0, -.6, .8)), (1, (.25, -.8, .5))], [(0, (.1, -.2, 1)), (.3, (.1, 1, .25)), (.52, (-.15, -.1, 1)), (.7, (-.2, -.7, .7)), (1, (.1, -.2, 1))]
    clips['slash'] = author(.85, [(0, (8, 0, 0)), (.3, (-10, 28, 0)), (.55, (30, -32, 0)), (1, (8, 0, 0))], [(0, (0, 0, 0)), (.5, (-25, 20, 0)), (1, (0, 0, 0))], fl, fr, [(0, (-.3, -.85, .3)), (1, (-.3, -.85, .3))], [(0, (0, -.3, 1)), (1, (0, -.3, 1))], [(0, (0,)), (.4, (22,)), (1, (0,))])
    clips['slam'] = author(1.05, [(0, (6, 0, 0)), (.38, (-22, 0, 0)), (.58, (38, 0, 0)), (1, (6, 0, 0))], [(0, (0, 0, 0)), (.4, (-10, 0, 0)), (.6, (-30, 0, 0)), (1, (0, 0, 0))],
        [(0, (.3, -.8, .4)), (.38, (.35, .9, -.1)), (.58, (.15, -.2, 1)), (1, (.3, -.8, .4))], [(0, (0, -.3, 1)), (.38, (-.1, .9, -.4)), (.58, (-.1, -.5, 1)), (1, (0, -.3, 1))],
        mir([(0, (.3, -.8, .4)), (.38, (.35, .9, -.1)), (.58, (.15, -.2, 1)), (1, (.3, -.8, .4))]), mir([(0, (0, -.3, 1)), (.38, (-.1, .9, -.4)), (.58, (-.1, -.5, 1)), (1, (0, -.3, 1))]), [(0, (0,)), (.4, (25,)), (1, (0,))])
    a1, a2 = [(0, (.22, -.32, 1)), (.5, (.3, -.18, 1)), (1, (.22, -.32, 1))], [(0, (-.08, .1, 1)), (.5, (-.02, -.05, 1)), (1, (-.08, .1, 1))]
    clips['reach'] = author(1.6, [(0, (16, 5, 0)), (.5, (20, -5, 0)), (1, (16, 5, 0))], [(0, (-16, 0, 4)), (.5, (-18, 0, -5)), (1, (-16, 0, 4))], a1, a2, mir([(0, (.3, -.45, 1)), (.5, (.2, -.25, 1)), (1, (.3, -.45, 1))]), mir(a2)); clips['reach']['loop'] = True
    clips['scream'] = author(2.2, [(0, (0, 0, 0)), (.2, (22, 0, 0)), (.4, (-24, 0, 0)), (.85, (-20, 0, 0)), (1, (0, 0, 0))], [(0, (0, 0, 0)), (.4, (-26, 0, 0)), (.6, (-22, 10, 0)), (.8, (-26, -10, 0)), (1, (0, 0, 0))],
        [(0, (.3, -.9, .1)), (.4, (.75, -.6, -.5)), (.85, (.75, -.6, -.5)), (1, (.3, -.9, .1))], [(0, (.1, -.7, .6)), (.4, (.6, -.7, .4)), (.85, (.6, -.7, .4)), (1, (.1, -.7, .6))],
        mir([(0, (.3, -.9, .1)), (.4, (.75, -.6, -.5)), (.85, (.75, -.6, -.5)), (1, (.3, -.9, .1))]), mir([(0, (.1, -.7, .6)), (.4, (.6, -.7, .4)), (.85, (.6, -.7, .4)), (1, (.1, -.7, .6))]), [(0, (0,)), (.35, (30,)), (.85, (30,)), (1, (0,))])
    pickle.dump(dict(bones=BO, parent=[-1 if PAR[b] is None else BO.index(PAR[b]) for b in BO], clips=clips, fps=FPS), open(f'{OUT}/anims.pkl', 'wb'))
