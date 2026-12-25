// The persistent game state and every rule that changes it: economy, loot, crafting, attachments, safehouse, quests, progression.
// Nothing in here knows about rendering, which keeps it testable in Node.
import { Emitter, Rng, clamp } from '../core/util.js';
import { ITEMS, make, valueOf, rarityOf } from './data/items.js';
import { WEAPONS, ATTACH, stats, upgradeCost, MAX_LEVEL } from './data/weapons.js';
import { TABLES, DROPS, CRATES, CRATE_POOL } from './data/loot.js';
import { TRADERS, RECIPES, STATIONS, STASH, PERKS, QUESTS, xpFor } from './data/meta.js';
import * as Inv from './inventory.js';

export const SAVE_VERSION = 1, INV_SIZE = 24;
export const COINS = { walker: 10, soldier: 10, runner: 20, brute: 50, screamer: 35, bloater: 35 };
const XP = { walker: 8, soldier: 12, runner: 14, brute: 45, screamer: 28, bloater: 28 };
const Q = Object.fromEntries(QUESTS.map((q) => [q.id, q]));

export function newGame(difficulty = 'normal') {
  const inv = Array(INV_SIZE).fill(null); [make('h_bandage', 2), make('f_beans', 1), make('d_water', 2), make('a_9mm', 30)].forEach((s, i) => (inv[i] = s));
  return {
    v: SAVE_VERSION, difficulty, created: Date.now(), played: 0, day: 1, hours: 8.2, weather: 'clear', player: null, hp: 100, hunger: 82, thirst: 78, stamina: 100, battery: 100, bleed: 0, tox: 0, boost: 0, coins: 0, xp: 0, lvl: 1, points: 0, perks: {},
    inv, equip: { p1: null, p2: null, side: make('w_pistol', 1, { am: 15 }), melee: make('w_crowbar'), armor: null }, cur: 'side', quick: ['h_bandage', 'f_beans', 'd_water', 't_bomb'], stash: Array(STASH[0]).fill(null), build: { storage: 1 }, fuelUntil: 0, water: 0, garden: 0,
    opened: {}, traders: {}, quests: { active: { q1: [0, 0] }, done: [] }, stats: { kills: 0, by: {}, head: 0, melee: 0, earned: 0, spent: 0, crates: 0, looted: 0, nights: 0, deaths: 0, shots: 0, hits: 0, dist: 0 }, found: {}, seenTips: {},
  };
}
/** fills in anything a previous version did not have */
export function migrate(s) { if (!s || typeof s !== 'object' || !Array.isArray(s.inv)) return null; const b = newGame(s.difficulty); for (const k of Object.keys(b)) if (s[k] === undefined) s[k] = b[k]; for (const k of ['stats', 'equip', 'quests', 'build']) s[k] = { ...b[k], ...s[k] }; const ok = (x) => (x && ITEMS[x.id] ? x : null); s.inv = s.inv.map(ok); while (s.inv.length < INV_SIZE) s.inv.push(null); s.stash = s.stash.map(ok); for (const k of Object.keys(s.equip)) s.equip[k] = ok(s.equip[k]); s.v = SAVE_VERSION; return s; }

