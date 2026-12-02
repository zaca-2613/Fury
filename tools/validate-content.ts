import { loadNodeContent } from './nodeContent';
import { SPELLBOOK } from '../src/rules/spellbook';
import { FEATS } from '../src/rules/feats';
const c = loadNodeContent(); const errs: string[] = []; const e = (m: string) => errs.push(m);
const BIOMES = ['forest', 'swamp', 'mountain', 'desert', 'tundra', 'river', 'lake', 'ocean', 'plains'];
for (const m of Object.values(c.monsters)) {
  for (const b of m.biomes) if (!BIOMES.includes(b)) e(`monster ${m.id}: bad biome ${b}`);
  if (m.habitat === 'water' && m.biomes.includes('desert')) e(`monster ${m.id}: water creature in desert`);
  if (m.eligible && !m.attack.length && !m.fullAttack.length) e(`monster ${m.id}: eligible but has no attacks`);
  if (!(m.cr > 0) || !(m.hp > 0) || !(m.ac > 0)) e(`monster ${m.id}: bad stats`);
}
for (const id of Object.keys(SPELLBOOK)) if (!c.spells[id]) e(`spellbook: ${id} is not an SRD spell id`);
for (const id of Object.keys(FEATS)) if (!c.feats[id]) e(`feat impl: ${id} is not an SRD feat id`);
for (const cl of Object.values(c.classes)) {
  if (cl.bab.length !== 20 || cl.fort.length !== 20) e(`class ${cl.id}: incomplete tables`); for (const s of cl.classSkills) if (!c.skills[s]) e(`class ${cl.id}: unknown skill ${s}`);
  for (const w of cl.prof.weapons) if (!['simple', 'martial', 'exotic'].includes(w) && !c.weapons[w]) e(`class ${cl.id}: unknown weapon proficiency ${w}`);
  if (cl.casting) { const n = Object.values(c.spells).filter((s) => s.levels[cl.id] !== undefined && SPELLBOOK[s.id]).length; if (n < 10) e(`class ${cl.id}: only ${n} implemented spells`); }
}
for (const r of Object.values(c.races)) for (const w of r.weaponProf ?? []) if (!c.weapons[w]) e(`race ${r.id}: unknown weapon ${w}`);
for (const q of Object.values(c.quests)) for (const s of q.stages) { if (!['settlement', 'origin', ...Object.keys(c.structures)].includes(s.site)) e(`quest ${q.id}: unknown site ${s.site}`); }
for (const it of Object.values(c.magicItems)) if (it.kind === 'ability' && !it.ability) e(`magic item ${it.id}: no ability`);
if (!Object.keys(c.treasure.levels).length) e('treasure tables missing');
const elig = Object.values(c.monsters).filter((m) => m.eligible);
console.log(`packs: ${c.packs.map((p) => p.id).join(', ')}`);
console.log(`races ${Object.keys(c.races).length}, classes ${Object.keys(c.classes).length}, skills ${Object.keys(c.skills).length}, feats ${Object.keys(c.feats).length} (${Object.keys(FEATS).length} implemented), weapons ${Object.keys(c.weapons).length}, armor ${Object.keys(c.armor).length}, magic items ${Object.keys(c.magicItems).length}`);
console.log(`monsters ${Object.keys(c.monsters).length} (${elig.length} appear in random encounters), spells ${Object.keys(c.spells).length} (${Object.keys(SPELLBOOK).length} implemented), structures ${Object.keys(c.structures).length}, quest templates ${Object.keys(c.quests).length}`);
if (errs.length) { console.error(errs.join('\n')); process.exit(1); } else console.log('content OK');
