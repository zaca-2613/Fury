import type { Content, StatId } from '../content/types';
import { STAT_IDS } from '../content/types';
import type { Character } from '../rules/types';
import { h, clear, sign } from './dom';
import { charSprite } from '../render/sprites';
import { startingWeapons } from '../rules/items';
import { assignByPriority, autoDevelop, canDevelop, createCharacter, derive, develop, finalizeCharacter, forbiddenVocations, knownSpells, pointBuyValid, rollStatArray, skillBonus, POINT_BUY_TOTAL } from '../rules/character';
import { live } from '../core/rng';

const STAT_NAMES: Record<StatId, string> = { brn: 'Brawn', swi: 'Swiftness', for: 'Fortitude', wit: 'Wits', wsd: 'Wisdom', bea: 'Bearing' };
const ACCENTS = ['#c33a3a', '#3a6ac3', '#3aa65a', '#c8882a', '#9a4ac3', '#2aa8a8', '#c33a7a', '#d8d84a'];
const STEPS = ['Kin', 'Culture', 'Vocation', 'Stats', 'Skills', 'Finish'];

interface Draft { name: string; kinId: string; cultureId: string; vocationId: string; method: 'random' | 'point'; rolls: number[]; assign: Record<StatId, number>; point: Record<StatId, number>; manSkill: string; vocChoices: string[]; cultureLore: string; accent: string; char?: Character }

