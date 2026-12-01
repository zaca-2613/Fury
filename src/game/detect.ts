import type { BiomeId, Content, Monster } from '../content/types';
import type { Party } from '../rules/types';
import { derive, skillBonus } from '../rules/character';
import { challenge, type Challenge } from '../rules/challenge';
import type { Rng } from '../core/rng';

// Perception detail tiers: effective party Perception bonus needed for each level of knowledge about an encounter.
export const TIER_AT = [0, 15, 35, 60, 90];
export const tierFor = (p: number) => TIER_AT.reduce((t, need, i) => (p >= need ? i : t), 0);
export const nextTierAt = (p: number) => TIER_AT.find((n) => n > p);

const alive = (party: Party) => party.members.filter((m) => m.alive);
/** Best Perception among living members (helmets cost Perception, per the SRD armor table). */
export function partyPerception(party: Party, c: Content): number {
  const v = alive(party).map((m) => skillBonus(m, 'perception', c) - derive(m, c).percPenalty); return v.length ? Math.max(...v) : 0;
}
/** Group stealth: halfway between the worst and the average member (armor movement penalty applies, as in the SRD). */
export function partyStealth(party: Party, c: Content): number {
  const v = alive(party).map((m) => skillBonus(m, 'stealth', c) - derive(m, c).movePenalty); if (!v.length) return 0;
  return Math.round((Math.min(...v) + v.reduce((a, b) => a + b, 0) / v.length) / 2);
}
const OPENNESS: Record<BiomeId, number> = { plains: 1.5, desert: 1.6, tundra: 1.5, mountain: 1.1, river: 1.2, lake: 1.3, ocean: 1.5, swamp: 0.7, forest: 0.6 };
/** How far away (metres) the party notices the encounter. */
export function detectDistance(biome: BiomeId, perception: number, foes: Monster[], rng: Rng, night = false): number {
  let d = (25 + 2.5 * Math.max(0, perception)) * OPENNESS[biome] * (0.75 + rng.next() * 0.5);
  if (foes.some((f) => f.tags.includes('ambusher'))) d *= 0.5; if (night) d *= 0.5;
  return Math.max(8, Math.round(d / 5) * 5);
}
export function foeAwareness(foes: Monster[]): number {
  const top = Math.max(0, ...foes.map((f) => f.level)); const geno = foes.map((f) => ({ beast: 10, vermin: 10, undead: -5, construct: -15, spirit: 5, plant: -5 } as Record<string, number>)[f.genotype] ?? 0);
  return top * 4 + Math.max(0, ...geno) + (foes.some((f) => f.tags.includes('ambusher')) ? 10 : 0);
}
/** Chance to slip away unnoticed: farther is easier, better stealth than their awareness is easier, big groups are harder to hide. */
export function evadeChance(dist: number, stealth: number, foes: Monster[]): number {
  const c = 0.1 + 0.5 * Math.min(1, dist / 300) + Math.max(-50, Math.min(100, stealth - foeAwareness(foes))) / 250 - 0.03 * (foes.length - 1);
  return Math.max(0.05, Math.min(0.95, c));
}

const GENO_PLURAL: Record<string, string> = { beast: 'beasts', humanoid: 'humanoids', undead: 'undead', dragonkin: 'dragonkin', vermin: 'vermin', giant: 'giants', aberration: 'aberrations', spirit: 'spirits', plant: 'plant-creatures', construct: 'constructs' };
const sizeWord = (n: number) => (n === 1 ? 'a lone creature' : n <= 3 ? 'a few creatures' : n <= 6 ? 'several creatures' : 'a horde');
export interface Threat { tier: number; challenge: Challenge; headline: string; lines: string[]; hint?: string }
/** What the party can tell about an encounter, based on Perception tier and a CR comparison with the party. */
export function describeThreat(foes: Monster[], partyLevels: number[], perception: number): Threat {
  const t = tierFor(perception); const ch = challenge(foes, partyLevels); const lines: string[] = [];
  const names = new Map<string, { m: Monster; n: number }>(); for (const f of foes) { const e = names.get(f.id); if (e) e.n++; else names.set(f.id, { m: f, n: 1 }); }
  let headline = 'You sense movement ahead.';
  if (t === 0) lines.push('Your senses are too dull to judge the danger.');
  if (t >= 1) { headline = `Threat: ${ch.label}`; lines.push(`Difficulty for your party: ${ch.label}.`); }
  if (t >= 2) { const gs = [...new Set(foes.map((f) => GENO_PLURAL[f.genotype] ?? f.genotype))]; lines.push(`${sizeWord(foes.length)}: ${gs.join(', ')}.`); if (foes.some((f) => f.rank)) lines.push('A dominant creature leads them.'); }
  if (t >= 3) { lines.push([...names.values()].map((e) => `${e.n}× ${e.m.name} (L${e.m.level})`).join(', ')); }
  if (t >= 4) {
    lines.push(`Challenge rating ${ch.cr} against your party level ${ch.avgLevel} (${ch.ratio.toFixed(2)}× your strength).`);
    const traits = new Set<string>(); for (const f of foes) for (const tag of f.tags) traits.add(({ poison: 'poisonous', caster: 'spellcaster', fire: 'fire breath', frost: 'frost breath', regenerates: 'regenerates', incorporeal: 'incorporeal', leader: 'has a leader', alpha: 'alpha', boss: 'boss', ambusher: 'ambusher', pack: 'pack hunters', swarm: 'swarms' } as Record<string, string>)[tag] ?? tag);
    if (traits.size) lines.push(`Traits: ${[...traits].join(', ')}.`);
    lines.push(`Total HP about ${foes.reduce((s, f) => s + f.hp, 0)}, best DEF ${Math.max(...foes.map((f) => f.def))}.`);
  }
  const next = nextTierAt(perception); const hint = next ? `Perception +${perception}: reach +${next} to learn more.` : undefined;
  return { tier: t, challenge: ch, headline, lines, hint };
}
