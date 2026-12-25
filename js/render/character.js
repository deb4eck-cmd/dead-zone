// Skinned characters: geometry decoding, clip sampling with blending, additive pose offsets.
import * as THREE from '../../vendor/three.module.min.js';

export class CharacterLibrary {
  constructor(chars, anims) {
    this.pak = chars; this.meta = chars.meta.chars; this.bones = anims.meta.bones; this.parent = anims.meta.parent; this.fps = anims.meta.fps; this.nb = this.bones.length;
    this.bi = Object.fromEntries(this.bones.map((b, i) => [b, i])); this.clips = {}; this.geos = {};
    for (const [n, c] of Object.entries(anims.meta.clips)) {
      const o = anims.offset(n), nq = c.frames * this.nb * 4;
      this.clips[n] = { ...c, dur: (c.loop ? c.frames : c.frames - 1) / this.fps, q: new Int16Array(anims.buffer, o, nq), p: new Float32Array(anims.buffer.slice(o + nq * 2, o + nq * 2 + c.frames * 12)) };
    }
  }
  geometry(name, lod) {
    const k = name + lod; if (this.geos[k]) return this.geos[k];
    const l = this.meta[name].lods[lod], b = this.pak.buffer, o = this.pak.offset(`${name}.m${lod}`), at = (i) => o + l.o[i], g = new THREE.BufferGeometry();
    const p = new Float32Array(l.v * 3), s = new Int16Array(b, at(0), l.v * 3); for (let i = 0; i < p.length; i++) p[i] = s[i] / 12000;
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(b, at(1), l.v * 3), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(b, at(2), l.v * 2), 2, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(b, at(3), l.v * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(b, at(4), l.v * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, at(5), l.i), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2); return (this.geos[k] = g);
  }
  joints(name) { const J = this.meta[name].joints; return this.bones.map((b) => J[b]); }
}

const _q = new Float32Array(4);
function sample(out, clip, nb, t) {
  let f = (t / clip.dur % 1 + 1) % 1 * (clip.loop ? clip.frames : clip.frames - 1); if (!clip.loop) f = Math.min(Math.max(t / clip.dur, 0), 1) * (clip.frames - 1);
  const a = Math.floor(f) % clip.frames, b = clip.loop ? (a + 1) % clip.frames : Math.min(a + 1, clip.frames - 1), k = f - Math.floor(f), q = clip.q, n = nb * 4;
  for (let i = 0; i < n; i++) out.q[i] = (q[a * n + i] * (1 - k) + q[b * n + i] * k) / 32767;
  for (let i = 0; i < 3; i++) out.p[i] = clip.p[a * 3 + i] * (1 - k) + clip.p[b * 3 + i] * k;
}

