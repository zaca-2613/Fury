// Mounts single screens (combat, shop crafting, pack) for headless browser checks. Build: npx vite build -c vite.config.harness.ts
import '../../src/style.css';
import { content } from '../../src/content';
import { Battle } from '../../src/rules/combat';
import { Rng } from '../../src/core/rng';
import { makeParty, STANDARD_PARTY } from '../../src/rules/party';
import { combatScreen } from '../../src/ui/combat';
import { makeActivated, makeScroll } from '../../src/rules/activated';
import { makeWeapon, makeArmor, addToInventory } from '../../src/rules/items';
import { derive } from '../../src/rules/character';
import { Game } from '../../src/game/game';
import { enterStructure } from '../../src/ui/settlement';
import { partySheet, packSheet } from '../../src/ui/sheets';
import { autoEquip } from '../../src/rules/gear';

const app = document.getElementById('app')!;
(window as any).H = {
  content,
  /** a party at a level with the given items put in the pack; returns the battle */
  combat(level: number, foes: string[], setup?: (party: any) => void, auto = false) {
    const rng = new Rng(3); const party = makeParty(content, rng, STANDARD_PARTY, level); setup?.(party); autoEquip(content, party);
    const b = new Battle(content, party, foes.map((id) => content.monsters[id]), 'plains', rng, level); app.innerHTML = '';
    app.append(combatScreen({ content, battle: b, biome: 'plains', allowFlee: true, onEnd: () => {}, autoStart: auto })); (window as any).B = b; return b;
  },
  items: { makeActivated, makeScroll, makeWeapon, makeArmor, addToInventory },
  game() { const g = new Game(content, 'harness'); const rng = new Rng(4); const p = makeParty(content, rng, STANDARD_PARTY, 8); g.party.members = p.members; g.party.inventory = p.inventory; g.party.gold = 50000; (window as any).G = g; return g; },
  shop(tier: number) { const g = (window as any).G ?? (this as any).game(); const s: any = { key: 'x', name: 'Testburg', x: 0, y: 0, seed: 1, level: 8, type: 'city', def: { id: 'city', kind: 'settlement', tier, services: ['vendor', 'tavern'], name: 'City' } }; enterStructure({ game: g, refresh() {}, fight() {} } as any, s); },
  sheet() { partySheet((window as any).G, () => {}); }, pack() { packSheet((window as any).G, () => {}); },
};
void derive;
