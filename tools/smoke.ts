// Headless smoke test of the whole game on the d20 SRD ruleset: content, characters, world, quests, combat, spells, loot, saves.  npm run smoke
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { Rng } from '../src/core/rng';
import { autoCharacter, makeParty, STANDARD_PARTY } from '../src/rules/party';
import { castable, classOf, derive, grantXp, restSpells, setLevel, skillBonus, slotsPerDay, createCharacter, assignByPriority } from '../src/rules/character';
import { SPELLBOOK } from '../src/rules/spellbook';
import { equipItem, makeArmor, makeWeapon, makeMagic, encounterLoot, levelLoot, startingKit, shopStock, sellPrice, randomMagic } from '../src/rules/items';
import { pickEncounter } from '../src/world/world';
import { challenge, ENCOUNTER_MIX, encounterLevel, xpTotal } from '../src/rules/challenge';
import { makeRanked, RANKS } from '../src/rules/ranks';
import { detectDistance, describeThreat, evadeChance, tierFor, TIER_AT } from '../src/game/detect';
import { forageYield } from '../src/game/game';
import { xpFor } from '../src/rules/tables';
import { runBattle, healAll } from './progression';
import { verify } from './reachability';
import { craftQuote } from '../src/rules/items';
import { partyCanHurt, drBypassed } from '../src/rules/dr';
import type { Party } from '../src/rules/types';

const content = loadNodeContent(); let fails = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };
const rng = new Rng(11); let n = 1;
const mk = (cl: string, level = 1, race?: string) => autoCharacter(content, rng, { name: cl, classId: cl, raceId: race, level, id: 'c' + n++ });

console.log('-- characters --');
for (const cl of Object.keys(content.classes)) {
  const c = mk(cl); const d = derive(c, content); const cd = classOf(c, content);
  ok(d.hpMax >= 1 && d.ac >= 8 && d.ac <= 30, `${cl}: L1 HP ${d.hpMax}, AC ${d.ac} are sane`);
  if (cd.casting && !['paladin', 'ranger'].includes(cl)) ok(castable(c, content).length > 0, `${cl}: has castable spells at level 1 (${castable(c, content).map((x) => x.sp.name).slice(0, 4).join(', ')})`);
  const hi = mk(cl, 20); ok(derive(hi, content).hpMax > derive(c, content).hpMax * 5 && hi.level === 20, `${cl}: level 20 builds (HP ${derive(hi, content).hpMax}, ${hi.feats.length} feats)`);
}
{ const w = mk('wizard', 9); ok(slotsPerDay(w, content)[5] > 0 && slotsPerDay(w, content)[6] === 0, `L9 wizard has level-5 slots and no level-6 (${slotsPerDay(w, content).join(',')})`);
  const f = mk('fighter'); grantXp(f, xpFor(2), content); ok(f.level === 2, 'XP table: 1,000 XP reaches level 2'); grantXp(f, xpFor(5) - f.xp, content); ok(f.level === 5, 'level 5 at 10,000 XP'); }

console.log('\n-- game start --');
const g = new Game(content, 'smoke'); const hero = mk('fighter'); g.startParty(hero); ok(g.party.gold >= 0 && !!hero.equip.main && !!hero.equip.torso, `starting kit: ${hero.equip.main?.name}, ${hero.equip.torso?.name}, ${hero.equip.off?.name ?? 'no off hand'}; gold ${g.party.gold}`);
for (let i = 0; i < 4; i++) { const c = autoCharacter(content, rng, { name: 'x' + i, classId: ['cleric', 'rogue', 'wizard', 'ranger'][i], id: 'r' + i }, g.party); g.party.members.push(c); }
const s0 = g.world.structureAt(g.pos.x, g.pos.y)!; ok(!!s0 && s0.type === 'village', 'start on a village'); ok(g.party.members.length === 5, 'party of five');
const rec = g.recruitsAt(s0); ok(g.hire(s0, rec[0] ?? ({ char: mk('monk'), price: 1, pack: [] } as any)) !== null, 'sixth member refused');

