import type { SpellDef } from '../content/types';
import type { Unit } from './units';
import { Battle, cheb, ELEMENTS, rayCells } from './combat';
import { drBypassed } from './dr';
import { proficientWith } from './character';
import { castable, casterLevel, derive, skillBonus } from './character';
import { SPELLBOOK } from './spellbook';
import { avgDice, parseDice, rollDice } from './dice';
import { rageUses, smiteUses, musicUses, turnUses, layOnHandsPool } from './character';
import { usableConsumable } from './items';
import { available, eligibility, itemsOf, spellOf, usesOf, type Use } from './activated';
import type { Item } from './types';

const avgAtk = (a: { dice: string; dmgMod: number; critRange: number; critMult: number }) => avgDice(parseDice(a.dice)) + a.dmgMod;
/** Expected damage of a full attack at an AC (rough). */
function expectedFull(b: Battle, u: Unit, t: Unit, melee = true): number {
  const list = u.atks.filter((a) => (a.ranged ? !melee : melee) || true); let s = 0; const ac = b.acOf(t, { melee });
  for (const a of list) { const need = ac - a.bonus; const p = Math.max(0.05, Math.min(0.95, (21 - need) / 20)); s += p * (avgAtk(a) * (1 + (21 - a.critRange) / 20 * (a.critMult - 1))); } return s;
}
function pickTarget(b: Battle, u: Unit, foes: Unit[]): Unit {
  const score = (t: Unit) => { const d = cheb(u, t); let s = -d * 1.5; s += -t.hp / Math.max(10, t.hpMax) * 3; if (b.helpless(t)) s += 1; if (b.units.some((a) => a.side === u.side && a !== u && cheb(a, t) <= 1)) s += 1.5; if (t.mon && u.side === 'party') s += Math.min(2, t.cr / 6); if (b.has(t, 'charmed')) s -= 8; return s; };
  return [...foes].sort((a, z) => score(z) - score(a))[0];
}
function stepTowards(b: Battle, u: Unit, t: Unit, want: number): boolean {
  const left = b.moveLeft(u); if (left <= 0) return false; const reach = b.reachable(u, left); let best: { x: number; y: number; s: number } | null = null;
  for (const [k, c] of reach) { const [x, y] = k.split(',').map(Number); const d = cheb({ x, y }, t); const atWant = d <= want ? 0 : d - want; let s = -atWant * 3 - c * 0.2; if (d >= 1 && d <= want) { s += 2; if (u.char && u.char.classId === 'rogue' && b.flanked({ ...u, x, y } as Unit, t)) s += 2; if (want > 1 && d < Math.min(want, 4)) s -= (4 - d) * 0.5; } if (x === u.x && y === u.y) s -= 0.1; if (!best || s > best.s) best = { x, y, s }; }
  if (!best || (best.x === u.x && best.y === u.y)) return false; return b.moveTo(u, best.x, best.y);
}
function fleeAway(b: Battle, u: Unit): boolean {
  const foes = b.enemiesOf(u); if (!foes.length) return false; const reach = b.reachable(u, b.moveLeft(u)); let best: { x: number; y: number; s: number } | null = null;
  for (const [k] of reach) { const [x, y] = k.split(',').map(Number); const s = Math.min(...foes.map((f) => cheb({ x, y }, f))); if (!best || s > best.s) best = { x, y, s }; } return best ? b.moveTo(u, best.x, best.y) : false;
}
function breath(b: Battle, u: Unit, foes: Unit[]): boolean {
  const m = u.mon; if (!m || !m.tags.includes('breath') || u.breathCd > 0 || u.std) return false; const tgt = pickTarget(b, u, foes); const len = m.breath?.shape === 'line' ? 12 : 6; if (cheb(u, tgt) > len || cheb(u, tgt) < 1) return false;
  const dx = tgt.x - u.x, dy = tgt.y - u.y; const n = Math.hypot(dx, dy) || 1; const line = m.breath?.shape === 'line' ? rayCells(u, tgt, 12, b.w, b.h) : null;
  const hit = b.units.filter((x) => !x.dead && !x.down && x !== u && (line ? line.has(`${x.x},${x.y}`) : (() => { const rx = x.x - u.x, ry = x.y - u.y; const d = Math.max(Math.abs(rx), Math.abs(ry)); if (d > 6) return false; return (rx * dx + ry * dy) / ((Math.hypot(rx, ry) || 1) * n) >= 0.75; })()));
  const foesHit = hit.filter((x) => x.side !== u.side); if (!foesHit.length || hit.length - foesHit.length > 0 && foesHit.length < 2) return false;
  const el = m.breath?.el ?? (/white|frost|cold|ice|winter|remorhaz/i.test(m.id) || m.env.biomes.includes('tundra') ? 'cold' : /black|acid|green/i.test(m.id) ? 'acid' : /blue|storm|electric/i.test(m.id) ? 'electricity' : 'fire'); const dc = m.breath?.dc ?? 10 + Math.floor(m.hd / 2) + u.mods.con; const dice = m.breath?.dice ?? `${Math.max(2, Math.min(15, Math.ceil(m.hd / 2)))}d6`;
  u.std = true; u.breathCd = b.rng.int(1, 4); b.say(`${u.name} unleashes its breath weapon!`, 'spell', u.id);
  for (const t of foesHit) { let n2 = rollDice(parseDice(dice), b.rng); if (b.save(t, 'ref', dc)) n2 = Math.floor(n2 / 2); const dmg = ELEMENTS.includes(el) ? b.energy(t, el, n2) : n2; b.damageRaw(t, dmg, u); b.say(`The ${el} breath hits ${t.name} for ${dmg}.`, 'hit', u.id, t.id); }
  b.checkOver(); return true;
}
interface Opt { sp: SpellDef; level: number; cl: number; dc: number; bias: number; src?: { item: Item; use: Use } }
interface Plan { score: number; sp: SpellDef; target: Unit | { x: number; y: number }; moveTo?: boolean; src?: { item: Item; use: Use }; level?: number }
/** Everything the unit could cast now: prepared spells, and the spells in the scrolls, wands and staffs it can use. Items cost a little extra so the AI keeps them for when they matter. */
function spellOptions(b: Battle, u: Unit): Opt[] {
  const c = u.char ?? u.caster; const out: Opt[] = [];
  if (c) { const cl = Math.max(1, casterLevel(c, b.content)); const dev = derive(c, b.content, b.day); for (const o of castable(c, b.content)) if (o.left > 0 && SPELLBOOK[o.sp.id]) out.push({ sp: o.sp, level: o.level, cl, dc: dev.dc(o.level), bias: 0 }); }
  if (u.char) for (const it of itemsOf(b.party, u.char)) for (const use of usesOf(b.content, u.char, it)) {
    if (use.kind !== 'spell' || !available(it, use)) continue; const el = eligibility(b.content, u.char, it, use); if (!el.ok) continue; const sp = spellOf(b.content, use.spell!); if (!sp || !SPELLBOOK[sp.id]) continue;
    let bias = it.kind === 'scroll' ? -1 : it.kind === 'wand' ? -0.2 : it.kind === 'staff' || it.act?.def?.startsWith('staff') ? -0.25 * use.cost : -0.1;
    if (el.via === 'umd') { const chance = Math.max(0, Math.min(1, (21 - (el.dc! - skillBonus(u.char, 'use_magic_device', b.content, b.day))) / 20)); if (chance < 0.5) continue; bias -= (1 - chance) * 3; }
    out.push({ sp, level: use.level, cl: use.cl, dc: use.dc, bias, src: { item: it, use } });
  }
  return out;
}
function bestSpell(b: Battle, u: Unit): Plan | null {
  const c = u.char ?? u.caster; if (!c) return null; const list = spellOptions(b, u); if (!list.length) return null; const foes = b.enemiesOf(u); const allies = b.alliesOf(u).filter((a) => !a.dead); const dev = derive(c, b.content, b.day);
  const incoming = foes.length; let best: Plan | null = null; let cur!: Opt; const consider = (p: Plan) => { p.score += cur.bias; p.src = cur.src; p.level = cur.level; if (!best || p.score > best.score) best = p; };
  const threatened = foes.some((f) => cheb(f, u) <= 1);
  for (const o of list) {
    cur = o; const { sp, level, cl, dc } = o; const e = SPELLBOOK[sp.id]; const range = e.k === 'util' ? 0 : b.rangeFor(u, sp, (e as any).rng ?? 'self', cl); const lvlBonus = level * 0.15 + (level === 0 ? -0.7 : 0);
    const saveChance = (t: Unit, k: 'fort' | 'ref' | 'will') => Math.max(0.05, Math.min(0.95, (21 - (dc - b.saveBonus(t, k))) / 20));
    if (e.k === 'dmg') {
      const avg = avgDice(parseDice(e.dice(cl))) * (e.bolts ? e.bolts(cl) : e.rays ? e.rays(cl) : 1);
      if (e.area) { const centers = e.rng === 'self' || e.area === 'cone' ? foes : foes; for (const f of centers) { if (cheb(u, f) > Math.max(range, 1) && e.area !== 'cone' && e.rng !== 'self') continue; if (e.area === 'cone' && cheb(u, f) > 6) continue;
          const hit = b.units.filter((x) => !x.dead && !x.down && (typeof e.area === 'number' ? cheb(x, f) <= e.area : cheb(x, f) <= 2)); const foesHit = hit.filter((x) => x.side !== u.side); const friends = hit.filter((x) => x.side === u.side && x !== u);
          if (e.area === 'cone' && friends.length) continue; const dm = foesHit.reduce((s, t) => s + (e.save ? (e.half ? avg * (1 - 0.5 * saveChance(t, e.save)) : avg * (1 - saveChance(t, e.save))) : avg) * (t.immune.includes(e.type) ? 0 : 1), 0) - friends.reduce((s) => s + avg * 0.7, 0) - (threatened ? 1 : 0);
          consider({ score: Math.min(dm, foesHit.reduce((s, t) => s + t.hp, 0)) * 0.35 + lvlBonus + 1, sp, target: f }); } }
      else for (const f of foes) { if (cheb(u, f) > Math.max(range, 1)) { if (range <= 1 && cheb(u, f) <= u.speed + 1) consider({ score: Math.min(avg, f.hp) * 0.33 + lvlBonus, sp, target: f, moveTo: true }); continue; }
        const p = e.save ? (e.half ? 1 - 0.5 * saveChance(f, e.save) : 1 - saveChance(f, e.save)) : e.atk ? Math.max(0.05, Math.min(0.95, (21 - (f.touch - (derive(c, b.content, b.day).bab + dev.mods.dex))) / 20)) : 1; consider({ score: Math.min(avg * p * (f.immune.includes(e.type) ? 0 : 1), f.hp) * 0.4 + lvlBonus + (e.k === 'dmg' && e.bolts ? 0.5 : 0), sp, target: f }); }
    } else if (e.k === 'cond') {
      const strong = ['held', 'sleep', 'stunned', 'dazed', 'charmed', 'frightened', 'confused', 'blind', 'nauseated', 'slowed', 'entangled'].includes(e.cond); if (!strong) continue;
      for (const f of foes) { if (f.conds.some((x) => x.id === e.cond) || b.helpless(f) || (e.cond === 'sleep' && b.has(f, 'held'))) continue; if (cheb(u, f) > Math.max(range, 1)) continue; const lim = e.hd ? e.hd(cl) : 99; if (e.hd && f.hd > Math.max(lim, e.cond === 'sleep' ? 4 : 0) && e.hd(cl) < 50) continue; const im = { sleep: 'sleep', held: 'paralysis', stunned: 'stunning', charmed: 'mind-affecting', confused: 'mind-affecting', frightened: 'mind-affecting', dazed: 'mind-affecting', nauseated: 'poison' } as Record<string, string>; if (f.immune.includes(im[e.cond] ?? '??')) continue;
        const p = e.save ? 1 - saveChance(f, e.save) : 0.9; const worth = e.cond === 'held' || e.cond === 'sleep' || e.cond === 'stunned' ? 5 + f.cr * 0.9 : e.cond === 'slowed' ? 3 + f.cr * 0.5 : 2 + f.cr * 0.5;
        let n = 1; if (e.area) n = Math.max(1, b.units.filter((x) => x.side !== u.side && !x.dead && !x.down && cheb(x, f) <= (typeof e.area === 'number' ? e.area : 2)).length) * 0.8 + 0.2; if (e.area && b.units.some((x) => x.side === u.side && x !== u && cheb(x, f) <= (typeof e.area === 'number' ? e.area : 2))) continue; consider({ score: worth * p * n * Math.min(2, Math.max(0.5, f.hp / 25)) + lvlBonus - (f.cr < u.level - 5 ? 3 : 0), sp, target: f }); }
    } else if (e.k === 'kill') { for (const f of foes) { if (cheb(u, f) > Math.max(range, 1) || f.mon?.type === 'Undead' || f.mon?.type === 'Construct') continue; consider({ score: (1 - saveChance(f, e.save)) * (f.hp + 15) * 0.5 + lvlBonus + avgDice(parseDice(e.dice(cl))) * 0.2, sp, target: f }); } }
    else if (e.k === 'heal') {
      const hurt = (e.mass ? allies : allies).filter((a) => a.hp < a.hpMax * 0.65 || a.hp < 0); if (!hurt.length) continue; const avg = avgDice(parseDice(e.dice(cl)));
      if (e.mass) { const tot = allies.reduce((s, a) => s + Math.min(avg, a.hpMax - a.hp), 0); consider({ score: tot * 0.5 + (allies.some((a) => a.hp < 0) ? 4 : 0) + lvlBonus, sp, target: u }); }
      else { const t = [...hurt].sort((a, z) => (a.hp - a.hpMax * 0.0) / a.hpMax - (z.hp) / z.hpMax)[0]; const missing = Math.min(avg, t.hpMax - t.hp); consider({ score: missing * 0.6 + (t.hp < 0 ? 5 : t.hp < t.hpMax * 0.35 ? 2.5 : 0) + lvlBonus - 0.5, sp, target: t, moveTo: cheb(u, t) > 1 }); }
    } else if (e.k === 'buff') {
      if (b.round > 3 && !['ac', 'atk'].includes(e.stat)) continue; if (b.round > 6) continue; const who = e.who === 'self' ? [u] : e.who === 'allies' ? allies.filter((a) => !a.down) : allies.filter((a) => !a.down && a !== u); if (!who.length) continue;
      const fresh = who.filter((a) => !a.effects.some((x) => x.source === sp.name)); if (!fresh.length) continue; if (!foes.length) continue; const val = { ac: 3, atk: 3, miss: 3, str: 2.5, dex: 2, con: 1.5, saves: 1.5, speed: 1, temphp: 2, dmg: 2.5, deflect: 2.5, natural: 2, dr: 2.5, fort: 1, ref: 1, will: 1, int: 0.2, wis: 0.2, cha: 0.2 }[e.stat] ?? 1;
      const tgt = e.who === 'ally' ? [...fresh].sort((a, z) => z.hp / z.hpMax - a.hp / a.hpMax || (z.atks.length - a.atks.length))[0] : u; const n = e.who === 'allies' ? fresh.length : 1; consider({ score: val * n * (sp.id === 'haste' ? 2.2 : 1) + lvlBonus - (e.who === 'ally' && tgt !== u && cheb(u, tgt) > 1 ? 1.5 : 0) - 1.2 - (incoming > 4 ? 0 : 0), sp, target: tgt, moveTo: e.who === 'ally' && tgt !== u && cheb(u, tgt) > 1 && false });
    } else if (e.k === 'debuff') { for (const f of foes) { if (f.effects.some((x) => x.source === sp.name)) continue; if (cheb(u, f) > Math.max(range, 1)) continue; consider({ score: 2 + f.cr * 0.25 + lvlBonus - 1.5, sp, target: f }); } }
  }
  const bp = best as Plan | null; return bp && bp.score > 0.9 ? bp : null;
}
/** Cast the chosen spell, from an item if that was the plan, with a metamagic rod when one helps. */
function runPlan(b: Battle, u: Unit, plan: Plan): boolean {
  if (plan.src) return b.activate(u, plan.src.item, plan.src.use, plan.target);
  const meta = u.char && !u.std ? pickMeta(b, u, plan) : undefined; return b.cast(u, plan.sp, plan.target, meta ? { meta } : {});
}
function pickMeta(b: Battle, u: Unit, plan: Plan): { rod: Item; use: Use } | undefined {
  const e = SPELLBOOK[plan.sp.id]; const lvl = plan.level ?? 0; const cands: { rod: Item; use: Use; pri: number }[] = [];
  for (const it of b.party.inventory) for (const use of usesOf(b.content, u.char, it)) {
    if (use.kind !== 'meta' || !available(it, use) || lvl > (use.maxLevel ?? 0)) continue; const dmgOrHeal = e.k === 'dmg' || e.k === 'heal';
    if (use.meta === 'quicken') cands.push({ rod: it, use, pri: 3 }); else if (use.meta === 'maximize' && dmgOrHeal && plan.score > 3) cands.push({ rod: it, use, pri: 2 }); else if (use.meta === 'empower' && dmgOrHeal && plan.score > 3) cands.push({ rod: it, use, pri: 1 });
    else if (use.meta === 'extend' && ['buff', 'debuff', 'cond'].includes(e.k)) cands.push({ rod: it, use, pri: 0.5 });
  }
  const best = cands.sort((a, z) => z.pri - a.pri)[0]; return best ? { rod: best.rod, use: best.use } : undefined;
}
/** One AI turn for any unit (monsters, or heroes under auto-battle). */
export function aiTurn(b: Battle, u: Unit) {
  if (b.over || u.dead || u.down || b.incapacitated(u)) return; let foes = b.enemiesOf(u).filter((f) => !b.has(f, 'charmed') || b.enemiesOf(u).every((x) => b.has(x, 'charmed'))); if (!foes.length) return;
  if (u.side === 'foe') { const seen = foes.filter((f) => !f.hidden); if (!seen.length) { b.say(`${u.name} looks around for its attackers.`, 'info', u.id); return; } foes = seen; }
  if (b.has(u, 'frightened')) { const adj = foes.find((f) => cheb(u, f) <= 1); if (!fleeAway(b, u) && adj) b.attack(u, adj, { single: true }); return; }
  if (b.has(u, 'confused')) { const r = b.rng.int(1, 100); if (r <= 25) { /* acts normally */ } else if (r <= 50) { b.say(`${u.name} babbles.`, 'info'); return; } else if (r <= 70) { fleeAway(b, u); return; } else { const all = b.units.filter((x) => x !== u && !x.dead && !x.down && cheb(x, u) <= 1); const t = all[0]; if (t) b.attack(u, t, { single: true }); return; } }
  const c = u.char;
  if (c) {
    if (c.classId === 'barbarian' && !u.raging && rageUses(c) - (c.res.rage ?? 0) > 0 && foes.some((f) => cheb(f, u) <= u.speed * 2)) b.rage(u);
    if (c.classId === 'paladin' && smiteUses(c) - (c.res.smite ?? 0) > 0 && foes.some((f) => /evil/i.test(f.mon?.alignment ?? '') && cheb(f, u) <= u.speed * 2)) b.smite(u);
    if (c.classId === 'bard' && b.round <= 2 && musicUses(c) - (c.res.music ?? 0) > 0 && b.alliesOf(u).length >= 2 && !u.inspire && !u.std) { b.inspireCourage(u); u.inspire = 6; return finishMove(b, u, foes); }
    if ((c.classId === 'cleric' || c.classId === 'paladin') && turnUses(c) - (c.res.turn ?? 0) > 0 && foes.filter((f) => f.mon?.type === 'Undead' && cheb(f, u) <= 6).length >= 1 && b.turnUndead(u)) return;
    if (c.classId === 'paladin' && layOnHandsPool(c) - (c.res.loh ?? 0) > 0) { const hurt = b.alliesOf(u).filter((a) => a.hp < a.hpMax * 0.4 && cheb(a, u) <= 1)[0]; if (hurt && b.layOnHands(u, hurt)) return finishMove(b, u, foes); }
    const potion = c.classId !== 'cleric' ? b.party.inventory.find((i) => usableConsumable(i) === 'heal') : undefined; if (potion && !u.std) { const dying = b.alliesOf(u).filter((a) => a.hp < 0 || a.hp < a.hpMax * 0.2).sort((a, z) => a.hp - z.hp)[0]; if (dying && cheb(u, dying) <= 1 && dying.char) { b.useItem(u, potion, dying); return; } else if (dying && dying.char && cheb(u, dying) <= u.speed + 1 && !foes.some((f) => cheb(f, u) <= 1)) { stepTowards(b, u, dying, 1); if (cheb(u, dying) <= 1) { b.useItem(u, potion, dying); return; } } }
    if (!u.std) { const dying = b.alliesOf(u).find((a) => a.hp < 0 && !a.stable && a.char && cheb(a, u) <= 1); if (dying && (c.skills.heal ?? 0) >= 1 && !b.party.inventory.some((i) => usableConsumable(i) === 'heal') && b.treat(u, dying)) return; }
    if (!u.std && b.round === 1 && (c.skills.intimidate ?? 0) >= 1 && ['barbarian', 'fighter', 'paladin', 'bard', 'rogue', 'ranger', 'monk'].includes(c.classId) && foes.length >= 2 && b.alliesOf(u).length >= 3) { const boss = [...foes].sort((a, z) => z.cr - a.cr)[0]; const bonus = skillBonus(c, 'intimidate', b.content, b.day); if (boss && !b.has(boss, 'shaken') && !boss.immune.includes('mind-affecting') && cheb(u, boss) <= 6 && 10 + 0.5 * (bonus - 10 - boss.hd - boss.mods.wis) > 6 && bonus - 10 - boss.hd - boss.mods.wis >= 0 && b.intimidate(u, boss)) return; }
    for (const it of itemsOf(b.party, c)) for (const use of usesOf(b.content, c, it)) if (use.free && available(it, use) && !u.res[use.flag ?? use.key]) {
      if (use.kind === 'aegis' && foes.length >= 2) b.activate(u, it, use); else if (use.kind === 'flag' && !u.single?.ranged && foes.some((f) => cheb(f, u) <= u.speed * 2 + 1)) b.activate(u, it, use);
    }
    let plan = bestSpell(b, u); let acted = false;
    for (let pass = 0; plan && pass < 2; pass++) { const tgtPos = plan.target; if (plan.moveTo && 'side' in tgtPos && cheb(u, tgtPos) > 1) stepTowards(b, u, tgtPos, 1); if (!runPlan(b, u, plan)) break; acted = true; if (u.std || u.full) return; plan = bestSpell(b, u); /* a quickened spell leaves the standard action for another */ }
    if (!acted && !u.std) { const wonder = itemsOf(b.party, c).flatMap((it) => usesOf(b.content, c, it).filter((x) => x.kind === 'wonder' && available(it, x)).map((x) => ({ it, x })))[0]; const t = pickTarget(b, u, foes); if (wonder && cheb(u, t) <= 12 && cheb(u, t) > 1 && b.rng.chance(0.35) && b.activate(u, wonder.it, wonder.x, t)) return; }
  }
  if (!c && u.caster) { const plan = bestSpell(b, u); if (plan) { if (plan.moveTo && 'side' in plan.target && cheb(u, plan.target) > 1) stepTowards(b, u, plan.target, 1); if (b.cast(u, plan.sp, plan.target)) return; } }
  const m = u.mon; if (m && breath(b, u, foes)) return;
  if (c && !u.std && u.moved === 0) { const t0 = pickTarget(b, u, foes); if (t0.dr && u.single && b.drBlocked(u, t0, u.single)) { const alt = b.party.inventory.find((it) => it.kind === 'weapon' && proficientWith(c, b.content.weapons[it.baseId], b.content) && drBypassed(t0.dr!.bypass, { enchant: it.enchant ?? 0, dtype: b.content.weapons[it.baseId].dtype, material: it.material }) && (u.single!.ranged ? b.content.weapons[it.baseId].type === 'ranged' : b.content.weapons[it.baseId].type === 'melee')); if (alt) b.switchWeapon(u, alt); } }
  const target = pickTarget(b, u, foes); const ranged = !!u.single?.ranged || (u.atks[0]?.ranged ?? false); const adjacent = foes.some((f) => cheb(u, f) <= u.reach); const caster = !!c && !!castable(c, b.content).length;
  if (ranged) {
    const range = u.single?.range || 8; if (cheb(u, target) <= 1 && !caster && foes.length && u.side === 'foe') { b.attack(u, target); return; }
    if (cheb(u, target) <= range && cheb(u, target) >= 1) { if (adjacent && c && b.fiveStep(u, ...awayStep(b, u, foes))) { /* stepped back */ } b.attack(u, target); return; }
    stepTowards(b, u, target, Math.min(range, 5)); const t2 = pickTarget(b, u, foes); if (cheb(u, t2) <= range) b.attack(u, t2, { single: true }); return;
  }
  if (cheb(u, target) <= u.reach) { b.attack(u, target); return; }
  const dist = cheb(u, target); const canCharge = !u.has_move_penalty && u.moved === 0 && dist >= 2 && dist <= u.speed * 2 + 1 && !!u.single && !u.single.ranged;
  if (canCharge && b.charge(u, target)) return;
  stepTowards(b, u, target, u.reach); const t2 = foes.filter((f) => cheb(u, f) <= u.reach).sort((a, z) => a.hp - z.hp)[0]; if (t2) b.attack(u, t2, { single: true });
}
function finishMove(b: Battle, u: Unit, foes: Unit[]) { if (!foes.length) return; const t = pickTarget(b, u, foes); if (cheb(u, t) > u.reach && !u.single?.ranged) stepTowards(b, u, t, u.reach); }
function awayStep(b: Battle, u: Unit, foes: Unit[]): [number, number] {
  let best: [number, number] = [u.x, u.y]; let bs = -1; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy) continue; const x = u.x + dx, y = u.y + dy; if (x < 0 || y < 0 || x >= b.w || y >= b.h || b.at(x, y) || b.blocked.has(`${x},${y}`)) continue; const s = Math.min(...foes.map((f) => cheb({ x, y }, f))); if (s > bs) { bs = s; best = [x, y]; } } return best;
}
declare module './units' { interface Unit { has_move_penalty?: boolean } }
void expectedFull;
