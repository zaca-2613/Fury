import type { Content, Monster } from '../content/types';
import { content } from '../content';
import { Game, type SaveData } from '../game/game';
import { Rng, live } from '../core/rng';
import { h, clear, modal, toast, rerender } from './dom';
import { chargen } from './chargen';
import { statsGuide } from './help';
import { combatScreen } from './combat';
import { WorldView } from './worldview';
import type { Host } from './settlement';
import type { Quest } from '../quests/quests';
import { derive, grantXp, restSpells } from '../rules/character';
import { xpFor } from '../rules/tables';
import { autoCharacter, STANDARD_PARTY } from '../rules/party';
import { autoEquip } from '../rules/gear';
import { aiTurn } from '../rules/ai';
import oglText from '../../docs/OGL.md?raw';
import { generateHook } from '../quests/quests';
import { Battle } from '../rules/combat';
import { pickEncounter } from '../world/world';
import { makeRanked, RANKS, type RankId } from '../rules/ranks';

export const GAME_TITLE = "Fury's Playground";
const SAVE_KEY = 'furys-playground.save.v2'; const DEV_KEY = 'furys-playground.dev';
/** localStorage can throw (private mode, sandboxed frames); fall back to memory so the game still runs. */
const mem = new Map<string, string>();
const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { mem.set(k, v); } },
  remove(k: string) { try { localStorage.removeItem(k); } catch { mem.delete(k); } },
};
const LICENSE = `${GAME_TITLE} uses the d20 System Reference Document v3.5 (Open Game Content) and is published under the Open Game License v1.0a. It is an independent production and is not affiliated with or endorsed by Wizards of the Coast. See the license text and copyright notice below.`;

