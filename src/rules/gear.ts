import type { Content } from '../content/types';
import type { Character, EquipSlot, Item, Party } from './types';
import { derive } from './character';
import { charAttacks } from './units';
import { slotCandidates, equipItem, addToInventory, isTwoHanded } from './items';
import { avgDice, parseDice } from './dice';
import { armorFx, fxPower } from './specials';

/** A rough "how good is this build" number used only to decide which gear to wear automatically. */
export function powerScore(c: Character, content: Content): number {
  const d = derive(c, content); const at = charAttacks(c, content); let dmg = 0; const ac = 15;
  for (const a of at.atks) { const need = ac - a.bonus; const p = Math.max(0.05, Math.min(0.95, (21 - need) / 20)); dmg += p * ((avgDice(parseDice(a.dice)) + a.dmgMod) * (1 + (21 - a.critRange) / 20 * (a.critMult - 1)) + fxPower(a.fx)); }
  const af = armorFx(content, c); const armorBonus = af.fortify * 0.015 + (af.dr?.amount ?? 0) * 0.5 + af.sr * 0.08 + Object.values(af.resist).reduce((x, y) => x + y * 0.05, 0);
  const caster = d.maxSpellLevel >= 0 ? 1 : 0; const martial = ['fighter', 'barbarian', 'paladin', 'ranger', 'rogue', 'monk'].includes(c.classId);
  return armorBonus + d.ac * 1.6 + (d.fort + d.ref + d.will) * 0.4 + dmg * (martial ? 1.3 : 0.5) + d.hpMax * 0.05 + d.speed * 0.02 + (d.armorProfOk ? 0 : -6) + (d.weaponProfOk ? 0 : -6) - d.spellFail * (caster ? 0.15 : 0) + (d.dc(1) - 11) * caster * 0.5;
}
/** Put on whatever in the party pack makes each hero stronger. Repeats until nothing improves. */
export function autoEquip(content: Content, party: Party, only?: Character[]): number {
  let changes = 0;
  for (let pass = 0; pass < 4; pass++) { let any = false;
    for (const c of only ?? party.members) {
      for (const it of [...party.inventory]) {
        if (!party.inventory.includes(it)) continue; const cands = slotCandidates(it); if (!cands.length) continue; if (it.kind === 'weapon' && content.weapons[it.baseId].type === 'ranged' && c.style !== 'ranged' && !c.equip.main) continue;
        let bestSlot: EquipSlot | null = null; let bestGain = 0.5; const base = powerScore(c, content);
        for (const s of cands) {
          const w = it.kind === 'weapon' ? content.weapons[it.baseId] : undefined; if (s === 'off' && w && (w.hands !== 'light' && w.hands !== 'onehanded' || w.double)) continue; if (s === 'main' && w && w.type === 'ranged' && c.style !== 'ranged') continue; if (s === 'main' && w && w.type === 'melee' && c.style === 'ranged' && c.equip.main) continue;
          const snapshot = { ...c.equip }; const inv = [...party.inventory]; const prevMain = c.equip.main; void prevMain;
          const clone: Character = { ...c, equip: { ...c.equip } }; if (it.kind === 'weapon' && s === 'main' && (w!.hands === 'twohanded' || w!.hands === 'ranged' || w!.double)) delete clone.equip.off; if (s === 'off' && isTwoHanded(content, clone.equip.main)) delete clone.equip.main; clone.equip[s] = it;
          const gain = powerScore(clone, content) - base; void snapshot; void inv; if (gain > bestGain) { bestGain = gain; bestSlot = s; }
        }
        if (bestSlot && !equipItem(content, c, party, it, bestSlot)) { changes++; any = true; }
      }
    }
    if (!any) break;
  }
  return changes;
}
void addToInventory;
