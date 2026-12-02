// Combat balance matrix: win rate of a 5-member party (warrior, rogue, wizard, animist, champion) against the SAME NUMBER of foes
// at party level +0/+1/+2, with starter gear vs level-appropriate ("reasonably geared") equipment.  Usage: npm run balance [trials]
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Battle } from '../src/rules/combat';
import { Rng } from '../src/core/rng';
import { assignByPriority, autoDevelop, createCharacter, derive, finalizeCharacter, rollStatArray } from '../src/rules/character';
import { makeGear, startingKit } from '../src/rules/items';
import type { Character, EquipSlot } from '../src/rules/types';
import type { Content } from '../src/content/types';

const content = loadNodeContent(); const TRIALS = +(process.argv[2] ?? 30);
const VOCS = ['warrior', 'rogue', 'wizard', 'animist', 'champion'];
const KINS: Record<string, string> = { warrior: 'man', rogue: 'halfling', wizard: 'duskelf', animist: 'wildfolk', champion: 'highman' };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Best affix for a stat among those unlocked at this treasure value and slot. */
function bestAffix(c: Content, cat: string[], tv: number, stat: string): string[] {
  const pool = c.items.affixes.filter((a) => a.minTV <= tv && a.mods[stat] && a.slots.some((s) => cat.includes(s))); pool.sort((a, b) => (b.mods[stat] ?? 0) - (a.mods[stat] ?? 0)); return pool[0] ? [pool[0].id] : [];
}
/** What a party that has been looting and shopping at this level would plausibly wear. */
export function gearUp(c: Content, ch: Character, level: number, rng: Rng) {
  const tv = clamp(Math.ceil(level / 3), 1, 5); const q = level >= 9 ? 'superb' : level >= 4 ? 'high' : 'standard'; const heavy = ['warrior', 'champion'].includes(ch.vocationId); const caster = ['wizard', 'animist', 'sage'].includes(ch.vocationId);
  const pick = (heavyId: string[], medId: string[], lightId: string[]) => { const list = caster ? lightId : heavy ? heavyId : medId; return list[clamp(Math.floor(((level - 1) / 13) * list.length * 1.05), 0, list.length - 1)]; };
  const torso = pick(['chainshirt', 'chainmail', 'breastplate', 'banded', 'halfplate', 'fullplate'], ['leather', 'reinforced', 'chainshirt', 'lamellar'], ['furs', 'leather', 'boiled']);
  const wear = (id: string, extra: string[] = []) => { const it = makeGear(c, rng, 'armor', id, q, extra); ch.equip[it.slot as EquipSlot] = it; };
  const defA = (cat: string) => bestAffix(c, ['armor', cat], tv, 'def');
  wear(torso, defA('torso'));
  if (level >= 2) wear(caster ? 'leather_cap' : 'metal_helm', []); if (level >= 7 && heavy) wear('full_helm', defA('helm'));
  if (level >= 3) wear(caster ? 'leather_gloves' : level >= 8 && heavy ? 'gauntlets' : 'bracers', []);
  if (level >= 4) wear(caster ? 'leather_chausses' : level >= 7 ? 'plate_greaves' : 'chain_chausses', []); if (level >= 5) wear(caster ? 'leather_boots' : level >= 9 && heavy ? 'sabatons' : 'mail_boots', []);
  if (ch.equip.main) { const base = ch.equip.main.baseId; ch.equip.main = makeGear(c, rng, 'weapon', base, q, bestAffix(c, ['weapon'], tv, 'cmb')); }
  if (ch.equip.off?.kind === 'shield') ch.equip.off = makeGear(c, rng, 'shield', level >= 10 ? 'towershield' : level >= 5 ? 'kiteshield' : 'roundshield', q, bestAffix(c, ['shield', 'armor'], tv, 'def'));
  else if (ch.equip.off?.kind === 'weapon') ch.equip.off = makeGear(c, rng, 'weapon', ch.equip.off.baseId, q, bestAffix(c, ['weapon'], tv, 'cmb'));
  // trinkets: a cloak, a belt and rings, as treasure allows
  const tri = (slot: EquipSlot, base: string, stat: string, cat: string) => { const ids = bestAffix(c, [cat, 'trinket'], tv, stat); const it = { ...makeGearTrinket(c, rng, base, ids) }; ch.equip[slot] = it; };
  if (level >= 3) tri('cloak', 'cloak', 'def', 'cloak'); if (level >= 4) tri('belt', 'belt', 'hp', 'belt'); if (level >= 6) tri('ring1', 'ring', 'tsr', 'ring'); if (level >= 8) tri('ring2', 'signet', 'wsr', 'ring'); if (level >= 9) tri('neck', 'amulet', caster ? 'mp' : 'hp', 'neck');
}
import { makeTrinket } from '../src/rules/items';
const makeGearTrinket = (c: Content, rng: Rng, base: string, ids: string[]) => makeTrinket(c, rng, base, ids);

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
