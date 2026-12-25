// HDR pipeline: MSAA scene target -> optional SSAO -> bloom chain -> tone mapping, grading and damage overlay. Adaptive resolution.
import * as THREE from '../../vendor/three.module.min.js';
import { clamp, damp } from '../core/util.js';
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
const SSAO_FS = /* glsl */`varying vec2 vUv; uniform sampler2D tD; uniform vec2 uPx; uniform vec4 uP; uniform vec2 uNF;
 float lin( float d ) { float z = d * 2. - 1.; return 2. * uNF.x * uNF.y / ( uNF.y + uNF.x - z * ( uNF.y - uNF.x ) ); }
 vec3 vp( vec2 u ) { float z = lin( texture2D( tD, u ).x ); return vec3( ( u * 2. - 1. ) * uP.xy * z, -z ); }
 void main() { float raw = texture2D( tD, vUv ).x; if ( raw < .05 || raw > .99999 ) { gl_FragColor = vec4( 1. ); return; } vec3 p = vp( vUv ); if ( -p.z > 70. ) { gl_FragColor = vec4( 1. ); return; }
  vec3 dx = vp( vUv + vec2( uPx.x, 0. ) ) - p, dx2 = p - vp( vUv - vec2( uPx.x, 0. ) ), dy = vp( vUv + vec2( 0., uPx.y ) ) - p, dy2 = p - vp( vUv - vec2( 0., uPx.y ) ); if ( abs( dx2.z ) < abs( dx.z ) ) dx = dx2; if ( abs( dy2.z ) < abs( dy.z ) ) dy = dy2; vec3 n = normalize( cross( dx, dy ) );
  float a = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.2832, o = 0., R = clamp( .5 / -p.z / uP.y * .5, .006, .2 );
  for ( int i = 0; i < 9; i ++ ) { float f = ( float( i ) + .5 ) / 9., t = a + float( i ) * 2.4; vec2 u = vUv + vec2( cos( t ) * uP.y / uP.x, sin( t ) ) * R * sqrt( f ); vec3 v = vp( u ) - p; float d2 = dot( v, v ); o += max( 0., dot( v, n ) - .025 + p.z * .0012 ) / ( d2 + .02 ) * smoothstep( .7, .1, d2 ); }
  gl_FragColor = vec4( clamp( 1. - o * .13, 0., 1. ) ); }`;
const BLUR_FS = 'varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; void main(){ float s = 0.; for ( int i = -2; i < 2; i ++ ) for ( int j = -2; j < 2; j ++ ) s += texture2D( tA, vUv + ( vec2( float( i ), float( j ) ) + .5 ) * uPx ).r; gl_FragColor = vec4( s / 16. ); }';
const DOWN_FS = 'varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; uniform float uFirst; void main(){ vec3 c = vec3( 0. ); float w = 0.; for ( int i = 0; i < 4; i ++ ) { vec2 o = vec2( i == 0 || i == 3 ? -1. : 1., i < 2 ? -1. : 1. ); vec3 s = min( texture2D( tA, vUv + o * uPx ).rgb, vec3( 60. ) ); float k = uFirst > .5 ? 1. / ( 1. + max( s.r, max( s.g, s.b ) ) ) : 1.; c += s * k; w += k; } c /= w; if ( uFirst > .5 ) { float l = max( c.r, max( c.g, c.b ) ); c *= smoothstep( .55, 2.4, l ); } gl_FragColor = vec4( c, 1. ); }';
const UP_FS = 'varying vec2 vUv; uniform sampler2D tA, tB; uniform vec2 uPx; void main(){ vec3 c = texture2D( tA, vUv ).rgb * 4.; for ( int i = 0; i < 4; i ++ ) { vec2 o = vec2( i == 0 || i == 3 ? -1. : 1., i < 2 ? -1. : 1. ) * uPx; c += texture2D( tA, vUv + o ).rgb * 2. ; } gl_FragColor = vec4( c / 12. * .92 + texture2D( tB, vUv ).rgb, 1. ); }';
const FINAL_FS = /* glsl */`varying vec2 vUv; uniform sampler2D tS, tB, tO; uniform vec2 uPx; uniform float uExp, uBloom, uAO, uTime, uHurt, uNight, uSat, uScope, uAspect, uPoison, uBright, uFade; uniform vec3 uTint;
 vec3 aces( vec3 x ) { mat3 a = mat3( .59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777 ), b = mat3( 1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602 ); x = a * x; x = ( x * ( x + .0245786 ) - .000090537 ) / ( x * ( .983729 * x + .4329510 ) + .238081 ); return clamp( b * x, 0., 1. ); }
 float h( vec2 p ) { p = fract( p * vec2( 123.34, 345.45 ) ); p += dot( p, p + 34.345 ); return fract( p.x * p.y ); }
 void main() { vec2 q = vUv - .5; float r2 = dot( q * vec2( 1., .82 ), q * vec2( 1., .82 ) ); vec2 uv = vUv; if ( uPoison > 0. ) uv += vec2( sin( vUv.y * 14. + uTime * 2.6 ), cos( vUv.x * 12. + uTime * 2.1 ) ) * .006 * uPoison;
  float ca = ( .0011 + uHurt * .006 ) * r2 * 4.; vec3 c; c.r = texture2D( tS, uv + q * ca ).r; c.g = texture2D( tS, uv ).g; c.b = texture2D( tS, uv - q * ca ).b;
  #ifdef SHARP
  vec3 n = texture2D( tS, uv + vec2( uPx.x, 0. ) ).rgb + texture2D( tS, uv - vec2( uPx.x, 0. ) ).rgb + texture2D( tS, uv + vec2( 0., uPx.y ) ).rgb + texture2D( tS, uv - vec2( 0., uPx.y ) ).rgb; c = max( c + ( c - n * .25 ) * .28, c * .5 );
  #endif
  #ifdef AO
  c *= mix( 1., texture2D( tO, uv ).r, uAO );
  #endif
  c += texture2D( tB, uv ).rgb * uBloom; c *= uExp * uTint; c = aces( c );
  float l = dot( c, vec3( .2126, .7152, .0722 ) ); c = mix( vec3( l ), c, uSat * ( 1. - uHurt * .5 ) ); c = mix( c, c * vec3( .86, .97, 1.12 ), uNight * .55 ); c = mix( c, c * c * ( 3. - 2. * c ), .34 ); c += ( vec3( .012, .017, .020 ) ) * ( 1. - l );
  c *= 1. - smoothstep( .14, .75, r2 * 1.7 ) * ( .5 + uHurt * .25 ); c = mix( c, vec3( .30, .0, .0 ) * ( .35 + l ), smoothstep( .08, .40, r2 ) * uHurt * .85 ); c = mix( c, c * vec3( .72, 1.12, .5 ), uPoison * .7 );
  c = pow( max( c, 0. ), vec3( uBright ) ); c = mix( c * 12.92, 1.055 * pow( max( c, vec3( 1e-5 ) ), vec3( .41666 ) ) - .055, step( .0031308, c ) ); c += ( h( gl_FragCoord.xy + fract( uTime ) * 91. ) - .5 ) * mix( .042, .016, smoothstep( .1, .8, l ) ); c *= 1. - uFade; gl_FragColor = vec4( c, 1. ); }`;

