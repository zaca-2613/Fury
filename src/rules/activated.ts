import type { ActivatedDef, Content, SpellDef } from '../content/types';
import type { ActState, Character, Item, Party } from './types';
import type { Rng } from '../core/rng';
import { SPELLBOOK } from './spellbook';
import { abilityScores, casterLevel, classOf } from './character';
import { mod } from './dice';

/** Activated items: scrolls (one spell, once), wands (one spell, 50 charges), staffs (several spells, charges per spell) and rods (unique powers, usually a few uses a day). */
export const FULL_CHARGES = 50;
export const ARCANE = ['wizard', 'sorcerer', 'bard']; export const DIVINE = ['cleric', 'druid', 'paladin', 'ranger'];
let uidc = 1; const uid = (p: string) => `${p}${Date.now().toString(36)}${(uidc++).toString(36)}z`;

// Powers of rods that are not spells in the book: a thunderclap is a cone of sonic damage.
Object.defineProperty(SPELLBOOK, 'rod_thunderclap', { enumerable: false, value: { k: 'dmg', dice: () => '2d6', type: 'sonic', rng: 'self', area: 'cone', save: 'fort', half: true } }); // listed only for items, not for spell books
export const VIRTUAL_SPELLS: Record<string, SpellDef> = {
  rod_thunderclap: { id: 'rod_thunderclap', name: 'Thunderclap', school: 'evocation [sonic]', levels: {}, components: '', castTime: '1 standard action', range: 'cone', target: '', duration: 'instant', save: 'Fortitude partial', sr: 'no', text: 'A deafening noise bursts from the rod: 2d6 sonic damage in a cone (Fortitude DC 16 half).' },
};
export const spellOf = (content: Content, id: string): SpellDef | undefined => content.spells[id] ?? VIRTUAL_SPELLS[id];
/** A spell can go into an item if the engine can play it in battle (not a pure map spell). */
export const itemSpellOk = (content: Content, id: string) => { const e = SPELLBOOK[id]; return !!e && e.k !== 'util' && !!spellOf(content, id); };
/** Lowest level at which an arcane or divine class gets the spell (the level the SRD prices a scroll at). */
export function itemSpellLevel(content: Content, id: string, type?: 'arcane' | 'divine'): number | undefined {
  const sp = content.spells[id]; if (!sp) return undefined; const lv = (type === 'arcane' ? ARCANE : type === 'divine' ? DIVINE : [...ARCANE, ...DIVINE]).map((c) => sp.levels[c]).filter((x) => x !== undefined); return lv.length ? Math.min(...lv) : undefined;
}
export const scrollCl = (level: number) => Math.max(1, 2 * level - 1);
/** SRD pricing: a scroll costs spell level x caster level x 25 gp (a 0-level spell counts as half a level); a wand 750 gp per level x caster level for 50 charges. */
export const scrollPrice = (level: number, cl: number) => (level === 0 ? 0.5 : level) * cl * 25;
export const wandPrice = (level: number, cl: number) => (level === 0 ? 0.5 : level) * cl * 750;

// ---------- definitions in play ----------
export function staffSpells(content: Content, def: ActivatedDef): { spell: string; charges: number; level: number }[] {
  return (def.spells ?? []).filter((s) => itemSpellOk(content, s.spell)).map((s) => ({ spell: s.spell, charges: s.charges, level: s.level ?? itemSpellLevel(content, s.spell) ?? 1 }));
}
/** Wands whose spell works in battle, staffs with at least half of their spells working, rods that are implemented. */
export function playable(content: Content, def: ActivatedDef): boolean {
  if (def.form === 'wand') return !!def.spell && itemSpellOk(content, def.spell); if (def.form === 'staff') { const n = staffSpells(content, def).length; return n > 0 && n * 2 >= (def.spells?.length ?? 1) || !!def.weapon && n > 0; } return true;
}
export const activatedList = (content: Content) => Object.values(content.activated).filter((d) => playable(content, d));
export type CraftTier = 'minor' | 'medium' | 'major';
export const tierOfPrice = (price: number): CraftTier => (price <= 5000 ? 'minor' : price <= 40000 ? 'medium' : 'major');
export const tierOfScroll = (level: number): CraftTier => (level <= 2 ? 'minor' : level <= 5 ? 'medium' : 'major');

