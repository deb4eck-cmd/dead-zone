// Unifies keyboard + mouse, gamepad and touch into named actions. `held` = level, `hit()` = edge since last frame.
export const KEYS = { KeyW: 'fwd', KeyS: 'back', KeyA: 'left', KeyD: 'right', Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', KeyR: 'reload', KeyE: 'use', KeyF: 'light', KeyV: 'bash', KeyQ: 'last', KeyG: 'throw', KeyB: 'mode', Tab: 'inventory', KeyI: 'inventory', KeyM: 'map', KeyJ: 'journal', KeyH: 'heal', Escape: 'pause', KeyP: 'pause', Digit1: 'w1', Digit2: 'w2', Digit3: 'w3', Digit4: 'w4', Digit5: 'q0', Digit6: 'q1', Digit7: 'q2', Digit8: 'q3', KeyX: 'adsKey', Enter: 'fire', ArrowUp: 'lookUp', ArrowDown: 'lookDown', ArrowLeft: 'lookLeft', ArrowRight: 'lookRight' };
const ALT = (e) => e.code === 'AltLeft' || e.code === 'AltRight';
const PAD = { 0: 'jump', 1: 'crouch', 2: 'reload', 3: 'next', 4: 'throw', 5: 'bash', 6: 'ads', 7: 'fire', 8: 'inventory', 9: 'pause', 10: 'sprint', 11: 'light', 12: 'heal', 13: 'use', 14: 'q0', 15: 'q1' };
export class Input {
  constructor(el, settings) {
    this.el = el; this.set = settings; this.held = {}; this.edge = {}; this.look = { x: 0, y: 0 }; this.move = { x: 0, y: 0 }; this.stick = { x: 0, y: 0, on: false }; this.active = false; this.locked = false; this.touch = matchMedia('(pointer: coarse)').matches; this.pad = false; this.free = false; this.quiet = false; this.pos = null; this.mode = '-'; this.lockError = ''; this.armed = false;
    const on = (t, e, f, o) => t.addEventListener(e, f, o);
    on(window, 'keydown', (e) => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (ALT(e)) { e.preventDefault(); if (!e.repeat && this.active && !this.touch) this.toggleMouse(); return; } const a = KEYS[e.code]; if (!a) return; if (this.active || ['Tab', 'Escape'].includes(e.code)) e.preventDefault(); if (!e.repeat) { if (a === 'adsKey') this.press('ads', !this.held.ads); else this.press(a, true); } this.setTouch(false); });
    on(window, 'keyup', (e) => { if (ALT(e)) { e.preventDefault(); return; } const a = KEYS[e.code]; if (a) this.press(a, false); }); on(window, 'blur', () => { this.release(); this.free = false; this.cursor(); });
    on(el, 'mousedown', (e) => { if (!this.active || this.touch || e.button > 2) return; if (!this.locked) { const was = this.free; this.lock(); if (!was) return; } if (e.button === 2) this.aimDown(); else this.press(e.button === 1 ? 'bash' : 'fire', true); });
    on(window, 'mouseup', (e) => { if (e.button === 2) this.aimUp(); else if (e.button <= 1) this.press(e.button === 1 ? 'bash' : 'fire', false); }); on(window, 'contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    // Captured: endless turning. Without capture the view still follows the mouse in free mode, or while a button is held.
    on(window, 'mousemove', (e) => { if (!this.active || this.touch) return; const p = this.pos; this.pos = { x: e.clientX, y: e.clientY }; if (!this.locked && !this.free && !(e.buttons & 3)) return; if (this.free) return;   // the steering circle reads the position in poll()
      const dx = this.locked ? e.movementX : p ? e.clientX - p.x : 0, dy = this.locked ? e.movementY : p ? e.clientY - p.y : 0; if (Math.abs(dx) <= 400 && Math.abs(dy) <= 400) { this.look.x += dx * .0021; this.look.y += dy * .0021; } });
    // a pointer that left the window must never keep turning the view
    on(document, 'mouseout', (e) => { if (!e.relatedTarget) this.pos = null; });
    on(el, 'wheel', (e) => { if (this.active) { this.press(e.deltaY > 0 ? 'next' : 'prev', true); this.press(e.deltaY > 0 ? 'next' : 'prev', false); } }, { passive: true });
    on(document, 'pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (this.locked) { this.free = false; this.mode = 'locked'; this.lockError = ''; } this.cursor(); if (was && !this.locked) { if (this.active && !this.quiet && this.onUnlock) this.onUnlock(); this.quiet = false; } }); on(document, 'pointerlockerror', () => this.lockFailed('pointerlockerror'));
    on(window, 'touchstart', () => this.setTouch(true), { passive: true, capture: true });
    // A real mouse always switches back to desktop controls (touchscreen laptops, tablets with a mouse).
    for (const t of ['pointerdown', 'pointermove']) on(window, t, (e) => { if (e.pointerType === 'mouse') this.setTouch(false); }, { passive: true, capture: true });
  }
  /** false on iPad and iPhone browsers: no page can capture the mouse there */
  get canLock() { return typeof this.el.requestPointerLock === 'function'; }
  setTouch(v) { if (this.touch !== v) { this.touch = v; if (this.onMode) this.onMode(v); } }
  /** capture the mouse; where the browser refuses or ignores that, fall back to free mode */
  lock() { if (this.touch) return; this.quiet = false; if (this.locked) return; if (this.set.mouseMode === 'steer') { this.lockFailed('chosen'); return; } clearTimeout(this.wait); this.wait = setTimeout(() => this.lockFailed('no answer'), 1200); try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch((e) => this.lockFailed(e.name)); } catch (e) { this.lockFailed(e.name); } }
  lockFailed(why) { clearTimeout(this.wait); if (this.locked) return; this.lockError = why || this.lockError; if (!this.active || this.free) return; this.mode = 'circle'; this.armed = false; this.free = true; this.pos = null; this.cursor(); }
  unlock() { clearTimeout(this.wait); this.free = false; this.cursor(); if (document.pointerLockElement) document.exitPointerLock(); }
  /** Alt: hide the mouse and look around with it, or give the pointer back */
  toggleMouse() { if (this.locked) { this.quiet = true; this.unlock(); } else if (this.free) this.unlock(); else this.lock(); }
  cursor() { document.documentElement.classList.toggle('nocur', this.free); }
  /** right button: holding it aims while held; a short click (two-finger click on a trackpad) switches aiming on and leaves it on */
  aimDown() { this.aimAt = this.held.ads ? 0 : performance.now(); this.press('ads', !this.held.ads); }
  aimUp() { if (this.aimAt && performance.now() - this.aimAt > 300) this.press('ads', false); this.aimAt = 0; }
  press(a, v) { if (v && !this.held[a]) this.edge[a] = true; this.held[a] = v; }
  tap(a) { this.edge[a] = true; }
  hit(a) { return !!this.edge[a]; }
  release() { this.held = {}; this.stick.x = this.stick.y = 0; }
  /** call once per frame before game logic */
  poll(dt) {
    const h = this.held, m = this.move; m.x = (h.right ? 1 : 0) - (h.left ? 1 : 0); m.y = (h.fwd ? 1 : 0) - (h.back ? 1 : 0); if (this.stick.on) { m.x = this.stick.x; m.y = this.stick.y; } const p = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected && g.mapping === 'standard') : null;
    if (p) { const dz = (v) => (Math.abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84), ax = dz(p.axes[0]), ay = dz(p.axes[1]), rx = dz(p.axes[2]), ry = dz(p.axes[3]); if (ax || ay) { m.x = ax; m.y = -ay; } this.look.x += Math.sign(rx) * rx * rx * dt * 3.4; this.look.y += Math.sign(ry) * ry * ry * dt * 2.4; if (ax || ay || rx || ry) this.pad = true; this.pb = this.pb || {}; p.buttons.forEach((b, i) => { const a = PAD[i]; if (!a) return; const v = b.value > .4; if (v !== !!this.pb[i]) { this.pb[i] = v; this.press(a, v); this.pad = true; } }); }
    const l = Math.hypot(m.x, m.y); if (l > 1) { m.x /= l; m.y /= l; }
    if (this.active) { const k = Math.min(dt, .05) / (this.set.sens || 1); this.look.x += ((h.lookRight ? 1 : 0) - (h.lookLeft ? 1 : 0)) * k * 2.4; this.look.y += ((h.lookDown ? 1 : 0) - (h.lookUp ? 1 : 0)) * k * 1.6; }
    if (this.free && this.active && this.pos) this.steer(Math.min(dt, .05));
  }
  /** Steering circle, for when the pointer cannot be captured: its distance from the middle of the screen is the turning speed,
      so it never has to reach an edge. It starts only once the pointer has been in the middle, so nothing spins by surprise. */
  steer(dt) {
    const r = Math.min(innerWidth, innerHeight) / 2, x = (this.pos.x - innerWidth / 2) / r, y = (this.pos.y - innerHeight / 2) / r, d = Math.hypot(x, y);
    this.off = d > .09;
    if (!this.armed) { this.armed = d < .16; return; }
    if (d <= .09) return; const t = Math.min(1, (d - .09) / .66), v = Math.pow(t, 1.6) * dt / d; this.look.x += x * v * 3.2; this.look.y += y * v * 2;
  }
  /** consumes look movement in radians */
  takeLook() { const s = this.set, k = this.touch ? s.touchSens : s.sens, r = { x: this.look.x * k, y: this.look.y * k * (s.invertY ? -1 : 1) }; this.look.x = this.look.y = 0; return r; }
  end() { this.edge = {}; }
}
