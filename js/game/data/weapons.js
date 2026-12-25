// Weapon and attachment definitions. All numbers are base values; stats() folds in rarity, upgrades and attachments.
export const AMMO = { a_9mm: '9mm', a_12g: '12 gauge', a_556: '5.56', a_762: '7.62', a_308: '.308' };
/**
 * dmg per pellet, head multiplier, rpm, mag/magx, spread (degrees: hip, ads, moving extra, bloom per shot, recover/s),
 * recoil (degrees: v climb, h random, kick metres back, rec recovery/s), reload seconds [magazine in place, empty], noise radius m
 */
export const WEAPONS = {
  w_pistol: { name: 'P9 Service Pistol', cls: 'Pistol', slot: 'side', model: 'pistol', ammo: 'a_9mm', dmg: 27, head: 2.6, rpm: 380, mag: 15, magx: 24, auto: false, hip: 2.1, ads: .35, move: 1.4, bloom: .75, settle: 7, v: 1.35, h: .5, kick: .035, rec: 9, reload: [1.55, 2.0], range: [16, 55, .5], noise: 46, adsT: .16, zoom: 1.2, snd: 'pistol', price: 120, rarity: 0, level: 1, pen: 0, weight: .9, fits: { optic: ['reddot'], muzzle: ['supp9', 'brake'], mag: ['magx'], under: ['light'] }, desc: 'Reliable sidearm. Cheap to feed and quick to draw.' },
  w_smg: { name: 'AR-9 Submachine Gun', cls: 'SMG', slot: 'primary', model: 'smg', ammo: 'a_9mm', dmg: 24, head: 2.1, rpm: 780, mag: 32, magx: 50, auto: true, hip: 2.6, ads: .55, move: 1.0, bloom: .32, settle: 6, v: .72, h: .5, kick: .022, rec: 8, reload: [1.9, 2.5], range: [18, 60, .5], noise: 48, adsT: .2, zoom: 1.25, snd: 'smg', price: 420, rarity: 1, level: 2, pen: 0, weight: 2.6, fits: { optic: ['reddot', 'holo', 'scope4'], muzzle: ['supp9', 'brake'], mag: ['magx'], under: ['grip_vert', 'grip_angle', 'light'], barrel: ['barrel_short', 'barrel_long'] }, desc: 'High rate of fire and light recoil. Shreds runners up close.' },
  w_shotgun: { name: 'M590 Pump Shotgun', cls: 'Shotgun', slot: 'primary', model: 'shotgun', ammo: 'a_12g', dmg: 17, pellets: 9, head: 1.6, rpm: 72, mag: 6, magx: 9, auto: false, pump: true, hip: 3.6, ads: 2.7, move: .8, bloom: 1.2, settle: 5, v: 5.2, h: 1.2, kick: .10, rec: 7, reload: [.52, .52], shellwise: true, range: [9, 32, .25], noise: 82, adsT: .24, zoom: 1.15, snd: 'shotgun', price: 480, rarity: 1, level: 3, pen: 0, weight: 3.4, fits: { optic: ['reddot', 'holo'], muzzle: ['brake'], mag: ['magx'], under: ['light'] }, desc: 'Devastating within ten metres. Loads shell by shell.' },
  w_akm: { name: 'AKM Rifle', cls: 'Assault rifle', slot: 'primary', model: 'akm', ammo: 'a_762', dmg: 44, head: 2.3, rpm: 600, mag: 30, magx: 45, auto: true, hip: 3.2, ads: .42, move: 1.6, bloom: .5, settle: 5, v: 1.55, h: .85, kick: .042, rec: 7, reload: [2.3, 3.0], range: [32, 120, .6], noise: 88, adsT: .27, zoom: 1.3, snd: 'akm', price: 900, rarity: 2, level: 5, pen: 1, weight: 3.8, fits: { optic: ['reddot', 'holo', 'scope4'], muzzle: ['supp', 'brake'], mag: ['magx'], under: ['grip_vert', 'grip_angle', 'light'] }, desc: 'Hits hard and kicks harder. Rounds punch through a second target.' },
  w_m4: { name: 'M4A1 Carbine', cls: 'Assault rifle', slot: 'primary', model: 'm4', ammo: 'a_556', dmg: 36, head: 2.4, rpm: 760, mag: 30, magx: 60, auto: true, hip: 2.7, ads: .3, move: 1.3, bloom: .36, settle: 6, v: 1.0, h: .5, kick: .028, rec: 8, reload: [2.0, 2.7], range: [38, 140, .62], noise: 80, adsT: .23, zoom: 1.3, snd: 'm4', price: 1250, rarity: 2, level: 7, pen: 1, weight: 3.1, fits: { optic: ['reddot', 'holo', 'scope4', 'scope8'], muzzle: ['supp', 'brake'], mag: ['magx'], under: ['grip_vert', 'grip_angle', 'light'], barrel: ['barrel_short', 'barrel_long', 'barrel_heavy'] }, desc: 'Accurate, controllable and fully modular.' },
  w_sniper: { name: 'M24 Marksman Rifle', cls: 'Sniper rifle', slot: 'primary', model: 'sniper', ammo: 'a_308', dmg: 165, head: 3.2, rpm: 46, mag: 5, magx: 10, auto: false, bolt: true, hip: 5.5, ads: .04, move: 3, bloom: 1, settle: 4, v: 4.6, h: .8, kick: .085, rec: 6, reload: [2.6, 3.3], range: [120, 400, .8], noise: 115, adsT: .33, zoom: 5, scoped: true, snd: 'sniper', price: 1600, rarity: 3, level: 8, pen: 3, weight: 5.4, fits: { optic: ['scope4', 'scope8'], muzzle: ['supp', 'brake'], mag: ['magx'] }, desc: 'One shot, one kill. Everybody within a hundred metres hears it.' },
  w_machete: { name: 'Machete', cls: 'Melee', slot: 'melee', model: 'machete', melee: true, dmg: 46, head: 1.9, rpm: 100, reach: 2.05, arc: .75, stam: 9, cleave: 2, noise: 6, snd: 'slice', price: 90, rarity: 1, level: 1, weight: .8, fits: {}, desc: 'Fast, silent and it cuts through two bodies.' },
  w_crowbar: { name: 'Crowbar', cls: 'Melee', slot: 'melee', model: 'crowbar', melee: true, dmg: 34, head: 2.2, rpm: 92, reach: 1.9, arc: .6, stam: 9, cleave: 1, stagger: .5, noise: 7, snd: 'punch', price: 40, rarity: 0, level: 1, weight: 1.6, fits: {}, desc: 'Never jams. Opens locked containers faster.' },
  w_hatchet: { name: 'Fire Hatchet', cls: 'Melee', slot: 'melee', model: 'hatchet', melee: true, dmg: 62, head: 2.1, rpm: 74, reach: 1.9, arc: .55, stam: 13, cleave: 1, stagger: .4, noise: 7, snd: 'slice', price: 160, rarity: 2, level: 3, weight: 1.4, fits: {}, desc: 'Heavy chops that take limbs off.' },
  w_bat: { name: 'Nail Bat', cls: 'Melee', slot: 'melee', model: 'bat', melee: true, dmg: 50, head: 2.0, rpm: 80, reach: 2.15, arc: .9, stam: 12, cleave: 3, stagger: .75, noise: 8, snd: 'punch', price: 130, rarity: 1, level: 2, weight: 1.3, fits: {}, desc: 'Wide swings that knock whole groups back.' },
};
/** mod: multipliers (x) and additions (+). `part` is the model part shown on the weapon. */
export const ATTACH = {
  reddot: { name: 'Red Dot Sight', slot: 'optic', part: 'reddot', rarity: 1, price: 160, mod: { ads: .8, adsT: .95, zoom: 1.35 }, desc: 'Clean sight picture, faster aiming.' },
  holo: { name: 'Holographic Sight', slot: 'optic', part: 'holo', rarity: 2, price: 260, mod: { ads: .7, bloom: .9, zoom: 1.5 }, desc: 'Wide window with ring-and-dot reticle.' },
  scope4: { name: '4x Combat Scope', slot: 'optic', part: 'scope4', rarity: 2, price: 420, mod: { ads: .45, adsT: 1.2, zoom: 4, scoped: true }, desc: 'Medium-range magnified optic.' },
  scope8: { name: '8x Sniper Scope', slot: 'optic', part: 'scope8', rarity: 3, price: 760, mod: { ads: .3, adsT: 1.35, zoom: 8, scoped: true }, desc: 'Long-range precision optic.' },
  supp: { name: 'Rifle Suppressor', slot: 'muzzle', part: 'suppressor', rarity: 3, price: 620, mod: { noise: .3, dmg: .95, v: .92, silent: true }, desc: 'Cuts the noise radius by 70%. Hides the muzzle flash.' },
  supp9: { name: '9mm Suppressor', slot: 'muzzle', part: 'suppressor9', rarity: 2, price: 380, mod: { noise: .22, dmg: .96, v: .9, silent: true }, desc: 'Turns a 9mm into a whisper.' },
  brake: { name: 'Muzzle Brake', slot: 'muzzle', part: 'brake', rarity: 1, price: 180, mod: { v: .72, h: .85, noise: 1.12 }, desc: 'Tames vertical recoil, slightly louder.' },
  magx: { name: 'Extended Magazine', slot: 'mag', part: 'magx', rarity: 2, price: 340, mod: { magx: true, reload: 1.12 }, desc: 'More rounds per magazine, slower reload.' },
  grip_vert: { name: 'Vertical Grip', slot: 'under', part: 'grip_vert', rarity: 1, price: 150, mod: { v: .78, kick: .85 }, desc: 'Better vertical recoil control.' },
  grip_angle: { name: 'Angled Grip', slot: 'under', part: 'grip_angle', rarity: 2, price: 220, mod: { h: .62, adsT: .82 }, desc: 'Less sideways drift and faster aiming.' },
  light: { name: 'Weapon Light', slot: 'under', part: 'light', rarity: 1, price: 170, mod: { light: true }, desc: 'Mounted 600-lumen light. Brighter than the hand torch.' },
  barrel_long: { name: 'Long Barrel', slot: 'barrel', part: 'barrel_long', rarity: 2, price: 360, mod: { dmg: 1.12, range: 1.35, hip: 1.25, adsT: 1.12 }, desc: 'More velocity: damage and range up, handling down.' },
  barrel_heavy: { name: 'Heavy Barrel', slot: 'barrel', part: 'barrel_heavy', rarity: 3, price: 540, mod: { dmg: 1.18, v: .85, bloom: .8, adsT: 1.2, rpm: .92 }, desc: 'Stable sustained fire with extra punch.' },
  barrel_short: { name: 'Short Barrel', slot: 'barrel', part: 'barrel_short', rarity: 1, price: 210, mod: { hip: .68, adsT: .8, range: .75, rpm: 1.08 }, desc: 'Compact and quick. Loses range.' },
};
export const SLOTS = { optic: 'Optic', muzzle: 'Muzzle', barrel: 'Barrel', under: 'Underbarrel', mag: 'Magazine' };
export const MAX_LEVEL = 5;
export const upgradeCost = (lvl) => ({ coins: 80 + lvl * 90, items: { m_parts: 2 + lvl, m_scrap: 4 + lvl * 2, ...(lvl >= 2 ? { m_elec: lvl - 1 } : {}) } });

