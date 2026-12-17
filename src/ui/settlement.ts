import type { Monster } from '../content/types';
import type { Game } from '../game/game';
import type { Structure } from '../world/world';
import type { Quest } from '../quests/quests';
import { currentStage } from '../quests/quests';
import { addToInventory, levelLoot, craftQuote, CRAFT_MIN_TIER, CRAFT_MARKUP, NON_LOOT_WEAPONS, type CraftSpec } from '../rules/items';
import { h, modal, rerender, toast, type ModalHandle } from './dom';
import { itemLabel, questLine } from './sheets';
import { heroSprite } from '../render/sprites';
import { derive } from '../rules/character';
import { signed } from '../rules/dice';
import { itemLines, itemSummary, equipDelta, itemLine } from '../rules/describe';
import { activatedList, itemSpellLevel, itemSpellOk } from '../rules/activated';
import { canAdd, craftableSpecials } from '../rules/specials';
import { SPELLBOOK } from '../rules/spellbook';
import { offset, fmtDays } from '../game/geo';

export interface Host { game: Game; refresh(): void; fight(foes: Monster[], o: { quest?: { q: Quest; stage: number }; onWin?: (msgs: string[]) => void; flee?: boolean; title?: string; spotted?: boolean; auto?: boolean; hidden?: string[] }): void }

const BLURB: Record<string, string> = {
  village: 'Smoke curls from a handful of cottages. Farmers eye your weapons warily, then nod.', town: 'Market stalls crowd a cobbled square beneath a stone watchtower.', city: 'Walls, towers and a thousand voices. The Adventure Guild banner hangs over the main gate.',
  haven: 'A hidden refuge where weary travelers are welcome and the air feels gentle.', ruin: 'Broken columns and toppled arches; something moves between the stones.', dungeon: 'Stairs descend into darkness. Cold air breathes from below.',
  lair: 'Bones litter the ground. Claw marks score the rock around a dark den.', oddity: 'An unnatural stillness hangs over this place.', camp: 'A handful of tents, a cookfire and a friendly face or two.', ferry: 'A weathered pier, a flat-bottomed ferry and a ferryman who has seen every kind of passenger.', port: 'Gulls wheel over crowded quays. Ships creak at anchor and sailors haggle over cargo.',
};

function hookCard(host: Host, q: Quest, m: ModalHandle, accept = true) {
  const g = host.game; const stages = q.stages;
  return h('div', { class: 'card col' }, h('div', { class: 'row' }, questLine(g, q), h('span', { class: 'grow' }), accept ? h('button', { class: 'primary small', onclick: () => { const d = g.questDistance(q); g.accept(q); host.refresh(); toast(`Accepted: ${q.title}. First objective, ${d.text}.`, 5000); rerender(m); } }, 'Accept') : null),
    h('div', { class: 'small' }, q.summary), h('div', { class: 'small dim' }, `Posted by ${q.giver}. ${stages[0].text}`), (() => { const d = g.questDistance(q); return h('div', { class: 'small ' + (d.byWater ? 'red' : 'blue') }, `📍 First objective, ${d.text}.`); })(), h('div', { class: 'small' }, `Reward: ${q.rewards.gold}g · ${q.rewards.xp} XP · treasure level ${q.rewards.tv}`),
    q.tier === 'stretch' ? h('div', { class: 'small purple' }, 'A stretch contract: well beyond your current level. Return when ready or bring friends.') : null);
}

export function enterStructure(host: Host, s: Structure) {
  const g = host.game; g.world.state(s).visited = true;
  const qa = g.questAt(s);
  if (s.def.kind === 'settlement' || s.def.kind === 'dock') {
    const claimed = g.claimQuests(s); if (claimed.length) { claimed.forEach((c) => g.say(c)); host.refresh(); }
    return settlementModal(host, s, claimed);
  }
  if (s.def.kind === 'haven') return havenModal(host, s);
  if (s.type === 'camp') return campModal(host, s);
  if (s.type === 'oddity') return oddityModal(host, s, qa);
  return siteModal(host, s, qa);
}

