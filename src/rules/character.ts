import type { AbilityId, ClassDef, Content, SpellDef, SpecialFx, Weapon, Armor } from '../content/types';
import { armorFx, fxOf, hasFx } from './specials';
import { ABILITY_IDS } from '../content/types';
import type { Character, Derived, Item } from './types';
import { Rng } from '../core/rng';
import { d, mod, parseDice, rollDice, nd } from './dice';
import { ABILITY_PRIORITY, FEAT_PRIORITY, FIGHTER_BONUS_LEVELS, MAX_LEVEL, SKILL_PRIORITY, SIZE_AC, bonusSlots, xpFor } from './tables';
import { SKILL_FEATS, addFeat, autoFeat, hasFeat, hasFeatFor } from './feats';
import { SPELLBOOK, type Eff } from './spellbook';

// ---------- small helpers ----------
const A = (c: Character, content: Content) => content.classes[c.classId];
export const raceOf = (c: Pick<Character, 'raceId'>, content: Content) => content.races[c.raceId];
export const classOf = (c: Pick<Character, 'classId'>, content: Content) => content.classes[c.classId];
export const itemBase = (it: Item | undefined, content: Content): Weapon | Armor | undefined => (!it ? undefined : it.kind === 'weapon' ? content.weapons[it.baseId] : it.kind === 'armor' || it.kind === 'shield' ? content.armor[it.baseId] : undefined);
export const babAt = (cls: ClassDef, level: number) => cls.bab[Math.min(MAX_LEVEL, level) - 1] ?? 0;
export const iterative = (bab: number) => { const out = [bab]; for (let b = bab - 5; b >= 1; b -= 5) out.push(b); return out; };
export function rollAbilityArray(rng: Rng): number[] { const r = () => { const v = [d(6, rng), d(6, rng), d(6, rng), d(6, rng)].sort((a, b) => a - b); return v[1] + v[2] + v[3]; }; return Array.from({ length: 6 }, r).sort((a, b) => b - a); }
export function assignByPriority(values: number[], classId: string): Record<AbilityId, number> { const out = {} as Record<AbilityId, number>; const v = [...values].sort((a, b) => b - a); ABILITY_PRIORITY[classId].forEach((a, i) => (out[a] = v[i])); return out; }
export const applyRace = (base: Record<AbilityId, number>, race: { abilityMods: Partial<Record<AbilityId, number>> }) => { const o = { ...base }; for (const a of ABILITY_IDS) o[a] += race.abilityMods[a] ?? 0; return o; };

// ---------- weapons ----------
export interface WeaponProfile {
  item?: Item; weapon?: Weapon; name: string; enchant: number; mw: boolean; ranged: boolean; thrown: boolean; reach: boolean; range: number; dice: string; critRange: number; critMult: number;
  twoHanded: boolean; light: boolean; dtype: 'S' | 'P' | 'B' | 'M'; proficient: boolean; finesse: boolean; unarmed: boolean; composite: boolean; double: boolean; material?: string;
  /** special abilities of the weapon (flaming, keen, holy ...) */ fx?: SpecialFx[];
}
const MONK_DMG = ['1d6', '1d6', '1d6', '1d8', '1d8', '1d8', '1d8', '1d10', '1d10', '1d10', '1d10', '2d6', '2d6', '2d6', '2d6', '2d8', '2d8', '2d8', '2d8', '2d10'];
export function proficientWith(c: Character, w: Weapon | undefined, content: Content): boolean {
  if (!w) return true; const cls = classOf(c, content); const race = raceOf(c, content);
  if (w.id === 'unarmed_strike') return true;
  if (cls.prof.weapons.includes(w.category) || cls.prof.weapons.includes(w.id) || race.weaponProf?.includes(w.id)) return true;
  return hasFeat(c, w.category === 'simple' ? 'simple_weapon_proficiency' : w.category === 'martial' ? 'martial_weapon_proficiency' : 'exotic_weapon_proficiency') || (w.category === 'exotic' && hasFeatFor(c, 'exotic_weapon_proficiency', w.id));
}
export function weaponProfile(c: Character, item: Item | undefined, content: Content): WeaponProfile {
  const small = raceOf(c, content).size === 'Small';
  if (!item || item.kind !== 'weapon') {
    const monk = c.classId === 'monk'; const dice = monk ? MONK_DMG[Math.min(MAX_LEVEL, c.level) - 1] : small ? '1d2' : '1d3';
    return { name: 'Unarmed strike', enchant: 0, mw: false, ranged: false, thrown: false, reach: false, range: 0, dice, critRange: 20, critMult: 2, twoHanded: false, light: true, dtype: 'B', proficient: true, finesse: false, unarmed: true, composite: false, double: false };
  }
  const w = content.weapons[item.baseId]; const light = w.hands === 'light'; const ranged = w.type === 'ranged' || (w.range > 0 && w.hands === 'ranged');
  const dmg = (small ? w.dmgS : w.dmgM) ?? w.dmgM ?? '1d4'; const fx = fxOf(content, item); const ic = hasFeatFor(c, 'improved_critical', w.id) || !!hasFx(fx, 'keen');
  return { item, weapon: w, name: item.name, enchant: item.enchant ?? 0, mw: !!item.masterwork, ranged, thrown: w.type === 'melee' && w.range > 0, reach: w.reach, range: hasFx(fx, 'distance') ? w.range * 2 : w.range, dice: dmg, critRange: ic ? 21 - 2 * (21 - w.critRange) : w.critRange, critMult: w.critMult,
    twoHanded: w.hands === 'twohanded', light, dtype: w.dtype, proficient: proficientWith(c, w, content), finesse: false, unarmed: false, composite: /composite/.test(w.id), double: w.double, material: item.material, fx };
}

