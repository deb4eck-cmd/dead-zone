"""chars/*.pkl + anims.pkl -> assets/chars.bin (meshes, textures) + assets/anims.bin"""
import sys, glob, pickle, os, numpy as np
from pak import write_pak
D, OUT = sys.argv[1:3]; files, meta = {}, {}
for f in sorted(glob.glob(f'{D}/*.pkl')):
    if f.endswith('anims.pkl'): continue
    c = pickle.load(open(f, 'rb')); n = c['name']; m = dict(joints={k: [round(x, 4) for x in v] for k, v in c['joints'].items()}, lods=[])
    files[f'{n}.a'] = c['tex']; files[f'{n}.n'] = c['nrm']
    for L, l in enumerate(c['lods']):
        o = np.argsort(-l['W'], 1)[:, :4]; w = np.take_along_axis(l['W'], o, 1); w = w / np.maximum(w.sum(1, keepdims=True), 1e-6); wi = np.floor(w * 255 + .5).astype(int); wi[:, 0] += 255 - wi.sum(1)
        uv = l['uv'].clip(0, 1).copy(); uv[:, 1] = 1 - uv[:, 1]; nr = l['nrm'] / np.maximum(np.linalg.norm(l['nrm'], axis=1, keepdims=True), 1e-6)
        buf = [np.round(l['pos'] * 12000).clip(-32767, 32767).astype('<i2').tobytes(), np.round(nr * 127).astype('i1').tobytes(), np.round(uv * 65535).astype('<u2').tobytes(), o.astype('u1').tobytes(), wi.clip(0, 255).astype('u1').tobytes(), l['idx'].astype('<u2').tobytes()]
        off, table, blob = 0, [], b''
        for b in buf: table.append(len(blob)); blob += b + b'\0' * (-len(b) % 4)
        files[f'{n}.m{L}'] = blob; m['lods'].append(dict(v=len(l['pos']), i=int(l['idx'].size), o=table))
    meta[n] = m
A = pickle.load(open(f'{D}/anims.pkl', 'rb')); af, am = {}, {}
for n, c in A['clips'].items():
    Q = c['Q'].copy()
    for f in range(1, len(Q)): s = np.sign((Q[f] * Q[f-1]).sum(-1, keepdims=True)); Q[f] *= np.where(s == 0, 1, s)
    af[n] = np.round(Q * 32767).astype('<i2').tobytes() + np.asarray(c['p'], '<f4').tobytes(); am[n] = dict(frames=len(Q), speed=round(c['speed'], 3), loop=c['loop'], upper=c.get('upper', False))
write_pak(f'{OUT}/chars.bin', files, chars=meta); write_pak(f'{OUT}/anims.bin', af, clips=am, bones=A['bones'], parent=A['parent'], fps=A['fps'])