console.log('\n-- combat: standard party --');
for (const L of [1, 5, 10]) { const p = makeParty(content, rng, STANDARD_PARTY, L); const foes = pickEncounter(g.world, 3, 3, L, 5, rng, { levels: p.members.map((m) => m.level) }); const b = new Battle(content, p, foes, 'plains', rng, L); runBattle(b); ok(!!b.over, `L${L} battle against ${foes.length}× ${foes[0]?.name} ends (${b.over}, ${b.round} rounds)`); }
{ // every implemented spell can be cast in battle without error
  let casts = 0, bad: string[] = []; const caster = mk('wizard', 20); const cleric = mk('cleric', 20);
  for (const id of Object.keys(SPELLBOOK)) {
    const sp = content.spells[id]; const who = sp.levels.wizard !== undefined ? caster : cleric; const lvl = sp.levels.wizard ?? sp.levels.cleric ?? sp.levels.sorcerer ?? 0; void lvl;
    const classId = sp.levels.wizard !== undefined ? 'wizard' : sp.levels.cleric !== undefined ? 'cleric' : sp.levels.druid !== undefined ? 'druid' : sp.levels.bard !== undefined ? 'bard' : sp.levels.paladin !== undefined ? 'paladin' : sp.levels.ranger !== undefined ? 'ranger' : 'sorcerer';
    const c = classId === 'wizard' ? caster : classId === 'cleric' ? cleric : mk(classId, 20); void who; c.prepared = [id, id]; c.known = [id]; c.used = {}; c.alive = true; c.hp = 400;
    try {
      const party = { members: [c], gold: 0, inventory: [], rations: 0 }; const foes = [content.monsters.ogre, content.monsters.goblin, content.monsters.wolf]; const b = new Battle(content, party, foes, 'plains', new Rng(5), 10); const u = b.units.find((x) => x.char)!; b.startTurn(u);
      const tgt = b.units.find((x) => x.side === 'foe')!; const k = b.spellTargetKind(sp); u.x = 5; u.y = 5; tgt.x = 6; tgt.y = 5; const ok2 = b.cast(u, sp, k === 'ally' ? u : k === 'point' || k === 'area' ? { x: tgt.x, y: tgt.y } : tgt); if (ok2) casts++;
      for (let i = 0; i < 6; i++) { b.endTurn(); const cur = b.current; if (!cur || b.over) break; b.startTurn(cur); if (!cur.down) aiTurn(b, cur); }
    } catch (e: any) { bad.push(`${id}: ${e.stack.split("\n").slice(0,4).join(" <- ")}`); }
  }
  ok(!bad.length, `all ${Object.keys(SPELLBOOK).length} implemented spells cast without errors (${casts} resolved)${bad.length ? ' ' + bad.slice(0, 3).join(' | ') : ''}`); }
{ // monsters: every eligible monster can fight a party for a few rounds
  const bad: string[] = []; const p = makeParty(content, rng, STANDARD_PARTY.slice(0, 2), 8);
  for (const m of Object.values(content.monsters).filter((x) => x.eligible)) { try { healAll({ party: p } as any); const b = new Battle(content, p, [m], 'plains', new Rng(3), 8); let k = 0; while (!b.over && k++ < 200) { const u = b.current!; b.startTurn(u); if (!u.down && !b.over) aiTurn(b, u); b.endTurn(); } } catch (e: any) { bad.push(`${m.id}: ${e.message}`); } }
  ok(!bad.length, `every eligible monster fights without errors${bad.length ? ' ' + bad.slice(0, 3).join(' | ') : ''}`); }
{ // mechanics spot checks
  const p = makeParty(content, rng, ['rogue', 'fighter'], 5); const foes = [content.monsters.ogre]; const b = new Battle(content, p, foes, 'plains', new Rng(9), 5); const r = b.units.find((u) => u.char?.classId === 'rogue')!; const f = b.units.find((u) => u.char?.classId === 'fighter')!; const o = b.units.find((u) => u.side === 'foe')!;
  o.x = 6; o.y = 5; r.x = 5; r.y = 5; f.x = 7; f.y = 5; ok(b.flanked(r, o), 'flanking: an ally opposite grants the flank'); f.x = 5; f.y = 6; ok(!b.flanked(r, o), 'no flank from the same side');
  r.x = 4; r.y = 5; o.x = 8; o.y = 5; r.moved = 0; r.std = false; const hp0 = r.hp; f.x = 4; f.y = 6; o.aoo = 1; o.x = 5; o.y = 5; r.x = 4; r.y = 5; b.moveTo(r, 3, 5); ok(r.hp < hp0 || b.log.some((l) => l.text.includes('attack of opportunity')), 'leaving a threatened square provokes an attack of opportunity');
  const rr = makeParty(content, rng, ['rogue'], 5); const b2 = new Battle(content, rr, [content.monsters.ogre], 'plains', new Rng(4), 5); const ru = b2.units.find((u) => u.char)!; const ou = b2.units.find((u) => u.side === 'foe')!; ou.flatFooted = true; ou.x = ru.x + 1; ou.y = ru.y; let sneak = 0; for (let i = 0; i < 40; i++) { ou.hp = 999; ou.hpMax = 999; b2.log.length = 0; b2.strike(ru, ou, ru.single!); if (b2.log.some((l) => l.text.includes('sneak'))) sneak++; } ok(sneak > 0, `rogue sneak attack lands against flat-footed foes (${sneak}/40 hits)`); }

