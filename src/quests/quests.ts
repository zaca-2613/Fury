import type { Content, Monster, QuestTemplate, StageTemplate } from '../content/types';
import { crPower, partyPower } from '../rules/challenge';
import { Rng, hash3 } from '../core/rng';
import type { Structure, World } from '../world/world';

/** ------- Adventure hook schema -------
 * A Quest is a chain of 1..N Stages. Each stage points at a concrete world location (structure) and an encounter.
 * Later stages stay hidden (discovered=false) until the previous stage's `reveal` clue is delivered, which also marks
 * the next location on the map. Quests are generated against the current party level and size ("quest level").
 */
export type QuestSource = 'board' | 'guild' | 'tavern' | 'encounter';
export type QuestState = 'offered' | 'active' | 'ready' | 'done' | 'failed';
export interface QuestStage {
  kind: string; text: string; reveal: string; siteKey?: string; siteName?: string; x: number; y: number; siteType: string;
  monsterIds: string[]; item?: string; done: boolean; discovered: boolean;
}
export interface Quest {
  id: string; templateId: string; title: string; summary: string; source: QuestSource; tier: 'standard' | 'stretch';
  level: number; partySize: number; giver: string; originKey: string; originName: string; originX: number; originY: number;
  rewards: { gold: number; xp: number; tv: number }; stages: QuestStage[]; stage: number; state: QuestState; tropes: string[]; villain?: string;
}
export const RELICS = ['Crown of Ashes', 'Sunstone', 'Heart of the Mountain', 'Moonlit Chalice', 'Serpent Seal', 'Dawnblade', 'Veil of Stars', 'Hollow King\'s Signet'];
export const ROLES = ['daughter', 'son', 'brother', 'apprentice', 'caravan guard', 'scout', 'niece', 'steward'];
export const HEIRLOOMS = ['a silver locket', 'a tarnished warhorn', 'an ancestral signet ring', 'a carved ivory comb', 'a rune-etched pocket watch', 'a battered family sword'];

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);
const GENOTYPE_TITLE: Record<string, string> = { beast: 'Beast', humanoid: 'Raider', undead: 'Undead', dragonkin: 'Drake', vermin: 'Vermin', giant: 'Giant', aberration: 'Horror', spirit: 'Spirit', plant: 'Thorn', construct: 'Construct' };

function questMonsters(world: World, content: Content, site: Structure, role: 'boss' | 'minions', level: number, partySize: number, genotype: string | undefined, rng: Rng): Monster[] {
  const under = ['dungeon', 'lair', 'ruin'].includes(site.type); const local = under ? world.undergroundCandidates(site.x, site.y) : world.monsterCandidates(site.x, site.y);
  const fit = (list: Monster[]) => list.filter((m) => !genotype || m.genotype === genotype);
  let pool = fit(local).filter((m) => m.cr >= level - 4 && m.cr <= level + 2);
  if (!pool.length) pool = fit(local); if (!pool.length) pool = fit(Object.values(content.monsters).filter((m) => m.eligible && m.habitat !== 'water'));
  if (!pool.length) pool = Object.values(content.monsters).filter((m) => m.eligible && m.habitat !== 'water');
  const near = (m: Monster) => 1 / (1 + Math.abs(m.cr - level)); const P = partyPower(Array(Math.max(1, partySize)).fill(level));
  if (role === 'boss') {
    const cand = pool.filter((m) => m.cr >= level - 1 && m.cr <= level + 1).sort((a, b) => a.cr - b.cr); const boss = cand.length ? rng.weighted(cand, near) : rng.weighted(pool, near);
    const out = [boss]; const escorts = pool.filter((m) => m.cr <= boss.cr - 1 && m.genotype === boss.genotype);
    let power = crPower(boss.cr); while (escorts.length && out.length < 5 && power < 1.15 * P) { const e = rng.pick(escorts); out.push(e); power += crPower(e.cr); }
    while (power < 0.8 * P && out.length < 6) { out.push(boss); power += crPower(boss.cr); }
    return out;
  }
  const small = pool.filter((x) => x.cr <= level && 2 * crPower(x.cr) <= 1.4 * P); const base = small.length ? small : pool.filter((x) => x.cr <= level); const m = rng.weighted(base.length ? base : pool, near);
  const n = Math.max(small.length ? 2 : 1, Math.min(8, Math.round(P / crPower(m.cr)))); return Array.from({ length: n }, () => m);
}

