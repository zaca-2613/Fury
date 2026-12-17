import type { Game } from '../game/game';
import type { Character, Item } from '../rules/types';
import { spellCritMin, srBonus, derive, skillBonus, castable, classSpells, slotsPerDay, xpToNext, rageUses, smiteUses, layOnHandsPool, turnUses, musicUses, sneakDice, classOf, raceOf, abilityScores, knownCount, skillMax, favoredBonus } from '../rules/character';
import { equipItem, unequip, slotCandidates, isTwoHanded, addToInventory, whoCanUse } from '../rules/items';
import { autoEquip } from '../rules/gear';
import { EQUIP_SLOTS, SLOT_LABEL, type EquipSlot } from '../rules/types';
import { h, modal, rerender, bar, sign, toast, type ModalHandle } from './dom';
import { heroSprite } from '../render/sprites';
import { questDifficultyLabel, type Quest } from '../quests/quests';
import { ABILITY_IDS, ABILITY_NAME } from '../content/types';
import { itemLines, itemSummary, equipDelta } from '../rules/describe';
import { FEATS } from '../rules/feats';
import { SPELLBOOK, effectLine } from '../rules/spellbook';
import { Game as G } from '../game/game';
import { rollDice, parseDice, mod, signed } from '../rules/dice';
import { usableConsumable } from '../rules/items';
import { available, eligibility, itemsOf, usesOf } from '../rules/activated';

export const spriteEl = (game: Game, id: string, px = 44) => {
  const c = game.party.members.find((m) => m.id === id)!; const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; cv.style.cssText = `width:${px}px;height:${px}px;image-rendering:pixelated;background:#0c0c12;border-radius:6px`;
  cv.getContext('2d')!.drawImage(heroSprite(c), 0, 0); return cv;
};
export const itemLabel = (it: Item) => `${it.name}${it.qty && it.qty > 1 ? ` ×${it.qty}` : ''}${it.act?.charges !== undefined && it.kind !== 'weapon' ? ` (${it.act.charges} charges)` : ''}`;
const cap = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

function prepareModal(game: Game, c: Character, onDone: () => void) {
  const slots = slotsPerDay(c, game.content); const picks: string[] = [...c.prepared]; const byLevel: string[][] = [];
  const m = modal(`Prepare spells: ${c.name}`, () => { // rebuild from picks each render
    const rows: HTMLElement[] = []; let k = 0; byLevel.length = 0;
    for (let L = 0; L < 10; L++) { if (!slots[L]) continue; const opts = classSpells(c, game.content, L).sort((a, b) => a.name.localeCompare(b.name)); const row: HTMLElement[] = [];
      for (let i = 0; i < slots[L]; i++) { const idx = k++; if (!picks[idx] || game.content.spells[picks[idx]]?.levels[c.classId] !== L) picks[idx] = opts[0]?.id ?? ''; row.push(h('select', { onchange: (e: Event) => { picks[idx] = (e.target as HTMLSelectElement).value; } }, opts.map((o) => h('option', { value: o.id, selected: o.id === picks[idx] }, o.name)))); }
      rows.push(h('div', { class: 'card col' }, h('b', null, L === 0 ? 'Cantrips' : `Level ${L} (${slots[L]} slots)`), h('div', { class: 'row wrap' }, row))); }
    return h('div', { class: 'col' }, h('div', { class: 'small dim' }, 'Choose the spells to prepare for the day. They take effect after you press Save and are refreshed when you rest.'), ...rows);
  }, [{ label: 'Save', cls: 'primary', onClick: () => { c.prepared = picks.slice(0, Object.values(slots).reduce((a, b) => a + b, 0)).filter(Boolean); c.used = {}; onDone(); } }, { label: 'Cancel' }]);
  return m;
}

