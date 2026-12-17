"""Special abilities (weapons, armor, shields) and activated items (wands, staffs, rods) from the SRD 3.5 magic item chapters.
Prices, caster levels and random-generation weights come from the SRD tables (parsed from the Markdown conversion); the game effects are described as data (`fx`) that src/rules/specials.ts and combat.ts interpret.
Scrolls are not listed: any implemented spell can be scribed (price = spell level x caster level x 25 gp), so they are generated from the spell list."""
import re, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import common

IV = 'magic-items/magic-items-iv-scrolls-staffs-and-wands.md'
III = 'magic-items/magic-items-iii-potions-rings-and-rods.md'
II = 'magic-items/magic-items-ii-armor-and-weapons.md'

def sid(n): return re.sub(r'[^a-z0-9]+', '_', n.lower()).strip('_')
def width(cell):
    c = cell.replace('-', '-').strip()
    if c in ('', '-'): return 0
    m = re.match(r'^(\d+)\s*-\s*(\d+)$', c)
    if m: return int(m.group(2)) - int(m.group(1)) + 1
    return 1 if re.match(r'^\d+$', c) else 0
def ordinal(n): return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"
def gp(s): return int(re.sub(r'[^0-9]', '', s.split('gp')[0]) or 0)
def table(rel, caption):
    for kind, *rest in common.blocks(rel):
        if kind == 't' and rest[0]['caption'].startswith(caption): return rest[0]['rows']
    raise KeyError(caption)

