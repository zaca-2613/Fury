import type { BiomeId, Content, SpellDef } from '../content/types';
import { Battle, cheb, GH, GW } from '../rules/combat';
import type { Unit } from '../rules/units';
import { h, clear, bar, modal } from './dom';
import { heroSprite, monsterSprite, sizeOfMonster, drawSprite } from '../render/sprites';
import { biomeTile } from '../render/tiles';
import { castable, layOnHandsPool, musicUses, rageUses, skillBonus, smiteUses, turnUses } from '../rules/character';
import { SPELLBOOK, effectLine } from '../rules/spellbook';
import { usableConsumable } from '../rules/items';
import { signed } from '../rules/dice';
import { aiTurn } from '../rules/ai';
import { available, eligibility, itemsOf, spellOf, usesLeft, usesOf, type Use } from '../rules/activated';
import type { Item } from '../rules/types';

const T = 52;
export interface CombatOpts { content: Content; battle: Battle; biome: BiomeId; allowFlee: boolean; onEnd: (b: Battle) => void; autoStart?: boolean }
type Mode = 'move' | 'charge' | 'intimidate' | 'feint' | 'treat' | { spell: SpellDef; use?: Use } | { item: string } | { wonder: Use };
const COND_ICON: Record<string, string> = { sleep: '💤', held: '⛓', dazed: '✦', stunned: '✦', slowed: '🐌', hasted: '⚡', frightened: '!', shaken: '~', blind: '🕶', entangled: '🕸', nauseated: '🤢', prone: '⬇', confused: '?', poisoned: '☣', charmed: '♥' };

