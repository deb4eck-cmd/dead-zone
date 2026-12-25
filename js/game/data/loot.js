// Loot tables. Every entry: [item, weight, min, max, minimum tier]. Weapons and attachments roll a rarity by tier.
const AM = [['a_9mm', 10, 8, 24], ['a_12g', 6, 3, 8], ['a_556', 4, 10, 25, 1], ['a_762', 4, 10, 25, 1], ['a_308', 1.4, 2, 6, 2]];
const AT = ['x_reddot', 'x_brake', 'x_grip_vert', 'x_light', 'x_barrel_short', 'x_grip_angle', 'x_holo', 'x_magx', 'x_scope4', 'x_supp9', 'x_barrel_long', 'x_supp', 'x_scope8', 'x_barrel_heavy'].map((k, i) => [k, i < 5 ? 1 : i < 11 ? .55 : .22, 1, 1, i < 5 ? 0 : i < 11 ? 1 : 2]);
const GUN = [['w_pistol', 3, 1, 1], ['w_smg', 1.6, 1, 1, 1], ['w_shotgun', 1.5, 1, 1, 1], ['w_akm', .7, 1, 1, 2], ['w_m4', .5, 1, 1, 2], ['w_sniper', .25, 1, 1, 3]];
const MEL = [['w_crowbar', 1, 1, 1], ['w_machete', .7, 1, 1], ['w_bat', .7, 1, 1], ['w_hatchet', .4, 1, 1, 1]];
const scale = (l, k) => l.map(([a, w, ...r]) => [a, w * k, ...r]);
/** rolls: [min,max] number of stacks; empty: chance to be already looted; time: search seconds; coins: chance + range */
export const TABLES = {
  food: { rolls: [1, 3], empty: .22, time: 1.6, list: [['f_beans', 10, 1, 2], ['d_water', 9, 1, 2], ['d_soda', 7, 1, 2], ['f_mre', 2, 1, 1]] },
  kitchen: { rolls: [1, 2], empty: .25, time: 1.4, list: [['f_beans', 8, 1, 1], ['d_water', 5, 1, 1], ['m_scrap', 5, 1, 3], ['m_cloth', 4, 1, 2], ['m_chem', 3, 1, 1]] },
  home: { rolls: [1, 2], empty: .25, time: 1.5, coins: [.3, 2, 9], list: [['m_cloth', 9, 1, 3], ['h_bandage', 5, 1, 2], ['m_batt', 5, 1, 1], ['m_tape', 4, 1, 1], ['h_pills', 2.4, 1, 1], ['a_9mm', 5, 6, 14], ['m_elec', 3, 1, 1], ...scale(MEL, .5), ['w_pistol', .7, 1, 1]] },
  office: { rolls: [1, 2], empty: .3, time: 1.4, coins: [.35, 3, 12], list: [['m_batt', 6, 1, 1], ['m_elec', 7, 1, 2], ['m_tape', 6, 1, 2], ['d_soda', 4, 1, 1], ['h_pills', 3, 1, 1], ['m_scrap', 4, 1, 3], ...scale(AM, .25)] },
  tools: { rolls: [1, 3], empty: .15, time: 1.8, list: [['m_scrap', 10, 2, 6], ['m_tape', 7, 1, 2], ['m_wood', 6, 2, 5], ['m_parts', 4.5, 1, 2], ['m_elec', 4, 1, 2], ['m_batt', 4, 1, 1], ['m_fuel', 1.6, 1, 1], ...scale(MEL, .7)] },
  locker: { rolls: [1, 3], empty: .2, time: 1.7, coins: [.3, 4, 16], list: [...AM, ['h_bandage', 6, 1, 2], ['m_cloth', 5, 1, 3], ['m_batt', 3, 1, 1], ['v_light', .5, 1, 1, 1], ...scale(GUN, .3), ...scale(AT, .35)] },
  shop: { rolls: [1, 2], empty: .3, time: 1.4, list: [['d_soda', 6, 1, 2], ['m_batt', 6, 1, 2], ['m_tape', 6, 1, 2], ['m_cloth', 5, 1, 3], ['f_beans', 4, 1, 1], ['h_bandage', 4, 1, 1]] },
  cash: { rolls: [0, 1], empty: .2, time: 1.8, coins: [.95, 8, 36], list: [['m_batt', 3, 1, 1], ['a_9mm', 4, 6, 12], ['m_elec', 3, 1, 1]] },
  crate: { rolls: [1, 3], empty: .05, time: 2.2, list: [['m_scrap', 9, 3, 7], ['m_wood', 8, 2, 6], ['m_parts', 5, 1, 2], ['f_mre', 4, 1, 1], ...AM, ['m_fuel', 2, 1, 1], ['t_bomb', 2, 1, 1], ...scale(GUN, .3), ...scale(AT, .4)] },
  military: { rolls: [2, 4], empty: 0, time: 2.8, coins: [.35, 10, 40], list: [...scale(AM, 1.6), ['h_medkit', 3.5, 1, 1], ['h_bandage', 5, 1, 3], ['f_mre', 5, 1, 2], ['m_parts', 6, 1, 3], ['m_dogtag', 5, 1, 2], ['t_bomb', 3.5, 1, 2], ['h_stim', 2, 1, 1], ['v_light', .8, 1, 1], ['v_heavy', .3, 1, 1, 3], ...scale(GUN, 1.1), ...scale(AT, 1.3)] },
  military_rare: { rolls: [4, 5], empty: 0, time: 4, coins: [1, 60, 140], list: [['m_intel', 3, 1, 1], ['h_medkit', 5, 1, 2], ['h_stim', 4, 1, 2], ['v_heavy', 2, 1, 1], ...scale(GUN, 3), ...scale(AT, 4)] },
  medical: { rolls: [1, 3], empty: .1, time: 1.8, list: [['h_bandage', 10, 1, 3], ['h_pills', 7, 1, 2], ['m_chem', 6, 1, 2], ['h_medkit', 2.4, 1, 1], ['h_stim', 1.6, 1, 1], ['m_cloth', 4, 1, 3]] },
  trash: { rolls: [0, 2], empty: .35, time: 1.6, coins: [.12, 1, 5], list: [['m_scrap', 8, 1, 3], ['m_cloth', 7, 1, 2], ['m_wood', 4, 1, 2], ['m_chem', 2, 1, 1], ['d_soda', 2, 1, 1], ['m_batt', 1.5, 1, 1]] },
  car: { rolls: [1, 2], empty: .28, time: 2.4, coins: [.3, 2, 14], list: [['m_scrap', 8, 1, 4], ['m_batt', 6, 1, 1], ['m_fuel', 4, 1, 1], ['m_elec', 4, 1, 1], ['h_bandage', 4, 1, 1], ['d_water', 4, 1, 1], ['a_9mm', 4, 6, 14], ['w_crowbar', 1.2, 1, 1], ['m_tape', 4, 1, 1]] },
  wreck: { rolls: [1, 2], empty: .15, time: 2.2, list: [['m_scrap', 10, 2, 6], ['m_parts', 3, 1, 1], ['m_elec', 3, 1, 1]] },
  police: { rolls: [2, 3], empty: 0, time: 2.6, coins: [.4, 5, 20], list: [['a_9mm', 9, 12, 28], ['a_12g', 8, 4, 9], ['h_bandage', 5, 1, 2], ['w_pistol', 2.5, 1, 1], ['w_shotgun', 1.2, 1, 1], ['v_light', 1.4, 1, 1], ['x_light', 1.4, 1, 1], ['x_reddot', 1, 1, 1]] },
  truck: { rolls: [2, 3], empty: .1, time: 2.8, list: [['f_beans', 6, 1, 3], ['d_water', 6, 1, 3], ['m_wood', 6, 2, 6], ['m_scrap', 6, 2, 6], ['m_fuel', 4, 1, 1], ['m_parts', 4, 1, 2], ['h_medkit', 1, 1, 1], ...scale(AM, .5)] },
  cargo: { rolls: [2, 4], empty: .05, time: 2.6, list: [['m_scrap', 8, 3, 8], ['m_wood', 6, 3, 7], ['m_parts', 6, 1, 3], ['m_elec', 6, 1, 3], ['f_mre', 4, 1, 2], ['m_fuel', 3, 1, 1], ['m_chem', 4, 1, 2], ...scale(GUN, .4), ...scale(AT, .6)] },
  corpse: { rolls: [1, 2], empty: .2, time: 1.5, coins: [.6, 3, 18], list: [['h_bandage', 5, 1, 1], ['m_cloth', 5, 1, 2], ['a_9mm', 6, 5, 14], ['m_batt', 3, 1, 1], ['m_dogtag', 1, 1, 1, 2], ['h_pills', 2, 1, 1]] },
};
/** zombie drop table: chance to drop and what */
export const DROPS = { walker: [.2, 'trash'], runner: [.26, 'corpse'], brute: [1, 'crate'], screamer: [.8, 'medical'], bloater: [.8, 'medical'], soldier: [.55, 'locker'] };

