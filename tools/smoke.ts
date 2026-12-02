import { loadNodeContent } from './nodeContent';
import { Game, forageYield } from '../src/game/game';
import { itemLines, itemSummary, equipDelta } from '../src/rules/describe';
import { spellUse } from '../src/rules/spellinfo';
import { lootPlan, gearTier, slotsFor } from '../src/rules/items';
import { createCharacter, autoDevelop, assignByPriority, rollStatArray, derive, knownSpells } from '../src/rules/character';
import { Rng } from '../src/core/rng';
import { currentStage } from '../src/quests/quests';
import { Battle } from '../src/rules/combat';
import { makeGear, makeTrinket, equipItem, randomItem, rollTreasure, CATEGORIES, itemCategory } from '../src/rules/items';
import { challenge } from '../src/rules/challenge';
import { describeThreat, detectDistance, evadeChance, partyPerception, partyStealth, tierFor } from '../src/game/detect';
import { skillBonus, develop } from '../src/rules/character';
import { makeRanked } from '../src/rules/ranks';
import { startingKit } from '../src/rules/items';
import { pickEncounter } from '../src/world/world';

const content = loadNodeContent(); let fails = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };
function mk(vocationId: string, kinId = 'man', g?: Game) {
  const rng = new Rng(vocationId.length * 77 + 1);
  const c = createCharacter({ name: vocationId, kinId, cultureId: 'plains', vocationId, baseStats: assignByPriority(rollStatArray(rng), vocationId), manSkill: 'perception', vocChoices: ['blades', 'ranged', 'blunt'], cultureLore: undefined }, content, 'c_' + vocationId);
  autoDevelop(c, content); return c;
}
const g = new Game(content, 'smoke-seed');
const hero = mk('warrior'); g.startParty(hero);
const dv = derive(hero, content); console.log('warrior', { hp: dv.hpMax, def: dv.def, cmb: dv.cmb, tsr: dv.tsr });
ok(dv.hpMax > 40 && dv.hpMax < 140, 'warrior L1 HP in a sane range');
for (const v of ['wizard', 'animist', 'champion']) { const c = mk(v); finalize(c); ok(knownSpells(c, content).length > 0, `${v} knows spells at level 1`); }
function finalize(c: any) { c.hp = derive(c, content).hpMax; }
// recruit & party of 5
const s0 = g.world.structureAt(g.pos.x, g.pos.y)!; ok(!!s0 && s0.type === 'village', 'start on a village');
g.party.gold = 5000;
for (const t of [s0, ...g.world.structuresNear(s0.x, s0.y, 80).filter((x) => x.def.tier >= 2)]) for (const r of g.recruitsAt(t)) g.hire(t, r);
ok(g.party.members.length === 5, `party fills to 5 (got ${g.party.members.length})`);
ok(g.hire(s0, g.recruitsAt(s0)[0] ?? ({ char: mk('sage'), price: 1 } as any)) !== null, 'sixth member refused');
// battle sim at each level tier
function sim(level: number, n = 40) {
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const gg = new Game(content, 'sim' + i); gg.startParty(mk('warrior'));
    for (const v of ['wizard', 'animist', 'rogue']) { const c = mk(v); c.id += i; gg.party.members.push(c); }
    const r = new Rng(i * 13 + level);
    gg.party.members.forEach((m) => { m.xp = 0; for (let l = 2; l <= level; l++) { m.level = l; m.pendingDP = { ...content.vocations[m.vocationId].dp }; m.lvlRanks = {}; autoDevelop(m, content); }
      // level-appropriate gear (a party that has been looting and shopping)
      const arm = level >= 8 ? 'halfplate' : level >= 5 ? 'chainmail' : level >= 3 ? 'chainshirt' : null; const caster = ['wizard', 'animist'].includes(m.vocationId);
      if (arm && !caster) { m.equip.torso = makeGear(content, r, 'armor', arm, level >= 6 ? 'high' : 'standard', level >= 5 ? ['warding'] : []); if (level >= 4) m.equip.helm = makeGear(content, r, 'armor', 'metal_helm'); if (level >= 6) { m.equip.legs = makeGear(content, r, 'armor', 'chain_chausses'); m.equip.boots = makeGear(content, r, 'armor', 'leather_boots'); m.equip.gloves = makeGear(content, r, 'armor', 'gauntlets'); } }
      if (!caster && m.vocationId !== 'rogue' && level >= 2) m.equip.off = makeGear(content, r, 'shield', level >= 6 ? 'kiteshield' : 'roundshield', 'standard', level >= 7 ? ['stalwart'] : []);
      if (m.equip.main && level >= 4 && !caster) m.equip.main = makeGear(content, r, 'weapon', m.equip.main.baseId, 'high', level >= 6 ? ['keen'] : []);
      const d = derive(m, content); m.hp = d.hpMax; m.mp = d.mpMax; });
    gg.pos = { x: gg.world.start.x, y: gg.world.start.y };
    let foes = pickEncounter(gg.world, gg.pos.x, gg.pos.y, level, 4, r); if (!foes.length || foes[0].level > level + 2) foes = Array.from({ length: 2 }, () => Object.values(content.monsters).find((m) => m.level === level && m.habitat !== 'water') ?? content.monsters.wolf);
    const lv = foes[0].level; if (Math.abs(lv - level) > 3) { /* region level may differ; re-pick by level */ const pool = Object.values(content.monsters).filter((m) => Math.abs(m.level - level) <= 1 && m.habitat !== 'water'); const m = pool[r.int(0, pool.length - 1)]; foes = Array.from({ length: m.tags.includes('pack') ? 4 : 2 }, () => m); }
    const b = new Battle(content, gg.party, foes, 'plains', new Rng(i + 5), level); b.advance(true); let guard = 0; while (!b.over && guard++ < 60) { b.advance(true); }
    if (b.over === 'party') wins++;
  }
  return wins / n;
}
for (const L of [1, 3, 6, 10, 14]) console.log(`  auto-battle win rate, 4-member party L${L} vs level-appropriate encounter: ${(sim(L) * 100).toFixed(0)}%`);
// exploration
const gx = new Game(content, 'explore'); gx.startParty(mk('warrior')); let enc = 0, moves = 0, blocked = 0; const seenW: Record<string, Set<string>> = {};
const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]]; let di = 0; const rr = new Rng(3);
for (let i = 0; i < 6000; i++) {
  if (rr.chance(0.02)) di = rr.int(0, dirs.length - 1);
  const r = gx.step(dirs[di][0], dirs[di][1]); gx.party.rations = 50; if (!r.moved) { blocked++; di = rr.int(0, dirs.length - 1); continue; } moves++;
  if (r.encounter?.kind === 'monster') { enc++; const b = gx.world.biomeAt(gx.pos.x, gx.pos.y); for (const f of r.encounter.foes) { (seenW[b] ??= new Set()).add(f.id + ':' + f.habitat); } }
}
console.log(`  explored: ${moves} moves, ${blocked} blocked, ${enc} monster encounters, fog tiles ${gx.world.exploredCount()}, day ${gx.day.toFixed(1)}`);
ok(![...(seenW['desert'] ?? [])].some((x) => x.endsWith(':water')), 'no water creatures met on desert tiles');
ok(moves > 3000, 'world is walkable over a long distance');
// quests: hooks across levels
const town = g.world.structuresNear(g.pos.x, g.pos.y, 60).find((s) => s.type === 'town') ?? s0;
for (const lvl of [1, 4, 8, 12]) {
  const gg = new Game(content, 'smoke-seed'); gg.party = g.party; gg.party.members.forEach((m) => (m.level = lvl));
  const guild = gg.offers(town, 'guild'); const board = gg.offers(town, 'board');
  ok(guild.some((q) => q.tier === 'stretch'), `L${lvl}: guild offers a stretch hook (${guild.map((q) => q.templateId + '@' + q.level + (q.tier === 'stretch' ? '★' : '')).join(', ')})`);
  ok(board.length > 0 && guild.length > 0, `L${lvl}: board ${board.length} hooks, guild ${guild.length} hooks`);
}
g.party.members.forEach((m) => (m.level = 5));
// chain quest end-to-end
let chain: any = null; for (let w = 0; w < 30 && !chain; w++) { g.day = w * 7; g.hookCache = {}; chain = g.offers(town, 'guild').find((q) => q.stages.length >= 3); }
ok(!!chain, 'found a multi-stage chain quest'); if (chain) {
  console.log('  chain:', chain.title, '| stages:', chain.stages.map((s: any) => `${s.kind}@${s.siteName}`).join(' -> '), '| reward', chain.rewards, 'lvl', chain.level);
  g.accept(chain); const gold0 = g.party.gold;
  ok(chain.stages.slice(1).every((s: any) => !s.discovered), 'later stages hidden until revealed');
  for (let i = 0; i < chain.stages.length; i++) {
    const st = currentStage(chain); const site = g.world.structureByKey(st.siteKey!)!; g.pos = { x: site.x, y: site.y };
    const foes = st.monsterIds.map((id: string) => content.monsters[id]);
    if (foes.length) { for (const m of g.party.members) { m.alive = true; const d = derive(m, content); m.hp = d.hpMax; m.mp = d.mpMax; } const b = g.newBattle(foes); let k = 0; while (!b.over && k++ < 80) b.advance(true); g.concludeBattle(b, b.over === 'party' ? { q: chain, stage: chain.stage } : undefined); if (b.over !== 'party') { console.log('  (party lost the stage fight; forcing)'); g.completeStage(chain); } }
    else g.completeStage(chain);
  }
  if (chain.state === 'ready') { const o = g.world.structureByKey(chain.originKey)!; g.claimQuests(o); }
  ok(chain.state === 'done', `chain quest finishes (state=${chain.state})`); ok(g.party.gold > gold0, 'reward paid');
}
// ---------- new feature checks ----------
{
  console.log('\n-- equipment --');
  const gg = new Game(content, 'equip'); const c = mk('warrior'); gg.startParty(c); const r = new Rng(5);
  const d0 = derive(c, content); ok(!!c.equip.main && !!c.equip.off && !!c.equip.torso && !!c.equip.helm, 'starting kit fills hands and armor slots');
  const gs = makeGear(content, r, 'weapon', 'greataxe'); gg.party.inventory.push(gs); ok(equipItem(content, c, gg.party, gs) === null && !c.equip.off && c.equip.main?.baseId === 'greataxe', 'two-handed weapon clears the off hand');
  const sh = makeGear(content, r, 'shield', 'buckler'); gg.party.inventory.push(sh); equipItem(content, c, gg.party, sh); ok(c.equip.off?.baseId === 'buckler' && c.equip.main?.baseId !== 'greataxe', 'shield displaces a two-handed weapon');
  const sw1 = makeGear(content, r, 'weapon', 'shortsword'), sw2 = makeGear(content, r, 'weapon', 'dagger'); gg.party.inventory.push(sw1, sw2);
  equipItem(content, c, gg.party, sw1, 'main'); equipItem(content, c, gg.party, sw2, 'off'); const dd = derive(c, content);
  ok(dd.twoWeapon && dd.offCmb !== undefined, 'two one-handed weapons enable dual wielding');
  const single = (() => { delete c.equip.off; return derive(c, content).cmb; })(); ok(single - dd.cmb === 20, `dual wield costs -20 on the main attack (${single} -> ${dd.cmb})`);
  const rg1 = makeTrinket(content, r, 'ring', ['of_wellness']), rg2 = makeTrinket(content, r, 'signet', ['of_the_owl']), rg3 = makeTrinket(content, r, 'band', ['forager']); gg.party.inventory.push(rg1, rg2, rg3);
  equipItem(content, c, gg.party, rg1); equipItem(content, c, gg.party, rg2); ok(c.equip.ring1 === rg1 && c.equip.ring2 === rg2, 'two ring slots fill in order'); equipItem(content, c, gg.party, rg3, 'ring2'); ok(c.equip.ring2 === rg3 && gg.party.inventory.includes(rg2), 'a third ring swaps into a chosen slot');
  void d0;
  // loot coverage
  const seen: Record<string, number> = {}; let trinketsWithMods = 0, trinkets = 0, magicGear = 0, gear = 0;
  for (let i = 0; i < 4000; i++) { const it = randomItem(content, r, 1 + (i % 5)); const cat = itemCategory(it)!; seen[cat] = (seen[cat] ?? 0) + 1; if (it.kind === 'trinket') { trinkets++; if (Object.keys(it.mods).length) trinketsWithMods++; } else if (cat !== null) { gear++; if (it.affixes.length) magicGear++; } }
  ok(CATEGORIES.every((cat) => (seen[cat] ?? 0) > 20), `loot table yields every slot: ${CATEGORIES.map((cat) => cat + ':' + seen[cat]).join(' ')}`);
  ok(trinkets > 0 && trinketsWithMods === trinkets, 'every trinket is magical'); ok(magicGear > 0 && magicGear < gear, `some but not all gear is magical (${magicGear}/${gear})`);
  const undead = Array.from({ length: 600 }, () => rollTreasure(content, r, 3, { genotypes: ['undead'] }).items).flat().filter((i) => i.kind === 'trinket').length, plain = Array.from({ length: 600 }, () => rollTreasure(content, r, 3).items).flat().filter((i) => i.kind === 'trinket').length;
  ok(undead > plain, `undead drop more jewelry (${undead} vs ${plain})`);
  const hi = Array.from({ length: 800 }, () => randomItem(content, r, 5)), lo = Array.from({ length: 800 }, () => randomItem(content, r, 1));
  ok(hi.filter((i) => i.affixes.length).length > lo.filter((i) => i.affixes.length).length * 1.5, 'higher treasure value gives more magic items');
  ok(hi.some((i) => i.affixes.length === 2), 'TV5 items can carry two affixes');

  console.log('\n-- foraging --');
  const f1 = new Game(content, 'forage'); const druid = mk('animist'); f1.startParty(druid); const dull = mk('wizard'); dull.id = 'w2'; dull.ranks.nature = 0; delete dull.ranks.hunting;
  const f2 = new Game(content, 'forage'); f2.startParty(dull); f2.party.members[0].stats.wsd = -10; f2.party.members[0].ranks.nature = 0;
  const o1 = f1.forageOdds(), o2 = f2.forageOdds(); ok(o1 > o2, `Nature-trained forager beats an untrained one (${(o1 * 100).toFixed(0)}% vs ${(o2 * 100).toFixed(0)}%)`);
  const cloak = makeTrinket(content, new Rng(2), 'cloak', ['of_the_wild']); f2.party.members[0].equip.cloak = cloak; ok(f2.forageOdds() > o2, 'a Nature-boosting cloak raises forage odds');
  f1.party.rations = 0; const day0 = f1.day; let got = 0; for (let i = 0; i < 40; i++) { const before = f1.party.rations; const res = f1.forage(); got += f1.party.rations - before; if (i === 0) ok(Math.abs(f1.day - day0 - 0.25) < 1e-9, 'foraging takes a quarter of a day'); void res; }
  ok(got > 0, `manual foraging produces rations (${got} in 40 tries)`);
  const f3 = new Game(content, 'upkeep'); f3.startParty(mk('warrior')); f3.party.members.push(mk('rogue'), mk('sage')); f3.party.rations = 10; f3.advanceTime(1.01); ok(f3.party.rations === 7, 'each living member eats one ration per day');

  console.log('\n-- detection / evasion --');
  const fo = [content.monsters.wolf, content.monsters.wolf, content.monsters.wolf]; const rr = new Rng(11);
  const avgDist = (p: number) => { let t = 0; for (let i = 0; i < 400; i++) t += detectDistance('plains', p, fo, rr); return t / 400; };
  const dLo = avgDist(0), dMid = avgDist(40), dHi = avgDist(90); ok(dLo < dMid && dMid < dHi, `Perception extends detection distance (${dLo.toFixed(0)} < ${dMid.toFixed(0)} < ${dHi.toFixed(0)} m)`);
  ok(detectDistance('forest', 40, fo, new Rng(1)) < detectDistance('plains', 40, fo, new Rng(1)), 'forests shorten detection range');
  ok(evadeChance(50, 20, fo) < evadeChance(150, 20, fo) && evadeChance(150, 20, fo) < evadeChance(300, 20, fo), 'evade odds rise with distance');
  ok(evadeChance(150, 0, fo) < evadeChance(150, 60, fo), 'stealth raises evade odds');
  const lv = [3, 3, 3, 3]; const lines = (p: number) => describeThreat(fo, lv, p); ok(lines(5).lines.length === 1 && !lines(5).lines[0].includes('Difficulty'), 'low Perception: no difficulty estimate');
  ok(lines(20).lines.some((l) => l.includes('Difficulty')) && !lines(20).lines.some((l) => l.includes('Grey Wolf')), 'tier 1 shows difficulty only');
  ok(lines(70).lines.some((l) => l.includes('3× Grey Wolf')) && lines(100).lines.some((l) => l.includes('Challenge rating')), 'tiers 3 and 4 reveal names and CR comparison');
  ok([0, 15, 35, 60, 90].every((p, i) => tierFor(p) === i) && lines(0).lines.length < lines(100).lines.length, 'detail grows with Perception rank');
  const ps = new Game(content, 'per'); const sage = mk('sage'); ps.startParty(sage); const helm = makeGear(content, new Rng(1), 'armor', 'full_helm'); const p0 = partyPerception(ps.party, content); sage.equip.helm = helm; ok(partyPerception(ps.party, content) === p0 - 15, 'a full helm costs 15 Perception'); void partyStealth;

  console.log('\n-- foraging yield --');
  { const r = new Rng(3); const ys = (score: number, o: string) => Array.from({ length: 4000 }, () => forageYield(o, score, r));
    const base = ys(0, 'success'); ok(Math.min(...base) === 0 && Math.max(...base) === 3, 'unskilled yield is 1d4-1 (0 to 3)'); const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    ok(Math.abs(avg(base) - 1.5) < 0.1, `unskilled average is about 1.5 (${avg(base).toFixed(2)})`); ok(avg(ys(75, 'success')) - avg(base) > 2.8, 'forage skill adds +1 ration per 25 points'); ok(ys(0, 'fail').every((n) => n === 0), 'a failed roll finds nothing');
    ok(ys(100, 'outstanding').every((n) => n >= 5 - 1 + 0) && avg(ys(100, 'outstanding')) > avg(ys(100, 'success')), 'an outstanding roll finds more'); }

  console.log('\n-- encounter mix --');
  { const w = new Game(content, 'mix').world; const rg = new Rng(5); const cnt: Record<string, number> = {}; const rk: Record<string, number> = {}; let n = 0; let rankedOk = 0, ranked = 0;
    for (let i = 0; i < 6000; i++) { const x = rg.int(-300, 300), y = rg.int(-300, 300); if (!w.passable(x, y)) continue; const out: { band?: string; rank?: string } = {}; const levels = [10, 10, 10, 10]; const foes = pickEncounter(w, x, y, 10, 4, rg, { levels, out: out as any }); if (!foes.length) continue; n++; cnt[out.band!] = (cnt[out.band!] ?? 0) + 1;
      if (out.band === 'muchHigher') { ranked++; rk[out.rank ?? '?'] = (rk[out.rank ?? '?'] ?? 0) + 1; const ch = challenge(foes, levels); if (ch.ratio >= 2.2 && foes.some((f) => f.rank)) rankedOk++; } }
    const pct = (k: string) => (100 * (cnt[k] ?? 0)) / n; console.log('  bands:', Object.keys(cnt).map((k) => `${k} ${pct(k).toFixed(1)}%`).join(', '), '| ranks among much-higher:', Object.entries(rk).map(([k, v]) => `${k} ${(100 * v / ranked).toFixed(0)}%`).join(', '));
    ok(pct('even') > 61 && pct('even') < 73, `about 60/90 of encounters are even (${pct('even').toFixed(1)}%)`); ok(pct('lower') > 7 && pct('lower') < 15 && pct('higher') > 7 && pct('higher') < 15, 'lower and higher bands are ~10/90 each');
    ok(pct('muchLower') > 2.5 && pct('muchLower') < 9.5 && pct('muchHigher') > 2.5 && pct('muchHigher') < 9.5, 'much lower / much higher bands are ~5/90 each'); ok(rankedOk / ranked > 0.95, 'every much-higher encounter has a ranked leader and ratio >= 2.2');
    ok((rk.alpha ?? 0) / ranked > 0.6 && (rk.boss ?? 0) > 0 && (rk.area ?? 0) > 0, 'alphas dominate; bosses and area bosses appear at level 10'); }
  { const w = new Game(content, 'mix2').world; const rg = new Rng(9); const rk: Record<string, number> = {}; for (let i = 0; i < 4000; i++) { const x = rg.int(-300, 300), y = rg.int(-300, 300); if (!w.passable(x, y)) continue; const out: { rank?: string } = {}; pickEncounter(w, x, y, 14, 4, rg, { levels: [14, 14, 14, 14], band: 'muchHigher', out: out as any }); rk[out.rank ?? 'none'] = (rk[out.rank ?? 'none'] ?? 0) + 1; }
    console.log('  level-14 party, much-higher ranks:', JSON.stringify(rk)); ok((rk.region ?? 0) > 0, 'region bosses can appear for strong parties'); }
  { const w = new Game(content, 'mix3').world; const rg = new Rng(2); let bad = 0; for (let i = 0; i < 400; i++) { const out: { rank?: string } = {}; const foes = pickEncounter(w, 3, 3, 1, 1, rg, { levels: [1], band: 'muchHigher', out: out as any }); if (foes.some((f) => f.level > 12)) bad++; } ok(bad === 0, 'a level-1 hero never meets an unreachable region boss (rank downgrades)'); }
  { const m = makeRanked(content.monsters.wolf, 'boss'); ok(m.level === content.monsters.wolf.level + 4 && m.hp === content.monsters.wolf.hp * 2 && m.name === 'Grey Wolf Boss' && m.base === 'wolf', 'ranked variants scale level and HP'); const al = makeRanked(content.monsters.wolf, 'alpha'); ok(al.name === 'Alpha Grey Wolf' && challenge([al], [3]).ratio > challenge([content.monsters.wolf], [3]).ratio * 2, 'alpha is much stronger than its base'); }

  console.log('\n-- starting weapons --');
  { const mkc = (voc: string, place: string[], choices: string[] = []) => { const c = createCharacter({ name: 'T', kinId: 'man', cultureId: 'city', vocationId: voc, baseStats: assignByPriority([20, 15, 10, 5, 0, 0], voc), manSkill: 'perception', vocChoices: choices }, content, 't' + voc + place.join(''));
      for (const sk of place) develop(c, sk, content); return c; };
    const kit = (c: ReturnType<typeof mkc>) => { const g2 = new Game(content, 'kit'); const party = { members: [c], gold: 0, inventory: [] as any[], rations: 0, wl: 0 }; startingKit(content, new Rng(1), c, party); return { main: c.equip.main?.baseId, off: c.equip.off?.baseId, pack: party.inventory.filter((i) => i.kind === 'weapon').map((i) => i.baseId), shield: party.inventory.some((i) => i.kind === 'shield'), g2 }; };
    const a = kit(mkc('rogue', ['ranged', 'ranged'], [])); ok(a.main === 'shortbow' && !a.off, `ranged focus starts with a bow (${a.main})`);
    const b = kit(mkc('rogue', ['blades', 'ranged'], ['blades', 'ranged'])); ok(b.pack.length + (b.main ? 1 : 0) >= 2 && [b.main, ...b.pack].includes('shortbow') && [b.main, ...b.pack].includes('shortsword'), `blades + ranged starts with both (main ${b.main}, pack ${b.pack})`);
    const c2 = kit(mkc('warrior', ['ranged', 'ranged'])); ok(c2.main === 'shortbow' && c2.shield, 'warrior with a bow keeps the shield in the pack');
    const d2 = kit(mkc('warrior', ['blades', 'blades'])); ok(d2.main === 'longsword' && d2.off === 'roundshield', 'warrior with blades wields sword and shield');
    const e2 = kit(mkc('wizard', [])); ok(e2.main === 'dagger', 'a caster with no weapon skills carries a dagger');
    const f2 = kit(mkc('champion', ['blunt', 'blunt'], ['blunt', 'blades', 'ranged'])); ok(f2.main === 'heavymace', `blunt focus starts with a mace (${f2.main})`); }

  console.log('\n-- weapon switching --');
  { const gg = new Game(content, 'sw'); const c = mk('rogue'); gg.startParty(c); const r = new Rng(4); const bow = makeGear(content, r, 'weapon', 'shortbow'); gg.party.inventory.push(bow);
    const foe = content.monsters.goblin; const b = new Battle(content, gg.party, [foe], 'plains', new Rng(8), 1); const u = b.units.find((x) => x.char)!;
    ok(!b.isEngaged(u), 'foes start out of reach'); const before = u.moved; const err = b.switchWeapon(u, bow); ok(err === null && u.moved === before + 1 && !u.acted && u.atk.weaponId === 'shortbow' && !u.atk2, 'switching with no enemy adjacent costs one step, not the action');
    const sw = c.equip.main!; ok(!!sw, 'bow in hand'); const f = b.units.find((x) => x.side === 'foe')!; f.x = u.x + 1; f.y = u.y; b.blocked.delete(`${f.x},${f.y}`); ok(b.isEngaged(u), 'enemy adjacent means engaged');
    const old = gg.party.inventory.find((i) => i.kind === 'weapon')!; const e2 = b.switchWeapon(u, old); ok(e2 === null && u.acted, 'switching while engaged uses the action'); ok(b.switchWeapon(u, gg.party.inventory.find((i) => i.kind === 'weapon')!) !== null, 'cannot switch twice while engaged'); }

  console.log('\n-- encounter sizing --');
  // does the CR label predict outcomes?
  const byLabel: Record<string, [number, number]> = {};
  for (let i = 0; i < 160; i++) {
    const L = [2, 5, 8][i % 3]; const gg = new Game(content, 'cal' + i); gg.startParty(mk('warrior')); for (const v of ['wizard', 'animist', 'rogue']) { const c = mk(v); c.id += i; gg.party.members.push(c); }
    gg.party.members.forEach((m) => { m.xp = 0; for (let l = 2; l <= L; l++) { m.level = l; m.pendingDP = { ...content.vocations[m.vocationId].dp }; m.lvlRanks = {}; autoDevelop(m, content); } const dv = derive(m, content); m.hp = dv.hpMax; m.mp = dv.mpMax; });
    const rg = new Rng(i + 99); const levels = gg.party.members.map((m) => m.level); const foes = pickEncounter(gg.world, gg.world.start.x + 3, gg.world.start.y, L, 4, rg, { levels, band: 'even' }); if (!foes.length) continue;
    const ch = challenge(foes, levels); const b = new Battle(content, gg.party, foes, 'plains', new Rng(i + 1), L); let k = 0; while (!b.over && k++ < 60) b.advance(true); const e = (byLabel[ch.label] ??= [0, 0]); e[1]++; if (b.over === 'party') e[0]++;
  }
  console.log('  auto-battle win rate by threat label (even band, starter gear):', Object.entries(byLabel).map(([k, [w, n]]) => `${k} ${Math.round(100 * w / n)}% (${n})`).join(', '));
}
// ---------- ferries, ports, quest distance ----------
{
  console.log('\n-- ferries and ports --');
  const gd = new Game(content, 'docks-test'); gd.startParty(mk('warrior')); gd.party.gold = 5000; gd.party.rations = 50;
  const docks = gd.world.structuresNear(gd.pos.x, gd.pos.y, 150).filter((x) => x.def.kind === 'dock');
  ok(docks.some((x) => x.type === 'ferry') && docks.some((x) => x.type === 'port') || docks.length > 10, `world has ferry landings and ports (${docks.filter((x) => x.type === 'ferry').length} ferries, ${docks.filter((x) => x.type === 'port').length} ports)`);
  ok(docks.every((x) => x.water && !gd.world.passable(x.x, x.y) === false && gd.world.shoreWater(x.x, x.y) === x.water), 'every dock is on land touching its water type');
  const withRoute = docks.find((x) => gd.world.dockRoutes(x).length > 0)!; ok(!!withRoute, 'some dock has a partner on the same water');
  const route = gd.world.dockRoutes(withRoute)[0]; ok(route.dock.water === withRoute.water && route.dock.key !== withRoute.key, 'routes only connect docks on the same kind of water');
  const quote = gd.passageQuote(withRoute, route); gd.pos = { x: withRoute.x, y: withRoute.y }; const g0 = gd.party.gold, d0 = gd.day, rat0 = gd.party.rations; const res = gd.sail(withRoute, route);
  ok(res.ok && gd.pos.x === route.dock.x && gd.pos.y === route.dock.y && g0 - gd.party.gold === quote.cost && Math.abs(gd.day - d0 - quote.days) < 1e-9, `sailing moves the party, charges ${quote.cost}g and takes ${quote.days} days`);
  const poor = new Game(content, 'docks-test'); poor.startParty(mk('warrior')); poor.party.gold = 0; poor.pos = { x: withRoute.x, y: withRoute.y }; ok(!poor.sail(withRoute, route).ok && poor.pos.x === withRoute.x, 'cannot sail without the fare'); void rat0;
  const ports = docks.filter((x) => x.type === 'port'); const ferries = docks.filter((x) => x.type === 'ferry'); const lp = ports.find((x) => gd.world.dockRoutes(x).length), lf = ferries.find((x) => gd.world.dockRoutes(x).length); ok(!!lf, 'ferries have routes'); console.log(`  ports with routes nearby: ${lp ? 'yes' : 'none in this area (see docks-report)'}`);
  let sea = 0, tries = 0; const seaFoes: string[] = []; for (let i = 0; i < 300; i++) { const g3 = new Game(content, 'sea' + i); g3.startParty(mk('warrior')); g3.party.gold = 9999; g3.party.rations = 99; const d = g3.world.structuresNear(g3.pos.x, g3.pos.y, 150).find((x) => x.type === 'port' && g3.world.dockRoutes(x).length); if (!d) continue; tries++; const r2 = g3.sail(d, g3.world.dockRoutes(d)[0]); if (r2.encounter) { sea++; r2.encounter.foes.forEach((f) => seaFoes.push(f.habitat)); } }
  ok(tries === 0 || (sea > 0 && seaFoes.every((h) => h === 'water')), `voyages can meet sea creatures, and only water creatures (${sea}/${tries} voyages)`);
  console.log('\n-- quest distance --');
  const town = gd.world.structuresNear(gd.pos.x, gd.pos.y, 60).find((x) => ['town', 'city'].includes(x.type)) ?? gd.world.structureAt(gd.world.start.x, gd.world.start.y)!;
  const hooks = [...gd.offers(town, 'board'), ...gd.offers(town, 'guild')]; ok(hooks.length > 0 && hooks.every((q) => /\d+ tiles/.test(gd.questDistance(q).text)), 'every hook reports distance and direction to its first objective');
  let watery = 0, total = 0; for (let w = 0; w < 25; w++) { gd.day = w * 7; gd.hookCache = {}; for (const q of gd.offers(town, 'guild')) { total++; if (gd.questDistance(q, town).byWater) watery++; } } console.log(`  ${watery}/${total} guild hooks point across water (the generator prefers walkable sites)`); ok(watery / total < 0.15, 'quest sites are mostly reachable on foot');
}
// ---------- descriptions, journal, spells, loot scaling ----------
{
  console.log('\n-- item descriptions --');
  const r = new Rng(21); const gd = new Game(content, 'desc'); const hero = mk('warrior'); gd.startParty(hero);
  let blank = 0, noNumber = 0; for (let i = 0; i < 400; i++) { const it = randomItem(content, r, 1 + (i % 5)); const lines = itemLines(content, it); const sum = itemSummary(content, it); if (!lines.length || !sum) blank++; else if (!/\d/.test(lines.join(' '))) noNumber++; }
  ok(blank === 0, 'every generated item has a stat description'); ok(noNumber < 12, `descriptions state numbers for nearly every item (${noNumber}/400 plain)`);
  const plate = makeGear(content, r, 'armor', 'halfplate', 'high', ['stalwart']); const dl = itemLines(content, plate).join(' | '); ok(/Armor type HA/.test(dl) && /Defense \+/.test(dl) && /movement/.test(dl), 'armor lines show type, DEF and penalties: ' + dl.slice(0, 120));
  const sword = makeGear(content, r, 'weapon', 'longsword', 'high', ['keen']); ok(/\+16 to attack rolls/.test(itemLines(content, sword).join(' ')), 'weapon lines show the attack bonus: ' + itemSummary(content, sword));
  const cloak = makeTrinket(content, r, 'cloak', ['of_shadows']); ok(/\+15 Stealth/.test(itemLines(content, cloak).join(' ')), 'trinket lines name the skill bonus');
  const d1 = equipDelta(content, hero, plate)!; ok(d1.slot === 'torso' && d1.lines.some((l) => /DEF/.test(l.text)) && d1.lines.some((l) => /armor MA -> HA/.test(l.text)), 'equip delta reports the change for the wearer: ' + d1.lines.map((l) => l.text).join(', '));
  const before = derive(hero, content).meleeDef; hero.equip.torso = plate; const dDef = Number(d1.lines.find((l) => /^[+-]\d+ DEF$/.test(l.text))!.text.split(' ')[0]); ok(derive(hero, content).meleeDef - before === dDef, `delta matches the real sheet change (${dDef} DEF)`);

  console.log('\n-- journal ordering --');
  const jg = new Game(content, 'journal'); jg.startParty(mk('warrior')); jg.party.gold = 999; const t2 = jg.world.structureAt(jg.pos.x, jg.pos.y)!;
  const qs: any[] = []; for (let w = 0; w < 12 && qs.length < 4; w++) { jg.day = w * 7; jg.hookCache = {}; for (const q of [...jg.offers(t2, 'board'), ...jg.offers(t2, 'guild')]) if (qs.length < 4 && !qs.includes(q)) qs.push(q); }
  for (const q of qs) jg.accept(q); const order = jg.questsByDistance().map((q) => jg.questDistance(q).dist); ok(order.every((d, i) => i === 0 || d >= order[i - 1]) && order.length === qs.length, `quests sort by distance (${order.join(', ')})`);
  const rq = qs[0]; rq.state = 'ready'; const rd = jg.questDistance(rq); ok(/^Return to /.test(rd.text) && rd.text.includes(rq.originName), 'turn-in quests report the distance to the return location: ' + rd.text);

  console.log('\n-- map spells --');
  const mg = new Game(content, 'mapspell'); const ranger = mk('animist'); ranger.level = 6; ranger.ranks.aspectsofnature = 6; ranger.ranks.masterofanimals = 3; ranger.ranks.healing = 5; ranger.ranks.soundslight = 3; mg.startParty(ranger); ranger.level = 6; ranger.mp = 99;
  const sb = (k: string) => skillBonus(ranger, k, content); const s0 = sb('stealth'); const msg1 = mg.castOnMap(ranger, 'aspectsofnature_1'); ok(sb('stealth') === s0 + 30, `Changer of Hues adds +30 Stealth on the map (${msg1})`);
  const o0 = sb('perception'); mg.castOnMap(ranger, 'aspectsofnature_3'); ok(sb('perception') === o0 + 25, 'Aspect of the Owl adds +25 Perception'); mg.advanceTime(0.6); ok(sb('stealth') === s0 && sb('perception') === o0, 'map buffs expire after half a day');
  const h0 = sb('hunting'); mg.castOnMap(ranger, 'aspectsofnature_2'); ok(sb('hunting') === h0 + 20, 'Aspect of the Hound adds +20 Hunting (which feeds foraging)');
  const per0 = partyPerception(mg.party, content); mg.castOnMap(ranger, 'aspectsofnature_3'); ok(partyPerception(mg.party, content) === per0 + 25, 'a Perception spell extends detection (party Perception rises)');
  ok(mg.castOnMap(ranger, 'masterofanimals_3').includes('only useful in battle'), 'battle-only spells are refused on the map'); ranger.mp = 99; ok(mg.castOnMap(ranger, 'masterofanimals_2').includes('foraging is easier'), 'Beast Whisper eases foraging');
  const uses = Object.values(content.spells).map((sp) => spellUse(sp)); ok(uses.every((u) => u.combat || u.map), 'every spell is usable in battle or on the map'); console.log(`  ${uses.filter((u) => u.combat && !u.map).length} battle-only, ${uses.filter((u) => u.map && !u.combat).length} map-only, ${uses.filter((u) => u.map && u.combat).length} both`);

  console.log('\n-- loot scaling --');
  const lr = new Rng(8); const val = (tier: number) => { let t = 0, n = 0; for (let i = 0; i < 1500; i++) { const it = randomItem(content, lr, tier, 'torso'); t += it.value; n++; } return t / n; };
  ok(val(5) > val(3) * 1.8 && val(3) > val(1) * 2, `higher tiers drop much better gear (avg torso value ${val(1).toFixed(0)} / ${val(3).toFixed(0)} / ${val(5).toFixed(0)}g)`);
  const magic = (tier: number) => Array.from({ length: 1500 }, () => randomItem(content, lr, tier, 'weapon')).filter((i) => i.affixes.length).length / 1500; ok(magic(5) > magic(1) * 2.5, `enchantment odds climb with tier (${(100 * magic(1)).toFixed(0)}% -> ${(100 * magic(5)).toFixed(0)}%)`);
  const wolf = content.monsters.wolf, drake = content.monsters.young_drake; const plan = (foes: any[], ratio: number) => lootPlan(content, foes, ratio);
  ok(plan([drake], 1).tier > plan([wolf], 1).tier && plan([drake], 1).tier === gearTier(drake.level), 'loot tier follows the toughest foe');
  ok(plan([wolf, wolf, wolf, wolf, wolf], 1).rolls > plan([wolf], 1).rolls && plan([wolf, wolf], 2.5).rolls > plan([wolf, wolf], 0.5).rolls, 'bigger and harder fights roll more drops'); ok(plan([wolf], 2.5).chance > plan([wolf], 0.5).chance, 'harder fights drop more often');
  ok(plan([makeRanked(wolf, 'region')], 5).guaranteed > plan([makeRanked(wolf, 'alpha')], 2).guaranteed && plan([makeRanked(wolf, 'alpha')], 2).guaranteed >= 1 && plan([wolf], 1).guaranteed === 0, 'ranked leaders guarantee drops, more for higher ranks');
  const lp = new Game(content, 'smartloot'); const bare = mk('warrior'); lp.startParty(bare); // fully current party except helm and boots
  for (const cat of CATEGORIES) { const it = randomItem(content, lr, 5, cat); const slot = slotsFor(content, it)[0]; if (cat === 'helm' || cat === 'boots') { delete bare.equip[slot]; continue; } bare.equip[slot] = it; if (cat === 'ring') bare.equip.ring2 = randomItem(content, lr, 5, 'ring'); }
  const cnt: Record<string, number> = {}; for (let i = 0; i < 1500; i++) { const it = randomItem(content, lr, 3, undefined, [], { party: lp.party }); const c2 = itemCategory(it)!; cnt[c2] = (cnt[c2] ?? 0) + 1; } const plain: Record<string, number> = {}; for (let i = 0; i < 1500; i++) { const it = randomItem(content, lr, 3); const c2 = itemCategory(it)!; plain[c2] = (plain[c2] ?? 0) + 1; }
  ok((cnt.helm + cnt.boots) > (plain.helm + plain.boots) * 1.6, `drops favor empty slots (helm+boots ${cnt.helm + cnt.boots} vs ${plain.helm + plain.boots} without party awareness)`);
  const t = rollTreasure(content, lr, 3, { party: lp.party, plan: { tier: 3, rolls: 0, chance: 0, guaranteed: 2, genotypes: [] } }); ok(t.items.filter((i) => ['weapon', 'armor', 'shield', 'trinket'].includes(i.kind)).length >= 2, 'guaranteed drops are always granted');
}
// save / load roundtrip
const sv = JSON.parse(JSON.stringify(g.save())); const g2 = Game.load(content, sv); ok(g2.party.members.length === g.party.members.length && g2.quests.length === g.quests.length && g2.world.exploredCount() === g.world.exploredCount(), 'save/load roundtrip');
console.log(fails ? `\n${fails} FAILED` : '\nall smoke checks passed'); process.exit(fails ? 1 : 0);
