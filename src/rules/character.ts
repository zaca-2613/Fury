import type { Content, StatId } from '../content/types';
import { STAT_IDS } from '../content/types';
import type { Character, Derived, Item } from './types';
import { Rng } from '../core/rng';
import { d } from './dice';

// ---- authored curves (SRD does not publish these tables) ----
export const rankBonus = (r: number) => (r <= 10 ? 5 * r : r <= 20 ? 50 + 2 * (r - 10) : 70 + (r - 20));
export const levelSaveBonus = (l: number) => (l <= 10 ? 5 * l : l <= 20 ? 50 + 2 * (l - 10) : 70 + (l - 20));
export const XP_TABLE = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000, 5000, 6200, 7600, 9200, 11000, 13000, 15500, 18500, 22000];
export const levelForXp = (xp: number) => { let l = 1; for (let i = 0; i < XP_TABLE.length; i++) if (xp >= XP_TABLE[i]) l = i + 1; return l; };
export const HP_PER_LEVEL = 4; // authored house rule: flat HP per level above 1, so non-martial vocations don't stall
export const MAX_RANKS_PER_LEVEL = 2; // SRD: max two ranks per level in each skill

const CATEGORY_OF = (c: Content, id: string) => c.skills[id]?.category ?? (c.lores[id] ? 'spelllores' : '');
export const STAT_PRIORITY: Record<string, StatId[]> = {
  warrior: ['brn', 'for', 'swi', 'wsd', 'wit', 'bea'], rogue: ['swi', 'wit', 'wsd', 'brn', 'for', 'bea'], wizard: ['wit', 'wsd', 'for', 'swi', 'bea', 'brn'],
  animist: ['wsd', 'for', 'wit', 'bea', 'swi', 'brn'], champion: ['brn', 'wsd', 'for', 'swi', 'bea', 'wit'], dabbler: ['swi', 'wit', 'wsd', 'bea', 'for', 'brn'], sage: ['wit', 'wsd', 'bea', 'for', 'swi', 'brn'],
};
const SKILL_PRIORITY: Record<string, string[]> = {
  warrior: ['blades', 'body', 'armor', 'athletics', 'blunt', 'perception', 'ride', 'polearms', 'ranged', 'brawl'],
  rogue: ['stealth', 'blades', 'ranged', 'perception', 'lockstraps', 'acrobatics', 'body', 'deceive', 'athletics'],
  wizard: ['eldritchfire', 'eldritchwards', 'detections', 'eldritchfrost', 'arcana', 'soundslight', 'cultures', 'charisma'],
  animist: ['healing', 'aspectsofnature', 'masterofanimals', 'healer', 'nature', 'soundslight', 'arcana', 'wandering'],
  champion: ['blades', 'weaponmastery', 'heroicdefense', 'body', 'armor', 'athletics', 'charisma', 'aspectsofnature'],
  dabbler: ['stealth', 'detections', 'soundslight', 'blades', 'perception', 'acrobatics', 'lockstraps', 'ranged'],
  sage: ['soundslight', 'arcana', 'healer', 'charisma', 'cultures', 'songstales', 'perception', 'nature', 'blades'],
};
export const forbiddenVocations = (kinId: string) => (kinId === 'dwarf' ? ['wizard', 'champion', 'dabbler'] : []);

// ---- stats ----
export const STAT_TABLE: [number, number][] = [[1, -20], [5, -15], [14, -10], [23, -5], [50, 0], [59, 5], [68, 10], [77, 15], [86, 20], [95, 25], [99, 30], [100, 35]];
export const statFromRoll = (r: number) => STAT_TABLE.find(([hi]) => r <= hi)![1];
export function rollStatArray(rng: Rng): number[] { return Array.from({ length: 6 }, () => statFromRoll(d(100, rng))).sort((a, b) => b - a); }
export function assignByPriority(values: number[], vocationId: string): Record<StatId, number> {
  const sorted = [...values].sort((a, b) => b - a); const out = {} as Record<StatId, number>;
  STAT_PRIORITY[vocationId].forEach((s, i) => (out[s] = sorted[i]));
  return out;
}
export const POINT_BUY_TOTAL = 50;
export const pointBuyValid = (s: Record<StatId, number>) => STAT_IDS.every((k) => s[k] >= 0 && s[k] <= 25 && s[k] % 5 === 0) && STAT_IDS.reduce((a, k) => a + s[k], 0) <= POINT_BUY_TOTAL;

