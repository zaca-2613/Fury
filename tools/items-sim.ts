// Combat simulations for weapon and armor special abilities and for activated items (scrolls, wands, staffs, rods).
//   npm run items            functional checks of every ability and every item   (the balance report is `npm run items:balance`, tools/items-balance.ts)
import { loadNodeContent } from './nodeContent';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { Rng } from '../src/core/rng';
import { autoCharacter, makeParty, STANDARD_PARTY } from '../src/rules/party';
import { charAttacks, type Atk, type Unit } from '../src/rules/units';
import { castable, derive, skillBonus, setLevel } from '../src/rules/character';
import { makeArmor, makeWeapon } from '../src/rules/items';
import { activatedList, available, eligibility, makeActivated, makeScroll, itemSpellOk, restItems, usesOf, usesLeft, type Use } from '../src/rules/activated';
import { SPELLBOOK } from '../src/rules/spellbook';
import { craftableSpecials, fxOf } from '../src/rules/specials';
import type { Character, Item, Party } from '../src/rules/types';
import type { Monster, SpecialDef } from '../src/content/types';

const content = loadNodeContent(); let fails = 0; let checks = 0; const mode = process.argv[2] ?? 'all';
const ok = (c: boolean, m: string) => { checks++; if (!c) { fails++; console.log(`FAIL  ${m}`); } else if (process.env.VERBOSE) console.log(`pass  ${m}`); };
const near = (a: number, b: number, tol: number, m: string) => ok(Math.abs(a - b) <= tol, `${m}: ${a.toFixed(2)} (expected ${b.toFixed(2)} ±${tol})`);
const mons = Object.values(content.monsters);
const find = (pred: (m: Monster) => boolean, label: string): Monster => { const m = mons.find(pred); if (!m) throw new Error('no test monster: ' + label); return m; };
const OGRE = content.monsters.ogre; const TROLL = content.monsters.troll;
const WRAITH = content.monsters.wraith; const FIRE_EL = content.monsters.fire_elemental_large; const ARCHON = content.monsters.hound_archon;
const SKELETON = find((m) => m.type === 'Undead' && !m.tags.includes('incorporeal') && m.cr >= 1 && m.cr <= 4 && !m.dr?.bypass.includes('silver'), 'undead');
const COLD_EL = find((m) => m.immune.includes('cold') || m.subtypes.includes('cold'), 'cold immune'); const ELEC_EL = find((m) => m.immune.includes('electricity') || m.subtypes.includes('electricity'), 'electricity immune');
const GOLEM = find((m) => m.type === 'Construct' && m.cr >= 4 && m.cr <= 9, 'construct'); const DRAGON = content.monsters.black_dragon_young; const IMP = content.monsters.imp; const ORC = content.monsters.orc;
const DUMMY: Monster = { ...OGRE, id: 'dummy', hp: 400, abilities: { ...OGRE.abilities }, attack: [], fullAttack: [] };
const withHp = (m: Monster, hp = 100000): Monster => ({ ...m, hp, attack: m.attack, fullAttack: m.fullAttack });

let seed = 100; let cid = 1;
/** A hero with fixed stats (a level 8 fighter), whatever is put in hand. */
function hero(cls = 'fighter', level = 8, equip?: (c: Character) => void): Character {
  const c = autoCharacter(content, new Rng(7), { name: 'Hero', classId: cls, raceId: 'human', level, id: 'h' + cid++ }); c.equip = {};
  c.abilities = { str: 16, dex: 14, con: 14, int: cls === 'wizard' ? 18 : 10, wis: cls === 'cleric' ? 16 : 10, cha: cls === 'rogue' || cls === 'bard' ? 14 : 10 }; equip?.(c); c.hp = derive(c, content).hpMax; return c;
}
interface Fx { b: Battle; att: Unit; tgt: Unit; party: Party }
function fixture(c: Character, foe: Monster | Monster[], party?: Party): Fx {
  const p: Party = party ?? { members: [c], gold: 0, inventory: [], rations: 0 }; const foes = Array.isArray(foe) ? foe : [foe]; const b = new Battle(content, p, foes, 'plains', new Rng(seed++), c.level);
  const att = b.units.find((u) => u.char === c)!; const tgt = b.units.find((u) => u.side === 'foe')!; for (const u of b.units) { u.x = 0; u.y = 0; } att.x = 5; att.y = 5; foes.forEach((_, i) => { const f = b.units.filter((u) => u.side === 'foe')[i]; f.x = 6; f.y = 5 + i; }); return { b, att, tgt, party: p };
}
interface Stat { n: number; hits: number; crits: number; dmg: number; critDmg: number; plainDmg: number; kills: number; selfDmg: number; strDmg: number }
/** Strike a dummy many times with one attack and add it up. */
function sample(fx: Fx, n = 4000, pick: (u: Unit) => Atk = (u) => u.single!, keepRes = false): Stat {
  const s: Stat = { n, hits: 0, crits: 0, dmg: 0, critDmg: 0, plainDmg: 0, kills: 0, selfDmg: 0, strDmg: 0 }; const { b, att, tgt } = fx; const a = pick(att); const hp = tgt.hpMax;
  for (let i = 0; i < n; i++) {
    tgt.hp = hp; tgt.dead = false; tgt.down = false; tgt.conds = []; if (!keepRes) tgt.res = {}; att.hp = att.hpMax; att.dead = false; att.down = false; att.hidden = false; att.hits = 0; b.log.length = 0; b.over = null; b.round = 1 + (i % 3);
    const r = b.strike(att, tgt, a, {}); const lost = tgt.dead ? r.dmg : hp - tgt.hp; if (r.hit) { s.hits++; s.dmg += lost; if (r.crit) { s.crits++; s.critDmg += lost; } else s.plainDmg += lost; if (tgt.dead || tgt.hp <= -10 || (tgt.hp <= 0 && !tgt.char)) s.kills++; }
    s.selfDmg += att.hpMax - att.hp; s.strDmg += tgt.res.strDmg ?? 0;
  }
  return s;
}
const per = (s: Stat) => s.dmg / s.n; const hitRate = (s: Stat) => s.hits / s.n; const critRate = (s: Stat) => (s.hits ? s.crits / s.hits : 0); const plainMean = (s: Stat) => (s.hits - s.crits ? s.plainDmg / (s.hits - s.crits) : 0); const critMean = (s: Stat) => (s.crits ? s.critDmg / s.crits : 0);
const weaponHero = (base: string, enchant: number, specials?: string[], cls = 'fighter') => hero(cls, 8, (c) => { c.equip.main = makeWeapon(content, base, { enchant, specials }); });
const duel = (foe: Monster, base: string, specials: string[], enchant = 1, n = 4000, keep = false) => { const a = sample(fixture(weaponHero(base, enchant), foe), n, undefined, keep); const b = sample(fixture(weaponHero(base, enchant, specials), foe), n, undefined, keep); return { plain: a, fancy: b, delta: per(b) - per(a), perHit: b.hits ? (b.dmg - (a.dmg / a.hits) * b.hits) / b.hits : 0 }; };
const special = (id: string) => { const d = content.specials[id]; if (!d) throw new Error('no special ' + id); return d; };

