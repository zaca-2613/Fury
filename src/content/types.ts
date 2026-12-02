export type StatId = 'brn' | 'swi' | 'for' | 'wit' | 'wsd' | 'bea';
export const STAT_IDS: StatId[] = ['brn', 'swi', 'for', 'wit', 'wsd', 'bea'];
export type BiomeId = 'forest' | 'swamp' | 'mountain' | 'desert' | 'tundra' | 'river' | 'lake' | 'ocean' | 'plains';
export type Genotype = 'beast' | 'humanoid' | 'undead' | 'dragonkin' | 'vermin' | 'giant' | 'aberration' | 'spirit' | 'plant' | 'construct';
export type DamageType = 'cut' | 'pierce' | 'impact' | 'fire' | 'cold' | 'grapple';
export type ArmorType = 'NA' | 'LA' | 'MA' | 'HA';
export type AttackTable = 'edged' | 'blunt' | 'missile' | 'unarmed' | 'bolt' | 'area';

export interface Kin { id: string; name: string; stats: Record<StatId, number>; hp: number; mp: number; tsr: number; wsr: number; bonusPoints: number; wealthLevel: number; look: { skin: string; hair: string; scale: number }; size: string }
export interface Culture { id: string; name: string; description: string; skillRanks: Record<string, number>; spellLoreRanks: number; wealthLevel: number }
export interface Skill { id: string; name: string; category: string; stat: StatId | null }
export interface Vocation { id: string; name: string; dp: Record<string, number>; mpGain: number; bonuses: Record<string, number>; choiceBonuses: number[]; lores: string[]; loreBonus: number; role: string; magic: boolean; desc: string }
export interface Weapon { id: string; name: string; hands: 1 | 2; skill: string; clumsy: number; length: string; table: AttackTable; max: number; crit: DamageType; alt: string; range: number; qualities: string[] }
export type ArmorSlot = 'helm' | 'torso' | 'gloves' | 'legs' | 'boots';
export type TrinketSlot = 'belt' | 'neck' | 'ring' | 'cloak';
export interface Armor { id: string; name: string; slot: ArmorSlot | 'shield'; armorType: ArmorType; qualities: string[]; maxSwi: number; movePenalty: number; cmbPenalty: number; percPenalty: number; meleeDef: number; missileDef: number; price: number }
export interface MonsterAttack { name: string; table: AttackTable; max: number; crit: DamageType }
export interface Monster { id: string; name: string; genotype: Genotype; level: number; hp: number; def: number; armorType: ArmorType; cmb: number; attacks: MonsterAttack[]; tsr: number; wsr: number; biomes: BiomeId[]; habitat: 'land' | 'water' | 'air'; color: string; tags: string[]; heroic: boolean; epic: boolean; treasure: number; move: number;
  /** Set on generated variants: the creature this was built from, its rank, and an extra power multiplier for challenge ratings. */ base?: string; rank?: 'alpha' | 'boss' | 'area' | 'region'; powerMult?: number }
export interface LoreDef { id: string; name: string; stat: string; category: 'vocational' | 'common' | 'kin'; desc: string; origin: string }
export type SpellEffect =
  | { kind: 'bolt' | 'area'; dmgType: DamageType; max: number; /** per-spell damage tuning on top of the weave curve */ mult?: number }
  | { kind: 'heal'; dice: [number, number]; cure: string[] }
  | { kind: 'cure'; cure: string[] }
  | { kind: 'revive'; hpPct: number }
  | { kind: 'buff' | 'debuff'; stat: string; amount: number; rounds: number }
  | { kind: 'condition'; cond: string; rounds: number }
  | { kind: 'utility'; tag: string; value: number };
export interface Spell { id: string; lore: string; weave: number; name: string; mp: number; target: 'self' | 'ally' | 'allies' | 'enemy' | 'enemies'; save: boolean; effect: SpellEffect; desc: string }
export interface StructureDef { id: string; name: string; kind: 'settlement' | 'haven' | 'site' | 'dock'; tier: number; services: string[]; biomes: BiomeId[]; weight: number; color: string }
export interface StageTemplate { kind: string; site: string; monster: 'boss' | 'minions' | 'none'; genotype?: Genotype; item?: string; text: string; reveal: string }
export interface QuestTemplate { id: string; title: string; weight: number; minLevel: number; tropes: string[]; sources: string[]; rewardMult: number; summary: string; stages: StageTemplate[] }
export interface ItemsDef {
  qualities: { id: string; name: string; tv: number; weight: number; cmb: number; def: number; valueMult: number }[];
  affixes: { id: string; kind: 'prefix' | 'suffix'; name: string; slots: string[]; minTV: number; mods: Record<string, number> }[];
  trinkets: { id: string; name: string; slot: TrinketSlot }[];
  loot: LootDef;
  consumables: { id: string; name: string; kind: string; tv: number; price: number; heal?: number; cure?: string; mp?: number }[];
  trade: { id: string; name: string; tv: number; gold: [number, number] }[];
  wealthLevelGold: Record<string, number>;
  tvByLevel: number[][];
}
export interface LootDef {
  categoryWeights: Record<string, number>; gearChanceBase: number; gearChancePerTV: number; extraRollTV: number; magicChanceByTV: number[]; trinketAlwaysMagic: boolean;
  maxAffixesByTV: number[]; consumableChance: number; tradeLowerTVChance: number; genotypeBias: Record<string, Record<string, number>>;
  /** party-aware drops: chance a gear roll targets a slot the party is behind in, how strongly need counts, and class preferences */ smart: { chance: number; needWeight: number; casterShield: number; casterWeapon: number; skillWeight: number };
  /** how many gear rolls a fight gives (more foes, harder fights and ranked leaders give more) and the chance of each */ rolls: { chanceBase: number; chancePerTier: number; chancePerRatio: number; minChance: number; maxChance: number; perFoes: number; rankRolls: Record<string, number>; rankGuaranteed: boolean };
}
export interface NamesDef { first: Record<string, string[]>; last: string[]; placeA: string[]; placeB: string[]; tavern: string[]; villain: string[] }
export interface PackManifest { id: string; name: string; version: string; priority: number }

export interface Content {
  packs: PackManifest[];
  kins: Record<string, Kin>; cultures: Record<string, Culture>; skills: Record<string, Skill>; vocations: Record<string, Vocation>;
  weapons: Record<string, Weapon>; armor: Record<string, Armor>; monsters: Record<string, Monster>;
  lores: Record<string, LoreDef>; spells: Record<string, Spell>; structures: Record<string, StructureDef>; quests: Record<string, QuestTemplate>;
  items: ItemsDef; names: NamesDef;
}
