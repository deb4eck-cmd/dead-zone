// Static collision world: yaw-rotated boxes, ramps, ground height, ray casts. No rendering dependencies.
export const F = { SOLID: 1, RAMP: 2, LOW: 4, NONAV: 8, THIN: 16, FLOOR: 32 };   // LOW: does not block sight, THIN: bullets pass (chain-link)
export const SURF = { dirt: 0, stone: 1, wood: 2, metal: 3 };
const CELL = 4;

export class Physics {
  constructor(half, ground) { this.half = half; this.n = Math.ceil(half * 2 / CELL); this.grid = Array.from({ length: this.n * this.n }, () => null); this.ground = ground; this.b = []; this.stamp = 0; }
  cell(v) { const c = Math.floor((v + this.half) / CELL); return c < 0 ? 0 : c >= this.n ? this.n - 1 : c; }
  /** box centre/half extents, yaw r, vertical span y0..y1 */
  add(x, z, hx, hz, y0, y1, r = 0, flags = F.SOLID, surf = SURF.stone, extra = null) {
    const c = Math.cos(r), s = Math.sin(r), b = { x, z, hx, hz, y0, y1, c, s, r, f: flags, surf, m: 0, on: true, ...extra }; this.b.push(b);
    const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz; b.ex = ex; b.ez = ez;
    for (let j = this.cell(z - ez); j <= this.cell(z + ez); j++) for (let i = this.cell(x - ex); i <= this.cell(x + ex); i++) { const k = j * this.n + i; (this.grid[k] || (this.grid[k] = [])).push(b); }
    return b;
  }
  remove(b) { b.on = false; for (let j = this.cell(b.z - b.ez); j <= this.cell(b.z + b.ez); j++) for (let i = this.cell(b.x - b.ex); i <= this.cell(b.x + b.ex); i++) { const g = this.grid[j * this.n + i]; const k = g ? g.indexOf(b) : -1; if (k >= 0) g.splice(k, 1); } }
  /** local coordinates of a world point */
  static lx(b, x, z) { return (x - b.x) * b.c - (z - b.z) * b.s; }
  static lz(b, x, z) { return (x - b.x) * b.s + (z - b.z) * b.c; }
  /** height of a ramp surface: rises from y0 at local -z to y1 at local +z */
  static rampY(b, lz) { const t = Math.min(1, Math.max(0, (lz + b.hz) / (2 * b.hz))); return b.y0 + (b.y1 - b.y0) * t; }

