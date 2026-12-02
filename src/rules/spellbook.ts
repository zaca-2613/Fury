import type { DamageType, SaveId } from '../content/types';

/** Spell effects the engine implements (hand-coded from the SRD spell descriptions). Spells not listed here are in the data but are not offered in play. */
export type Range = 'self' | 'touch' | 'close' | 'medium' | 'long';
export type Stat = 'ac' | 'atk' | 'dmg' | 'fort' | 'ref' | 'will' | 'saves' | 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha' | 'speed' | 'temphp' | 'miss' | 'dr' | 'natural' | 'deflect';
export type CondId = 'sleep' | 'held' | 'dazed' | 'stunned' | 'slowed' | 'hasted' | 'frightened' | 'shaken' | 'blind' | 'entangled' | 'nauseated' | 'prone' | 'confused' | 'staggered' | 'deaf' | 'charmed';
export type Eff =
  | { k: 'dmg'; dice: (cl: number) => string; type: DamageType; rng: Range; atk?: 'ranged' | 'melee'; save?: SaveId; half?: boolean; area?: number | 'line' | 'cone'; bolts?: (cl: number) => number; rays?: (cl: number) => number; vsUndeadX2?: boolean; vampiric?: boolean; cond?: { cond: CondId; rounds: number; save?: SaveId }; hdMax?: number }
  | { k: 'heal'; dice: (cl: number) => string; rng: Range; mass?: boolean; hurtsUndead?: boolean; per?: number }
  | { k: 'buff'; stat: Stat; amount: (cl: number) => number; rounds: (cl: number) => number; who: 'self' | 'ally' | 'allies'; also?: { stat: Stat; amount: (cl: number) => number }[] }
  | { k: 'debuff'; stat: Stat; amount: (cl: number) => number; rounds: (cl: number) => number; rng: Range; save?: SaveId; area?: number; atk?: 'ranged' }
  | { k: 'cond'; cond: CondId; rounds: (cl: number) => number; rng: Range; save?: SaveId; area?: number | 'cone'; hd?: (cl: number) => number; atk?: 'ranged' | 'melee'; allies?: boolean }
  | { k: 'kill'; rng: Range; save: SaveId; dice: (cl: number) => string; hdMax?: number; atk?: 'ranged' | 'melee' }
  | { k: 'util'; tag: string; value?: number; combat?: boolean };
export const SPELLBOOK: Record<string, Eff> = {};
const lv = (per: number, max: number, min = 1) => (cl: number) => Math.max(min, Math.min(max, Math.floor(cl / per)));
const perLevel = (die: string, max: number) => (cl: number) => `${Math.max(1, Math.min(max, cl))}${die}`;
const R = (n: number) => () => n; const mins = (n = 1) => (cl: number) => Math.min(60, 10 * n * cl); const hrs = (n = 1) => (cl: number) => Math.min(120, 600 * n * cl);
const dmg = (id: string, dice: (cl: number) => string, type: DamageType, o: Partial<Extract<Eff, { k: 'dmg' }>> & { rng: Range }) => { SPELLBOOK[id] = { k: 'dmg', dice, type, ...o } as Eff; };
const heal = (id: string, dice: (cl: number) => string, o: Partial<Extract<Eff, { k: 'heal' }>> = {}) => { SPELLBOOK[id] = { k: 'heal', dice, rng: 'touch', hurtsUndead: true, ...o }; };
const buff = (id: string, stat: Stat, amount: (cl: number) => number, rounds: (cl: number) => number, who: 'self' | 'ally' | 'allies' = 'ally', also?: { stat: Stat; amount: (cl: number) => number }[]) => { SPELLBOOK[id] = { k: 'buff', stat, amount, rounds, who, also }; };
const deb = (id: string, stat: Stat, amount: (cl: number) => number, rounds: (cl: number) => number, o: Partial<Extract<Eff, { k: 'debuff' }>> = {}) => { SPELLBOOK[id] = { k: 'debuff', stat, amount, rounds, rng: 'close', ...o }; };
const cond = (id: string, c: CondId, rounds: (cl: number) => number, o: Partial<Extract<Eff, { k: 'cond' }>> = {}) => { SPELLBOOK[id] = { k: 'cond', cond: c, rounds, rng: 'close', ...o }; };
const util = (id: string, tag: string, value = 0, combat = false) => { SPELLBOOK[id] = { k: 'util', tag, value, combat }; };

