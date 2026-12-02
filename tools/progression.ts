// Progression simulator: a party of five fights level-appropriate encounters from level 1 upward, equipping only what drops (and, with --shop,
// what it can afford at a town after each level-up). Reports losses and gear quality per level, to check that loot keeps pace with CR.
// Usage: npx tsx tools/progression.ts [--runs N] [--max-level N] [--shop]
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Rng } from '../src/core/rng';
import { assignByPriority, autoDevelop, createCharacter, derive, finalizeCharacter, rollStatArray } from '../src/rules/character';
import { equipItem, slotsFor, startingKit, isTwoHanded } from '../src/rules/items';
import { pickEncounter } from '../src/world/world';
import type { Character, EquipSlot, Item } from '../src/rules/types';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const RUNS = +arg('--runs', '4'); const MAX = +arg('--max-level', '14'); const SHOP = process.argv.includes('--shop');
const content = loadNodeContent();
const VOCS = ['warrior', 'rogue', 'wizard', 'animist', 'champion']; const KINS = ['man', 'halfling', 'duskelf', 'wildfolk', 'highman'];

/** How much better a character is with this loadout; a rough player-style valuation of the sheet. */
export function sheetScore(c: Character): number {
  const skillMods = Object.values(c.equip).reduce((t, it) => t + Object.entries(it?.mods ?? {}).reduce((u, [k, v]) => u + (k.startsWith('skill:') ? v : 0), 0), 0); // perception, stealth, nature... are worth something
  const d = derive(c, content); const armorType = { NA: 0, LA: 15, MA: 30, HA: 45 }[d.armorType]; // damage reduction expressed in DEF-equivalent points
  return skillMods * 0.15 + armorType + d.meleeDef * 1.0 + d.cmb * 0.7 + (d.offCmb ?? 0) * 0.3 + d.hpMax * 0.25 + d.mpMax * 0.5 + (d.tsr + d.wsr) * 0.15 - d.movePenalty * (content.vocations[c.vocationId].magic ? 1.6 : 0.3) - d.percPenalty * 0.2 + d.guard * 2;
}
export function tryEquip(g: Game | null, c: Character, it: Item): { slot: EquipSlot; gain: number } | null {
  let best: { slot: EquipSlot; gain: number } | null = null; const before = sheetScore(c);
  for (const slot of slotsFor(content, it)) {
    const trial: Character = { ...c, equip: { ...c.equip } };
    if (it.kind === 'weapon' && slot === 'off' && isTwoHanded(content, trial.equip.main)) delete trial.equip.main; if (it.kind === 'weapon' && isTwoHanded(content, it)) delete trial.equip.off; if (it.kind === 'shield' && isTwoHanded(content, trial.equip.main)) delete trial.equip.main;
    trial.equip[slot] = it; const gain = sheetScore(trial) - before; if (!best || gain > best.gain) best = { slot, gain };
  }
  void g; return best;
}
/** Put an item on a character (handling two-handed weapons and off-hand conflicts) without touching any party inventory. */
export function applyEquip(c: Character, it: Item, slot: EquipSlot) {
  if (it.kind === 'weapon' && slot === 'off' && isTwoHanded(content, c.equip.main)) delete c.equip.main; if (it.kind === 'weapon' && isTwoHanded(content, it)) delete c.equip.off; if (it.kind === 'shield' && isTwoHanded(content, c.equip.main)) delete c.equip.main; c.equip[slot] = it;
}
/** Greedy auto-equip: repeatedly make the single most valuable swap across all members and items. */
function equipAll(g: Game) {
  for (let guard = 0; guard < 80; guard++) {
    let best: { c: Character; it: Item; slot: EquipSlot; gain: number } | null = null;
    for (const it of g.party.inventory) { if (!['weapon', 'armor', 'shield', 'trinket'].includes(it.kind)) continue; for (const c of g.party.members) { if (!c.alive) continue; const r = tryEquip(g, c, it); if (r && r.gain > 0.5 && (!best || r.gain > best.gain)) best = { c, it, slot: r.slot, gain: r.gain }; } }
    if (!best) return; equipItem(content, best.c, g.party, best.it, best.slot);
  }
}
/** A shopping trip: buy the best affordable upgrades per gold from a tier-2 town's stock. */
function shop(g: Game, rng: Rng) {
  for (let round = 0; round < 6; round++) {
    const stock = g.stockFor(rng, 2, 14); let best: { it: Item; c: Character; gain: number; price: number } | null = null;
    for (const it of stock) { if (!['weapon', 'armor', 'shield', 'trinket'].includes(it.kind)) continue; const price = g.price(it, true); if (price > g.party.gold) continue; for (const c of g.party.members) { const r = tryEquip(g, c, it); if (r && r.gain > 1 && (!best || r.gain / Math.sqrt(price) > best.gain / Math.sqrt(best.price))) best = { it, c, gain: r.gain, price }; } }
    if (!best) return; g.buy(best.it); equipAll(g);
  }
}
function newParty(seed: number): Game {
  const rng = new Rng(seed); const g = new Game(content, 'prog' + seed);
  VOCS.forEach((v, i) => { const c = createCharacter({ name: v, kinId: KINS[i], cultureId: ['plains', 'city', 'fey', 'weald', 'noble'][i], vocationId: v, baseStats: assignByPriority(rollStatArray(rng), v), manSkill: 'perception', vocChoices: ['blades', 'ranged', 'blunt'], cultureLore: v === 'wizard' ? 'eldritchfire' : v === 'animist' ? 'healing' : undefined }, content, 'p' + i);
    autoDevelop(c, content); if (i === 0) g.startParty(c); else { g.party.members.push(c); startingKit(content, rng, c, g.party); finalizeCharacter(c, content); } });
  g.party.gold = 300; g.party.rations = 999; return g;
}
if (process.argv[1]?.endsWith('progression.ts')) main();
function main() {
interface Row { fights: number; losses: number; def: number; cmb: number; hp: number; slots: number; drops: number; samples: number; gold: number }
const rows: Record<number, Row> = {};
for (let run = 0; run < RUNS; run++) {
  const g = newParty(run * 101 + 7); const rng = new Rng(run * 7 + 3); let lastLevel = 1; let guard = 0;
  while (g.partyLevel < MAX && guard++ < 900) {
    const L = g.partyLevel; const row = (rows[L] ??= { fights: 0, losses: 0, def: 0, cmb: 0, hp: 0, slots: 0, drops: 0, samples: 0, gold: 0 });
    for (const c of g.party.members) { const d = derive(c, content); c.alive = true; c.hp = d.hpMax; c.mp = d.mpMax; }
    let x = 0, y = 0; for (let t = 0; t < 40; t++) { x = rng.int(-250, 250); y = rng.int(-250, 250); if (g.world.passable(x, y)) break; } g.pos = { x, y };
    const levels = g.party.members.map((m) => m.level); const foes = pickEncounter(g.world, x, y, L, 5, rng, { levels }); if (!foes.length) continue;
    const b = g.newBattle(foes, { spotted: true }); let k = 0; while (!b.over && k++ < 120) b.advance(true);
    const isGear = (i: Item) => ['weapon', 'armor', 'shield', 'trinket'].includes(i.kind); const invBefore = g.party.inventory.filter(isGear).length; row.fights++;
    if (b.over === 'party') { g.concludeBattle(b); row.drops += Math.max(0, g.party.inventory.filter(isGear).length - invBefore); } else { row.losses++; g.concludeBattle(b); for (const c of g.party.members) { c.alive = true; } }
    equipAll(g); if (process.env.DBG && g.partyLevel >= 7 && run === 0) { for (const it of g.party.inventory.filter((i) => ['weapon','armor','shield','trinket'].includes(i.kind)).slice(0, 14)) console.log('  unused:', it.name, it.slot ?? it.kind, `${it.value}g`, g.party.members.map((c) => { const r = tryEquip(g, c, it); return r ? r.gain.toFixed(1) : '-'; }).join('/'));
    console.log('inventory:', g.party.inventory.filter((i) => ['weapon','armor','shield','trinket'].includes(i.kind)).length, 'unequipped gear; slots filled by member:', g.party.members.map((c) => `${c.vocationId.slice(0,3)}:${Object.keys(c.equip).length}`).join(' '), '| empty torso/helm/boots:', g.party.members.map((c) => `${c.equip.torso ? 'T' : '-'}${c.equip.helm ? 'H' : '-'}${c.equip.boots ? 'B' : '-'}${c.equip.legs ? 'L' : '-'}${c.equip.gloves ? 'G' : '-'}`).join(' ')); process.exit(0); }
    if (g.partyLevel > lastLevel) { if (SHOP) shop(g, rng); lastLevel = g.partyLevel; }
    const ds = g.party.members.map((c) => derive(c, content)); row.def += ds.reduce((s, d) => s + d.meleeDef, 0) / ds.length; row.cmb += ds.reduce((s, d) => s + d.cmb, 0) / ds.length; row.hp += ds.reduce((s, d) => s + d.hpMax, 0) / ds.length;
    row.slots += g.party.members.reduce((s, c) => s + Object.keys(c.equip).length, 0) / g.party.members.length; row.gold += g.party.gold; row.samples++;
  }
}
console.log(`progression (${RUNS} runs, loot${SHOP ? ' + shopping' : ' only'}): level | fights | loss% | avg DEF | avg CMB | avg HP | slots filled /12 | gear drops/fight | gold`);
for (const [L, r] of Object.entries(rows).sort((a, b) => +a[0] - +b[0])) { if (r.samples < 3) continue; console.log(`L${L.padEnd(3)}| ${String(r.fights).padStart(4)} | ${String(Math.round((100 * r.losses) / r.fights)).padStart(3)}% | ${(r.def / r.samples).toFixed(0).padStart(4)} | ${(r.cmb / r.samples).toFixed(0).padStart(4)} | ${(r.hp / r.samples).toFixed(0).padStart(4)} | ${(r.slots / r.samples).toFixed(1).padStart(4)} | ${(r.drops / r.fights).toFixed(2)} | ${Math.round(r.gold / r.samples)}`); }
}