// =================================================================== weapon abilities
function weaponChecks() {
  console.log('-- weapon abilities --');
  const hitMean = (r: ReturnType<typeof duel>) => (r.fancy.hits ? (r.fancy.dmg - (r.plain.dmg / r.plain.hits) * r.fancy.hits) / r.fancy.hits : 0);
  for (const [id, imm] of [['flaming', FIRE_EL], ['frost', COLD_EL], ['shock', ELEC_EL]] as [string, Monster][]) {
    const r = duel(OGRE, 'longsword', [id]); near(r.fancy.plainDmg / Math.max(1, r.fancy.hits - r.fancy.crits) - r.plain.plainDmg / Math.max(1, r.plain.hits - r.plain.crits), 3.5, 0.35, `${id}: +1d6 on an ordinary hit`);
    const z = duel(imm, 'longsword', [id]); near(z.fancy.plainDmg / Math.max(1, z.fancy.hits - z.fancy.crits) - z.plain.plainDmg / Math.max(1, z.plain.hits - z.plain.crits), 0, 0.35, `${id}: nothing against ${imm.name} (immune)`);
  }
  for (const [id, mx] of [['flaming_burst', 'fire'], ['icy_burst', 'cold'], ['shocking_burst', 'electricity']] as [string, string][]) {
    const r = duel(OGRE, 'longsword', [id], 1, 12000); const d1 = plainMean(r.fancy) - plainMean(r.plain); const d2 = critMean(r.fancy) - critMean(r.plain);
    near(d1, 3.5, 0.4, `${id}: +1d6 ${mx} on an ordinary hit`); near(d2, 3.5 + 5.5, 1.3, `${id}: +1d6 and +1d10 on a critical hit (x2)`);
  }
  { const r = duel(OGRE, 'longsword', ['thundering'], 1, 12000); near(plainMean(r.fancy) - plainMean(r.plain), 0, 0.4, 'thundering: nothing on an ordinary hit'); near(critMean(r.fancy) - critMean(r.plain), 4.5, 1.3, 'thundering: +1d8 sonic on a critical hit'); }
  { const r = duel(OGRE, 'longsword', ['keen'], 1, 12000); ok(critRate(r.fancy) > critRate(r.plain) * 1.6 && critRate(r.fancy) < critRate(r.plain) * 2.4, `keen: critical rate ${(critRate(r.plain) * 100).toFixed(0)}% -> ${(critRate(r.fancy) * 100).toFixed(0)}% of hits (threat range doubles, 19-20 to 17-20)`); }
  { const plainAtk = charAttacks(weaponHero('longbow', 1), content).single; const dist = charAttacks(weaponHero('longbow', 1, ['distance']), content).single; ok(dist.range === plainAtk.range * 2, `distance: range ${plainAtk.range} -> ${dist.range} squares`); }
  { const p = charAttacks(weaponHero('longsword', 1), content); const f = charAttacks(weaponHero('longsword', 1, ['speed']), content); ok(f.atks.length === p.atks.length + 1 && f.atks[0].bonus === f.atks[1].bonus, `speed: ${p.atks.length} -> ${f.atks.length} attacks, the extra at full bonus`); }
  // bane against its foe and against another
  for (const [id, foe, other] of [['bane_giant', OGRE, ORC], ['bane_undead', SKELETON, OGRE], ['bane_dragon', DRAGON, OGRE], ['bane_elemental', FIRE_EL, OGRE], ['bane_outsider_evil', IMP, OGRE], ['bane_humanoid_orc', ORC, OGRE]] as [string, Monster, Monster][]) {
    const r = duel(foe, 'longsword', [id], 1, 4000); const dm = hitMean(r); ok(dm > 7 && dm < 12.5, `${id}: +2d6 and +2 enchantment against ${foe.name} (extra per hit ${dm.toFixed(1)})`);
    const o = duel(other, 'longsword', [id], 1, 4000); ok(Math.abs(hitMean(o)) < 0.7 && Math.abs(hitRate(o.fancy) - hitRate(o.plain)) < 0.03, `${id}: nothing against ${other.name} (extra ${hitMean(o).toFixed(2)})`);
  }
  // alignment
  const noDr = (m: Monster): Monster => ({ ...m, dr: null }); for (const [id, foe, other, vs] of [['holy', ORC, noDr(ARCHON), 'evil'], ['unholy', noDr(ARCHON), ORC, 'good'], ['axiomatic', ORC, noDr(ARCHON), 'chaotic'], ['anarchic', noDr(ARCHON), ORC, 'lawful']] as [string, Monster, Monster, string][]) {
    const r = duel(foe, 'longsword', [id], 2, 4000); near(hitMean(r), 7, 0.9, `${id}: +2d6 against ${vs} ${foe.name}`); const o = duel(other, 'longsword', [id], 2, 4000); near(hitMean(o), 0, 0.7, `${id}: nothing against ${other.name}`);
  }
  { // holy beats damage reduction /good, a plain +5 weapon does not; unholy beats /evil
    const dr = (m: Monster, bypass: string): Monster => ({ ...m, dr: { amount: 10, bypass }, hp: 100000 });
    const hit = (specials: string[] | undefined, bypass: string) => sample(fixture(weaponHero('longsword', specials ? 2 : 5, specials), dr(OGRE, bypass)), 2500); const mean = (s: Stat) => (s.hits ? s.dmg / s.hits : 0);
    ok(mean(hit(undefined, 'good')) < mean(hit(['holy'], 'good')) - 5, `holy: gets through DR 10/good (+5 plain weapon does not): ${mean(hit(undefined, 'good')).toFixed(1)} vs ${mean(hit(['holy'], 'good')).toFixed(1)} per hit`);
    ok(mean(hit(undefined, 'evil')) < mean(hit(['unholy'], 'evil')) - 5, 'unholy: gets through DR 10/evil'); ok(mean(hit(undefined, 'lawful')) < mean(hit(['axiomatic'], 'lawful')) - 5, 'axiomatic: gets through DR 10/lawful'); ok(mean(hit(undefined, 'chaotic')) < mean(hit(['anarchic'], 'chaotic')) - 5, 'anarchic: gets through DR 10/chaotic');
    ok(mean(hit(undefined, 'cold iron or good')) < mean(hit(['holy'], 'cold iron or good')) - 5, 'DR "cold iron or good": holy works as the alternative');
  }
  { const r = duel(OGRE, 'longsword', ['vicious'], 1, 5000); near(hitMean(r), 7, 0.9, 'vicious: +2d6 to the target'); near(r.fancy.selfDmg / Math.max(1, r.fancy.hits), 3.5, 0.5, 'vicious: 1d6 back to the wielder per hit'); }
  { const r = duel(withHp(OGRE, 100000), 'mace_heavy', ['wounding'], 2, 6000, true); const per2 = hitMean(r); near(per2, OGRE.hd / 2, 1.2, `wounding: every second hit drains a point of Constitution (about ${OGRE.hd}/2 hp per hit on a ${OGRE.hd} HD creature)`); const u = duel(withHp(GOLEM), 'mace_heavy', ['wounding'], 2, 3000, true); near(hitMean(u), 0, 0.7, 'wounding: constructs are immune'); }
  { const weak: Monster = { ...withHp(SKELETON), saves: { ...SKELETON.saves, will: 0 } }; const r = duel(weak, 'mace_heavy', ['disruption'], 2, 1500); const kr = r.fancy.kills / Math.max(1, r.fancy.hits); ok(kr > 0.58 && kr < 0.75, `disruption: ${(100 * kr).toFixed(0)}% of hits destroy a Will +0 undead (fails DC 14 on 1-13: 65%)`); const o = duel(OGRE, 'mace_heavy', ['disruption'], 2, 800); near(hitMean(o), 0, 0.7, 'disruption: nothing extra against the living'); }
  { const r = duel(withHp(OGRE), 'longsword', ['vorpal'], 5, 20000); const o = r.plain; ok(r.fancy.kills > 500 && r.fancy.kills < 1300, `vorpal: ${r.fancy.kills} heads severed in ${r.fancy.n} blows (a confirmed natural 20, about 5% of attacks times the hit chance)`); ok(o.kills === 0, 'vorpal: a plain weapon never beheads'); const u = duel(withHp(SKELETON), 'longsword', ['vorpal'], 5, 8000); ok(u.fancy.kills === 0, 'vorpal: undead are not beheaded'); }
  { const r = duel(withHp(GOLEM, 100000), 'longsword', ['brilliant_energy'], 1, 2000); near(r.fancy.dmg, 0, 1, `brilliant energy: cannot harm ${GOLEM.name} (a construct)`);
    const heavy: Monster = { ...OGRE, id: 'armored', ac: 28, touch: 10, flat: 27, natural: 14, hp: 100000 }; const a = sample(fixture(weaponHero('longsword', 1), heavy), 5000); const c = sample(fixture(weaponHero('longsword', 1, ['brilliant_energy']), heavy), 5000); ok(hitRate(c) > hitRate(a) + 0.3, `brilliant energy: ignores armor (hit rate against AC 28 / touch 10: ${(100 * hitRate(a)).toFixed(0)}% -> ${(100 * hitRate(c)).toFixed(0)}%)`); }
  { const g = withHp(WRAITH, 100000); const a = sample(fixture(weaponHero('longsword', 1), g), 5000); const c = sample(fixture(weaponHero('longsword', 1, ['ghost_touch']), g), 5000); ok(per(c) > per(a) * 1.7 && per(c) < per(a) * 2.4, `ghost touch: no 50% miss against a ${WRAITH.name}: ${per(a).toFixed(1)} -> ${per(c).toFixed(1)} damage per attack`); }
  { const blur = (fx: Fx) => { fx.tgt.effects.push({ stat: 'miss', amount: 50, rounds: 99, source: 'Blur' }); return fx; }; const a = sample(blur(fixture(weaponHero('longbow', 1), withHp(OGRE))), 5000); const c = sample(blur(fixture(weaponHero('longbow', 1, ['seeking']), withHp(OGRE))), 5000); ok(per(c) > per(a) * 1.6, `seeking: ignores a 50% concealment miss chance: ${per(a).toFixed(1)} -> ${per(c).toFixed(1)}`); }
  { // defending: with two foes on the wielder, the enchantment moves to AC
    const c = weaponHero('longsword', 3, ['defending']); const fx = fixture(c, [withHp(OGRE), withHp(OGRE)]); for (const f of fx.b.units.filter((u) => u.side === 'foe')) { f.x = 6; } fx.b.units.filter((u) => u.side === 'foe').forEach((f, i) => { f.y = 4 + 2 * i; }); const ac0 = fx.b.acOf(fx.att, { melee: true }); fx.b.startTurn(fx.att);
    ok(fx.att.defXfer === 3 && fx.b.acOf(fx.att, { melee: true }) === ac0 + 3, `defending: +3 enchantment moves into AC when two foes are on the wielder (AC ${ac0} -> ${fx.b.acOf(fx.att, { melee: true })})`); const solo = fixture(weaponHero('longsword', 3, ['defending']), withHp(OGRE)); solo.b.startTurn(solo.att); ok(!solo.att.defXfer, 'defending: not used when fresh and facing one foe'); }
  { // mighty cleaving: extra cleave with the feat
    const feats = (c: Character) => { c.feats.push('cleave'); return c; }; const run = (specials?: string[]) => { let kills = 0; for (let t = 0; t < 40; t++) { const c = feats(weaponHero('greataxe', 1, specials)); const mob = Array(6).fill(ORC).map((m, i) => ({ ...m, id: 'orc' + i, hp: 1 })); const fx = fixture(c, mob); const foes = fx.b.units.filter((u) => u.side === 'foe'); foes.forEach((f, i) => { f.x = 6; f.y = 3 + i; f.ac = 5; f.hp = 1; }); fx.att.x = 5; fx.att.y = 4; fx.b.startTurn(fx.att); fx.att.moved = 0; fx.att.std = false; fx.att.full = false; fx.b.attack(fx.att, foes[1], { single: true }); kills += foes.filter((f) => f.dead || f.down).length; } return kills; };
    const a = run(), c = run(['mighty_cleaving']); ok(c > a, `mighty cleaving: more kills in a crowd with Cleave (${a} -> ${c} over 40 trials)`); }
  { // withering rod: no hp damage, saps Strength and Constitution
    const rod = makeActivated(content, content.activated.rod_withering); const c = hero('fighter', 8, (h) => { h.equip.main = rod; }); const fx = fixture(c, withHp(OGRE)); const s = sample(fx, 3000); { let direct = 0; const f2 = fixture(hero('fighter', 8, (h) => { h.equip.main = makeActivated(content, content.activated.rod_withering); }), withHp(OGRE)); for (let i = 0; i < 400; i++) { f2.tgt.hp = f2.tgt.hpMax; direct += f2.b.strike(f2.att, f2.tgt, f2.att.single!).dmg; } ok(direct === 0, 'rod of withering: no hit point damage from the blow itself'); } ok(s.dmg > 0, 'rod of withering: Constitution damage costs hit points over time'); ok(s.strDmg > 100, `rod of withering: Strength damage dealt (${s.strDmg} points in ${s.n} touches)`); }
  // every ability: the weapon it can go on, and that every ability's weapon builds and strikes without errors
  let built = 0; for (const d of Object.values(content.specials)) for (const w of ['longsword', 'mace_heavy', 'longbow', 'dagger', 'greataxe']) { const base = content.weapons[w]; if (!craftableSpecials(content, 'weapon', base, 1).some((x) => x.id === d.id)) continue; const c = weaponHero(w, 1, [d.id]); const fx = fixture(c, OGRE); sample(fx, 20); built++; }
  ok(built > 80, `every weapon ability builds and strikes (${built} combinations)`);
}

