import { live, Rng } from '../core/rng';
export const d = (sides: number, rng: Rng = live.rng) => rng.int(1, sides);
export const nd = (n: number, sides: number, rng: Rng = live.rng) => { let t = 0; for (let i = 0; i < n; i++) t += d(sides, rng); return t; };
export interface OERoll { total: number; unmodified: number }
/** Open-Ended d100: 96-100 rolls again and adds, 01-05 rolls again and subtracts. */
export function openEnded(rng: Rng = live.rng): OERoll {
  const first = d(100, rng);
  let total = first;
  if (first >= 96) { let r = d(100, rng); total += r; while (r >= 96) { r = d(100, rng); total += r; } }
  else if (first <= 5) { let r = d(100, rng); total -= r; while (r >= 96) { r = d(100, rng); total -= r; } }
  return { total, unmodified: first };
}
export type Outcome = 'critfail' | 'fail' | 'partial' | 'success' | 'outstanding';
/** Action Resolution Table (SRD): <=4 critical failure, 5-74 failure, 75-99 partial, 100-174 success, 175+ outstanding */
export function resolution(total: number): Outcome {
  return total <= 4 ? 'critfail' : total <= 74 ? 'fail' : total <= 99 ? 'partial' : total <= 174 ? 'success' : 'outstanding';
}
export const DIFFICULTY = { standard: 0, challenging: -10, hard: -20, veryhard: -30, extreme: -40, heroic: -50, insane: -70 } as const;