function stageButtons(host: Host, s: Structure, m: ModalHandle | null) {
  const g = host.game; const out: HTMLElement[] = [];
  for (const q of g.quests) if (q.state === 'active') {
    const st = currentStage(q); if (!st || !st.discovered || st.done || st.siteKey !== s.key) continue;
    out.push(h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('b', { class: 'gold' }, `Quest: ${q.title}`), h('div', { class: 'small' }, st.text)),
      h('button', { class: 'primary', onclick: () => { m?.close(); runStage(host, q); } }, st.monsterIds.length ? 'Face the danger' : 'Proceed')));
  }
  return out;
}
/** Before a planned fight at a fixed site: rogues may try to slip in unseen (Hide and Move Silently against the defenders' senses). */
export function approach(host: Host, foes: Monster[], go: (o: { hidden?: string[] }) => void) {
  const g = host.game; if (!g.party.members.some((m) => m.alive && m.classId === 'rogue')) { go({}); return; }
  const m = modal('Approach', h('div', { class: 'col' }, h('div', null, `${foes.length} × ${foes[0]?.name}. Your rogues can try to enter unseen. A rogue who is not noticed starts the fight hidden: the first attack is a sneak attack.`), h('div', { class: 'small dim' }, 'Roll: (Hide + Move Silently) / 2 + d20 against 10 + the defenders\' best Spot or Listen. Armor check penalties apply.')),
    [{ label: '🥷 Sneak in', cls: 'primary', onClick: () => { const r = g.sneakIntoSite(foes); modal('Sneaking', h('div', { class: 'col' }, ...r.lines.map((l) => h('div', null, l)), h('div', { class: r.hidden.length ? 'green' : 'red' }, r.hidden.length ? 'Some of the party are in position.' : 'The defenders are alert.')), [{ label: 'Fight', cls: 'danger', onClick: () => go({ hidden: r.hidden }) }], { narrow: true }); } }, { label: 'Charge in', cls: 'danger', onClick: () => go({}) }, { label: 'Not yet' }], { narrow: true }); void m;
}
export function runStage(host: Host, q: Quest) {
  const g = host.game; const st = currentStage(q); const foes = st.monsterIds.map((id) => g.content.monsters[id]);
  if (foes.length) { approach(host, foes, (o) => host.fight(foes, { quest: { q, stage: q.stage }, title: q.title, hidden: o.hidden, onWin: () => { const s = g.world.structureByKey(st.siteKey!); if (s && st.siteType !== 'settlement') g.world.state(s).cleared = true; } })); return; }
  const r = g.resolveSkillStage(q);
  const finish = () => { const msgs = g.completeStage(q); host.refresh(); modal('Quest update', h('div', { class: 'col' }, msgs.map((x) => h('div', null, x))), [{ label: 'Continue', cls: 'primary' }], { narrow: true }); };
  if (r.ok) { toast(r.text); finish(); } else { modal('Trouble!', h('div', null, r.text), [{ label: 'Fight', cls: 'danger', onClick: () => host.fight(r.ambush!.length ? r.ambush! : [g.content.monsters.goblin], { title: 'Ambush', onWin: () => finish() }) }], { narrow: true }); }
}

