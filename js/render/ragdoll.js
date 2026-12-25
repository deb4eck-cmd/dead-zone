// Verlet ragdoll that takes over a Body when it dies. Points sit on the joints; bone rotations are rebuilt from the simulated directions.
import * as THREE from '../../vendor/three.module.min.js';
const P = ['spine04', 'neck01', 'head', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'upperarm01.R', 'lowerarm01.R', 'wrist.R', 'upperleg01.L', 'lowerleg01.L', 'foot.L', 'upperleg01.R', 'lowerleg01.R', 'foot.R', 'spine02'];
const I = Object.fromEntries(P.map((n, i) => [n, i])), TOP = P.length, N = TOP + 1;
const LINK = [['spine04', 'spine02', 1], ['spine02', 'neck01', 1], ['spine04', 'neck01', 1], ['neck01', 'head', 1], ['neck01', 'upperarm01.L', 1], ['neck01', 'upperarm01.R', 1], ['upperarm01.L', 'upperarm01.R', 1], ['spine02', 'upperarm01.L', 1], ['spine02', 'upperarm01.R', 1], ['spine04', 'upperleg01.L', 1], ['spine04', 'upperleg01.R', 1], ['upperleg01.L', 'upperleg01.R', 1], ['spine02', 'upperleg01.L', 1], ['spine02', 'upperleg01.R', 1], ['upperarm01.L', 'upperleg01.R', .3], ['upperarm01.R', 'upperleg01.L', .3], ['upperarm01.L', 'lowerarm01.L', 1], ['lowerarm01.L', 'wrist.L', 1], ['upperarm01.R', 'lowerarm01.R', 1], ['lowerarm01.R', 'wrist.R', 1], ['upperleg01.L', 'lowerleg01.L', 1], ['lowerleg01.L', 'foot.L', 1], ['upperleg01.R', 'lowerleg01.R', 1], ['lowerleg01.R', 'foot.R', 1]];
/** minimum distances keep limbs from folding through the body */
const MIN = [['upperleg01.L', 'foot.L', .62], ['upperleg01.R', 'foot.R', .62], ['upperarm01.L', 'wrist.L', .5], ['upperarm01.R', 'wrist.R', .5], ['lowerleg01.L', 'lowerleg01.R', .16], ['foot.L', 'foot.R', .14], ['wrist.L', 'spine02', .2], ['wrist.R', 'spine02', .2]];
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = new THREE.Quaternion(), m1 = new THREE.Matrix4();