export class Profile extends Emitter {
  constructor(state, rng = new Rng((Date.now() ^ 0x5bd1e995) >>> 0)) { super(); this.s = state; this.rng = rng; this.box = null; }
  get maxHp() { return 100 + (this.s.perks.tough || 0) * 15; }
  get maxStamina() { return 100 + (this.s.perks.endure || 0) * 20; }
  get armor() { const a = this.s.equip.armor; return a ? ITEMS[a.id].armor : 0; }
  get diff() { return { easy: { dmg: .65, hp: .85, drain: .75 }, normal: { dmg: 1, hp: 1, drain: 1 }, hard: { dmg: 1.45, hp: 1.25, drain: 1.3 } }[this.s.difficulty] || { dmg: 1, hp: 1, drain: 1 }; }
  /** resolves container names used by drag and drop */
  slots(c) { return c === 'inv' ? this.s.inv : c === 'stash' ? this.s.stash : c === 'equip' ? this.s.equip : c === 'box' ? this.box?.items : null; }
  changed() { this.emit('inventory'); this.checkHave(); }
  move(from, to, n) { const r = Inv.move((c) => this.slots(c), from, to, n); if (r) this.changed(); return r; }
  give(stack, quiet) { const total = stack.n, left = Inv.add(this.s.inv, stack), got = total - left; if (got > 0 && !quiet) this.emit('gain', { stack: { ...stack, n: got } }); if (got) this.changed(); return left; }
  has(id, n = 1) { return Inv.count(this.s.inv, id) >= n; }
  count(id) { return Inv.count(this.s.inv, id); }
  /** materials may come from the stash as well when standing at the safehouse */
  countAll(id) { return this.count(id) + Inv.count(this.s.stash, id); }
  spend(id, n) { const a = Math.min(n, this.count(id)); if (this.countAll(id) < n) return false; if (a) Inv.take(this.s.inv, id, a); if (n - a) Inv.take(this.s.stash, id, n - a); return true; }
  canPay(cost) { return Object.entries(cost).every(([k, v]) => (k === 'coins' ? this.s.coins >= v : this.countAll(k) >= v)); }
  pay(cost) { if (!this.canPay(cost)) return false; for (const [k, v] of Object.entries(cost)) if (k === 'coins') this.coins(-v); else this.spend(k, v); this.changed(); return true; }
  coins(n, why) { this.s.coins = Math.max(0, this.s.coins + n); if (n > 0) this.s.stats.earned += n; else this.s.stats.spent -= n; this.emit('coins', { n, why, total: this.s.coins }); }
  addXp(n) { const s = this.s; s.xp += n; while (s.xp >= xpFor(s.lvl)) { s.xp -= xpFor(s.lvl); s.lvl++; s.points++; this.emit('level', { lvl: s.lvl }); } this.emit('xp', { n }); }
  perk(k) { const s = this.s, r = s.perks[k] || 0; if (!s.points || r >= PERKS[k].max) return false; s.points--; s.perks[k] = r + 1; if (k === 'tough') s.hp += 15; this.emit('perk', { k }); return true; }

  // ---------------------------------------------------------------- weapons
  weapon(slot = this.s.cur) { return this.s.equip[slot]; }
  stats(w) { return stats(w, this.s.perks); }
  autoEquip(stack) { const d = ITEMS[stack.id], q = this.s.equip; if (d.cat === 'weapon') { const t = WEAPONS[stack.id].slot; for (const k of t === 'primary' ? ['p1', 'p2'] : [t]) if (!q[k]) { q[k] = stack; this.changed(); this.emit('equipped', { slot: k }); return true; } } else if (d.cat === 'armor' && !q.armor) { q.armor = stack; this.changed(); return true; } return false; }
  /** creator mode: every weapon in the game, one self-refilling stack of each ammunition, full health; missing things are handed out again */
  creator() {
    const s = this.s, all = () => [...s.inv, ...s.stash, ...Object.values(s.equip)]; let added = 0;
    const put = (st) => { const k = s.inv.indexOf(null); if (k < 0) s.inv.push(st); else s.inv[k] = st; added++; };
    for (const id of ['w_akm', 'w_sniper', ...Object.keys(WEAPONS)]) if (!all().some((x) => x && x.id === id)) { const st = make(id); if (this.autoEquip(st)) added++; else put(st); }
    for (const id of new Set(Object.values(WEAPONS).map((w) => w.ammo).filter(Boolean))) { const full = Inv.maxStack(id), n = full - this.count(id); if (n > full / 2) { const left = Inv.add(s.inv, make(id, n)); if (left) put(make(id, left)); added++; } }
    s.hp = this.maxHp; s.hunger = 100; s.thirst = 100; s.bleed = 0; s.tox = 0; if (added) this.changed();
  }
  /** ammunition reserve for a weapon */
  reserve(w) { return w && WEAPONS[w.id].ammo ? this.count(WEAPONS[w.id].ammo) : 0; }
  /** loads up to n rounds; returns how many went in */
  load(w, n) { const s = this.stats(w), want = Math.min(n, s.magSize + (w.am > 0 && !s.shellwise && !s.bolt ? 1 : 0) - w.am, this.reserve(w)); if (want <= 0) return 0; Inv.take(this.s.inv, WEAPONS[w.id].ammo, want); w.am += want; this.emit('inventory'); return want; }
  fits(w, att) { const a = ATTACH[att]; return !!a && !!WEAPONS[w.id].fits[a.slot]?.includes(att); }
  /** source: slot address of the attachment item; the replaced part goes back to that slot */
  attach(w, from) { const A = this.slots(from.c), it = A[from.k], k = it && ITEMS[it.id].att; if (!k || !this.fits(w, k)) return false; const sl = ATTACH[k].slot, old = w.att[sl]; w.att[sl] = k; A[from.k] = old ? make('x_' + old) : null; this.trim(w); this.changed(); this.progress('attach', {}); this.emit('weapon', { w }); return true; }
  detach(w, sl) { const old = w.att[sl]; if (!old) return false; const st = make('x_' + old); if (!Inv.canAdd(this.s.inv, st)) { this.emit('note', { text: 'Backpack full', bad: 1 }); return false; } delete w.att[sl]; Inv.add(this.s.inv, st); this.trim(w); this.changed(); this.emit('weapon', { w }); return true; }
  /** rounds above the new capacity return to the backpack */
  trim(w) { const s = this.stats(w), over = (w.am || 0) - s.magSize; if (over > 0) { w.am = s.magSize; Inv.add(this.s.inv, make(WEAPONS[w.id].ammo, over)); } }
  upgradeInfo(w) { const lvl = w.lvl || 0, c = upgradeCost(lvl), bench = this.s.build.workbench || 0, need = lvl < 1 ? 1 : lvl < 3 ? 2 : 3; return { max: lvl >= MAX_LEVEL, need, locked: bench < need, cost: { coins: c.coins, ...c.items } }; }
  upgrade(w) { const u = this.upgradeInfo(w); if (u.max || u.locked || !this.pay(u.cost)) return false; w.lvl = (w.lvl || 0) + 1; this.emit('weapon', { w }); this.addXp(25); return true; }

