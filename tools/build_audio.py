"""CC0 recordings -> trimmed, normalised mp3s in audio.bin.  usage: build_audio.py RAWDIR OUT
spec: name | regex of the source path (one entry per variation) | options"""
import sys, os, re, subprocess, io, numpy as np, wave, concurrent.futures as cf
sys.path.insert(0, os.path.dirname(__file__)); from pak import write_pak
RAW, OUT = sys.argv[1:3]; SR = 44100
L = 'lavender-cc0-sounds/'; C1, C2 = L + '80-CC0-creature-SFX/', L + '80-CC0-creature-sfx-2/'; WM = L + '100-CC0-wood-metal-SFX/'; F1, F2 = L + '100-CC0-SFX/', L + '100-cc0-sfx-2/sfx100v2_'; B = L + '75-cc0-breaking-falling-hit-sfx/bfh1_'; FA = 'Prepared SFX Library/'
S = {  # name: ([sources], options) ; len = max seconds, p = pitch factor, g = gain, q = kbit, lp = lowpass, loop
 'pistol': ([FA + '1911/A_34P', FA + '1911/A_42P'], dict(drive=4, len=1.5, q=96)), 'smg': ([FA + 'PPSh/P_16P', FA + 'PPSh/P_22P'], dict(drive=3.5, len=1.0, q=96)), 'm4': ([FA + 'AR-15/D_24P', FA + 'AR-15/D_32P'], dict(drive=5, len=1.6, q=96)),
 'akm': ([FA + 'AK-47/C_27P', FA + 'AK-47/C_31P'], dict(drive=4.5, len=1.6, q=96)), 'shotgun': ([FA + 'Mossberg/N_26P', FA + 'Nova/O_17P'], dict(drive=5, len=1.9, q=96)), 'sniper': ([FA + 'Tikka/W_24P', FA + 'Mosin Nagant/'], dict(drive=5, len=2.4, q=96)),
 'boom': (['weapons/rocket_strong_explosion', 'cannon_02'], dict(drive=4, len=2.6, q=80)), 'dry': ([L + 'warfork-cc0/sounds/weapons/weapon_noammo', F1 + 'switch_01'], dict(len=.3, g=.7)),
 'magout': (['gun_reload.1.ogg'], dict(len=.55)), 'magin': (['gun_reload.2.ogg'], dict(len=.6)), 'rack': (['toy-double-barrel-shotgun-cocked', 'gun_reload_lock_or_click'], dict(len=.7)), 'pump': (['toy-double-barrel-shotgun-reloading'], dict(len=.8)), 'shell': (['equipmentclick.wav', 'equipmentclicks.wav', 'equipment_clicks3'], dict(len=.45)),
 'bolt': (['toy-double-barrel-shotgun-uncocked', 'toy-double-barrel-shotgun-equip'], dict(len=.6)), 'casing': ([F1 + 'metal_0[5]', F1 + 'metal_07', WM + 'keys_03'], dict(len=.45, g=.5, p=1.35)), 'equip': (['cloth-pouch-shake-01', 'cloth-pouch-shake-02'], dict(len=.6, g=.8)),
 'swing': (['air_move', 'whoosh2.wav', 'sound_effects/whoosh.wav'], dict(len=.5)), 'flesh': (['squish_01_0', 'squish_02', 'squish_03', 'squishsplat_impact'], dict(len=.5)), 'slice': (['knife_slice2', 'knife_slice_48'], dict(len=.5)), 'punch': (['impact_punch_heavy_000', 'impact_punch_heavy_002', 'impact_punch_heavy_004'], dict(len=.5)), 'headpop': (['squishpop', 'bones-2.ogg'], dict(len=.6)),
 'imp_metal': ([B + 'metal_hit_01', B + 'metal_hit_03', B + 'metal_hit_05'], dict(len=.5, g=.8)), 'imp_stone': ([B + 'rock_hit_01', F2 + 'stones_01', F2 + 'stones_03'], dict(len=.4, g=.8)), 'imp_wood': ([B + 'wood_hit_01', B + 'wood_hit_02', B + 'wood_hit_03'], dict(len=.4, g=.8)), 'ricochet': (['weapons/ric1', 'weapons/ric2'], dict(len=.8, g=.5)),
 'step_dirt': ([f'Fantozzi-Sand{s}{k}.ogg' for s in 'LR' for k in (1, 2, 3)], dict(len=.45)), 'step_stone': ([f'Fantozzi-Stone{s}{k}.ogg' for s in 'LR' for k in (1, 2, 3)], dict(len=.45)), 'step_wood': ([F2 + f'footstep_wood_0{k}' for k in (1, 2, 3, 4)], dict(len=.45)), 'step_wet': ([F2 + f'footstep_wet_0{k}' for k in (1, 2, 3)], dict(len=.45)), 'step_metal': (['step_metal.ogg', r'step_metal \(2\)', r'step_metal \(3\)'], dict(len=.4)),
 'z_idle': (['01_zombey', '02_zombey', '03_zombey', C1 + 'monster_01', C1 + 'monster_04', C2 + 'monster_12', C2 + 'breath_02'], dict(len=3.2)), 'z_alert': (['04_zombey_0', '06_zombey', C1 + 'roar_01', C2 + 'monster_15', C2 + 'roar_04'], dict(len=2.4)), 'z_attack': ([C2 + f'attack_0{k}' for k in (1, 2, 3, 4)], dict(len=1.4)), 'z_pain': (['zombie_pain.ogg', C1 + 'hurt_02', C1 + 'hurt_04', C2 + 'grunt_07'], dict(len=1.1)), 'z_die': ([C2 + f'die_0{k}' for k in (1, 2, 3, 4)] + ['07_zombey'], dict(len=2.2)),
 'r_alert': ([C1 + 'scream_01', C2 + 'monster_18', C1 + 'roar_03'], dict(len=1.8, p=1.12)), 'b_roar': (['monster_roar', C2 + 'roar_05', C1 + 'roar_02'], dict(len=2.8, p=.8)), 'b_step': ([C2 + 'stomp_01'], dict(len=.7)), 's_scream': ([C1 + 'scream_02', C1 + 'howl'], dict(len=2.8, p=1.15)), 'bl_burst': ([C2 + 'slime_03', C1 + 'burble_01'], dict(len=1.4)), 'bl_idle': ([C1 + 'burble_02', C2 + 'slime_07'], dict(len=1.8, p=.8)),
 'hurt': ([C2 + 'human_01', C2 + 'human_03', C1 + 'hurt_01'], dict(len=.8)), 'heart': (['heartbeat_slow_0'], dict(len=8, loop=1, q=48)), 'pant': ([C1 + 'breath.ogg'], dict(len=3, g=.6)), 'eat': (['crunch.1.ogg', 'crunch.4.ogg'], dict(len=1.0)), 'drink': (['swallow-01', 'swallow-03'], dict(len=1.2)), 'bandage': (['residue-sfx/zipper.ogg', F1 + 'paper_02'], dict(len=1.0)),
 'coin': ([L + '80-CC0-RPG-SFX/item_coins_01', L + '80-CC0-RPG-SFX/item_coins_03'], dict(len=.7, g=.7)), 'pickup': (['cloth-pouch-shake-02', L + '80-CC0-RPG-SFX/item_misc_03'], dict(len=.5)), 'ui': (['light_switch_turn_on'], dict(len=.2, g=.6)), 'ui2': (['light_switch_turn_off'], dict(len=.2, g=.6)), 'craft': ([WM + 'tools_03', WM + 'hammer_02', WM + 'tools_08'], dict(len=1.4)), 'quest': ([L + 'kenney_musicjingles/Audio/Steel jingles/jingles_STEEL10'], dict(len=2.4, p=.75, g=.7)), 'deny': ([F1 + 'switch_02'], dict(len=.3, p=.7)),
 'c_open': ([WM + 'metal_open_01'], dict(len=1.2)), 'search': (['tools_05.ogg', F2 + 'items_01', F2 + 'items_02'], dict(len=1.2, g=.7)), 'door_open': ([F1 + 'door_open.ogg', F2 + 'door_01'], dict(len=1.2)), 'door_close': ([F1 + 'door_close_01', F1 + 'door_close_03'], dict(len=1.0)), 'creak': (['creaky_door_hinge'], dict(len=2.0, g=.6)), 'glass': ([B + 'glass_breaking_01', B + 'glass_breaking_04'], dict(len=1.2)),
 'crate_lock': (['keyhole-lockbox-unlock-01', 'keyhole-lockbox-unlock-04'], dict(len=.8)), 'crate_open': ([WM + 'metal_slam_01'], dict(len=1.4)), 'crate_tick': ([F1 + 'spring_02'], dict(len=.2, g=.6)), 'gas': (['compressed_gas_leak'], dict(len=1.6, g=.7)), 'impact': (['Mid/Mid 3.wav', 'Mid/Mid 9.wav'], dict(len=3.5, g=.9)), 'sting': (['horror-sting-1.wav', 'horror-sting-3.wav'], dict(len=3.5)), 'riser': (['Bassy/Bassy 5'], dict(len=4)),
 'thunder': ([F2 + 'thunder_01', 'cannon_04'], dict(drive=2.5, len=6, q=80, lp=2600)), 'rain': (['amb_rain2'], dict(len=24, loop=1, q=96, st=1)), 'wind': (['windy_ambiance_0'], dict(len=28, loop=1, q=72)), 'windh': (['redeclipse-ambience/eerie_wind'], dict(len=26, loop=1, q=72)), 'cricket': (['crickets_1.mp3'], dict(len=16, loop=1, q=72)), 'crow': (['Crows.ogg'], dict(len=7, g=.7)), 'city': (['redeclipse-ambience/war_distant'], dict(len=26, loop=1, q=64)), 'fire': (['redeclipse-ambience/fire_loop'], dict(len=10, loop=1, q=64)), 'gen': ([F2 + 'loop_machine_02'], dict(len=8, loop=1, q=64)), 'buzz': (['electric-buzz'], dict(len=5, loop=1, q=56)), 'radio': (['static-burst-2.ogg', 'static-burst-4.ogg'], dict(len=1.0, g=.5)), 'alarm': (['redeclipse-ambience/alarm'], dict(len=8, g=.7)),
 'mus_menu': (['Stradex-Ambient/Ambient_1'], dict(len=120, loop=1, q=96, st=1, norm='rms')), 'mus_calm': (['redeclipse-ambience/loop_sad'], dict(len=75, loop=1, q=72, st=1, norm='rms')), 'mus_night': (['Stradex-Ambient/Ambient_2'], dict(len=70, loop=1, q=72, st=1, norm='rms')), 'mus_combat': (['horde-war-drums'], dict(len=60, loop=1, q=88, st=1, norm='rms')),
}
idx = []
for r, _, fs in os.walk(RAW): idx += [os.path.join(r, f) for f in fs if re.search(r'\.(wav|ogg|mp3|flac)$', f, re.I)]
def find(p):
    c = sorted([x for x in idx if (re.search(p, x) if '\\' in p or '[' in p else p in x)], key=len); return c[0] if c else None