export const PRESETS = {
  low: { px: 1.0, samples: 0, shadow: 1024, far: 512, soft: 0, ao: 0, bloom: 4, lights: 2, spotShadow: 0, grass: 9000, dist: .62, zombies: 12, tile: 512, tileN: 256, prop: 256, propN: 256, aniso: 1, chars: 512 },
  medium: { px: 1.35, samples: 4, shadow: 1536, far: 1024, soft: 0, ao: 0, bloom: 5, lights: 3, spotShadow: 0, grass: 19000, dist: .82, zombies: 16, tile: 512, tileN: 512, prop: 512, propN: 256, aniso: 4, chars: 512 },
  high: { px: 1.6, samples: 4, shadow: 2048, far: 1024, soft: 1, ao: 1, bloom: 5, lights: 4, spotShadow: 1024, grass: 32000, dist: 1, zombies: 22, tile: 1024, tileN: 512, prop: 512, propN: 256, aniso: 8, chars: 1024 },
  ultra: { px: 2, samples: 4, shadow: 3072, far: 2048, soft: 1, ao: 1, bloom: 6, lights: 6, spotShadow: 1024, grass: 50000, dist: 1.3, zombies: 28, tile: 1024, tileN: 512, prop: 512, propN: 512, aniso: 16, chars: 1024 },
};
/** picks a preset from device hints */
export function detectQuality(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info'), n = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); const touch = matchMedia('(pointer: coarse)').matches;
  if (/swiftshader|llvmpipe|software/i.test(n)) return 'low'; if (touch) return /adreno \(tm\) [3-5]|mali-[gt][3-6]|powervr/i.test(n) ? 'low' : 'medium'; if (/rtx|radeon rx|apple m\d|geforce gtx 1[06]/i.test(n)) return 'high'; return 'medium';   // unknown desktop graphics: start safe, the settings screen goes higher
}

