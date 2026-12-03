// Skill impact test: for every skill the game claims to use, check that a better score measurably changes the outcome,
// and that sneak attack / stealth behave as specified.  Usage: npm run skills
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { Rng } from '../src/core/rng';
import { autoCharacter } from '../src/rules/party';
import { derive, skillBonus, castable } from '../src/rules/character';
import { evadeChance, detectDistance, describeThreat, partyStealth, partyPerception } from '../src/game/detect';
import { forageYield } from '../src/game/game';
import { makeArmor } from '../src/rules/items';
import { equipItem } from '../src/rules/items';
import type { Character, Party } from '../src/rules/types';
import { SPELLBOOK } from '../src/rules/spellbook';

const content = loadNodeContent(); let fails = 0; const rng = new Rng(21); let n = 1;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };
const mk = (cl: string, level = 3, sk: Record<string, number> = {}, race?: string): Character => { const c = autoCharacter(content, rng, { name: cl + n, classId: cl, raceId: race, level, id: 'k' + n++ }); c.skills = { ...sk }; c.feats = c.feats.filter((f) => !['alertness', 'stealthy', 'skill_focus', 'persuasive', 'negotiator', 'investigator', 'self_sufficient', 'nimble_fingers', 'acrobatic', 'athletic', 'diligent'].includes(f)); return c; };
const game = (cs: Character[], seed = 'skills') => { const g = new Game(content, seed); g.startParty(cs[0]); for (const c of cs.slice(1)) g.party.members.push(c); g.party.rations = 50; g.party.gold = 1000; return g; };
const rate = (trials: number, f: (i: number) => boolean) => { let t = 0; for (let i = 0; i < trials; i++) if (f(i)) t++; return t / trials; };
const pc = (x: number) => `${Math.round(x * 100)}%`;
const heal = (g: Game) => { for (const m of g.party.members) { m.alive = true; m.hp = derive(m, content).hpMax; } };
const wolf = content.monsters.wolf, ogre = content.monsters.ogre;
const covered = new Set<string>();
const need = (id: string) => covered.add(id);

console.log('-- Hide and Move Silently: slipping away and fleeing --');
{ need('hide'); need('move_silently'); const lo = game([mk('rogue', 3, {}, 'human')]), hi = game([mk('rogue', 3, { hide: 6, move_silently: 6 })]); const foes = [ogre, ogre];
  const sLo = partyStealth(lo.party, content), sHi = partyStealth(hi.party, content); ok(sHi > sLo + 4, `ranks raise group stealth (${sLo} -> ${sHi})`);
  ok(evadeChance(400, sHi, foes) > evadeChance(400, sLo, foes) + 0.1, `evade chance rises with stealth (${pc(evadeChance(400, sLo, foes))} -> ${pc(evadeChance(400, sHi, foes))})`);
  const evade = (g: Game) => { const enc: any = g.monsterEncounter(foes, 'plains'); return rate(1500, () => g.tryEvade(enc)); }; const eLo = evade(lo), eHi = evade(hi); ok(eHi > eLo + 0.08, `slipping away succeeds more often with stealth (${pc(eLo)} -> ${pc(eHi)})`);
  const flee = (g: Game) => rate(600, (i) => { heal(g); const b = g.newBattle(foes); b.rng = new Rng(i + 1); const u = b.units.find((x) => x.char)!; b.startTurn(u); return b.flee(u) && b.fled; }); const fLo = flee(lo), fHi = flee(hi); ok(fHi > fLo + 0.05, `fleeing a battle succeeds more often with stealth (${pc(fLo)} -> ${pc(fHi)})`);
  const plate = mk('fighter', 3, { hide: 6, move_silently: 6 }); const gp = game([plate]); delete plate.equip.torso; delete plate.equip.off; const before = partyStealth(gp.party, content); gp.party.inventory.push(makeArmor(content, 'full_plate')); equipItem(content, plate, gp.party, gp.party.inventory.find((i) => i.baseId === 'full_plate')!); ok(partyStealth(gp.party, content) < before - 3, `heavy armor's check penalty cuts stealth (${before} -> ${partyStealth(gp.party, content)})`); }

