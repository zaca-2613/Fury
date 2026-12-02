import type { Content, Monster, StatId } from '../content/types';
import { Rng, hash3, hashString, live } from '../core/rng';
import type { Character, Item, Party } from '../rules/types';
import { World, daysPerTile, pickEncounter, CHUNK, WATER, type Structure, type DockRoute } from '../world/world';
import { offset, walkDays, fmtDays } from './geo';
import { spellUse } from '../rules/spellinfo';
import { createCharacter, finalizeCharacter, autoDevelop, grantXp, derive, skillBonus, assignByPriority, rollStatArray, knownSpells, forbiddenVocations } from '../rules/character';
import { addToInventory, applyTreasureToWL, equipItem, lootPlan, makeConsumable, makeGear, migrateEquip, randomItem, rollTreasure, startingKit, tvForLevel, gearTier } from '../rules/items';
import { challenge } from '../rules/challenge';
import { itemLine } from '../rules/describe';
import { detectDistance, describeThreat, evadeChance, partyPerception, partyStealth, type Threat } from './detect';
import { Battle } from '../rules/combat';
import { d, openEnded, resolution } from '../rules/dice';
import { type Quest, type QuestSource, generateHook, hooksFor, currentStage } from '../quests/quests';

export const MAX_PARTY = 5;
export const FORAGE_DAYS = 0.25;
/** Rations from a forage outcome: 1d4-1 base (0-3); success adds +1 per 25 points of forage skill, an outstanding result one more. */
export function forageYield(outcome: string, score: number, rng: Rng): number {
  if (outcome === 'fail' || outcome === 'critfail') return 0;
  const base = Math.max(0, d(4, rng) - 1); const bonus = Math.floor(Math.max(0, score) / 25);
  return outcome === 'partial' ? base : outcome === 'success' ? base + bonus : base + bonus + 1;
}
export type Encounter =
  | { kind: 'monster'; foes: Monster[]; text: string; dist: number; perception: number; stealth: number; evade: number; threat: Threat; spotted: boolean }
  | { kind: 'npc'; quest: Quest; npc: string; text: string }
  | { kind: 'merchant'; text: string; stock: Item[] }
  | { kind: 'cache'; text: string; gold: number; items: Item[] };
export interface Recruit { char: Character; price: number; pack: Item[] }
export interface SaveData {
  v: 1; seed: number; seedText: string; pos: { x: number; y: number }; day: number; party: Party; quests: Quest[]; siteState: World['siteState']; fog: Record<string, string>;
  hookCache: Game['hookCache']; recruited: string[]; log: string[]; steps: number; counters: { idc: number }; packs: string[]; flags: Record<string, boolean>;
}

export class Game {
  world: World; party: Party = { members: [], gold: 0, inventory: [], rations: 0, wl: 0 };
  pos = { x: 0, y: 0 }; day = 0; steps = 0; quests: Quest[] = []; log: string[] = []; recruited = new Set<string>(); flags: Record<string, boolean> = {};
  hookCache: Record<string, { week: number; level: number; size: number; hooks: Quest[] }> = {};
  rumors: Quest[] = []; lightUntil = -1; idc = 1; rng: Rng; vision = 4; forageBoost = { day: -1, value: 0 };
  constructor(public content: Content, public seedText: string) {
    this.rng = new Rng(hashString(seedText) ^ 0xabcdef);
    this.world = new World(hashString(seedText), content);
    this.pos = { ...this.world.start };
  }
  get week() { return Math.floor(this.day / 7); }
  get partyLevel() { const l = this.party.members.filter((m) => m.alive).map((m) => m.level); return l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : 1; }
  get partySize() { return Math.max(1, this.party.members.filter((m) => m.alive).length); }
  say(t: string) { this.log.push(t); if (this.log.length > 200) this.log.shift(); }
  newId(p: string) { return `${p}${this.idc++}`; }

