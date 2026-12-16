"""Parse the ten true dragons (chromatic and metallic), each in twelve age categories, from the SRD 3.5 (Open Game Content)."""
import re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
import monsters as M

AGES = ['Wyrmling', 'Very young', 'Young', 'Juvenile', 'Young adult', 'Adult', 'Mature adult', 'Old', 'Very old', 'Ancient', 'Wyrm', 'Great wyrm']
SIZE = {'T': 'Tiny', 'S': 'Small', 'M': 'Medium', 'L': 'Large', 'H': 'Huge', 'G': 'Gargantuan', 'C': 'Colossal'}
REACH_SQ = {'Medium': 1, 'Large': 2, 'Huge': 3, 'Gargantuan': 4, 'Colossal': 6}
# element and breath shape per dragon (from the SRD dragon descriptions)
ELEMENT = {'black': ('acid', 'line'), 'blue': ('electricity', 'line'), 'green': ('acid', 'cone'), 'red': ('fire', 'cone'), 'white': ('cold', 'cone'),
           'brass': ('fire', 'line'), 'bronze': ('electricity', 'line'), 'copper': ('acid', 'line'), 'gold': ('fire', 'cone'), 'silver': ('cold', 'cone')}
def sid(n): return re.sub(r'[^a-z0-9]+', '_', n.lower()).strip('_')
def num(s, d=0):
    m = re.search(r'-?\d+', s or ''); return int(m.group(0)) if m else d

def attack_table():
    for b in blocks('monsters/monsters-dr-dw.md'):
        if b[0] == 't' and b[1]['rows'] and b[1]['rows'][0][0].startswith('Dragon Space/Reach'):
            out = {}
            for r in b[1]['rows'][2:]:
                if len(r) >= 8 and r[0] in SIZE.values(): out[r[0]] = {'bite': r[2], 'claws': r[3], 'wings': r[4], 'tail': r[5]}
            return out
    return {}

