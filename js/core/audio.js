// Web Audio engine: positional one-shots with distance filtering, looping beds, adaptive music, room reverb.
import { clamp, lerp } from './util.js';
export class Audio {
  constructor(settings) { this.set = settings; this.buf = {}; this.ctx = null; this.pak = null; this.loops = {}; this.voices = 0; this.pos = { x: 0, y: 0, z: 0 }; this.room = 0; this.duck = 0; this.last = {}; settings.onChange(() => this.volumes()); }
  attach(pak) { this.pak = pak; this.meta = pak.meta; }
  /** must run inside a user gesture the first time */
  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return; try { this.ctx = new C({ latencyHint: 'interactive' }); } catch { return; } const c = this.ctx, g = (v, to) => { const n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
      const lim = c.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 9; lim.attack.value = .002; lim.release.value = .16; lim.connect(c.destination); this.master = g(1, lim); this.sfx = g(1, this.master); this.music = g(1, this.master); this.amb = g(1, this.master); this.muffle = c.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000; this.world = g(1, this.muffle); this.muffle.connect(this.sfx);
      const ir = c.createBuffer(2, c.sampleRate * 1.5, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += ((Math.random() * 2 - 1) - lp) * (.55 - t * .4); d[i] = lp * Math.pow(1 - t, 4.2); } } const cv = c.createConvolver(); cv.buffer = ir; this.rev = g(.12); this.rev.connect(cv); this.wet = g(.5, this.sfx); cv.connect(this.wet);
      const dl = c.createDelay(1); dl.delayTime.value = .31; const lf = c.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 900; const fb = g(.32); this.echo = g(1); this.echo.connect(dl); dl.connect(lf); lf.connect(fb); fb.connect(dl); this.echoOut = g(.35, this.sfx); lf.connect(this.echoOut); this.volumes();
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
  volumes() { if (!this.ctx) return; const s = this.set, t = this.ctx.currentTime; this.master.gain.setTargetAtTime(s.master, t, .05); this.sfx.gain.setTargetAtTime(s.sfx, t, .05); this.music.gain.setTargetAtTime(s.music, t, .05); this.amb.gain.setTargetAtTime(s.ambience, t, .05); }
  /** decodes every clip; long beds use a reduced sample rate to save memory */
  async decode(tick = () => {}) {
    const O = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!O) return; const hi = new O(1, 1, 44100); let lo; try { lo = new O(1, 1, 22050); } catch { lo = hi; } const jobs = []; for (const [n, k] of Object.entries(this.meta.sounds)) for (let i = 0; i < k; i++) jobs.push([n, i]); let q = 0, d = 0;
    const work = async () => { while (q < jobs.length) { const [n, i] = jobs[q++], b = this.pak.bytes(`${n}.${i}`), long = b.length > 60000 || this.meta.loops.includes(n), cx = long ? lo : hi; try { const r = await new Promise((ok, no) => { const p = cx.decodeAudioData(b.slice().buffer, ok, no); if (p && p.catch) p.catch(no); }); (this.buf[n] || (this.buf[n] = []))[i] = r; } catch { /* a missing clip must never stop the game */ } tick(++d / jobs.length); } }; await Promise.all([work(), work(), work(), work()]);
  }
  pick(n) { const b = this.buf[n]; if (!b) return null; const l = b.filter(Boolean); if (!l.length) return null; let i = Math.floor(Math.random() * l.length); if (l.length > 1 && i === this.last[n]) i = (i + 1) % l.length; this.last[n] = i; return l[i]; }
  /** o: {vol, rate, vary, delay, echo, dry} */
  play(n, o = {}) { return this.start(n, o, null); }
  /** positional. o.ref = distance of full loudness, o.occ = occluded */
  at(n, x, y, z, o = {}) { const d = Math.hypot(x - this.pos.x, y - this.pos.y, z - this.pos.z); if (d > (o.max || 70)) return null; return this.start(n, o, { x, y, z, d }); }
  start(n, o, p) {
    const c = this.ctx, b = this.pick(n); if (!c || !b || c.state !== 'running') return null; if (this.voices > 40 && (o.prio || 0) < 1) return null; const s = c.createBufferSource(); s.buffer = b; const v = o.vary ?? .06; s.playbackRate.value = (o.rate || 1) * (1 + (Math.random() * 2 - 1) * v); const g = c.createGain(); let last = s, vol = o.vol ?? 1;
    if (p) { const ref = o.ref || 4, att = ref / (ref + Math.max(0, p.d - ref) * (o.roll || 1)); vol *= att * clamp(((o.max || 70) - p.d) / 12, 0, 1); const cut = clamp(19000 * Math.pow(att, .75) * (o.occ ? .22 : 1), 380, 19000); if (cut < 15000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; last.connect(f); last = f; } last.connect(g); const pn = c.createPanner(); pn.panningModel = 'equalpower'; pn.distanceModel = 'linear'; pn.rolloffFactor = 0; if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y, p.z); g.connect(pn); last = pn; } else { last.connect(g); last = g; }
    g.gain.value = vol; last.connect(o.ui ? this.sfx : this.world); if (!o.ui && !o.dry) last.connect(this.rev); if (o.echo) { const e = c.createGain(); e.gain.value = o.echo * (1 - this.room); last.connect(e); e.connect(this.echo); } this.voices++; s.onended = () => { this.voices--; last.disconnect(); }; s.start(c.currentTime + (o.delay || 0)); return { s, g, stop: (f = .1) => { try { g.gain.setTargetAtTime(0, c.currentTime, f / 3); s.stop(c.currentTime + f); } catch { /* already ended */ } } };
  }
  /** keeps a looping bed at a volume (0 stops it) */
  loop(n, vol, bus = 'amb', rate = 1, tc = .8) { const c = this.ctx; if (!c) return; let l = this.loops[n]; if (!l) { if (vol <= .001) return; const b = this.pick(n); if (!b) return; const s = c.createBufferSource(); s.buffer = b; s.loop = true; const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(this[bus]); s.start(0, Math.random() * b.duration * (bus === 'amb' ? 1 : 0)); l = this.loops[n] = { s, g, v: 0 }; } if (Math.abs(l.v - vol) > .004) { l.v = vol; l.g.gain.setTargetAtTime(vol, c.currentTime, tc); } if (rate !== 1 || l.r) { l.r = rate; l.s.playbackRate.setTargetAtTime(rate, c.currentTime, .2); } if (vol <= 0 && l.v === 0) { l.off = (l.off || 0) + 1; if (l.off > 400) { try { l.s.stop(); } catch { /* ended */ } l.g.disconnect(); delete this.loops[n]; } } else l.off = 0; }
  stopLoops(bus) { for (const n of Object.keys(this.loops)) if (!bus || n.startsWith(bus)) this.loop(n, 0); }
  listener(p, f, room, hurt) {
    this.pos = p; const c = this.ctx; if (!c) return; const L = c.listener, t = c.currentTime; if (L.positionX) { L.positionX.setValueAtTime(p.x, t); L.positionY.setValueAtTime(p.y, t); L.positionZ.setValueAtTime(p.z, t); L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t); L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t); } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
    this.room = lerp(this.room, room, .05); this.rev.gain.setTargetAtTime(.10 + this.room * .5, t, .2); this.muffle.frequency.setTargetAtTime(hurt > .75 ? 900 + (1 - hurt) * 14000 : 20000, t, .15);
  }
}
