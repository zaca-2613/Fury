"""Parse monster stat blocks from the SRD 3.5 (Open Game Content) into structured JSON."""
import json, re, sys, os, glob
sys.path.insert(0, os.path.dirname(__file__))
from common import *

SIZES = ['Fine','Diminutive','Tiny','Small','Medium','Large','Huge','Gargantuan','Colossal']
TYPES = {'aberration':'Aberration','animal':'Animal','construct':'Construct','dragon':'Dragon','elemental':'Elemental','fey':'Fey','giant':'Giant','humanoid':'Humanoid','magical beast':'Magical Beast','monstrous humanoid':'Monstrous Humanoid','ooze':'Ooze','outsider':'Outsider','plant':'Plant','undead':'Undead','vermin':'Vermin'}
# our broad grouping for sprites, quest templates and loot bias
GROUP = {'Aberration':'aberration','Animal':'beast','Construct':'construct','Dragon':'dragonkin','Elemental':'spirit','Fey':'spirit','Giant':'giant','Humanoid':'humanoid','Magical Beast':'beast','Monstrous Humanoid':'humanoid','Ooze':'aberration','Outsider':'spirit','Plant':'plant','Undead':'undead','Vermin':'vermin'}
GENERIC = {'combat','characters','society','habitat','ecology','monsters','a','as characters'}
def sid(n): return re.sub(r'[^a-z0-9]+','_',n.lower()).strip('_')
TYPE_ROW = re.compile(r'^(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s+(.+)$')

def num(s, default=None):
    m = re.search(r'-?\d+', s.replace(',', '')); return int(m.group(0)) if m else default

def parse_cr(s):
    s = s.strip()
    m = re.match(r'^(\d+)/(\d+)', s)
    if m: return int(m.group(1)) / int(m.group(2))
    m = re.match(r'^(\d+)', s)
    return int(m.group(1)) if m else None

def parse_speed(s):
    out = {'land': 0, 'fly': 0, 'swim': 0, 'burrow': 0, 'climb': 0}
    parts = re.split(r',\s*(?=(?:fly|swim|burrow|climb)\b)', s)
    m = re.match(r'^(\d+)\s*ft', parts[0])
    if m: out['land'] = int(m.group(1))
    for p in parts[1:] if m else parts:
        m2 = re.match(r'^(fly|swim|burrow|climb)\s+(\d+)\s*ft', p.strip())
        if m2: out[m2.group(1)] = int(m2.group(2))
    return out

def parse_ac(s):
    s = re.sub(r'\s+', ' ', s.replace('\n', ' '))
    m = re.match(r'^(\d+)\s*(?:\(([^)]*)\))?.*?touch\s+(\d+).*?flat-footed\s+(\d+|-)', s)
    if not m: return None
    nat = re.search(r'\+(\d+) natural', m.group(2) or '')
    return {'ac': int(m.group(1)), 'touch': int(m.group(3)), 'flat': int(m.group(4)) if m.group(4) != '-' else int(m.group(1)), 'natural': int(nat.group(1)) if nat else 0}