// ---------- spells ----------
export const spellLevel = (sp: SpellDef, classId: string): number | undefined => sp.levels[classId];
export const spellImplemented = (id: string) => !!SPELLBOOK[id];
const effOf = (id: string): Eff | undefined => SPELLBOOK[id];
export function castingAbility(c: Character, content: Content): AbilityId | null { return classOf(c, content).casting?.ability ?? null; }
export function casterLevel(c: Character, content: Content) { const k = classOf(c, content); return !k.casting ? 0 : c.classId === 'paladin' || c.classId === 'ranger' ? Math.max(0, Math.floor(c.level / 2)) : c.level; }
/** Spell slots per day by spell level (0-9), including bonus slots from the casting ability. */
export function slotsPerDay(c: Character, content: Content, abilityScore?: number): number[] {
  const cls = classOf(c, content); const out = Array(10).fill(0) as number[]; if (!cls.spellsPerDay || !cls.casting) return out;
  const row = cls.spellsPerDay[Math.min(MAX_LEVEL, c.level) - 1]; const score = abilityScore ?? c.abilities[cls.casting.ability]; const m = mod(score);
  for (let L = 0; L < 10; L++) { const base = row[L]; if (base == null || score < 10 + L) { out[L] = 0; continue; } out[L] = base + bonusSlots(m, L); }
  return out;
}
export function maxSpellLevel(c: Character, content: Content) { const s = slotsPerDay(c, content); let m = -1; for (let L = 0; L < 10; L++) if (s[L] > 0) m = L; return m; }
/** Spells this character can learn or prepare: implemented spells on the class list, up to the highest level it can cast. */
export function classSpells(c: Character, content: Content, level?: number): SpellDef[] {
  const top = maxSpellLevel(c, content); if (top < 0) return [];
  return Object.values(content.spells).filter((s) => spellImplemented(s.id) && s.levels[c.classId] !== undefined && s.levels[c.classId] <= top && (level === undefined || s.levels[c.classId] === level));
}
const SCORE: Record<string, number> = { dmg: 5, kill: 4, cond: 4, heal: 3, buff: 2.5, debuff: 2, util: 0.3 };
const PICKS = new Set(['sleep', 'magic_missile', 'mage_armor', 'shield', 'color_spray', 'cure_light_wounds', 'bless', 'burning_hands', 'web', 'scorching_ray', 'hold_person', 'glitterdust', 'haste', 'fireball', 'lightning_bolt', 'slow', 'cure_moderate_wounds', 'cure_serious_wounds', 'prayer', 'ice_storm', 'cone_of_cold', 'chain_lightning', 'disintegrate', 'finger_of_death', 'hold_monster', 'heal', 'cure_critical_wounds', 'flame_strike', 'call_lightning', 'bull_s_strength', 'aid', 'divine_favor', 'shield_of_faith', 'entangle', 'produce_flame', 'barkskin', 'divine_power', 'harm', 'confusion', 'ray_of_frost', 'acid_splash', 'resistance', 'cure_minor_wounds', 'guidance', 'meteor_swarm', 'fire_storm', 'shout', 'sound_burst', 'protection_from_evil', 'magic_weapon']);
function spellScore(id: string, classId: string, level: number): number {
  const e = effOf(id)!; let s = SCORE[e.k] ?? 1; if (PICKS.has(id)) s += 3;
  if (e.k === 'dmg' && e.area && classId !== 'cleric') s += 1; if (e.k === 'heal') s += classId === 'cleric' || classId === 'druid' || classId === 'paladin' || classId === 'bard' ? 2 : -1;
  if (e.k === 'buff' && ['ac', 'atk'].includes(e.stat)) s += 0.5; if (e.k === 'dmg' && e.save === undefined && !e.atk) s += 0.5; if (e.k === 'util' && !e.combat) s = 0.2; if (e.k === 'heal' && e.mass) s += 0.5;
  return s + level * 0.1 + (id.length % 7) * 0.01;
}
export function autoSpellOrder(c: Character, content: Content, level: number): SpellDef[] { return classSpells(c, content, level).sort((a, z) => spellScore(z.id, c.classId, level) - spellScore(a.id, c.classId, level)); }
/** Fill (or refill) the prepared list for prepared casters, or the known list for spontaneous ones. */
export function autoPrepare(c: Character, content: Content) {
  const cls = classOf(c, content); if (!cls.casting) return; const slots = slotsPerDay(c, content);
  if (cls.casting.style === 'prepared') {
    c.prepared = [];
    for (let L = 0; L < 10; L++) { const order = autoSpellOrder(c, content, L); if (!order.length) continue; const pool = c.classId === 'cleric' && L > 0 ? order : order; for (let i = 0; i < slots[L]; i++) { const idx = Math.min(pool.length - 1, Math.floor(i / 2) % Math.max(1, Math.min(pool.length, 4))); c.prepared.push(pool[idx].id); } }
  }
}
export function autoLearn(c: Character, content: Content) {
  const cls = classOf(c, content); if (!cls.casting || cls.casting.style !== 'spontaneous' || !cls.spellsKnown) return; const row = cls.spellsKnown[Math.min(MAX_LEVEL, c.level) - 1];
  for (let L = 0; L < 10; L++) { const want = row[L] ?? 0; if (!want) continue; const have = c.known.filter((id) => content.spells[id].levels[c.classId] === L); if (have.length >= want) continue; const pool = autoSpellOrder({ ...c, level: Math.max(c.level, 1) }, content, L).filter((s) => !c.known.includes(s.id)); for (let i = 0; have.length + i < want && i < pool.length; i++) c.known.push(pool[i].id); }
}
export function knownCount(c: Character, content: Content, L: number): number { const row = classOf(c, content).spellsKnown?.[Math.min(MAX_LEVEL, c.level) - 1]; return row?.[L] ?? 0; }
/** What the character can cast right now: spell, its level, how many casts remain. */
export function castable(c: Character, content: Content): { sp: SpellDef; level: number; left: number }[] {
  const cls = classOf(c, content); if (!cls.casting) return []; const out: { sp: SpellDef; level: number; left: number }[] = []; const slots = slotsPerDay(c, content);
  if (cls.casting.style === 'prepared') {
    const counts = new Map<string, number>(); for (const id of c.prepared) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const [id, n] of counts) { const sp = content.spells[id]; if (!sp) continue; out.push({ sp, level: sp.levels[c.classId], left: Math.max(0, n - (c.used[id] ?? 0)) }); }
    if (c.classId === 'cleric') { // spontaneous cure: any unused prepared slot of a level can become a cure spell of that level
      for (let L = 0; L < 10; L++) { const spare = c.prepared.filter((id) => content.spells[id]?.levels.cleric === L && !/^cure_|^heal(_mass)?$/.test(id)).length - [...Object.entries(c.used)].filter(([id]) => content.spells[id]?.levels.cleric === L && !/^cure_|^heal(_mass)?$/.test(id)).reduce((s, [, n]) => s + n, 0); if (spare <= 0) continue;
        const cure = Object.values(content.spells).find((s) => /^cure_/.test(s.id) && s.levels.cleric === L && SPELLBOOK[s.id]); if (cure && !out.some((o) => o.sp.id === cure.id)) out.push({ sp: cure, level: L, left: spare }); else if (cure) { const o = out.find((x) => x.sp.id === cure.id)!; o.left += spare; } }
    }
  } else for (const id of c.known) { const sp = content.spells[id]; if (!sp) continue; const L = sp.levels[c.classId]; out.push({ sp, level: L, left: Math.max(0, slots[L] - (c.used[`L${L}`] ?? 0)) }); }
  void slots; return out.filter((o) => spellImplemented(o.sp.id)).sort((a, b) => a.level - b.level || a.sp.name.localeCompare(b.sp.name));
}
/** Spend one cast. Returns false if none left. */
export function spendCast(c: Character, content: Content, spellId: string): boolean {
  const cls = classOf(c, content); const sp = content.spells[spellId]; if (!cls.casting) return false; const L = sp.levels[c.classId]; const left = castable(c, content).find((o) => o.sp.id === spellId)?.left ?? 0; if (left <= 0) return false;
  if (cls.casting.style === 'spontaneous') c.used[`L${L}`] = (c.used[`L${L}`] ?? 0) + 1;
  else { const prepared = c.prepared.filter((id) => id === spellId).length - (c.used[spellId] ?? 0); if (prepared > 0) c.used[spellId] = (c.used[spellId] ?? 0) + 1; else { const swap = c.prepared.find((id) => content.spells[id]?.levels.cleric === L && !/^cure_|^heal(_mass)?$/.test(id) && (c.used[id] ?? 0) < c.prepared.filter((x) => x === id).length); if (!swap) return false; c.used[swap] = (c.used[swap] ?? 0) + 1; } }
  return true;
}
export const restSpells = (c: Character, content?: Content) => { c.used = {}; c.res = {}; if (content) autoPrepareIfEmpty(c, content); };
function autoPrepareIfEmpty(c: Character, content: Content) { if (classOf(c, content).casting?.style === 'prepared' && !c.prepared.length) autoPrepare(c, content); }