// ---- skills ----
export interface BonusPart { label: string; v: number }
export function skillBreakdown(c: Character, id: string, content: Content): BonusPart[] {
  const parts: BonusPart[] = [];
  const sk = content.skills[id]; const lore = content.lores[id]; const voc = content.vocations[c.vocationId];
  const r = c.ranks[id] ?? 0;
  parts.push({ label: `${r} ranks`, v: rankBonus(r) });
  const stat = sk ? sk.stat : lore ? (lore.stat as StatId) : null;
  if (stat) parts.push({ label: stat.toUpperCase(), v: c.stats[stat] });
  if (voc.bonuses[id]) parts.push({ label: 'Vocation', v: voc.bonuses[id] });
  const ci = c.vocChoices.indexOf(id); if (ci >= 0 && voc.choiceBonuses[ci]) parts.push({ label: 'Vocation choice', v: voc.choiceBonuses[ci] });
  if (lore && voc.lores.includes(id) && voc.loreBonus) parts.push({ label: 'Vocation lore', v: voc.loreBonus });
  if (c.kinId === 'man' && c.manSkill === id) parts.push({ label: 'Man: Specialization', v: 10 });
  if (c.kinId === 'highman' && id === 'charisma') parts.push({ label: 'High Man: Imposing', v: 15 });
  for (const it of Object.values(c.equip)) if (it?.mods[`skill:${id}`]) parts.push({ label: it.name, v: it.mods[`skill:${id}`] });
  for (const b of c.buffs ?? []) if (b.stat === `skill:${id}`) parts.push({ label: `${b.source} (spell)`, v: b.amount });
  return parts;
}
export const skillBonus = (c: Character, id: string, content: Content) => skillBreakdown(c, id, content).reduce((a, p) => a + p.v, 0);

// ---- derived ----
export const TWO_WEAPON_PENALTY = 20; // SRD: both attacks take -20
const SHORT_LENGTHS = ['hand', 'short'];
export function derive(c: Character, content: Content): Derived {
  const kin = content.kins[c.kinId]; const voc = content.vocations[c.vocationId];
  const eq = c.equip; const sumMod = (k: string) => Object.values(eq).reduce((x, it) => x + (it?.mods[k] ?? 0), 0);
  const mainW = eq.main?.kind === 'weapon' ? eq.main : undefined; const offW = eq.off?.kind === 'weapon' ? eq.off : undefined; const shDef = eq.off?.kind === 'shield' ? content.armor[eq.off.baseId] : undefined;
  const pieces = (['helm', 'torso', 'gloves', 'legs', 'boots'] as const).map((s) => (eq[s] ? content.armor[eq[s]!.baseId] : undefined));
  const torso = eq.torso ? content.armor[eq.torso.baseId] : undefined;
  const sum = (f: (a: NonNullable<(typeof pieces)[number]>) => number) => pieces.reduce((t, a) => t + (a ? f(a) : 0), 0) + (shDef ? f(shDef) : 0);
  const swi = Math.max(0, c.stats.swi); const maxSwi = Math.min(99, ...pieces.filter(Boolean).map((a) => a!.maxSwi), shDef ? shDef.maxSwi : 99);
  const swiCap = Math.min(swi, maxSwi); const flat = sumMod('def');
  const meleeDef = swiCap + sum((a) => a.meleeDef) + flat, missileDef = swiCap + sum((a) => a.missileDef) + flat;
  const body = skillBonus(c, 'body', content);
  const hpMax = Math.max(1, kin.hp + body + sumMod('hp') + HP_PER_LEVEL * (c.level - 1));
  const statForMp = voc.id === 'wizard' ? c.stats.wit : voc.id === 'animist' ? c.stats.wsd : c.stats.bea;
  const mpMax = voc.magic ? (Math.floor(Math.max(0, statForMp) / 10) + voc.mpGain) * c.level + kin.mp + sumMod('mp') : 0;
  const wd = mainW ? content.weapons[mainW.baseId] : content.weapons['fist']; const od = offW ? content.weapons[offW.baseId] : undefined;
  const armorSkill = skillBonus(c, 'armor', content);
  const movePenalty = Math.max(0, sum((a) => a.movePenalty) - armorSkill);
  const armorCmb = sum((a) => a.cmbPenalty);
  const twoWeapon = !!od && !od.range && !wd.range && wd.hands === 1;
  const dual = twoWeapon ? TWO_WEAPON_PENALTY : 0;
  const cmb = skillBonus(c, wd.skill, content) + (mainW?.mods.cmb ?? 0) - armorCmb - dual;
  let offCmb: number | undefined;
  if (twoWeapon && od && offW) { const awkward = !SHORT_LENGTHS.includes(od.length) && od.id !== wd.id; offCmb = skillBonus(c, od.skill, content) + (offW.mods.cmb ?? 0) - armorCmb - dual - (awkward ? 10 : 0); }
  const guard = pieces.filter((a, i) => a && i !== 1).length; // helm/gloves/legs/boots each blunt critical strikes a little
  return {
    stats: c.stats, hpMax, mpMax, def: Math.max(meleeDef, 0), meleeDef, missileDef,
    tsr: c.stats.for + kin.tsr + levelSaveBonus(c.level) + sumMod('tsr'), wsr: c.stats.wsd + kin.wsr + levelSaveBonus(c.level) + sumMod('wsr'),
    cmb, weapon: wd.id, offWeapon: twoWeapon ? od!.id : undefined, offCmb, twoWeapon, armorType: torso?.armorType ?? 'NA', movePenalty, moveRate: 15,
    percPenalty: sum((a) => a.percPenalty), guard,
  };
}

