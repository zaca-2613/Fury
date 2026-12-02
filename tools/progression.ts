// Progression simulator: a party fights level-appropriate encounters from level 1 upward, equipping what drops and (with --shop) what it can afford.
// Reports win rate, rounds, and gear quality per level so loot and encounter levels can be checked against the SRD's pacing.
// Usage: npx tsx tools/progression.ts [--runs N] [--max-level N] [--size N] [--shop] [--classes fighter,cleric,...]
import { loadNodeContent } from './nodeContent';
import { Game } from '../src/game/game';
import { Rng } from '../src/core/rng';
import { autoCharacter, STANDARD_PARTY } from '../src/rules/party';
import { derive, restSpells } from '../src/rules/character';
import { autoEquip } from '../src/rules/gear';
import { aiTurn } from '../src/rules/ai';
import { pickEncounter } from '../src/world/world';
import { challenge } from '../src/rules/challenge';
import { buyPrice } from '../src/rules/items';
import type { Battle } from '../src/rules/combat';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const RUNS = +arg('--runs', '4'); const MAX = +arg('--max-level', '12'); const SIZE = +arg('--size', '5'); const SHOP = process.argv.includes('--shop'); const CLASSES = arg('--classes', STANDARD_PARTY.join(',')).split(',');
export const content = loadNodeContent();
export function newGame(seed: number, size = SIZE, classes = CLASSES): Game {
  const rng = new Rng(seed); const g = new Game(content, 'prog' + seed);
  for (let i = 0; i < size; i++) { const cl = classes[i % classes.length]; const c = autoCharacter(content, rng, { name: `${cl}${i}`, classId: cl, id: 'p' + i }, i === 0 ? undefined : g.party); if (i === 0) g.startParty(c); else g.party.members.push(c); }
  g.party.rations = 999; return g;
}
export function runBattle(b: Battle, limit = 150) { let guard = limit * 12; while (!b.over && guard-- > 0 && b.round <= limit) { const u = b.current; if (!u) break; b.startTurn(u); if (!u.down && !u.dead && !b.over) aiTurn(b, u); b.endTurn(); } return b; }
export function healAll(g: Game) { for (const c of g.party.members) { c.alive = true; c.hp = derive(c, content).hpMax; restSpells(c, content); } }
function shop(g: Game, rng: Rng) {
  for (let round = 0; round < 8; round++) { const stock = g.stockFor(rng, 3, 20).filter((i) => ['weapon', 'armor', 'shield', 'trinket'].includes(i.kind) && buyPrice(i) <= g.party.gold); if (!stock.length) return; const it = stock.sort((a, b) => b.value - a.value)[0]; if (g.buy(it)) return; autoEquip(content, g.party); }
}
if (process.argv[1]?.endsWith('progression.ts')) main();
function main() {
  interface Row { fights: number; losses: number; rounds: number; hurt: number; ac: number; hp: number; gold: number; ratio: number; el: number; xpPerFight: number }
  const rows: Record<number, Row> = {};
  for (let run = 0; run < RUNS; run++) {
    const g = newGame(run * 101 + 7); const rng = new Rng(run * 7 + 3); let guard = 0; let lastLevel = 1;
    while (g.partyLevel < MAX && guard++ < 1200) {
      const L = g.partyLevel; const row = (rows[L] ??= { fights: 0, losses: 0, rounds: 0, hurt: 0, ac: 0, hp: 0, gold: 0, ratio: 0, el: 0, xpPerFight: 0 }); healAll(g);
      let x = 0, y = 0; for (let t = 0; t < 40; t++) { x = rng.int(-250, 250); y = rng.int(-250, 250); if (g.world.passable(x, y)) break; } g.pos = { x, y };
      const levels = g.party.members.map((m) => m.level); const foes = pickEncounter(g.world, x, y, L, g.party.members.length, rng, { levels }); if (!foes.length) continue; const ch = challenge(foes, levels);
      const b = g.newBattle(foes, { spotted: rng.chance(0.4) }); const hp0 = g.party.members.reduce((s, c) => s + c.hp, 0); runBattle(b); row.fights++; row.rounds += b.round; row.ratio += ch.ratio; row.el += ch.el;
      const hpLeft = b.units.filter((u) => u.char).reduce((s, u) => s + Math.max(0, u.hp), 0); row.hurt += 1 - hpLeft / hp0; const xp0 = g.party.members[0].xp;
      if (b.over === 'party') g.concludeBattle(b); else { row.losses++; g.concludeBattle(b); for (const c of g.party.members) c.alive = true; }
      row.xpPerFight += g.party.members[0].xp - xp0; autoEquip(content, g.party); if (g.partyLevel > lastLevel) { if (SHOP) shop(g, rng); lastLevel = g.partyLevel; }
      const ds = g.party.members.map((c) => derive(c, content)); row.ac += ds.reduce((s, d) => s + d.ac, 0) / ds.length; row.hp += ds.reduce((s, d) => s + d.hpMax, 0) / ds.length; row.gold += g.party.gold;
    }
  }
  console.log(`progression (${RUNS} runs, party of ${SIZE}: ${CLASSES.join('/')}; loot${SHOP ? ' + shopping' : ' only'})`);
  console.log('lvl | fights | loss% | rounds | HP lost | avg ratio | avg EL | xp/fight(each) | avg AC | avg HP | gold');
  for (const [L, r] of Object.entries(rows).sort((a, b) => +a[0] - +b[0])) { if (r.fights < 3) continue; const n = r.fights; console.log(`L${L.padEnd(3)}| ${String(n).padStart(5)} | ${String(Math.round((100 * r.losses) / n)).padStart(4)}% | ${(r.rounds / n).toFixed(1).padStart(5)} | ${(100 * r.hurt / n).toFixed(0).padStart(5)}% | ${(r.ratio / n).toFixed(2).padStart(8)} | ${(r.el / n).toFixed(1).padStart(6)} | ${(r.xpPerFight / n).toFixed(0).padStart(8)} | ${(r.ac / n).toFixed(1).padStart(6)} | ${(r.hp / n).toFixed(0).padStart(6)} | ${(r.gold / n).toFixed(0)}`); }
}