# ---------------------------------------------------------------- weapon and armor special abilities
E = lambda t, dice, burst=None: {'t': 'energy', 'type': t, 'dice': dice, **({'burst': burst} if burst else {})}
# Balance pass (tools/items-balance.ts): bursts, keen, thundering, mighty cleaving, defending and distance are priced at half-bonus steps below their SRD price because they add less than the same
# bonus as plain enchantment; vicious costs more (its extra 2d6 is strong even after the wielder's 1d6 backlash).
# Rod of wonder is priced at 4,500 gp instead of 12,000: in paired battles it does nothing useful on average.
# Armor: fortification, spell resistance, energy resistance and arrow deflection are priced well below the SRD figures (energy resistance at about a third): in paired battles they
# help less than the same gold spent on plain armor enchantment, because they only matter against some foes. Invulnerability (DR 5/magic) did more than +3 plain armor and costs +4.
# id, name, applies, eq, melee weights (minor, medium, major), ranged weights, dtype restriction, group, fx, text
WEAPON = [
 ('flaming', 'Flaming', 'weapon', 1, (10, 7, 3), (15, 12, 4), None, 'fire', E('fire', '1d6'), '+1d6 fire damage on a hit.'),
 ('frost', 'Frost', 'weapon', 1, (10, 7, 3), (15, 12, 4), None, 'cold', E('cold', '1d6'), '+1d6 cold damage on a hit.'),
 ('shock', 'Shock', 'weapon', 1, (10, 7, 3), (15, 12, 4), None, 'electricity', E('electricity', '1d6'), '+1d6 electricity damage on a hit.'),
 ('flaming_burst', 'Flaming burst', 'weapon', 1.5, (0, 3, 5), (0, 5, 10), None, 'fire', E('fire', '1d6', '1d10'), '+1d6 fire damage on a hit; a critical hit adds 1d10 (x3: 2d10, x4: 3d10) more.'),
 ('icy_burst', 'Icy burst', 'weapon', 1.5, (0, 3, 5), (0, 5, 10), None, 'cold', E('cold', '1d6', '1d10'), '+1d6 cold damage on a hit; a critical hit adds 1d10 (x3: 2d10, x4: 3d10) more.'),
 ('shocking_burst', 'Shocking burst', 'weapon', 1.5, (0, 3, 5), (0, 5, 10), None, 'electricity', E('electricity', '1d6', '1d10'), '+1d6 electricity damage on a hit; a critical hit adds 1d10 (x3: 2d10, x4: 3d10) more.'),
 ('thundering', 'Thundering', 'weapon', 0.5, (4, 2, 4), (6, 4, 2), None, 'thunder', {'t': 'thundering'}, 'A critical hit adds 1d8 sonic damage (x3: 2d8, x4: 3d8) and the target must save (Fort DC 14) or be deafened.'),
 ('keen', 'Keen', 'melee', 0.5, (11, 6, 0), (0, 0, 0), ['S', 'P'], 'keen', {'t': 'keen'}, 'Doubles the threat range. Piercing or slashing weapons only.'),
 ('holy', 'Holy', 'weapon', 2, (0, 3, 5), (0, 3, 5), None, 'moral', {'t': 'align', 'as': 'good', 'vs': 'evil', 'dice': '2d6'}, 'Good-aligned (beats DR/good): +2d6 damage against evil creatures.'),
 ('unholy', 'Unholy', 'weapon', 2, (0, 3, 5), (0, 3, 5), None, 'moral', {'t': 'align', 'as': 'evil', 'vs': 'good', 'dice': '2d6'}, 'Evil-aligned (beats DR/evil): +2d6 damage against good creatures.'),
 ('axiomatic', 'Axiomatic', 'weapon', 2, (0, 3, 5), (0, 3, 5), None, 'ethic', {'t': 'align', 'as': 'lawful', 'vs': 'chaotic', 'dice': '2d6'}, 'Lawful-aligned (beats DR/lawful): +2d6 damage against chaotic creatures.'),
 ('anarchic', 'Anarchic', 'weapon', 2, (0, 3, 5), (0, 3, 5), None, 'ethic', {'t': 'align', 'as': 'chaotic', 'vs': 'lawful', 'dice': '2d6'}, 'Chaotic-aligned (beats DR/chaotic): +2d6 damage against lawful creatures.'),
 ('ghost_touch', 'Ghost touch', 'melee', 1, (9, 7, 3), (0, 0, 0), None, 'ghost', {'t': 'ghost'}, 'Damages incorporeal creatures normally (no 50% miss chance).'),
 ('defending', 'Defending', 'melee', 0.5, (7, 6, 0), (0, 0, 0), None, 'defending', {'t': 'defending'}, 'Moves some or all of its enhancement bonus into AC at the start of your turn (the game does it for you when two or more foes are on you or you are below 60% health).'),
 ('mighty_cleaving', 'Mighty cleaving', 'melee', 0.5, (7, 4, 2), (0, 0, 0), None, 'cleaving', {'t': 'cleaving'}, 'With the Cleave feat, one extra cleave per round.'),
 ('vicious', 'Vicious', 'melee', 1.5, (4, 4, 4), (0, 0, 0), None, 'vicious', {'t': 'vicious'}, '+2d6 damage to the target and 1d6 to the wielder on every hit.'),
 ('wounding', 'Wounding', 'weapon', 2, (0, 2, 4), (0, 0, 0), None, 'wounding', {'t': 'wounding'}, 'Each hit causes 1 point of Constitution damage from blood loss (the target bleeds for a point or more of hit points a round; immune: creatures not subject to critical hits).'),
 ('disruption', 'Disruption', 'melee', 2, (0, 3, 5), (0, 0, 0), ['B'], 'disruption', {'t': 'disruption', 'dc': 14}, 'Bludgeoning only. An undead creature that is hit must make a DC 14 Will save or be destroyed.'),
 ('speed', 'Speed', 'weapon', 3, (0, 0, 5), (0, 0, 5), None, 'speed', {'t': 'speed'}, 'One extra attack at full bonus when you make a full attack (does not stack with haste).'),
 ('brilliant_energy', 'Brilliant energy', 'weapon', 4, (0, 0, 3), (0, 0, 6), None, 'brilliant', {'t': 'brilliant'}, 'Ignores armor, shield and natural armor bonuses to AC. Cannot harm undead or constructs.'),
 ('vorpal', 'Vorpal', 'melee', 5, (0, 0, 2), (0, 0, 0), ['S'], 'vorpal', {'t': 'vorpal'}, 'Slashing only. A natural 20 that is confirmed as a critical severs the head: the target dies (not oozes, plants, undead or constructs).'),
 ('withering', 'Withering', 'melee', 0, (0, 0, 0), (0, 0, 0), None, 'withering', {'t': 'withering', 'dc': 17}, 'No hit point damage: a hit on touch drains 1d4 Strength and 1d4 Constitution (Fort DC 17 negates).'),
 ('distance', 'Distance', 'ranged', 0.5, (0, 0, 0), (13, 8, 4), None, 'distance', {'t': 'distance'}, 'Double range increment.'),
 ('seeking', 'Seeking', 'ranged', 1, (0, 0, 0), (10, 5, 2), None, 'seeking', {'t': 'seeking'}, 'Ignores miss chances from concealment (blur, displacement, invisibility).'),
]
# bane: (suffix, name, type, subtype)
BANES = [('aberration', 'Aberration', 'Aberration', None), ('animal', 'Animal', 'Animal', None), ('construct', 'Construct', 'Construct', None), ('dragon', 'Dragon', 'Dragon', None), ('elemental', 'Elemental', 'Elemental', None),
  ('fey', 'Fey', 'Fey', None), ('giant', 'Giant', 'Giant', None), ('magical_beast', 'Magical beast', 'Magical Beast', None), ('monstrous_humanoid', 'Monstrous humanoid', 'Monstrous Humanoid', None), ('ooze', 'Ooze', 'Ooze', None),
  ('plant', 'Plant', 'Plant', None), ('undead', 'Undead', 'Undead', None), ('vermin', 'Vermin', 'Vermin', None),
  ('humanoid_dwarf', 'Dwarf', 'Humanoid', 'dwarf'), ('humanoid_elf', 'Elf', 'Humanoid', 'elf'), ('humanoid_gnoll', 'Gnoll', 'Humanoid', 'gnoll'), ('humanoid_goblinoid', 'Goblinoid', 'Humanoid', 'goblinoid'), ('humanoid_human', 'Human', 'Humanoid', 'human'),
  ('humanoid_orc', 'Orc', 'Humanoid', 'orc'), ('humanoid_reptilian', 'Reptilian', 'Humanoid', 'reptilian'), ('outsider_evil', 'Evil outsider', 'Outsider', 'evil'), ('outsider_good', 'Good outsider', 'Outsider', 'good'),
  ('outsider_chaotic', 'Chaotic outsider', 'Outsider', 'chaotic'), ('outsider_lawful', 'Lawful outsider', 'Outsider', 'lawful'), ('outsider_fire', 'Fire outsider', 'Outsider', 'fire'), ('outsider_air', 'Air outsider', 'Outsider', 'air')]
