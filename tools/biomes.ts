import { loadNodeContent } from './nodeContent';
import { World, BIOMES } from '../src/world/world';
const c = loadNodeContent();
for (const seed of [1, 42, 2024]) {
  const w = new World(seed, c); const cnt: Record<string, number> = {};
  for (let y = -150; y < 150; y += 2) for (let x = -150; x < 150; x += 2) { const b = w.biomeAt(x, y); cnt[b] = (cnt[b] ?? 0) + 1; }
  const tot = Object.values(cnt).reduce((a, b) => a + b, 0);
  console.log('seed', seed, 'start', w.start, BIOMES.map((b) => `${b}:${Math.round(100 * (cnt[b] ?? 0) / tot)}%`).join(' '));
  let st = 0; const types: Record<string, number> = {}; for (const s of w.structuresNear(0, 0, 150)) { st++; types[s.type] = (types[s.type] ?? 0) + 1; } console.log('  structures', st, JSON.stringify(types));
}
