import type { Game, Encounter } from '../game/game';
import type { BiomeId } from '../content/types';
import { hash3 } from '../core/rng';
import { BIOME_COLOR, BIOME_LABEL, TS, biomeTile, structureTile } from '../render/tiles';
import { heroSprite } from '../render/sprites';
import { derive } from '../rules/character';
import { addToInventory } from '../rules/items';
import { h, clear, bar, modal, rerender, toast } from './dom';
import { enterStructure, type Host } from './settlement';
import { journal, packSheet, partySheet, spriteEl } from './sheets';
import { currentStage } from '../quests/quests';
import { WATER } from '../world/world';
import { itemLine, itemSummary } from '../rules/describe';
import { partyPerception, partyStealth } from '../game/detect';

export interface WorldCallbacks { host: Host; openDev?: () => void; save: () => void; menu: () => void }

export class WorldView {
  el: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; mini: HTMLCanvasElement; side: HTMLElement; logEl: HTMLElement; hudTop: HTMLElement; hudHover: HTMLElement;
  zoom = 40; hover: { x: number; y: number } | null = null; busy = false; path: { x: number; y: number }[] = []; raf = 0; modalOpen = 0; t0 = performance.now();
  private keyFn = (e: KeyboardEvent) => this.onKey(e);
  constructor(public game: Game, public cb: WorldCallbacks, public dev: boolean) {
    this.canvas = h('canvas'); this.ctx = this.canvas.getContext('2d')!; this.mini = h('canvas', { width: 160, height: 160, style: { width: '160px', height: '160px', border: '1px solid var(--line)', borderRadius: '6px', imageRendering: 'pixelated' } });
    this.hudTop = h('div', { class: 'hud-top' }); this.hudHover = h('div', { class: 'hud-hover' }); this.logEl = h('div', { class: 'log' }); this.side = h('div', { class: 'side' });
    const wrap = h('div', { class: 'map-wrap' }, this.canvas, this.hudTop, this.hudHover);
    this.el = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: 0 } }, h('div', { class: 'world' }, wrap, this.side), this.logEl);
    this.canvas.addEventListener('mousemove', (e) => { this.hover = this.tileAt(e); this.updateHover(); });
    this.canvas.addEventListener('click', (e) => this.onClick(e));
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(16, Math.min(64, this.zoom + (e.deltaY < 0 ? 4 : -4))); }, { passive: false });
    window.addEventListener('keydown', this.keyFn); this.renderSide(); this.renderLog(); const loop = () => { if (!this.el.isConnected && this.raf) { cancelAnimationFrame(this.raf); window.removeEventListener('keydown', this.keyFn); return; } this.draw(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop);
  }
  destroy() { cancelAnimationFrame(this.raf); window.removeEventListener('keydown', this.keyFn); }
  // ---------- input ----------
  private tileAt(e: MouseEvent) { const r = this.canvas.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top; const { x, y } = this.game.pos; return { x: x + Math.floor((px - this.canvas.width / 2) / this.zoom + 0.5), y: y + Math.floor((py - this.canvas.height / 2) / this.zoom + 0.5) }; }
  private onKey(e: KeyboardEvent) {
    if (document.querySelector('.overlay') || this.busy || !this.el.isConnected) return;
    const k = e.key.toLowerCase(); const map: Record<string, [number, number]> = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], q: [-1, -1], e: [1, -1], z: [-1, 1], c: [1, 1], home: [-1, -1], pageup: [1, -1], end: [-1, 1], pagedown: [1, 1] };
    if (map[k]) { e.preventDefault(); this.path = []; this.autoDest = null; this.go(map[k][0], map[k][1]); return; }
    if (k === 'i') this.openPack(); else if (k === 'p') this.openParty(); else if (k === 'j') this.openJournal(); else if (k === 'r') this.camp(); else if (k === 'f') this.forage(); else if (k === ' ' || k === 'enter') { const s = this.game.world.structureAt(this.game.pos.x, this.game.pos.y); if (s) { e.preventDefault(); this.enter(s); } }
    else if (k === '`' && this.dev) this.cb.openDev?.(); else if (k === '=' || k === '+') this.zoom = Math.min(64, this.zoom + 4); else if (k === '-') this.zoom = Math.max(16, this.zoom - 4);
  }
  private onClick(e: MouseEvent) {
    if (this.busy) return; const t = this.tileAt(e); const g = this.game; const s = g.world.structureAt(t.x, t.y);
    if (t.x === g.pos.x && t.y === g.pos.y) { const here = g.world.structureAt(t.x, t.y); if (here) this.enter(here); return; }
    if (!g.world.isExplored(t.x, t.y)) { toast('Unexplored: you cannot plot a path through the fog.'); return; }
    if (!g.world.passable(t.x, t.y)) { toast('Impassable water.'); return; }
    const p = this.findPath(t.x, t.y); if (!p) { toast('No known path there.'); return; } this.path = p; void s; this.followPath();
  }
  private findPath(tx: number, ty: number, range = 60, cap = 9000) {
    const g = this.game; const start = g.pos; const key = (x: number, y: number) => `${x},${y}`; const prev = new Map<string, string>(); const q = [[start.x, start.y]]; prev.set(key(start.x, start.y), '');
    let n = 0; while (q.length && n++ < cap) {
      const [x, y] = q.shift()!; if (x === tx && y === ty) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const nx = x + dx, ny = y + dy; const k = key(nx, ny); if (prev.has(k) || !g.world.isExplored(nx, ny) || !g.world.passable(nx, ny) || Math.abs(nx - start.x) > range || Math.abs(ny - start.y) > range) continue; prev.set(k, key(x, y)); q.push([nx, ny]); }
    }
    if (!prev.has(key(tx, ty))) return null; const out: { x: number; y: number }[] = []; let c = key(tx, ty); while (c && c !== key(start.x, start.y)) { const [x, y] = c.split(',').map(Number); out.push({ x, y }); c = prev.get(c)!; } return out.reverse();
  }
  /** Destination of an automatic route: structures on the way are passed through, not entered. */
  autoDest: { x: number; y: number } | null = null;
  /** Walk to a known place over explored ground, one step at a time. Random encounters still happen and stop the walk. */
  routeTo(x: number, y: number, name: string) {
    const g = this.game; if (g.pos.x === x && g.pos.y === y) { const s = g.world.structureAt(x, y); if (s) this.enter(s); return; }
    const p = this.findPath(x, y, 400, 120000); if (!p) { toast(`No explored overland route to ${name}. Water in the way? Try a ferry or port, or explore around it first.`, 5000); return; }
    toast(`Travelling to ${name}: ${p.length} steps. Encounters can interrupt; open the journal again to resume.`, 4000); this.autoDest = { x, y }; this.path = p; this.followPath();
  }
  private async followPath() {
    while (this.path.length && !this.busy && !document.querySelector('.overlay')) { const n = this.path.shift()!; const ok = this.go(n.x - this.game.pos.x, n.y - this.game.pos.y, true); if (!ok) { this.path = []; break; } await new Promise((r) => setTimeout(r, 55)); }
  }
  // ---------- actions ----------
  go(dx: number, dy: number, quiet = false): boolean {
    const g = this.game; const r = g.step(dx, dy);
    if (!r.moved) { if (!quiet && r.blocked) toast(r.blocked); this.path = []; this.autoDest = null; return false; }
    if (r.hazard) toast(r.hazard, 3500);
    if (r.starving) toast('The party is hungry! Press F to forage or buy rations.');
    this.afterMove();
    const dest = this.autoDest; const stop = r.structure && (!dest || (r.structure.x === dest.x && r.structure.y === dest.y));
    if (stop) { this.path = []; this.autoDest = null; this.enter(r.structure!); } else if (r.structure) { /* passing through on an automatic route */ } else if (r.encounter && !g.flags.noEncounters && r.encounter.kind) { this.path = []; this.encounter(r.encounter); }
    return true;
  }
  afterMove() { this.refresh(); if (this.game.steps % 15 === 0) this.cb.save(); }
  enter(s: any) { this.cb.host.game.say(`Arrived at ${s.name}.`); this.cb.save(); enterStructure(this.cb.host, s); this.refresh(); }
  forage() {
    const g = this.game; const st = g.forageStats(); const { who } = g.forageScore();
    const r = g.forage(); toast(`${r.text}  (${Math.round(st.any * 100)}% to find food, avg ${st.avg.toFixed(1)}; ${who} leads)`, 3600); this.refresh(); if (r.encounter) this.encounter(r.encounter);
  }
  camp() {
    const g = this.game; const here = g.world.structureAt(g.pos.x, g.pos.y); if (here && here.def.kind === 'settlement') { toast('Use the tavern to rest in town.'); return; }
    if (g.party.rations < 1 && !confirm('No rations: resting will cost hunger. Camp anyway?')) return;
    g.say(g.rest(false)); this.refresh(); const enc = g.campEncounter(); if (enc) { toast('Something stirs in the night…'); this.encounter(enc); }
  }
  encounter(enc: Encounter) {
    const g = this.game; const host = this.cb.host;
    if (enc.kind === 'monster') {
      if (!enc.foes.length) return;
      const t = enc.threat; const pct = Math.round(enc.evade * 100);
      modal('Encounter', h('div', { class: 'col' }, h('div', null, enc.text), h('div', { class: 'card col' },
        h('b', { class: t.challenge.label === 'Trivial' || t.challenge.label === 'Easy' ? 'green' : t.challenge.label === 'Even' ? 'blue' : 'red' }, t.headline), ...t.lines.map((l) => h('div', { class: 'small' }, l)), t.hint ? h('div', { class: 'small dim' }, t.hint) : null),
        h('div', { class: 'small dim' }, `Distance ${enc.dist} ft · your best Spot/Listen +${enc.perception} (detail level ${t.tier}/4) · party Hide/Move Silently +${enc.stealth}. The farther away and the stealthier you are, the likelier you slip past.`)), [
        { label: '⚔ Fight (you spotted them first)', cls: 'primary', onClick: () => host.fight(enc.foes, { flee: true, spotted: true }) },
        { label: `🤫 Slip away (${pct}%)`, onClick: () => { if (g.tryEvade(enc)) toast('You slip away unnoticed.'); else { toast('They notice you!'); setTimeout(() => host.fight(enc.foes, { flee: true }), 300); } } }], { narrow: true });
    } else if (enc.kind === 'npc') {
      const q = enc.quest; const m = modal('A traveler', h('div', { class: 'col' }, h('div', null, enc.text), h('div', { class: 'card col' }, h('b', null, q.title), h('div', { class: 'small' }, q.summary), h('div', { class: 'small' }, `Reward: ${q.rewards.gold}g · ${q.rewards.xp} XP`), (() => { const d = g.questDistance(q); return h('div', { class: 'small ' + (d.byWater ? 'red' : 'blue') }, `📍 First objective, ${d.text}.`); })(), q.tier === 'stretch' ? h('div', { class: 'small purple' }, 'Stretch: dangerous for your party.') : null)), [{ label: 'Accept', cls: 'primary', onClick: () => { const d = g.questDistance(q); g.accept(q); this.refresh(); toast(`Accepted: ${q.title}. First objective, ${d.text}.`, 5000); } }, { label: 'Decline' }], { narrow: true }); void m;
    } else if (enc.kind === 'merchant') {
      const m = modal('Peddler', () => h('div', { class: 'col' }, h('div', { class: 'gold' }, `${g.party.gold} gold`), h('table', null, enc.stock.slice(0, 8).map((it) => h('tr', null, h('td', null, it.name), h('td', { class: 'small dim' }, itemSummary(g.content, it)), h('td', null, `${g.price(it, true)}g`), h('td', null, h('button', { class: 'small', disabled: g.party.gold < g.price(it, true), onclick: () => { g.buy(it); this.refresh(); rerender(m); } }, 'Buy')))))), [{ label: 'Leave' }]);
    } else { g.party.gold += enc.gold; enc.items.forEach((i) => addToInventory(g.party, i)); modal('Cache', h('div', null, `${enc.text} You find ${enc.gold} gold${enc.items.length ? ' and ' + enc.items.map((i) => itemLine(g.content, i)).join('; ') : ''}.`), [{ label: 'Take it', cls: 'primary' }], { narrow: true }); this.refresh(); }
  }
  openParty(id?: string) { partySheet(this.game, () => this.refresh(), id); }
  openPack() { packSheet(this.game, () => this.refresh()); }
  openJournal() { journal(this.game, () => this.refresh(), (x, y, name) => this.routeTo(x, y, name)); }
  refresh() { this.renderSide(); this.renderLog(); this.updateHover(); }
  // ---------- panels ----------
  renderSide() {
    const g = this.game; clear(this.side);
    const cards = g.party.members.map((m) => { const dv = derive(m, g.content); return h('div', { class: 'pcard' + (m.alive ? '' : ' dead'), onclick: () => this.openParty(m.id) }, spriteEl(g, m.id), h('div', { class: 'grow' }, h('div', { class: 'row' }, h('b', null, m.name), h('span', { class: 'dim small' }, `L${m.level} ${g.content.classes[m.classId].name}`)), bar(Math.max(0, m.hp), dv.hpMax), h('div', { class: 'small dim' }, `${m.hp}/${dv.hpMax} HP · AC ${dv.ac}${dv.maxSpellLevel >= 0 ? ` · ${Object.entries(m.used).length ? 'spells used' : 'spells ready'}` : ''}`))); });
    const act = g.questsByDistance().slice(0, 5).map((q) => { const st = currentStage(q); const d = g.questDistance(q); return h('div', { class: 'small' }, h('b', { class: q.tier === 'stretch' ? 'purple' : 'gold' }, q.title), q.state === 'ready' ? h('div', { class: 'green' }, `Turn in: ${d.text}`) : h('div', { class: 'dim' }, st?.discovered ? st.text : 'Find the next clue'), q.state === 'active' && st?.discovered ? h('div', { class: d.byWater ? 'red' : 'dim' }, `${this.dirText(st.x, st.y)}${d.byWater ? ' (across water)' : ''}`) : null); });
    this.side.append(h('div', { class: 'scroll' }, h('div', { class: 'row' }, h('b', { class: 'gold' }, `${g.party.gold}g`), h('span', { class: g.party.rations < g.party.members.filter((m) => m.alive).length ? 'red' : '', title: 'Each living member eats one ration per day' }, `🍖 ${g.party.rations} (${Math.floor(g.party.rations / Math.max(1, g.party.members.filter((m) => m.alive).length))} days)`), h('span', { class: 'dim small' }, `Day ${Math.floor(g.day) + 1} • Wk ${g.week + 1}`)), h('div', { style: { height: '8px' } }), ...cards,
      h('div', { class: 'row wrap' }, h('button', { onclick: () => this.openParty() }, '👥 Party (P)'), h('button', { onclick: () => this.openPack() }, '🎒 Pack (I)'), h('button', { onclick: () => this.openJournal() }, '📜 Journal (J)'), h('button', { onclick: () => this.camp() }, '⛺ Camp (R)'), h('button', { title: `Forage (quarter day): ${Math.round(g.forageStats().any * 100)}% to find food, avg ${g.forageStats().avg.toFixed(1)} rations. Survival adds more.`, onclick: () => this.forage() }, '🌿 Forage (F)'), h('button', { onclick: () => this.cb.save() }, '💾 Save'), h('button', { onclick: () => this.cb.menu() }, '☰ Menu'), this.dev ? h('button', { class: 'primary', onclick: () => this.cb.openDev?.() }, '🛠 Dev (`)') : null),
      h('h3', { style: { marginTop: '10px' } }, 'Active quests'), act.length ? h('div', { class: 'col' }, act) : h('div', { class: 'small dim' }, 'None. Find a board, guild or tavern.'), h('h3', { style: { marginTop: '10px' } }, 'Map'), this.mini,
      h('div', { class: 'legend small dim' }, (['plains', 'forest', 'swamp', 'mountain', 'desert', 'tundra', 'river', 'lake', 'ocean'] as BiomeId[]).map((b) => h('span', { style: { marginRight: '8px' } }, h('span', { style: { background: BIOME_COLOR[b] } }), BIOME_LABEL[b]))),
      h('div', { class: 'small dim', style: { marginTop: '6px' } }, 'Move: WASD/arrows (QEZC diagonals) or click an explored tile. Enter: open structure. F: forage. R: camp. Scroll: zoom.')));
  }
  dirText(x: number, y: number) { const dx = x - this.game.pos.x, dy = y - this.game.pos.y; const d = Math.round(Math.hypot(dx, dy)); const ang = Math.atan2(dy, dx) * 180 / Math.PI; const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']; return `${d} tiles ${dirs[Math.round(((ang + 360) % 360) / 45) % 8]}`; }
  renderLog() { clear(this.logEl); for (const l of this.game.log.slice(-30)) this.logEl.append(h('div', null, l)); this.logEl.scrollTop = this.logEl.scrollHeight; }
  updateHover() {
    const g = this.game; const t = this.hover ?? g.pos; const ex = g.world.isExplored(t.x, t.y); const b = ex ? g.world.biomeAt(t.x, t.y) : null; const s = ex ? g.world.structureAt(t.x, t.y) : null;
    clear(this.hudHover); this.hudHover.append(ex ? `${t.x},${t.y} · ${BIOME_LABEL[b!]}${s ? ' · ' + s.name + ' (' + s.def.name + ')' : ''}${WATER.includes(b!) ? ' (impassable)' : ''}` : `${t.x},${t.y} · unexplored`);
    clear(this.hudTop); const here = g.world.biomeAt(g.pos.x, g.pos.y); this.hudTop.append(`${BIOME_LABEL[here]} · region level ${g.world.regionLevel(g.pos.x, g.pos.y)} · party L${g.partyLevel} · Perception +${partyPerception(g.party, g.content)} · Stealth +${partyStealth(g.party, g.content)}`);
  }
  // ---------- drawing ----------
  draw() {
    const wrap = this.canvas.parentElement!; const w = wrap.clientWidth, hgt = wrap.clientHeight; if (this.canvas.width !== w || this.canvas.height !== hgt) { this.canvas.width = w; this.canvas.height = hgt; }
    const c = this.ctx, g = this.game, z = this.zoom; c.imageSmoothingEnabled = false; c.fillStyle = '#000'; c.fillRect(0, 0, w, hgt);
    const cx = Math.ceil(w / z / 2) + 1, cy = Math.ceil(hgt / z / 2) + 1; const pos = g.pos; const t = (performance.now() - this.t0) / 1000;
    const marks = new Map<string, number>(); for (const q of g.quests) if (q.state === 'active') { const s = currentStage(q); if (s && s.discovered && !s.done) marks.set(`${s.x},${s.y}`, q.tier === 'stretch' ? 2 : 1); else if (q.state === 'active' && !s) continue; }
    for (const q of g.quests) if (q.state === 'ready') marks.set(`${q.originX},${q.originY}`, 3);
    for (let j = -cy; j <= cy; j++) for (let i = -cx; i <= cx; i++) {
      const x = pos.x + i, y = pos.y + j; const px = Math.round(w / 2 + (i - 0.5) * z), py = Math.round(hgt / 2 + (j - 0.5) * z);
      if (!g.world.isExplored(x, y)) continue;
      const b = g.world.biomeAt(x, y); c.drawImage(biomeTile(b, hash3(g.world.seed, x, y) & 3), px, py, z, z);
      const s = g.world.structureAt(x, y); if (s) { c.drawImage(structureTile(s.type, s.def.color), px, py, z, z); if (z >= 28 && s.def.kind !== 'site') { c.font = `bold ${Math.max(10, z / 3.4)}px sans-serif`; c.textAlign = 'center'; c.fillStyle = '#000'; c.fillText(s.name, px + z / 2 + 1, py - 1); c.fillStyle = '#fff'; c.fillText(s.name, px + z / 2, py - 2); } if (g.world.state(s).cleared) { c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(px, py, z, z); } }
      if (Math.hypot(i, j) > g.vision + 2.5) { c.fillStyle = 'rgba(8,8,20,.5)'; c.fillRect(px, py, z, z); }
      const m = marks.get(`${x},${y}`); if (m) { const pulse = 0.5 + 0.5 * Math.sin(t * 4); c.strokeStyle = m === 2 ? '#c080ff' : m === 3 ? '#60ff90' : '#ffd24a'; c.lineWidth = 2 + pulse * 2; c.strokeRect(px + 1, py + 1, z - 2, z - 2); c.fillStyle = c.strokeStyle; c.font = `bold ${z * 0.5}px sans-serif`; c.textAlign = 'center'; c.fillText('!', px + z / 2, py + z * 0.3); }
    }
    // edge indicators for off-screen quest targets
    for (const k of marks.keys()) { const [qx, qy] = k.split(',').map(Number); const dx = qx - pos.x, dy = qy - pos.y; if (Math.abs(dx) <= cx - 1 && Math.abs(dy) <= cy - 1) continue; const ang = Math.atan2(dy, dx); const ex = w / 2 + Math.cos(ang) * (w / 2 - 22), ey = hgt / 2 + Math.sin(ang) * (hgt / 2 - 22); c.save(); c.translate(Math.max(14, Math.min(w - 14, ex)), Math.max(14, Math.min(hgt - 14, ey))); c.rotate(ang); c.fillStyle = '#ffd24a'; c.beginPath(); c.moveTo(10, 0); c.lineTo(-7, 7); c.lineTo(-7, -7); c.fill(); c.restore(); }
    // party token
    const lead = g.party.members[0]; const spr = heroSprite(lead); const ps = z * 0.9; const bob = Math.sin(t * 5) * 1;
    c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.ellipse(w / 2, hgt / 2 + z * 0.38, z * 0.3, z * 0.1, 0, 0, 7); c.fill(); c.drawImage(spr, w / 2 - ps / 2, hgt / 2 - ps / 2 + bob - 2, ps, ps);
    if (g.party.members.length > 1) { c.fillStyle = lead.portrait.accent; c.font = `bold ${Math.max(10, z / 3)}px sans-serif`; c.textAlign = 'center'; c.fillText(`×${g.party.members.length}`, w / 2, hgt / 2 + z * 0.62); }
    if (this.hover) { const i = this.hover.x - pos.x, j = this.hover.y - pos.y; c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1; c.strokeRect(Math.round(w / 2 + (i - 0.5) * z) + .5, Math.round(hgt / 2 + (j - 0.5) * z) + .5, z - 1, z - 1); }
    for (const p of this.path) { c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(Math.round(w / 2 + (p.x - pos.x) * z) - 3, Math.round(hgt / 2 + (p.y - pos.y) * z) - 3, 6, 6); }
    if (Math.floor(t * 4) !== (this as any)._mt) { (this as any)._mt = Math.floor(t * 4); this.drawMini(); }
    void TS;
  }
  drawMini() {
    const c = this.mini.getContext('2d')!; const g = this.game; const R = 80; c.fillStyle = '#000'; c.fillRect(0, 0, 160, 160); const img = c.createImageData(160, 160);
    for (let j = 0; j < 160; j++) for (let i = 0; i < 160; i++) { const x = g.pos.x - R + i, y = g.pos.y - R + j; if (!g.world.isExplored(x, y)) continue; const col = BIOME_COLOR[g.world.biomeAt(x, y)]; const n = parseInt(col.slice(1), 16); const o = (j * 160 + i) * 4; img.data[o] = n >> 16; img.data[o + 1] = (n >> 8) & 255; img.data[o + 2] = n & 255; img.data[o + 3] = 255; }
    c.putImageData(img, 0, 0);
    for (const s of g.world.structuresNear(g.pos.x, g.pos.y, R)) { if (!g.world.isExplored(s.x, s.y)) continue; c.fillStyle = s.def.color; c.fillRect(s.x - g.pos.x + R - 1, s.y - g.pos.y + R - 1, s.def.kind === 'settlement' ? 3 : 2, s.def.kind === 'settlement' ? 3 : 2); }
    c.fillStyle = '#fff'; c.fillRect(R - 1, R - 1, 3, 3); c.strokeStyle = '#000'; c.strokeRect(R - 1.5, R - 1.5, 4, 4);
  }
}
