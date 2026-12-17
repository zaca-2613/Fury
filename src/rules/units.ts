import type { AbilityId, Content, Monster, SpecialFx } from '../content/types';
import type { Character, Party } from './types';
import { abilityScores, babAt, classOf, derive, flurryAttacks, iterative, raceOf, weaponProfile, type WeaponProfile } from './character';
import { hasFeat, hasFeatFor } from './feats';
import { mod } from './dice';
import { alignmentsOf, armorFx, hasFx, weaponAlign } from './specials';

export const TYPE_IMMUNE: Record<string, string[]> = {
  Undead: ['mind-affecting', 'poison', 'sleep', 'paralysis', 'stunning', 'disease', 'critical hits', 'nonlethal'], Construct: ['mind-affecting', 'poison', 'sleep', 'paralysis', 'stunning', 'disease', 'critical hits', 'nonlethal'],
  Ooze: ['mind-affecting', 'poison', 'sleep', 'paralysis', 'stunning', 'critical hits'], Plant: ['mind-affecting', 'poison', 'sleep', 'paralysis', 'stunning', 'critical hits'], Vermin: ['mind-affecting'],
};
export interface Atk {
  name: string; bonus: number; dice: string; dmgMod: number; critRange: number; critMult: number; reach: number; ranged: boolean; range: number; touch: boolean; extra: string; auto?: boolean; dtype: 'S' | 'P' | 'B' | 'M'; enchant: number;
  off?: boolean; natural?: boolean; thrown?: boolean; light?: boolean; sneak?: boolean; material?: string;
  /** special abilities of the weapon, and the alignments it carries for damage reduction */ fx?: SpecialFx[]; align?: string[];
}
export interface CondInst { id: string; rounds: number; dc?: number; src?: string; value?: number }
export interface EffInst { stat: string; amount: number; rounds: number; source: string }
export interface Unit {
  id: string; name: string; side: 'party' | 'foe'; char?: Character; mon?: Monster; x: number; y: number; level: number; genotype: string; size: string; hd: number; cr: number;
  hp: number; hpMax: number; temp: number; ac: number; touch: number; flat: number; fort: number; ref: number; will: number; init: number; speed: number; reach: number; bab: number; mods: Record<AbilityId, number>;
  atks: Atk[]; single: Atk | null; dr?: { amount: number; bypass: string }; resist: Record<string, number>; immune: string[]; sr: number; tags: string[];
  conds: CondInst[]; effects: EffInst[]; dead: boolean; down: boolean; stable: boolean; initRoll: number;
  std: boolean; moved: number; full: boolean; stepped: boolean; aoo: number; flatFooted: boolean; acted: boolean; chargedAc: number; defending: boolean;
  res: Record<string, number>; powerAttack: number; raging: number; smiting: boolean; inspire: number; spells: string[]; breathCd: number; fled: boolean; noRegen: boolean; grabbed?: string; dist?: number; hits: number; /** unseen by the foes: the next attack is a sneak attack against a target that cannot use its Dex bonus */ hidden: boolean; /** monsters with caster levels (a mummy lord, an aboleth mage): a stand-in character that holds their spell slots */ caster?: Character; /** set on a foe that was feinted by this attacker id */ feintedBy?: string;
  /** armor abilities: chance to turn criticals and sneak attacks into normal hits, arrow deflection, and enhancement moved into AC by a defending weapon */ fortPct?: number; deflect?: boolean; defXfer?: number;
}
export const SQ = 5;
const pa = (c: Character, bab: number) => (hasFeat(c, 'power_attack') ? Math.min(bab, c.style === 'ranged' ? 0 : Math.max(1, Math.floor(c.level / 3) + 1)) : 0);
/** Build the list of attacks a character makes in a full attack with what they hold. */
export function charAttacks(c: Character, content: Content, now = 0): { atks: Atk[]; single: Atk } {
  const d = derive(c, content, now); const cls = classOf(c, content); const race = raceOf(c, content); const bab = d.bab; const ab = abilityScores(c, now);
  const main = weaponProfile(c, c.equip.main, content); const offItem = c.equip.off?.kind === 'weapon' ? c.equip.off : undefined; const off = offItem ? weaponProfile(c, offItem, content) : undefined;
  const finesse = hasFeat(c, 'weapon_finesse') && (main.light || main.unarmed); const sm = mod(ab.str); const dm = mod(ab.dex); const small = race.size === 'Small' ? 1 : 0;
  const armorPen = d.armorProfOk ? 0 : d.acp; const rage = 0;
  const mk = (p: WeaponProfile, b: number, isOff: boolean, offLight: boolean, twoWpn: boolean): Atk => {
    const focus = hasFeatFor(c, 'weapon_focus', p.weapon?.id ?? 'unarmed_strike') ? 1 : 0; const spec = hasFeatFor(c, 'weapon_specialization', p.weapon?.id ?? '') ? 2 : 0;
    const abil = p.ranged ? dm : finesse ? dm : sm; const pbs = p.ranged && hasFeat(c, 'point_blank_shot') ? 1 : 0;
    let dmgMod = (p.ranged && !p.thrown ? (p.composite ? Math.max(0, sm) : 0) : p.twoHanded && !isOff ? Math.floor(sm * 1.5) : isOff ? Math.floor(sm * 0.5) : sm) + p.enchant + spec + pbs + rage - (p.material === 'silver' ? 1 : 0);
    if (hasFeat(c, 'weapon_specialization') && spec === 0) dmgMod += 0;
    const lightPen = twoWpn ? (hasFeat(c, 'two_weapon_fighting') ? (isOff ? (offLight ? -2 : -4) : (offLight ? -2 : -2)) : isOff ? (offLight ? -8 : -10) : offLight ? -4 : -6) : 0;
    const tp = twoWpn ? (hasFeat(c, 'two_weapon_fighting') ? (isOff ? (offLight ? -2 : -4) : offLight ? -2 : -4) : isOff ? (offLight ? -8 : -10) : offLight ? -4 : -6) : 0; void lightPen;
    const bonus = b + abil + p.enchant + (p.mw && !p.enchant ? 1 : 0) + focus + pbs + small + (p.proficient ? 0 : -4) + armorPen + tp;
    return { name: p.name, bonus, dice: p.dice, dmgMod, critRange: p.critRange, critMult: p.critMult, reach: p.reach ? 2 : 1, ranged: p.ranged, range: p.ranged ? Math.max(4, Math.floor(p.range / 5) * 3) : p.thrown ? Math.max(2, Math.floor(p.range / 5)) : 0, touch: !!hasFx(p.fx, 'withering'), extra: '', dtype: p.dtype, enchant: p.enchant, off: isOff, thrown: p.thrown, light: p.light, sneak: true, material: p.material, fx: p.fx?.length ? p.fx : undefined, align: weaponAlign(p.fx).length ? weaponAlign(p.fx) : undefined };
  };
  const out: Atk[] = [];
  const monkFlurry = c.classId === 'monk' && !c.equip.torso && (main.unarmed || ['kama', 'nunchaku', 'sai', 'siangham', 'quarterstaff', 'shuriken_5', 'dagger'].includes(main.weapon?.id ?? ''));
  if (monkFlurry) for (const b of flurryAttacks(c.level, bab)) out.push(mk(main, b, false, false, false));
  else if (off && !main.twoHanded && !main.ranged) {
    const offLight = off.light; const itwf = hasFeat(c, 'improved_two_weapon_fighting');
    for (const b of iterative(bab)) out.push(mk(main, b, false, offLight, true)); out.push(mk(off, bab, true, offLight, true)); if (itwf) out.push(mk(off, bab - 5, true, offLight, true));
  } else {
    const its = iterative(bab); for (const b of its) out.push(mk(main, b, false, false, false));
    if (main.ranged && hasFeat(c, 'rapid_shot')) { for (const a of out) a.bonus -= 2; out.splice(1, 0, { ...out[0] }); }
  }
  if (hasFx(main.fx, 'speed') && !monkFlurry && !(off && !main.twoHanded && !main.ranged)) out.unshift({ ...out[0] });
  void cls; return { atks: out, single: out[0] };
}
const MAGIC_NATURAL = ['Outsider', 'Elemental', 'Dragon', 'Magical Beast', 'Fey'];
export function monsterAttacks(m: Monster): { atks: Atk[]; single: Atk | null } {
  const conv = (a: Monster['attack'][number]): Atk[] => { const out: Atk[] = []; const first = a.dice ?? '1d3'; const ranged = a.kind === 'ranged';
    for (let n = 0; n < Math.max(1, a.count); n++) for (const b of a.bonuses.length > 1 ? a.bonuses : a.bonuses) out.push({ name: a.name, bonus: b, dice: first, dmgMod: a.mod, critRange: a.critRange, critMult: a.critMult, reach: ranged ? 1 : m.reach, ranged, range: ranged ? 12 : 0, touch: a.touch, extra: a.extra, auto: a.auto, dtype: /claw|talon|slash|blade|sword|axe/i.test(a.name) ? 'S' : /bite|gore|sting|horn|spear|pick|arrow|bow/i.test(a.name) ? 'P' : 'B', enchant: a.enchant ?? (MAGIC_NATURAL.includes(m.type) ? 1 : 0), natural: true, align: alignmentsOf(m).length ? alignmentsOf(m) : undefined });
    return out; };
  const full = (m.fullAttack.length ? m.fullAttack : m.attack).flatMap(conv); const sing = (m.attack.length ? m.attack : m.fullAttack).flatMap(conv)[0] ?? full[0] ?? null;
  // a mix of melee and ranged in one block means alternatives: keep melee for full attacks
  const melee = full.filter((a) => !a.ranged); return { atks: melee.length ? melee : full, single: sing };
}
export function makeCharUnit(c: Character, content: Content, now: number, idx: number, x: number, y: number): Unit {
  const d = derive(c, content, now); const at = charAttacks(c, content, now); const af = armorFx(content, c);
  return { id: c.id, name: c.name, side: 'party', char: c, x, y, level: c.level, genotype: 'humanoid', size: d.size, hd: c.level, cr: c.level, hp: c.hp, hpMax: d.hpMax, temp: 0, ac: d.ac, touch: d.touch, flat: d.flat, fort: d.fort, ref: d.ref, will: d.will, init: d.init, speed: Math.max(1, Math.floor(d.speed / 5)), reach: 1,
    bab: d.bab, mods: d.mods, atks: at.atks, single: at.single, dr: af.dr, resist: { ...af.resist }, immune: raceOf(c, content).immune ?? [], sr: af.sr, tags: [], fortPct: af.fortify || undefined, deflect: af.deflect || undefined, conds: [], effects: [], dead: !c.alive, down: !c.alive, stable: false, initRoll: 0, std: false, moved: 0, full: false, stepped: false, aoo: 1 + (hasFeat(c, 'combat_reflexes') ? Math.max(0, d.mods.dex) : 0),
    flatFooted: false, acted: false, chargedAc: 0, defending: false, res: {}, powerAttack: pa(c, d.bab), raging: 0, smiting: false, inspire: 0, spells: [], breathCd: 0, fled: false, noRegen: false, hits: 0, hidden: false };
  void idx;
}
export function makeMonsterUnit(m: Monster, idx: number, x: number, y: number): Unit {
  const at = monsterAttacks(m); const ab = m.abilities; const mods = {} as Record<AbilityId, number>; for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as AbilityId[]) mods[a] = mod(ab[a] ?? 10);
  const immune = [...(TYPE_IMMUNE[m.type] ?? []), ...m.immune]; if (m.subtypes.includes('fire')) immune.push('fire'); if (m.subtypes.includes('cold')) immune.push('cold'); if (m.subtypes.includes('water')) immune.push('drowning');
  return { id: `f${idx}`, name: m.name, side: 'foe', mon: m, x, y, level: Math.max(1, Math.round(m.cr)), genotype: m.genotype, size: m.size, hd: m.hd, cr: m.cr, hp: m.hp, hpMax: m.hp, temp: 0, ac: m.ac, touch: m.touch, flat: m.flat, fort: m.saves.fort ?? 0, ref: m.saves.ref ?? 0, will: m.saves.will ?? 0, init: m.init,
    speed: Math.max(m.speed.land, m.speed.fly, m.speed.swim) >= 5 ? Math.floor(Math.max(m.speed.land, m.speed.fly, m.speed.swim) / 5) : 1, reach: m.reach, bab: m.bab, mods, atks: at.atks, single: at.single, dr: m.dr ?? undefined, resist: m.resist, immune, sr: m.sr, tags: m.tags,
    conds: [], effects: [], dead: false, down: false, stable: false, initRoll: 0, std: false, moved: 0, full: false, stepped: false, aoo: 1 + (m.feats.includes('Combat Reflexes') ? Math.max(0, mods.dex) : 0), flatFooted: false, acted: false, chargedAc: 0, defending: false, res: {}, powerAttack: 0, raging: 0, smiting: false, inspire: 0, spells: [], breathCd: 0, fled: false, noRegen: false, hits: 0, hidden: false };
}
export const partyChars = (p: Party) => p.members;
void babAt;
