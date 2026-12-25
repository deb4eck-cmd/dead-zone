// Shared shading: atmosphere fog, wetness, packed normal/roughness maps, texture-array world material, characters, weapons.
import * as THREE from '../../vendor/three.module.min.js';

/** Uniform objects shared by reference between every material in the game. */
export const G = {
  uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunGlow: { value: new THREE.Color(1, .8, .6) },
  uFogCol: { value: new THREE.Color(.5, .55, .6) }, uFogDen: { value: .006 }, uFogFall: { value: .035 }, uFogBase: { value: 0 },
  uWet: { value: 0 }, uPuddle: { value: 0 }, uRain: { value: 0 }, uWind: { value: new THREE.Vector3(1, 0, .4) }, uFlash: { value: 0 },
  uVMProj: { value: new THREE.Matrix4() }, uIndoor: { value: 0 },
};

const C = THREE.ShaderChunk;
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n vFogW = mvPosition.xyz * mat3( viewMatrix );\n#endif';
C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
 varying vec3 vFogW;
 uniform vec3 uSunDir, uSunGlow, uFogCol; uniform float uFogDen, uFogFall, uFogBase, uFlash;
 vec4 dzFog( vec3 v ) {
   float d = length( v ); vec3 r = v / max( d, .001 );
   float h0 = cameraPosition.y - uFogBase, k = uFogFall, dh = v.y * k;
   float od = uFogDen * d * exp( -max( h0, -8. ) * k ) * ( abs( dh ) > .001 ? ( 1. - exp( -dh ) ) / dh : 1. );
   float a = 1. - exp( -od );
   float s = max( dot( r, uSunDir ), 0. );
   vec3 c = uFogCol * ( 1. + uFlash * 1.5 ) + uSunGlow * ( pow( s, 6. ) * .35 + pow( s, 40. ) * .5 );
   return vec4( c, clamp( a, 0., 1. ) );
 }
#endif`;
C.fog_fragment = '#ifdef USE_FOG\n { vec4 f = dzFog( vFogW ); gl_FragColor.rgb = mix( gl_FragColor.rgb, f.rgb, f.a ); }\n#endif';

// Sun light uses two shadow cascades: directional light 0 = near (every frame), light 1 only contributes its far shadow map.
C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/#endif\s*$/, /* glsl */`
 float dzTap4( sampler2D m, vec3 c, vec2 sz ) {
   vec2 t = c.xy * sz - .5, f = fract( t ), b = ( floor( t ) + .5 ) / sz, d = 1. / sz;
   return mix( mix( texture2DCompare( m, b, c.z ), texture2DCompare( m, b + vec2( d.x, 0. ), c.z ), f.x ), mix( texture2DCompare( m, b + vec2( 0., d.y ), c.z ), texture2DCompare( m, b + d, c.z ), f.x ), f.y );
 }
 float dzTap16( sampler2D m, vec3 c, vec2 sz ) {
   #ifdef DZ_SOFT
   vec2 t = c.xy * sz - .5, f = fract( t ), d = 1. / sz, b = ( floor( t ) - .5 ) * d; vec4 wx = vec4( 1. - f.x, 1., 1., f.x ), wy = vec4( 1. - f.y, 1., 1., f.y ); float s = 0.;
   for ( int j = 0; j < 4; j ++ ) { vec4 r; float y = b.y + float( j ) * d.y; r.x = texture2DCompare( m, vec2( b.x, y ), c.z ); r.y = texture2DCompare( m, vec2( b.x + d.x, y ), c.z ); r.z = texture2DCompare( m, vec2( b.x + 2. * d.x, y ), c.z ); r.w = texture2DCompare( m, vec2( b.x + 3. * d.x, y ), c.z ); s += dot( r, wx ) * wy[ j ]; }
   return s / 9.;
   #else
   return dzTap4( m, c, sz );
   #endif
 }
 #if NUM_DIR_LIGHT_SHADOWS > 1
 float dzSun() {
   vec3 a = vDirectionalShadowCoord[ 0 ].xyz; vec2 e = abs( a.xy - .5 ) * 2.; float k = smoothstep( .84, .97, max( e.x, e.y ) ), r = 0.;
   if ( k < 1. ) { a.z += directionalLightShadows[ 0 ].shadowBias; r = ( 1. - k ) * dzTap16( directionalShadowMap[ 0 ], a, directionalLightShadows[ 0 ].shadowMapSize ); }
   if ( k > 0. ) { vec3 b = vDirectionalShadowCoord[ 1 ].xyz; b.z += directionalLightShadows[ 1 ].shadowBias; e = abs( b.xy - .5 ) * 2.; float o = smoothstep( .9, 1., max( e.x, e.y ) ); r += k * ( o >= 1. || b.z > 1. ? 1. : mix( dzTap4( directionalShadowMap[ 1 ], b, directionalLightShadows[ 1 ].shadowMapSize ), 1., o ) ); }
   return r;
 }
 #endif