// ---- 0 level ----
SPELLBOOK.ray_of_frost = { k: 'dmg', dice: () => '1d3', type: 'cold', rng: 'close', atk: 'ranged' };
SPELLBOOK.acid_splash = { k: 'dmg', dice: () => '1d3', type: 'acid', rng: 'close', atk: 'ranged' };
SPELLBOOK.inflict_minor_wounds = { k: 'dmg', dice: () => '1', type: 'negative', rng: 'touch', atk: 'melee', save: 'will', half: false };
heal('cure_minor_wounds', () => '1'); buff('resistance', 'saves', R(1), mins(), 'ally'); buff('guidance', 'atk', R(1), R(10), 'ally'); buff('virtue', 'temphp', R(1), mins(), 'ally');
cond('daze', 'dazed', R(1), { hd: R(4), save: 'will' }); cond('flare', 'dazed', R(1), { save: 'fort', rng: 'close' }); util('light', 'light', 1); util('detect_magic', 'detect_magic', 1); util('create_water', 'water', 0);
// ---- 1st ----
SPELLBOOK.magic_missile = { k: 'dmg', dice: () => '1d4+1', type: 'force', rng: 'medium', bolts: (cl) => Math.min(5, 1 + Math.floor((cl - 1) / 2)) };
dmg('burning_hands', (cl) => perLevel('d4', 5)(cl), 'fire', { rng: 'self', area: 'cone', save: 'ref', half: true });
dmg('shocking_grasp', (cl) => perLevel('d6', 5)(cl), 'electricity', { rng: 'touch', atk: 'melee' });
dmg('chill_touch', () => '1d6', 'negative', { rng: 'touch', atk: 'melee', save: 'fort', cond: undefined });
dmg('produce_flame', (cl) => `1d6+${Math.min(5, cl)}`, 'fire', { rng: 'touch', atk: 'melee' });
dmg('cause_fear', () => '0', 'negative', { rng: 'close' }); SPELLBOOK.cause_fear = { k: 'cond', cond: 'frightened', rounds: (cl) => Math.max(1, Math.min(6, cl)), rng: 'close', save: 'will', hd: R(5) };
cond('sleep', 'sleep', mins(), { area: 2, hd: R(4) }); cond('color_spray', 'stunned', R(2), { area: 'cone', hd: R(5) }); cond('charm_person', 'charmed', hrs(), { save: 'will', hd: R(99) });
cond('hideous_laughter', 'prone', (cl) => Math.max(1, cl), { save: 'will', hd: R(99) });
cond('grease', 'prone', R(2), { area: 1, save: 'ref', rng: 'close' }); cond('entangle', 'entangled', mins(), { area: 3, save: 'ref', rng: 'close' }); SPELLBOOK.command = { k: 'cond', cond: 'dazed', rounds: R(1), rng: 'close', save: 'will' };
buff('mage_armor', 'ac', R(4), hrs(), 'ally'); buff('shield', 'ac', R(4), mins(), 'self'); buff('protection_from_evil', 'ac', R(2), mins(), 'ally', [{ stat: 'saves', amount: R(2) }]);
buff('true_strike', 'atk', R(20), R(1), 'self'); buff('enlarge_person', 'str', R(2), mins(), 'ally', [{ stat: 'dex', amount: R(-2) }]); buff('expeditious_retreat', 'speed', R(30), mins(), 'self'); buff('longstrider', 'speed', R(10), hrs(), 'self');
buff('bless', 'atk', R(1), mins(50), 'allies', [{ stat: 'saves', amount: R(0) }]); buff('divine_favor', 'atk', lv(3, 3), R(10), 'self', [{ stat: 'dmg', amount: lv(3, 3) }]); buff('shield_of_faith', 'deflect', (cl) => 2 + Math.min(3, Math.floor(cl / 6)), mins(), 'ally');
buff('magic_weapon', 'atk', R(1), mins(), 'ally', [{ stat: 'dmg', amount: R(1) }]); buff('magic_fang', 'atk', R(1), mins(), 'ally', [{ stat: 'dmg', amount: R(1) }]); buff('barkskin', 'natural', (cl) => 2 + Math.min(3, Math.floor((cl - 3) / 3)), hrs(), 'ally');
buff('jump', 'speed', R(0), mins(), 'ally'); buff('endure_elements', 'saves', R(0), hrs(), 'ally');
deb('ray_of_enfeeblement', 'str', (cl) => -(4 + Math.floor(cl / 2)), mins(), { atk: 'ranged' }); deb('bane', 'atk', R(-1), mins(50), { area: 10 }); deb('doom', 'atk', R(-2), mins(), { save: 'will' });
heal('cure_light_wounds', (cl) => `1d8+${Math.min(5, cl)}`); dmg('inflict_light_wounds', (cl) => `1d8+${Math.min(5, cl)}`, 'negative', { rng: 'touch', atk: 'melee', save: 'will', half: true });
SPELLBOOK.goodberry = { k: 'util', tag: 'food', value: 2 }; util('remove_fear', 'cleanse'); util('detect_evil', 'detect_life', 1); util('detect_animals_or_plants', 'detect_life', 1);
// ---- 2nd ----
SPELLBOOK.scorching_ray = { k: 'dmg', dice: () => '4d6', type: 'fire', rng: 'close', atk: 'ranged', rays: (cl) => (cl >= 11 ? 3 : cl >= 7 ? 2 : 1) };
dmg('acid_arrow', () => '2d4', 'acid', { rng: 'long', atk: 'ranged' }); dmg('shatter', (cl) => perLevel('d6', 10)(cl), 'sonic', { rng: 'close', save: 'will', half: false });
dmg('sound_burst', () => '1d8', 'sonic', { rng: 'close', area: 2, save: 'fort', half: false, cond: { cond: 'stunned', rounds: 1, save: 'fort' } });
cond('web', 'entangled', mins(10), { area: 3, save: 'ref', rng: 'medium' }); cond('hold_person', 'held', (cl) => Math.max(1, cl), { save: 'will', hd: R(99) }); cond('blindness_deafness', 'blind', mins(), { save: 'fort', hd: R(99) });
cond('glitterdust', 'blind', (cl) => Math.max(1, cl), { area: 2, save: 'will', rng: 'medium' }); cond('daze_monster', 'dazed', R(1), { hd: R(6), save: 'will', rng: 'medium' }); cond('scare', 'frightened', (cl) => Math.max(1, cl), { save: 'will', hd: R(5) });
SPELLBOOK.touch_of_idiocy = { k: 'debuff', stat: 'int', amount: () => -4, rounds: mins(), rng: 'touch', atk: 'ranged' };
buff('blur', 'miss', R(20), mins(), 'ally'); buff('bull_s_strength', 'str', R(4), mins(), 'ally'); buff('cat_s_grace', 'dex', R(4), mins(), 'ally'); buff('bear_s_endurance', 'con', R(4), mins(), 'ally'); buff('eagle_s_splendor', 'cha', R(4), mins(), 'ally');
buff('owl_s_wisdom', 'wis', R(4), mins(), 'ally'); buff('fox_s_cunning', 'int', R(4), mins(), 'ally'); buff('aid', 'atk', R(1), mins(), 'ally', [{ stat: 'temphp', amount: () => 5 }]); buff('resist_energy', 'saves', R(0), mins(10), 'ally'); buff('invisibility', 'miss', R(50), mins(), 'ally');
buff('spiritual_weapon', 'atk', R(2), R(6), 'self', [{ stat: 'dmg', amount: R(2) }]); buff('false_life', 'temphp', (cl) => 8 + Math.min(10, cl), hrs(), 'self'); buff('bless_weapon', 'atk', R(1), mins(), 'ally'); buff('restoration_lesser', 'saves', R(0), R(1), 'ally');
heal('cure_moderate_wounds', (cl) => `2d8+${Math.min(10, cl)}`); dmg('inflict_moderate_wounds', (cl) => `2d8+${Math.min(10, cl)}`, 'negative', { rng: 'touch', atk: 'melee', save: 'will', half: true });
util('find_traps', 'find_traps', 1); util('locate_object', 'detect_magic', 2); util('detect_thoughts', 'detect_life', 1); util('see_invisibility', 'light', 1); util('darkvision', 'light', 1); util('pass_without_trace', 'stealth', 10);
// ---- 3rd ----
dmg('fireball', (cl) => perLevel('d6', 10)(cl), 'fire', { rng: 'long', area: 4, save: 'ref', half: true }); dmg('lightning_bolt', (cl) => perLevel('d6', 10)(cl), 'electricity', { rng: 'long', area: 'line', save: 'ref', half: true });
dmg('vampiric_touch', (cl) => `${Math.max(1, Math.min(10, Math.floor(cl / 2)))}d6`, 'negative', { rng: 'touch', atk: 'melee', vampiric: true }); dmg('searing_light', (cl) => `${Math.max(1, Math.min(5, Math.floor(cl / 2)))}d8`, 'positive', { rng: 'medium', atk: 'ranged', vsUndeadX2: true });
dmg('call_lightning', () => '3d6', 'electricity', { rng: 'long', save: 'ref', half: true }); dmg('flame_arrow', () => '4d6', 'fire', { rng: 'close', atk: 'ranged' });
cond('stinking_cloud', 'nauseated', (cl) => 1 + Math.max(0, cl) * 0 + 1, { area: 3, save: 'fort', rng: 'medium' }); cond('deep_slumber', 'sleep', mins(), { area: 2, hd: R(10), rng: 'close', save: 'will' }); cond('slow', 'slowed', (cl) => Math.max(1, cl), { area: 3, save: 'will', rng: 'close' });
buff('haste', 'atk', R(1), (cl) => Math.max(1, cl), 'allies', [{ stat: 'ac', amount: R(1) }, { stat: 'ref', amount: R(1) }, { stat: 'speed', amount: R(30) }]); buff('prayer', 'atk', R(1), (cl) => Math.max(1, cl), 'allies', [{ stat: 'dmg', amount: R(1) }, { stat: 'saves', amount: R(1) }]);
buff('displacement', 'miss', R(50), (cl) => Math.max(1, cl), 'ally'); buff('magic_circle_against_evil', 'ac', R(2), mins(10), 'allies', [{ stat: 'saves', amount: R(2) }]); buff('magic_weapon_greater', 'atk', lv(4, 5), hrs(), 'ally', [{ stat: 'dmg', amount: lv(4, 5) }]);
buff('fly', 'speed', R(30), mins(), 'ally'); buff('heroism', 'atk', R(2), mins(10), 'ally', [{ stat: 'saves', amount: R(2) }]); buff('protection_from_energy', 'saves', R(0), mins(10), 'ally'); buff('invisibility_sphere', 'miss', R(50), mins(), 'allies');
heal('cure_serious_wounds', (cl) => `3d8+${Math.min(15, cl)}`); dmg('inflict_serious_wounds', (cl) => `3d8+${Math.min(15, cl)}`, 'negative', { rng: 'touch', atk: 'melee', save: 'will', half: true });
util('create_food_and_water', 'food', 3); util('clairaudience_clairvoyance', 'reveal', 6); util('daylight', 'light', 1); util('speak_with_dead', 'none'); util('locate_creature', 'detect_life', 3); util('remove_curse', 'cleanse'); util('remove_disease', 'cleanse'); util('neutralize_poison', 'cleanse'); util('dispel_magic', 'cleanse');
// ---- 4th ----
dmg('ice_storm', () => '5d6', 'cold', { rng: 'long', area: 4 }); dmg('wall_of_fire', (cl) => `2d6+${Math.min(20, cl)}`, 'fire', { rng: 'medium', area: 'line', save: 'ref', half: true }); dmg('flame_strike', (cl) => perLevel('d6', 15)(cl), 'fire', { rng: 'medium', area: 2, save: 'ref', half: true });
dmg('shout', () => '5d6', 'sonic', { rng: 'close', area: 'cone', save: 'fort', half: true });
cond('confusion', 'confused', (cl) => Math.max(1, cl), { area: 3, save: 'will', rng: 'medium' }); cond('fear', 'frightened', (cl) => Math.max(1, cl), { area: 'cone', save: 'will' }); cond('charm_monster', 'charmed', hrs(), { save: 'will', hd: R(99) }); cond('rainbow_pattern', 'dazed', (cl) => Math.max(1, cl), { area: 4, hd: R(24), save: 'will' });
SPELLBOOK.phantasmal_killer = { k: 'kill', rng: 'medium', save: 'will', dice: () => '3d6', hdMax: 99 };
buff('stoneskin', 'dr', R(10), hrs(), 'ally'); buff('divine_power', 'atk', lv(3, 6, 1), (cl) => Math.max(1, cl), 'self', [{ stat: 'dmg', amount: R(6) }, { stat: 'str', amount: R(6) }, { stat: 'temphp', amount: (cl) => cl }]); buff('freedom_of_movement', 'saves', R(0), mins(10), 'ally'); buff('invisibility_greater', 'miss', R(50), (cl) => Math.max(1, cl), 'ally');
heal('cure_critical_wounds', (cl) => `4d8+${Math.min(20, cl)}`); dmg('inflict_critical_wounds', (cl) => `4d8+${Math.min(20, cl)}`, 'negative', { rng: 'touch', atk: 'melee', save: 'will', half: true });
util('scrying', 'reveal', 12); util('restoration', 'cleanse'); util('death_ward', 'none'); util('dimension_door', 'none');
// ---- 5th and up ----
dmg('cone_of_cold', (cl) => perLevel('d6', 15)(cl), 'cold', { rng: 'self', area: 'cone', save: 'ref', half: true }); dmg('chain_lightning', (cl) => perLevel('d6', 15)(cl), 'electricity', { rng: 'long', area: 3, save: 'ref', half: true });
dmg('disintegrate', (cl) => `${Math.min(40, 2 * cl)}d6`, 'force', { rng: 'medium', atk: 'ranged', save: 'fort', half: false }); dmg('meteor_swarm', () => '8d6+6d6', 'fire', { rng: 'long', area: 4, save: 'ref', half: true });
dmg('harm', (cl) => `${Math.min(150, 10 * cl)}`, 'negative', { rng: 'touch', atk: 'melee', save: 'will', half: true });
dmg('polar_ray', (cl) => perLevel('d6', 25)(cl), 'cold', { rng: 'close', atk: 'ranged' }); dmg('sunbeam', () => '4d6', 'positive', { rng: 'long', area: 'line', save: 'ref', half: true, vsUndeadX2: true });
dmg('fire_storm', (cl) => perLevel('d6', 20)(cl), 'fire', { rng: 'medium', area: 4, save: 'ref', half: true }); dmg('earthquake', () => '5d6', 'physical', { rng: 'long', area: 4, save: 'ref', half: true });
dmg('acid_fog', () => '2d6', 'acid', { rng: 'medium', area: 3 }); dmg('cloudkill', () => '1d4', 'acid', { rng: 'medium', area: 3, save: 'fort', half: false });
cond('hold_monster', 'held', (cl) => Math.max(1, cl), { save: 'will', hd: R(99) }); cond('hold_person_mass', 'held', (cl) => Math.max(1, cl), { area: 4, save: 'will', hd: R(99), rng: 'medium' }); cond('feeblemind', 'dazed', R(5), { save: 'will', hd: R(99), rng: 'medium' }); cond('dominate_person', 'charmed', hrs(), { save: 'will', hd: R(99) });
cond('power_word_stun', 'stunned', R(3), { hd: R(99), rng: 'close' }); cond('prismatic_spray', 'blind', R(3), { area: 'cone', save: 'will', hd: R(99) }); cond('symbol_of_stunning', 'stunned', R(2), { area: 4, hd: R(150), rng: 'medium' }); cond('charm_monster_mass', 'charmed', hrs(), { area: 4, save: 'will', hd: R(99), rng: 'close' });
SPELLBOOK.finger_of_death = { k: 'kill', rng: 'close', save: 'fort', dice: (cl) => `3d6+${cl}` }; SPELLBOOK.slay_living = { k: 'kill', rng: 'touch', save: 'fort', dice: (cl) => `3d6+${cl}`, atk: 'melee' }; SPELLBOOK.destruction = { k: 'kill', rng: 'close', save: 'fort', dice: () => '10d6' };

