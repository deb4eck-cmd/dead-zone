// Entry point: builds the shell, loads assets, runs the frame loop and routes global keys.
import { Settings } from './core/settings.js';
import { SaveStore } from './core/save.js';
import { Audio } from './core/audio.js';
import { Input } from './core/input.js';
import { Game } from './game/game.js';
import { migrate } from './game/profile.js';
import { TRADERS } from './game/data/meta.js';
import { Hud } from './ui/hud.js';
import { Touch } from './ui/touch.js';
import { Screens } from './ui/screens.js';

const $ = (s) => document.querySelector(s), canvas = $('#view'), boot = $('#boot'), bar = $('#boot i'), txt = $('#bootText');
const memory = new Map(), storage = (() => { try { localStorage.setItem('dz.t', '1'); localStorage.removeItem('dz.t'); return localStorage; } catch { return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) }; } })();
const store = new SaveStore(storage), set = new Settings(store), audio = new Audio(set), input = new Input(canvas, set), hud = new Hud($('#hud'), set);
const game = new Game({ canvas, settings: set, store, audio, input, hud }); hud.g = game; new Touch($('#touch'), canvas, input, set, hud); const ui = (game.ui = new Screens($('#ui'), game));
game.traderName = (id) => TRADERS[id].name; game.readSave = () => migrate(store.read());
/** starting always happens inside a tap or click, so sound and pointer lock are allowed */
game.fromMenu = (fn, noLock) => { audio.unlock(); ui.name = null; ui.el.innerHTML = ''; document.body.classList.remove('panel'); fn(); input.active = true; input.end(); input.takeLook(); game.last = 0; if (!noLock) input.lock(); };
const mode = (t) => { document.body.classList.toggle('touch', t); $('#touch').hidden = !t || game.mode !== 'play' || $('#hud').hidden; }; input.onMode = mode; mode(input.touch); for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => audio.unlock(), { capture: true });
input.onUnlock = () => { if (!ui.name && game.mode === 'play' && !game.player.dead && !input.touch) ui.open('pause'); };

function keys() {
  if (game.mode !== 'play') { if (input.hit('pause') && ui.name) ui.back(); input.end(); return; }
  if (ui.name) { if (input.hit('pause') || (input.hit('inventory') && ['inv', 'box', 'stash', 'trade', 'bench', 'base'].includes(ui.name)) || (input.hit('map') && ui.name === 'inv')) ui.back(); input.end(); return; }
  if (game.player.dead) return; if (input.hit('pause')) ui.open('pause'); else if (input.hit('inventory')) ui.open('inv', { tab: 'pack' }); else if (input.hit('map')) ui.open('inv', { tab: 'map' }); else if (input.hit('journal')) ui.open('inv', { tab: 'journal' }); if (ui.name) input.end();
}
let fails = 0;
const clk = $('#clk'), ring = $('#ring'), dot = $('#dot'), de = /^de/i.test(navigator.language);
const HINT = de ? ['Klicken oder Alt drücken, um mit der Maus umzusehen', 'Maus in den Kreis in der Mitte bewegen'] : ['Click or press Alt to capture the mouse', 'Move the mouse into the circle in the middle'];
/** mouse hints and the steering circle, only while playing with a mouse */
function mouseUi() { const on = game.mode === 'play' && !ui.name && !game.player.dead && !input.touch; ring.hidden = !(on && input.free); dot.hidden = !(on && input.free && input.pos && (!input.armed || input.off)); if (!dot.hidden) dot.style.transform = `translate(${input.pos.x - 4}px, ${input.pos.y - 4}px)`; clk.hidden = !(on && !input.locked && !(input.free && input.armed)); if (!clk.hidden) clk.textContent = HINT[input.free ? 1 : 0]; }
function loop(t) {
  requestAnimationFrame(loop); const dt = game.last ? (t - game.last) / 1000 : .016; game.last = t; if (document.hidden) return; game.rawDt = dt;
  try { mouseUi(); if (ui.name || game.mode !== 'play') input.poll(dt); keys(); game.frame(dt); game.R.adapt(dt * 1000, dt); fails = 0; } catch (e) { console.error(e); if (++fails === 60) fail(e); }
}
function fail(e) { boot.hidden = false; boot.classList.remove('off'); bar.style.width = 0; txt.className = 'err'; txt.textContent = /webgl|context/i.test(String(e)) ? 'This device could not start 3D graphics. Close other tabs or try another browser.' : `Something broke: ${e.message || e}. Your last save is kept. Reload the page to continue.`; console.error(e); }
addEventListener('resize', () => { if (game.q) game.R.resize(); }); addEventListener('orientationchange', () => setTimeout(() => game.q && game.R.resize(), 250));
document.addEventListener('visibilitychange', () => { if (document.hidden) { game.save(); if (audio.ctx) audio.ctx.suspend(); if (game.mode === 'play' && !ui.name && !game.player.dead) ui.open('pause'); } else { game.last = 0; if (audio.ctx) audio.ctx.resume(); } }); addEventListener('pagehide', () => game.save());
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); game.save(); fail(new Error('the graphics context was lost')); });

async function begin(restore) {
  try {
    await Promise.all([document.fonts?.load('16px Stencil'), document.fonts?.load('600 16px Saira')]).catch(() => {}); await game.load((k, t) => { bar.style.width = `${Math.round(k * 100)}%`; if (t) txt.textContent = t; }); ui.refreshSave(); if (restore && restore.v) { store.write(restore); ui.refreshSave(); } ui.open('menu'); requestAnimationFrame(loop); boot.classList.add('off'); setTimeout(() => { boot.hidden = true; }, 800); window.__dz = game; document.documentElement.dataset.ready = '1';
  } catch (e) { fail(e); }
}
const hot = window.claude?.hot; if (hot) { hot.snapshot(() => { game.save(); return game.mode === 'play' ? game.profile.s : null; }); hot.ready((s) => begin(s)); } else begin();
