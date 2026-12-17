import type { AbilityId, ArmorSlot } from '../content/types';
export type EquipSlot = 'main' | 'off' | 'helm' | 'torso' | 'gloves' | 'legs' | 'boots' | 'belt' | 'neck' | 'ring1' | 'ring2' | 'cloak';
export const EQUIP_SLOTS: EquipSlot[] = ['main', 'off', 'helm', 'torso', 'gloves', 'legs', 'boots', 'belt', 'neck', 'ring1', 'ring2', 'cloak'];
export const SLOT_LABEL: Record<EquipSlot, string> = { main: 'Main hand', off: 'Off hand', helm: 'Helm', torso: 'Armor', gloves: 'Gloves', legs: 'Legs', boots: 'Boots', belt: 'Belt', neck: 'Necklace', ring1: 'Ring', ring2: 'Ring', cloak: 'Cloak' };
export const ARMOR_SLOTS: EquipSlot[] = ['helm', 'torso', 'gloves', 'legs', 'boots'];
export type ItemKind = 'weapon' | 'armor' | 'shield' | 'consumable' | 'trinket' | 'trade' | 'quest' | 'scroll' | 'wand' | 'staff' | 'rod';
/** State of an activated item: scrolls hold one spell, wands and staffs have charges, rods count daily uses. Weapons can carry one too (rods and staffs that double as weapons). */
export interface ActState { /** definition id in content.activated (wands, staffs, rods) */ def?: string; spell?: string; /** spell level (scrolls and wands) */ level?: number; cl: number; /** scroll school */ type?: 'arcane' | 'divine'; charges?: number; /** uses today, by power key */ used?: Record<string, number> }
export interface Item {
  uid: string; kind: ItemKind; slot?: ArmorSlot | 'belt' | 'neck' | 'ring' | 'cloak'; baseId: string; name: string;
  /** enhancement bonus on weapons, armor and shields */ enchant?: number; /** special material of a weapon: bypasses matching damage reduction */ material?: 'silver' | 'cold_iron' | 'adamantine'; masterwork?: boolean;
  /** magic effects of trinkets and potions: ability bonus, deflection AC, resistance (saves), natural armor AC, heal dice */ magic?: { kind: string; bonus?: number; ability?: AbilityId; heal?: string; skill?: string };
  /** special abilities of a magic weapon, armor or shield (ids in content.specials) */ specials?: string[];
  /** activated item state */ act?: ActState;
  value: number; qty?: number; /** CR tier the item was generated at */ ilvl?: number;
}
export interface Buff { stat: string; amount: number; until: number; source: string }
export interface Character {
  id: string; name: string; raceId: string; classId: string; level: number; xp: number; abilities: Record<AbilityId, number>;
  skills: Record<string, number>; feats: string[]; /** weapon focus / improved critical / specialization targets: feat id -> weapon base id */ featTargets: Record<string, string>;
  hp: number; alive: boolean;
  /** prepared casters: spell ids chosen per slot; spontaneous casters: spells known */ known: string[]; prepared: string[]; /** per-spell-level slots used since last rest */ used: Record<string, number>;
  /** class resources used today (rage, smite, lay on hands pool, turn undead, ...) */ res: Record<string, number>; favored?: string[]; style?: 'blade' | 'twohand' | 'dual' | 'ranged';
  equip: Partial<Record<EquipSlot, Item>>; portrait: { hair?: string; skin?: string; accent: string }; buffs?: Buff[];
}
export interface Party { members: Character[]; gold: number; inventory: Item[]; rations: number }
export interface Derived {
  abilities: Record<AbilityId, number>; mods: Record<AbilityId, number>; hpMax: number; ac: number; touch: number; flat: number; bab: number; fort: number; ref: number; will: number; init: number; speed: number; size: 'Small' | 'Medium';
  acp: number; spellFail: number; /** best melee / ranged attack summary */ attackBonus: number; weapon: string; offWeapon?: string; twoWeapon: boolean; dr?: number;
  maxSpellLevel: number; slots: number[]; dc: (spellLevel: number) => number; casterLevel: number; weaponProfOk: boolean; armorProfOk: boolean;
}
