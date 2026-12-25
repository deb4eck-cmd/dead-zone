// Builds weapon models from parts, including every mounted attachment. Used by the first-person view, icons, racks and drops.
import * as THREE from '../../vendor/three.module.min.js';
import { meshGeometry } from '../core/pak.js';
import { packedMaterial, basic } from './materials.js';
import { WEAPONS, ATTACH } from '../game/data/weapons.js';

const TINT = [[1, 1, 1], [.95, 1.04, .88], [.82, .97, 1.2], [1.03, .92, 1.14], [1.5, 1.14, .58]];
const SIGHT = { reddot: .033, holo: .035, scope4: .036, scope8: .040 }, BLEN = { barrel_long: .290, barrel_heavy: .178, barrel_short: .070 }, MLEN = { suppressor: .171, suppressor9: .1265, brake: .064 };

export class WeaponLib {
  constructor(pak) { this.pak = pak; this.w = pak.meta.w; this.geo = {}; this.mats = {}; this.tex = {}; this.indoor = { value: 1 }; }
  async load(size, tick = () => {}) { const names = [...new Set(Object.values(this.w).map((v) => v.tex))]; for (const n of names) { this.tex[n] = { a: await this.pak.texture(n + '.a', { srgb: true, size, aniso: 8 }), n: await this.pak.texture(n + '.n', { size }), m: this.pak.has(n + '.m') ? await this.pak.texture(n + '.m', { size: size ? size / 2 : 0 }) : null }; tick(); } }
  geometry(w, part) { const k = w + '/' + part; return this.geo[k] || (this.geo[k] = meshGeometry(this.pak, k, this.w[w].parts[part])); }
  material(tex, vm, tint = [1, 1, 1]) { const k = tex + vm + tint.join(); if (!this.mats[k]) { const t = this.tex[tex]; this.mats[k] = packedMaterial({ map: t.a, nrm: t.n, metal: t.m, viewmodel: vm, tint, indoor: vm ? this.indoor : { value: 1 } }); } return this.mats[k]; }
  mesh(w, part, mat, vm) { const m = new THREE.Mesh(this.geometry(w, part), mat); m.castShadow = !vm; m.receiveShadow = true; m.frustumCulled = !vm; return m; }
  /** {root, n: named nodes, anchors: {muzzle, sight, ...}, optic, hasLight} in weapon space (muzzle -Z, origin = grip) */
  build(stack, vm = false) {
    const def = WEAPONS[stack.id], M = this.w[def.model], root = new THREE.Group(), n = {}, at = stack.att || {}, t0 = TINT[Math.max(0, (stack.r ?? def.rarity) >= 3 || (stack.r ?? 0) > def.rarity ? stack.r ?? def.rarity : 0)], bt = M.tint || [1, 1, 1], mat = this.material(M.tex, vm, bt.map((v, i) => v * t0[i])), kit = this.material('kit', vm), an = Object.fromEntries(Object.entries(M.a || {}).map(([k, v]) => [k, new THREE.Vector3(...v)])), parts = Object.keys(M.parts);
    const optic = at.optic, hide = new Set(['magx', 'round', 'shell', 'railpiece']); if (at.mag) { hide.delete('magx'); if (def.model !== 'shotgun') hide.add('mag'); } if (at.barrel) hide.add('barrel'); if (optic) { hide.add('irons'); hide.add('optic'); hide.add('opticglass'); hide.delete('railpiece'); }
    for (const p of parts) { const h = new THREE.Group(); h.name = p; if (!hide.has(p) || ['round', 'shell'].includes(p)) h.add(this.mesh(def.model, p, mat, vm)); if (p === 'shell' || p === 'round') h.visible = false; n[p] = h; root.add(h); } n.magazine = at.mag && def.model !== 'shotgun' ? n.magx : n.mag;
    const put = (part, pos, parent = root) => { const m = this.mesh('x', part, kit, vm); m.position.copy(pos); parent.add(m); return m; }; let muzzle = (an.muzzle || new THREE.Vector3()).clone(), sight = (an.sight || new THREE.Vector3()).clone();
    if (at.barrel) { put(at.barrel, an.cut); muzzle = an.cut.clone(); muzzle.z -= BLEN[at.barrel]; if (def.model === 'smg' && at.barrel === 'barrel_short') muzzle.z = an.cut.z - BLEN.barrel_short; }
    if (at.muzzle) { const p = ATTACH[at.muzzle].part, m = put(p, muzzle), k = M.r / .0085; m.scale.set(k, k, 1); muzzle.z -= MLEN[p]; }
    if (optic) { const par = def.model === 'pistol' ? n.slide : root; if (def.model === 'akm') put('rail', an.rail); put(ATTACH[optic].part, an.rail, par); sight = an.rail.clone(); sight.y += SIGHT[optic]; } else if (def.model === 'sniper') sight = an.scope.clone();
    if (at.under) { const p = ATTACH[at.under].part; put(p, at.under === 'light' ? an.light : an.under, def.model === 'shotgun' && at.under !== 'light' ? n.slide : root); }
    if (vm && (optic === 'reddot' || optic === 'holo')) { const g = new THREE.PlaneGeometry(1, 1), m = basic({ map: reticle(optic), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, toneMapped: false }, 'reticle', { v: [['#include <common>', '#include <common>\nuniform mat4 uVMProj;'], ['#include <project_vertex>', '#include <project_vertex>\n gl_Position = uVMProj * mvPosition; gl_Position.z = -.97 * gl_Position.w;']] }); m.color.setRGB(5, .5, .35); const q = new THREE.Mesh(g, m); q.position.copy(sight); q.position.z -= 1; q.scale.setScalar(optic === 'holo' ? .062 : .012); q.frustumCulled = false; q.renderOrder = 60; root.add(q); n.reticle = q; }
    return { root, n, a: { ...an, muzzle, sight }, meta: M, def, optic: optic || (def.scoped ? 'scoped' : null), light: at.under === 'light' };
  }
  /** gloved arm; the forearm is bent at the wrist by (rx down, ry sideways) radians so elbows leave the view naturally */
  arm(pose, vm = true, rx = 0, ry = 0) {
    const m = this.mesh('arms', pose, this.material('arms', vm, vm ? [1.75, 1.7, 1.6] : [1, 1, 1]), vm); if (!rx && !ry) return m; const k = `arms/${pose}:${rx.toFixed(2)}:${ry.toFixed(2)}`;
    if (!this.geo[k]) { const g = (this.geo[k] = m.geometry.clone()), P = g.attributes.position, N = g.attributes.normal, v = new THREE.Vector3(), e = new THREE.Euler(0, 0, 0, 'YXZ'), piv = new THREE.Vector3(pose[0] === 'L' ? -.02 : .02, -.005, .075); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const t = Math.min(1, Math.max(0, (v.z - .045) / .085)), w = t * t * (3 - 2 * t); if (!w) continue; e.set(rx * w, ry * w, 0); v.sub(piv).applyEuler(e).add(piv); P.setXYZ(i, v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyEuler(e); N.setXYZ(i, v.x, v.y, v.z); } } m.geometry = this.geo[k]; return m;
  }
}
const RT = {};
function reticle(k) { if (RT[k]) return RT[k]; const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), x = c.getContext('2d'); x.translate(64, 64); x.fillStyle = x.strokeStyle = '#fff'; if (k === 'holo') { x.lineWidth = 4; x.beginPath(); x.arc(0, 0, 46, 0, 7); x.stroke(); for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.fillRect(-2, 42, 4, 16); } x.beginPath(); x.arc(0, 0, 4.4, 0, 7); x.fill(); } else { const g = x.createRadialGradient(0, 0, 6, 0, 0, 58); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(-64, -64, 128, 128); } return (RT[k] = new THREE.CanvasTexture(c)); }
