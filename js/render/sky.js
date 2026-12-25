// Time of day, weather and sky dome. Single source of truth for sun, fog, ambient and wetness.
import * as THREE from '../../vendor/three.module.min.js';
import { G, NOISE } from './materials.js';
import { clamp, lerp, smooth } from '../core/util.js';

// sun elevation -> zenith, horizon, light colour*intensity, ambient level (all linear)
const KEYS = [
  [-1, [.007, .0115, .024], [.024, .033, .052], [.36, .50, .82], .0], [-.18, [.009, .014, .029], [.030, .038, .058], [.36, .50, .82], .0], [-.06, [.020, .030, .062], [.13, .085, .085], [.6, .4, .4], .0],
  [.02, [.065, .095, .165], [.52, .27, .155], [1, .42, .16], .9], [.14, [.13, .185, .275], [.62, .45, .32], [1, .62, .36], 2.3], [.35, [.185, .265, .365], [.56, .565, .55], [1, .84, .66], 3.5], [1, [.20, .30, .42], [.58, .62, .63], [1, .91, .78], 4.0],
];
export const WEATHER = {   // cloud cover, fog density factor, rain, wind, sun factor
  clear: { name: 'Clear', cloud: .34, fog: 1, rain: 0, wind: .5, sun: 1 }, overcast: { name: 'Overcast', cloud: .8, fog: 1.5, rain: 0, wind: .8, sun: .34 }, fog: { name: 'Dense fog', cloud: .72, fog: 5.2, rain: 0, wind: .15, sun: .22 },
  rain: { name: 'Rain', cloud: .92, fog: 2.1, rain: .65, wind: 1.1, sun: .12 }, storm: { name: 'Thunderstorm', cloud: 1, fog: 2.7, rain: 1, wind: 2, sun: .05 },
};
const NEXT = { clear: [['clear', 2], ['overcast', 3], ['fog', 1.6]], overcast: [['clear', 2.4], ['rain', 3], ['fog', 1.4], ['storm', 1.2]], fog: [['clear', 2], ['overcast', 2]], rain: [['overcast', 3], ['storm', 1.5], ['fog', 1.2]], storm: [['rain', 3], ['overcast', 1]] };
const mixArr = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer; this.scene = scene; this.hours = 9; this.day = 1; this.dayLen = 26 * 60; this.w = { ...WEATHER.clear }; this.target = 'clear'; this.next = 240; this.wet = 0; this.puddle = 0; this.flash = 0; this.bolt = 6; this.onThunder = null; this.lightning = 0;
    const u = (this.u = { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uCloud: { value: .3 }, uNight: { value: 0 }, uEnv: { value: 0 }, uMoonDir: { value: new THREE.Vector3() }, uDrift: { value: 0 }, uSunDir: G.uSunDir, uFlash: G.uFlash, uTrueSun: { value: new THREE.Vector3() }, uFogMix: { value: .3 } });
    const mk = () => new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1. ); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */`varying vec3 vD; uniform vec3 uZen, uHor, uGnd, uSun, uSunDir, uMoonDir, uTrueSun; uniform float uCloud, uNight, uEnv, uDrift, uFlash, uFogMix; ${NOISE}
      void main() {
        vec3 d = normalize( vD ); float up = max( d.y, 0. ); vec3 c = mix( uHor, uZen, pow( 1. - pow( 1. - up, 3.2 ), .9 ) );
        float s = max( dot( d, uTrueSun ), 0. ), day = 1. - uNight; c += uSun * day * ( pow( s, 7. ) * .11 + pow( s, 60. ) * .22 ) * ( 1. - uCloud * .8 );
        if ( uEnv < .5 ) {
          c += uSun * day * smoothstep( .99965, .99988, s ) * 26. * ( 1. - uCloud * .9 );
          float m = dot( d, uMoonDir ); if ( m > .9 && uNight > .02 ) { float disc = smoothstep( .99925, .9994, m ); vec3 r = normalize( cross( vec3( 0, 1, 0 ), uMoonDir ) ), t = cross( uMoonDir, r ); vec2 q = vec2( dot( d, r ), dot( d, t ) ) * 26.; float cr = .72 + .4 * fbm2( q * 3.2 + 4. ); c = mix( c, vec3( .62, .68, .78 ) * cr * uNight, disc ); c += vec3( .10, .14, .22 ) * uNight * ( pow( max( m, 0. ), 400. ) * .6 + pow( max( m, 0. ), 40. ) * .10 ); }
          if ( uNight > .05 && d.y > 0. ) { vec2 g = d.xz / ( 1. + d.y ) * 190.; vec2 i = floor( g ), f = fract( g ) - .5; float h = h21( i ); float st = step( .985, h ) * smoothstep( .34, .02, length( f - ( vec2( h21( i + 3. ), h21( i + 7. ) ) - .5 ) * .5 ) ); c += st * uNight * vec3( .8, .9, 1. ) * ( h - .985 ) * 40. * smoothstep( 0., .25, d.y ) * ( 1. - uCloud * .7 ); }
        }
        if ( d.y > .005 ) {
          vec2 p = d.xz / ( d.y + .16 ) * 1.15 + uDrift * vec2( 1., .35 ); float n = fbm2( p * 1.3 + fbm2( p * .8 ) * .9 ), n2 = fbm2( p * 1.3 + uTrueSun.xz * .13 + fbm2( p * .8 ) * .9 );
          float lo = mix( .74, .10, uCloud ), a = smoothstep( lo, lo + .32, n ) * smoothstep( .0, .16, d.y ); float lit = clamp( .55 + ( n - n2 ) * 3.4, .12, 1.2 );
          vec3 base = mix( uHor, uZen, .45 ) * mix( 1.15, .62, uCloud ), hi = uHor * 1.05 + uSun * day * .16 * ( 1. - uCloud * .85 ); vec3 cc = mix( base * .62, hi, lit ) + uSun * day * pow( s, 9. ) * .25 * ( 1. - uCloud * .7 ); cc += uFlash * vec3( .55, .62, .8 ) * ( .3 + n );
          c = mix( c, cc, a * mix( .82, .97, uCloud ) );
        }
        c = mix( c, uHor * ( 1. + uFlash * 1.5 ), clamp( exp( -max( d.y, 0. ) * mix( 16., .7, uFogMix ) ) * mix( .75, 1., uFogMix ), 0., 1. ) );
        if ( d.y < 0. ) c = mix( uHor, uGnd, smoothstep( 0., -.25, d.y ) * uEnv );
        gl_FragColor = vec4( c, 1. ); }` });
    const geo = new THREE.SphereGeometry(1, 32, 20); this.mesh = new THREE.Mesh(geo, mk()); this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; scene.add(this.mesh);
    this.envScene = new THREE.Scene(); const em = new THREE.Mesh(geo, this.mesh.material); em.frustumCulled = false; this.envScene.add(em); this.pm = new THREE.PMREMGenerator(renderer); this.envAge = 1e9; this.envKey = 1; this.envRT = null;
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.far = new THREE.DirectionalLight(0xffffff, 0.0001); this.lightDir = new THREE.Vector3(0, 1, 0); this.lightCol = new THREE.Color(); this.ambient = 1;
  }
  setupShadows(size, farSize) {
    for (const [l, ext, sz, n, f] of [[this.sun, 34, size, 1, 260], [this.far, 170, farSize, 1, 620]]) { l.castShadow = true; const c = l.shadow.camera; c.left = c.bottom = -ext; c.right = c.top = ext; c.near = n; c.far = f; l.shadow.mapSize.set(sz, sz); l.shadow.radius = 1; l.userData.ext = ext; l.shadow.autoUpdate = false; this.scene.add(l, l.target); }
    this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .035; this.far.shadow.bias = -.0012; this.far.shadow.normalBias = .35; this.farT = 0; this.farPos = new THREE.Vector3(1e9, 0, 0);
  }
  get night() { return this.u.uNight.value; }
  get isNight() { return this.hours < 5.6 || this.hours >= 20.4; }
  setWeather(k, instant) { this.target = k; if (instant) { Object.assign(this.w, WEATHER[k]); this.wet = this.w.rain > 0 ? 1 : 0; this.puddle = this.wet; this.envAge = 1e9; } }
  rollWeather(r = Math.random()) { const l = NEXT[this.target]; let t = l.reduce((a, b) => a + b[1], 0) * r; for (const [k, w] of l) { t -= w; if (t <= 0) return k; } return 'clear'; }

  update(dt, camPos, opts = {}) {
    if (!opts.freeze) { this.hours += dt * 24 / this.dayLen * (this.isNight ? 1.25 : 1); if (this.hours >= 24) { this.hours -= 24; this.day++; if (opts.onDay) opts.onDay(this.day); } if ((this.next -= dt) <= 0) { this.setWeather(this.rollWeather()); this.next = 150 + Math.random() * 260; } }
    const T = WEATHER[this.target], k = Math.min(1, dt / 22); for (const p of ['cloud', 'fog', 'rain', 'wind', 'sun']) this.w[p] += clamp(T[p] - this.w[p], -k * (p === 'fog' ? 4 : 1), k * (p === 'fog' ? 4 : 1)); const W = this.w;
    this.wet = clamp(this.wet + (W.rain > .05 ? dt / 28 * W.rain : -dt / 150), 0, 1); this.puddle = clamp(this.puddle + (W.rain > .05 ? dt / 70 * W.rain : -dt / 260), 0, 1);
    // sun path: rises ~6:00, sets ~20:00
    const h = this.hours, a = h >= 6 && h <= 20 ? (h - 6) / 14 * Math.PI : Math.PI + ((h > 20 ? h - 20 : h + 4) / 10) * Math.PI; const sd = this.u.uTrueSun.value.set(Math.cos(a) * .92, Math.sin(a) * .78, .42).normalize(), md = this.u.uMoonDir.value.set(-Math.cos(a) * .7, Math.max(.32, -Math.sin(a) * .7 + .12), -.55).normalize(), e = sd.y;
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] < e) i++; const A = KEYS[i], B = KEYS[i + 1], t = clamp((e - A[0]) / (B[0] - A[0]), 0, 1), night = 1 - smooth(-.13, .05, e); this.u.uNight.value = night;
    let zen = mixArr(A[1], B[1], t), hor = mixArr(A[2], B[2], t), col = mixArr(A[3], B[3], t), li = lerp(A[4], B[4], t); const grey = (c, k2, m) => { const l = (c[0] * .3 + c[1] * .55 + c[2] * .15) * m; return c.map((v, q) => lerp(v, l * [.96, 1, 1.04][q], k2)); }; const cl = W.cloud; zen = grey(zen, cl * .8, lerp(1, 1.12, cl)); hor = grey(hor, cl * .75, lerp(1, .70, cl * cl)); const rainDim = 1 - W.rain * .32; zen = zen.map((v) => v * rainDim); hor = hor.map((v) => v * rainDim);
    this.lightning = 0; if (W.rain > .8) { this.bolt -= dt; if (this.bolt < 0) { this.bolt = 7 + Math.random() * 16; this.fl = .55; const d = 1 + Math.random() * 4; if (this.onThunder) this.onThunder(d); } } if (this.fl > 0) { this.fl -= dt; this.lightning = this.fl > .42 || (this.fl < .3 && this.fl > .16) ? 1 : .15; } G.uFlash.value = this.lightning * (night > .5 ? .22 : .7);
    // direct light: sun by day, moon at night, both fade to zero at the hand-over
    const ld = this.lightDir, dayK = smooth(-.005, .09, e), moonK = smooth(-.03, -.14, e) * (1 - W.cloud * .75); let I; if (e > -.015) { ld.copy(sd); if (ld.y < .09) { ld.y = .09; ld.normalize(); } I = li * dayK * W.sun; } else { ld.copy(md); I = 1.15 * moonK; } if (this.lightning) { I += this.lightning * 1.4; } this.sunI = I; this.lightCol.setRGB(col[0], col[1], col[2]); this.sun.color.copy(this.lightCol); this.sun.intensity = I;
    const U = this.u; U.uZen.value.setRGB(...zen); U.uHor.value.setRGB(...hor); U.uGnd.value.setRGB(hor[0] * .30, hor[1] * .27, hor[2] * .23); U.uSun.value.setRGB(col[0], col[1], col[2]).multiplyScalar(e > -.06 ? Math.min(1.4, .5 + li * .3) : 0); U.uCloud.value = cl; U.uDrift.value += dt * .0045 * (.5 + W.wind); U.uFogMix.value = clamp((W.fog - 1) / 4, 0, 1);
    G.uSunDir.value.copy(ld); G.uFogCol.value.setRGB(...hor); G.uSunGlow.value.setRGB(...col).multiplyScalar(e > -.02 ? .34 * li / 3.5 * W.sun * (1 + W.fog * .15) : .012 * moonK); const mist = smooth(4.4, 6, h) * smooth(9, 6.6, h); G.uFogDen.value = (.0034 * W.fog + mist * .004) * (opts.fog || 1); G.uFogFall.value = lerp(.05, .018, clamp((W.fog - 1) / 3, 0, 1)); G.uWet.value = this.wet; G.uPuddle.value = this.puddle; G.uRain.value = W.rain; G.uWind.value.set(W.wind, 0, W.wind * .4);
    this.level = (hor[0] * .3 + hor[1] * .55 + hor[2] * .15) * .7 + (zen[0] + zen[1] + zen[2]) * .1; this.mesh.position.copy(camPos);
    this.envAge += dt; if (this.envAge > (opts.envEvery || 40) || Math.abs(Math.log(this.level / this.envKey)) > .32) this.bakeEnv(); this.scene.environmentIntensity = this.level / this.envKey * (opts.ambient || 1) * lerp(1.0, 2.1, night) * (1 + this.lightning * (night > .5 ? 5 : .7));
  }
  bakeEnv() { this.u.uEnv.value = 1; const old = this.envRT; this.envRT = this.pm.fromScene(this.envScene, 0, .1, 10, { size: 64 }); this.scene.environment = this.envRT.texture; if (old) old.dispose(); this.u.uEnv.value = 0; this.envKey = this.level; this.envAge = 0; }

  /** places the cascades; returns true when the far map must be redrawn this frame */
  shadows(cam, fwd, dt) {
    const snap = (l, c) => { const s = l.shadow, tx = 2 * l.userData.ext / s.mapSize.x, d = this.lightDir, up = Math.abs(d.y) > .95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), r = new THREE.Vector3().crossVectors(up, d).normalize(), u = new THREE.Vector3().crossVectors(d, r); const x = Math.round(c.dot(r) / tx) * tx, y = Math.round(c.dot(u) / tx) * tx, z = c.dot(d); const p = r.multiplyScalar(x).add(u.multiplyScalar(y)).addScaledVector(d, z); l.target.position.copy(p); l.position.copy(p).addScaledVector(d, s.camera.far * .55); l.updateMatrixWorld(); l.target.updateMatrixWorld(); };
    const c = new THREE.Vector3(cam.x + fwd.x * 18, cam.y, cam.z + fwd.z * 18); snap(this.sun, c); this.sun.shadow.needsUpdate = true; this.farT -= dt; let far = false; const f = new THREE.Vector3(cam.x, cam.y, cam.z); if (this.farT <= 0 || f.distanceToSquared(this.farPos) > 900) { snap(this.far, f); this.farPos.copy(f); this.farT = 3; this.far.shadow.needsUpdate = true; far = true; } return far;
  }
}
