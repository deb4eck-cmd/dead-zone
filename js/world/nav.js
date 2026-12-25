// Navigation: half-metre grid with two walkable levels, a flow field towards the player and bounded A* for everything else.
import { F, Physics } from './physics.js';
export const NC = .5; const R = .3, NONE = -32768;

export class Nav {
  constructor(half, phys, floors) {
    this.half = half; this.n = Math.round(half * 2 / NC); this.phys = phys; const N2 = this.n * this.n;
    this.h0 = new Int16Array(N2).fill(NONE); this.h1 = new Int16Array(N2).fill(NONE); this.done = new Uint8Array(Math.ceil(this.n / 16) ** 2); this.tn = Math.ceil(this.n / 16); this.floors = floors;
    this.W = 176; const K = this.W * this.W * 2; this.dist = new Uint16Array(K); this.dist2 = new Uint16Array(K); this.queue = new Int32Array(K); this.ox = this.oz = 0; this.fx = this.fz = 0; this.ready = false; this.job = null;
  }
  idx(v) { return Math.floor((v + this.half) / NC); }
  pos(i) { return (i + .5) * NC - this.half; }
  /** heights are baked lazily in 8 m tiles so loading stays fast */
  bake(i, j) {
    const ti = i >> 4, tj = j >> 4, k = tj * this.tn + ti; if (this.done[k]) return; this.done[k] = 1; const n = this.n, P = this.phys, G = P.ground;
    for (let z = tj * 16; z < Math.min(n, tj * 16 + 16); z++) for (let x = ti * 16; x < Math.min(n, ti * 16 + 16); x++) {
      const wx = this.pos(x), wz = this.pos(z), c = z * n + x; let a = G.height(wx, wz), b = null, block0 = Math.abs(wx) > this.half - 4 || Math.abs(wz) > this.half - 4, block1 = false;
      if (!block0 && G.slope && G.slope(wx, wz) > 1.1) block0 = true;
      const g = P.grid[P.cell(wz) * P.n + P.cell(wx)]; 
      if (g) {
        for (const q of g) { if (!(q.f & (F.RAMP | F.FLOOR)) || q.f & F.NONAV) continue; const lx = Physics.lx(q, wx, wz), lz = Physics.lz(q, wx, wz); if (Math.abs(lx) > q.hx || Math.abs(lz) > q.hz) continue; if (q.f & F.RAMP) { const y = Physics.rampY(q, lz); if (y > a) a = y; } else if (q.y1 > a + 1.6) b = q.y1; else if (q.y1 > a) a = q.y1; }
        if (!(block0 && b === null)) this.near(wx, wz, (q, d) => { if (q.f & (F.RAMP | F.FLOOR | F.NONAV)) return; const top = q.y1, bot = q.y0; if (top > a + .45 && bot < a + 1.6) block0 = true; if (b !== null && top > b + .45 && bot < b + 1.6) block1 = true; });
      }
      this.h0[c] = block0 ? NONE : Math.round(a * 50); this.h1[c] = b === null || block1 ? NONE : Math.round(b * 50);
    }
  }
  near(x, z, fn) { const P = this.phys; for (let j = P.cell(z - R); j <= P.cell(z + R); j++) for (let i = P.cell(x - R); i <= P.cell(x + R); i++) { const g = P.grid[j * P.n + i]; if (g) for (const b of g) { const lx = Math.abs(Physics.lx(b, x, z)) - b.hx, lz = Math.abs(Physics.lz(b, x, z)) - b.hz; if (lx < R && lz < R && (lx <= 0 || lz <= 0 || lx * lx + lz * lz < R * R)) fn(b); } } }
  invalidate(x, z, r) { for (let j = this.idx(z - r) >> 4; j <= this.idx(z + r) >> 4; j++) for (let i = this.idx(x - r) >> 4; i <= this.idx(x + r) >> 4; i++) if (i >= 0 && j >= 0 && i < this.tn && j < this.tn) this.done[j * this.tn + i] = 0; }
  h(i, j, l) { if (i < 0 || j < 0 || i >= this.n || j >= this.n) return NONE; if (!this.done[(j >> 4) * this.tn + (i >> 4)]) this.bake(i, j); return (l ? this.h1 : this.h0)[j * this.n + i]; }
  /** level index whose surface is closest to y, or -1 */
  level(i, j, y) { const a = this.h(i, j, 0), b = this.h(i, j, 1), v = y * 50; if (b !== NONE && (a === NONE || Math.abs(b - v) < Math.abs(a - v))) return Math.abs(b - v) < 90 ? 1 : -1; return a !== NONE && Math.abs(a - v) < 90 ? 0 : -1; }
  walkable(x, z, y) { return this.level(this.idx(x), this.idx(z), y) >= 0; }

