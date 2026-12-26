// Drivable cars and the mini plane: parking, driving, flying, chase camera and engine sound.
import * as THREE from '../../vendor/three.module.min.js';
import { F } from '../world/physics.js';
import { angDiff, clamp, damp, lerp } from '../core/util.js';

const DE = typeof navigator !== 'undefined' && /^de/i.test(navigator.language);
const T = (de, en) => (DE ? de : en);
export const KINDS = {   // half width, half length, top speed (m/s), camera distance and height
  jeep: { name: T('Jeep', 'jeep'), hw: .84, hl: 1.67, max: 24, cam: 7, up: 1.6 },
  wagon: { name: T('Kombi', 'station wagon'), hw: .84, hl: 2.17, max: 26, cam: 7.5, up: 1.5, flip: true },
  sedan: { name: T('Limousine', 'sedan'), hw: .9, hl: 2.27, max: 28, cam: 7.5, up: 1.5, flip: true },
  police: { name: T('Polizeiwagen', 'police car'), hw: .96, hl: 2.6, max: 31, cam: 8, up: 1.6, flip: true },
  plane: { name: T('Mini-Flugzeug', 'mini plane'), hw: 1.1, hl: 1.9, max: 36, cam: 10, up: 1.6, plane: true },
};
/** where each one waits: kind, x, z, heading (0 = north, -PI/2 = east) */
export const SPOTS = [['jeep', -246, 245, -Math.PI / 2], ['wagon', -160, 297, -Math.PI / 2], ['sedan', -214, 34, -Math.PI / 2], ['police', -6, -40, 0], ['plane', -172, 285, -Math.PI / 2]];
const TAKEOFF = 15, LIMIT = 388, CEILING = 130;

export class Vehicles {
  constructor(ctx) { this.c = ctx; this.list = []; this.cur = null; this.camYaw = 0; this.ox = 0; this.oy = 0; this.still = 9; }