  // ---------------------------------------------------------------- kills
  /** info: {type, head, melee, region} */
  kill(info) { const s = this.s, c = COINS[info.type] || 10; s.stats.kills++; s.stats.by[info.type] = (s.stats.by[info.type] || 0) + 1; if (info.head) s.stats.head++; if (info.melee) s.stats.melee++; this.coins(c, 'kill'); this.emit('kill', { ...info, coins: c }); this.addXp(XP[info.type] + (info.head ? 4 : 0)); this.progress('kill', info); return c; }

  // ---------------------------------------------------------------- loot
  /** contents of a world container; generated on first use and restocked after three days */
  open(c) {
    const s = this.s, o = s.opened[c.id]; if (o && s.day - o.d < 3) { return (this.box = { id: c.id, c, items: o.i.concat(Array(Math.max(0, 8 - o.i.length)).fill(null)), coins: 0, first: false }); }
    let r = this.rollTable(c.kind, c.tier); for (let k = 0; k < 20 && s.stats.looted < 4 && !r.items.length; k++) r = this.rollTable(c.kind, c.tier); s.stats.looted++; if (r.coins) this.coins(r.coins, 'loot'); const items = r.items.concat(Array(Math.max(0, 8 - r.items.length)).fill(null)); this.box = { id: c.id, c, items, coins: r.coins, first: true }; s.opened[c.id] = { d: s.day, i: items }; this.addXp(3); this.progress('loot', { kind: c.kind }); return this.box;
  }
  close() { if (this.box) { const o = this.s.opened[this.box.id]; if (o) o.i = this.box.items.filter(Boolean); this.box = null; } }
  isEmpty(c) { const o = this.s.opened[c.id]; return !!o && this.s.day - o.d < 3 && !o.i.some(Boolean); }
  rollTable(kind, tier = 0) {
    const t = TABLES[kind] || TABLES.home, r = this.rng, sc = this.s.perks.scav || 0, items = []; let coins = 0; if (t.coins && r.chance(t.coins[0])) coins = r.int(t.coins[1], t.coins[2]) + tier * 2; if (r.chance(t.empty * (1 - sc * .22))) return { items, coins };
    const n = r.int(t.rolls[0], t.rolls[1]) + (r.chance(sc * .2) ? 1 : 0), pool = t.list.filter((l) => (l[4] || 0) <= tier).map((l) => [l, l[1]]); for (let i = 0; i < n; i++) { const [id, , a, b] = r.weighted(pool), st = this.rollStack(id, r.int(a, b), tier); const m = items.find((q) => q.id === id && ITEMS[id].stack > 1); if (m) m.n = Math.min(ITEMS[id].stack, m.n + st.n); else items.push(st); } return { items, coins };
  }
  rollStack(id, n, tier) { const d = ITEMS[id]; if (d.cat !== 'weapon') return make(id, n); const up = this.rng.next(), r = Math.min(4, d.rarity + (up < .03 + tier * .02 ? 2 : up < .16 + tier * .05 ? 1 : 0)), w = WEAPONS[id]; const st = make(id, 1, { r, am: w.mag ? this.rng.int(0, w.mag) : undefined }); if (tier > 1 && this.rng.chance(.3)) this.randomAttachment(st); return st; }
  randomAttachment(st) { const f = WEAPONS[st.id].fits, k = Object.keys(f); if (!k.length) return; const sl = this.rng.pick(k); st.att[sl] = this.rng.pick(f[sl]); }
  drop(type, tier) { const d = DROPS[type]; if (!d || !this.rng.chance(d[0] + (this.s.perks.scav || 0) * .04)) return null; const r = this.rollTable(d[1], tier); return r.items.length ? r.items : null; }

