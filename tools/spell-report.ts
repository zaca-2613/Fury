import { SPELLBOOK } from '../src/rules/spellbook';
import { loadNodeContent } from './nodeContent';
const c = loadNodeContent(); const ids = Object.keys(SPELLBOOK);
const missing = ids.filter((i) => !c.spells[i]);
console.log(`${ids.length} implemented spell effects; ${Object.keys(c.spells).length} spells in the SRD data.`);
if (missing.length) { console.log('MISSING in SRD data:', missing.join(', ')); process.exitCode = 1; }
const by: Record<string, number[]> = {}; for (const id of ids) { const s = c.spells[id]; if (!s) continue; for (const [k, l] of Object.entries(s.levels)) { by[k] ??= Array(10).fill(0); by[k][l]++; } }
console.log('implemented spells per class and spell level (0-9):'); for (const [k, a] of Object.entries(by)) console.log(' ', k.padEnd(9), a.join(' '));