  // ---------- party ----------
  startParty(c: Character) {
    this.party.members = [c]; this.party.gold = 20 + 10 * (this.content.kins[c.kinId].wealthLevel + this.content.cultures[c.cultureId].wealthLevel) * 3;
    this.party.wl = Math.min(3, this.content.kins[c.kinId].wealthLevel + this.content.cultures[c.cultureId].wealthLevel);
    this.party.rations = 6; startingKit(this.content, this.rng, c, this.party);
    addToInventory(this.party, makeConsumable(this.content, this.rng, 'healing_herb', 2));
    finalizeCharacter(c, this.content); this.world.reveal(this.pos.x, this.pos.y, this.vision + 2);
    this.say(`${c.name} sets out from ${this.world.structureAt(this.pos.x, this.pos.y)?.name ?? 'home'}.`);
  }
  recruitsAt(s: Structure): Recruit[] {
    const n = s.def.tier; const out: Recruit[] = []; const rng = new Rng(hash3(this.world.seed, s.x, s.y, 4000 + this.week));
    for (let i = 0; i < n + 1; i++) {
      const id = `rc_${s.key}_${this.week}_${i}`; if (this.recruited.has(id)) continue;
      const lvl = Math.max(1, this.partyLevel + rng.int(-1, 0));
      const kins = Object.values(this.content.kins); const kin = rng.weighted(kins, (k) => (['man', 'highman', 'dwarf', 'halfling', 'halfelf', 'duskelf', 'wildfolk', 'halforc'].includes(k.id) ? 3 : 1));
      const vocs = Object.values(this.content.vocations).filter((v) => !forbiddenVocations(kin.id).includes(v.id));
      const voc = vocs[i % vocs.length] && rng.pick(vocs); const cul = rng.pick(Object.values(this.content.cultures));
      const fam = kin.id.includes('elf') ? 'elf' : kin.id.includes('orc') || kin.id === 'orc' ? 'orc' : kin.id === 'dwarf' ? 'dwarf' : kin.id === 'halfling' ? 'halfling' : 'default';
      const pool = this.content.names.first[fam] ?? this.content.names.first.default;
      const arr = rollStatArray(rng); const base = assignByPriority(arr, voc.id);
      const c = createCharacter({ name: `${rng.pick(pool)} ${rng.pick(this.content.names.last)}`, kinId: kin.id, cultureId: cul.id, vocationId: voc.id, baseStats: base, manSkill: kin.id === 'man' ? 'perception' : undefined, vocChoices: ['blades', 'ranged', 'blunt'], cultureLore: cul.spellLoreRanks ? voc.lores[0] : undefined, portrait: { accent: rng.pick(['#c33', '#36c', '#3a6', '#c80', '#93c', '#0aa', '#c36']) } }, this.content, id);
      autoDevelop(c, this.content);
      for (let l = 2; l <= lvl; l++) { c.level = l; c.pendingDP = { ...voc.dp }; c.lvlRanks = {}; autoDevelop(c, this.content); }
      c.xp = 0; const tmp = { ...this.party, inventory: [] as Item[] }; startingKit(this.content, rng, c, tmp); finalizeCharacter(c, this.content);
      out.push({ char: c, price: 40 * lvl + 20, pack: tmp.inventory });
    }
    return out;
  }
  hire(s: Structure, r: Recruit): string | null {
    if (this.party.members.length >= MAX_PARTY) return 'Your party is full (5 members).';
    if (this.party.gold < r.price) return 'Not enough gold.';
    this.party.gold -= r.price; this.recruited.add(r.char.id); this.party.members.push(r.char); this.party.inventory.push(...r.pack); this.say(`${r.char.name} joins the party.`); return null;
  }
  dismiss(id: string) { const i = this.party.members.findIndex((m) => m.id === id); if (i > 0) { const [c] = this.party.members.splice(i, 1); for (const it of Object.values(c.equip)) if (it) this.party.inventory.push(it); this.say(`${c.name} leaves the party.`); } }

