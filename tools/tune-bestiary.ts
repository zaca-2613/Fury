// Measures every creature against a geared party OFFSET levels below it (5 heroes vs 5 of the creature) and, with --apply, nudges its HP and accuracy
// toward a common difficulty so that a +2-level, same-number fight is winnable for a geared party regardless of which creature rolls up.
// Usage: npx tsx tools/tune-bestiary.ts [--apply] [--rounds N] [--trials N] [--offset 2] [--want 0.72]
import { writeFileSync } from 'node:fs';
import { loadNodeContent } from './nodeContent';
import { party } from './balance';
import { Battle } from '../src/rules/combat';
import { Rng } from '../src/core/rng';
import { derive } from '../src/rules/character';
import type { Monster } from '../src/content/types';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const APPLY = process.argv.includes('--apply'); const ROUNDS = APPLY ? +arg('--rounds', '3') : 1; const TRIALS = +arg('--trials', '24'); const OFFSET = +arg('--offset', '2'); /** how many levels the geared party is BELOW the creature while tuning */
const WANT = +arg('--want', '0.72'); /** share of party HP lost at the full offset; the target for a smaller effective gap scales down linearly to 0.35 at +0 */ /** target share of the party's HP lost fighting 5 of a creature at its own level */
const content = loadNodeContent();
function measure(m: Monster): { win: number; hurt: number } {
  const L = Math.max(1, Math.min(20, m.level - OFFSET)); let wins = 0, hurt = 0;
  for (let t = 0; t < TRIALS; t++) {
    const g = party(L, true, t * 13 + L); const total = g.party.members.reduce((s, c) => s + derive(c, content).hpMax, 0);
    const b = new Battle(content, g.party, Array.from({ length: 5 }, () => m), 'plains', new Rng(t + 77 * L), L); let k = 0; while (!b.over && k++ < 120) b.advance(true);
    if (b.over === 'party') wins++; hurt += 1 - g.party.members.reduce((s, c) => s + Math.max(0, c.hp), 0) / total;
  }
  return { win: wins / TRIALS, hurt: hurt / TRIALS };
}
const list = Object.values(content.monsters).filter((m) => !m.tags.includes('boss')).sort((a, b) => a.level - b.level); // true bosses are tuned by hand: they are meant to appear alone
for (let r = 0; r < ROUNDS; r++) {
  console.log(`round ${r + 1}${APPLY ? '' : ' (report only)'}: id level hp def cmb | win hurt`); let sw = 0, sh = 0;
  for (const m of list) {
    const { win, hurt } = measure(m); sw += win; sh += hurt; console.log(`${m.id.padEnd(16)} L${String(m.level).padEnd(2)} hp${String(m.hp).padEnd(4)} def${String(m.def).padEnd(3)} cmb${String(m.cmb).padEnd(4)} | ${String(Math.round(win * 100)).padStart(3)}% ${hurt.toFixed(2)}`);
    if (APPLY) { // target a damage fraction that corresponds to ~TARGET win rate; hurt is continuous so it works even when win saturates at 100%
      const eff = Math.min(OFFSET, m.level - 1); const want = 0.35 + (WANT - 0.35) * (eff / OFFSET); const f = Math.max(0.75, Math.min(1.4, 1 + (want - hurt) * 1.1)); // party barely scratched (hurt low) -> tougher monster
      m.hp = Math.max(12, Math.round(m.hp * f)); m.cmb = Math.round(m.cmb * (1 + (f - 1) * 0.25));
    }
  }
  console.log(`  mean win ${(100 * sw / list.length).toFixed(0)}%, mean party damage ${(sh / list.length).toFixed(2)}`);
}
if (APPLY) { const out = Object.values(content.monsters); writeFileSync('content/core/bestiary.json', JSON.stringify(out, null, 1)); console.log('bestiary.json updated'); }

