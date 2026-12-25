// Reads an asset pack as the game does (assets/<name>.json) and returns the decoded bytes.
import fs from 'node:fs'; import { PackDecoder } from '../js/core/pak.js';
export const unpack = (name) => { const d = new PackDecoder(); d.push(fs.readFileSync(new URL(`../assets/${name}.json`, import.meta.url))); return Buffer.from(d.end()); };
