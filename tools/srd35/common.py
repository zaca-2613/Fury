"""Shared helpers for reading the Wizards of the Coast SRD 3.5 (Open Game Content) Markdown conversion.
The source is a checkout of https://github.com/olimot/srd-v3.5-md (original SRD text, OGL 1.0a). See docs/OGL.md for the license and attribution."""
import os, re, html, sys
from html.parser import HTMLParser

SRD = os.environ.get('SRD35', os.path.join(os.path.dirname(__file__), '..', '..', '..', 'ruleset-d20', 'srd35md'))

class _T(HTMLParser):
    def __init__(self):
        super().__init__(); self.rows=[]; self.cur=None; self.cell=None; self.caption=''; self.in_cap=False; self.hdr=False
    def handle_starttag(self, tag, attrs):
        if tag=='tr': self.cur=[]
        elif tag in('td','th'): self.cell=''; self.hdr = tag=='th'
        elif tag=='caption': self.in_cap=True
        elif tag=='br' and self.cell is not None: self.cell+='\n'
    def handle_endtag(self, tag):
        if tag in('td','th') and self.cell is not None and self.cur is not None: self.cur.append(self.cell.strip()); self.cell=None
        elif tag=='tr' and self.cur is not None: self.rows.append(self.cur); self.cur=None
        elif tag=='caption': self.in_cap=False
    def handle_data(self, d):
        if self.in_cap: self.caption+=d
        elif self.cell is not None: self.cell+=d

def parse_table(s):
    p=_T(); p.feed(s); return {'caption': clean(p.caption), 'rows': [[clean(c) for c in r] for r in p.rows]}

def clean(s):
    s=html.unescape(s); s=s.replace('\u00a0',' ').replace('\u2019',"'").replace('\u2013','-').replace('\u2014','-').replace('\u2212','-').replace('\u2018',"'").replace('\u201c','"').replace('\u201d','"').replace('\u00d7','x')
    return re.sub(r'[ \t]+',' ',s).strip()

def md_text(s):
    """strip basic markdown emphasis and escapes"""
    s=clean(s); s=re.sub(r'\\([*_\[\]()#.!+-])',r'\1',s); s=re.sub(r'\*\*(.+?)\*\*',r'\1',s); s=re.sub(r'(?<!\w)\*(.+?)\*(?!\w)',r'\1',s); return s.strip()

def read(rel):
    return open(os.path.join(SRD, rel), encoding='utf8').read()

def blocks(rel):
    """yield ('h', level, title) | ('t', table_dict) | ('p', text) in file order"""
    for line in read(rel).split('\n'):
        l=line.rstrip()
        if not l: continue
        m=re.match(r'^(#{1,6})\s+(.*)$', l)
        if m: yield ('h', len(m.group(1)), md_text(m.group(2))); continue
        if l.startswith('<table'): yield ('t', parse_table(l)); continue
        yield ('p', l)