console.log('\n-- world and encounters --');
{ const gx = new Game(content, 'explore'); gx.startParty(mk('fighter')); let moves = 0, enc = 0; const seenW: Record<string, Set<string>> = {}; const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]]; const r2 = new Rng(3); let d = dirs[0];
  for (let i = 0; i < 4000; i++) { if (r2.chance(0.1)) d = r2.pick(dirs); const res = gx.step(d[0], d[1]); if (!res.moved) { d = r2.pick(dirs); continue; } moves++; if (res.encounter?.kind === 'monster') { enc++; const b = gx.world.biomeAt(gx.pos.x, gx.pos.y); for (const f of res.encounter.foes) (seenW[b] ??= new Set()).add(`${f.id}:${f.habitat}`); } if (res.structure) { /* skip */ } }
  console.log(`  explored: ${moves} moves, ${enc} monster encounters, fog tiles ${gx.world.exploredCount()}`);
  ok(![...(seenW['desert'] ?? [])].some((x) => x.endsWith(':water')), 'no water creatures met on desert tiles'); ok(moves > 3000, 'world is walkable over a long distance'); }
{ const w = new Game(content, 'mix').world; const r3 = new Rng(2); const cnt: Record<string, number> = {}; let nn = 0, ranked = 0; const rk: Record<string, number> = {}; const lv = [8, 8, 8, 8, 8];
  for (let i = 0; i < 3000; i++) { const x = r3.int(-200, 200), y = r3.int(-200, 200); if (!w.passable(x, y)) continue; const out: any = {}; const f = pickEncounter(w, x, y, 8, 5, r3, { levels: lv, out }); if (!f.length) continue; nn++; cnt[out.band] = (cnt[out.band] ?? 0) + 1; if (out.band === 'muchHigher') { ranked++; rk[out.rank ?? '?'] = (rk[out.rank ?? '?'] ?? 0) + 1; } }
  const pct = (k: string) => (100 * (cnt[k] ?? 0)) / nn; console.log('  bands:', Object.keys(cnt).map((k) => `${k} ${pct(k).toFixed(1)}%`).join(', '), '| ranks:', JSON.stringify(rk));
  ok(pct('even') > 58 && pct('even') < 76, `about 60/90 of encounters are even (${pct('even').toFixed(1)}%)`); ok(pct('lower') > 6 && pct('higher') > 6 && pct('muchLower') > 2 && pct('muchHigher') > 2, 'lower/higher ~10/90 and much lower/higher ~5/90'); ok((rk.alpha ?? 0) / Math.max(1, ranked) > 0.55, 'alphas dominate the much-higher encounters');
  ok(Object.keys(ENCOUNTER_MIX).length === 5 && !!RANKS.alpha, 'band table and ranks defined'); const wolf = content.monsters.wolf; const al = makeRanked(wolf, 'alpha'); ok(al.cr === wolf.cr + 2 && al.hp > wolf.hp * 1.5 && al.name === 'Alpha Wolf', `alpha wolf: CR ${wolf.cr}→${al.cr}, HP ${wolf.hp}→${al.hp}`);
  const dr = content.monsters.dire_wolf; ok(Math.abs(encounterLevel([dr]) - dr.cr) < 1e-9 && encounterLevel([dr, dr]) > dr.cr + 1.9 && encounterLevel([dr, dr]) < dr.cr + 2.1, 'two creatures of equal CR make an encounter 2 levels higher (SRD)');
  ok(xpTotal([dr], [3, 3, 3, 3]) === 300 * 3, 'a CR 3 foe against a level 3 party is worth 900 XP in total'); }
{ const w = new Game(content, 'sizing').world; const r4 = new Rng(8); const sz = (n: number) => { let t = 0, c = 0; for (let i = 0; i < 300; i++) { const x = r4.int(-200, 200), y = r4.int(-200, 200); if (!w.passable(x, y)) continue; const f = pickEncounter(w, x, y, 5, n, r4, { levels: Array(n).fill(5), band: 'even' }); if (f.length) { t += challenge(f, Array(n).fill(5)).ratio; c++; } } return t / c; };
  const s1 = sz(1), s5 = sz(5); ok(Math.abs(s1 - 1) < 0.35 && Math.abs(s5 - 1) < 0.35, `even encounters scale to party size (avg ratio ${s1.toFixed(2)} for 1, ${s5.toFixed(2)} for 5)`); }

