import type { Armor, Content, MagicItemDef, Monster, Weapon } from '../content/types';
import type { Character, EquipSlot, Item, Party } from './types';
import { Rng } from '../core/rng';
import { roll } from './dice';
import { classOf, derive, proficientWith } from './character';
import { encounterLevel } from './challenge';
import { canAdd, eqOf, flatOf, rollSpecial, specialNames, totalBonus, type SpecialKind } from './specials';
import { ARCANE, DIVINE, activatedList, foundCharges, itemSpellLevel, itemSpellOk, makeActivated, makeScroll, tierOfPrice, tierOfScroll } from './activated';
import { SPELLBOOK } from './spellbook';

let uidc = 1; const uid = (p = 'i') => `${p}${Date.now().toString(36)}${(uidc++).toString(36)}`;
export const NON_LOOT_WEAPONS = /^(gauntlet|unarmed_strike|shield_|spiked_armor|spiked_shield|dagger_punching|axe_orc|flail_dire|hammer_gnome|sword_two|urgrosh|chain_spiked|crossbow_repeating|bolas|shuriken|sai|nunchaku|siangham|kama|waraxe|whip)/;
const fmtGp = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
export const isCure = (id: string) => /^cure_|^heal(_mass)?$/.test(id);

// ---------- construction ----------
export type Material = 'silver' | 'cold_iron' | 'adamantine';
export const MATERIAL_LABEL: Record<Material, string> = { silver: 'Silver', cold_iron: 'Cold iron', adamantine: 'Adamantine' };
/** SRD special material costs for a weapon: alchemical silver +20 / +90 / +180 (light / one-handed / two-handed), cold iron doubles the price (and +2,000 gp of enchantment), adamantine +3,000. Ranged weapons are priced as a quiver of ammunition. */
export function materialCost(w: Weapon, m: Material, enchant: number): number {
  const ranged = w.type === 'ranged'; if (m === 'silver') return ranged ? 50 : w.hands === 'light' ? 20 : w.hands === 'twohanded' ? 180 : 90;
  if (m === 'cold_iron') return w.cost + (enchant ? 2000 : 0) + (ranged ? 25 : 0); return ranged ? 1500 : 3000;
}
export function makeWeapon(content: Content, baseId: string, o: { enchant?: number; mw?: boolean; ilvl?: number; material?: Material; specials?: string[] } = {}): Item {
  const w = content.weapons[baseId]; const e = o.enchant ?? 0; const mat = o.material; const mw = !!o.mw || e > 0 || mat === 'adamantine'; const specials = e > 0 && o.specials?.length ? [...o.specials] : undefined;
  const it: Item = { uid: uid('w'), kind: 'weapon', baseId, name: '', enchant: e || undefined, masterwork: mw || undefined, material: mat, specials, value: 0, ilvl: o.ilvl }; const tot = e + eqOf(content, it);
  it.name = `${e ? `+${e} ` : ''}${specials ? specialNames(content, it).join(' ') + ' ' : ''}${mat ? MATERIAL_LABEL[mat] + ' ' : !e && mw ? 'Masterwork ' : ''}${w.name}`;
  it.value = fmtGp(w.cost + (mw ? 300 : 0) + (tot ? tot * tot * 2000 : 0) + flatOf(content, it) + (mat ? materialCost(w, mat, e) : 0)); return it;
}
export function makeArmor(content: Content, baseId: string, o: { enchant?: number; mw?: boolean; ilvl?: number; specials?: string[] } = {}): Item {
  const a = content.armor[baseId]; const e = o.enchant ?? 0; const mw = !!o.mw || e > 0; const shield = a.kind === 'shield'; const specials = e > 0 && o.specials?.length ? [...o.specials] : undefined;
  const it: Item = { uid: uid('a'), kind: shield ? 'shield' : 'armor', slot: shield ? undefined : 'torso', baseId, name: '', enchant: e || undefined, masterwork: mw || undefined, specials, value: 0, ilvl: o.ilvl }; const tot = e + eqOf(content, it);
  it.name = `${e ? `+${e} ` : mw ? 'Masterwork ' : ''}${a.name}${specials ? ` of ${specialNames(content, it).join(' and ')}` : ''}`; it.value = fmtGp(a.cost + (mw ? 150 : 0) + (tot ? tot * tot * 1000 : 0) + flatOf(content, it)); return it;
}
export function makeMagic(content: Content, def: MagicItemDef, ilvl?: number): Item {
  const slot = def.slot as Item['slot'];
  if (def.kind === 'potionHeal') return { uid: uid('p'), kind: 'consumable', baseId: def.id, name: def.name, magic: { kind: 'potionHeal', heal: def.heal }, value: def.price, qty: 1, ilvl };
  return { uid: uid('m'), kind: 'trinket', slot, baseId: def.id, name: def.name, magic: { kind: def.kind, bonus: def.bonus, ability: def.ability, skill: def.skill }, value: def.price, ilvl };
}
export function makeGood(content: Content, id: string, qty = 1): Item { const g = content.goods[id]; return { uid: uid('g'), kind: 'consumable', baseId: id, name: g.name.replace(/ \((?:flask|vial|1-pint flask|empty)\)/i, ''), value: g.cost, qty }; }
export const makeTrade = (name: string, value: number): Item => ({ uid: uid('t'), kind: 'trade', baseId: 'trade', name, value: fmtGp(value) });
export function addToInventory(party: Party, it: Item) {
  if (it.kind === 'consumable' || it.kind === 'scroll') { const e = party.inventory.find((i) => i.kind === it.kind && i.baseId === it.baseId && i.act?.cl === it.act?.cl); if (e) { e.qty = (e.qty ?? 1) + (it.qty ?? 1); return; } }
  party.inventory.push(it);
}
export const itemQty = (it: Item) => it.qty ?? 1;
export function usableConsumable(it: Item): 'heal' | 'thrown' | 'antitoxin' | 'light' | null {
  if (it.kind !== 'consumable') return null; if (it.magic?.kind === 'potionHeal') return 'heal';
  if (['alchemist_s_fire_flask', 'acid_flask', 'holy_water_flask', 'thunderstone', 'tanglefoot_bag'].includes(it.baseId)) return 'thrown'; if (it.baseId === 'antitoxin_vial') return 'antitoxin'; if (['sunrod', 'torch'].includes(it.baseId)) return 'light'; return null;
}
export const THROWN: Record<string, { dice: string; type: string; splash: number; undeadOnly?: boolean }> = { alchemist_s_fire_flask: { dice: '1d6', type: 'fire', splash: 1 }, acid_flask: { dice: '1d6', type: 'acid', splash: 1 }, holy_water_flask: { dice: '2d4', type: 'positive', splash: 1, undeadOnly: true }, thunderstone: { dice: '2d6', type: 'sonic', splash: 2 }, tanglefoot_bag: { dice: '0', type: 'none', splash: 0 } };

