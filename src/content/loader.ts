import type { Content, PackManifest } from './types';

/** files: map of path -> parsed JSON, where path ends with `<packId>/<file>.json`. Packs are merged by id. */
export function loadContent(files: Record<string, unknown>): Content {
  const byPack: Record<string, Record<string, any>> = {};
  for (const [path, data] of Object.entries(files)) {
    const m = path.replace(/\\/g, '/').match(/([^/]+)\/([^/]+)\.json$/);
    if (!m || m[1].startsWith('_')) continue;
    (byPack[m[1]] ??= {})[m[2]] = data;
  }
  const packs: PackManifest[] = Object.entries(byPack)
    .map(([id, f]) => ({ id, name: id, version: '0', priority: 0, ...(f['pack'] ?? {}) }) as PackManifest)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const c: Content = {
    packs, kins: {}, cultures: {}, skills: {}, vocations: {}, weapons: {}, armor: {}, monsters: {}, lores: {}, spells: {}, structures: {}, quests: {},
    items: { qualities: [], affixes: [], trinkets: [], loot: { categoryWeights: {}, gearChanceBase: 0.25, gearChancePerTV: 0.08, extraRollTV: 4, magicChanceByTV: [0, 0.05, 0.15, 0.3, 0.5, 0.75], trinketAlwaysMagic: true, maxAffixesByTV: [0, 1, 1, 2, 2, 2], consumableChance: 0.5, tradeLowerTVChance: 0.4, genotypeBias: {}, smart: { chance: 0.65, needWeight: 2.5, casterShield: 0.15, casterWeapon: 0.5, skillWeight: 2 }, rolls: { chanceBase: 0.3, chancePerTier: 0.05, chancePerRatio: 0.1, minChance: 0.2, maxChance: 0.9, perFoes: 3, rankRolls: {}, rankGuaranteed: true } }, consumables: [], trade: [], wealthLevelGold: {}, tvByLevel: [] },
    names: { first: {}, last: [], placeA: [], placeB: [], tavern: [], villain: [] },
  };
  const table: [string, keyof Content][] = [['kins', 'kins'], ['cultures', 'cultures'], ['skills', 'skills'], ['vocations', 'vocations'], ['weapons', 'weapons'], ['armor', 'armor'],
    ['bestiary', 'monsters'], ['lores', 'lores'], ['spells', 'spells'], ['structures', 'structures'], ['quests', 'quests']];
  for (const p of packs) {
    const f = byPack[p.id];
    for (const [file, key] of table) for (const row of (f[file] ?? []) as any[]) (c[key] as Record<string, unknown>)[row.id] = row;
    const it = f['items'];
    if (it) {
      const merge = <T extends { id: string }>(a: T[], b: T[] = []) => { for (const x of b) { const i = a.findIndex((y) => y.id === x.id); if (i >= 0) a[i] = x; else a.push(x); } };
      merge(c.items.qualities, it.qualities); merge(c.items.affixes, it.affixes); merge(c.items.consumables, it.consumables); merge(c.items.trade, it.trade);
      merge(c.items.trinkets, it.trinkets);
      if (it.loot) { const L = it.loot; Object.assign(c.items.loot, { ...L, smart: { ...c.items.loot.smart, ...(L.smart ?? {}) }, rolls: { ...c.items.loot.rolls, ...(L.rolls ?? {}) }, categoryWeights: { ...c.items.loot.categoryWeights, ...(L.categoryWeights ?? {}) }, genotypeBias: { ...c.items.loot.genotypeBias, ...(L.genotypeBias ?? {}) } }); }
      Object.assign(c.items.wealthLevelGold, it.wealthLevelGold ?? {});
      if (it.tvByLevel) c.items.tvByLevel = it.tvByLevel;
    }
    const nm = f['names'];
    if (nm) {
      for (const [k, v] of Object.entries(nm.first ?? {})) c.names.first[k] = [...(c.names.first[k] ?? []), ...(v as string[])];
      for (const k of ['last', 'placeA', 'placeB', 'tavern', 'villain'] as const) c.names[k].push(...(nm[k] ?? []));
    }
  }
  return c;
}
