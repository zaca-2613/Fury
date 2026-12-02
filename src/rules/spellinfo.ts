import type { Spell } from '../content/types';
/** Where a spell can be used. Damage, conditions, debuffs and combat buffs are battle-only; skill buffs and utilities are map-only; healing works in both. */
export function spellUse(sp: Spell): { combat: boolean; map: boolean } {
  const e = sp.effect;
  switch (e.kind) {
    case 'bolt': case 'area': case 'condition': case 'debuff': return { combat: true, map: false };
    case 'heal': case 'cure': case 'revive': return { combat: true, map: true };
    case 'buff': return e.stat.startsWith('skill:') ? { combat: false, map: true } : { combat: true, map: false };
    case 'utility': return { combat: false, map: true };
  }
}
