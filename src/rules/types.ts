import type { StatId, ArmorType } from '../content/types';
export interface ItemMods { [k: string]: number }
export interface Item {
  uid: string; kind: 'weapon' | 'armor' | 'shield' | 'consumable' | 'trinket' | 'trade' | 'quest';
  baseId: string; name: string; quality?: string; affixes: string[]; mods: ItemMods; value: number; tv: number; qty?: number;
}
export interface ActiveEffect { id: string; stat: string; amount: number; rounds: number; source: string }
export interface Condition { id: string; rounds: number; value?: number }
export interface Character {
  id: string; name: string; kinId: string; cultureId: string; vocationId: string;
  level: number; xp: number; stats: Record<StatId, number>; ranks: Record<string, number>; pendingDP: Record<string, number>;
  hp: number; mp: number; manSkill?: string; vocChoices: string[]; lvlRanks: Record<string, number>;
  equip: { weapon?: Item; armor?: Item; shield?: Item; trinket?: Item };
  alive: boolean; portrait: { hair?: string; skin?: string; accent: string };
}
export interface Party { members: Character[]; gold: number; inventory: Item[]; rations: number; wl: number }
export interface Derived {
  stats: Record<StatId, number>; hpMax: number; mpMax: number; def: number; meleeDef: number; missileDef: number; tsr: number; wsr: number;
  cmb: number; weapon: string; armorType: ArmorType; movePenalty: number; moveRate: number;
}