function findSite(world: World, near: { x: number; y: number }, type: string, rngIn: Rng, minR: number, maxR: number, used: Set<string>, level: number): Structure | null {
  for (let step = 0; step < 4; step++) {
    const r1 = minR, r2 = maxR + step * 25;
    const cand = world.structuresNear(near.x, near.y, r2).filter((s) => !used.has(s.key) && Math.hypot(s.x - near.x, s.y - near.y) >= r1 &&
      (type === 'settlement' ? ['village', 'town', 'city'].includes(s.type) : s.type === type) && !world.state(s).cleared);
    // prefer sites reachable on foot; fall back to any (ferries and ports link the rest)
    const land = cand.filter((s) => world.walkable(near, s) !== false);
    if (land.length) return rngIn.pick(land); if (cand.length && step >= 2) return rngIn.pick(cand);
  }
  void level; return null;
}

export function generateHook(world: World, content: Content, rng: Rng, origin: Structure, partyLevel: number, partySize: number, source: QuestSource, opts: { stretch?: boolean; idSalt?: string; templateId?: string } = {}): Quest | null {
  const stretch = !!opts.stretch;
  const level = Math.max(1, stretch ? partyLevel + rng.int(2, 4) : partyLevel + rng.int(-1, 1));
  const all = Object.values(content.quests).filter((t) => t.sources.includes(source) && t.minLevel <= level + (stretch ? 0 : 1) && (!opts.templateId || t.id === opts.templateId));
  const cands = all.length ? all : Object.values(content.quests).filter((t) => t.minLevel <= level);
  for (let attempt = 0; attempt < 6; attempt++) {
    const tpl: QuestTemplate = (stretch ? rng.weighted(cands, (t) => t.weight * (1 + t.stages.length)) : rng.weighted(cands, (t) => t.weight / (1 + Math.max(0, t.minLevel - level))));
    const q = build(world, content, rng, origin, tpl, level, partyLevel, partySize, source, stretch, opts.idSalt ?? '');
    if (q) return q;
  }
  return null;
}

