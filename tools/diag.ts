import { loadNodeContent } from './nodeContent';
import { Rng } from '../src/core/rng';
import { Battle } from '../src/rules/combat';
import { aiTurn } from '../src/rules/ai';
import { makeParty, STANDARD_PARTY } from '../src/rules/party';
import { derive } from '../src/rules/character';
const content = loadNodeContent(); const rng = new Rng(+(process.argv[2] ?? 5)); const level = +(process.argv[3] ?? 1); const foeId = process.argv[4] ?? 'goblin'; const n = +(process.argv[5] ?? 3);
const party = makeParty(content, rng, STANDARD_PARTY.slice(0, 4), level);
for (const m of party.members) { const d = derive(m, content); console.log(`${m.name} ${m.raceId} ${m.classId} L${m.level} hp${d.hpMax} ac${d.ac} atk${d.attackBonus} main:${m.equip.main?.name} off:${m.equip.off?.name} armor:${m.equip.torso?.name} feats:${m.feats.join(',')} spells:${[...new Set(m.prepared)].join(',')} ${m.known.join(',')}`); }
const foes = Array.from({ length: n }, () => content.monsters[foeId]);
const b = new Battle(content, party, foes, 'plains', rng, level);
let guard = 400; while (!b.over && guard-- > 0) { const u = b.current!; b.startTurn(u); if (!u.down && !b.over) aiTurn(b, u); b.endTurn(); }
for (const l of b.log) console.log(l.text); console.log('RESULT', b.over, 'rounds', b.round);