ATK = re.compile(r"(?:and\s+)?(?:(\d+)\s+)?((?:\+\d+\s+)?[A-Za-z][A-Za-z ,'\-]*?)\s+([+-]\d+(?:/[+-]\d+)*)\s+(melee|ranged)(\s+touch)?\s*\(([^)]*)\)")
def parse_attacks(s):
    s = re.sub(r'</?i>', '', s)
    s = re.sub(r'\(\+\d+ Str bonus\)|masterwork ', '', s)
    sw = re.match(r'^Swarm \((\d+d\d+)(?: plus ([a-z ]+))?\)', s.strip())
    if sw: return [{'name': 'swarm', 'count': 1, 'bonuses': [99], 'kind': 'melee', 'touch': False, 'dice': sw.group(1), 'mod': 0, 'critRange': 21, 'critMult': 2, 'extra': sw.group(2) or '', 'auto': True}]
    out = []
    for alt in re.split(r'\s+or\s+(?=(?:\d+\s+)?[a-z])', s)[:1]:        # only the first alternative
        for m in ATK.finditer(alt):
            name = re.sub(r'^(?:and|or)\s+', '', m.group(2).strip()); inner = m.group(6)
            ench = re.match(r'^\+(\d+)\s+(.*)$', name)
            if ench: name = ench.group(2)
            d = re.match(r'^(\d+d\d+(?:[+-]\d+)?|\d+)(?:/(\d+)-20)?(?:/x(\d))?(?:\s*(?:plus|and)\s*(.*))?(?:/(\d+)-20)?$', inner.strip())
            dice, bonus = None, 0
            if d:
                dd = re.match(r'^(\d+d\d+)([+-]\d+)?$', d.group(1)); dice = dd.group(1) if dd else d.group(1); bonus = int(dd.group(2)) if dd and dd.group(2) else 0
            else:
                dm = re.match(r'^(\d+d\d+)([+-]\d+)?', inner.strip())
                if dm: dice = dm.group(1); bonus = int(dm.group(2)) if dm.group(2) else 0
            out.append({'name': name, 'enchant': int(ench.group(1)) if ench else 0, 'count': int(m.group(1) or 1), 'bonuses': [int(x) for x in m.group(3).split('/')], 'kind': m.group(4), 'touch': bool(m.group(5)), 'dice': dice, 'mod': bonus,
                        'critRange': int(d.group(2)) if d and d.group(2) else (int(d.group(5)) if d and d.group(5) else 20), 'critMult': int(d.group(3)) if d and d.group(3) else 2, 'extra': (d.group(4).strip() if d and d.group(4) else (inner if not d else ''))})
    return out

def parse_hd(s):
    s = s.strip(); hp = re.search(r'\((\d+) hp\)', s)
    m = re.match(r'^(\d+(?:/\d+)?)\s*d(\d+)([+-]\d+)?', s)
    if not m: return None
    n = m.group(1); n = int(n.split('/')[0]) / int(n.split('/')[1]) if '/' in n else int(n)
    return {'n': n, 'die': int(m.group(2)), 'bonus': int(m.group(3) or 0), 'hp': int(hp.group(1)) if hp else None}

def parse_abilities(s):
    out = {}
    for k, v in re.findall(r'(Str|Dex|Con|Int|Wis|Cha)\s+([\d—-]+)', s):
        out[k.lower()] = int(v) if v.isdigit() else None
    return out

def parse_saves(s):
    o = {}
    for k, v in re.findall(r'(Fort|Ref|Will)\s+([+-]\d+)', s): o[k.lower()] = int(v)
    return o

def parse_skills(s):
    o = {}
    for part in re.split(r',\s*(?![^()]*\))', s):
        m = re.match(r"^([A-Za-z' ]+?)(?:\s*\([^)]*\))?\s+([+-]\d+)", part.strip())
        if m: o.setdefault(sid(m.group(1)), int(m.group(2)))
    return o

BIOME_WORDS = [('forest', 'forest'), ('marsh', 'swamp'), ('swamp', 'swamp'), ('desert', 'desert'), ('mountain', 'mountain'), ('hill', 'mountain'), ('plain', 'plains'), ('aquatic', 'water'), ('underground', 'underground'), ('jungle', 'forest'), ('tundra', 'tundra'), ('glacier', 'tundra'), ('ice', 'tundra'), ('coast', 'plains'), ('shore', 'plains')]
def parse_env(s):
    s = re.sub(r'\([^)]*\)', '', s)
    t = s.lower(); biomes = set(); under = 'underground' in t; aquatic = 'aquatic' in t; planar = bool(re.search(r'plane|astral|ethereal|elemental|abyss|hell|heaven|elysium|limbo|pandemon|mechanus|acheron|nine|celestia|bytopia|carceri|gehenna|arborea|ysgard|outland', t))
    if re.search(r'\bany\b', t) and not planar: biomes.update(['plains', 'forest', 'swamp', 'mountain', 'desert', 'tundra'])
    cold = 'cold' in t; warm = 'warm' in t
    for seg in re.split(r'[,;]|\band\b', t):
        seg = seg.strip(); 
        for w, b in BIOME_WORDS:
            if w in seg and b not in ('water', 'underground'):
                if cold and b in ('plains', 'forest', 'swamp', 'mountain'): biomes.add('tundra' if b != 'mountain' else 'mountain')
                else: biomes.add(b)
    if 'cold' in t and not biomes and not aquatic and not under: biomes.add('tundra')
    if 'any land' in t: biomes.update(['plains', 'forest', 'swamp', 'mountain', 'desert', 'tundra'])
    return {'biomes': sorted(biomes), 'underground': under, 'aquatic': aquatic, 'planar': planar}