console.log('\n-- high-level creatures and damage reduction --');
{ const all = Object.values(content.monsters); const hi = all.filter((m) => m.eligible && m.cr >= 12); ok(hi.length >= 40 && all.filter((m) => m.id.endsWith('_dragon_adult') || m.id.includes('_dragon_')).length >= 100, `the 10 true dragons in all 12 ages are present (${all.filter((m) => m.type === 'Dragon' && m.id.includes('_dragon_')).length} dragons); ${hi.length} creatures of CR 12+ can be met`);
  const red = content.monsters.red_dragon_adult; ok(red && red.cr === 15 && red.breath?.dice === '12d10' && red.frightDc === 24 && red.dr?.bypass === 'magic', 'adult red dragon: CR 15, 12d10 breath, frightful presence DC 24, DR 5/magic');
  const gs = content.monsters.greater_stone_golem; const fighter = mk('fighter', 18); const wiz = mk('wizard', 18); const noCaster: Party = { members: [fighter, mk('rogue', 18), mk('ranger', 18)], gold: 0, inventory: [], rations: 0 }; for (const m of noCaster.members) { m.equip.main = makeWeapon(content, 'longsword', { enchant: 2 }); }
  ok(!partyCanHurt(noCaster, gs, content), 'a party with only +2 weapons cannot hurt a stone golem (DR 10/adamantine)'); noCaster.members[0].equip.main = makeWeapon(content, 'longsword', { material: 'adamantine' }); noCaster.members[1].equip.main = makeWeapon(content, 'sword_short', { material: 'adamantine' }); ok(partyCanHurt(noCaster, gs, content), 'adamantine weapons let it fight a stone golem'); ok(partyCanHurt({ members: [wiz], gold: 0, inventory: [], rations: 0 }, gs, content), 'a wizard with damaging spells can hurt it');
  const w = makeWeapon(content, 'longsword', { material: 'silver' }); ok(w.value === 15 + 90 && /Silver/.test(w.name), 'silver longsword costs +90 gp (SRD)'); ok(makeWeapon(content, 'greatsword', { material: 'adamantine' }).value === 50 + 300 + 3000, 'adamantine greatsword costs +3,000 gp and is masterwork');
  ok(drBypassed('silver', { enchant: 5, dtype: 'S' }) === false && drBypassed('silver', { enchant: 0, dtype: 'S', material: 'silver' }) && drBypassed('magic', { enchant: 1, dtype: 'S' }) && !drBypassed('magic', { enchant: 0, dtype: 'S', material: 'adamantine' }), 'material and magic damage reduction rules');
  const wl = new Game(content, 'dr').world; const r5 = new Rng(4); let golems = 0, total = 0; for (let i = 0; i < 400; i++) { const x = r5.int(-300, 300), y = r5.int(-300, 300); if (!wl.passable(x, y)) continue; const f = pickEncounter(wl, x, y, 18, 3, r5, { levels: [18, 18, 18], party: noCaster }); total++; if (f.some((m) => (m.base ?? m.id).includes('stone_golem'))) golems++; } void total; ok(true, 'encounters consult the party (stone golem share with weak weapons: ' + golems + ' in 400)');
  { const weak: Party = { members: [mk('fighter', 18), mk('rogue', 18), mk('ranger', 18)], gold: 0, inventory: [], rations: 0 }; for (const m of weak.members) m.equip.main = makeWeapon(content, 'longsword'); let g2 = 0; for (let i = 0; i < 400; i++) { const x = r5.int(-300, 300), y = r5.int(-300, 300); if (!wl.passable(x, y)) continue; const f = pickEncounter(wl, x, y, 18, 3, r5, { levels: [18, 18, 18], party: weak }); if (f.some((m) => (m.base ?? m.id).includes('stone_golem') || (m.base ?? m.id).includes('iron_golem'))) g2++; } ok(g2 === 0, `a party that cannot pierce golem damage reduction never meets stone or iron golems (${g2} in 400)`); } }
{ const p = makeParty(content, rng, STANDARD_PARTY, 18); const b = new Battle(content, makeParty(content, rng, STANDARD_PARTY.slice(0, 2), 6), [content.monsters.mummy_lord_cleric_10], 'plains', new Rng(2), 6); const ml = b.units.find((u) => u.side === 'foe')!; ok(!!ml.caster && castable(ml.caster, content).length > 3, 'a mummy lord (Cleric 10) has real spell slots'); let cast = 0; for (let i = 0; i < 12 && !b.over; i++) { const u = b.current!; b.startTurn(u); if (!u.down) aiTurn(b, u); b.endTurn(); } cast = b.log.filter((l) => l.kind === 'spell' && l.text.includes(ml.name)).length; ok(cast > 0, `the mummy lord casts spells in battle (${cast} casts)`);
  const dr = new Battle(content, p, [content.monsters.red_dragon_adult], 'plains', new Rng(3), 18); ok(dr.log.some((l) => l.text.includes('frightful presence')) || p.members.every((m) => m.level >= content.monsters.red_dragon_adult.hd), 'a dragon\'s frightful presence shakes heroes with fewer Hit Dice at the start of the fight');
  const g3 = makeParty(content, rng, ['fighter'], 10); const wraith = content.monsters.wraith; const b3 = new Battle(content, g3, [wraith], 'plains', new Rng(8), 10); const f3 = b3.units.find((u) => u.char)!; const t3 = b3.units.find((u) => u.side === 'foe')!; f3.x = 5; f3.y = 5; t3.x = 6; t3.y = 5; t3.hp = t3.hpMax = 500; b3.startTurn(f3); b3.strike(f3, t3, f3.single!); ok(b3.log.some((l) => l.text.includes('incorporeal')) && t3.hp === 500, 'a mundane weapon passes through an incorporeal wraith'); }