// ---------- construction ----------
export const actValue = (content: Content, it: Item): number => { const d = it.act?.def ? content.activated[it.act.def] : undefined; return d && d.charges ? Math.round(d.price * Math.max(0, it.act!.charges ?? 0) / d.charges) : it.value; };
export function makeScroll(content: Content, spell: string, type: 'arcane' | 'divine', ilvl?: number): Item | null {
  const level = itemSpellLevel(content, spell, type); const sp = content.spells[spell]; if (level === undefined || !sp || !itemSpellOk(content, spell)) return null; const cl = scrollCl(level);
  return { uid: uid('sc'), kind: 'scroll', baseId: `scroll_${spell}_${type}`, name: `Scroll of ${sp.name}`, act: { spell, level, cl, type }, value: scrollPrice(level, cl), qty: 1, ilvl };
}
export function makeActivated(content: Content, def: ActivatedDef, charges?: number, ilvl?: number): Item {
  const ch = def.form === 'rod' ? undefined : Math.max(0, Math.min(def.charges ?? FULL_CHARGES, charges ?? def.charges ?? FULL_CHARGES)); const act: ActState = { def: def.id, cl: def.cl, ...(def.spell ? { spell: def.spell, level: def.level } : {}), ...(ch !== undefined ? { charges: ch } : {}), used: {} };
  const value = def.charges && ch !== undefined ? Math.round(def.price * ch / def.charges) : def.price;
  if (def.weapon) return { uid: uid('wd'), kind: 'weapon', baseId: def.weapon.base, name: def.name, enchant: def.weapon.enchant, masterwork: true, specials: def.weapon.specials, act, value, ilvl };
  return { uid: uid(def.form === 'wand' ? 'wa' : def.form === 'staff' ? 'st' : 'rd'), kind: def.form, baseId: def.id, name: def.name, act, value, ilvl };
}
/** Random charges for a found wand or staff: partly used, like the SRD's d%/2 rule, at least a few. */
export const foundCharges = (rng: Rng) => Math.max(3, Math.floor(rng.int(1, 100) / 2));

