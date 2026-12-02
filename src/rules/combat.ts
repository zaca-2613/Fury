import type { ArmorType, AttackTable, Content, DamageType, Monster, Spell } from '../content/types';
import type { Character, Item, Party } from './types';
import { Rng } from '../core/rng';
import { d, nd, openEnded } from './dice';
import { castableSpells, derive, skillBonus } from './character';
import { equipItem } from './items';

// ============ Attack resolution (attack/critical tables are AUTHORED; SRD does not publish numeric tables) ============
const TABLE_K: Record<AttackTable, number> = { edged: 0.135, blunt: 0.13, missile: 0.125, unarmed: 0.09, bolt: 0.15, area: 0.12 };
export const ARMOR_MULT: Record<ArmorType, number> = { NA: 1, LA: 0.82, MA: 0.64, HA: 0.48 };
const CRIT_SHIFT: Record<ArmorType, number> = { NA: 0, LA: 10, MA: 20, HA: 30 };
const SEVERITIES = ['sup', 'lig', 'mod', 'gri', 'let'] as const;
export type Severity = (typeof SEVERITIES)[number];
const SEV_MOD: Record<Severity, number> = { sup: 0, lig: 10, mod: 20, gri: 30, let: 50 };
const SEV_THRESH = [55, 80, 105, 130, 155]; // modified roll needed for each severity on NA; shifted up by armor

export interface AttackProfile { cmb: number; table: AttackTable; max: number; crit: DamageType; clumsy: number; /** damage multiplier (spells scale with weave) */ mult?: number }
/** Bolt and area spell damage grows with weave so high-weave spells keep pace with creature HP. */
export const spellDamageMult = (weave: number) => 1 + 0.16 * (weave - 1);
export interface DefenseProfile { def: number; armorType: ArmorType; heroic?: boolean; epic?: boolean; surprised?: boolean; guard?: number }
export interface CritResult { severity: Severity; extra: number; bleed: number; stun: number; kill: boolean; text: string }
export interface AttackResult { unmodified: number; total: number; hit: boolean; fumble: boolean; damage: number; crit?: CritResult; text: string }

export function critStrike(sev: Severity, type: DamageType, def: DefenseProfile, rng: Rng): CritResult | undefined {
  let i = SEVERITIES.indexOf(sev) - (def.epic ? 2 : def.heroic ? 1 : 0);
  if (i < 0) return undefined;
  sev = SEVERITIES[i];
  const roll = d(100, rng) + SEV_MOD[sev];
  const base = [2, 4, 8, 14, 24][i];
  const guard = def.guard ?? 0; // helm/gloves/legs/boots each absorb a little of a critical strike
  const extra = Math.max(1, base + Math.floor(roll / 30) * (i + 1) - guard);
  let bleed = roll > 60 ? 1 + Math.floor((roll - 60) / 30) : 0;
  let stun = roll > 100 || (type === 'impact' && roll > 80) || (type === 'cold' && roll > 70) ? 1 + (roll > 130 ? 1 : 0) : 0;
  if (type === 'fire') bleed += roll > 50 ? 1 : 0;
  if (type === 'grapple') { stun = 0; bleed = 0; }
  const kill = roll >= 170 + 5 * guard && i >= 2;
  const nm = { sup: 'Superficial', lig: 'Light', mod: 'Moderate', gri: 'Grievous', let: 'Lethal' }[sev];
  return { severity: sev, extra, bleed, stun, kill, text: `${nm} ${type} critical (+${extra}${bleed ? `, bleeding ${bleed}` : ''}${stun ? ', stunned' : ''}${kill ? ', FATAL' : ''})` };
}

