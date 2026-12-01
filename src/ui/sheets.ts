import type { Game } from '../game/game';
import type { Item } from '../rules/types';
import { derive, skillBonus, skillBreakdown, knownSpells, XP_TABLE } from '../rules/character';
import { equipItem } from '../rules/items';
import { h, modal, rerender, bar, sign, toast, type ModalHandle } from './dom';
import { charSprite } from '../render/sprites';
import { questDifficultyLabel, type Quest } from '../quests/quests';
import { STAT_IDS } from '../content/types';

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
      const slots: ('weapon' | 'armor' | 'shield' | 'trinket')[] = ['weapon', 'armor', 'shield', 'trinket'];
      const wk = { weapon: 'weapon', armor: 'armor', shield: 'shield', trinket: 'trinket' } as const;
      body = h('div', { class: 'grid g2' },
        h('div', { class: 'col' }, h('h3', null, 'Stats & derived'), h('div', null, STAT_IDS.map((s) => h('span', { class: 'stat' }, h('b', null, sign(c.stats[s])), s.toUpperCase()))),
          h('div', null, [['DEF', dv.meleeDef], ['Missile DEF', dv.missileDef], ['CMB', dv.cmb], ['TSR', dv.tsr], ['WSR', dv.wsr], ['Armor', dv.armorType], ['Move pen.', -dv.movePenalty]].map(([k, v]) => h('span', { class: 'stat' }, h('b', null, String(v)), String(k)))),
          h('h3', null, 'Consumables'), ...game.party.inventory.filter((i) => i.kind === 'consumable').map((it) => { const def = game.content.items.consumables.find((x) => x.id === it.baseId); return h('div', { class: 'row' }, h('span', { class: 'grow' }, itemLabel(it)), def?.heal ? h('button', { class: 'small', onclick: () => { c.hp = Math.min(dv.hpMax, c.hp + def.heal!); it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) game.party.inventory = game.party.inventory.filter((x) => x.uid !== it.uid); done(); } }, `Use (+${def.heal} HP)`) : null, def?.mp ? h('button', { class: 'small', onclick: () => { c.mp = Math.min(dv.mpMax, c.mp + def.mp!); it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) game.party.inventory = game.party.inventory.filter((x) => x.uid !== it.uid); done(); } }, `Use (+${def.mp} MP)`) : null); })),
        h('div', { class: 'col' }, h('h3', null, 'Equipment'), ...slots.map((s) => {
          const cur = c.equip[s]; const opts = game.party.inventory.filter((i) => i.kind === wk[s]);
          return h('div', { class: 'card' }, h('div', { class: 'row' }, h('span', { class: 'dim', style: { width: '56px' } }, s), h('b', { class: 'grow' }, cur ? cur.name : '—'), cur ? h('button', { class: 'small', onclick: () => { game.party.inventory.push(cur); delete c.equip[s]; done(); } }, 'Unequip') : null), cur && modText(cur) ? h('div', { class: 'small green' }, modText(cur)) : null,
            opts.length ? h('select', { onchange: (e: Event) => { const it = opts.find((o) => o.uid === (e.target as HTMLSelectElement).value); if (it) { equipItem(c, game.party, it); done(); } } }, h('option', { value: '' }, 'Equip from pack…'), opts.map((o) => h('option', { value: o.uid }, `${o.name}${modText(o) ? ' (' + modText(o) + ')' : ''}`))) : null);
        })));
    } else if (tab === 'skills') {
      body = h('table', null, h('tr', null, h('th', null, 'Skill'), h('th', null, 'Ranks'), h('th', null, 'Bonus'), h('th', null, 'Breakdown')),
        Object.values(game.content.skills).map((s) => h('tr', null, h('td', null, s.name), h('td', null, String(c.ranks[s.id] ?? 0)), h('td', { class: 'gold' }, sign(skillBonus(c, s.id, game.content))), h('td', { class: 'small dim' }, skillBreakdown(c, s.id, game.content).map((p) => `${p.label} ${sign(p.v)}`).join(' · ')))));
    } else {
      const sp = knownSpells(c, game.content).map((id) => game.content.spells[id]);
      body = h('div', { class: 'col' }, voc.magic ? null : h('div', { class: 'dim' }, `${voc.name}s do not cast spells.`), ...sp.map((s) => {
        const usable = ['heal', 'cure', 'revive', 'utility'].includes(s.effect.kind) && s.weave <= c.level;
        return h('div', { class: 'card row' }, h('b', null, s.name), h('span', { class: 'dim small' }, `${game.content.lores[s.lore].name} W${s.weave} • ${s.mp} MP${s.weave > c.level ? ' • needs level ' + s.weave : ''}`), h('span', { class: 'grow small dim' }, s.desc),
          usable ? h('button', { class: 'small', onclick: () => { const tgt = s.target === 'ally' ? game.party.members.find((p) => p.id === sel) : undefined; toast(game.castOnMap(c, s.id, tgt)); done(); } }, 'Cast on map') : null);
      }));
    }
    return h('div', { class: 'col' }, tabs, header, body);
  }, [{ label: 'Close' }]);
  return m;
}