export function partySheet(game: Game, onChange: () => void, startId?: string): ModalHandle {
  let sel = startId ?? game.party.members[0].id; let tab: 'sheet' | 'skills' | 'feats' | 'spells' = 'sheet';
  const m = modal('Party', () => {
    const c = game.party.members.find((x) => x.id === sel) ?? game.party.members[0]; const content = game.content; const dv = derive(c, content, game.day); const race = raceOf(c, content); const cls = classOf(c, content);
    const done = () => { onChange(); rerender(m); };
    const tabs = h('div', { class: 'tabs' }, game.party.members.map((p) => h('button', { class: p.id === sel ? 'on' : '', onclick: () => { sel = p.id; rerender(m); } }, `${p.name}${p.alive ? '' : ' ☠'}`)), h('span', { class: 'grow' }),
      (['sheet', 'skills', 'feats', 'spells'] as const).map((t) => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; rerender(m); } }, t[0].toUpperCase() + t.slice(1))));
    const header = h('div', { class: 'row' }, spriteEl(game, c.id, 64), h('div', { class: 'grow' }, h('h2', { style: { margin: 0 } }, c.name), h('div', { class: 'dim' }, `Level ${c.level} ${race.name} ${cls.name}`),
      h('div', { class: 'small dim' }, `XP ${c.xp}${c.level < 20 ? ` (${xpToNext(c)} to level ${c.level + 1})` : ''}`)), h('div', null, h('div', null, `HP ${c.hp}/${dv.hpMax}`), bar(c.hp, dv.hpMax)),
      game.party.members.length > 1 && c.id !== game.party.members[0].id ? h('button', { class: 'small danger', onclick: () => { game.dismiss(c.id); sel = game.party.members[0].id; done(); } }, 'Dismiss') : null);
    let body: HTMLElement;
    if (tab === 'sheet') {
      const slotRow = (slot: EquipSlot) => {
        const cur = c.equip[slot]; const blocked = slot === 'off' && isTwoHanded(content, c.equip.main);
        const opts = game.party.inventory.filter((i) => slotCandidates(i).includes(slot));
        return h('div', { class: 'card', style: { padding: '4px 8px' } }, h('div', { class: 'row' }, h('span', { class: 'dim small', style: { width: '66px' } }, SLOT_LABEL[slot]), h('b', { class: 'grow small' }, blocked ? '(two-handed weapon)' : cur ? cur.name : '—'),
          cur ? h('button', { class: 'small', onclick: () => { unequip(c, game.party, slot); done(); } }, '✕') : null,
          !blocked && opts.length ? h('select', { style: { width: '104px' }, onchange: (e: Event) => { const it = opts.find((o) => o.uid === (e.target as HTMLSelectElement).value); if (it) { const err = equipItem(content, c, game.party, it, slot); if (err) toast(err); done(); } } }, h('option', { value: '' }, 'Equip…'), opts.map((o) => h('option', { value: o.uid }, `${o.name} (${itemSummary(content, o)})`))) : null),
          cur ? h('div', { class: 'small green', title: itemLines(content, cur).join('\n') }, itemSummary(content, cur) || 'plain') : null, cur && !whoCanUse(content, c, cur).note ? null : cur ? h('div', { class: 'small red' }, whoCanUse(content, c, cur).note) : null);
      };
      const ab = abilityScores(c, game.day); const feats = c.feats.length;
      const cons = game.party.inventory.filter((i) => usableConsumable(i) === 'heal');
      /** Wands, staffs and scrolls of healing spells: anyone who can use them (class list or Use Magic Device) works the item on the selected hero. */
      const healItems = (target: Character) => itemsOf(game.party, target).flatMap((it) => usesOf(content, target, it).filter((u) => u.kind === 'spell' && u.spell && SPELLBOOK[u.spell]?.k === 'heal' && available(it, u)).map((u) => ({ it, u }))).map(({ it, u }) => {
        const user = game.party.members.find((m) => m.alive && eligibility(content, m, it, u).ok); const full = target.hp >= dv.hpMax;
        return h('div', { class: 'row' }, h('span', { class: 'grow' }, `${itemLabel(it)} · ${u.label}`), h('span', { class: 'small dim' }, user ? `used by ${user.name}` : 'nobody can use it'), h('button', { class: 'small', disabled: !user || full || !target.alive, onclick: () => { toast(game.useOnMap(user!, it, u, target)); done(); } }, 'Use'));
      });
      body = h('div', { class: 'grid g2' },
        h('div', { class: 'col' }, h('h3', null, 'Abilities'), h('div', null, ABILITY_IDS.map((a) => h('span', { class: 'stat', title: ABILITY_NAME[a] }, h('b', null, `${ab[a]} (${sign(dv.mods[a])})`), a.toUpperCase()))),
          h('h3', null, 'Combat'), h('div', null, [['AC', dv.ac], ['Touch', dv.touch], ['Flat-footed', dv.flat], ['BAB', sign(dv.bab)], ['Initiative', sign(dv.init)], ['Speed', `${dv.speed} ft`], ['Fort', sign(dv.fort)], ['Ref', sign(dv.ref)], ['Will', sign(dv.will)], ['Attack', sign(dv.attackBonus)], ...(dv.acp ? [['Check pen.', dv.acp]] : []), ...(dv.spellFail ? [['Spell fail', `${dv.spellFail}%`]] : [])].map(([k, v]) => h('span', { class: 'stat' }, h('b', null, String(v)), String(k)))),
          h('div', { class: 'small dim' }, `Wielding ${dv.weapon}${dv.twoWeapon ? ' and ' + dv.offWeapon : ''}. ${dv.weaponProfOk ? '' : 'Not proficient with this weapon (-4). '}${dv.armorProfOk ? '' : 'Not proficient with this armor or shield. '}`),
          h('div', { class: 'small' }, [rageUses(c) ? `Rage ${rageUses(c) - (c.res.rage ?? 0)}/${rageUses(c)}` : '', smiteUses(c) ? `Smite evil ${smiteUses(c) - (c.res.smite ?? 0)}/${smiteUses(c)}` : '', layOnHandsPool(c) ? `Lay on hands ${layOnHandsPool(c) - (c.res.loh ?? 0)}/${layOnHandsPool(c)}` : '', turnUses(c) ? `Turn undead ${turnUses(c) - (c.res.turn ?? 0)}/${turnUses(c)}` : '', musicUses(c) ? `Bardic music ${musicUses(c) - (c.res.music ?? 0)}/${musicUses(c)}` : '', sneakDice(c) ? `Sneak attack +${sneakDice(c)}d6` : '', c.favored?.length ? `Favored enemy ${c.favored.join(', ')} (+${favoredBonus(c, c.favored[0])})` : ''].filter(Boolean).join(' · ')),
          h('div', { class: 'small dim' }, `${race.traits.join('; ')}`), h('div', { class: 'small dim' }, `${feats} feat${feats === 1 ? '' : 's'}; see the Feats tab.`),
          h('h3', null, 'Potions and healing items'), ...healItems(c), ...(cons.length ? cons.map((it) => h('div', { class: 'row' }, h('span', { class: 'grow' }, itemLabel(it)), h('button', { class: 'small', disabled: c.hp >= dv.hpMax || !c.alive, onclick: () => { const n = rollDice(parseDice(it.magic?.heal ?? '1d8')); c.hp = Math.min(dv.hpMax, Math.max(c.hp, 0) + n); it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) game.party.inventory = game.party.inventory.filter((x) => x.uid !== it.uid); toast(`${c.name} heals ${n}`); done(); } }, 'Drink'))) : [h('div', { class: 'small dim' }, 'No potions.')])),
        h('div', { class: 'col', style: { gap: '4px' } }, h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, 'Equipment'), h('span', { class: 'grow' }), h('button', { class: 'small', onclick: () => { const n = autoEquip(content, game.party, [c]); toast(n ? `Equipped ${n} item${n > 1 ? 's' : ''}` : 'Nothing better in the pack'); done(); } }, 'Auto-equip best')), ...EQUIP_SLOTS.map(slotRow)));
    } else if (tab === 'skills') {
      const pts = Object.values(content.skills);
      body = h('table', null, h('tr', null, h('th', null, 'Skill'), h('th', null, 'Ranks'), h('th', null, 'Bonus'), h('th', null, 'Notes')),
        pts.map((s) => { const cs = cls.classSkills.includes(s.id); const r = c.skills[s.id] ?? 0; return h('tr', { style: { opacity: r || cs ? '1' : '.55' } }, h('td', null, `${s.name}${s.trainedOnly ? ' *' : ''}`), h('td', null, `${r}/${skillMax(c.level, cs)}`), h('td', { class: 'gold' }, sign(skillBonus(c, s.id, content, game.day))), h('td', { class: 'small dim' }, `${s.ability.toUpperCase()}${cs ? ' · class skill' : ' · cross-class'}${s.acp ? ' · armor check' : ''}`)); }));
    } else if (tab === 'feats') {
      body = h('div', { class: 'col' }, ...c.feats.map((f) => h('div', { class: 'card' }, h('b', null, cap(f)), Object.keys(c.featTargets).filter((k) => k.startsWith(f + ':')).map((k) => h('span', { class: 'tag' }, cap(c.featTargets[k]))), h('div', { class: 'small' }, FEATS[f]?.summary ?? content.feats[f]?.benefit ?? ''))), c.feats.length ? null : h('div', { class: 'dim' }, 'No feats yet.'));
    } else {
      const list = castable(c, content); const cs = cls.casting; const slots = slotsPerDay(c, content);
      const scb = skillBonus(c, 'spellcraft', content, game.day);
      body = h('div', { class: 'col' }, cs ? h('div', { class: 'small dim' }, `Spellcraft ${sign(scb)}: damaging spells threaten a critical on a natural ${spellCritMin(scb)}${spellCritMin(scb) < 20 ? '-20' : ''}, confirmed by a Spellcraft check (DC 18 + spell level) for double damage; +${srBonus(scb)} on checks to overcome spell resistance.`) : null, cs ? h('div', { class: 'row' }, h('span', { class: 'small dim' }, `${cs.type} ${cs.style} caster (${cs.ability.toUpperCase()}). Slots per day: ${slots.map((n, i) => (n ? `L${i}:${n}` : '')).filter(Boolean).join(' ')}`), h('span', { class: 'grow' }), cs.style === 'prepared' ? h('button', { class: 'small', onclick: () => prepareModal(game, c, done) }, 'Prepare spells…') : null) : h('div', { class: 'dim' }, `${cls.name}s do not cast spells.`),
        cs?.style === 'spontaneous' ? h('div', { class: 'small dim' }, `Known spells: ${c.known.length}. At level ${c.level} you know ${[...Array(10).keys()].map((L) => (knownCount(c, content, L) ? `${knownCount(c, content, L)} of level ${L}` : '')).filter(Boolean).join(', ')}.`) : null,
        ...list.map(({ sp, level, left }) => { const e = SPELLBOOK[sp.id]; const map = G.mapUse(content, sp.id);
          return h('div', { class: 'card row' }, h('b', null, sp.name), h('span', { class: 'dim small' }, `L${level} ${sp.school.split(' ')[0]} • ${left} left • ${e ? effectLine(e) : ''}${map ? ' • 🗺 map' : ''}`), h('span', { class: 'grow small dim' }, sp.range ? `Range: ${sp.range}. ` : '', sp.duration ? `Duration: ${sp.duration}.` : ''),
            map ? h('button', { class: 'small', disabled: left <= 0, onclick: () => { const tgt = e?.k === 'heal' || (e?.k === 'buff' && e.who === 'ally') ? game.party.members.find((p) => p.id === sel) : undefined; toast(game.castOnMap(c, sp.id, tgt)); done(); } }, 'Cast on map') : null); }));
    }
    return h('div', { class: 'col' }, tabs, header, body);
  }, [{ label: 'Close' }]);
  return m;
}