export const CRATES = {
  basic: { name: 'Basic Crate', price: 60, model: 'basic', color: 0, odds: [62, 28, 9, 1, 0], rolls: 3, blurb: 'Everyday supplies with a small chance of something better.' },
  military: { name: 'Military Crate', price: 180, model: 'military', color: 1, odds: [30, 42, 22, 5.5, .5], rolls: 4, blurb: 'Ammunition, medical gear and issue weapons.' },
  tactical: { name: 'Tactical Crate', price: 420, model: 'tactical', color: 2, odds: [8, 38, 39, 13, 2], rolls: 4, blurb: 'Attachments guaranteed. Good odds on rare weapons.' },
  elite: { name: 'Elite Crate', price: 950, model: 'elite', color: 3, odds: [0, 18, 46, 30, 6], rolls: 5, blurb: 'Special forces stock. At least one epic drop.' },
  legendary: { name: 'Legendary Crate', price: 2200, model: 'legendary', color: 4, odds: [0, 0, 34, 44, 22], rolls: 5, blurb: 'One legendary weapon guaranteed.' },
};
/** what each rarity can contain in dealer crates: [item, weight, min, max]; weapon entries get exactly that rarity */
export const CRATE_POOL = [
  [['h_bandage', 8, 2, 4], ['f_beans', 7, 1, 3], ['d_water', 7, 1, 3], ['a_9mm', 9, 20, 45], ['a_12g', 6, 6, 14], ['m_scrap', 7, 5, 12], ['m_cloth', 5, 4, 8], ['m_wood', 5, 5, 10], ['w_crowbar', 1, 1, 1], ['w_pistol', 2, 1, 1]],
  [['a_556', 8, 20, 50], ['a_762', 8, 20, 50], ['h_pills', 5, 1, 3], ['f_mre', 5, 1, 3], ['m_parts', 7, 2, 4], ['m_elec', 6, 2, 4], ['t_bomb', 4, 1, 3], ['x_reddot', 3, 1, 1], ['x_brake', 3, 1, 1], ['x_grip_vert', 3, 1, 1], ['x_light', 3, 1, 1], ['x_barrel_short', 2.5, 1, 1], ['w_pistol', 2, 1, 1], ['w_smg', 3, 1, 1], ['w_shotgun', 3, 1, 1], ['w_machete', 1.5, 1, 1], ['w_bat', 1.5, 1, 1], ['v_light', 2, 1, 1]],
  [['h_medkit', 6, 1, 2], ['h_stim', 5, 1, 2], ['a_308', 6, 8, 18], ['x_holo', 4, 1, 1], ['x_scope4', 4, 1, 1], ['x_magx', 4, 1, 1], ['x_supp9', 3.5, 1, 1], ['x_grip_angle', 4, 1, 1], ['x_barrel_long', 3.5, 1, 1], ['w_smg', 3, 1, 1], ['w_shotgun', 3, 1, 1], ['w_akm', 4, 1, 1], ['w_m4', 3.4, 1, 1], ['w_hatchet', 2, 1, 1]],
  [['x_supp', 5, 1, 1], ['x_scope8', 4, 1, 1], ['x_barrel_heavy', 5, 1, 1], ['v_heavy', 4, 1, 1], ['w_sniper', 4, 1, 1], ['w_m4', 4, 1, 1], ['w_akm', 4, 1, 1], ['w_shotgun', 2.5, 1, 1], ['w_smg', 2.5, 1, 1], ['w_pistol', 1.5, 1, 1]],
  [['w_sniper', 3, 1, 1], ['w_m4', 4, 1, 1], ['w_akm', 4, 1, 1], ['w_shotgun', 3, 1, 1], ['w_smg', 3, 1, 1], ['w_pistol', 2, 1, 1], ['w_machete', 1.5, 1, 1], ['w_hatchet', 1.5, 1, 1]],
];
