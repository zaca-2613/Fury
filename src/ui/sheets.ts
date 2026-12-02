import type { Game } from '../game/game';
import type { Item } from '../rules/types';
import { derive, skillBonus, skillBreakdown, knownSpells, XP_TABLE } from '../rules/character';
import { equipItem, unequipSlot, slotsFor, isTwoHanded } from '../rules/items';
import { EQUIP_SLOTS, SLOT_LABEL, type EquipSlot } from '../rules/types';
import { h, modal, rerender, bar, sign, toast, type ModalHandle } from './dom';
import { charSprite } from '../render/sprites';
import { questDifficultyLabel, type Quest } from '../quests/quests';
import { STAT_IDS } from '../content/types';
import { itemLines, itemSummary, equipDelta } from '../rules/describe';
import { spellUse } from '../rules/spellinfo';

export const spriteEl = (game: Game, id: string, px = 44) => {
  const c = game.party.members.find((m) => m.id === id)!; const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; cv.style.cssText = `width:${px}px;height:${px}px;image-rendering:pixelated;background:#0c0c12;border-radius:6px`;
  cv.getContext('2d')!.drawImage(charSprite(game.content.kins[c.kinId], c.vocationId, c.portrait.accent), 0, 0); return cv;
};
export const itemLabel = (it: Item) => `${it.name}${it.qty && it.qty > 1 ? ` ×${it.qty}` : ''}`;
const modText = (it: Item) => Object.entries(it.mods).filter(([, v]) => v).map(([k, v]) => `${sign(v)} ${k.replace('skill:', '')}`).join(', ');