export function packSheet(game: Game, onChange: () => void): ModalHandle {
  const m = modal('Pack', () => h('div', { class: 'col' }, h('div', { class: 'row' }, h('b', { class: 'gold' }, `${game.party.gold} gold`), h('span', null, `${game.party.rations} rations`), h('span', { class: 'dim' }, `Wealth level ${game.party.wl}`)),
    h('table', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'Kind'), h('th', null, 'Mods'), h('th', null, 'Value')), game.party.inventory.map((it) => h('tr', null, h('td', null, itemLabel(it)), h('td', { class: 'dim' }, it.kind), h('td', { class: 'small green' }, modText(it)), h('td', null, `${it.value}g`)))),
    game.party.inventory.length ? null : h('div', { class: 'dim' }, 'Your pack is empty.')), [{ label: 'Close', onClick: onChange }]); return m;
}

export function questLine(game: Game, q: Quest) { return h('span', null, h('b', null, q.title), ' ', h('span', { class: 'tag ' + questDifficultyLabel(q, game.partyLevel).toLowerCase() }, `${questDifficultyLabel(q, game.partyLevel)} L${q.level}`), q.stages.length > 1 ? h('span', { class: 'tag' }, `${q.stages.length}-part`) : null); }

export function journal(game: Game, onChange: () => void): ModalHandle {
  const m = modal('Quest journal', () => {
    const act = game.quests.filter((q) => q.state === 'active' || q.state === 'ready'); const done = game.quests.filter((q) => q.state === 'done');
    return h('div', { class: 'col' }, act.length ? null : h('div', { class: 'dim' }, 'No active quests. Visit a quest board, the Adventure Guild, or a tavern. Wanderers on the road also have work.'),
      ...act.map((q) => h('div', { class: 'card col' }, h('div', { class: 'row' }, questLine(game, q), h('span', { class: 'grow' }), q.state === 'ready' ? h('span', { class: 'green' }, `Ready: return to ${q.originName}`) : null, h('button', { class: 'small danger', onclick: () => { game.abandon(q); onChange(); rerender(m); } }, 'Abandon')),
        h('div', { class: 'small dim' }, `From ${q.giver} of ${q.originName}. ${q.summary}`), h('div', { class: 'small' }, `Reward: ${q.rewards.gold}g, ${q.rewards.xp} XP, treasure TV${q.rewards.tv}`),
        ...q.stages.map((s, i) => { const dx = s.x - game.pos.x, dy = s.y - game.pos.y; const dist = Math.round(Math.hypot(dx, dy)); const dir = `${dy < -dist / 3 ? 'N' : dy > dist / 3 ? 'S' : ''}${dx < -dist / 3 ? 'W' : dx > dist / 3 ? 'E' : ''}`;
          return h('div', { class: 'small', style: { opacity: s.done ? '.5' : '1' } }, `${s.done ? '✔' : i === q.stage ? '▶' : '·'} ${s.discovered || s.done ? s.text : '??? (find the next clue)'}${i === q.stage && s.discovered && !s.done ? `  — ${s.siteName} (${dist} tiles ${dir || 'here'})` : ''}`); }))),
      done.length ? h('h3', null, 'Completed') : null, ...done.map((q) => h('div', { class: 'small dim' }, `✔ ${q.title}`)));
  }, [{ label: 'Close' }]); return m;
}
