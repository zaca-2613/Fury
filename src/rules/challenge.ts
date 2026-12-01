import type { Monster } from '../content/types';

/** Challenge rating model (authored). A creature's or hero's power doubles every two levels, so a group's total power is a plain sum.
 *  ratio = foe power / party power. ratio 1 is roughly an even fight; the CR shown is the party's average level shifted by 2*log2(ratio). */
export const levelPower = (level: number) => Math.pow(2, level / 2);
export const monsterPower = (m: Pick<Monster, 'level' | 'heroic' | 'epic' | 'powerMult'>) => levelPower(m.level) * (m.epic ? 1.2 : m.heroic ? 1.1 : 1) * (m.powerMult ?? 1);
/** Calibrated so an "Even" encounter is a fight the party wins most of the time with sensible play (heroes have gear and tactics; foes act on instinct). */
export const PARTY_FACTOR = 0.7;
export const partyPower = (levels: number[]) => PARTY_FACTOR * levels.reduce((s, l) => s + levelPower(l), 0);
export type ThreatLabel = 'Trivial' | 'Easy' | 'Even' | 'Hard' | 'Deadly' | 'Overwhelming';
export interface Challenge { ratio: number; label: ThreatLabel; cr: number; avgLevel: number }
export const labelFor = (r: number): ThreatLabel => (r < 0.3 ? 'Trivial' : r < 0.6 ? 'Easy' : r < 1.25 ? 'Even' : r < 2 ? 'Hard' : r < 3.2 ? 'Deadly' : 'Overwhelming');
export function challenge(foes: Pick<Monster, 'level' | 'heroic' | 'epic' | 'powerMult'>[], partyLevels: number[]): Challenge {
  const avg = partyLevels.length ? partyLevels.reduce((a, b) => a + b, 0) / partyLevels.length : 1;
  const ratio = foes.reduce((s, m) => s + monsterPower(m), 0) / Math.max(0.5, partyPower(partyLevels.length ? partyLevels : [1]));
  return { ratio, label: labelFor(ratio), cr: Math.max(1, Math.round(avg + 2 * Math.log2(Math.max(0.05, ratio)))), avgLevel: Math.round(avg * 10) / 10 };
}

/** Encounter difficulty mix. The relative weights are normalized (the stated percentages sum to 90, so 60 becomes ~67% of encounters).
 *  ratio = foe power / party power; `much higher` encounters are built around a ranked creature (see ranks.ts). */
export type EncounterBand = 'even' | 'lower' | 'muchLower' | 'higher' | 'muchHigher';
export const ENCOUNTER_MIX: Record<EncounterBand, { weight: number; ratio: [number, number] }> = {
  even: { weight: 60, ratio: [0.7, 1.2] }, lower: { weight: 10, ratio: [0.35, 0.58] }, muchLower: { weight: 5, ratio: [0.12, 0.28] },
  higher: { weight: 10, ratio: [1.35, 1.95] }, muchHigher: { weight: 5, ratio: [2.4, 4] },
};