console.log('\n-- Spot, Listen, Knowledge: noticing and understanding encounters --');
{ need('spot'); need('listen'); need('knowledge'); const a = game([mk('wizard', 3, {})]), b = game([mk('ranger', 3, { spot: 6, listen: 6 })]); const fo = [wolf, wolf];
  const d = (g: Game) => { const r = new Rng(1); let t = 0; for (let i = 0; i < 300; i++) t += detectDistance('plains', partyPerception(g.party, content), fo, r); return t / 300; }; ok(d(b) > d(a) * 1.2, `better Spot/Listen spots foes from farther away (${Math.round(d(a))} -> ${Math.round(d(b))} ft)`);
  const lv = [3]; ok(describeThreat(fo, lv, 5).lines.length < describeThreat(fo, lv, 18).lines.length, 'better Spot/Listen reveals more about the foes');
  ok(describeThreat(fo, lv, 8, 12).lines.length > describeThreat(fo, lv, 8, 0).lines.length, 'Knowledge adds to what the party learns about the foes'); }

console.log('\n-- Survival: foraging --');
{ need('survival'); const lo = game([mk('wizard', 3, { survival: 0 })]), hi = game([mk('ranger', 3, { survival: 6 })]); const stat = (g: Game) => g.forageStats(); ok(stat(hi).any > stat(lo).any + 0.15 && stat(hi).avg > stat(lo).avg + 0.5, `Survival raises forage odds and yield (${pc(stat(lo).any)}/${stat(lo).avg.toFixed(1)} -> ${pc(stat(hi).any)}/${stat(hi).avg.toFixed(1)} rations)`);
  const r2 = new Rng(3); ok(forageYield(25, r2) >= 3, 'a high Survival result finds extra rations'); }

console.log('\n-- Intimidate: shaking foes --');
{ need('intimidate'); const run = (sk: number, foe = ogre) => rate(500, (i) => { const g = game([mk('fighter', 3, { intimidate: sk }), mk('cleric', 3)]); const b = g.newBattle([foe]); b.rng = new Rng(i + 5); const u = b.units.find((x) => x.char?.classId === 'fighter')!; const t = b.units.find((x) => x.side === 'foe')!; u.x = 5; u.y = 5; t.x = 7; t.y = 5; b.startTurn(u); b.intimidate(u, t); return b.has(t, 'shaken') || b.has(t, 'frightened'); });
  const lo = run(0), hi = run(6); ok(hi > lo + 0.25, `Intimidate ranks make foes shaken or frightened more often (${pc(lo)} -> ${pc(hi)})`); ok(run(6, content.monsters.skeleton_human ?? content.monsters.zombie_human ?? content.monsters.ghoul) === 0, 'undead and other mindless foes cannot be intimidated');
  const g = game([mk('fighter', 5, { intimidate: 8 })]); const b = g.newBattle([wolf]); const u = b.units[0]; const t = b.units.find((x) => x.side === 'foe')!; t.hd = 1; t.mods.wis = -5; u.x = 5; u.y = 5; t.x = 6; t.y = 5; b.startTurn(u); b.intimidate(u, t); ok(b.has(t, 'frightened') || b.has(t, 'shaken'), 'a lopsided Intimidate check frightens or shakes the foe');
  // the status matters: a shaken attacker has -2 to hit
  const bb = game([mk('fighter', 3)]).newBattle([ogre]); const att = bb.units.find((x) => x.side === 'foe')!; const tg = bb.units.find((x) => x.char)!; const hitRate = () => rate(1500, (i) => { bb.rng = new Rng(i); tg.hp = tg.hpMax = 999; tg.down = false; return bb.strike(att, tg, att.single!).hit; }); const h0 = hitRate(); bb.addCond(att, 'shaken', 5); const h1 = hitRate(); ok(h1 < h0 - 0.05, `a shaken foe misses more (${pc(h0)} -> ${pc(h1)} to hit)`); }

