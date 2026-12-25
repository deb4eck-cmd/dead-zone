// User settings with defaults; persisted through SaveStore.
export const DEFAULTS = { quality: 'auto', fov: 75, sens: 1, adsSens: .75, touchSens: 1, invertY: false, master: .9, sfx: 1, music: .55, ambience: .8, bright: 1, shake: 1, bob: 1, aimAssist: true, autoFire: false, toggleAds: true, numbers: false, fps: false, resolution: 'auto', btnSize: 1, seenKeys: false, mouseMode: 'auto', creator: false };
export class Settings {
  constructor(store) { this.store = store; Object.assign(this, DEFAULTS, pick(store.settings())); this.listeners = []; }
  set(k, v) { this[k] = v; this.store.settings(pick(this)); for (const f of this.listeners) f(k, v); }
  onChange(f) { this.listeners.push(f); }
}
const pick = (o) => Object.fromEntries(Object.keys(DEFAULTS).filter((k) => o && typeof o[k] === typeof DEFAULTS[k]).map((k) => [k, o[k]]));