/** One animated body. Drives THREE.Bone objects; `pose` holds the last blended local rotations. */
export class Body {
  constructor(lib, name, material, lod = 0) {
    this.lib = lib; this.name = name; this.nb = lib.nb; this.J = lib.joints(name);
    this.bones = lib.bones.map((n, i) => { const b = new THREE.Bone(); const p = lib.parent[i]; const j = this.J[i], q = p >= 0 ? this.J[p] : [0, 0, 0]; b.position.set(j[0] - q[0], j[1] - q[1], j[2] - q[2]); b.name = n; return b; });
    lib.parent.forEach((p, i) => { if (p >= 0) this.bones[p].add(this.bones[i]); });
    const inv = this.J.map((j) => new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2]));
    this.skeleton = new THREE.Skeleton(this.bones, inv);
    this.mesh = new THREE.SkinnedMesh(lib.geometry(name, lod), material); this.mesh.add(this.bones[0]); this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.lod = lod;
    this.a = { q: new Float32Array(lib.nb * 4), p: new Float32Array(3) }; this.b = { q: new Float32Array(lib.nb * 4), p: new Float32Array(3) };
    this.out = new Float32Array(lib.nb * 4); this.rootP = new Float32Array(3); this.rootRest = this.J[0].slice();
    this.cur = null; this.prev = null; this.t = 0; this.tp = 0; this.fade = 1; this.fadeDur = .25; this.over = null; this.rate = 1;
  }
  setLod(l) { if (l !== this.lod) { this.lod = l; this.mesh.geometry = this.lib.geometry(this.name, l); } }
  play(clip, fade = .25, t0 = null) {
    if (this.cur === clip) return; this.prev = this.cur; this.tp = this.t; this.cur = clip; this.t = t0 === null ? Math.random() * this.lib.clips[clip].dur : t0; this.fade = this.prev ? 0 : 1; this.fadeDur = fade;
  }
  /** upper-body overlay */
  overlay(clip, rate = 1) { this.over = { clip, t: 0, rate, w: 0 }; }
  stopOverlay() { if (this.over) this.over.end = true; }
  update(dt) {
    const L = this.lib, n = this.nb * 4, out = this.out;
    this.t += dt * this.rate; sample(this.a, L.clips[this.cur], this.nb, this.t); out.set(this.a.q); this.rootP.set(this.a.p);
    if (this.fade < 1 && this.prev) {
      this.fade = Math.min(1, this.fade + dt / this.fadeDur); this.tp += dt * this.rate; sample(this.b, L.clips[this.prev], this.nb, this.tp); const k = this.fade * this.fade * (3 - 2 * this.fade);
      blend(out, this.b.q, 1 - k, n, null); for (let i = 0; i < 3; i++) this.rootP[i] = this.rootP[i] * k + this.b.p[i] * (1 - k);
    }
    const o = this.over;
    if (o) {
      const c = L.clips[o.clip]; o.t += dt * o.rate; o.w = Math.min(1, o.w + dt / .12); let w = o.w;
      if (!c.loop) w = Math.min(w, Math.max(0, (c.dur - o.t) / .22)); else if (o.end) { o.out = (o.out ?? 1) - dt / .2; w = Math.min(w, o.out); }
      if (w <= 0 && o.t > .05) this.over = null; else { sample(this.b, c, this.nb, o.t); blend(out, this.b.q, w, n, UPPER); }
    }
  }
  /** writes the blended pose (plus optional extra rotations {boneIndex: Quaternion}) to the bones */
  apply(extra) {
    const o = this.out;
    for (let i = 0; i < this.nb; i++) {
      const b = this.bones[i], k = i * 4, l = Math.hypot(o[k], o[k + 1], o[k + 2], o[k + 3]) || 1; b.quaternion.set(o[k] / l, o[k + 1] / l, o[k + 2] / l, o[k + 3] / l);
      const e = extra && extra[i]; if (e) b.quaternion.multiply(e);
    }
    this.bones[0].position.set(this.rootRest[0] + this.rootP[0], this.rootRest[1] + this.rootP[1], this.rootRest[2] + this.rootP[2]);
  }
}
let UPPER = null;
/** bones affected by overlays: spine and everything above; root and legs keep the locomotion clip */
export function setUpperMask(lib) { UPPER = new Float32Array(lib.nb); lib.bones.forEach((b, i) => { UPPER[i] = /leg|foot|root/.test(b) ? 0 : b === 'spine04' ? .6 : 1; }); }
function blend(out, q, w, n, mask) {
  for (let i = 0; i < n; i += 4) {
    const m = w * (mask ? mask[i >> 2] : 1); if (!m) continue; const s = out[i] * q[i] + out[i + 1] * q[i + 1] + out[i + 2] * q[i + 2] + out[i + 3] * q[i + 3] < 0 ? -m : m, r = 1 - m;
    out[i] = out[i] * r + q[i] * s; out[i + 1] = out[i + 1] * r + q[i + 1] * s; out[i + 2] = out[i + 2] * r + q[i + 2] * s; out[i + 3] = out[i + 3] * r + q[i + 3] * s;
  }
}