export class Renderer {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true }); const r = this.r; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.BasicShadowMap; r.autoClear = false; r.info.autoReset = false;
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)).setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2)), null); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera();
    this.scale = 1; this.exposure = 1; this.hurt = 0; this.poison = 0; this.night = 0; this.sat = .86; this.fadeV = 0; this.bright = 1; this.frame = []; this.cool = 3; this.adaptive = true; this.targetMs = 17.5;
  }
  configure(q) {
    this.q = q; const S = (fs, u, defs) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false, defines: defs || {}, blending: THREE.NoBlending });
    for (const m of Object.values(this.m || {})) m.dispose(); this.m = { ao: S(SSAO_FS, { tD: null, uPx: new THREE.Vector2(), uP: new THREE.Vector4(), uNF: new THREE.Vector2() }), blur: S(BLUR_FS, { tA: null, uPx: new THREE.Vector2() }), down: S(DOWN_FS, { tA: null, uPx: new THREE.Vector2(), uFirst: 0 }), up: S(UP_FS, { tA: null, tB: null, uPx: new THREE.Vector2() }), fin: S(FINAL_FS, { tS: null, tB: null, tO: null, uPx: new THREE.Vector2(), uExp: 1, uBloom: .5, uAO: 1, uTime: 0, uHurt: 0, uNight: 0, uSat: 1, uScope: 0, uAspect: 1, uPoison: 0, uBright: 1, uFade: 0, uTint: new THREE.Color(1, 1, 1) }, { ...(q.ao ? { AO: 1 } : {}), ...(q.samples ? { SHARP: 1 } : {}) }) };
    this.w = 0; this.resize();
  }
  resize() {
    const cw = innerWidth, ch = innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.px); this.r.setPixelRatio(1); const fw = Math.round(cw * pr), fh = Math.round(ch * pr); this.r.setSize(fw, fh, false); this.fw = fw; this.fh = fh; const w = Math.max(320, Math.round(fw * this.scale / 8) * 8), h = Math.max(180, Math.round(w * ch / cw / 2) * 2); if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    for (const t of this.rts || []) t.dispose(); const O = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }; this.scene = new THREE.WebGLRenderTarget(w, h, { ...O, depthBuffer: true, samples: this.q.samples }); if (this.q.ao) { this.scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); const A = { ...O, type: THREE.UnsignedByteType }; this.aoA = new THREE.WebGLRenderTarget(w >> 1, h >> 1, A); this.aoB = new THREE.WebGLRenderTarget(w >> 1, h >> 1, A); }
    this.dn = []; this.up = []; let a = w, b = h; for (let i = 0; i < this.q.bloom; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.dn.push(new THREE.WebGLRenderTarget(a, b, O)); if (i < this.q.bloom - 1) this.up.push(new THREE.WebGLRenderTarget(a, b, O)); } this.rts = [this.scene, ...this.dn, ...this.up, ...(this.q.ao ? [this.aoA, this.aoB] : [])];
  }
  pass(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.qs, this.qc); }
  /** keeps the frame time near the target by changing the internal resolution in small steps */
  adapt(ms, dt) { if (!this.adaptive) return; this.frame.push(ms); if (this.frame.length > 45) this.frame.shift(); if ((this.cool -= dt) > 0 || this.frame.length < 45) return; const s = [...this.frame].sort((a, b) => a - b), med = s[22]; let n = this.scale; if (med > this.targetMs * 1.18) n -= med > this.targetMs * 1.7 ? .15 : .08; else if (med < this.targetMs * 1.02 && this.scale < 1 && (this.upCool = (this.upCool || 0) - 1) < 0) { n += .06; } n = clamp(n, .5, 1); this.cool = 2.2; if (Math.abs(n - this.scale) > .02) { if (n < this.scale) this.upCool = 12; this.scale = n; this.frame.length = 0; this.resize(); } }
  render(scene, cam, dt, time) {
    const r = this.r, m = this.m; r.info.reset(); r.setRenderTarget(this.scene); r.clear(true, true, false); r.render(scene, cam);
    if (this.q.ao) { const u = m.ao.uniforms, t = Math.tan(cam.fov * Math.PI / 360) / (cam.zoom || 1); u.tD.value = this.scene.depthTexture; u.uPx.value.set(1 / this.w, 1 / this.h); u.uP.value.set(t * cam.aspect, t, 0, 0); u.uNF.value.set(cam.near, cam.far); this.pass(m.ao, this.aoA); m.blur.uniforms.tA.value = this.aoA.texture; m.blur.uniforms.uPx.value.set(2 / this.w, 2 / this.h); this.pass(m.blur, this.aoB); }
    let src = this.scene; this.dn.forEach((d, i) => { m.down.uniforms.tA.value = src.texture; m.down.uniforms.uPx.value.set(.5 / src.width * (i ? 2 : 1), .5 / src.height * (i ? 2 : 1)); m.down.uniforms.uFirst.value = i ? 0 : 1; this.pass(m.down, d); src = d; }); let up = this.dn[this.dn.length - 1]; for (let i = this.up.length - 1; i >= 0; i--) { m.up.uniforms.tA.value = up.texture; m.up.uniforms.tB.value = this.dn[i].texture; m.up.uniforms.uPx.value.set(1 / up.width, 1 / up.height); this.pass(m.up, this.up[i]); up = this.up[i]; }
    const f = m.fin.uniforms; f.tS.value = this.scene.texture; f.tB.value = up.texture; f.tO.value = this.q.ao ? this.aoB.texture : null; f.uPx.value.set(1 / this.w, 1 / this.h); f.uExp.value = this.exposure; f.uTime.value = time % 100; f.uHurt.value = this.hurt; f.uPoison.value = this.poison; f.uNight.value = this.night; f.uSat.value = this.sat; f.uAspect.value = cam.aspect; f.uBright.value = 1 / this.bright; f.uFade.value = this.fadeV; f.uBloom.value = .16; this.pass(m.fin, null);
  }
}
export { damp };
