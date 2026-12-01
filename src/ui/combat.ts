import type { Content } from '../content/types';
import { Battle, MOVE_TILES, type Unit } from '../rules/combat';
import { h, clear, bar, modal } from './dom';
import { charSprite, monsterSprite, sizeOfMonster, drawSprite } from '../render/sprites';
import { biomeTile } from '../render/tiles';
import type { BiomeId } from '../content/types';
import { derive } from '../rules/character';

const T = 54;
export interface CombatOpts { content: Content; battle: Battle; biome: BiomeId; allowFlee: boolean; onEnd: (b: Battle) => void; autoStart?: boolean }

export function combatScreen(o: CombatOpts): HTMLElement {
  const { battle: b, content } = o;
  const canvas = h('canvas', { width: b.w * T, height: b.h * T }); const ctx = canvas.getContext('2d')!;
  const logEl = h('div', { class: 'log', style: { height: '170px', width: '100%', borderRadius: '8px', border: '1px solid var(--line)' } });
  const side = h('div', { class: 'col', style: { width: '330px' } }); const bar2 = h('div', { class: 'actions' });
  const root = h('div', { class: 'combat', style: { gap: '10px', padding: '10px' } }, h('div', { class: 'col grow', style: { alignItems: 'center', minWidth: 0 } }, canvas, logEl), side);
  let mode: 'move' | { spell: string } | { item: string } = 'move'; let auto = !!o.autoStart; let busy = false; let ended = false; let logN = 0; let hover: { x: number; y: number } | null = null; let flash: { id: string; t: number } | null = null;
  const speed = () => (auto ? 120 : 320);

  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) ctx.drawImage(biomeTile(o.biome === 'river' || o.biome === 'lake' || o.biome === 'ocean' ? 'plains' : o.biome, (x * 7 + y * 13) % 4), x * T, y * T, T, T);
    for (const k of b.blocked) { const [x, y] = k.split(',').map(Number); ctx.fillStyle = 'rgba(40,30,20,.85)'; ctx.fillRect(x * T + 6, y * T + 6, T - 12, T - 12); ctx.fillStyle = 'rgba(90,80,60,.9)'; ctx.fillRect(x * T + 10, y * T + 8, T - 22, T - 22); }
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; for (let x = 0; x <= b.w; x++) { ctx.beginPath(); ctx.moveTo(x * T, 0); ctx.lineTo(x * T, b.h * T); ctx.stroke(); } for (let y = 0; y <= b.h; y++) { ctx.beginPath(); ctx.moveTo(0, y * T); ctx.lineTo(b.w * T, y * T); ctx.stroke(); }
    const cur = b.current;
    if (cur && cur.side === 'party' && !auto && !b.over) {
      if (mode === 'move' && !cur.acted) { for (const k of b.reachable(cur, MOVE_TILES - cur.moved).keys()) { const [x, y] = k.split(',').map(Number); ctx.fillStyle = 'rgba(90,160,255,.25)'; ctx.fillRect(x * T, y * T, T, T); } }
      for (const u of b.units) if (!u.dead && u.side === 'foe') { const ok = typeof mode === 'object' ? (('spell' in mode) ? (b.dist(cur, u) <= 8 && content.spells[mode.spell].target.startsWith('enem')) : false) : (!cur.acted && b.canAttack(cur, u)); if (ok) { ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 3; ctx.strokeRect(u.x * T + 2, u.y * T + 2, T - 4, T - 4); } }
    }
    for (const u of [...b.units].sort((a, z) => a.y - z.y)) {
      if (u.dead) { ctx.globalAlpha = 0.35; }
      const spr = u.char ? charSprite(content.kins[u.char.kinId], u.char.vocationId, u.char.portrait.accent) : monsterSprite(u.mon!); const sc = u.char ? 1 : sizeOfMonster(u.mon!);
      const size = T * sc; const ox = (T - size) / 2;
      if (u.dying > 0) ctx.globalAlpha = 0.5;
      drawSprite(ctx, spr, u.x * T + ox, u.y * T + (T - size), size, u.side === 'foe');
      ctx.globalAlpha = 1;
      if (cur === u && !b.over) { ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 3; ctx.strokeRect(u.x * T + 1, u.y * T + 1, T - 2, T - 2); }
      if (flash && flash.id === u.id && Date.now() - flash.t < 250) { ctx.fillStyle = 'rgba(255,60,40,.45)'; ctx.fillRect(u.x * T, u.y * T, T, T); }
      if (!u.dead) {
        ctx.fillStyle = '#000a'; ctx.fillRect(u.x * T + 4, u.y * T + T - 7, T - 8, 5); ctx.fillStyle = u.side === 'party' ? '#58b86a' : '#d4574a'; ctx.fillRect(u.x * T + 5, u.y * T + T - 6, Math.max(0, (T - 10) * (u.hp / u.hpMax)), 3);
        if (u.conds.length || u.effects.length || u.dying > 0) { ctx.font = '10px sans-serif'; ctx.fillStyle = '#fff'; const s = (u.dying > 0 ? '☠' : '') + u.conds.map((c) => ({ stunned: '✦', held: '⛓', frightened: '!', bleeding: '🩸', poisoned: '☣' } as Record<string, string>)[c.id] ?? '·').join('') + (u.effects.length ? '▲' : ''); ctx.fillText(s, u.x * T + 4, u.y * T + 12); }
      }
    }
    if (hover) { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.strokeRect(hover.x * T + .5, hover.y * T + .5, T - 1, T - 1); }
  };
  const unitCard = (u: Unit) => h('div', { class: 'card', style: { opacity: u.dead ? '.4' : '1', borderColor: b.current === u ? 'var(--gold)' : '' } },
    h('div', { class: 'row' }, h('b', null, u.name), h('span', { class: 'dim small' }, `L${u.level}`), h('span', { class: 'grow' }), h('span', { class: 'small' }, `${Math.max(0, u.hp)}/${u.hpMax}`)), bar(u.hp, u.hpMax), u.char ? bar(u.mp, derive(u.char, content).mpMax, 'mp') : null,
    h('div', { class: 'small dim' }, [...u.conds.map((c) => c.id), ...u.effects.map((e) => `${e.source} ${e.amount > 0 ? '+' : ''}${e.amount} ${e.stat}`)].join(', ')));
  const refreshSide = () => {
    clear(side); const cur = b.current;
    side.append(h('h3', null, `Round ${b.round}`), ...b.units.filter((u) => u.side === 'party').map(unitCard), h('h3', null, 'Enemies'), ...b.units.filter((u) => u.side === 'foe').map(unitCard));
    clear(bar2);
    if (cur && cur.side === 'party' && !auto && !b.over && !busy) {
      const mk = (label: string, fn: () => void, dis = false, cls = '') => bar2.append(h('button', { class: cls, disabled: dis, onclick: fn }, label));
      mk('🛡 Defend', () => { b.defend(cur); afterAct(); }, cur.acted);
      mk('✋ Concentrate', () => { b.concentrate(cur); afterAct(); }, cur.acted || !cur.spells.length);
      mk('✨ Spell', () => openSpells(cur), cur.acted || !cur.spells.length);
      mk('🗡 Weapon', () => openWeapons(cur), !b.party.inventory.some((i) => i.kind === 'weapon') || (b.isEngaged(cur) ? cur.acted : cur.moved >= MOVE_TILES));
      mk('🧪 Item', () => openItems(cur), cur.acted);
      mk('⏭ End turn', () => { endPlayerTurn(); });
      if (o.allowFlee) mk('🏃 Flee', () => { b.flee(cur); afterAct(); }, cur.acted, 'danger');
      bar2.append(h('div', { class: 'small dim', style: { width: '100%' } }, mode === 'move' ? `Click a blue tile to move (${MOVE_TILES - cur.moved} left), or a red-outlined enemy to attack with ${cur.atk.name}.` : 'spell' in mode ? `Casting ${content.spells[mode.spell].name}: click a target. (Esc to cancel)` : 'Choose target.'));
    }
    side.append(bar2, h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: auto, onchange: (e: Event) => { auto = (e.target as HTMLInputElement).checked; pump(); } }), 'Auto-battle (AI plays all units)'));
  };
  const syncLog = () => { while (logN < b.log.length) { const e = b.log[logN++]; logEl.append(h('div', { class: e.kind }, e.text)); if (e.unit && ['hit', 'crit'].includes(e.kind) && e.target) flash = { id: e.target, t: Date.now() }; } logEl.scrollTop = logEl.scrollHeight; };
  const full = () => { syncLog(); draw(); refreshSide(); if (b.over && !ended) finish(); };
  const finish = () => {
    ended = true; setTimeout(() => { draw(); }, 0);
    const win = b.over === 'party';
    const m = modal(win ? 'Victory!' : b.fled ? 'You escaped' : 'Defeat', h('div', null, win ? 'The foes are routed.' : b.fled ? 'The party slips away.' : 'The party has fallen…'), [{ label: 'Continue', cls: 'primary', onClick: () => o.onEnd(b) }], { narrow: true });
    void m;
  };
  const afterAct = () => { mode = 'move'; full(); const cur = b.current; if (cur && cur.acted && !b.over) setTimeout(endPlayerTurn, 250); };
  const endPlayerTurn = () => { if (busy || b.over) return; b.endTurn(); full(); pump(); };
  const pump = async () => {
    if (busy) return; busy = true;
    try {
      let guard = 400;
      while (!b.over && guard-- > 0) {
        const u = b.current; if (!u) break;
        if (u.side === 'foe' || auto) { b.aiTurn(u); full(); await new Promise((r) => setTimeout(r, speed())); if (b.over) break; b.endTurn(); full(); continue; }
        b.startTurn(u); full(); if (b.over) break;
        if (u.dead || u.dying > 0) { b.endTurn(); continue; }
        if (b.has(u, 'stunned')) { b.say(`${u.name} is stunned and loses the turn.`, 'info'); full(); await new Promise((r) => setTimeout(r, 400)); b.endTurn(); continue; }
        break; // player's turn
      }
    } finally { busy = false; full(); }
  };
  const openSpells = (u: Unit) => {
    const m = modal('Cast a spell', () => h('div', { class: 'col' }, u.spells.map((id) => content.spells[id]).sort((a, z) => a.weave - z.weave).map((sp) => h('div', { class: 'card row' }, h('b', null, `${sp.name}`), h('span', { class: 'dim small' }, `${content.lores[sp.lore].name} W${sp.weave} • ${sp.mp} MP • ${sp.target}`), h('span', { class: 'grow small dim' }, sp.desc), h('button', { disabled: u.mp < sp.mp, onclick: () => { m.close(); pickSpell(u, sp.id); } }, 'Cast')))), [{ label: 'Cancel' }]);
  };
  const pickSpell = (u: Unit, id: string) => {
    const sp = content.spells[id];
    if (sp.target === 'self') { b.cast(u, sp, u); afterAct(); return; }
    if (sp.target === 'allies') { b.cast(u, sp, u); afterAct(); return; }
    mode = { spell: id }; full();
  };
  const openWeapons = (u: Unit) => {
    const engaged = b.isEngaged(u); const ws = b.party.inventory.filter((i) => i.kind === 'weapon');
    const m = modal('Switch weapon', () => h('div', { class: 'col' }, h('div', { class: 'small dim' }, engaged ? 'An enemy is adjacent: drawing a weapon uses your action.' : 'No enemy adjacent: drawing a weapon costs one step of movement.'),
      ...ws.map((it) => { const w = b.content.weapons[it.baseId]; return h('div', { class: 'card row' }, h('b', null, it.name), h('span', { class: 'dim small' }, `${w.hands === 2 ? 'two-handed' : 'one-handed'}${w.range ? `, ranged ${w.range} m` : ', melee'} · ${b.content.skills[w.skill].name}`), h('span', { class: 'grow' }), h('button', { onclick: () => { m.close(); const err = b.switchWeapon(u, it); if (err) { b.say(err, 'info'); full(); } else afterAct(); } }, 'Draw')); })), [{ label: 'Cancel' }]);
  };
  const openItems = (u: Unit) => {
    const items = b.party.inventory.filter((i) => i.kind === 'consumable' && content.items.consumables.find((c) => c.id === i.baseId && (c.heal || c.cure || c.mp)));
    const m = modal('Use an item', () => h('div', { class: 'col' }, items.length ? items.map((it) => h('div', { class: 'card row' }, h('b', null, `${it.name} ×${it.qty ?? 1}`), h('span', { class: 'grow' }), b.units.filter((x) => x.side === 'party' && b.dist(u, x) <= 1 && (!x.dead || false)).map((t) => h('button', { class: 'small', onclick: () => { m.close(); b.useItem(u, it, t); afterAct(); } }, t.name)))) : h('div', { class: 'dim' }, 'No usable items. (Targets must be adjacent.)')), [{ label: 'Cancel' }]);
  };
  const cellOf = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: Math.floor(((e.clientX - r.left) / r.width) * b.w), y: Math.floor(((e.clientY - r.top) / r.height) * b.h) }; };
  canvas.addEventListener('mousemove', (e) => { hover = cellOf(e); draw(); });
  canvas.addEventListener('click', (e) => {
    const cur = b.current; if (!cur || cur.side !== 'party' || auto || busy || b.over) return; const { x, y } = cellOf(e); const t = b.at(x, y);
    if (typeof mode === 'object' && 'spell' in mode) { const sp = content.spells[mode.spell]; if (t && ((t.side !== cur.side) === sp.target.startsWith('enem') || (t.side === cur.side && !sp.target.startsWith('enem')))) { if (b.cast(cur, sp, t)) afterAct(); else { b.say('Cannot cast that there.', 'info'); full(); } } return; }
    if (t && t.side === 'foe') { if (b.attack(cur, t)) afterAct(); else if (!cur.acted) { b.say(`${t.name} is out of reach.`, 'info'); full(); } return; }
    if (!t && b.moveTo(cur, x, y)) full();
  });
  window.addEventListener('keydown', function esc(e) { if (!root.isConnected) { window.removeEventListener('keydown', esc); return; } if (e.key === 'Escape') { mode = 'move'; full(); } });
  full(); pump(); return root;
}
