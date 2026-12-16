// High-level encounter audit: which creatures appear at a party level, how hard the game says they are, and how often a geared party actually wins.
// Usage: npx tsx tools/highlevel.ts [level] [samples]   (default: levels 16-20, 60 samples each)
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { Rng } from '../src/core/rng';
import { pickEncounter } from '../src/world/world';
import { challenge } from '../src/rules/challenge';
import { gearedParty } from './balance';

const content = loadNodeContent(); const levels = process.argv[2] ? [+process.argv[2]] : [16, 17, 18, 19, 20]; const N = +(process.argv[3] ?? 60);
const g = new Game(content, 'highlevel'); const rng = new Rng(9);
export function audit(L: number, n = N) {
  const species: Record<string, number> = {}; const byLabel: Record<string, [number, number]> = {}; let total = 0;
  for (let i = 0; i < n; i++) {
    const p = gearedParty(L, i * 13 + L); const lv = p.members.map((m) => m.level); let x = 0, y = 0; for (let t = 0; t < 50; t++) { x = rng.int(-300, 300); y = rng.int(-300, 300); if (g.world.passable(x, y)) break; }
    const foes = pickEncounter(g.world, x, y, L, p.members.length, rng, { levels: lv, party: p }); if (!foes.length) continue; total++; const base = foes.map((f) => f.base ?? f.id); for (const id of new Set(base)) species[id] = (species[id] ?? 0) + 1;
    const ch = challenge(foes, lv); const b = new Battle(content, p, foes, g.world.biomeAt(x, y), new Rng(i + 5), L); let k = 4000; while (!b.over && k-- > 0 && b.round < 80) { const u = b.current!; b.startTurn(u); if (!u.down && !b.over) aiTurn(b, u); b.endTurn(); }
    const e = (byLabel[ch.label] ??= [0, 0]); e[1]++; if (b.over === 'party') e[0]++;
  }
  return { species, byLabel, total };
}
if (process.argv[1]?.endsWith('highlevel.ts')) {
  const all: Record<string, number> = {};
  for (const L of levels) { const r = audit(L); for (const [k, v] of Object.entries(r.species)) all[k] = (all[k] ?? 0) + v; console.log(`L${L}: ${Object.keys(r.species).length} different creatures in ${r.total} encounters | win rate by difficulty label: ` + Object.entries(r.byLabel).map(([k, [w, t]]) => `${k} ${Math.round(100 * w / t)}% (${t})`).join(', ')); }
  const top = Object.entries(all).sort((a, b) => b[1] - a[1]); console.log(`${top.length} distinct creatures overall. Most common: ` + top.slice(0, 12).map(([k, v]) => `${k} ${v}`).join(', '));
}