  // ---------- travel ----------
  step(dx: number, dy: number): { moved: boolean; blocked?: string; encounter?: Encounter; structure?: Structure; starving?: boolean } {
    const nx = this.pos.x + dx, ny = this.pos.y + dy;
    if (!this.world.passable(nx, ny)) return { moved: false, blocked: `${this.world.biomeAt(nx, ny) === 'ocean' ? 'The sea' : 'The lake'} blocks the way.` };
    const b = this.world.biomeAt(nx, ny); this.pos = { x: nx, y: ny }; this.steps++;
    const before = Math.floor(this.day); this.day += daysPerTile(b) * (dx && dy ? 1.41 : 1); this.purgeBuffs();
    const vis = this.vision + (b === 'mountain' ? 2 : 0) + (this.world.elevAt(nx, ny) > 0.62 ? 1 : 0);
    this.world.reveal(nx, ny, vis);
    let starving = false;
    for (let d = before; d < Math.floor(this.day); d++) starving = this.dailyUpkeep() || starving;
    const structure = this.world.structureAt(nx, ny) ?? undefined;
    if (structure) { this.world.reveal(nx, ny, vis + 1); return { moved: true, structure, starving }; }
    const wild = { desert: 0.09, tundra: 0.08, swamp: 0.09, mountain: 0.08, forest: 0.07, plains: 0.05, river: 0.06 } as Record<string, number>;
    const bonus = Math.min(0.06, this.world.regionLevel(nx, ny) * 0.003);
    if (this.rng.chance((wild[b] ?? 0.05) + bonus)) return { moved: true, encounter: this.rollEncounter(), starving };
    return { moved: true, starving };
  }
  /** Advance the clock; each midnight crossed costs a day's food. Returns true if the party went hungry. */
  advanceTime(days: number): boolean {
    const before = Math.floor(this.day); this.day += days; let hungry = false; this.purgeBuffs();
    for (let d = before; d < Math.floor(this.day); d++) hungry = this.dailyUpkeep() || hungry; return hungry;
  }
  /** Remove expired map-spell buffs. */
  purgeBuffs() { for (const m of this.party.members) if (m.buffs) { m.buffs = m.buffs.filter((b) => b.until > this.day); if (!m.buffs.length) delete m.buffs; } }
  /** One day passes: every living member eats one ration. Shortfalls trigger an automatic (rushed) forage, then hunger. */
  dailyUpkeep(): boolean {
    const alive = this.party.members.filter((m) => m.alive); if (!alive.length) return false;
    const used = Math.min(this.party.rations, alive.length); this.party.rations -= used; let short = alive.length - used;
    if (short > 0) { const f = this.forageRoll(-10); this.say(`Out of rations. ${f.text}`); const covered = Math.min(short, f.rations); short -= covered; this.party.rations += f.rations - covered; }
    if (short > 0) { for (const m of alive.slice(-short)) m.hp = Math.max(1, m.hp - 3); this.say(`${short} of the party go hungry (-3 HP each). Forage (F) or buy rations.`); return true; }
    return false;
  }
  /** Forage skill of the party: best Nature (plus half Hunting), +5 per other member with Nature training (max +15), plus gear and spell help. SRD: a Hunting or Nature roll. */
  forageScore(): { score: number; who: string } {
    const alive = this.party.members.filter((m) => m.alive); if (!alive.length) return { score: 0, who: 'nobody' };
    const sc = alive.map((m) => ({ m, v: skillBonus(m, 'nature', this.content) + Math.floor(Math.max(0, skillBonus(m, 'hunting', this.content)) / 2) })).sort((a, b) => b.v - a.v);
    const helpers = Math.min(15, 5 * sc.slice(1).filter((x) => (x.m.ranks.nature ?? 0) > 0 || (x.m.ranks.hunting ?? 0) > 0).length);
    const boost = this.forageBoost.day === Math.floor(this.day) ? this.forageBoost.value : 0;
    return { score: sc[0].v + helpers + boost, who: sc[0].m.name };
  }
  forageMod(): number {
    const { x, y } = this.pos; const b = this.world.biomeAt(x, y);
    const base = ({ plains: 0, forest: 15, swamp: -5, mountain: -20, desert: -35, tundra: -30, river: 20, lake: 10, ocean: 0 } as Record<string, number>)[b] ?? 0;
    return base + (b !== 'desert' && this.world.adjacentWater(x, y) ? 10 : 0);
  }
  /** Chance of at least one ration, and the average yield, from one forage here (Monte Carlo over the real roll). */
  forageStats(): { any: number; avg: number } {
    const r = new Rng(77); const { score } = this.forageScore(); const mod = this.forageMod(); let any = 0, tot = 0;
    for (let i = 0; i < 1500; i++) { const n = forageYield(resolution(openEnded(r).total + score + mod), score, r); tot += n; if (n > 0) any++; }
    return { any: any / 1500, avg: tot / 1500 };
  }
  forageOdds(): number { return this.forageStats().any; }
  /** One forage roll (no time cost). Yield is 1d4-1 rations; a full success adds +1 per 25 points of forage skill. Partial results yield the base only. */
  forageRoll(extra = 0): { rations: number; text: string; outcome: string } {
    const { score, who } = this.forageScore();
    const total = openEnded(this.rng).total + score + this.forageMod() + extra; const o = resolution(total); const rations = forageYield(o, score, this.rng);
    const text = o === 'critfail' ? `${who} eats something foul and the party finds nothing.` : rations === 0 ? `${who} finds nothing worth eating.` : `${who} finds ${rations} ration${rations > 1 ? 's' : ''}${o === 'outstanding' ? ' (a good haul)' : ''}.`;
    if (o === 'critfail') { const m = this.party.members.find((x) => x.alive); if (m) m.hp = Math.max(1, m.hp - 4); }
    return { rations, text: `${text} (roll ${total})`, outcome: o };
  }
  /** Player-initiated foraging: takes a quarter of a day, and may attract trouble. */
  forage(): { text: string; encounter?: Encounter } {
    const f = this.forageRoll(); this.party.rations += f.rations; this.say(`Foraging: ${f.text}`);
    this.advanceTime(FORAGE_DAYS);
    const enc = this.rng.chance(0.08) ? this.rollEncounter(true) : undefined; return { text: f.text, encounter: enc };
  }
  rollEncounter(forceMonster = false, night = false): Encounter {
    const { x, y } = this.pos; const r = this.rng.next();
    if (!forceMonster && r > 0.78) {
      if (r < 0.9) { // wandering NPC with a hook
        const origin = this.nearestSettlement();
        const q = origin && generateHook(this.world, this.content, this.rng, origin, this.partyLevel, this.partySize, 'encounter', { stretch: this.rng.chance(0.25), idSalt: 'e' + this.steps });
        if (q) { const npc = `${this.rng.pick(this.content.names.first.default)} the ${this.rng.pick(['Wanderer', 'Peddler', 'Pilgrim', 'Scout', 'Hedge-knight', 'Drover'])}`; return { kind: 'npc', quest: q, npc, text: `${npc} flags you down on the road, looking worried.` }; }
      } else if (r < 0.95) return { kind: 'merchant', text: 'A traveling peddler offers wares.', stock: this.stockFor(this.rng, 1, 5) };
      else { const tv = tvForLevel(this.content, this.partyLevel, this.rng); const t = rollTreasure(this.content, this.rng, Math.max(1, tv - 1), { party: this.party, plan: { tier: gearTier(this.partyLevel), rolls: 2, chance: 0.6, guaranteed: 0, genotypes: [] } }); return { kind: 'cache', text: 'You stumble on a forgotten cache.', gold: t.gold, items: t.items }; }
    }
    const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    return this.monsterEncounter(pickEncounter(this.world, x, y, this.partyLevel, this.partySize, this.rng, { levels }), this.world.biomeAt(x, y), night);
  }
  /** Wrap a foe list with what the party can perceive: distance, threat estimate, evade odds. */
  monsterEncounter(foes: Monster[], biome: import('../content/types').BiomeId, night = false): Extract<Encounter, { kind: 'monster' }> {
    const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    const per = partyPerception(this.party, this.content), ste = partyStealth(this.party, this.content);
    const dist = detectDistance(biome, per, foes, this.rng, night && !(this.flags.light && this.lightUntil > this.day)); const threat = describeThreat(foes, levels, per);
    return { kind: 'monster', foes, dist, perception: per, stealth: ste, evade: evadeChance(dist, ste, foes), threat, spotted: true,
      text: foes.length ? `${night ? 'In the dark, you' : 'You'} notice something ${dist} m away.` : 'The road is quiet.' };
  }
  // ---------- ferries and ports ----------
  /** Price and duration of a crossing. Authored speeds: ferries 80 km/day (8 tiles), ocean ships 150 km/day (15 tiles); one tile is 10 km. The SRD's rowing boat (40) would make a lake crossing slower than walking. */
  passageQuote(dock: Structure, r: DockRoute): { cost: number; days: number } {
    const port = dock.type === 'port'; const days = Math.max(0.25, Math.round(((r.steps * 10) / (port ? 150 : 80)) * 4) / 4);
    const cost = Math.max(1, this.party.members.filter((m) => m.alive).length) * Math.max(port ? 4 : 2, Math.round(r.steps * (port ? 1.2 : 0.8))); return { cost, days };
  }
  /** Pay for passage, travel (eating rations on the way), and maybe meet sea monsters on the crossing. */
  sail(dock: Structure, r: DockRoute): { ok: boolean; text: string; encounter?: Extract<Encounter, { kind: 'monster' }> } {
    const q = this.passageQuote(dock, r); if (this.party.gold < q.cost) return { ok: false, text: `Passage costs ${q.cost} gold.` };
    this.party.gold -= q.cost; this.advanceTime(q.days); this.pos = { x: r.dock.x, y: r.dock.y }; this.world.reveal(r.dock.x, r.dock.y, this.vision + 2); this.steps++;
    this.say(`Sailed from ${dock.name} to ${r.dock.name} (${fmtDays(q.days)}, ${q.cost}g).`);
    let encounter: Extract<Encounter, { kind: 'monster' }> | undefined;
    if (dock.water && this.rng.chance(Math.min(0.35, 0.03 + 0.05 * q.days))) {
      const levels = this.party.members.filter((m) => m.alive).map((m) => m.level); const foes = pickEncounter(this.world, r.dock.x, r.dock.y, this.partyLevel, this.partySize, this.rng, { levels, water: dock.water });
      if (foes.length) encounter = this.monsterEncounter(foes, dock.water);
    }
    return { ok: true, text: `You arrive at ${r.dock.name} after ${fmtDays(q.days)}.${encounter ? ' Something stirs in the water as you land…' : ''}`, encounter };
  }
  /** Where a quest wants you to go next: the current objective, or the quest-giver once it is ready to turn in. */
  questTarget(q: Quest): { x: number; y: number; name: string; returning: boolean } {
    if (q.state === 'ready') return { x: q.originX, y: q.originY, name: q.originName, returning: true };
    const st = q.stages[Math.min(q.stage, q.stages.length - 1)]; return { x: st.x, y: st.y, name: st.siteName ?? 'objective', returning: false };
  }
  /** How far away a quest's next destination is, in plain words, and whether water lies in the way. */
  questDistance(q: Quest, from: { x: number; y: number } = this.pos): { text: string; dist: number; byWater: boolean } {
    const t = this.questTarget(q); const o = offset(from, t); const walk = this.world.walkable(from, t);
    const text = `${t.returning ? 'Return to ' : ''}${t.name}: ${o.dist} tiles ${o.dir}, ${fmtDays(walkDays(o.dist))} on foot${walk === false ? '; across water: take a ferry or port' : ''}`;
    return { text, dist: o.dist, byWater: walk === false };
  }
  /** Active and ready quests, nearest destination first. */
  questsByDistance(): Quest[] { return this.activeQuests.map((q) => ({ q, d: this.questDistance(q).dist })).sort((a, b) => a.d - b.d).map((x) => x.q); }
  nearestSettlement(): Structure | null {
    const s = this.world.structuresNear(this.pos.x, this.pos.y, 60).filter((x) => ['village', 'town', 'city'].includes(x.type)).sort((a, b) => Math.hypot(a.x - this.pos.x, a.y - this.pos.y) - Math.hypot(b.x - this.pos.x, b.y - this.pos.y));
    return s[0] ?? null;
  }
  /** Stealth makes fleeing easier; if the party spotted the foes first (and chose to fight) they act first more often. */
  newBattle(foes: Monster[], opts: { spotted?: boolean } = {}): Battle {
    const b = new Battle(this.content, this.party, foes, this.world.biomeAt(this.pos.x, this.pos.y), new Rng(live.rng.int(1, 2 ** 31)), this.partyLevel);
    b.fleeBonus = Math.max(-20, Math.min(40, Math.round(partyStealth(this.party, this.content) / 3))); if (opts.spotted) { b.initBonus = 15; b.rollInitiative(); } return b;
  }
  /** Chance-based attempt to avoid an encounter before it starts. */
  tryEvade(enc: Extract<Encounter, { kind: 'monster' }>): boolean { return this.rng.chance(enc.evade); }
  /** Apply battle result: XP, loot, quest progress. Returns messages. */
  concludeBattle(b: Battle, quest?: { q: Quest; stage: number }): string[] {
    const msgs: string[] = []; b.finish();
    if (b.over === 'party') {
      const rw = b.rewards(); const alive = this.party.members.filter((m) => m.alive); const each = Math.max(1, Math.round(rw.xp / Math.max(1, this.party.members.length)));
      const lvlups: string[] = []; for (const m of alive) if (grantXp(m, each, this.content)) lvlups.push(`${m.name} reaches level ${m.level}!`);
      msgs.push(`Victory! ${each} XP each.`, ...lvlups);
      const ratio = challenge(rw.foes, this.party.members.map((m) => m.level)).ratio; const plan = lootPlan(this.content, rw.foes, ratio);
      const t = rollTreasure(this.content, this.rng, Math.max(1, Math.min(5, rw.tv)), { party: this.party, plan });
      this.party.gold += t.gold; for (const it of t.items) addToInventory(this.party, it);
      if (t.gold || t.items.length) msgs.push(`Loot: ${t.gold ? t.gold + ' gold' : ''}${t.items.length ? (t.gold ? ', ' : '') + t.items.map((i) => itemLine(this.content, i)).join('; ') : ''}.`);
      applyTreasureToWL(this.party, Math.min(t.tv || 1, 5));
      if (quest) msgs.push(...this.completeStage(quest.q));
    }
    for (const m of this.party.members) if (m.alive) { m.hp = Math.max(1, m.hp); }
    msgs.forEach((m) => this.say(m)); return msgs;
  }
  concludeDefeat() { for (const m of this.party.members) { m.alive = true; m.hp = 1; } this.party.gold = Math.floor(this.party.gold * 0.7); this.say('The party is left for dead, robbed of 30% of its gold. You wake, battered.'); const s = this.nearestSettlement(); if (s) { this.pos = { x: s.x, y: s.y }; this.world.reveal(s.x, s.y, 4); } }

