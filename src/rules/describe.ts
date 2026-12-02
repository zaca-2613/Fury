import type { Content } from '../content/types';
import type { Character, Item, EquipSlot } from './types';
import { derive, skillBonus } from './character';
import { isTwoHanded, slotsFor } from './items';
import { ARMOR_MULT } from './combat';

const MOD_LABEL: Record<string, string> = { cmb: 'attack (CMB)', def: 'Defense', hp: 'max HP', mp: 'max MP', tsr: 'Toughness save', wsr: 'Willpower save', fireCrit: 'fire critical severity' };
const QUALITY: Record<string, string> = { martial: 'martial (+20 to martial moves)', backstab: 'backstab (ignores armor on surprised or held foes)', heavy: 'heavy (needs an action to ready)', mighty: 'mighty (+20 attack when not parrying)', reach: 'reach (can attack from the second line)', unreliable: 'unreliable (fumbles hurt you)', handandhalf: 'hand-and-half (one-handed at -10, or two-handed)', quickload: 'quick reload', load1: 'reload 1 round', metal: 'metal', rigid: 'rigid' };
const qual = (q: string[]) => q.map((x) => QUALITY[x] ?? x).join(', ');
const sgn = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
/** Plain-language lines for an item's bonuses: "+15 Perception", "+10 max HP". */
export function modLines(content: Content, mods: Record<string, number>, skip: string[] = []): string[] {
  return Object.entries(mods).filter(([k, v]) => v && !skip.includes(k)).map(([k, v]) => `${sgn(v)} ${k.startsWith('skill:') ? content.skills[k.slice(6)]?.name ?? k.slice(6) : MOD_LABEL[k] ?? k}`);
}
/** Everything an item does, one fact per line. */
export function itemLines(content: Content, it: Item): string[] {
  const out: string[] = [];
  if (it.kind === 'weapon') {
    const w = content.weapons[it.baseId]; const cmb = it.mods.cmb ?? 0;
    out.push(`${w.hands === 2 ? 'Two-handed' : 'One-handed'} ${w.range ? 'ranged' : 'melee'}, uses ${content.skills[w.skill.split('/')[0]]?.name ?? w.skill}${w.range ? `, range ${w.range} m` : ''}`);
    out.push(`Damage cap ${w.max} (${w.table} table), ${w.crit}${w.alt ? '/' + w.alt : ''} criticals, fumbles on 1-${w.clumsy}${w.qualities.length ? ', ' + qual(w.qualities) : ''}`);
    if (cmb) out.push(`${sgn(cmb)} to attack rolls from quality and enchantment`);
    out.push(...modLines(content, it.mods, ['cmb']));
  } else if (it.kind === 'armor' || it.kind === 'shield') {
    const a = content.armor[it.baseId]; const d = it.mods.def ?? 0;
    if (a.slot === 'torso') out.push(`Armor type ${a.armorType}: attacks against you deal ${Math.round(ARMOR_MULT[a.armorType] * 100)}% damage`);
    const melee = a.meleeDef + d, miss = a.missileDef + d; if (melee || miss) out.push(`Defense ${sgn(melee)} vs melee, ${sgn(miss)} vs missiles`);
    const pen: string[] = []; if (a.movePenalty) pen.push(`-${a.movePenalty} movement and spellcasting`); if (a.cmbPenalty) pen.push(`-${a.cmbPenalty} attack`); if (a.percPenalty) pen.push(`-${a.percPenalty} Perception`);
    if (pen.length) out.push(`Penalties: ${pen.join(', ')} (Armor skill offsets movement)`); if (a.maxSwi < 99) out.push(`Swiftness counts toward Defense only up to ${a.maxSwi}`);
    if (a.qualities.length) out.push(`${qual(a.qualities)} (changes critical strike results)`); out.push(...modLines(content, it.mods, ['def']));
    if (a.slot !== 'torso' && a.slot !== 'shield') out.push('Absorbs a little of every critical strike');
  } else if (it.kind === 'trinket') { out.push(...modLines(content, it.mods)); if (!Object.keys(it.mods).length) out.push('No special effect'); }
  else if (it.kind === 'consumable') {
    const c = content.items.consumables.find((x) => x.id === it.baseId);
    if (c?.heal) out.push(`Restores ${c.heal} HP`); if (c?.cure) out.push(`Cures ${c.cure}`); if (c?.mp) out.push(`Restores ${c.mp} MP`); if (c?.kind === 'food') out.push('One person-day of food'); if (!out.length) out.push('Useful supply');
  } else if (it.kind === 'trade') out.push('Trade goods: sell for gold');
  return out;
}
/** One-line version for lists and loot messages. */
export function itemSummary(content: Content, it: Item): string { return summaryOf(content, it) || (it.quality === 'poor' ? 'poor quality: no net bonus' : 'no bonus'); }
function summaryOf(content: Content, it: Item): string {
  const l = itemLines(content, it);
  if (it.kind === 'weapon') { const w = content.weapons[it.baseId]; return [`${w.hands === 2 ? '2H' : '1H'} ${w.range ? 'ranged' : 'melee'} cap ${w.max}`, ...modLines(content, it.mods)].join(', '); }
  if (it.kind === 'armor' || it.kind === 'shield') { const a = content.armor[it.baseId]; const d = it.mods.def ?? 0; return [a.slot === 'torso' ? `${a.armorType} armor` : '', a.meleeDef + d ? `DEF ${sgn(a.meleeDef + d)}` : '', ...modLines(content, it.mods, ['def']), a.movePenalty ? `move -${a.movePenalty}` : '', a.percPenalty ? `Perception -${a.percPenalty}` : ''].filter(Boolean).join(', '); }
  return l.join(', ');
}
export const itemLine = (content: Content, it: Item) => { const s = itemSummary(content, it); return s ? `${it.name}${it.qty && it.qty > 1 ? ` ×${it.qty}` : ''} (${s})` : it.name; };