export function chargen(content: Content, id: string, onDone: (c: Character) => void, onCancel: () => void, title = 'Create your hero'): HTMLElement {
  const root = h('div', { class: 'title-screen panel' });
  const d: Draft = { name: '', kinId: 'man', cultureId: 'pastoral', vocationId: 'warrior', method: 'random', rolls: rollStatArray(live.rng), assign: { brn: 0, swi: 1, for: 2, wit: 3, wsd: 4, bea: 5 }, point: { brn: 20, swi: 10, for: 10, wit: 5, wsd: 5, bea: 0 }, manSkill: 'perception', vocChoices: ['blades', 'ranged', 'blunt'], cultureLore: '', accent: ACCENTS[0] };
  let step = 0;
  const autoAssign = () => { const a = assignByPriority(d.rolls, d.vocationId); const used = new Set<number>(); for (const s of STAT_IDS) { let i = d.rolls.findIndex((v, ix) => v === a[s] && !used.has(ix)); used.add(i); d.assign[s] = i; } };
  autoAssign();
  const baseStats = (): Record<StatId, number> => { const o = {} as Record<StatId, number>; for (const s of STAT_IDS) o[s] = d.method === 'random' ? d.rolls[d.assign[s]] : d.point[s]; return o; };
  const build = () => { const c = createCharacter({ name: d.name || 'Hero', kinId: d.kinId, cultureId: d.cultureId, vocationId: d.vocationId, baseStats: baseStats(), manSkill: d.kinId === 'man' ? d.manSkill : undefined, vocChoices: d.vocChoices, cultureLore: d.cultureLore || undefined, portrait: { accent: d.accent } }, content, id); return c; };
  const preview = (c: Character) => {
    const kin = content.kins[c.kinId]; const dv = derive(c, content); const cv = charSprite(kin, c.vocationId, d.accent); const big = document.createElement('canvas'); big.width = 16; big.height = 16; big.style.cssText = 'width:128px;height:128px;image-rendering:pixelated;background:#0c0c12;border-radius:8px'; big.getContext('2d')!.drawImage(cv, 0, 0);
    return h('div', { class: 'col', style: { width: '210px' } }, big, h('div', { class: 'gold' }, `${c.name} — ${kin.name} ${content.vocations[c.vocationId].name}`),
      h('div', null, ...(['HP', 'MP', 'DEF', 'CMB', 'TSR', 'WSR'] as const).map((k) => h('span', { class: 'stat' }, h('b', null, { HP: dv.hpMax, MP: dv.mpMax, DEF: dv.def, CMB: dv.cmb, TSR: dv.tsr, WSR: dv.wsr }[k]), k))),
      h('div', { class: 'small dim' }, STAT_IDS.map((s) => `${s.toUpperCase()} ${sign(c.stats[s])}`).join('  ')));
  };
  const render = () => {
    clear(root);
    const nav = h('div', { class: 'tabs' }, STEPS.map((s, i) => h('button', { class: i === step ? 'on' : '', disabled: i > step, onclick: () => { step = i; render(); } }, `${i + 1}. ${s}`)));
    const prev = d.char && step >= 4 ? d.char : build(); const left = h('div', { class: 'col grow' }); let canNext = true;
    const stepFns = [kinStep, cultureStep, vocationStep, statsStep, skillsStep, finishStep];
    canNext = stepFns[step](left);
    const footer = h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('button', { onclick: () => (step === 0 ? onCancel() : (step--, render())) }, step === 0 ? 'Cancel' : '← Back'),
      step < STEPS.length - 1 ? h('button', { class: 'primary', disabled: !canNext, onclick: () => { step++; if (step === 4) d.char = undefined; render(); } }, 'Next →') : h('button', { class: 'primary', onclick: finish }, 'Begin the journey ▶'));
    root.append(h('h2', null, title), nav, h('div', { class: 'row', style: { alignItems: 'flex-start', marginTop: '10px', gap: '16px' } }, left, step === 4 && d.char ? preview(d.char) : preview(prev)), footer);
  };
  const finish = () => { const c = d.char ?? build(); autoDevelop(c, content); finalizeCharacter(c, content); onDone(c); };

  function kinStep(el: HTMLElement) {
    el.append(h('div', { class: 'row' }, h('label', null, 'Name '), h('input', { value: d.name, placeholder: 'Hero name', oninput: (e: Event) => (d.name = (e.target as HTMLInputElement).value) })));
    el.append(h('h3', null, 'Choose a kin'), h('div', { class: 'grid g3' }, Object.values(content.kins).map((k) => {
      const spr = document.createElement('canvas'); spr.width = 16; spr.height = 16; spr.getContext('2d')!.drawImage(charSprite(k, d.vocationId, d.accent), 0, 0); spr.style.cssText = 'width:48px;height:48px;image-rendering:pixelated;background:#0c0c12;border-radius:6px';
      return h('div', { class: 'card click row' + (k.id === d.kinId ? ' sel' : ''), onclick: () => { d.kinId = k.id; if (forbiddenVocations(k.id).includes(d.vocationId)) d.vocationId = 'warrior'; autoAssign(); render(); } }, spr,
        h('div', null, h('b', null, k.name), h('div', { class: 'small dim' }, `HP ${k.hp}  MP ${sign(k.mp)}  TSR ${sign(k.tsr)}  WSR ${sign(k.wsr)}`), h('div', { class: 'small' }, STAT_IDS.filter((s) => k.stats[s]).map((s) => `${s.toUpperCase()} ${sign(k.stats[s])}`).join(' '))));
    })));
    if (d.kinId === 'man') el.append(h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Man: +10 to one skill of your choice →'), h('select', { onchange: (e: Event) => (d.manSkill = (e.target as HTMLSelectElement).value) }, Object.values(content.skills).filter((s) => s.id !== 'body' && s.id !== 'armor').map((s) => h('option', { value: s.id, selected: s.id === d.manSkill }, s.name)))));
    el.append(h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Banner color:'), ACCENTS.map((a) => h('button', { style: { background: a, width: '24px', height: '24px', padding: 0, outline: a === d.accent ? '2px solid #fff' : 'none' }, onclick: () => { d.accent = a; render(); } }))));
    return true;
  }
  function cultureStep(el: HTMLElement) {
    el.append(h('h3', null, 'Choose a culture (upbringing)'), h('div', { class: 'grid g2' }, Object.values(content.cultures).map((c) => h('div', { class: 'card click' + (c.id === d.cultureId ? ' sel' : ''), onclick: () => { d.cultureId = c.id; render(); } },
      h('b', null, c.name), h('span', { class: 'dim small' }, `  Wealth ${sign(c.wealthLevel)}${c.spellLoreRanks ? `  • ${c.spellLoreRanks} spell lore ranks` : ''}`), h('div', { class: 'small dim' }, c.description),
      h('div', { class: 'small' }, Object.entries(c.skillRanks).map(([k, v]) => `${content.skills[k]?.name ?? k} ${v}`).join(', '))))));
    return true;
  }
  function vocationStep(el: HTMLElement) {
    const forb = forbiddenVocations(d.kinId);
    el.append(h('h3', null, 'Choose a vocation'), h('div', { class: 'grid g2' }, Object.values(content.vocations).map((v) => h('div', { class: 'card click' + (v.id === d.vocationId ? ' sel' : ''), style: { opacity: forb.includes(v.id) ? '.35' : '1' }, onclick: () => { if (forb.includes(v.id)) return; d.vocationId = v.id; autoAssign(); render(); } },
      h('b', null, v.name), h('span', { class: 'dim small' }, `  ${v.role}${v.magic ? ` • ${v.mpGain} MP/lvl` : ' • non-magical'}`), h('div', { class: 'small dim' }, v.desc),
      h('div', { class: 'small' }, `DP/level: ${Object.entries(v.dp).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}`), forb.includes(v.id) ? h('div', { class: 'small red' }, `${content.kins[d.kinId].name}s cannot take this vocation`) : null))));
    const v = content.vocations[d.vocationId];
    if (v.choiceBonuses.length) {
      const combat = ['blades', 'ranged', 'blunt', 'polearms', 'brawl'];
      el.append(h('h3', null, 'Vocation combat specialties'), h('div', { class: 'row wrap' }, v.choiceBonuses.map((b, i) => h('span', null, `+${b} → `, h('select', { onchange: (e: Event) => { d.vocChoices[i] = (e.target as HTMLSelectElement).value; render(); } }, combat.map((c) => h('option', { value: c, selected: d.vocChoices[i] === c }, content.skills[c].name)))))));
    }
    const cul = content.cultures[d.cultureId];
    if (cul.spellLoreRanks && v.magic) el.append(h('div', { class: 'row' }, h('span', { class: 'dim' }, `Culture grants ${cul.spellLoreRanks} spell lore ranks → `), h('select', { onchange: (e: Event) => { d.cultureLore = (e.target as HTMLSelectElement).value; render(); } }, v.lores.filter((l) => content.lores[l]).map((l) => h('option', { value: l, selected: d.cultureLore === l }, content.lores[l].name)))));
    if (cul.spellLoreRanks && v.magic && !d.cultureLore) d.cultureLore = v.lores.find((l) => content.lores[l]) ?? '';
    return true;
  }
  function statsStep(el: HTMLElement) {
    el.append(h('div', { class: 'row' }, h('button', { class: d.method === 'random' ? 'primary' : '', onclick: () => { d.method = 'random'; render(); } }, 'Random roll (d100 ×6)'), h('button', { class: d.method === 'point' ? 'primary' : '', onclick: () => { d.method = 'point'; render(); } }, `Point buy (${POINT_BUY_TOTAL} points)`)));
    if (d.method === 'random') {
      el.append(h('div', { class: 'row' }, h('button', { onclick: () => { d.rolls = rollStatArray(live.rng); autoAssign(); render(); } }, '🎲 Re-roll'), h('span', { class: 'dim' }, `Rolled: ${d.rolls.map(sign).join(', ')}  (best values go to your vocation's key stats; change below)`)));
      el.append(h('table', null, STAT_IDS.map((s) => h('tr', null, h('td', null, STAT_NAMES[s]), h('td', null, h('select', { onchange: (e: Event) => { const j = +(e.target as HTMLSelectElement).value; const other = STAT_IDS.find((t) => d.assign[t] === j && t !== s); if (other) d.assign[other] = d.assign[s]; d.assign[s] = j; render(); } }, d.rolls.map((v, i) => h('option', { value: i, selected: d.assign[s] === i }, sign(v))))), h('td', { class: 'dim' }, `kin ${sign(content.kins[d.kinId].stats[s])}`), h('td', { class: 'gold' }, sign(d.rolls[d.assign[s]] + content.kins[d.kinId].stats[s]))))));
    } else {
      const used = STAT_IDS.reduce((a, s) => a + d.point[s], 0);
      el.append(h('div', { class: used > POINT_BUY_TOTAL ? 'red' : 'gold' }, `Points used: ${used} / ${POINT_BUY_TOTAL} (steps of 5, 0 to +25 each)`));
      el.append(h('table', null, STAT_IDS.map((s) => h('tr', null, h('td', null, STAT_NAMES[s]), h('td', null, h('button', { class: 'small', disabled: d.point[s] <= 0, onclick: () => { d.point[s] -= 5; render(); } }, '−'), ` ${sign(d.point[s])} `, h('button', { class: 'small', disabled: d.point[s] >= 25 || used >= POINT_BUY_TOTAL, onclick: () => { d.point[s] += 5; render(); } }, '+')), h('td', { class: 'dim' }, `kin ${sign(content.kins[d.kinId].stats[s])}`), h('td', { class: 'gold' }, sign(d.point[s] + content.kins[d.kinId].stats[s]))))));
      return pointBuyValid(d.point);
    }
    return true;
  }
  function skillsStep(el: HTMLElement) {
    if (!d.char) d.char = build(); const c = d.char; const voc = content.vocations[c.vocationId];
    const total = Object.values(c.pendingDP).reduce((a, b) => a + b, 0);
    el.append(h('div', { class: 'row' }, h('span', { class: total ? 'gold' : 'green' }, `Development points left: ${total}`), h('button', { onclick: () => { autoDevelop(c, content); render(); } }, 'Auto-spend'), h('button', { onclick: () => { d.char = build(); render(); } }, 'Reset')));
    const cats = ['armor', 'combat', 'adventuring', 'roguery', 'lore', 'body', 'spelllores'];
    for (const cat of cats) {
      const total = voc.dp[cat] ?? 0; if (!total) continue;
      const left = c.pendingDP[cat] ?? 0;
      const rows = cat === 'spelllores' ? Object.values(content.lores).filter((l) => voc.magic && (voc.lores.includes(l.id) || l.category === 'common')).map((l) => ({ id: l.id, name: l.name })) : Object.values(content.skills).filter((s) => s.category === cat).map((s) => ({ id: s.id, name: s.name }));
      el.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'gold' }, cat === 'spelllores' ? 'Spell Lores' : cat[0].toUpperCase() + cat.slice(1)), h('span', { class: 'dim' }, `${left} / ${total} DP`)),
        h('div', { class: 'grid g2' }, rows.map((r) => h('div', { class: 'row' }, h('button', { class: 'small', disabled: !!canDevelop(c, r.id, content), title: canDevelop(c, r.id, content) ?? '', onclick: () => { develop(c, r.id, content); render(); } }, '+'), h('span', { class: 'grow' }, `${r.name}`), h('span', { class: 'dim' }, `${c.ranks[r.id] ?? 0} ranks`), h('b', null, sign(skillBonus(c, r.id, content))))))));
    }
    return true;
  }
  function finishStep(el: HTMLElement) {
    const c = d.char ?? build(); const kin = content.kins[c.kinId]; const dv = derive(c, content); const sp = knownSpells(c, content);
    el.append(h('h3', null, 'Your hero'), h('div', null, `${c.name || 'Hero'} — ${kin.name} ${content.cultures[c.cultureId].name} ${content.vocations[c.vocationId].name}`),
      h('div', { class: 'dim small' }, `Max HP ${dv.hpMax}, MP ${dv.mpMax}, DEF ${dv.def}, CMB ${dv.cmb}. Starting kit is issued when the journey begins; you will recruit up to four companions in towns.`),
      h('div', null, h('b', null, 'Known spells: '), sp.length ? sp.map((s) => content.spells[s].name).join(', ') : 'none'),
      h('div', null, h('b', null, 'Starting weapons: '), (() => { const sw = startingWeapons(content, c); return [sw.primary, ...sw.others].map((w) => content.weapons[w].name).join(', ') + ` (from your ${sw.skills.map((k) => content.skills[k].name).join(', ')} skills; extra weapons start in the pack; drawing one in battle costs an action, or a step if no enemy is adjacent)`; })()),
      h('div', { class: 'small dim' }, 'Unspent development points are auto-spent when you begin.'));
    return true;
  }
  render(); return root;
}
