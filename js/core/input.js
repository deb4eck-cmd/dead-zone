// Unifies keyboard + mouse, gamepad and touch into named actions. `held` = level, `hit()` = edge since last frame.
export const KEYS = { KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', KeyR: 'reload', KeyE: 'use', KeyF: 'light', KeyV: 'bash', KeyQ: 'last', KeyG: 'throw', KeyB: 'mode', Tab: 'inventory', KeyI: 'inventory', KeyM: 'map', KeyJ: 'journal', KeyH: 'heal', Escape: 'pause', KeyP: 'pause', Digit1: 'w1', Digit2: 'w2', Digit3: 'w3', Digit4: 'w4', Digit5: 'q0', Digit6: 'q1', Digit7: 'q2', Digit8: 'q3' };
const PAD = { 0: 'jump', 1: 'crouch', 2: 'reload', 3: 'next', 4: 'throw', 5: 'bash', 6: 'ads', 7: 'fire', 8: 'inventory', 9: 'pause', 10: 'sprint', 11: 'light', 12: 'heal', 13: 'use', 14: 'q0', 15: 'q1' };
export class Input {
  constructor(el, settings) {
    this.el = el; this.set = settings; this.held = {}; this.edge = {}; this.look = { x: 0, y: 0 }; this.move = { x: 0, y: 0 }; this.stick = { x: 0, y: 0, on: false }; this.active = false; this.locked = false; this.touch = matchMedia('(pointer: coarse)').matches; this.pad = false; this.onAny = null; this.lockWanted = false;
    const on = (t, e, f, o) => t.addEventListener(e, f, o);
    on(window, 'keydown', (e) => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const a = KEYS[e.code]; if (!a) return; if (this.active || ['Tab', 'Escape'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.press(a, true); this.setTouch(false); });
    on(window, 'keyup', (e) => { const a = KEYS[e.code]; if (a) this.press(a, false); }); on(window, 'blur', () => this.release());
    on(el, 'mousedown', (e) => { if (!this.active || this.touch) return; if (e.button > 2) return; if (!this.locked) { this.lock(); if (this.canLock) return; } this.press(e.button === 2 ? 'ads' : e.button === 1 ? 'bash' : 'fire', true); });
    on(window, 'mouseup', (e) => { if (e.button <= 2) this.press(e.button === 2 ? 'ads' : e.button === 1 ? 'bash' : 'fire', false); }); on(window, 'contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    on(window, 'mousemove', (e) => { if (!this.active || (!this.locked && this.canLock) || this.touch) return; const m = Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400; if (!m) { this.look.x += e.movementX * .0021; this.look.y += e.movementY * .0021; } });
    on(el, 'wheel', (e) => { if (this.active) { this.press(e.deltaY > 0 ? 'next' : 'prev', true); this.press(e.deltaY > 0 ? 'next' : 'prev', false); } }, { passive: true });
    on(document, 'pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (this.locked) this.everLocked = true; if (was && !this.locked && this.active && this.onUnlock) this.onUnlock(); }); on(document, 'pointerlockerror', () => this.lockFailed()); this.canLock = 'requestPointerLock' in el;
    on(window, 'touchstart', () => this.setTouch(true), { passive: true, capture: true });
    // A real mouse always switches back to desktop controls (touchscreen laptops, tablets with a mouse).
    for (const t of ['pointerdown', 'pointermove']) on(window, t, (e) => { if (e.pointerType === 'mouse') this.setTouch(false); }, { passive: true, capture: true });
  }
  setTouch(v) { if (this.touch !== v) { this.touch = v; if (this.onMode) this.onMode(v); } }
  lock() { if (this.touch || !this.canLock) return; try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch(() => this.lockFailed()); } catch { this.lockFailed(); } }
  /** Browsers refuse a lock right after Esc; only a page that never gets one falls back to unlocked look. */
  lockFailed() { const t = performance.now(); if (this.everLocked || t - (this.failAt || -1e9) < 300) return; this.failAt = t; if ((this.fails = (this.fails || 0) + 1) >= 2) this.canLock = false; }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  press(a, v) { if (v && !this.held[a]) this.edge[a] = true; this.held[a] = v; }
  tap(a) { this.edge[a] = true; }
  hit(a) { return !!this.edge[a]; }
  release() { this.held = {}; this.stick.x = this.stick.y = 0; }
  /** call once per frame before game logic */
  poll(dt) {
    const h = this.held, m = this.move; m.x = (h.right ? 1 : 0) - (h.left ? 1 : 0); m.y = (h.fwd ? 1 : 0) - (h.back ? 1 : 0); if (this.stick.on) { m.x = this.stick.x; m.y = this.stick.y; } const p = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected && g.mapping === 'standard') : null;
    if (p) { const dz = (v) => (Math.abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84), ax = dz(p.axes[0]), ay = dz(p.axes[1]), rx = dz(p.axes[2]), ry = dz(p.axes[3]); if (ax || ay) { m.x = ax; m.y = -ay; } this.look.x += Math.sign(rx) * rx * rx * dt * 3.4; this.look.y += Math.sign(ry) * ry * ry * dt * 2.4; if (ax || ay || rx || ry) this.pad = true; this.pb = this.pb || {}; p.buttons.forEach((b, i) => { const a = PAD[i]; if (!a) return; const v = b.value > .4; if (v !== !!this.pb[i]) { this.pb[i] = v; this.press(a, v); this.pad = true; } }); }
    const l = Math.hypot(m.x, m.y); if (l > 1) { m.x /= l; m.y /= l; }
  }
  /** consumes look movement in radians */
  takeLook() { const s = this.set, k = this.touch ? s.touchSens : s.sens, r = { x: this.look.x * k, y: this.look.y * k * (s.invertY ? -1 : 1) }; this.look.x = this.look.y = 0; return r; }
  end() { this.edge = {}; }
}
