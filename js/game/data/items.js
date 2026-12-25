// Every carryable item. `model` is [pack, name, extra scale]: 'p' = prop pack, 'x' = weapon attachment part, 'w' = weapon.
import { WEAPONS, ATTACH, AMMO } from './weapons.js';
export const RARITY = [
  { name: 'Common', color: '#a9afa6', glow: [.6, .62, .58] }, { name: 'Uncommon', color: '#7fae5b', glow: [.35, .75, .25] }, { name: 'Rare', color: '#5a93cf', glow: [.22, .5, 1] }, { name: 'Epic', color: '#a573d1', glow: [.62, .3, 1] }, { name: 'Legendary', color: '#e0a13c', glow: [1, .6, .12] },
];
const I = {
  h_bandage: { name: 'Bandage', cat: 'med', stack: 10, rarity: 0, price: 14, model: ['p', 'i_bandage'], use: { hp: 25, bleed: true, time: 1.9, snd: 'bandage' }, desc: 'Stops bleeding and restores 25 health.' },
  h_medkit: { name: 'Medical Kit', cat: 'med', stack: 3, rarity: 2, price: 70, model: ['p', 'medbox'], use: { hp: 80, bleed: true, tox: true, time: 3.6, snd: 'bandage' }, desc: 'Full treatment: 80 health, cures bleeding and infection.' },
  h_pills: { name: 'Antibiotics', cat: 'med', stack: 6, rarity: 1, price: 30, model: ['p', 'i_pills'], use: { hp: 8, tox: true, time: 1.2, snd: 'eat' }, desc: 'Clears toxins and infection.' },
  h_stim: { name: 'Adrenaline Syringe', cat: 'med', stack: 4, rarity: 2, price: 60, model: ['x', 'syringe'], use: { hp: 20, stamina: 100, boost: 22, time: 1.0, snd: 'bandage' }, desc: 'Instant stamina and 22 seconds of increased speed.' },
  f_beans: { name: 'Canned Beans', cat: 'food', stack: 6, rarity: 0, price: 12, model: ['p', 'i_beans'], use: { hunger: 34, time: 2.2, snd: 'eat' }, desc: 'Restores 34 hunger.' },
  f_mre: { name: 'Military Ration', cat: 'food', stack: 4, rarity: 1, price: 28, model: ['p', 'i_mre'], use: { hunger: 65, thirst: -6, time: 2.8, snd: 'eat' }, desc: 'Restores 65 hunger. Very dry.' },
  f_veg: { name: 'Garden Vegetables', cat: 'food', stack: 8, rarity: 0, price: 9, model: ['p', 'i_beans'], use: { hunger: 22, thirst: 8, hp: 4, time: 1.8, snd: 'eat' }, desc: 'Fresh from the planter. 22 hunger, 8 thirst.' },
  d_water: { name: 'Clean Water', cat: 'drink', stack: 6, rarity: 0, price: 12, model: ['p', 'i_water'], use: { thirst: 42, time: 1.7, snd: 'drink' }, desc: 'Restores 42 thirst.' },
  d_soda: { name: 'Soda Can', cat: 'drink', stack: 6, rarity: 0, price: 10, model: ['p', 'i_soda'], use: { thirst: 22, hunger: 5, stamina: 35, time: 1.4, snd: 'drink' }, desc: '22 thirst and a sugar rush.' },
  m_scrap: { name: 'Scrap Metal', cat: 'mat', stack: 50, rarity: 0, price: 4, model: ['p', 'i_scrap'], desc: 'Basis of nearly every upgrade.' },
  m_cloth: { name: 'Cloth', cat: 'mat', stack: 50, rarity: 0, price: 5, model: ['p', 'i_cloth'], desc: 'Used for bandages and padding.' },
  m_wood: { name: 'Planks', cat: 'mat', stack: 50, rarity: 0, price: 3, model: ['p', 'i_wood'], desc: 'Building material for the safehouse.' },
  m_tape: { name: 'Duct Tape', cat: 'mat', stack: 20, rarity: 0, price: 7, model: ['p', 'tape'], desc: 'Holds the apocalypse together.' },
  m_elec: { name: 'Electronic Parts', cat: 'mat', stack: 20, rarity: 1, price: 16, model: ['p', 'circuit'], desc: 'Circuit boards for optics and power.' },
  m_batt: { name: 'Battery', cat: 'mat', stack: 12, rarity: 1, price: 14, model: ['p', 'i_battery'], use: { battery: 100, time: .8, snd: 'magin' }, desc: 'Recharges the flashlight. Also a crafting part.' },
  m_parts: { name: 'Weapon Parts', cat: 'mat', stack: 20, rarity: 1, price: 22, model: ['p', 'i_parts'], desc: 'Springs, pins and receivers for weapon upgrades.' },
  m_chem: { name: 'Chemicals', cat: 'mat', stack: 20, rarity: 1, price: 14, model: ['p', 'i_chem'], desc: 'For medicine and gunpowder.' },
  m_fuel: { name: 'Fuel Can', cat: 'mat', stack: 5, rarity: 1, price: 30, model: ['p', 'i_fuel'], desc: 'Runs the safehouse generator.' },
  m_dogtag: { name: 'Dog Tag', cat: 'misc', stack: 50, rarity: 1, price: 25, model: ['p', 'i_dogtag'], desc: 'Fort Raven issue. Traders pay for these.' },
  m_intel: { name: 'Raven Intel', cat: 'quest', stack: 10, rarity: 3, price: 120, model: ['p', 'i_intel'], desc: 'Classified folder. Somebody will want this.' },
  m_radio: { name: 'Radio Module', cat: 'quest', stack: 5, rarity: 3, price: 150, model: ['p', 'radio', .5], desc: 'Long-range transmitter module.' },
  t_bomb: { name: 'Pipe Bomb', cat: 'throw', stack: 5, rarity: 1, price: 55, model: ['p', 'tank_h', .06], desc: 'Beeps to lure the dead, then blows them apart.' },
  v_light: { name: 'Riot Vest', cat: 'armor', stack: 1, rarity: 1, price: 260, armor: .2, model: ['p', 'i_cloth', 1.6], desc: 'Reduces damage taken by 20%.' },
  v_heavy: { name: 'Plate Carrier', cat: 'armor', stack: 1, rarity: 3, price: 780, armor: .38, model: ['p', 'i_scrap', 1.6], desc: 'Reduces damage taken by 38%.' },
  a_9mm: { name: '9mm Rounds', cat: 'ammo', stack: 120, rarity: 0, price: 1, model: ['p', 'i_ammosmall'], desc: 'Pistol and SMG ammunition.' },
  a_12g: { name: '12 Gauge Shells', cat: 'ammo', stack: 40, rarity: 0, price: 3, model: ['p', 'i_shells'], desc: 'Buckshot.' },
  a_556: { name: '5.56 Rounds', cat: 'ammo', stack: 120, rarity: 1, price: 2, model: ['p', 'i_ammo'], desc: 'For the M4A1.' },
  a_762: { name: '7.62 Rounds', cat: 'ammo', stack: 120, rarity: 1, price: 2, model: ['p', 'i_ammo'], desc: 'For the AKM.' },
  a_308: { name: '.308 Match Rounds', cat: 'ammo', stack: 30, rarity: 2, price: 7, model: ['p', 'i_ammo'], desc: 'For the M24.' },
};
for (const [k, a] of Object.entries(ATTACH)) I['x_' + k] = { name: a.name, cat: 'attach', stack: 1, rarity: a.rarity, price: a.price, model: k === 'magx' ? ['m', 'm4/magx'] : ['x', a.part], desc: a.desc, att: k };
for (const [k, w] of Object.entries(WEAPONS)) I[k] = { name: w.name, cat: 'weapon', stack: 1, rarity: w.rarity, price: w.price, model: ['w', w.model], desc: w.desc, weapon: k };
export const ITEMS = I; void AMMO;
export const CATS = { weapon: 'Weapons', attach: 'Attachments', ammo: 'Ammunition', med: 'Medical', food: 'Food', drink: 'Drinks', mat: 'Materials', throw: 'Explosives', armor: 'Armor', misc: 'Valuables', quest: 'Quest items' };
let uid = 1; export const newUid = () => Date.now().toString(36) + (uid++).toString(36);
/** creates an item stack; weapons get their own identity, rarity and a loaded magazine */
export function make(id, n = 1, o = {}) { const d = I[id]; if (!d) throw new Error('Unknown item ' + id); if (d.cat === 'weapon') { const w = WEAPONS[id]; return { id, n: 1, u: newUid(), r: o.r ?? w.rarity, lvl: o.lvl || 0, att: { ...(o.att || {}) }, ...(w.melee ? {} : { am: o.am ?? w.mag }) }; } return { id, n }; }
export const rarityOf = (s) => s.r ?? I[s.id].rarity;
export const nameOf = (s) => I[s.id].name + (s.lvl ? ` +${s.lvl}` : '');
export function valueOf(s) { const d = I[s.id]; let v = d.price; if (d.weapon) { v *= 1 + Math.max(0, rarityOf(s) - d.rarity) * .55 + (s.lvl || 0) * .14; for (const a of Object.values(s.att || {})) v += ATTACH[a].price * .7; } return v; }
