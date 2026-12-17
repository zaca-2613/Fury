// Verifies that every structure the world generates (towns, lairs, dungeons, ruins, docks...) can be reached from the start,
// on foot or by a chain of ferries and ports, and reports how many places were left out because they could not.
// Independent of the world's own filter: components are labelled again here and joined through the public dock routes.
// Usage: npm run reach [seeds] [radius]
import { loadNodeContent } from './nodeContent';
import { World, CELL } from '../src/world/world';
import { hashString } from '../src/core/rng';

const content = loadNodeContent(); const N = +(process.argv[2] ?? 12); const R = +(process.argv[3] ?? 180); let bad = 0; let tot = 0, cut = 0;
export function verify(seedText: string, radius = R) {
  const w = new World(hashString(seedText), content); const t0 = Date.now(); const B = radius + 30; const W = 2 * B + 1; const ox = w.start.x - B, oy = w.start.y - B;
  const comp = new Int32Array(W * W).fill(-1); let nc = 0; const q = new Int32Array(W * W);
  for (let i = 0; i < W * W; i++) { if (comp[i] >= 0) continue; const x0 = (i % W) + ox, y0 = Math.floor(i / W) + oy; if (!w.passable(x0, y0)) continue; let h = 0, t = 0; comp[i] = nc; q[t++] = i;
    while (h < t) { const c = q[h++]; const cx = (c % W) + ox, cy = Math.floor(c / W) + oy; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < ox || ny < oy || nx >= ox + W || ny >= oy + W) continue; const j = (ny - oy) * W + (nx - ox); if (comp[j] >= 0 || !w.passable(nx, ny)) continue; comp[j] = nc; q[t++] = j; } } nc++; }
  const cid = (x: number, y: number) => (x < ox || y < oy || x >= ox + W || y >= oy + W ? -1 : comp[(y - oy) * W + (x - ox)]);
  const parent = Array.from({ length: nc }, (_, i) => i); const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a]))); const union = (a: number, b: number) => { if (a >= 0 && b >= 0) parent[find(a)] = find(b); };
  const docks = w.structuresNear(w.start.x, w.start.y, radius).filter((s) => s.def.kind === 'dock'); for (const d of docks) for (const r of w.dockRoutes(d)) union(cid(d.x, d.y), cid(r.dock.x, r.dock.y));
  const startC = find(cid(w.start.x, w.start.y)); const pub = w.structuresNear(w.start.x, w.start.y, radius); const unreachable = pub.filter((s) => find(cid(s.x, s.y)) !== startC);
  // raw (unfiltered) structures, to see how many places the filter had to drop
  const raw = w.rawStructuresNear(w.start.x, w.start.y, radius); const dropped = raw.filter((s) => !pub.some((p) => p.key === s.key)); const byType: Record<string, number> = {}; for (const s of dropped) byType[s.type] = (byType[s.type] ?? 0) + 1;
  let asym = 0; for (const d of docks) for (const r of w.dockRoutes(d)) if (!w.dockRoutes(r.dock).some((b) => b.dock.key === d.key)) asym++;
  return { asym, seed: seedText, total: raw.length, kept: pub.length, dropped: dropped.length, byType, unreachable: unreachable.map((s) => `${s.type} ${s.name} (${s.x},${s.y})`), ms: Date.now() - t0 };
}
if (process.argv[1]?.endsWith('reachability.ts')) {
  for (let i = 0; i < N; i++) { const r = verify(`reach${i}`); tot += r.total; cut += r.dropped; if (r.unreachable.length || r.asym) bad++; console.log(`${r.seed}: ${r.total} places, ${r.dropped} dropped as unreachable ${JSON.stringify(r.byType)}, ${r.unreachable.length} UNREACHABLE after filtering, ${r.asym} one-way ferry routes ${r.unreachable.slice(0, 3).join('; ')} [${r.ms} ms]`); }
  console.log(bad ? `${bad} seeds still have unreachable places` : `all ${N} seeds: every generated place is reachable (${cut} of ${tot} raw places, ${(100 * cut / tot).toFixed(1)}%, were unreachable and left out)`); process.exit(bad ? 1 : 0);
}
void CELL;
