import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { createCharacter, autoDevelop, assignByPriority, rollStatArray, derive, knownSpells } from '../src/rules/character';
import { Rng } from '../src/core/rng';
import { currentStage } from '../src/quests/quests';
import { Battle } from '../src/rules/combat';
import { makeGear } from '../src/rules/items';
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
      if (arm && !caster) m.equip.armor = makeGear(content, r, 'armor', arm, level >= 6 ? 'high' : 'standard', level >= 5 ? ['warding'] : []);
      if (!caster && m.vocationId !== 'rogue' && level >= 2) m.equip.shield = makeGear(content, r, 'shield', level >= 6 ? 'kiteshield' : 'roundshield', 'standard', level >= 7 ? ['stalwart'] : []);
      if (m.equip.weapon && level >= 4 && !caster) m.equip.weapon = makeGear(content, r, 'weapon', m.equip.weapon.baseId, 'high', level >= 6 ? ['keen'] : []);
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
// save / load roundtrip
const sv = JSON.parse(JSON.stringify(g.save())); const g2 = Game.load(content, sv); ok(g2.party.members.length === g.party.members.length && g2.quests.length === g.quests.length && g2.world.exploredCount() === g.world.exploredCount(), 'save/load roundtrip');
console.log(fails ? `\n${fails} FAILED` : '\nall smoke checks passed'); process.exit(fails ? 1 : 0);
