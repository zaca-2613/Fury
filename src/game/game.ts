import type { Content, Monster } from '../content/types';
import { Rng, hash3, hashString, live } from '../core/rng';
import type { Character, Item, Party } from '../rules/types';
import { World, daysPerTile, pickEncounter, CHUNK, WATER, type Structure, type DockRoute } from '../world/world';
import { offset, walkDays, fmtDays } from './geo';
import { SPELLBOOK } from '../rules/spellbook';
import { castable, casterLevel, derive, grantXp, restSpells, skillBonus, spendCast, autoPrepare, classOf } from '../rules/character';
import { eligibility, restItems, spend, usesOf, type Use } from '../rules/activated';
import { CRAFT_MIN_TIER, craftQuote, type CraftSpec, addToInventory, buyPrice, encounterLoot, equipItem, levelLoot, makeGood, makeMagic, sellPrice, shopStock, startingKit, budgetForLevel } from '../rules/items';
import { autoEquip } from '../rules/gear';
import { autoCharacter } from '../rules/party';
import { challenge } from '../rules/challenge';
import { itemLine } from '../rules/describe';
import { detectDistance, describeThreat, evadeChance, foeAwareness, partyPerception, partyStealth, type Threat } from './detect';
import { Battle } from '../rules/combat';
import { d, d20, nd, roll, rollDice, parseDice } from '../rules/dice';
import { type Quest, type QuestSource, generateHook, hooksFor, currentStage } from '../quests/quests';

export const MAX_PARTY = 5;
export const FORAGE_DAYS = 0.25;
/** Rations from a Survival check: 1d4-1 on a success (DC 10, adjusted by terrain), plus one for each 5 points above the DC. */
export function forageYield(total: number, rng: Rng): number {
  if (total < 10) return 0; const base = Math.max(0, d(4, rng) - 1); return base + Math.min(4, Math.floor((total - 10) / 5));
}
export type Encounter =
  | { kind: 'monster'; foes: Monster[]; text: string; dist: number; perception: number; stealth: number; evade: number; threat: Threat; spotted: boolean }
  | { kind: 'npc'; quest: Quest; npc: string; text: string }
  | { kind: 'merchant'; text: string; stock: Item[] }
  | { kind: 'cache'; text: string; gold: number; items: Item[] };
export interface Recruit { char: Character; price: number; pack: Item[] }
export interface SaveData {
  v: 3; seed: number; seedText: string; pos: { x: number; y: number }; day: number; party: Party; quests: Quest[]; siteState: World['siteState']; fog: Record<string, string>;
  orders?: CraftOrder[]; hookCache: Game['hookCache']; recruited: string[]; log: string[]; steps: number; counters: { idc: number }; packs: string[]; flags: Record<string, boolean>;
}

/** An item commissioned from a shop's artisans: paid for, ready on a given day, collected at the same place. */
export interface CraftOrder { id: string; name: string; item: Item; price: number; readyDay: number; key: string; town: string }
export class Game {
  world: World; party: Party = { members: [], gold: 0, inventory: [], rations: 0 };
  pos = { x: 0, y: 0 }; day = 0; steps = 0; quests: Quest[] = []; log: string[] = []; recruited = new Set<string>(); flags: Record<string, boolean> = {};
  hookCache: Record<string, { week: number; level: number; size: number; hooks: Quest[]; extra?: number }> = {}; earnDay: Record<string, number> = {};
  orders: CraftOrder[] = []; rumors: Quest[] = []; lightUntil = -1; idc = 1; rng: Rng; vision = 4; forageBoost = { day: -1, value: 0 };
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
  // ---------- skills ----------
  /** The best bonus in the party for a skill. Trained-only skills count only for members with ranks. -99 if nobody can use it. */
  bestSkill(id: string): number { const sk = this.content.skills[id]; let best = -99; for (const m of this.party.members) { if (!m.alive) continue; if (sk?.trainedOnly && !((m.skills[id] ?? 0) > 0)) continue; best = Math.max(best, skillBonus(m, id, this.content, this.day)); } return best; }
  bestMember(id: string): Character | undefined { const sk = this.content.skills[id]; return this.party.members.filter((m) => m.alive && !(sk?.trainedOnly && !((m.skills[id] ?? 0) > 0))).sort((a, b) => skillBonus(b, id, this.content, this.day) - skillBonus(a, id, this.content, this.day))[0]; }
  /** Diplomacy haggles prices down (1% per point, at most 15%). */
  haggle(): number { return Math.min(0.15, Math.max(0, this.bestSkill('diplomacy')) * 0.01); }
  /** Appraise gets more for what you sell (1% per point, at most 20%). */
  appraiseBonus(): number { return Math.min(0.2, Math.max(0, this.bestSkill('appraise')) * 0.01); }
  /** Share of 'finds' on the road that are hidden caches rather than travelers or peddlers: Search raises it. */
  cacheShare(): number { return Math.max(0.05, Math.min(0.6, 0.12 + 0.02 * Math.max(0, this.bestSkill('search')))); }

