import type { Content, Monster } from '../content/types';
import type { Party } from './types';
import { proficientWith } from './character';
import { SPELLBOOK } from './spellbook';
import { castable } from './character';
import { fxOf, weaponAlign } from './specials';

export interface DrWeapon { enchant: number; dtype: 'S' | 'P' | 'B' | 'M'; material?: string; /** alignment of the weapon: holy is good, unholy evil, axiomatic lawful, anarchic chaotic */ align?: string[] }
const termOk = (t: string, w: DrWeapon): boolean => {
  if (/^epic/.test(t)) return false; if (/adamantine/.test(t)) return w.material === 'adamantine'; if (/cold iron/.test(t)) return w.material === 'cold_iron'; if (/silver/.test(t)) return w.material === 'silver';
  if (/magic/.test(t)) return w.enchant >= 1; if (/^(good|evil|lawful|chaotic)$/.test(t)) return !!w.align?.includes(t);
  if (/bludgeoning/.test(t)) return w.dtype === 'B'; if (/slashing/.test(t)) return w.dtype === 'S'; if (/piercing/.test(t)) return w.dtype === 'P'; return false;
};
/** Does this weapon overcome the damage reduction? "or" lists alternatives and "and" lists requirements ("cold iron or good", "silver and magic"). Magic needs +1 or better; silver, cold iron and adamantine need a weapon of that material;
 *  good, evil, lawful and chaotic need a weapon with that alignment (holy, unholy, axiomatic, anarchic) or a creature of that alignment. */
export function drBypassed(bypass: string, w: DrWeapon): boolean {
  const b = bypass.toLowerCase().trim(); if (b === '-' || b === '') return false;
  return b.split(/\s+or\s+/).some((alt) => alt.split(/\s+and\s+/).every((t) => termOk(t.trim(), w)));
}
/** Could this party hurt the creature at all? At least 40% of the party needs a way through its damage reduction (or incorporeal form): a suitable weapon in hand or in the pack, or a damaging spell. */
export function partyCanHurt(party: Party, m: Monster, content: Content): boolean {
  const incorporeal = m.tags.includes('incorporeal'); if (!m.dr && !incorporeal) return true; if (m.dr && m.dr.bypass.trim() === '-' && !incorporeal) return true;
  const alive = party.members.filter((c) => c.alive); if (!alive.length) return true; let able = 0;
  for (const c of alive) {
    const items = [c.equip.main, c.equip.off, ...party.inventory].filter((i) => i?.kind === 'weapon'); let ok = false;
    for (const it of items) { const w = content.weapons[it!.baseId]; if (!w || !proficientWith(c, w, content)) continue; const dw: DrWeapon = { enchant: it!.enchant ?? 0, dtype: w.dtype, material: it!.material, align: weaponAlign(fxOf(content, it)) }; if (incorporeal && dw.enchant < 1) continue; if (!m.dr || drBypassed(m.dr.bypass, dw)) { ok = true; break; } }
    if (!ok) ok = castable(c, content).some((x) => { const e = SPELLBOOK[x.sp.id]; return e?.k === 'dmg' || e?.k === 'kill'; });
    if (ok) able++;
  }
  return able >= Math.max(1, Math.ceil(alive.length * 0.4));
}