  /** starts recomputing the flow field around (x,z,y); work is sliced by step() */
  begin(x, z, y) {
    const gx = this.idx(x), gz = this.idx(z); let l = this.level(gx, gz, y), sx = gx, sz = gz;
    if (l < 0) outer: for (let r = 1; r < 7; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const q = this.level(gx + i, gz + j, y); if (q >= 0) { l = q; sx = gx + i; sz = gz + j; break outer; } }
    if (l < 0) return false; const W = this.W, J = { ox: gx - W / 2, oz: gz - W / 2, head: 0, tail: 0 }; this.dist2.fill(65535); const s = ((sz - J.oz) * W + sx - J.ox) * 2 + l; this.dist2[s] = 0; this.queue[J.tail++] = s; this.job = J; return true;
  }
  /** bucketless 8-neighbour BFS with diagonal cost folded in (10/14) through a relaxed FIFO */
  step(budget = 9000) {
    const J = this.job; if (!J) return false; const W = this.W, D = this.dist2, Q = this.queue, cap = Q.length;
    while (budget-- > 0 && J.head !== J.tail) {
      const k = Q[J.head]; J.head = (J.head + 1) % cap; const l = k & 1, c = k >> 1, cx = c % W, cz = (c - cx) / W, d = D[k], hh = this.h(J.ox + cx, J.oz + cz, l);
      for (let q = 0; q < 8; q++) {
        const ix = DX[q], iz = DZ[q], nx = cx + ix, nz = cz + iz; if (nx < 1 || nz < 1 || nx >= W - 1 || nz >= W - 1) continue;
        for (let m = 0; m < 2; m++) { const v = this.h(J.ox + nx, J.oz + nz, m); if (v === NONE || Math.abs(v - hh) > 28) continue; if (q > 3 && (!this.open(J.ox + nx, J.oz + cz, hh) || !this.open(J.ox + cx, J.oz + nz, hh))) continue; const nd = d + (q > 3 ? 14 : 10), t = (nz * W + nx) * 2 + m; if (nd < D[t]) { D[t] = nd; Q[J.tail] = t; J.tail = (J.tail + 1) % cap; } }
      }
    }
    if (J.head === J.tail) { [this.dist, this.dist2] = [this.dist2, this.dist]; this.ox = J.ox; this.oz = J.oz; this.ready = true; this.job = null; return true; } return false;
  }
  open(i, j, hh) { for (let m = 0; m < 2; m++) { const v = this.h(i, j, m); if (v !== NONE && Math.abs(v - hh) <= 28) return true; } return false; }
  /** distance (metres) to the player along walkable ground, Infinity when unknown */
  distance(x, z, y) { const k = this.key(x, z, y); return k < 0 || this.dist[k] === 65535 ? Infinity : this.dist[k] / 10 * NC; }
  key(x, z, y) { if (!this.ready) return -1; const i = this.idx(x), j = this.idx(z), a = i - this.ox, b = j - this.oz; if (a < 1 || b < 1 || a >= this.W - 1 || b >= this.W - 1) return -1; let l = this.level(i, j, y); if (l < 0) { return -1; } return (b * this.W + a) * 2 + l; }
  /** direction to walk from here towards the player; writes out.x/out.z, false when unreachable */
  flow(x, z, y, out) {
    let i = this.idx(x), j = this.idx(z), k = this.key(x, z, y); const W = this.W;
    if (k < 0 || this.dist[k] === 65535) {   // standing in a blocked cell: head for the best neighbour
      let bd = 65535, bx = 0, bz = 0; if (!this.ready) return false;
      for (let r = 1; r < 4 && bd === 65535; r++) for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { const a = i + p - this.ox, b = j + q - this.oz; if (a < 1 || b < 1 || a >= W - 1 || b >= W - 1) continue; const l = this.level(i + p, j + q, y); if (l < 0) continue; const d = this.dist[(b * W + a) * 2 + l]; if (d < bd) { bd = d; bx = p; bz = q; } }
      if (bd === 65535) return false; const d = Math.hypot(bx, bz) || 1; out.x = bx / d; out.z = bz / d; return true;
    }
    const a = i - this.ox, b = j - this.oz, hh = this.h(i, j, k & 1); let sx = 0, sz = 0; const d0 = this.dist[k]; if (d0 === 0) return false; let best = d0, tx = 0, tz = 0;
    for (let q = 0; q < 8; q++) { const nx = a + DX[q], nz = b + DZ[q]; let dn = 65535; for (let m = 0; m < 2; m++) { const v = this.h(i + DX[q], j + DZ[q], m); if (v !== NONE && Math.abs(v - hh) <= 28) dn = Math.min(dn, this.dist[(nz * W + nx) * 2 + m]); }
      if (dn === 65535) continue; if (q > 3 && (!this.open(i + DX[q], j, hh) || !this.open(i, j + DZ[q], hh))) continue; if (dn < best) { best = dn; tx = DX[q]; tz = DZ[q]; } const w = Math.max(0, d0 - dn); if (w > 0) { const l = q > 3 ? .7071 : 1; sx += DX[q] * l * w; sz += DZ[q] * l * w; } }
    if (best === d0) return false; const l = Math.hypot(sx, sz); if (l > .01) { const cx = sx / l, cz = sz / l; if (this.open(this.idx(x + cx * .6), this.idx(z + cz * .6), hh)) { out.x = cx; out.z = cz; return true; } }
    const m = Math.hypot(tx, tz); out.x = tx / m; out.z = tz / m; return true;
  }
  /** bounded A*; returns world points [[x,z]...] (string-pulled) or null */
  path(ax, az, ay, bx, bz, by, limit = 5000) {
    const n = this.n; let si = this.idx(ax), sj = this.idx(az), gi = this.idx(bx), gj = this.idx(bz), sl = this.level(si, sj, ay), gl = this.level(gi, gj, by);
    if (sl < 0) { const q = this.nearest(si, sj, ay); if (!q) return null;[si, sj, sl] = q; } if (gl < 0) { const q = this.nearest(gi, gj, by); if (!q) return null;[gi, gj, gl] = q; }
    const key = (i, j, l) => (j * n + i) * 2 + l, open = new Heap(), g = new Map(), from = new Map(), goal = key(gi, gj, gl), start = key(si, sj, sl), H = (i, j) => { const dx = Math.abs(i - gi), dz = Math.abs(j - gj); return 10 * (dx + dz) - 6 * Math.min(dx, dz); };
    g.set(start, 0); open.push(start, H(si, sj)); let found = false, bestK = start, bestH = H(si, sj);
    while (open.size && limit-- > 0) {
      const k = open.pop(); if (k === goal) { found = true; bestK = k; break; } const l = k & 1, c = k >> 1, i = c % n, j = (c - i) / n, gk = g.get(k), hh = this.h(i, j, l);
      for (let q = 0; q < 8; q++) { const x = i + DX[q], z = j + DZ[q]; for (let m = 0; m < 2; m++) { const v = this.h(x, z, m); if (v === NONE || Math.abs(v - hh) > 28) continue; if (q > 3 && (!this.open(x, j, hh) || !this.open(i, z, hh))) continue; const t = key(x, z, m), ng = gk + (q > 3 ? 14 : 10); if (ng < (g.get(t) ?? Infinity)) { g.set(t, ng); from.set(t, k); const h = H(x, z); if (h < bestH) { bestH = h; bestK = t; } open.push(t, ng + h); } } }
    }
    if (bestK === start) return null; const pts = []; for (let k = bestK; k !== undefined; k = from.get(k)) { const l = k & 1, c = k >> 1, i = c % n, j = (c - i) / n; pts.push([this.pos(i), this.pos(j), this.h(i, j, l) / 50]); } pts.reverse();
    const out = []; let a = 0; while (a < pts.length - 1) { let b = Math.min(pts.length - 1, a + 24); while (b > a + 1 && !this.line(pts[a], pts[b])) b--; out.push(pts[b]); a = b; } out.complete = found; return out;
  }
  nearest(i, j, y) { for (let r = 1; r < 8; r++) for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { if (Math.max(Math.abs(p), Math.abs(q)) !== r) continue; const l = this.level(i + p, j + q, y); if (l >= 0) return [i + p, j + q, l]; } return null; }
  line(a, b) { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), s = Math.ceil(d / .3); let y = a[2]; for (let k = 1; k <= s; k++) { const t = k / s, i = this.idx(a[0] + (b[0] - a[0]) * t), j = this.idx(a[1] + (b[1] - a[1]) * t), l = this.level(i, j, y); if (l < 0) return false; const h = this.h(i, j, l) / 50; if (Math.abs(h - y) > .56) return false; y = h; } return true; }
}
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
class Heap {
  constructor() { this.k = []; this.p = []; } get size() { return this.k.length; }
  push(k, p) { let i = this.k.length; this.k.push(k); this.p.push(p); while (i) { const q = (i - 1) >> 1; if (this.p[q] <= p) break; this.k[i] = this.k[q]; this.p[i] = this.p[q]; i = q; } this.k[i] = k; this.p[i] = p; }
  pop() { const r = this.k[0], k = this.k.pop(), p = this.p.pop(), n = this.k.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && this.p[c + 1] < this.p[c]) c++; if (this.p[c] >= p) break; this.k[i] = this.k[c]; this.p[i] = this.p[c]; i = c; } this.k[i] = k; this.p[i] = p; } return r; }
}
