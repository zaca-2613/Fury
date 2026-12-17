// Balance report for weapon/armor abilities and activated items.
//  - weapon abilities: damage per attack gained against a spread of foes, compared with what the same bonus would add as plain enchantment
//  - armor abilities and activated items: paired party battles (same party, same foes, with and without the item)
import { content, hero, fixture, sample, per } from './items-sim';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { Rng } from '../src/core/rng';
import { gearedParty } from './balance';
import { makeWeapon, makeArmor } from '../src/rules/items';
import { activatedList, makeActivated, makeScroll, usesOf, itemSpellOk, scrollPrice, scrollCl, itemSpellLevel } from '../src/rules/activated';
import { SPELLBOOK } from '../src/rules/spellbook';
import type { Item } from '../src/rules/types';
import { challenge } from '../src/rules/challenge';
import { partyCanHurt } from '../src/rules/dr';
import { levelWealth } from '../src/rules/party';
import { craftableSpecials } from '../src/rules/specials';
import type { Monster } from '../src/content/types';
import type { Party } from '../src/rules/types';

const FOES0 = 0; void FOES0;
const pct = (x: number) => `${Math.round(100 * x)}%`;
/** Foes for the damage comparison: ordinary creatures around CR 6 to 10 without damage reduction or special immunities. */
const FOES = Object.values(content.monsters).filter((m) => m.eligible && m.cr >= 6 && m.cr <= 10 && !m.dr && !m.tags.includes('incorporeal') && m.habitat !== 'water' && m.type !== 'Undead' && m.type !== 'Construct').filter((_, i) => i % 5 === 0).slice(0, 12);
const FOES_ALL = Object.values(content.monsters).filter((m) => m.eligible && m.cr >= 6 && m.cr <= 10 && m.habitat !== 'water').filter((_, i) => i % 5 === 0).slice(0, 16);
const dummy = (m: Monster): Monster => ({ ...m, hp: 100000, dr: m.dr });