// ---------- derived stats ----------
function effectMods(c: Character, now: number) { const m: Record<string, number> = {}; for (const b of c.buffs ?? []) if (b.until > now) m[b.stat] = (m[b.stat] ?? 0) + b.amount; return m; }
export interface ItemBonus { abilities: Partial<Record<AbilityId, number>>; deflect: number; natural: number; resist: number; skills: Record<string, number>; speed: number }
export function itemBonuses(c: Character): ItemBonus {
  const o: ItemBonus = { abilities: {}, deflect: 0, natural: 0, resist: 0, skills: {}, speed: 0 };
  for (const it of Object.values(c.equip)) { const mg = it?.magic; if (!mg) continue;
    if (mg.kind === 'ability' && mg.ability) o.abilities[mg.ability] = Math.max(o.abilities[mg.ability] ?? 0, mg.bonus ?? 0); else if (mg.kind === 'deflection') o.deflect = Math.max(o.deflect, mg.bonus ?? 0); else if (mg.kind === 'naturalArmor') o.natural = Math.max(o.natural, mg.bonus ?? 0);
    else if (mg.kind === 'resistance') o.resist = Math.max(o.resist, mg.bonus ?? 0); else if (mg.kind === 'skill' && (mg as any).skill) o.skills[(mg as any).skill] = (o.skills[(mg as any).skill] ?? 0) + (mg.bonus ?? 0); else if (mg.kind === 'speed') o.speed = Math.max(o.speed, mg.bonus ?? 0); }
  return o;
}
export function abilityScores(c: Character, now = 0): Record<AbilityId, number> {
  const ib = itemBonuses(c); const em = effectMods(c, now); const o = {} as Record<AbilityId, number>; for (const a of ABILITY_IDS) o[a] = c.abilities[a] + (ib.abilities[a] ?? 0) + (em[a] ?? 0); return o;
}
export interface Gear { armor?: Armor; armorItem?: Item; shield?: Armor; shieldItem?: Item }
export function gearOf(c: Character, content: Content): Gear {
  const ai = c.equip.torso?.kind === 'armor' ? c.equip.torso : undefined; const si = c.equip.off?.kind === 'shield' ? c.equip.off : undefined;
  return { armorItem: ai, armor: ai ? content.armor[ai.baseId] : undefined, shieldItem: si, shield: si ? content.armor[si.baseId] : undefined };
}
export function armorProficient(c: Character, g: Gear, content: Content): { armor: boolean; shield: boolean } {
  const cls = classOf(c, content); let armor = true, shield = true;
  if (g.armor && g.armor.kind !== 'shield') armor = cls.prof.armor.includes(g.armor.kind) || hasFeat(c, `armor_proficiency_${g.armor.kind}`);
  if (g.shield) shield = (cls.prof.shields && (g.shield.id !== 'shield_tower' || cls.prof.towerShield) && !(cls.prof.woodenShieldsOnly && /steel|buckler/.test(g.shield.id))) || hasFeat(c, 'shield_proficiency') && g.shield.id !== 'shield_tower';
  return { armor, shield };
}
export function derive(c: Character, content: Content, now = 0): Derived {
  const cls = classOf(c, content); const race = raceOf(c, content); const ab = abilityScores(c, now); const mods = {} as Record<AbilityId, number>; for (const a of ABILITY_IDS) mods[a] = mod(ab[a]);
  const g = gearOf(c, content); const prof = armorProficient(c, g, content); const em = effectMods(c, now); const ib = itemBonuses(c);
  const monkAc = c.classId === 'monk' && !g.armor && !g.shield; const bab = babAt(cls, c.level);
  const hpMax = Math.max(c.level, cls.hd + (c.level - 1) * (Math.floor(cls.hd / 2) + 1) + c.level * mods.con + (hasFeat(c, 'toughness') ? 3 : 0)) + (em.temphp ?? 0);
  const maxDex = Math.min(g.armor?.maxDex ?? 99, g.shield?.maxDex ?? 99); const dexAc = Math.min(mods.dex, maxDex);
  const sizeAc = SIZE_AC[race.size];
  const ac = 10 + (g.armor?.ac ?? 0) + (g.armorItem?.enchant ?? 0) + (g.shield?.ac ?? 0) + (g.shieldItem?.enchant ?? 0) + dexAc + sizeAc + ib.natural + Math.max(ib.deflect, em.deflect ?? 0) + (em.natural ?? 0) + (hasFeat(c, 'dodge') ? 1 : 0)
    + (monkAc ? Math.max(0, mods.wis) + Math.floor(c.level / 5) : 0) + (em.ac ?? 0) + (c.classId === 'paladin' ? 0 : 0);
  const naturalAll = ib.natural + (em.natural ?? 0);
  const flat = ac - Math.max(0, dexAc) - (hasFeat(c, 'dodge') ? 1 : 0);
  const touch = ac - (g.armor?.ac ?? 0) - (g.armorItem?.enchant ?? 0) - (g.shield?.ac ?? 0) - (g.shieldItem?.enchant ?? 0) - naturalAll;
  const acp = (g.armor?.acp ?? 0) + (g.shield?.acp ?? 0); const fail = (g.armor?.spellFail ?? 0) + (g.shield?.spellFail ?? 0);
  const saveBase = (k: 'fort' | 'ref' | 'will') => cls[k][Math.min(MAX_LEVEL, c.level) - 1] ?? 0;
  const grace = c.classId === 'paladin' && c.level >= 2 ? Math.max(0, mods.cha) : 0; const allSave = (race.saveBonus ?? []).filter((s) => s.vs === 'all').reduce((s, x) => s + x.all, 0) + ib.resist + (em.saves ?? 0) + grace;
  const fort = saveBase('fort') + mods.con + allSave + (hasFeat(c, 'great_fortitude') ? 2 : 0) + (em.fort ?? 0); const ref = saveBase('ref') + mods.dex + allSave + (hasFeat(c, 'lightning_reflexes') ? 2 : 0) + (em.ref ?? 0); const will = saveBase('will') + mods.wis + allSave + (hasFeat(c, 'iron_will') ? 2 : 0) + (em.will ?? 0);
  let speed = race.speed; const heavy = g.armor && g.armor.kind !== 'light' && g.armor.kind !== 'shield';
  if (heavy && race.armorSlowing !== false) speed = race.speed >= 30 ? g.armor!.speed30 : g.armor!.speed20;
  if (c.classId === 'barbarian' && !(g.armor?.kind === 'heavy')) speed += 10; if (c.classId === 'monk' && !g.armor) speed += 10 * Math.floor(c.level / 3); speed += ib.speed + (em.speed ?? 0);
  const rodInit = c.equip.main?.act?.def ? content.activated[c.equip.main.act.def]?.init ?? 0 : 0; const init = mods.dex + (hasFeat(c, 'improved_initiative') ? 4 : 0) + rodInit;
  const main = weaponProfile(c, c.equip.main, content); const slots = slotsPerDay(c, content, cls.casting ? ab[cls.casting.ability] : undefined); const castAb = cls.casting ? mods[cls.casting.ability] : 0;
  const cl = casterLevel(c, content); const useFinesse = hasFeat(c, 'weapon_finesse') && main.light; const abAtk = main.ranged ? mods.dex : useFinesse ? mods.dex : mods.str;
  const mainP = main.proficient; const armorOk = prof.armor && prof.shield;
  const attackBonus = bab + abAtk + main.enchant + (main.mw && !main.enchant ? 1 : 0) + (mainP ? 0 : -4) + (armorOk ? 0 : acp) + (race.size === 'Small' ? 1 : 0) + (em.atk ?? 0) + (hasFeatFor(c, 'weapon_focus', main.weapon?.id ?? 'unarmed') ? 1 : 0);
  let top = -1; for (let L = 0; L < 10; L++) if (slots[L] > 0) top = L;
  return { abilities: ab, mods, hpMax, ac, touch, flat, bab, fort, ref, will, init, speed, size: race.size, acp, spellFail: cls.casting?.type === 'arcane' && c.classId !== 'bard' ? fail : cls.casting?.type === 'arcane' && g.armor && g.armor.kind !== 'light' ? fail : cls.casting?.type === 'arcane' ? 0 : 0,
    attackBonus, weapon: main.name, offWeapon: c.equip.off?.kind === 'weapon' ? c.equip.off.name : undefined, twoWeapon: c.equip.off?.kind === 'weapon', maxSpellLevel: top, slots, dc: (L) => 10 + L + castAb + (hasFeat(c, 'spell_focus') ? 1 : 0), casterLevel: cl, weaponProfOk: mainP, armorProfOk: armorOk };
}
export const hpMaxOf = (c: Character, content: Content) => derive(c, content).hpMax;

