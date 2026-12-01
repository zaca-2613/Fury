import type { Content, Weapon, Armor } from '../content/types';
import type { Item, Character, Party, EquipSlot } from './types';
import { ARMOR_SLOTS } from './types';
import type { Rng } from '../core/rng';

let uidCounter = 0;
export const newUid = (rng: Rng) => `i${(uidCounter++).toString(36)}${rng.int(0, 1e6).toString(36)}`;

export const weaponPrice = (w: Weapon) => Math.round(4 * (w.max - 100) / 5 + (w.range ? 12 : 0) + 6);

/** Loot categories: weapon, shield, the five armor slots, and the four trinket slots. */
export type Category = 'weapon' | 'shield' | 'helm' | 'torso' | 'gloves' | 'legs' | 'boots' | 'belt' | 'neck' | 'ring' | 'cloak';
export const CATEGORIES: Category[] = ['weapon', 'shield', 'helm', 'torso', 'gloves', 'legs', 'boots', 'belt', 'neck', 'ring', 'cloak'];
export const itemCategory = (it: Item): Category | null => (it.kind === 'weapon' ? 'weapon' : it.kind === 'shield' ? 'shield' : (it.kind === 'armor' || it.kind === 'trinket') && it.slot ? (it.slot as Category) : null);
const affixCats = (cat: Category) => new Set<string>([cat, ...(cat === 'weapon' || cat === 'shield' ? [] : ['helm', 'torso', 'gloves', 'legs', 'boots'].includes(cat) ? ['armor'] : ['trinket'])]);

function applyAffixes(it: Item, content: Content, ids: string[]) {
  for (const id of ids) {
    const a = content.items.affixes.find((x) => x.id === id); if (!a) continue;
    it.affixes.push(id);
    for (const [k, v] of Object.entries(a.mods)) it.mods[k] = (it.mods[k] ?? 0) + v;
    it.name = a.kind === 'prefix' ? `${a.name} ${it.name}` : `${it.name} ${a.name}`;
    it.tv = Math.max(it.tv, a.minTV); it.value = Math.round(it.value * (1 + a.minTV));
  }
}
export function makeGear(content: Content, rng: Rng, kind: 'weapon' | 'armor' | 'shield', baseId: string, qualityId = 'standard', affixIds: string[] = []): Item {
  const q = content.items.qualities.find((x) => x.id === qualityId) ?? content.items.qualities[1];
  const base = kind === 'weapon' ? content.weapons[baseId] : content.armor[baseId];
  if (!base) throw new Error(`unknown ${kind} ${baseId}`);
  const price = kind === 'weapon' ? weaponPrice(base as Weapon) : (base as Armor).price;
  const it: Item = { uid: newUid(rng), kind, baseId, name: `${q.name ? q.name + ' ' : ''}${base.name}`.trim(), quality: q.id, affixes: [], mods: {}, value: Math.max(1, Math.round(price * q.valueMult)), tv: q.tv };
  if (kind === 'armor') it.slot = (base as Armor).slot as Item['slot'];
  if (kind === 'weapon') it.mods.cmb = q.cmb; else it.mods.def = q.def;
  applyAffixes(it, content, affixIds);
  return it;
}
export function makeConsumable(content: Content, rng: Rng, id: string, qty = 1): Item {
  const c = content.items.consumables.find((x) => x.id === id)!;
  return { uid: newUid(rng), kind: 'consumable', baseId: id, name: c.name, affixes: [], mods: {}, value: c.price, tv: c.tv, qty };
}
export function makeTrinket(content: Content, rng: Rng, baseId: string, affixIds: string[] = []): Item {
  const b = content.items.trinkets.find((t) => t.id === baseId)!;
  const it: Item = { uid: newUid(rng), kind: 'trinket', baseId, slot: b.slot, name: b.name, affixes: [], mods: {}, value: 10, tv: 0 };
  applyAffixes(it, content, affixIds); return it;
}