def tags_from(sa, sq, attacks, full):
    t = (sa + ' ' + sq + ' ' + ' '.join(a.get('extra', '') for a in attacks + full)).lower(); tags = []
    for key, pat in {'poison': r'poison', 'paralysis': r'paraly', 'breath': r'breath weapon', 'regeneration': r'regeneration', 'fastheal': r'fast healing', 'dr': r'damage reduction', 'sr': r'spell resistance', 'incorporeal': r'incorporeal', 'undead': r'undead traits',
                     'construct': r'construct traits', 'swallow': r'swallow whole', 'improvedgrab': r'improved grab', 'constrict': r'constrict', 'trample': r'trample', 'gaze': r'gaze', 'fear': r'fear|frightful', 'drain': r'energy drain|level drain|negative level', 'disease': r'disease', 'sneak': r'sneak attack', 'spells': r'spell-like|spells|psionics', 'flying': r'fly ', 'immunefire': r'immunity to [^.]*fire|immune to fire', 'immunecold': r'immunity to [^.]*cold', 'charm': r'charm|dominate|enslave', 'rage': r'\brage\b'}.items():
        if re.search(pat, t): tags.append(key)
    return tags

def stats_for_column(rows, ci):
    """rows: list of rows; ci: column index (1-based into cells)"""
    d = {}
    for r in rows:
        if not r or len(r) <= ci: continue
        k = r[0].rstrip(':').strip()
        if k: d[k] = r[ci]
    return d

