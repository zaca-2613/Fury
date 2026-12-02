// Spell audit: where each spell is usable (battle / map) and how strong it is per Magic Point, in damage-equivalents (HP).
// Caster model: level = the spell's weave (earliest cast), 2 ranks per level in the lore. Targets: non-water creatures of that level.
// Usage: npx tsx tools/spell-report.ts [--csv]
import { loadNodeContent } from './nodeContent';
import { Rng } from '../src/core/rng';
import { resolveAttack, spellDamageMult } from '../src/rules/combat';
import { writeFileSync } from 'node:fs';
import { rankBonus } from '../src/rules/character';
import { spellUse } from '../src/rules/spellinfo';
import type { Monster, Spell } from '../src/content/types';

const content = loadNodeContent(); const rng = new Rng(11); const N = 500;
const targets = (L: number): Monster[] => { const pool = Object.values(content.monsters).filter((m) => m.habitat !== 'water' && !m.tags.includes('boss')); let t = pool.filter((m) => Math.abs(m.level - L) <= 1); if (!t.length) { const best = Math.min(...pool.map((m) => Math.abs(m.level - L))); t = pool.filter((m) => Math.abs(m.level - L) === best); } return t; };
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const casterBonus = (L: number, lore: string) => rankBonus(Math.min(2 * L, 24)) + 15 + ({ wit: 15, wsd: 15, brn: 10 }[content.lores[lore].stat as 'wit'] ?? 10);
const hit = (cmb: number, def: number, m: { armorType: any; heroic?: boolean; epic?: boolean }, table: any, max: number, crit: any, mult = 1) => { const r = resolveAttack({ cmb, table, max, crit, clumsy: 0, mult }, { def, armorType: m.armorType, heroic: m.heroic, epic: m.epic }, rng); return r.hit ? r.damage + (r.crit?.extra ?? 0) : 0; };
const avgHit = (cmb: number, def: number, m: any, table: any, max: number, crit: any, mult = 1) => mean(Array.from({ length: N }, () => hit(cmb, def, m, table, max, crit, mult)));
/** Target value of one cast: a third of a same-level creature's HP, in damage-equivalents. */
export const TARGET_SHARE = 0.33; export const refValue = (weave: number) => TARGET_SHARE * mean(targets(Math.max(1, weave)).map((m) => m.hp));