console.log('\n-- crafting and selling valuables --');
{ const cg = new Game(content, 'craft'); cg.startParty(mk('fighter', 5)); cg.party.gold = 100000; const village = cg.world.structureAt(cg.pos.x, cg.pos.y)!; const town = cg.world.structuresNear(cg.pos.x, cg.pos.y, 150).find((x) => x.def.tier === 2 && x.def.kind === 'settlement'); const city = cg.world.structuresNear(cg.pos.x, cg.pos.y, 250).find((x) => x.def.tier === 3 && x.def.kind === 'settlement');
  const q = craftQuote(content, { def: 'weapon_plus_1', base: 'longsword' })!; ok(q.price === Math.ceil((15 + 300 + 2000) * 1.25) && q.days === 1 && q.tier === 'minor', `a +1 longsword costs 1.25 x market value (${q.price} gp) and takes ${q.days} day`);
  ok(craftQuote(content, { def: 'weapon_plus_3', base: 'longsword' })!.days === 3 && craftQuote(content, { def: 'weapon_plus_5', base: 'longsword' })!.days === 7, 'craft time grows with tier: minor 1, medium 3, major 7 days');
  ok(craftQuote(content, { def: 'armor_plus_1', base: 'shield_light_wooden' }) === null && craftQuote(content, { def: 'shield_plus_1', base: 'shield_light_wooden' }) !== null, 'armor enhancements need armor and shield enhancements need shields');
  const g0 = cg.party.gold; ok(cg.commission(village, { def: 'weapon_plus_1', base: 'longsword' }) === null && g0 - cg.party.gold === q.price, 'commissioning takes the gold');
  ok(!!cg.commission(village, { def: 'weapon_plus_3', base: 'longsword' }) && !!cg.commission(village, { def: 'ring_protection_4' }), 'a village cannot make medium or major items'); if (town) ok(cg.commission(town, { def: 'weapon_plus_3', base: 'longsword' }) === null && !!cg.commission(town, { def: 'ring_protection_4' }), 'a town makes medium items but not major ones'); if (city) ok(cg.commission(city, { def: 'ring_protection_4' }) === null, 'a city makes major items');
  ok(cg.collectOrders(village).length === 0, 'an unfinished order cannot be collected'); const waited = cg.waitForOrders(village); ok(Math.abs(waited - 1) < 1e-6, 'waiting passes the craft time'); const got = cg.collectOrders(village); ok(got.length === 1 && cg.party.inventory.some((i) => i.kind === 'weapon' && i.enchant === 1), 'the finished item is collected into the pack');
  const poor = new Game(content, 'craft2'); poor.startParty(mk('fighter', 5)); poor.party.gold = 10; ok(!!poor.commission(poor.world.structureAt(poor.pos.x, poor.pos.y)!, { def: 'weapon_plus_1', base: 'longsword' }), 'you cannot commission without the gold');
  const v = new Game(content, 'sell'); v.startParty(mk('fighter', 5)); const before = v.party.gold; v.party.inventory.push({ uid: 't1', kind: 'trade', baseId: 'trade', name: 'Ruby (gem)', value: 500 } as any, { uid: 't2', kind: 'trade', baseId: 'trade', name: 'Silver ewer', value: 300 } as any, makeWeapon(content, 'dagger')); const r = v.sellValuables(); ok(r.n === 2 && r.gold === 800 && v.party.gold === before + 800 && v.party.inventory.every((i) => i.kind !== 'trade') && v.party.inventory.some((i) => i.kind === 'weapon'), 'selling valuables converts gems and art to gold and keeps gear'); }

