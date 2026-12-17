import type { AbilityId, BiomeId, Content, Monster, SaveId, SpellDef } from '../content/types';
import type { Character, Item, Party } from './types';
import { Rng } from '../core/rng';
import { d20, mod, parseDice, rollDice, critMultiplied } from './dice';
import { createCharacter, setLevel, autoPrepare, spellCritDc, spellCritMin, srBonus, castable, classOf, derive, favoredBonus, layOnHandsPool, musicUses, rageUses, restSpells, skillBonus, smiteUses, spendCast, turnUses, casterLevel, mainWeaponId } from './character';
import { hasFeat } from './feats';
import { SPELLBOOK, type CondId, type Eff, type Range } from './spellbook';
import { makeCharUnit, makeMonsterUnit, charAttacks, type Atk, type Unit } from './units';
import { THROWN, usableConsumable, itemQty } from './items';
import { available, eligibility, itemSpellOk, spellOf, spend, usesOf, type Use } from './activated';
import { xpTotal } from './challenge';
import { drBypassed } from './dr';
import { alignmentsOf, baneMatches, fxOf, hasFx } from './specials';
import { hasFeatFor } from './feats';

export const GW = 14, GH = 10;
export interface LogEntry { text: string; kind: string; unit?: string; target?: string }
const key = (x: number, y: number) => `${x},${y}`;
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const COND_IMMUNITY: Partial<Record<CondId, string>> = { sleep: 'sleep', held: 'paralysis', stunned: 'stunning', charmed: 'mind-affecting', confused: 'mind-affecting', frightened: 'mind-affecting', shaken: 'mind-affecting', dazed: 'mind-affecting', nauseated: 'poison' };
const RANGE_SQ = (r: Range, cl: number) => (r === 'self' ? 0 : r === 'touch' ? 1 : r === 'close' ? 5 + Math.floor(cl / 2) : r === 'medium' ? 20 + 2 * cl : 80 + 8 * cl);
const CONE_LEN: Record<string, number> = { cone_of_cold: 8, shout: 6, fear: 6, prismatic_spray: 6, color_spray: 3, burning_hands: 3 };
export const ELEMENTS = ['acid', 'cold', 'electricity', 'fire', 'sonic'];