  /** Highest standable surface at or below y+step. Returns {y, surf, box}. */
  floor(x, z, y, step = .5, out = { y: 0, surf: 0, box: null }) {
    let best = this.ground.height(x, z); out.surf = this.ground.surface(x, z); out.box = null; const g = this.grid[this.cell(z) * this.n + this.cell(x)];
    if (g) for (const b of g) {
      const lx = Physics.lx(b, x, z); if (lx > b.hx || lx < -b.hx) continue; const lz = Physics.lz(b, x, z); if (lz > b.hz || lz < -b.hz) continue;
      const top = b.f & F.RAMP ? Physics.rampY(b, lz) : b.y1; if (top <= y + step && top > best) { best = top; out.surf = b.surf; out.box = b; }
    }
    out.y = best; return out;
  }
  /** lowest underside above head height, for jumping and crouching */
  ceiling(x, z, y, r = .2) {
    let best = Infinity; const g = this.grid[this.cell(z) * this.n + this.cell(x)];
    if (g) for (const b of g) { if (b.f & F.RAMP || b.y0 < y || b.y0 > best) continue; if (Math.abs(Physics.lx(b, x, z)) < b.hx + r && Math.abs(Physics.lz(b, x, z)) < b.hz + r) best = b.y0; } return best;
  }
  /** Pushes a vertical cylinder out of every box; p = {x,z}. Returns true when touching something. */
  resolve(p, r, y, h, step = .5) {
    let hit = false; const y0 = y + step, y1 = y + h;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false; const a0 = this.cell(p.x - r), a1 = this.cell(p.x + r), b0 = this.cell(p.z - r), b1 = this.cell(p.z + r);
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) {
        const g = this.grid[j * this.n + i]; if (!g) continue;
        for (const b of g) {
          if (b.y1 <= y0 || b.y0 >= y1 || b.f & F.FLOOR) continue; const dx = p.x - b.x, dz = p.z - b.z; if (Math.abs(dx) > b.ex + r || Math.abs(dz) > b.ez + r) continue;
          const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c; if (b.f & F.RAMP && Physics.rampY(b, lz) <= y0) continue;
          const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz)); let ox = lx - qx, oz = lz - qz; const d2 = ox * ox + oz * oz; if (d2 >= r * r) continue;
          let px, pz;
          if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (r - d) / d; px = ox * k; pz = oz * k; } else { const ax = b.hx - Math.abs(lx), az = b.hz - Math.abs(lz); if (ax < az) { px = (lx < 0 ? -1 : 1) * (ax + r); pz = 0; } else { px = 0; pz = (lz < 0 ? -1 : 1) * (az + r); } }
          p.x += px * b.c + pz * b.s; p.z += -px * b.s + pz * b.c; hit = moved = true;
        }
      }
      if (!moved) break;
    }
    const m = this.half - 3; p.x = Math.max(-m, Math.min(m, p.x)); p.z = Math.max(-m, Math.min(m, p.z)); return hit;
  }
  /**
   * Ray against boxes and terrain. skip = flags to ignore. Returns null or {t,x,y,z,nx,ny,nz,surf,box}.
   */
  ray(ox, oy, oz, dx, dy, dz, max, skip = 0) {
    const st = ++this.stamp, N = this.n, inv = 1 / CELL; let best = max, bb = null, nx = 0, ny = 0, nz = 0;
    let i = this.cell(ox), j = this.cell(oz); const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1, H = this.half;
    const tdx = dx ? Math.abs(CELL / dx) : Infinity, tdz = dz ? Math.abs(CELL / dz) : Infinity;
    let tx = dx ? ((i + (dx > 0 ? 1 : 0)) * CELL - H - ox) / dx : Infinity, tz = dz ? ((j + (dz > 0 ? 1 : 0)) * CELL - H - oz) / dz : Infinity;
    for (let guard = 0; guard < 600; guard++) {
      const g = this.grid[j * N + i];
      if (g) for (const b of g) {
        if (b.st === st || b.f & skip) continue; b.st = st;
        const rx = ox - b.x, rz = oz - b.z, lx = rx * b.c - rz * b.s, lz = rx * b.s + rz * b.c, ux = dx * b.c - dz * b.s, uz = dx * b.s + dz * b.c; let t0 = 0, t1 = best, ax = -1, sg = 0;
        if (Math.abs(ux) < 1e-9) { if (Math.abs(lx) > b.hx) continue; } else { let a = (-b.hx - lx) / ux, c = (b.hx - lx) / ux, s = -1; if (a > c) { const q = a; a = c; c = q; s = 1; } if (a > t0) { t0 = a; ax = 0; sg = s; } if (c < t1) t1 = c; if (t0 > t1) continue; }
        if (Math.abs(uz) < 1e-9) { if (Math.abs(lz) > b.hz) continue; } else { let a = (-b.hz - lz) / uz, c = (b.hz - lz) / uz, s = -1; if (a > c) { const q = a; a = c; c = q; s = 1; } if (a > t0) { t0 = a; ax = 2; sg = s; } if (c < t1) t1 = c; if (t0 > t1) continue; }
        if (b.f & F.RAMP) {   // solve against the sloped top
          const k = (b.y1 - b.y0) / (2 * b.hz), f0 = oy - (b.y0 + (lz + b.hz) * k), fd = dy - uz * k; if (Math.abs(fd) < 1e-9) continue; const t = -f0 / fd; if (t < t0 || t > t1) continue; const l = Math.hypot(1, k); best = t; bb = b; ny = 1 / l; nx = -k / l * b.s; nz = -k / l * b.c; continue;
        }
        if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) continue; } else { let a = (b.y0 - oy) / dy, c = (b.y1 - oy) / dy, s = -1; if (a > c) { const q = a; a = c; c = q; s = 1; } if (a > t0) { t0 = a; ax = 1; sg = s; } if (c < t1) t1 = c; if (t0 > t1) continue; }
        if (ax < 0 || t0 >= best) continue; best = t0; bb = b; if (ax === 1) { nx = nz = 0; ny = sg; } else { const px = ax === 0 ? sg : 0, pz = ax === 2 ? sg : 0; nx = px * b.c + pz * b.s; nz = -px * b.s + pz * b.c; ny = 0; }
      }
      const t = Math.min(tx, tz); if (t > best) break; if (tx < tz) { i += si; tx += tdx; } else { j += sj; tz += tdz; } if (i < 0 || j < 0 || i >= N || j >= N) break;
    }
    // terrain march with bisection
    let tg = -1; const step = 1.5; let pt = 0, pd = oy - this.ground.height(ox, oz);
    if (dy < .35) for (let t = step; ; t += step) { const q = Math.min(t, best), d = oy + dy * q - this.ground.height(ox + dx * q, oz + dz * q); if (d < 0 && pd >= 0) { let a = pt, c = q; for (let k = 0; k < 7; k++) { const m = (a + c) / 2; if (oy + dy * m - this.ground.height(ox + dx * m, oz + dz * m) < 0) c = m; else a = m; } tg = c; break; } pt = q; pd = d; if (q >= best) break; }
    if (tg >= 0) { const x = ox + dx * tg, z = oz + dz * tg; return { t: tg, x, y: oy + dy * tg, z, nx: 0, ny: 1, nz: 0, surf: this.ground.surface(x, z), box: null }; }
    return bb ? { t: best, x: ox + dx * best, y: oy + dy * best, z: oz + dz * best, nx, ny, nz, surf: bb.surf, box: bb } : null;
  }
  /** can a see b? */
  clear(ax, ay, az, bx, by, bz, skip = F.LOW | F.THIN) { const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz); if (d < .01) return true; return !this.ray(ax, ay, az, dx / d, dy / d, dz / d, d - .05, skip); }
}
