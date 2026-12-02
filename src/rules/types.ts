import type { StatId, ArmorType } from '../content/types';
export interface ItemMods { [k: string]: number }
/** Where an item is worn. Hands: main + off (off = shield, second one-handed weapon, or empty when main is two-handed). */
export type EquipSlot = 'main' | 'off' | 'helm' | 'torso' | 'gloves' | 'legs' | 'boots' | 'belt' | 'neck' | 'ring1' | 'ring2' | 'cloak';
export const EQUIP_SLOTS: EquipSlot[] = ['main', 'off', 'helm', 'torso', 'gloves', 'legs', 'boots', 'belt', 'neck', 'ring1', 'ring2', 'cloak'];
export const SLOT_LABEL: Record<EquipSlot, string> = { main: 'Main hand', off: 'Off hand', helm: 'Helm', torso: 'Torso', gloves: 'Gloves', legs: 'Legs', boots: 'Boots', belt: 'Belt', neck: 'Necklace', ring1: 'Ring', ring2: 'Ring', cloak: 'Cloak' };
export const ARMOR_SLOTS: EquipSlot[] = ['helm', 'torso', 'gloves', 'legs', 'boots'];
export interface Item {
  uid: string; kind: 'weapon' | 'armor' | 'shield' | 'consumable' | 'trinket' | 'trade' | 'quest'; slot?: 'helm' | 'torso' | 'gloves' | 'legs' | 'boots' | 'belt' | 'neck' | 'ring' | 'cloak';
  baseId: string; name: string; quality?: string; affixes: string[]; mods: ItemMods; value: number; tv: number; qty?: number; /** gear tier the item was generated at (1-5); 0/undefined for starter and legacy items */ ilvl?: number;
}
export interface ActiveEffect { id: string; stat: string; amount: number; rounds: number; source: string }
export interface Condition { id: string; rounds: number; value?: number }
export interface Character {
  id: string; name: string; kinId: string; cultureId: string; vocationId: string;
  level: number; xp: number; stats: Record<StatId, number>; ranks: Record<string, number>; pendingDP: Record<string, number>;
  hp: number; mp: number; manSkill?: string; vocChoices: string[]; lvlRanks: Record<string, number>;
  equip: Partial<Record<EquipSlot, Item>>;
  alive: boolean; portrait: { hair?: string; skin?: string; accent: string };
  /** timed skill bonuses from spells cast on the map (expire at `until`, in game days) */ buffs?: { stat: string; amount: number; until: number; source: string }[];
}
export interface Party { members: Character[]; gold: number; inventory: Item[]; rations: number; wl: number }
export interface Derived {
  stats: Record<StatId, number>; hpMax: number; mpMax: number; def: number; meleeDef: number; missileDef: number; tsr: number; wsr: number;
  cmb: number; weapon: string; armorType: ArmorType; movePenalty: number; moveRate: number;
  /** Off-hand weapon attack (dual wielding), if any. */ offWeapon?: string; offCmb?: number; twoWeapon: boolean; percPenalty: number; guard: number;
}