function settlementModal(host: Host, s: Structure, claimed: string[]) {
  const g = host.game; const has = (x: string) => s.def.services.includes(x); let tab = 'Overview'; let vtab: 'buy' | 'sell' | 'craft' = 'buy'; let cmpId = g.party.members[0].id; const cs: CraftState = { cat: 'weapon', weapon: 'longsword', armor: 'chainmail', shield: 'shield_heavy_steel', bonus: 1, mat: 'weapon_silver', def: '', sp1: '', sp2: '', spell: 'magic_missile', type: 'arcane', act: '' };
  if (has('vendor')) { if (g.flags.autoSell) { const r = g.sellValuables(); if (r.n) toast(`Sold ${r.n} gems and valuables for ${r.gold} gold.`, 3500); } const got = g.collectOrders(s); if (got.length) toast(got.join(' '), 4000); }
  const tabs = ['Overview', ...(has('passage') ? ['Passage'] : []), ...(has('tavern') ? ['Tavern'] : []), ...(has('board') ? ['Board'] : []), ...(has('guild') ? ['Guild'] : []), ...(has('vendor') ? ['Shop'] : []), ...(has('trainer') ? ['Trainer'] : []), ...(s.def.kind === 'settlement' && s.def.tier >= 2 ? ['Temple'] : [])];
  const m = modal(`${s.name} — ${s.def.name}`, (m) => {
    const nav = h('div', { class: 'tabs' }, tabs.map((t) => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; rerender(m); } }, t)), h('span', { class: 'grow' }), h('span', { class: 'gold' }, `${g.party.gold} gold`));
    let body: HTMLElement;
    const sb = stageButtons(host, s, m);
    if (tab === 'Overview') body = h('div', { class: 'col' }, h('div', { class: 'dim' }, BLURB[s.type]), claimed.length ? h('div', { class: 'card' }, claimed.map((c) => h('div', { class: 'green' }, c))) : null, ...sb,  h('div', { class: 'small dim' }, `Services: ${s.def.services.join(', ')}. Region level ~${s.level}.`));
    else if (tab === 'Passage') {
      const routes = g.world.dockRoutes(s);
      body = h('div', { class: 'col' }, h('div', { class: 'dim' }, `${s.type === 'port' ? 'Ships sail from here across the open sea' : 'The ferry crosses the lake'} to other ${s.type === 'port' ? 'ports' : 'landings'} on the same water. The party eats on the way, and sea creatures may attack.`),
        ...(routes.length ? routes.map((r) => { const q = g.passageQuote(s, r); const walk = g.world.walkable(s, r.dock); return h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('b', null, r.dock.name), h('div', { class: 'small dim' }, `${r.steps} tiles by water · ${fmtDays(q.days)} · ${Math.round(r.dist)} tiles ${offset(s, r.dock).dir}`), h('div', { class: 'small ' + (walk === false ? 'green' : 'dim') }, walk === false ? 'No overland route: only reachable by water' : walk === true ? 'Also reachable on foot' : 'Overland route unknown')),
          h('button', { class: 'primary', disabled: g.party.gold < q.cost, onclick: () => { const res = g.sail(s, r); host.refresh(); m.close(); modal('Voyage', h('div', null, res.text), [res.encounter ? { label: '⚔ Fight', cls: 'danger', onClick: () => host.fight(res.encounter!.foes, { flee: true }) } : { label: 'Continue', cls: 'primary' }, ...(res.encounter ? [{ label: 'Continue' }] : [])], { narrow: true }); } }, `Sail ${q.cost}g`)); })
          : [h('div', { class: 'dim' }, 'No other landing on this water is within reach. Try the next shore along the coast.')]));
    }
    else if (tab === 'Tavern') {
      const rumors = g.offers(s, 'tavern'); const rec = has('recruit') ? g.recruitsAt(s) : [];
      body = h('div', { class: 'col' }, h('div', { class: 'row card' }, h('div', { class: 'grow' }, h('b', null, g.content.names.tavern[(s.x + s.y * 3 & 0xff) % g.content.names.tavern.length]), h('div', { class: 'small dim' }, `A room and hot meal: ${g.innCost()} gold. Restores HP and spells.`)), h('button', { disabled: g.party.gold < g.innCost(), onclick: () => { toast(g.rest(true)); host.refresh(); rerender(m); } }, 'Stay the night')),
        h('div', { class: 'row card' }, h('div', { class: 'grow' }, h('b', null, 'Earn coin (Perform, Profession, Craft)'), h('div', { class: 'small dim' }, `Best Perform ${g.bestSkill('perform') > -50 ? signed(g.bestSkill('perform')) : 'none'}; once a day. Gather Information ${g.bestSkill('gather_information') > -50 ? signed(g.bestSkill('gather_information')) : 'none'} turns up extra rumors.`)), h('button', { onclick: () => { const r = g.earn('perform'); toast(r.text); host.refresh(); rerender(m); } }, 'Play a set'), h('button', { onclick: () => { const r = g.earn('profession'); toast(r.text); host.refresh(); rerender(m); } }, 'Odd jobs'), h('button', { onclick: () => { const r = g.earn('craft'); toast(r.text); host.refresh(); rerender(m); } }, 'Craft')), h('div', { class: 'card col' }, (() => { const a = g.world.state(s).asked; const cur = a && a.week === g.week ? a : null; return h('div', { class: 'col' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, 'Ask about the nearest town and city'), h('div', { class: 'small dim' }, `Better Gather Information (${g.bestSkill('gather_information') > -50 ? signed(g.bestSkill('gather_information')) : 'none'}) gets more accurate answers. One round of stories per week.`)), h('button', { disabled: !!cur, onclick: () => { g.askAboutTown(s); host.refresh(); rerender(m); } }, 'Ask around')), cur ? h('div', { class: cur.quality === 'vague' ? 'red' : cur.quality === 'rough' ? 'gold' : 'green', style: { whiteSpace: 'pre-line' } }, cur.text) : null); })()), h('h3', null, 'Rumors & patrons'), rumors.length ? rumors.map((q) => hookCard(host, q, m)) : h('div', { class: 'dim' }, 'Nobody has a story to tell tonight.'),
        h('h3', null, `Adventurers for hire (party ${g.party.members.length}/5)`), rec.length ? rec.map((r) => h('div', { class: 'card row' }, spriteElChar(g, r.char), h('div', { class: 'grow' }, h('b', null, r.char.name), h('div', { class: 'small dim' }, `Level ${r.char.level} ${g.content.races[r.char.raceId].name} ${g.content.classes[r.char.classId].name}`), h('div', { class: 'small' }, `HP ${derive(r.char, g.content).hpMax}  AC ${derive(r.char, g.content).ac}  Attack ${signed(derive(r.char, g.content).attackBonus)}`)), h('button', { class: 'primary', disabled: g.party.members.length >= 5 || g.party.gold < r.price, onclick: () => { const e = g.hire(s, r); if (e) toast(e); host.refresh(); rerender(m); } }, `Hire ${r.price}g`))) : h('div', { class: 'dim' }, has('recruit') ? 'No one is looking for work right now.' : 'Only locals here.'));
    } else if (tab === 'Board') { const hs = g.offers(s, 'board'); body = h('div', { class: 'col' }, h('div', { class: 'dim' }, 'Notices pinned to the public quest board.'), ...(hs.length ? hs.map((q) => hookCard(host, q, m)) : [h('div', { class: 'dim' }, 'The board is bare.')])); }
    else if (tab === 'Guild') { const hs = g.offers(s, 'guild'); body = h('div', { class: 'col' }, h('div', { class: 'dim' }, 'The Adventurers\' Guild keeps contracts of all difficulties, including a stretch contract for the ambitious.'), ...(hs.length ? hs.map((q) => hookCard(host, q, m)) : [h('div', { class: 'dim' }, 'No contracts today.')])); }
    else if (tab === 'Shop') {
      const stock = g.vendorStock(s); const cmp = g.party.members.find((x) => x.id === cmpId) ?? g.party.members[0];
      const valuablesRow = () => { const v = g.valuables(); const total = v.reduce((t, it) => t + Math.floor(g.price(it, false) * (it.qty ?? 1)), 0); return h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('b', null, 'Gems, art and valuables'), h('div', { class: 'small dim' }, v.length ? `${v.length} item${v.length > 1 ? 's' : ''} worth ${total} gold at this shop's price (Appraise +${Math.round(g.appraiseBonus() * 100)}%).` : 'Nothing of that kind in the pack.')), h('button', { disabled: !v.length, onclick: () => { const r = g.sellValuables(); toast(`Sold ${r.n} items for ${r.gold} gold.`); host.refresh(); rerender(m); } }, 'Sell all'), h('label', { class: 'row small', title: 'Whenever the party enters a shop, sell all gems and valuables automatically' }, h('input', { type: 'checkbox', checked: !!g.flags.autoSell, onchange: (e: Event) => { g.flags.autoSell = (e.target as HTMLInputElement).checked; } }), 'Auto-sell on arrival')); };
      body = h('div', { class: 'col' }, h('div', { class: 'row' }, h('button', { class: vtab === 'buy' ? 'primary' : '', onclick: () => { vtab = 'buy'; rerender(m); } }, 'Buy'), h('button', { class: vtab === 'sell' ? 'primary' : '', onclick: () => { vtab = 'sell'; rerender(m); } }, 'Sell'), h('button', { class: vtab === 'craft' ? 'primary' : '', onclick: () => { vtab = 'craft'; rerender(m); } }, '🔨 Craft'), h('span', { class: 'small dim' }, `Haggling (Diplomacy): -${Math.round(g.haggle() * 100)}% buying · Appraise: +${Math.round(g.appraiseBonus() * 100)}% selling`), h('span', { class: 'grow' }),
        vtab === 'buy' ? h('label', { class: 'row small' }, 'Compare for ', h('select', { onchange: (e: Event) => { cmpId = (e.target as HTMLSelectElement).value; rerender(m); } }, g.party.members.map((p) => h('option', { value: p.id, selected: p.id === cmp.id }, p.name)))) : null),
        vtab === 'buy' ? h('table', null, stock.map((it) => { const d = equipDelta(g.content, cmp, it); return h('tr', null, h('td', null, h('b', null, it.name), h('div', { class: 'small dim' }, it.slot ?? it.kind)), h('td', { class: 'small', title: itemLines(g.content, it).join('\n') }, itemSummary(g.content, it)),
          h('td', { class: 'small' }, d ? (d.lines.length ? d.lines.map((l) => h('span', { class: l.good ? 'green' : 'red', style: { display: 'block' } }, l.text)) : h('span', { class: 'dim' }, 'no change')) : ''), h('td', null, `${g.price(it, true)}g`),
          h('td', null, h('button', { class: 'small', disabled: g.party.gold < g.price(it, true), onclick: () => { const e = g.buy(it); if (e) toast(e); host.refresh(); rerender(m); } }, 'Buy'), it.baseId === 'ration' ? h('button', { class: 'small', disabled: g.party.gold < g.price(it, true) * 10, onclick: () => { for (let k = 0; k < 10; k++) g.buy(it); host.refresh(); rerender(m); } }, '×10') : null)); }))
          : vtab === 'craft' ? craftPanel(host, s, m, cs) : h('div', { class: 'col' }, valuablesRow(), h('table', null, g.party.inventory.filter((i) => i.kind !== 'quest').map((it) => h('tr', null, h('td', null, itemLabel(it)), h('td', { class: 'small dim' }, itemSummary(g.content, it)), h('td', null, `${Math.floor(g.price(it, false) * (it.qty ?? 1))}g`), h('td', null, h('button', { class: 'small', onclick: () => { g.sell(it); host.refresh(); rerender(m); } }, 'Sell')))))));
    } else if (tab === 'Trainer') {
      body = h('div', { class: 'col' }, h('div', { class: 'dim' }, 'A teacher will drill a hero in one of their class skills: one rank, for a fee.'), ...g.party.members.filter((c) => c.alive).map((c) => { const ls = g.trainerSkills(c); return h('div', { class: 'card col' }, h('b', null, `${c.name} (level ${c.level})`), ls.length ? ls.slice(0, 8).map((l) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${l.name} (rank ${l.rank})`), h('button', { class: 'small', disabled: g.party.gold < l.cost, onclick: () => { const e = g.trainSkill(c, l.id); toast(e ?? `${c.name} improves ${l.name}`); host.refresh(); rerender(m); } }, `Train ${l.cost}g`))) : h('div', { class: 'small dim' }, 'Nothing new to teach.')); }));
    } else { const dead = g.temple(s); body = h('div', { class: 'col' }, h('div', { class: 'dim' }, 'The temple will call back the fallen, for a donation.'), dead.length ? dead.map((x) => h('div', { class: 'card row' }, h('b', { class: 'grow' }, x.who.name), h('button', { disabled: g.party.gold < x.cost, onclick: () => { const e = g.revive(x.who); toast(e ?? `${x.who.name} lives again`); host.refresh(); rerender(m); } }, `Revive ${x.cost}g`))) : h('div', { class: 'dim' }, 'No one needs the temple\'s grace.')); }
    return h('div', { class: 'col' }, nav, body);
  }, [{ label: 'Leave', cls: 'primary', onClick: () => host.refresh() }]);
}
const spriteElChar = (g: Game, c: any) => { const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; cv.style.cssText = 'width:44px;height:44px;image-rendering:pixelated;background:#0c0c12;border-radius:6px'; cv.getContext('2d')!.drawImage(heroSprite(c), 0, 0); return cv; };

function havenModal(host: Host, s: Structure) {
  const g = host.game; const m = modal(`${s.name}`, (m) => h('div', { class: 'col' }, h('div', { class: 'dim' }, BLURB.haven), h('div', null, 'The keepers offer shelter without charge.'), ...stageButtons(host, s, m), h('button', { onclick: () => { toast(g.rest(false)); host.refresh(); } }, 'Rest until healed (free)')), [{ label: 'Leave', cls: 'primary' }]);
}
function campModal(host: Host, s: Structure) {
  const g = host.game; const m = modal(`${s.name}`, (m) => h('div', { class: 'col' }, h('div', { class: 'dim' }, BLURB.camp), ...stageButtons(host, s, m), h('h3', null, 'Wares'), h('table', null, g.stockFor(new (g.rng.constructor as any)(s.seed), 1, 2).slice(0, 7).map((it) => h('tr', null, h('td', null, it.name), h('td', { class: 'small dim' }, itemSummary(g.content, it)), h('td', null, `${g.price(it, true)}g`), h('td', null, h('button', { class: 'small', disabled: g.party.gold < g.price(it, true), onclick: () => { const e = g.buy(it); if (e) toast(e); host.refresh(); rerender(m); } }, 'Buy')))))), [{ label: 'Leave', cls: 'primary' }]);
}
function oddityModal(host: Host, s: Structure, qa: { q: Quest } | null) {
  const g = host.game; const st = g.world.state(s); const m = modal(s.name, (m) => h('div', { class: 'col' }, h('div', { class: 'dim' }, BLURB.oddity), ...stageButtons(host, s, m), qa ? null : st.looted ? h('div', { class: 'dim' }, 'You have already been touched by this place.') : h('button', { class: 'primary', onclick: () => { st.looted = true; const t = g.oddity(s); host.refresh(); m.close(); modal(s.name, h('div', null, t), [{ label: 'OK', cls: 'primary' }], { narrow: true }); } }, 'Investigate')), [{ label: 'Leave' }]);
}
function siteModal(host: Host, s: Structure, qa: { q: Quest } | null) {
  const g = host.game; const st = g.world.state(s); void qa;
  const foes = st.cleared ? [] : g.siteDefenders(s);
  const m = modal(s.name, (m) => h('div', { class: 'col' }, h('div', { class: 'dim' }, BLURB[s.type]), ...stageButtons(host, s, m),
    st.cleared ? h('div', { class: 'col' }, h('div', { class: 'green' }, 'This place has been cleared.'), ['ruin', 'dungeon', 'lair'].includes(s.type) && st.chest !== 'opened' && !st.searched ? h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('b', null, 'Search for hidden stashes'), h('div', { class: 'small dim' }, `Search ${g.bestSkill('search') > -50 ? signed(g.bestSkill('search')) : 'none'} finds a chest; Disable Device ${g.bestSkill('disable_device') > -50 ? signed(g.bestSkill('disable_device')) : 'none'} handles traps; Open Lock ${g.bestSkill('open_lock') > -50 ? signed(g.bestSkill('open_lock')) : 'none'} opens it. Each try takes time.`)), h('button', { onclick: () => { const r = g.searchSite(s); host.refresh(); modal('Search', h('div', { class: 'col' }, ...r.text.map((x) => h('div', null, x))), [{ label: 'OK', cls: 'primary', onClick: () => { m.close(); siteModal(host, s, qa); } }], { narrow: true }); } }, 'Search')) : null) : h('div', null, h('div', { class: 'small' }, `Danger: ${foes.length} × ${foes[0]?.name ?? 'unknown'} (CR ${foes[0] ? (foes[0].cr < 1 ? '1/' + Math.round(1 / foes[0].cr) : Math.round(foes[0].cr)) : '?'}, region ${s.level}).`),
      h('button', { class: 'danger', onclick: () => { m.close(); approach(host, foes, (o) => host.fight(foes, { title: s.name, hidden: o.hidden, onWin: (msgs) => { st.cleared = true; const t = levelLoot(g.content, g.rng, Math.max(s.level, g.partyLevel) + (s.type === 'dungeon' ? 1 : 0), s.type === 'dungeon' ? 3 : 2, g.party); g.party.gold += t.gold; t.items.forEach((i) => addToInventory(g.party, i)); msgs.push(`The site yields ${t.gold} gold${t.items.length ? ' and ' + t.items.map((i) => itemLine(g.content, i)).join('; ') : ''}.`); } })); } }, 'Enter and fight'))), [{ label: 'Leave' }]);
}

interface CraftState { cat: string; weapon: string; armor: string; shield: string; bonus: number; mat: string; def: string; sp1: string; sp2: string; spell: string; type: 'arcane' | 'divine'; act: string }
const CRAFT_CATS: [string, string][] = [['weapon', 'Weapons +1 to +5'], ['armor', 'Armor +1 to +5'], ['shield', 'Shields +1 to +5'], ['material', 'Silver, cold iron, adamantine'], ['ring', 'Rings'], ['neck', 'Amulets and periapts'], ['belt', 'Belts'], ['helm', 'Helms and eyewear'], ['gloves', 'Gloves'], ['boots', 'Boots'], ['cloak', 'Cloaks'], ['potion', 'Potions'], ['scroll', 'Scrolls'], ['wand', 'Wands'], ['staff', 'Staffs'], ['rod', 'Rods']];
/** Commission a magic item: pick it, see the price (1.25 x market value) and the time, and pay. Finished orders are collected in the same shop. */
function craftPanel(host: Host, s: Structure, m: ModalHandle, cs: CraftState): HTMLElement {
  const g = host.game; const c = g.content; const defs = Object.values(c.magicItems);
  const sel = (opts: [string, string][], cur: string, on: (v: string) => void) => h('select', { onchange: (e: Event) => { on((e.target as HTMLSelectElement).value); rerender(m); } }, opts.map(([v, l]) => h('option', { value: v, selected: v === cur }, l)));
  const weapons = Object.values(c.weapons).filter((w) => !NON_LOOT_WEAPONS.test(w.id)).map((w) => [w.id, `${w.name} (${w.dmgM}, ${w.cost} gp)`] as [string, string]); const armors = Object.values(c.armor).filter((a) => a.kind !== 'shield').map((a) => [a.id, `${a.name} (AC +${a.ac}, ${a.cost} gp)`] as [string, string]); const shields = Object.values(c.armor).filter((a) => a.kind === 'shield').map((a) => [a.id, `${a.name} (AC +${a.ac}, ${a.cost} gp)`] as [string, string]);
  const bonuses: [string, string][] = [1, 2, 3, 4, 5].map((n) => [String(n), `+${n}`]);
  let spec: CraftSpec | null = null; const controls: (HTMLElement | string)[] = [];
  /** Pick up to two special abilities that fit the base item and bonus (flaming, keen, holy, fortification ...). */
  const abilityPicks = (kind: 'weapon' | 'armor' | 'shield') => {
    const w = kind === 'weapon' ? c.weapons[cs.weapon] : undefined; const have = [cs.sp1].filter(Boolean); const opt = (list: ReturnType<typeof craftableSpecials>): [string, string][] => [['', '(no special ability)'], ...list.map((d) => [d.id, `${d.name} (${d.flat ? `+${d.flat.toLocaleString('en-US')} gp` : `+${d.eq} bonus`})`] as [string, string])];
    const l1 = craftableSpecials(c, kind, w, cs.bonus); if (!l1.some((d) => d.id === cs.sp1)) cs.sp1 = ''; const l2 = l1.filter((d) => d.id !== cs.sp1 && canAdd(c, kind, w, cs.bonus, have, d)); if (!l2.some((d) => d.id === cs.sp2)) cs.sp2 = '';
    return [sel(opt(l1), cs.sp1, (v) => (cs.sp1 = v)), ...(cs.sp1 ? [sel(opt(l2), cs.sp2, (v) => (cs.sp2 = v))] : [])];
  };
  const picked = () => [cs.sp1, cs.sp2].filter(Boolean);
  if (cs.cat === 'weapon') { controls.push(sel(weapons, cs.weapon, (v) => (cs.weapon = v)), sel(bonuses, String(cs.bonus), (v) => (cs.bonus = +v)), ...abilityPicks('weapon')); spec = { def: `weapon_plus_${cs.bonus}`, base: cs.weapon, specials: picked() }; }
  else if (cs.cat === 'armor') { controls.push(sel(armors, cs.armor, (v) => (cs.armor = v)), sel(bonuses, String(cs.bonus), (v) => (cs.bonus = +v)), ...abilityPicks('armor')); spec = { def: `armor_plus_${cs.bonus}`, base: cs.armor, specials: picked() }; }
  else if (cs.cat === 'shield') { controls.push(sel(shields, cs.shield, (v) => (cs.shield = v)), sel(bonuses, String(cs.bonus), (v) => (cs.bonus = +v)), ...abilityPicks('shield')); spec = { def: `shield_plus_${cs.bonus}`, base: cs.shield, specials: picked() }; }
  else if (cs.cat === 'scroll') { const spells = Object.keys(SPELLBOOK).filter((id) => itemSpellOk(c, id) && itemSpellLevel(c, id, cs.type) !== undefined).sort((a, z) => itemSpellLevel(c, a, cs.type)! - itemSpellLevel(c, z, cs.type)! || c.spells[a].name.localeCompare(c.spells[z].name)); if (!spells.includes(cs.spell)) cs.spell = spells[0]; spec = { def: 'scroll', spell: cs.spell, type: cs.type }; controls.push(sel([['arcane', 'Arcane'], ['divine', 'Divine']], cs.type, (v) => (cs.type = v as 'arcane')), sel(spells.map((id) => [id, `${c.spells[id].name} (level ${itemSpellLevel(c, id, cs.type)})`] as [string, string]), cs.spell, (v) => (cs.spell = v))); }
  else if (cs.cat === 'wand' || cs.cat === 'staff' || cs.cat === 'rod') { const list = activatedList(c).filter((d) => d.form === cs.cat).sort((a, z) => a.price - z.price); if (!list.some((d) => d.id === cs.act)) cs.act = list[0]?.id ?? ''; spec = cs.act ? { def: cs.act } : null; controls.push(sel(list.map((d) => [d.id, `${d.name} (${d.price.toLocaleString('en-US')} gp)`] as [string, string]), cs.act, (v) => (cs.act = v))); }
  else if (cs.cat === 'material') { spec = { def: cs.mat, base: cs.weapon }; controls.push(sel(weapons, cs.weapon, (v) => (cs.weapon = v)), sel([['weapon_silver', 'Alchemical silver'], ['weapon_cold_iron', 'Cold iron'], ['weapon_adamantine', 'Adamantine']], cs.mat, (v) => (cs.mat = v))); }
  else { const list = defs.filter((d) => (cs.cat === 'potion' ? d.kind === 'potionHeal' : d.slot === cs.cat && !['weaponEnh', 'armorEnh', 'shieldEnh', 'weaponMat'].includes(d.kind))); const cur = list.find((d) => d.id === cs.def) ?? list[0]; spec = cur ? { def: cur.id } : null; controls.push(sel(list.map((d) => [d.id, `${d.name} (${d.tier})`] as [string, string]), cur?.id ?? '', (v) => (cs.def = v))); }
  const q = spec ? craftQuote(c, spec) : null; const tierOk = q ? s.def.tier >= CRAFT_MIN_TIER[q.tier] : false;
  const orders = g.orders; const here = g.ordersAt(s);
  return h('div', { class: 'col' }, h('div', { class: 'small dim' }, `Artisans here make any item for ${CRAFT_MARKUP}x its market value. Time depends on the item's tier: minor 1 day, medium 3, major 7. Towns can make medium items and cities major ones. Pay now and collect the finished item here.`),
    h('div', { class: 'row wrap' }, sel(CRAFT_CATS, cs.cat, (v) => (cs.cat = v)), ...controls),
    q ? h('div', { class: 'card col' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, q.name), h('span', { class: 'tag' }, q.tier), h('span', { class: 'gold' }, `${q.price} gold`), h('span', { class: 'dim small' }, `${q.days} day${q.days > 1 ? 's' : ''} (market value ${q.item.value})`)), h('div', { class: 'small' }, itemLines(c, q.item).filter((l) => !l.startsWith('Value')).join(' · ')),
      h('div', { class: 'row' }, h('button', { class: 'primary', disabled: !tierOk || g.party.gold < q.price, onclick: () => { const e = g.commission(s, spec!); toast(e ?? `Commissioned ${q.name}.`); host.refresh(); rerender(m); } }, 'Commission'), !tierOk ? h('span', { class: 'small red' }, `Needs a ${q.tier === 'major' ? 'city' : 'town or city'}.`) : g.party.gold < q.price ? h('span', { class: 'small red' }, 'Not enough gold.') : null)) : h('div', { class: 'dim' }, 'Nothing to make in this category.'),
    h('h3', null, `Orders (${orders.length})`), orders.length ? orders.map((o) => { const left = Math.max(0, o.readyDay - g.day); const ready = left <= 1e-9; return h('div', { class: 'card row' }, h('b', { class: 'grow' }, o.name), h('span', { class: 'small dim' }, o.key === s.key ? 'here' : o.town), ready ? h('span', { class: 'green small' }, 'ready') : h('span', { class: 'small dim' }, `${left < 1 ? 'less than a day' : Math.ceil(left) + ' days'} left`), o.key === s.key && ready ? h('button', { class: 'small', onclick: () => { toast(g.collectOrders(s).join(' ')); host.refresh(); rerender(m); } }, 'Collect') : null); }) : h('div', { class: 'dim small' }, 'No orders.'),
    here.some((o) => o.readyDay > g.day) ? h('button', { onclick: () => { const d = g.waitForOrders(s); toast(`You wait ${d.toFixed(1)} days.`); host.refresh(); rerender(m); } }, 'Wait here until the next order is ready') : null);
}