  // ---------- sites ----------
  siteDefenders(s: Structure): Monster[] {
    const rng = new Rng(hash3(this.world.seed, s.x, s.y, 12)); const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    // sites are sized to the party like roaming encounters, a little tougher for lairs and dungeons
    return pickEncounter(this.world, s.x, s.y, this.partyLevel, this.partySize, rng, { levels: levels.length ? levels : undefined, target: s.type === 'dungeon' ? 1.3 : s.type === 'lair' ? 1.0 : 0.8 });
  }
  questAt(s: Structure): { q: Quest; stage: number } | null {
    for (const q of this.quests) if (q.state === 'active') { const st = currentStage(q); if (st && st.discovered && !st.done && st.siteKey === s.key) return { q, stage: q.stage }; }
    return null;
  }
  /** Mark current stage complete, reveal next. */
  completeStage(q: Quest): string[] {
    const out: string[] = []; const st = currentStage(q); if (!st || st.done) return out; st.done = true; out.push(`Quest "${q.title}": ${st.reveal}`);
    if (st.kind === 'fetch' && st.item) addToInventory(this.party, { uid: this.newId('qi'), kind: 'quest', baseId: 'quest', name: st.item, affixes: [], mods: {}, value: 0, tv: 0 });
    q.stage++;
    if (q.stage >= q.stages.length) {
      const last = q.stages[q.stages.length - 1];
      if (last.siteKey === q.originKey) out.push(...this.payQuest(q)); else { q.state = 'ready'; out.push(`Return to ${q.originName} to claim your reward.`); }
    } else {
      const nx = q.stages[q.stage]; nx.discovered = true; this.world.reveal(nx.x, nx.y, 3); out.push(`New lead: ${nx.siteName}.`);
    }
    return out;
  }
  payQuest(q: Quest): string[] {
    q.state = 'done'; this.party.gold += q.rewards.gold; const alive = this.party.members.filter((m) => m.alive); const each = Math.max(1, Math.round(q.rewards.xp / Math.max(1, this.party.members.length)));
    const out = [`Quest complete: ${q.title}! +${q.rewards.gold} gold, ${each} XP each.`];
    for (const m of alive) if (grantXp(m, each, this.content)) out.push(`${m.name} reaches level ${m.level}!`);
    const t = rollTreasure(this.content, this.rng, q.rewards.tv, { party: this.party, plan: { tier: Math.min(5, gearTier(q.level) + (q.tier === 'stretch' ? 1 : 0)), rolls: 1 + q.stages.length, chance: 0.7, guaranteed: 1, genotypes: [] } }); this.party.gold += t.gold; for (const it of t.items) addToInventory(this.party, it);
    if (t.items.length) out.push(`Bonus: ${t.items.map((i) => itemLine(this.content, i)).join('; ')}.`); applyTreasureToWL(this.party, q.rewards.tv);
    this.party.inventory = this.party.inventory.filter((i) => !(i.kind === 'quest')); return out;
  }
  claimQuests(s: Structure): string[] { const out: string[] = []; for (const q of this.quests) if (q.state === 'ready' && q.originKey === s.key) out.push(...this.payQuest(q)); return out; }
  /** Non-combat quest stages (talk / investigate / deliver / confront): skill check; failure triggers an ambush. */
  resolveSkillStage(q: Quest): { ok: boolean; text: string; ambush?: Monster[] } {
    const st = currentStage(q); const skill = ({ talk: 'charisma', investigate: 'perception', confront: 'charisma', deliver: '' } as Record<string, string>)[st.kind];
    if (!skill) return { ok: true, text: 'Handled without trouble.' };
    const best = [...this.party.members].filter((m) => m.alive).sort((a, b) => skillBonus(b, skill, this.content) - skillBonus(a, skill, this.content))[0];
    const roll = openEnded(this.rng).total + skillBonus(best, skill, this.content) - Math.max(0, (q.level - 1) * 3);
    const res = resolution(roll);
    if (res === 'fail' || res === 'critfail') {
      const site = this.world.structureByKey(st.siteKey!); const foes = site ? pickEncounter(this.world, site.x, site.y, q.level, this.partySize, this.rng) : [];
      return { ok: false, text: `${best.name}'s ${skill} roll (${roll}) fails. Trouble follows!`, ambush: foes };
    }
    return { ok: true, text: `${best.name}'s ${skill} roll (${roll}) succeeds.` };
  }