  /** puts every vehicle back; saved: [[x, z, yaw], ...] from state() */
  reset(saved) {
    const c = this.c; this.leave(true);
    for (const v of this.list) { c.scene.remove(v.o); if (v.box) c.phys.remove(v.box); }
    this.list = SPOTS.map(([kind, hx, hz, hyaw], i) => {
      const K = KINDS[kind], s = saved?.[i], o = K.plane ? planeModel() : c.assets.object(kind);
      const v = { kind, K, o, v: 0, thr: 0, pitch: 0, roll: 0, air: false, box: null };
      if (s) [v.x, v.z, v.yaw] = s; else [v.x, v.z, v.yaw] = [...this.freeSpot(hx, hz, hyaw, K), hyaw];
      v.y = c.phys.ground.height(v.x, v.z); v.rest = [v.x, v.z, v.yaw]; o.rotation.order = 'YXZ'; c.scene.add(o); this.place(v); this.park(v); return v;
    });
    if (!this.sock) c.scene.add((this.sock = windsock(c.phys.ground.height(-184, 297))));
  }
  state() { return this.list.map((v) => v.rest.map((n) => +n.toFixed(2))); }
  freeSpot(x, z, yaw, K) {
    for (let r = 0; r < 14; r += 1.5) for (let a = 0; a < 6.28; a += r ? 1.5 / r : 7) { const p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }; if (!this.bump(p, yaw, K, this.c.phys.ground.height(p.x, p.z)).hit) return [p.x, p.z]; }
    return [x, z];
  }
  /** pushes the body (three circles along its length) out of walls, trees and wrecks */
  bump(p, yaw, K, y) {
    const ph = this.c.phys, fx = -Math.sin(yaw), fz = -Math.cos(yaw), r = K.hw + .1; let hit = false, px = 0, pz = 0;
    for (const k of [K.hl - r, 0, r - K.hl]) { const q = { x: p.x + px + fx * k, z: p.z + pz + fz * k }, ax = q.x, az = q.z; if (ph.resolve(q, r, y, 1.6, .55)) { px += q.x - ax; pz += q.z - az; hit = true; } }
    p.x += px; p.z += pz; return { hit, push: Math.hypot(px, pz) };
  }
  /** a parked vehicle is solid for the player but does not block the view */
  park(v) { if (!v.box) v.box = this.c.phys.add(v.x, v.z, v.K.hw, v.K.hl, v.y, v.y + 1.35, v.yaw, F.SOLID | F.LOW | F.NONAV); }
  place(v) { const f = v.K.flip ? -1 : 1; v.o.position.set(v.x, v.y, v.z); v.o.rotation.set(v.pitch * f, v.yaw + (v.K.flip ? Math.PI : 0), v.roll * f); }   // some car models face the other way

  enter(v) {
    const c = this.c, p = c.player; if (v.box) { c.phys.remove(v.box); v.box = null; }
    this.cur = v; p.vehicle = v; v.v = 0; v.thr = 0; this.camYaw = v.yaw; this.ox = this.oy = 0; c.combat.cancelUse(); c.combat.ads = false; c.vm.show(null); c.hud.prompt(null); c.interact.target = null; document.body.classList.add('veh');
    c.audio.play('equip', { ui: 1, vol: .6 });
    c.hud.note(v.K.plane ? T('W Gas, A/D lenken, ab 55 km/h Leertaste zum Abheben, Shift runter, E aussteigen', 'W throttle, A/D steer, above 55 km/h Space takes off, Shift down, E gets out') : T('W Gas, S Bremse, A/D lenken, Leertaste Handbremse, E aussteigen', 'W gas, S brake, A/D steer, Space handbrake, E get out'), 'good');
  }
  /** a free place to stand beside the vehicle */
  exitPoint(v = this.cur) {
    const c = this.c, ph = c.phys, rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw), fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), w = v.K.hw + .8, l = v.K.hl + .9;
    for (const [a, b] of [[-w, 0], [w, 0], [0, -l], [0, l], [-w - 1.5, 0], [w + 1.5, 0]]) {
      const x = v.x + rx * a + fx * b, z = v.z + rz * a + fz * b, y = ph.floor(x, z, v.y + .6, .8).y, q = { x, z };
      if (!ph.resolve(q, .34, y, 1.7, .5)) return { x, y, z };
    }
    return { x: v.x + rx * -w, y: ph.ground.height(v.x - rx * w, v.z - rz * w), z: v.z + rz * -w };
  }
  leave(force) {
    const v = this.cur, c = this.c, p = c.player; if (!v) return true;
    if (!force && v.air) { c.hud.note(T('Erst landen', 'Land first'), 'bad'); return false; }
    if (!force && Math.abs(v.v) > 4) { c.hud.note(T('Erst bremsen', 'Slow down first'), 'bad'); return false; }
    const e = this.exitPoint(v); this.cur = null; p.vehicle = null; document.body.classList.remove('veh'); c.hud.prompt(null);
    if (v.air) { v.air = false; v.y = c.phys.ground.height(v.x, v.z); }
    v.v = 0; v.thr = 0; v.pitch = 0; v.roll = 0; v.rest = [v.x, v.z, v.yaw]; this.place(v); this.park(v);
    p.x = e.x; p.y = e.y; p.z = e.z; p.vx = p.vy = p.vz = 0; p.knockX = p.knockZ = 0; p.ground = true; p.yaw = v.yaw; p.pitch = 0; p.speed = 0;
    if (!p.dead && !force) c.combat.refresh(true);
    return true;
  }

  crash(v, hard) {
    const c = this.c; c.shake(.8); c.audio.play('hurt', { vol: .8, dry: 1 }); c.hud.note(T('Bruchlandung!', 'Crash!'), 'bad'); v.v *= .25; c.player.hurt(hard, { raw: 1 });
  }
  /** run over whatever stands in the way */
  ram(v) {
    const Z = this.c.zombies, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    if (Math.abs(v.v) < 3) return;
    for (const w of [...Z.list]) {
      const dx = w.x - v.x, dz = w.z - v.z, along = dx * fx + dz * fz, side = dx * -fz + dz * fx;
      if (Math.abs(along) > v.K.hl + .5 || Math.abs(side) > v.K.hw + .5 || Math.abs(w.y - v.y) > 2) continue;
      const s = Math.sign(v.v); Z.damage(w, Math.abs(v.v) * 14, 'body', { x: fx * s, y: .5, z: fz * s }, { big: 1, stagger: 1 }); this.c.audio.at('flesh', w.x, w.y + 1, w.z, { ref: 5, vol: 1 }); this.c.shake(.15); v.v *= .93;
    }
  }

  update(dt, inp, look) {
    const c = this.c, p = c.player, v = this.cur; if (!v) return;
    // the same key press must not get straight back in
    if (inp.hit('use') && this.leave(false)) { inp.edge.use = false; inp.held.use = false; c.interact.t = 0; return; }
    const m = inp.move, up = !!inp.held.jump, down = !!(inp.held.sprint || inp.held.crouch), gas = m.y > .25 ? m.y : 0, brake = m.y < -.25 ? -m.y : 0;
    if (v.K.plane) this.fly(v, dt, m.x, gas, brake, up, down); else this.drive(v, dt, m.x, gas, brake, up);
    if (this.cur !== v) return;
    this.ram(v); this.place(v); if (!v.air) v.rest = [v.x, v.z, v.yaw];
    p.x = v.x; p.y = v.y; p.z = v.z; p.yaw = v.yaw; p.speed = Math.abs(v.v); p.ground = !v.air; p.vx = p.vy = p.vz = 0;
    if (Math.abs(v.v) > 2 && (this.noiseT = (this.noiseT || 0) - dt) < 0) { this.noiseT = 1; c.zombies.noise(v.x, v.y, v.z, v.K.plane ? 30 : 24); }
    if (v.prop) v.prop.rotation.z += dt * v.thr * 60;
    if (v.o.userData.prop) v.o.userData.prop.rotation.z += dt * (4 + v.thr * 50);
    this.view(v, dt, look);
    const kmh = Math.round(Math.abs(v.v) * 3.6), alt = Math.max(0, Math.round(v.y - c.phys.ground.height(v.x, v.z)));
    c.hud.prompt({ key: 'veh', label: T('Aussteigen', 'Get out'), sub: v.K.plane ? `${kmh} km/h · ${T('Höhe', 'height')} ${alt} m` : `${kmh} km/h` });
  }

  drive(v, dt, turn, gas, brake, hand) {
    const c = this.c, ph = c.phys, K = v.K;
    if (gas) v.v += (v.v < 0 ? 16 : 9) * gas * dt * (1 - Math.max(0, v.v) / K.max * .6);
    else if (brake) v.v -= (v.v > 0 ? 18 : 6) * brake * dt;
    else v.v -= Math.sign(v.v) * Math.min(Math.abs(v.v), 3 * dt);
    if (hand) v.v -= Math.sign(v.v) * Math.min(Math.abs(v.v), 26 * dt);
    v.v = clamp(v.v, -7, K.max);
    v.yaw -= turn * dt * 1.9 * clamp(v.v / 6, -1, 1) / (1 + Math.abs(v.v) / 34);
    const n = Math.max(1, Math.ceil(Math.abs(v.v) * dt / .4)), q = { x: v.x, z: v.z };
    for (let i = 0; i < n; i++) {
      q.x += -Math.sin(v.yaw) * v.v * dt / n; q.z += -Math.cos(v.yaw) * v.v * dt / n;
      const r = this.bump(q, v.yaw, K, v.y);
      if (r.hit && r.push > .02) { const s = Math.abs(v.v); if (s > 9) { c.shake(.4); c.audio.play('flesh', { vol: .8, rate: .6, dry: 1 }); } v.v *= s > 9 ? .3 : .9; break; }
    }
    const h = ph.ground.height(q.x, q.z);
    if (h - v.y > 1.1) v.v = 0; else { v.x = q.x; v.z = q.z; v.y = lerp(v.y, h, damp(18, dt)); }
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), H = (a, b) => ph.ground.height(v.x + a, v.z + b);
    v.pitch = lerp(v.pitch, Math.atan2(H(fx * K.hl, fz * K.hl) - H(-fx * K.hl, -fz * K.hl), K.hl * 2), damp(8, dt));
    v.roll = lerp(v.roll, Math.atan2(H(-fz * K.hw, fx * K.hw) - H(fz * K.hw, -fx * K.hw), K.hw * 2), damp(8, dt));
    v.thr = gas;
  }

  fly(v, dt, turn, gas, brake, up, down) {
    const c = this.c, ph = c.phys, K = v.K;
    v.thr = clamp(v.thr + (gas ? 1 : brake ? -1 : 0) * dt * .8, 0, 1);
    v.v += clamp(v.thr * K.max - v.v, v.air ? -5 : -4, 7) * dt * (v.air ? .8 : 1);
    if (!v.air && brake) v.v -= 12 * dt;
    v.v = clamp(v.v, 0, K.max);
    if (!v.air) {
      v.yaw -= turn * dt * 1.3 * clamp(v.v / 4, 0, 1); v.roll = lerp(v.roll, 0, damp(6, dt)); v.pitch = lerp(v.pitch, 0, damp(6, dt));
      if (up && v.v >= TAKEOFF) { v.air = true; v.pitch = .22; v.y += .25; }
    } else {
      v.yaw -= turn * dt * 1.15; v.roll = lerp(v.roll, -turn * .6, damp(3.5, dt));
      // close to the ground the plane levels out by itself, so holding Shift all the way down still lands
      const low = v.y - ph.ground.height(v.x, v.z) < 8;
      v.pitch = lerp(v.pitch, up && v.v >= TAKEOFF && v.y < CEILING ? .42 : down ? (low ? -.1 : -.38) : 0, damp(low ? 5 : 2.2, dt));
    }
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), flat = Math.cos(v.pitch) * v.v * dt, q = { x: v.x + fx * flat, z: v.z + fz * flat };
    if (Math.abs(q.x) > LIMIT || Math.abs(q.z) > LIMIT) { q.x = clamp(q.x, -LIMIT, LIMIT); q.z = clamp(q.z, -LIMIT, LIMIT); v.yaw += angDiff(v.yaw, Math.atan2(q.x, q.z)) * damp(2.5, dt); }
    const r = this.bump(q, v.yaw, K, v.y);
    if (r.hit && r.push > .05 && v.v > 8) this.crash(v, 25);
    if (this.cur !== v) return;
    v.x = q.x; v.z = q.z; const g = ph.ground.height(v.x, v.z);
    if (v.air) {
      const vy = Math.sin(v.pitch) * v.v - Math.max(0, TAKEOFF - v.v) * .8;
      v.y = Math.min(CEILING, v.y + vy * dt);
      if (v.y <= g) {
        const hard = vy < -10 || ph.ground.slope(v.x, v.z) > .7;
        v.y = g; v.air = false; v.pitch = 0; v.roll = 0;
        if (hard) this.crash(v, 30); else c.audio.play('step_dirt', { vol: .8, rate: .6 });
      }
    } else v.y = g;
  }

  /** chase camera; the mouse looks around and the view swings back behind after a moment */
  view(v, dt, look) {
    const c = this.c, cam = c.camera, K = v.K;
    if (Math.abs(look.x) + Math.abs(look.y) > .0005) this.still = 0; else this.still += dt;
    this.ox -= look.x; this.oy = clamp(this.oy - look.y, -.8, .5); this.ox = clamp(this.ox, -Math.PI, Math.PI);
    if (this.still > 1.2) { this.ox = lerp(this.ox, 0, damp(3, dt)); this.oy = lerp(this.oy, 0, damp(3, dt)); }
    this.camYaw += angDiff(this.camYaw, v.yaw) * damp(5, dt);
    const yaw = this.camYaw + this.ox, pitch = clamp(-.17 + this.oy + (v.air ? v.pitch * .6 : 0), -1.2, .8), cp = Math.cos(pitch);
    const tx = v.x, ty = v.y + K.up, tz = v.z, dx = Math.sin(yaw) * cp, dy = -Math.sin(pitch), dz = Math.cos(yaw) * cp;
    let dist = K.cam; const hit = c.phys.ray(tx, ty, tz, dx, dy, dz, dist, F.LOW | F.THIN); if (hit) dist = Math.max(1.8, hit.t - .3);
    cam.position.set(tx + dx * dist, Math.max(ty + dy * dist, c.phys.ground.height(tx + dx * dist, tz + dz * dist) + .5), tz + dz * dist);
    cam.lookAt(tx - dx * 4, ty - dy * 4 + .3, tz - dz * 4);
    cam.fov = c.set.fov * (innerWidth < innerHeight ? 1.08 : 1) + Math.abs(v.v) * .25; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  }

  /** hides far ones */
  cull() { const p = this.c.camera.position; for (const v of this.list) v.o.visible = v === this.cur || Math.hypot(v.x - p.x, v.z - p.z) < 260; }

  /** synthesised engine; on = false silences it (menus, pause) */
  hum(on) {
    const A = this.c.audio, v = this.cur, run = on && !!v;
    if (!this.eng) {
      if (!run || !A.ctx) return; const x = A.ctx, o = x.createOscillator(), o2 = x.createOscillator(), f = x.createBiquadFilter(), g = x.createGain();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0; o.connect(f); o2.connect(f); f.connect(g); g.connect(A.sfx); o.start(); o2.start(); this.eng = { o, o2, f, g };
    }
    const E = this.eng, t = A.ctx.currentTime, s = run ? Math.abs(v.v) / v.K.max : 0, base = run && v.K.plane ? 62 + v.thr * 55 + s * 30 : 38 + (s * 3 % 1) * 30 + s * 45;
    E.g.gain.setTargetAtTime(run ? .07 + s * .06 : 0, t, .08); if (run) { E.o.frequency.setTargetAtTime(base, t, .06); E.o2.frequency.setTargetAtTime(base * .5, t, .06); E.f.frequency.setTargetAtTime(300 + s * 700, t, .1); }
  }
}