def parse_dragons():
    atk = attack_table(); out = []; cur = None; info = {}; stats = {}; abil = {}
    for b in blocks('monsters/monsters-dr-dw.md'):
        if b[0] == 'h' and b[1] == 3 and b[2].endswith(' Dragon'):
            cur = b[2].split()[0].lower(); info[cur] = {'env': '', 'cr': {}, 'align': '', 'treasure': ''}; continue
        if b[0] == 'h' and b[1] <= 2: cur = None; continue
        if cur and b[0] == 'p':
            m = re.match(r'^\*\*Environment:\*\*\s*(.*)$', b[1])
            if m: info[cur]['env'] = md_text(m.group(1))
            m = re.match(r'^\*\*Challenge Ratings?:\*\*\s*(.*)$', b[1])
            if m:
                for part in md_text(m.group(1)).split(';'):
                    pm = re.match(r'^\s*([A-Za-z ]+?)\s+(\d+)\s*$', part)
                    if pm: info[cur]['cr'][pm.group(1).strip().lower()] = int(pm.group(2))
            m = re.match(r'^\*\*Alignment:\*\*\s*(.*)$', b[1])
            if m: info[cur]['align'] = md_text(m.group(1))
            m = re.match(r'^\*\*Treasure:\*\*\s*(.*)$', b[1])
            if m: info[cur]['treasure'] = md_text(m.group(1))
        if b[0] == 't' and b[1]['rows']:
            h0 = b[1]['rows'][0][0]
            m = re.match(r'^(\w+) Dragons by Age$', h0)
            if m: stats[m.group(1).lower()] = b[1]['rows'][2:] if b[1]['rows'][1][0] == 'Age' else b[1]['rows'][1:]
            m = re.match(r'^(\w+) Dragon Abilities by Age$', h0)
            if m: abil[m.group(1).lower()] = b[1]['rows'][2:] if b[1]['rows'][1][0] == 'Age' else b[1]['rows'][1:]
    for color, rows in stats.items():
        ab = {r[0].lower(): r for r in abil.get(color, [])}; el, shape = ELEMENT[color]; dr = None
        for r in rows:
            age = r[0]; key = age.lower(); a = ab.get(key)
            if not a or key not in info[color]['cr']: continue
            size = SIZE[r[1]]; hd = M.parse_hd(r[2]); hpm = re.search(r'\((\d+)\)', r[2]); hd['hp'] = int(hpm.group(1)) if hpm else hd['hp']; strv = num(r[3], 10); strmod = (strv - 10) // 2
            ac = M.parse_ac(a[3]); sp = M.parse_speed(a[1]); atkb = num(r[10]); dd = atk.get(size, {})
            dr_m = re.search(r'DR (\d+)/(\w+)', a[4]); dr = {'amount': int(dr_m.group(1)), 'bypass': dr_m.group(2)} if dr_m else dr
            sr = num(a[6], 0) if a[6] not in ('-', '') else 0; bd = re.match(r'^(\d+d\d+)\s*\((\d+)\)', r[14]); fright = num(r[15], 0) if r[15] != '-' else 0
            def mk(name, count, dice, bonus, mod): return {'name': name, 'count': count, 'enchant': 0, 'bonuses': [bonus], 'kind': 'melee', 'touch': False, 'dice': dice, 'mod': mod, 'critRange': 20, 'critMult': 2, 'extra': ''}
            full = [mk('bite', 1, dd.get('bite', '1d6'), atkb, (strmod * 3) // 2)]
            if dd.get('claws', '-') != '-': full.append(mk('claws', 2, dd['claws'], atkb - 2, strmod // 2))
            if dd.get('wings', '-') != '-': full.append(mk('wings', 2, dd['wings'], atkb - 2, strmod // 2))
            if dd.get('tail', '-') != '-': full.append(mk('tail slap', 1, dd['tail'], atkb - 2, (strmod * 3) // 2))
            dragon = f'{color.capitalize()} Dragon'; name = f'{age} {dragon}'
            tags = ['breath', 'flying'] + (['fear'] if fright else []) + (['dr'] if dr else []) + (['sr'] if sr else [])
            out.append({'id': sid(f'{color}_dragon_{age}'), 'name': name, 'size': size, 'type': 'Dragon', 'group': 'dragonkin', 'subtypes': [el], 'hd': hd['n'], 'die': 12, 'hdBonus': hd['bonus'], 'hp': hd['hp'], 'init': num(a[2]),
                        'speed': sp, 'ac': ac['ac'], 'touch': ac['touch'], 'flat': ac['flat'], 'natural': ac['natural'], 'bab': num(r[9].split('/')[0]), 'grapple': num(r[9].split('/')[1]) if '/' in r[9] else 0,
                        'attack': [full[0]], 'fullAttack': full, 'reach': REACH_SQ.get(size, 1), 'specialAttacks': f'Breath weapon, frightful presence' if fright else 'Breath weapon', 'specialQualities': a[4],
                        'saves': {'fort': num(r[11]), 'ref': num(r[12]), 'will': num(r[13])}, 'abilities': {k: num(r[3 + i], 10) for i, k in enumerate(['str', 'dex', 'con', 'int', 'wis', 'cha'])},
                        'skills': {}, 'feats': '', 'environmentText': info[color]['env'], 'env': M.parse_env(info[color]['env']), 'organization': 'Solitary', 'cr': float(info[color]['cr'][key]), 'treasure': info[color]['treasure'], 'alignment': info[color]['align'],
                        'advancement': '', 'dr': dr, 'sr': sr, 'regen': 0, 'fastHeal': 0, 'resist': {}, 'immune': [el, 'sleep', 'paralysis'], 'tags': tags,
                        'breath': {'dice': bd.group(1), 'dc': int(bd.group(2)), 'el': el, 'shape': shape} if bd else None, 'frightDc': fright or None})
    return out

if __name__ == '__main__':
    d = parse_dragons(); print(len(d), 'dragons'); import json
    for x in d[:1] + [y for y in d if y['id'] == 'red_dragon_adult']: print(json.dumps({k: x[k] for k in ('name', 'size', 'cr', 'hp', 'ac', 'bab', 'saves', 'speed', 'reach', 'dr', 'sr', 'breath', 'frightDc', 'env', 'abilities')})[:900]); print([(a['name'], a['count'], a['bonuses'], a['dice'], a['mod']) for a in x['fullAttack']])