heal('cure_light_wounds_mass', (cl) => `1d8+${Math.min(25, cl)}`, { mass: true, rng: 'close' }); heal('cure_moderate_wounds_mass', (cl) => `2d8+${Math.min(30, cl)}`, { mass: true, rng: 'close' }); heal('cure_serious_wounds_mass', (cl) => `3d8+${Math.min(35, cl)}`, { mass: true, rng: 'close' }); heal('cure_critical_wounds_mass', (cl) => `4d8+${Math.min(40, cl)}`, { mass: true, rng: 'close' });
heal('heal', (cl) => `${Math.min(150, 10 * cl)}`, { rng: 'touch' }); heal('heal_mass', (cl) => `${Math.min(250, 10 * cl)}`, { mass: true, rng: 'close' });
buff('heroes_feast', 'atk', R(1), hrs(), 'allies', [{ stat: 'saves', amount: R(1) }, { stat: 'temphp', amount: R(8) }]); buff('righteous_might', 'str', R(4), (cl) => Math.max(1, cl), 'self', [{ stat: 'natural', amount: R(4) }]); buff('mind_fog', 'saves', R(0), mins(), 'allies'); buff('overland_flight', 'speed', R(40), hrs(), 'ally');
buff('mage_s_sword', 'atk', R(4), R(10), 'self', [{ stat: 'dmg', amount: R(6) }]); buff('mirror_image', 'miss', R(30), mins(), 'self'); buff('globe_of_invulnerability', 'ac', R(4), (cl) => Math.max(1, cl), 'ally'); buff('mislead', 'miss', R(50), (cl) => Math.max(1, cl), 'self'); buff('spell_turning', 'saves', R(4), (cl) => Math.max(1, cl), 'self');
buff('shield_of_law', 'ac', R(4), (cl) => Math.max(1, cl), 'allies', [{ stat: 'saves', amount: R(4) }]); buff('holy_aura', 'ac', R(4), (cl) => Math.max(1, cl), 'allies', [{ stat: 'saves', amount: R(4) }]); buff('prismatic_sphere', 'ac', R(6), (cl) => Math.max(1, cl), 'self');
util('commune_with_nature', 'reveal', 20); util('find_the_path', 'quest'); util('legend_lore', 'quest'); util('contact_other_plane', 'none'); util('true_seeing', 'light', 1); util('raise_dead', 'raise'); util('resurrection', 'raise'); util('true_resurrection', 'raise'); util('reincarnate', 'raise'); util('teleport', 'none'); util('discern_location', 'reveal', 30);