def parse_blocks():
    out = []; seen = set()
    files = sorted(glob.glob(SRD + '/monsters/monsters-*.md'))
    for f in files:
        rel = 'monsters/' + os.path.basename(f)
        if rel.endswith('as-races.md'): continue
        h = ['', '', '', '']
        for b in blocks(rel):
            if b[0] == 'h':
                lvl = b[1]
                if lvl <= 4:
                    h[lvl - 1] = b[2]
                    for k in range(lvl, 4): h[k] = ''
                continue
            if b[0] != 't': continue
            rows = b[1]['rows']
            if not rows or not any(r and r[0].startswith('Hit Dice') for r in rows): continue
            r0 = rows[0]; ncols = len(r0) - 1
            head = h[2] if h[2] and h[2].lower() not in GENERIC else h[1]
            names = None
            if ncols >= 1 and not TYPE_ROW.match(r0[1]) and any(re.match(r'^(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\b', c) for c in rows[1][1:]):
                names = r0[1:]; trow = rows[1]; body = rows[2:]
            elif ncols >= 1 and TYPE_ROW.match(r0[1]):
                names = [head] * ncols; trow = r0; body = rows[1:]
            else:
                continue
            for ci in range(1, len(names) + 1):
                name = names[ci - 1]; 
                if names[0] != head and head and head.lower() not in name.lower() and len(set(names)) == len(names) and not any(x in name for x in ('Dragon', 'Wyrm')) and h[1] and h[1].split(',')[0].lower() not in name.lower(): name = f'{head}, {name}'
                name = re.sub(r'\s+', ' ', name).strip()
                m = TYPE_ROW.match(trow[ci]) if len(trow) > ci else None
                if not m: continue
                size = m.group(1); rest = m.group(2); tm = re.match(r'^([A-Za-z ]+?)(?:\s*\(([^)]*)\))?$', rest)
                typename = (tm.group(1) if tm else rest).strip().lower(); sub = [x.strip().lower() for x in (tm.group(2) or '').split(',')] if tm and tm.group(2) else []
                if typename not in TYPES: continue
                d = stats_for_column(body, ci); hd = parse_hd(d.get('Hit Dice', '')); ac = parse_ac(d.get('Armor Class', '')); cr = parse_cr(d.get('Challenge Rating', ''))
                if not hd or not ac or cr is None: continue
                bg = d.get('Base Attack/Grapple', ''); bm = re.match(r'^([+-]\d+)', bg)
                atk = parse_attacks(d.get('Attack', '')); full = parse_attacks(d.get('Full Attack', ''))
                sp = parse_speed(d.get('Speed', '')); reach = d.get('Space/Reach', ''); rm = re.search(r'/\s*(\d+)\s*ft', reach); env = d.get('Environment', '')
                sa = d.get('Special Attacks', ''); sq = d.get('Special Qualities', '')
                name = re.sub(r', 1st-Level Warrior$', '', name); name = re.sub(r', (\d+)(?:st|nd|rd|th)-Level (\w+)$', r' (\2 \1)', name)
                mid = sid(name)
                if mid in seen: mid = mid + '_' + sid(h[1] or 'x')
                if mid in seen: continue
                seen.add(mid)
                dr = re.search(r'damage reduction (\d+)/([^,;]+)', sq, re.I); sr = re.search(r'spell resistance (\d+)', sq, re.I); reg = re.search(r'regeneration (\d+)', sq, re.I); fh = re.search(r'fast healing (\d+)', sq, re.I)
                res = {k: int(v) for v, k in re.findall(r'resistance to ([^.]*?)', sq)} if False else {}
                for mm in re.finditer(r'(?:resistance to|resist)\s+([a-z, and]+?)\s+(\d+)', sq, re.I):
                    for el in re.findall(r'acid|cold|electricity|fire|sonic', mm.group(1).lower()): res[el] = int(mm.group(2))
                imm = sorted(set(re.findall(r'acid|cold|electricity|fire|sonic|poison|sleep|paralysis|stunning|disease|critical hits|mind-affecting|petrification', ' '.join(re.findall(r'immun(?:e|ity) to ([^;]*?)(?:,\s*(?:[a-z ]+ (?:\d|vision))|$)', sq.lower()) or [sq.lower() if 'immun' in sq.lower() else '']))))
                out.append({
                    'id': mid, 'name': name, 'size': size, 'type': TYPES[typename], 'group': GROUP[TYPES[typename]], 'subtypes': sub,
                    'hd': hd['n'], 'die': hd['die'], 'hdBonus': hd['bonus'], 'hp': hd['hp'] or int(hd['n'] * (hd['die'] / 2 + 0.5) + hd['bonus']), 'init': num(d.get('Initiative', '0'), 0),
                    'speed': sp, 'ac': ac['ac'], 'touch': ac['touch'], 'flat': ac['flat'], 'natural': ac['natural'], 'bab': int(bm.group(1)) if bm else 0, 'grapple': num(bg.split('/')[-1], 0) if '/' in bg else 0,
                    'attack': atk, 'fullAttack': full, 'reach': (int(rm.group(1)) // 5) if rm else 1, 'specialAttacks': sa, 'specialQualities': sq, 'saves': parse_saves(d.get('Saves', '')), 'abilities': parse_abilities(d.get('Abilities', '')),
                    'skills': parse_skills(d.get('Skills', '')), 'feats': d.get('Feats', ''), 'environmentText': env, **{'env': parse_env(env)}, 'organization': d.get('Organization', ''), 'cr': cr, 'treasure': d.get('Treasure', ''), 'alignment': d.get('Alignment', ''),
                    'advancement': d.get('Advancement', ''), 'dr': {'amount': int(dr.group(1)), 'bypass': dr.group(2).strip()} if dr else None, 'sr': int(sr.group(1)) if sr else 0, 'regen': int(reg.group(1)) if reg else 0, 'fastHeal': int(fh.group(1)) if fh else 0,
                    'resist': res, 'immune': imm, 'tags': tags_from(sa, sq, atk, full)})
    return out

if __name__ == '__main__':
    ms = parse_blocks(); print(len(ms), 'monsters')
    noatk = [m['id'] for m in ms if not m['fullAttack'] and not m['attack']]; print('no attacks parsed:', len(noatk), noatk[:40])
    from collections import Counter
    print(Counter(m['type'] for m in ms)); print('cr range', min(m['cr'] for m in ms), max(m['cr'] for m in ms)); print('CR<=20:', sum(1 for m in ms if m['cr'] <= 20))
    for name in ['ogre', 'goblin', 'wolf', 'gargoyle', 'owlbear', 'ghoul', 'troll', 'dire_wolf']:
        m = next((x for x in ms if x['id'] == name), None)
        print(name, json.dumps({k: m[k] for k in ('name', 'size', 'type', 'cr', 'hp', 'ac', 'bab', 'attack', 'fullAttack', 'speed', 'env', 'tags', 'dr', 'treasure')}) if m else None)