// ---------- skills ----------
export const skillMax = (level: number, classSkill: boolean) => (classSkill ? level + 3 : (level + 3) / 2);
/** SRD synergy: 5 or more ranks in the second skill give +2 on the first. */
export const SYNERGY: Record<string, string[]> = { tumble: ['balance', 'jump'], intimidate: ['bluff'], diplomacy: ['bluff', 'sense_motive'], escape_artist: ['use_rope'], bluff: ['sense_motive'] };
export function skillBonus(c: Character, id: string, content: Content, now = 0): number {
  const sk = content.skills[id]; if (!sk) return 0; const race = raceOf(c, content); const ab = abilityScores(c, now); const m = mod(ab[sk.ability]); const em = effectMods(c, now);
  let acp = 0; if (sk.acp) { const g = gearOf(c, content); acp = (g.armor?.acp ?? 0) + (g.shield?.acp ?? 0); if (id === 'swim') acp *= 2; }
  let feat = 0; for (const [f, ids] of Object.entries(SKILL_FEATS)) if (hasFeat(c, f) && ids.includes(id)) feat += 2; if (hasFeatFor(c, 'skill_focus', id)) feat += 3;
  const buffs = (c.buffs ?? []).filter((b) => b.until > now && b.stat === `skill:${id}`).reduce((s2, b) => s2 + b.amount, 0);
  const syn = (SYNERGY[id] ?? []).filter((o) => (c.skills[o] ?? 0) >= 5).length * 2;
  return Math.floor(c.skills[id] ?? 0) + syn + m + acp + feat + (race.skillBonus?.[id] ?? 0) + (itemBonuses(c).skills[id] ?? 0) + (armorFx(content, c).skills[id] ?? 0) + buffs + (em[`skill:${id}`] ?? 0);
}
/** Spellcraft makes spells hit harder and cut through resistance. A damaging spell threatens a critical on a natural d20 at or above this number
 *  (20, then one lower per 6 points of Spellcraft, down to 16); the caster confirms with a Spellcraft check against 18 + spell level for double damage. */