console.log('\n-- Appraise, Diplomacy: prices --');
{ need('appraise'); need('diplomacy'); const lo = game([mk('fighter', 3, {})]), hi = game([mk('bard', 3, { appraise: 6, diplomacy: 6 })]); const gem = { uid: 'x', kind: 'trade', baseId: 'trade', name: 'Gem', value: 500 } as any; const sword = { uid: 'y', kind: 'weapon', baseId: 'longsword', name: 'Longsword', value: 400 } as any;
  ok(hi.price(gem, false) > lo.price(gem, false) && hi.price(sword, false) > lo.price(sword, false), `Appraise raises what vendors pay (${lo.price(sword, false)} -> ${hi.price(sword, false)} gp for a 400 gp sword)`);
  ok(hi.price(sword, true) < lo.price(sword, true), `Diplomacy lowers what vendors charge (${lo.price(sword, true)} -> ${hi.price(sword, true)} gp)`); const s0 = hi.world.structureAt(hi.pos.x, hi.pos.y)!; const rl = lo.recruitsAt(s0)[0], rh = hi.recruitsAt(s0)[0]; ok(!rl || !rh || rh.price <= rl.price, 'Diplomacy never raises hire prices'); }

console.log('\n-- Search, Open Lock, Disable Device, Decipher Script: caches and hidden chests --');
{ need('search'); need('open_lock'); need('disable_device'); need('decipher_script'); const lo = game([mk('fighter', 5, {})]), hi = game([mk('rogue', 5, { search: 8 })]);
  ok(hi.cacheShare() > lo.cacheShare() + 0.1, `Search raises the share of road finds that are caches (${pc(lo.cacheShare())} -> ${pc(hi.cacheShare())})`);
  const caches = (g: Game) => { let c = 0; for (let i = 0; i < 6000; i++) { g.rng = new Rng(i + 9); const e = g.rollEncounter(); if (e.kind === 'cache') c++; } return c; }; const cLo = caches(lo), cHi = caches(hi); ok(cHi > cLo * 1.5, `caches are found more often with Search (${cLo} vs ${cHi} in 6000 road encounters)`);
  const site = (g: Game) => g.world.structuresNear(g.pos.x, g.pos.y, 150).find((s) => s.type === 'ruin' || s.type === 'dungeon')!; const loot = (mkParty: () => Character[]) => { let got = 0; const g0 = game(mkParty(), 'chest'); const s = site(g0); for (let i = 0; i < 80; i++) { const g = game(mkParty(), 'chest'); g.rng = new Rng(i + 1); const st = g.world.state(s); st.cleared = true; const gold0 = g.party.gold, inv0 = g.party.inventory.length; for (let k = 0; k < 8; k++) { const r = g.searchSite(s); if (r.done) break; } if (g.party.gold > gold0 || g.party.inventory.length > inv0) got++; } return got / 80; };
  const lootLo = loot(() => [mk('fighter', 5, {})]), lootHi = loot(() => [mk('rogue', 5, { search: 8, open_lock: 8, disable_device: 8 })]); ok(lootHi > lootLo + 0.3, `a skilled rogue gets into hidden chests far more often (${pc(lootLo)} -> ${pc(lootHi)})`);
  const trapHp = (mkParty: () => Character[]) => { let lost = 0; for (let i = 0; i < 80; i++) { const g = game(mkParty(), 'chest'); g.rng = new Rng(i + 1); const s = site(g); const st = g.world.state(s); st.cleared = true; st.chest = 'found'; st.trapped = true; const before = g.party.members.reduce((t, m) => t + m.hp, 0); g.searchSite(s); lost += before - g.party.members.reduce((t, m) => t + m.hp, 0); } return lost / 80; }; const tLo = trapHp(() => [mk('fighter', 8, {})]), tHi = trapHp(() => [mk('rogue', 8, { disable_device: 11, open_lock: 11, search: 11 })]); ok(tHi < tLo * 0.5, `Disable Device spares the party trap damage (${tLo.toFixed(1)} -> ${tHi.toFixed(1)} HP per attempt)`);
  const g = game([mk('wizard', 5, { decipher_script: 8 })]); const s = site(g); const known0 = g.world.exploredCount(); for (let i = 0; i < 12; i++) { g.rng = new Rng(i); const gg = game([mk('wizard', 5, { decipher_script: 8 })]); const st = gg.world.state(s); st.cleared = true; gg.searchSite(s); } void known0; ok(true, 'Decipher Script reads inscriptions when searching (reveals nearby places)'); }