  // ---------- party ----------
  startParty(c: Character) {
    this.party.members = [c]; this.party.gold = 0; this.party.rations = 6; startingKit(this.content, this.rng, c, this.party);
    this.party.gold += 5; this.world.reveal(this.pos.x, this.pos.y, this.vision + 2);
    this.say(`${c.name} sets out from ${this.world.structureAt(this.pos.x, this.pos.y)?.name ?? 'home'}.`);
  }
  recruitsAt(s: Structure): Recruit[] {
    const n = s.def.tier; const out: Recruit[] = []; const rng = new Rng(hash3(this.world.seed, s.x, s.y, 4000 + this.week)); const classes = Object.keys(this.content.classes);
    for (let i = 0; i < n + 1; i++) {
      const id = `rc_${s.key}_${this.week}_${i}`; if (this.recruited.has(id)) continue; const lvl = Math.max(1, this.partyLevel + rng.int(-1, 0)); const cls = classes[(i + rng.int(0, classes.length - 1)) % classes.length];
      const race = rng.pick(Object.keys(this.content.races)); const fam = race.includes('elf') ? 'elf' : race === 'half_orc' ? 'orc' : race === 'dwarf' ? 'dwarf' : race === 'halfling' ? 'halfling' : 'default';
      const pool = this.content.names.first[fam] ?? this.content.names.first.default; const tmp: Party = { members: [], gold: 0, inventory: [], rations: 0 };
      const c = autoCharacter(this.content, rng, { name: `${rng.pick(pool)} ${rng.pick(this.content.names.last)}`, classId: cls, raceId: race, level: lvl, id }, tmp);
      // recruits come with gear fit for their level: a handful of finds, worn automatically
      const extra = levelLoot(this.content, rng, lvl, Math.max(0, lvl - 1), { members: [c], gold: 0, inventory: [], rations: 0 }); tmp.inventory.push(...extra.items); autoEquip(this.content, tmp, [c]); c.hp = derive(c, this.content).hpMax;
      out.push({ char: c, price: Math.max(60, Math.round(budgetForLevel(this.content, lvl) * 0.3 / 5) * 5), pack: tmp.inventory });
    }
    return out;
  }
  hire(s: Structure, r: Recruit): string | null {
    if (this.party.members.length >= MAX_PARTY) return 'Your party is full (5 members).';
    if (this.party.gold < r.price) return 'Not enough gold.';
    this.party.gold -= r.price; this.recruited.add(r.char.id); this.party.members.push(r.char); for (const it of r.pack) addToInventory(this.party, it); this.say(`${r.char.name} joins the party.`); return null;
  }
  dismiss(id: string) { const i = this.party.members.findIndex((m) => m.id === id); if (i > 0) { const [c] = this.party.members.splice(i, 1); for (const it of Object.values(c.equip)) if (it) this.party.inventory.push(it); this.say(`${c.name} leaves the party.`); } }