BANE_W = ((10, 6, 3), (12, 8, 4))
ARMOR = []  # id, name, applies, eq, flat, weights (minor, medium, major), group, fx, text
def arm(i, n, ap, eq, flat, w, grp, fx, text): ARMOR.append((i, n, ap, eq, flat, w, grp, fx, text))
SK = {'slick': ('escape_artist', 'Escape Artist', 'Conjuration'), 'shadow': ('hide', 'Hide', ''), 'silent_moves': ('move_silently', 'Move Silently', '')}
for base, w5, w10, w15 in (('slick', (20, 3, 0), (1, 10, 3), (0, 0, 5)), ('shadow', (20, 3, 0), (1, 10, 3), (0, 0, 5)), ('silent_moves', (20, 3, 0), (1, 10, 3), (0, 0, 5))):
    sk, label, _ = SK[base]; nm = {'slick': 'Slick', 'shadow': 'Shadow', 'silent_moves': 'Silent moves'}[base]
    for sfx, bonus, flat, w in (('', 5, 3750, w5), ('_improved', 10, 15000, w10), ('_greater', 15, 33750, w15)):
        arm(base + sfx, nm + {'': '', '_improved': ', improved', '_greater': ', greater'}[sfx], 'armor', 0, flat, w, base, {'t': 'skill', 'skill': sk, 'bonus': bonus}, f'+{bonus} competence bonus on {label} checks.')
for el in ('acid', 'cold', 'electricity', 'fire', 'sonic'):
    for sfx, amt, flat, w, nm in (('', 10, 6000, (0, 5, 3), ''), ('_improved', 20, 14000, (0, 0, 5), ', improved'), ('_greater', 30, 22000, (0, 0, 1), ', greater')):
        arm(f'{el}_resistance{sfx}', f'{el.capitalize()} resistance{nm}', 'armorShield', 0, flat, w, f'res_{el}', {'t': 'resist', 'type': el, 'amount': amt}, f'Absorbs the first {amt} points of {el} damage from each attack.')
