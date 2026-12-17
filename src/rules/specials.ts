import type { Armor, Content, Monster, SpecialDef, SpecialFx, Weapon } from '../content/types';
import type { Character, Item } from './types';
import type { Rng } from '../core/rng';

/** Weapon and armor special abilities (flaming, keen, holy, bane, fortification ...). The data lives in content/core/specials.json; this file reads it. */
export const MAX_EQ = 10;
export const specialsOf = (content: Content, it?: Item): SpecialDef[] => (it?.specials ?? []).map((id) => content.specials[id]).filter(Boolean);
export const fxOf = (content: Content, it?: Item): SpecialFx[] => specialsOf(content, it).map((s) => s.fx);
export const eqOf = (content: Content, it?: Item) => specialsOf(content, it).reduce((s, d) => s + d.eq, 0);
export const flatOf = (content: Content, it?: Item) => specialsOf(content, it).reduce((s, d) => s + (d.flat ?? 0), 0);
/** Enhancement bonus plus special abilities counted as bonus: what the price is based on (never more than +10). */
export const totalBonus = (content: Content, it?: Item) => (it?.enchant ?? 0) + eqOf(content, it);
export const hasFx = <T extends SpecialFx['t']>(fx: SpecialFx[] | undefined, t: T) => fx?.find((f) => f.t === t) as Extract<SpecialFx, { t: T }> | undefined;
export const specialNames = (content: Content, it?: Item) => specialsOf(content, it).map((s) => s.name);

export type SpecialKind = 'weapon' | 'armor' | 'shield';
export function appliesTo(def: SpecialDef, kind: SpecialKind, w?: Weapon): boolean {
  if (kind === 'weapon') {
    if (!['melee', 'ranged', 'weapon'].includes(def.applies) || !w) return false; const ranged = w.type === 'ranged' || (w.range > 0 && w.hands === 'ranged');
    if (def.applies === 'melee' && ranged) return false; if (def.applies === 'ranged' && !ranged) return false; if (def.dtype && !def.dtype.includes(w.dtype)) return false; return true;
  }
  return kind === 'armor' ? def.applies === 'armor' || def.applies === 'armorShield' : def.applies === 'shield' || def.applies === 'armorShield';
}
/** Can this ability be added to an item that already has these (same group, or more than +10 in total, is refused)? */
export function canAdd(content: Content, kind: SpecialKind, w: Weapon | undefined, enchant: number, have: string[], def: SpecialDef): boolean {
  if (enchant < 1 || !appliesTo(def, kind, w) || have.includes(def.id)) return false;
  const cur = have.map((id) => content.specials[id]).filter(Boolean); if (cur.some((d) => d.group === def.group)) return false;
  return enchant + cur.reduce((s, d) => s + d.eq, 0) + def.eq <= MAX_EQ;
}
const tierIdx = (t: 'minor' | 'medium' | 'major') => (t === 'minor' ? 0 : t === 'medium' ? 1 : 2);
/** Roll an ability for a generated item using the SRD random-generation weights for the tier; null if nothing fits. */
export function rollSpecial(content: Content, rng: Rng, kind: SpecialKind, w: Weapon | undefined, enchant: number, have: string[], tier: 'minor' | 'medium' | 'major'): SpecialDef | null {
  const ranged = !!w && (w.type === 'ranged' || (w.range > 0 && w.hands === 'ranged')); const i = tierIdx(tier);
  const pool = Object.values(content.specials).filter((d) => canAdd(content, kind, w, enchant, have, d)).map((d) => ({ d, wt: (kind === 'weapon' ? d.w[ranged ? 'ranged' : 'melee'] : d.w.armor)?.[i] ?? 0 })).filter((x) => x.wt > 0);
  return pool.length ? rng.weighted(pool, (x) => x.wt).d : null;
}
/** All abilities that can be commissioned for a base item at an enhancement bonus, cheapest first. */
export function craftableSpecials(content: Content, kind: SpecialKind, w: Weapon | undefined, enchant: number): SpecialDef[] {
  return Object.values(content.specials).filter((d) => d.eq > 0 || d.flat).filter((d) => canAdd(content, kind, w, enchant, [], d) && Object.values(d.w).some((a) => a?.some((x) => x > 0))).sort((a, b) => a.eq - b.eq || (a.flat ?? 0) - (b.flat ?? 0) || a.name.localeCompare(b.name));
}

// ---------- creature matching ----------
const ALIGNS = ['good', 'evil', 'lawful', 'chaotic'] as const;
/** The alignment words that describe a creature (from its alignment text and subtypes). */
export function alignmentsOf(m?: Monster): string[] { if (!m) return []; const t = `${m.alignment ?? ''} ${m.subtypes.join(' ')}`.toLowerCase(); return ALIGNS.filter((a) => new RegExp(`\\b${a}\\b`).test(t)); }
export const baneMatches = (f: Extract<SpecialFx, { t: 'bane' }>, m?: Monster) => !!m && m.type === f.type && (!f.sub || m.subtypes.includes(f.sub) || (f.sub === 'evil' || f.sub === 'good' || f.sub === 'lawful' || f.sub === 'chaotic') && alignmentsOf(m).includes(f.sub));
/** Alignment words a weapon carries (holy: good ...), used to beat damage reduction. */
export const weaponAlign = (fx: SpecialFx[] | undefined): string[] => (fx ?? []).filter((f): f is Extract<SpecialFx, { t: 'align' }> => f.t === 'align').map((f) => f.as);

// ---------- armor aggregates ----------
export interface ArmorFx { fortify: number; sr: number; resist: Record<string, number>; dr?: { amount: number; bypass: string }; deflect: boolean; skills: Record<string, number> }
/** What the armor and shield a hero wears add together (the best of each kind; competence bonuses do not stack). */
export function armorFx(content: Content, c: Character): ArmorFx {
  const o: ArmorFx = { fortify: 0, sr: 0, resist: {}, deflect: false, skills: {} };
  for (const it of [c.equip.torso, c.equip.off]) for (const f of fxOf(content, it)) {
    if (f.t === 'fortify') o.fortify = Math.max(o.fortify, f.pct); else if (f.t === 'sr') o.sr = Math.max(o.sr, f.sr); else if (f.t === 'resist') o.resist[f.type] = Math.max(o.resist[f.type] ?? 0, f.amount);
    else if (f.t === 'dr') o.dr = !o.dr || f.amount > o.dr.amount ? { amount: f.amount, bypass: f.bypass } : o.dr; else if (f.t === 'deflect') o.deflect = true; else if (f.t === 'skill') o.skills[f.skill] = Math.max(o.skills[f.skill] ?? 0, f.bonus);
  }
  return o;
}
/** Rough expected extra damage per hit of a weapon's abilities against an average foe (used to pick gear automatically). */
export function fxPower(fx: SpecialFx[] | undefined): number {
  let n = 0; for (const f of fx ?? []) switch (f.t) { case 'energy': n += 3.5 * 0.85 + (f.burst ? 0.25 : 0); break; case 'bane': n += 9 * 0.2; break; case 'align': n += 7 * 0.45; break; case 'vicious': n += 3.5; break; case 'wounding': n += 2; break; case 'thundering': n += 0.4; break; case 'disruption': n += 0.8; break; case 'vorpal': n += 1.2; break; case 'brilliant': n += 2.5; break; case 'withering': n += 2; break; default: break; }
  return n;
}
/** Short text for an item's abilities ("flaming, keen"). */
export const specialLine = (content: Content, it: Item) => specialNames(content, it).join(', ');
export type { Armor };
