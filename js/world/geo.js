// Growable vertex buffers for generated static geometry. Plain typed arrays, no rendering dependency.
export class GeoWriter {
  constructor(cap = 2048) { this.n = 0; this.m = 0; this.alloc(cap); this.ix = new Uint32Array(cap * 2); }
  alloc(cap) {
    const g = (T, k, old) => { const a = new T(cap * k); if (old) a.set(old.subarray(0, this.n * k)); return a; }; this.cap = cap;
    this.p = g(Float32Array, 3, this.p); this.nr = g(Int8Array, 4, this.nr); this.uv = g(Float32Array, 2, this.uv); this.c = g(Uint8Array, 4, this.c); this.l = g(Uint8Array, 4, this.l);
  }
  vert(x, y, z, nx, ny, nz, u, v, lay, tint, ao) {
    if (this.n === this.cap) this.alloc(this.cap * 2); const i = this.n++; this.p.set([x, y, z], i * 3); this.nr.set([nx * 127, ny * 127, nz * 127, 0], i * 4); this.uv.set([u, v], i * 2);
    const q = i * 4; this.c[q] = tint[0]; this.c[q + 1] = tint[1]; this.c[q + 2] = tint[2]; this.c[q + 3] = 255; this.l[q] = lay; this.l[q + 1] = ao < 0 ? 0 : ao > 1 ? 255 : ao * 255; return i;
  }
  tri(a, b, c) { if (this.m + 3 > this.ix.length) { const o = this.ix; this.ix = new Uint32Array(o.length * 2); this.ix.set(o); } this.ix[this.m++] = a; this.ix[this.m++] = b; this.ix[this.m++] = c; }
  /** four corners in order, facing (nx,ny,nz); uv derived from the dominant axis at `scale` repeats per metre */
  quad(a, b, c, d, n, lay, scale, tint = WHITE, ao = 1) {
    const P = [a, b, c, d], [nx, ny, nz] = n, ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), base = this.n;
    for (let i = 0; i < 4; i++) { const q = P[i]; let u, v; if (ay > .5 && ay >= ax && ay >= az) { u = q[0]; v = q[2]; } else if (ax > az) { u = q[2]; v = -q[1]; } else { u = q[0]; v = -q[1]; } this.vert(q[0], q[1], q[2], nx, ny, nz, u * scale, v * scale, lay, tint, typeof ao === 'number' ? ao : ao[i]); }
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = (e1[1] * e2[2] - e1[2] * e2[1]) * nx + (e1[2] * e2[0] - e1[0] * e2[2]) * ny + (e1[0] * e2[1] - e1[1] * e2[0]) * nz;
    if (w >= 0) { this.tri(base, base + 1, base + 2); this.tri(base, base + 2, base + 3); } else { this.tri(base, base + 2, base + 1); this.tri(base, base + 3, base + 2); }
  }
}
export const WHITE = [255, 255, 255];