  // ---------------------------------------------------------------- dealer crates
  /** pays for a crate and returns the reward list, sorted from common to rare. Rewards that do not fit go to the stash. */
  buyCrate(kind) {
    const c = CRATES[kind]; if (!c || this.s.coins < c.price) return null; this.coins(-c.price, 'crate'); const out = this.rollCrate(kind); for (const st of out) { const left = Inv.add(this.s.inv, { ...st }); if (left) { st.stashed = true; if (Inv.add(this.s.stash, { ...st, n: left, stashed: undefined })) { this.s.stash.push({ ...st, n: left, stashed: undefined }); } } } this.s.stats.crates++; this.changed(); this.progress('crate', { kind }); this.addXp(12 + c.color * 10); return out;
  }
  rollCrate(kind) {
    const c = CRATES[kind], r = this.rng, out = [], roll = (rar) => { const [id, , a, b] = r.weighted(CRATE_POOL[rar].map((l) => [l, l[1]])), d = ITEMS[id]; if (d.cat === 'weapon') { const st = make(id, 1, { r: Math.max(rar, d.rarity) }); if (rar >= 3 || r.chance(.25)) this.randomAttachment(st); if (rar >= 4) { this.randomAttachment(st); st.lvl = 1; } return st; } return make(id, r.int(a, b)); };
    for (let i = 0; i < c.rolls; i++) { let q = r.next() * 100, k = 0; while (k < 4 && (q -= c.odds[k]) > 0) k++; out.push(roll(k)); } const best = () => Math.max(...out.map(rarityOf));
    if (kind === 'tactical' && !out.some((s) => ITEMS[s.id].cat === 'attach')) out[0] = make(r.pick(CRATE_POOL[2].filter((l) => l[0][0] === 'x'))[0]); if (kind === 'elite' && best() < 3) out[0] = roll(3); if (kind === 'legendary' && !out.some((s) => s.r === 4)) out[0] = roll(4); return out.sort((a, b) => rarityOf(a) - rarityOf(b));
  }

  // ---------------------------------------------------------------- trading
  stock(id) { const s = this.s; let t = s.traders[id]; if (!t || t.day !== s.day) { t = s.traders[id] = { day: s.day, left: TRADERS[id].stock.map(([k, n]) => (ITEMS[k].stack > 1 ? Math.max(1, Math.round(n * this.rng.range(.6, 1))) : n > 1 || this.rng.chance(.8) ? n : 0)) }; } return TRADERS[id].stock.map(([k, , r], i) => ({ i, id: k, n: t.left[i], r, stack: make(k, 1, { r }), price: this.buyPrice(k, r), lvl: ITEMS[k].weapon ? WEAPONS[k].level : 1 })); }
  buyPrice(id, r) { return Math.ceil(valueOf(make(id, 1, { r })) * 1.0); }
  sellPrice(tr, st) { const v = valueOf(st) * TRADERS[tr].rate; return st.n > 1 ? v : Math.floor(v); }
  buy(tr, i, n = 1) { const e = this.stock(tr)[i]; if (!e || e.n < 1) return 'Sold out'; n = Math.min(n, e.n); if (this.s.lvl < e.lvl) return `Requires level ${e.lvl}`; const p = e.price * n; if (this.s.coins < p) return 'Not enough coins'; const st = make(e.id, n, { r: e.r }); if (!Inv.canAdd(this.s.inv, st)) return 'Backpack full'; this.coins(-p, 'buy'); this.s.traders[tr].left[i] -= n; if (!this.autoEquip(st)) this.give(st); return null; }
  sells(tr, st) { const c = ITEMS[st.id].cat; return TRADERS[tr].buys.includes(c); }
  sell(tr, k, n) { const st = this.s.inv[k]; if (!st || !this.sells(tr, st)) return 0; n = Math.min(n || st.n, st.n); const c = Math.max(1, Math.floor(this.sellPrice(tr, { ...st, n }) * n)); st.n -= n; if (!st.n) this.s.inv[k] = null; this.coins(c, 'sell'); this.changed(); return c; }

