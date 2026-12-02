import { live, Rng } from '../core/rng';
export const d = (sides: number, rng: Rng = live.rng) => rng.int(1, sides);
export const nd = (n: number, sides: number, rng: Rng = live.rng) => { let t = 0; for (let i = 0; i < n; i++) t += d(sides, rng); return t; };
export const d20 = (rng: Rng = live.rng) => rng.int(1, 20);
export const mod = (score: number) => Math.floor((score - 10) / 2);
export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export interface Dice { n: number; sides: number; bonus: number }
/** Parse "2d6+3", "1d8", "5" into parts. */
export function parseDice(s: string | null | undefined): Dice {
  const m = String(s ?? '').replace(/\s+/g, '').match(/^(\d+)d(\d+)([+-]\d+)?$/);
  if (m) return { n: +m[1], sides: +m[2], bonus: m[3] ? +m[3] : 0 };
  const f = String(s ?? '').match(/^-?\d+$/); return { n: 0, sides: 0, bonus: f ? +s! : 0 };
}
export const rollDice = (x: Dice, rng: Rng = live.rng) => nd(x.n, x.sides, rng) + x.bonus;
export const roll = (s: string | null | undefined, rng: Rng = live.rng) => rollDice(parseDice(s), rng);
export const avgDice = (x: Dice) => x.n * (x.sides + 1) / 2 + x.bonus;
export const fmtDice = (x: Dice) => (x.n ? `${x.n}d${x.sides}` : '') + (x.bonus ? (x.n && x.bonus > 0 ? '+' : '') + x.bonus : x.n ? '' : '0');
/** Size steps for weapon damage (SRD: damage dice change with size). Returns the dice string for a small/medium weapon. */
export const critMultiplied = (x: Dice, mult: number, rng: Rng = live.rng) => { let t = 0; for (let i = 0; i < mult; i++) t += rollDice(x, rng); return t; };
