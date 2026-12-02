# Darkmaster Tiles

Tile-based exploration RPG on the Open00 System (the rules engine behind Against the Darkmaster). Procedural, endless, seed-based world with fog of war.

## Run the playtest launcher (web)
```
npm install
npm run dev            # serves http://localhost:5173
npm run typecheck
npm run validate-content
npm run encounters     # encounter difficulty report
npm run balance        # gear vs level combat matrix (slow)
npm run progression    # a party fights up the levels, equipping only drops (add -- --shop to buy gear too)
npm run spells         # spell power audit
npm run smoke          # headless engine playthrough: chargen, battles, exploration, quest chain, save/load
```
On the title screen tick **Playtest tools** for quick-start parties at any level, a dev panel (backtick in the world view: teleport, reveal, spawn fights,
balance simulator, hook report, JSON dumps) and save import/export.

## Standalone app (Windows / macOS)
Electron wraps the same build: `npm run electron` (run locally), `npm run dist:win`, `npm run dist:mac` (electron-builder).
Build each installer on its own OS (or CI runner); macOS DMGs need macOS. These installers have NOT been built or tested yet.

## Layout
- `content/` data packs (see `content/README.md`): kins, cultures, vocations, bestiary, spells, items, structures, quest templates.
- `src/rules/` dice, characters, items, combat, spells. `src/world/` terrain, structures, fog, encounters. `src/quests/` hooks. `src/game/` orchestration, save/load.
- `src/render/` procedural tiles and sprites. `src/ui/` screens. `tools/` validators, SRD importer, simulators.
- `docs/ADVENTURE_HOOKS.md` hook schema and generation.

## Systems worth knowing
- **Equipment:** main hand + off hand (shield, a second one-handed weapon, or empty for a two-handed weapon); helm, torso, gloves, legs, boots; belt, necklace, two rings, cloak. Dual wielding: both attacks take -20 (SRD).
- **Encounters:** difficulty mix of 60 even / 10 easier / 5 much easier / 10 harder / 5 much harder (weights normalized, since they sum to 90). "Much harder" fights are built around a ranked creature: 75% alpha, 10% boss, 10% area boss, 5% region boss (weaker parties get a lower rank). Perception sets how far away you spot them and how much you learn; stealth and distance set your odds to slip away. `npm run encounters` prints the mix.
- **Water:** lakes and oceans are impassable on foot. Ferry landings (lakes) and ports (oceans) sit on shorelines; each lists other docks on the same water with a price and travel time (ferries 8 tiles/day, ocean ships 15 tiles/day, authored). Crossings eat rations and can meet sea creatures. Quest generation prefers sites you can walk to, and every quest shows the distance, direction and travel time to its first objective, flagging objectives across water.
- **Gear and balance:** `npm run balance` prints win rate and HP lost for a geared vs starter-kit party of five against five foes at +0/+1/+2 levels. Creature stats were tuned with `tools/tune-bestiary.ts` (authored baseline kept in `content/_reference/bestiary.authored-baseline.json`) so a reasonably geared party wins +1 fights almost always and +2 fights about three times in four.
- **Items explain themselves:** every item lists its real stats (damage cap, armor type and Defense, penalties, enchantments in plain words). The Pack, shops and equipment slots also show what changes if a chosen hero wears it, using the same numbers as the character sheet.
- **Loot:** gear tier follows the toughest foe's level (L1-3 tier 1, up to tier 5 at L13+). Bigger and harder fights roll more drops with a higher chance, and ranked leaders guarantee drops. 80% of rolls are aimed at slots the party is behind in (and weapons the hero is trained in). Enchantment odds and quality rise with tier. Tune it in `content/core/items.json` (`loot`).
- **Spells:** battle-only spells (damage, conditions, debuffs, combat buffs), map-only spells (skill buffs, detections, scouting), and both (healing). Map buffs last half a day. `npm run spells` audits every spell's power per cast against a same-level creature.
- **Weapons:** characters start with a weapon for each combat skill they invested in (a bow for Ranged, a sword for Blades, and so on). Drawing a weapon from the pack in battle costs your action if an enemy is adjacent, otherwise one step of movement.
- **Food:** each living member eats a ration a day. Press F to forage (Nature + half Hunting, helped by terrain and party members; a quarter day; 1d4-1 rations plus skill bonuses).

## Known simplifications
- Attack/critical tables, the skill-rank curve and a flat +4 HP per level are authored, since the SRD does not publish numeric tables for them.
- Combat is one action per turn on a grid, not the SRD's nine-phase round. 10 of 38 spell lores exist. Encumbrance, mounts and ships are not modeled.
- Ocean and lakes are impassable except by ferry or port; rivers can be forded. Docks list at most 8 nearby destinations on the same body of water.

Darkmaster Tiles is an independent production and is not affiliated with Open Ended Games, Inc. It is published under the Powered by Open00 Third Party License. Powered by Open00 is a Open Ended Games, Inc copyright.
