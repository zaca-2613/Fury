import type { Content, Monster } from '../content/types';
import type { Party } from './types';
import { proficientWith } from './character';
import { SPELLBOOK } from './spellbook';
import { castable } from './character';

export interface DrWeapon { enchant: number; dtype: 'S' | 'P' | 'B' | 'M'; material?: string }
/** Does this weapon overcome the damage reduction? Magic weapons (+1 or better) beat /magic and the alignment types (the game has no aligned weapons);
 *  silver, cold iron and adamantine need a weapon made of that material. */
export function drBypassed(bypass: string, w: DrWeapon): boolean {
  const b = bypass.toLowerCase().trim(); if (b === '-' || b === '' || b === 'epic') return false;
  if (/adamantine/.test(b)) return w.material === 'adamantine'; if (/cold iron/.test(b)) return w.material === 'cold_iron'; if (/silver/.test(b)) return w.material === 'silver';
  if (/magic|good|evil|lawful|chaotic/.test(b)) return w.enchant >= 1;
  if (/bludgeoning/.test(b)) return w.dtype === 'B'; if (/slashing/.test(b)) return w.dtype === 'S'; if (/piercing/.test(b)) return w.dtype === 'P'; return false;
}
/** Could this party hurt the creature at all? At least 40% of the party needs a way through its damage reduction (or incorporeal form): a suitable weapon in hand or in the pack, or a damaging spell. */
export function partyCanHurt(party: Party, m: Monster, content: Content): boolean {
  const incorporeal = m.tags.includes('incorporeal'); if (!m.dr && !incorporeal) return true; if (m.dr && m.dr.bypass.trim() === '-' && !incorporeal) return true;
  const alive = party.members.filter((c) => c.alive); if (!alive.length) return true; let able = 0;
  for (const c of alive) {
    const items = [c.equip.main, c.equip.off, ...party.inventory].filter((i) => i?.kind === 'weapon'); let ok = false;
    for (const it of items) { const w = content.weapons[it!.baseId]; if (!w || !proficientWith(c, w, content)) continue; const dw: DrWeapon = { enchant: it!.enchant ?? 0, dtype: w.dtype, material: it!.material }; if (incorporeal && dw.enchant < 1) continue; if (!m.dr || drBypassed(m.dr.bypass, dw)) { ok = true; break; } }
    if (!ok) ok = castable(c, content).some((x) => { const e = SPELLBOOK[x.sp.id]; return e?.k === 'dmg' || e?.k === 'kill'; });
    if (ok) able++;
  }
  return able >= Math.max(1, Math.ceil(alive.length * 0.4));
}
