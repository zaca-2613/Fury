"""Build the d20 SRD 3.5 content packs (JSON) into content-d20/ from the parsers in this folder.
Usage: python3 tools/srd35/build.py   (needs the SRD 3.5 markdown checkout; see common.py)"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import classes, equipment, monsters, spells, treasure, dragons, activated

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'content', 'core')

# --- races (SRD 3.5 'Races' chapter, hand transcribed) ---
RACES = [
 {'id': 'human', 'name': 'Human', 'size': 'Medium', 'speed': 30, 'abilityMods': {}, 'sprite': 'man', 'vision': 'normal', 'bonusFeat': 1, 'bonusSkillPerLevel': 1,
  'traits': ['1 extra feat at 1st level', '4 extra skill points at 1st level and 1 extra skill point at each additional level']},
 {'id': 'dwarf', 'name': 'Dwarf', 'size': 'Medium', 'speed': 20, 'abilityMods': {'con': 2, 'cha': -2}, 'sprite': 'dwarf', 'vision': 'darkvision', 'armorSlowing': False,
  'saveBonus': [{'vs': 'poison', 'all': 2}, {'vs': 'spell', 'all': 2}], 'attackVs': [{'tag': 'orc', 'bonus': 1}, {'tag': 'goblinoid', 'bonus': 1}], 'dodgeVs': [{'tag': 'giant', 'bonus': 4}],
  'skillBonus': {'appraise': 0, 'craft': 0}, 'traits': ['Darkvision 60 ft.', 'Stonecunning', 'Speed not reduced by armor or load', '+2 on saves against poison, spells and spell-like abilities', '+1 attack against orcs and goblinoids', '+4 dodge against giants']},
 {'id': 'elf', 'name': 'Elf', 'size': 'Medium', 'speed': 30, 'abilityMods': {'dex': 2, 'con': -2}, 'sprite': 'duskelf', 'vision': 'lowlight', 'immune': ['sleep'], 'saveBonus': [{'vs': 'enchantment', 'all': 2}],
  'skillBonus': {'listen': 2, 'search': 2, 'spot': 2}, 'weaponProf': ['longsword', 'rapier', 'longbow', 'longbow_composite', 'shortbow', 'shortbow_composite'], 'traits': ['Low-light vision', 'Immune to sleep', '+2 on saves against enchantment', '+2 Listen, Search and Spot', 'Proficient with longsword, rapier, longbow and shortbow']},
 {'id': 'gnome', 'name': 'Gnome', 'size': 'Small', 'speed': 20, 'abilityMods': {'con': 2, 'str': -2}, 'sprite': 'halfling', 'vision': 'lowlight', 'saveBonus': [{'vs': 'illusion', 'all': 2}], 'attackVs': [{'tag': 'kobold', 'bonus': 1}, {'tag': 'goblinoid', 'bonus': 1}], 'dodgeVs': [{'tag': 'giant', 'bonus': 4}],
  'skillBonus': {'listen': 2, 'craft': 0}, 'traits': ['Small size', 'Low-light vision', '+2 on saves against illusions', '+1 attack against kobolds and goblinoids', '+4 dodge against giants', '+2 Listen']},
 {'id': 'half_elf', 'name': 'Half-Elf', 'size': 'Medium', 'speed': 30, 'abilityMods': {}, 'sprite': 'halfelf', 'vision': 'lowlight', 'immune': ['sleep'], 'saveBonus': [{'vs': 'enchantment', 'all': 2}],
  'skillBonus': {'listen': 1, 'search': 1, 'spot': 1, 'diplomacy': 2, 'gather_information': 2}, 'traits': ['Low-light vision', 'Immune to sleep', '+2 on saves against enchantment', '+1 Listen, Search and Spot', '+2 Diplomacy and Gather Information']},
 {'id': 'half_orc', 'name': 'Half-Orc', 'size': 'Medium', 'speed': 30, 'abilityMods': {'str': 2, 'int': -2, 'cha': -2}, 'sprite': 'halforc', 'vision': 'darkvision', 'traits': ['Darkvision 60 ft.', 'Orc blood']},
 {'id': 'halfling', 'name': 'Halfling', 'size': 'Small', 'speed': 20, 'abilityMods': {'dex': 2, 'str': -2}, 'sprite': 'halfling', 'vision': 'normal', 'saveBonus': [{'vs': 'all', 'all': 1}, {'vs': 'fear', 'all': 2}], 'thrownBonus': 1,
  'skillBonus': {'climb': 2, 'jump': 2, 'move_silently': 2, 'listen': 2}, 'traits': ['Small size', '+1 on all saves', '+2 on saves against fear', '+1 attack with thrown weapons and slings', '+2 Climb, Jump, Listen and Move Silently']},
]

# --- class proficiencies (SRD class descriptions) ---
SIMPLE_ALL = 'simple'
PROF = {
 'barbarian': {'weapons': ['simple', 'martial'], 'armor': ['light', 'medium'], 'shields': True, 'towerShield': False},
 'bard': {'weapons': ['simple', 'longsword', 'rapier', 'sap', 'sword_short', 'shortbow', 'whip'], 'armor': ['light'], 'shields': True, 'towerShield': False},
 'cleric': {'weapons': ['simple'], 'armor': ['light', 'medium', 'heavy'], 'shields': True, 'towerShield': False},
 'druid': {'weapons': ['club', 'dagger', 'dart', 'quarterstaff', 'scimitar', 'sickle', 'shortspear', 'sling', 'spear'], 'armor': ['light', 'medium'], 'nonMetal': True, 'shields': True, 'woodenShieldsOnly': True, 'towerShield': False},
 'fighter': {'weapons': ['simple', 'martial'], 'armor': ['light', 'medium', 'heavy'], 'shields': True, 'towerShield': True},
 'monk': {'weapons': ['club', 'crossbow_light', 'crossbow_heavy', 'dagger', 'handaxe', 'javelin', 'kama', 'nunchaku', 'quarterstaff', 'sai', 'shuriken_5', 'siangham', 'sling'], 'armor': [], 'shields': False, 'towerShield': False},
 'paladin': {'weapons': ['simple', 'martial'], 'armor': ['light', 'medium', 'heavy'], 'shields': True, 'towerShield': False},
 'ranger': {'weapons': ['simple', 'martial'], 'armor': ['light'], 'shields': True, 'towerShield': False},
 'rogue': {'weapons': ['simple', 'crossbow_hand', 'rapier', 'sap', 'shortbow', 'sword_short'], 'armor': ['light'], 'shields': False, 'towerShield': False},
 'sorcerer': {'weapons': ['simple'], 'armor': [], 'shields': False, 'towerShield': False},
 'wizard': {'weapons': ['club', 'dagger', 'crossbow_heavy', 'crossbow_light', 'quarterstaff'], 'armor': [], 'shields': False, 'towerShield': False},
}
CASTING = {'bard': ('arcane', 'cha', 'spontaneous'), 'cleric': ('divine', 'wis', 'prepared'), 'druid': ('divine', 'wis', 'prepared'), 'paladin': ('divine', 'wis', 'prepared'), 'ranger': ('divine', 'wis', 'prepared'), 'sorcerer': ('arcane', 'cha', 'spontaneous'), 'wizard': ('arcane', 'int', 'prepared')}
# auto-leveling: skills and feats each class prefers (ids); consumed by the engine
def sid(n): return re.sub(r'[^a-z0-9]+', '_', n.lower()).strip('_')

# --- magic items: SRD price formulas (Estimating Magic Item Gold Piece Values) ---
def magic_items():
    out = []
    for b in range(1, 6):
        out.append({'id': f'weapon_plus_{b}', 'name': f'+{b} weapon', 'kind': 'weaponEnh', 'bonus': b, 'price': 300 + b * b * 2000, 'tier': 'minor' if b == 1 else 'medium' if b <= 3 else 'major'})
        out.append({'id': f'armor_plus_{b}', 'name': f'+{b} armor', 'kind': 'armorEnh', 'bonus': b, 'price': 150 + b * b * 1000, 'tier': 'minor' if b == 1 else 'medium' if b <= 3 else 'major'})
        out.append({'id': f'shield_plus_{b}', 'name': f'+{b} shield', 'kind': 'shieldEnh', 'bonus': b, 'price': 150 + b * b * 1000, 'tier': 'minor' if b == 1 else 'medium' if b <= 3 else 'major'})
    for b in range(1, 6):
        t = 'minor' if b == 1 else 'medium' if b <= 3 else 'major'
        out.append({'id': f'ring_protection_{b}', 'name': f'Ring of protection +{b}', 'kind': 'deflection', 'bonus': b, 'slot': 'ring', 'price': b * b * 2000, 'tier': t})
        out.append({'id': f'cloak_resistance_{b}', 'name': f'Cloak of resistance +{b}', 'kind': 'resistance', 'bonus': b, 'slot': 'cloak', 'price': b * b * 1000, 'tier': t})
        out.append({'id': f'amulet_natural_armor_{b}', 'name': f'Amulet of natural armor +{b}', 'kind': 'naturalArmor', 'bonus': b, 'slot': 'neck', 'price': b * b * 2000, 'tier': t})
    for b in (2, 4, 6):
        t = 'minor' if b == 2 else 'medium' if b == 4 else 'major'
        for name, ab, slot in (('Belt of giant strength', 'str', 'belt'), ('Gloves of Dexterity', 'dex', 'gloves'), ('Belt of incredible Constitution', 'con', 'belt'), ('Headband of intellect', 'int', 'helm'), ('Periapt of Wisdom', 'wis', 'neck'), ('Cloak of Charisma', 'cha', 'cloak')):
            out.append({'id': f'{sid(name)}_{b}', 'name': f'{name} +{b}', 'kind': 'ability', 'ability': ab, 'bonus': b, 'slot': slot, 'price': b * b * 1000, 'tier': t})
    for nm, heal, price in (('Cure light wounds', '1d8+1', 50), ('Cure moderate wounds', '2d8+3', 300), ('Cure serious wounds', '3d8+5', 750)):
        out.append({'id': f'potion_{sid(nm)}', 'name': f'Potion of {nm.lower()}', 'kind': 'potionHeal', 'heal': heal, 'price': price, 'tier': 'minor' if price < 300 else 'medium'})
    # special-material weapons: price is the extra cost on top of the base weapon (SRD special materials chapter)
    for mat, label, tier, price in (('silver', 'Alchemically silvered weapon', 'minor', 90), ('cold_iron', 'Cold iron weapon', 'minor', 15), ('adamantine', 'Adamantine weapon', 'medium', 3000)):
        out.append({'id': f'weapon_{mat}', 'name': label, 'kind': 'weaponMat', 'material': mat, 'price': price, 'tier': tier})
    for nm, kind, extra, slot, price in (('Eyes of the eagle', 'skill', {'skill': 'spot', 'bonus': 5}, 'helm', 2500), ('Cloak of elvenkind', 'skill', {'skill': 'hide', 'bonus': 5}, 'cloak', 2500), ('Boots of elvenkind', 'skill', {'skill': 'move_silently', 'bonus': 5}, 'boots', 2500),
                                       ('Boots of striding and springing', 'speed', {'bonus': 10}, 'boots', 5500), ('Gloves of swimming and climbing', 'skill', {'skill': 'climb', 'bonus': 5}, 'gloves', 6250), ('Goggles of minute seeing', 'skill', {'skill': 'search', 'bonus': 5}, 'helm', 2500)):
        out.append({'id': sid(nm), 'name': nm, 'kind': kind, 'slot': slot, 'price': price, 'tier': 'minor' if price <= 2500 else 'medium', **extra})
    return out

# skills with no role in this game (removed from the pack)
REMOVED_SKILLS = {'disguise', 'forgery', 'handle_animal', 'ride', 'sleight_of_hand', 'speak_language'}  # use_magic_device returned: it activates wands, staffs and scrolls

def write(name, data):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w') as f: json.dump(data, f, indent=1, ensure_ascii=False); f.write('\n')

def main():
    sk = classes.parse_skills(); cl = classes.parse_classes(sk)
    sk = [x for x in sk if x['id'] not in REMOVED_SKILLS]
    for c in cl: c['classSkills'] = [x for x in c['classSkills'] if x not in REMOVED_SKILLS]
    for c in cl:
        c['prof'] = PROF[c['id']]
        if c['id'] in CASTING: c['casting'] = dict(zip(('type', 'ability', 'style'), CASTING[c['id']]))
        if c['id'] == 'monk': c['spellsPerDay'] = None
    w = equipment.weapons(); a = equipment.armor()
    for x in a:
        if x['kind'] == 'shields': x['kind'] = 'shield'
    g = equipment.goods(); ms = monsters.parse_blocks() + dragons.parse_dragons(); sp = spells.parse_spells(); fe = spells.parse_feats(); tr = treasure.treasure()
    write('races.json', RACES); write('skills.json', sk); write('classes.json', cl); write('weapons.json', w); write('armor.json', a); write('goods.json', g)
    write('bestiary.json', ms); write('spells.json', sp); write('feats.json', fe); write('treasure.json', tr); write('magic-items.json', magic_items()); write('specials.json', activated.specials()); write('activated.json', activated.activated({x['id'] for x in sp}))
    print({k: len(v) for k, v in {'races': RACES, 'skills': sk, 'classes': cl, 'weapons': w, 'armor': a, 'goods': g, 'monsters': ms, 'spells': sp, 'feats': fe}.items()})

if __name__ == '__main__': main()