// ---------- equipping ----------
export function slotCandidates(it: Item): EquipSlot[] {
  if (it.kind === 'weapon') return ['main', 'off']; if (it.kind === 'shield') return ['off']; if (it.kind === 'armor') return ['torso'];
  if (it.kind === 'trinket') { const s = it.slot; return s === 'ring' ? ['ring1', 'ring2'] : s ? [s as EquipSlot] : []; } return [];
}
export const isTwoHanded = (content: Content, it?: Item) => !!it && it.kind === 'weapon' && content.weapons[it.baseId]?.hands === 'twohanded';
/** Equip from the party pack. Returns an error message or null. */
export function equipItem(content: Content, c: Character, party: Party, it: Item, slot?: EquipSlot): string | null {
  const cands = slotCandidates(it); if (!cands.length) return 'That cannot be worn.'; let s = slot ?? cands[0]; if (!cands.includes(s)) return 'It does not go there.';
  if (it.kind === 'trinket' && it.slot === 'ring' && !slot) s = !c.equip.ring1 ? 'ring1' : !c.equip.ring2 ? 'ring2' : 'ring1';
  const w = it.kind === 'weapon' ? content.weapons[it.baseId] : undefined;
  if (s === 'off' && w && (w.hands === 'twohanded' || w.hands === 'ranged' || w.double)) return 'That needs both hands.';
  if (s === 'off' && isTwoHanded(content, c.equip.main)) { /* two-hander is stowed to make room */ }
  const back = (x?: Item) => { if (x) addToInventory(party, x); };
  party.inventory = party.inventory.filter((i) => i.uid !== it.uid);
  if (it.kind === 'weapon' && s === 'main' && (w!.hands === 'twohanded' || w!.hands === 'ranged' || w!.double)) { back(c.equip.off); delete c.equip.off; }
  if (s === 'off' && isTwoHanded(content, c.equip.main)) { back(c.equip.main); delete c.equip.main; }
  back(c.equip[s]); c.equip[s] = it; return null;
}
export function unequip(c: Character, party: Party, slot: EquipSlot) { const it = c.equip[slot]; if (!it) return; delete c.equip[slot]; addToInventory(party, it); }
export function whoCanUse(content: Content, c: Character, it: Item): { ok: boolean; note?: string } {
  if (it.kind === 'weapon') { const w = content.weapons[it.baseId]; return proficientWith(c, w, content) ? { ok: true } : { ok: true, note: 'not proficient (-4 attack)' }; }
  if (it.kind === 'armor' || it.kind === 'shield') { const cls = classOf(c, content); const a = content.armor[it.baseId]; const okArmor = a.kind === 'shield' ? cls.prof.shields : cls.prof.armor.includes(a.kind) || c.feats.includes(`armor_proficiency_${a.kind}`); return okArmor ? { ok: true } : { ok: true, note: 'not proficient (armor check penalty applies to attacks)' }; }
  return { ok: true };
}

