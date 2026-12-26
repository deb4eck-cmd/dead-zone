// Deterministic world generation: terrain, roads, regions, buildings with interiors, props, loot containers, lights.
// Produces plain data + collision boxes; rendering lives in render/ and world/view.js.
import { Rng, fbm, noise2, clamp, lerp, smooth } from '../core/util.js';
import { Physics, F, SURF } from './physics.js';
import { GeoWriter, WHITE } from './geo.js';
import { Builder } from './buildings.js';

export const HALF = 400, CHUNK = 50, NCH = HALF * 2 / CHUNK, TG = 2, TN = HALF * 2 / TG + 1;
export const REGIONS = [   // order = priority when a point is tested
  { id: 'safehouse', name: 'Hollow Creek Farm', x: -252, z: 278, hx: 30, hz: 28, danger: 0, tier: 0 },
  { id: 'airfield', name: 'Hollow Creek Airstrip', x: -104, z: 287, hx: 90, hz: 26, danger: 0, tier: 1 },
  { id: 'medic', name: 'St. Mary Relief Camp', x: -98, z: 62, hx: 22, hz: 20, danger: 0, tier: 1, safe: true },
  { id: 'arms', name: 'Gunsmith Outpost', x: 108, z: 146, hx: 18, hz: 17, danger: 0, tier: 1, safe: true },
  { id: 'black', name: 'The Quarry Market', x: -318, z: -296, hx: 22, hz: 20, danger: 0, tier: 2, safe: true },
  { id: 'city', name: 'Ashford City', x: 60, z: -38, hx: 140, hz: 132, danger: 2, tier: 1 },
  { id: 'fort', name: 'Fort Raven', x: 262, z: -286, hx: 88, hz: 76, danger: 4, tier: 3 },
  { id: 'industrial', name: 'Kessler Industrial Zone', x: 246, z: 256, hx: 104, hz: 88, danger: 3, tier: 2 },
  { id: 'suburb', name: 'Millbrook', x: -222, z: 40, hx: 92, hz: 84, danger: 1, tier: 1 },
  { id: 'forest', name: 'Blackpine Forest', x: -250, z: -240, hx: 150, hz: 160, danger: 2, tier: 1 },
];
export function regionAt(x, z) { for (const r of REGIONS) if (Math.abs(x - r.x) < r.hx && Math.abs(z - r.z) < r.hz) return r; return WILD; }
export const WILD = { id: 'wild', name: 'The Outskirts', danger: 1, tier: 0 };

const FLATS = [   // x, z, half extents, height, blend distance
  [60, -38, 142, 134, 2.0, 38], [262, -286, 88, 76, 9.0, 45], [246, 256, 104, 88, .8, 40], [-222, 40, 92, 84, 4.2, 40], [-252, 278, 32, 30, 5.6, 30], [-98, 62, 22, 20, 3.0, 22], [108, 146, 18, 17, 1.4, 20], [-318, -296, 22, 20, 1.5, 16], [-104, 287, 90, 22, 5.0, 30],
];
export const ROADS = [   // width, surface, points
  { w: 9, s: 'asphalt', p: [[-396, 218], [-330, 214], [-250, 212], [-190, 190], [-140, 140], [-112, 70], [-104, 30], [-82, 25]] },
  { w: 9, s: 'asphalt', p: [[202, -35], [236, -50], [262, -90], [266, -150], [262, -208]] },
  { w: 9, s: 'asphalt', p: [[125, 97], [127, 125], [140, 165], [150, 210], [150, 235]] },
  { w: 8, s: 'asphalt', p: [[-10, -172], [-22, -205], [-70, -250], [-120, -268]] },
  { w: 5, s: 'mud', p: [[-120, -268], [-190, -262], [-250, -240], [-300, -262], [-314, -284]] },
  { w: 7, s: 'asphalt', p: [[-310, 40], [-222, 40], [-134, 40], [-108, 46]] },
  { w: 6, s: 'asphalt', p: [[-222, -40], [-222, 120]] },
  { w: 4.5, s: 'mud', p: [[-222, 120], [-226, 170], [-236, 208]] },
  { w: 5, s: 'mud', p: [[-250, 212], [-252, 234], [-252, 252]] },
  { w: 4, s: 'mud', p: [[-222, -40], [-226, -90], [-210, -150], [-200, -200], [-196, -258]] },
  { w: 4.5, s: 'mud', p: [[-252, 244], [-222, 243], [-198, 262], [-186, 280], [-178, 285]] },
];