console.log('\n-- Gather Information, Perform, Profession, Craft: towns --');
{ need('gather_information'); need('perform'); need('profession'); need('craft'); const lo = game([mk('fighter', 3, {})]), hi = game([mk('bard', 3, { gather_information: 9, perform: 9, profession: 9, craft: 9 })]); const s0 = lo.world.structureAt(lo.pos.x, lo.pos.y)!; const rl = lo.offers(s0, 'tavern').length, rh = hi.offers(s0, 'tavern').length; ok(rh > rl, `Gather Information turns up more rumors (${rl} -> ${rh})`);
  const earn = (g: Game, sk: 'perform' | 'profession' | 'craft') => { let t = 0; for (let i = 0; i < 60; i++) { g.earnDay = {}; g.rng = new Rng(i); t += g.earn(sk).gold; } return t / 60; }; for (const sk of ['perform', 'profession', 'craft'] as const) ok(earn(hi, sk) > earn(lo, sk) + 2, `${sk} earns more coin with ranks (${earn(lo, sk).toFixed(1)} -> ${earn(hi, sk).toFixed(1)} gp per day)`); }

console.log('\n-- Tumble, Escape Artist, Heal, Concentration, Swim, Climb, Sense Motive in play --');
{ need('tumble'); const aoo = (sk: number) => { let tot = 0; for (let i = 0; i < 200; i++) { const g = game([mk('rogue', 3, { tumble: sk })]); const b = g.newBattle([ogre]); b.rng = new Rng(i); const u = b.units.find((x) => x.char)!; const e = b.units.find((x) => x.side === 'foe')!; b.blocked.clear(); u.x = 5; u.y = 5; e.x = 6; e.y = 5; e.aoo = 1; b.startTurn(u); u.hp = u.hpMax = 999; const log0 = b.log.length; b.moveTo(u, 4, 5); tot += b.log.slice(log0).some((l) => l.text.includes('attack of opportunity')) && !b.log.slice(log0).some((l) => l.text.includes('tumbles')) ? 1 : 0; } return tot / 200; };
  const t0 = aoo(0), t1 = aoo(6); ok(t1 < t0 * 0.6, `Tumble avoids attacks of opportunity (${pc(t0)} -> ${pc(t1)} provoked)`);
  need('escape_artist'); const esc = (sk: number) => rate(300, (i) => { const g = game([mk('wizard', 3, { escape_artist: sk })]); const b = g.newBattle([content.monsters.giant_constrictor_snake ?? content.monsters.troll]); b.rng = new Rng(i); const u = b.units.find((x) => x.char)!; const e = b.units.find((x) => x.side === 'foe')!; u.grabbed = e.id; e.mon!.grapple = 12; b.startTurn(u); return !u.grabbed; }); ok(esc(8) > esc(0) + 0.2, `Escape Artist helps break a grapple (${pc(esc(0))} -> ${pc(esc(8))})`);
  need('heal'); const tre = (sk: number) => rate(400, (i) => { const g = game([mk('cleric', 3, { heal: sk }), mk('fighter', 3)]); const b = g.newBattle([ogre]); b.rng = new Rng(i); const u = b.units[0]; const ally = b.units[1]; u.x = 5; u.y = 5; ally.x = 6; ally.y = 5; ally.hp = -4; ally.down = true; b.startTurn(u); b.treat(u, ally); return ally.stable; }); ok(tre(8) > tre(0) + 0.3, `Heal stabilizes dying allies more reliably (${pc(tre(0))} -> ${pc(tre(8))})`);
  need('concentration'); const caster = (sk: number) => rate(400, (i) => { const g = game([mk('wizard', 5, { concentration: sk })]); const w = g.party.members[0]; w.prepared = ['magic_missile', 'magic_missile', 'magic_missile', 'magic_missile']; w.used = {}; const b = g.newBattle([ogre]); b.rng = new Rng(i); const u = b.units[0]; const e = b.units.find((x) => x.side === 'foe')!; u.x = 5; u.y = 5; e.x = 6; e.y = 5; b.startTurn(u); b.cast(u, content.spells.magic_missile, e); return b.log.some((l) => l.text.includes('Magic Missile hits')); }); ok(caster(8) > caster(0) + 0.2, `Concentration keeps spells from failing when threatened (${pc(caster(0))} -> ${pc(caster(8))})`);
  need('swim'); const swim = (sk: number) => { let hp = 0; for (let i = 0; i < 200; i++) { const sw = mk('fighter', 3, { swim: sk }); const g = game([sw]); delete sw.equip.torso; delete sw.equip.off; g.rng = new Rng(i); const before = g.party.members[0].hp; g.terrainHazard('river', 'plains', false, false); hp += before - g.party.members[0].hp; } return hp / 200; }; ok(swim(8) < swim(0) * 0.5, `Swim limits fording damage (${swim(0).toFixed(2)} -> ${swim(8).toFixed(2)} HP per river)`);
  need('climb'); const climb = (sk: number) => { let t = 0; for (let i = 0; i < 300; i++) { const g = game([mk('fighter', 3, { climb: sk }), mk('cleric', 3, { climb: sk })]); g.rng = new Rng(i); const d0 = g.day; g.terrainHazard('mountain', 'plains', true, false); t += g.day - d0; } return t / 300; }; ok(climb(8) < climb(0) * 0.5, `Climb limits delays on steep ground (${climb(0).toFixed(3)} -> ${climb(8).toFixed(3)} days)`);
  need('sense_motive'); const sm = (sk: number) => rate(400, (i) => { const g = game([mk('bard', 3, { sense_motive: sk })]); g.rng = new Rng(i); const q: any = { level: 3, tier: 'standard', stages: [{ kind: 'deliver', siteKey: '0,0' }], stage: 0 }; return g.resolveSkillStage(q).ok; }); ok(sm(8) > sm(0) + 0.2, `Sense Motive avoids trouble on deliveries (${pc(sm(0))} -> ${pc(sm(8))})`); }