// ---------- using ----------
export interface Use {
  key: string; label: string; item: Item; kind: 'spell' | 'meta' | 'flag' | 'aegis' | 'wonder'; spell?: string; level: number; cl: number; dc: number; /** charges spent */ cost: number; perDay?: number; free?: boolean; /** anyone may use it, no check */ anyone?: boolean;
  meta?: 'empower' | 'extend' | 'maximize' | 'quicken'; maxLevel?: number; flag?: string; text: string;
}
/** Save DC of a spell cast from an item that has no wielder ability: 10 + spell level + the lowest ability modifier that can cast it (SRD). */
export const itemDc = (level: number) => 10 + level + Math.floor(level / 2);
const rodText = (d: ActivatedDef) => d.text ?? '';
/** What the item can do for this hero (empty if it is an inert item). Staffs use the wielder's casting ability and caster level when better. */
export function usesOf(content: Content, c: Character | undefined, it: Item): Use[] {
  const a = it.act; if (!a) return []; const def = a.def ? content.activated[a.def] : undefined; const out: Use[] = [];
  if (it.kind === 'scroll' && a.spell) { const sp = spellOf(content, a.spell); if (sp) out.push({ key: 'cast', label: sp.name, item: it, kind: 'spell', spell: a.spell, level: a.level ?? 1, cl: a.cl, dc: itemDc(a.level ?? 1), cost: 1, text: `scroll, caster level ${a.cl}` }); return out; }
  if (!def) return out;
  if (def.form === 'wand' && a.spell) { const sp = spellOf(content, a.spell); if (sp && itemSpellOk(content, a.spell)) out.push({ key: 'cast', label: sp.name, item: it, kind: 'spell', spell: a.spell, level: a.level ?? 1, cl: a.cl, dc: itemDc(a.level ?? 1), cost: 1, text: `wand, caster level ${a.cl}, ${a.charges ?? 0} charges` }); return out; }
  if (def.form === 'staff') {
    const wielderCl = c ? casterLevel(c, content) : 0; const cls = c ? classOf(c, content) : undefined; const ab = cls?.casting ? mod(abilityScores(c!)[cls.casting.ability]) : undefined;
    for (const s of staffSpells(content, def)) { const sp = spellOf(content, s.spell)!; const dc = ab !== undefined ? Math.max(itemDc(s.level), 10 + s.level + ab) : itemDc(s.level); out.push({ key: s.spell, label: sp.name, item: it, kind: 'spell', spell: s.spell, level: s.level, cl: Math.max(def.cl, wielderCl), dc, cost: s.charges, text: `staff, ${s.charges} charge${s.charges > 1 ? 's' : ''}, ${a.charges ?? 0} left` }); }
    return out;
  }
  const r = def.rod; if (!r) return out;
  if (r.kind === 'meta') out.push({ key: 'meta', label: `${r.meta[0].toUpperCase()}${r.meta.slice(1)} spell`, item: it, kind: 'meta', meta: r.meta, maxLevel: r.maxLevel, level: 0, cl: def.cl, dc: 0, cost: 0, perDay: r.perDay, anyone: true, text: `${r.perDay}/day, spells up to level ${r.maxLevel}` });
  else if (r.kind === 'wonder') out.push({ key: 'wonder', label: 'Rod of wonder', item: it, kind: 'wonder', level: 0, cl: def.cl, dc: 0, cost: 0, anyone: true, text: 'a random effect on a foe' });
  else for (const p of r.powers) {
    const base = { item: it, cost: 0, perDay: 1, anyone: true, cl: def.cl };
    if (p === 'prayer') out.push({ ...base, key: p, label: 'Prayer', kind: 'spell', spell: 'prayer', level: 3, dc: itemDc(3), text: 'once a day: blesses the party' });
    else if (p === 'aegis') out.push({ ...base, key: p, label: 'Aegis', kind: 'aegis', level: 0, dc: 0, free: true, text: 'once a day, free: +4 deflection AC and +4 saves for the fight' });
    else if (p === 'thunder') out.push({ ...base, key: p, label: 'Thunder', kind: 'flag', flag: 'thunder', level: 0, dc: 16, free: true, text: 'once a day, free: your next hit stuns (Fort DC 16 negates)' });
    else if (p === 'lightning') out.push({ ...base, key: p, label: 'Lightning', kind: 'flag', flag: 'lightning', level: 0, dc: 0, free: true, text: 'once a day, free: your next hit adds 2d6 electricity' });
    else if (p === 'thunderclap') out.push({ ...base, key: p, label: 'Thunderclap', kind: 'spell', spell: 'rod_thunderclap', level: 2, dc: 16, text: 'once a day: 2d6 sonic in a cone (Fort DC 16 half)' });
    else if (p === 'lightning_stroke') out.push({ ...base, key: p, label: 'Lightning stroke', kind: 'spell', spell: 'lightning_bolt', level: 3, dc: 16, text: 'once a day: 9d6 electricity in a line (Reflex DC 16 half)' });
  }
  void rodText; return out;
}
/** The uses of everything a hero can reach: the pack, and what is held in the main hand (a staff or rod that is also a weapon). */
export function itemsOf(party: Party, c?: Character): Item[] { const l = party.inventory.filter((i) => i.act); if (c?.equip.main?.act) l.push(c.equip.main); return l; }
export interface Elig { ok: boolean; via?: 'class' | 'umd' | 'free'; dc?: number; why?: string }
/** Can this hero use that? Spell items need the spell on the class list (and the casting ability), or Use Magic Device (DC 20, or 20 + caster level for a scroll). Rods are for anyone. */
export function eligibility(content: Content, c: Character, it: Item, u: Use): Elig {
  if (u.kind !== 'spell' || u.anyone) return { ok: true, via: 'free' }; const sp = content.spells[u.spell!]; const cls = classOf(c, content); const lv = sp?.levels[c.classId];
  if (cls.casting && lv !== undefined && (it.kind !== 'scroll' || it.act?.type === cls.casting.type)) { if (abilityScores(c)[cls.casting.ability] >= 10 + lv) return { ok: true, via: 'class' }; return { ok: false, why: `needs ${cls.casting.ability.toUpperCase()} ${10 + lv}` }; }
  if ((c.skills.use_magic_device ?? 0) >= 1) return { ok: true, via: 'umd', dc: it.kind === 'scroll' ? 20 + u.cl : 20 };
  return { ok: false, why: 'not on your spell list (Use Magic Device needed)' };
}
/** Is there anything left in the item for this use? */
export function available(it: Item, u: Use): boolean {
  if (it.kind === 'scroll') return (it.qty ?? 1) >= 1; if (u.cost > 0 && (it.act?.charges ?? 0) < u.cost) return false; if (u.perDay !== undefined && (it.act?.used?.[u.key] ?? 0) >= u.perDay) return false; return true;
}
export const usesLeft = (it: Item, u: Use) => (u.perDay === undefined ? Infinity : u.perDay - (it.act?.used?.[u.key] ?? 0));
/** New day: rods regain their daily uses. */
export function restItems(party: Party) { for (const it of [...party.inventory, ...party.members.flatMap((m) => Object.values(m.equip))]) if (it?.act?.used) it.act.used = {}; }
/** Spend a use: a charge, a daily use, or the scroll. */
export function spend(content: Content, party: Party, it: Item, u: Use) {
  if (it.kind === 'scroll') { it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) party.inventory = party.inventory.filter((i) => i !== it); return; }
  if (it.act && u.cost) { it.act.charges = Math.max(0, (it.act.charges ?? 0) - u.cost); it.value = actValue(content, it); }
  if (it.act && u.perDay !== undefined) { it.act.used ??= {}; it.act.used[u.key] = (it.act.used[u.key] ?? 0) + 1; }
}
export const charges = (it: Item) => it.act?.charges;
export const isActivated = (it: Item) => !!it.act;
