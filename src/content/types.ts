// Content types for the d20 SRD 3.5 ruleset (Open Game Content, OGL 1.0a; see docs/OGL.md).
export type AbilityId = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITY_IDS: AbilityId[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const ABILITY_NAME: Record<AbilityId, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
export type BiomeId = 'forest' | 'swamp' | 'mountain' | 'desert' | 'tundra' | 'river' | 'lake' | 'ocean' | 'plains';
/** Broad creature grouping used for sprites, quest templates and loot bias (derived from the SRD creature type). */
export type Genotype = 'beast' | 'humanoid' | 'undead' | 'dragonkin' | 'vermin' | 'giant' | 'aberration' | 'spirit' | 'plant' | 'construct';
export type SaveId = 'fort' | 'ref' | 'will';
export type DamageType = 'acid' | 'cold' | 'electricity' | 'fire' | 'sonic' | 'force' | 'negative' | 'positive' | 'physical';

export interface Race { id: string; name: string; size: 'Small' | 'Medium'; speed: number; abilityMods: Partial<Record<AbilityId, number>>; sprite: string; vision: 'normal' | 'lowlight' | 'darkvision'; traits: string[];
  bonusFeat?: number; bonusSkillPerLevel?: number; armorSlowing?: boolean; immune?: string[]; saveBonus?: { vs: string; all: number }[]; attackVs?: { tag: string; bonus: number }[]; dodgeVs?: { tag: string; bonus: number }[];
  skillBonus?: Record<string, number>; weaponProf?: string[]; thrownBonus?: number }
export interface Skill { id: string; name: string; ability: AbilityId; trainedOnly: boolean; acp: boolean }
export interface ClassProf { weapons: string[]; armor: string[]; shields: boolean; towerShield: boolean; nonMetal?: boolean; woodenShieldsOnly?: boolean }
export interface ClassDef { id: string; name: string; hd: number; skillPoints: number; classSkills: string[]; bab: number[]; babFull: string[]; fort: number[]; ref: number[]; will: number[]; special: string[];
  spellsPerDay: (number | null)[][] | null; spellsKnown: (number | null)[][] | null; profText: string; prof: ClassProf; casting?: { type: 'arcane' | 'divine'; ability: AbilityId; style: 'prepared' | 'spontaneous' } }
export interface Feat { id: string; name: string; types: string[]; prereq: string; benefit: string; special: string }
export interface SpellDef { id: string; name: string; school: string; levels: Record<string, number>; components: string; castTime: string; range: string; target: string; duration: string; save: string; sr: string; text: string }
export interface Weapon { id: string; name: string; category: 'simple' | 'martial' | 'exotic'; type: 'melee' | 'ranged'; hands: 'light' | 'onehanded' | 'twohanded' | 'ranged'; cost: number; dmgS: string | null; dmgM: string | null; critRange: number; critMult: number; range: number; weight: string; dtype: 'S' | 'P' | 'B' | 'M'; dtypeText: string; reach: boolean; double: boolean; nonlethal: boolean }
export interface Armor { id: string; name: string; kind: 'light' | 'medium' | 'heavy' | 'shield'; cost: number; ac: number; maxDex: number; acp: number; spellFail: number; speed30: number; speed20: number; weight: string }
export interface Good { id: string; name: string; cost: number; weight: string }
export type ArmorSlot = 'helm' | 'torso' | 'gloves' | 'legs' | 'boots';
export type TrinketSlot = 'belt' | 'neck' | 'ring' | 'cloak';
export interface MagicItemDef { id: string; name: string; kind: 'weaponEnh' | 'armorEnh' | 'shieldEnh' | 'deflection' | 'resistance' | 'naturalArmor' | 'ability' | 'potionHeal' | 'skill' | 'speed' | 'weaponMat'; bonus?: number; skill?: string; material?: 'silver' | 'cold_iron' | 'adamantine'; slot?: string; ability?: AbilityId; heal?: string; price: number; tier: 'minor' | 'medium' | 'major' }

/** What a weapon, armor or shield special ability does (interpreted by src/rules/specials.ts and combat.ts). */
export type SpecialFx =
  | { t: 'energy'; type: 'acid' | 'cold' | 'electricity' | 'fire' | 'sonic'; dice: string; burst?: string }
  | { t: 'bane'; type: string; sub?: string }
  | { t: 'align'; as: 'good' | 'evil' | 'lawful' | 'chaotic'; vs: 'good' | 'evil' | 'lawful' | 'chaotic'; dice: string }
  | { t: 'thundering' } | { t: 'keen' } | { t: 'ghost' } | { t: 'defending' } | { t: 'cleaving' } | { t: 'vicious' } | { t: 'wounding' } | { t: 'disruption'; dc: number } | { t: 'speed' } | { t: 'brilliant' } | { t: 'vorpal' } | { t: 'distance' } | { t: 'seeking' }
  | { t: 'withering'; dc: number }
  | { t: 'fortify'; pct: number } | { t: 'sr'; sr: number } | { t: 'resist'; type: string; amount: number } | { t: 'skill'; skill: string; bonus: number } | { t: 'dr'; amount: number; bypass: string } | { t: 'deflect' };
/** A special ability: it adds `eq` to the item's bonus for pricing (bonus squared times 2,000 gp for weapons, 1,000 gp for armor) and/or a flat price. `w` holds the SRD random-generation weights (minor, medium, major). */
export interface SpecialDef { id: string; name: string; applies: 'melee' | 'ranged' | 'weapon' | 'armor' | 'shield' | 'armorShield'; eq: number; flat?: number; group: string; dtype?: string[]; w: { melee?: number[]; ranged?: number[]; armor?: number[] }; fx: SpecialFx; text: string }
/** Wands, staffs and rods. A wand holds one spell, a staff several (each costing charges), a rod has a unique power. */
export interface ActivatedDef {
  id: string; name: string; form: 'wand' | 'staff' | 'rod'; price: number; cl: number; /** spell level (wands) */ level?: number; spell?: string; charges?: number; w: number[];
  spells?: { spell: string; charges: number; level?: number }[]; weapon?: { base: string; enchant: number; specials?: string[] }; init?: number; text?: string;
  rod?: { kind: 'meta'; meta: 'empower' | 'extend' | 'maximize' | 'quicken'; maxLevel: number; perDay: number } | { kind: 'powers'; powers: string[] } | { kind: 'wonder' };
}
export interface MonsterAttack { name: string; enchant?: number; count: number; bonuses: number[]; kind: 'melee' | 'ranged'; touch: boolean; dice: string | null; mod: number; critRange: number; critMult: number; extra: string; auto?: boolean }
export interface Monster {
  id: string; name: string; size: string; type: string; genotype: Genotype; subtypes: string[]; hd: number; die: number; hdBonus: number; hp: number; init: number;
  speed: { land: number; fly: number; swim: number; burrow: number; climb: number }; ac: number; touch: number; flat: number; natural: number; bab: number; grapple: number;
  attack: MonsterAttack[]; fullAttack: MonsterAttack[]; reach: number; specialAttacks: string; specialQualities: string;
  saves: { fort?: number; ref?: number; will?: number }; abilities: Partial<Record<AbilityId, number | null>>; skills: Record<string, number>; feats: string; environmentText: string;
  env: { biomes: string[]; underground: boolean; aquatic: boolean; planar: boolean }; organization: string; cr: number; treasure: string; alignment: string; advancement: string;
  dr: { amount: number; bypass: string } | null; sr: number; regen: number; fastHeal: number; resist: Record<string, number>; immune: string[]; tags: string[];
  /** true dragons: breath weapon (damage dice, save DC, element, shape) and frightful presence DC */ breath?: { dice: string; dc: number; el: string; shape: 'cone' | 'line' } | null; frightDc?: number | null;
  // normalized by the loader
  biomes: BiomeId[]; underground: boolean; habitat: 'land' | 'water' | 'air'; color: string; eligible: boolean;
  /** Set on generated variants: the creature this was built from, its rank, and a power multiplier for challenge ratings. */ base?: string; rank?: 'alpha' | 'boss' | 'area' | 'region'; powerMult?: number; extraHd?: number }
export interface StructureDef { id: string; name: string; kind: 'settlement' | 'haven' | 'site' | 'dock'; tier: number; services: string[]; biomes: BiomeId[]; weight: number; color: string }
export interface StageTemplate { kind: string; site: string; monster: 'boss' | 'minions' | 'none'; genotype?: Genotype; item?: string; text: string; reveal: string }
export interface QuestTemplate { id: string; title: string; weight: number; minLevel: number; tropes: string[]; sources: string[]; rewardMult: number; summary: string; stages: StageTemplate[] }
export interface TreasureTable { r: [number, number]; v: string }
export interface TreasureDef {
  perEncounter: Record<string, number>; levels: Record<string, { coins: TreasureTable[]; goods: TreasureTable[]; items: TreasureTable[] }>;
  gems: { r: [number, number]; value: string; avg: number; examples: string }[]; art: { r: [number, number]; value: string; avg: number; examples: string }[]; mundane: { cat: string; r: [number, number]; text: string }[];
}
export interface NamesDef { first: Record<string, string[]>; last: string[]; placeA: string[]; placeB: string[]; tavern: string[]; villain: string[] }
export interface PackManifest { id: string; name: string; version: string; priority: number }

export interface Content {
  packs: PackManifest[];
  races: Record<string, Race>; classes: Record<string, ClassDef>; skills: Record<string, Skill>; feats: Record<string, Feat>; spells: Record<string, SpellDef>;
  weapons: Record<string, Weapon>; armor: Record<string, Armor>; goods: Record<string, Good>; magicItems: Record<string, MagicItemDef>; monsters: Record<string, Monster>; specials: Record<string, SpecialDef>; activated: Record<string, ActivatedDef>;
  structures: Record<string, StructureDef>; quests: Record<string, QuestTemplate>; treasure: TreasureDef; names: NamesDef;
}