  // ---------------------------------------------------------------- crafting and safehouse
  get powered() { return (this.s.build.generator || 0) > 0 && this.s.fuelUntil > this.s.day * 24 + this.s.hours; }
  recipeCost(r) { return this.powered && r.id.startsWith('a_') ? Object.fromEntries(Object.entries(r.need).map(([k, v]) => [k, Math.max(1, Math.ceil(v / 2))])) : r.need; }
  craft(r) { if ((this.s.build.workbench || 0) < r.bench) return 'Needs a better workbench'; const st = make(r.id, r.n), cost = this.recipeCost(r); if (!this.canPay(cost)) return 'Missing materials'; if (!Inv.canAdd(this.s.inv, st)) return 'Backpack full'; this.pay(cost); this.give(st); this.addXp(6); this.emit('craft', { id: r.id }); return null; }
  nextCost(st) { const l = this.s.build[st] || 0; return STATIONS[st].levels[l] || null; }
  buildStation(st) { const c = this.nextCost(st); if (!c || !this.pay(c)) return false; const l = (this.s.build[st] = (this.s.build[st] || 0) + 1); if (st === 'storage') while (this.s.stash.length < STASH[l]) this.s.stash.push(null); this.addXp(40 * l); this.emit('build', { st, l }); this.progress('build', { station: st, level: l }); return true; }
  refuel() { const l = this.s.build.generator || 0; if (!l || !this.spend('m_fuel', 1)) return false; const now = this.s.day * 24 + this.s.hours; this.s.fuelUntil = Math.max(now, this.s.fuelUntil) + (l > 1 ? 96 : 48); this.changed(); this.emit('power'); return true; }
  /** passive production; hours = elapsed game hours */
  produce(hours, rain) { const b = this.s.build; if (b.water) this.s.water = Math.min(b.water * 6, this.s.water + hours * (rain > .1 ? 1.1 : .16) * b.water); if (b.garden) this.s.garden = Math.min(b.garden * 6, this.s.garden + hours * .17 * b.garden); }
  collect(kind) { const id = kind === 'water' ? 'd_water' : 'f_veg', n = Math.floor(this.s[kind]); if (n < 1) return 0; const left = this.give(make(id, n)); this.s[kind] -= n - left; return n - left; }

  // ---------------------------------------------------------------- survival
  consume(id) { const u = ITEMS[id].use, s = this.s; if (!u || !Inv.take(s.inv, id, 1)) return false; if (u.hp) s.hp = Math.min(this.maxHp, s.hp + u.hp); if (u.hunger) s.hunger = clamp(s.hunger + u.hunger, 0, 100); if (u.thirst) s.thirst = clamp(s.thirst + u.thirst, 0, 100); if (u.stamina) s.stamina = Math.min(this.maxStamina, s.stamina + u.stamina); if (u.bleed) s.bleed = 0; if (u.tox) s.tox = 0; if (u.boost) s.boost = u.boost; if (u.battery) s.battery = 100; this.changed(); this.emit('consume', { id }); return true; }
  /** reason why using an item right now would be wasted, or null */
  useless(id) { const u = ITEMS[id].use, s = this.s; if (!u) return 'Cannot be used'; if (u.battery) return s.battery > 92 ? 'Battery is full' : null; if (u.hunger > 0) return s.hunger > 96 ? 'You are not hungry' : null; if (u.thirst > 0) return s.thirst > 96 ? 'You are not thirsty' : null; if (u.hp && !u.boost) return s.hp >= this.maxHp - .5 && !s.bleed && !(u.tox && s.tox) ? 'Health is full' : null; return null; }
  /** drains; dt in seconds, hoursPassed in game hours. Returns damage taken from starvation, thirst, bleeding and toxins. */
  drain(dt, hours, effort) { const s = this.s, k = this.diff.drain * (1 - (s.perks.iron || 0) * .12); s.hunger = Math.max(0, s.hunger - hours * 2.7 * k * (1 + effort * .5)); s.thirst = Math.max(0, s.thirst - hours * 3.7 * k * (1 + effort * .8)); let d = 0; if (s.hunger <= 0) d += .55 * dt; if (s.thirst <= 0) d += .8 * dt; if (s.bleed > 0) { d += .9 * dt; s.bleed -= dt; } if (s.tox > 0) { d += 1.3 * dt; s.tox -= dt; } if (s.boost > 0) s.boost -= dt; if (!d && s.hunger > 55 && s.thirst > 55 && s.hp < this.maxHp) s.hp = Math.min(this.maxHp, s.hp + dt * .45); return d; }

