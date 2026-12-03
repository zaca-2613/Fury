import type { BiomeId, Content, Monster } from '../content/types';
import type { Party } from '../rules/types';
import { skillBonus } from '../rules/character';
import { challenge, type Challenge } from '../rules/challenge';
import { d, nd } from '../rules/dice';
import type { Rng } from '../core/rng';

// Perception detail tiers: the best Spot/Listen modifier in the party needed for each level of knowledge about an encounter.
export const TIER_AT = [0, 5, 10, 18, 26];
export const tierFor = (p: number) => TIER_AT.reduce((t, need, i) => (p >= need ? i : t), 0);
export const nextTierAt = (p: number) => TIER_AT.find((n) => n > p);

const alive = (party: Party) => party.members.filter((m) => m.alive);
/** Best Spot or Listen modifier among living members (Spot/Listen include any armor check penalty the skill takes). */
export function partyPerception(party: Party, c: Content): number {
  const v = alive(party).map((m) => Math.max(skillBonus(m, 'spot', c), skillBonus(m, 'listen', c))); return v.length ? Math.max(...v) : 0;
}
/** Group stealth: halfway between the worst member and the average (Hide and Move Silently, each with armor check penalties). */
export function partyStealth(party: Party, c: Content): number {
  const v = alive(party).map((m) => (skillBonus(m, 'hide', c) + skillBonus(m, 'move_silently', c)) / 2); if (!v.length) return 0;
  return Math.round((Math.min(...v) + v.reduce((a, b) => a + b, 0) / v.length) / 2);
}
/** SRD wilderness encounter distances (feet): dice and multiplier by terrain. */
const TERRAIN_DIST: Record<BiomeId, [number, number, number]> = { plains: [6, 6, 40], desert: [6, 6, 20], tundra: [6, 6, 20], mountain: [4, 10, 10], river: [2, 8, 20], lake: [6, 6, 20], ocean: [6, 6, 40], swamp: [2, 8, 10], forest: [3, 6, 10] };
/** How far away (feet) the party notices the encounter: the terrain's encounter distance, stretched or shrunk by Spot/Listen. */
export function detectDistance(biome: BiomeId, perception: number, foes: Monster[], rng: Rng, night = false): number {
  const [n, s, mult] = TERRAIN_DIST[biome]; const base = nd(n, s, rng) * mult; let dist = base * Math.max(0.4, 0.6 + 0.07 * perception);
  if (foes.some((f) => f.tags.includes('ambusher'))) dist *= 0.5; if (night) dist *= 0.5; return Math.max(10, Math.round(dist / 5) * 5);
}
/** What the foes can notice: their own Spot or Listen, or a guess from Hit Dice and Wisdom. */
export function foeAwareness(foes: Monster[]): number {
  return Math.max(0, ...foes.map((f) => Math.max(f.skills.spot ?? -99, f.skills.listen ?? -99, Math.floor(f.hd / 2) + Math.floor(((f.abilities.wis ?? 10) - 10) / 2)))) + (foes.some((f) => f.tags.includes('ambusher')) ? 4 : 0);
}
/** Chance to slip away unnoticed: opposed d20 rolls of group stealth against the foes' awareness (the SRD's Hide vs Spot), easier from far away, harder against many eyes. */
export function evadeChance(dist: number, stealth: number, foes: Monster[]): number {
  const p = 0.5 + (stealth - foeAwareness(foes)) / 40 + Math.min(0.3, dist / 1500) - 0.03 * (foes.length - 1);
  return Math.max(0.05, Math.min(0.95, p));
}

const GENO_PLURAL: Record<string, string> = { beast: 'beasts', humanoid: 'humanoids', undead: 'undead', dragonkin: 'dragons', vermin: 'vermin', giant: 'giants', aberration: 'aberrations', spirit: 'spirits and outsiders', plant: 'plant-creatures', construct: 'constructs' };
const sizeWord = (n: number) => (n === 1 ? 'a lone creature' : n <= 3 ? 'a few creatures' : n <= 6 ? 'several creatures' : 'a horde');
export interface Threat { tier: number; challenge: Challenge; headline: string; lines: string[]; hint?: string }
/** What the party can tell about an encounter, based on Perception tier and a CR comparison with the party. */
export function describeThreat(foes: Monster[], partyLevels: number[], perception: number, lore = 0): Threat {
  const t = tierFor(perception + Math.min(6, Math.floor(Math.max(0, lore) / 2))); const ch = challenge(foes, partyLevels); const lines: string[] = [];
  const names = new Map<string, { m: Monster; n: number }>(); for (const f of foes) { const e = names.get(f.id); if (e) e.n++; else names.set(f.id, { m: f, n: 1 }); }
  let headline = 'You sense movement ahead.';
  if (t === 0) lines.push('Your senses are too dull to judge the danger.');
  if (t >= 1) { headline = `Threat: ${ch.label}`; lines.push(`Difficulty for your party: ${ch.label}.`); }
  if (t >= 2) { const gs = [...new Set(foes.map((f) => GENO_PLURAL[f.genotype] ?? f.genotype))]; lines.push(`${sizeWord(foes.length)}: ${gs.join(', ')}.`); if (foes.some((f) => f.rank)) lines.push('A dominant creature leads them.'); }
  if (t >= 3) { const fmt = (c: number) => (c < 1 ? `1/${Math.round(1 / c)}` : String(Math.round(c))); lines.push([...names.values()].map((e) => `${e.n}× ${e.m.name} (CR ${fmt(e.m.cr)})`).join(', ')); }
  if (t >= 4) {
    lines.push(`Encounter level ${ch.cr} against your party level ${ch.avgLevel} (${ch.ratio.toFixed(2)}× your strength).`);
    const traits = new Set<string>(); for (const f of foes) for (const tag of f.tags) traits.add(({ poison: 'poisonous', paralysis: 'paralyzing', breath: 'breath weapon', regeneration: 'regenerates', fastheal: 'fast healing', dr: 'damage reduction', sr: 'spell resistance', improvedgrab: 'grabs', constrict: 'constricts', drain: 'drains levels', disease: 'carries disease', sneak: 'sneak attacks', spells: 'spell-like abilities', fear: 'frightening', charm: 'charms', flying: 'flies', leader: 'has a leader', alpha: 'alpha', boss: 'boss', ambusher: 'ambusher', pack: 'pack hunters', swarm: 'swarms' } as Record<string, string>)[tag] ?? tag);
    if (traits.size) lines.push(`Traits: ${[...traits].join(', ')}.`);
    lines.push(`Total HP about ${foes.reduce((s, f) => s + f.hp, 0)}, best AC ${Math.max(...foes.map((f) => f.ac))}.`);
  }
  const next = nextTierAt(perception); const hint = next ? `Spot/Listen +${perception}: reach +${next} to learn more.` : undefined;
  return { tier: t, challenge: ch, headline, lines, hint };
}
void d;