/** Short mechanical line for the spell as implemented. */
export function effectLine(e: Eff): string {
  switch (e.k) {
    case 'dmg': return `${e.bolts ? 'auto-hit bolts' : e.dice(10)}@CL10 ${e.type} damage${e.area ? ' (area)' : ''}${e.save ? `, ${e.save} save${e.half ? ' half' : ''}` : ''}`;
    case 'heal': return `heals ${e.dice(10)}@CL10${e.mass ? ' (all allies)' : ''}`;
    case 'buff': return `${e.stat} ${e.amount(10) >= 0 ? '+' : ''}${e.amount(10)}${e.also?.length ? ' and more' : ''}`;
    case 'debuff': return `${e.stat} ${e.amount(10)}${e.save ? `, ${e.save} save` : ''}`;
    case 'cond': return `${e.cond}${e.save ? `, ${e.save} save` : ''}${e.area ? ' (area)' : ''}`;
    case 'kill': return `${e.save} save or die; else ${e.dice(10)}@CL10 damage`;
    case 'util': return `map: ${e.tag}`;
  }
}

// mass versions of the ability buffs affect the whole party
for (const [id, base] of [['bull_s_strength_mass', 'bull_s_strength'], ['cat_s_grace_mass', 'cat_s_grace'], ['bear_s_endurance_mass', 'bear_s_endurance'], ['eagle_s_splendor_mass', 'eagle_s_splendor'], ['owl_s_wisdom_mass', 'owl_s_wisdom'], ['fox_s_cunning_mass', 'fox_s_cunning'], ['invisibility_mass', 'invisibility']]) { const b = SPELLBOOK[base]; if (b?.k === 'buff') SPELLBOOK[id] = { ...b, who: 'allies' }; }
