// Reports ferry/port coverage around the start of several worlds. Usage: npx tsx tools/docks-report.ts
import { loadNodeContent } from './nodeContent';
import { World } from '../src/world/world';
const c = loadNodeContent();
for (const seed of [1, 42, 2024, 7, 99, 12345]) {
  const w = new World(seed, c); const docks = w.structuresNear(w.start.x, w.start.y, 200).filter((s) => s.def.kind === 'dock');
  let linked = 0, cross = 0, routes = 0; const t0 = Date.now();
  for (const d of docks) { const rs = w.dockRoutes(d); if (rs.length) linked++; for (const r of rs) { routes++; if (w.walkable(d, r.dock) === false) cross++; } }
  console.log(`seed ${seed}: ${docks.length} docks (${docks.filter((d) => d.type === 'port').length} ports), ${linked} linked, ${routes} routes, ${cross} with no land route [${Date.now() - t0} ms]`);
}
