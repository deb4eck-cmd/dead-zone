// Wraps the binary packs in assets/*.bin as JSON ({"size":n,"data":"<base64>"}) so any static host serves them as plain data.
import fs from 'node:fs';
const d = new URL('../assets/', import.meta.url);
for (const f of fs.readdirSync(d)) if (f.endsWith('.bin')) { const b = fs.readFileSync(new URL(f, d)); fs.writeFileSync(new URL(f.replace('.bin', '.json'), d), `{"size":${b.length},"data":"${b.toString('base64')}"}`); console.log(f, b.length); }