export function packSheet(game: Game, onChange: () => void): ModalHandle {
  let who = game.party.members[0].id;
  const m = modal('Pack', () => {
    const c = game.party.members.find((x) => x.id === who) ?? game.party.members[0];
    return h('div', { class: 'col' }, h('div', { class: 'row' }, h('b', { class: 'gold' }, `${game.party.gold} gold`), h('span', null, `${game.party.rations} rations`), h('span', { class: 'grow' }),
      h('label', { class: 'row small' }, 'Show effect if worn by ', h('select', { onchange: (e: Event) => { who = (e.target as HTMLSelectElement).value; rerender(m); } }, game.party.members.map((p) => h('option', { value: p.id, selected: p.id === c.id }, p.name))))),
      h('table', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'What it does'), h('th', null, `If ${c.name} wears it`), h('th', null, 'Value')),
        game.party.inventory.map((it) => { const d = equipDelta(game.content, c, it); return h('tr', null, h('td', null, h('b', null, itemLabel(it)), h('div', { class: 'small dim' }, it.slot ?? it.kind)), h('td', { class: 'small' }, itemLines(game.content, it).map((l) => h('div', null, l))),
          h('td', { class: 'small' }, d ? (d.lines.length ? d.lines.map((l) => h('span', { class: l.good ? 'green' : 'red', style: { display: 'block' } }, l.text)) : h('span', { class: 'dim' }, 'no change')) : h('span', { class: 'dim' }, it.kind === 'consumable' ? 'use from the Party sheet or in battle' : '')), h('td', null, `${it.value}g`)); })),
      game.party.inventory.length ? null : h('div', { class: 'dim' }, 'Your pack is empty.'));
  }, [{ label: 'Close', onClick: onChange }]); return m;
}

