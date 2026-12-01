// Prints the encounter difficulty mix and the ratio spread of "much higher" (ranked) encounters for several party levels.
// Usage: npm run encounters
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { pickEncounter } from '../src/world/world';
import { challenge } from '../src/rules/challenge';
import { Rng } from '../src/core/rng';
const c = loadNodeContent(); const w = new Game(c, 'report').world; const rg = new Rng(5);
for (const L of [1, 3, 6, 10, 14]) {
  const lv = [L, L, L, L]; const bands: Record<string, number> = {}; const ranks: Record<string, number[]> = {}; let n = 0;
  for (let i = 0; i < 4000; i++) {
    const x = rg.int(-300, 300), y = rg.int(-300, 300); if (!w.passable(x, y)) continue; const out: any = {}; const f = pickEncounter(w, x, y, L, 4, rg, { levels: lv, out }); if (!f.length) continue; n++;
    bands[out.band] = (bands[out.band] ?? 0) + 1; if (out.band === 'muchHigher') (ranks[out.rank ?? 'none'] ??= []).push(challenge(f, lv).ratio);
  }
  const avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
  console.log(`L${L} party of 4: ` + Object.entries(bands).map(([k, v]) => `${k} ${(100 * v / n).toFixed(1)}%`).join(', ') + ' | ranked: ' + Object.entries(ranks).map(([k, v]) => `${k} x${v.length} (ratio ${avg(v)})`).join(', '));
}