export function combatScreen(o: CombatOpts): HTMLElement {
  const { battle: b, content } = o;
  const canvas = h('canvas', { width: GW * T, height: GH * T }); const ctx = canvas.getContext('2d')!;
  const logEl = h('div', { class: 'log', style: { height: '170px', width: '100%', borderRadius: '8px', border: '1px solid var(--line)' } });
  const listEl = h('div', { class: 'col', style: { flex: '1 1 0', minHeight: '0', overflowY: 'auto', paddingRight: '4px' } }); const footEl = h('div', { class: 'col', style: { flex: '0 0 auto', maxHeight: '48%', overflowY: 'auto', borderTop: '1px solid var(--line)', paddingTop: '6px' } });
  const side = h('div', { class: 'col', style: { width: '340px', minHeight: '0', height: '100%', flex: '0 0 340px' } }, listEl, footEl); const bar2 = h('div', { class: 'actions' });
  const root = h('div', { class: 'combat', style: { gap: '10px', padding: '10px', overflow: 'hidden' } }, h('div', { class: 'col grow', style: { alignItems: 'center', minWidth: 0, minHeight: 0, overflowY: 'auto' } }, canvas, logEl), side);
  let mode: Mode = 'move'; let meta: { rod: Item; use: Use } | null = null; let auto = !!o.autoStart; let busy = false; let ended = false; let logN = 0; let hover: { x: number; y: number } | null = null; let flash: { id: string; t: number } | null = null;
  const speed = () => (auto ? 120 : 320);
  const spriteOf = (u: Unit) => (u.char ? heroSprite(u.char) : monsterSprite(u.mon!));
  const targetKind = (sp: SpellDef) => b.spellTargetKind(sp);

  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) ctx.drawImage(biomeTile(o.biome === 'river' || o.biome === 'lake' || o.biome === 'ocean' ? 'plains' : o.biome, (x * 7 + y * 13) % 4), x * T, y * T, T, T);
    for (const k of b.blocked) { const [x, y] = k.split(',').map(Number); ctx.fillStyle = 'rgba(40,30,20,.85)'; ctx.fillRect(x * T + 6, y * T + 6, T - 12, T - 12); ctx.fillStyle = 'rgba(90,80,60,.9)'; ctx.fillRect(x * T + 10, y * T + 8, T - 22, T - 22); }
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; for (let x = 0; x <= b.w; x++) { ctx.beginPath(); ctx.moveTo(x * T, 0); ctx.lineTo(x * T, b.h * T); ctx.stroke(); } for (let y = 0; y <= b.h; y++) { ctx.beginPath(); ctx.moveTo(0, y * T); ctx.lineTo(b.w * T, y * T); ctx.stroke(); }
    const cur = b.current;
    if (cur && cur.side === 'party' && !auto && !b.over && !busy) {
      if (mode === 'move') { const left = b.moveLeft(cur); if (left > 0) for (const [k, c] of b.reachable(cur, left)) { const [x, y] = k.split(',').map(Number); ctx.fillStyle = c <= cur.speed - cur.moved + 1e-9 ? 'rgba(90,160,255,.25)' : 'rgba(255,200,90,.22)'; ctx.fillRect(x * T, y * T, T, T); } }
      for (const u of b.units) if (!u.dead && !u.down && u.side === 'foe') { let ok = false; if (mode === 'move') ok = !cur.std && !cur.full && (cur.single?.ranged ? cheb(cur, u) <= (cur.single.range || 8) : cheb(cur, u) <= cur.reach); else if (mode === 'charge') ok = cheb(cur, u) >= 2 && cheb(cur, u) <= cur.speed * 2; else if (mode === 'intimidate') ok = cheb(cur, u) <= 6; else if (mode === 'feint') ok = cheb(cur, u) <= 1; else if (typeof mode === 'object' && 'spell' in mode) ok = targetKind(mode.spell) === 'enemy' || targetKind(mode.spell) === 'point' || targetKind(mode.spell) === 'area'; else if (typeof mode === 'object' && 'wonder' in mode) ok = cheb(cur, u) <= 12; if (ok) { ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 3; ctx.strokeRect(u.x * T + 2, u.y * T + 2, T - 4, T - 4); } }
      if (typeof mode === 'object' && 'spell' in mode && targetKind(mode.spell) === 'ally') for (const u of b.units) if (u.side === 'party' && !u.dead) { ctx.strokeStyle = '#5affa0'; ctx.lineWidth = 3; ctx.strokeRect(u.x * T + 2, u.y * T + 2, T - 4, T - 4); }
    }
    for (const u of [...b.units].sort((a, z) => a.y - z.y)) {
      if (u.fled) continue; if (u.dead || u.down) ctx.globalAlpha = 0.35; else if (u.hidden) ctx.globalAlpha = 0.5; const spr = spriteOf(u); const sc = u.char ? 1 : sizeOfMonster(u.mon!); const size = T * sc; const ox = (T - size) / 2;
      drawSprite(ctx, spr, u.x * T + ox, u.y * T + (T - size), size, u.side === 'foe'); ctx.globalAlpha = 1;
      if (cur === u && !b.over) { ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 3; ctx.strokeRect(u.x * T + 1, u.y * T + 1, T - 2, T - 2); }
      if (flash && flash.id === u.id && Date.now() - flash.t < 250) { ctx.fillStyle = 'rgba(255,60,40,.45)'; ctx.fillRect(u.x * T, u.y * T, T, T); }
      if (!u.dead && !(u.down && u.side === 'foe')) {
        ctx.fillStyle = '#000a'; ctx.fillRect(u.x * T + 4, u.y * T + T - 7, T - 8, 5); ctx.fillStyle = u.side === 'party' ? '#58b86a' : '#d4574a'; ctx.fillRect(u.x * T + 5, u.y * T + T - 6, Math.max(0, (T - 10) * (Math.max(0, u.hp) / u.hpMax)), 3);
        const icons = (u.hp < 0 ? '☠' : '') + (u.hidden ? '🥷' : '') + (u.feintedBy ? '🎭' : '') + u.conds.map((c) => COND_ICON[c.id] ?? '·').join('') + (u.raging ? '🔥' : '') + (u.effects.length ? '▲' : ''); if (icons) { ctx.font = '11px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(icons, u.x * T + 3, u.y * T + 12); }
      }
    }
    if (hover) { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.strokeRect(hover.x * T + .5, hover.y * T + .5, T - 1, T - 1); }
  };
  const unitCard = (u: Unit) => b.units.length > 8 ? h('div', { class: 'row small', style: { opacity: u.dead || u.fled ? '.4' : '1', padding: '2px 6px', border: '1px solid ' + (b.current === u ? 'var(--gold)' : 'var(--line)'), borderRadius: '6px' }, title: u.mon ? `${u.mon.name}: AC ${u.ac}, touch ${u.touch}, ${u.mon.type}` : '' }, h('b', { style: { width: '84px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, u.name), h('div', { class: 'grow' }, bar(Math.max(0, u.hp), u.hpMax)), h('span', null, `${u.hp}/${u.hpMax}`), h('span', { class: 'dim' }, `AC ${b.acOf(u, { melee: true })}`), h('span', { class: 'dim' }, [...u.conds.map((c) => COND_ICON[c.id] ?? '·'), u.hidden ? '🥷' : ''].join(''))) : h('div', { class: 'card', style: { opacity: u.dead || u.fled ? '.4' : '1', borderColor: b.current === u ? 'var(--gold)' : '' }, title: u.mon ? `${u.mon.name}: AC ${u.ac}, touch ${u.touch}, ${u.mon.type}` : '' },
    h('div', { class: 'row' }, h('b', null, u.name), h('span', { class: 'dim small' }, u.char ? `L${u.level} ${content.classes[u.char.classId].name}` : `CR ${u.cr < 1 ? '1/' + Math.round(1 / u.cr) : Math.round(u.cr)}`), h('span', { class: 'grow' }), h('span', { class: 'small' }, `${u.hp}/${u.hpMax}${u.temp ? ' +' + u.temp : ''} · AC ${b.acOf(u, { melee: true })}`)), bar(Math.max(0, u.hp), u.hpMax),
    h('div', { class: 'small dim' }, [...u.conds.map((c) => c.id), ...u.effects.map((e) => `${e.source} ${e.amount > 0 ? '+' : ''}${e.amount} ${e.stat}`)].join(', ')));
  const refreshSide = () => {
    clear(listEl); const cur = b.current;
    listEl.append(h('h3', null, `Round ${b.round}`), ...b.units.filter((u) => u.side === 'party').map(unitCard), h('h3', null, 'Enemies'), ...b.units.filter((u) => u.side === 'foe').map(unitCard));
    clear(bar2);
    if (cur && cur.side === 'party' && !auto && !b.over && !busy && !cur.down) {
      const mk = (label: string, fn: () => void, dis = false, cls = '', title = '') => bar2.append(h('button', { class: cls, disabled: dis, title, onclick: fn }, label));
      const c = cur.char!; const engaged = b.isEngaged(cur); const canStd = !cur.std && !cur.full && !b.incapacitated(cur);
      mk('🛡 Defend', () => { b.defend(cur); afterAct(); }, !canStd, '', 'Total defense: +4 AC until your next turn');
      mk('⚔ Charge', () => { mode = mode === 'charge' ? 'move' : 'charge'; full(); }, !canStd || cur.moved > 0, mode === 'charge' ? 'primary' : '', 'Move up to double speed and attack at +2 (AC -2)');
      mk('✨ Spell', () => openSpells(cur), !canStd || !castable(c, content).length);
      mk('🗡 Weapon', () => openWeapons(cur), !b.party.inventory.some((i) => i.kind === 'weapon'));
      mk('🧪 Item', () => openItems(cur), !canStd);
      const acts = itemsOf(b.party, c).flatMap((it) => usesOf(content, c, it).map((use) => ({ it, use }))).filter((x) => available(x.it, x.use)); const freeAct = acts.some((x) => x.use.free || x.use.kind === 'meta');
      if (acts.length) mk(`🪄 Activate${meta ? ' (' + meta.use.meta + ')' : ''}`, () => openActivate(cur), !canStd && !freeAct, meta ? 'primary' : '', 'Scrolls, wands, staffs and rods');
      if (rageUses(c)) mk(cur.raging ? '🔥 Raging' : '🔥 Rage', () => { b.rage(cur); full(); }, !!cur.raging || rageUses(c) - (c.res.rage ?? 0) <= 0, '', '+4 Str and Con (+2 attack and damage, temporary hit points), -2 AC');
      if (smiteUses(c)) mk('☀ Smite evil', () => { b.smite(cur); full(); }, cur.smiting || smiteUses(c) - (c.res.smite ?? 0) <= 0);
      if (layOnHandsPool(c)) mk(`🙌 Lay on hands (${layOnHandsPool(c) - (c.res.loh ?? 0)})`, () => { mode = { item: 'loh' }; full(); }, !canStd || layOnHandsPool(c) - (c.res.loh ?? 0) <= 0);
      if (musicUses(c)) mk('🎵 Inspire courage', () => { b.inspireCourage(cur); afterAct(); }, !canStd || musicUses(c) - (c.res.music ?? 0) <= 0);
      if (turnUses(c)) mk('✝ Turn undead', () => { if (!b.turnUndead(cur)) b.say('No undead in range.', 'info'); afterAct(); }, !canStd || turnUses(c) - (c.res.turn ?? 0) <= 0);
      mk('😠 Intimidate', () => { mode = mode === 'intimidate' ? 'move' : 'intimidate'; full(); }, !canStd, mode === 'intimidate' ? 'primary' : '', 'Demoralize a foe within 30 ft: shaken, or frightened if you beat the DC by 10');
      if ((c.skills.bluff ?? 0) >= 1 || c.classId === 'rogue') mk('🎭 Feint', () => { mode = mode === 'feint' ? 'move' : 'feint'; full(); }, !canStd, mode === 'feint' ? 'primary' : '', 'Bluff an adjacent foe: your next attack ignores its Dex bonus (sneak attack applies)');
      if (b.alliesOf(cur).some((a) => a.hp < 0 && !a.stable && cheb(a, cur) <= 1)) mk('🩹 Treat', () => { const t = b.alliesOf(cur).find((a) => a.hp < 0 && !a.stable && cheb(a, cur) <= 1)!; b.treat(cur, t); afterAct(); }, !canStd, '', 'Heal check DC 15 stabilizes a dying ally');
      mk('⏭ End turn', () => endPlayerTurn());
      if (o.allowFlee) mk('🏃 Flee', () => { b.flee(cur); afterAct(); }, !canStd, 'danger');
      const left = b.moveLeft(cur);
      bar2.append(h('div', { class: 'small dim', style: { width: '100%' } }, mode === 'move' ? `${cur.name}: ${cur.std || cur.full ? 'no standard action' : engaged || cur.moved ? 'attack = one strike (you have moved)' : 'click an enemy to full-attack'}; move ${Math.max(0, Math.round(left * 5))} ft left. Blue = move, amber = double move (uses your attack). Shift-click an adjacent square for a 5-ft step (no attacks of opportunity).` : mode === 'charge' ? 'Charge: click an enemy at least 2 squares away (Esc to cancel).' : mode === 'intimidate' ? 'Intimidate: click a foe within 30 ft (Esc to cancel).' : mode === 'feint' ? 'Feint: click an adjacent foe (Esc to cancel).' : typeof mode === 'object' && 'wonder' in mode ? 'Rod of wonder: click a foe within 60 ft. (Esc to cancel)' : typeof mode === 'object' && 'spell' in mode ? `${mode.use ? 'Using ' + mode.use.item.name + ': ' : ''}Casting ${mode.spell.name}: click ${targetKind(mode.spell) === 'ally' ? 'an ally' : targetKind(mode.spell) === 'point' || targetKind(mode.spell) === 'area' ? 'the target square' : 'an enemy'}. (Esc to cancel)` : 'Choose a target (Esc to cancel).'));
    }
    clear(footEl); footEl.append(bar2, h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: auto, onchange: (e: Event) => { auto = (e.target as HTMLInputElement).checked; pump(); } }), 'Auto-battle (AI plays all units)'));
  };
  const syncLog = () => { while (logN < b.log.length) { const e = b.log[logN++]; logEl.append(h('div', { class: e.kind }, e.text)); if (['hit', 'crit'].includes(e.kind) && e.target) flash = { id: e.target, t: Date.now() }; } logEl.scrollTop = logEl.scrollHeight; };
  const full = () => { syncLog(); draw(); refreshSide(); if (b.over && !ended) finish(); };
  const finish = () => {
    ended = true; setTimeout(() => { draw(); }, 0); const win = b.over === 'party';
    modal(win ? 'Victory!' : b.fled ? 'You escaped' : 'Defeat', h('div', null, win ? 'The foes are routed.' : b.fled ? 'The party slips away.' : 'The party has fallen…'), [{ label: 'Continue', cls: 'primary', onClick: () => o.onEnd(b) }], { narrow: true });
  };
  const afterAct = () => { mode = 'move'; full(); const cur = b.current; if (cur && cur.std && cur.full && !b.over) setTimeout(endPlayerTurn, 250); };
  const endPlayerTurn = () => { if (busy || b.over) return; mode = 'move'; b.endTurn(); full(); pump(); };
  const pump = async () => {
    if (busy) return; busy = true;
    try {
      let guard = 600;
      while (!b.over && guard-- > 0) {
        const u = b.current; if (!u) break; b.startTurn(u); full(); if (b.over) break;
        if (u.dead || u.down || u.fled) { b.endTurn(); continue; }
        if (u.side === 'foe' || auto) { aiTurn(b, u); full(); await new Promise((r) => setTimeout(r, speed())); if (b.over) break; b.endTurn(); full(); continue; }
        if (b.incapacitated(u)) { b.say(`${u.name} cannot act.`, 'info'); full(); await new Promise((r) => setTimeout(r, 400)); b.endTurn(); continue; }
        break; // player's turn
      }
    } finally { busy = false; full(); }
  };
  const openSpells = (u: Unit) => {
    const list = castable(u.char!, content).filter((x) => SPELLBOOK[x.sp.id]);
    const m = modal('Cast a spell', () => h('div', { class: 'col' }, list.map(({ sp, level, left }) => h('div', { class: 'card row' }, h('b', null, sp.name), h('span', { class: 'dim small' }, `L${level} • ${left} left • ${effectLine(SPELLBOOK[sp.id])}`), h('span', { class: 'grow small dim' }, `${sp.range}${sp.save && sp.save !== 'None' ? ' • save: ' + sp.save : ''}`), h('button', { disabled: left <= 0, onclick: () => { m.close(); pickSpell(u, sp); } }, 'Cast')))), [{ label: 'Cancel' }]);
  };
  const pickSpell = (u: Unit, sp: SpellDef) => { const k = targetKind(sp); if (k === 'self' || k === 'allies') { b.cast(u, sp, undefined, meta ? { meta } : {}); meta = null; afterAct(); return; } mode = { spell: sp }; full(); };
  const itemTargets = (u: Unit, use: Use) => { const sp = spellOf(content, use.spell!); return sp ? targetKind(sp) : 'enemy'; };
  const runUse = (u: Unit, use: Use) => {
    const it = use.item;
    if (use.kind === 'meta') { meta = meta && meta.rod === it ? null : { rod: it, use }; b.say(meta ? `${u.name} readies ${it.name}: ${use.meta} metamagic on the next spell.` : 'Metamagic cancelled.', 'info'); full(); return; }
    if (use.kind === 'wonder') { mode = { wonder: use }; full(); return; }
    if (use.kind === 'spell') { const k = itemTargets(u, use); if (k === 'self' || k === 'allies') { if (b.activate(u, it, use)) afterAct(); else full(); return; } mode = { spell: spellOf(content, use.spell!)!, use }; full(); return; }
    if (b.activate(u, it, use)) { full(); if (!use.free) afterAct(); }
  };
  const openActivate = (u: Unit) => {
    const c = u.char!; const rows = itemsOf(b.party, c).flatMap((it) => usesOf(content, c, it).map((use) => ({ it, use })));
    const m = modal('Scrolls, wands, staffs and rods', () => h('div', { class: 'col' }, h('div', { class: 'small dim' }, `Casters can use items whose spell is on their class list; anyone with Use Magic Device can try the rest. Spells use the item's caster level and save DC. ${meta ? `Metamagic ready: ${meta.use.meta} (${meta.rod.name}). It applies to your next prepared spell.` : ''}`),
      rows.length ? rows.map(({ it, use }) => { const el = eligibility(content, c, it, use); const left = available(it, use); const canNow = (use.free || use.kind === 'meta' || !u.std) && left && el.ok; const day = use.perDay !== undefined ? ` · ${usesLeft(it, use)}/${use.perDay} left today` : '';
        return h('div', { class: 'card row', style: { opacity: left ? '1' : '.5' } }, h('b', null, `${it.name} · ${use.label}`), h('span', { class: 'small dim' }, `${use.text}${day}${it.kind === 'scroll' && (it.qty ?? 1) > 1 ? ` ×${it.qty}` : ''}`), h('span', { class: 'grow' }), el.ok ? (el.via === 'umd' ? h('span', { class: 'small gold' }, `Use Magic Device DC ${el.dc} (${skillBonus(c, 'use_magic_device', content, b.day) >= 0 ? '+' : ''}${skillBonus(c, 'use_magic_device', content, b.day)})`) : null) : h('span', { class: 'small red' }, el.why ?? 'cannot'),
          h('button', { class: 'small', disabled: !canNow, onclick: () => { m.close(); runUse(u, use); } }, use.kind === 'meta' ? (meta?.rod === it ? 'Cancel' : 'Ready') : 'Use')); }) : h('div', { class: 'dim' }, 'Nothing to activate.')), [{ label: 'Close' }]);
  };
  const openWeapons = (u: Unit) => {
    const ws = b.party.inventory.filter((i) => i.kind === 'weapon');
    const m = modal('Switch weapon', () => h('div', { class: 'col' }, h('div', { class: 'small dim' }, 'Drawing a weapon is a move action (a standard action if you have already moved). Quick Draw makes it free.'),
      ...ws.map((it) => { const w = b.content.weapons[it.baseId]; return h('div', { class: 'card row' }, h('b', null, it.name), h('span', { class: 'dim small' }, `${w.dmgM} ${w.critRange < 20 ? w.critRange + '-20/' : ''}x${w.critMult}${w.range ? `, ranged ${w.range} ft` : ', melee'}`), h('span', { class: 'grow' }), h('button', { onclick: () => { m.close(); const err = b.switchWeapon(u, it); if (err) { b.say(err, 'info'); full(); } else afterAct(); } }, 'Draw')); })), [{ label: 'Cancel' }]);
  };
  const openItems = (u: Unit) => {
    const items = b.party.inventory.filter((i) => usableConsumable(i) === 'heal' || usableConsumable(i) === 'thrown' || usableConsumable(i) === 'antitoxin');
    const m = modal('Use an item', () => h('div', { class: 'col' }, items.length ? items.map((it) => { const k = usableConsumable(it); const tg = k === 'thrown' ? b.units.filter((x) => x.side === 'foe' && !x.dead && !x.down && cheb(u, x) <= 6) : b.units.filter((x) => x.side === 'party' && cheb(u, x) <= 1 && !x.dead);
      return h('div', { class: 'card row' }, h('b', null, `${it.name} ×${it.qty ?? 1}`), h('span', { class: 'small dim' }, k === 'thrown' ? 'thrown at an enemy within 30 ft' : 'on an adjacent ally'), h('span', { class: 'grow' }), tg.map((t) => h('button', { class: 'small', onclick: () => { m.close(); b.useItem(u, it, t); afterAct(); } }, t.name))); }) : h('div', { class: 'dim' }, 'No usable items.')), [{ label: 'Cancel' }]);
  };
  const cellOf = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: Math.floor(((e.clientX - r.left) / r.width) * b.w), y: Math.floor(((e.clientY - r.top) / r.height) * b.h) }; };
  canvas.addEventListener('mousemove', (e) => { hover = cellOf(e); draw(); });
  canvas.addEventListener('click', (e) => {
    const cur = b.current; if (!cur || cur.side !== 'party' || auto || busy || b.over) return; const { x, y } = cellOf(e); const t = b.unitAt({ x, y });
    if (typeof mode === 'object' && 'wonder' in mode) { const use = mode.wonder; if (t && t.side === 'foe' && b.activate(cur, use.item, use, t)) afterAct(); else { b.say('Pick a foe within 60 ft.', 'info'); full(); } return; }
    if (typeof mode === 'object' && 'spell' in mode) { const sp = mode.spell; const k = targetKind(sp); const ok = k === 'ally' ? t && t.side === 'party' : k === 'enemy' ? t && t.side === 'foe' : true; if (!ok) { b.say('Pick a valid target.', 'info'); full(); return; } const tg = k === 'point' || k === 'area' ? { x, y } : t; const use = mode.use; const done = use ? b.activate(cur, use.item, use, tg) : b.cast(cur, sp, tg, meta ? { meta } : {}); if (done) { if (!use) meta = null; afterAct(); } else { b.say('Cannot cast that there (out of range?).', 'info'); full(); } return; }
    if (typeof mode === 'object' && 'item' in mode) { if (t && t.side === 'party' && b.layOnHands(cur, t)) afterAct(); else { b.say('Pick an adjacent ally.', 'info'); mode = 'move'; full(); } return; }
    if (mode === 'intimidate' || mode === 'feint') { if (t && t.side === 'foe') { const ok = mode === 'intimidate' ? b.intimidate(cur, t) : b.feint(cur, t); if (ok) afterAct(); else { b.say('Out of range.', 'info'); full(); } } return; }
    if (mode === 'charge') { if (t && t.side === 'foe') { if (b.charge(cur, t)) afterAct(); else { b.say('Cannot charge there (needs a clear path of at least 2 squares).', 'info'); full(); } } return; }
    if (t && t.side === 'foe') { if (b.attack(cur, t)) afterAct(); else if (!cur.std) { b.say(`${t.name} is out of reach: move closer first.`, 'info'); full(); } return; }
    if (!t) { if (e.shiftKey) { if (b.fiveStep(cur, x, y)) full(); return; } if (b.moveTo(cur, x, y)) full(); }
  });
  window.addEventListener('keydown', function esc(e) { if (!root.isConnected) { window.removeEventListener('keydown', esc); return; } if (e.key === 'Escape') { mode = 'move'; full(); } });
  full(); pump(); void signed; return root;
}
