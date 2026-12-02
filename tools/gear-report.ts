// Prints derived combat numbers for the balance party at several levels, starter vs geared. Usage: npx tsx tools/gear-report.ts
import { party } from './balance';
import { loadNodeContent } from './nodeContent';
import { derive } from '../src/rules/character';
const content = loadNodeContent();
for (const L of [2, 7, 13]) for (const geared of [false, true]) {
  const g = party(L, geared, 3); console.log(`L${L} ${geared ? 'geared ' : 'starter'}: ` + g.party.members.map((c) => { const d = derive(c, content); return `${c.vocationId.slice(0, 3)} hp${d.hpMax} def${d.meleeDef} cmb${d.cmb} ${d.armorType}`; }).join(' | '));
}
const foes = Object.values(content.monsters).filter((m) => [3, 9, 15].includes(m.level)).slice(0, 6); console.log('foes:', foes.map((m) => `${m.name} L${m.level} hp${m.hp} def${m.def} cmb${m.cmb} ${m.armorType} max${m.attacks[0].max}`).join(' | '));