/** Largest sensible amount for a buff or debuff at a weave: bigger numbers saturate the attack table and just trivialise fights, so duration makes up the rest. */
export const capFor = (stat: string, weave: number) => ({ cmb: 10 + 5 * weave, def: 10 + 6 * weave, hp: 20 + 8 * weave } as Record<string, number>)[stat] ?? 999;
export interface Row { id: string; name: string; lore: string; weave: number; kind: string; use: string; value: number; perMp: number; note: string }
export function evaluate(sp: Spell): Row {
  const L = Math.max(1, sp.weave); const ts = targets(L); const e = sp.effect; const use = spellUse(sp); let value = 0; let note = '';
  const heroCmb = 60 + 7 * L, heroDef = 25 + 4 * L, heroHp = 60 + 12 * L; // a typical frontliner at this level
  const foeDmgOnHero = (m: Monster, cmbMod = 0, defMod = 0) => avgHit(m.cmb + cmbMod, heroDef + defMod, { armorType: 'MA' }, m.attacks[0].table, m.attacks[0].max, m.attacks[0].crit);
  const foeDmg = mean(ts.map((m) => foeDmgOnHero(m)));
  const heroDmgOn = (m: Monster, cmbMod: number) => avgHit(heroCmb + cmbMod, m.def, m, 'edged', 150, 'cut');
  const successRate = 0.9; const saveFail = 0.5;
  if (e.kind === 'bolt' || e.kind === 'area') { const cb = casterBonus(L, sp.lore) + 10; const d = mean(ts.map((m) => avgHit(cb, m.def, m, e.kind, e.max, e.dmgType, spellDamageMult(sp.weave) * (e.mult ?? 1)))); const hp = mean(ts.map((m) => m.hp)); const n = e.kind === 'area' ? 2.5 : 1; value = d * n; note = `${d.toFixed(0)} dmg = ${((100 * d) / hp).toFixed(0)}% of a L${L} foe's HP${n > 1 ? ' x2.5 targets' : ''}`; }
  else if (e.kind === 'heal') { const avg = (e.dice[0] * (e.dice[1] + 1)) / 2 + L; const n = sp.target === 'allies' ? 3.5 : 1; value = avg * n * successRate; note = `${avg.toFixed(0)} HP${n > 1 ? ' x3.5 allies' : ''} (${((100 * avg) / heroHp).toFixed(0)}% of a hero's HP)`; }
  else if (e.kind === 'cure') { value = 12; note = 'removes ' + e.cure.join(',') + ' (situational)'; }
  else if (e.kind === 'revive') { value = heroHp * 0.5 * 1.3; note = `returns a fallen ally at ${e.hpPct}% HP`; }
  else if (e.kind === 'buff' || e.kind === 'debuff') {
    const amt = e.amount; const n = sp.target === 'allies' ? 3.5 : sp.target === 'enemies' ? 2.5 : 1; const R = Math.min(e.rounds, 8);
    if (e.stat === 'cmb') { if (e.kind === 'buff') { const gain = mean(ts.map((m) => heroDmgOn(m, amt) - heroDmgOn(m, 0))); value = gain * R * n; note = `+${amt} attack for ${R} rounds = ${gain.toFixed(1)} extra dmg/round each`; } else { const gain = mean(ts.map((m) => foeDmgOnHero(m) - foeDmgOnHero(m, amt))) * saveFail; value = gain * R * n; note = `${amt} enemy attack: ${gain.toFixed(1)} less dmg/round after saves`; } }
    else if (e.stat === 'def') { if (e.kind === 'buff') { const gain = mean(ts.map((m) => foeDmgOnHero(m) - foeDmgOnHero(m, 0, amt))) * 0.6; value = gain * R * n; note = `+${amt} DEF for ${R} rounds = ${gain.toFixed(1)} less dmg/round`; } else { const gain = mean(ts.map((m) => avgHit(heroCmb, m.def + amt, m, 'edged', 150, 'cut') - heroDmgOn(m, 0))) * saveFail; value = gain * R * n; note = `${amt} enemy DEF: +${gain.toFixed(1)} dmg/round after saves`; } }
    else if (e.stat === 'hp') { value = e.amount * n; note = `+${e.amount} temporary HP`; }
    else if (e.stat === 'tsr' || e.stat === 'wsr') { value = e.amount * 0.5 * n; note = `+${e.amount} to saves (situational)`; }
    else if (e.stat.startsWith('skill:')) { value = 0; note = `${amt >= 0 ? '+' : ''}${amt} ${e.stat.slice(6)} (overland)`; }
  } else if (e.kind === 'condition') {
    const R = Math.min(e.rounds, 5); const w = ({ stunned: 1, held: 0.9, frightened: 0.35 } as Record<string, number>)[e.cond] ?? 0.5; const n = sp.target === 'enemies' ? 2.5 : 1;
    value = foeDmg * R * w * saveFail * n; note = `${e.cond} ${R} rounds x ${n} foes after saves = ${(foeDmg * w).toFixed(1)} dmg/round prevented`;
  } else if (e.kind === 'utility') { value = 0; note = `${e.tag} ${e.value}`; }
  return { id: sp.id, name: sp.name, lore: sp.lore, weave: sp.weave, kind: e.kind + (e.kind === 'buff' || e.kind === 'debuff' ? ':' + e.stat : ''), use: `${use.combat ? 'battle ' : ''}${use.map ? 'map' : ''}`.trim(), value, perMp: value / sp.mp, note };
}
export function allRows(): Row[] { return Object.values(content.spells).map(evaluate); }
if (process.argv[1]?.endsWith('spell-report.ts')) {
  const APPLY = process.argv.includes('--apply'); const rounds = APPLY ? 5 : 1; if (APPLY) for (const sp of Object.values(content.spells)) { const e: any = sp.effect; if ((e.kind === 'buff' || e.kind === 'debuff') && ['cmb', 'def', 'hp'].includes(e.stat)) { const cap = capFor(e.stat, sp.weave); if (Math.abs(e.amount) > cap) e.amount = Math.sign(e.amount) * cap; } }
  for (let r = 0; r < rounds; r++) {
    const rows = allRows(); const bad: string[] = []; const byId = Object.fromEntries(rows.map((x) => [x.id, x]));
    if (!APPLY || r === rounds - 1) console.log('spell                          | W | use          | value | target | ratio | note');
    for (const row of rows.sort((a, b) => a.lore.localeCompare(b.lore) || a.weave - b.weave)) {
      const ref = refValue(row.weave); const ratio = row.value / ref; const tuneable = row.value !== 0 && !/tsr|wsr/.test(row.kind) && row.kind !== 'cure' && row.kind !== 'revive';
      const flag = tuneable && (ratio < 0.7 || ratio > 1.5); if (!row.use) bad.push(`${row.id}: no use`); if (flag) bad.push(`${row.id} ${ratio.toFixed(2)}x`);
      if (!APPLY || r === rounds - 1) console.log(`${(row.lore.slice(0, 6) + ' ' + row.name).padEnd(30)} |${String(row.weave).padStart(2)} | ${row.use.padEnd(12)} | ${row.value.toFixed(0).padStart(5)} | ${ref.toFixed(0).padStart(5)}  | ${row.value ? ratio.toFixed(2).padStart(5) : '  n/a'}${flag ? ' <--' : '   '} | ${row.note}`);
      if (APPLY && flag) {
        const sp = content.spells[row.id]; const f = Math.max(0.4, Math.min(2.5, Math.pow(ratio, -0.85))); const e: any = sp.effect; const r5 = (x: number) => Math.sign(x) * Math.max(5, Math.round(Math.abs(x) / 5) * 5);
        if (e.kind === 'bolt' || e.kind === 'area') e.mult = Math.round(Math.max(0.2, Math.min(2.2, (e.mult ?? 1) * f)) * 100) / 100;
        else if (e.kind === 'heal') { const L = Math.max(1, sp.weave); const avg = ((e.dice[0] * (e.dice[1] + 1)) / 2 + L) * f; e.dice = [Math.max(1, Math.round((avg - L) / 5.5)), 10]; }
        else if (e.kind === 'buff' || e.kind === 'debuff') { if (['cmb', 'def', 'hp'].includes(e.stat)) { const cap = capFor(e.stat, sp.weave); const want = r5(e.amount * f); e.amount = Math.sign(want) * Math.min(cap, Math.abs(want)); if (f > 1 && Math.abs(want) > cap) e.rounds = Math.min(8, e.rounds + 1); } }
        else if (e.kind === 'condition') e.rounds = Math.max(1, Math.min(5, Math.round(e.rounds * f)));
      }
    }
    void byId; if (!APPLY || r === rounds - 1) console.log(`\n${bad.length} flagged: ${bad.join('; ')}`);
  }
  if (APPLY) { for (const sp of Object.values(content.spells)) { const e: any = sp.effect; if ((e.kind === 'buff' || e.kind === 'debuff') && ['cmb', 'def', 'hp'].includes(e.stat)) { const cap = capFor(e.stat, sp.weave); if (Math.abs(e.amount) > cap) e.amount = Math.sign(e.amount) * cap; } }
    writeFileSync('content/core/spells.json', JSON.stringify(Object.values(content.spells), null, 1)); console.log('spells.json updated'); }
}