export function resolveAttack(a: AttackProfile, df: DefenseProfile, rng: Rng, mods = 0): AttackResult {
  const oe = openEnded(rng);
  if (oe.unmodified <= a.clumsy) return { unmodified: oe.unmodified, total: 0, hit: false, fumble: true, damage: 0, text: 'fumbles!' };
  if (a.cmb < 0) return { unmodified: oe.unmodified, total: 0, hit: false, fumble: false, damage: 0, text: 'attack ineffective' };
  let total = oe.total + a.cmb + mods - df.def;
  total = Math.min(total, a.max);
  if (total <= 10) return { unmodified: oe.unmodified, total, hit: false, fumble: false, damage: 0, text: 'misses' };
  const over = total - 10; const damage = Math.max(0, Math.floor(over * TABLE_K[a.table] * (1 + over / 200) * ARMOR_MULT[df.armorType] * (a.mult ?? 1)));
  let crit: CritResult | undefined;
  const shift = CRIT_SHIFT[df.armorType];
  let sevIdx = -1; for (let i = 0; i < SEV_THRESH.length; i++) if (total >= SEV_THRESH[i] + shift) sevIdx = i;
  if (sevIdx >= 0) crit = critStrike(SEVERITIES[sevIdx], a.crit, df, rng);
  return { unmodified: oe.unmodified, total, hit: true, fumble: false, damage, crit, text: damage ? `hits for ${damage}` : 'hits but deals no damage' };
}

export function saveRoll(bonus: number, difficulty: number, rng: Rng): { ok: boolean; total: number } {
  const total = openEnded(rng).total + bonus; return { ok: total > difficulty, total };
}
export const saveDifficulty = (attackLevel: number) => (attackLevel <= 10 ? 50 + 5 * attackLevel : 100 + 2 * (attackLevel - 10));
export function castingTable(total: number): { result: 'fail' | 'partial' | 'success' | 'outstanding'; sr: number } {
  if (total <= 25) return { result: 'fail', sr: 0 };
  if (total <= 50) return { result: 'partial', sr: 0 };
  const rows: [number, number][] = [[80, 50], [95, 60], [105, 65], [110, 70], [120, 75], [130, 80], [135, 85], [140, 90], [145, 95], [150, 100], [155, 105], [160, 110], [165, 120], [170, 130], [175, 140]];
  const sr = rows.find(([hi]) => total <= hi)?.[1] ?? 150;
  return { result: total >= 151 ? 'outstanding' : 'success', sr };
}

// ============ Battle ============
export interface Unit {
  id: string; side: 'party' | 'foe'; name: string; char?: Character; mon?: Monster; level: number;
  x: number; y: number; hp: number; hpMax: number; mp: number; dead: boolean; dying: number; // dying>0 = rounds until death (party only)
  def: number; missileDef: number; armorType: ArmorType; cmb: number; tsr: number; wsr: number; movePenalty: number;
  atk: AttackProfile & { name: string; rangeTiles: number; weaponId?: string }; atk2?: AttackProfile & { name: string; weaponId?: string }; guard: number;
  spells: string[]; effects: { stat: string; amount: number; rounds: number; source: string }[]; conds: { id: string; rounds: number; value?: number }[];
  acted: boolean; moved: number; defending: boolean; concentration: number; init: number; tags: string[]; heroic: boolean; epic: boolean;
}
export type BattleEvent = { text: string; kind: 'info' | 'hit' | 'miss' | 'crit' | 'heal' | 'magic' | 'death' | 'sys'; unit?: string; target?: string };
export const TILE_M = 5; export const MOVE_TILES = 3;

