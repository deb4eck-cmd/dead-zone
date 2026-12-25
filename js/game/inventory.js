// Slot containers: plain arrays of stacks or null. Pure functions, no UI.
import { ITEMS } from './data/items.js';
import { WEAPONS } from './data/weapons.js';
export const maxStack = (id) => ITEMS[id].stack;
export const count = (slots, id) => slots.reduce((n, s) => n + (s && s.id === id ? s.n : 0), 0);
export const freeSlots = (slots) => slots.reduce((n, s) => n + (s ? 0 : 1), 0);
/** merges into existing stacks first, then empty slots; returns the amount that did not fit */
export function add(slots, stack) {
  const m = maxStack(stack.id); let left = stack.n;
  if (m > 1) for (const s of slots) { if (!left) break; if (s && s.id === stack.id && s.n < m) { const k = Math.min(left, m - s.n); s.n += k; left -= k; } }
  for (let i = 0; i < slots.length && left > 0; i++) if (!slots[i]) { const k = Math.min(left, m); slots[i] = { ...stack, n: k }; left -= k; } return left;
}
export const canAdd = (slots, stack) => { const m = maxStack(stack.id); let left = stack.n; for (const s of slots) { if (!s) left -= m; else if (m > 1 && s.id === stack.id) left -= m - s.n; } return left <= 0; };
/** removes n of an item; returns how many were removed (all or nothing) */
export function take(slots, id, n) { if (count(slots, id) < n) return 0; let left = n; for (let i = slots.length - 1; i >= 0 && left; i--) { const s = slots[i]; if (!s || s.id !== id) continue; const k = Math.min(left, s.n); s.n -= k; left -= k; if (!s.n) slots[i] = null; } return n; }
export const EQUIP = { p1: 'primary', p2: 'primary', side: 'side', melee: 'melee', armor: 'armor' };
export function accepts(cont, key, stack) { if (!stack) return true; if (cont !== 'equip') return true; const d = ITEMS[stack.id], want = EQUIP[key]; if (want === 'armor') return d.cat === 'armor'; return d.cat === 'weapon' && WEAPONS[d.weapon].slot === want; }
/** moves, merges or swaps between two containers ({c: name, k: key} addressing resolved by `get`). amount: optional split */
export function move(get, from, to, amount) {
  const A = get(from.c), B = get(to.c), a = A[from.k], b = B[to.k]; if (!a || (from.c === to.c && from.k === to.k)) return false; if (!accepts(to.c, to.k, a)) return false; const n = Math.min(amount || a.n, a.n);
  if (!b) { if (n < a.n) { B[to.k] = { ...a, n }; a.n -= n; } else { B[to.k] = a; A[from.k] = null; } return true; }
  if (b.id === a.id && maxStack(a.id) > 1) { const k = Math.min(n, maxStack(a.id) - b.n); if (k <= 0) return false; b.n += k; a.n -= k; if (!a.n) A[from.k] = null; return true; }
  if (n < a.n || !accepts(from.c, from.k, b)) return false; B[to.k] = a; A[from.k] = b; return true;
}
const ORDER = ['weapon', 'attach', 'ammo', 'med', 'food', 'drink', 'throw', 'armor', 'mat', 'misc', 'quest'];
export function sort(slots) { const l = slots.filter(Boolean); slots.fill(null); const merged = []; for (const s of l) { if (maxStack(s.id) > 1) { let left = s.n; for (const m of merged) if (m.id === s.id && m.n < maxStack(s.id)) { const k = Math.min(left, maxStack(s.id) - m.n); m.n += k; left -= k; } if (left) merged.push({ ...s, n: left }); } else merged.push(s); } merged.sort((a, b) => ORDER.indexOf(ITEMS[a.id].cat) - ORDER.indexOf(ITEMS[b.id].cat) || a.id.localeCompare(b.id) || b.n - a.n); merged.forEach((s, i) => (slots[i] = s)); }
