// Save slots in localStorage with a backup copy, checksum and graceful failure when storage is blocked.
const KEY = 'deadzone.save', BAK = 'deadzone.save.bak', SET = 'deadzone.settings';
const sum = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export class SaveStore {
  constructor(storage) { this.st = storage; this.mem = {}; this.ok = true; }
  get(k) { try { return this.st.getItem(k); } catch { return this.mem[k] ?? null; } }
  put(k, v) { this.mem[k] = v; try { this.st.setItem(k, v); return (this.ok = true); } catch { return (this.ok = false); } }
  write(state) { const d = JSON.stringify(state), prev = this.get(KEY); if (prev && this.parse(prev)) this.put(BAK, prev); return this.put(KEY, sum(d) + '|' + d); }
  parse(t) { if (!t) return null; const i = t.indexOf('|'); if (i < 0 || sum(t.slice(i + 1)) !== t.slice(0, i)) return null; try { return JSON.parse(t.slice(i + 1)); } catch { return null; } }
  read() { return this.parse(this.get(KEY)) || this.parse(this.get(BAK)); }
  clear() { for (const k of [KEY, BAK]) { delete this.mem[k]; try { this.st.removeItem(k); } catch { /* storage blocked */ } } }
  settings(v) { if (v) return this.put(SET, JSON.stringify(v)); try { return JSON.parse(this.get(SET)) || {}; } catch { return {}; } }
}