export class Battle {
  units: Unit[] = []; w = 14; h = 9; blocked = new Set<string>(); round = 1; turn = 0; order: Unit[] = []; log: BattleEvent[] = []; over: 'party' | 'foe' | null = null; fled = false; fleeBonus = 0; initBonus = 0;
  constructor(public content: Content, public party: Party, foes: Monster[], public biome: string, public rng: Rng, public level = 1) {
    this.makeArena(); this.spawn(foes); this.rollInitiative(); this.say(`Round 1: ${foes.map((f) => f.name).join(', ')} appear!`, 'sys');
  }
  say(text: string, kind: BattleEvent['kind'] = 'info', unit?: string, target?: string) { this.log.push({ text, kind, unit, target }); }
  key = (x: number, y: number) => `${x},${y}`;
  private makeArena() {
    const dens = ({ forest: 0.12, mountain: 0.14, swamp: 0.1, desert: 0.03, plains: 0.03, tundra: 0.05, river: 0.08, lake: 0.06, ocean: 0.05 } as Record<string, number>)[this.biome] ?? 0.05;
    for (let x = 3; x < this.w - 3; x++) for (let y = 0; y < this.h; y++) if (this.rng.chance(dens)) this.blocked.add(this.key(x, y));
  }
  private spawn(foes: Monster[]) {
    const pm = this.party.members.filter((m) => m.alive);
    pm.forEach((c, i) => { const dv = derive(c, this.content); this.units.push(this.charUnit(c, dv, 1, 1 + i * 2 > 8 ? 8 : 1 + i * 2)); });
    const used = new Set<string>();
    foes.forEach((m, i) => {
      let x = this.w - 2 - (i % 2), y = Math.min(this.h - 1, 1 + Math.floor(i / 2) * 2 + (i % 2));
      while (used.has(this.key(x, y)) || this.blocked.has(this.key(x, y))) { x = Math.max(this.w - 5, x - 1); y = (y + 1) % this.h; }
      used.add(this.key(x, y)); this.units.push(this.monUnit(m, `f${i}`, x, y));
    });
    for (const u of this.units) this.blocked.delete(this.key(u.x, u.y));
  }
  private charUnit(c: Character, dv: ReturnType<typeof derive>, x: number, y: number): Unit {
    const w = this.content.weapons[dv.weapon]; const clumsy = dv.twoWeapon ? Math.min(10, w.clumsy * 2) : w.clumsy;
    const ow = dv.offWeapon ? this.content.weapons[dv.offWeapon] : undefined;
    return { id: c.id, side: 'party', name: c.name, char: c, level: c.level, x, y, hp: c.hp, hpMax: dv.hpMax, mp: c.mp, dead: !c.alive, dying: 0, def: dv.meleeDef, missileDef: dv.missileDef, armorType: dv.armorType, cmb: dv.cmb,
      tsr: dv.tsr, wsr: dv.wsr, movePenalty: dv.movePenalty, atk: { name: w.name, cmb: dv.cmb, table: w.table, max: w.max, crit: w.crit, clumsy, rangeTiles: w.range ? Math.floor(w.range / TILE_M) : 1, weaponId: w.id },
      atk2: ow && dv.offCmb !== undefined ? { name: ow.name, cmb: dv.offCmb, table: ow.table, max: ow.max, crit: ow.crit, clumsy: Math.min(10, ow.clumsy * 2), weaponId: ow.id } : undefined, guard: dv.guard,
      spells: castableSpells(c, this.content), effects: [], conds: [], acted: false, moved: 0, defending: false, concentration: 0, init: 0, tags: [], heroic: false, epic: false };
  }
  private monUnit(m: Monster, id: string, x: number, y: number): Unit {
    const a = m.attacks[0]; const ranged = m.tags.includes('fire') || m.tags.includes('frost') || a.table === 'missile';
    return { id, side: 'foe', name: m.name, mon: m, level: m.level, x, y, hp: m.hp, hpMax: m.hp, mp: 0, dead: false, dying: 0, def: m.def, missileDef: m.def, armorType: m.armorType, cmb: m.cmb, tsr: m.tsr, wsr: m.wsr, movePenalty: 0,
      atk: { name: a.name, cmb: m.cmb, table: a.table, max: a.max, crit: a.crit, clumsy: 2, rangeTiles: ranged ? 5 : 1 }, spells: [], guard: 0, effects: [], conds: [], acted: false, moved: 0, defending: false, concentration: 0, init: 0, tags: m.tags, heroic: m.heroic, epic: m.epic };
  }
  rollInitiative() {
    for (const u of this.units) u.init = d(100, this.rng) + (u.char ? Math.max(0, u.char.stats.swi) + this.initBonus : u.level * 4);
    this.order = this.units.filter((u) => !u.dead).sort((a, b) => b.init - a.init); this.turn = 0;
  }
  get current(): Unit | undefined { return this.order[this.turn]; }
  living = (side: 'party' | 'foe') => this.units.filter((u) => u.side === side && !u.dead && u.dying <= 0);
  at(x: number, y: number) { return this.units.find((u) => !u.dead && u.x === x && u.y === y); }
  dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  mod(u: Unit, stat: string) { return u.effects.filter((e) => e.stat === stat).reduce((s, e) => s + e.amount, 0); }
  has(u: Unit, c: string) { return u.conds.some((x) => x.id === c); }
  effDef(u: Unit, ranged = false) { return (ranged ? u.missileDef : u.def) + this.mod(u, 'def') + (u.defending ? 20 : 0) + (this.has(u, 'held') ? -25 : 0) - (this.has(u, 'frightened') ? 0 : 0); }
  effCmb(u: Unit) { return u.atk.cmb + this.mod(u, 'cmb') - (this.has(u, 'frightened') ? 25 : 0); }

