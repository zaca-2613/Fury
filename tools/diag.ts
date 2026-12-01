import { loadNodeContent } from './nodeContent';
import { createCharacter, autoDevelop, assignByPriority, rollStatArray, derive, skillBonus } from '../src/rules/character';
import { Game } from '../src/game/game';
import { Rng } from '../src/core/rng';
const content = loadNodeContent();
for (const L of [1, 5, 10]) for (const v of ['warrior', 'wizard']) {
  const c = createCharacter({ name: v, kinId: 'man', cultureId: 'plains', vocationId: v, baseStats: assignByPriority(rollStatArray(new Rng(5)), v), manSkill: 'perception', vocChoices: [] }, content, 'x');
  autoDevelop(c, content); for (let l = 2; l <= L; l++) { c.level = l; c.pendingDP = { ...content.vocations[v].dp }; c.lvlRanks = {}; autoDevelop(c, content); }
  const g = new Game(content, 's'); g.startParty(c); const d = derive(c, content);
  console.log(`L${L} ${v}: hp ${d.hpMax} mp ${d.mpMax} def ${d.def} cmb ${d.cmb} blades ranks ${c.ranks.blades} body ${c.ranks.body} fire ${c.ranks.eldritchfire ?? 0} fireBonus ${skillBonus(c, 'eldritchfire', content)}`);
}
