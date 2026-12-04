import type { AbilityId, Content } from '../content/types';
import { ABILITY_IDS, ABILITY_NAME } from '../content/types';
import type { Character } from '../rules/types';
import { h, clear, sign } from './dom';
import { heroSprite } from '../render/sprites';
import { applyRace, assignByPriority, autoLearn, autoSkills, createCharacter, derive, knownCount, rollAbilityArray, skillCost, skillMax, skillPointsPerLevel, startingFeatCount, classSpells } from '../rules/character';
import { POINT_BUY_TOTAL, POINT_COST, pointsSpent } from '../rules/tables';
import { FEATS, featBlock, SKILL_FEATS } from '../rules/feats';
import { Rng } from '../core/rng';
import { defaultStyle, NON_LOOT_WEAPONS } from '../rules/items';
import { mod } from '../rules/dice';
import { ACCENTS } from '../rules/party';

const STYLE_LABEL: Record<string, string> = { blade: 'Weapon and shield', twohand: 'Two-handed weapon', dual: 'Two weapons', ranged: 'Bow or crossbow' };
const STD_ARRAY = [15, 14, 13, 12, 10, 8];
const cap = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

export function chargen(content: Content, id: string, onDone: (c: Character) => void, onBack: () => void): HTMLElement {
  const root = h('div', { class: 'panel col', style: { maxWidth: '1000px', width: '96vw', margin: '10px auto', gap: '10px', maxHeight: 'calc(100vh - 20px)', overflow: 'auto' } });
  const rng = new Rng((Math.random() * 2 ** 31) | 0);
  const st = { name: '', race: 'human', cls: 'fighter', method: 'pointbuy' as 'pointbuy' | 'roll' | 'array', base: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } as Record<AbilityId, number>, pool: [] as number[], style: defaultStyle('fighter') as string,
    skills: {} as Record<string, number>, feats: [] as { id: string; target?: string }[], known: [] as string[], accent: ACCENTS[0], favored: 'humanoid' };
  const arrayAssign = (vals: number[]) => { const a = assignByPriority(vals, st.cls); st.base = a; st.pool = vals; };
  const setMethod = (m: typeof st.method) => { st.method = m; if (m === 'pointbuy') st.base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }; else if (m === 'array') arrayAssign(STD_ARRAY); else arrayAssign(rollAbilityArray(rng)); resetChoices(); };
  const cls = () => content.classes[st.cls]; const race = () => content.races[st.race];
  const resetChoices = () => { st.skills = {}; st.known = []; st.feats = []; };
  const temp = (): Character => createCharacter({ name: st.name || 'Hero', raceId: st.race, classId: st.cls, abilities: st.base, skills: st.skills, feats: st.feats, known: st.known, style: st.style as Character['style'], portrait: { accent: st.accent }, favored: [st.favored] }, content, id);
  const skillPoints = () => { const tmp = { abilities: applyRace(st.base, race()), raceId: st.race }; return skillPointsPerLevel(tmp, cls(), content) * 4; };
  const spent = () => Object.entries(st.skills).reduce((s, [k, r]) => s + r * skillCost({ classId: st.cls } as Character, k, content), 0);
  const weaponsForFeat = () => Object.values(content.weapons).filter((w) => !NON_LOOT_WEAPONS.test(w.id) && w.category !== 'exotic');
  setMethod('pointbuy'); st.base = assignByPriority([15, 14, 13, 12, 10, 8], 'fighter'); st.method = 'array'; st.pool = STD_ARRAY;
  const fix = () => { // keep choices valid after any change
    if (!(st.style in STYLE_LABEL)) st.style = defaultStyle(st.cls);
    if (st.style === 'blade' && !cls().prof.shields && !['rogue', 'bard', 'monk'].includes(st.cls)) { /* fine */ }
    if (cls().casting?.style === 'spontaneous') { const tmpc = { classId: st.cls, level: 1, abilities: applyRace(st.base, race()) } as Character; for (let L = 0; L < 10; L++) { const want = knownCount(tmpc, content, L); const avail = classSpells({ ...tmpc, known: [], prepared: [], used: {}, res: {}, feats: [], skills: {}, featTargets: {}, equip: {}, raceId: st.race } as unknown as Character, content, L); st.known = st.known.filter((id) => !(content.spells[id]?.levels[st.cls] === L) || avail.some((a) => a.id === id)); const have = st.known.filter((id) => content.spells[id]?.levels[st.cls] === L); if (have.length > want) st.known = st.known.filter((id) => !have.slice(want).includes(id)); } }
    const n = startingFeatCount({ raceId: st.race, classId: st.cls }, content); st.feats = st.feats.slice(0, n);
  };
  const render = () => {
    const keep = root.scrollTop; fix(); clear(root); const c = cls(); const r = race(); const abil = applyRace(st.base, r); const bonusPts = skillPoints(); const left = bonusPts - spent();
    const nameInput = h('input', { value: st.name, placeholder: 'Name', style: { width: '200px' }, oninput: (e: Event) => { st.name = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
    // --- race and class cards
    const raceCards = h('div', { class: 'grid g3' }, Object.values(content.races).map((x) => h('div', { class: 'card col', style: { cursor: 'pointer', borderColor: x.id === st.race ? 'var(--gold)' : '' }, onclick: () => { st.race = x.id; resetChoices(); render(); } }, h('b', null, x.name), h('div', { class: 'small dim' }, `${x.size}, speed ${x.speed} ft${Object.entries(x.abilityMods).length ? ' · ' + Object.entries(x.abilityMods).map(([k, v]) => `${k.toUpperCase()} ${sign(v!)}`).join(' ') : ''}`), h('div', { class: 'small' }, x.traits.slice(0, 3).join('; ')))));
    const classCards = h('div', { class: 'grid g4' }, Object.values(content.classes).map((x) => h('div', { class: 'card col', style: { cursor: 'pointer', borderColor: x.id === st.cls ? 'var(--gold)' : '' }, onclick: () => { st.cls = x.id; st.style = defaultStyle(x.id); if (st.method !== 'pointbuy') arrayAssign(st.pool); resetChoices(); render(); } }, h('b', null, x.name), h('div', { class: 'small dim' }, `d${x.hd} · ${x.skillPoints}+Int skill points${x.casting ? ' · ' + x.casting.type + ' caster' : ''}`), h('div', { class: 'small' }, x.special[0]))));
    // --- abilities
    const abRow = (a: AbilityId) => {
      const ctrl = st.method === 'pointbuy' ? h('span', { class: 'row' }, h('button', { class: 'small', disabled: st.base[a] <= 8, onclick: () => { st.base[a]--; resetChoices(); render(); } }, '−'), h('b', null, String(st.base[a])), h('button', { class: 'small', disabled: st.base[a] >= 18 || pointsSpent({ ...st.base, [a]: st.base[a] + 1 }) > POINT_BUY_TOTAL, onclick: () => { st.base[a]++; resetChoices(); render(); } }, '+'))
        : h('select', { onchange: (e: Event) => { const v = +(e.target as HTMLSelectElement).value; const other = ABILITY_IDS.find((b) => b !== a && st.base[b] === v); if (other) st.base[other] = st.base[a]; st.base[a] = v; resetChoices(); render(); } }, [...new Set(st.pool)].sort((x, y) => y - x).map((v) => h('option', { value: v, selected: v === st.base[a] }, String(v))));
      const rm = r.abilityMods[a] ?? 0; return h('div', { class: 'row card', style: { padding: '4px 8px' } }, h('b', { style: { width: '110px' } }, ABILITY_NAME[a]), ctrl, h('span', { class: 'small dim' }, rm ? `${sign(rm)} race` : ''), h('span', { class: 'grow' }), h('b', { class: 'gold' }, `${abil[a]} (${sign(mod(abil[a]))})`));
    };
    const abilities = h('div', { class: 'col' }, h('div', { class: 'row' }, (['pointbuy', 'array', 'roll'] as const).map((m) => h('button', { class: st.method === m ? 'primary' : '', onclick: () => { setMethod(m); render(); } }, m === 'pointbuy' ? `Point buy (${POINT_BUY_TOTAL})` : m === 'array' ? 'Standard array' : 'Roll 4d6')),
      st.method === 'roll' ? h('button', { onclick: () => { arrayAssign(rollAbilityArray(rng)); resetChoices(); render(); } }, '🎲 Reroll') : null, st.method !== 'pointbuy' ? h('button', { onclick: () => { arrayAssign(st.pool); resetChoices(); render(); } }, 'Best for class') : h('span', { class: 'small dim' }, `${POINT_BUY_TOTAL - pointsSpent(st.base)} points left (costs: 14 = ${POINT_COST[14]}, 16 = ${POINT_COST[16]}, 18 = ${POINT_COST[18]})`)), ABILITY_IDS.map(abRow));
    // --- style
    const styles = h('div', { class: 'row wrap' }, Object.entries(STYLE_LABEL).map(([k, v]) => h('button', { class: st.style === k ? 'primary' : '', onclick: () => { st.style = k; st.feats = []; render(); } }, v)), h('span', { class: 'small dim' }, 'Starting gear follows this choice (within what your class can use).'));
    // --- skills
    const sk = Object.values(content.skills).filter((s) => !s.trainedOnly || c.classSkills.includes(s.id));
    const skills = h('div', { class: 'col' }, h('div', { class: 'row' }, h('b', null, `Skill points: ${left} of ${bonusPts} left`), h('button', { class: 'small', onclick: () => { const t = { classId: st.cls, level: 1, skills: {}, abilities: abil, raceId: st.race } as unknown as Character; autoSkills(t, bonusPts, content); st.skills = t.skills; render(); } }, 'Auto'), h('button', { class: 'small', onclick: () => { st.skills = {}; render(); } }, 'Clear')),
      h('div', { class: 'grid g3' }, sk.map((s) => { const cs = c.classSkills.includes(s.id); const rk = st.skills[s.id] ?? 0; const step = cs ? 1 : 0.5; const cost = cs ? 1 : 1;
        return h('div', { class: 'row card', style: { padding: '2px 8px', opacity: cs ? 1 : 0.7 } }, h('span', { class: 'grow small' }, `${s.name}${cs ? '' : ' (x)'}`), h('button', { class: 'small', disabled: rk <= 0, onclick: () => { st.skills[s.id] = rk - step; render(); } }, '−'), h('b', null, String(rk)), h('button', { class: 'small', disabled: left < cost || rk + step > skillMax(1, cs), onclick: () => { st.skills[s.id] = rk + step; render(); } }, '+'), h('span', { class: 'small dim', style: { width: '30px' } }, sign(rk > 0 || true ? Math.floor(rk) + mod(abil[s.ability]) : 0))); })));
    // --- feats
    const nf = startingFeatCount({ raceId: st.race, classId: st.cls }, content); const featable = Object.values(FEATS).filter((f) => !['skill_focus'].includes(f.id) || true); const tmpc = { ...temp(), feats: [], featTargets: {} } as Character; const bab = c.bab[0];
    const feats = h('div', { class: 'col' }, h('div', { class: 'small dim' }, `Choose ${nf} feat${nf > 1 ? 's' : ''}. Leave the rest to the automatic choices.`), ...Array.from({ length: nf }, (_, i) => { const cur = st.feats[i];
      const picked = st.feats.filter((_, j) => j !== i).map((x) => x.id); const opts = featable.filter((f) => !picked.includes(f.id) || f.tgt).filter((f) => !featBlock({ ...tmpc, feats: picked, featTargets: {} }, f.id, bab, abil));
      const sel = h('select', { onchange: (e: Event) => { const id2 = (e.target as HTMLSelectElement).value; st.feats[i] = id2 ? { id: id2, target: FEATS[id2].tgt === 'weapon' ? (st.style === 'ranged' ? 'longbow' : st.style === 'twohand' ? 'greatsword' : 'longsword') : FEATS[id2].tgt === 'skill' ? 'spot' : undefined } : (undefined as any); st.feats = st.feats.filter(Boolean); render(); } }, h('option', { value: '' }, '(automatic)'), opts.map((f) => h('option', { value: f.id, selected: cur?.id === f.id }, cap(f.id))));
      const tgtSel = cur && FEATS[cur.id]?.tgt ? h('select', { onchange: (e: Event) => { cur.target = (e.target as HTMLSelectElement).value; } }, (FEATS[cur.id].tgt === 'weapon' ? weaponsForFeat().map((w) => h('option', { value: w.id, selected: cur.target === w.id }, w.name)) : Object.values(content.skills).map((s) => h('option', { value: s.id, selected: cur.target === s.id }, s.name)))) : null;
      return h('div', { class: 'row card', style: { padding: '4px 8px' } }, sel, tgtSel, h('span', { class: 'small dim grow' }, cur ? FEATS[cur.id]?.summary : '')); }));
    // --- spells
    let spells: HTMLElement | null = null;
    if (c.casting?.style === 'spontaneous') { const t = { classId: st.cls, level: 1, abilities: abil, raceId: st.race } as unknown as Character; const rows: HTMLElement[] = [];
      for (let L = 0; L < 10; L++) { const want = knownCount(t, content, L); if (!want) continue; const opts = classSpells({ ...t, known: [], prepared: [], used: {}, res: {}, feats: [], skills: {}, featTargets: {}, equip: {}, raceId: st.race } as unknown as Character, content, L); const have = st.known.filter((id) => content.spells[id]?.levels[st.cls] === L);
        rows.push(h('div', { class: 'card col' }, h('b', null, `${L === 0 ? 'Cantrips' : 'Level ' + L} spells known: ${have.length}/${want}`), h('div', { class: 'row wrap' }, opts.map((o) => h('label', { class: 'row small', title: o.text.slice(0, 200) }, h('input', { type: 'checkbox', checked: have.includes(o.id), disabled: !have.includes(o.id) && have.length >= want, onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) st.known.push(o.id); else st.known = st.known.filter((x) => x !== o.id); render(); } }), o.name))))); }
      spells = h('div', { class: 'col' }, h('div', { class: 'small dim' }, 'Unchosen slots are filled automatically. Prepared casters choose their daily spells later from the party sheet.'), ...rows); }
    const ranger = st.cls === 'ranger' ? h('div', { class: 'row' }, h('b', null, 'Favored enemy:'), h('select', { onchange: (e: Event) => { st.favored = (e.target as HTMLSelectElement).value; } }, ['humanoid', 'beast', 'undead', 'giant', 'vermin', 'dragonkin', 'plant', 'aberration'].map((g) => h('option', { value: g, selected: g === st.favored }, g)))) : null;
    // --- preview
    const prev = temp(); const dv = derive(prev, content);
    const accent = h('div', { class: 'row' }, ACCENTS.map((a) => h('button', { style: { background: a, width: '24px', height: '24px', border: st.accent === a ? '2px solid #fff' : '1px solid #000' }, onclick: () => { st.accent = a; render(); } })));
    const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; cv.style.cssText = 'width:96px;height:96px;image-rendering:pixelated;background:#0c0c12;border-radius:8px'; cv.getContext('2d')!.drawImage(heroSprite(prev), 0, 0);
    root.append(...[h('div', { class: 'row' }, h('h1', { style: { margin: 0 } }, 'Create your hero'), h('span', { class: 'grow' }), h('button', { onclick: onBack }, '◀ Back')),
      h('div', { class: 'row' }, cv, h('div', { class: 'col grow' }, h('div', { class: 'row' }, nameInput, h('button', { class: 'small', onclick: () => { const p = content.names.first.default; nameInput.value = st.name = `${p[Math.floor(Math.random() * p.length)]} ${content.names.last[Math.floor(Math.random() * content.names.last.length)]}`; } }, '🎲 name'), accent),
        h('div', { class: 'small' }, `Level 1 ${race().name} ${c.name}: HP ${dv.hpMax}, AC ${dv.ac}, BAB ${sign(dv.bab)}, Fort ${sign(dv.fort)} Ref ${sign(dv.ref)} Will ${sign(dv.will)}, speed ${dv.speed} ft${dv.maxSpellLevel >= 0 ? `, spell slots ${dv.slots.map((n, i) => (n ? `L${i}:${n}` : '')).filter(Boolean).join(' ')}` : ''}.`),
        h('div', { class: 'small dim' }, `Proficiencies: ${c.profText}`))),
      h('h3', null, '1. Race'), raceCards, h('h3', null, '2. Class'), classCards, h('h3', null, '3. Ability scores'), abilities, ranger, h('h3', null, '4. Fighting style'), styles, h('h3', null, '5. Skills'), skills, h('h3', null, '6. Feats'), feats, spells ? h('h3', null, '7. Spells') : null, spells,
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'primary', disabled: left < 0 || (st.method === 'pointbuy' && pointsSpent(st.base) > POINT_BUY_TOTAL), onclick: () => { const ch = temp(); if (!st.name.trim()) ch.name = 'Hero'; const t2 = ch; if (left > 0) { const copy = { ...t2 } as Character; autoSkills(copy, left, content); t2.skills = copy.skills; } onDone(t2); } }, 'Begin the adventure ▶'))].filter((x): x is HTMLElement => !!x));
    root.scrollTop = keep; requestAnimationFrame(() => { root.scrollTop = keep; });
  };
  void autoLearn; void SKILL_FEATS;
  render(); return root;
}
