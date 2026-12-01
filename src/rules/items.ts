import type { Content, Weapon, Armor } from '../content/types';
import type { Item, Character, Party } from './types';
import type { Rng } from '../core/rng';

let uidCounter = 0;
export const newUid = (rng: Rng) => `i${(uidCounter++).toString(36)}${rng.int(0, 1e6).toString(36)}`;

export const weaponPrice = (w: Weapon) => Math.round(4 * (w.max - 100) / 5 + (w.range ? 12 : 0) + 6);
export const armorPrice = (a: Armor) => (a.slot === 'shield' ? 10 + a.meleeDef * 2 : a.armorType === 'LA' ? 20 : a.armorType === 'MA' ? 60 : a.armorType === 'HA' ? 150 : 15);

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
  const price = kind === 'weapon' ? weaponPrice(base as Weapon) : armorPrice(base as Armor);
  const it: Item = { uid: newUid(rng), kind, baseId, name: `${q.name ? q.name + ' ' : ''}${base.name}`.trim(), quality: q.id, affixes: [], mods: {}, value: Math.max(1, Math.round(price * q.valueMult)), tv: q.tv };
  if (kind === 'weapon') it.mods.cmb = q.cmb; else it.mods.def = q.def;
  applyAffixes(it, content, affixIds);
  return it;
}
export function makeConsumable(content: Content, rng: Rng, id: string, qty = 1): Item {
  const c = content.items.consumables.find((x) => x.id === id)!;
  return { uid: newUid(rng), kind: 'consumable', baseId: id, name: c.name, affixes: [], mods: {}, value: c.price, tv: c.tv, qty };
}
export function makeTrinket(content: Content, rng: Rng, tv: number): Item {
  const pool = content.items.affixes.filter((a) => a.slots.includes('trinket') && a.minTV <= tv);
  const a = pool.length ? rng.pick(pool) : undefined;
  const it: Item = { uid: newUid(rng), kind: 'trinket', baseId: 'trinket', name: rng.pick(content.items.trinkets), affixes: [], mods: {}, value: 20 * tv, tv };
  if (a) applyAffixes(it, content, [a.id]);
  return it;
}
export function randomGear(content: Content, rng: Rng, tv: number): Item {
  const q = rng.weighted(content.items.qualities.filter((x) => x.tv <= tv), (x) => x.weight);
  const roll = rng.next();
  const kind = roll < 0.5 ? 'weapon' : roll < 0.85 ? 'armor' : 'shield';
  const pool: { id: string }[] = kind === 'weapon' ? Object.values(content.weapons).filter((w) => w.id !== 'fist') : Object.values(content.armor).filter((a) => (kind === 'shield' ? a.slot === 'shield' : a.slot === 'body'));
  const base = rng.pick(pool);
  const aff = content.items.affixes.filter((a) => a.minTV <= tv && a.slots.includes(kind === 'weapon' ? 'weapon' : kind === 'armor' ? 'armor' : 'shield'));
  const ids: string[] = []; if (aff.length && rng.chance(0.15 * tv)) ids.push(rng.pick(aff).id);
  return makeGear(content, rng, kind, base.id, q.id, ids);
}
/** Loot for a Treasure Value (SRD TV 1-5). Returns trade goods (converted to gold) plus gear/consumables. */
export function rollTreasure(content: Content, rng: Rng, tv: number): { gold: number; items: Item[]; tv: number } {
  const items: Item[] = []; let gold = 0;
  const trade = content.items.trade.filter((t) => t.tv === tv || (t.tv === tv - 1 && rng.chance(0.4)));
  if (trade.length) { const t = rng.pick(trade); gold += rng.int(t.gold[0], t.gold[1]); }
  if (rng.chance(0.25 + 0.1 * tv)) items.push(randomGear(content, rng, tv));
  if (tv >= 3 && rng.chance(0.3)) items.push(makeTrinket(content, rng, tv));
  const cons = content.items.consumables.filter((c) => c.tv <= tv && c.tv > 0);
  if (cons.length && rng.chance(0.5)) items.push(makeConsumable(content, rng, rng.pick(cons).id, rng.int(1, 2)));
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
export function startingKit(content: Content, rng: Rng, c: Character, party: Party) {
  const kit: Record<string, { w: string; a?: string; s?: string; extra?: string[] }> = {
    warrior: { w: 'longsword', a: 'chainshirt', s: 'roundshield', extra: ['handaxe'] }, rogue: { w: 'shortsword', a: 'leather', extra: ['shortbow', 'dagger'] },
    wizard: { w: 'dagger' }, animist: { w: 'club', a: 'furs' }, champion: { w: 'arming', a: 'boiled', s: 'roundshield' },
    dabbler: { w: 'rapier', a: 'furs', extra: ['dagger'] }, sage: { w: 'dagger', extra: ['club'] },
  };
  const k = kit[c.vocationId];
  c.equip.weapon = makeGear(content, rng, 'weapon', k.w);
  if (k.a) c.equip.armor = makeGear(content, rng, 'armor', k.a);
  if (k.s) c.equip.shield = makeGear(content, rng, 'shield', k.s);
  for (const e of k.extra ?? []) addToInventory(party, makeGear(content, rng, 'weapon', e));
}
export const equipItem = (c: Character, party: Party, it: Item): boolean => {
  const slot = it.kind === 'weapon' ? 'weapon' : it.kind === 'armor' ? 'armor' : it.kind === 'shield' ? 'shield' : it.kind === 'trinket' ? 'trinket' : null;
  if (!slot) return false;
  const prev = c.equip[slot]; c.equip[slot] = it;
  party.inventory = party.inventory.filter((x) => x.uid !== it.uid);
  if (prev) party.inventory.push(prev);
  return true;
};