arm('fortification_light', 'Fortification, light', 'armorShield', 0.5, 0, (7, 3, 1), 'fortify', {'t': 'fortify', 'pct': 25}, '25% chance to turn a critical hit or sneak attack into normal damage.')
arm('fortification_moderate', 'Fortification, moderate', 'armorShield', 1.5, 0, (0, 5, 5), 'fortify', {'t': 'fortify', 'pct': 75}, '75% chance to turn a critical hit or sneak attack into normal damage.')
arm('fortification_heavy', 'Fortification, heavy', 'armorShield', 2.5, 0, (0, 0, 2), 'fortify', {'t': 'fortify', 'pct': 100}, 'Critical hits and sneak attacks do normal damage.')
for sr, eq, w in ((13, 1, (4, 2, 0)), (15, 1.5, (0, 5, 2)), (17, 2, (0, 0, 5)), (19, 2.5, (0, 0, 2))):
    arm(f'spell_resistance_{sr}', f'Spell resistance ({sr})', 'armorShield', eq, 0, w, 'sr', {'t': 'sr', 'sr': sr}, f'Spell resistance {sr} while worn.')
arm('invulnerability', 'Invulnerability', 'armor', 4, 0, (0, 5, 2), 'dr', {'t': 'dr', 'amount': 5, 'bypass': 'magic'}, 'Damage reduction 5/magic.')
arm('arrow_deflection', 'Arrow deflection', 'shield', 1.5, 0, (17, 10, 5), 'deflect', {'t': 'deflect'}, 'Once per round a ranged hit can be deflected (Reflex DC 20 + the missile\'s enhancement).')

def specials():
    out = []
    for i, n, ap, eq, wm, wr, dt, grp, fx, text in WEAPON:
        d = {'id': i, 'name': n, 'applies': ap, 'eq': eq, 'group': grp, 'w': {'melee': list(wm), 'ranged': list(wr)}, 'fx': fx, 'text': text}
        if dt: d['dtype'] = dt
        out.append(d)
    for suf, nm, ty, sub in BANES:
        wm = [round(x / len(BANES), 3) for x in BANE_W[0]]; wr = [round(x / len(BANES), 3) for x in BANE_W[1]]
        out.append({'id': 'bane_' + suf, 'name': f'{nm} bane', 'applies': 'weapon', 'eq': 1, 'group': 'bane', 'w': {'melee': wm, 'ranged': wr}, 'fx': {'t': 'bane', 'type': ty, **({'sub': sub} if sub else {})},
          'text': f'Against {nm.lower()}s: +2 on attack and damage rolls and +2d6 damage.'})
    for i, n, ap, eq, flat, w, grp, fx, text in ARMOR:
        d = {'id': i, 'name': n, 'applies': ap, 'eq': eq, 'group': grp, 'w': {'armor': list(w)}, 'fx': fx, 'text': text}
        if flat: d['flat'] = flat
        out.append(d)
    return out

# ---------------------------------------------------------------- wands, staffs, rods
WAND_ALIAS = {'greater_invisibility': 'invisibility_greater', 'cure_light_wounds': 'cure_light_wounds'}
def wands(spell_ids=None):
    out = []
    for r in table(IV, 'Table: Wands'):
        if len(r) != 5 or r[0] == 'Minor' or not r[4].endswith('gp') and 'gp' not in r[4]: continue
        w = [width(r[0]), width(r[1]), width(r[2])]
        if not any(w): continue
        name = re.sub(r'(?<=[a-z])\d$', '', r[3]).strip()
        if 'heightened' in name: continue
        m = re.match(r'^(.*?)\s*\((\d+)(?:st|nd|rd|th)\)$', name); cl = None
        if m: name, cl = m.group(1).strip(), int(m.group(2))
        spell = WAND_ALIAS.get(sid(name), sid(name)); price = gp(r[4])
        if cl is None:
            lvl = {375: 0, 750: 1, 4500: 2, 11250: 3, 21000: 4, 2250: 1}.get(price)
            if price == 375: lvl, cl = 0, 1
            elif price == 750: lvl, cl = 1, 1
            elif price == 4500: lvl, cl = 2, 3
            elif price == 11250: lvl, cl = 3, 5
            elif price == 21000: lvl, cl = 4, 7
            elif price == 26000 and spell == 'restoration': lvl, cl = 4, 7
            elif price == 33500: lvl, cl = 4, 7
            else: continue
        else:
            lvl = max(0, round(price / (750 * cl))) if price > 375 else 0
        if spell_ids is not None and spell not in spell_ids: continue
        out.append({'id': f'wand_{spell}' + (f'_cl{cl}' if m else ''), 'name': f'Wand of {name.lower()}' + (f' ({ordinal(cl)} level)' if m else ''), 'form': 'wand', 'spell': spell, 'level': lvl, 'cl': cl, 'price': price, 'charges': 50, 'w': w})
    return out