export const spellCritMin = (sc: number) => 20 - Math.min(4, Math.floor(Math.max(0, sc) / 6));
export const spellCritDc = (spellLevel: number) => 18 + spellLevel;
/** Bonus on the caster level check to overcome spell resistance: 1 per 3 points of Spellcraft, at most +10. */
export const srBonus = (sc: number) => Math.min(10, Math.floor(Math.max(0, sc) / 3));
export const skillPointsPerLevel = (c: Pick<Character, 'abilities' | 'raceId'>, cls: ClassDef, content: Content) => Math.max(1, cls.skillPoints + mod(c.abilities.int)) + (content.races[c.raceId].bonusSkillPerLevel ?? 0);
export function skillCost(c: Character, id: string, content: Content) { return classOf(c, content).classSkills.includes(id) ? 1 : 2; }
/** Spend skill points on the class's preferred skills; each point buys one rank (class skills) or a half rank (cross-class). */
export function autoSkills(c: Character, points: number, content: Content) {
  const cls = classOf(c, content); const order = [...(SKILL_PRIORITY[c.classId] ?? []), ...cls.classSkills].filter((s, i, a) => a.indexOf(s) === i && content.skills[s] && !content.skills[s].trainedOnly || (c.skills[s] ?? 0) > 0);
  let guard = 400; while (points > 0 && guard--) {
    let done = false; for (const s of order) { const cs = cls.classSkills.includes(s); if ((c.skills[s] ?? 0) + (cs ? 1 : 0.5) > skillMax(c.level, cs)) continue; const share = order.indexOf(s) < 4 ? 1 : 0.6; if ((c.skills[s] ?? 0) > skillMax(c.level, cs) * share) continue; c.skills[s] = (c.skills[s] ?? 0) + (cs ? 1 : 0.5); points--; done = true; if (points <= 0) break; }
    if (!done) break;
  }
}