export function partySheet(game: Game, onChange: () => void, startId?: string): ModalHandle {
  let sel = startId ?? game.party.members[0].id; let tab: 'sheet' | 'skills' | 'spells' = 'sheet';
  const m = modal('Party', () => {
    const c = game.party.members.find((x) => x.id === sel) ?? game.party.members[0]; const dv = derive(c, game.content); const kin = game.content.kins[c.kinId]; const voc = game.content.vocations[c.vocationId];
    const done = () => { onChange(); rerender(m); };
    const tabs = h('div', { class: 'tabs' }, game.party.members.map((p) => h('button', { class: p.id === sel ? 'on' : '', onclick: () => { sel = p.id; rerender(m); } }, `${p.name}${p.alive ? '' : ' ☠'}`)), h('span', { class: 'grow' }),
      (['sheet', 'skills', 'spells'] as const).map((t) => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; rerender(m); } }, t[0].toUpperCase() + t.slice(1))));
    const header = h('div', { class: 'row' }, spriteEl(game, c.id, 64), h('div', { class: 'grow' }, h('h2', { style: { margin: 0 } }, c.name), h('div', { class: 'dim' }, `Level ${c.level} ${kin.name} ${voc.name} (${game.content.cultures[c.cultureId].name})`),
      h('div', { class: 'small dim' }, `XP ${c.xp} / ${XP_TABLE[c.level] ?? '—'}`)), h('div', null, h('div', null, `HP ${c.hp}/${dv.hpMax}`), bar(c.hp, dv.hpMax), h('div', { class: 'small' }, `MP ${c.mp}/${dv.mpMax}`), bar(c.mp, dv.mpMax, 'mp')),
      game.party.members.length > 1 && c.id !== game.party.members[0].id ? h('button', { class: 'small danger', onclick: () => { game.dismiss(c.id); sel = game.party.members[0].id; done(); } }, 'Dismiss') : null);
    let body: HTMLElement;
    if (tab === 'sheet') {
      const slotRow = (slot: EquipSlot) => {
        const cur = c.equip[slot]; const blocked = slot === 'off' && isTwoHanded(game.content, c.equip.main);
        const opts = game.party.inventory.filter((i) => slotsFor(game.content, i).includes(slot));
        return h('div', { class: 'card', style: { padding: '4px 8px' } }, h('div', { class: 'row' }, h('span', { class: 'dim small', style: { width: '66px' } }, SLOT_LABEL[slot]), h('b', { class: 'grow small' }, blocked ? '(two-handed weapon)' : cur ? cur.name : '—'),
          cur ? h('button', { class: 'small', onclick: () => { unequipSlot(c, game.party, slot); done(); } }, '✕') : null,
          !blocked && opts.length ? h('select', { style: { width: '104px' }, onchange: (e: Event) => { const it = opts.find((o) => o.uid === (e.target as HTMLSelectElement).value); if (it) { const err = equipItem(game.content, c, game.party, it, slot); if (err) toast(err); done(); } } }, h('option', { value: '' }, 'Equip…'), opts.map((o) => h('option', { value: o.uid }, `${o.name} (${itemSummary(game.content, o)})`))) : null),
          cur ? h('div', { class: 'small green', title: itemLines(game.content, cur).join('\n') }, itemSummary(game.content, cur) || 'plain') : null);
      };
      const per = skillBonus(c, 'perception', game.content) - dv.percPenalty, ste = skillBonus(c, 'stealth', game.content) - dv.movePenalty, nat = skillBonus(c, 'nature', game.content);
      body = h('div', { class: 'grid g2' },
        h('div', { class: 'col' }, h('h3', null, 'Stats & derived'), h('div', null, STAT_IDS.map((s) => h('span', { class: 'stat' }, h('b', null, sign(c.stats[s])), s.toUpperCase()))),
          h('div', null, [['DEF', dv.meleeDef], ['Missile DEF', dv.missileDef], ['CMB', dv.cmb], ...(dv.twoWeapon ? [['Off-hand CMB', dv.offCmb ?? 0]] : []), ['TSR', dv.tsr], ['WSR', dv.wsr], ['Armor', dv.armorType], ['Move pen.', -dv.movePenalty], ['Crit guard', dv.guard]].map(([k, v]) => h('span', { class: 'stat' }, h('b', null, String(v)), String(k)))),
          h('div', null, [['Perception', per], ['Stealth', ste], ['Nature', nat]].map(([k, v]) => h('span', { class: 'stat' }, h('b', null, sign(Number(v))), String(k)))),
          h('div', { class: 'small dim' }, dv.twoWeapon ? 'Dual wielding: both weapons strike each attack, each at -20 (SRD two-weapon rule); awkward off-hand weapons take a further -10; clumsy range doubles.' : 'Wield two one-handed melee weapons (main + off hand) to attack twice at a penalty.'), dv.percPenalty ? h('div', { class: 'small dim' }, `Helmet Perception penalty: -${dv.percPenalty}`) : null,
          h('h3', null, 'Consumables'), ...game.party.inventory.filter((i) => i.kind === 'consumable').map((it) => { const def = game.content.items.consumables.find((x) => x.id === it.baseId); return h('div', { class: 'row' }, h('span', { class: 'grow' }, itemLabel(it)), def?.heal ? h('button', { class: 'small', onclick: () => { c.hp = Math.min(dv.hpMax, c.hp + def.heal!); it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) game.party.inventory = game.party.inventory.filter((x) => x.uid !== it.uid); done(); } }, `Use (+${def.heal} HP)`) : null, def?.mp ? h('button', { class: 'small', onclick: () => { c.mp = Math.min(dv.mpMax, c.mp + def.mp!); it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) game.party.inventory = game.party.inventory.filter((x) => x.uid !== it.uid); done(); } }, `Use (+${def.mp} MP)`) : null); })),
        h('div', { class: 'col', style: { gap: '4px' } }, h('h3', null, 'Equipment'), ...EQUIP_SLOTS.map(slotRow)));
    } else if (tab === 'skills') {
      body = h('table', null, h('tr', null, h('th', null, 'Skill'), h('th', null, 'Ranks'), h('th', null, 'Bonus'), h('th', null, 'Breakdown')),
        Object.values(game.content.skills).map((s) => h('tr', null, h('td', null, s.name), h('td', null, String(c.ranks[s.id] ?? 0)), h('td', { class: 'gold' }, sign(skillBonus(c, s.id, game.content))), h('td', { class: 'small dim' }, skillBreakdown(c, s.id, game.content).map((p) => `${p.label} ${sign(p.v)}`).join(' · ')))));
    } else {
      const sp = knownSpells(c, game.content).map((id) => game.content.spells[id]);
      body = h('div', { class: 'col' }, voc.magic ? null : h('div', { class: 'dim' }, `${voc.name}s do not cast spells.`), ...sp.map((s) => {
        const use = spellUse(s); const usable = use.map && s.weave <= c.level;
        return h('div', { class: 'card row' }, h('b', null, s.name), h('span', { class: 'dim small' }, `${game.content.lores[s.lore].name} W${s.weave} • ${s.mp} MP • ${use.combat ? '⚔ battle ' : ''}${use.map ? '🗺 map' : ''}${s.weave > c.level ? ' • needs level ' + s.weave : ''}`), h('span', { class: 'grow small dim' }, s.desc),
          usable ? h('button', { class: 'small', onclick: () => { const tgt = s.target === 'ally' ? game.party.members.find((p) => p.id === sel) : undefined; toast(game.castOnMap(c, s.id, tgt)); done(); } }, 'Cast on map') : null);
      }));
    }
    return h('div', { class: 'col' }, tabs, header, body);
  }, [{ label: 'Close' }]);
  return m;
}