/** effective numbers for a weapon stack {id, r, lvl, att} */
export function stats(w, perks = {}) {
  const b = WEAPONS[w.id], s = { ...b, range: b.range ? [...b.range] : null, reload: b.reload ? [...b.reload] : null, magSize: b.mag || 0 }, r = Math.max(0, (w.r ?? b.rarity) - b.rarity), l = w.lvl || 0;
  s.dmg *= (1 + r * .11) * (1 + l * .07); if (!b.melee) { const k = 1 - r * .05 - l * .025; s.v *= k; s.h *= k; s.reload = s.reload.map((t) => t * (1 - r * .035)); }
  for (const id of Object.values(w.att || {})) { const m = ATTACH[id]?.mod; if (!m) continue; for (const [k, v] of Object.entries(m)) { if (k === 'magx') s.magSize = b.magx; else if (k === 'zoom') s.zoom = v; else if (k === 'reload') s.reload = s.reload.map((t) => t * v); else if (k === 'range') s.range = [s.range[0] * v, s.range[1] * v, s.range[2]]; else if (typeof v === 'boolean') s[k] = v; else s[k] *= v; } }
  if (b.scoped && !w.att?.optic) s.zoom = b.zoom;
  if (!b.melee) { s.v *= 1 - (perks.marksman || 0) * .1; s.h *= 1 - (perks.marksman || 0) * .1; s.bloom *= 1 - (perks.marksman || 0) * .08; s.reload = s.reload.map((t) => t * (1 - (perks.hands || 0) * .1)); } else s.dmg *= 1 + (perks.brawler || 0) * .15;
  return s;
}
/** damage after distance falloff */
export const falloff = (s, d) => { const [a, b, m] = s.range; return s.dmg * (d <= a ? 1 : d >= b ? m : 1 + (m - 1) * (d - a) / (b - a)); };