/** A creature with class levels in its name, such as "Mummy Lord (Cleric 10)", casts spells like that class: a stand-in character holds its slots for the fight. */
function casterOf(m: Monster, content: Content): Character | undefined {
  const k = /\((Cleric|Wizard|Sorcerer|Druid|Bard|Paladin|Ranger) (\d+)\)/.exec(m.name); if (!k) return undefined; const classId = k[1].toLowerCase(); const lvl = +k[2]; if (!content.classes[classId]?.casting) return undefined;
  const ab = (id: AbilityId) => m.abilities[id] ?? 10; const abilities = { str: ab('str'), dex: ab('dex'), con: ab('con'), int: Math.max(10, ab('int')), wis: Math.max(10, ab('wis')), cha: Math.max(10, ab('cha')) };
  const c = createCharacter({ name: m.name, raceId: 'human', classId, abilities, portrait: { accent: '#888' } }, content, `m_${m.id}`); setLevel(c, lvl, content); c.abilities = abilities; autoPrepare(c, content); c.used = {}; return c;
}
export interface CastOpts { /** cast from an item: its caster level, spell level and save DC (no slot is spent) */ item?: { cl: number; level: number; dc: number }; /** a metamagic rod applied to this spell */ meta?: { rod: Item; use: Use } }
export class Battle {
  units: Unit[] = []; w = GW; h = GH; blocked = new Set<string>(); round = 1; order: Unit[] = []; turn = 0; log: LogEntry[] = []; over: null | 'party' | 'foe' = null; fled = false; fleeBonus = 0; initBonus = 0; foes: Monster[];
  spotted = false; plan?: unknown; private frightDone = false;
  constructor(public content: Content, public party: Party, foes: Monster[], public biome: BiomeId, public rng: Rng, public partyLevel: number, public day = 0) {
    this.foes = foes; const members = party.members.filter((m) => m.alive);
    const mid = Math.floor(GH / 2); members.forEach((m, i) => { const y = mid + Math.round((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.5); this.units.push(makeCharUnit(m, content, day, i, 1 + (i % 2), Math.max(1, Math.min(GH - 2, y)))); });
    foes.forEach((f, i) => { const col = GW - 2 - (i % 3 === 2 ? 1 : 0); const y = mid + Math.round((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.2) + (i % 3 === 2 ? 1 : 0); this.units.push(makeMonsterUnit(f, i, col, Math.max(0, Math.min(GH - 1, y)))); });
    for (const u of this.units) if (u.mon) { const cl = casterOf(u.mon, content); if (cl) u.caster = cl; }
    // scatter a few obstacles in the middle of the field
    const n = 5 + rng.int(0, 4); for (let i = 0; i < n; i++) { const x = rng.int(4, GW - 5), y = rng.int(0, GH - 1); if (!this.at(x, y)) this.blocked.add(key(x, y)); }
    for (const u of this.units) this.fixPlacement(u);
    this.rollInitiative();
  }
  private fixPlacement(u: Unit) { let tries = 0; while ((this.units.some((o) => o !== u && o.x === u.x && o.y === u.y) || this.blocked.has(key(u.x, u.y))) && tries++ < 60) { u.y = (u.y + 1) % GH; if (tries % GH === 0) u.x += u.side === 'party' ? 1 : -1; } }
  say(text: string, kind = 'info', unit?: string, target?: string) { this.log.push({ text, kind, unit, target }); }
  rollInitiative() {
    for (const u of this.units) u.initRoll = d20(this.rng) + u.init + (u.side === 'party' ? this.initBonus : 0);
    this.order = [...this.units].sort((a, b) => b.initRoll - a.initRoll || b.init - a.init || this.rng.next() - 0.5); this.turn = 0;
    if (this.initBonus > 0) for (const u of this.units) if (u.side === 'foe') u.flatFooted = true;
    this.say(`Initiative: ${this.order.map((u) => `${u.name} ${u.initRoll}`).join(', ')}.`, 'info'); this.skipToLive(); this.frightfulPresence();
  }
  /** Dragons (and other creatures with a frightful presence) shake weaker heroes as the fight begins: Will save or shaken (panicked if 4 HD or fewer). */
  private frightfulPresence() {
    if (this.frightDone) return; this.frightDone = true;
    for (const f of this.units) { const dc = f.mon?.frightDc; if (!dc || f.side !== 'foe') continue; for (const t of this.units) { if (t.side !== 'party' || t.dead || t.hd >= f.hd || t.immune.includes('mind-affecting')) continue; if (this.save(t, 'will', dc)) continue; const rounds = Math.min(14, this.rng.int(4, 24)); this.addCond(t, t.hd <= 4 ? 'frightened' : 'shaken', rounds); this.say(`${f.name}'s frightful presence (DC ${dc}) ${t.hd <= 4 ? 'panics' : 'shakes'} ${t.name} for ${rounds} rounds.`, 'hit', f.id, t.id); } }
  }
  get current(): Unit | undefined { return this.order[this.turn]; }
  private skipToLive() { let g = 0; while (this.current && (this.current.dead || (this.current.fled)) && g++ < 200) this.advance(); }
  private advance() { this.turn++; if (this.turn >= this.order.length) { this.turn = 0; this.round++; this.upkeep(); } }
  // ---------- queries ----------
  at(x: number, y: number): Unit | undefined { return this.units.find((u) => u.x === x && u.y === y && !u.dead && !u.down && !u.fled); }
  dist(a: { x: number; y: number }, b: { x: number; y: number }) { return cheb(a, b); }
  hostile(a: Unit, b: Unit) { return a.side !== b.side; }
  enemiesOf(u: Unit) { return this.units.filter((o) => o.side !== u.side && !o.dead && !o.down && !o.fled); }
  alliesOf(u: Unit) { return this.units.filter((o) => o.side === u.side && !o.dead && !o.fled); }
  has(u: Unit, id: string) { return u.conds.some((c) => c.id === id); }
  eff(u: Unit, stat: string) { let s = 0; for (const e of u.effects) if (e.stat === stat) s += e.amount; return s; }
  effMax(u: Unit, stat: string) { let s = 0; for (const e of u.effects) if (e.stat === stat) s = Math.max(s, e.amount); return s; }
  helpless(u: Unit) { return this.has(u, 'held') || this.has(u, 'sleep') || u.down; }
  incapacitated(u: Unit) { return ['held', 'sleep', 'dazed', 'stunned', 'charmed'].some((c) => this.has(u, c)) || u.down; }
  threatens(a: Unit, b: Unit) { return !a.dead && !a.down && !a.fled && a.side !== b.side && !this.incapacitated(a) && cheb(a, b) <= a.reach && a.atks.some((x) => !x.ranged); }
  isEngaged(u: Unit) { return this.enemiesOf(u).some((e) => this.threatens(e, u) || cheb(e, u) <= 1); }
  acOf(u: Unit, vs?: { melee: boolean; touch?: boolean; flat?: boolean; attacker?: Unit }) {
    let ac = vs?.touch ? u.touch : vs?.flat ? u.flat : u.ac; const flat = vs?.flat || this.has(u, 'blind') || this.has(u, 'stunned') || this.has(u, 'held') || this.has(u, 'sleep') || u.flatFooted;
    if (flat && !vs?.flat) ac = vs?.touch ? Math.min(u.touch, u.flat) : u.flat; if (this.helpless(u) && !u.mon?.tags.includes('x')) ac -= 4 - (vs?.melee ? 0 : 4);
    ac += this.eff(u, 'ac') + (vs?.touch ? this.eff(u, 'deflect') : this.eff(u, 'deflect') + this.eff(u, 'natural')); if (u.defending) ac += 4; if (u.chargedAc) ac -= u.chargedAc; if (u.raging) ac -= 2;
    if (this.has(u, 'prone')) ac += vs?.melee ? -4 : 4; if (this.has(u, 'entangled')) ac -= 2; if (this.has(u, 'slowed')) ac -= 1; if (this.has(u, 'frightened') || this.has(u, 'shaken')) ac += 0; if (this.has(u, 'hasted')) ac += 1;
    return ac;
  }
  saveBonus(u: Unit, k: SaveId) { return u[k] + this.eff(u, k) + this.eff(u, 'saves') + (u.raging && k === 'will' ? 2 : 0) + (this.has(u, 'frightened') || this.has(u, 'shaken') ? -2 : 0) + (u.inspire && k === 'will' ? 0 : 0); }
  save(u: Unit, k: SaveId, dc: number) { const r = d20(this.rng); return r === 20 || (r !== 1 && r + this.saveBonus(u, k) >= dc); }
  reachable(u: Unit, budget: number): Map<string, number> {
    const best = new Map<string, number>([[key(u.x, u.y), 0]]); const q: { x: number; y: number; c: number }[] = [{ x: u.x, y: u.y, c: 0 }]; const slow = this.has(u, 'entangled') ? 2 : 1;
    while (q.length) { q.sort((a, b) => a.c - b.c); const cur = q.shift()!; if (cur.c > (best.get(key(cur.x, cur.y)) ?? 1e9)) continue;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy) continue; const nx = cur.x + dx, ny = cur.y + dy; if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h || this.blocked.has(key(nx, ny))) continue;
        const o = this.at(nx, ny); if (o && o.side !== u.side) continue; const c = cur.c + (dx && dy ? 1.5 : 1) * slow; if (c > budget + 1e-9) continue; if (c < (best.get(key(nx, ny)) ?? 1e9)) { best.set(key(nx, ny), c); q.push({ x: nx, y: ny, c }); } } }
    for (const [k] of [...best]) { const [x, y] = k.split(',').map(Number); const o = this.at(x, y); if (o && o !== u) best.delete(k); }
    return best;
  }
  moveLeft(u: Unit) { if (u.full || u.grabbed || this.has(u, 'held')) return 0; const slowed = this.has(u, 'slowed'); let left = Math.max(0, u.speed - u.moved); if (slowed) return u.std ? 0 : left; if (!u.std) left += u.speed; return left; }
  /** Squares of movement available this turn if the unit gives up its standard action for a second move. */
  canAct(u: Unit) { return !u.dead && !u.down && !u.fled && !this.over; }
  // ---------- turn flow ----------
  startTurn(u: Unit) {
    if (u.dead || u.fled) return; u.std = false; u.moved = 0; u.full = false; u.stepped = false; u.aoo = 1 + (u.char && hasFeat(u.char, 'combat_reflexes') ? Math.max(0, u.mods.dex) : 0); u.chargedAc = 0; u.defending = false; u.acted = false; u.smiting = false;
    if (u.char && u.hp < 0) { // dying
      if (u.hp <= -10) { this.kill(u); return; } if (!u.stable) { if (this.rng.chance(0.1)) { u.stable = true; this.say(`${u.name} stabilizes.`, 'info'); } else { u.hp -= 1; this.say(`${u.name} bleeds (${u.hp} hp).`, 'info'); if (u.hp <= -10) this.kill(u); } } u.std = true; u.full = true; u.moved = u.speed; return; }
    if (u.down) { u.std = true; u.full = true; return; }
    if (u.char) { u.effects = u.effects.filter((e) => e.source !== 'Defending'); u.defXfer = 0; const mw = u.char.equip.main; if (mw?.enchant && fxOf(this.content, mw).some((f) => f.t === 'defending') && (this.enemiesOf(u).filter((e) => cheb(e, u) <= Math.max(1, e.reach)).length >= 2 || u.hp < u.hpMax * 0.6)) { u.defXfer = mw.enchant; this.setEffect(u, 'ac', mw.enchant, 2, 'Defending'); this.say(`${u.name} shifts the weapon's power into defense (+${mw.enchant} AC).`, 'info', u.id); } }
    if (u.side === 'foe') for (const h of this.units) if (h.hidden && !h.down && !h.dead && cheb(h, u) <= 4 && !this.incapacitated(u)) { const m0 = u.mon!; const aware = Math.max(m0.skills.spot ?? -99, m0.skills.listen ?? -99, Math.floor(m0.hd / 2) + u.mods.wis); const hideMod = h.res.hideMod ?? 0; if (d20(this.rng) + aware - cheb(h, u) >= d20(this.rng) + hideMod) { h.hidden = false; this.say(`${u.name} spots ${h.name}!`, 'info', u.id, h.id); } }
    const m = u.mon; if (m && u.hp > 0 && !u.noRegen) { const h = Math.max(m.regen, m.fastHeal); if (h && u.hp < u.hpMax) { u.hp = Math.min(u.hpMax, u.hp + h); this.say(`${u.name} regenerates ${h}.`, 'heal'); } } u.noRegen = false;
    const pc = u.conds.find((c) => c.id === 'poisoned'); if (pc) { const dmg = this.rng.int(1, 3); this.say(`${u.name} suffers from poison (${dmg}).`, 'hit'); this.damageRaw(u, dmg, null); if (this.save(u, 'fort', pc.dc ?? 12)) u.conds = u.conds.filter((c) => c !== pc); if (u.dead || u.down) return; }
    if (u.grabbed) { const holder = this.units.find((o) => o.id === u.grabbed && !o.dead && !o.down); if (!holder) u.grabbed = undefined; else { const esc = u.char ? skillBonus(u.char, 'escape_artist', this.content, this.day) : -99; const mine = d20(this.rng) + Math.max(u.bab + u.mods.str, esc), theirs = d20(this.rng) + (holder.mon?.grapple ?? holder.bab); if (mine >= theirs) { u.grabbed = undefined; this.say(`${u.name} breaks free!`, 'info'); } else { u.std = u.std; this.say(`${u.name} is held fast.`, 'info'); const con = holder.mon && /constrict (\d+d\d+(?:\+\d+)?)/.exec(holder.mon.specialAttacks)?.[1]; if (con) { const dmg = rollDice(parseDice(con), this.rng); this.say(`${holder.name} constricts ${u.name} (${dmg}).`, 'hit', holder.id, u.id); this.damageRaw(u, dmg, holder); } } } }
    if (this.has(u, 'prone') && !this.incapacitated(u)) { u.conds = u.conds.filter((c) => c.id !== 'prone'); u.moved = u.speed; this.say(`${u.name} stands up.`, 'info'); }
    const ent = u.conds.find((c) => c.id === 'entangled'); if (ent && this.save(u, 'ref', ent.dc ?? 14)) { u.conds = u.conds.filter((c) => c !== ent); this.say(`${u.name} breaks free.`, 'info'); }
    if (this.incapacitated(u)) { u.std = true; u.full = true; u.moved = u.speed * 2; }
    if (this.has(u, 'nauseated')) u.std = true;
    if (this.has(u, 'staggered') || this.has(u, 'slowed')) u.res.single = 1;
  }
  endTurn() {
    const u = this.current; if (u) { u.flatFooted = false; if (u.char) { u.char.hp = u.hp; } } this.checkOver(); if (this.over) return; this.advance(); this.skipToLive(); this.checkOver();
  }
  private upkeep() {
    for (const u of this.units) { if (u.dead) continue; for (const e of u.effects) e.rounds--; u.effects = u.effects.filter((e) => e.rounds > 0); for (const c of u.conds) if (c.rounds < 90) c.rounds--; u.conds = u.conds.filter((c) => c.rounds > 0); if (u.raging > 0) { u.raging--; if (!u.raging) { this.say(`${u.name}'s rage ends.`, 'info'); this.addCond(u, 'fatigued' as CondId, 99, 0); u.conds = u.conds.filter((c) => c.id !== 'fatigued'); } } if (u.breathCd > 0) u.breathCd--; u.inspire = Math.max(0, u.inspire - 1); }
  }
  checkOver() {
    if (this.over) return; const foes = this.units.filter((u) => u.side === 'foe'); const party = this.units.filter((u) => u.side === 'party');
    if (foes.every((u) => u.dead || u.down || u.fled)) this.over = 'party'; else if (party.every((u) => u.dead || u.down || (u.hp < 0))) this.over = 'foe'; else if (party.every((u) => u.dead || u.fled || u.down)) this.over = 'foe';
  }
  // ---------- damage ----------
  kill(u: Unit) { if (u.dead) return; u.dead = true; u.down = true; u.hp = Math.min(u.hp, u.char ? -10 : 0); this.say(`${u.name} ${u.side === 'party' ? 'dies' : 'is slain'}!`, 'dead', u.id); if (u.char) { u.char.hp = u.hp; u.char.alive = false; } }
  damageRaw(u: Unit, amount: number, src: Unit | null): number {
    if (amount <= 0 || u.dead) return 0; let a = amount; if (u.temp > 0) { const t = Math.min(u.temp, a); u.temp -= t; a -= t; } u.hp -= a;
    if (this.has(u, 'sleep') || this.has(u, 'charmed')) u.conds = u.conds.filter((c) => c.id !== 'sleep' && c.id !== 'charmed'); u.hidden = false;
    if (u.char) { u.char.hp = u.hp; if (u.hp <= -10) this.kill(u); else if (u.hp < 0 && !u.down) { u.down = true; this.say(`${u.name} falls unconscious and is dying!`, 'dead', u.id); } }
    else if (u.hp <= 0 && !u.down) { u.down = true; u.dead = true; this.say(`${u.name} is slain!`, 'dead', u.id); }
    void src; return amount;
  }
  heal(u: Unit, n: number) { if (u.dead) return 0; const before = u.hp; u.hp = Math.min(u.hpMax, u.hp + n); if (u.char) { u.char.hp = u.hp; if (u.hp >= 0 && u.down) { u.down = false; u.stable = false; this.say(`${u.name} wakes up.`, 'heal'); } } return u.hp - before; }
  private drBlocks(att: Unit, tgt: Unit, a: Atk): number { void att; const dr = tgt.dr; if (!dr) return 0; return drBypassed(dr.bypass, { enchant: a.enchant, dtype: a.dtype, material: a.material, align: a.align }) ? 0 : dr.amount; }
  /** Can this attack get through the target's damage reduction? (Used by the AI to pick a weapon.) */
  drBlocked(att: Unit, tgt: Unit, a: Atk) { return this.drBlocks(att, tgt, a) > 0; }
  /** Energy damage after immunity and resistance. */
  energy(tgt: Unit, type: string, n: number): number { if (tgt.immune.includes(type)) return 0; return Math.max(0, n - (tgt.resist[type] ?? 0)); }
  // ---------- attacks ----------
  sneakDice(u: Unit): number { if (u.char) return u.char.classId === 'rogue' ? Math.ceil(u.char.level / 2) : 0; const m = /sneak attack \+(\d+)d6/i.exec(u.mon?.specialAttacks ?? ''); return m ? +m[1] : 0; }
  flanked(att: Unit, tgt: Unit): boolean {
    const v1 = { x: tgt.x - att.x, y: tgt.y - att.y }; for (const ally of this.units) { if (ally === att || ally.side !== att.side || ally.dead || ally.down || this.incapacitated(ally) || cheb(ally, tgt) > 1) continue; const v2 = { x: ally.x - tgt.x, y: ally.y - tgt.y };
      const dot = v1.x * v2.x + v1.y * v2.y; const n1 = Math.hypot(v1.x, v1.y), n2 = Math.hypot(v2.x, v2.y); if (n1 && n2 && dot / (n1 * n2) >= 0.7) return true; } return false;
  }
  /** One attack roll. Returns damage dealt (0 on a miss). */
  /** True if the target cannot use its Dex bonus against this attacker: flat-footed, helpless, blinded, feinted, or the attacker is unseen. Sneak attacks work against these. */
  deniedDex(att: Unit, tgt: Unit) { return tgt.flatFooted || this.helpless(tgt) || this.has(tgt, 'blind') || this.has(tgt, 'stunned') || tgt.feintedBy === att.id || att.hidden; }
  /** One attack roll. Hiding ends with the first attack, and a feint only works for the next one. */
  strike(att: Unit, tgt: Unit, a: Atk, o: { bonus?: number; sneakOk?: boolean; charge?: boolean } = {}): { hit: boolean; crit: boolean; dmg: number } {
    const wasHidden = att.hidden; const r = this.strike0(att, tgt, a, o); if (wasHidden) { att.hidden = false; this.say(`${att.name} is revealed.`, 'info', att.id); } if (tgt.feintedBy === att.id) tgt.feintedBy = undefined; return r;
  }
  private strike0(att: Unit, tgt: Unit, a: Atk, o: { bonus?: number; sneakOk?: boolean; charge?: boolean } = {}): { hit: boolean; crit: boolean; dmg: number } {
    const melee = !a.ranged; const flank = melee && this.flanked(att, tgt); const flat = this.deniedDex(att, tgt); let bonus = a.bonus + (o.bonus ?? 0);
    bonus += this.eff(att, 'atk') + (flank ? 2 : 0) + (o.charge ? 2 : 0) + (att.raging && melee ? 2 : 0) + (this.has(att, 'frightened') || this.has(att, 'shaken') ? -2 : 0) + (this.has(att, 'entangled') ? -2 : 0) + (this.has(att, 'slowed') ? -1 : 0) + (this.has(att, 'hasted') ? 1 : 0) + (this.has(att, 'prone') ? -4 : 0) - (att.res.nonlethal ?? 0);
    if (att.hits < 0) bonus += 0; if (att.char && att.powerAttack && melee && !a.natural) bonus -= att.powerAttack * (a.light ? 0 : 1); if (att.res.negLevels) bonus -= att.res.negLevels;
    const fxs = a.fx; const brill = !!hasFx(fxs, 'brilliant'); const baneHit = !!fxs?.some((f) => f.t === 'bane' && baneMatches(f, tgt.mon)); const xfer = !a.natural ? att.defXfer ?? 0 : 0; const weak = Math.floor((att.res.strDmg ?? 0) / 2);
    if (brill && (tgt.mon?.type === 'Undead' || tgt.mon?.type === 'Construct')) { this.say(`${att.name}'s ${a.name} passes harmlessly through ${tgt.name} (brilliant energy cannot harm the undead or constructs).`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; }
    if (baneHit) bonus += 2; bonus -= xfer + weak;
    if (this.helpless(tgt) && melee) bonus += 4; if (this.has(tgt, 'blind')) bonus += 2; if (melee && this.has(tgt, 'prone')) bonus += 0;
    if (a.ranged && att.char && !hasFeat(att.char, 'precise_shot') && this.units.some((x) => x !== tgt && x.side === tgt.side && !x.dead && !x.down && cheb(x, tgt) <= 1) && this.units.some((x) => x.side === att.side && x !== att && cheb(x, tgt) <= 1)) bonus -= 4;
    if (att.smiting && att.char && /evil/i.test(tgt.mon?.alignment ?? '')) bonus += Math.max(0, att.mods.cha);
    if (att.char && tgt.mon && favoredBonus(att.char, tgt.genotype)) bonus += 0; if (att.char && tgt.mon) { const fb = favoredBonus(att.char, tgt.genotype); bonus += fb; }
    if (tgt.tags.includes('incorporeal') && !a.natural && !a.auto && !hasFx(fxs, 'ghost')) { if (a.enchant < 1) { this.say(`${att.name}'s ${a.name} passes through ${tgt.name} (incorporeal: only magic weapons harm it).`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; } if (this.rng.chance(0.5)) { this.say(`${att.name}'s ${a.name} misses the incorporeal ${tgt.name} (50% miss chance).`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; } }
    const r = d20(this.rng); const ac = this.acOf(tgt, { melee, touch: a.touch || brill, flat: this.deniedDex(att, tgt), attacker: att }); const total = r + bonus; let hit = a.auto || r === 20 || (r !== 1 && total >= ac);
    const miss = Math.max(hasFx(fxs, 'seeking') ? 0 : this.effMax(tgt, 'miss'), this.has(att, 'blind') ? 50 : 0); if (hit && miss && !a.auto && this.rng.int(1, 100) <= miss) { this.say(`${att.name}'s ${a.name} strikes true but the target is not where it seems (${miss}% miss).`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; }
    if (!hit) { this.say(`${att.name} ${a.name} vs ${tgt.name}: ${total} vs AC ${ac}: miss.`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; }
    if (a.ranged && tgt.deflect && tgt.res.deflected !== this.round && !tgt.flatFooted && !a.auto && !this.incapacitated(tgt)) { tgt.res.deflected = this.round; const dr = d20(this.rng) + this.saveBonus(tgt, 'ref'); if (dr >= 20 + a.enchant) { this.say(`${tgt.name}'s shield deflects ${att.name}'s ${a.name} (Reflex ${dr} vs DC ${20 + a.enchant}).`, 'miss', att.id, tgt.id); return { hit: false, crit: false, dmg: 0 }; } }
    let crit = false, critFx = false; if (!a.auto && r >= a.critRange) { const c2 = d20(this.rng) + bonus; if (c2 >= ac) { critFx = true; crit = !tgt.immune.includes('critical hits'); } }
    if (critFx && tgt.fortPct && this.rng.int(1, 100) <= tgt.fortPct) { critFx = false; crit = false; this.say(`${tgt.name}'s armor turns the critical hit into a normal blow.`, 'info', tgt.id); }
    const base = parseDice(a.dice); let dmgMod = a.dmgMod - xfer - weak + (baneHit ? 2 : 0) + this.eff(att, 'dmg') + (att.raging && melee ? 2 : 0) + (att.char && att.powerAttack && melee && !a.natural && !a.light ? att.powerAttack * (a.reach === 2 && false ? 1 : (att.char.equip.off?.kind === 'weapon' || att.char.equip.off?.kind === 'shield') ? 1 : 2) : 0) + (att.res.negLevels ? 0 : 0);
    if (att.char && tgt.mon) dmgMod += favoredBonus(att.char, tgt.genotype);
    let dmg = critMultiplied(base, crit ? a.critMult : 1, this.rng) + dmgMod * (crit ? a.critMult : 1);
    const sd = o.sneakOk !== false && a.sneak !== false ? this.sneakDice(att) : 0; let sneak = 0; if (sd && (flank || flat) && !tgt.immune.includes('critical hits') && !(a.ranged && cheb(att, tgt) > 6)) { for (let i = 0; i < sd; i++) sneak += this.rng.int(1, 6); }
    if (sneak && tgt.fortPct && this.rng.int(1, 100) <= tgt.fortPct) { sneak = 0; this.say(`${tgt.name}'s armor turns the sneak attack aside.`, 'info', tgt.id); }
    if (att.smiting && att.char && /evil/i.test(tgt.mon?.alignment ?? '')) dmg += att.level;
    const rd = this.riders(att, tgt, a, crit, critFx, r === 20); dmg += rd.phys; dmg = Math.max(1, dmg); dmg = Math.max(0, dmg - this.drBlocks(att, tgt, a)); dmg += sneak + rd.energy; if (rd.wither) dmg = 0; let rider = rd.notes.length ? ` (${rd.notes.join(', ')})` : '';
    // energy and special riders in the attack text
    const ex = a.extra.toLowerCase(); const en = /(\d+d\d+)(?:\+\d+)?\s+(acid|cold|electricity|fire|sonic)/.exec(ex); if (en) { const e = this.energy(tgt, en[2], rollDice(parseDice(en[1]), this.rng)); dmg += e; if (e && (en[2] === 'fire' || en[2] === 'acid')) tgt.noRegen = true; }
    if (att.char?.classId === 'monk' && false) rider = '';
    this.damageRaw(tgt, dmg, att); att.hits++;
    this.say(`${att.name} ${a.name} vs ${tgt.name}: ${a.auto ? 'auto' : total} vs AC ${ac}: ${crit ? 'CRITICAL ' : ''}hit for ${dmg}${sneak ? ` (incl. ${sneak} sneak attack)` : ''}${rider}.`, crit ? 'crit' : 'hit', att.id, tgt.id);
    for (const f of rd.post) f();
    if (dmg > 0 && !tgt.dead) this.onHitSpecials(att, tgt, a, ex);
    return { hit: true, crit, dmg };
  }
  /** Extra effects of a weapon's special abilities on a hit: extra dice (`phys` is reduced by damage reduction, `energy` is not), notes for the log, and effects that happen after the damage. */
  private riders(att: Unit, tgt: Unit, a: Atk, crit: boolean, critFx: boolean, nat20: boolean) {
    const out = { phys: 0, energy: 0, notes: [] as string[], post: [] as (() => void)[], wither: false }; const tm = tgt.mon; const rd = (dice: string, times = 1) => { let n = 0; for (let i = 0; i < times; i++) n += rollDice(parseDice(dice), this.rng); return n; };
    const energy = (type: string, n: number) => { const e = this.energy(tgt, type, n); if (e && (type === 'fire' || type === 'acid')) tgt.noRegen = true; out.energy += e; out.notes.push(`+${e} ${type}`); };
    const conDamage = (n: number) => { if (tgt.immune.includes('critical hits')) return; const before = tgt.res.conDmg ?? 0; tgt.res.conDmg = before + n; const mods = Math.floor(tgt.res.conDmg / 2) - Math.floor(before / 2); if (mods > 0) { const loss = mods * Math.max(1, tgt.hd); this.say(`${tgt.name} weakens (Constitution damage: -${loss} hp).`, 'hit', att.id, tgt.id); this.damageRaw(tgt, loss, att); } };
    for (const f of a.fx ?? []) switch (f.t) {
      case 'energy': { let n = rd(f.dice); if (critFx && f.burst) n += rd(f.burst, Math.max(1, a.critMult - 1)); energy(f.type, n); break; }
      case 'bane': if (baneMatches(f, tm)) { out.phys += rd('2d6'); out.notes.push('+2d6 bane'); } break;
      case 'align': if (alignmentsOf(tm).includes(f.vs)) { out.phys += rd(f.dice); out.notes.push(`+${f.dice} vs ${f.vs}`); } break;
      case 'vicious': { out.phys += rd('2d6'); out.notes.push('+2d6 vicious'); const back = rd('1d6'); out.post.push(() => { this.say(`${att.name} is jarred by the vicious blade (${back}).`, 'hit', att.id); this.damageRaw(att, back, null); }); break; }
      case 'thundering': if (critFx) { energy('sonic', rd('1d8', Math.max(1, a.critMult - 1))); if (!this.save(tgt, 'fort', 14)) out.post.push(() => { this.addCond(tgt, 'deaf', 10); }); } break;
      case 'wounding': out.post.push(() => conDamage(1)); break;
      case 'withering': { out.wither = true; out.post.push(() => { if (this.save(tgt, 'fort', f.dc)) { this.say(`${tgt.name} shrugs off the withering touch.`, 'miss', att.id, tgt.id); return; } const s = rd('1d4') * (critFx ? 2 : 1), c = rd('1d4') * (critFx ? 2 : 1); tgt.res.strDmg = (tgt.res.strDmg ?? 0) + s; this.say(`${tgt.name} withers: -${s} Strength, -${c} Constitution.`, 'hit', att.id, tgt.id); conDamage(c); }); break; }
      case 'disruption': if (tm?.type === 'Undead') out.post.push(() => { if (!tgt.dead && !this.save(tgt, 'will', f.dc)) { this.say(`${tgt.name} is destroyed by the weapon of disruption!`, 'dead', att.id, tgt.id); this.damageRaw(tgt, tgt.hp + 20, att); } }); break;
      case 'vorpal': if (critFx && nat20 && !tgt.immune.includes('critical hits')) out.post.push(() => { if (!tgt.dead) { this.say(`${att.name}'s vorpal blade severs ${tgt.name}'s head!`, 'dead', att.id, tgt.id); this.damageRaw(tgt, tgt.hp + 20, att); } }); break;
      default: break;
    }
    if (att.res.lightning) { att.res.lightning = 0; energy('electricity', rd('2d6')); }
    if (att.res.thunder) { att.res.thunder = 0; out.post.push(() => { if (!tgt.dead && !this.save(tgt, 'fort', 16)) { this.addCond(tgt, 'stunned', 1, 16); this.say(`${tgt.name} is stunned by the thunder!`, 'hit', att.id, tgt.id); } }); }
    void crit; return out;
  }
  private onHitSpecials(att: Unit, tgt: Unit, a: Atk, ex: string) {
    const m = att.mon; if (!m) return; const dc = 10 + Math.floor(m.hd / 2) + (att.mods.con ?? 0);
    if (/poison/.test(ex) && !tgt.immune.includes('poison') && !this.save(tgt, 'fort', dc)) { const dmg = this.rng.int(1, 6); this.say(`${tgt.name} is poisoned (${dmg}).`, 'hit', att.id, tgt.id); this.damageRaw(tgt, dmg, att); this.addCond(tgt, 'poisoned' as CondId, 4, dc); }
    if (/paraly/.test(ex) && !tgt.immune.includes('paralysis') && !this.save(tgt, 'fort', dc)) { this.addCond(tgt, 'held', this.rng.int(1, 4) + 1, dc); this.say(`${tgt.name} is paralyzed!`, 'hit', att.id, tgt.id); }
    if (/stun/.test(ex) && !this.save(tgt, 'fort', dc)) { this.addCond(tgt, 'stunned', 1, dc); this.say(`${tgt.name} is stunned!`, 'hit', att.id, tgt.id); }
    if (/drain|negative level/.test(ex + ' ' + m.specialAttacks.toLowerCase()) && /drain/.test(ex) && tgt.char && !this.save(tgt, 'fort', dc)) { tgt.res.negLevels = (tgt.res.negLevels ?? 0) + 1; this.say(`${tgt.name} gains a negative level (-1 to rolls).`, 'hit', att.id, tgt.id); }
    if (m.tags.includes('improvedgrab') && !a.ranged && !tgt.grabbed && m.size !== 'Tiny' && (a.name === 'bite' || a.name === 'claw' || a.name === 'claws' || /slam|tentacle|arm|tail|sting|talon|rake|gore|bite|claw/i.test(a.name)) && this.rng.chance(0.75)) { const mine = d20(this.rng) + m.grapple, theirs = d20(this.rng) + tgt.bab + tgt.mods.str; if (mine >= theirs) { tgt.grabbed = att.id; this.say(`${att.name} grabs ${tgt.name}!`, 'hit', att.id, tgt.id); } }
    if (/disease/.test(ex) && !tgt.immune.includes('disease') && !this.save(tgt, 'fort', dc)) { tgt.res.nonlethal = (tgt.res.nonlethal ?? 0) + 1; this.say(`${tgt.name} is sickened (-1 to attacks).`, 'hit', att.id, tgt.id); }
  }
  addCond(u: Unit, id: string, rounds: number, dc?: number, src?: string) { const e = u.conds.find((c) => c.id === id); if (e) { e.rounds = Math.max(e.rounds, rounds); return; } u.conds.push({ id, rounds, dc, src }); }
  /** Full attack (everything in the attack list) or a single attack, depending on what the unit has done this turn. */
  attack(u: Unit, t: Unit, opts: { single?: boolean; charge?: boolean } = {}): boolean {
    if (!this.canAct(u) || u.std || u.full || this.incapacitated(u) || this.has(u, 'nauseated')) return false; const atks = opts.single || u.moved > 0 || opts.charge ? [u.single ?? u.atks[0]] : u.atks.filter((a) => !a.ranged === !(u.atks[0]?.ranged) || true);
    if (!atks[0]) return false; const melee = !atks[0].ranged; const rng = melee ? Math.max(u.reach, 1) : atks[0].range || 6; if (cheb(u, t) > rng) return false; if (melee && cheb(u, t) > u.reach) return false;
    const list = opts.single || u.moved > 0 || opts.charge ? atks : this.fullList(u, t); u.std = true; if (list.length > 1 || (!opts.single && u.moved === 0 && u.atks.length > 1)) u.full = true; u.acted = true; this.turnToward(u, t);
    const smite = u.smiting; void smite; let n = 0; let target = t;
    for (const a of list) { if (target.dead || target.down) { const nx = this.enemiesOf(u).filter((e) => cheb(u, e) <= (a.ranged ? a.range : u.reach)).sort((p, q) => cheb(u, p) - cheb(u, q))[0]; if (!nx) break; target = nx; } if (cheb(u, target) > (a.ranged ? (a.range || 8) : u.reach)) continue;
      const wasUp = !target.down; this.strike(u, target, a, { charge: opts.charge }); n++;
      // Cleave: a blow that drops its target earns one more attack against another foe in reach (two with a mighty cleaving weapon); each blow that drops a foe can earn the next
      const cleaves = 1 + (hasFx(a.fx, 'cleaving') ? 1 : 0); let from = target; let dropped = wasUp && (target.down || target.dead);
      while (dropped && u.char && hasFeat(u.char, 'cleave') && (u.res.cleaved ?? 0) < cleaves) { u.res.cleaved = (u.res.cleaved ?? 0) + 1; const nx = this.enemiesOf(u).find((e) => cheb(u, e) <= u.reach && e !== from); if (!nx) break; this.say(`${u.name} cleaves into ${nx.name}!`, 'info'); this.strike(u, nx, a, {}); from = nx; dropped = nx.down || nx.dead; } }
    u.res.cleaved = 0; if (u.raging) { /* rage lasts */ } this.checkOver(); return n > 0;
  }
  private fullList(u: Unit, t: Unit): Atk[] { const l = u.atks.filter((a) => (a.ranged ? cheb(u, t) <= (a.range || 8) : cheb(u, t) <= u.reach)); const extra = this.has(u, 'hasted') && l.length ? [{ ...l[0] }] : []; return [...extra, ...(l.length ? l : [u.single!])].filter(Boolean); }
  private turnToward(u: Unit, t: Unit) { void u; void t; }
  /** Move up to what's left of the unit's movement. Leaving a threatened square provokes attacks of opportunity. */
  moveTo(u: Unit, x: number, y: number): boolean {
    if (!this.canAct(u) || this.incapacitated(u)) return false; const left = this.moveLeft(u); if (left <= 0 || u.grabbed) return false; const reach = this.reachable(u, left); const k = key(x, y); if (!reach.has(k) || (x === u.x && y === u.y)) return false;
    const path = this.path(u, x, y, reach); if (!path) return false; const cost = reach.get(k)!; let alive = true;
    for (let i = 0; i < path.length && alive; i++) { const from = i === 0 ? { x: u.x, y: u.y } : path[i - 1]; alive = this.stepProvoke(u, from, path[i]); if (!alive) { if (this.over) return true; break; } u.x = path[i].x; u.y = path[i].y; }
    u.moved += cost; if (u.moved > u.speed && !u.std) { u.std = true; } this.checkOver(); return true;
  }
  private stepProvoke(u: Unit, from: { x: number; y: number }, to: { x: number; y: number }): boolean {
    if (u.stepped) return true; for (const e of this.enemiesOf(u)) { if (e.aoo <= 0 || this.incapacitated(e) || !e.atks.some((a) => !a.ranged)) continue; if (cheb(e, from) <= e.reach && !(cheb(e, to) <= e.reach && false)) { e.aoo--; const a = e.single ?? e.atks[0]; if (!a || a.ranged) continue; if (u.char && (u.char.skills.tumble ?? 0) >= 1) { const r = d20(this.rng) + skillBonus(u.char, 'tumble', this.content, this.day); if (r >= 15) { this.say(`${u.name} tumbles past ${e.name} (Tumble ${r} vs DC 15).`, 'info', u.id); continue; } } this.say(`${e.name} makes an attack of opportunity.`, 'info'); this.strike(e, u, a, {}); if (u.down || u.dead) return false; } } return true;
  }
  private path(u: Unit, x: number, y: number, reach: Map<string, number>): { x: number; y: number }[] | null {
    // backtrack from the goal along decreasing cost
    const out: { x: number; y: number }[] = []; let cx = x, cy = y; let guard = 40; while ((cx !== u.x || cy !== u.y) && guard--) { out.unshift({ x: cx, y: cy }); const c = reach.get(key(cx, cy)) ?? 0; let best: { x: number; y: number } | null = null; let bc = c;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy; const nc = nx === u.x && ny === u.y ? 0 : reach.get(key(nx, ny)); if (nc === undefined) continue; const step = (dx && dy ? 1.5 : 1) * (this.has(u, 'entangled') ? 2 : 1); if (Math.abs(nc + step - c) < 1e-6 && nc < bc) { bc = nc; best = { x: nx, y: ny }; } }
      if (!best) return out.length ? out : null; cx = best.x; cy = best.y; }
    return out;
  }
  /** A 5-foot step: no attacks of opportunity, only if nothing else was moved this turn. */
  fiveStep(u: Unit, x: number, y: number): boolean {
    if (!this.canAct(u) || this.incapacitated(u) || u.moved > 0 || u.full || u.stepped || cheb(u, { x, y }) !== 1 || this.at(x, y) || this.blocked.has(key(x, y)) || x < 0 || y < 0 || x >= this.w || y >= this.h) return false; u.x = x; u.y = y; u.stepped = true; return true;
  }
  charge(u: Unit, t: Unit): boolean {
    if (!this.canAct(u) || u.std || u.full || u.moved > 0 || this.incapacitated(u) || cheb(u, t) < 2 || u.grabbed) return false; const reach = this.reachable(u, u.speed * 2); let best: { x: number; y: number; c: number } | null = null;
    for (const [k, c] of reach) { const [x, y] = k.split(',').map(Number); if (cheb({ x, y }, t) <= (u.single?.ranged ? 99 : u.reach) && cheb({ x, y }, t) >= 1 && (!best || c < best.c) && (x !== u.x || y !== u.y) && c >= 2 - 1e-9) best = { x, y, c }; }
    if (!best) return false; const path = this.path(u, best.x, best.y, reach); if (!path) return false; for (const p of path) { u.x = p.x; u.y = p.y; } this.say(`${u.name} charges ${t.name}!`, 'info'); u.moved = u.speed * 2; u.chargedAc = 2; return this.attack(u, t, { single: true, charge: true }) || true;
  }
  defend(u: Unit): boolean { if (!this.canAct(u) || u.std || u.full) return false; u.std = true; u.defending = true; this.say(`${u.name} defends (+4 AC).`, 'info'); return true; }
  // ---------- skills in battle ----------
  /** Start (or keep) a unit hidden from the foes; its Hide and Move Silently set how long it stays unseen when foes come close. */
  setHidden(u: Unit) { if (!u.char) return; const c = u.char; u.hidden = true; u.res.hideMod = Math.round((skillBonus(c, 'hide', this.content, this.day) + skillBonus(c, 'move_silently', this.content, this.day)) / 2); }
  /** Intimidate (demoralize): beat 10 + the target's Hit Dice + its Wisdom modifier to make it shaken; by 10 or more it is frightened and flees. */
  intimidate(u: Unit, t: Unit): boolean {
    if (!u.char || u.std || u.full || this.incapacitated(u) || cheb(u, t) > 6 || t.side === u.side || t.down) return false; u.std = true; u.hidden = false;
    const bonus = skillBonus(u.char, 'intimidate', this.content, this.day); const dc = 10 + t.hd + t.mods.wis; const roll = d20(this.rng) + bonus;
    if (t.immune.includes('mind-affecting')) { this.say(`${u.name} snarls at ${t.name}, which is beyond fear.`, 'miss', u.id, t.id); return true; }
    if (roll < dc) { this.say(`${u.name}'s Intimidate (${roll} vs DC ${dc}) fails to rattle ${t.name}.`, 'miss', u.id, t.id); return true; }
    const diff = roll - dc; const rounds = 1 + Math.floor(diff / 5); if (diff >= 10) { this.addCond(t, 'frightened', rounds); this.say(`${u.name} terrifies ${t.name} (Intimidate ${roll} vs DC ${dc}): it flees for ${rounds} rounds!`, 'hit', u.id, t.id); } else { this.addCond(t, 'shaken', rounds); this.say(`${u.name} rattles ${t.name} (Intimidate ${roll} vs DC ${dc}): shaken for ${rounds} rounds.`, 'hit', u.id, t.id); } return true;
  }
  /** Feint: beat 10 + the target's base attack bonus + its Wisdom modifier and its next attack from you ignores its Dex bonus (sneak attack applies). */
  feint(u: Unit, t: Unit): boolean {
    if (!u.char || u.std || u.full || this.incapacitated(u) || cheb(u, t) > 1 || t.side === u.side || t.down) return false; u.std = true; const bonus = skillBonus(u.char, 'bluff', this.content, this.day); const dc = 10 + t.bab + t.mods.wis; const roll = d20(this.rng) + bonus;
    if (t.mon && t.mon.abilities.int == null) { this.say(`${t.name} is mindless and cannot be fooled.`, 'miss', u.id, t.id); return true; }
    if (roll >= dc) { t.feintedBy = u.id; this.say(`${u.name} feints (Bluff ${roll} vs DC ${dc}): ${t.name} is caught off guard.`, 'hit', u.id, t.id); } else this.say(`${u.name}'s feint (Bluff ${roll} vs DC ${dc}) fails.`, 'miss', u.id, t.id); return true;
  }
  /** First aid: a Heal check (DC 15) stabilizes a dying adjacent ally. */
  treat(u: Unit, t: Unit): boolean {
    if (!u.char || u.std || this.incapacitated(u) || cheb(u, t) > 1 || t.side !== u.side || t.hp >= 0 || t.stable || t.dead) return false; u.std = true; const roll = d20(this.rng) + skillBonus(u.char, 'heal', this.content, this.day);
    if (roll >= 15) { t.stable = true; this.say(`${u.name} stabilizes ${t.name} (Heal ${roll} vs DC 15).`, 'heal', u.id, t.id); } else this.say(`${u.name}'s first aid (Heal ${roll} vs DC 15) fails.`, 'miss', u.id, t.id); return true;
  }
  // ---------- class features ----------
  rage(u: Unit): boolean { if (!u.char || u.raging || this.incapacitated(u)) return false; const left = rageUses(u.char) - (u.char.res.rage ?? 0); if (left <= 0) return false; u.char.res.rage = (u.char.res.rage ?? 0) + 1; u.raging = 3 + Math.max(0, u.mods.con) + 3; u.temp += 2 * u.level; this.say(`${u.name} flies into a rage!`, 'info'); return true; }
  smite(u: Unit): boolean { if (!u.char || u.smiting) return false; const left = smiteUses(u.char) - (u.char.res.smite ?? 0); if (left <= 0) return false; u.char.res.smite = (u.char.res.smite ?? 0) + 1; u.smiting = true; this.say(`${u.name} calls down a smite on evil!`, 'info'); return true; }
  layOnHands(u: Unit, t: Unit): boolean { if (!u.char || u.std || t.dead) return false; const left = layOnHandsPool(u.char) - (u.char.res.loh ?? 0); const need = t.hpMax - t.hp; const amt = Math.min(left, Math.max(1, Math.min(need + (t.hp < 0 ? -t.hp : 0), left))); if (left <= 0 || amt <= 0 || cheb(u, t) > 1) return false; u.char.res.loh = (u.char.res.loh ?? 0) + amt; u.std = true; this.heal(t, amt); this.say(`${u.name} lays on hands: ${t.name} regains ${amt}.`, 'heal'); return true; }
  inspireCourage(u: Unit): boolean {
    if (!u.char || u.char.classId !== 'bard' || u.std) return false; const left = musicUses(u.char) - (u.char.res.music ?? 0); if (left <= 0) return false; u.char.res.music = (u.char.res.music ?? 0) + 1; u.std = true; const b = u.level >= 20 ? 4 : u.level >= 14 ? 3 : u.level >= 8 ? 2 : 1;
    for (const a of this.alliesOf(u).filter((x) => !x.down)) { this.setEffect(a, 'atk', b, 8, 'Inspire courage'); this.setEffect(a, 'dmg', b, 8, 'Inspire courage'); } this.say(`${u.name} inspires courage (+${b} to attack and damage).`, 'spell'); return true;
  }
  turnUndead(u: Unit): boolean {
    if (!u.char || u.std) return false; const left = turnUses(u.char) - (u.char.res.turn ?? 0); if (left <= 0) return false; const und = this.enemiesOf(u).filter((e) => e.mon?.type === 'Undead' && cheb(u, e) <= 6); if (!und.length) return false; u.char.res.turn = (u.char.res.turn ?? 0) + 1; u.std = true;
    const lvl = u.level + d20(this.rng) - 10 + u.mods.cha; const dice = this.rng.int(2, 12) + u.level + u.mods.cha;
    this.say(`${u.name} presents a holy symbol! (turning check ${lvl})`, 'spell'); let hd = dice; for (const e of und.sort((a, b) => a.hd - b.hd)) { if (e.hd > Math.max(1, lvl) || e.hd > hd) continue; hd -= e.hd; if (e.hd * 2 <= u.level) { this.damageRaw(e, e.hp + 1, u); this.say(`${e.name} is destroyed!`, 'hit'); } else { this.addCond(e, 'frightened', 10); this.say(`${e.name} flees in terror.`, 'info'); } }
    this.checkOver(); return true;
  }
  setEffect(u: Unit, stat: string, amount: number, rounds: number, source: string) { u.effects = u.effects.filter((e) => !(e.stat === stat && e.source === source)); u.effects.push({ stat, amount, rounds, source }); }
  // ---------- spells ----------
  spellDc(u: Unit, sp: SpellDef) { const d = u.char ? derive(u.char, this.content, this.day) : null; return d ? d.dc(sp.levels[u.char!.classId]) : 10 + sp.levels.wizard; }
  rangeFor(u: Unit, sp: SpellDef, r: Range, clOverride?: number) { const cl = clOverride ?? (u.char ? casterLevel(u.char, this.content) : u.level); void sp; return RANGE_SQ(r, cl); }
  spellTargetKind(sp: SpellDef): 'self' | 'ally' | 'allies' | 'enemy' | 'point' | 'area' {
    const e = SPELLBOOK[sp.id]; if (!e) return 'self';
    switch (e.k) { case 'buff': return e.who === 'self' ? 'self' : e.who === 'allies' ? 'allies' : 'ally'; case 'heal': return e.mass ? 'allies' : 'ally'; case 'util': return 'self';
      case 'dmg': return e.area && e.area !== 'line' ? (e.rng === 'self' ? 'area' : 'point') : e.area === 'line' ? 'point' : 'enemy'; case 'cond': return e.area ? 'point' : e.allies ? 'ally' : 'enemy'; case 'debuff': return e.area ? 'point' : 'enemy'; case 'kill': return 'enemy'; }
  }
  private areaTargets(u: Unit, e: Eff, spId: string, center: { x: number; y: number }): Unit[] {
    const area = (e as any).area; const live = this.units.filter((x) => !x.dead && !x.down && !x.fled);
    if (area === 'cone') { const len = CONE_LEN[spId] ?? 4; const dx = Math.sign(center.x - u.x), dy = Math.sign(center.y - u.y); return live.filter((x) => { if (x === u) return false; const rx = x.x - u.x, ry = x.y - u.y; const along = rx * dx + ry * dy || Math.max(Math.abs(rx), Math.abs(ry)); const cd = Math.max(Math.abs(rx), Math.abs(ry)); if (cd > len || cd < 1) return false; const dot = rx * (center.x - u.x) + ry * (center.y - u.y); const n = Math.hypot(rx, ry) * Math.hypot(center.x - u.x, center.y - u.y); void along; return n === 0 ? false : dot / n >= 0.7; }); }
    if (area === 'line') { const sx = Math.sign(center.x - u.x) || 0; const dxr = center.x - u.x, dyr = center.y - u.y; const n = Math.max(Math.abs(dxr), Math.abs(dyr)) || 1; const pts = new Set<string>(); for (let i = 1; i <= 30; i++) { const px = Math.round(u.x + (dxr / n) * i), py = Math.round(u.y + (dyr / n) * i); if (px < 0 || py < 0 || px >= this.w || py >= this.h) break; pts.add(key(px, py)); } void sx; return live.filter((x) => pts.has(key(x.x, x.y))); }
    const r = typeof area === 'number' ? area : 1; return live.filter((x) => cheb(x, center) <= r);
  }
  /** Cast a spell. `target` is the unit or square chosen. Returns true if the action was used. */
  cast(u: Unit, sp: SpellDef, target?: Unit | { x: number; y: number }, o: CastOpts = {}): boolean {
    const c = u.char ?? u.caster; const e = SPELLBOOK[sp.id]; const it = o.item; let meta = o.meta?.use.meta; const quick = meta === 'quicken';
    if (!c || !e || (u.std && !quick) || this.incapacitated(u) || this.has(u, 'nauseated') || this.over) return false; if (!it && !castable(c, this.content).some((x) => x.sp.id === sp.id && x.left > 0)) return false;
    const lvl = it ? it.level : sp.levels[c.classId]; const cl = it ? it.cl : Math.max(1, casterLevel(c, this.content)); const kind = this.spellTargetKind(sp); const range = e.k === 'util' ? 0 : this.rangeFor(u, sp, (e as any).rng ?? 'self', cl);
    if (meta && (it || lvl > (o.meta!.use.maxLevel ?? 0) || !available(o.meta!.rod, o.meta!.use) || (quick && u.res.quickened === this.round) || (['empower', 'maximize'].includes(meta) && !['dmg', 'heal'].includes(e.k)) || (meta === 'extend' && !['buff', 'debuff', 'cond'].includes(e.k)))) meta = undefined; if (u.std && meta !== 'quicken') return false;
    let center = target ?? { x: u.x, y: u.y }; if (kind === 'self' || kind === 'allies') center = { x: u.x, y: u.y };
    if (kind !== 'self' && kind !== 'allies' && kind !== 'area' && cheb(u, center) > Math.max(range, 1)) return false;
    if (kind === 'area') { /* cone from caster toward target */ }
    // defensive casting and armor failure
    if (quick && meta) u.res.quickened = this.round; else u.std = true; u.acted = true; if (e.k === 'dmg' || e.k === 'cond' || e.k === 'debuff' || e.k === 'kill') u.hidden = false; const dev = derive(c, this.content, this.day);
    if (meta) { spend(this.content, this.party, o.meta!.rod, o.meta!.use); this.say(`${u.name} channels ${o.meta!.rod.name}: ${meta} spell.`, 'spell', u.id); }
    if (!it && this.enemiesOf(u).some((en) => cheb(en, u) <= 1) && e.k !== 'util') { const conc = d20(this.rng) + skillBonus(c, 'concentration', this.content, this.day) + (hasFeat(c, 'combat_casting') ? 4 : 0); if (conc < 15 + lvl) { spendCast(c, this.content, sp.id); this.say(`${u.name} loses ${sp.name} (concentration ${conc} vs ${15 + lvl}).`, 'miss', u.id); return true; } }
    if (!it && dev.spellFail && this.rng.int(1, 100) <= dev.spellFail) { spendCast(c, this.content, sp.id); this.say(`${u.name}'s ${sp.name} fizzles in armor.`, 'miss', u.id); return true; }
    if (!it) spendCast(c, this.content, sp.id); const dc = it ? it.dc : dev.dc(lvl); const sc = it ? 0 : skillBonus(c, 'spellcraft', this.content, this.day); const spen = it ? 0 : (hasFeat(c, 'spell_penetration') ? 2 : 0) + srBonus(sc);
    const ext = (n: number) => (meta === 'extend' ? n * 2 : n); const shape = (n: number, d: { n: number; sides: number; bonus: number }) => (meta === 'maximize' ? d.n * d.sides + d.bonus : meta === 'empower' ? Math.floor(n * 1.5) : n);
    /** Spellcraft crit: threat on a high d20, confirmed with a Spellcraft check. Returns true for double damage. Items do not get it. */
    const spellCrit = (): boolean => { if (it || d20(this.rng) < spellCritMin(sc)) return false; return d20(this.rng) + sc >= spellCritDc(lvl); }; this.say(`${u.name} casts ${sp.name}.`, 'spell', u.id);
    const resisted = (t: Unit) => { if (t.sr > 0 && t.side !== u.side) { const roll = d20(this.rng) + cl + spen; if (roll < t.sr) { this.say(`${t.name} resists ${sp.name} (caster level check ${roll} vs SR ${t.sr}).`, 'miss', u.id, t.id); return true; } } return false; };
    const immuneTo = (t: Unit, cond: CondId) => { const im = COND_IMMUNITY[cond]; return !!im && t.immune.includes(im); };
    switch (e.k) {
      case 'dmg': {
        const dice = parseDice(e.dice(cl)); const unitsHit = e.area ? this.areaTargets(u, e, sp.id, center) : [this.unitAt(center)].filter(Boolean) as Unit[]; if (!unitsHit.length && e.area) { this.say('Nothing is caught in the area.', 'info'); break; }
        const areaCrit = e.area ? spellCrit() : false; if (areaCrit) this.say(`${sp.name} blazes with power: SPELL CRITICAL!`, 'crit', u.id);
        for (const t of unitsHit) {
          if (resisted(t)) continue; const reps = e.bolts ? e.bolts(cl) : e.rays ? e.rays(cl) : 1;
          for (let i = 0; i < reps; i++) {
            if (t.dead || t.down && t.side === 'foe') break; if (e.atk) { const touch = e.atk === 'melee' || e.atk === 'ranged'; const r = d20(this.rng); const bonus = (e.atk === 'melee' ? derive(c, this.content, this.day).bab + dev.mods.str : derive(c, this.content, this.day).bab + dev.mods.dex) + this.eff(u, 'atk'); const ac = this.acOf(t, { melee: e.atk === 'melee', touch }); if (!(r === 20 || (r !== 1 && r + bonus >= ac))) { this.say(`${sp.name} misses ${t.name} (${r + bonus} vs touch AC ${ac}).`, 'miss', u.id, t.id); continue; } }
            let n = shape(rollDice(dice, this.rng), dice); if (e.vsUndeadX2 && t.mon?.type === 'Undead') n *= 2; let halved = false; const crit = !t.immune.includes('critical hits') && (e.area ? areaCrit : spellCrit()); if (crit) { n *= 2; if (!e.area) this.say(`${sp.name} strikes ${t.name}: SPELL CRITICAL!`, 'crit', u.id, t.id); }
            if (e.save) { if (this.save(t, e.save, dc)) { if (e.half) { n = Math.floor(n / 2); halved = true; } else if (e.k === 'dmg' && !e.half) { n = e.save === 'will' || e.save === 'fort' ? 0 : n; } } }
            if (e.type === 'negative' && t.mon?.type === 'Undead') { this.heal(t, n); this.say(`${t.name} is healed by negative energy (${n}).`, 'heal'); continue; }
            const dmg = ELEMENTS.includes(e.type) ? this.energy(t, e.type, n) : t.immune.includes(e.type) ? 0 : n; if ((e.type === 'fire' || e.type === 'acid') && dmg) t.noRegen = true;
            this.damageRaw(t, dmg, u); this.say(`${sp.name} hits ${t.name} for ${dmg}${halved ? ' (save halves)' : ''}.`, 'hit', u.id, t.id);
            if (e.vampiric && dmg > 0) this.heal(u, dmg); if (e.cond && !t.dead && !t.down && !immuneTo(t, e.cond.cond) && !(e.cond.save && this.save(t, e.cond.save, dc))) { this.addCond(t, e.cond.cond, e.cond.rounds, dc); this.say(`${t.name} is ${e.cond.cond}.`, 'info'); }
          }
        }
        break;
      }
      case 'heal': {
        const targets = e.mass ? this.alliesOf(u).filter((x) => !x.dead) : [this.unitAt(center) ?? u]; for (const t of targets) {
          const hd = parseDice(e.dice(cl)); const n = shape(rollDice(hd, this.rng), hd); if (t.side !== u.side && t.mon?.type === 'Undead') { const dmg = this.save(t, 'will', dc) ? Math.floor(n / 2) : n; this.damageRaw(t, dmg, u); this.say(`${sp.name} sears ${t.name} for ${dmg}.`, 'hit', u.id, t.id); continue; }
          if (t.mon?.type === 'Undead' || t.mon?.type === 'Construct') { this.damageRaw(t, n, u); continue; } const got = this.heal(t, n); this.say(`${sp.name} heals ${t.name} for ${got}.`, 'heal', u.id, t.id);
        } break;
      }
      case 'buff': {
        const targets = e.who === 'self' ? [u] : e.who === 'allies' ? this.alliesOf(u).filter((x) => !x.down) : [this.unitAt(center) ?? u]; const rounds = ext(Math.min(40, e.rounds(cl)));
        for (const t of targets) { const apply = (stat: string, amount: number) => { if (stat === 'temphp') { t.temp = Math.max(t.temp, amount); return; } if (stat === 'dr') { t.dr = { amount, bypass: 'magic' }; return; } this.setEffect(t, stat, amount, rounds, sp.name); }; apply(e.stat, e.amount(cl)); for (const a of e.also ?? []) apply(a.stat, a.amount(cl));
          if (sp.id === 'haste') this.addCond(t, 'hasted', rounds); if (sp.id === 'speed') void 0; if (e.stat === 'speed') t.speed += Math.floor(e.amount(cl) / 5); if (e.also?.some((x) => x.stat === 'speed')) t.speed += 6;
          this.say(`${t.name} is affected by ${sp.name}.`, 'spell', u.id, t.id); }
        break;
      }
      case 'debuff': {
        const tg = e.area ? this.areaTargets(u, e, sp.id, center).filter((x) => x.side !== u.side) : [this.unitAt(center)].filter(Boolean) as Unit[]; for (const t of tg) { if (resisted(t)) continue; if (e.save && this.save(t, e.save, dc)) { this.say(`${t.name} resists ${sp.name}.`, 'miss', u.id, t.id); continue; }
          if (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(e.stat)) { const am = e.amount(cl); if (e.stat === 'str') { for (const a of t.atks) { a.bonus += Math.floor(am / 2); a.dmgMod += Math.floor(am / 2); } } else if (e.stat === 'dex') { t.ac += Math.floor(am / 2); } else this.setEffect(t, 'atk', Math.floor(am / 4), 10, sp.name); } else this.setEffect(t, e.stat, e.amount(cl), ext(Math.min(30, e.rounds(cl))), sp.name);
          this.say(`${t.name} is weakened by ${sp.name}.`, 'spell', u.id, t.id); } break;
      }
      case 'cond': {
        const tg = e.area ? this.areaTargets(u, e, sp.id, center).filter((x) => x.side !== u.side || e.allies) : [this.unitAt(center)].filter(Boolean) as Unit[]; let hdLeft = e.hd ? e.hd(cl) * (e.cond === 'sleep' ? 1 : 1) : 99; const sorted = e.cond === 'sleep' ? [...tg].sort((a, b) => a.hd - b.hd) : tg;
        for (const t of sorted) { if (resisted(t)) continue; if (immuneTo(t, e.cond)) { this.say(`${t.name} is immune to ${sp.name}.`, 'miss', u.id, t.id); continue; } if (e.hd && e.cond === 'sleep') { if (t.hd > hdLeft && !(hdLeft >= 4 && t.hd <= 4)) continue; } else if (e.hd && t.hd > (e.hd(cl) ?? 99) && e.hd(cl) < 99) { this.say(`${t.name} is too powerful for ${sp.name}.`, 'miss', u.id, t.id); continue; }
          if (e.save && this.save(t, e.save, dc)) { this.say(`${t.name} resists ${sp.name}.`, 'miss', u.id, t.id); continue; }
          this.addCond(t, e.cond, ext(Math.min(30, e.rounds(cl))), dc, sp.id); if (e.cond === 'sleep' || e.cond === 'held') hdLeft -= t.hd; this.say(`${t.name} is ${e.cond}.`, 'spell', u.id, t.id); }
        break;
      }
      case 'kill': { const t = this.unitAt(center); if (!t) break; if (resisted(t)) break; if (t.hd > (e.hdMax ?? 999)) break; if (t.immune.includes('death') || t.mon?.type === 'Undead' || t.mon?.type === 'Construct') { this.say(`${t.name} is unaffected.`, 'miss', u.id, t.id); break; }
        if (this.save(t, e.save, dc)) { const n = rollDice(parseDice(e.dice(cl)), this.rng); this.damageRaw(t, Math.max(0, n), u); this.say(`${t.name} resists the worst of ${sp.name} (${n}).`, 'hit', u.id, t.id); } else { this.damageRaw(t, t.hp + 20, u); this.say(`${sp.name} slays ${t.name}!`, 'dead', u.id, t.id); } break; }
      case 'util': this.say(`${sp.name} shimmers (no effect in battle).`, 'info'); break;
    }
    this.checkOver(); return true;
  }
  unitAt(p: Unit | { x: number; y: number } | undefined): Unit | undefined { if (!p) return undefined; if ('side' in p) return p; return this.units.find((x) => x.x === p.x && x.y === p.y && !x.dead && (!x.down || x.side === 'party')); }
  // ---------- items ----------
  useItem(u: Unit, it: Item, t: Unit): boolean {
    if (u.std || !this.party.inventory.includes(it) || this.incapacitated(u)) return false; const kind = usableConsumable(it); if (!kind) return false;
    if (kind === 'heal') { if (cheb(u, t) > 1 || t.dead) return false; const n = rollDice(parseDice(it.magic?.heal ?? '1d8'), this.rng); u.std = true; this.heal(t, n); this.say(`${u.name} gives ${t.name} ${it.name}: +${n} HP.`, 'heal', u.id, t.id); this.consume(it); return true; }
    if (kind === 'antitoxin') { if (cheb(u, t) > 1) return false; u.std = true; t.conds = t.conds.filter((c) => c.id !== 'poisoned'); this.setEffect(t, 'fort', 5, 600, 'Antitoxin'); this.say(`${t.name} takes antitoxin.`, 'heal'); this.consume(it); return true; }
    if (kind === 'thrown') { if (t.side === u.side || cheb(u, t) > 6) return false; const th = THROWN[it.baseId]; u.std = true; const a: Atk = { name: it.name, bonus: derive(u.char!, this.content, this.day).bab + u.mods.dex, dice: th.dice, dmgMod: 0, critRange: 21, critMult: 2, reach: 1, ranged: true, range: 6, touch: true, extra: '', dtype: 'M', enchant: 0 };
      const r = d20(this.rng); const ac = this.acOf(t, { melee: false, touch: true }); if (r === 1 || (r !== 20 && r + a.bonus < ac)) { this.say(`${u.name}'s ${it.name} misses ${t.name}.`, 'miss', u.id, t.id); this.consume(it); return true; }
      if (it.baseId === 'tanglefoot_bag') { this.addCond(t, 'entangled', 6, 15); this.say(`${t.name} is stuck in tanglefoot glue!`, 'hit', u.id, t.id); this.consume(it); return true; }
      for (const x of this.units.filter((q) => !q.dead && !q.down && cheb(q, t) <= (th.splash > 0 ? 1 : 0))) { if (th.undeadOnly && x.mon?.type !== 'Undead' && !/evil/i.test(x.mon?.alignment ?? '')) continue; const n = (x === t ? rollDice(parseDice(th.dice), this.rng) : Math.max(1, Math.floor(th.splash))); const dmg = this.energy(x, th.type, n); this.damageRaw(x, dmg, u); if (th.type === 'fire' || th.type === 'acid') x.noRegen = true; this.say(`${it.name} burns ${x.name} for ${dmg}.`, 'hit', u.id, x.id); } this.consume(it); this.checkOver(); return true; }
    return false;
  }
  /** Use a scroll, wand, staff or rod power. Spells use the item's caster level and DC and spend a charge (or the scroll); heroes whose class cannot cast the spell need Use Magic Device. */
  activate(u: Unit, it: Item, use: Use, target?: Unit | { x: number; y: number }): boolean {
    const c = u.char; if (!c || this.over || this.incapacitated(u) || use.kind === 'meta') return false; if (!(this.party.inventory.includes(it) || c.equip.main === it)) return false;
    if (!available(it, use)) { this.say(`${it.name} has nothing left for that.`, 'info', u.id); return false; } if (!use.free && u.std) return false;
    const el = eligibility(this.content, c, it, use); if (!el.ok) { this.say(`${u.name} cannot use ${it.name}: ${el.why}.`, 'info', u.id); return false; }
    if (el.via === 'umd') { const roll = d20(this.rng) + skillBonus(c, 'use_magic_device', this.content, this.day); if (roll < el.dc!) { this.say(`${u.name} fumbles with ${it.name} (Use Magic Device ${roll} vs DC ${el.dc}).`, 'miss', u.id); if (!use.free) u.std = true; return true; } this.say(`${u.name} coaxes ${it.name} to life (Use Magic Device ${roll} vs DC ${el.dc}).`, 'info', u.id); }
    if (use.kind === 'spell') {
      const sp = spellOf(this.content, use.spell!); if (!sp || !itemSpellOk(this.content, sp.id) && !SPELLBOOK[sp.id]) return false;
      if (it.kind === 'scroll' && el.via === 'class') { const mine = Math.max(1, casterLevel(c, this.content)); if (mine < use.cl && d20(this.rng) + mine < use.cl + 1) { this.say(`${u.name} misreads ${it.name} (caster level check failed); the scroll crumbles.`, 'miss', u.id); spend(this.content, this.party, it, use); u.std = true; return true; } }
      if (!this.cast(u, sp, target, { item: { cl: use.cl, level: use.level, dc: use.dc } })) return false; spend(this.content, this.party, it, use); return true;
    }
    if (use.kind === 'aegis') { spend(this.content, this.party, it, use); this.setEffect(u, 'deflect', 4, 60, 'Aegis'); this.setEffect(u, 'saves', 4, 60, 'Aegis'); this.say(`${u.name} calls on the rod: +4 deflection AC and +4 on saves.`, 'spell', u.id); return true; }
    if (use.kind === 'flag') { spend(this.content, this.party, it, use); u.res[use.flag!] = 1; this.say(`${u.name}'s rod crackles: the next hit carries ${use.flag}.`, 'spell', u.id); return true; }
    if (use.kind === 'wonder') { const t = this.unitAt(target); if (!t || t.side === u.side || cheb(u, t) > 12) return false; return this.wonder(u, t); }
    return false;
  }
  /** Rod of wonder: a standard action, something random happens (the SRD table, with the effects the game can show). */
  private wonder(u: Unit, t: Unit): boolean {
    const r = this.rng.int(1, 100); const cast = (id: string, cl: number, level: number, dc: number, at: Unit | { x: number; y: number } = t) => { const sp = spellOf(this.content, id); if (sp) this.cast(u, sp, at, { item: { cl, level, dc } }); }; const cond = (id: CondId, rounds: number, save: SaveId, dc: number) => { if (COND_IMMUNITY[id] && t.immune.includes(COND_IMMUNITY[id]!)) return; if (!this.save(t, save, dc)) this.addCond(t, id, rounds, dc); };
    this.say(`${u.name} points the rod of wonder at ${t.name}...`, 'spell', u.id, t.id); let used = false;
    if (r <= 5) { cond('slowed', 10, 'will', 15); this.say(`${t.name} slows.`, 'spell', u.id, t.id); }
    else if (r <= 10) { this.setEffect(t, 'ac', -2, 10, 'Faerie fire'); this.say(`Faerie fire outlines ${t.name} (-2 AC).`, 'spell'); }
    else if (r <= 20) { cond('prone', 1, 'fort', 14); this.say('A windstorm howls over the field.', 'spell'); }
    else if (r <= 30) { cast('stinking_cloud', 10, 3, 15); used = u.std; }
    else if (r <= 46) { cast('lightning_bolt', 6, 3, 15); used = u.std; }
    else if (r <= 49) { this.say('A stream of butterflies blinds everyone nearby.', 'spell'); for (const x of this.units.filter((q) => !q.dead && !q.down && cheb(q, u) <= 5)) if (!this.save(x, 'ref', 14)) this.addCond(x, 'blind', 2); }
    else if (r <= 53) { if (!this.save(t, 'fort', 13)) { this.setEffect(t, 'dmg', 1, 10, 'Enlarge person'); this.setEffect(t, 'ac', -1, 10, 'Enlarge person'); this.say(`${t.name} grows larger and clumsier!`, 'spell'); } }
    else if (r <= 69) { if (r >= 66) { this.setEffect(u, 'dmg', -2, 20, 'Shrunk'); this.say(`${u.name} shrinks to a twelfth of their height.`, 'spell'); } else this.say('Nothing useful happens.', 'info'); }
    else if (r <= 79) { cast('fireball', 6, 3, 15); used = u.std; }
    else if (r <= 84) { cast('invisibility', 10, 2, 15, u); used = u.std; }
    else if (r <= 90) { const n = 5 * 2 + this.rng.int(0, 10); this.damageRaw(t, n, u); this.say(`A stream of gems pelts ${t.name} (${n}).`, 'hit', u.id, t.id); }
    else if (r <= 95) { if (!this.save(t, 'fort', 15)) { this.addCond(t, 'blind', this.rng.int(1, 6)); this.say(`${t.name} is dazzled blind.`, 'spell'); } }
    else if (r <= 97) this.say('Someone turns a startling shade of blue.', 'info');
    else if (r >= 98) { if (!t.immune.includes('paralysis') && !this.save(t, 'fort', 18)) { this.addCond(t, 'held', 99, 18); this.say(`${t.name} turns to stone!`, 'dead', u.id, t.id); } else this.say(`${t.name} resists the petrifying ray.`, 'miss'); }
    if (!used) u.std = true; this.checkOver(); return true;
  }
  private consume(it: Item) { it.qty = itemQty(it) - 1; if ((it.qty ?? 0) <= 0) this.party.inventory = this.party.inventory.filter((i) => i !== it); }
  /** Draw another weapon. Costs the move action (or the standard action if you already moved or are engaged). */
  switchWeapon(u: Unit, it: Item): string | null {
    const c = u.char; if (!c) return 'Only heroes can switch weapons.'; if (!this.party.inventory.includes(it) || it.kind !== 'weapon') return 'Not available.'; const quick = hasFeat(c, 'quick_draw');
    if (!quick) { if (u.full || u.std && u.moved >= u.speed) return 'No action left to draw a weapon.'; if (u.moved === 0 && !u.std) u.moved = u.speed; else if (!u.std) u.std = true; else return 'No action left to draw a weapon.'; }
    const old = c.equip.main; c.equip.main = it; this.party.inventory = this.party.inventory.filter((i) => i !== it); if (old) this.party.inventory.push(old);
    if (this.content.weapons[it.baseId].hands !== 'light' && this.content.weapons[it.baseId].hands !== 'onehanded' && c.equip.off) { this.party.inventory.push(c.equip.off); delete c.equip.off; }
    const at = charAttacks(c, this.content, this.day); u.atks = at.atks; u.single = at.single; u.powerAttack = hasFeat(c, 'power_attack') ? Math.min(u.bab, c.style === 'ranged' ? 0 : Math.max(1, Math.floor(c.level / 3) + 1)) : 0; this.say(`${u.name} draws ${it.name}.`, 'info'); return null;
  }
  flee(u: Unit): boolean {
    if (u.std || this.over) return false; u.std = true; const slowest = Math.max(...this.enemiesOf(u).map((e) => e.speed), 6); const chance = Math.max(0.1, Math.min(0.9, 0.5 + (u.speed - slowest) * 0.08 + this.fleeBonus / 100));
    if (this.rng.next() < chance) { this.fled = true; this.over = 'foe'; this.say('The party escapes!', 'info'); return true; } this.say(`${u.name} fails to get away.`, 'info'); return true;
  }
  // ---------- results ----------
  rewards(): { foes: Monster[]; xp: number } { const levels = this.party.members.map((m) => m.level); return { foes: this.foes, xp: this.over === 'party' ? xpTotal(this.foes, levels) : 0 }; }
  /** Write results back: survivors who were dying are stabilized with 1 hp, the fallen are marked dead. */
  finish() {
    for (const u of this.units) { if (!u.char) continue; const c = u.char; c.hp = u.hp; if (u.hp <= -10) { c.alive = false; c.hp = -10; } else if (u.hp < 0) { c.hp = 1; } c.res.negLevels = 0; }
    void restSpells; void classOf; void hasFeatFor; void mainWeaponId;
  }
}
/** Squares along a straight line from a unit toward a target, out to `len` squares. */
export function rayCells(from: { x: number; y: number }, to: { x: number; y: number }, len: number, w: number, h: number): Set<string> {
  const dx = to.x - from.x, dy = to.y - from.y, n = Math.max(Math.abs(dx), Math.abs(dy)) || 1; const out = new Set<string>();
  for (let i = 1; i <= len; i++) { const px = Math.round(from.x + (dx / n) * i), py = Math.round(from.y + (dy / n) * i); if (px < 0 || py < 0 || px >= w || py >= h) break; out.add(`${px},${py}`); } return out;
}
export { cheb };
