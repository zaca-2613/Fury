import type { AbilityId } from '../content/types';
/** XP needed to reach a level (SRD character advancement: 1,000 / 3,000 / 6,000 / 10,000 ...). */
export const xpFor = (level: number) => 500 * level * (level - 1);
export const MAX_LEVEL = 20;
/** Bonus spell slots from a high casting ability for spell level L (SRD Ability Modifiers and Bonus Spells table). */
export const bonusSlots = (abilityMod: number, spellLevel: number) => (spellLevel <= 0 || abilityMod < spellLevel ? 0 : Math.floor((abilityMod - spellLevel) / 4) + 1);
/** Point buy (the DMG's costs; the SRD does not list them). */
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 6, 15: 8, 16: 10, 17: 13, 18: 16 };
export const POINT_BUY_TOTAL = 25;
export const pointsSpent = (a: Record<AbilityId, number>) => (Object.values(a) as number[]).reduce((s, v) => s + (POINT_COST[v] ?? 99), 0);
/** Weapon damage steps by size: our creatures are Small or Medium, so the SRD has a Small and a Medium column. */
export const SIZE_AC: Record<string, number> = { Fine: 8, Diminutive: 4, Tiny: 2, Small: 1, Medium: 0, Large: -1, Huge: -2, Gargantuan: -4, Colossal: -8 };
/** Ability score priority per class when assigning rolled scores (highest first). */
export const ABILITY_PRIORITY: Record<string, AbilityId[]> = {
  barbarian: ['str', 'con', 'dex', 'wis', 'cha', 'int'], bard: ['cha', 'dex', 'con', 'int', 'wis', 'str'], cleric: ['wis', 'con', 'str', 'cha', 'dex', 'int'], druid: ['wis', 'con', 'dex', 'int', 'str', 'cha'],
  fighter: ['str', 'con', 'dex', 'wis', 'cha', 'int'], monk: ['wis', 'dex', 'str', 'con', 'cha', 'int'], paladin: ['str', 'cha', 'con', 'wis', 'dex', 'int'], ranger: ['dex', 'str', 'con', 'wis', 'int', 'cha'],
  rogue: ['dex', 'int', 'con', 'wis', 'cha', 'str'], sorcerer: ['cha', 'dex', 'con', 'wis', 'int', 'str'], wizard: ['int', 'dex', 'con', 'wis', 'cha', 'str'],
};
/** Skills each class prefers when points are spent automatically (companions, recruits and level-ups). */
export const SKILL_PRIORITY: Record<string, string[]> = {
  barbarian: ['survival', 'climb', 'jump', 'listen', 'swim', 'intimidate', 'ride'], bard: ['perform', 'diplomacy', 'spellcraft', 'concentration', 'bluff', 'sense_motive', 'tumble', 'spot', 'listen', 'knowledge'],
  cleric: ['concentration', 'heal', 'spellcraft', 'diplomacy', 'knowledge', 'sense_motive'], druid: ['concentration', 'survival', 'heal', 'handle_animal', 'spellcraft', 'spot', 'listen', 'knowledge'],
  fighter: ['climb', 'jump', 'ride', 'swim', 'intimidate', 'survival', 'handle_animal'], monk: ['tumble', 'hide', 'move_silently', 'spot', 'listen', 'balance', 'jump', 'climb', 'sense_motive'],
  paladin: ['diplomacy', 'heal', 'ride', 'sense_motive', 'concentration', 'knowledge', 'handle_animal'], ranger: ['survival', 'hide', 'move_silently', 'spot', 'listen', 'search', 'climb', 'swim', 'heal', 'handle_animal'],
  rogue: ['hide', 'move_silently', 'spot', 'listen', 'search', 'open_lock', 'disable_device', 'tumble', 'climb', 'bluff', 'sense_motive', 'diplomacy', 'gather_information', 'sleight_of_hand'],
  sorcerer: ['concentration', 'spellcraft', 'spot', 'listen', 'bluff', 'knowledge'], wizard: ['concentration', 'spellcraft', 'knowledge', 'spot', 'listen', 'decipher_script', 'search'],
};
/** Feats each class prefers, in order (only those with implemented effects). */
export const FEAT_PRIORITY: Record<string, string[]> = {
  barbarian: ['power_attack', 'toughness', 'improved_initiative', 'cleave', 'weapon_focus', 'great_fortitude', 'improved_critical', 'weapon_specialization', 'dodge', 'alertness'],
  bard: ['combat_casting', 'weapon_finesse', 'dodge', 'spell_focus', 'toughness', 'improved_initiative', 'alertness', 'lightning_reflexes', 'iron_will'],
  cleric: ['combat_casting', 'toughness', 'power_attack', 'spell_focus', 'great_fortitude', 'improved_initiative', 'iron_will', 'martial_weapon_proficiency', 'cleave'],
  druid: ['combat_casting', 'spell_focus', 'toughness', 'iron_will', 'great_fortitude', 'alertness', 'lightning_reflexes', 'improved_initiative'],
  fighter: ['power_attack', 'weapon_focus', 'cleave', 'improved_initiative', 'weapon_specialization', 'improved_critical', 'toughness', 'dodge', 'great_fortitude', 'point_blank_shot', 'precise_shot', 'rapid_shot', 'iron_will', 'lightning_reflexes'],
  monk: ['improved_initiative', 'dodge', 'toughness', 'weapon_focus', 'great_fortitude', 'iron_will', 'lightning_reflexes', 'alertness', 'improved_critical'],
  paladin: ['power_attack', 'toughness', 'weapon_focus', 'cleave', 'great_fortitude', 'iron_will', 'improved_critical', 'dodge', 'combat_casting'],
  ranger: ['point_blank_shot', 'precise_shot', 'rapid_shot', 'weapon_focus', 'toughness', 'alertness', 'improved_initiative', 'great_fortitude', 'improved_critical', 'dodge', 'lightning_reflexes'],
  rogue: ['weapon_finesse', 'weapon_focus', 'improved_initiative', 'dodge', 'alertness', 'toughness', 'lightning_reflexes', 'improved_critical', 'point_blank_shot', 'precise_shot', 'iron_will', 'great_fortitude'],
  sorcerer: ['combat_casting', 'spell_focus', 'toughness', 'improved_initiative', 'alertness', 'iron_will', 'lightning_reflexes', 'great_fortitude', 'spell_penetration'],
  wizard: ['combat_casting', 'spell_focus', 'toughness', 'improved_initiative', 'alertness', 'iron_will', 'lightning_reflexes', 'great_fortitude', 'spell_penetration'],
};
export const FIGHTER_BONUS_LEVELS = (level: number) => (level >= 1 ? 1 : 0) + Math.floor(level / 2);
