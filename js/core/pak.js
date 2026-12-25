// Loader for the DZPK container (see tools/pak.py) and helpers that turn its blobs into GPU resources.
import * as THREE from '../../vendor/three.module.min.js';

const D64 = new Uint8Array(256).fill(255); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { D64[c.charCodeAt(0)] = i; });

/** Incremental decoder for {"size":n,"data":"<base64>"}: works on raw chunks, so the text never exists as one big string. */
export class PackDecoder {
  constructor() { this.head = ''; this.out = null; this.n = 0; this.acc = 0; this.bits = 0; }
  push(chunk) {
    let i = 0;
    if (!this.out) {
      while (i < chunk.length && !this.head.endsWith('"data":"')) this.head += String.fromCharCode(chunk[i++]);
      if (!this.head.endsWith('"data":"')) { if (this.head.length > 200) throw new Error('Not an asset pack'); return; }
      this.out = new Uint8Array(+/"size":(\d+)/.exec(this.head)[1]);
    }
    let { acc, bits, n } = this; const out = this.out;
    for (; i < chunk.length; i++) { const v = D64[chunk[i]]; if (v === 255) continue; acc = ((acc << 6) | v) & 0xffffff; bits += 6; if (bits >= 8) { bits -= 8; if (n < out.length) out[n++] = (acc >> bits) & 255; } }
    this.acc = acc; this.bits = bits; this.n = n;
  }
  end() { if (!this.out || this.n !== this.out.length) throw new Error('An asset pack arrived incomplete'); return this.out.buffer; }
}

/** Streams a pack and reports progress in decoded bytes; retries once on a dropped connection. */
export async function fetchBuffer(url, onProgress = () => {}, retry = 1) {
  try {
    const res = await fetch(url); if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`); const dec = new PackDecoder();
    if (!res.body || !res.body.getReader) dec.push(new Uint8Array(await res.arrayBuffer()));
    else for (const reader = res.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; dec.push(value); onProgress(dec.n); }
    onProgress(dec.n); return dec.end();
  } catch (e) { if (retry > 0) return fetchBuffer(url, onProgress, retry - 1); throw e; }
}

export class Pak {
  constructor(buffer) {
    const dv = new DataView(buffer);
    if (dv.getUint32(0, true) !== 0x4B505A44) throw new Error('Not an asset pack');
    const n = dv.getUint32(4, true);
    this.buffer = buffer; this.base = 8 + n;
    this.meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n)));
    this.files = this.meta.files;
  }
  static async load(url, onProgress) { return new Pak(await fetchBuffer(url, onProgress)); }
  has(name) { return name in this.files; }
  offset(name) { const f = this.files[name]; if (!f) throw new Error(`Missing asset ${name}`); return this.base + f[0]; }
  bytes(name) { const f = this.files[name]; return new Uint8Array(this.buffer, this.offset(name), f[1]); }
  bitmap(name, size) {
    const opt = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
    if (size) Object.assign(opt, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
    const blob = new Blob([this.bytes(name)]);
    return createImageBitmap(blob, opt).catch(() => createImageBitmap(blob));
  }
  async texture(name, { srgb = false, repeat = false, aniso = 4, size = 0 } = {}) {
    const t = new THREE.Texture(await this.bitmap(name, size));
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = aniso; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
    return t;
  }
}

/** Static mesh blob written by hslib.pack_mesh: float32 pos, int8 normal(4), uint16 uv, uint16 index. */
export function meshGeometry(pak, name, [nv, ni]) {
  let o = pak.offset(name); const g = new THREE.BufferGeometry(), b = pak.buffer;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b, o, nv * 3), 3)); o += nv * 12;
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(b, o, nv * 4), 4, true)); o += nv * 4;
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(b, o, nv * 2), 2, true)); o += nv * 4;
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, o, ni), 1));
  g.computeBoundingSphere();
  return g;
}