function pickAffixes(content: Content, rng: Rng, cat: Category, tv: number, count: number): string[] {
  const cats = affixCats(cat);
  let pool = content.items.affixes.filter((a) => a.minTV <= tv && a.slots.some((s) => cats.has(s)));
  const out: string[] = []; const kinds = new Set<string>();
  for (let i = 0; i < count && pool.length; i++) {
    const a = rng.weighted(pool, (x) => 1 + x.minTV * 0.5); out.push(a.id); kinds.add(a.kind);
    pool = pool.filter((x) => x.id !== a.id && !(x.kind === a.kind && kinds.has(x.kind)));
  }
  return out;
}
/** Create one item of a category at a Treasure Value. Weapons/armor are mundane or magical by TV; trinkets are always magical. */
export function randomItem(content: Content, rng: Rng, tv: number, cat?: Category, genotypes: string[] = []): Item {
  const L = content.items.loot;
  if (!cat) {
    const w = (c: Category) => { const base = L.categoryWeights[c] ?? 0; if (!genotypes.length) return base; return base * (genotypes.reduce((s, g) => s + (L.genotypeBias[g]?.[c] ?? 1), 0) / genotypes.length); };
    cat = rng.weighted(CATEGORIES, w);
  }
  const tvi = Math.max(0, Math.min(5, tv));
  const q = rng.weighted(content.items.qualities.filter((x) => x.tv <= tv), (x) => x.weight);
  const magic = rng.chance(L.magicChanceByTV[tvi] ?? 0);
  const nAff = (cat === 'belt' || cat === 'neck' || cat === 'ring' || cat === 'cloak') && L.trinketAlwaysMagic ? Math.max(1, rng.int(1, L.maxAffixesByTV[tvi] ?? 1)) : magic ? rng.int(1, Math.max(1, L.maxAffixesByTV[tvi] ?? 1)) : 0;
  let it: Item;
  if (cat === 'weapon') it = makeGear(content, rng, 'weapon', rng.pick(Object.values(content.weapons).filter((w) => w.id !== 'fist')).id, q.id);
  else if (cat === 'shield') it = makeGear(content, rng, 'shield', rng.pick(Object.values(content.armor).filter((a) => a.slot === 'shield')).id, q.id);
  else if (cat === 'belt' || cat === 'neck' || cat === 'ring' || cat === 'cloak') it = makeTrinket(content, rng, rng.pick(content.items.trinkets.filter((t) => t.slot === cat)).id);
  else {
    const pool = Object.values(content.armor).filter((a) => a.slot === cat);
    // heavier pieces need higher treasure: weight by price vs. TV budget
    const budget = 30 * tv * tv + 20; const p = rng.weighted(pool, (a) => (a.price <= budget ? 1 + a.price / 40 : 0.1));
    it = makeGear(content, rng, 'armor', p.id, q.id);
  }
  const ids = pickAffixes(content, rng, cat, tv, nAff); applyAffixes(it, content, ids);
  return it;
}
/** @deprecated kept for callers that want "some gear"; uses the loot table's category weights. */
export const randomGear = (content: Content, rng: Rng, tv: number, genotypes: string[] = []) => randomItem(content, rng, tv, undefined, genotypes);

/** Loot for a Treasure Value (SRD TV 1-5). Trade goods are converted to gold; gear comes from the data-driven loot table. */
export function rollTreasure(content: Content, rng: Rng, tv: number, opts: { genotypes?: string[] } = {}): { gold: number; items: Item[]; tv: number } {
  const L = content.items.loot; const items: Item[] = []; let gold = 0;
  const trade = content.items.trade.filter((t) => t.tv === tv || (t.tv === tv - 1 && rng.chance(L.tradeLowerTVChance)));
  if (trade.length) { const t = rng.pick(trade); gold += rng.int(t.gold[0], t.gold[1]); }
  const rolls = 1 + (tv >= L.extraRollTV ? 1 : 0);
  for (let i = 0; i < rolls; i++) if (rng.chance(L.gearChanceBase + L.gearChancePerTV * tv)) items.push(randomItem(content, rng, tv, undefined, opts.genotypes ?? []));
  const cons = content.items.consumables.filter((c) => c.tv <= tv && c.tv > 0);
  if (cons.length && rng.chance(L.consumableChance)) items.push(makeConsumable(content, rng, rng.pick(cons).id, rng.int(1, 2)));
  return { gold, items, tv };
}
export const tvForLevel = (content: Content, level: number, rng: Rng) => { const r = content.items.tvByLevel[Math.min(level - 1, content.items.tvByLevel.length - 1)] ?? [1, 2]; return rng.int(r[0], r[1]); };
/** SRD Treasure rule: compare TV (reduced for party size) to Wealth Level. */
export function applyTreasureToWL(party: Party, tv: number): void {
  const eff = party.members.length > 6 ? tv - 1 : tv;
  if (party.wl < eff) party.wl = eff; else if (party.wl === eff) party.wl += 1;
  party.wl = Math.min(party.wl, 6);
}
export function addToInventory(party: Party, it: Item) {
  if (it.kind === 'consumable') { const e = party.inventory.find((x) => x.baseId === it.baseId && x.kind === 'consumable'); if (e) { e.qty = (e.qty ?? 1) + (it.qty ?? 1); return; } }
  party.inventory.push(it);
}

