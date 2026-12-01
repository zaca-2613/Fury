import { h } from './dom';

const STATS: { abbr: string; name: string; what: string; impact: string[] }[] = [
  { abbr: 'BRN', name: 'Brawn', what: 'Muscle and raw power.', impact: ['Sets your melee skill bonus: Blades, Blunt, Polearms, Brawl. That is your CMB, so it drives how often and how hard you hit.', 'Athletics (climbing, swimming, running).'] },
  { abbr: 'SWI', name: 'Swiftness', what: 'Agility, speed and balance.', impact: ['Defense (DEF) equals your SWI, capped by how heavy your armor is.', 'Ranged weapons, Acrobatics and Ride.', 'Stealth: the better your group sneaks, the likelier you avoid or flee a fight.', 'Initiative at the start of battle.'] },
  { abbr: 'FOR', name: 'Fortitude', what: 'Toughness and stamina.', impact: ['Body skill, which sets your hit points.', 'Toughness save (TSR) against poison, disease and cold.', 'How long you survive while dying.'] },
  { abbr: 'WIT', name: 'Wits', what: 'Reasoning and cleverness.', impact: ['Hunting (tracking and foraging), Locks & Traps, Deceive, Arcana, Cultures.', 'Wizards cast from Wits: more Magic Points and better spell rolls.'] },
  { abbr: 'WSD', name: 'Wisdom', what: 'Awareness, intuition and willpower.', impact: ['Perception: how far away you notice an encounter, and how much you can tell about its danger.', 'Nature and Wandering: foraging for food, finding your way.', 'Healer skill and the Willpower save (WSR) against fear and mind magic.', 'Animists cast from Wisdom.'] },
  { abbr: 'BEA', name: 'Bearing', what: 'Presence and charm.', impact: ['Charisma and Songs & Tales: talking, bargaining and confronting in quests.', 'Magic Points for Champions, Dabblers and Sages.'] },
];
const DERIVED: [string, string][] = [
  ['HP', 'Hit points: Body skill + kin base + 4 per level. At zero you are dying; a critical strike can kill outright.'],
  ['DEF', 'Defense: the higher it is, the lower the attacker\'s roll. Armor and shields add to it; heavy armor limits how much SWI counts.'],
  ['CMB', 'Combat Bonus: your skill with the weapon in hand. Added to a d100 roll, minus the target\'s DEF. Two weapons cost -20 on each attack.'],
  ['TSR / WSR', 'Save rolls against body or mind effects. Rolled against a difficulty set by the attacker\'s level.'],
  ['MP', 'Magic Points. A spell costs its Weave number in MP. Spell Lore ranks decide which spells you know.'],
];
const SYSTEMS: [string, string][] = [
  ['Spotting', 'Your best Perception (WSD, minus helmet penalties) sets how far away you notice a threat. Higher Perception also reveals more about it: difficulty at +15, group type at +35, names and levels at +60, full detail at +90.'],
  ['Slipping away', 'The chance to avoid an encounter grows with distance and with group Stealth (SWI, minus armor penalties) compared to the foes\' awareness. Stealth also helps when fleeing a fight.'],
  ['Foraging', 'Each living member eats one ration a day. Press F to forage (a quarter of a day): the roll uses Nature (WSD) plus half Hunting (WIT), helped by party members and the terrain. A find yields 1d4-1 rations, plus more for high Nature/Hunting.'],
  ['Rolls', 'Most rolls are an open-ended d100 plus a bonus. Each +10 of bonus is worth about 10 percentage points. Stats run from -20 to +35 at creation; kin and skill ranks add to them.'],
];
export function statsGuide(): HTMLElement {
  return h('details', { class: 'card', style: { marginTop: '8px' }, open: true },
    h('summary', { style: { cursor: 'pointer', fontWeight: '600', color: 'var(--gold)' } }, 'Know your statistics'),
    h('div', { class: 'grid g3', style: { marginTop: '8px' } }, STATS.map((s) => h('div', { class: 'card' }, h('b', null, `${s.name} `), h('span', { class: 'dim small' }, `(${s.abbr})`), h('div', { class: 'small dim' }, s.what), h('ul', { class: 'small', style: { margin: '4px 0 0', paddingLeft: '16px' } }, s.impact.map((i) => h('li', null, i)))))),
    h('h3', { style: { marginTop: '10px' } }, 'What they feed'), h('div', { class: 'grid g2' }, DERIVED.map(([k, v]) => h('div', { class: 'small' }, h('b', null, `${k}: `), v))),
    h('h3', { style: { marginTop: '10px' } }, 'On the road'), h('div', { class: 'grid g2' }, SYSTEMS.map(([k, v]) => h('div', { class: 'small' }, h('b', null, `${k}: `), v))));
}