  // ---------- quests ----------
  accept(q: Quest) { const d = this.questDistance(q); q.state = 'active'; q.stages[0].discovered = true; this.quests.push(q); this.world.reveal(q.stages[0].x, q.stages[0].y, 3); this.say(`Quest accepted: ${q.title}. First objective: ${d.text}.`); }
  abandon(q: Quest) { q.state = 'failed'; this.say(`Quest abandoned: ${q.title}.`); }
  offers(s: Structure, source: QuestSource): Quest[] {
    const key = `${s.key}:${source}`; const c = this.hookCache[key];
    if (c && c.week === this.week && c.level === this.partyLevel && c.size === this.partySize) return c.hooks.filter((h) => h.state === 'offered' && !this.quests.some((q) => q.id === h.id));
    const hooks = hooksFor(this.world, this.content, s, this.week, this.partyLevel, this.partySize, source);
    // re-use already-accepted hooks identity
    this.hookCache[key] = { week: this.week, level: this.partyLevel, size: this.partySize, hooks };
    return hooks.filter((h) => !this.quests.some((q) => q.id === h.id));
  }
  get activeQuests() { return this.quests.filter((q) => q.state === 'active' || q.state === 'ready'); }

  // ---------- settlements ----------
  stockFor(rng: Rng, tier: number, n = 8): Item[] {
    const out: Item[] = []; const lvl = this.partyLevel;
    for (const id of ['ration', 'healing_herb', 'healing_draught', 'antidote', 'torch']) out.push(makeConsumable(this.content, rng, id, 99));
    if (tier >= 2) out.push(makeConsumable(this.content, rng, 'greater_draught', 9), makeConsumable(this.content, rng, 'mana_tonic', 9));
    for (let i = 0; i < n; i++) out.push(randomItem(this.content, rng, Math.min(5, Math.max(1, gearTier(lvl) + tier - 2 + (rng.chance(0.2) ? 1 : 0))), undefined, [], { party: this.party }));
    return out;
  }
  vendorStock(s: Structure): Item[] { return this.stockFor(new Rng(hash3(this.world.seed, s.x, s.y, 777 + this.week)), s.def.tier, 4 + s.def.tier * 2); }
  price(it: Item, buying: boolean) { return Math.max(1, Math.round(it.value * (buying ? 1.25 : 0.5))); }
  buy(it: Item): string | null {
    const p = this.price(it, true); if (this.party.gold < p) return 'Not enough gold.'; this.party.gold -= p;
    if (it.kind === 'consumable') { const c = { ...it, qty: 1, uid: this.newId('b') }; if (it.baseId === 'ration') { this.party.rations++; return null; } addToInventory(this.party, c); }
    else { this.party.inventory.push({ ...it, uid: this.newId('b') }); }
    return null;
  }
  sell(it: Item): void { this.party.gold += Math.floor(this.price(it, false) * (it.qty ?? 1)); this.party.inventory = this.party.inventory.filter((i) => i.uid !== it.uid); }
  innCost() { return 3 * this.partySize + 2 * this.partyLevel; }
  rest(inn: boolean): string {
    for (const m of this.party.members) if (m.alive) { const dv = derive(m, this.content); m.hp = dv.hpMax; m.mp = dv.mpMax; }
    this.day += 0.34; if (inn) { this.party.gold -= this.innCost(); this.dailyUpkeepSkip(); return 'You sleep soundly at the inn and wake restored.'; }
    this.dailyUpkeep(); return 'You make camp and rest through the night.';
  }
  private dailyUpkeepSkip() { /* inn provides meals */ }
  campEncounter(): Encounter | null { if (this.rng.chance(0.25)) return this.rollEncounter(true, true); return null; }
  temple(s: Structure): { who: Character; cost: number }[] { void s; return this.party.members.filter((m) => !m.alive).map((m) => ({ who: m, cost: 60 * m.level })); }
  revive(m: Character) { const cost = 60 * m.level; if (this.party.gold < cost) return 'Not enough gold.'; this.party.gold -= cost; m.alive = true; m.hp = Math.max(1, Math.floor(derive(m, this.content).hpMax / 2)); return null; }
  trainerLores(c: Character): { id: string; name: string; cost: number }[] {
    const voc = this.content.vocations[c.vocationId]; if (!voc.magic) return [];
    return Object.values(this.content.lores).filter((l) => (voc.lores.includes(l.id) || l.category === 'common') && !(c.ranks[l.id] > 0)).map((l) => ({ id: l.id, name: l.name, cost: 80 * c.level + 40 }));
  }
  learnLore(c: Character, loreId: string) { const t = this.trainerLores(c).find((l) => l.id === loreId); if (!t) return 'Unavailable.'; if (this.party.gold < t.cost) return 'Not enough gold.'; this.party.gold -= t.cost; c.ranks[loreId] = 1; return null; }
  oddity(s: Structure): string {
    const st = this.world.state(s); if (st.visited) return 'The oddity is quiet now.'; st.visited = true;
    const rng = new Rng(hash3(this.world.seed, s.x, s.y, 31)); const r = rng.next();
    if (r < 0.35) { for (const m of this.party.members) if (m.alive) { const dv = derive(m, this.content); m.hp = dv.hpMax; m.mp = dv.mpMax; } return 'A cold spring wells up here. Everyone drinks and feels restored.'; }
    if (r < 0.65) { const g = rng.int(20, 60) * this.partyLevel; this.party.gold += g; return `Half-buried among the stones you find ${g} gold.`; }
    if (r < 0.85) { const o = this.world.structuresNear(s.x, s.y, 40).filter((x) => x.key !== s.key); for (const x of o.slice(0, 6)) this.world.reveal(x.x, x.y, 2); this.world.reveal(s.x, s.y, 10); return 'A vision flashes through your minds, showing the surrounding land.'; }
    for (const m of this.party.members) if (m.alive) m.hp = Math.max(1, m.hp - 4 * this.partyLevel); return 'A sudden curse of withering saps your strength (-HP).';
  }

