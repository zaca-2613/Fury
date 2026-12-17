import type { BiomeId, Content, Monster, StructureDef } from '../content/types';
import { Rng, hash3, rngAt } from '../core/rng';
import { monsterPower, partyPower, ENCOUNTER_MIX, type EncounterBand } from '../rules/challenge';
import { partyCanHurt } from '../rules/dr';
import type { Party } from '../rules/types';
import { RANKS, RANK_ORDER, RANK_WEIGHTS, makeRanked, type RankId } from '../rules/ranks';

export const CHUNK = 32;
export const CELL = 14; // structure placement grid
export const BIOMES: BiomeId[] = ['plains', 'forest', 'swamp', 'mountain', 'desert', 'tundra', 'river', 'lake', 'ocean'];
export const BIOME_INDEX: Record<BiomeId, number> = Object.fromEntries(BIOMES.map((b, i) => [b, i])) as Record<BiomeId, number>;
export const WATER: BiomeId[] = ['lake', 'ocean'];
/** SRD movement classes mapped from biomes. km/day (foot, lightly encumbered): Normal 50, Rough 30, Arduous 15. One tile = 10 km. */
export const MOVE_CLASS: Record<BiomeId, 'normal' | 'rough' | 'arduous' | 'none'> = { plains: 'normal', forest: 'rough', swamp: 'arduous', mountain: 'arduous', desert: 'rough', tundra: 'rough', river: 'rough', lake: 'none', ocean: 'none' };
export const KM_PER_DAY = { normal: 50, rough: 30, arduous: 15, none: 0 } as const;
export const TILE_KM = 10;
export const daysPerTile = (b: BiomeId) => { const k = KM_PER_DAY[MOVE_CLASS[b]]; return k ? TILE_KM / k : Infinity; };

// ---- value noise ----
const fade = (t: number) => t * t * (3 - 2 * t);
function vnoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y); const fx = fade(x - x0), fy = fade(y - y0);
  const h = (i: number, j: number) => hash3(seed, x0 + i, y0 + j) / 4294967295;
  return (h(0, 0) * (1 - fx) + h(1, 0) * fx) * (1 - fy) + (h(0, 1) * (1 - fx) + h(1, 1) * fx) * fy;
}
function fbm(seed: number, x: number, y: number, oct = 4): number {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(seed + i * 101, x * f, y * f); n += a; a *= 0.5; f *= 2; }
  return s / n;
}

export interface Structure { key: string; def: StructureDef; type: string; x: number; y: number; name: string; level: number; seed: number; /** docks only: the kind of water they serve */ water?: 'lake' | 'ocean' }
export const REACH_BOX = 300;
export interface ReachGrid { ox: number; oy: number; w: number; a: Uint8Array; has(x: number, y: number): boolean }
export interface DockRoute { dock: Structure; steps: number; dist: number }
const nk = (x: number, y: number) => (x + 32768) * 65536 + (y + 32768);
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export interface SiteState { cleared?: boolean; looted?: boolean; visited?: boolean; stage?: number; searched?: boolean; searchTries?: number; chest?: 'found' | 'opened' | 'jammed'; lockTries?: number; trapped?: boolean; read?: boolean; asked?: { week: number; text: string; quality: string; claimed?: { name?: string; dist: number; dir: string }; truth?: { name: string; dist: number; dir: string } } }
export interface Tile { biome: BiomeId; elev: number; structure?: Structure }

export class World {
  /** Terrain and the flood from the start depend only on the seed, so worlds of one seed share them (a reload or a second game does not pay for them again). */
  private static chunkStore = new Map<number, Map<string, { biome: Uint8Array; elev: Uint8Array }>>(); private static startGridStore = new Map<number, ReachGrid>();
  chunks: Map<string, { biome: Uint8Array; elev: Uint8Array }>;
  explored = new Map<string, Uint8Array>();
  siteState: Record<string, SiteState> = {};
  start = { x: 0, y: 0 };
  private cellCache = new Map<string, Structure | null>();
  private forced = new Map<string, Structure>();
  constructor(public seed: number, public content: Content) { this.chunks = World.chunkStore.get(seed) ?? new Map(); World.chunkStore.set(seed, this.chunks); if (World.chunkStore.size > 6) World.chunkStore.delete(World.chunkStore.keys().next().value!); this.findStart(); }

