import type { Monster } from '../content/types';

/** Challenge model. The SRD says each +2 in CR doubles a creature's power, so a group's power is a plain sum of 2^(CR/2).
 *  Fractional CRs (below 1) scale linearly into CR 1 so that a single creature's encounter level equals its CR. */
const SQRT2 = Math.SQRT2;
export const crPower = (cr: number) => (cr >= 1 ? Math.pow(2, cr / 2) : SQRT2 * Math.max(0.05, cr));
export const levelPower = (level: number) => Math.pow(2, level / 2);
export const monsterPower = (m: Pick<Monster, 'cr' | 'powerMult'>) => crPower(m.cr) * (m.powerMult ?? 1);
/** Encounter level of a total power (the inverse of crPower for a single creature). */
export const elOf = (power: number) => (power >= SQRT2 ? 2 * Math.log2(power) : Math.max(0, power / SQRT2));
export const encounterLevel = (foes: Pick<Monster, 'cr' | 'powerMult'>[]) => elOf(foes.reduce((s, m) => s + monsterPower(m), 0));
/** The SRD's standard encounter is EL = party level for four characters, so one hero is worth a quarter of a creature of their level.
 *  Calibrated by simulation (tools/balance.ts) so that an "even" encounter is one the party wins most of the time with sensible play. */
export const PARTY_FACTOR = 0.3;
/** Above level 13 a party is worth less than its level suggests: the SRD's challenge ratings assume the optimized, fully buffed play and wealth of the Dungeon Master's Guide, and
 *  one-shot attacks (breath weapons, 60-point slams) punish thin hit point pools. Calibrated by `tools/highlevel.ts` so that an "even" fight stays about a 70-80% win at levels 14-20. */
export const levelEfficiency = (level: number) => (level <= 13 ? 1 : Math.pow(2, -(level - 13) * HIGH_LEVEL_DRAG));
export const HIGH_LEVEL_DRAG = 0.17;
export const partyPower = (levels: number[]) => PARTY_FACTOR * levels.reduce((s, l) => s + levelPower(l) * levelEfficiency(l), 0);
export type ThreatLabel = 'Trivial' | 'Easy' | 'Even' | 'Hard' | 'Deadly' | 'Overwhelming';
export interface Challenge { ratio: number; label: ThreatLabel; cr: number; el: number; avgLevel: number }
export const labelFor = (r: number): ThreatLabel => (r < 0.3 ? 'Trivial' : r < 0.6 ? 'Easy' : r < 1.25 ? 'Even' : r < 2 ? 'Hard' : r < 3.2 ? 'Deadly' : 'Overwhelming');
export function challenge(foes: Pick<Monster, 'cr' | 'powerMult'>[], partyLevels: number[]): Challenge {
  const avg = partyLevels.length ? partyLevels.reduce((a, b) => a + b, 0) / partyLevels.length : 1; const p = foes.reduce((s, m) => s + monsterPower(m), 0);
  const ratio = p / Math.max(0.1, partyPower(partyLevels.length ? partyLevels : [1])); const el = elOf(p);
  return { ratio, label: labelFor(ratio), cr: Math.max(0, Math.round(el)), el, avgLevel: Math.round(avg * 10) / 10 };
}
/** XP for a victory (SRD pacing: an encounter at the party's level is worth 300 x level in total, shared by the party). Easier fights pay less. */
export function xpTotal(foes: Pick<Monster, 'cr' | 'powerMult'>[], partyLevels: number[]): number {
  if (!foes.length) return 0; const el = encounterLevel(foes); const apl = partyLevels.reduce((a, b) => a + b, 0) / Math.max(1, partyLevels.length);
  return Math.round(300 * el * Math.min(1, Math.pow(2, (el - apl) / 2 + 1)));
}
/** Encounter difficulty mix. The relative weights are normalized (the stated percentages sum to 90, so 60 becomes ~67% of encounters).
 *  ratio = foe power / party power; `much higher` encounters are built around a ranked creature (see ranks.ts). */
export type EncounterBand = 'even' | 'lower' | 'muchLower' | 'higher' | 'muchHigher';
export const ENCOUNTER_MIX: Record<EncounterBand, { weight: number; ratio: [number, number] }> = {
  even: { weight: 60, ratio: [0.7, 1.2] }, lower: { weight: 10, ratio: [0.35, 0.58] }, muchLower: { weight: 5, ratio: [0.12, 0.28] },
  higher: { weight: 10, ratio: [1.35, 1.95] }, muchHigher: { weight: 5, ratio: [2.4, 4] },
};