export class App {
  root = document.getElementById('app')!; game?: Game; view?: WorldView; dev = store.get(DEV_KEY) === '1'; content: Content = content;
  host: Host = { game: undefined as any, refresh: () => this.view?.refresh(), fight: (foes, o) => this.fight(foes, o) };
  start() { this.title(); }
  // ---------------- title ----------------
  title() {
    this.view?.destroy(); this.view = undefined; clear(this.root); const saved = store.get(SAVE_KEY);
    const seed = h('input', { value: Math.random().toString(36).slice(2, 8), style: { width: '160px' } }) as HTMLInputElement;
    const lvl = h('input', { type: 'number', value: '1', min: '1', max: '20', style: { width: '60px' } }) as HTMLInputElement;
    const devBox = h('input', { type: 'checkbox', checked: this.dev, onchange: (e: Event) => { this.dev = (e.target as HTMLInputElement).checked; store.set(DEV_KEY, this.dev ? '1' : '0'); this.title(); } });
    const counts = [['races', this.content.races], ['classes', this.content.classes], ['skills', this.content.skills], ['feats', this.content.feats], ['weapons', this.content.weapons], ['armor', this.content.armor], ['creatures', this.content.monsters], ['spells', this.content.spells], ['magic items', this.content.magicItems], ['structure types', this.content.structures], ['quest templates', this.content.quests]].map(([n, o]) => `${Object.keys(o as object).length} ${n}`).join(' · ');
    this.root.append(h('div', { class: 'title-screen panel' },
      h('div', { class: 'title-hero' }, h('h1', null, GAME_TITLE.toUpperCase()), h('div', { class: 'dim' }, 'A tile-based exploration RPG on the d20 System Reference Document 3.5 · Playtest Launcher')),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card col' }, h('h2', null, 'New game'), h('div', { class: 'row' }, h('span', null, 'World seed'), seed, h('button', { onclick: () => (seed.value = Math.random().toString(36).slice(2, 8)) }, '🎲')),
          h('div', { class: 'small dim' }, 'The same seed always generates the same endless world.'), h('button', { class: 'primary', onclick: () => this.newGame(seed.value || 'seed') }, 'Create hero ▶'),
          this.dev ? h('div', { class: 'row card' }, h('span', { class: 'small' }, 'Quick start 5-party at level'), lvl, h('button', { onclick: () => this.quickStart(seed.value || 'seed', Math.max(1, Math.min(20, +lvl.value || 1))) }, 'Go')) : null),
        h('div', { class: 'card col' }, h('h2', null, 'Continue'), saved ? h('div', { class: 'small dim' }, this.saveInfo(saved)) : h('div', { class: 'dim' }, 'No saved game.'), h('button', { class: 'primary', disabled: !saved, onclick: () => this.loadSave() }, 'Continue ▶'), h('button', { disabled: !saved, onclick: () => { store.remove(SAVE_KEY); this.title(); } }, 'Delete save'),
          h('button', { onclick: () => this.importSave() }, 'Import save JSON…'))),
      statsGuide(),
      h('div', { class: 'card col', style: { marginTop: '8px' } }, h('label', { class: 'row' }, devBox, 'Playtest tools (dev panel, quick start, cheats, balance simulators)'), h('div', { class: 'small dim' }, `Content packs loaded: ${this.content.packs.map((p) => `${p.id} v${p.version}`).join(', ')} — ${counts}`)),
      h('div', { class: 'small dim', style: { marginTop: '10px', textAlign: 'center' } }, LICENSE), h('details', { class: 'card small', style: { marginTop: '6px' } }, h('summary', { style: { cursor: 'pointer' } }, 'Open Game License v1.0a and copyright notice (Section 15)'), h('pre', { style: { whiteSpace: 'pre-wrap', maxHeight: '300px', overflow: 'auto' } }, oglText))));
  }
  saveInfo(raw: string) { try { const d = JSON.parse(raw) as SaveData; return `${d.party.members.map((m) => `${m.name} L${m.level}`).join(', ')} · seed "${d.seedText}" · day ${Math.floor(d.day) + 1}`; } catch { return 'Corrupt save'; } }
  // ---------------- new game ----------------
  newGame(seedText: string) {
    clear(this.root); const g = new Game(this.content, seedText);
    this.root.append(chargen(this.content, g.newId('pc'), (c) => { g.startParty(c); this.begin(g); }, () => this.title()));
  }
  quickStart(seedText: string, level: number) {
    const g = new Game(this.content, seedText); const rng = new Rng(7); const names = ['Aldric', 'Mara', 'Corwin', 'Lorien', 'Wren'];
    STANDARD_PARTY.forEach((cl, i) => {
      const c = autoCharacter(this.content, rng, { name: names[i], classId: cl, id: g.newId('pc'), level }, i === 0 ? undefined : g.party);
      if (i === 0) g.startParty(c); else g.party.members.push(c);
    });
    for (const c of g.party.members) { c.xp = Math.max(c.xp, xpFor(c.level)); c.hp = derive(c, this.content).hpMax; }
    g.party.gold += 300 * level; g.party.rations = 6 * g.party.members.length; autoEquip(this.content, g.party); this.begin(g);
  }
  begin(g: Game) { this.game = g; this.host.game = g; this.mount(); this.save(); }
  mount() {
    this.view?.destroy(); clear(this.root); const g = this.game!; this.host.game = g;
    this.view = new WorldView(g, { host: this.host, save: () => this.save(true), menu: () => this.menu(), openDev: () => this.devPanel() }, this.dev); this.root.append(this.view.el); this.view.refresh();
  }
  menu() { modal('Menu', h('div', { class: 'col' }, h('div', { class: 'dim' }, LICENSE)), [{ label: 'Save & quit to title', onClick: () => { this.save(true); this.title(); } }, { label: 'Resume', cls: 'primary' }], { narrow: true }); }
  save(announce = false) { if (!this.game) return; try { store.set(SAVE_KEY, JSON.stringify(this.game.save())); if (announce) toast('Game saved.'); } catch (e) { toast('Save failed: ' + e); } }
  loadSave() { try { const d = JSON.parse(store.get(SAVE_KEY)!) as SaveData; this.begin(Game.load(this.content, d)); } catch (e) { toast('Could not load save: ' + e); } }
  importSave() { const ta = h('textarea', { rows: 10, style: { width: '100%' }, placeholder: 'Paste save JSON' }) as HTMLTextAreaElement; modal('Import save', ta, [{ label: 'Load', cls: 'primary', onClick: () => { try { this.begin(Game.load(this.content, JSON.parse(ta.value))); } catch (e) { toast('Invalid save: ' + e); } } }, { label: 'Cancel' }]); }

  // ---------------- combat bridge ----------------
  fight(foes: Monster[], o: { quest?: { q: Quest; stage: number }; onWin?: (msgs: string[]) => void; flee?: boolean; title?: string; auto?: boolean; spotted?: boolean; hidden?: string[] }) {
    const g = this.game!; const b = g.newBattle(foes, { spotted: o.spotted, hidden: o.hidden }); this.view?.destroy(); this.view = undefined; clear(this.root);
    this.root.append(combatScreen({ content: this.content, battle: b, biome: g.world.biomeAt(g.pos.x, g.pos.y), allowFlee: o.flee ?? false, autoStart: o.auto, onEnd: (bb) => {
      let msgs: string[] = [];
      if (bb.over === 'party') { msgs = g.concludeBattle(bb, o.quest); o.onWin?.(msgs); }
      else if (bb.fled) { g.concludeBattle(bb); msgs = ['You fled the battle.']; }
      else { g.concludeBattle(bb); g.concludeDefeat(); msgs = ['The party was defeated and wakes near the nearest settlement, poorer and bruised.']; }
      this.mount(); this.save();
      modal(bb.over === 'party' ? 'Spoils of battle' : 'Aftermath', h('div', { class: 'col' }, msgs.map((m) => h('div', null, m))), [{ label: 'Continue', cls: 'primary' }], { narrow: true });
    } }));
  }

  // ---------------- dev panel ----------------
  devPanel() {
    const g = this.game!; const view = this.view!; let out = '';
    const m = modal('Playtest tools', () => {
      const monsterSel = h('select', null, Object.values(this.content.monsters).filter((mo) => mo.eligible).sort((a, z) => a.cr - z.cr).map((mo) => h('option', { value: mo.id }, `CR ${mo.cr < 1 ? '1/' + Math.round(1 / mo.cr) : mo.cr} ${mo.name} (${mo.genotype})`))) as HTMLSelectElement;
      const rankSel = h('select', null, h('option', { value: '' }, 'normal'), (Object.keys(RANKS) as RankId[]).map((r) => h('option', { value: r }, RANKS[r].label))) as HTMLSelectElement;
      const spawn = () => { const mo = this.content.monsters[monsterSel.value]; const base = rankSel.value ? makeRanked(mo, rankSel.value as RankId) : mo; return Array.from({ length: +cnt.value || 1 }, () => base); };
      const cnt = h('input', { type: 'number', value: '2', min: '1', max: '8', style: { width: '56px' } }) as HTMLInputElement;
      const stSel = h('select', null, Object.values(this.content.structures).map((s) => h('option', { value: s.id }, s.name))) as HTMLSelectElement;
      const refresh = () => { view.refresh(); rerender(m); };
      const row = (...k: (Node | string)[]) => h('div', { class: 'row wrap card' }, ...k);
      return h('div', { class: 'col' },
        row(h('b', null, 'Party'), h('button', { onclick: () => { for (const c of g.party.members) grantXp(c, xpFor(c.level + 1) - c.xp, this.content); refresh(); } }, '+1 level'), h('button', { onclick: () => { g.party.gold += 500; refresh(); } }, '+500 gold'), h('button', { onclick: () => { g.party.rations += 10; refresh(); } }, '+10 rations'),
          h('button', { onclick: () => { for (const c of g.party.members) { c.alive = true; c.hp = derive(c, this.content).hpMax; restSpells(c, this.content); } refresh(); } }, 'Heal & revive all'), h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: !!g.flags.noEncounters, onchange: (e: Event) => (g.flags.noEncounters = (e.target as HTMLInputElement).checked) }), 'No random encounters')),
        row(h('b', null, 'World'), h('button', { onclick: () => { g.world.reveal(g.pos.x, g.pos.y, 25); refresh(); } }, 'Reveal r=25'), h('button', { onclick: () => { g.world.reveal(g.pos.x, g.pos.y, 60); refresh(); } }, 'Reveal r=60'), h('span', { class: 'dim small' }, `Teleport to nearest`), stSel,
          h('button', { onclick: () => { const s = g.world.structuresNear(g.pos.x, g.pos.y, 200).filter((x) => x.type === stSel.value).sort((a, z) => Math.hypot(a.x - g.pos.x, a.y - g.pos.y) - Math.hypot(z.x - g.pos.x, z.y - g.pos.y))[0]; if (s) { g.pos = { x: s.x, y: s.y }; g.world.reveal(s.x, s.y, 6); toast(`Teleported to ${s.name}`); m.close(); view.refresh(); } else toast('None within 200 tiles'); } }, 'Go'),
          h('button', { onclick: () => { const s = g.world.start; g.pos = { ...s }; refresh(); } }, 'Back to start')),
        row(h('b', null, 'Encounter'), h('button', { onclick: () => { m.close(); view.encounter(g.rollEncounter(true)); } }, 'Roll an encounter here'), h('button', { onclick: () => { m.close(); view.forage(); } }, 'Forage now'), h('span', { class: 'small dim' }, `Forage here: ${Math.round(g.forageStats().any * 100)}% for food, avg ${g.forageStats().avg.toFixed(1)} rations`)),
        row(h('b', null, 'Battle'), monsterSel, rankSel, '×', cnt, h('button', { class: 'danger', onclick: () => { const foes = spawn(); m.close(); this.fight(foes, { flee: true, title: 'Dev battle' }); } }, 'Spawn & fight'), h('button', { onclick: () => { const foes = spawn(); m.close(); this.fight(foes, { flee: false, auto: true }); } }, 'Spawn & auto-play')),
        row(h('b', null, 'Simulators'), h('button', { onclick: () => { out = this.simBalance(30); rerender(m); } }, 'Auto-battle win-rate (30 fights @ party level)'), h('button', { onclick: () => { out = this.simHooks(); rerender(m); } }, 'Hook generator report'), h('button', { onclick: () => { const s = g.nearestSettlement(); out = s ? JSON.stringify(g.offers(s, 'guild').concat(g.offers(s, 'board')), null, 1) : 'No settlement nearby'; rerender(m); } }, 'Dump nearby hooks (JSON)'), h('button', { onclick: () => { out = JSON.stringify(g.save(), null, 1).slice(0, 20000); rerender(m); } }, 'Dump save (first 20k)')),
        out ? h('pre', null, out) : h('div', { class: 'small dim' }, `Seed "${g.seedText}" · pos ${g.pos.x},${g.pos.y} · explored ${g.world.exploredCount()} tiles · packs ${this.content.packs.map((p) => p.id).join(',')}`));
    }, [{ label: 'Close', cls: 'primary' }]); void live;
  }
  simBalance(n: number) {
    const g = this.game!; let wins = 0; const rng = new Rng(Date.now() & 0xffff); const lines: string[] = [];
    for (let i = 0; i < n; i++) {
      const copy = JSON.parse(JSON.stringify(g.party)); const foes = pickEncounter(g.world, g.pos.x, g.pos.y, g.partyLevel, g.partySize, rng); if (!foes.length) continue;
      for (const m of copy.members) { m.hp = derive(m, this.content).hpMax; restSpells(m, this.content); m.alive = true; }
      const b2 = new Battle(this.content, copy, foes, g.world.biomeAt(g.pos.x, g.pos.y), rng, g.partyLevel, g.day); let k = 0; while (!b2.over && k++ < 900) { const u = b2.current; if (!u) break; b2.startTurn(u); if (!u.down && !b2.over) aiTurn(b2, u); b2.endTurn(); } if (b2.over === 'party') wins++; if (i < 8) lines.push(`${foes.length}× ${foes[0].name} CR${foes[0].cr}: ${b2.over === 'party' ? 'win' : 'loss'} in ${b2.round} rounds`);
    }
    return `Auto-battle win rate vs local random encounters (party L${g.partyLevel}, ${g.partySize} members): ${wins}/${n} = ${Math.round((100 * wins) / n)}%\n` + lines.join('\n');
  }
  simHooks() {
    const g = this.game!; const s = g.nearestSettlement(); if (!s) return 'No settlement nearby'; const rng = new Rng(1234); const byT: Record<string, number> = {}; let stretch = 0; let lvl = 0, nq = 0, stages = 0;
    for (let i = 0; i < 200; i++) { const q = generateHook(g.world, this.content, rng, s, g.partyLevel, g.partySize, (['board', 'guild', 'tavern'] as const)[i % 3], { stretch: i % 5 === 0 }); if (!q) continue; nq++; byT[q.templateId] = (byT[q.templateId] ?? 0) + 1; if (q.tier === 'stretch') stretch++; lvl += q.level; stages += q.stages.length; }
    return `200 attempts around ${s.name} at party L${g.partyLevel}/size ${g.partySize}: ${nq} hooks, avg level ${(lvl / nq).toFixed(1)}, avg stages ${(stages / nq).toFixed(1)}, stretch ${stretch}\n` + Object.entries(byT).map(([k, v]) => `${k}: ${v}`).join('\n');
  }
}