# staff: name -> (CL, [(spell, charges, level-override or None)], weapon, text)
STAFFS = {
 'Charming': (8, [('charm_person', 1), ('charm_monster', 2)]),
 'Fire': (8, [('burning_hands', 1), ('fireball', 1), ('wall_of_fire', 2)]),
 'Swarming insects': (9, [('summon_swarm', 1), ('insect_plague', 3)]),
 'Healing': (8, [('restoration_lesser', 1), ('cure_serious_wounds', 1), ('remove_blindness_deafness', 2), ('remove_disease', 3)]),
 'Size alteration': (8, [('enlarge_person', 1), ('reduce_person', 1), ('enlarge_person_mass', 1), ('reduce_person_mass', 1)]),
 'Illumination': (15, [('dancing_lights', 1), ('flare', 1), ('daylight', 2), ('sunburst', 3)]),
 'Frost': (10, [('ice_storm', 1), ('wall_of_ice', 1), ('cone_of_cold', 2)]),
 'Defense': (15, [('shield', 1), ('shield_of_faith', 1), ('shield_other', 1), ('shield_of_law', 3)]),
 'Abjuration': (13, [('shield', 1), ('resist_energy', 1), ('dispel_magic', 1), ('globe_of_invulnerability_lesser', 2), ('dismissal', 2), ('repulsion', 3)]),
 'Conjuration': (13, [('unseen_servant', 1), ('summon_swarm', 1), ('stinking_cloud', 1), ('minor_creation', 2), ('cloudkill', 2), ('summon_monster_vi', 3)]),
 'Enchantment': (13, [('sleep', 1), ('hideous_laughter', 1), ('suggestion', 1), ('crushing_despair', 2), ('mind_fog', 2), ('suggestion_mass', 3)]),
 'Evocation': (13, [('magic_missile', 1), ('shatter', 1), ('fireball', 1), ('ice_storm', 2), ('wall_of_force', 2), ('chain_lightning', 3)]),
 'Illusion': (13, [('disguise_self', 1), ('mirror_image', 1), ('major_image', 1), ('rainbow_pattern', 2), ('persistent_image', 2), ('mislead', 3)]),
 'Necromancy': (13, [('cause_fear', 1), ('ghoul_touch', 1), ('halt_undead', 1), ('enervation', 2), ('waves_of_fatigue', 2), ('circle_of_death', 3)]),
 'Transmutation': (13, [('expeditious_retreat', 1), ('alter_self', 1), ('blink', 1), ('polymorph', 2), ('baleful_polymorph', 2), ('disintegrate', 3)]),
 'Divination': (13, [('detect_secret_doors', 1), ('locate_object', 1), ('tongues', 1), ('locate_creature', 2), ('prying_eyes', 2), ('true_seeing', 3)]),
 'Earth and stone': (11, [('passwall', 1), ('move_earth', 1)]),
 'Woodlands': (13, [('charm_animal', 1), ('speak_with_animals', 1), ('barkskin', 2), ('wall_of_thorns', 3), ('summon_nature_s_ally_vi', 3), ('animate_plants', 4)], {'base': 'quarterstaff', 'enchant': 2}),
 'Life': (11, [('heal', 1), ('raise_dead', 5)]),
 'Passage': (17, [('dimension_door', 1), ('passwall', 1), ('phase_door', 2), ('teleport_greater', 2), ('astral_projection', 2)]),
 'Power': (15, [('magic_missile', 1), ('ray_of_enfeeblement', 1, 5), ('continual_flame', 1), ('levitate', 1), ('lightning_bolt', 1, 5), ('fireball', 1, 5), ('cone_of_cold', 2), ('hold_monster', 2), ('wall_of_force', 2), ('globe_of_invulnerability', 2)], {'base': 'quarterstaff', 'enchant': 2}),
}
def staffs():
    out = []
    for r in table(IV, 'Table: Staffs'):
        if len(r) != 4 or r[0] == 'Medium' or 'gp' not in r[3]: continue
        name = r[2]; cfg = STAFFS.get(name)
        if not cfg: continue
        cl, sp = cfg[0], cfg[1]; weapon = cfg[2] if len(cfg) > 2 else None; w = [0, width(r[0]), width(r[1])]
        d = {'id': 'staff_' + sid(name), 'name': f'Staff of {name.lower()}', 'form': 'staff', 'cl': cl, 'price': gp(r[3]), 'charges': 50, 'w': w,
             'spells': [{'spell': s[0], 'charges': s[1], **({'level': s[2]} if len(s) > 2 else {})} for s in sp]}
        if weapon: d['weapon'] = weapon
        out.append(d)
    return out

