// Combat balance matrix: win rate of a standard party (fighter, cleric, rogue, wizard, ranger) against a group of foes at a target encounter level,
// at party levels 1-14, with the loot-and-shop gear the progression simulator would give. Usage: npm run balance [trials]
import { loadNodeContent } from './nodeContent';
import { Battle } from '../src/rules/combat';
import { Rng } from '../src/core/rng';
import { makeParty, STANDARD_PARTY } from '../src/rules/party';
import { levelLoot } from '../src/rules/items';
import { autoEquip } from '../src/rules/gear';
import { derive, restSpells } from '../src/rules/character';
import { aiTurn } from '../src/rules/ai';
import { PARTY_FACTOR, challenge } from '../src/rules/challenge';
import type { Party } from '../src/rules/types';

const content = loadNodeContent(); const TRIALS = +(process.argv[2] ?? 30);
/** A party at a level with gear from treasure rolls that match what it would have found so far. */
export function gearedParty(level: number, seed: number, size = 5): Party {
  const rng = new Rng(seed); const p = makeParty(content, rng, STANDARD_PARTY.slice(0, size), level);
  for (let l = 1; l < level; l++) { const t = levelLoot(content, rng, l, Math.round(13 * size / 4 / 3), p); p.gold += t.gold; p.inventory.push(...t.items); autoEquip(content, p); }
  for (const c of p.members) { c.hp = derive(c, content).hpMax; restSpells(c, content); } return p;
}
export function fight(level: number, deltaEl: number, trials = TRIALS, size = 5): { win: number; hurt: number; ratio: number } {
  const pool = Object.values(content.monsters).filter((m) => m.eligible && m.habitat !== 'water' && !m.tags.includes('boss')); let wins = 0, hurt = 0, ratio = 0; let done = 0;
  for (let t = 0; t < trials; t++) {
    const rng = new Rng(t * 17 + level); const p = gearedParty(level, t * 31 + level, size); const levels = p.members.map((m) => m.level);
    // pick the group (one kind, n creatures) whose challenge ratio is closest to the target
    const target = Math.pow(2, deltaEl / 2); let best: { m: (typeof pool)[0]; n: number; err: number } | null = null;
    for (const m of pool.filter((x) => Math.abs(x.cr - level) <= 6)) for (let n = 1; n <= 8; n++) { const err = Math.abs(Math.log(challenge(Array(n).fill(m), levels).ratio / target)); if (!best || err < best.err - 0.02 || (err < best.err + 0.02 && rng.chance(0.15))) best = { m, n, err }; }
    if (!best) continue; const foes = Array(best.n).fill(best.m); ratio += challenge(foes, levels).ratio; done++;
    const b = new Battle(content, p, foes, 'plains', rng, level); let g = 3000; while (!b.over && g-- > 0 && b.round < 60) { const u = b.current!; b.startTurn(u); if (!u.down && !b.over) aiTurn(b, u); b.endTurn(); }
    if (b.over === 'party') wins++; hurt += 1 - b.units.filter((u) => u.char).reduce((s, u) => s + Math.max(0, u.hp), 0) / b.units.filter((u) => u.char).reduce((s, u) => s + u.hpMax, 0);
  }
  return { win: wins / Math.max(1, done), hurt: hurt / Math.max(1, done), ratio: ratio / Math.max(1, done) };
}
if (process.argv[1]?.endsWith('balance.ts')) {
  console.log(`party factor ${PARTY_FACTOR}. win rate / share of party HP lost, 5 heroes vs one kind of foe at encounter level = party level +0, +2, +4 (${TRIALS} trials per cell)`);
  for (const L of [1, 2, 4, 7, 10, 14]) console.log(`L${String(L).padEnd(3)}| ` + [0, 2, 4].map((d) => { const r = fight(L, d); return `${String(Math.round(100 * r.win)).padStart(3)}% / ${r.hurt.toFixed(2)} (ratio ${r.ratio.toFixed(1)})`; }).join('   '));
}
