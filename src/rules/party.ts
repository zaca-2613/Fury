import type { Character, Item, Party } from './types';
import type { AbilityId, Content } from '../content/types';
import { Rng } from '../core/rng';
import { assignByPriority, createCharacter, derive, rollAbilityArray, setLevel } from './character';
import { startingKit, defaultStyle } from './items';
import { autoEquip } from './gear';

const RACE_FOR_CLASS: Record<string, string[]> = { barbarian: ['half_orc', 'human', 'dwarf'], bard: ['half_elf', 'human', 'halfling'], cleric: ['human', 'dwarf', 'half_orc'], druid: ['elf', 'human', 'gnome'], fighter: ['human', 'dwarf', 'half_orc'], monk: ['human', 'half_elf', 'elf'],
  paladin: ['human', 'dwarf', 'half_elf'], ranger: ['elf', 'human', 'half_elf'], rogue: ['halfling', 'human', 'elf', 'half_elf'], sorcerer: ['gnome', 'human', 'half_elf'], wizard: ['elf', 'human', 'gnome'] };
export const ACCENTS = ['#c33a3a', '#3aa65a', '#3a6ac3', '#c8882a', '#9a4ac3', '#0aa', '#c36'];
export function autoCharacter(content: Content, rng: Rng, o: { name: string; classId: string; raceId?: string; level?: number; id: string; style?: Character['style'] }, party?: Party): Character {
  const raceId = o.raceId ?? rng.pick(RACE_FOR_CLASS[o.classId]); const abil = assignByPriority(rollAbilityArray(rng), o.classId) as Record<AbilityId, number>;
  const style = o.style ?? defaultStyle(o.classId); const c = createCharacter({ name: o.name, raceId, classId: o.classId, abilities: abil, style, portrait: { accent: rng.pick(ACCENTS) } }, content, o.id);
  if (party) { startingKit(content, rng, c, party); } if (o.level && o.level > 1) setLevel(c, o.level, content); c.hp = derive(c, content).hpMax; return c;
}
export function levelWealth(content: Content, level: number): number { let t = 0; for (let l = 1; l < level; l++) t += 13.3 * (content.treasure.perEncounter[String(l)] ?? 300) / 4; return t; }
/** A ready party at a given level, geared from level-appropriate wealth (used by simulators and the dev panel). */
export function makeParty(content: Content, rng: Rng, classes: string[], level: number): Party {
  const party: Party = { members: [], gold: 0, inventory: [], rations: 6 * classes.length };
  classes.forEach((cl, i) => { const c = autoCharacter(content, rng, { name: `${cl[0].toUpperCase()}${cl.slice(1)}${i + 1}`, classId: cl, level, id: `pc${i + 1}` }, party); party.members.push(c); });
  void levelWealth; return party;
}
export const STANDARD_PARTY = ['fighter', 'cleric', 'rogue', 'wizard', 'ranger'];
export type { Item };