export function generateWorld({ seed = 1987, meta, layers }) {
  const rng = new Rng(seed), W = { seed, props: [], trees: [], containers: [], lights: [], signs: [], spawns: [], buildings: [], chunks: [], interiors: [], anchors: {}, fences: [], covers: [], marks: [] };
  const L = Object.fromEntries(layers.map((l, i) => [l.name, i])), S = layers.map((l) => 1 / l.scale); W.L = L; W.S = S;
  for (let i = 0; i < NCH * NCH; i++) W.chunks.push({ shell: null, inner: null });
  const chunkAt = (x, z) => W.chunks[clamp(Math.floor((z + HALF) / CHUNK), 0, NCH - 1) * NCH + clamp(Math.floor((x + HALF) / CHUNK), 0, NCH - 1)];
  W.geo = (x, z, kind) => { const c = chunkAt(x, z); return c[kind] || (c[kind] = new GeoWriter()); };

  // ---------------------------------------------------------------- terrain
  const rawH = (x, z) => { const e = Math.max(Math.abs(x), Math.abs(z)); return 4 + (fbm(x * .006 + 3, z * .006 + 9, 4) - .5) * 26 + (fbm(x * .03, z * .03, 3) - .5) * 3 + Math.pow(smooth(342, 400, e + (noise2(x * .02, z * .02) - .5) * 24), 1.4) * 42; };
  const flat = (x, z, h) => { for (const [cx, cz, hx, hz, y, b] of FLATS) { const d = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz)); if (d < b) h = lerp(y + (h - y) * .0, h, smooth(0, b, d)); } return h; };
  const segs = []; for (const r of ROADS) { r.pts = resample(r.p, 4); let ys = r.pts.map(([x, z]) => flat(x, z, rawH(x, z))); for (let k = 0; k < 10; k++) ys = ys.map((y, i) => i && i < ys.length - 1 ? (ys[i - 1] + y * 2 + ys[i + 1]) / 4 : y); r.y = ys; for (let i = 0; i < r.pts.length - 1; i++) segs.push({ a: r.pts[i], b: r.pts[i + 1], ya: ys[i], yb: ys[i + 1], w: r.w, r }); }
  const SG = 20, sn = HALF * 2 / SG, sgrid = Array.from({ length: sn * sn }, () => []); for (const s of segs) { const x0 = Math.min(s.a[0], s.b[0]) - 14, x1 = Math.max(s.a[0], s.b[0]) + 14, z0 = Math.min(s.a[1], s.b[1]) - 14, z1 = Math.max(s.a[1], s.b[1]) + 14; for (let j = Math.max(0, Math.floor((z0 + HALF) / SG)); j <= Math.min(sn - 1, Math.floor((z1 + HALF) / SG)); j++) for (let i = Math.max(0, Math.floor((x0 + HALF) / SG)); i <= Math.min(sn - 1, Math.floor((x1 + HALF) / SG)); i++) sgrid[j * sn + i].push(s); }
  /** nearest road: {d: distance from the centre line, y, w, r} */
  const road = (x, z) => { let best = null; const g = sgrid[clamp(Math.floor((z + HALF) / SG), 0, sn - 1) * sn + clamp(Math.floor((x + HALF) / SG), 0, sn - 1)]; for (const s of g) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t); if (!best || d - s.w / 2 < best.d - best.w / 2) best = { d, y: lerp(s.ya, s.yb, t), w: s.w, r: s.r }; } return best; };
  W.road = road; const H = (W.H = new Float32Array(TN * TN));
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { const x = i * TG - HALF, z = j * TG - HALF; let h = flat(x, z, rawH(x, z)); const r = road(x, z); if (r) h = lerp(r.y, h, smooth(r.w / 2 + 1, r.w / 2 + 11, r.d)); H[j * TN + i] = h; }
  const SN = HALF * 2; const slab = (W.slab = new Uint8Array(SN * SN)), surf = (W.surf = new Uint8Array(SN * SN)).fill(SURF.dirt);
  const base = (x, z) => { let u = (x + HALF) / TG, v = (z + HALF) / TG; u = clamp(u, 0, TN - 1.001); v = clamp(v, 0, TN - 1.001); const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * TN + i, a = H[k], b = H[k + 1], c = H[k + TN], d = H[k + TN + 1]; return f + g <= 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g); };
  const ground = (W.ground = {
    base, height: (x, z) => { const i = Math.floor(x + HALF), j = Math.floor(z + HALF); return base(x, z) + (i >= 0 && j >= 0 && i < SN && j < SN ? slab[j * SN + i] * .01 : 0); },
    surface: (x, z) => { const i = Math.floor(x + HALF), j = Math.floor(z + HALF); return i >= 0 && j >= 0 && i < SN && j < SN ? surf[j * SN + i] : 0; },
    slope: (x, z) => Math.hypot(base(x + 1, z) - base(x - 1, z), base(x, z + 1) - base(x, z - 1)) / 2,
  });
  W.setSurf = (x0, z0, x1, z1, s, h) => { for (let j = Math.max(0, Math.round(z0 + HALF)); j < Math.min(SN, Math.round(z1 + HALF)); j++) for (let i = Math.max(0, Math.round(x0 + HALF)); i < Math.min(SN, Math.round(x1 + HALF)); i++) { surf[j * SN + i] = s; if (h !== undefined) slab[j * SN + i] = Math.round(h * 100); } };
  for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const x = i - HALF + .5, z = j - HALF + .5, r = road(x, z); if (r && r.r.s === 'asphalt' && r.d < r.w / 2) surf[j * SN + i] = SURF.stone; }
  const phys = (W.phys = new Physics(HALF, ground));

  // ---------------------------------------------------------------- props
  const occupied = []; const free = (x, z, r) => { for (const o of occupied) if (Math.abs(x - o[0]) < o[2] + r && Math.abs(z - o[1]) < o[3] + r) return false; return true; }; W.reserve = (x, z, hx, hz) => occupied.push([x, z, hx, hz]); W.free = free;
  const LOOT = { fridge: 'food', counter: 'kitchen', cabinet: 'home', drawers: 'home', desk: 'office', toolchest: 'tools', locker: 'locker', bookshelf: 'home', gondola: 'shop', shopcounter: 'shop', register: 'cash', crate_wood: 'crate', crate_mil: 'military', dumpster: 'trash', trashbags: 'trash', box: 'crate', bin: 'trash', stove: 'kitchen', sedan: 'car', police: 'police', wreck: 'wreck', truck: 'truck', van: 'car', wagon: 'car', bus: 'car', jeep: 'military', heli: 'military_rare', bodybag: 'corpse', container_open: 'cargo', shelf3: 'home', rack: 'tools', stash: null, cart: 'medical', medbox: 'medical', coveredcar: 'car' };
  /** o: {s: scale, tint, ind: indoor light 0..1, tier, loot: false to disable, col: false to disable collision, rx} */
  W.addProp = (t, x, y, z, yaw = 0, o = {}) => {
    const m = meta[t]; if (!m) throw new Error('Unknown prop ' + t); if (y === null) y = ground.height(x, z); const s = o.s || 1, p = { t, x, y, z, r: yaw, s, tint: o.tint || null, ind: o.ind ?? 1, id: W.props.length, rx: o.rx || 0, rz: o.rz || 0 }; W.props.push(p);
    if (o.col !== false) for (const c of m.col) { const cs = Math.cos(yaw), sn_ = Math.sin(yaw), lx = c[0] * s, lz = c[2] * s, h = c[4] * s; if (h * 2 < .16 && !(o.ind < 1)) continue; const low = y + c[1] * s + h < y + 1.35; phys.add(x + lx * cs + lz * sn_, z - lx * sn_ + lz * cs, c[3] * s, c[5] * s, y + c[1] * s - h, y + c[1] * s + h, yaw, F.SOLID | (low ? F.LOW : 0), /sofa|bed|table|crate_wood|pallet|bench|cabinet|desk|shelf|book|counter|picnic|plank|trunk|stump/.test(t) ? SURF.wood : /rock|boulder|barrier|wall|tomb|pipe$|sand/.test(t) ? SURF.stone : SURF.metal, { prop: p.id }); }
    if (LOOT[t] && o.loot !== false) W.containers.push({ id: W.containers.length, t, kind: o.kind || LOOT[t], x, z, y, r: yaw, h: (m.max[1] - m.min[1]) * s, rad: Math.max(m.max[0] - m.min[0], m.max[2] - m.min[2]) * s / 2, tier: o.tier ?? regionAt(x, z).tier, prop: p.id });
    return p;
  };
  const P = W.addProp, scatterTint = (r) => r.pick([[255, 255, 255], [225, 190, 170], [180, 205, 215], [200, 210, 175], [235, 225, 190]]);
  const CT = [[165, 60, 45], [55, 95, 130], [70, 110, 75], [190, 135, 45], [150, 150, 145], [110, 70, 50]];
  const B = new Builder(W, rng, L, S);

  // ---------------------------------------------------------------- Ashford City
  const XS = [-76, -10, 58, 126, 196], ZS = [-166, -100, -35, 29, 92], RW = 5.5, cy = 2.0; W.city = { XS, ZS, RW, y: cy };
  const gs = W.geo, slabs = []; const slabQuad = (x0, z0, x1, z1, y, lay, tint, kind = 'shell', ao = 1) => { slabs.push([x0, z0, x1, z1]); for (let x = x0; x < x1; x += 12.5) for (let z = z0; z < z1; z += 12.5) { const a = Math.min(x1, x + 12.5), b = Math.min(z1, z + 12.5); gs((x + a) / 2, (z + b) / 2, kind).quad([x, y, z], [a, y, z], [a, y, b], [x, y, b], [0, 1, 0], lay, S[lay], tint || WHITE, ao); } };
  W.slabQuad = slabQuad; W.slabs = slabs;
  // streets
  for (const x of XS) slabQuad(x - RW, ZS[0] - RW, x + RW, ZS[4] + RW, cy + .02, L.asphalt); for (const z of ZS) for (let i = 0; i < 4; i++) slabQuad(XS[i] + RW, z - RW, XS[i + 1] - RW, z + RW, cy + .02, L.asphalt);
  W.setSurf(XS[0] - RW, ZS[0] - RW, XS[4] + RW, ZS[4] + RW, SURF.stone, .02);
  const mark = (x0, z0, x1, z1, y, tint = [190, 188, 178]) => gs((x0 + x1) / 2, (z0 + z1) / 2, 'shell').quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, 1, 0], L.plaster, .4, tint);
  for (const x of XS) for (let z = ZS[0] + 9; z < ZS[4] - 9; z += 6) if (!ZS.some((q) => Math.abs(q - z) < 11)) mark(x - .07, z, x + .07, z + 2.6, cy + .034, [175, 150, 60]); for (const z of ZS) for (let x = XS[0] + 9; x < XS[4] - 9; x += 6) if (!XS.some((q) => Math.abs(q - x) < 11)) mark(x, z - .07, x + 2.6, z + .07, cy + .034, [175, 150, 60]);
  for (const x of XS) for (const z of ZS) for (let k = -4; k <= 4; k += 1) { if ((x + z + k) % 7 === 0) continue; if (z > ZS[0]) mark(x + k - .25, z - RW - 2.6, x + k + .25, z - RW - .4, cy + .034); if (x < XS[4]) mark(x + RW + .4, z + k - .25, x + RW + 2.6, z + k + .25, cy + .034); }
  // block programme (row = z, column = x)
  const PLAN = [['ruins', 'apartments', 'police', 'construction'], ['shops', 'hotel', 'plaza', 'apartments'], ['clinic', 'shops', 'ruins', 'parking'], ['apartments', 'gas', 'shops', 'ruins']];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x0 = XS[i] + RW, x1 = XS[i + 1] - RW, z0 = ZS[j] + RW, z1 = ZS[j + 1] - RW; block(PLAN[j][i], x0, z0, x1, z1);
  }
  function block(kind, x0, z0, x1, z1) {
    const y = cy + .14, sw = 3; W.setSurf(x0, z0, x1, z1, SURF.stone, .14); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const inner = kind === 'plaza' ? L.pavement : kind === 'ruins' ? L.rubble : kind === 'construction' ? L.gravel : L.cracked;
    slabQuad(x0, z0, x1, z0 + sw, y, L.pavement); slabQuad(x0, z1 - sw, x1, z1, y, L.pavement); slabQuad(x0, z0 + sw, x0 + sw, z1 - sw, y, L.pavement); slabQuad(x1 - sw, z0 + sw, x1, z1 - sw, y, L.pavement); slabQuad(x0 + sw, z0 + sw, x1 - sw, z1 - sw, y, inner);
    for (const [a, b, c, d, n] of [[x0, z0, x1, z0, [0, 0, -1]], [x0, z1, x1, z1, [0, 0, 1]], [x0, z0, x0, z1, [-1, 0, 0]], [x1, z0, x1, z1, [1, 0, 0]]]) gs(cx, cz, 'shell').quad([a, cy, b], [c, cy, d], [c, y, d], [a, y, b], n, L.concrete, S[L.concrete], [205, 205, 200], .85);
    // street furniture
    for (const [x, z, r] of [[x0 + .9, z0 + 9, -Math.PI / 2], [x1 - .9, z1 - 9, Math.PI / 2], [x0 + 16, z1 - .9, 0], [x1 - 16, z0 + .9, Math.PI]]) { P('lamppost', x, y, z, r); if (rng.chance(.45)) P(rng.pick(['bin', 'hydrant', 'mailbox', 'bench', 'trashbags']), x + (Math.abs(r) === Math.PI / 2 ? 0 : 3), y, z + (Math.abs(r) === Math.PI / 2 ? 3 : 0), r); }
    if (rng.chance(.5)) P('trafficlight', x0 + .7, y, z0 + .7, rng.pick([0, Math.PI / 2])); if (rng.chance(.35)) P('busstop', cx + rng.range(-8, 8), y, z0 + 1.6, Math.PI);
    const ix0 = x0 + sw, ix1 = x1 - sw, iz0 = z0 + sw, iz1 = z1 - sw, w = ix1 - ix0, d = iz1 - iz0;
    /** a row of buildings along the north (k=2) or south (k=0) edge */
    const row = (k, types, depth) => { let u = 0; const n = types.length; types.forEach((t, q) => { const ww = Math.floor((w - (n - 1) * 1.2) / n); const bx = ix0 + u; u += ww + 1.2; if (!t) return; B.make(t, k === 0 ? bx : bx + ww, k === 0 ? iz1 : iz0, k, ww, depth, y); }); };
    const alley = () => { for (let q = 0; q < 5; q++) { const x = rng.range(ix0 + 3, ix1 - 3), z = cz + rng.range(-3, 3); if (free(x, z, 1.4)) { W.reserve(x, z, 1.4, 1.4); P(rng.pick(['dumpster', 'trashbags', 'crate_wood', 'pallet', 'box', 'barrel_rust', 'tyrestack']), x, y, z, rng.pick([0, Math.PI / 2, Math.PI, .4]), { tint: rng.pick(CT) }); } } };
    if (kind === 'shops') { row(0, rng.shuffle(['market', 'shop', 'hardware']), 19); row(2, rng.shuffle(['diner', 'tower', 'shop']), 19); alley(); }
    else if (kind === 'apartments') { row(0, rng.shuffle(['apartment', 'tower', 'apartment']), 18); row(2, rng.shuffle(['tower', 'shop', 'ruin']), 18); alley(); }
    else if (kind === 'hotel') { row(0, ['hotel', 'shop'], 21); row(2, ['tower', 'apartment', 'shop'], 17); alley(); }
    else if (kind === 'clinic') { row(0, ['clinic', 'pharmacy'], 21); row(2, ['apartment', 'tower', 'shop'], 17); alley(); W.anchors.clinic = [cx - 6, y, z1 - 2]; }
    else if (kind === 'police') { row(2, ['policest', 'shop'], 21); row(0, ['shop', 'tower', 'apartment'], 17); alley(); P('police', cx - 12, cy, z0 - 3, Math.PI / 2 + .1); P('police', cx + 4, cy, z0 - 2.4, Math.PI / 2 - .3); for (let q = 0; q < 4; q++) P('tbarrier', cx - 18 + q * 1.7, cy, z0 - 8.4, rng.range(-.1, .1)); }
    else if (kind === 'ruins') { row(0, rng.shuffle(['ruin', 'ruin', 'tower']), 18); row(2, rng.shuffle(['ruin', 'apartment', 'ruin']), 18); alley(); }
    else if (kind === 'construction') { row(0, ['tower', 'shop', 'ruin'], 17); B.make('construction', ix1, iz0, 2, Math.floor(w * .62), 20, y); for (let q = 0; q < 5; q++) { const x = ix0 + rng.range(2, 14), z = iz0 + rng.range(2, 16); P(rng.pick(['concpipe', 'pallet', 'barrel', 'crate_wood', 'scaffold']), x, y, z, rng.range(0, 3), { tint: rng.pick(CT) }); } }
    else if (kind === 'parking') { row(0, ['tower', 'market'], 18); for (let q = 0; q < 14; q++) { const x = ix0 + 3 + (q % 7) * 7, z = iz0 + 5 + Math.floor(q / 7) * 13; for (const e of [-3.4, 3.4]) mark(x + e - .06, z - 2.6, x + e + .06, z + 2.6, y + .015); if (rng.chance(.62)) P(rng.pick(['sedan', 'wagon', 'van', 'wreck', 'coveredcar']), x, y, z, rng.range(-.08, .08) + (rng.chance(.5) ? Math.PI : 0), { tint: scatterTint(rng) }); } }
    else if (kind === 'gas') { B.make('gasstore', ix0, iz1, 0, 16, 12, y); const gx = cx + 8, gz = cz + 10; B.canopy(gx, gz, 16, 9, y, 5); for (const dx of [-4.5, 0, 4.5]) P('gaspump', gx + dx, y, gz, Math.PI / 2); W.signs.push({ n: 'gas', x: gx, y: y + 5.35, z: gz + 4.62, r: 0, w: 9, h: 2.2 * .5 }); P('wagon', gx - 4, y, gz + 3.4, Math.PI / 2 + .1, { tint: scatterTint(rng) }); row(2, ['shop', 'apartment', 'tower'], 17); alley(); }
    else if (kind === 'plaza') {
      for (let q = 0; q < 6; q++) { const a = q * Math.PI / 3, x = cx + Math.cos(a) * 11, z = cz + Math.sin(a) * 11; P('bench', x, y, z, -a + Math.PI / 2 + Math.PI); } B.fountain(cx, cz, y); for (let q = 0; q < 10; q++) { const x = rng.range(ix0 + 2, ix1 - 2), z = rng.range(iz0 + 2, iz1 - 2); if (Math.hypot(x - cx, z - cz) > 14) W.trees.push({ x, z, y, t: rng.pick(['leafy', 'bare']), s: rng.range(1.3, 2), r: rng.range(0, 6) }); }
      P('tent', cx - 15, y, cz - 13, 0); P('tent', cx - 15, y, cz + 11, Math.PI); for (let q = 0; q < 5; q++) P('sandbags', cx + 6 + q * 2.6, y, z0 + 4, 0); P('hospitalbed', cx - 16.8, y, cz - 13, 0, { ind: .5 }); P('hospitalbed', cx - 13.2, y, cz - 13, 0, { ind: .5 }); P('cart', cx - 15, y, cz - 16, 0, { ind: .5, tier: 2 }); for (let q = 0; q < 7; q++) P('bodybag', cx + 9 + q * 1.1, y, cz + 15, 0, { loot: q % 3 === 0 }); P('crate_mil', cx - 16.5, y, cz + 12, Math.PI / 2, { tier: 2, ind: .5 }); P('truck', cx + 14, y, cz - 10, .5); W.anchors.plaza = [cx, y, cz + 6];
    }
  }
  // abandoned traffic, wrecks and barricades in the streets
  for (let q = 0; q < 64; q++) { const v = rng.chance(.5); const x = v ? rng.pick(XS) + rng.pick([-2.6, 2.6]) + rng.range(-.5, .5) : rng.range(XS[0] + 8, XS[4] - 8), z = v ? rng.range(ZS[0] + 8, ZS[4] - 8) : rng.pick(ZS) + rng.pick([-2.6, 2.6]) + rng.range(-.5, .5); if (!free(x, z, 3.2)) continue; W.reserve(x, z, 3.2, 3.2); const odd = rng.chance(.25) ? rng.range(-.9, .9) : rng.range(-.12, .12); P(rng.weighted([['sedan', 5], ['wagon', 4], ['wreck', 5], ['van', 3], ['truck', 1.4], ['police', .8], ['coveredcar', 1]]), x, cy + .02, z, (v ? 0 : Math.PI / 2) + (rng.chance(.5) ? Math.PI : 0) + odd, { tint: scatterTint(rng) }); }
  P('bus', XS[2] + 1, cy + .02, ZS[2] + 26, .35); P('bus', XS[1] - 1.5, cy + .02, ZS[3] - 30, Math.PI - .12); for (const [x, z, v] of [[XS[1], ZS[0] + 14, 0], [XS[3], ZS[4] - 14, 0], [XS[4] - 16, ZS[2], 1]]) for (let k = -2; k <= 2; k++) { if (k === 0) continue; P('tbarrier', x + (v ? 0 : k * 2), cy + .02, z + (v ? k * 2 : 0), v ? Math.PI / 2 : rng.range(-.15, .15)); }
  for (let q = 0; q < 30; q++) { const x = rng.range(XS[0], XS[4]), z = rng.pick(ZS) + rng.range(-4.5, 4.5); if (free(x, z, .7)) P(rng.pick(['trashbags', 'tyre', 'box', 'barrel_rust', 'bodybag']), x, cy + .02, z, rng.range(0, 6), { rx: 0, col: undefined }); }

  // ---------------------------------------------------------------- Millbrook
  const sy = 4.2; for (const [z, k] of [[31, 0], [49, 2]]) for (let i = 0; i < 6; i++) { const x = -304 + i * 29 + (i > 2 ? 10 : 0); if (x > -138) continue; house(k === 0 ? x : x + 12, z, k); } for (const [x, k] of [[-231, 1], [-213, 3]]) for (const z of [-32, 78, 104]) house(x, k === 1 ? z + 12 : z, k);
  function house(x, z, k) { const w = 12, d = rng.pick([10, 11]); B.make(rng.chance(.14) ? 'ruin' : 'house', x, z, k, w, d, sy + .3); B.yard(x, z, k, w, d, sy); }
  for (let q = 0; q < 12; q++) { const v = rng.chance(.35), x = v ? -222 + rng.pick([-1.8, 1.8]) : rng.range(-300, -145), z = v ? rng.range(-30, 110) : 40 + rng.pick([-1.9, 1.9]); if (!free(x, z, 3)) continue; W.reserve(x, z, 3, 3); P(rng.pick(['wagon', 'sedan', 'wreck', 'van']), x, null, z, (v ? 0 : Math.PI / 2) + rng.range(-.3, .3), { tint: scatterTint(rng) }); }
  for (let x = -305; x < -140; x += 34) P('powerpole', x, null, 45.4, Math.PI / 2);

  // ---------------------------------------------------------------- Relief camp (medic)
  B.make('church', -86, 66, 2, 12, 16, 3.1);
  { const y = 3.0, x = -98, z = 62; P('tent', x - 12, y, z - 10, Math.PI / 2 - Math.PI, {}); P('stall_med', x + 2, y, z - 9, 0); W.anchors.medic = [x + 2, y, z - 9.4, 0]; for (let q = 0; q < 6; q++) P('sandbags', x - 20 + q * 7.2, y, z - 19, 0); P('generator', x + 8, y, z - 14, 0); P('raincollector', x + 12, y, z - 9, 0); P('barrelstove', x - 3, y, z - 3, 0); W.lights.push({ x: x + 2, y: y + 2.4, z: z - 8.6, c: [1, .92, .8], i: 9, r: 11 }, { x: x - 3, y: y + 1.1, z: z - 3, c: [1, .5, .18], i: 7, r: 9, fire: 1 }); W.signs.push({ n: 'medic', x: x + 2, y: y + 2.4, z: z - 10.55, r: 0, w: 1.6, h: 1 }, { n: 'medic', x: x - 14, y: y + 1.6, z: z - 19.4, r: Math.PI, w: 1.6, h: 1 }); }
  // ---------------------------------------------------------------- Weapons dealer
  { const y = 1.4, x = 108, z = 146; P('stall_arms', x - 4, y, z - 6, 0); W.anchors.arms = [x - 4, y, z - 6.3, 0]; P('container', x - 14, y, z, 0, { tint: CT[2] }); P('container_open', x + 6, y, z - 12, Math.PI / 2, { tint: CT[1], tier: 1 }); P('jeep', x + 6, y, z + 4, .5); P('gunrack', x - 8.8, y, z - 7.5, Math.PI / 2); P('crate_mil', x - 1, y, z - 9.4, .2, { loot: false }); P('barrelstove', x + 1, y, z + 1, 0); P('generator', x - 10, y, z - 12, 0); for (let q = 0; q < 5; q++) P('sandbags', x - 14 + q * 6.6, y, z + 15.5, 0); P('watchtower', x + 14, y, z + 9, Math.PI); W.lights.push({ x: x - 4, y: y + 2.3, z: z - 5.6, c: [1, .86, .62], i: 9, r: 11 }, { x: x + 1, y: y + 1.1, z: z + 1, c: [1, .5, .18], i: 7, r: 9, fire: 1 }); W.signs.push({ n: 'arms', x: x - 4, y: y + 1.55, z: z - 7.62, r: 0, w: 1.9, h: 1.15 }, { n: 'arms', x: x - 12.72, y: y + 1.6, z: z + 1, r: Math.PI / 2, w: 2.6, h: 1.6 }); }
  // ---------------------------------------------------------------- Black market in the old quarry
  { const y = 1.5, x = -318, z = -296; P('stall_black', x, y, z - 8, 0); W.anchors.black = [x, y, z - 8.3, 0]; P('van', x - 9, y, z - 9, .7, { loot: false, tint: [70, 70, 75] }); P('container', x + 11, y, z - 6, 0, { tint: [90, 60, 50] }); P('tent', x - 11, y, z + 7, Math.PI / 2); P('barrelstove', x + 3, y, z - 1, 0); P('barrel_rust', x + 6, y, z - 11, 0); P('crate_wood', x + 5, y, z - 9.6, .3, { loot: false }); P('boombox', x + 5, y + .92, z - 9.6, 0, { col: false }); W.lights.push({ x, y: y + 2.2, z: z - 7.4, c: [1, .35, .3], i: 9, r: 11 }, { x: x + 3, y: y + 1.1, z: z - 1, c: [1, .5, .18], i: 7, r: 9, fire: 1 }); for (let q = 0; q < 9; q++) { const a = q * .55 + 2.2; P(rng.pick(['rock0', 'rock1', 'rock3', 'boulder']), x + Math.cos(a) * 21, null, z + Math.sin(a) * 19, rng.range(0, 6), { s: rng.range(1.2, 2) }); } }

  // ---------------------------------------------------------------- Fort Raven
  { const y = 9.0, x = 262, z = -286, hx = 84, hz = 72; W.setSurf(x - hx, z - hz, x + hx, z + hz, SURF.stone, .02); slabQuad(x - 8, z + 14, x + 8, z + hz + 4, y + .03, L.asphalt); slabQuad(x - 70, z - 2, x + 70, z + 14, y + .03, L.asphalt); slabQuad(x - 76, z - 66, x + 76, z - 2, y + .02, L.cracked);
    const wall = (ax, az, bx, bz, type, step) => { const d = Math.hypot(bx - ax, bz - az), n = Math.floor(d / step), r = Math.atan2(bx - ax, bz - az); for (let i = 0; i < n; i++) { const t = (i + .5) / n, px = lerp(ax, bx, t), pz = lerp(az, bz, t); if (rng.chance(.035)) continue; P(type, px, null, pz, type === 'twall' ? r + Math.PI / 2 : r + Math.PI / 2); } };
    W.fence = wall; wall(x - hx, z + hz, x - 9, z + hz, 'twall', 1.5); wall(x + 9, z + hz, x + hx, z + hz, 'twall', 1.5); B.chain(x - hx, z - hz, x + hx, z - hz, y); B.chain(x - hx, z - hz, x - hx, z + hz, y); B.chain(x + hx, z - hz, x + hx, z + hz, y, [.42, .47]);
    for (const [a, b, r] of [[-hx + 5, hz - 6, 0], [hx - 5, hz - 6, 0], [-hx + 5, -hz + 6, Math.PI], [hx - 5, -hz + 6, Math.PI], [-14, hz - 5, 0]]) P('watchtower', x + a, y, z + b, r + Math.PI);
    B.make('checkpoint', x + 10, z + hz - 9, 3, 5, 5, y + .1); for (const q of [-1, 1]) for (let k = 0; k < 3; k++) P('tbarrier', x + q * (3 + k * .4), y, z + hz + 6 + k * 7 * (q > 0 ? 1 : 1.2), .4 * q); W.signs.push({ n: 'fort', x: x - 13, y: y + 2.2, z: z + hz + .4, r: 0, w: 5, h: 1.56 }, { n: 'keepout', x: x + 13, y: y + 2, z: z + hz + .4, r: 0, w: 2, h: 1.5 });
    B.make('barracks', x - 66, z + 26 + 11, 0, 26, 11, y + .15); B.make('barracks', x - 66, z + 56 + 5, 0, 26, 11, y + .15); B.make('command', x + 26, z + 52, 0, 24, 18, y + .15); B.make('armory', x + 58, z + 46, 3, 14, 16, y + .15); B.make('hangar', x - 58, z - 26, 0, 34, 30, y + .1);
    for (let q = 0; q < 6; q++) P('tent', x + 4 + (q % 3) * 12, y, z - 16 - Math.floor(q / 3) * 14, q % 2 ? Math.PI : 0); for (let q = 0; q < 6; q++) { const tx = x + 4 + (q % 3) * 12, tz = z - 16 - Math.floor(q / 3) * 14; P('bunk', tx - 2, y, tz + (q % 2 ? 2 : -2), 0, { ind: .45 }); if (q % 2) P('crate_mil', tx + 2, y, tz, Math.PI / 2, { ind: .45, tier: 3 }); else P('locker', tx + 2.4, y, tz, -Math.PI / 2, { ind: .45, tint: [120, 130, 105], tier: 2 }); }
    P('heli', x - 10, y, z - 48, .6); W.anchors.heli = [x - 10, y, z - 48]; B.pad(x - 10, z - 48, 13, y + .035); P('radiotower', x + 62, y, z - 44, 0); W.anchors.tower = [x + 58.5, y, z - 41]; P('radio', x + 58.4, y + .8, z - 43, 0, { col: false }); P('desk', x + 58.4, y, z - 43, 0, { tier: 3 }); P('generator', x + 56, y, z - 46, 0);
    for (const [a, b, r] of [[-20, 6, .1], [-40, 8, 1.7], [24, 4, 1.4], [50, 9, .2]]) P('jeep', x + a, y, z + b, r); P('truck', x - 2, y, z + 34, .2, { tint: [140, 150, 115] }); for (let q = 0; q < 16; q++) P('sandbags', x + rng.range(-60, 60), y, z + rng.range(-20, 26), rng.pick([0, Math.PI / 2])); for (let q = 0; q < 12; q++) { const a = x + rng.range(-70, 70), b = z + rng.range(-60, 24); if (free(a, b, 1.2)) P(rng.pick(['crate_mil', 'crate_mil', 'barrel', 'crate_wood', 'tank_h', 'wirecoil', 'bodybag']), a, y, b, rng.range(0, 3), { tint: [130, 145, 110] }); }
    W.lights.push({ x: x + 26 + 12, y: y + 4.6, z: z + 53, c: [.85, .95, 1], i: 14, r: 18, flick: 1 }, { x: x + 57, y: y + 3, z: z - 42, c: [1, .25, .2], i: 6, r: 10, flick: 2 }); }

  // ---------------------------------------------------------------- Kessler Industrial
  { const y = .8, x = 246, z = 256, hx = 98, hz = 82; W.setSurf(x - hx, z - hz, x + hx, z + hz, SURF.stone, .02); slabQuad(x - 96, z - 34, x + 90, z - 22, y + .03, L.asphalt); slabQuad(x + 4, z - 22, x + 16, z + 78, y + .03, L.asphalt); slabQuad(x - 90, z - 78, x + 92, z - 34, y + .02, L.cracked); slabQuad(x - 92, z - 22, x + 4, z + 76, y + .02, L.floorconc); slabQuad(x + 16, z - 22, x + 92, z + 76, y + .02, L.cracked);
    B.chain(x - hx, z - hz, x + hx, z - hz, y, [.3, .34]); B.chain(x - hx, z + hz, x + hx, z + hz, y); B.chain(x + hx, z - hz, x + hx, z + hz, y); B.chain(x - hx, z - hz, x - hx, z + hz, y, [.29, .41]); W.signs.push({ n: 'kessler', x: x - hx - .3, y: y + 2.4, z: z - 40, r: -Math.PI / 2, w: 6, h: 1.9 });
    B.make('warehouse', x - 80, z + 24, 0, 40, 34, y + .12, { n: 1 }); B.make('warehouse', x - 80, z + 72, 0, 34, 30, y + .12, { n: 2 }); B.make('factory', x + 26, z + 40, 0, 46, 38, y + .12); B.make('office2', x - 30, z + 70, 1, 18, 14, y + .15);
    P('chimney', x + 82, y, z + 22, 0); P('chimney', x + 82, y, z + 36, 0); for (const [a, b] of [[-78, -56], [-64, -56], [70, -58], [70, -44]]) P('bigtank', x + a, y, z + b, a); for (const [a, b] of [[-46, -62], [-40, -62], [-34, -62]]) P('silo', x + a, y, z + b, Math.PI); P('tank_h', x + 48, y, z - 60, 0); P('tank_h', x + 53, y, z - 60, 0); for (let q = 0; q < 6; q++) P('pipes', x + 22, y, z + 52 - q * 6 - 4, 0, {}); for (let q = 0; q < 5; q++) P('pipes', x - 24 + q * 6, y, z - 44, Math.PI / 2);
    // container yard
    for (let r = 0; r < 4; r++) for (let q = 0; q < 6; q++) { if (rng.chance(.2)) continue; const cx = x + 26 + q * 9.5, cz = z + 50 + r * 6.4; if (cz > z + 74) continue; const open = rng.chance(.35); P(open ? 'container_open' : 'container', cx, y, cz, Math.PI / 2 + (rng.chance(.3) ? Math.PI : 0), { tint: rng.pick(CT), tier: 2 }); if (!open && rng.chance(.4)) P('container', cx + rng.range(-.3, .3), y + 2.59, cz, Math.PI / 2, { tint: rng.pick(CT) }); if (open && rng.chance(.7)) P(rng.pick(['crate_wood', 'crate_mil']), cx - 1.4, y + .19, cz, rng.range(0, 1), { ind: .3, tier: 2 }); }
    for (let q = 0; q < 34; q++) { const a = x + rng.range(-88, 88), b = z + rng.range(-74, 74); if (!free(a, b, 1.6) || Math.abs(b - z + 28) < 6) continue; P(rng.pick(['barrel', 'barrel', 'barrel_rust', 'pallet', 'crate_wood', 'tyrestack', 'cart', 'handtruck', 'compressor', 'dumpster', 'concpipe', 'trashbags']), a, y, b, rng.range(0, 6), { tint: rng.pick(CT) }); } P('truck', x - 60, y, z - 29, Math.PI / 2 + .1); P('truck', x + 40, y, z - 27, -Math.PI / 2); P('van', x + 10, y, z + 10, .2); P('wreck', x - 10, y, z - 26, 1.2); W.lights.push({ x: x + 49, y: y + 5.5, z: z + 41.4, c: [1, .75, .4], i: 13, r: 17, flick: 1 }); W.anchors.factory = [x + 49, y + .12, z + 22]; }

  // ---------------------------------------------------------------- Safehouse
  { const y = 5.6, x = -252, z = 278; const b = B.make('safehouse', x - 8, z + 12, 0 + 2, 16, 12, y + .25, {}); W.anchors.safehouse = b; W.anchors.spawn = [x - 2, y + .3, z - 8, Math.PI]; W.anchors.gate = [x, y, z - 26]; W.anchors.perimeter = { x, z, hx: 28, hz: 26, y }; P('firepit', x + 10, y, z - 8, 0); P('crate_wood', x + 4.6, y, z + 2, .5); P('toolchest', x - 18.4, y, z + 14, Math.PI / 2); P('wagon', x - 15, y, z - 12, .3, { tint: [235, 225, 190] }); P('bench', x + 10, y, z - 10.4, 0); P('powerpole', x + 24, y, z - 20, 0); W.signs.push({ n: 'keepout', x: x + 5.5, y: y + 1.4, z: z - 26.2, r: Math.PI, w: 1.2, h: .9 }); }

  // ---------------------------------------------------------------- airstrip for the mini plane
  { const y = 5.0, z = 285; slabQuad(-180, z - 6, -20, z + 6, y + .03, L.asphalt); for (let x = -172; x < -30; x += 12) mark(x, z - .18, x + 6, z + .18, y + .05); for (const x of [-178, -26]) for (let k = -4; k <= 4; k += 2) mark(x, z + k - .35, x + 4, z + k + .35, y + .05);
    W.setSurf(-180, z - 6, -20, z + 6, SURF.stone); P('container', -150, y, 306, Math.PI / 2, { tint: [120, 135, 150], loot: false }); for (const [t, x] of [['barrel', -141], ['barrel_rust', -139.8], ['pallet', -137]]) P(t, x, y, 305, 0, { loot: false }); }

  // ---------------------------------------------------------------- landmarks and roadside
  P('watertower', -150, null, 96, 0); W.reserve(-150, 96, 5, 5); W.signs.push({ n: 'welcome', x: -112, y: base(-112, 12) + 2.0, z: 12, r: -Math.PI / 2 - .4, w: 4.2, h: 1.6, post: 1 }, { n: 'warning', x: -13, y: base(-13, -196) + 1.8, z: -196, r: 2.7, w: 1.8, h: 1.35, post: 1 }, { n: 'evac', x: 150, y: base(150, 118) + 1.8, z: 118, r: Math.PI, w: 3.6, h: 1.12, post: 1 }, { n: 'warning', x: 246, y: base(246, -120) + 1.8, z: -120, r: 0, w: 2, h: 1.5, post: 1 });
  P('billboard', -180, null, 206, 2.5); P('billboard', 226, null, -66, -.8); W.signs.push({ n: 'evac', x: -180 + Math.sin(2.5) * .12, y: base(-180, 206) + 4.7, z: 206 + Math.cos(2.5) * .12, r: 2.5, w: 6.6, h: 2.1 }, { n: 'hotel', x: 226 + Math.sin(-.8) * .12, y: base(226, -66) + 4.7, z: -66 + Math.cos(-.8) * .12, r: -.8, w: 6.6, h: 1.7 });
  for (const r of ROADS) if (r.s === 'asphalt' && r.w > 6) for (let i = 4; i < r.pts.length - 3; i++) { const [x, z] = r.pts[i], [nx, nz] = r.pts[i + 1], dx = nx - x, dz = nz - z, l = Math.hypot(dx, dz), px = -dz / l, pz = dx / l, yaw = Math.atan2(dx, dz); if (i % 9 === 0 && free(x + px * 8, z + pz * 8, 1)) P('powerpole', x + px * 8, null, z + pz * 8, yaw); if (rng.chance(.075) && regionAt(x, z).id !== 'suburb') { const s = rng.pick([-2.2, 2.2]); P(rng.weighted([['sedan', 3], ['wreck', 4], ['wagon', 3], ['van', 2], ['truck', 1]]), x + px * s, null, z + pz * s, yaw + rng.range(-.6, .6), { tint: scatterTint(rng) }); W.reserve(x + px * s, z + pz * s, 3, 3); } if (rng.chance(.03)) for (let k = -1; k <= 1; k++) P('tbarrier', x + px * k * 2.6, null, z + pz * k * 2.6, yaw + Math.PI / 2 + rng.range(-.2, .2)); }
  for (const r of ROADS) if (r.s === 'asphalt' && r.w > 6) for (let i = 1; i < r.pts.length - 2; i += 2) { const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, px = -dz / l * .07, pz = dx / l * .07, m = [a[0] + dx * .7, a[1] + dz * .7], q = (x, z) => [x, base(x, z) + .03, z]; W.geo(a[0], a[1], 'shell').quad(q(a[0] - px, a[1] - pz), q(m[0] - px, m[1] - pz), q(m[0] + px, m[1] + pz), q(a[0] + px, a[1] + pz), [0, 1, 0], L.plaster, .4, [165, 142, 62]); }
  // campsites and hunting stashes in the forest
  for (const [x, z] of [[-170, -210], [-260, -330], [-330, -180], [-150, -330], [-290, -110], [-205, -300]]) { const y = base(x, z); P('firepit', x, null, z, 0); P('tent', x + 7, null, z + 2, -Math.PI / 2); P('trunk', x - 2.6, null, z, Math.PI / 2 + .2); P(rng.pick(['crate_wood', 'crate_mil']), x + 6, null, z + 2, .4, { tier: 2, ind: .5 }); P('box', x + 3, null, z - 3, 1); P('bodybag', x - 3, null, z + 3.4, .8); W.reserve(x + 4, z, 9, 7); void y; }
  { const x = -120, z = -160; B.make('cabin', x, z, 0, 9, 7, base(x + 4, z - 3) + .35); W.reserve(x + 4.5, z - 3.5, 7, 6); W.anchors.cabin = [x + 4.5, base(x + 4, z - 3) + .35, z - 3]; }
  // graves behind the church
  for (let q = 0; q < 12; q++) { const x = -112 + (q % 6) * 2.6, z = 84 + Math.floor(q / 6) * 3; P('tombstone', x, null, z, rng.range(-.1, .1)); W.reserve(x, z, 1.2, 1.2); }

  // ---------------------------------------------------------------- vegetation
  // nothing grows on the airstrip; it is left out after the dice are thrown, so the rest of the world stays where it was
  const strip = (x, z) => Math.abs(x + 104) < 92 && Math.abs(z - 287) < 24;
  const tr = new Rng(seed + 77); const treeOk = (x, z, m) => { const r = road(x, z); if (r && r.d < r.w / 2 + m) return false; return free(x, z, 1.4); };
  for (let gz = -396; gz < 396; gz += 5) for (let gx = -396; gx < 396; gx += 5) {
    const x = gx + tr.range(0, 5), z = gz + tr.range(0, 5), at = regionAt(x, z), R = at.id === 'airfield' ? WILD : at, e = Math.max(Math.abs(x), Math.abs(z)); if (e > 397) continue; let dens = .035 + .18 * smooth(.52, .72, fbm(x * .012 + 40, z * .012, 3)), fir = .35;
    if (R.id === 'forest') { dens = .5 * smooth(.28, .5, fbm(x * .02, z * .02 + 60, 3)) + .1; fir = .9; } else if (R.id === 'suburb') dens = .05; else if (R !== WILD) continue; if (e > 345) { dens = Math.max(dens, .3); fir = .85; }
    if (R === WILD) { const c = Math.hypot(Math.max(0, Math.abs(x - 60) - 146), Math.max(0, Math.abs(z + 38) - 138)); if (c < 6) continue; }
    if (tr.chance(dens) && treeOk(x, z, 2.2)) { const f = tr.chance(fir); const t = { x, z, y: base(x, z) - .12, t: f ? tr.pick(['firA', 'firA', 'firB']) : tr.pick(['leafy', 'leafy', 'bare']), s: f ? tr.range(.62, 1.08) : tr.range(1.1, 2.2), r: tr.range(0, 6.28) }; if (!strip(x, z)) W.trees.push(t); if (e < 392 && !strip(x, z)) phys.add(x, z, .2 * (f ? t.s * 1.1 : t.s * .6) + .05, .2 * (f ? t.s * 1.1 : t.s * .6) + .05, t.y, t.y + 6, 0, F.SOLID, SURF.wood, { tree: 1 }); }
    else if (tr.chance(dens * .35 + .012) && treeOk(x, z, 1)) { const t = { x, z, y: base(x, z) - .05, t: tr.pick(['shrub', 'shrub', 'dry']), s: tr.range(.7, 1.5), r: tr.range(0, 6.28) }; if (!strip(x, z)) W.trees.push(t); }
    if (tr.chance(R.id === 'forest' ? .03 : .008) && treeOk(x + 1, z + 1, 3)) { const t = tr.pick(['rock0', 'rock1', 'rock2', 'rock3', 'rock4', 'boulder', ...(R.id === 'forest' ? ['trunk', 'stump', 'stump', 'trunk'] : [])]); const a = tr.range(0, 6), s = tr.range(.5, 1.2); if (!strip(x + 1, z + 1)) P(t, x + 1, base(x + 1, z + 1) - .1, z + 1, a, { s }); }
  }
  W.free = free; W.spawnOk = (x, z) => free(x, z, .3) && ground.slope(x, z) < .8; return W;
}

export function resample(p, step) { const o = [p[0]]; for (let i = 1; i < p.length - 1; i++) { /* corner rounding */ const a = p[i - 1], b = p[i], c = p[i + 1]; for (const t of [.25, .5, .75]) { const x1 = lerp(a[0], b[0], .75), z1 = lerp(a[1], b[1], .75), x2 = lerp(b[0], c[0], .25), z2 = lerp(b[1], c[1], .25); o.push([(1 - t) ** 2 * x1 + 2 * t * (1 - t) * b[0] + t * t * x2, (1 - t) ** 2 * z1 + 2 * t * (1 - t) * b[1] + t * t * z2]); } } o.push(p[p.length - 1]); const r = [o[0]]; let acc = 0; for (let i = 1; i < o.length; i++) { const d = Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]); let s = step - acc; while (s <= d) { r.push([lerp(o[i - 1][0], o[i][0], s / d), lerp(o[i - 1][1], o[i][1], s / d)]); s += step; } acc = d - (s - step); } r.push(o[o.length - 1]); return r; }