import { alignmentsOf } from '../src/rules/specials';
/** Mean damage of a full attack round with a weapon against a set of foes. A killing blow (vorpal, disruption) counts as the foe's whole hit points. */
function dpr(base: string, enchant: number, specials: string[] | undefined, foes: Monster[], n = 500, blur = false): number {
  let tot = 0; for (const f of foes) {
    const c = hero('fighter', 8, (h) => { h.equip.main = makeWeapon(content, base, { enchant, specials }); }); const fx = fixture(c, { ...f, hp: 100000 }); if (blur) fx.tgt.effects.push({ stat: 'miss', amount: 50, rounds: 99, source: 'Blur' });
    for (let i = 0; i < n; i++) { fx.tgt.hp = fx.tgt.hpMax; fx.tgt.dead = false; fx.tgt.down = false; fx.tgt.conds = []; fx.att.hp = fx.att.hpMax; fx.b.log.length = 0; let round = 0;
      for (const a of fx.att.atks) { fx.b.strike(fx.att, fx.tgt, a, {}); if (fx.tgt.dead) break; } round = fx.tgt.dead ? f.hp : fx.tgt.hpMax - fx.tgt.hp; tot += round; }
  }
  return tot / (foes.length * n);
}
const pick = (pred: (m: Monster) => boolean, k = 6) => Object.values(content.monsters).filter((m) => m.eligible && m.cr >= 4 && m.cr <= 12 && pred(m)).filter((_, i) => i % 3 === 0).slice(0, k);
/** The foes a conditional ability is made for. */
function intended(id: string): { foes: Monster[]; blur?: boolean; note: string } | null {
  if (id.startsWith('bane_')) { const f = content.specials[id].fx as { type: string; sub?: string }; return { foes: pick((m) => m.type === f.type && (!f.sub || m.subtypes.includes(f.sub) || alignmentsOf(m).includes(f.sub))), note: f.sub ?? f.type }; }
  const al: Record<string, string> = { holy: 'evil', unholy: 'good', axiomatic: 'chaotic', anarchic: 'lawful' }; if (al[id]) return { foes: pick((m) => alignmentsOf(m).includes(al[id])), note: al[id] };
  if (id === 'disruption') return { foes: pick((m) => m.type === 'Undead' && !m.tags.includes('incorporeal')), note: 'undead' }; if (id === 'ghost_touch') return { foes: pick((m) => m.tags.includes('incorporeal'), 4), note: 'incorporeal' };
  if (id === 'seeking') return { foes: pick(() => true, 6), blur: true, note: 'blurred foes' };
  return null;
}
export function weaponReport() {
  console.log('\n== Weapon abilities: damage per full attack round (level 8 fighter), compared with what the same bonus buys as plain enchantment ==');
  console.log('gain = extra damage per round of "+1 weapon with the ability" over a plain +1; plain = extra damage the same bonus would buy as plain enhancement. value = gain / plain (about 1 means the SRD price is fair). Conditional abilities are measured against their intended foes (and against ordinary foes, "general").');
  const rows: { id: string; eq: number; gain: number; plain: number; ratio: number; gen: number }[] = [];
  for (const d of Object.values(content.specials)) {
    if (!['melee', 'ranged', 'weapon'].includes(d.applies) || d.eq === 0) continue; if (d.id.startsWith('bane_') && !['bane_giant', 'bane_humanoid_orc', 'bane_undead', 'bane_dragon', 'bane_outsider_evil', 'bane_animal'].includes(d.id)) continue;
    const base = d.dtype?.includes('B') ? 'mace_heavy' : d.applies === 'ranged' ? 'longbow' : 'longsword'; if (!craftableSpecials(content, 'weapon', content.weapons[base], 1).some((x) => x.id === d.id)) continue;
    const it = intended(d.id); const foes = it?.foes.length ? it.foes : FOES; const blur = !!it?.blur; const e = Math.min(5, 1 + d.eq);
    const plain1 = dpr(base, 1, undefined, foes, 500, blur); const fancy = dpr(base, 1, [d.id], foes, 500, blur); const plainUp = dpr(base, e, undefined, foes, 500, blur); const gen = dpr(base, 1, [d.id], FOES, 300) - dpr(base, 1, undefined, FOES, 300);
    rows.push({ id: d.id, eq: d.eq, gain: fancy - plain1, plain: plainUp - plain1, ratio: plainUp - plain1 > 0.05 ? (fancy - plain1) / (plainUp - plain1) : NaN, gen });
  }
  for (const r of rows.sort((a, z) => (z.ratio || 0) - (a.ratio || 0))) console.log(`${r.id.padEnd(24)} +${r.eq}  gain ${r.gain.toFixed(2).padStart(6)}  plain ${r.plain.toFixed(2).padStart(6)}  value ${Number.isNaN(r.ratio) ? ' n/a' : r.ratio.toFixed(2)}  (general ${r.gen.toFixed(2)})${r.ratio > 1.7 ? '   <-- strong' : r.ratio < 0.5 ? '   <-- weak' : ''}`);
  return rows;
}