/** What wearing the item would change for this character (the numbers they would see on their sheet). */
export function equipDelta(content: Content, c: Character, it: Item, slot?: EquipSlot): { slot: EquipSlot; lines: { text: string; good: boolean }[] } | null {
  const cands = slotsFor(content, it); if (!cands.length) return null;
  const target = slot && cands.includes(slot) ? slot : cands.find((s) => !c.equip[s]) ?? cands[0];
  const after: Character = { ...c, equip: { ...c.equip } };
  if (it.kind === 'weapon' && target === 'off' && isTwoHanded(content, after.equip.main)) delete after.equip.main;
  if (it.kind === 'weapon' && isTwoHanded(content, it)) delete after.equip.off;
  if (it.kind === 'shield' && isTwoHanded(content, after.equip.main)) delete after.equip.main;
  after.equip[target] = it;
  const a = derive(c, content), b = derive(after, content); const lines: { text: string; good: boolean }[] = [];
  const add = (label: string, x: number, y: number, lowerIsBetter = false) => { const d = y - x; if (d) lines.push({ text: `${sgn(d)} ${label}`, good: lowerIsBetter ? d < 0 : d > 0 }); };
  add('DEF', a.meleeDef, b.meleeDef); add('missile DEF', a.missileDef, b.missileDef); add('attack', a.cmb, b.cmb); if (a.offCmb !== b.offCmb) add('off-hand attack', a.offCmb ?? 0, b.offCmb ?? 0);
  if (a.armorType !== b.armorType) lines.push({ text: `armor ${a.armorType} -> ${b.armorType}`, good: ['NA', 'LA', 'MA', 'HA'].indexOf(b.armorType) > ['NA', 'LA', 'MA', 'HA'].indexOf(a.armorType) });
  add('max HP', a.hpMax, b.hpMax); add('max MP', a.mpMax, b.mpMax); add('Toughness save', a.tsr, b.tsr); add('Willpower save', a.wsr, b.wsr); add('movement penalty', a.movePenalty, b.movePenalty, true);
  for (const sk of ['perception', 'stealth', 'nature']) add(content.skills[sk].name, skillBonus(c, sk, content) - (sk === 'perception' ? a.percPenalty : sk === 'stealth' ? a.movePenalty : 0), skillBonus(after, sk, content) - (sk === 'perception' ? b.percPenalty : sk === 'stealth' ? b.movePenalty : 0));
  if (a.guard !== b.guard) add('crit guard', a.guard, b.guard);
  return { slot: target, lines };
}