// ---------- creation and advancement ----------
export interface NewChar { name: string; raceId: string; classId: string; abilities: Record<AbilityId, number>; skills?: Record<string, number>; feats?: { id: string; target?: string }[]; known?: string[]; style?: Character['style']; portrait: Character['portrait']; favored?: string[] }
export function createCharacter(o: NewChar, content: Content, id: string): Character {
  const race = content.races[o.raceId]; const cls = content.classes[o.classId];
  const c: Character = { id, name: o.name, raceId: o.raceId, classId: o.classId, level: 1, xp: 0, abilities: applyRace(o.abilities, race), skills: {}, feats: [], featTargets: {}, hp: 1, alive: true, known: [], prepared: [], used: {}, res: {}, equip: {}, portrait: o.portrait, style: o.style, favored: o.classId === 'ranger' ? (o.favored ?? ['humanoid']) : undefined };
  if (o.skills) c.skills = { ...o.skills }; else autoSkills(c, skillPointsPerLevel(c, cls, content) * 4 + (race.bonusSkillPerLevel ? 0 : 0) + (o.raceId === 'human' ? 0 : 0), content);
  for (const f of o.feats ?? []) addFeat(c, f.id, f.target);
  giveFeats(c, content, startingFeatCount(c, content) - (o.feats?.length ?? 0));
  if (o.known) c.known = [...o.known]; autoLearn(c, content); autoPrepare(c, content); c.hp = derive(c, content).hpMax;
  return c;
}
export const startingFeatCount = (c: Pick<Character, 'raceId' | 'classId'>, content: Content) => 1 + (content.races[c.raceId].bonusFeat ?? 0) + (c.classId === 'fighter' ? 1 : 0) + (c.classId === 'monk' ? 1 : 0);
export const mainWeaponId = (c: Character) => (c.equip.main?.kind === 'weapon' ? c.equip.main.baseId : undefined);
const STYLE_WEAPON: Record<string, string> = { blade: 'longsword', twohand: 'greatsword', dual: 'sword_short', ranged: 'longbow' };
function giveFeats(c: Character, content: Content, n: number) {
  for (let i = 0; i < n; i++) { const bab = babAt(content.classes[c.classId], c.level); const pick = autoFeat(c, bab, abilityScores(c), mainWeaponId(c) ?? (c.style ? STYLE_WEAPON[c.style] : undefined), content); if (pick) addFeat(c, pick.id, pick.target); }
}
/** Add XP and apply any level-ups automatically. Returns the number of levels gained. */
export function grantXp(c: Character, xp: number, content: Content): number {
  c.xp += xp; let gained = 0; while (c.level < MAX_LEVEL && c.xp >= xpFor(c.level + 1)) { levelUp(c, content); gained++; } return gained;
}
export function levelUp(c: Character, content: Content) {
  const cls = classOf(c, content); const before = derive(c, content).hpMax; c.level++; const L = c.level;
  autoSkills(c, skillPointsPerLevel(c, cls, content), content);
  if (L % 3 === 0 || (c.classId === 'fighter' && L % 2 === 0) || (c.classId === 'monk' && (L === 6))) giveFeats(c, content, 1);
  if (L % 4 === 0) { const pri = ABILITY_PRIORITY[c.classId][0]; c.abilities[pri]++; }
  autoLearn(c, content); autoPrepare(c, content); const after = derive(c, content).hpMax; c.hp += Math.max(1, after - before);
}
export function setLevel(c: Character, level: number, content: Content) { while (c.level < Math.min(MAX_LEVEL, level)) levelUp(c, content); c.xp = Math.max(c.xp, xpFor(c.level)); c.hp = derive(c, content).hpMax; }
export const xpToNext = (c: Character) => (c.level >= MAX_LEVEL ? 0 : xpFor(c.level + 1) - c.xp);
export const canCastNow = (c: Character, content: Content) => classOf(c, content).casting !== undefined;
export const sneakDice = (c: Character) => (c.classId === 'rogue' ? Math.ceil(c.level / 2) : 0);
export const rageUses = (c: Character) => (c.classId === 'barbarian' ? 1 + Math.floor(c.level / 4) : 0);
export const smiteUses = (c: Character) => (c.classId === 'paladin' ? 1 + Math.floor(c.level / 5) : 0);
export const layOnHandsPool = (c: Character) => (c.classId === 'paladin' ? Math.max(0, c.level * mod(c.abilities.cha)) : 0);
export const turnUses = (c: Character) => (c.classId === 'cleric' || (c.classId === 'paladin' && c.level >= 3) ? Math.max(1, 3 + mod(c.abilities.cha)) : 0);
export const musicUses = (c: Character) => (c.classId === 'bard' ? c.level : 0);
export function favoredBonus(c: Character, genotype: string) { if (c.classId !== 'ranger' || !c.favored?.includes(genotype)) return 0; return 2 + 2 * Math.floor((c.level - 1) / 5 - c.favored.indexOf(genotype)); }
export const flurryAttacks = (level: number, bab: number): number[] => { const pen = level < 5 ? 2 : level < 9 ? 1 : 0; const n = level >= 15 ? 4 : level >= 11 ? 3 : 2; const out = Array(n).fill(bab - pen); if (n >= 3) out[n - 1] = bab - 5; if (n === 4) out[2] = bab - 5 + 0; return out; };
void rollDice; void parseDice; void nd; void FIGHTER_BONUS_LEVELS; void FEAT_PRIORITY;