  // ----- terrain -----
  private raw(x: number, y: number): { biome: BiomeId; elev: number } {
    const s = this.seed;
    const cont = fbm(s + 1, x / 150, y / 150, 3);
    const det = fbm(s + 2, x / 40, y / 40, 4);
    const e = cont * 0.62 + det * 0.38;
    // temperature: latitude bands repeat forever, plus noise
    const u = y / 300 + 0.5; const lat = Math.abs(((u % 2) + 2) % 2 - 1); // 0..1 triangle wave, ~0.5 at the start latitude
    const temp = Math.min(1, Math.max(0, 0.05 + lat * 0.9 + (fbm(s + 3, x / 90, y / 90, 3) - 0.5) * 0.5));
    const moist = fbm(s + 4, x / 70, y / 70, 4);
    if (e < 0.34) return { biome: 'ocean', elev: e };
    if (e < 0.4 && fbm(s + 9, x / 14, y / 14, 2) > 0.55 && temp > 0.15) return { biome: 'lake', elev: e };
    const lakeN = fbm(s + 5, x / 26, y / 26, 3);
    const desert = temp > 0.7 && moist < 0.5;
    if (lakeN > 0.7 && e < 0.62 && !desert && e > 0.38) return { biome: 'lake', elev: e };
    if (e > 0.665) return { biome: 'mountain', elev: e };
    const rv = Math.abs(fbm(s + 6, x / 55, y / 55, 3) - 0.5);
    if (rv < 0.012 && !desert && moist > 0.4 && e > 0.38) return { biome: 'river', elev: e };
    if (temp < 0.24) return { biome: 'tundra', elev: e };
    if (desert) return { biome: 'desert', elev: e };
    if (moist > 0.57 && e < 0.55) return { biome: 'swamp', elev: e };
    if (moist > 0.5) return { biome: 'forest', elev: e };
    return { biome: 'plains', elev: e };
  }
  chunk(cx: number, cy: number) {
    const k = `${cx},${cy}`; let c = this.chunks.get(k);
    if (!c) {
      c = { biome: new Uint8Array(CHUNK * CHUNK), elev: new Uint8Array(CHUNK * CHUNK) };
      for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) { const r = this.raw(cx * CHUNK + i, cy * CHUNK + j); c.biome[j * CHUNK + i] = BIOME_INDEX[r.biome]; c.elev[j * CHUNK + i] = Math.floor(Math.min(1, Math.max(0, r.elev)) * 255); }
      this.chunks.set(k, c);
    }
    return c;
  }
  private lastC: { biome: Uint8Array; elev: Uint8Array } | null = null; private lastCx = NaN; private lastCy = NaN;
  biomeAt(x: number, y: number): BiomeId {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK); let c = this.lastC; if (!c || cx !== this.lastCx || cy !== this.lastCy) { c = this.chunk(cx, cy); this.lastC = c; this.lastCx = cx; this.lastCy = cy; }
    return BIOMES[c.biome[(y - cy * CHUNK) * CHUNK + (x - cx * CHUNK)]];
  }
  elevAt(x: number, y: number): number { const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK); return this.chunk(cx, cy).elev[(y - cy * CHUNK) * CHUNK + (x - cx * CHUNK)] / 255; }
  passable(x: number, y: number) { return !WATER.includes(this.biomeAt(x, y)); }
  /** Nearest adjacent water biome (4-neighbour), if any. */
  adjacentWater(x: number, y: number): BiomeId | null {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const b = this.biomeAt(x + dx, y + dy); if (b === 'ocean' || b === 'lake' || b === 'river') return b; }
    return null;
  }
  regionLevel(x: number, y: number): number {
    const dist = Math.hypot(x - this.start.x, y - this.start.y);
    const n = (fbm(this.seed + 77, x / 60, y / 60, 2) - 0.5) * 3;
    return Math.max(1, Math.min(20, Math.round(1 + dist / 45 + n)));
  }

  // ----- structures -----
  /** The structure in a placement cell, if the world can be traveled to it: places cut off by water with no ferry or port chain back to the start are never generated. */
  structureAtCell(gx: number, gy: number): Structure | null {
    const k = `${gx},${gy}`; if (this.cellCache.has(k)) return this.cellCache.get(k)!;
    const raw = this.rawCell(gx, gy); const out = raw && (this.forced.has(k) || this.reachableStructure(raw)) ? raw : null; this.cellCache.set(k, out); return out;
  }
  private rawCache = new Map<string, Structure | null>();
  /** Structure generation before the reachability filter. */
  rawCell(gx: number, gy: number): Structure | null {
    const k = `${gx},${gy}`; if (this.rawCache.has(k)) return this.rawCache.get(k)!;
    const f = this.forced.get(k); if (f) { this.rawCache.set(k, f); return f; }
    const rng = rngAt(this.seed + 31337, gx, gy); let out: Structure | null = null;
    if (rng.chance(0.55)) {
      for (let tries = 0; tries < 6 && !out; tries++) {
        const x = gx * CELL + rng.int(1, CELL - 2), y = gy * CELL + rng.int(1, CELL - 2); const b = this.biomeAt(x, y);
        if (WATER.includes(b)) continue;
        const defs = Object.values(this.content.structures).filter((s) => s.kind !== 'dock' && s.biomes.includes(b));
        if (!defs.length) continue;
        const def = rng.weighted(defs, (s) => s.weight);
        out = this.makeStructure(def, x, y, rng);
      }
    }
    if (!out || out.def.kind !== 'settlement') { const dock = this.dockInCell(gx, gy); if (dock) out = dock; } // shoreline cells may get a ferry landing or port in place of a wild site; settlements are kept
    this.rawCache.set(k, out); return out;
  }
  /** A ferry landing (lakes) or port (oceans) on a shore tile of this cell, if any. */
  private dockInCell(gx: number, gy: number): Structure | null {
    const rng = rngAt(this.seed + 4242, gx, gy); if (!rng.chance(0.4)) return null;
    for (let t = 0; t < 40; t++) {
      const x = gx * CELL + rng.int(1, CELL - 2), y = gy * CELL + rng.int(1, CELL - 2); const b = this.biomeAt(x, y);
      if (WATER.includes(b) || b === 'river' || b === 'mountain') continue;
      const water = this.shoreWater(x, y); if (!water) continue;
      if (water === 'lake' && this.waterBody(x, y, 'lake', 40).size < 40) continue; // ponds do not get ferries
      return this.makeStructure(this.content.structures[water === 'lake' ? 'ferry' : 'port'], x, y, rng, water);
    }
    return null;
  }
  /** The lake or ocean touching this land tile (4-neighbour), preferring ocean. */
  shoreWater(x: number, y: number): 'lake' | 'ocean' | null {
    let lake = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const b = this.biomeAt(x + dx, y + dy); if (b === 'ocean') return 'ocean'; if (b === 'lake') lake = true; } return lake ? 'lake' : null;
  }
  /** Water tiles of one body (lake or ocean) reachable from a shore tile, capped. Returns the tile set and the BFS step count to each. */
  waterBody(x: number, y: number, type: 'lake' | 'ocean', cap: number): Map<number, number> {
    const seen = new Map<number, number>(); const q: [number, number, number][] = [];
    for (const [dx, dy] of DIRS8) { const nx = x + dx, ny = y + dy; if (this.biomeAt(nx, ny) === type && !seen.has(nk(nx, ny))) { seen.set(nk(nx, ny), 1); q.push([nx, ny, 1]); } }
    for (let i = 0; i < q.length && seen.size < cap; i++) { const [cx, cy, d] = q[i]; for (const [dx, dy] of DIRS8) { const nx = cx + dx, ny = cy + dy, k = nk(nx, ny); if (!seen.has(k) && this.biomeAt(nx, ny) === type) { seen.set(k, d + 1); q.push([nx, ny, d + 1]); } } }
    return seen;
  }
  private routeCache = new Map<string, DockRoute[]>(); private rawRouteCache = new Map<string, DockRoute[]>();
  /** Other docks on the same body of water (up to 8, nearest first), with sailing distance in tiles. */
  dockRoutes(dock: Structure): DockRoute[] { return this.routesFrom(dock, false); }
  private routesFrom(dock: Structure, raw: boolean): DockRoute[] {
    const cache = raw ? this.rawRouteCache : this.routeCache; const hit = cache.get(dock.key); if (hit) return hit;
    const cands = this.dockCandidates(dock, raw); const out = cands.slice(0, 8); const have = new Set(out.map((r) => r.dock.key)); const type = dock.water ?? 'lake';
    // routes are two-way: a dock also lists any dock that has it among its own nearest eight, so a ferry that can take you somewhere can always bring you back
    for (const d of raw ? this.rawStructuresNear(dock.x, dock.y, 170) : this.structuresNear(dock.x, dock.y, 170)) {
      if (d.def.kind !== 'dock' || d.key === dock.key || d.water !== type || have.has(d.key)) continue; const back = this.dockCandidates(d, raw).slice(0, 8).find((t) => t.dock.key === dock.key);
      if (back) { out.push({ dock: d, steps: back.steps, dist: back.dist }); have.add(d.key); }
    }
    out.sort((a, b) => a.steps - b.steps); cache.set(dock.key, out); return out;
  }
  private candCache = new Map<string, DockRoute[]>(); private rawCandCache = new Map<string, DockRoute[]>();
  /** Every other dock on the same body of water within 170 tiles, nearest first. */
  private dockCandidates(dock: Structure, raw: boolean): DockRoute[] {
    const cache = raw ? this.rawCandCache : this.candCache; const hit = cache.get(dock.key); if (hit) return hit;
    const type = dock.water ?? 'lake'; const body = this.waterBody(dock.x, dock.y, type, type === 'ocean' ? 16000 : 6000); const out: DockRoute[] = [];
    for (const s of raw ? this.rawStructuresNear(dock.x, dock.y, 170) : this.structuresNear(dock.x, dock.y, 170)) {
      if (s.def.kind !== 'dock' || s.key === dock.key || s.water !== type) continue; let best = Infinity;
      for (const [dx, dy] of DIRS8) { const d = body.get(nk(s.x + dx, s.y + dy)); if (d !== undefined && d < best) best = d; }
      if (best < Infinity) out.push({ dock: s, steps: Math.max(1, Math.round(Math.max(best + 1, Math.hypot(s.x - dock.x, s.y - dock.y)))), dist: Math.hypot(s.x - dock.x, s.y - dock.y) });
    }
    out.sort((a, b) => a.steps - b.steps || a.dock.key.localeCompare(b.dock.key)); cache.set(dock.key, out); return out;
  }
  private reachCache = new Map<string, { set: Set<number>; complete: boolean }>();
  /** Land tiles walkable from a start tile (bounded). `complete` is false when the search hit its size cap, so absence from the set proves nothing. */
  landReach(x: number, y: number, box = 140, cap = 26000): { set: Set<number>; complete: boolean } {
    const key = `${x},${y}`; const hit = this.reachCache.get(key); if (hit) return hit;
    const set = new Set<number>([nk(x, y)]); const q: number[] = [x, y]; let complete = true;
    for (let i = 0; i < q.length; i += 2) {
      if (set.size >= cap) { complete = false; break; } const cx = q[i], cy = q[i + 1];
      for (const [dx, dy] of DIRS8) { const nx = cx + dx, ny = cy + dy, k = nk(nx, ny); if (set.has(k) || Math.abs(nx - x) > box || Math.abs(ny - y) > box) continue; if (!this.passable(nx, ny)) continue; set.add(k); q.push(nx, ny); }
    }
    for (let i = 0; i < q.length; i += 2) if (Math.abs(q[i] - x) >= box || Math.abs(q[i + 1] - y) >= box) { complete = false; break; }
    if (this.reachCache.size > 16) this.reachCache.delete(this.reachCache.keys().next().value!); const r = { set, complete }; this.reachCache.set(key, r); return r;
  }
  /** true = reachable on foot, false = provably cut off by water, null = unknown (search limits). */
  walkable(from: { x: number; y: number }, to: { x: number; y: number }): boolean | null {
    const r = this.landReach(from.x, from.y); if (r.set.has(nk(to.x, to.y))) return true; return r.complete && Math.abs(to.x - from.x) <= 140 && Math.abs(to.y - from.y) <= 140 ? false : null;
  }
  private makeStructure(def: StructureDef, x: number, y: number, rng: Rng, water?: 'lake' | 'ocean'): Structure {
    const A = this.content.names.placeA, B = this.content.names.placeB;
    let name = `${rng.pick(A)}${rng.pick(B)}`;
    if (def.kind === 'site') name = { ruin: `Ruins of ${name}`, dungeon: `${name} Deeps`, lair: `${rng.pick(A)} ${rng.pick(['Den', 'Nest', 'Burrow', 'Hollow', 'Warren'])}`, oddity: `The ${rng.pick(['Whispering', 'Weeping', 'Standing', 'Hollow', 'Glass', 'Sleeping'])} ${rng.pick(['Stones', 'Tree', 'Pool', 'Obelisk', 'Statue', 'Well'])}`, camp: `${name} Camp` }[def.id] ?? name;
    if (def.kind === 'haven') name = `${name} Haven`;
    if (def.kind === 'dock') name = def.id === 'ferry' ? `${name} Ferry` : `Port ${name}`;
    const lvl = this.regionLevel(x, y);
    return { key: `${x},${y}`, def, type: def.id, x, y, name, level: Math.max(1, lvl + (def.id === 'dungeon' ? 2 : def.id === 'lair' ? 1 : 0)), seed: hash3(this.seed, x, y, 99), water };
  }
  structureAt(x: number, y: number): Structure | null {
    const s = this.structureAtCell(Math.floor(x / CELL), Math.floor(y / CELL));
    return s && s.x === x && s.y === y ? s : null;
  }
  rawStructuresNear(x: number, y: number, r: number): Structure[] {
    const out: Structure[] = [];
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
      const s = this.rawCell(gx, gy); if (s && Math.hypot(s.x - x, s.y - y) <= r) out.push(s);
    }
    return out;
  }
  // ----- reachability -----
  private reachMemo = new Map<string, boolean>(); private startGrid?: ReachGrid; private compCache: { grid: ReachGrid; ok: boolean }[] = [];
  /** Land (not lake or ocean) connected to a tile, within a box. */
  floodGrid(sx: number, sy: number, box: number): ReachGrid {
    const w = box * 2 + 1, ox = sx - box, oy = sy - box; const a = new Uint8Array(w * w); const q = new Int32Array(w * w); let h = 0, t = 0;
    const land = new Uint8Array(w * w); const water0 = BIOME_INDEX.lake, water1 = BIOME_INDEX.ocean;
    for (let cy = Math.floor(oy / CHUNK); cy <= Math.floor((oy + w - 1) / CHUNK); cy++) for (let cx = Math.floor(ox / CHUNK); cx <= Math.floor((ox + w - 1) / CHUNK); cx++) {
      const ch = this.chunk(cx, cy); for (let j = 0; j < CHUNK; j++) { const y = cy * CHUNK + j; if (y < oy || y >= oy + w) continue; for (let i = 0; i < CHUNK; i++) { const x = cx * CHUNK + i; if (x < ox || x >= ox + w) continue; const bi = ch.biome[j * CHUNK + i]; land[(y - oy) * w + (x - ox)] = bi === water0 || bi === water1 ? 0 : 1; } }
    }
    const start = (sy - oy) * w + (sx - ox); const grid: ReachGrid = { ox, oy, w, a, has: (x, y) => x >= ox && y >= oy && x < ox + w && y < oy + w && a[(y - oy) * w + (x - ox)] === 1 }; if (!land[start]) return grid;
    a[start] = 1; q[t++] = start;
    while (h < t) { const c = q[h++]; const cx = c % w, cy = (c - cx) / w; for (let dy = -1; dy <= 1; dy++) { const ny = cy + dy; if (ny < 0 || ny >= w) continue; for (let dx = -1; dx <= 1; dx++) { const nx = cx + dx; if ((!dx && !dy) || nx < 0 || nx >= w) continue; const i = ny * w + nx; if (a[i] || !land[i]) continue; a[i] = 1; q[t++] = i; } } }
    return grid;
  }
  /** Can a traveler get from the start to this tile on foot, or by a chain of ferries and ports? Looks as far as REACH_BOX tiles from the start. */
  reachableTile(x: number, y: number): boolean {
    if (!this.startGrid) { this.startGrid = World.startGridStore.get(this.seed) ?? this.floodGrid(this.start.x, this.start.y, REACH_BOX); World.startGridStore.set(this.seed, this.startGrid); if (World.startGridStore.size > 6) World.startGridStore.delete(World.startGridStore.keys().next().value!); } const sg = this.startGrid; if (sg.has(x, y)) return true;
    for (const c of this.compCache) if (c.grid.has(x, y)) return c.ok;
    const seen: ReachGrid[] = []; const seeds: [number, number][] = [[x, y]]; let ok = false; let steps = 0;
    while (seeds.length && steps++ < 400 && !ok) {
      const [sx, sy] = seeds.shift()!; if (seen.some((g) => g.has(sx, sy))) continue; if (sg.has(sx, sy)) { ok = true; break; }
      const g = this.floodGrid(sx, sy, 120); seen.push(g);
      for (const d of this.rawStructuresNear(sx, sy, 150)) { if (d.def.kind !== 'dock' || !g.has(d.x, d.y)) continue; for (const r of this.routesFrom(d, true)) seeds.push([r.dock.x, r.dock.y]); }
    }
    this.compCache.push({ grid: seen[0] ?? this.floodGrid(x, y, 1), ok }); if (this.compCache.length > 300) this.compCache.shift(); return ok;
  }
  reachableStructure(s: Structure): boolean {
    if (Math.max(Math.abs(s.x - this.start.x), Math.abs(s.y - this.start.y)) > REACH_BOX - 8) return true; // too far to check: assumed fine
    const hit = this.reachMemo.get(s.key); if (hit !== undefined) return hit; const ok = this.reachableTile(s.x, s.y); this.reachMemo.set(s.key, ok); return ok;
  }
  structuresNear(x: number, y: number, r: number): Structure[] {
    const out: Structure[] = [];
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
      const s = this.structureAtCell(gx, gy); if (s && Math.hypot(s.x - x, s.y - y) <= r) out.push(s);
    }
    return out;
  }
  state(s: Structure): SiteState { return (this.siteState[s.key] ??= {}); }
  structureByKey(key: string): Structure | null { const [x, y] = key.split(',').map(Number); return this.structureAt(x, y); }
  tile(x: number, y: number): Tile { return { biome: this.biomeAt(x, y), elev: this.elevAt(x, y), structure: this.structureAt(x, y) ?? undefined }; }

  // ----- start location -----
  private findStart() {
    const village = this.content.structures['village'];
    for (let r = 0; r < 120; r += 2) {
      for (let a = 0; a < Math.max(1, r * 2); a++) {
        const th = (a / Math.max(1, r * 2)) * Math.PI * 2; const x = Math.round(Math.cos(th) * r), y = Math.round(Math.sin(th) * r);
        const b = this.biomeAt(x, y); if (b !== 'plains' && b !== 'forest') continue;
        if (this.landmassSize(x, y, 1800) < 1800) continue;
        const rng = rngAt(this.seed, x, y, 5); const st = this.makeStructure(village, x, y, rng); st.name = `${rng.pick(this.content.names.placeA)}${rng.pick(this.content.names.placeB)}`; st.level = 1;
        this.forced.set(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`, st); this.cellCache.delete(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`); this.rawCache.delete(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
        this.start = { x, y }; return;
      }
    }
  }
  landmassSize(x: number, y: number, cap: number): number {
    const seen = new Set<string>([`${x},${y}`]); const q: [number, number][] = [[x, y]];
    while (q.length && seen.size < cap) {
      const [cx, cy] = q.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy, k = `${nx},${ny}`; if (!seen.has(k) && this.passable(nx, ny) && Math.abs(nx - x) < 90 && Math.abs(ny - y) < 90) { seen.add(k); q.push([nx, ny]); } }
    }
    return seen.size;
  }

  // ----- fog of war -----
  private expChunk(cx: number, cy: number) { const k = `${cx},${cy}`; let e = this.explored.get(k); if (!e) { e = new Uint8Array(CHUNK * CHUNK); this.explored.set(k, e); } return e; }
  isExplored(x: number, y: number) { const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK); const e = this.explored.get(`${cx},${cy}`); return !!e && e[(y - cy * CHUNK) * CHUNK + (x - cx * CHUNK)] === 1; }
  reveal(x: number, y: number, r: number): number {
    let n = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j > r * r + r) continue;
      const tx = x + i, ty = y + j, cx = Math.floor(tx / CHUNK), cy = Math.floor(ty / CHUNK); const e = this.expChunk(cx, cy); const idx = (ty - cy * CHUNK) * CHUNK + (tx - cx * CHUNK);
      if (!e[idx]) { e[idx] = 1; n++; }
    }
    return n;
  }
  exploredCount() { let n = 0; for (const e of this.explored.values()) for (let i = 0; i < e.length; i++) n += e[i]; return n; }
  serializeFog(): Record<string, string> { const out: Record<string, string> = {}; for (const [k, v] of this.explored) { let s = ''; for (let i = 0; i < v.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b |= v[i + j] << j; s += String.fromCharCode(b); } out[k] = btoa(s); } return out; }
  loadFog(o: Record<string, string>) { this.explored.clear(); for (const [k, s] of Object.entries(o)) { const raw = atob(s); const v = new Uint8Array(CHUNK * CHUNK); for (let i = 0; i < raw.length; i++) for (let j = 0; j < 8; j++) v[i * 8 + j] = (raw.charCodeAt(i) >> j) & 1; this.explored.set(k, v); } }

  // ----- encounters -----
  /** Every monster that may legally appear here (biome, habitat, and no water creatures in deserts), regardless of level. */
  monsterCandidates(x: number, y: number): Monster[] {
    const b = this.biomeAt(x, y); const aw = this.adjacentWater(x, y);
    return Object.values(this.content.monsters).filter((m) => m.eligible && (m.habitat === 'water' ? b !== 'desert' && (m.biomes.includes(b) || (aw !== null && m.biomes.includes(aw))) : m.biomes.includes(b)));
  }
  /** Creatures found underground (dungeons, ruins, lairs): cave and delve dwellers, plus anything native to the surrounding biome. */
  undergroundCandidates(x: number, y: number): Monster[] { const b = this.biomeAt(x, y); return Object.values(this.content.monsters).filter((m) => m.eligible && m.habitat !== 'water' && (m.underground || m.biomes.includes(b))); }
  waterCandidates(type: 'lake' | 'ocean'): Monster[] { return Object.values(this.content.monsters).filter((m) => m.eligible && m.habitat === 'water' && m.biomes.includes(type)); }
  monsterPool(x: number, y: number, level: number): Monster[] {
    const all = this.monsterCandidates(x, y);
    let pool = all.filter((m) => m.cr >= level - 3 && m.cr <= level + 1);
    if (!pool.length) pool = all.filter((m) => Math.abs(m.cr - level) <= 5);
    return pool.length ? pool : all;
  }
}
export interface EncounterOpts { /** the party: creatures it has no way to hurt (damage reduction it cannot pierce, incorporeal) are left out */ party?: Party; levels?: number[]; band?: EncounterBand; rank?: RankId; target?: number; /** draw from creatures of the deep places (sites) */ underground?: boolean; /** restrict to sea creatures of this water type (voyages) */ water?: 'lake' | 'ocean'; /** filled with what was rolled, for tests and tooling */ out?: { band?: EncounterBand; rank?: RankId } }
type Cand = { m: Monster; n: number; err: number };
function bestCount(m: Monster, P: number, target: number, avg: number): Cand {
  const maxN = m.tags.includes('boss') ? 1 : m.tags.includes('pack') || m.tags.includes('swarm') ? 10 : m.cr >= 10 ? 3 : 6; let best = { n: 1, err: Infinity };
  for (let n = 1; n <= maxN; n++) { const err = Math.abs(Math.log((n * monsterPower(m)) / P / target)); if (err < best.err) best = { n, err }; }
  return { m, n: best.n, err: best.err + 0.04 * Math.abs(m.cr - avg) };
}
/** A ranked creature (alpha/boss/area/region) with escorts, aimed at the rank's ratio band. Returns null if no creature here can reach it. */
function rankedGroup(cands: Monster[], P: number, avg: number, rank: RankId, rng: Rng): Monster[] | null {
  const [lo, hi] = RANKS[rank].ratio; const target = lo + rng.next() * (hi - lo); const opts: { m: Monster; v: Monster; e: number; err: number }[] = [];
  for (const m of cands) {
    if (m.rank) continue; const v = makeRanked(m, rank); const pv = monsterPower(v) / P; if (pv > target * 1.35) continue;
    const pm = monsterPower(m) / P; const maxE = m.tags.includes('pack') || m.tags.includes('swarm') ? 8 : rank === 'alpha' ? 6 : 4;
    let best = { e: 0, err: Math.abs(Math.log(pv / target)) }; for (let e = 1; e <= maxE; e++) { const err = Math.abs(Math.log((pv + e * pm) / target)); if (err < best.err) best = { e, err }; }
    if (pv + best.e * pm < lo * 0.85) continue; // cannot reach the rank's band with this creature
    opts.push({ m, v, e: best.e, err: best.err + 0.03 * Math.abs(m.cr - avg) });
  }
  if (!opts.length) return null; opts.sort((a, b) => a.err - b.err); const pick = rng.weighted(opts.slice(0, 5), (o) => Math.exp(-o.err * 2.5));
  return [pick.v, ...Array.from({ length: pick.e }, () => pick.m)];
}
/** Roll an encounter for a party using ENCOUNTER_MIX: ~60% even, 10% easier, 5% much easier, 10% harder, 5% much harder (weights normalized).
 *  "Much harder" encounters feature a ranked creature: 75% alpha, 10% boss, 10% area boss, 5% region boss (when the party is too weak for a rank, a lower rank is used). */