// ---------- starting kit ----------
const GOLD_START: Record<string, number> = { barbarian: 100, bard: 100, cleric: 125, druid: 50, fighter: 150, monk: 12, paladin: 150, ranger: 150, rogue: 125, sorcerer: 75, wizard: 75 };
const MELEE1 = ['longsword', 'battleaxe', 'rapier', 'scimitar', 'sword_short', 'morningstar', 'mace_heavy', 'warhammer', 'flail', 'club', 'shortspear', 'quarterstaff', 'dagger'];
const MELEE2 = ['greatsword', 'greataxe', 'glaive', 'halberd', 'quarterstaff', 'spear', 'longspear', 'greatclub'];
const LIGHTS = ['sword_short', 'handaxe', 'mace_light', 'kukri', 'dagger', 'sickle', 'sap'];
const BOWS = ['longbow', 'shortbow', 'crossbow_light', 'sling', 'crossbow_hand', 'dart', 'javelin'];
const ARMORS = ['chainmail', 'scale_mail', 'chain_shirt', 'studded_leather', 'leather', 'padded'];
export function defaultStyle(classId: string): NonNullable<Character['style']> { return ({ barbarian: 'twohand', fighter: 'blade', paladin: 'blade', cleric: 'blade', druid: 'blade', monk: 'blade', ranger: 'ranged', rogue: 'blade', bard: 'blade', sorcerer: 'ranged', wizard: 'blade' } as Record<string, NonNullable<Character['style']>>)[classId]; }
/** Buy a kit that suits the class and chosen fighting style, within the class's starting gold; spare gold goes to the party purse. */
export function startingKit(content: Content, rng: Rng, c: Character, party: Party, shared = false): number {
  let gold = shared ? 0 : GOLD_START[c.classId] ?? 100; const cls = classOf(c, content); const style = c.style ?? defaultStyle(c.classId); const buy = (it: Item) => { gold -= it.value; return it; };
  const can = (id: string) => content.weapons[id] && proficientWith(c, content.weapons[id], content) && !NON_LOOT_WEAPONS.test(id); const budget = () => (shared ? 1e9 : gold);
  const pick = (ids: string[]) => ids.find((id) => can(id) && content.weapons[id].cost <= budget() * 0.6 || (can(id) && content.weapons[id].cost <= 5));
  const caster = !!cls.casting && c.classId !== 'paladin' && c.classId !== 'ranger' && c.classId !== 'bard' && c.classId !== 'cleric' && c.classId !== 'druid';
  // armor first (only what the class is proficient with)
  const armorId = caster || c.classId === 'monk' ? undefined : ARMORS.find((id) => { const a = content.armor[id]; return (cls.prof.armor.includes(a.kind) || c.feats.includes(`armor_proficiency_${a.kind}`)) && !(cls.prof.nonMetal && /chain|scale|hide/.test(id) && id !== 'hide') && a.cost <= (shared ? 1e9 : gold * 0.55) && (style !== 'dual' || a.kind === 'light') && (c.classId !== 'ranger' || a.kind === 'light'); });
  if (armorId) c.equip.torso = buy(makeArmor(content, armorId));
  const shieldId = style === 'blade' && cls.prof.shields ? (cls.prof.woodenShieldsOnly ? 'shield_heavy_wooden' : ['shield_heavy_steel', 'shield_heavy_wooden', 'shield_light_wooden'].find((id) => content.armor[id].cost <= gold * 0.3)) : undefined;
  let main: string | undefined, off: string | undefined;
  if (style === 'twohand') main = pick(MELEE2); else if (style === 'ranged') main = pick(BOWS); else if (style === 'dual') { main = pick(LIGHTS); off = main; } else main = pick(MELEE1);
  if (!main) main = pick(['quarterstaff', 'club', 'dagger', ...BOWS]) ?? 'dagger';
  if (c.classId === 'rogue' && style === 'dual') { main = can('rapier') && content.weapons.rapier.cost <= gold * 0.5 ? 'rapier' : 'sword_short'; off = can('dagger') ? 'dagger' : 'sword_short'; }
  c.equip.main = buy(makeWeapon(content, main)); if (off && content.weapons[off].hands === 'light' && content.weapons[main].hands !== 'twohanded') c.equip.off = buy(makeWeapon(content, off));
  else if (shieldId && !isTwoHanded(content, c.equip.main) && content.weapons[main].hands !== 'ranged') c.equip.off = buy(makeArmor(content, shieldId));
  // a backup: a bow for fighters in melee kits, a melee weapon for archers
  const backup = style === 'ranged' ? pick(MELEE1) : cls.prof.weapons.some((w) => ['simple', 'martial'].includes(w)) || c.classId === 'rogue' || c.classId === 'ranger' ? pick(['shortbow', 'crossbow_light', 'sling', 'javelin']) : undefined;
  if (backup && backup !== main && (shared || gold >= content.weapons[backup].cost)) addToInventory(party, buy(makeWeapon(content, backup)));
  if (!shared && gold > 5) { const pots = Math.min(3, Math.floor(gold / 50)); if (pots > 0) { const d = Object.values(content.magicItems).find((m) => m.id === 'potion_cure_light_wounds'); if (d) { const p = makeMagic(content, d); p.qty = pots; gold -= pots * p.value; addToInventory(party, p); } } }
  party.gold += Math.max(0, Math.round(gold)); void rng; return Math.max(0, Math.round(gold));
}