  // ---------- map spells ----------
  /** Cast a spell outside battle. Healing works as in battle; skill buffs last half a day; detections reveal the map or mark places. */
  static MAP_BUFF_DAYS = 0.5;
  castOnMap(caster: Character, spellId: string, target?: Character): string {
    const sp = this.content.spells[spellId];
    if (!sp || caster.mp < sp.mp) return 'Not enough magic points.'; if (!knownSpells(caster, this.content).includes(spellId) || sp.weave > caster.level) return 'You do not know that spell.';
    if (!spellUse(sp).map) return 'That spell is only useful in battle.';
    const e = sp.effect; const t = target ?? caster; const alive = this.party.members.filter((m) => m.alive);
    if (e.kind === 'heal') { caster.mp -= sp.mp; const n = Math.round(e.dice[0] * (e.dice[1] / 2 + 0.5)) + caster.level; const tg = sp.target === 'allies' ? alive : [t]; for (const m of tg) m.hp = Math.min(derive(m, this.content).hpMax, m.hp + n); return `${sp.name} heals ${n}${tg.length > 1 ? ' each' : ''}.`; }
    if (e.kind === 'cure') { caster.mp -= sp.mp; return `${sp.name} cleanses ailments.`; }
    if (e.kind === 'revive') { if (t.alive) return 'Target is not dead.'; caster.mp -= sp.mp; t.alive = true; t.hp = Math.ceil(derive(t, this.content).hpMax * e.hpPct / 100); return `${t.name} returns to life.`; }
    if (e.kind === 'buff') { // skill buffs
      caster.mp -= sp.mp; const tg = sp.target === 'allies' ? alive : sp.target === 'self' ? [caster] : [t];
      for (const m of tg) { m.buffs = (m.buffs ?? []).filter((b) => b.source !== sp.name); m.buffs.push({ stat: e.stat, amount: e.amount, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }); }
      return `${sp.name}: ${e.amount > 0 ? '+' : ''}${e.amount} ${e.stat.replace('skill:', '')} for ${tg.length > 1 ? 'the party' : tg[0].name} until midday.`;
    }
    if (e.kind === 'utility') {
      caster.mp -= sp.mp; const p = this.pos;
      const mark = (types: string[], r: number, what: string) => { const ss = this.world.structuresNear(p.x, p.y, r).filter((x) => types.includes(x.type)); for (const x of ss) this.world.reveal(x.x, x.y, 2); return ss.length ? `${sp.name} reveals ${ss.length} ${what} within ${r} tiles: ${ss.slice(0, 4).map((x) => x.name).join(', ')}${ss.length > 4 ? '…' : ''}.` : `${sp.name}: no ${what} within ${r} tiles.`; };
      switch (e.tag) {
        case 'reveal': { const n = this.world.reveal(p.x, p.y, e.value); return `${sp.name} reveals ${n} tiles.`; }
        case 'reveal_structures': { const ss = this.world.structuresNear(p.x, p.y, e.value); for (const x of ss) this.world.reveal(x.x, x.y, 2); return `${sp.name} marks ${ss.length} places within ${e.value} tiles.`; }
        case 'detect_magic': return mark(['oddity', 'ruin', 'dungeon', 'haven'], 16 * e.value, 'places of power');
        case 'detect_life': return mark(['lair', 'camp', 'village', 'town', 'city', 'port', 'ferry'], 14 * e.value, 'dwellings and lairs');
        case 'find_traps': for (const m of alive) { m.buffs = (m.buffs ?? []).filter((b) => b.source !== sp.name); m.buffs.push({ stat: 'skill:lockstraps', amount: 30, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }); } return `${sp.name}: the party spots mechanisms more easily until midday (+30 Locks & Traps).`;
        case 'light': this.flags.light = true; this.lightUntil = this.day + Game.MAP_BUFF_DAYS; return `${sp.name}: the party sees well in the dark until midday (night encounters are spotted from as far as by day).`;
        case 'detect_hooks': { const o = this.nearestSettlement(); const q = o && generateHook(this.world, this.content, this.rng, o, this.partyLevel, this.partySize, 'tavern', { idSalt: 'd' + this.steps }); if (q) { this.rumors.push(q); return `You glean a rumor: ${q.title} (${this.questDistance(q).text}).`; } return 'Nothing stirs.'; }
        case 'forage': this.forageBoost = { day: Math.floor(this.day), value: e.value }; return `${sp.name}: foraging is easier today (+${e.value}).`;
        default: return `${sp.name} shimmers.`;
      }
    }
    return 'That spell is only useful in battle.';
  }