// ---------------------------------------------------------------- paired party battles
function wealthLevel(price: number): number { for (let L = 3; L <= 18; L++) if (price <= 0.3 * levelWealth(content, L)) return L; return 18; }
interface Outcome { win: number; hurt: number; rounds: number; n: number }
const pool = Object.values(content.monsters).filter((m) => m.eligible && m.habitat !== 'water' && !m.tags.includes('boss'));
function foesFor(level: number, rng: Rng, party: Party): Monster[] {
  const levels = party.members.map((m) => m.level); const cand = pool.filter((m) => Math.abs(m.cr - level) <= 3 && partyCanHurt(party, m, content)); let best: { m: Monster; n: number; err: number } | null = null;
  for (let k = 0; k < 40; k++) { const m = rng.pick(cand); for (let n = 1; n <= 6; n++) { const err = Math.abs(Math.log(challenge(Array(n).fill(m), levels).ratio / +(process.env.RATIO ?? 2))); if (!best || err < best.err) best = { m, n, err }; } } return Array(best!.n).fill(best!.m);
}
function battle(party: Party, foes: Monster[], level: number, seed: number) {
  const b = new Battle(content, party, foes, 'plains', new Rng(seed), level); let g = 3000; while (!b.over && g-- > 0 && b.round < 40) { const u = b.current!; b.startTurn(u); if (!u.down && !b.over) aiTurn(b, u); b.endTurn(); }
  const hp = b.units.filter((u) => u.char); return { win: b.over === 'party', hurt: 1 - hp.reduce((s, u) => s + Math.max(0, u.hp), 0) / hp.reduce((s, u) => s + u.hpMax, 0), rounds: b.round };
}
/** Same party and foes with and without the change. */
export function paired(level: number, change: (p: Party) => void, trials: number, seed = 1): { base: Outcome; with: Outcome } {
  const a: Outcome = { win: 0, hurt: 0, rounds: 0, n: 0 }, w: Outcome = { win: 0, hurt: 0, rounds: 0, n: 0 };
  for (let t = 0; t < trials; t++) {
    const rng = new Rng(seed * 1000 + t); const p0 = gearedParty(level, seed * 77 + t * 13 + level); const foes = foesFor(level, rng, p0); const r0 = battle(p0, foes, level, t + 5);
    const p1 = gearedParty(level, seed * 77 + t * 13 + level); change(p1); const r1 = battle(p1, foes, level, t + 5);
    a.win += +r0.win; a.hurt += r0.hurt; a.rounds += r0.rounds; w.win += +r1.win; w.hurt += r1.hurt; w.rounds += r1.rounds; a.n = w.n = a.n + 1;
  }
  for (const o of [a, w]) { o.win /= o.n; o.hurt /= o.n; o.rounds /= o.n; } return { base: a, with: w };
}
const fmt = (o: Outcome) => `win ${pct(o.win).padStart(4)} hurt ${pct(o.hurt).padStart(4)} rounds ${o.rounds.toFixed(1)}`;
const TRIALS = +(process.env.TRIALS ?? 14);
export function armorReport() {
  console.log('\n== Armor and shield abilities: paired battles (the party fighter, cleric and ranger wear the armor) ==');
  const ids = ['fortification_light', 'fortification_moderate', 'fortification_heavy', 'spell_resistance_13', 'spell_resistance_15', 'spell_resistance_17', 'spell_resistance_19', 'invulnerability', 'fire_resistance', 'fire_resistance_improved', 'cold_resistance', 'acid_resistance', 'electricity_resistance', 'sonic_resistance', 'arrow_deflection'];
  for (const id of ids) { const d = content.specials[id]; const L = 10;
    const r = paired(L, (p) => { for (const m of p.members.filter((x) => ['fighter', 'cleric', 'ranger'].includes(x.classId))) { const shield = d.applies === 'shield'; const old = shield ? m.equip.off : m.equip.torso; if (shield) m.equip.off = makeArmor(content, 'shield_heavy_steel', { enchant: 2, specials: [id] }); else if (old) m.equip.torso = makeArmor(content, old.baseId, { enchant: Math.max(1, old.enchant ?? 0), specials: [id] }); } }, TRIALS, 3);
    const up = Math.max(1, Math.min(4, Math.round(d.eq ? d.eq : Math.sqrt(1 + (d.flat ?? 0) / 1000) - 1))); const ref = paired(L, (p) => { for (const m of p.members.filter((x) => ['fighter', 'cleric', 'ranger'].includes(x.classId))) { const t = m.equip.torso; if (t) m.equip.torso = makeArmor(content, t.baseId, { enchant: Math.min(5, (t.enchant ?? 0) + up) }); } }, TRIALS, 3);
    console.log(`${id.padEnd(26)} cost +${d.eq || (d.flat ?? 0) + 'gp'}  ${fmt(r.base)}  ->  ${fmt(r.with)}   hurt ${((r.with.hurt - r.base.hurt) * 100).toFixed(0)} pts, win ${((r.with.win - r.base.win) * 100).toFixed(0)}   | plain +${up} armor instead: hurt ${((ref.with.hurt - ref.base.hurt) * 100).toFixed(0)} pts, win ${((ref.with.win - ref.base.win) * 100).toFixed(0)}`); }
}
export function activatedReport() {
  console.log('\n== Wands, staffs and rods: paired battles at the level where the item is affordable, compared with spending the same gold on a plain weapon enchantment ==');
  const rows: { id: string; price: number; L: number; dHurt: number; dWin: number; refHurt: number }[] = [];
  const only = process.env.FORM?.split(','); for (const d of activatedList(content).filter((x) => !only || only.includes(x.form))) {
    const L = wealthLevel(d.price); const ench = Math.max(1, Math.min(5, Math.round(Math.sqrt(d.price / 2000))));
    const withItem = (p: Party) => { const it = makeActivated(content, d, d.charges ?? 50); if (it.kind === 'weapon') { const f = p.members.find((m) => m.classId === 'fighter')!; if (f.equip.main) p.inventory.push(f.equip.main); f.equip.main = it; } else p.inventory.push(it); const r = p.members.find((m) => m.classId === 'rogue'); if (r) { r.skills.use_magic_device = r.level + 3; r.abilities.cha = 16; } };
    const withRef = (p: Party) => { const f = p.members.find((m) => m.classId === 'fighter')!; f.equip.main = makeWeapon(content, f.equip.main?.kind === 'weapon' ? f.equip.main.baseId : 'longsword', { enchant: Math.max(ench, f.equip.main?.enchant ?? 0) }); };
    const a = paired(L, withItem, TRIALS, 5); const r = paired(L, withRef, TRIALS, 5); rows.push({ id: d.id, price: d.price, L, dHurt: a.base.hurt - a.with.hurt, dWin: a.with.win - a.base.win, refHurt: r.base.hurt - r.with.hurt });
  }
  console.log('hurt reduction = how much less of the party\'s health the fight cost (points); ref = the same gold as a plain +N weapon on the fighter');
  for (const r of rows.sort((a, z) => a.price - z.price)) console.log(`${r.id.padEnd(34)} ${String(r.price).padStart(7)} gp  L${String(r.L).padEnd(2)}  item ${(r.dHurt * 100).toFixed(1).padStart(5)} pts   plain weapon ${(r.refHurt * 100).toFixed(1).padStart(5)} pts   win ${r.dWin >= 0 ? '+' : ''}${(r.dWin * 100).toFixed(0)}`);
  return rows;
}
/** What one use of a spell from an item does, measured in a small fight: damage to three foes, hit points restored, foes put out of the fight (held, asleep, stunned ...), allies helped. */
function perUse(it: Item, key: string, trials = 160) {
  let dmg = 0, heal = 0, ctl = 0, buff = 0; const OFF = ['held', 'sleep', 'stunned', 'dazed', 'charmed', 'frightened', 'confused', 'blind', 'entangled', 'nauseated', 'slowed', 'prone'];
  for (let t = 0; t < trials; t++) {
    const sp = it.act!.spell ?? ''; const cls = content.spells[sp]?.levels.cleric !== undefined && content.spells[sp]?.levels.wizard === undefined ? 'cleric' : 'wizard'; const c = hero(cls, 12); c.abilities.cha = 18; c.skills.use_magic_device = 20; const b2 = hero('fighter', 8); b2.hp = 1; const party: Party = { members: [c, b2], gold: 0, inventory: [], rations: 0 };
    const copy: Item = JSON.parse(JSON.stringify(it)); if (copy.kind === 'weapon') c.equip.main = copy; else party.inventory.push(copy); const foe: Monster = { ...content.monsters.ogre, hp: 100000, saves: { fort: 6, ref: 3, will: 3 } }; const fx = fixture(c, [foe, foe, foe], party); const ally = fx.b.units.find((u) => u.char === b2)!; ally.x = 4; ally.y = 5; ally.hp = 1; const foes = fx.b.units.filter((u) => u.side === 'foe'); foes.forEach((f, i) => { f.x = 9; f.y = 4 + i; f.fort = 6; f.ref = 3; f.will = 3; f.sr = 0; f.hp = f.hpMax = 100000; });
    const use = usesOf(content, c, copy).find((x) => x.key === key); if (!use) return null; const kind = fx.b.spellTargetKind(content.spells[use.spell ?? ''] ?? content.spells.fireball); const tg = kind === 'ally' ? ally : kind === 'self' || kind === 'allies' ? undefined : foes[1];
    const eHp = foes.reduce((s2, f) => s2 + f.hp, 0); fx.b.activate(fx.att, copy, use, tg);
    dmg += eHp - foes.reduce((s2, f) => s2 + f.hp, 0); heal += ally.hp - 1; ctl += foes.filter((f) => f.conds.some((x) => OFF.includes(x.id))).length; buff += fx.b.units.filter((u) => u.side === 'party').filter((u) => u.effects.length || u.temp).length + foes.filter((f) => f.effects.length).length;
  }
  return { dmg: dmg / trials, heal: heal / trials, ctl: ctl / trials, buff: buff / trials };
}
const REF_POTION = 50 / 5.5; // gp per hit point of a potion of cure light wounds
/** gp per charge against what a charge does. Reference: a potion of cure light wounds costs 9 gp per hit point healed; alchemist's fire about 6 gp per point of damage. */
export function microReport() {
  console.log("\n== Cost per use against effect per use (one hero, three foes, a wounded ally) ==");
  console.log("healing: gp per hit point restored (potion of cure light wounds = " + REF_POTION.toFixed(1) + ", alchemist's fire 5.7 gp per damage); damage: gp per point of damage; control: gp per foe put out of the fight");
  const rows: string[] = [];
  for (const d of activatedList(content).filter((x) => x.form !== 'rod')) {
    const it = makeActivated(content, d, d.charges ?? 50); const perCharge = d.price / (d.charges ?? 50);
    for (const u of usesOf(content, undefined, it)) { if (u.kind !== 'spell' || !u.spell || !SPELLBOOK[u.spell]) continue; const m = perUse(it, u.key); if (!m) continue; const gp = perCharge * u.cost; const eff = SPELLBOOK[u.spell].k;
      const val = eff === 'heal' ? (m.heal > 0 ? `${(gp / m.heal).toFixed(1)} gp/hp healed (${m.heal.toFixed(0)} hp)` : 'no healing') : eff === 'dmg' || eff === 'kill' ? (m.dmg > 0 ? `${(gp / m.dmg).toFixed(1)} gp/damage (${m.dmg.toFixed(0)} dmg)` : 'no damage') : eff === 'cond' || eff === 'debuff' ? `${m.ctl > 0.01 ? (gp / m.ctl).toFixed(0) + ' gp per foe disabled' : 'rarely disables'} (${m.ctl.toFixed(2)} foes)` : `${m.buff.toFixed(1)} units buffed`;
      rows.push(`${d.id.padEnd(34)} ${u.label.padEnd(20)} ${gp.toFixed(0).padStart(5)} gp/use  ${val}`); } }
  console.log(rows.join('\n'));
  console.log("\nscrolls (spell level x caster level x 25 gp, one use):"); const sr: string[] = [];
  for (const id of ['magic_missile', 'burning_hands', 'sleep', 'cure_light_wounds', 'cure_moderate_wounds', 'cure_serious_wounds', 'cure_critical_wounds', 'fireball', 'lightning_bolt', 'hold_person', 'cone_of_cold', 'chain_lightning', 'heal', 'disintegrate', 'finger_of_death', 'meteor_swarm']) { const sc = makeScroll(content, id, id.startsWith('cure') || id === 'heal' || id === 'hold_person' && false ? 'divine' : 'arcane') ?? makeScroll(content, id, 'divine'); if (!sc) continue; const m = perUse(sc, 'cast', 80); if (!m) continue; const eff = SPELLBOOK[id].k; sr.push(`${sc.name.padEnd(30)} level ${sc.act!.level} cl ${sc.act!.cl}  ${sc.value} gp   dmg ${m.dmg.toFixed(0)} heal ${m.heal.toFixed(0)} foes disabled ${m.ctl.toFixed(2)}  ${eff === 'dmg' && m.dmg ? (sc.value / m.dmg).toFixed(1) + ' gp/damage' : eff === 'heal' && m.heal ? (sc.value / m.heal).toFixed(1) + ' gp/hp' : ''}`); }
  console.log(sr.join('\n'));
}
void itemSpellOk; void scrollPrice; void scrollCl; void itemSpellLevel;
/** More trials on a few representative items, at one party level, so the difference is bigger than the noise. */
export function representativeReport() {
  const L = +(process.env.LEVEL ?? 9); const T = +(process.env.TRIALS ?? 40); console.log(`\n== Representative items at party level ${L}: ${T} paired battles each (EL = level + 2). "hurt" = share of the party's health lost; win = chance to win ==`);
  const give = (id: string, charges?: number) => (p: Party) => { const d = content.activated[id]; const it = makeActivated(content, d, charges ?? d.charges); if (it.kind === 'weapon') { const f = p.members.find((m) => m.classId === 'fighter')!; if (f.equip.main) p.inventory.push(f.equip.main); f.equip.main = it; } else p.inventory.push(it); const r = p.members.find((m) => m.classId === 'rogue'); if (r && !['rod_flailing', 'rod_alertness', 'rod_withering', 'rod_thunder_and_lightning'].includes(id)) { r.skills.use_magic_device = r.level + 3; r.abilities.cha = 16; } };
  const weapon = (specials: string[], enchant = 1) => (p: Party) => { const f = p.members.find((m) => m.classId === 'fighter')!; f.equip.main = makeWeapon(content, f.equip.main?.kind === 'weapon' ? f.equip.main.baseId : 'longsword', { enchant: Math.max(enchant, f.equip.main?.enchant ?? 0), specials }); };
  const plain = (e: number) => weapon([], e);
  const list: [string, (p: Party) => void][] = [['plain +1 weapon (reference)', plain(1)], ['plain +3 weapon (reference)', plain(3)], ['flaming weapon', weapon(['flaming'])], ['keen weapon', weapon(['keen'])], ['speed weapon', weapon(['speed'], 1)], ['holy weapon (+2)', weapon(['holy'], 2)], ['vorpal weapon (+5)', weapon(['vorpal'], 1)],
    ['wand of cure light wounds', give('wand_cure_light_wounds')], ['wand of fireball (5th)', give('wand_fireball_cl5')], ['wand of hold person', give('wand_hold_person')], ['wand of magic missile (9th)', give('wand_magic_missile_cl9')], ['staff of fire', give('staff_fire')], ['staff of healing', give('staff_healing')], ['rod of metamagic, maximize (lesser)', give('rod_metamagic_maximize_lesser')], ['rod of metamagic, quicken (lesser)', give('rod_metamagic_quicken_lesser')], ['rod of flailing', give('rod_flailing')], ['rod of thunder and lightning', give('rod_thunder_and_lightning')], ['rod of wonder', give('rod_wonder')]];
  for (const [name, change] of list) { const r = paired(L, change, T, 9); console.log(`${name.padEnd(38)} hurt ${pct(r.base.hurt)} -> ${pct(r.with.hurt)} (${((r.with.hurt - r.base.hurt) * 100).toFixed(1)} pts)   win ${pct(r.base.win)} -> ${pct(r.with.win)}   rounds ${r.base.rounds.toFixed(1)} -> ${r.with.rounds.toFixed(1)}`); }
}
export function balanceReport() { const what = process.env.WHAT ?? 'all'; if (what === 'all' || what === 'weapons') weaponReport(); if (what === 'all' || what === 'armor') armorReport(); if (what === 'all' || what === 'activated') activatedReport(); if (what === 'all' || what === 'micro') microReport(); if (what === 'all' || what === 'rep') representativeReport(); }
void aiTurn;
if (process.argv[1]?.endsWith('items-balance.ts')) balanceReport();
