import type { Content } from '../content/types';
import type { Character, EquipSlot, Item } from './types';
import { slotCandidates, isTwoHanded, usableConsumable, THROWN } from './items';
import { derive, weaponProfile, abilityScores } from './character';
import { charAttacks } from './units';
import { signed } from './dice';
import { SPELLBOOK, effectLine } from './spellbook';
import { spellOf, usesOf } from './activated';
import { specialsOf } from './specials';

const ABN: Record<string, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const critText = (r: number, m: number) => `${r < 20 ? `${r}-20/` : ''}x${m}`;
/** One-line summary of what an item does. */
export function itemSummary(content: Content, it: Item): string {
  const act = it.act; const def = act?.def ? content.activated[act.def] : undefined; const sp = act?.spell ? spellOf(content, act.spell) : undefined; const eff = act?.spell && SPELLBOOK[act.spell] ? effectLine(SPELLBOOK[act.spell]) : '';
  if (it.kind === 'scroll') return `${sp?.name ?? ''} (level ${act?.level}, caster level ${act?.cl}): ${eff}`; if (it.kind === 'wand') return `${act?.charges}/${def?.charges ?? 50} charges, caster level ${act?.cl}: ${eff}`;
  if (it.kind === 'staff') return `${act?.charges}/${def?.charges ?? 50} charges: ${def?.spells?.filter((x) => SPELLBOOK[x.spell]).map((x) => spellOf(content, x.spell)?.name).join(', ')}`; if (it.kind === 'rod') return def?.text ?? '';
  if (it.kind === 'weapon') { const w = content.weapons[it.baseId]; const e = it.enchant ? ` +${it.enchant}` : it.masterwork ? ' mw' : ''; return `${w.dmgM} ${critText(w.critRange, w.critMult)}${w.range ? `, range ${w.range} ft` : ''}${e}${def ? ` · ${def.text ?? def.name}` : ''}`; }
  if (it.kind === 'armor' || it.kind === 'shield') { const a = content.armor[it.baseId]; return `AC +${a.ac + (it.enchant ?? 0)}${a.maxDex < 99 ? `, max Dex +${a.maxDex}` : ''}${a.acp ? `, check ${a.acp}` : ''}`; }
  const m = it.magic; if (!m) return it.kind === 'trade' ? `worth ${it.value} gp` : '';
  switch (m.kind) { case 'ability': return `${ABN[m.ability!]} +${m.bonus}`; case 'deflection': return `+${m.bonus} deflection AC`; case 'naturalArmor': return `+${m.bonus} natural armor`; case 'resistance': return `+${m.bonus} on all saves`; case 'skill': return `+${m.bonus} ${m.skill?.replace(/_/g, ' ')}`; case 'speed': return `+${m.bonus} ft speed`; case 'potionHeal': return `heals ${m.heal}`; default: return ''; }
}
export const itemLine = (content: Content, it: Item) => { const s = itemSummary(content, it); return s ? `${it.name}${it.qty && it.qty > 1 ? ` ×${it.qty}` : ''} (${s})` : it.name; };
/** Detailed lines for an item panel. */
export function itemLines(content: Content, it: Item): string[] {
  const out: string[] = [];
  if (it.kind === 'weapon') { const w = content.weapons[it.baseId]; out.push(`${w.category} ${w.type === 'ranged' ? 'ranged' : 'melee'} weapon, ${w.hands === 'twohanded' ? 'two-handed' : w.hands === 'light' ? 'light' : w.hands === 'ranged' ? 'ranged' : 'one-handed'}`, `Damage ${w.dmgS} (small) / ${w.dmgM} (medium), critical ${critText(w.critRange, w.critMult)}, ${w.dtypeText.toLowerCase()}`);
    if (w.range) out.push(`Range increment ${w.range} ft`); if (w.reach) out.push('Reach weapon'); if (w.double) out.push('Double weapon'); if (it.enchant) out.push(`+${it.enchant} enhancement to attack and damage`); else if (it.masterwork) out.push('Masterwork: +1 to attack'); }
  else if (it.kind === 'armor' || it.kind === 'shield') { const a = content.armor[it.baseId]; out.push(`${a.kind} ${it.kind}, AC +${a.ac}${it.enchant ? ` (+${it.enchant} enhancement)` : ''}`); if (a.maxDex < 99) out.push(`Max Dex bonus +${a.maxDex}`); if (a.acp) out.push(`Armor check penalty ${a.acp}`); if (a.spellFail) out.push(`Arcane spell failure ${a.spellFail}%`); if (a.kind === 'medium' || a.kind === 'heavy') out.push(`Speed ${a.speed30} ft (from 30)`); }
  else if (it.magic) out.push(itemSummary(content, it));
  for (const sx of specialsOf(content, it)) out.push(`${sx.name}: ${sx.text}`);
  if (it.act) { const def = it.act.def ? content.activated[it.act.def] : undefined; if (def?.text && it.kind !== 'staff') out.push(def.text);
    out.push(it.kind === 'scroll' ? 'One use. Casters read it if the spell is on their class list (and of the right kind, arcane or divine); anyone with Use Magic Device can try (DC 20 + caster level).' : it.kind === 'rod' || def?.rod ? 'Rods can be used by anyone.' : 'Casters use it if the spell is on their class list; anyone with Use Magic Device can try (DC 20).');
    for (const u of usesOf(content, undefined, it)) out.push(`• ${u.label}: ${u.kind === 'spell' && u.spell && SPELLBOOK[u.spell] ? effectLine(SPELLBOOK[u.spell]) + ', ' : ''}${u.text}${u.kind === 'spell' ? `, save DC ${u.dc}` : ''}`);
    if (it.act.charges !== undefined) out.push(`Charges ${it.act.charges}${def?.charges ? '/' + def.charges : ''}`); }
  const u = usableConsumable(it); if (u === 'thrown') { const t = THROWN[it.baseId]; out.push(`Thrown: ${t.dice} ${t.type}${t.splash ? ' with splash' : ''}`); } else if (u === 'antitoxin') out.push('+5 on Fortitude saves against poison for a while; ends current poison'); else if (u === 'light') out.push('Gives light on the road at night');
  out.push(`Value ${it.value} gp`); return out;
}
/** What changes if this character wears the item (compared with what is on now). */
export function equipDelta(content: Content, c: Character, it: Item, slot?: EquipSlot): { slot: EquipSlot; lines: { text: string; good: boolean }[] } | null {
  const cands = slotCandidates(it); if (!cands.length) return null; let s = slot ?? cands[0]; if (!slot && cands.length > 1) s = c.equip[cands[0]] && !c.equip[cands[1]] ? cands[1] : cands[0];
  const before = derive(c, content); const bAtk = charAttacks(c, content); const clone: Character = { ...c, equip: { ...c.equip } };
  if (it.kind === 'weapon' && s === 'main' && (content.weapons[it.baseId].hands === 'twohanded' || content.weapons[it.baseId].hands === 'ranged')) delete clone.equip.off; if (s === 'off' && isTwoHanded(content, clone.equip.main)) delete clone.equip.main; clone.equip[s] = it;
  const after = derive(clone, content); const aAtk = charAttacks(clone, content); const lines: { text: string; good: boolean }[] = []; const add = (label: string, a: number, b: number, higherBetter = true) => { if (a !== b) lines.push({ text: `${label} ${signed(b - a)}`, good: higherBetter ? b > a : b < a }); };
  add('AC', before.ac, after.ac); add('Touch AC', before.touch, after.touch); add('Speed', before.speed, after.speed); add('Fort', before.fort, after.fort); add('Ref', before.ref, after.ref); add('Will', before.will, after.will); add('HP', before.hpMax, after.hpMax); add('Initiative', before.init, after.init);
  add('Attack', bAtk.single.bonus, aAtk.single.bonus); if (bAtk.single.dice !== aAtk.single.dice || bAtk.single.dmgMod !== aAtk.single.dmgMod) lines.push({ text: `Damage ${bAtk.single.dice}${signed(bAtk.single.dmgMod)} → ${aAtk.single.dice}${signed(aAtk.single.dmgMod)}`, good: true });
  if (aAtk.atks.length !== bAtk.atks.length) lines.push({ text: `Attacks per round ${bAtk.atks.length} → ${aAtk.atks.length}`, good: aAtk.atks.length > bAtk.atks.length });
  const ba = abilityScores(c), aa = abilityScores(clone); for (const k of Object.keys(ba) as (keyof typeof ba)[]) if (ba[k] !== aa[k]) lines.push({ text: `${ABN[k]} ${signed(aa[k] - ba[k])}`, good: aa[k] > ba[k] });
  if (!before.weaponProfOk && after.weaponProfOk) lines.push({ text: 'proficient', good: true }); if (before.weaponProfOk && !after.weaponProfOk) lines.push({ text: 'not proficient (-4)', good: false }); if (before.armorProfOk && !after.armorProfOk) lines.push({ text: 'not proficient with this armor', good: false });
  if (after.spellFail > before.spellFail) lines.push({ text: `Spell failure ${after.spellFail}%`, good: false }); void weaponProfile; return { slot: s, lines };
}