function part(g, geo, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? .55, metalness: o.metal ?? .15 }));
  m.position.set(x, y, z); if (o.rx) m.rotation.x = o.rx; if (o.rz) m.rotation.z = o.rz; if (o.s) m.scale.set(...o.s); m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
/** a two-seater-sized mini plane, nose towards -z, wheels on y = 0 */
function planeModel() {
  const g = new THREE.Group(), RED = 0xb8321f, WHITE = 0xe8e4d8, DARK = 0x22242a, box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 14);
  part(g, cyl(.48, .16, 2.9), RED, 0, .95, .35, { rx: Math.PI / 2 });
  part(g, cyl(.34, .48, .6), WHITE, 0, .95, -1.4, { rx: -Math.PI / 2 });
  part(g, new THREE.SphereGeometry(.4, 16, 10), 0x1c2c3a, 0, 1.3, -.35, { s: [.85, .7, 1.5], rough: .1, metal: .6 });
  part(g, box(6.4, .09, 1.05), WHITE, 0, 1.68, -.45);
  for (const s of [-1, 1]) { part(g, box(.5, .1, 1.07), RED, s * 3, 1.685, -.45); part(g, box(.06, 1.25, .1), DARK, s * .95, 1.18, -.5, { rz: -s * .9 }); part(g, cyl(.24, .24, .17), DARK, s * .72, .24, -.65, { rz: Math.PI / 2, rough: .9 }); part(g, box(.08, .72, .1), DARK, s * .52, .55, -.65, { rz: s * .55 }); }
  part(g, box(2.3, .07, .6), WHITE, 0, 1.0, 1.75);
  part(g, box(.08, .85, .6), RED, 0, 1.45, 1.78);
  part(g, cyl(.11, .11, .1), DARK, 0, .11, 1.6, { rz: Math.PI / 2 }); part(g, box(.05, .65, .05), DARK, 0, .45, 1.6);
  const prop = new THREE.Group(); prop.position.set(0, .95, -1.78); g.add(prop);
  part(prop, box(2.0, .13, .05), DARK, 0, 0, 0); part(prop, new THREE.ConeGeometry(.15, .34, 12), RED, 0, 0, -.1, { rx: -Math.PI / 2 });
  g.userData.prop = prop; return g;
}
function windsock(y) {
  const g = new THREE.Group(); part(g, new THREE.CylinderGeometry(.07, .09, 5, 8), 0xbfbfb8, 0, 2.5, 0);
  part(g, new THREE.CylinderGeometry(.14, .36, 1.7, 12, 1, true), 0xe86a1c, .85, 4.75, 0, { rz: -Math.PI / 2 + .15 }).material.side = THREE.DoubleSide;
  g.position.set(-184, y, 297); return g;
}
