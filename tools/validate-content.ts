import { loadNodeContent } from './nodeContent';
import { spellUse } from '../src/rules/spellinfo';
const c = loadNodeContent(); const errs: string[] = []; const e = (m: string) => errs.push(m); const e0 = e;
const BIOMES = ['forest', 'swamp', 'mountain', 'desert', 'tundra', 'river', 'lake', 'ocean', 'plains'];
for (const m of Object.values(c.monsters)) {
  for (const b of m.biomes) if (!BIOMES.includes(b)) e(`monster ${m.id}: bad biome ${b}`);
  if (m.habitat === 'water' && m.biomes.includes('desert')) e(`monster ${m.id}: water creature in desert`);
  if (!m.attacks.length) e(`monster ${m.id}: no attacks`);
}
for (const s of Object.values(c.spells)) { if (!c.lores[s.lore]) e(`spell ${s.id}: unknown lore ${s.lore}`); if (s.mp !== s.weave) e(`spell ${s.id}: mp != weave`); }
const TAGS = ['reveal', 'reveal_structures', 'detect_magic', 'detect_life', 'find_traps', 'light', 'detect_hooks', 'forage'];
for (const sp of Object.values(c.spells)) {
  const e: any = sp.effect; const use = spellUse(sp);
  if (!use.combat && !use.map) e0(`spell ${sp.id}: usable nowhere`);
  if (e.kind === 'utility' && !TAGS.includes(e.tag)) e0(`spell ${sp.id}: unknown utility tag ${e.tag}`);
  if ((e.kind === 'buff' || e.kind === 'debuff') && !/^(cmb|def|hp|tsr|wsr|skill:\w+)$/.test(e.stat)) e0(`spell ${sp.id}: unknown stat ${e.stat}`);
  if ((e.kind === 'buff' || e.kind === 'debuff') && e.stat.startsWith('skill:') && !c.skills[e.stat.slice(6)]) e0(`spell ${sp.id}: unknown skill ${e.stat}`);
  if ((e.kind === 'buff' || e.kind === 'debuff') && ['cmb', 'def', 'hp'].includes(e.stat) && Math.abs(e.amount) > 10 + 8 * sp.weave + 20) e0(`spell ${sp.id}: amount ${e.amount} is implausibly large for weave ${sp.weave}`);
  if (e.kind === 'debuff' && e.amount >= 0) e0(`spell ${sp.id}: debuff amount should be negative`);
}
for (const l of Object.values(c.lores)) for (let w = 1; w <= 10; w++) if (!c.spells[`${l.id}_${w}`]) e(`lore ${l.id}: missing weave ${w}`);
for (const v of Object.values(c.vocations)) for (const l of v.lores) if (!c.lores[l]) e(`vocation ${v.id}: unknown lore ${l} (ok if the lore is not authored yet)`);
for (const v of Object.values(c.vocations)) for (const k of Object.keys(v.bonuses)) if (!c.skills[k]) e(`vocation ${v.id}: unknown skill ${k}`);
for (const cu of Object.values(c.cultures)) for (const k of Object.keys(cu.skillRanks)) if (!c.skills[k]) e(`culture ${cu.id}: unknown skill ${k}`);
for (const q of Object.values(c.quests)) for (const s of q.stages) { if (!['settlement', 'origin', ...Object.keys(c.structures)].includes(s.site)) e(`quest ${q.id}: unknown site ${s.site}`); }
for (const w of Object.values(c.weapons)) if (!c.skills[w.skill]) e(`weapon ${w.id}: unknown skill ${w.skill}`);
console.log(`packs: ${c.packs.map((p) => p.id).join(', ')}`);
console.log(`kins ${Object.keys(c.kins).length}, cultures ${Object.keys(c.cultures).length}, vocations ${Object.keys(c.vocations).length}, skills ${Object.keys(c.skills).length}, weapons ${Object.keys(c.weapons).length}, armor ${Object.keys(c.armor).length}`);
console.log(`monsters ${Object.keys(c.monsters).length}, lores ${Object.keys(c.lores).length}, spells ${Object.keys(c.spells).length}, structures ${Object.keys(c.structures).length}, quest templates ${Object.keys(c.quests).length}`);
if (errs.length) { console.error(errs.join('\n')); process.exit(1); } else console.log('content OK');
