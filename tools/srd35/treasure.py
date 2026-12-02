"""Parse the SRD 3.5 treasure tables and build SRD-priced magic item lists (formulas from the SRD price tables)."""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *

def gpnum(s):
    m = re.search(r'([\d,]+)\s*gp', s.replace('+', ''))
    return int(m.group(1).replace(',', '')) if m else None

def rng(s):
    m = re.match(r'^(\d+)-(\d+)$', s.strip())
    if m: return [int(m.group(1)), int(m.group(2))]
    m = re.match(r'^(\d+)$', s.strip())
    if m: return [int(m.group(1)), int(m.group(1))] if m.group(1) != '00' else [100, 100]
    return None

def parse_rows(rows, cols):
    """rows of d% tables with ranges in col 0"""
    out = []
    for r in rows:
        rg = rng(r[0]) if r else None
        if rg and len(r) > 1: out.append({'r': rg, 'cells': r[1:]})
    return out

def treasure():
    tables = {b[1]['caption'] or ('t%d' % i): b[1] for i, b in enumerate(x for x in blocks('basic-rules-and-legal/treasure.md') if x[0] == 't')}
    per = {}
    t = tables['Table: Treasure Values per Encounter']['rows']
    for r in t[1:]:
        for i in (0, 2):
            if r[i].isdigit(): per[int(r[i])] = gpnum(r[i + 1])
    # level tables: columns d%, Coins, d%, Goods, d%, Items
    levels = {}; cur = None
    for r in tables['Table: Treasure']['rows'][1:]:
        if len(r) < 7: continue
        if r[0]:
            cur = int(re.match(r'\d+', r[0]).group(0)); levels[cur] = {'coins': [], 'goods': [], 'items': []}
        for key, i in (('coins', 1), ('goods', 3), ('items', 5)):
            rg = rng(r[i])
            if rg: levels[cur][key].append({'r': rg, 'v': r[i + 1]})
    gems = [{'r': rng(r[0]), 'value': r[1], 'avg': int(re.sub(r'\D', '', r[2]) or 0), 'examples': r[3]} for r in tables['Table: Gems']['rows'][1:] if rng(r[0])]
    art = [{'r': rng(r[0]), 'value': r[1], 'avg': int(re.sub(r'\D', '', r[2]) or 0), 'examples': r[3]} for r in tables['Table: Art Objects']['rows'][1:] if rng(r[0])]
    mundane = []; cat = None
    for r in tables['Table: Mundane Items']['rows'][1:]:
        if len(r) == 2 and rng(r[0]):
            if re.search(r'\d+ ?gp', r[1]) or ' each' in r[1] or '(' in r[1]:
                mundane.append({'cat': cat, 'r': rng(r[0]), 'text': r[1]})
            else: cat = r[1]
    return {'perEncounter': per, 'levels': levels, 'gems': gems, 'art': art, 'mundane': mundane}

if __name__ == '__main__':
    t = treasure(); print(t['perEncounter']); print(json.dumps(t['levels'][1])[:600]); print(len(t['levels']), len(t['gems']), len(t['art']), len(t['mundane'])); print(t['mundane'][:3])