function build(world: World, content: Content, rng: Rng, origin: Structure, tpl: QuestTemplate, level: number, _partyLevel: number, partySize: number, source: QuestSource, stretch: boolean, salt: string): Quest | null {
  const used = new Set<string>([origin.key]); const stages: QuestStage[] = []; let near: { x: number; y: number } = origin; let villain = rng.pick(content.names.villain);
  const fillVars: Record<string, string> = {}; const siteNames: string[] = [];
  let bossName = '', genotypeTitle = '';
  const settlementsNear = world.structuresNear(origin.x, origin.y, 80).filter((s) => ['village', 'town', 'city'].includes(s.type) && s.key !== origin.key);
  for (const st of tpl.stages as StageTemplate[]) {
    let site: Structure | null = null;
    if (st.site === 'origin') site = origin;
    else site = findSite(world, near, st.site, rng, st.site === 'settlement' ? 12 : 5, 14 + Math.min(40, level * 3), used, level);
    if (!site && st.site === 'settlement' && settlementsNear.length) site = rng.pick(settlementsNear);
    if (!site) return null;
    if (st.site !== 'origin') used.add(site.key);
    near = site; siteNames.push(site.name);
    let monsterIds: string[] = [];
    if (st.monster !== 'none') {
      const ms = questMonsters(world, content, site, st.monster, level, partySize, st.genotype, rng); monsterIds = ms.map((m) => m.id);
      if (st.monster === 'boss' && !bossName) { bossName = ms[0].name; genotypeTitle = GENOTYPE_TITLE[ms[0].genotype] ?? ms[0].genotype; }
      if (!genotypeTitle) genotypeTitle = GENOTYPE_TITLE[ms[0].genotype] ?? ms[0].genotype;
    }
    stages.push({ kind: st.kind, text: st.text, reveal: st.reveal, siteKey: site.key, siteName: site.name, x: site.x, y: site.y, siteType: site.type, monsterIds, item: st.item, done: false, discovered: stages.length === 0 || st.site === 'origin' && false });
  }
  const giver = `${rng.pick(content.names.first.default)} ${rng.pick(content.names.last)}`;
  const relic = rng.pick(RELICS), role = rng.pick(ROLES);
  const itemName = tpl.id === 'fetch_relic' ? rng.pick(HEIRLOOMS) : '';
  Object.assign(fillVars, { giver, town: origin.name, town1: siteNames[0], monster: bossName || 'beast', genotype: genotypeTitle || 'Monster', villain, relic, role, item: itemName });
  siteNames.forEach((n, i) => (fillVars[`site${i}`] = n));
  for (const s of stages) { s.text = fill(s.text, fillVars); s.reveal = fill(s.reveal, fillVars); if (s.item) s.item = fill(s.item === 'heirloom' ? itemName : s.item, fillVars); }
  const stageMult = 1 + 0.35 * (stages.length - 1); const partyMult = 1 + 0.3 * (partySize - 1);
  const perEnc = content.treasure.perEncounter[String(Math.max(1, Math.min(20, level + (stretch ? 1 : 0))))] ?? 300; const sizeMult = partySize / 4;
  const gold = Math.round(perEnc * 0.5 * (stages.length + 1) * sizeMult * tpl.rewardMult / 5) * 5;
  const xp = Math.round(300 * Math.max(1, level) * (0.6 + 0.4 * stages.length) * tpl.rewardMult * (stretch ? 1.4 : 1) * Math.max(0.5, sizeMult));
  const tv = Math.min(20, level + (stretch ? 1 : 0));
  const idn = hash3(world.seed, origin.x, origin.y, rng.int(0, 1e9)).toString(36);
  return {
    id: `q_${idn}${salt}`, templateId: tpl.id, title: fill(tpl.title, fillVars) + (stretch ? ' ★' : ''), summary: fill(tpl.summary, fillVars), source, tier: stretch ? 'stretch' : 'standard', level, partySize,
    giver, originKey: origin.key, originName: origin.name, originX: origin.x, originY: origin.y, rewards: { gold, xp, tv }, stages, stage: 0, state: 'offered', tropes: tpl.tropes, villain: stages.some((s) => s.reveal.includes(villain)) || tpl.summary.includes('{villain}') ? villain : undefined,
  };
}

export const currentStage = (q: Quest) => q.stages[q.stage];
export const questDifficultyLabel = (q: Quest, partyLevel: number) => { const d = q.level - partyLevel; return d >= 2 ? 'Stretch' : d >= 1 ? 'Hard' : d <= -2 ? 'Easy' : 'Even'; };

/** Hooks on offer in a settlement for a given week; deterministic per (settlement, week). */
export function hooksFor(world: World, content: Content, settlement: Structure, week: number, partyLevel: number, partySize: number, source: QuestSource, extra = 0): Quest[] {
  const count = (source === 'board' ? 3 : source === 'guild' ? 4 : 2) + extra;
  const rng = new Rng(hash3(world.seed, settlement.x, settlement.y, week * 7 + (source === 'board' ? 1 : source === 'guild' ? 2 : 3)));
  const out: Quest[] = [];
  for (let i = 0; i < count; i++) {
    const stretch = (source === 'guild' && i === 0) || (source === 'board' && i === 2 && rng.chance(0.5)); // guilds always keep a stretch contract on offer
    const q = generateHook(world, content, rng, settlement, partyLevel, partySize, source, { stretch, idSalt: `${source[0]}${week}${i}` });
    if (q) out.push(q);
  }
  return out;
}
export const hasTavernRumor = (q: Quest) => q.source === 'tavern';