  // ---------- persistence ----------
  save(): SaveData {
    return { v: 1, seed: this.world.seed, seedText: this.seedText, pos: this.pos, day: this.day, party: this.party, quests: this.quests, siteState: this.world.siteState, fog: this.world.serializeFog(),
      hookCache: this.hookCache, recruited: [...this.recruited], log: this.log.slice(-60), steps: this.steps, counters: { idc: this.idc }, packs: this.content.packs.map((p) => p.id), flags: this.flags };
  }
  static load(content: Content, d: SaveData): Game {
    const g = new Game(content, d.seedText); g.pos = d.pos; g.day = d.day; g.party = d.party; g.quests = d.quests; g.world.siteState = d.siteState; g.world.loadFog(d.fog);
    for (const m of g.party.members) migrateEquip(m); for (const it of [...g.party.inventory, ...g.party.members.flatMap((m) => Object.values(m.equip))]) { if (it?.kind === 'armor' && !it.slot) it.slot = (content.armor[it.baseId]?.slot ?? 'torso') as Item['slot']; if (it?.kind === 'trinket' && !it.slot) it.slot = 'neck'; }
    g.hookCache = d.hookCache; g.recruited = new Set(d.recruited); g.log = d.log; g.steps = d.steps; g.idc = d.counters.idc; g.flags = d.flags ?? {}; return g;
  }
}
export { CHUNK, WATER, equipItem, makeGear, resolution, type StatId };
