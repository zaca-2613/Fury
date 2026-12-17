import type { BiomeId, Content, Genotype, Monster, PackManifest } from './types';

const GROUP_COLOR: Record<Genotype, [number, number]> = { beast: [28, 38], humanoid: [95, 30], undead: [200, 12], dragonkin: [5, 60], vermin: [75, 40], giant: [30, 28], aberration: [290, 30], spirit: [185, 40], plant: [115, 38], construct: [215, 8] };
const hashStr = (s: string) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
function hsl(h: number, s: number, l: number) { s /= 100; l /= 100; const k = (n: number) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); const x = (v: number) => Math.round(255 * v).toString(16).padStart(2, '0'); return `#${x(f(0))}${x(f(8))}${x(f(4))}`; }
const LAND: BiomeId[] = ['plains', 'forest', 'swamp', 'mountain', 'desert', 'tundra'];
const PACK_WORDS = /pack|gang|band|troop|tribe|flock|herd|swarm|colony|troupe|squad|horde|school|clutch|brood|cluster|party|patrol|mob/i;

/** Turn a parsed SRD stat block into a game monster: biomes, habitat, tags, colour, and whether it may appear in random encounters. */
export function normalizeMonster(raw: any): Monster {
  const m = { ...raw } as Monster & { group?: Genotype }; m.genotype = (raw.group ?? raw.genotype) as Genotype; delete (m as any).group;
  const env = m.env ?? { biomes: [], underground: false, aquatic: false, planar: false };
  const aquatic = env.aquatic && m.speed.swim > 0;
  m.habitat = aquatic && m.speed.land === 0 || (aquatic && !env.biomes.length) ? 'water' : m.speed.fly >= 60 && m.speed.land <= m.speed.fly ? 'air' : 'land';
  const land = (env.biomes as BiomeId[]).filter((b) => LAND.includes(b));
  m.biomes = m.habitat === 'water' ? ['river', 'lake', 'ocean'] : land;
  m.underground = env.underground;
  const tags = new Set<string>(m.tags ?? []);
  if (PACK_WORDS.test(m.organization ?? '') && m.cr <= 8 || m.subtypes.includes('swarm') || /swarm/.test(m.id)) tags.add(/swarm/.test(m.id) ? 'swarm' : 'pack');
  if ((m.skills?.hide ?? 0) >= 8 || /ambush/i.test(m.specialAttacks + m.specialQualities)) tags.add('ambusher');
  if (/leader|chieftain|captain|lord|king|queen|mage|priest|sergeant|hero/i.test(m.name)) tags.add('leader');
  if (m.tags.includes('flying') && m.speed.fly === 0) tags.delete('flying');
  m.tags = [...tags];
  const planarOnly = env.planar && !land.length && !env.underground && !env.aquatic;
  const hasAtk = (m.fullAttack?.length ?? 0) + (m.attack?.length ?? 0) > 0;
  const unsupported = m.tags.some((t) => ['gaze'].includes(t));
  const anywhere = m.habitat !== 'water' && !land.length && !env.underground && !planarOnly && /\bany\b/i.test(m.environmentText);
  if (anywhere) m.biomes = [...LAND];
  m.eligible = !planarOnly && hasAtk && m.cr <= 20 && !unsupported && (m.biomes.length > 0 || m.underground);
  const [hue, sat] = GROUP_COLOR[m.genotype] ?? [0, 0]; const hh = hashStr(m.id);
  m.color = hsl((hue + (hh % 40) - 20 + 360) % 360, sat, 32 + ((hh >> 8) % 22));
  return m;
}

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
    packs, races: {}, classes: {}, skills: {}, feats: {}, spells: {}, weapons: {}, armor: {}, goods: {}, magicItems: {}, monsters: {}, specials: {}, activated: {}, structures: {}, quests: {},
    treasure: { perEncounter: {}, levels: {}, gems: [], art: [], mundane: [] }, names: { first: {}, last: [], placeA: [], placeB: [], tavern: [], villain: [] },
  };
  const table: [string, 'races' | 'classes' | 'skills' | 'feats' | 'spells' | 'weapons' | 'armor' | 'goods' | 'magicItems' | 'monsters' | 'specials' | 'activated' | 'structures' | 'quests'][] = [['races', 'races'], ['classes', 'classes'], ['skills', 'skills'], ['feats', 'feats'], ['spells', 'spells'],
    ['weapons', 'weapons'], ['armor', 'armor'], ['goods', 'goods'], ['magic-items', 'magicItems'], ['bestiary', 'monsters'], ['specials', 'specials'], ['activated', 'activated'], ['structures', 'structures'], ['quests', 'quests']];
  for (const p of packs) {
    const f = byPack[p.id];
    for (const [file, key] of table) for (const row of (f[file] ?? []) as any[]) (c[key] as Record<string, unknown>)[row.id] = key === 'monsters' ? normalizeMonster(row) : row;
    const t = f['treasure']; if (t) { Object.assign(c.treasure.perEncounter, t.perEncounter); Object.assign(c.treasure.levels, t.levels); if (t.gems) c.treasure.gems = t.gems; if (t.art) c.treasure.art = t.art; if (t.mundane) c.treasure.mundane = t.mundane; }
    const nm = f['names'];
    if (nm) {
      for (const [k, v] of Object.entries(nm.first ?? {})) c.names.first[k] = [...(c.names.first[k] ?? []), ...(v as string[])];
      for (const k of ['last', 'placeA', 'placeB', 'tavern', 'villain'] as const) c.names[k].push(...(nm[k] ?? []));
    }
  }
  return c;
}
