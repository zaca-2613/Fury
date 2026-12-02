// Combat balance matrix: win rate of a 5-member party (warrior, rogue, wizard, animist, champion) against the SAME NUMBER of foes
// at party level +0/+1/+2, with starter gear vs level-appropriate ("reasonably geared") equipment.  Usage: npm run balance [trials]
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Battle } from '../src/rules/combat';
import { Rng } from '../src/core/rng';
import { assignByPriority, autoDevelop, createCharacter, derive, finalizeCharacter, rollStatArray } from '../src/rules/character';
import { startingKit, randomItem, gearTier, type Category } from '../src/rules/items';
import { tryEquip, applyEquip } from './progression';
import type { Character, EquipSlot, Item } from '../src/rules/types';
import type { Content } from '../src/content/types';

const content = loadNodeContent(); const TRIALS = +(process.argv[2] ?? 30);
const VOCS = ['warrior', 'rogue', 'wizard', 'animist', 'champion'];
const KINS: Record<string, string> = { warrior: 'man', rogue: 'halfling', wizard: 'duskelf', animist: 'wildfolk', champion: 'highman' };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Best affix for a stat among those unlocked at this treasure value and slot. */
function bestAffix(c: Content, cat: string[], tv: number, stat: string): string[] {
  const pool = c.items.affixes.filter((a) => a.minTV <= tv && a.mods[stat] && a.slots.some((s) => cat.includes(s))); pool.sort((a, b) => (b.mods[stat] ?? 0) - (a.mods[stat] ?? 0)); return pool[0] ? [pool[0].id] : [];
}
/** What a party that has been looting and shopping at this level plausibly wears: for each slot, the best of four items rolled from the real loot generator
 *  at the previous level's gear tier (a party is always a little behind the newest drops). Later slots (rings, belt, necklace) come online with level. */
export function gearUp(c: Content, ch: Character, level: number, rng: Rng) {
  const tier = gearTier(Math.max(1, level - 1));
  const plan: [Category, number][] = [['torso', 1], ['weapon', 1], ['shield', 2], ['helm', 2], ['boots', 3], ['gloves', 3], ['cloak', 3], ['legs', 4], ['ring', 4], ['belt', 5], ['neck', 7], ['ring', 8]];
  for (const [cat, from] of plan) {
    if (level < from) continue; let best: { it: Item; slot: EquipSlot; gain: number } | null = null;
    for (let i = 0; i < 4; i++) { const it = randomItem(c, rng, tier, cat, [], { member: ch }); const r = tryEquip(null, ch, it); if (r && r.gain > 0.5 && (!best || r.gain > best.gain)) best = { it, slot: r.slot, gain: r.gain }; }
    if (best) applyEquip(ch, best.it, best.slot);
  }
}
export function party(level: number, geared: boolean, seed: number): Game {
  const rng = new Rng(seed); const g = new Game(content, 'bal' + seed);
  VOCS.forEach((v, i) => {
    const ch = createCharacter({ name: v, kinId: KINS[v], cultureId: ['plains', 'city', 'fey', 'weald', 'noble'][i], vocationId: v, baseStats: assignByPriority(rollStatArray(rng), v), manSkill: 'perception', vocChoices: ['blades', 'ranged', 'blunt'], cultureLore: v === 'wizard' ? 'eldritchfire' : v === 'animist' ? 'healing' : undefined }, content, 'b' + i);
    autoDevelop(ch, content); for (let l = 2; l <= level; l++) { ch.level = l; ch.pendingDP = { ...content.vocations[v].dp }; ch.lvlRanks = {}; autoDevelop(ch, content); }
    if (i === 0) g.startParty(ch); else { g.party.members.push(ch); startingKit(content, rng, ch, g.party); }
    if (geared) gearUp(content, ch, level, rng); finalizeCharacter(ch, content); const dv = derive(ch, content); ch.hp = dv.hpMax; ch.mp = dv.mpMax;
  }); return g;
}
export function winRate(level: number, delta: number, geared: boolean, trials = TRIALS, count = 5): number { return fight(level, delta, geared, trials, count).win; }
/** win = share of fights won; hurt = average share of the party's HP lost (a smoother measure than win rate). */
export function fight(level: number, delta: number, geared: boolean, trials = TRIALS, count = 5): { win: number; hurt: number } {
  const pool = Object.values(content.monsters).filter((m) => m.habitat !== 'water' && !m.tags.includes('boss')); const target = level + delta;
  let cands = pool.filter((m) => m.level === target); if (!cands.length) { const best = Math.min(...pool.map((m) => Math.abs(m.level - target))); cands = pool.filter((m) => Math.abs(m.level - target) === best); } let wins = 0, hurt = 0;
  for (let t = 0; t < trials; t++) { const g = party(level, geared, t * 17 + level); const m = cands[t % cands.length]; const b = new Battle(content, g.party, Array.from({ length: count }, () => m), 'plains', new Rng(t + 1000 * level), level);
    let k = 0; while (!b.over && k++ < 120) b.advance(true); if (b.over === 'party') wins++; hurt += 1 - g.party.members.reduce((t, c) => t + Math.max(0, c.hp), 0) / g.party.members.reduce((t, c) => t + derive(c, content).hpMax, 0); }
  return { win: wins / trials, hurt: hurt / trials };
}
if (process.argv[1]?.endsWith('balance.ts')) {
  console.log(`win rate, 5 heroes vs 5 foes of party level +0/+1/+2 (${TRIALS} trials per cell)`);
  console.log('level | starter gear (win/HP lost) +0, +1, +2 | geared +0, +1, +2');
  for (const L of [2, 4, 7, 10, 13]) { const f = (g: boolean) => [0, 1, 2].map((d) => { const r = fight(L, d, g); return `${String(Math.round(100 * r.win)).padStart(3)}%/${r.hurt.toFixed(2)}`; }).join('  '); console.log(`L${String(L).padEnd(3)} |                ${f(false)} |        ${f(true)}`); }
}
