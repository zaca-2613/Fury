"""Parse spells and feats from the SRD 3.5 (Open Game Content)."""
import json, re, sys, os, glob
sys.path.insert(0, os.path.dirname(__file__))
from common import *

def sid(n): return re.sub(r'[^a-z0-9]+', '_', n.lower()).strip('_')
CLS = {'Sor/Wiz': ['sorcerer', 'wizard'], 'Brd': ['bard'], 'Clr': ['cleric'], 'Drd': ['druid'], 'Pal': ['paladin'], 'Rgr': ['ranger']}
FIELDS = ['Level', 'Components', 'Casting Time', 'Range', 'Target', 'Targets', 'Area', 'Effect', 'Duration', 'Saving Throw', 'Spell Resistance']

def parse_spells():
    out = []; seen = set()
    for f in sorted(glob.glob(SRD + '/spells/spells-*.md')):
        rel = 'spells/' + os.path.basename(f); cur = None
        for b in blocks(rel):
            if b[0] == 'h' and b[1] == 2:
                cur = {'name': b[2], 'id': sid(b[2]), 'school': '', 'fields': {}, 'text': []}; out.append(cur); continue
            if cur is None or b[0] != 'p': continue
            t = b[1]
            m = re.match(r'^\*\*([A-Za-z ]+):\*\*\s*(.*)$', t)
            if m and m.group(1) in FIELDS and m.group(1) not in cur['fields']:
                cur['fields'][m.group(1)] = md_text(m.group(2)); continue
            if not cur['school'] and not cur['fields'] and not cur['text']: cur['school'] = md_text(t); continue
            cur['text'].append(md_text(t))
    res = []
    for s in out:
        lv = s['fields'].get('Level')
        if not lv: continue
        levels = {}
        for part in lv.split(','):
            m = re.match(r'^\s*([A-Za-z/]+)\s+(\d)', part.strip())
            if m and m.group(1) in CLS:
                for c in CLS[m.group(1)]: levels[c] = int(m.group(2))
        if not levels or s['id'] in seen: continue
        seen.add(s['id'])
        f = s['fields']
        res.append({'id': s['id'], 'name': s['name'], 'school': s['school'], 'levels': levels, 'components': f.get('Components', ''), 'castTime': f.get('Casting Time', ''), 'range': f.get('Range', ''),
                    'target': f.get('Target') or f.get('Targets') or f.get('Area') or f.get('Effect') or '', 'duration': f.get('Duration', ''), 'save': f.get('Saving Throw', ''), 'sr': f.get('Spell Resistance', ''), 'text': ' '.join(s['text'])[:1500]})
    return res

def parse_feats():
    out = []; cur = None
    for b in blocks('basic-rules-and-legal/feats.md'):
        if b[0] == 'h' and b[1] == 3:
            m = re.match(r'^(.*?)\s*\[([A-Za-z, ]+)\]\s*$', re.sub(r'</?small>', '', b[2]))
            cur = None
            if m and m.group(1) != 'Feat Name': cur = {'name': m.group(1).strip(), 'id': sid(m.group(1)), 'types': [x.strip().lower() for x in m.group(2).split(',')], 'prereq': '', 'benefit': '', 'special': ''}; out.append(cur)
            continue
        if cur is None or b[0] != 'p': continue
        m = re.match(r'^\*\*(Prerequisites?|Benefit|Special|Normal):\*\*\s*(.*)$', b[1])
        if m:
            k = m.group(1).lower(); k = 'prereq' if k.startswith('prereq') else k
            if k in ('prereq', 'benefit', 'special'): cur[k] = md_text(m.group(2))
    return out

if __name__ == '__main__':
    s = parse_spells(); f = parse_feats(); print(len(s), 'spells', len(f), 'feats')
    from collections import Counter
    print(Counter(c for x in s for c in x['levels']))
    print(json.dumps(s[0])[:600]); print(json.dumps(f[10])[:400])