# rods: name -> definition extras
def meta_rod(kind, size):
    ml = {'lesser': 3, 'normal': 6, 'greater': 9}[size]
    return {'rod': {'kind': 'meta', 'meta': kind, 'maxLevel': ml, 'perDay': 3}, 'cl': 17, 'text': f'Three times a day, apply {kind.capitalize()} Spell to a spell of level {ml} or lower without raising its level.'}
RODS = {}
for kind in ('empower', 'extend', 'maximize', 'quicken'):
    for size in ('lesser', 'normal', 'greater'):
        nm = f'Metamagic, {kind.capitalize()}' + (', lesser' if size == 'lesser' else ', greater' if size == 'greater' else '')
        RODS[nm] = (kind, size)
ROD_FX = {
 'Alertness': {'cl': 11, 'weapon': {'base': 'mace_light', 'enchant': 1}, 'rod': {'kind': 'powers', 'powers': ['prayer']}, 'init': 1, 'text': '+1 light mace, +1 on initiative. Once a day, a prayer that blesses the party.'},
 'Flailing': {'cl': 9, 'weapon': {'base': 'flail_dire', 'enchant': 3}, 'rod': {'kind': 'powers', 'powers': ['aegis']}, 'text': '+3 dire flail. Once a day: +4 deflection bonus to AC and +4 on saves for the fight.'},
 'Thunder and lightning': {'cl': 9, 'weapon': {'base': 'mace_light', 'enchant': 2}, 'rod': {'kind': 'powers', 'powers': ['thunder', 'lightning', 'thunderclap', 'lightning_stroke']}, 'text': '+2 light mace. Once a day each: thunder (+1 and stun), lightning (+2d6 electricity), thunderclap (cone, 2d6 sonic), lightning stroke (9d6 line).'},
 'Withering': {'cl': 13, 'weapon': {'base': 'mace_light', 'enchant': 1, 'specials': ['withering']}, 'text': 'Acts as a +1 light mace that deals no hit point damage: a hit on touch drains 1d4 Strength and 1d4 Constitution (Fort DC 17 negates).'},
 'Wonder': {'cl': 10, 'price': 4500, 'rod': {'kind': 'wonder'}, 'text': 'A standard action points the rod at a foe and something random happens.'},
}
def rods():
    out = []
    for r in table(III, 'Table: Rods'):
        if len(r) != 4 or r[0] == 'Medium' or 'gp' not in r[3]: continue
        name = r[2]; w = [0, width(r[0]), width(r[1])]; price = gp(r[3])
        if name in RODS:
            kind, size = RODS[name]; x = meta_rod(kind, size); out.append({'id': 'rod_metamagic_' + kind + ('' if size == 'normal' else '_' + size), 'name': f'Rod of metamagic, {kind}' + ('' if size == 'normal' else f' ({size})'), 'form': 'rod', 'price': price, 'w': w, **x})
        elif name in ROD_FX:
            x = ROD_FX[name]; out.append({'id': 'rod_' + sid(name), 'name': f'Rod of {name.lower()}', 'form': 'rod', 'price': price, 'w': w, **x} | ({'price': x['price']} if 'price' in x else {}))
    return out

def activated(spell_ids=None): return wands(spell_ids) + staffs() + rods()

if __name__ == '__main__':
    import json
    s = specials(); a = activated()
    print(len(s), 'specials;', len([x for x in a if x['form'] == 'wand']), 'wands;', len([x for x in a if x['form'] == 'staff']), 'staffs;', len([x for x in a if x['form'] == 'rod']), 'rods')
    print([x['id'] for x in a if x['form'] != 'wand'])
    print([(x['id'], x['price'], x['w']) for x in a if x['form'] == 'wand'][:8])