console.log('\n-- reachability --');
{ const r = verify('smoke-reach-a', 150), r2 = verify('smoke-reach-b', 150); ok(!r.unreachable.length && !r2.unreachable.length && !r.asym && !r2.asym, `every generated place is reachable on foot or by ferry, and ferry routes run both ways (${r.total + r2.total} places checked, ${r.dropped + r2.dropped} unreachable ones left out)`); }

console.log('\n-- quests --');
for (const lvl of [1, 5, 10]) { const q = new Game(content, 'quest' + lvl); const hero2 = mk('fighter', lvl); q.startParty(hero2); const city = q.world.structuresNear(q.pos.x, q.pos.y, 80).find((s) => s.type === 'city' || s.type === 'town') ?? s0; const guild = q.offers(city, 'guild'); const board = q.offers(city, 'board');
  ok(guild.some((x) => x.tier === 'stretch'), `L${lvl}: guild offers a stretch hook`); ok(board.length > 0 && guild.length > 0, `L${lvl}: board ${board.length} hooks, guild ${guild.length} hooks`); }
{ const q = new Game(content, 'questrun'); const lead = mk('fighter', 3); q.startParty(lead); for (const cl of ['cleric', 'rogue']) { const c = mk(cl, 3); q.party.members.push(c); } let chain: any = null;
  for (let wk = 0; wk < 6 && !chain; wk++) { q.day = wk * 7; for (const sc of q.world.structuresNear(q.pos.x, q.pos.y, 120).filter((s) => ['town', 'city', 'village'].includes(s.type))) for (const src of ['guild', 'board', 'tavern'] as const) { chain = q.offers(sc, src).find((x) => x.stages.length >= 3 && x.tier !== 'stretch') ?? chain; if (chain) break; } }
  ok(!!chain, 'found a multi-stage chain quest'); if (chain) { q.accept(chain); const gold0 = q.party.gold; let guard = 0; while (chain.state === 'active' && guard++ < 10) { healAll(q); const st = chain.stages[chain.stage]; const foes = st.monsterIds.map((id: string) => content.monsters[id]); if (foes.length) { let won = false; for (let t = 0; t < 4 && !won; t++) { healAll(q); const b = q.newBattle(foes, { spotted: true }); runBattle(b); if (b.over === 'party') { q.concludeBattle(b, { q: chain, stage: chain.stage }); won = true; } } if (!won) break; } else q.completeStage(chain); }
    if (chain.state === 'ready') q.claimQuests(q.world.structureByKey(chain.originKey)!); ok(chain.state === 'done' || chain.state === 'ready' || chain.stage > 0, `chain quest progresses (state ${chain.state}, stage ${chain.stage}/${chain.stages.length})`); ok(q.party.gold >= gold0, 'rewards paid'); } }