def conv(job):
    key, src, o = job; ch = 2 if o.get('st') else 1
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout; a = np.frombuffer(raw, '<f4').reshape(-1, ch).copy()
    e = np.abs(a).max(1); pk = e.max() if len(e) else 0
    if pk == 0: return key, None, 'EMPTY ' + src
    on = np.nonzero(e > pk * .02)[0]; a = a[max(0, on[0] - 60):on[-1] + 400] if not o.get('loop') else a[on[0]:on[-1]]
    if o.get('p'): n = int(len(a) / o['p']); x = np.arange(n) * o['p']; a = np.stack([np.interp(x, np.arange(len(a)), a[:, c]) for c in range(ch)], 1)
    n = min(len(a), int(o['len'] * SR)); 
    if o.get('loop'):   # crossfade the tail into the head for a seamless loop
        f = min(int(1.5 * SR), n // 4); body = a[:n].copy(); 
        if len(a) >= n + 0: w = np.linspace(0, 1, f)[:, None]; body[:f] = body[:f] * np.sqrt(w) + body[n - f:n] * np.sqrt(1 - w); a = body[:n - f]
    else: cut = len(a) > n; a = a[:n].copy(); f = min(int((.35 if cut else .02) * SR), n // 2); a[-f:] *= np.linspace(1, 0, f)[:, None]
    if o.get('drive'): a = np.tanh(a / np.abs(a).max() * o['drive'])
    a = a / (np.sqrt((a ** 2).mean()) * 7 + 1e-9) if o.get('norm') else a / np.abs(a).max() * .92; a = np.clip(a * o.get('g', 1), -1, 1)
    af = ['-af', f"lowpass=f={o['lp']}"] if o.get('lp') else []
    m = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-', *af, '-c:a', 'libmp3lame', '-b:a', f"{o.get('q', 64)}k", '-f', 'mp3', '-'], input=a.astype('<f4').tobytes(), capture_output=True).stdout
    return key, m, f'{len(a) / SR:.2f}s {len(m) // 1024}K rms {np.sqrt((a ** 2).mean()):.3f} {src[-60:]}'
jobs, miss = [], []
for n, (ps, o) in S.items():
    for i, p in enumerate(ps):
        f = find(p); jobs.append((f'{n}.{i}', f, o)) if f else miss.append((n, p))
with cf.ThreadPoolExecutor(4) as ex: res = list(ex.map(conv, jobs))
files, var, loop = {}, {}, []
for k, m, info in res:
    if m is None: miss.append((k, info)); continue
    n = k.split('.')[0]; i = var.get(n, 0); files[f'{n}.{i}'] = m; var[n] = i + 1; print(f'{n}.{i}', info)
write_pak(f'{OUT}/audio.bin', files, sounds=var, loops=[n for n, v in S.items() if v[1].get('loop')]); print('MISSING', miss)