export function packSheet(game: Game, onChange: () => void): ModalHandle {
  let who = game.party.members[0].id;
  const m = modal('Pack', () => {
    const c = game.party.members.find((x) => x.id === who) ?? game.party.members[0];
    return h('div', { class: 'col' }, h('div', { class: 'row' }, h('b', { class: 'gold' }, `${game.party.gold} gold`), h('span', null, `${game.party.rations} rations`), h('span', { class: 'dim' }, `Wealth level ${game.party.wl}`), h('span', { class: 'grow' }),
      h('label', { class: 'row small' }, 'Show effect if worn by ', h('select', { onchange: (e: Event) => { who = (e.target as HTMLSelectElement).value; rerender(m); } }, game.party.members.map((p) => h('option', { value: p.id, selected: p.id === c.id }, p.name))))),
      h('table', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'What it does'), h('th', null, `If ${c.name} wears it`), h('th', null, 'Value')),
        game.party.inventory.map((it) => { const d = equipDelta(game.content, c, it); return h('tr', null, h('td', null, h('b', null, itemLabel(it)), h('div', { class: 'small dim' }, it.slot ?? it.kind)), h('td', { class: 'small' }, itemLines(game.content, it).map((l) => h('div', null, l))),
          h('td', { class: 'small' }, d ? (d.lines.length ? d.lines.map((l) => h('span', { class: l.good ? 'green' : 'red', style: { display: 'block' } }, l.text)) : h('span', { class: 'dim' }, 'no change')) : h('span', { class: 'dim' }, it.kind === 'consumable' ? 'use from the Party sheet or in battle' : '')), h('td', null, `${it.value}g`)); })),
      game.party.inventory.length ? null : h('div', { class: 'dim' }, 'Your pack is empty.'));
  }, [{ label: 'Close', onClick: onChange }]); return m;
}

export function questLine(game: Game, q: Quest) { return h('span', null, h('b', null, q.title), ' ', h('span', { class: 'tag ' + questDifficultyLabel(q, game.partyLevel).toLowerCase() }, `${questDifficultyLabel(q, game.partyLevel)} L${q.level}`), q.stages.length > 1 ? h('span', { class: 'tag' }, `${q.stages.length}-part`) : null); }

export function journal(game: Game, onChange: () => void): ModalHandle {
  const m = modal('Quest journal', () => {
    const act = game.questsByDistance(); const done = game.quests.filter((q) => q.state === 'done');
    return h('div', { class: 'col' }, act.length ? null : h('div', { class: 'dim' }, 'No active quests. Visit a quest board, the Adventure Guild, or a tavern. Wanderers on the road also have work.'),
      ...act.map((q) => h('div', { class: 'card col' }, h('div', { class: 'row' }, questLine(game, q), h('span', { class: 'grow' }), q.state === 'ready' ? h('span', { class: 'green' }, `Ready to turn in. ${game.questDistance(q).text}`) : h('span', { class: 'small dim' }, `${game.questDistance(q).dist} tiles away`), h('button', { class: 'small danger', onclick: () => { game.abandon(q); onChange(); rerender(m); } }, 'Abandon')),
        h('div', { class: 'small dim' }, `From ${q.giver} of ${q.originName}. ${q.summary}`), q.state === 'active' ? h('div', { class: 'small blue' }, `📍 ${game.questDistance(q).text}`) : null, h('div', { class: 'small' }, `Reward: ${q.rewards.gold}g, ${q.rewards.xp} XP, treasure TV${q.rewards.tv}`),
        ...q.stages.map((s, i) => { const dx = s.x - game.pos.x, dy = s.y - game.pos.y; const dist = Math.round(Math.hypot(dx, dy)); const dir = `${dy < -dist / 3 ? 'N' : dy > dist / 3 ? 'S' : ''}${dx < -dist / 3 ? 'W' : dx > dist / 3 ? 'E' : ''}`;
          return h('div', { class: 'small', style: { opacity: s.done ? '.5' : '1' } }, `${s.done ? '✔' : i === q.stage ? '▶' : '·'} ${s.discovered || s.done ? s.text : '??? (find the next clue)'}${i === q.stage && s.discovered && !s.done ? `  — ${s.siteName} (${dist} tiles ${dir || 'here'}${game.world.walkable(game.pos, s) === false ? ', across water: ferry or port' : ''})` : ''}`); }))),
      done.length ? h('h3', null, 'Completed') : null, ...done.map((q) => h('div', { class: 'small dim' }, `✔ ${q.title}`)));
  }, [{ label: 'Close' }]); return m;
}