// ---------- treasure ----------
const SRD_COIN: Record<string, number> = { cp: 0.01, sp: 0.1, gp: 1, pp: 10 };
export const treasureMult = (t: string) => { const s = (t ?? '').toLowerCase(); return /^none/.test(s) ? 0 : /^no coins/.test(s) ? 0.5 : /triple/.test(s) ? 3 : /double/.test(s) ? 2 : /half/.test(s) ? 0.5 : /^1\/10/.test(s) ? 0.5 : /^standard|^\d+%/.test(s) ? 1 : 1; };
const dice = (expr: string, rng: Rng) => { const m = expr.match(/^(\d+)d(\d+)$/); if (!m) return +expr || 0; let t = 0; for (let i = 0; i < +m[1]; i++) t += rng.int(1, +m[2]); return t; };
const gpValue = (v: string, rng: Rng) => { const m = v.replace(/,/g, '').match(/^(\d+d\d+|\d+)(?:\s*x\s*(\d+))?\s*(cp|sp|gp|pp)?/); if (!m) return 0; return dice(m[1], rng) * (m[2] ? +m[2] : 1) * (SRD_COIN[m[3] ?? 'gp'] ?? 1); };
const rowFor = <T extends { r: [number, number] }>(rows: T[], d100: number) => rows.find((r) => d100 >= r.r[0] && d100 <= r.r[1]);
export interface Loot { gold: number; items: Item[]; /** what was rolled, for reports */ value: number }
export interface LootCtx { party?: Party; cap?: number }
/** Weapon base ids the party can use (their equipped and carried weapons' kinds, and what their classes are proficient with). */
function partyWeapons(content: Content, party?: Party): string[] {
  if (!party) return Object.values(content.weapons).filter((w) => !NON_LOOT_WEAPONS.test(w.id) && w.category !== 'exotic').map((w) => w.id); const ids = new Set<string>();
  for (const m of party.members) { if (m.equip.main?.kind === 'weapon') ids.add(m.equip.main.baseId); if (m.equip.off?.kind === 'weapon') ids.add(m.equip.off.baseId);
    for (const w of Object.values(content.weapons)) if (!NON_LOOT_WEAPONS.test(w.id) && proficientWith(m, w, content) && w.category !== 'exotic') { if (rngHash(m.id + w.id) % 5 === 0) ids.add(w.id); } }
  for (const i of party.inventory) if (i.kind === 'weapon') ids.add(i.baseId); return [...ids].filter((id) => content.weapons[id]);
}
const rngHash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
function partyArmors(content: Content, party: Party | undefined, shield: boolean): string[] {
  const all = Object.values(content.armor).filter((a) => (a.kind === 'shield') === shield); if (!party) return all.map((a) => a.id); const out = new Set<string>();
  for (const m of party.members) { const cls = classOf(m, content); for (const a of all) if (shield ? cls.prof.shields : cls.prof.armor.includes(a.kind) && !(cls.prof.nonMetal && /chain|scale|splint|banded|plate|breast/.test(a.id))) out.add(a.id); }
  return out.size ? [...out] : all.map((a) => a.id);
}
/** Share of random magic items that are scrolls, wands, staffs or rods (the SRD's tables give far more; this keeps the loot readable). */
export const ACTIVATED_SHARE: Record<'minor' | 'medium' | 'major', number> = { minor: 0.2, medium: 0.26, major: 0.3 };
/** Chance that an enchanted weapon, armor or shield also carries a special ability, and the chance of each further one. */
export const SPECIAL_CHANCE: Record<'minor' | 'medium' | 'major', number> = { minor: 0.12, medium: 0.3, major: 0.45 };
export const SPECIAL_FOLLOW = 0.3;
/** An enchanted weapon, armor or shield, with special abilities rolled from the SRD tables for the tier (dropped if the item would cost more than the cap). */
export function enchanted(content: Content, rng: Rng, kind: SpecialKind, baseId: string, enchant: number, tier: 'minor' | 'medium' | 'major', cap: number | undefined, ilvl?: number): Item {
  const w = kind === 'weapon' ? content.weapons[baseId] : undefined; const have: string[] = []; let p = SPECIAL_CHANCE[tier];
  while (rng.chance(p)) { const d = rollSpecial(content, rng, kind, w, enchant, have, tier); if (!d) break; have.push(d.id); p = SPECIAL_FOLLOW; }
  const build = () => (kind === 'weapon' ? makeWeapon(content, baseId, { enchant, specials: have, ilvl }) : makeArmor(content, baseId, { enchant, specials: have, ilvl })); let it = build();
  while (cap && it.value > cap && have.length) { have.pop(); it = build(); } return it;
}
/** One piece of gear or a magic item for a given tier. */
export function randomMagic(content: Content, rng: Rng, tierIn: 'minor' | 'medium' | 'major', ctx: LootCtx = {}, ilvl?: number): Item {
  // the SRD's random item tables overlap: a "minor" roll sometimes gives a medium item, a "major" one a medium one, and so on
  const r = rng.next(); const tier: 'minor' | 'medium' | 'major' = tierIn === 'minor' ? (r < 0.82 ? 'minor' : 'medium') : tierIn === 'medium' ? (r < 0.15 ? 'minor' : r < 0.85 ? 'medium' : 'major') : r < 0.25 ? 'medium' : 'major';
  const pool = Object.values(content.magicItems).filter((m) => m.tier === tier && (!ctx.cap || m.price <= ctx.cap)); const defs = pool.length ? pool : Object.values(content.magicItems).filter((m) => m.tier === 'minor');
  const w = (m: MagicItemDef) => (m.kind === 'weaponMat' ? 1.2 : m.kind === 'weaponEnh' ? 3 : m.kind === 'armorEnh' || m.kind === 'shieldEnh' ? 2 : m.kind === 'potionHeal' ? 3 : 1.5);
  const act = rng.next() < ACTIVATED_SHARE[tier]; if (act) { const a = randomActivated(content, rng, tier, ctx, ilvl); if (a) return a; }
  const def = rng.weighted(defs, w);
  if (def.kind === 'weaponEnh') { const id = rng.pick(partyWeapons(content, ctx.party)); return enchanted(content, rng, 'weapon', id, def.bonus ?? 1, def.tier, ctx.cap, ilvl); }
  if (def.kind === 'weaponMat') { const id = rng.pick(partyWeapons(content, ctx.party)); return makeWeapon(content, id, { material: def.material, ilvl }); }
  if (def.kind === 'armorEnh') { const id = rng.pick(partyArmors(content, ctx.party, false)); return enchanted(content, rng, 'armor', id, def.bonus ?? 1, def.tier, ctx.cap, ilvl); }
  if (def.kind === 'shieldEnh') { const id = rng.pick(partyArmors(content, ctx.party, true)); return enchanted(content, rng, 'shield', id, def.bonus ?? 1, def.tier, ctx.cap, ilvl); }
  const it = makeMagic(content, def, ilvl); if (it.kind === 'consumable') it.qty = rng.int(1, 2); return it;
}
const SCROLL_LEVELS: Record<'minor' | 'medium' | 'major', [number, number][]> = { minor: [[0, 5], [1, 45], [2, 45], [3, 5]], medium: [[2, 5], [3, 60], [4, 30], [5, 5]], major: [[4, 5], [5, 45], [6, 20], [7, 15], [8, 10], [9, 5]] };
/** A scroll of a spell the engine can play, arcane or divine to suit the party, at a level from the SRD scroll table (or capped). */
export function randomScroll(content: Content, rng: Rng, tier: 'minor' | 'medium' | 'major', party?: Party, maxLevel = 9, ilvl?: number): Item | null {
  const hasA = !!party?.members.some((m) => ARCANE.includes(m.classId)), hasD = !!party?.members.some((m) => DIVINE.includes(m.classId)); const wa = hasA || !hasD ? 7 : 2, wd = hasD || !hasA ? 3 : 1;
  for (let tries = 0; tries < 12; tries++) {
    const type: 'arcane' | 'divine' = rng.next() < wa / (wa + wd) ? 'arcane' : 'divine'; const rows = SCROLL_LEVELS[tier].filter(([l]) => l <= maxLevel); if (!rows.length) return null; const level = rng.weighted(rows, (r) => r[1])[0];
    const ids = Object.keys(SPELLBOOK).filter((id) => itemSpellOk(content, id) && itemSpellLevel(content, id, type) === level); if (!ids.length) continue;
    const id = rng.weighted(ids, (x) => (party?.members.some((m) => content.spells[x]?.levels[m.classId] !== undefined) ? 3 : 1)); const sc = makeScroll(content, id, type, ilvl); if (sc) return sc;
  }
  return null;
}
/** A scroll, wand, staff or rod for the tier, with the SRD's relative frequencies. Wands and staffs found in treasure are partly used. */
export function randomActivated(content: Content, rng: Rng, tier: 'minor' | 'medium' | 'major', ctx: LootCtx = {}, ilvl?: number): Item | null {
  const r = rng.next(); const form = tier === 'minor' ? (r < 0.62 ? 'scroll' : 'wand') : tier === 'medium' ? (r < 0.4 ? 'scroll' : r < 0.78 ? 'wand' : r < 0.88 ? 'staff' : 'rod') : r < 0.2 ? 'scroll' : r < 0.45 ? 'wand' : r < 0.75 ? 'staff' : 'rod'; const ti = tier === 'minor' ? 0 : tier === 'medium' ? 1 : 2;
  if (form === 'scroll') return randomScroll(content, rng, tier, ctx.party, 9, ilvl);
  const pool = activatedList(content).filter((d) => d.form === form && (d.w[ti] ?? 0) > 0 && (!ctx.cap || d.price <= ctx.cap)); if (!pool.length) return randomScroll(content, rng, tier, ctx.party, 9, ilvl);
  const def = rng.weighted(pool, (d) => d.w[ti]); return makeActivated(content, def, form === 'wand' || form === 'staff' ? foundCharges(rng) : undefined, ilvl);
}
function randomMundane(content: Content, rng: Rng, ctx: LootCtx, ilvl: number): Item {
  const r = rng.next();
  if (r < 0.08 + Math.min(0.1, ilvl * 0.01)) { const id = rng.pick(partyWeapons(content, ctx.party)); const mats: Material[] = ilvl >= 8 ? ['silver', 'cold_iron', 'adamantine', 'adamantine'] : ['silver', 'cold_iron']; return makeWeapon(content, id, { material: rng.pick(mats), ilvl }); }
  if (r < 0.3) { const id = rng.pick(partyWeapons(content, ctx.party)); return makeWeapon(content, id, { mw: true, ilvl }); }
  if (r < 0.5) { const shield = rng.chance(0.3); return makeArmor(content, rng.pick(partyArmors(content, ctx.party, shield)), { mw: true, ilvl }); }
  if (r < 0.8) { const id = rng.pick(['alchemist_s_fire_flask', 'acid_flask', 'antitoxin_vial', 'holy_water_flask', 'thunderstone', 'sunrod']); const it = makeGood(content, id, rng.int(1, 4)); return it; }
  return makeTrade(rng.pick(['Silver ewer', 'Fine carved flute', 'Set of artisan tools', 'Bolt of silk', 'Ornate belt buckle', 'Brass lantern', 'Illuminated prayer book', 'Engraved goblet', 'Climber\'s kit']), rng.int(30, 300) * (1 + ilvl / 6));
}
/** Roll the SRD Treasure table for one level (coins, goods, items). */
export function rollTreasureRow(content: Content, rng: Rng, level: number, ctx: LootCtx = {}): Loot {
  const lv = Math.max(1, Math.min(20, Math.round(level))); const row = content.treasure.levels[String(lv)]; const out: Loot = { gold: 0, items: [], value: 0 }; if (!row) return out;
  const addMagic = (tier: 'minor' | 'medium' | 'major', n: number) => { for (let i = 0; i < n; i++) { const it = randomMagic(content, rng, tier, ctx, lv); out.items.push(it); out.value += it.value * itemQty(it); } };
  const handle = (spec: string) => {
    if (!spec || spec === '-') return; const mm = spec.match(/^(\d+d\d+|\d+)\s+(major|medium|minor|mundane)$/); if (mm) { const n = dice(mm[1], rng); if (mm[2] === 'mundane') for (let i = 0; i < n; i++) { const it = randomMundane(content, rng, ctx, lv); out.items.push(it); out.value += it.value * itemQty(it); } else addMagic(mm[2] as 'minor', n); return; }
    const gm = spec.match(/^(\d+d\d+|\d+)\s+(gem|gems|art)/); if (gm) { const n = dice(gm[1], rng); const tbl = gm[2] === 'art' ? content.treasure.art : content.treasure.gems; for (let i = 0; i < n; i++) { const r = rowFor(tbl, rng.int(1, 100)); if (!r) continue; const v = Math.round(gpValue(r.value, rng)); const ex = r.examples.split(/;\s*/); const nm = rng.pick(ex).replace(/^\w/, (x) => x.toUpperCase()); out.items.push(makeTrade(gm[2] === 'art' ? nm : `${nm.split(',')[0]} (gem)`, v)); out.value += v; } return; }
    const g = gpValue(spec, rng); out.gold += g; out.value += g;
  };
  for (const col of ['coins', 'goods', 'items'] as const) { const r = rowFor(row[col], rng.int(1, 100)); if (r) handle(r.v); }
  out.gold = Math.round(out.gold); return out;
}
/** Loot for a won encounter: the SRD treasure rolls scaled by each creature's Treasure entry and by party size (the SRD assumes four). */
export function encounterLoot(content: Content, rng: Rng, foes: Monster[], party: Party, partyLevels: number[]): Loot {
  const el = Math.max(1, encounterLevel(foes)); const powers = foes.map((f) => Math.pow(2, f.cr / 2)); const tot = powers.reduce((a, b) => a + b, 0) || 1;
  let mult = foes.reduce((s, f, i) => s + treasureMult(f.treasure) * powers[i], 0) / tot; const rank = Math.max(0, ...foes.map((f) => (f.rank === 'alpha' ? 0.5 : f.rank === 'boss' ? 1 : f.rank === 'area' ? 2 : f.rank === 'region' ? 3 : 0)));
  mult = mult * (partyLevels.length / 4) + rank; const apl = partyLevels.reduce((a, b) => a + b, 0) / Math.max(1, partyLevels.length);
  const cap = Math.max(1500, (content.treasure.perEncounter[String(Math.min(20, Math.round(apl) + 3))] ?? 3000) * 2.5); const out: Loot = { gold: 0, items: [], value: 0 };
  let rolls = Math.floor(mult) + (rng.chance(mult - Math.floor(mult)) ? 1 : 0);
  for (let i = 0; i < rolls; i++) { const l = rollTreasureRow(content, rng, el, { party, cap }); out.gold += l.gold; out.items.push(...l.items); out.value += l.value; }
  if (!rolls || (!out.gold && !out.items.length)) { const cr = Math.max(...foes.map((f) => f.cr)); if (rng.chance(0.35)) { const v = Math.max(1, Math.round(4 * Math.max(0.5, cr) * foes.length ** 0.5)); out.items.push(makeTrade(rng.pick(['Pelt', 'Fangs', 'Hide', 'Claws', 'Scales', 'Trophy']) + ` (${foes[0].name})`, v)); out.value += v; } }
  void rolls; return out;
}
/** Loot for a quest reward or cache at a given encounter level. */
export function levelLoot(content: Content, rng: Rng, level: number, rolls: number, party: Party): Loot { const out: Loot = { gold: 0, items: [], value: 0 }; for (let i = 0; i < rolls; i++) { const l = rollTreasureRow(content, rng, level, { party, cap: 20000 }); out.gold += l.gold; out.items.push(...l.items); out.value += l.value; } return out; }
export const budgetForLevel = (content: Content, level: number) => content.treasure.perEncounter[String(Math.max(1, Math.min(20, Math.round(level))))] ?? 300;