// ---- development ----
export const dpLeft = (c: Character, cat: string) => c.pendingDP[cat] ?? 0;
export function canDevelop(c: Character, id: string, content: Content): string | null {
  const cat = CATEGORY_OF(content, id); if (!cat) return 'Unknown skill';
  if ((c.pendingDP[cat] ?? 0) < 1) return 'No development points left in this category';
  if ((c.lvlRanks[id] ?? 0) >= MAX_RANKS_PER_LEVEL) return 'Max 2 ranks per level in a skill';
  const voc = content.vocations[c.vocationId];
  if (content.lores[id]) {
    const l = content.lores[id];
    if (!voc.magic) return 'Your vocation cannot learn spell lores';
    if (!voc.lores.includes(id) && l.category !== 'common') return 'Not accessible to your vocation';
  }
  return null;
}
export function develop(c: Character, id: string, content: Content): boolean {
  if (canDevelop(c, id, content)) return false;
  const cat = CATEGORY_OF(content, id); c.pendingDP[cat]--; c.ranks[id] = (c.ranks[id] ?? 0) + 1; c.lvlRanks[id] = (c.lvlRanks[id] ?? 0) + 1; return true;
}
export function autoDevelop(c: Character, content: Content) {
  const pri = SKILL_PRIORITY[c.vocationId];
  // depth-first through the priority list (each skill is capped at 2 ranks/level), then anything valid
  for (const id of pri) while (develop(c, id, content)) { /* spend */ }
  for (const id of [...Object.keys(content.skills), ...Object.keys(content.lores)]) while (develop(c, id, content)) { /* spend leftovers */ }
}
export const knownSpells = (c: Character, content: Content) => {
  const voc = content.vocations[c.vocationId]; const out: string[] = [];
  if (!voc.magic) return out;
  for (const lore of Object.values(content.lores)) {
    const r = c.ranks[lore.id] ?? 0; if (!r) continue;
    const cap = lore.category === 'common' && !voc.lores.includes(lore.id) ? 5 : 10;
    for (let w = 1; w <= Math.min(r, cap); w++) { const sp = content.spells[`${lore.id}_${w}`]; if (sp) out.push(sp.id); }
  }
  return out;
};
export const castableSpells = (c: Character, content: Content) => knownSpells(c, content).filter((id) => content.spells[id].weave <= c.level);

export interface NewCharacterOpts { name: string; kinId: string; cultureId: string; vocationId: string; baseStats: Record<StatId, number>; manSkill?: string; vocChoices?: string[]; cultureLore?: string; portrait?: Character['portrait'] }
export function createCharacter(o: NewCharacterOpts, content: Content, id: string): Character {
  const kin = content.kins[o.kinId], cul = content.cultures[o.cultureId];
  const stats = {} as Record<StatId, number>; for (const s of STAT_IDS) stats[s] = o.baseStats[s] + kin.stats[s];
  const ranks: Record<string, number> = { ...cul.skillRanks };
  if (cul.spellLoreRanks && o.cultureLore) ranks[o.cultureLore] = (ranks[o.cultureLore] ?? 0) + cul.spellLoreRanks;
  const voc = content.vocations[o.vocationId];
  const c: Character = {
    id, name: o.name, kinId: o.kinId, cultureId: o.cultureId, vocationId: o.vocationId, level: 1, xp: 0, stats, ranks, pendingDP: { ...voc.dp }, lvlRanks: {},
    hp: 1, mp: 0, manSkill: o.manSkill, vocChoices: o.vocChoices ?? [], equip: {}, alive: true,
    portrait: o.portrait ?? { accent: '#c33' },
  };
  return c;
}
export function finalizeCharacter(c: Character, content: Content) { const dv = derive(c, content); c.hp = dv.hpMax; c.mp = dv.mpMax; c.pendingDP = {}; c.lvlRanks = {}; }
export function grantXp(c: Character, xp: number, content: Content): boolean {
  c.xp += xp; let leveled = false;
  while (c.level < 20 && levelForXp(c.xp) > c.level) {
    const before = derive(c, content); c.level++; leveled = true;
    const voc = content.vocations[c.vocationId]; c.pendingDP = { ...voc.dp }; c.lvlRanks = {};
    autoDevelop(c, content);
    const after = derive(c, content); c.hp = Math.min(after.hpMax, c.hp + (after.hpMax - before.hpMax)); c.mp += after.mpMax - before.mpMax;
  }
  return leveled;
}