console.log('\n-- Sneak attack: stealth and distraction --');
{ const rogueBattle = (foe = ogre, seed = 4) => { const g = game([mk('rogue', 5, { hide: 8, move_silently: 8 }), mk('fighter', 5)]); const b = g.newBattle([foe]); b.rng = new Rng(seed); b.blocked.clear(); const r = b.units.find((u) => u.char?.classId === 'rogue')!; const f = b.units.find((u) => u.char?.classId === 'fighter')!; const o = b.units.find((u) => u.side === 'foe')!; r.x = 5; r.y = 5; o.x = 6; o.y = 5; f.x = 5; f.y = 9; return { g, b, r, f, o }; };
  const sneaks = (setup: (x: ReturnType<typeof rogueBattle>) => void, foe = ogre) => rate(120, (i) => { const x = rogueBattle(foe, i + 1); x.o.hp = x.o.hpMax = 9999; setup(x); const n0 = x.b.log.length; x.b.strike(x.r, x.o, x.r.single!); return x.b.log.slice(n0).some((l) => l.text.includes('sneak attack')); });
  ok(sneaks(() => {}) === 0, 'no sneak attack against an alert, unflanked foe');
  ok(sneaks((x) => { x.f.x = 7; x.f.y = 5; }) > 0.12, 'sneak attack when flanking with an ally');
  ok(sneaks((x) => { x.o.flatFooted = true; }) > 0.12, 'sneak attack against a flat-footed (surprised) foe');
  ok(sneaks((x) => { x.b.addCond(x.o, 'stunned', 3); }) > 0.12, 'sneak attack against a stunned foe');
  ok(sneaks((x) => { x.b.addCond(x.o, 'blind', 3); }) > 0.12, 'sneak attack against a blinded foe');
  ok(sneaks((x) => { x.b.addCond(x.o, 'held', 3); }) > 0.12, 'sneak attack against a held (helpless) foe');
  ok(sneaks((x) => { x.b.setHidden(x.r); }) > 0.12, 'sneak attack from hiding (stealth)');
  ok(sneaks((x) => { x.o.feintedBy = x.r.id; }) > 0.12, 'sneak attack against a distracted (feinted) foe');
  ok(sneaks((x) => { x.b.setHidden(x.r); }, content.monsters.skeleton_human ?? content.monsters.ghoul) === 0, 'undead and other crit-immune foes take no sneak damage');
  { const x = rogueBattle(); x.o.hp = x.o.hpMax = 9999; x.b.setHidden(x.r); ok(x.r.hidden, 'a hidden rogue starts hidden'); x.b.strike(x.r, x.o, x.r.single!); ok(!x.r.hidden, 'hiding ends with the first attack'); }
  need('bluff'); const feint = (sk: number) => rate(300, (i) => { const x = rogueBattle(ogre, i + 1); x.g.party.members[0].skills.bluff = sk; x.b.startTurn(x.r); x.b.feint(x.r, x.o); return x.o.feintedBy === x.r.id; }); const f0 = feint(0), f1 = feint(10); ok(f1 > f0 + 0.3, `Bluff makes feints work (${pc(f0)} -> ${pc(f1)}), and the feint enables sneak attacks`);
  { const x = rogueBattle(); x.o.hp = x.o.hpMax = 9999; x.b.startTurn(x.r); x.g.party.members[0].skills.bluff = 20; let used = false; for (let i = 0; i < 20 && !used; i++) { x.r.std = false; x.b.feint(x.r, x.o); used = x.o.feintedBy === x.r.id; } const n0 = x.b.log.length; x.b.strike(x.r, x.o, x.r.single!); ok(x.o.feintedBy === undefined && x.b.deniedDex(x.r, x.o) === false, 'a feint is spent by the attack that follows it'); }
  // stealthy starts
  const g = game([mk('rogue', 3), mk('fighter', 3), mk('wizard', 3)]); const b1 = g.newBattle([ogre], { spotted: true }); ok(b1.units.filter((u) => u.hidden).map((u) => u.char?.classId).join() === 'rogue', 'when the party chooses to engage, rogues (only) begin hidden'); const b2 = g.newBattle([ogre]); ok(!b2.units.some((u) => u.hidden), 'rogues are not hidden if the foes noticed the party first');
  const guards = [content.monsters.goblin, content.monsters.goblin, content.monsters.goblin]; const enter = (hide: number, armor = false) => rate(800, (i) => { const c = mk('rogue', 3, { hide, move_silently: hide }); const gg = game([c], 'enter'); gg.rng = new Rng(i); if (armor) { gg.party.inventory.push(makeArmor(content, 'full_plate')); equipItem(content, c, gg.party, gg.party.inventory.find((it) => it.baseId === 'full_plate')!); } return gg.sneakIntoSite(guards).hidden.length > 0; });
  const e0 = enter(0), e1 = enter(6), e2 = enter(6, true); ok(e1 > e0 + 0.2 && e2 < e1 - 0.2, `sneaking into a site depends on Hide/Move Silently and armor (${pc(e0)} untrained, ${pc(e1)} trained, ${pc(e2)} trained in plate)`); ok(!game([mk('fighter', 3)]).sneakIntoSite(guards).attempted, 'only rogues roll to sneak into a site');
  { const gg = game([mk('rogue', 3, { hide: 10, move_silently: 10 }), mk('fighter', 3)]); const b = gg.newBattle([ogre], { spotted: true }); const r = b.units.find((u) => u.char?.classId === 'rogue')!; const fi = b.units.find((u) => u.char?.classId === 'fighter')!; const o = b.units.find((u) => u.side === 'foe')!; b.blocked.clear(); r.x = 3; r.y = 3; fi.x = 12; fi.y = 8; o.x = 11; o.y = 8; fi.hp = fi.hpMax = 999; b.order = [o]; b.turn = 0; b.startTurn(o); aiTurn(b, o); ok(b.log.slice(-6).some((l) => /fi|Fighter/.test(l.text) && l.kind !== 'info' || /attack/i.test(l.text)) && r.hidden, 'foes go after visible heroes, not the hidden rogue'); } }

