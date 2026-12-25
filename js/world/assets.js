// Owns the texture arrays, the shared world materials and the prop geometry library.
import * as THREE from '../../vendor/three.module.min.js';
import { arrayMaterial, textureArray, patch } from '../render/materials.js';

export class WorldAssets {
  constructor(tiles, props) { this.tiles = tiles; this.props = props; this.meta = props.meta.props; this.geo = {}; this.layer = Object.fromEntries(tiles.meta.layers.map((l, i) => [l.name, i])); this.tileScale = tiles.meta.layers.map((l) => 1 / l.scale); }

  async build(renderer, q, tick = () => {}) {
    const T = this.tiles, P = this.props, nT = T.meta.layers.length, nP = P.meta.metals.length;
    const load = async (pak, pre, n, size) => { const out = []; for (let i = 0; i < n; i += 6) { out.push(...await Promise.all(Array.from({ length: Math.min(6, n - i) }, (_, k) => pak.bitmap(`${pre}${i + k}`, size)))); tick(6); } return out; };
    this.tA = textureArray(renderer, await load(T, 'a', nT, q.tile), q.tile, { srgb: true, aniso: q.aniso }); this.tN = textureArray(renderer, await load(T, 'n', nT, q.tileN), q.tileN, { aniso: q.aniso > 2 ? 4 : 1 });
    this.pA = textureArray(renderer, await load(P, 'a', nP, q.prop), q.prop, { srgb: true, aniso: 4 }); this.pN = textureArray(renderer, await load(P, 'n', nP, q.propN), q.propN);
    const metals = T.meta.layers.map((l) => l.metal), pm = P.meta.metals;
    this.mat = { world: arrayMaterial({ albedo: this.tA, nrm: this.tN, metals }), ground: arrayMaterial({ albedo: this.tA, nrm: this.tN, metals, ground: true }) };
    this.inst = [arrayMaterial({ albedo: this.tA, nrm: this.tN, metals, instanced: true, doubleSide: true }), arrayMaterial({ albedo: this.pA, nrm: this.pN, metals: pm, instanced: true })];
    this.single = [arrayMaterial({ albedo: this.tA, nrm: this.tN, metals, doubleSide: true }), arrayMaterial({ albedo: this.pA, nrm: this.pN, metals: pm })];
    this.signTex = await P.texture('signs', { srgb: true }); this.signMat = new THREE.MeshStandardMaterial({ map: this.signTex, roughness: .7 }); basicFog(this.signMat);
  }
  has(name) { return name in this.meta; }
  /** {0: tiling part, 1: textured part} for one LOD */
  geometry(name, lod = 0) {
    const m = this.meta[name]; if (!m) throw new Error(`Unknown prop ${name}`); lod = Math.min(lod, m.l.length - 1); const k = name + lod; if (this.geo[k]) return this.geo[k];
    const r = {}; for (const [a, s] of Object.entries(m.l[lod])) r['tp'.indexOf(a)] = decode(this.props, `${name}.${lod}.${'tp'.indexOf(a)}`, s); return (this.geo[k] = r);
  }
  /** a free-standing THREE.Group of a prop (dropped items, crates, icons) */
  object(name, lod = 0) {
    const g = new THREE.Group(); for (const [a, geo] of Object.entries(this.geometry(name, lod))) { const m = new THREE.Mesh(geo, this.single[a]); m.castShadow = m.receiveShadow = true; g.add(m); } return g;
  }
  sign(name, w, h) { const u = this.props.meta.signs[name], g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) ? u[2] : u[0], a.getY(i) ? u[1] : u[3]); return g; }
}
function basicFog(m) { patch(m, 'sign'); }

function decode(pak, name, [nv, ni]) {
  let o = pak.offset(name); const b = pak.buffer, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b, o, nv * 3), 3)); o += nv * 12;
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(b, o, nv * 4), 4, true)); o += nv * 4;
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b, o, nv * 2), 2)); o += nv * 8;
  g.setAttribute('color', new THREE.BufferAttribute(srgb8(new Uint8Array(b, o, nv * 4)), 4, true)); o += nv * 4;
  g.setAttribute('aLay', new THREE.BufferAttribute(new Uint8Array(b, o, nv * 4), 4)); o += nv * 4;
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, o, ni), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
/** tints are authored in sRGB; vertex colours are used linearly */
const LUT = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * Math.pow(i / 255, 1.9)));
export function srgb8(a) { const o = new Uint8Array(a.length); for (let i = 0; i < a.length; i += 4) { o[i] = LUT[a[i]]; o[i + 1] = LUT[a[i + 1]]; o[i + 2] = LUT[a[i + 2]]; o[i + 3] = 255; } return o; }
