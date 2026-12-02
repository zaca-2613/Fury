import { h } from './dom';

const STATS: { abbr: string; name: string; what: string; impact: string[] }[] = [
  { abbr: 'STR', name: 'Strength', what: 'Muscle and raw power.', impact: ['Melee attack and damage rolls (1.5x damage with a two-handed weapon).', 'Climb, Jump and Swim.', 'Thrown weapons and composite bows.'] },
  { abbr: 'DEX', name: 'Dexterity', what: 'Agility, reflexes and balance.', impact: ['Armor Class, limited by how heavy your armor is.', 'Ranged attacks, Reflex saves and initiative.', 'Hide, Move Silently, Tumble: how well the group sneaks decides whether you slip past an encounter.'] },
  { abbr: 'CON', name: 'Constitution', what: 'Health and stamina.', impact: ['Hit points: your modifier is added every level.', 'Fortitude saves against poison, disease and paralysis.', 'Concentration checks when casting under attack.'] },
  { abbr: 'INT', name: 'Intelligence', what: 'Reasoning and learning.', impact: ['Skill points each level.', 'Wizard spell save DCs and bonus spells.'] },
  { abbr: 'WIS', name: 'Wisdom', what: 'Awareness, intuition and willpower.', impact: ['Spot, Listen and Survival: how far away you notice an encounter, how much you can tell about it, and how well you forage.', 'Will saves against fear and mind magic.', 'Cleric, druid, paladin and ranger spells.'] },
  { abbr: 'CHA', name: 'Charisma', what: 'Presence and force of personality.', impact: ['Diplomacy, Bluff and Intimidate in quests.', 'Sorcerer and bard spells; paladin smite and lay on hands; turning undead.'] },
];
const DERIVED: [string, string][] = [
  ['HP', 'Hit points: one hit die per level plus Constitution. At 0 or below you fall; at -10 you die. Between 0 and -10 you bleed 1 HP a round unless stabilized or healed.'],
  ['AC', 'Armor Class: 10 + armor + shield + Dex (capped by armor) + other bonuses. An attack must roll d20 + attack bonus at least equal to it. Touch AC ignores armor; flat-footed AC ignores Dex.'],
  ['BAB / Attack', 'Base attack bonus from your class, plus Str (or Dex for ranged), plus weapon enchantment. Every 5 points of BAB gives an extra attack in a full attack.'],
  ['Saves', 'Fortitude, Reflex and Will: d20 + save bonus against the DC of a spell or special attack.'],
  ['Spell slots', 'Spells per day by spell level. Wizards, clerics, druids, paladins and rangers prepare their spells; sorcerers and bards know a few and cast them freely. Resting restores slots.'],
];
const SYSTEMS: [string, string][] = [
  ['Spotting', 'Your best Spot or Listen modifier sets how far away you notice a threat. A higher modifier also reveals more about it: difficulty at +5, group type at +10, names and challenge ratings at +18, full detail at +26.'],
  ['Slipping away', 'The chance to avoid an encounter is an opposed check: your group\'s Hide and Move Silently against the foes\' Spot and Listen, easier from farther away. Armor check penalties count.'],
  ['Foraging', 'Each living member eats one ration a day. Press F to forage (a quarter of a day): a Survival check against DC 10, adjusted by terrain, yields 1d4-1 rations plus one for every 5 over the DC.'],
  ['Challenge ratings', 'Each +2 in CR doubles a creature\'s power, as in the SRD. The party sees an Encounter Level (EL) compared with its own strength: Easy, Even, Hard, Deadly.'],
  ['Combat', 'Each turn you get a move and a standard action (or one full-round action). A full attack uses every attack you have and needs you to stand still. Leaving an enemy\'s reach provokes an attack of opportunity; a 5-foot step does not. Flanking gives +2 and lets rogues sneak attack.'],
  ['Rolls', 'Almost everything is d20 + modifier against a target number. A natural 20 always hits, a natural 1 always misses.'],
];
export function statsGuide(): HTMLElement {
  return h('details', { class: 'card', style: { marginTop: '8px' }, open: true },
    h('summary', { style: { cursor: 'pointer', fontWeight: '600', color: 'var(--gold)' } }, 'Know your statistics'),
    h('div', { class: 'grid g3', style: { marginTop: '8px' } }, STATS.map((s) => h('div', { class: 'card' }, h('b', null, `${s.name} `), h('span', { class: 'dim small' }, `(${s.abbr})`), h('div', { class: 'small dim' }, s.what), h('ul', { class: 'small', style: { margin: '4px 0 0', paddingLeft: '16px' } }, s.impact.map((i) => h('li', null, i)))))),
    h('h3', { style: { marginTop: '10px' } }, 'What they feed'), h('div', { class: 'grid g2' }, DERIVED.map(([k, v]) => h('div', { class: 'small' }, h('b', null, `${k}: `), v))),
    h('h3', { style: { marginTop: '10px' } }, 'On the road and in battle'), h('div', { class: 'grid g2' }, SYSTEMS.map(([k, v]) => h('div', { class: 'small' }, h('b', null, `${k}: `), v))));
}