#endif`);
{ const L = C.lights_fragment_begin, a = L.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), b = L.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  C.lights_fragment_begin = L.slice(0, a).replace('getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] )', 'dzTap4( spotShadowMap[ i ], vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w + vec3( 0., 0., spotLightShadow.shadowBias ), spotLightShadow.shadowMapSize )') + /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
 getDirectionalLightInfo( directionalLights[ 0 ], directLight );
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
 if ( receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) directLight.color *= dzSun();
 #endif
 RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
` + L.slice(b); }

export const NOISE = /* glsl */`
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 345.45 ) ); p += dot( p, p + 34.345 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float fbm2( vec2 p ) { return vn( p ) * .5 + vn( p * 2.03 + 7.1 ) * .28 + vn( p * 4.1 + 3.7 ) * .15 + vn( p * 8.3 ) * .07; }`;

const TBN = /* glsl */`
mat3 dzTBN( vec3 eye, vec3 N, vec2 uv ) {
  vec3 q0 = dFdx( eye ), q1 = dFdy( eye ); vec2 s0 = dFdx( uv ), s1 = dFdy( uv );
  vec3 a = cross( q1, N ), b = cross( N, q0 ); vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max( dot( T, T ), dot( B, B ) ), k = d == 0. ? 0. : inversesqrt( d ); return mat3( T * k, B * k, N );
}`;

/** Adds the shared uniforms plus shader edits to a stock material. edits: {v:[[find,replace]...], f:[...], u:{}, defs} */
export function patch(mat, key, edits = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, edits.u || {});
    const run = (src, list) => { for (const [a, b] of list || []) { if (!src.includes(a)) throw new Error(`shader hook missing in ${key}: ${a}`); src = src.replace(a, () => b); } return src; };
    s.vertexShader = run(s.vertexShader, edits.v); s.fragmentShader = run(s.fragmentShader, edits.f);
  };
  mat.customProgramCacheKey = () => key; mat.fog = mat.fog !== false; return mat;
}

const VM_V = [['#include <project_vertex>', '#include <project_vertex>\n#ifdef VIEWMODEL\n gl_Position = uVMProj * mvPosition; gl_Position.z = ( gl_Position.z / gl_Position.w * .04 - .955 ) * gl_Position.w;\n#endif'],
  ['#include <common>', '#include <common>\n#ifdef VIEWMODEL\n uniform mat4 uVMProj;\n#endif']];
const PACKED_N = `vec4 dzNR = texture2D( normalMap, vNormalMapUv ); vec3 mapN; mapN.xy = ( dzNR.xy * 2. - 1. ) * normalScale; mapN.z = sqrt( max( .05, 1. - dot( mapN.xy, mapN.xy ) ) ); normal = normalize( tbn * mapN );`;
const PACKED_R = 'float roughnessFactor = roughness * texture2D( normalMap, vNormalMapUv ).b;';

/** Weapons, attachments, arms: albedo + packed (nx,ny,rough) + metalness */
export function packedMaterial({ map, nrm, metal, viewmodel = false, tint = [1, 1, 1], rough = 1, side = THREE.FrontSide, indoor = null }) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: nrm, metalnessMap: metal || null, metalness: metal ? 1 : 0, roughness: rough, side });
  m.color.setRGB(...tint);
  if (viewmodel) m.defines = { ...m.defines, VIEWMODEL: 1 };
  m.userData.indoor = indoor || { value: 1 };
  return patch(m, `packed${viewmodel ? 'V' : ''}${metal ? 'M' : ''}`, {
    u: { uInd: m.userData.indoor }, v: VM_V,
    f: [['#include <roughnessmap_fragment>', PACKED_R], ['#include <normal_fragment_maps>', PACKED_N],
      ['#include <common>', '#include <common>\nuniform float uInd;'],
      ['#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= uInd; reflectedLight.indirectSpecular *= uInd;']],
  });
}

/** Zombies and NPCs: skinned, optional gore/burn tint, wetness, and glow on toxic pustules */
export function characterMaterial({ map, nrm, glow = false }) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: nrm, metalness: 0, roughness: 1, alphaTest: .42, side: THREE.FrontSide });
  const u = m.userData = { uInd: { value: 1 }, uHit: { value: 0 }, uDissolve: { value: 0 } };
  return patch(m, `char${glow ? 'G' : ''}`, {
    u, f: [['#include <common>', '#include <common>\nuniform float uInd, uHit, uWet, uTime, uDissolve;'],
      ['#include <roughnessmap_fragment>', PACKED_R + ' roughnessFactor = mix( roughnessFactor, roughnessFactor * .5, uWet * .8 * uInd ); diffuseColor.rgb *= mix( 1., .72, uWet * uInd );'],
      ['#include <normal_fragment_maps>', PACKED_N],
      ['#include <emissivemap_fragment>', `totalEmissiveRadiance += vec3( .5, .02, .0 ) * uHit * .35;${glow ? ' { float gg = smoothstep( .04, .3, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) ); totalEmissiveRadiance += vec3( .32, .85, .08 ) * gg * ( .8 + .4 * sin( uTime * 3. ) ); }' : ''}`],
      ['#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= uInd; reflectedLight.indirectSpecular *= uInd * .6;']],
  });
}

/** Unlit-ish helper material for reticles, lenses and similar */
export function basic(params, key, edits) { return patch(new THREE.MeshBasicMaterial(params), key, edits); }

/**
 * World / prop material on texture arrays. Attributes: position, normal, uv, color (tint rgb), aLay (layer, ao).
 * tile=true uses world-scaled tiling uv's; ground=true enables puddles.
 */
export function arrayMaterial({ albedo, nrm, metals, instanced = false, ground = false, doubleSide = false, alpha = false }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  m.shadowSide = THREE.FrontSide;
  return patch(m, `arr${instanced ? 'I' : ''}${ground ? 'G' : ''}${metals.length}`, {
    u: { tA: { value: albedo }, tN: { value: nrm }, uMetal: { value: metals } },
    v: [['#include <common>', `#include <common>\nattribute vec2 aLay; varying vec3 vLay; varying vec2 vUvT; varying vec3 vWPos; varying vec3 vWN;${instanced ? '\nattribute float iInd;' : ''}`],
      ['#include <uv_vertex>', `#include <uv_vertex>\n vLay = vec3( aLay.x, aLay.y / 255.${instanced ? ' * iInd' : ''}, 0. ); vUvT = uv;`],
      ['#include <fog_vertex>', '#include <fog_vertex>\n vWPos = vFogW + cameraPosition; vWN = transformedNormal * mat3( viewMatrix );']],
    f: [['#include <common>', `#include <common>\nprecision mediump sampler2DArray; uniform sampler2DArray tA, tN; uniform float uMetal[${metals.length}]; uniform float uWet, uPuddle, uTime, uRain; varying vec3 vLay; varying vec2 vUvT; varying vec3 vWPos, vWN;\n${NOISE}\n${TBN}`],
      ['#include <map_fragment>', `float lay = floor( vLay.x + .5 ); vec4 dzNR = texture( tN, vec3( vUvT, lay ) ); diffuseColor *= vec4( texture( tA, vec3( vUvT, lay ) ).rgb, 1. );
       float dzUp = clamp( vWN.y, 0., 1. ), expo = smoothstep( .45, .85, vLay.y ), dirt = fbm2( vWPos.xz * .23 + vWPos.y * .31 ); diffuseColor.rgb *= .78 + .44 * dirt;
       float wet = uWet * expo * ( .55 + .45 * dzUp ), pud = 0.;
       ${ground ? 'pud = smoothstep( .56, .66, fbm2( vWPos.xz * .33 ) + dzNR.b * .06 ) * smoothstep( .9, .99, vWN.y ) * uPuddle * expo; wet = max( wet, pud );' : ''}
       diffuseColor.rgb *= mix( 1., .52, wet );`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = mix( dzNR.b, dzNR.b * .42, wet ); roughnessFactor = mix( roughnessFactor, .04, pud );'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor = uMetal[ int( lay ) ];'],
      ['#include <normal_fragment_maps>', `{ vec2 nx = ( dzNR.xy * 2. - 1. ) * mix( 1.15, .08, pud );
       ${ground ? 'if ( pud > .01 && uRain > .05 ) { vec2 rp = vWPos.xz * 5.; vec2 ic = floor( rp ), f = fract( rp ) - .5; float t = fract( uTime * 1.4 + h21( ic ) ), r = length( f ); nx += normalize( f + 1e-4 ) * sin( ( r - t * .5 ) * 60. ) * smoothstep( .08, 0., abs( r - t * .5 ) ) * ( 1. - t ) * .5 * uRain * pud; }' : ''}
       vec3 mapN = normalize( vec3( nx, sqrt( max( .05, 1. - dot( nx, nx ) ) ) ) ); normal = normalize( dzTBN( -vViewPosition, normal, vUvT ) * mapN ); }`],
      ['#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= vLay.y; reflectedLight.indirectSpecular *= vLay.y * vLay.y;']],
  });
}

