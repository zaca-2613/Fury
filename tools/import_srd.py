#!/usr/bin/env python3
"""Regenerates content/core/{kins,cultures}.json from the downloaded Open00 SRD text.
Usage: python3 tools/import_srd.py <srd_text_dir>   (default: ../ruleset/srd/text)
Only mechanical numbers are imported; all descriptive text in content is original."""
import re, json, sys, os
T = (sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'ruleset', 'srd', 'text')) + '/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'content', 'core') + '/'
names = ['arctic','city','deep','desert','fey','hill','noble','pastoral','plains','seafaring','weald','woad','marauding']
SK = ['Armor','Blunt','Blades','Ranged','Polearms','Brawl','Athletics','Ride','Hunting','Nature','Wandering','Acrobatics','Stealth','Locks & Traps','Perception','Deceive','Arcana','Charisma','Cultures','Healer','Songs & Tales','Body','Spell Lores']
txt = open(T + 'character-cultures.txt').read()
rows = {}
lines = txt.split('\n')
for l in lines:
    p = [x.strip() for x in l.strip().split('|') if x.strip()]
    if len(p) == 14 and p[0] in SK:
        rows[p[0]] = [0 if x == '—' else int(x) for x in p[1:]]
i = next(n for n, l in enumerate(lines) if l.strip().startswith('Wealth Level |'))
wlv = [int(x.replace('+', '')) for x in [y.strip() for y in lines[i + 1].split('|') if y.strip()]]
desc = {
'arctic':'Hardy northern survivors of tundra and ice.','city':'Streetwise urbanites of crowded walled cities.','deep':'Underground dwellers raised among stone and forge-fire.',
'desert':'Nomads and caravaners of the burning wastes.','fey':'Secluded forest folk with strange customs and a touch of glamour.','hill':'Clans of the high moors and rolling uplands.',
'noble':'Landed gentry and heirs of old bloodlines.','pastoral':'Farmers and herders of quiet villages.','plains':'Riders and traders of the open grasslands.',
'seafaring':'Sailors and coast-dwellers who live by the tides.','weald':'Foresters and woodsmen of the deep green.','woad':'Painted tribal folk of the borderlands.','marauding':'Raiders and war-bands who live by the blade.'}
cult = []
for i, n in enumerate(names):
    skills = {re.sub(r'[^a-z]', '', k.lower()): v[i] for k, v in rows.items() if v[i] and k != 'Spell Lores'}
    cult.append({'id': n, 'name': n.capitalize(), 'description': desc[n], 'skillRanks': skills, 'spellLoreRanks': rows['Spell Lores'][i], 'wealthLevel': wlv[i]})
json.dump(cult, open(OUT + 'cultures.json', 'w'), indent=1)
look = {'Man':('man','#d9a47a','#5a3a22',1.0),'High Man':('highman','#e3b48c','#222222',1.1),'Dwarf':('dwarf','#d99a73','#9a4a1a',0.85),'Halfling':('halfling','#e0a97f','#6a3b1a',0.7),
'Half-Elf':('halfelf','#ecc9a4','#b58b3a',1.0),'Dusk Elf':('duskelf','#b9a6d6','#2a2a4a',1.0),'Silver Elf':('silverelf','#e8ecf2','#c9d3e0',1.05),'Star Elf':('starelf','#f4e9c9','#fff2a8',1.1),
'Wildfolk':('wildfolk','#a58a5c','#3f5a2a',1.0),'Half-Orc':('halforc','#9bb07a','#222222',1.05),'Orc':('orc','#6f8f4a','#111111',1.05),'Stone Troll':('stonetroll','#8a8d94','#4a4a4a',1.5),'Firbolg':('firbolg','#a7b58c','#7a4a2a',1.35)}
kt = open(T + 'character-kins.txt').read()
kins = []
for l in kt.split('\n'):
    p = [x.strip() for x in l.strip().split('|') if x.strip()]
    if len(p) == 13 and p[0] in look:
        v = [int(x.replace('+', '')) for x in p[1:]]
        i, skin, hair, sc = look[p[0]]
        kins.append({'id': i, 'name': p[0], 'stats': dict(zip(['brn','swi','for','wit','wsd','bea'], v[:6])), 'hp': v[6], 'mp': v[7], 'tsr': v[8], 'wsr': v[9],
                     'bonusPoints': v[10], 'wealthLevel': v[11], 'look': {'skin': skin, 'hair': hair, 'scale': sc},
                     'size': 'Large' if p[0] in ('Stone Troll', 'Firbolg') else ('Small' if p[0] == 'Halfling' else 'Medium')})
json.dump(kins, open(OUT + 'kins.json', 'w'), indent=1)
print(len(kins), 'kins', len(cult), 'cultures')