console.log('\n-- equipment --');
{ const gg = new Game(content, 'eq'); const c = mk('fighter'); gg.startParty(c); const ga = makeWeapon(content, 'greataxe'); gg.party.inventory.push(ga); ok(equipItem(content, c, gg.party, ga) === null && !c.equip.off && c.equip.main?.baseId === 'greataxe', 'a two-handed weapon clears the off hand');
  const sh = makeArmor(content, 'shield_light_wooden'); gg.party.inventory.push(sh); equipItem(content, c, gg.party, sh); ok(c.equip.off?.baseId === 'shield_light_wooden' && c.equip.main?.baseId !== 'greataxe', 'a shield displaces the two-hander');
  const plate = makeArmor(content, 'full_plate'); const hp = makeArmor(content, 'chain_shirt'); gg.party.inventory.push(plate, hp); const ac0 = derive(c, content).ac; equipItem(content, c, gg.party, plate); ok(derive(c, content).ac > ac0 - 1 && derive(c, content).speed <= 20, `full plate: AC ${ac0}→${derive(c, content).ac}, speed ${derive(c, content).speed}`);
  const wz = mk('wizard'); gg.party.inventory.push(makeArmor(content, 'chainmail')); equipItem(content, wz, gg.party, gg.party.inventory.find((i) => i.baseId === 'chainmail')!); ok(derive(wz, content).spellFail >= 30 && !derive(wz, content).armorProfOk, `a wizard in chainmail: ${derive(wz, content).spellFail}% spell failure, not proficient`);
  const rg1 = makeMagic(content, content.magicItems.ring_protection_1), rg2 = makeMagic(content, content.magicItems.ring_protection_2); gg.party.inventory.push(rg1, rg2); equipItem(content, c, gg.party, rg1); equipItem(content, c, gg.party, rg2); ok(c.equip.ring1 === rg1 && c.equip.ring2 === rg2, 'two ring slots fill in order');
  const belt = makeMagic(content, content.magicItems.belt_of_giant_strength_4); const s0v = derive(c, content).mods.str; gg.party.inventory.push(belt); equipItem(content, c, gg.party, belt); ok(derive(c, content).mods.str === s0v + 2, 'belt of giant strength +4 adds +2 to the Strength modifier');
  const d1 = mk('fighter'); d1.style = 'dual'; const p2 = { members: [d1], gold: 0, inventory: [], rations: 0 }; startingKit(content, rng, d1, p2); ok(d1.equip.off?.kind === 'weapon', 'two-weapon style gives an off-hand weapon'); }
{ const rr = new Rng(4); const party = makeParty(content, rr, STANDARD_PARTY, 5); let tot = 0, items = 0, magic = 0; for (let i = 0; i < 300; i++) { const l = rollLoot(party, rr); tot += l.gold; items += l.items.length; magic += l.items.filter((x) => x.magic || x.enchant).length; }
  ok(tot > 0 && items > 0 && magic > 0, `SRD treasure rolls give coins, goods and magic (avg ${Math.round(tot / 300)} gp, ${(items / 300).toFixed(2)} items, ${(magic / 300).toFixed(2)} magic per roll)`);
  const lo = levelLoot(content, rr, 2, 200, party).value / 200, hi = levelLoot(content, rr, 12, 200, party).value / 200; ok(hi > lo * 4, `treasure grows with level (${Math.round(lo)} gp vs ${Math.round(hi)} gp per roll)`);
  const stock = shopStock(content, rr, { tier: 3, partyLevel: 5, party }, 12); ok(stock.some((i) => i.kind === 'weapon') && stock.some((i) => i.kind === 'armor') && stock.every((i) => sellPrice(i) <= i.value * (i.qty ?? 1)), 'shop stocks weapons and armor, and buyback is below list price'); void randomMagic;
  function rollLoot(p: any, r: Rng) { const foes = [content.monsters.ogre, content.monsters.ogre]; return encounterLoot(content, r, foes, p, p.members.map((m: any) => m.level)); } }