// ---------------- equipping ----------------
export const isTwoHanded = (content: Content, it?: Item) => !!it && it.kind === 'weapon' && content.weapons[it.baseId]?.hands === 2;
/** Slots an item can go in. */
export function slotsFor(content: Content, it: Item): EquipSlot[] {
  if (it.kind === 'weapon') return isTwoHanded(content, it) ? ['main'] : ['main', 'off'];
  if (it.kind === 'shield') return ['off'];
  if (it.kind === 'armor') return [it.slot as EquipSlot];
  if (it.kind === 'trinket') return it.slot === 'ring' ? ['ring1', 'ring2'] : it.slot === 'neck' ? ['neck'] : [it.slot as EquipSlot];
  return [];
}
export function equipItem(content: Content, c: Character, party: Party, it: Item, slot?: EquipSlot): string | null {
  const cands = slotsFor(content, it); if (!cands.length) return 'That cannot be equipped.';
  let target = slot && cands.includes(slot) ? slot : cands.find((s) => !c.equip[s]) ?? cands[0];
  const take = (s: EquipSlot) => { const prev = c.equip[s]; if (prev) { party.inventory.push(prev); delete c.equip[s]; } };
  if (it.kind === 'weapon' && target === 'off') { if (isTwoHanded(content, c.equip.main)) take('main'); if (content.weapons[it.baseId].range) return 'A ranged weapon cannot be wielded in the off hand.'; if (!c.equip.main) { target = 'main'; } }
  if (it.kind === 'weapon' && isTwoHanded(content, it)) take('off');
  if (it.kind === 'shield' && isTwoHanded(content, c.equip.main)) take('main');
  take(target); c.equip[target] = it; party.inventory = party.inventory.filter((x) => x.uid !== it.uid); return null;
}
export function unequipSlot(c: Character, party: Party, slot: EquipSlot) { const it = c.equip[slot]; if (it) { party.inventory.push(it); delete c.equip[slot]; } }
/** Convert saves from the old 4-slot layout. */
export function migrateEquip(c: Character) {
  const e = c.equip as Record<string, Item | undefined>;
  if (e.weapon) { c.equip.main = e.weapon; delete e.weapon; }
  if (e.armor) { const a = e.armor; a.slot = 'torso'; c.equip.torso = a; delete e.armor; }
  if (e.shield) { c.equip.off = e.shield; delete e.shield; }
  if (e.trinket) { const t = e.trinket; t.slot = t.slot ?? 'neck'; c.equip.neck = t; delete e.trinket; }
}

const COMBAT_SKILLS = ['blades', 'blunt', 'polearms', 'brawl', 'ranged'] as const; // tie-break order: melee first
const CASTERS = ['wizard', 'sage', 'animist'];
function weaponForSkill(skill: string, voc: string): string {
  switch (skill) {
    case 'blades': return ({ warrior: 'longsword', champion: 'arming', rogue: 'shortsword', dabbler: 'rapier' } as Record<string, string>)[voc] ?? 'dagger';
    case 'blunt': return ({ warrior: 'heavymace', champion: 'heavymace', rogue: 'lightmace', dabbler: 'lightmace' } as Record<string, string>)[voc] ?? 'club';
    case 'polearms': return 'shortspear';
    case 'ranged': return CASTERS.includes(voc) ? 'sling' : 'shortbow';
    default: return 'dagger';
  }
}
/** Which weapons a new character starts with: one per combat skill they actually invested in (ranks beyond their culture's, plus vocation specialty picks), best first, max three. */
export function startingWeapons(content: Content, c: Character): { primary: string; others: string[]; skills: string[] } {
  const voc = content.vocations[c.vocationId]; const cul = content.cultures[c.cultureId];
  const score = (id: string) => Math.max(0, (c.ranks[id] ?? 0) - (cul.skillRanks[id] ?? 0)) * 5 + Math.max(0, ...c.vocChoices.map((v, i) => (v === id ? voc.choiceBonuses[i] ?? 0 : 0)));
  let picked = COMBAT_SKILLS.filter((id) => score(id) > 0).sort((a, b) => score(b) - score(a)).slice(0, 3) as string[];
  if (!picked.length) picked = [COMBAT_SKILLS.slice().sort((a, b) => (c.ranks[b] ?? 0) - (c.ranks[a] ?? 0))[0]];
  const ids: string[] = []; for (const sk of picked) { const w = weaponForSkill(sk, c.vocationId); if (!ids.includes(w)) ids.push(w); }
  return { primary: ids[0], others: ids.slice(1), skills: picked };
}
export function startingKit(content: Content, rng: Rng, c: Character, party: Party) {
  const wear: Record<string, string[]> = {
    warrior: ['chainshirt', 'leather_cap', 'leather_gloves', 'leather_boots'], rogue: ['leather', 'leather_gloves', 'leather_boots'], wizard: ['shoes'], animist: ['furs', 'shoes'],
    champion: ['boiled', 'leather_cap', 'leather_boots'], dabbler: ['leather', 'leather_boots'], sage: ['shoes'],
  };
  const style = ({ warrior: 'shield', champion: 'shield', rogue: 'dagger', dabbler: 'dagger' } as Record<string, string>)[c.vocationId];
  const { primary, others } = startingWeapons(content, c); const pw = content.weapons[primary];
  c.equip.main = makeGear(content, rng, 'weapon', primary);
  const oneHandMelee = pw.hands === 1 && !pw.range;
  if (style === 'shield') { const sh = makeGear(content, rng, 'shield', 'roundshield'); if (oneHandMelee) c.equip.off = sh; else addToInventory(party, sh); }
  else if (style === 'dagger' && oneHandMelee && primary !== 'dagger') c.equip.off = makeGear(content, rng, 'weapon', 'dagger');
  for (const w of wear[c.vocationId] ?? []) { const it = makeGear(content, rng, 'armor', w); c.equip[it.slot as EquipSlot] = it; }
  for (const w of others) addToInventory(party, makeGear(content, rng, 'weapon', w));
}
export { ARMOR_SLOTS };
