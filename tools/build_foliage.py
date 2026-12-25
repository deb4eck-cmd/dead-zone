"""Foliage atlas 2048x2048 -> assets/foliage_a.webp (colour, bled) + foliage_n.webp (R=nx,G=ny,B=alpha)."""
import sys, os, numpy as np
from PIL import Image
from scipy import ndimage as nd
D, WIRE, OUT = sys.argv[1:4]
S = 2048; A = np.zeros((S, S, 3), np.float32); AL = np.zeros((S, S), np.float32); N = np.full((S, S, 2), .5, np.float32)
cells = dict(firA=(0, 0, 512, 1024), firB=(512, 0, 512, 1024), leafy=(1024, 0, 512, 1024), bare=(1536, 0, 512, 1024),
             branchF=(0, 1024, 512, 512), branchP=(512, 1024, 512, 512), shrub=(1024, 1024, 512, 512), dry=(1536, 1024, 512, 512),
             grass=(0, 1536, 512, 512), grassdry=(512, 1536, 512, 512), nettle=(1024, 1536, 512, 512))
for k, (x, y, w, h) in cells.items():
    im = np.asarray(Image.open(f'{D}/{k}_a.png').convert('RGBA'), np.float32) / 255
    a = im[..., 3]; c = im[..., :3]
    if k in ('grass', 'grassdry', 'shrub', 'nettle'): a = a * (c.max(-1) > .075)
    if k in ('leafy',): c = c * [1.05, .85, .6]          # late-autumn tint
    if k == 'grass': c = c * [1.0, .9, .85]
    c = c * dict(firA=1.35, firB=1.35, branchF=1.3, branchP=1.6, leafy=1.25).get(k, 1.15)
    A[y:y+h, x:x+w] = c; AL[y:y+h, x:x+w] = a
    p = f'{D}/{k}_n.png'
    if os.path.exists(p): N[y:y+h, x:x+w] = np.asarray(Image.open(p).convert('RGB'), np.float32)[..., :2] / 255
wire = np.asarray(Image.open(WIRE).convert('RGB').crop((0, 0, 512, 512)), np.float32) / 255
A[1536:, 1536:] = .42; wl = wire.max(-1); AL[1536:, 1536:] = np.clip(nd.grey_dilation(wl, 3) * 3 - .25, 0, 1)
idx = nd.distance_transform_edt(AL < .35, return_distances=False, return_indices=True)
A = A[idx[0], idx[1]]; N = N[idx[0], idx[1]]
Image.fromarray((np.clip(A, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/foliage_a.webp', quality=80, method=6)
Image.fromarray((np.clip(np.dstack([N, AL]), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/foliage_n.webp', quality=82, method=6)
Image.fromarray((np.clip(np.dstack([A, AL]), 0, 1) * 255).astype(np.uint8)).resize((900, 900)).save(D + '/../prev/atlas.png')
print(os.path.getsize(f'{OUT}/foliage_a.webp') // 1024, os.path.getsize(f'{OUT}/foliage_n.webp') // 1024, 'KB')