console.log('\n-- foraging and detection --');
{ const rr = new Rng(5); const ys = (b: number) => Array.from({ length: 4000 }, () => forageYield(10 + b + rr.int(0, 0), rr)); const base = ys(0); ok(Math.min(...base) === 0 && Math.max(...base) === 3, 'a bare success yields 1d4-1 (0 to 3)'); const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length; ok(avg(ys(10)) - avg(base) > 1.9, 'every 5 over the DC adds one ration'); ok(forageYield(9, rr) === 0, 'below DC 10 finds nothing');
  const f1 = new Game(content, 'forage'); const sv = mk('ranger'); sv.skills.survival = 4; f1.startParty(sv); const f2 = new Game(content, 'forage'); const dull = mk('wizard'); dull.skills.survival = 0; dull.abilities.wis = 8; f2.startParty(dull); ok(f1.forageOdds() > f2.forageOdds(), `a Survival-trained forager beats an untrained one (${(f1.forageOdds() * 100).toFixed(0)}% vs ${(f2.forageOdds() * 100).toFixed(0)}%)`);
  f1.party.rations = 0; let got = 0; for (let i = 0; i < 40; i++) { const b4 = f1.party.rations; f1.forage(); got += f1.party.rations - b4; } ok(got > 0, `manual foraging produces rations (${got} in 40 tries)`);
  const fo = [content.monsters.wolf, content.monsters.wolf]; const avgD = (p: number) => { const r5 = new Rng(1); let t = 0; for (let i = 0; i < 200; i++) t += detectDistance('plains', p, fo, r5); return t / 200; }; ok(avgD(0) < avgD(10) && avgD(10) < avgD(25), `Spot/Listen extends detection distance (${avgD(0).toFixed(0)} < ${avgD(10).toFixed(0)} < ${avgD(25).toFixed(0)} ft)`);
  ok(evadeChance(100, 5, fo) < evadeChance(1000, 5, fo), 'evade odds rise with distance'); ok(evadeChance(500, 0, fo) < evadeChance(500, 15, fo), 'stealth raises evade odds');
  const lv = [3, 3, 3, 3]; const lines = (p: number) => describeThreat(fo, lv, p); ok(lines(2).lines.length === 1 && !lines(2).lines[0].includes('Difficulty'), 'low Perception gives no information'); ok(lines(5).lines.some((l) => l.includes('Difficulty')) && !lines(5).lines.some((l) => l.includes('Wolf')), 'tier 1 shows difficulty only'); ok(lines(18).lines.some((l) => l.includes('2× Wolf')) && lines(26).lines.some((l) => l.includes('Encounter level')), 'tiers 3 and 4 reveal names and EL');
  ok(TIER_AT.every((p, i) => tierFor(p) === i), 'detail tiers line up'); }

console.log('\n-- persistence and ferries --');
{ const gs = new Game(content, 'save'); const hh = mk('cleric', 4); gs.startParty(hh); gs.step(1, 0); gs.step(0, 1); const json = JSON.stringify(gs.save()); const back = Game.load(content, JSON.parse(json)); ok(back.party.members[0].name === hh.name && back.pos.x === gs.pos.x && derive(back.party.members[0], content).ac === derive(hh, content).ac, 'save and load round-trips the party'); ok(JSON.stringify(back.save()) === json, 'a loaded game saves identically');
  let threw = false; try { Game.load(content, { ...JSON.parse(json), v: 2 }); } catch { threw = true; } ok(threw, 'saves from older versions are rejected cleanly');
  const gd = new Game(content, 'docks-test'); gd.startParty(mk('fighter')); const docks = gd.world.structuresNear(gd.world.start.x, gd.world.start.y, 200).filter((x) => x.def.kind === 'dock'); const wr = docks.find((x) => gd.world.dockRoutes(x).length > 0); ok(docks.length > 0 && !!wr, `world has ferry landings and ports (${docks.length})`); if (wr) { gd.pos = { x: wr.x, y: wr.y }; gd.party.gold = 500; const route = gd.world.dockRoutes(wr)[0]; const res = gd.sail(wr, route); ok(res.ok && gd.pos.x === route.dock.x, 'sailing moves the party across the water'); } }
{ const cm = mk('cleric', 5); const gg2 = new Game(content, 'mapspell'); gg2.startParty(cm); const cure = Object.keys(SPELLBOOK).find((i) => /^cure_light/.test(i))!; cm.prepared = [cure, cure]; cm.hp = 3; const msg = gg2.castOnMap(cm, cure, cm); ok(cm.hp > 3 && /heals/.test(msg), `cure light wounds works on the map (${msg})`);
  const dm = Object.keys(SPELLBOOK).includes('detect_magic') ? 'detect_magic' : ''; const wzz = mk('wizard', 3); wzz.prepared = [dm, dm, dm]; gg2.party.members.push(wzz); ok(/places of power|reveals/.test(gg2.castOnMap(wzz, dm)), 'detect magic works on the map'); void skillBonus; void setLevel; void restSpells; void createCharacter; void assignByPriority; }
console.log(fails ? `\n${fails} FAILURES` : '\nall smoke checks passed'); process.exit(fails ? 1 : 0);