  // ---------------------------------------------------------------- quests
  quest(id) { return Q[id]; }
  activeQuests() { return Object.entries(this.s.quests.active).map(([id, p]) => ({ q: Q[id], p, done: Q[id].obj.every((o, i) => p[i] >= (o.n || 1)) })); }
  start(id) { const q = Q[id]; if (!q || this.s.quests.active[id] || this.s.quests.done.includes(id)) return; this.s.quests.active[id] = q.obj.map((o) => (o.t === 'build' && (this.s.build[o.station] || 0) >= o.level ? 1 : 0)); this.emit('quest', { q, kind: 'new' }); this.checkHave(); this.tryFinish(id); }
  progress(t, info) {
    for (const [id, p] of Object.entries(this.s.quests.active)) { let ch = false; Q[id].obj.forEach((o, i) => { const n = o.n || 1; if (o.t !== t || p[i] >= n) return; if (t === 'kill') { if (o.z === 'special' ? !['screamer', 'bloater'].includes(info.type) : o.z && o.z !== info.type) return; if ((o.region && o.region !== info.region) || (o.head && !info.head) || (o.melee && !info.melee)) return; } else if (t === 'build') { if (o.station !== info.station || info.level < o.level) return; } else if (t === 'talk') { if (o.trader !== info.trader) return; } else if (t === 'reach') { if (o.at !== info.at) return; } else if (t === 'loot' && o.kind && o.kind !== info.kind) return; else if (t === 'signal' && Q[id].obj.some((b, j) => b.t === 'have' && p[j] < b.n)) return; p[i]++; ch = true; }); if (ch) { this.emit('quest', { q: Q[id], p, kind: 'progress' }); this.tryFinish(id); } }
  }
  checkHave() { if (this.busy) return; this.busy = true; for (const [id, p] of Object.entries(this.s.quests.active)) { let ch = false; Q[id].obj.forEach((o, i) => { if (o.t !== 'have' || (id === 'q9' && p[i + 1] >= 1)) return; const v = Math.min(o.n, this.count(o.item)); if (v !== p[i]) { ch = v > p[i]; p[i] = v; } }); if (ch) { this.emit('quest', { q: Q[id], p, kind: 'progress' }); this.tryFinish(id); } } this.busy = false; }
  /** quests with `turn` finish at that trader, the rest finish on the spot */
  tryFinish(id, trader) { const q = Q[id], p = this.s.quests.active[id]; if (!p || !q.obj.every((o, i) => p[i] >= (o.n || 1))) return false; if (q.turn && q.turn !== trader) { this.emit('quest', { q, kind: 'ready' }); return false; } for (const o of q.obj) if (o.take) Inv.take(this.s.inv, o.item, o.n); delete this.s.quests.active[id]; this.s.quests.done.push(id); const r = q.reward; this.coins(r.coins, 'quest'); for (const [k, n, rar] of r.items || []) { const st = make(k, n, { r: rar }); if (Inv.canAdd(this.s.inv, st)) this.give(st); else if (Inv.add(this.s.stash, st)) this.s.stash.push(st); } this.emit('quest', { q, kind: 'done' }); this.addXp(r.xp); for (const n of q.next) this.start(n); this.changed(); return true; }
  talk(trader) { this.progress('talk', { trader }); let any = false; for (const id of Object.keys(this.s.quests.active)) if (Q[id].turn === trader && this.tryFinish(id, trader)) any = true; return any; }
}