// ---------- shops ----------
export interface ShopOpts { tier: number; partyLevel: number; party: Party }
/** Vendor stock: SRD gear and goods, with better and magical wares in bigger settlements. */
export function shopStock(content: Content, rng: Rng, o: ShopOpts, n = 8): Item[] {
  const out: Item[] = []; const cap = Math.max(1000, budgetForLevel(content, o.partyLevel + 2) * 2.2);
  for (const id of ['torch', 'sunrod', 'antitoxin_vial', 'alchemist_s_fire_flask', 'acid_flask']) out.push(makeGood(content, id, 99));
  if (o.tier >= 2) out.push(makeGood(content, 'healer_s_kit', 9), makeGood(content, 'holy_water_flask', 9), makeGood(content, 'thunderstone', 9));
  const pots = Object.values(content.magicItems).filter((m) => m.kind === 'potionHeal' && m.price <= (o.tier >= 2 ? 800 : 100)); for (const p of pots) { const it = makeMagic(content, p); it.qty = 9; out.push(it); }
  const maxScroll = o.tier >= 3 ? 5 : o.tier === 2 ? 3 : 1;
  for (let i = 0; i < o.tier + 1; i++) { const sc = randomScroll(content, rng, o.tier >= 3 ? 'medium' : 'minor', o.party, maxScroll, o.partyLevel); if (sc) { sc.qty = rng.int(1, 2); out.push(sc); } }
  if (o.tier >= 2) { const wands = activatedList(content).filter((d) => d.form === 'wand' && d.price <= Math.min(cap, o.tier >= 3 ? 30000 : 5000)); for (let i = 0; i < o.tier - 1 && wands.length; i++) out.push(makeActivated(content, rng.pick(wands), 50, o.partyLevel)); }
  if (o.tier >= 3 && rng.chance(0.6)) { const staffs = activatedList(content).filter((d) => d.form === 'staff' && d.price <= cap * 1.5); if (staffs.length) out.push(makeActivated(content, rng.pick(staffs), 50, o.partyLevel)); }
  const weapons = Object.values(content.weapons).filter((w) => !NON_LOOT_WEAPONS.test(w.id) && (w.category === 'simple' || (o.tier >= 2 && w.category === 'martial') || (o.tier === 1 && rngHash(w.id) % 3 === 0 && w.category === 'martial')));
  const armors = Object.values(content.armor).filter((a) => a.cost <= (o.tier === 1 ? 60 : o.tier === 2 ? 250 : 2000));
  for (let i = 0; i < n; i++) {
    const r = rng.next();
    if (r < 0.4) out.push(makeWeapon(content, rng.pick(weapons).id, { mw: rng.chance(0.3 + 0.2 * o.tier), ilvl: o.partyLevel }));
    else if (r < 0.48 && o.tier >= 2) out.push(makeWeapon(content, rng.pick(partyWeapons(content, o.party)), { material: rng.pick(o.tier >= 3 && o.partyLevel >= 5 ? (['silver', 'cold_iron', 'adamantine'] as Material[]) : (['silver', 'cold_iron'] as Material[])), ilvl: o.partyLevel }));
    else if (r < 0.7) out.push(makeArmor(content, rng.pick(armors).id, { mw: rng.chance(0.3), ilvl: o.partyLevel }));
    else if (o.tier >= 2) out.push(randomMagic(content, rng, o.tier >= 3 && rng.chance(0.5) ? 'medium' : 'minor', { party: o.party, cap }, o.partyLevel));
    else out.push(makeWeapon(content, rng.pick(weapons).id));
  }
  return out;
}
export const sellPrice = (it: Item) => Math.max(0, Math.floor((it.kind === 'trade' ? it.value : it.value / 2) * itemQty(it)));
export const buyPrice = (it: Item) => Math.max(1, Math.round(it.value * 1.0));
export type { Weapon, Armor };
void derive;

