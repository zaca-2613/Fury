"""Parse skills and the 11 core classes from the SRD 3.5 (OGC) into JSON."""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *

ABIL = {'Str':'str','Dex':'dex','Con':'con','Int':'int','Wis':'wis','Cha':'cha'}
def sid(name): return re.sub(r'[^a-z]+','_',name.lower()).strip('_')

def parse_skills():
    out=[]
    for rel in ['basic-rules-and-legal/skills-i.md','basic-rules-and-legal/skills-ii.md']:
        for b in blocks(rel):
            if b[0]!='h' or b[1] not in (2,3): continue
            t=re.sub(r'</?small>','',b[2]).strip()
            m=re.match(r'^([A-Z][A-Za-z ]+?)\s*\(([^)]*)\)$', t)
            if not m: continue
            name=m.group(1).strip(); parts=[p.strip() for p in m.group(2).split(';')]
            if parts[0] not in ABIL and parts[0]!='None': continue
            if name in ('Skill Name',) or any(s['name']==name for s in out): continue
            out.append({'id':sid(name),'name':name,'ability':ABIL.get(parts[0],'int'),'trainedOnly':'Trained Only' in parts,'acp':'Armor Check Penalty' in parts})
    return out

SKILL_NAMES=None
def class_skill_ids(text, skills):
    names={s['name']:s['id'] for s in skills}; out=[]
    for n in names:
        if re.search(r'\b'+re.escape(n)+r'\b', text): out.append(names[n])
    return out

CLASSES=['Barbarian','Bard','Cleric','Druid','Fighter','Monk','Paladin','Ranger','Rogue','Sorcerer','Wizard']
def parse_classes(skills):
    out={}
    for rel in ['basic-rules-and-legal/character-classes-i.md','basic-rules-and-legal/character-classes-ii.md']:
        cur=None; sect=None; head2=None
        for b in blocks(rel):
            if b[0]=='h' and b[1]==2:
                head2=b[2]
                cur=out.setdefault(b[2],{'name':b[2],'features':[],'tables':[],'text':[]}) if b[2] in CLASSES else None; continue
            if cur is None: continue
            if b[0]=='t': cur['tables'].append(b[1]); continue
            if b[0]=='p':
                m=re.match(r'\*\*Hit Die:\*\*\s*d(\d+)', b[1])
                if m: cur['hd']=int(m.group(1))
                m=re.match(r"The .*? class skills .*? are (.*)", b[1])
                if m: cur['skillText']=m.group(1)
                m=re.match(r'\*\*Skill Points at 1st Level:\*\*\s*\((\d+)', b[1])
                if m: cur['sp']=int(m.group(1))
                m=re.match(r'\*\*(Weapon and Armor Proficiency|Weapon Proficiency|Armor Proficiency)[^:]*:\*\*\s*(.*)', b[1])
                if m: cur['profText']=m.group(2)
                cur['text'].append(md_text(b[1]))
    res=[]
    for n in CLASSES:
        c=out[n]; t=[x for x in c['tables'] if re.match(r'Table: The '+n, x['caption'])][0]
        rows=t['rows']; hdr=None
        for i,r in enumerate(rows):
            if r and r[0].lower().startswith('level'): hdr=i; break
        header=[h.replace('\n',' ') for h in rows[hdr]]; data=rows[hdr+1:]
        bab=[];fort=[];ref=[];will=[];special=[];spd=[]
        for r in data:
            if not r or not re.match(r'^\d+(st|nd|rd|th)$', r[0]): continue
            bab.append(r[1].replace('+',''));fort.append(int(r[2].replace('+','')));ref.append(int(r[3].replace('+','')));will.append(int(r[4].replace('+','')));special.append(r[5])
            spd.append(r[6:])
        def num(x):
            if x in ('—','-',''): return None
            return sum(int(p) for p in re.findall(r'\d+', x)) if x else None
        perday=None
        if rows[0][0]=='' and len(rows[0])>=7 and len(spd[0])>0:
            perday=[[num(x) for x in row] for row in spd]
            if n in ('Paladin','Ranger'): perday=[[None]+row for row in perday]   # these columns start at 1st-level spells
        known=None
        kt=[x for x in c['tables'] if x['caption'].startswith('Table: %s Spells Known'%n)]
        if kt:
            kr=[r for r in kt[0]['rows'] if r and re.match(r'^\d+(st|nd|rd|th)$', r[0])]
            known=[[num(x) for x in r[1:]] for r in kr]
        babfirst=[int(b.split('/')[0]) for b in bab]
        res.append({'id':sid(n),'name':n,'hd':c['hd'],'skillPoints':c['sp'],'classSkills':class_skill_ids(c.get('skillText',''),skills),
          'bab':babfirst,'babFull':bab,'fort':fort,'ref':ref,'will':will,'special':special,'spellsPerDay':perday,'spellsKnown':known,'profText':c.get('profText','')})
    return res

if __name__=='__main__':
    sk=parse_skills(); print(len(sk),[s['id'] for s in sk])
    cl=parse_classes(sk)
    for c in cl: print(c['id'],c['hd'],c['skillPoints'],len(c['classSkills']),c['bab'][:5],c['fort'][:3],c['ref'][:3],c['will'][:3], 'spells' if c['spellsPerDay'] else '', 'known' if c['spellsKnown'] else '')
    w=[c for c in cl if c['id']=='wizard'][0]; print(w['spellsPerDay'][:4]); s=[c for c in cl if c['id']=='sorcerer'][0]; print(s['spellsKnown'][:3]); p=[c for c in cl if c['id']=='paladin'][0]; print(p['spellsPerDay'][:6]); print([c['classSkills'] for c in cl if c['id']=='rogue'])