export class Ragdoll {
  constructor(body, phys, vel, scale = 1) {
    this.b = body; this.phys = phys; const B = body.lib.bi, J = body.J; this.x = new Float32Array(N * 3); this.o = new Float32Array(N * 3); this.t = 0; this.still = 0; this.done = false; this.B = B; this.s = scale;
    body.mesh.updateMatrixWorld(true); P.forEach((n, i) => { v1.setFromMatrixPosition(body.bones[B[n]].matrixWorld); this.set(i, v1); }); v1.set(0, .2 * scale, 0).applyQuaternion(body.bones[B.head].getWorldQuaternion(q1)).add(v2.setFromMatrixPosition(body.bones[B.head].matrixWorld)); this.set(TOP, v1);
    const d = (a, b) => Math.hypot(J[B[a]][0] - J[B[b]][0], J[B[a]][1] - J[B[b]][1], J[B[a]][2] - J[B[b]][2]) * scale; this.c = LINK.map(([a, b, k]) => [I[a], I[b], d(a, b), k]); this.c.push([I.head, TOP, .2 * scale, 1], [I.neck01, TOP, d('neck01', 'head') + .19 * scale, .5]); this.m = MIN.map(([a, b, k]) => [I[a], I[b], (k > .4 ? k * (a.startsWith('upperleg') ? d(a, a.replace('upper', 'lower')) + d(a.replace('upper', 'lower'), b) : d(a, a.replace('upper', 'lower')) + d(a.replace('upper', 'lower'), b)) : k * scale)]);
    for (let i = 0; i < N; i++) { const r = .8 + Math.random() * .4, h = (this.x[i * 3 + 1] - body.mesh.position.y); const l = .4 + h * .45; for (let k = 0; k < 3; k++) this.o[i * 3 + k] = this.x[i * 3 + k] - vel[k] * r * l / 60; } this.rad = P.map((n) => (/spine|neck/.test(n) ? .12 : /head/.test(n) ? .1 : /upperleg/.test(n) ? .10 : .055) * scale); this.rad.push(.09 * scale);
    this.fl = new Float32Array(N); this.k = 0;
  }
  set(i, v) { this.x[i * 3] = this.o[i * 3] = v.x; this.x[i * 3 + 1] = this.o[i * 3 + 1] = v.y; this.x[i * 3 + 2] = this.o[i * 3 + 2] = v.z; }
  push(x, y, z, r, f) { if (this.t > 6) return; this.done = false; this.still = 0; for (let i = 0; i < N; i++) { const dx = this.x[i * 3] - x, dy = this.x[i * 3 + 1] - y, dz = this.x[i * 3 + 2] - z, d = Math.hypot(dx, dy, dz) + .1; if (d > r) continue; const k = f * (1 - d / r) / d / 60; this.o[i * 3] -= dx * k; this.o[i * 3 + 1] -= (dy + .5) * k; this.o[i * 3 + 2] -= dz * k; } }
  update(dt) { if (this.done) return; this.t += dt; const n = Math.min(3, Math.max(1, Math.round(dt * 60))); for (let i = 0; i < n; i++) this.step(1 / 60); this.pose(); }
  step(h) {
    const X = this.x, O = this.o, ph = this.phys, F = { y: 0, surf: 0, box: null }; let mv = 0; this.k++;
    for (let i = 0; i < N; i++) {
      const a = i * 3; if ((this.k + i) % 4 === 1 || this.k < 3) this.fl[i] = ph.floor(X[a], X[a + 2], X[a + 1], .35, F).y; for (let k = 0; k < 3; k++) { const v = (X[a + k] - O[a + k]) * .987; O[a + k] = X[a + k]; X[a + k] += v; mv += Math.abs(v); } X[a + 1] -= 11 * h * h;
    }
    if (this.k % 3 === 0) for (const i of [I.spine04, I.neck01, I.head]) { const p = { x: X[i * 3], z: X[i * 3 + 2] }; if (ph.resolve(p, .16, X[i * 3 + 1] - .1, .3, .05)) { X[i * 3] = p.x; X[i * 3 + 2] = p.z; } }
    for (let it = 0; it < 7; it++) {
      for (const [a, b, d, k] of this.c) this.rel(a, b, d, k); for (const [a, b, d] of this.m) { const dx = X[a * 3] - X[b * 3], dy = X[a * 3 + 1] - X[b * 3 + 1], dz = X[a * 3 + 2] - X[b * 3 + 2]; if (dx * dx + dy * dy + dz * dz < d * d) this.rel(a, b, d, .5); }
      for (let i = 0; i < N; i++) { const a = i * 3, f = this.fl[i] + this.rad[i]; if (X[a + 1] < f) { X[a + 1] = f; O[a] += (X[a] - O[a]) * .3; O[a + 2] += (X[a + 2] - O[a + 2]) * .3; if (O[a + 1] < f) O[a + 1] = f; } }
    }
    this.still = mv / N < .004 ? this.still + h : 0; if (this.still > .4 || this.t > 5) this.done = true;
  }
  rel(a, b, d, k) { const X = this.x, i = a * 3, j = b * 3, dx = X[j] - X[i], dy = X[j + 1] - X[i + 1], dz = X[j + 2] - X[i + 2], l = Math.hypot(dx, dy, dz) || 1e-4, f = (l - d) / l * .5 * k; X[i] += dx * f; X[i + 1] += dy * f; X[i + 2] += dz * f; X[j] -= dx * f; X[j + 1] -= dy * f; X[j + 2] -= dz * f; }
  at(i, o) { return o.set(this.x[i * 3], this.x[i * 3 + 1], this.x[i * 3 + 2]); }
  /** simulated points back to bone rotations (rest pose has identity rotations) */
  pose() {
    const b = this.b, B = this.B, J = b.J, bones = b.bones, W = this.W || (this.W = bones.map(() => new THREE.Quaternion())), nm = (n) => I[n], rest = (a, c, o) => o.set(J[B[c]][0] - J[B[a]][0], J[B[c]][1] - J[B[a]][1], J[B[c]][2] - J[B[a]][2]).normalize();
    const basis = (l, r, d, u, q) => { this.at(l, v1).sub(this.at(r, v2)).normalize(); this.at(u, v2).sub(this.at(d, v3)).normalize(); v3.crossVectors(v1, v2).normalize(); v2.crossVectors(v3, v1).normalize(); return q.setFromRotationMatrix(m1.makeBasis(v1, v2, v3)); };
    const root = W[B.root], up = W[B.spine02]; basis(nm('upperleg01.L'), nm('upperleg01.R'), nm('spine04'), nm('spine02'), root); basis(nm('upperarm01.L'), nm('upperarm01.R'), nm('spine02'), nm('neck01'), up);
    const set = (n, q) => W[B[n]].copy(q), limb = (n, c, par) => { rest(n, c, v1).applyQuaternion(W[B[par]]); this.at(nm(c), v2).sub(this.at(nm(n), v3)).normalize(); W[B[n]].setFromUnitVectors(v1, v2).multiply(W[B[par]]); };
    set('spine04', root); W[B.spine04].slerp(up, .3); set('neck01', up); for (const s of ['.L', '.R']) { set('clavicle' + s, up); limb('upperarm01' + s, 'lowerarm01' + s, 'spine02'); limb('lowerarm01' + s, 'wrist' + s, 'upperarm01' + s); set('wrist' + s, W[B['lowerarm01' + s]]); limb('upperleg01' + s, 'lowerleg01' + s, 'root'); limb('lowerleg01' + s, 'foot' + s, 'upperleg01' + s); set('foot' + s, W[B['lowerleg01' + s]]); }
    v1.set(0, 1, 0).applyQuaternion(up); this.at(TOP, v2).sub(this.at(I.head, v3)).normalize(); W[B.head].setFromUnitVectors(v1, v2).multiply(up); set('jaw', W[B.head]);
    const m = b.mesh; m.quaternion.identity(); this.at(I.spine04, v1); v2.set(J[B.spine04][0] - J[B.root][0], J[B.spine04][1] - J[B.root][1], J[B.spine04][2] - J[B.root][2]).multiplyScalar(this.s).applyQuaternion(root); v1.sub(v2); m.position.set(v1.x, v1.y - J[B.root][1] * this.s, v1.z); bones[0].position.set(0, J[B.root][1], 0);
    b.lib.parent.forEach((p, i) => { bones[i].quaternion.copy(p < 0 ? W[i] : q1.copy(W[p]).invert().multiply(W[i])); });
  }
}