// ---------- crafting ----------
/** Commissioned items cost 1.25 x their market value and take longer the more powerful they are. */
export const CRAFT_MARKUP = 1.25;
export const CRAFT_DAYS: Record<'minor' | 'medium' | 'major', number> = { minor: 1, medium: 3, major: 7 };
/** The smallest settlement tier whose artisans can make an item of this tier (village 1, town 2, city 3). */
export const CRAFT_MIN_TIER: Record<'minor' | 'medium' | 'major', number> = { minor: 1, medium: 2, major: 3 };
/** What to make: a magic item definition, plus a base weapon or armor for the enhancement and material entries, and any special abilities; scrolls name a spell; wands, staffs and rods name their definition. */
export interface CraftSpec { def: string; base?: string; specials?: string[]; spell?: string; type?: 'arcane' | 'divine' }
export interface CraftQuote { item: Item; price: number; days: number; tier: 'minor' | 'medium' | 'major'; name: string }
/** The craft tier of an enchanted item from what its bonus and abilities cost over the plain bonus: up to +1 minor, up to +3 medium, more major. */
function bonusTier(content: Content, it: Item, k: number): 'minor' | 'medium' | 'major' { const t = totalBonus(content, it); const b = Math.sqrt((t * t * k + flatOf(content, it)) / k); return b <= 1.0001 ? 'minor' : b <= 3.0001 ? 'medium' : 'major'; }
export function craftQuote(content: Content, spec: CraftSpec): CraftQuote | null {
  const quote = (item: Item, tier: 'minor' | 'medium' | 'major'): CraftQuote => ({ item, price: Math.ceil(item.value * CRAFT_MARKUP), days: CRAFT_DAYS[tier], tier, name: item.name });
  if (spec.def === 'scroll') { const sc = makeScroll(content, spec.spell ?? '', spec.type ?? 'arcane'); return sc ? quote(sc, tierOfScroll(sc.act!.level ?? 1)) : null; }
  const ad = content.activated[spec.def]; if (ad) return quote(makeActivated(content, ad, ad.charges), tierOfPrice(ad.price));
  const def = content.magicItems[spec.def]; if (!def) return null; let item: Item; const have: string[] = [];
  const addAll = (kind: SpecialKind, w: import('../content/types').Weapon | undefined, e: number) => { for (const id of spec.specials ?? []) { const d = content.specials[id]; if (!d || !canAdd(content, kind, w, e, have, d)) return false; have.push(id); } return true; };
  if (def.kind === 'weaponEnh' || def.kind === 'weaponMat') { const w = content.weapons[spec.base ?? '']; if (!w) return null; if (def.kind === 'weaponEnh' && !addAll('weapon', w, def.bonus ?? 0)) return null; item = makeWeapon(content, w.id, def.kind === 'weaponEnh' ? { enchant: def.bonus, specials: have } : { material: def.material }); return quote(item, have.length ? bonusTier(content, item, 2000) : def.tier); }
  else if (def.kind === 'armorEnh' || def.kind === 'shieldEnh') { const a = content.armor[spec.base ?? '']; if (!a || (def.kind === 'shieldEnh') !== (a.kind === 'shield')) return null; if (!addAll(a.kind === 'shield' ? 'shield' : 'armor', undefined, def.bonus ?? 0)) return null; item = makeArmor(content, a.id, { enchant: def.bonus, specials: have }); return quote(item, have.length ? bonusTier(content, item, 1000) : def.tier); }
  else item = makeMagic(content, def);
  return quote(item, def.tier);
}