/** Builds a sampler2DArray from a list of ImageBitmaps by uploading straight through GL (no CPU copies). */
export function textureArray(renderer, bitmaps, size, { srgb = false, aniso = 4, repeat = true } = {}) {
  const gl = renderer.getContext(), n = bitmaps.length, tex = new THREE.DataArrayTexture(null, size, size, n);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const h = gl.createTexture(), levels = Math.floor(Math.log2(size)) + 1; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, h);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, n);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  let cv = null;
  bitmaps.forEach((b, i) => {
    let src = b;
    if (b.width !== size) { cv = cv || Object.assign(document.createElement('canvas'), { width: size, height: size }); const c = cv.getContext('2d', { willReadFrequently: false }); c.imageSmoothingQuality = 'high'; c.drawImage(b, 0, 0, size, size); src = cv; }
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (b.close) b.close();
  });
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, w);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(aniso, renderer.capabilities.getMaxAnisotropy()));
  renderer.state.unbindTexture();
  const p = renderer.properties.get(tex); p.__webglTexture = h; p.__webglInit = true; p.__version = tex.version; return tex;
}

const VMC = new WeakMap();
/** variant of any material that renders with the weapon projection (items held in the hand) */
export function viewmodelOf(m) {
  if (VMC.has(m)) return VMC.get(m); const c = m.clone(), old = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  c.onBeforeCompile = (s, r) => { old.call(m, s, r); s.uniforms.uVMProj = G.uVMProj; const v = s.vertexShader, i = v.lastIndexOf('}'); s.vertexShader = 'uniform mat4 uVMProj;\n' + v.slice(0, i) + ' gl_Position = uVMProj * mvPosition; gl_Position.z = ( gl_Position.z / gl_Position.w * .04 - .955 ) * gl_Position.w;\n}'; };
  c.customProgramCacheKey = () => key + '#vm'; VMC.set(m, c); return c;
}