export function pickEncounter(world: World, x: number, y: number, partyLevel: number, partySize: number, rng: Rng, opts: EncounterOpts = {}): Monster[] {
  const levels = opts.levels ?? Array.from({ length: Math.max(1, partySize) }, () => partyLevel);
  const P = partyPower(levels); const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
  let all = opts.water ? world.waterCandidates(opts.water) : opts.underground ? world.undergroundCandidates(x, y) : world.monsterCandidates(x, y); if (opts.party) { const fit = all.filter((m) => partyCanHurt(opts.party!, m, world.content)); if (fit.length) all = fit; } if (!all.length) return [];
  let band = opts.band;
  if (!band && opts.target === undefined) band = rng.weighted(Object.keys(ENCOUNTER_MIX) as EncounterBand[], (k) => ENCOUNTER_MIX[k].weight);
  if (opts.out) opts.out.band = band;
  if (band === 'muchHigher') {
    let rank: RankId = opts.rank ?? rng.weighted(Object.keys(RANK_WEIGHTS) as RankId[], (k) => RANK_WEIGHTS[k]);
    for (let i = RANK_ORDER.indexOf(rank); i < RANK_ORDER.length; i++) { const g = rankedGroup(all, P, avg, RANK_ORDER[i], rng); if (g) { if (opts.out) opts.out.rank = RANK_ORDER[i]; return g; } }
    band = 'higher'; if (opts.out) opts.out.band = band; rank = 'alpha';
  }
  const range = band ? ENCOUNTER_MIX[band].ratio : [0, 0]; const target = opts.target ?? range[0] + rng.next() * (range[1] - range[0]);
  // the SRD has few creatures above CR 12, so high-level parties also meet advanced versions (extra Hit Dice) of tougher lower-level creatures
  const advanced = avg >= 12 ? all.filter((m) => !m.rank && m.cr >= avg - 9 && m.cr <= avg - 2 && !m.tags.includes('swarm')).flatMap((m) => (['alpha', 'boss'] as RankId[]).map((r) => makeRanked(m, r))) : [];
  const opt = [...all, ...advanced].map((m) => bestCount(m, P, target, avg)); opt.sort((a, b) => a.err - b.err);
  const pick = rng.weighted(opt.slice(0, avg >= 12 ? 14 : 5), (o) => Math.exp(-o.err * (avg >= 12 ? 1.6 : 2.5))); const foes: Monster[] = Array.from({ length: pick.n }, () => pick.m);
  if ((pick.m.tags.includes('pack') || pick.m.tags.includes('swarm')) && avg >= 3 && rng.chance(0.35)) {
    const leaders = all.filter((q) => q.tags.includes('leader') && q.genotype === pick.m.genotype && q.cr <= avg + 2);
    if (leaders.length) { foes[0] = rng.pick(leaders); while (foes.length > 1 && foes.reduce((t, m) => t + monsterPower(m), 0) / P > target * 1.25) foes.pop(); }
  }
  return foes;
}