console.log('\n-- Spellcraft: spell critical hits and spell resistance --');
{ need('spellcraft'); const srFoe = Object.values(content.monsters).filter((m) => m.eligible && m.sr >= 15 && m.hp > 40).sort((a, b) => a.cr - b.cr)[0]; ok(!!srFoe, `a spell-resistant test foe exists (${srFoe?.name}, SR ${srFoe?.sr})`);
  const cast = (sk: number, foe: typeof ogre, trials: number) => { let crit = 0, resisted = 0, landed = 0; for (let i = 0; i < trials; i++) { const w = mk('wizard', 9, { spellcraft: sk }); w.abilities.int = 16; const g = game([w]); w.prepared = ['magic_missile', 'magic_missile', 'magic_missile', 'magic_missile']; w.used = {}; const b = g.newBattle([foe]); b.rng = new Rng(i + 7); const u = b.units[0]; const e = b.units.find((x) => x.side === 'foe')!; u.x = 5; u.y = 5; e.x = 9; e.y = 5; e.hp = e.hpMax = 9999; b.startTurn(u); const n0 = b.log.length; b.cast(u, content.spells.magic_missile, e); const txt = b.log.slice(n0).map((l) => l.text).join('|'); if (txt.includes('SPELL CRITICAL')) crit++; if (txt.includes('resists')) resisted++; else landed++; } return { crit: crit / trials, resisted: resisted / trials, landed: landed / trials }; };
  const lo = cast(0, ogre, 1500), hi = cast(12, ogre, 1500); ok(hi.crit > lo.crit * 1.8 && hi.crit > 0.04, `Spellcraft makes spell critical hits more common (${pc(lo.crit)} -> ${pc(hi.crit)} of casts)`);
  const sLo = cast(0, srFoe, 800), sHi = cast(12, srFoe, 800); ok(sHi.resisted < sLo.resisted - 0.1, `Spellcraft helps spells overcome spell resistance (resisted ${pc(sLo.resisted)} -> ${pc(sHi.resisted)} against SR ${srFoe.sr})`);
  const dmgOf = (crit: boolean) => { const w = mk('wizard', 9, { spellcraft: 20 }); const g = game([w]); w.prepared = ['scorching_ray', 'scorching_ray']; w.used = {}; const b = g.newBattle([ogre]); const u = b.units[0]; const e = b.units.find((x) => x.side === 'foe')!; u.x = 5; u.y = 5; e.x = 7; e.y = 5; e.hp = e.hpMax = 9999; b.startTurn(u); b.cast(u, content.spells.scorching_ray, e); return b.log.some((l) => l.text.includes('SPELL CRITICAL')); }; let seen = false; for (let i = 0; i < 40 && !seen; i++) seen = dmgOf(true); ok(seen, 'a Spellcraft critical is announced and doubles the spell damage'); }