export function questLine(game: Game, q: Quest) { return h('span', null, h('b', null, q.title), ' ', h('span', { class: 'tag ' + questDifficultyLabel(q, game.partyLevel).toLowerCase() }, `${questDifficultyLabel(q, game.partyLevel)} L${q.level}`), q.stages.length > 1 ? h('span', { class: 'tag' }, `${q.stages.length}-part`) : null); }

export function journal(game: Game, onChange: () => void, goTo?: (x: number, y: number, name: string) => void): ModalHandle {
  const m = modal('Quest journal', () => {
    const act = game.questsByDistance(); const done = game.quests.filter((q) => q.state === 'done');
    return h('div', { class: 'col' }, act.length ? null : h('div', { class: 'dim' }, 'No active quests. Visit a quest board, the Adventure Guild, or a tavern. Wanderers on the road also have work.'),
      ...act.map((q) => h('div', { class: 'card col' }, h('div', { class: 'row' }, questLine(game, q), h('span', { class: 'grow' }), q.state === 'ready' ? h('span', { class: 'green' }, `Ready to turn in. ${game.questDistance(q).text}`) : h('span', { class: 'small dim' }, `${game.questDistance(q).dist} tiles away`), h('button', { class: 'small danger', onclick: () => { game.abandon(q); onChange(); rerender(m); } }, 'Abandon')),
        h('div', { class: 'small dim' }, `From ${q.giver} of ${q.originName}. ${q.summary}`), q.state === 'active' ? h('div', { class: 'small blue' }, `📍 ${game.questDistance(q).text}`) : null, h('div', { class: 'small' }, `Reward: ${q.rewards.gold}g, ${q.rewards.xp} XP, treasure level ${q.rewards.tv}`),
        ...q.stages.map((s, i) => { const dx = s.x - game.pos.x, dy = s.y - game.pos.y; const dist = Math.round(Math.hypot(dx, dy)); const dir = `${dy < -dist / 3 ? 'N' : dy > dist / 3 ? 'S' : ''}${dx < -dist / 3 ? 'W' : dx > dist / 3 ? 'E' : ''}`;
          return h('div', { class: 'small', style: { opacity: s.done ? '.5' : '1' } }, `${s.done ? '✔' : i === q.stage ? '▶' : '·'} ${s.discovered || s.done ? s.text : '??? (find the next clue)'}${i === q.stage && s.discovered && !s.done ? `  — ${s.siteName} (${dist} tiles ${dir || 'here'}${game.world.walkable(game.pos, s) === false ? ', across water: ferry or port' : ''})` : ''}`); }))),
      done.length ? h('h3', null, 'Completed') : null, ...done.map((q) => { const last = q.stages[q.stages.length - 1]; const dist = (x: number, y: number) => Math.round(Math.hypot(x - game.pos.x, y - game.pos.y));
        return h('div', { class: 'row small' }, h('span', { class: 'dim grow' }, `✔ ${q.title}`), goTo ? [last.siteKey !== q.originKey ? h('button', { class: 'small', title: 'Walk back over explored ground. Random encounters still happen.', onclick: () => { m.close(); goTo(last.x, last.y, last.siteName ?? 'the objective'); } }, `↩ ${last.siteName ?? 'objective'} (${dist(last.x, last.y)})`) : null, h('button', { class: 'small', onclick: () => { m.close(); goTo(q.originX, q.originY, q.originName); } }, `↩ ${q.originName} (${dist(q.originX, q.originY)})`)] : null); }));
  }, [{ label: 'Close' }]); return m;
}
void addToInventory; void mod;
