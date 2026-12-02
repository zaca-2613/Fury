import type { Monster } from '../content/types';
import { parseDice } from './dice';

export type RankId = 'alpha' | 'boss' | 'area' | 'region';
/** Ranked creatures: SRD "advanced" versions with extra Hit Dice (about +2 per +1 CR). Each rank raises CR and loot and aims at a challenge-ratio band. */
export const RANKS: Record<RankId, { label: string; dCr: number; treasure: number; scale: number; ratio: [number, number] }> = {
  alpha: { label: 'Alpha', dCr: 2, treasure: 0, scale: 1.15, ratio: [2.4, 3.2] },
  boss: { label: 'Boss', dCr: 4, treasure: 1, scale: 1.3, ratio: [3.2, 4.5] },
  area: { label: 'Area Boss', dCr: 6, treasure: 2, scale: 1.4, ratio: [4.5, 6.5] },
  region: { label: 'Region Boss', dCr: 9, treasure: 3, scale: 1.5, ratio: [7, 10] },
};
export const RANK_ORDER: RankId[] = ['region', 'area', 'boss', 'alpha'];
/** Among "much higher" encounters: 75% alpha, 10% boss, 10% area boss, 5% region boss. */
export const RANK_WEIGHTS: Record<RankId, number> = { alpha: 75, boss: 10, area: 10, region: 5 };

/** Add Hit Dice to a creature (SRD advancement): hp, attack bonus, damage, saves, AC and skills grow with the extra dice. */
export function addHitDice(m: Monster, extra: number, dCr: number): Monster {
  const conMod = Math.floor(((m.abilities.con ?? 10) - 10) / 2); const bonusPerHd = Math.max(1, m.hp / Math.max(1, m.hd)); const addHp = Math.round(extra * ((m.die + 1) / 2 + conMod)); const babPer = m.bab / Math.max(1, m.hd);
  const dBab = Math.round(extra * babPer); const dDmg = Math.floor(extra / 4); const dSave = Math.floor(extra / 2.5);
  const grow = (a: Monster['attack']) => a.map((x) => (x.auto ? { ...x, mod: x.mod + dDmg } : { ...x, bonuses: x.bonuses.map((b) => b + dBab), mod: x.mod + dDmg }));
  void bonusPerHd; void parseDice;
  return { ...m, hd: m.hd + extra, hp: m.hp + addHp, bab: m.bab + dBab, attack: grow(m.attack), fullAttack: grow(m.fullAttack), natural: m.natural + Math.floor(extra / 4), ac: m.ac + Math.floor(extra / 4), touch: m.touch, flat: m.flat + Math.floor(extra / 4),
    saves: { fort: (m.saves.fort ?? 0) + dSave, ref: (m.saves.ref ?? 0) + dSave, will: (m.saves.will ?? 0) + dSave }, grapple: m.grapple + dBab, cr: m.cr + dCr, extraHd: (m.extraHd ?? 0) + extra };
}
export function makeRanked(m: Monster, rank: RankId): Monster {
  const r = RANKS[rank]; const extra = Math.max(2, Math.round(r.dCr * 2)); const v = addHitDice(m, extra, r.dCr);
  return { ...v, id: `${m.id}~${rank}`, base: m.base ?? m.id, rank, name: rank === 'alpha' ? `Alpha ${m.name}` : `${m.name} ${r.label}`, tags: [...new Set([...m.tags, rank === 'alpha' ? 'alpha' : 'boss', 'leader'])] };
}