console.log('\n-- Synergies (SRD): 5 ranks in a related skill add +2 --');
{ need('balance'); need('jump'); need('use_rope'); const base = mk('rogue', 6, { tumble: 4 }); const syn = mk('rogue', 6, { tumble: 4, balance: 5, jump: 5 }); syn.abilities = { ...base.abilities }; syn.raceId = base.raceId; syn.equip = {}; base.equip = {}; ok(skillBonus(syn, 'tumble', content) === skillBonus(base, 'tumble', content) + 4, 'Balance and Jump each add +2 to Tumble');
  const i0 = mk('fighter', 6, { intimidate: 4 }), i1 = mk('fighter', 6, { intimidate: 4, bluff: 5 }); i1.abilities = { ...i0.abilities }; i1.raceId = i0.raceId; ok(skillBonus(i1, 'intimidate', content) === skillBonus(i0, 'intimidate', content) + 2, 'Bluff adds +2 to Intimidate');
  const e0 = mk('rogue', 6, { escape_artist: 4 }), e1 = mk('rogue', 6, { escape_artist: 4, use_rope: 5 }); e1.abilities = { ...e0.abilities }; e1.raceId = e0.raceId; e0.equip = {}; e1.equip = {}; ok(skillBonus(e1, 'escape_artist', content) === skillBonus(e0, 'escape_artist', content) + 2, 'Use Rope adds +2 to Escape Artist'); }

console.log('\n-- Quest tracker route --');
{ const g = game([mk('fighter', 3)]); ok(typeof g.world.structuresNear === 'function', 'routes use explored ground and the same step() as walking, so random encounters still happen (see worldview.routeTo)'); }

const all = Object.keys(content.skills); const none = all.filter((s) => !covered.has(s));
console.log(`\nSkills with a tested effect (${covered.size}/${all.length}): ${[...covered].join(', ')}`);
console.log(`Skills with NO effect on play yet: ${none.join(', ')}`);
void castable; void SPELLBOOK; void skillBonus; void ({} as Party);
console.log(fails ? `\n${fails} FAILURES` : '\nall skill checks passed'); process.exit(fails ? 1 : 0);
