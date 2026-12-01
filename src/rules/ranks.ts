import type { Monster } from '../content/types';

export type RankId = 'alpha' | 'boss' | 'area' | 'region';
/** Ranked creatures (authored). Each rank raises level, HP, accuracy, defense and loot, and aims at a challenge-ratio band. */
export const RANKS: Record<RankId, { label: string; dLevel: number; hp: number; cmb: number; def: number; atkMax: number; mult: number; treasure: number; scale: number; ratio: [number, number] }> = {
  alpha: { label: 'Alpha', dLevel: 2, hp: 1.5, cmb: 10, def: 8, atkMax: 5, mult: 1.2, treasure: 0, scale: 1.15, ratio: [2.4, 3.2] },
  boss: { label: 'Boss', dLevel: 4, hp: 2, cmb: 20, def: 12, atkMax: 10, mult: 1.3, treasure: 1, scale: 1.3, ratio: [3.2, 4.5] },
  area: { label: 'Area Boss', dLevel: 6, hp: 3, cmb: 30, def: 16, atkMax: 20, mult: 1.4, treasure: 2, scale: 1.4, ratio: [4.5, 6.5] },
  region: { label: 'Region Boss', dLevel: 9, hp: 4.5, cmb: 45, def: 22, atkMax: 30, mult: 1.5, treasure: 3, scale: 1.5, ratio: [7, 10] },
};
export const RANK_ORDER: RankId[] = ['region', 'area', 'boss', 'alpha'];
/** Among "much higher" encounters: 75% alpha, 10% boss, 10% area boss, 5% region boss. */
export const RANK_WEIGHTS: Record<RankId, number> = { alpha: 75, boss: 10, area: 10, region: 5 };

export function makeRanked(m: Monster, rank: RankId): Monster {
  const r = RANKS[rank]; const level = m.level + r.dLevel;
  return {
    ...m, id: `${m.id}~${rank}`, base: m.base ?? m.id, rank, name: rank === 'alpha' ? `Alpha ${m.name}` : `${m.name} ${r.label}`, level,
    hp: Math.round(m.hp * r.hp), cmb: m.cmb + r.cmb, def: m.def + r.def, tsr: m.tsr + 5 * r.dLevel, wsr: m.wsr + 5 * r.dLevel,
    attacks: m.attacks.map((a) => ({ ...a, max: Math.min(200, a.max + r.atkMax) })), tags: [...new Set([...m.tags, rank === 'alpha' ? 'alpha' : 'boss', 'leader'])],
    heroic: level >= 8, epic: level >= 14, treasure: Math.min(5, m.treasure + r.treasure), powerMult: (m.powerMult ?? 1) * r.mult,
  };
}