  // ----- movement -----
  reachable(u: Unit, maxSteps = MOVE_TILES): Map<string, number> {
    const out = new Map<string, number>([[this.key(u.x, u.y), 0]]); const q: [number, number][] = [[u.x, u.y]];
    if (this.has(u, 'held')) return out;
    while (q.length) {
      const [x, y] = q.shift()!; const s = out.get(this.key(x, y))!; if (s >= maxSteps) continue;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const nx = x + dx, ny = y + dy; if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        const k = this.key(nx, ny); if (out.has(k) || this.blocked.has(k) || this.at(nx, ny)) continue;
        out.set(k, s + 1); q.push([nx, ny]);
      }
    }
    return out;
  }
  moveTo(u: Unit, x: number, y: number): boolean {
    const r = this.reachable(u, MOVE_TILES - u.moved); const s = r.get(this.key(x, y)); if (s === undefined || s === 0) return false;
    u.x = x; u.y = y; u.moved += s; return true;
  }
  stepToward(u: Unit, t: Unit) {
    const r = this.reachable(u, MOVE_TILES - u.moved); let best = this.key(u.x, u.y), bd = this.dist(u, t);
    for (const k of r.keys()) { const [x, y] = k.split(',').map(Number); const dd = this.dist({ x, y }, t); if (dd < bd || (dd === bd && r.get(k)! < (r.get(best) ?? 99))) { bd = dd; best = k; } }
    const [bx, by] = best.split(',').map(Number); if (bx !== u.x || by !== u.y) this.moveTo(u, bx, by);
  }

  // ----- weapon switching -----
  /** Engaged = an enemy is adjacent. */
  isEngaged(u: Unit) { return this.living(u.side === 'party' ? 'foe' : 'party').some((f) => this.dist(u, f) <= 1); }
  /** Recompute a hero's combat numbers after their equipment changed mid-fight. */
  refreshUnit(u: Unit) {
    if (!u.char) return; const nu = this.charUnit(u.char, derive(u.char, this.content), u.x, u.y);
    Object.assign(u, { def: nu.def, missileDef: nu.missileDef, armorType: nu.armorType, cmb: nu.cmb, tsr: nu.tsr, wsr: nu.wsr, movePenalty: nu.movePenalty, atk: nu.atk, atk2: nu.atk2, guard: nu.guard });
  }
  /** Draw a weapon from the pack into the main hand. Costs the action if an enemy is adjacent, otherwise one tile of movement. */
  switchWeapon(u: Unit, item: Item): string | null {
    if (!u.char || u.dead || u.dying > 0) return 'Cannot switch weapons now.';
    if (item.kind !== 'weapon' || !this.party.inventory.includes(item)) return 'That weapon is not in the pack.';
    const engaged = this.isEngaged(u);
    if (engaged ? u.acted : u.moved >= MOVE_TILES) return engaged ? 'You have no action left.' : 'You have no movement left.';
    const err = equipItem(this.content, u.char, this.party, item, 'main'); if (err) return err;
    const w = this.content.weapons[item.baseId]; // a free hand picks the shield back up when switching to a one-handed weapon
    if (w.hands === 1 && !u.char.equip.off) { const sh = this.party.inventory.find((i) => i.kind === 'shield'); if (sh) equipItem(this.content, u.char, this.party, sh, 'off'); }
    this.refreshUnit(u); if (engaged) u.acted = true; else u.moved += 1;
    this.say(`${u.name} switches to ${item.name}${engaged ? ' (uses the action)' : ' (costs a step)'}.`, 'info', u.id); return null;
  }

  // ----- actions -----
  canAttack(u: Unit, t: Unit) { return !t.dead && t.side !== u.side && this.dist(u, t) <= u.atk.rangeTiles; }
  attack(u: Unit, t: Unit): boolean {
    if (u.acted || !this.canAttack(u, t)) return false;
    u.acted = true; u.defending = false;
    const ranged = u.atk.rangeTiles > 1;
    const rangeMod = ranged ? (this.dist(u, t) <= Math.floor(u.atk.rangeTiles / 2) ? 0 : -25) : 0;
    const adjacentPenalty = ranged && this.dist(u, t) === 1 && u.atk.table === 'missile' ? -20 : 0;
    const flank = !ranged && this.units.filter((o) => o.side === u.side && !o.dead && o !== u && this.dist(o, t) === 1).length ? 10 : 0;
    const surprised = this.has(t, 'stunned') || this.has(t, 'held') ? 15 : 0;
    const inc = t.tags.includes('incorporeal') && u.atk.table !== 'bolt' ? -30 : 0;
    const prof = { ...u.atk, cmb: this.effCmb(u) };
    const r = resolveAttack(prof, { def: this.effDef(t, ranged), armorType: t.armorType, heroic: t.heroic, epic: t.epic, guard: t.guard }, this.rng, rangeMod + adjacentPenalty + flank + surprised + inc);
    this.report(u, t, r, u.atk.name);
    if (u.atk2 && !u.dead && !ranged) { // SRD two-weapon fighting: the second weapon strikes as a free action (both attacks already carry the -20)
      const tgt = !t.dead ? t : this.living(t.side).find((o) => this.dist(u, o) <= 1);
      if (tgt) { const r2 = resolveAttack({ ...u.atk2, cmb: u.atk2.cmb + this.mod(u, 'cmb') - (this.has(u, 'frightened') ? 25 : 0) }, { def: this.effDef(tgt, false), armorType: tgt.armorType, heroic: tgt.heroic, epic: tgt.epic, guard: tgt.guard }, this.rng, flank + surprised + inc); this.report(u, tgt, r2, `${u.atk2.name} (off-hand)`); }
    }
    return true;
  }
  private report(u: Unit, t: Unit, r: AttackResult, how: string) {
    if (r.fumble) { this.say(`${u.name} fumbles ${how}!`, 'miss', u.id, t.id); if (d(100, this.rng) > 75) { this.damage(u, 3, 'self-inflicted'); } else this.addCond(u, 'stunned', 1); return; }
    if (!r.hit) { this.say(`${u.name}'s ${how} misses ${t.name}.`, 'miss', u.id, t.id); return; }
    this.say(`${u.name} ${how} → ${t.name}: ${r.damage} damage.`, 'hit', u.id, t.id);
    this.damage(t, r.damage, u.name);
    if (r.crit && !t.dead) {
      this.say(`  ${r.crit.text}`, 'crit', u.id, t.id);
      this.damage(t, r.crit.extra, u.name); if (r.crit.bleed) this.addCond(t, 'bleeding', 99, r.crit.bleed); if (r.crit.stun) this.addCond(t, 'stunned', r.crit.stun);
      if (r.crit.kill && !t.dead) { this.say(`  ${t.name} is slain outright!`, 'death'); this.kill(t); }
    }
    if (!t.dead && u.tags.includes('poison') && r.damage > 0) { const sv = saveRoll(t.tsr, saveDifficulty(u.level), this.rng); if (!sv.ok) { this.addCond(t, 'poisoned', 3, 2 + Math.floor(u.level / 2)); this.say(`  ${t.name} is poisoned!`, 'info'); } }
  }
  addCond(u: Unit, id: string, rounds: number, value?: number) { const e = u.conds.find((c) => c.id === id); if (e) { e.rounds = Math.max(e.rounds, rounds); e.value = Math.max(e.value ?? 0, value ?? 0); } else u.conds.push({ id, rounds, value }); }
  damage(u: Unit, n: number, src: string) {
    if (u.dead || n <= 0) return; u.hp -= n;
    if (u.hp <= 0) {
      if (u.side === 'foe') this.kill(u);
      else if (u.dying <= 0) { u.dying = Math.max(2, 2 + Math.floor(Math.max(0, u.char!.stats.for) / 10)); u.hp = 0; this.say(`${u.name} falls, dying! (${src})`, 'death'); }
      else if (u.hp <= -(u.hpMax / 2)) this.kill(u);
    }
    if (u.char) { u.char.hp = Math.max(0, u.hp); }
  }
  kill(u: Unit) { u.dead = true; u.hp = 0; u.dying = 0; if (u.char) { u.char.alive = false; u.char.hp = 0; } this.say(`${u.name} is dead.`, 'death'); this.checkOver(); }
  defend(u: Unit) { if (u.acted) return false; u.acted = true; u.defending = true; this.say(`${u.name} takes a defensive stance.`, 'info', u.id); return true; }
  concentrate(u: Unit) { if (u.acted) return false; u.acted = true; u.concentration = Math.min(40, u.concentration + 10); this.say(`${u.name} concentrates (+${u.concentration}).`, 'magic', u.id); return true; }
  useItem(u: Unit, item: Item, t: Unit): boolean {
    if (u.acted || item.kind !== 'consumable') return false;
    const def = this.content.items.consumables.find((c) => c.id === item.baseId); if (!def) return false;
    if (this.dist(u, t) > 1 && u !== t) return false;
    u.acted = true;
    if (def.heal) this.heal(t, def.heal, item.name);
    if (def.cure) { t.conds = t.conds.filter((c) => c.id !== def.cure); this.say(`${t.name} is cured of ${def.cure}.`, 'heal'); }
    if (def.mp) { t.mp = Math.min((t.char ? derive(t.char, this.content).mpMax : t.mp), t.mp + def.mp); if (t.char) t.char.mp = t.mp; this.say(`${t.name} recovers ${def.mp} MP.`, 'heal'); }
    item.qty = (item.qty ?? 1) - 1; if (item.qty <= 0) this.party.inventory = this.party.inventory.filter((i) => i.uid !== item.uid);
    return true;
  }
  heal(t: Unit, n: number, src: string) {
    if (t.dead) return; const was = t.hp; t.hp = Math.min(t.hpMax, t.hp + n);
    if (t.dying > 0 && t.hp > 0) { t.dying = 0; this.say(`${t.name} is back on their feet!`, 'heal'); }
    if (t.char) t.char.hp = t.hp; this.say(`${t.name} heals ${t.hp - was} (${src}).`, 'heal', undefined, t.id);
  }
  flee(u: Unit): boolean {
    if (u.side !== 'party') return false; const base = 40 + u.level * 3 - this.living('foe').length * 8 + this.fleeBonus;
    const ok = d(100, this.rng) <= base; this.say(ok ? 'The party escapes!' : `${u.name} fails to escape.`, 'sys'); u.acted = true;
    if (ok) { this.fled = true; this.over = 'foe'; } return ok;
  }

  // ----- spells -----
  spellTargets(u: Unit, sp: Spell): Unit[] {
    const f = this.living('party'), e = this.living('foe'); const mine = u.side === 'party' ? f : e, theirs = u.side === 'party' ? e : f;
    switch (sp.target) { case 'self': return [u]; case 'ally': return mine.concat(this.units.filter((x) => x.side === u.side && x.dying > 0)); case 'allies': return mine; case 'enemy': case 'enemies': return theirs; }
  }
  castBonus(u: Unit, sp: Spell) { return u.char ? skillBonus(u.char, sp.lore, this.content) : u.cmb; }
  cast(u: Unit, sp: Spell, t: Unit): boolean {
    if (u.acted || u.mp < sp.mp || !u.spells.includes(sp.id)) return false;
    if (this.has(u, 'stunned')) return false;
    const range = sp.target === 'self' || sp.target === 'allies' ? 99 : 8; if (this.dist(u, t) > range) return false;
    u.acted = true; u.defending = false;
    const bonus = this.castBonus(u, sp) - u.movePenalty + u.concentration + (this.dist(u, t) <= 3 ? 10 : this.dist(u, t) <= 6 ? 0 : -10);
    const e = sp.effect;
    if (e.kind === 'bolt' || e.kind === 'area') { // attack-roll spells
      u.mp -= sp.mp; u.concentration = 0; if (u.char) u.char.mp = u.mp;
      const targets = e.kind === 'area' ? this.living(t.side).filter((x) => this.dist(x, t) <= 1) : [t];
      this.say(`${u.name} casts ${sp.name}!`, 'magic', u.id, t.id);
      for (const x of targets) { const r = resolveAttack({ cmb: bonus, table: e.kind, max: e.max, crit: e.dmgType, clumsy: 0, mult: spellDamageMult(sp.weave) * (e.mult ?? 1) }, { def: this.effDef(x, true), armorType: x.armorType, heroic: x.heroic, epic: x.epic, guard: x.guard }, this.rng); this.report(u, x, r, sp.name); }
      return true;
    }
    const roll = openEnded(this.rng).total + bonus; const res = castingTable(roll);
    u.mp -= sp.mp; u.concentration = 0; if (u.char) u.char.mp = u.mp;
    if (res.result === 'fail') { this.say(`${u.name}'s ${sp.name} fizzles (${roll}).`, 'miss', u.id); return true; }
    const targets = sp.target === 'enemies' ? this.living(t.side).filter((x) => this.dist(x, t) <= 2) : sp.target === 'allies' ? this.living(u.side) : [t];
    this.say(`${u.name} casts ${sp.name}${res.result === 'partial' ? ' (partial)' : ''}.`, 'magic', u.id, t.id);
    for (const x of targets) this.applyEffect(u, sp, x, res.result === 'partial', res.sr);
    return true;
  }
  private applyEffect(u: Unit, sp: Spell, t: Unit, partial: boolean, sr: number) {
    const e = sp.effect;
    if (sp.save && t.side !== u.side) { if (partial) { this.say(`  ${t.name} shrugs it off.`, 'info'); return; } const s = saveRoll(t.wsr, sr, this.rng); if (s.ok) { this.say(`  ${t.name} resists!`, 'info'); return; } }
    switch (e.kind) {
      case 'heal': { let n = nd(e.dice[0], e.dice[1], this.rng) + u.level; if (partial) n = Math.floor(n / 2); this.heal(t, n, sp.name); break; }
      case 'cure': for (const c of e.cure) t.conds = t.conds.filter((x) => x.id !== c && !(c === 'poison' && x.id === 'poisoned')); this.say(`  ${t.name} is cleansed.`, 'heal'); break;
      case 'revive': if (t.dying > 0 || (t.char && !t.char.alive)) { t.dead = false; t.dying = 0; t.hp = Math.ceil(t.hpMax * e.hpPct / 100); if (t.char) { t.char.alive = true; t.char.hp = t.hp; } this.say(`  ${t.name} returns to life!`, 'heal'); } break;
      case 'buff': case 'debuff': {
        const amount = partial ? Math.floor(e.amount / 2) : e.amount;
        if (e.stat === 'hp') { t.hpMax += amount; t.hp += amount; if (t.char) t.char.hp = t.hp; } 
        t.effects = t.effects.filter((x) => x.source !== sp.name); t.effects.push({ stat: e.stat, amount, rounds: e.rounds, source: sp.name }); this.say(`  ${t.name}: ${sp.name} (${amount >= 0 ? '+' : ''}${amount} ${e.stat}).`, 'magic'); break;
      }
      case 'condition': this.addCond(t, e.cond, partial ? 1 : e.rounds); this.say(`  ${t.name} is ${e.cond}.`, 'magic'); break;
      default: break;
    }
  }

  // ----- turn flow -----
  startTurn(u: Unit) {
    u.acted = false; u.moved = 0; u.defending = false;
    // Assessment: upkeep
    for (const c of [...u.conds]) {
      if (c.id === 'bleeding') this.damage(u, c.value ?? 1, 'bleeding');
      if (c.id === 'poisoned') this.damage(u, c.value ?? 2, 'poison');
    }
    if (u.tags.includes('regenerates') && !u.dead) u.hp = Math.min(u.hpMax, u.hp + 6);
    if (u.dying > 0 && !u.dead) { u.dying--; if (u.dying <= 0) { this.say(`${u.name} succumbs to their wounds.`, 'death'); this.kill(u); } }
  }
  endTurn() {
    const u = this.current; if (u) {
      for (const e of u.effects) e.rounds--; u.effects = u.effects.filter((e) => e.rounds > 0);
      for (const c of u.conds) if (c.rounds < 90) c.rounds--; u.conds = u.conds.filter((c) => c.rounds > 0);
    }
    this.checkOver(); if (this.over) return;
    do { this.turn++; if (this.turn >= this.order.length) { this.turn = 0; this.round++; this.order = this.order.filter((x) => !x.dead); this.say(`— Round ${this.round} —`, 'sys'); } } while (this.current && this.current.dead);
  }
  checkOver() {
    if (this.over) return;
    if (this.living('foe').length === 0) { this.over = 'party'; }
    else if (this.living('party').length === 0) { this.over = 'foe'; }
  }
  /** Run a unit's turn through the built-in AI. Used for foes and for auto-battle. */
  aiTurn(u: Unit) {
    this.startTurn(u); if (u.dead || this.over) return;
    if (u.dying > 0) return;
    if (this.has(u, 'stunned')) { this.say(`${u.name} is stunned.`, 'info'); return; }
    const foes = this.living(u.side === 'party' ? 'foe' : 'party'); if (!foes.length) return;
    const allies = this.living(u.side);
    // casters
    if (u.spells.length && u.mp > 0) {
      const sps = u.spells.map((id) => this.content.spells[id]).filter((s) => s.mp <= u.mp);
      const hurt = allies.concat(this.units.filter((x) => x.side === u.side && x.dying > 0)).filter((a) => a.hp < a.hpMax * 0.5).sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0];
      const heal = sps.filter((s) => s.effect.kind === 'heal').sort((a, b) => b.weave - a.weave)[0];
      if (hurt && heal && this.cast(u, heal, heal.target === 'allies' ? u : hurt)) return;
      if (this.round <= 2 || !u.effects.length) {
        const buff = sps.filter((s) => s.effect.kind === 'buff' && ['cmb', 'def'].includes((s.effect as any).stat) && !u.effects.some((e) => e.source === s.name) && s.weave <= 5).sort((a, b) => b.weave - a.weave)[0];
        if (buff && allies.length > 0 && d(100, this.rng) <= 45) { const tgt = buff.target === 'ally' ? allies.sort((a, b) => b.cmb - a.cmb)[0] : u; if (this.cast(u, buff, tgt)) return; }
      }
      const atkSp = sps.filter((s) => s.effect.kind === 'bolt' || s.effect.kind === 'area').sort((a, b) => b.weave - a.weave)[0];
      if (atkSp) { const tg = foes.sort((a, b) => this.dist(u, a) - this.dist(u, b))[0]; if (this.dist(u, tg) <= 8 && this.cast(u, atkSp, tg)) return; }
    }
    // pick target: nearest, prefer weakest
    foes.sort((a, b) => this.dist(u, a) - this.dist(u, b) || a.hp - b.hp);
    let t = foes[0]; const weak = foes.filter((f) => this.dist(u, f) <= this.dist(u, t) + 1).sort((a, b) => a.hp - b.hp)[0]; if (weak) t = weak;
    if (u.atk.rangeTiles > 1 && this.dist(u, t) < 3 && u.moved === 0) { /* kite: step away if possible */
      const r = this.reachable(u, 2); let best = '', bd = this.dist(u, t); for (const k of r.keys()) { const [x, y] = k.split(',').map(Number); const dd = this.dist({ x, y }, t); if (dd > bd) { bd = dd; best = k; } }
      if (best) { const [x, y] = best.split(',').map(Number); this.moveTo(u, x, y); }
    }
    if (!this.canAttack(u, t)) this.stepToward(u, t);
    if (this.canAttack(u, t)) { this.attack(u, t); return; }
    const t2 = foes.find((f) => this.canAttack(u, f)); if (t2) this.attack(u, t2);
  }
  /** After a player-controlled unit finishes (or in auto mode), advance to the next unit, running AI for foes until a player unit is up. */
  advance(auto = false) {
    let guard = 200;
    while (!this.over && guard-- > 0) {
      const u = this.current; if (!u) break;
      if (u.side === 'foe' || auto) { this.aiTurn(u); this.endTurn(); continue; }
      this.startTurn(u); if (this.over) break;
      if (u.dead || u.dying > 0) { this.endTurn(); continue; }
      if (this.has(u, 'stunned')) { this.say(`${u.name} is stunned and loses the turn.`, 'info'); this.endTurn(); continue; }
      return; // waiting on the player
    }
  }
  /** Reward summary after victory. */
  rewards() {
    const foes = this.units.filter((u) => u.side === 'foe' && u.mon);
    const xp = foes.reduce((s, f) => s + f.level * 18 + 5, 0);
    const tv = Math.max(0, ...foes.map((f) => f.mon!.treasure));
    return { xp, tv, foes: foes.map((f) => f.mon!) };
  }
  /** Sync battle state back to party after the fight. */
  finish() {
    for (const u of this.units) if (u.char) {
      if (u.dead) { u.char.alive = false; u.char.hp = 0; }
      else { u.char.hp = u.dying > 0 ? 1 : Math.max(1, Math.min(u.hp, u.hpMax)); u.char.mp = u.mp; if (u.effects.some((e) => e.stat === 'hp')) u.char.hp = Math.min(u.char.hp, derive(u.char, this.content).hpMax); }
    }
  }
}