// =================================================================== armor abilities
const armorHero = (base: string, enchant: number, specials?: string[], shield?: { base: string; specials?: string[] }) => hero('fighter', 8, (c) => { c.equip.torso = makeArmor(content, base, { enchant, specials }); if (shield) c.equip.off = makeArmor(content, shield.base, { enchant, specials: shield.specials }); c.equip.main = makeWeapon(content, 'longsword', {}); });
function armorChecks() {
  console.log('-- armor and shield abilities --');
  const hitter = (m: Monster) => withHp({ ...m }, 100000);
  for (const [id, pct] of [['fortification_light', 25], ['fortification_moderate', 75], ['fortification_heavy', 100]] as [string, number][]) {
    const attacker = weaponHero('longsword', 1, undefined); const crits = (specials?: string[]) => { let c = 0, h = 0; for (let t = 0; t < 1; t++) { const def = armorHero('breastplate', 1, specials); const fx = fixture(def, hitter(OGRE)); const b = fx.b; const foe = fx.tgt; const a = foe.single!; const dummy = fx.att; dummy.ac = 5; for (let i = 0; i < 6000; i++) { dummy.hp = dummy.hpMax; dummy.dead = false; dummy.down = false; b.log.length = 0; const r = b.strike(foe, dummy, { ...a, critRange: 15, bonus: 40 }); if (r.hit) { h++; if (r.crit) c++; } } } return c / Math.max(1, h); };
    void attacker; const base = crits(undefined), withF = crits([id]); near(1 - withF / base, pct / 100, 0.06, `${id}: ${pct}% of critical hits become normal blows`); }
  { const base = hero('fighter', 8, (c) => { c.equip.torso = makeArmor(content, 'breastplate', { enchant: 1, specials: ['spell_resistance_17'] }); }); const fx = fixture(base, OGRE); near(fx.att.sr, 17, 0, 'spell resistance (17): the wearer has SR 17'); }
  { const caster = find((m) => /\(Cleric/.test(m.name) && m.cr <= 16, 'monster caster'); let tried = 0, resisted = 0; for (let t = 0; t < 120; t++) { const def = hero('fighter', 8, (c) => { c.equip.torso = makeArmor(content, 'breastplate', { enchant: 1, specials: ['spell_resistance_19'] }); }); const fx = fixture(def, caster); const cu = fx.tgt; const cc = cu.caster; if (!cc) continue; const sp = castable(cc, content).map((x) => x.sp).find((x) => SPELLBOOK[x.id]?.k === 'dmg' && SPELLBOOK[x.id].k === 'dmg'); if (!sp) continue; cu.x = 6; cu.y = 5; fx.b.log.length = 0; if (fx.b.cast(cu, sp, fx.att)) { tried++; if (fx.b.log.some((l) => /resists/.test(l.text))) resisted++; } }
    ok(tried > 20 && resisted > tried * 0.2, `spell resistance 19: ${resisted}/${tried} of a ${caster.name}'s damage spells are resisted (needs 19 on d20 + caster level)`); }
  { const fx = fixture(armorHero('breastplate', 1, ['fire_resistance']), OGRE); ok(fx.b.energy(fx.att, 'fire', 25) === 15 && fx.b.energy(fx.att, 'cold', 25) === 25, 'fire resistance 10: 25 fire damage -> 15, cold unchanged'); const g = fixture(armorHero('breastplate', 1, ['sonic_resistance_greater']), OGRE); ok(g.b.energy(g.att, 'sonic', 25) === 0, 'greater resistance (30) absorbs 25 sonic'); }
  { const plain = fixture(armorHero('breastplate', 1), withHp(ORC, 100000)); const inv = fixture(armorHero('breastplate', 1, ['invulnerability']), withHp(ORC, 100000)); const run = (fx: Fx) => { let d = 0, h = 0; const a = { ...fx.tgt.single!, bonus: 30 }; for (let i = 0; i < 1500; i++) { fx.att.hp = fx.att.hpMax; const r = fx.b.strike(fx.tgt, fx.att, a); if (r.hit) { h++; d += r.dmg; } } return d / Math.max(1, h); };
    const p = run(plain), v = run(inv); near(p - v, 5, 0.4, `invulnerability: DR 5/magic takes 5 off each ordinary blow (${p.toFixed(1)} -> ${v.toFixed(1)})`); const magic = { ...inv.tgt.single!, bonus: 30, enchant: 1 }; let d = 0, h = 0; for (let i = 0; i < 800; i++) { inv.att.hp = inv.att.hpMax; const r = inv.b.strike(inv.tgt, inv.att, magic); if (r.hit) { h++; d += r.dmg; } } ok(d / h > v + 4, 'invulnerability: a magic attack ignores it'); }
  { const mk = (sh?: string[]) => armorHero('breastplate', 1, undefined, { base: 'shield_heavy_steel', specials: sh }); const run = (fx: Fx) => { let h = 0; const a = { ...fx.tgt.single!, ranged: true, range: 8, bonus: 15 }; for (let i = 0; i < 3000; i++) { fx.att.hp = fx.att.hpMax; fx.b.round = i + 1; fx.att.res.deflected = 0; if (fx.b.strike(fx.tgt, fx.att, a).hit) h++; } return h; };
    const a = run(fixture(mk(), withHp(OGRE))), c = run(fixture(mk(['arrow_deflection']), withHp(OGRE))); ok(c < a * 0.8, `arrow deflection: ranged hits ${a} -> ${c} of 3000 (Reflex DC 20 each round)`); }
  { for (const [id, sk, bonus] of [['slick', 'escape_artist', 5], ['shadow_improved', 'hide', 10], ['silent_moves_greater', 'move_silently', 15]] as [string, string, number][]) { const a = armorHero('studded_leather', 1); const c = armorHero('studded_leather', 1, [id]); ok(skillBonus(c, sk, content) - skillBonus(a, sk, content) === bonus, `${id}: +${bonus} ${sk.replace(/_/g, ' ')}`); } }
  let built = 0; for (const d of Object.values(content.specials)) for (const [kind, base] of [['armor', 'breastplate'], ['shield', 'shield_heavy_steel']] as const) { if (!craftableSpecials(content, kind, undefined, 1).some((x) => x.id === d.id)) continue; const c = kind === 'armor' ? armorHero(base, 1, [d.id]) : armorHero('breastplate', 1, undefined, { base, specials: [d.id] }); const fx = fixture(c, OGRE); for (let i = 0; i < 30; i++) fx.b.strike(fx.tgt, fx.att, fx.tgt.single!); built++; }
  ok(built > 40, `every armor and shield ability builds and takes hits (${built} combinations)`);
}

// =================================================================== activated items
const spellClass: Record<string, string> = { arcane: 'wizard', divine: 'cleric' };
/** A caster of the right kind for a spell, or a rogue with Use Magic Device. */
function userFor(spell: string, kind: 'class' | 'umd' | 'none'): Character {
  const sp = content.spells[spell]; const cls = sp?.levels.wizard !== undefined ? 'wizard' : sp?.levels.cleric !== undefined ? 'cleric' : sp?.levels.druid !== undefined ? 'druid' : sp?.levels.sorcerer !== undefined ? 'sorcerer' : 'wizard';
  if (kind === 'class') { const c = hero(cls, 15); c.abilities = { str: 10, dex: 12, con: 14, int: 20, wis: 20, cha: 20 }; c.hp = derive(c, content).hpMax; return c; }
  const r = hero(kind === 'umd' ? 'rogue' : 'fighter', 12); r.skills.use_magic_device = kind === 'umd' ? 15 : 0; r.abilities.cha = 14; return r;
}
function targetFor(fx: Fx, spell: string, hurt: Unit[]): Unit | { x: number; y: number } | undefined {
  const sp = content.spells[spell] ?? undefined; if (!sp) return fx.tgt; const k = fx.b.spellTargetKind(sp); if (k === 'self' || k === 'allies') return undefined; if (k === 'ally') return hurt[0] ?? fx.att; return fx.tgt;
}
const sumHp = (us: Unit[]) => us.reduce((s, u) => s + u.hp, 0);
const sig = (us: Unit[]) => us.map((u) => `${u.conds.length}|${u.effects.length}|${u.temp}|${u.dr?.amount}|${u.atks.map((a) => a.bonus).join()}|${u.ac}|${u.speed}|${u.dead}`).join(';');
/** Use one power of an item and see what happened: did something change, was the charge spent. */
function tryUse(item: Item, use: Use, userKind: 'class' | 'umd' | 'none', trials = 25) {
  let acted = 0, effect = 0, spent = 0, fumbled = 0, refused = 0;
  for (let t = 0; t < trials; t++) {
    const c = userFor(use.spell ?? 'fireball', userKind); const buddy = hero('fighter', 8); buddy.hp = 5; const party: Party = { members: [c, buddy], gold: 0, inventory: [], rations: 0 };
    const it: Item = JSON.parse(JSON.stringify(item)); if (it.kind === 'weapon') c.equip.main = it; else party.inventory.push(it);
    const foes = [withHp(OGRE, 400), withHp(OGRE, 400), withHp(OGRE, 400)]; const fx = fixture(c, foes, party); const bu = fx.b.units.find((u) => u.char === buddy)!; bu.x = 4; bu.y = 5; bu.hp = 5; for (const f of fx.b.units.filter((u) => u.side === 'foe')) { f.hp = f.hpMax = 400; f.fort = f.ref = f.will = -8; f.sr = 0; }
    const foesU = fx.b.units.filter((u) => u.side === 'foe'); const u2 = usesOf(content, c, it).find((x) => x.key === use.key)!; const before = { foe: sumHp(foesU), ally: bu.hp, ch: it.act?.charges ?? it.qty ?? 1, effects: sig(fx.b.units) };
    if (!eligibility(content, c, it, u2).ok) { refused++; ok(!fx.b.activate(fx.att, it, u2, targetFor(fx, use.spell ?? '', [bu])), `${item.name} / ${use.label}: ${userKind} user is refused`); continue; }
    const r = fx.b.activate(fx.att, it, u2, targetFor(fx, use.spell ?? '', [bu])); if (!r) continue; acted++;
    if (fx.b.log.some((l) => /fumbles/.test(l.text))) { fumbled++; continue; }
    const after = { foe: sumHp(foesU), ally: bu.hp, ch: it.act?.charges ?? (party.inventory.includes(it) ? it.qty ?? 1 : 0), effects: sig(fx.b.units) };
    if (after.ch < before.ch || (u2.perDay !== undefined && (it.act?.used?.[u2.key] ?? 0) > 0)) spent++; if (after.foe < before.foe || after.ally > before.ally || after.effects !== before.effects || foesU.some((f) => f.dead || f.down) || it.act?.used?.[u2.key]) effect++;
  }
  return { acted, effect, spent, fumbled, refused };
}
function itemChecks() {
  console.log('-- scrolls, wands, staffs and rods --');
  // scrolls: one per implemented spell of each school, used by a caster
  let scrolls = 0, scrollFails = 0; for (const id of Object.keys(SPELLBOOK)) { if (!itemSpellOk(content, id)) continue; for (const type of ['arcane', 'divine'] as const) { const sc = makeScroll(content, id, type); if (!sc) continue; scrolls++; const use = usesOf(content, undefined, sc)[0]; const r = tryUse(sc, use, 'umd', 18); if (r.acted === 0 || (r.effect === 0 && r.fumbled < r.acted) && !['util'].includes(SPELLBOOK[id].k)) { scrollFails++; if (scrollFails < 12) console.log(`  scroll of ${content.spells[id].name} (${type}): acted ${r.acted}, effect ${r.effect}, fumbled ${r.fumbled}`); } } }
  ok(scrollFails === 0, `scrolls: ${scrolls} scrolls each do something when read (${scrollFails} that did not)`);
  { const sc = makeScroll(content, 'fireball', 'arcane')!; const r = tryUse(sc, usesOf(content, undefined, sc)[0], 'class', 20); ok(r.effect >= 15 && r.spent === r.acted, `scroll of fireball read by a wizard: effect ${r.effect}/${r.acted}, consumed each time`);
    const f = tryUse(sc, usesOf(content, undefined, sc)[0], 'none', 4); ok(f.acted === 0 && f.refused === 4, 'scroll: a fighter without Use Magic Device cannot read it'); const cl = hero('cleric', 15); const sc2 = makeScroll(content, 'fireball', 'arcane')!; ok(!eligibility(content, cl, sc2, usesOf(content, cl, sc2)[0]).ok || cl.skills.use_magic_device > 0, 'scroll: an arcane scroll is not for a cleric'); }
  // wands and staffs and rods
  const defs = activatedList(content); let n = 0; const bad: string[] = [];
  for (const d of defs) {
    const it = makeActivated(content, d); const uses = usesOf(content, hero('wizard', 15), it); if (!uses.length) { if (!d.weapon) bad.push(`${d.id}: no uses`); continue; }
    for (const use of uses) { n++; if (use.kind === 'meta' || use.kind === 'wonder') continue;
      const r = tryUse(it, use, use.anyone ? 'none' : 'umd', 22); const goodEnough = r.acted > 0 && (r.effect > 0 || r.fumbled === r.acted); if (!goodEnough || (r.acted - r.fumbled > 0 && r.spent === 0)) bad.push(`${d.id}/${use.key}: acted ${r.acted}, effect ${r.effect}, spent ${r.spent}, fumbled ${r.fumbled}`);
      if (use.spell && !use.anyone) { const rc = tryUse(it, use, 'class', 6); if (eligibility(content, userFor(use.spell, 'class'), it, use).ok && rc.acted === 0) bad.push(`${d.id}/${use.key}: class user could not use it`); const rn = tryUse(it, use, 'none', 3); if (rn.acted > 0) bad.push(`${d.id}/${use.key}: fighter without UMD could use it`); } }
  }
  ok(bad.length === 0, `wands, staffs, rods: ${n} powers across ${defs.length} items work${bad.length ? '; trouble: ' + bad.slice(0, 14).join(' | ') : ''}`);
  // charges and daily limits
  { const w = makeActivated(content, content.activated.wand_cure_light_wounds, 2); const c = userFor('cure_light_wounds', 'class'); const buddy = hero('fighter', 8); const party: Party = { members: [c, buddy], gold: 0, inventory: [w], rations: 0 }; const fx = fixture(c, OGRE, party); const bu = fx.b.units.find((u) => u.char === buddy)!; bu.hp = 1; bu.x = 4; bu.y = 5; const use = usesOf(content, c, w)[0];
    ok(fx.b.activate(fx.att, w, use, bu) && w.act!.charges === 1, 'wand: a charge is spent per use'); fx.att.std = false; ok(fx.b.activate(fx.att, w, use, bu) && w.act!.charges === 0, 'wand: second charge'); fx.att.std = false; ok(!fx.b.activate(fx.att, w, use, bu) && w.value === 0, 'wand: nothing happens with no charges, and an empty wand is worth nothing'); }
  { const rod = makeActivated(content, content.activated.rod_flailing); const c = hero('fighter', 8, (h) => { h.equip.main = rod; }); c.feats.push('exotic_weapon_proficiency'); const fx = fixture(c, OGRE); const use = usesOf(content, c, rod).find((x) => x.kind === 'aegis')!; const ac0 = fx.b.acOf(fx.att, { melee: true });
    ok(fx.b.activate(fx.att, rod, use) && fx.b.acOf(fx.att, { melee: true }) === ac0 + 4 && !fx.att.std, 'rod of flailing: +4 deflection AC as a free action'); ok(!fx.b.activate(fx.att, rod, use), 'rod of flailing: once a day'); restItems(fx.party); ok(available(rod, use), 'rod: a night\'s rest restores the daily use'); }
  { const rod = makeActivated(content, content.activated.rod_thunder_and_lightning); const c = hero('fighter', 8, (h) => { h.equip.main = rod; }); const fx = fixture(c, withHp(OGRE)); const [thunder, lightning] = ['thunder', 'lightning'].map((k) => usesOf(content, c, rod).find((x) => x.key === k)!); const base = sample(fx, 2000);
    ok(fx.b.activate(fx.att, rod, lightning) && fx.att.res.lightning === 1 && !fx.att.std, 'rod of thunder and lightning: lightning is a free action'); let tries = 0; while (fx.att.res.lightning && tries++ < 50) fx.b.strike(fx.att, fx.tgt, { ...fx.att.single!, bonus: 40 }); ok(fx.att.res.lightning === 0, 'rod of thunder and lightning: the lightning charge is used by the next hit'); void thunder; void base;
    const clap = usesOf(content, c, rod).find((x) => x.key === 'thunderclap')!; const mob = fixture(hero('fighter', 8, (h) => { h.equip.main = makeActivated(content, content.activated.rod_thunder_and_lightning); }), [withHp(OGRE), withHp(OGRE), withHp(OGRE)]); const rod2 = mob.att.char!.equip.main!; for (const [i, f] of mob.b.units.filter((u) => u.side === 'foe').entries()) { f.x = 6; f.y = 4 + i; f.hp = f.hpMax = 400; } const before = sumHp(mob.b.units.filter((u) => u.side === 'foe')); const used = mob.b.activate(mob.att, rod2, usesOf(content, mob.att.char, rod2).find((x) => x.key === 'thunderclap')!, mob.tgt); ok(used && sumHp(mob.b.units.filter((u) => u.side === 'foe')) < before, 'thunderclap hits the cone'); void clap; }
  // metamagic rods
  { const sp = content.spells.fireball; const cast = (rodId: string | null, n = 600) => { let tot = 0, std = 0; for (let i = 0; i < n; i++) { const c = hero('wizard', 15); c.abilities.int = 22; c.prepared = ['fireball', 'fireball', 'fireball']; c.used = {}; const rod = rodId ? makeActivated(content, content.activated[rodId]) : undefined; const party: Party = { members: [c], gold: 0, inventory: rod ? [rod] : [], rations: 0 }; const fx = fixture(c, [withHp(OGRE, 5000)], party); fx.tgt.x = 11; fx.tgt.y = 5; fx.tgt.sr = 0; fx.tgt.ref = -20; const h0 = fx.tgt.hp; const use = rod ? usesOf(content, c, rod)[0] : undefined; fx.b.cast(fx.att, sp, fx.tgt, use ? { meta: { rod: rod!, use } } : {}); tot += h0 - fx.tgt.hp; if (!fx.att.std) std++; } return { avg: tot / n, std }; };
    const base = cast(null), emp = cast('rod_metamagic_empower'), mx = cast('rod_metamagic_maximize'), qk = cast('rod_metamagic_quicken'); ok(emp.avg > base.avg * 1.35 && emp.avg < base.avg * 1.65, `rod of metamagic, empower: fireball ${base.avg.toFixed(0)} -> ${emp.avg.toFixed(0)} (x1.5)`); ok(mx.avg > base.avg * 1.5, `rod of metamagic, maximize: ${mx.avg.toFixed(0)} (all dice at their maximum)`); ok(qk.std === 600, 'rod of metamagic, quicken: the caster keeps the standard action');
    const lesser = cast('rod_metamagic_empower_lesser', 300); ok(lesser.avg > base.avg * 1.3, `lesser rod of empower works on a 3rd-level spell (${lesser.avg.toFixed(0)})`); }
  { // metamagic use limits: three a day, and level limits
    const c = hero('wizard', 15); c.prepared = Array(8).fill('fireball'); c.used = {}; const rod = makeActivated(content, content.activated.rod_metamagic_empower_lesser); const party: Party = { members: [c], gold: 0, inventory: [rod], rations: 0 }; const fx = fixture(c, [withHp(OGRE, 50000)], party); fx.tgt.x = 11; fx.tgt.y = 5; const use = usesOf(content, c, rod)[0]; let used = 0;
    for (let i = 0; i < 5; i++) { fx.att.std = false; fx.att.res.quickened = 0; fx.b.log.length = 0; fx.b.cast(fx.att, content.spells.fireball, fx.tgt, { meta: { rod, use } }); if (fx.b.log.some((l) => /channels/.test(l.text))) used++; } ok(used === 3, `metamagic rod: three uses a day (${used} in five casts)`);
    const c2 = hero('wizard', 15); c2.prepared = ['meteor_swarm', 'cone_of_cold']; c2.used = {}; const lvl = content.spells.cone_of_cold.levels.wizard; const p2: Party = { members: [c2], gold: 0, inventory: [makeActivated(content, content.activated.rod_metamagic_empower_lesser)], rations: 0 }; const f2 = fixture(c2, [withHp(OGRE, 5000)], p2); const u2 = usesOf(content, c2, p2.inventory[0])[0]; f2.b.cast(f2.att, content.spells.cone_of_cold, f2.tgt, { meta: { rod: p2.inventory[0], use: u2 } }); ok(lvl > 3 && !f2.b.log.some((l) => /channels/.test(l.text)), `lesser rod: refuses a level ${lvl} spell`); }
  // rod of wonder never breaks a fight
  { let outcomes = new Set<string>(); for (let i = 0; i < 300; i++) { const rod = makeActivated(content, content.activated.rod_wonder); const c = hero('fighter', 8, (h) => { h.equip.main = makeWeapon(content, 'longsword', {}); }); const party: Party = { members: [c], gold: 0, inventory: [rod], rations: 0 }; const fx = fixture(c, [withHp(OGRE, 5000), withHp(OGRE, 5000)], party); fx.tgt.x = 8; fx.tgt.y = 5; fx.b.activate(fx.att, rod, usesOf(content, c, rod)[0], fx.tgt); const l = fx.b.log.find((e) => /points the rod/.test(e.text)); const next = fx.b.log[fx.b.log.indexOf(l!) + 1]; outcomes.add((next?.text ?? '').replace(/\d+/g, '#').slice(0, 24)); ok(fx.att.std, 'rod of wonder: costs the standard action'); }
    ok(outcomes.size >= 8, `rod of wonder: ${outcomes.size} different outcomes in 300 uses`); }
}

const isMain = !!process.argv[1]?.endsWith('items-sim.ts');
if (isMain && (mode === 'all' || mode === 'func')) { weaponChecks(); armorChecks(); itemChecks(); console.log(`\n${checks - fails}/${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`); }
export { content, hero, fixture, sample, per, hitRate, ok };
void aiTurn; void makeParty; void STANDARD_PARTY; void setLevel; void restItems; void usesLeft; void spellClass; void fxOf; void ({} as SpecialDef); void ELEC_EL; void TROLL;
if (isMain && fails) process.exit(1);
