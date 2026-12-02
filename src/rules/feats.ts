import type { AbilityId, Content } from '../content/types';
import type { Character } from './types';
import { FEAT_PRIORITY } from './tables';

/** Feats whose effects the engine implements. `tgt` marks feats chosen for a particular weapon (weapon) or skill (skill). */
export interface FeatImpl { id: string; summary: string; tgt?: 'weapon' | 'skill'; pre?: (c: Character, bab: number, ab: Record<AbilityId, number>) => string | null }
const need = (ok: boolean, msg: string) => (ok ? null : msg);
const has = (c: Character, f: string) => c.feats.includes(f);
export const FEATS: Record<string, FeatImpl> = {};
const add = (f: FeatImpl) => { FEATS[f.id] = f; };
add({ id: 'power_attack', summary: 'Trade attack bonus for melee damage (auto-used up to -5).', pre: (c, b, a) => need(a.str >= 13, 'Str 13') });
add({ id: 'cleave', summary: 'A free attack on an adjacent foe when you drop one.', pre: (c, b, a) => need(a.str >= 13 && has(c, 'power_attack'), 'Str 13, Power Attack') });
add({ id: 'weapon_focus', summary: '+1 attack with the chosen weapon.', tgt: 'weapon', pre: (c, b) => need(b >= 1, 'BAB +1') });
add({ id: 'weapon_specialization', summary: '+2 damage with the chosen weapon.', tgt: 'weapon', pre: (c, b) => need(b >= 4 && c.classId === 'fighter' && Object.keys(c.featTargets).some((k) => k.startsWith('weapon_focus')), 'fighter 4, Weapon Focus') });
add({ id: 'improved_critical', summary: 'Doubles the threat range of the chosen weapon.', tgt: 'weapon', pre: (c, b) => need(b >= 8, 'BAB +8') });
add({ id: 'improved_initiative', summary: '+4 initiative.' });
add({ id: 'toughness', summary: '+3 hit points.' });
add({ id: 'dodge', summary: '+1 AC.', pre: (c, b, a) => need(a.dex >= 13, 'Dex 13') });
add({ id: 'point_blank_shot', summary: '+1 attack and damage with ranged weapons within 30 ft.' });
add({ id: 'precise_shot', summary: 'No penalty for shooting into melee.', pre: (c) => need(has(c, 'point_blank_shot'), 'Point Blank Shot') });
add({ id: 'rapid_shot', summary: 'One extra ranged attack when making a full attack (all at -2).', pre: (c, b, a) => need(a.dex >= 13 && has(c, 'point_blank_shot'), 'Dex 13, Point Blank Shot') });
add({ id: 'two_weapon_fighting', summary: 'Reduces two-weapon penalties by 2 (off hand) and 2 (main).', pre: (c, b, a) => need(a.dex >= 15, 'Dex 15') });
add({ id: 'improved_two_weapon_fighting', summary: 'A second off-hand attack at -5.', pre: (c, b, a) => need(a.dex >= 17 && has(c, 'two_weapon_fighting') && b >= 6, 'Dex 17, Two-Weapon Fighting, BAB +6') });
add({ id: 'weapon_finesse', summary: 'Use Dex instead of Str on attacks with light weapons.', pre: (c, b) => need(b >= 1, 'BAB +1') });
add({ id: 'combat_expertise', summary: 'Trade attack bonus for AC (auto-used by cautious fighters).', pre: (c, b, a) => need(a.int >= 13, 'Int 13') });
add({ id: 'great_fortitude', summary: '+2 Fortitude saves.' });
add({ id: 'lightning_reflexes', summary: '+2 Reflex saves.' });
add({ id: 'iron_will', summary: '+2 Will saves.' });
add({ id: 'alertness', summary: '+2 Listen and Spot.' });
add({ id: 'combat_casting', summary: '+4 on concentration checks when casting defensively.' });
add({ id: 'spell_focus', summary: '+1 to the save DC of your spells.' });
add({ id: 'spell_penetration', summary: '+2 on caster level checks to beat spell resistance.' });
add({ id: 'improved_unarmed_strike', summary: 'Unarmed strikes do not provoke attacks of opportunity.' });
add({ id: 'martial_weapon_proficiency', summary: 'Proficiency with all martial weapons.' });
add({ id: 'simple_weapon_proficiency', summary: 'Proficiency with all simple weapons.' });
add({ id: 'armor_proficiency_light', summary: 'Proficiency with light armor.' });
add({ id: 'armor_proficiency_medium', summary: 'Proficiency with medium armor.', pre: (c) => need(has(c, 'armor_proficiency_light') || c.classId !== 'wizard', 'Light Armor Proficiency') });
add({ id: 'armor_proficiency_heavy', summary: 'Proficiency with heavy armor.', pre: (c) => need(has(c, 'armor_proficiency_medium') || ['cleric', 'fighter', 'paladin'].includes(c.classId), 'Medium Armor Proficiency') });
add({ id: 'shield_proficiency', summary: 'Proficiency with shields.' });
add({ id: 'quick_draw', summary: 'Draw a weapon as a free action.', pre: (c, b) => need(b >= 1, 'BAB +1') });
add({ id: 'skill_focus', summary: '+3 on one skill.', tgt: 'skill' });
add({ id: 'stealthy', summary: '+2 Hide and Move Silently.' }); add({ id: 'acrobatic', summary: '+2 Jump and Tumble.' }); add({ id: 'agile', summary: '+2 Balance and Escape Artist.' }); add({ id: 'athletic', summary: '+2 Climb and Swim.' });
add({ id: 'self_sufficient', summary: '+2 Heal and Survival.' }); add({ id: 'persuasive', summary: '+2 Bluff and Intimidate.' }); add({ id: 'negotiator', summary: '+2 Diplomacy and Sense Motive.' }); add({ id: 'investigator', summary: '+2 Gather Information and Search.' });
add({ id: 'diligent', summary: '+2 Appraise and Decipher Script.' }); add({ id: 'nimble_fingers', summary: '+2 Disable Device and Open Lock.' }); add({ id: 'deft_hands', summary: '+2 Sleight of Hand and Use Rope.' }); add({ id: 'magical_aptitude', summary: '+2 Spellcraft and Use Magic Device.' });
add({ id: 'deceitful', summary: '+2 Disguise and Forgery.' }); add({ id: 'animal_affinity', summary: '+2 Handle Animal and Ride.' });
export const SKILL_FEATS: Record<string, [string, string]> = {
  stealthy: ['hide', 'move_silently'], acrobatic: ['jump', 'tumble'], agile: ['balance', 'escape_artist'], athletic: ['climb', 'swim'], self_sufficient: ['heal', 'survival'], persuasive: ['bluff', 'intimidate'], negotiator: ['diplomacy', 'sense_motive'],
  investigator: ['gather_information', 'search'], diligent: ['appraise', 'decipher_script'], nimble_fingers: ['disable_device', 'open_lock'], deft_hands: ['sleight_of_hand', 'use_rope'], magical_aptitude: ['spellcraft', 'use_magic_device'],
  deceitful: ['disguise', 'forgery'], animal_affinity: ['handle_animal', 'ride'], alertness: ['listen', 'spot'],
};
export const hasFeat = (c: Pick<Character, 'feats'>, id: string) => c.feats.includes(id);
export const featTarget = (c: Pick<Character, 'featTargets'>, id: string) => c.featTargets[id];
/** Why a character cannot take a feat now (null if allowed). */
export function featBlock(c: Character, id: string, bab: number, ab: Record<AbilityId, number>, target?: string): string | null {
  const f = FEATS[id]; if (!f) return 'not available'; if (c.feats.includes(id) && !f.tgt) return 'already taken';
  if (f.tgt && target && c.featTargets[id + ':' + target]) return 'already taken for that';
  return f.pre?.(c, bab, ab) ?? null;
}
/** Record a feat (with its weapon or skill target if it has one). featTargets stores `${feat}:${target}` -> target. */
export function addFeat(c: Character, id: string, target?: string) { if (!c.feats.includes(id)) c.feats.push(id); if (target) c.featTargets[`${id}:${target}`] = target; }
export const hasFeatFor = (c: Pick<Character, 'featTargets'>, id: string, target: string) => !!c.featTargets[`${id}:${target}`];
/** Pick the next feat the class prefers that the character can take. */
export function autoFeat(c: Character, bab: number, ab: Record<AbilityId, number>, weaponId: string | undefined, content: Content): { id: string; target?: string } | null {
  const order = [...(FEAT_PRIORITY[c.classId] ?? []), 'alertness', 'toughness', 'great_fortitude', 'iron_will', 'lightning_reflexes', 'improved_initiative', 'dodge'];
  const cls = content.classes[c.classId];
  for (const id of order) {
    const f = FEATS[id]; if (!f) continue;
    if (id === 'martial_weapon_proficiency' && cls.prof.weapons.includes('martial')) continue;
    if (['point_blank_shot', 'precise_shot', 'rapid_shot'].includes(id) && c.style && c.style !== 'ranged') continue;
    if (id === 'two_weapon_fighting' && c.style !== 'dual') continue;
    if (id === 'cleave' && c.style === 'ranged') continue; if (id === 'power_attack' && c.style === 'ranged') continue;
    const tgt = f.tgt === 'weapon' ? weaponId : f.tgt === 'skill' ? 'spot' : undefined; if (f.tgt && !tgt) continue;
    if (featBlock(c, id, bab, ab, tgt)) continue; return { id, target: tgt };
  }
  return null;
}
