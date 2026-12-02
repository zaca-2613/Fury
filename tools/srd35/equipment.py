"""Parse weapons, armor and shields, and a few goods from the SRD 3.5 equipment chapter (OGC)."""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *

VALID_DIE={2,3,4,6,8,10,12,20}
def dice(s):
    s=s.strip()
    if s in ('-',''): return None
    s=s.split('/')[0].strip()
    m=re.match(r'^(\d+)d(\d+)$', s)
    if not m:
        return s if re.match(r'^\d+$', s) else None   # flat damage e.g. shuriken "1"
    n=m.group(1); d=m.group(2)
    while d and int(d) not in VALID_DIE: d=d[:-1]
    return f'{n}d{d}' if d else None
def gp(s):
    m=re.match(r'^\+?([\d,]+)\s*(gp|sp|cp)', s.replace(',',''))
    if not m: return None
    return float(m.group(1))*{'gp':1,'sp':0.1,'cp':0.01}[m.group(2)]
def sid(n): return re.sub(r'[^a-z0-9]+','_',n.lower()).strip('_')
def strip_fn(name):
    fn=''
    m=re.match(r'^(.*[A-Za-z\)])([1-9])$', name)
    if m: name,fn=m.group(1),m.group(2)
    return name,fn

def weapons():
    out=[]; cat='simple'; group=''
    for b in blocks('basic-rules-and-legal/equipment.md'):
        if b[0]!='t' or b[1]['caption']!='Table: Weapons': continue
        for r in b[1]['rows']:
            if len(r)==1:
                group=r[0]; continue
            if r[0] in ('Simple Weapons','Martial Weapons','Exotic Weapons'):
                cat=r[0].split()[0].lower(); continue
            if len(r)<8 or re.match(r'^\d ',r[0]): continue
            name,fn=strip_fn(re.sub(r'\s+',' ',r[0])); crit=r[4]; m=re.match(r'^(?:(\d+)-20/)?x(\d)', crit)
            if not m: continue
            ri=re.match(r'(\d+) ft', r[5]); ptxt=r[7].lower()
            g=group.lower()
            wtype='ranged' if 'ranged' in g else 'melee'
            hands='light' if 'light' in g else 'twohanded' if 'two-handed' in g else 'ranged' if wtype=='ranged' else 'onehanded' if 'one-handed' in g else 'light'
            name=name.replace(', ',' ').strip() if False else name
            dm=dice(re.sub(r'^(\d+d\d+)\d$', lambda mm: mm.group(0), r[3])); ds=dice(r[2])
            if dm is None and r[3] not in ('-',): dm=r[3]
            out.append({'id':sid(name),'name':name,'category':cat,'type':wtype,'hands':hands,'cost':gp(r[1]) or 0,'dmgS':ds,'dmgM':dm,'critRange':int(m.group(1) or 20),'critMult':int(m.group(2)),
              'range':int(ri.group(1)) if ri else 0,'weight':r[6],'dtype':'S' if 'slashing' in ptxt and 'piercing' not in ptxt else 'P' if 'piercing' in ptxt and 'slashing' not in ptxt else 'B' if 'bludgeoning' in ptxt and 'piercing' not in ptxt and 'slashing' not in ptxt else 'M',
              'dtypeText':r[7],'reach':fn=='4','double':fn=='5' or '/' in r[2],'nonlethal':fn=='3'})
    return out

def armor():
    out=[]; kind=''
    for b in blocks('basic-rules-and-legal/equipment.md'):
        if b[0]!='t' or b[1]['caption']!='Table: Armor and Shields': continue
        for r in b[1]['rows']:
            if len(r)>=9 and r[1]=='' and r[0] in ('Light armor','Medium armor','Heavy armor','Shields','Extras'):
                kind=r[0].split()[0].lower(); continue
            if len(r)<9 or r[0] in ('Armor','') or kind in ('','extras'): continue
            m=re.match(r'^\+(\d)', r[2]); 
            if not m: continue
            name,_=strip_fn(re.sub(r'\s+',' ',r[0])); mx=re.match(r'^\+(\d+)', r[3]); acp=re.match(r'^-?(\d+)', r[4]); sf=re.match(r'^(\d+)%', r[5])
            s30=re.match(r'(\d+)', r[6]); s20=re.match(r'(\d+)', r[7])
            out.append({'id':sid(name),'name':name,'kind':kind,'cost':gp(r[1]) or 0,'ac':int(m.group(1)),'maxDex':int(mx.group(1)) if mx else 99,'acp':-int(acp.group(1)) if acp and int(acp.group(1)) else 0,
              'spellFail':int(sf.group(1)) if sf else 0,'speed30':int(s30.group(1)) if s30 else 30,'speed20':int(s20.group(1)) if s20 else 20,'weight':r[8]})
    return out

GOODS=['Backpack (empty)','Bedroll','Rope, hempen (50 ft.)','Torch','Trail rations (per day)','Waterskin','Healer\'s kit','Thieves\' tools','Spell component pouch','Holy symbol, wooden','Holy symbol, silver','Grappling hook','Tent','Lantern, hooded','Oil (1-pint flask)','Antitoxin (vial)','Alchemist\'s fire (flask)','Tanglefoot bag','Sunrod','Thunderstone','Acid (flask)','Holy water (flask)','Artisan\'s tools','Climber\'s kit','Disguise kit','Musical instrument, common','Signal whistle','Whetstone']
def goods():
    out=[]
    for b in blocks('basic-rules-and-legal/equipment.md'):
        if b[0]!='t' or b[1]['caption']!='Table: Goods and Services': continue
        for r in b[1]['rows']:
            if len(r)>=2 and r[0] in GOODS: out.append({'id':sid(r[0]),'name':r[0],'cost':gp(r[1]) or 0,'weight':r[2] if len(r)>2 else ''})
    return out

if __name__=='__main__':
    w=weapons(); a=armor(); g=goods(); print(len(w),'weapons',len(a),'armor',len(g),'goods')
    for x in w[:6]+[y for y in w if y['reach'] or y['double']][:4]+w[-3:]: print(x)
    for x in a: print(x['name'],x['kind'],x['ac'],x['maxDex'],x['acp'],x['spellFail'],x['speed30'],x['cost'])
    print([x['name'] for x in g])