  // ---------- travel ----------
  step(dx: number, dy: number): { moved: boolean; blocked?: string; encounter?: Encounter; structure?: Structure; starving?: boolean; hazard?: string } {
    const nx = this.pos.x + dx, ny = this.pos.y + dy;
    if (!this.world.passable(nx, ny)) return { moved: false, blocked: `${this.world.biomeAt(nx, ny) === 'ocean' ? 'The sea' : 'The lake'} blocks the way.` };
    const prevB = this.world.biomeAt(this.pos.x, this.pos.y); const prevSteep = this.world.elevAt(this.pos.x, this.pos.y) > 0.62; const b = this.world.biomeAt(nx, ny); this.pos = { x: nx, y: ny }; this.steps++;
    const before = Math.floor(this.day); this.day += daysPerTile(b) * (dx && dy ? 1.41 : 1); this.purgeBuffs();
    const vis = this.vision + (b === 'mountain' ? 2 : 0) + (this.world.elevAt(nx, ny) > 0.62 ? 1 : 0);
    this.world.reveal(nx, ny, vis);
    const hazard = this.terrainHazard(b, prevB, this.world.elevAt(nx, ny) > 0.62, prevSteep);
    let starving = false;
    for (let d = before; d < Math.floor(this.day); d++) starving = this.dailyUpkeep() || starving;
    const structure = this.world.structureAt(nx, ny) ?? undefined;
    if (structure) { this.world.reveal(nx, ny, vis + 1); return { moved: true, structure, starving, hazard }; }
    const wild = { desert: 0.09, tundra: 0.08, swamp: 0.09, mountain: 0.08, forest: 0.07, plains: 0.05, river: 0.06 } as Record<string, number>;
    const bonus = Math.min(0.06, this.world.regionLevel(nx, ny) * 0.003);
    if (this.rng.chance((wild[b] ?? 0.05) + bonus)) return { moved: true, encounter: this.rollEncounter(), starving, hazard };
    return { moved: true, starving, hazard };
  }
  /** Fording rivers (Swim DC 10) and scrambling up steep ground (Climb DC 10). Failures cost hit points, supplies or time. */
  terrainHazard(b: string, prev: string, steep: boolean, prevSteep: boolean): string {
    const alive = this.party.members.filter((m) => m.alive); if (!alive.length) return '';
    if (b === 'river' && prev !== 'river') {
      const fails = alive.filter((m) => d20(this.rng) + skillBonus(m, 'swim', this.content, this.day) < 10); for (const m of fails) m.hp = Math.max(1, m.hp - d(3, this.rng));
      let lost = ''; if (fails.length && this.party.rations > 0 && this.rng.chance(0.2 * fails.length)) { this.party.rations--; lost = ' A ration is swept away.'; }
      const t = fails.length ? `Fording the river (Swim DC 10): ${fails.map((m) => m.name).join(', ')} struggle and swallow water.${lost}` : ''; if (t) this.say(t); return t;
    }
    if (b === 'mountain' && steep && !prevSteep) {
      const rolls = alive.map((m) => ({ m, r: d20(this.rng), b: skillBonus(m, 'climb', this.content, this.day) })); const fails = rolls.filter((x) => x.r + x.b < 10);
      for (const f of fails.filter((x) => x.r === 1)) f.m.hp = Math.max(1, f.m.hp - d(6, this.rng)); if (fails.length * 2 > alive.length) { this.advanceTime(0.2); const t = `Steep ground (Climb DC 10): the party struggles and loses time.`; this.say(t); return t; }
    }
    return '';
  }
  /** Ask around the tavern about the nearest town and the nearest city. One Gather Information roll sets how good the answers are: wrong or vague at low scores, exact (and the places marked on the map) at high ones. One set of answers per settlement per week. */
  askAboutTown(v: Structure): NonNullable<import('../world/world').SiteState['asked']> {
    const st = this.world.state(v); if (st.asked && st.asked.week === this.week) return st.asked;
    const gi = this.bestSkill('gather_information'); const roll = d20(this.rng) + (gi > -50 ? gi : 0); const margin = roll - 10; const quality = margin < -5 ? 'vague' : margin < 5 ? 'rough' : margin < 10 ? 'good' : 'exact';
    const DIRS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']; const shift = (dir: string, n: number) => DIRS[(DIRS.indexOf(dir) + n + 80) % 8]; const round5 = (n: number) => Math.max(1, Math.round(n));
    const lines: string[] = []; let first: { claimed: { name?: string; dist: number; dir: string }; truth: { name: string; dist: number; dir: string } } | null = null; const all = this.world.structuresNear(v.x, v.y, 240).filter((x) => x.key !== v.key);
    for (const kind of ['town', 'city'] as const) {
      const near = all.filter((x) => x.type === kind).sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y)); const label = kind === 'town' ? 'town' : 'city';
      if (!near.length) { lines.push(`Nobody here knows of a ${label} within reach.`); continue; }
      const t = near[0]; const o = offset(v, t); let claimed = { name: t.name, dist: o.dist, dir: o.dir }; let text = '';
      if (quality === 'vague') { const wrong = near.length > 1 && this.rng.chance(0.5) ? near[1] : t; const ow = offset(v, wrong); claimed = { name: wrong.name, dist: round5(ow.dist * (0.5 + this.rng.next() * 1.1)), dir: shift(ow.dir, this.rng.int(-2, 2)) }; text = `The nearest ${label}? The locals disagree. One says ${wrong.name}, perhaps ${claimed.dist} tiles ${claimed.dir}, but nobody seems sure.`; }
      else if (quality === 'rough') { claimed = { name: t.name, dist: round5(o.dist * (0.75 + this.rng.next() * 0.55)), dir: this.rng.chance(0.5) ? o.dir : shift(o.dir, this.rng.chance(0.5) ? 1 : -1) }; text = `The nearest ${label} is ${t.name}, somewhere ${claimed.dir} of here, about ${claimed.dist} tiles.`; }
      else if (quality === 'good') { claimed = { name: t.name, dist: round5(o.dist * (0.9 + this.rng.next() * 0.2)), dir: o.dir }; text = `The nearest ${label} is ${t.name}, ${claimed.dir} of here, around ${claimed.dist} tiles.`; }
      else { const walk = this.world.walkable(v, t); this.world.reveal(t.x, t.y, 2); text = `The nearest ${label} is ${t.name}, exactly ${o.dist} tiles ${o.dir} of here (${fmtDays(walkDays(o.dist))} on foot${walk === false ? '; water lies between, so take a ferry or port' : ''}). You mark it on your map.`; }
      lines.push(text); if (!first) first = { claimed, truth: { name: t.name, dist: o.dist, dir: o.dir } };
    }
    return (st.asked = { week: this.week, text: `${lines.join('\n')}\n(Gather Information ${roll})`, quality, claimed: first?.claimed, truth: first?.truth });
  }
  // ---------- crafting and selling ----------
  /** Commission a magic item. It is paid for now and ready after the craft time; collect it here when the time has passed. */
  commission(s: Structure, spec: CraftSpec): string | null {
    const q = craftQuote(this.content, spec); if (!q) return 'That cannot be made.'; if (s.def.tier < CRAFT_MIN_TIER[q.tier]) return `Only ${q.tier === 'major' ? 'cities' : 'towns and cities'} have artisans able to make ${q.tier} items.`;
    if (this.party.gold < q.price) return `That costs ${q.price} gold.`; this.party.gold -= q.price; const id = this.newId('o');
    this.orders.push({ id, name: q.name, item: { ...q.item, uid: this.newId('crafted') }, price: q.price, readyDay: this.day + q.days, key: s.key, town: s.name }); this.say(`Commissioned ${q.name} in ${s.name} for ${q.price} gold; ready in ${q.days} day${q.days > 1 ? 's' : ''}.`); return null;
  }
  ordersAt(s: Structure) { return this.orders.filter((o) => o.key === s.key); }
  /** Pick up everything that is finished. */
  collectOrders(s: Structure): string[] { const out: string[] = []; for (const o of this.ordersAt(s)) if (o.readyDay <= this.day + 1e-9) { addToInventory(this.party, o.item); this.orders = this.orders.filter((x) => x.id !== o.id); out.push(`Collected ${o.name}.`); } out.forEach((t) => this.say(t)); return out; }
  /** Wait in town until the next order is ready (rations are eaten as usual). Returns days waited. */
  waitForOrders(s: Structure): number { const next = this.ordersAt(s).filter((o) => o.readyDay > this.day).sort((a, b) => a.readyDay - b.readyDay)[0]; if (!next) return 0; const d = next.readyDay - this.day; this.advanceTime(d); this.say(`You wait ${fmtDays(d)} in ${s.name}.`); return d; }
  /** Gems, art objects, trophies and other trade goods: things only worth their sale price. */
  valuables(): Item[] { return this.party.inventory.filter((i) => i.kind === 'trade'); }
  sellValuables(): { n: number; gold: number } { const v = this.valuables(); let gold = 0; for (const it of v) gold += Math.floor(this.price(it, false) * (it.qty ?? 1)); this.party.inventory = this.party.inventory.filter((i) => i.kind !== 'trade'); this.party.gold += gold; if (v.length) this.say(`Sold ${v.length} valuables for ${gold} gold.`); return { n: v.length, gold }; }
  /** Earn coin at a tavern or workshop with Perform, Profession or Craft; one session per skill per day. */
  earn(skill: 'perform' | 'profession' | 'craft'): { gold: number; text: string } {
    const day = Math.floor(this.day); if (this.earnDay[skill] === day) return { gold: 0, text: 'You have already worked at that today.' }; const m = this.bestMember(skill); if (!m) return { gold: 0, text: 'Nobody has training in that.' }; this.earnDay[skill] = day;
    const roll = d20(this.rng) + skillBonus(m, skill, this.content, this.day); const gold = Math.max(0, Math.floor((roll - 10) * (1 + this.partyLevel / 2))); this.party.gold += gold; const verb = skill === 'perform' ? 'performs' : skill === 'craft' ? 'works at a bench' : 'takes odd jobs';
    return { gold, text: gold ? `${m.name} ${verb} (${roll}) and earns ${gold} gold.` : `${m.name} ${verb} (${roll}) and earns nothing.` };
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
    if (short > 0) { const f = this.forageRoll(-2); this.say(`Out of rations. ${f.text}`); const covered = Math.min(short, f.rations); short -= covered; this.party.rations += f.rations - covered; }
    if (short > 0) { for (const m of alive.slice(-short)) m.hp = Math.max(1, m.hp - Math.max(1, m.level)); this.say(`${short} of the party go hungry (-1 HP per level each). Forage (F) or buy rations.`); return true; }
    return false;
  }
  /** Forage skill of the party: the best Survival modifier, +1 for each other member with ranks (up to +3). */
  forageScore(): { score: number; who: string } {
    const alive = this.party.members.filter((m) => m.alive); if (!alive.length) return { score: 0, who: 'nobody' };
    const sc = alive.map((m) => ({ m, v: skillBonus(m, 'survival', this.content, this.day) })).sort((a, b) => b.v - a.v);
    const helpers = Math.min(3, sc.slice(1).filter((x) => (x.m.skills.survival ?? 0) >= 1).length); const boost = this.forageBoost.day === Math.floor(this.day) ? this.forageBoost.value : 0;
    return { score: sc[0].v + helpers + boost, who: sc[0].m.name };
  }
  forageMod(): number {
    const { x, y } = this.pos; const b = this.world.biomeAt(x, y);
    const base = ({ plains: 0, forest: 3, swamp: -1, mountain: -4, desert: -7, tundra: -6, river: 4, lake: 2, ocean: 0 } as Record<string, number>)[b] ?? 0;
    return base + (b !== 'desert' && this.world.adjacentWater(x, y) ? 2 : 0);
  }
  /** Chance of at least one ration, and the average yield, from one forage here (Monte Carlo over the real roll). */
  forageStats(): { any: number; avg: number } {
    const r = new Rng(77); const { score } = this.forageScore(); const mod = this.forageMod(); let any = 0, tot = 0;
    for (let i = 0; i < 1500; i++) { const n = forageYield(d20(r) + score + mod, r); tot += n; if (n > 0) any++; }
    return { any: any / 1500, avg: tot / 1500 };
  }
  forageOdds(): number { return this.forageStats().any; }
  /** One forage roll (no time cost): Survival against DC 10, adjusted by terrain. */
  forageRoll(extra = 0): { rations: number; text: string; outcome: string } {
    const { score, who } = this.forageScore(); const r = d20(this.rng); const total = r + score + this.forageMod() + extra; const rations = forageYield(total, this.rng); const outcome = r === 1 ? 'critfail' : rations === 0 ? 'fail' : rations > 2 ? 'outstanding' : 'success';
    const text = r === 1 ? `${who} eats something foul and the party finds nothing.` : rations === 0 ? `${who} finds nothing worth eating.` : `${who} finds ${rations} ration${rations > 1 ? 's' : ''}${outcome === 'outstanding' ? ' (a good haul)' : ''}.`;
    if (r === 1) { const m = this.party.members.find((x) => x.alive); if (m) m.hp = Math.max(1, m.hp - 2); }
    return { rations: r === 1 ? 0 : rations, text: `${text} (Survival ${total})`, outcome };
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
      const u = this.rng.next(); const cache = this.cacheShare(); const merchant = 0.2; const npcShare = Math.max(0.1, 1 - cache - merchant);
      if (u < npcShare) { // wandering NPC with a hook
        const origin = this.nearestSettlement();
        const q = origin && generateHook(this.world, this.content, this.rng, origin, this.partyLevel, this.partySize, 'encounter', { stretch: this.rng.chance(0.25), idSalt: 'e' + this.steps });
        if (q) { const npc = `${this.rng.pick(this.content.names.first.default)} the ${this.rng.pick(['Wanderer', 'Peddler', 'Pilgrim', 'Scout', 'Hedge-knight', 'Drover'])}`; return { kind: 'npc', quest: q, npc, text: `${npc} flags you down on the road, looking worried.` }; }
      } else if (u < npcShare + merchant) return { kind: 'merchant', text: 'A traveling peddler offers wares.', stock: this.stockFor(this.rng, 1, 5) };
      else { const t = levelLoot(this.content, this.rng, Math.max(1, this.partyLevel - 1), 2, this.party); return { kind: 'cache', text: 'Your keen eyes pick out a forgotten cache.', gold: t.gold, items: t.items }; }
    }
    const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    return this.monsterEncounter(pickEncounter(this.world, x, y, this.partyLevel, this.partySize, this.rng, { levels, party: this.party }), this.world.biomeAt(x, y), night);
  }
  /** Wrap a foe list with what the party can perceive: distance, threat estimate, evade odds. */
  monsterEncounter(foes: Monster[], biome: import('../content/types').BiomeId, night = false): Extract<Encounter, { kind: 'monster' }> {
    const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    const per = partyPerception(this.party, this.content), ste = partyStealth(this.party, this.content);
    const dist = detectDistance(biome, per, foes, this.rng, night && !(this.flags.light && this.lightUntil > this.day)); const threat = describeThreat(foes, levels, per, Math.max(0, this.bestSkill('knowledge')));
    return { kind: 'monster', foes, dist, perception: per, stealth: ste, evade: evadeChance(dist, ste, foes), threat, spotted: true,
      text: foes.length ? `${night ? 'In the dark, you' : 'You'} notice something ${dist} ft away.` : 'The road is quiet.' };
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
      const levels = this.party.members.filter((m) => m.alive).map((m) => m.level); const foes = pickEncounter(this.world, r.dock.x, r.dock.y, this.partyLevel, this.partySize, this.rng, { levels, water: dock.water, party: this.party });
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
  /** Stealth makes fleeing easier; if the party spotted the foes first (and chose to fight) they act first and the foes are flat-footed. */
  newBattle(foes: Monster[], opts: { spotted?: boolean; hidden?: string[] } = {}): Battle {
    const b = new Battle(this.content, this.party, foes, this.world.biomeAt(this.pos.x, this.pos.y), new Rng(live.rng.int(1, 2 ** 31)), this.partyLevel, this.day);
    b.fleeBonus = Math.max(-20, Math.min(40, Math.round(partyStealth(this.party, this.content) * 2))); if (opts.spotted) { b.initBonus = 20; b.rollInitiative(); }
    // when the party chooses the fight it has not been noticed: rogues begin hidden, as do heroes who sneaked in
    const hide = new Set(opts.hidden ?? []); if (opts.spotted) for (const m of this.party.members) if (m.classId === 'rogue') hide.add(m.id);
    for (const u of b.units) if (u.char && hide.has(u.char.id)) b.setHidden(u);
    return b;
  }
  /** Rogues try to slip into a site unseen: (Hide + Move Silently) / 2 against 10 + the defenders' best Spot or Listen (+1 per extra creature). Armor check penalties count. */
  sneakIntoSite(foes: Monster[]): { attempted: boolean; hidden: string[]; lines: string[]; dc: number } {
    const dc = 10 + foeAwareness(foes) + Math.max(0, foes.length - 1); const rogues = this.party.members.filter((m) => m.alive && m.classId === 'rogue'); const hidden: string[] = []; const lines: string[] = [];
    for (const m of rogues) { const mod = Math.round((skillBonus(m, 'hide', this.content, this.day) + skillBonus(m, 'move_silently', this.content, this.day)) / 2); const roll = d20(this.rng) + mod; const ok = roll >= dc; if (ok) hidden.push(m.id); lines.push(`${m.name}: Hide/Move Silently ${roll} vs DC ${dc}: ${ok ? 'unseen' : 'noticed'}.`); }
    return { attempted: rogues.length > 0, hidden, lines, dc };
  }
  /** After a site is cleared: search for a hidden chest (Search), disarm its trap (Disable Device) and pick its lock (Open Lock). Each step can fail. */
  searchSite(s: Structure): { text: string[]; done: boolean } {
    const st = this.world.state(s); const out: string[] = []; if (st.chest === 'opened' || st.searched) return { text: ['Nothing more to find here.'], done: true };
    if (!st.read) { const rd = this.bestMember('decipher_script'); if (rd) { st.read = true; const roll = d20(this.rng) + skillBonus(rd, 'decipher_script', this.content, this.day); if (roll >= 15) { const near = this.world.structuresNear(s.x, s.y, 45).filter((x) => x.key !== s.key).slice(0, 4); for (const x of near) this.world.reveal(x.x, x.y, 2); out.push(`${rd.name} reads the old inscriptions (Decipher Script ${roll}): a map of the region comes clear${near.length ? `, marking ${near.map((x) => x.name).join(', ')}` : ''}.`); } } }
    if (!st.chest) {
      const m = this.bestMember('search'); if (!m) return { text: ['Nobody is able to search.'], done: false }; const dc = 10 + s.level; const roll = d20(this.rng) + skillBonus(m, 'search', this.content, this.day); this.advanceTime(0.05); st.searchTries = (st.searchTries ?? 0) + 1;
      if (roll < dc) { out.push(`${m.name} searches (Search ${roll} vs DC ${dc}) and finds nothing yet.`); if (st.searchTries >= 3) { st.searched = true; out.push('The party gives up: there is nothing here to find.'); } return { text: out, done: !!st.searched }; }
      st.chest = 'found'; st.trapped = this.rng.chance(0.5); out.push(`${m.name} finds a hidden chest (Search ${roll} vs DC ${dc})${st.trapped ? ' with a trap mechanism' : ''}!`);
    }
    if (st.chest === 'found' && st.trapped) {
      const t = this.bestMember('disable_device'); const dc = 15 + Math.floor(s.level / 2);
      if (t) { const roll = d20(this.rng) + skillBonus(t, 'disable_device', this.content, this.day); if (roll >= dc) { out.push(`${t.name} disarms the trap (Disable Device ${roll} vs DC ${dc}).`); st.trapped = false; } else { const v = this.rng.pick(this.party.members.filter((x) => x.alive)); const dmg = nd(Math.max(1, Math.ceil(s.level / 2)), 6, this.rng); const save = d20(this.rng) + derive(v, this.content, this.day).ref >= 15; const hp = save ? Math.floor(dmg / 2) : dmg; v.hp = Math.max(1, v.hp - hp); out.push(`${t.name} fails to disarm it (Disable Device ${roll} vs DC ${dc}); the trap hits ${v.name} for ${hp}.`); st.trapped = false; } }
      else { const v = this.rng.pick(this.party.members.filter((x) => x.alive)); const dmg = nd(Math.max(1, Math.ceil(s.level / 2)), 6, this.rng); const hp = Math.floor(dmg / 2) + (d20(this.rng) + derive(v, this.content, this.day).ref >= 15 ? 0 : Math.ceil(dmg / 2)); v.hp = Math.max(1, v.hp - hp); out.push(`Nobody can disarm it; the trap hits ${v.name} for ${hp}.`); st.trapped = false; }
    }
    const l = this.bestMember('open_lock'); const dc = 20; st.lockTries = (st.lockTries ?? 0) + 1; this.advanceTime(0.05);
    const roll = l ? d20(this.rng) + skillBonus(l, 'open_lock', this.content, this.day) : -99;
    if (l && roll >= dc) { st.chest = 'opened'; st.searched = true; const t = levelLoot(this.content, this.rng, Math.max(s.level, this.partyLevel) + 1, 1, this.party); this.party.gold += t.gold; for (const it of t.items) addToInventory(this.party, it); out.push(`${l.name} opens the lock (Open Lock ${roll} vs DC ${dc}). Inside: ${[t.gold ? `${t.gold} gold` : '', ...t.items.map((i) => itemLine(this.content, i))].filter(Boolean).join('; ') || 'dust'}.`); return { text: out, done: true }; }
    if (st.lockTries >= 3) { st.chest = 'jammed'; st.searched = true; out.push(l ? `The lock resists every attempt (Open Lock ${roll} vs DC ${dc}). The chest stays shut.` : 'Nobody here can pick locks; the chest stays shut.'); return { text: out, done: true }; }
    out.push(l ? `The lock holds (Open Lock ${roll} vs DC ${dc}); you can try again.` : 'Nobody here can pick locks.'); return { text: out, done: !l };
  }
  /** Chance-based attempt to avoid an encounter before it starts. */
  tryEvade(enc: Extract<Encounter, { kind: 'monster' }>): boolean { return this.rng.chance(enc.evade); }
  /** Apply battle result: XP, loot, quest progress. Returns messages. */
  concludeBattle(b: Battle, quest?: { q: Quest; stage: number }): string[] {
    const msgs: string[] = []; b.finish();
    for (const m of this.party.members) if (!m.alive && m.hp <= -10) msgs.push(`${m.name} has fallen.`);
    if (b.over === 'party') {
      const rw = b.rewards(); const alive = this.party.members.filter((m) => m.alive); const each = Math.max(1, Math.round(rw.xp / Math.max(1, this.party.members.length)));
      const lvlups: string[] = []; for (const m of alive) { m.hp = Math.max(m.hp, 1); if (grantXp(m, each, this.content)) lvlups.push(`${m.name} reaches level ${m.level}!`); }
      msgs.push(`Victory! ${each} XP each.`, ...lvlups);
      const t = encounterLoot(this.content, this.rng, rw.foes, this.party, this.party.members.map((m) => m.level)); this.party.gold += t.gold; for (const it of t.items) addToInventory(this.party, it);
      if (t.gold || t.items.length) msgs.push(`Loot: ${t.gold ? t.gold + ' gold' : ''}${t.items.length ? (t.gold ? ', ' : '') + t.items.map((i) => itemLine(this.content, i)).join('; ') : ''}.`);
      if (quest) msgs.push(...this.completeStage(quest.q));
    }
    for (const m of this.party.members) if (m.alive) { m.hp = Math.max(1, m.hp); }
    msgs.forEach((m) => this.say(m)); return msgs;
  }
  concludeDefeat() { for (const m of this.party.members) { m.alive = true; m.hp = 1; m.buffs = undefined; } this.party.gold = Math.floor(this.party.gold * 0.7); this.say('The party is left for dead, robbed of 30% of its gold. You wake, battered.'); const s = this.nearestSettlement(); if (s) { this.pos = { x: s.x, y: s.y }; this.world.reveal(s.x, s.y, 4); } }

  // ---------- sites ----------
  siteDefenders(s: Structure): Monster[] {
    const rng = new Rng(hash3(this.world.seed, s.x, s.y, 12)); const levels = this.party.members.filter((m) => m.alive).map((m) => m.level);
    // sites are sized to the party like roaming encounters, a little tougher for lairs and dungeons
    return pickEncounter(this.world, s.x, s.y, this.partyLevel, this.partySize, rng, { party: this.party, levels: levels.length ? levels : undefined, target: s.type === 'dungeon' ? 1.3 : s.type === 'lair' ? 1.0 : 0.8, underground: ['dungeon', 'lair', 'ruin'].includes(s.type) });
  }
  questAt(s: Structure): { q: Quest; stage: number } | null {
    for (const q of this.quests) if (q.state === 'active') { const st = currentStage(q); if (st && st.discovered && !st.done && st.siteKey === s.key) return { q, stage: q.stage }; }
    return null;
  }
  /** Mark current stage complete, reveal next. */
  completeStage(q: Quest): string[] {
    const out: string[] = []; const st = currentStage(q); if (!st || st.done) return out; st.done = true; out.push(`Quest "${q.title}": ${st.reveal}`);
    if (st.kind === 'fetch' && st.item) addToInventory(this.party, { uid: this.newId('qi'), kind: 'quest', baseId: 'quest', name: st.item, value: 0 });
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
    const t = levelLoot(this.content, this.rng, q.rewards.tv, q.tier === 'stretch' ? 2 : 1, this.party); this.party.gold += t.gold; for (const it of t.items) addToInventory(this.party, it);
    if (t.items.length || t.gold) out.push(`Bonus: ${[t.gold ? `${t.gold} gold` : '', ...t.items.map((i) => itemLine(this.content, i))].filter(Boolean).join('; ')}.`);
    this.party.inventory = this.party.inventory.filter((i) => !(i.kind === 'quest')); return out;
  }
  claimQuests(s: Structure): string[] { const out: string[] = []; for (const q of this.quests) if (q.state === 'ready' && q.originKey === s.key) out.push(...this.payQuest(q)); return out; }
  /** Non-combat quest stages (talk / investigate / deliver / confront): skill check; failure triggers an ambush. */
  resolveSkillStage(q: Quest): { ok: boolean; text: string; ambush?: Monster[] } {
    const st = currentStage(q); const skill = ({ talk: 'diplomacy', investigate: 'search', confront: 'intimidate', deliver: 'sense_motive' } as Record<string, string>)[st.kind];
    if (!skill) return { ok: true, text: 'Handled without trouble.' };
    const best = [...this.party.members].filter((m) => m.alive).sort((a, b) => skillBonus(b, skill, this.content, this.day) - skillBonus(a, skill, this.content, this.day))[0];
    const dc = (st.kind === 'deliver' ? 6 : 10) + Math.min(14, q.level + (q.tier === 'stretch' ? 2 : 0)); const roll = d20(this.rng) + skillBonus(best, skill, this.content, this.day);
    if (roll < dc) {
      const site = this.world.structureByKey(st.siteKey!); const foes = site ? pickEncounter(this.world, site.x, site.y, q.level, this.partySize, this.rng, { party: this.party }) : [];
      return { ok: false, text: `${best.name}'s ${skill.replace(/_/g, ' ')} check (${roll} vs DC ${dc}) fails. Trouble follows!`, ambush: foes };
    }
    return { ok: true, text: `${best.name}'s ${skill.replace(/_/g, ' ')} check (${roll} vs DC ${dc}) succeeds.` };
  }

  // ---------- quests ----------
  accept(q: Quest) { const d = this.questDistance(q); q.state = 'active'; q.stages[0].discovered = true; this.quests.push(q); this.world.reveal(q.stages[0].x, q.stages[0].y, 3); this.say(`Quest accepted: ${q.title}. First objective: ${d.text}.`); }
  abandon(q: Quest) { q.state = 'failed'; this.say(`Quest abandoned: ${q.title}.`); }
  offers(s: Structure, source: QuestSource): Quest[] {
    const key = `${s.key}:${source}`; const c = this.hookCache[key]; const extra = source === 'tavern' ? Math.min(3, Math.floor(Math.max(0, this.bestSkill('gather_information')) / 5)) : 0;
    if (c && c.week === this.week && c.level === this.partyLevel && c.size === this.partySize && (c.extra ?? 0) === extra) return c.hooks.filter((h) => h.state === 'offered' && !this.quests.some((q) => q.id === h.id));
    const hooks = hooksFor(this.world, this.content, s, this.week, this.partyLevel, this.partySize, source, extra);
    // re-use already-accepted hooks identity
    this.hookCache[key] = { week: this.week, level: this.partyLevel, size: this.partySize, hooks, extra };
    return hooks.filter((h) => !this.quests.some((q) => q.id === h.id));
  }
  get activeQuests() { return this.quests.filter((q) => q.state === 'active' || q.state === 'ready'); }

  // ---------- settlements ----------
  stockFor(rng: Rng, tier: number, n = 8): Item[] {
    const out = shopStock(this.content, rng, { tier, partyLevel: this.partyLevel, party: this.party }, n);
    out.unshift({ uid: this.newId('r'), kind: 'consumable', baseId: 'ration', name: 'Trail ration', value: 1, qty: 99 }); return out;
  }
  vendorStock(s: Structure): Item[] { return this.stockFor(new Rng(hash3(this.world.seed, s.x, s.y, 777 + this.week)), s.def.tier, 5 + s.def.tier * 3); }
  /** Unit price: vendors charge full list price and pay half (gems and art sell at full value). */
  price(it: Item, buying: boolean) {
    if (buying) return Math.max(1, Math.round(buyPrice(it) * (1 - this.haggle())));
    const ap = this.appraiseBonus(); return Math.max(1, Math.floor(it.value * (it.kind === 'trade' ? 1 + ap : 0.5 + ap)));
  }
  buy(it: Item): string | null {
    const p = this.price(it, true); if (this.party.gold < p) return 'Not enough gold.'; this.party.gold -= p;
    if (it.kind === 'consumable' || it.kind === 'scroll') { if (it.baseId === 'ration') { this.party.rations++; return null; } addToInventory(this.party, { ...it, qty: 1, uid: this.newId('b') }); }
    else { this.party.inventory.push({ ...it, uid: this.newId('b') }); }
    return null;
  }
  sell(it: Item): void { this.party.gold += Math.floor(this.price(it, false) * (it.qty ?? 1)); this.party.inventory = this.party.inventory.filter((i) => i.uid !== it.uid); }
  innCost() { return Math.round(this.partySize * (2 + this.partyLevel * 0.5)); }
  /** A night's rest: hit points and spells are restored (the SRD's slow natural healing is skipped to keep the road moving). */
  rest(inn: boolean): string {
    for (const m of this.party.members) if (m.alive) { m.hp = derive(m, this.content).hpMax; restSpells(m, this.content); m.buffs = undefined; }
    restItems(this.party); this.day += 0.34; if (inn) { this.party.gold -= this.innCost(); return 'You sleep soundly at the inn and wake restored.'; }
    this.dailyUpkeep(); return 'You make camp and rest through the night.';
  }
  campEncounter(): Encounter | null { if (this.rng.chance(0.25)) return this.rollEncounter(true, true); return null; }
  reviveCost(m: Character) { return 150 * m.level; }
  temple(s: Structure): { who: Character; cost: number }[] { void s; return this.party.members.filter((m) => !m.alive).map((m) => ({ who: m, cost: this.reviveCost(m) })); }
  revive(m: Character) { const cost = this.reviveCost(m); if (this.party.gold < cost) return 'Not enough gold.'; this.party.gold -= cost; m.alive = true; m.hp = Math.max(1, Math.floor(derive(m, this.content).hpMax / 2)); return null; }
  /** Trainers sell instruction: one rank in a class skill, up to the maximum for the character's level. */
  trainerSkills(c: Character): { id: string; name: string; cost: number; rank: number }[] {
    const cls = classOf(c, this.content); return cls.classSkills.map((id) => this.content.skills[id]).filter((sk) => sk && (c.skills[sk.id] ?? 0) + 1 <= c.level + 3).map((sk) => ({ id: sk.id, name: sk.name, cost: 40 * c.level + 20, rank: c.skills[sk.id] ?? 0 }));
  }
  trainSkill(c: Character, id: string) { const t = this.trainerSkills(c).find((x) => x.id === id); if (!t) return 'Unavailable.'; if (this.party.gold < t.cost) return 'Not enough gold.'; this.party.gold -= t.cost; c.skills[id] = (c.skills[id] ?? 0) + 1; return null; }
  oddity(s: Structure): string {
    const st = this.world.state(s); if (st.visited) return 'The oddity is quiet now.'; st.visited = true;
    const rng = new Rng(hash3(this.world.seed, s.x, s.y, 31)); const r = rng.next();
    if (r < 0.35) { for (const m of this.party.members) if (m.alive) { m.hp = derive(m, this.content).hpMax; restSpells(m, this.content); } return 'A cold spring wells up here. Everyone drinks and feels restored.'; }
    if (r < 0.65) { const g = Math.round(budgetForLevel(this.content, this.partyLevel) * (0.3 + rng.next() * 0.4)); this.party.gold += g; return `Half-buried among the stones you find ${g} gold.`; }
    if (r < 0.85) { const o = this.world.structuresNear(s.x, s.y, 40).filter((x) => x.key !== s.key); for (const x of o.slice(0, 6)) this.world.reveal(x.x, x.y, 2); this.world.reveal(s.x, s.y, 10); return 'A vision flashes through your minds, showing the surrounding land.'; }
    for (const m of this.party.members) if (m.alive) m.hp = Math.max(1, m.hp - 3 * this.partyLevel); return 'A sudden curse of withering saps your strength (-HP).';
  }

  // ---------- map spells ----------
  /** Cast a spell outside battle. Healing works as in battle; ability and defense buffs last until midday; detections reveal the map or mark places. */
  static MAP_BUFF_DAYS = 0.5;
  static mapUse(content: Content, spellId: string): boolean {
    const e = SPELLBOOK[spellId]; const sp = content.spells[spellId]; if (!e || !sp) return false; if (e.k === 'heal') return true; if (e.k === 'util') return !e.combat && e.tag !== 'none';
    return e.k === 'buff' && /min|hour|day/i.test(sp.duration) && !/round/i.test(sp.duration) && e.stat !== 'temphp';
  }
  /** Use a healing wand, staff or scroll outside battle (the user needs the spell on their list or Use Magic Device). */
  useOnMap(user: Character, it: Item, use: Use, target: Character): string {
    const e = use.spell ? SPELLBOOK[use.spell] : undefined; if (!e || e.k !== 'heal') return 'That only works in battle.'; if (!this.party.inventory.includes(it) && user.equip.main !== it) return 'You do not have that.'; if (!target.alive) return 'Target is not alive.';
    const el = eligibility(this.content, user, it, use); if (!el.ok) return `${user.name} cannot use it: ${el.why}.`; if ((it.act?.charges ?? (it.kind === 'scroll' ? 1 : 0)) < use.cost) return 'It has no charges left.';
    if (el.via === 'umd' && d20(this.rng) + skillBonus(user, 'use_magic_device', this.content, this.day) < el.dc!) return `${user.name} fumbles with ${it.name}.`;
    const tg = e.mass ? this.party.members.filter((m) => m.alive) : [target]; let n = 0; for (const m of tg) { n = rollDice(parseDice(e.dice(use.cl))); m.hp = Math.min(derive(m, this.content).hpMax, Math.max(m.hp, 0) + n); } spend(this.content, this.party, it, use); return `${user.name} uses ${it.name}: ${tg.length > 1 ? 'everyone heals ' : target.name + ' heals '}${n}.`;
  }
  castOnMap(caster: Character, spellId: string, target?: Character): string {
    const sp = this.content.spells[spellId]; const e = SPELLBOOK[spellId]; if (!sp || !e) return 'Unknown spell.'; if (!Game.mapUse(this.content, spellId)) return 'That spell is only useful in battle.';
    if (!castable(caster, this.content).some((o) => o.sp.id === spellId && o.left > 0)) return 'No casts left for that spell.';
    const cl = Math.max(1, casterLevel(caster, this.content)); const t = target ?? caster; const alive = this.party.members.filter((m) => m.alive); const p = this.pos;
    if (e.k === 'heal') { if (!t.alive && !e.mass) return 'Target is not alive.'; spendCast(caster, this.content, spellId); const tg = e.mass ? alive : [t]; let n = 0; for (const m of tg) { n = rollDice(parseDice(e.dice(cl))); m.hp = Math.min(derive(m, this.content).hpMax, Math.max(m.hp, 0) + n); } return `${sp.name} heals ${n}${tg.length > 1 ? ' each' : ''}.`; }
    if (e.k === 'buff') {
      spendCast(caster, this.content, spellId); const tg = e.who === 'allies' ? alive : e.who === 'self' ? [caster] : [t]; const apply = (stat: string, amount: number, m: Character) => { const bs = stat === 'miss' ? 'skill:hide' : stat; const am = stat === 'miss' ? 10 : amount; m.buffs = (m.buffs ?? []).filter((b) => !(b.source === sp.name && b.stat === bs)); m.buffs.push({ stat: bs, amount: am, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }); };
      for (const m of tg) { apply(e.stat, e.amount(cl), m); for (const a of e.also ?? []) apply(a.stat, a.amount(cl), m); }
      return `${sp.name}: ${tg.length > 1 ? 'the party is' : tg[0].name + ' is'} affected until midday.`;
    }
    if (e.k !== 'util') return 'That spell is only useful in battle.';
    spendCast(caster, this.content, spellId); const mark = (types: string[], r: number, what: string) => { const ss = this.world.structuresNear(p.x, p.y, r).filter((x) => types.includes(x.type)); for (const x of ss) this.world.reveal(x.x, x.y, 2); return ss.length ? `${sp.name} reveals ${ss.length} ${what} within ${r} tiles: ${ss.slice(0, 4).map((x) => x.name).join(', ')}${ss.length > 4 ? '…' : ''}.` : `${sp.name}: no ${what} within ${r} tiles.`; };
    switch (e.tag) {
      case 'reveal': { const n = this.world.reveal(p.x, p.y, e.value ?? 6); return `${sp.name} reveals ${n} tiles.`; }
      case 'detect_magic': return mark(['oddity', 'ruin', 'dungeon', 'haven'], 16 * Math.max(1, e.value ?? 1), 'places of power');
      case 'detect_life': return mark(['lair', 'camp', 'village', 'town', 'city', 'port', 'ferry'], 14 * Math.max(1, e.value ?? 1), 'dwellings and lairs');
      case 'find_traps': for (const m of alive) { m.buffs = (m.buffs ?? []).filter((b) => b.source !== sp.name); m.buffs.push({ stat: 'skill:search', amount: 5, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }); } return `${sp.name}: the party spots mechanisms more easily until midday.`;
      case 'stealth': for (const m of alive) { m.buffs = (m.buffs ?? []).filter((b) => b.source !== sp.name); m.buffs.push({ stat: 'skill:hide', amount: e.value ?? 10, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }, { stat: 'skill:move_silently', amount: e.value ?? 10, until: this.day + Game.MAP_BUFF_DAYS, source: sp.name }); } return `${sp.name}: the party moves unseen until midday (+${e.value ?? 10} to Hide and Move Silently).`;
      case 'light': this.flags.light = true; this.lightUntil = this.day + Game.MAP_BUFF_DAYS; return `${sp.name}: the party sees well in the dark until midday (night encounters are spotted from as far as by day).`;
      case 'food': { const n = Math.min(20, Math.max(2, (e.value ?? 2) * cl)); this.party.rations += n; return `${sp.name} conjures ${n} rations.`; }
      case 'quest': { const q = this.questsByDistance()[0]; if (!q) return `${sp.name}: no quest to guide you.`; const tg = this.questTarget(q); this.world.reveal(tg.x, tg.y, 3); return `${sp.name} shows the way: ${this.questDistance(q).text}.`; }
      case 'raise': { const dead = target && !target.alive ? target : this.party.members.find((m) => !m.alive); if (!dead) return 'Nobody needs raising.'; dead.alive = true; dead.hp = Math.max(1, Math.floor(derive(dead, this.content).hpMax / 4)); return `${dead.name} returns to life.`; }
      case 'cleanse': return `${sp.name} cleanses the party.`;
      default: return `${sp.name} shimmers.`;
    }
  }

  // ---------- persistence ----------
  save(): SaveData {
    return { v: 3, seed: this.world.seed, seedText: this.seedText, pos: this.pos, day: this.day, party: this.party, quests: this.quests, siteState: this.world.siteState, fog: this.world.serializeFog(),
      orders: this.orders, hookCache: this.hookCache, recruited: [...this.recruited], log: this.log.slice(-60), steps: this.steps, counters: { idc: this.idc }, packs: this.content.packs.map((p) => p.id), flags: this.flags };
  }
  static load(content: Content, d: SaveData): Game {
    if (d.v !== 3) throw new Error('This save was made by an older version of the game (the world map changed) and cannot be loaded.');
    const g = new Game(content, d.seedText); g.pos = d.pos; g.day = d.day; g.party = d.party; g.quests = d.quests; g.world.siteState = d.siteState; g.world.loadFog(d.fog);
    g.orders = d.orders ?? []; g.hookCache = d.hookCache; g.recruited = new Set(d.recruited); g.log = d.log; g.steps = d.steps; g.idc = d.counters.idc; g.flags = d.flags ?? {}; return g;
  }
}
export { CHUNK, WATER, equipItem };
