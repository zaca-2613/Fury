# Ruleset → Code Index

Source: Open00 SRD, https://srd.vsdarkmaster.com/ (compiled from Against the Darkmaster Core Rules v1.5).
Local copy: `ruleset/srd/*.html` and plain text in `ruleset/srd/text/*.txt` (32 pages, downloaded 2026-12-01).
License: **Powered by Open00 Third Party License** (not the OGL). Mechanics and the names of creatures, locations and entities may be reused.
Book art and text may not be reused or translated. The Against the Darkmaster and Open Ended Games logos may not be used.
Required notice text is in `LICENSE_NOTICE.md`.

Rule: implement mechanics and tables as our own data. Do not copy SRD prose into the game, and write original flavor text.

## Module map

| Code module | SRD pages | Contents to implement |
|---|---|---|
| `rules/dice` | core-mechanics-dice, roll-types | d100, d10, d5. Unmodified and Open-Ended rolls (high and low). |
| `rules/skills` | core-mechanics-skill-rolls, character-skills | 22 skills in 6 categories (Armor, Combat, Adventuring, Roguery, Lore, Body). Difficulty modifiers, helping, tools. |
| `rules/saves` | core-mechanics-save-rolls | Toughness and Willpower saves, SR table, points of failure. |
| `rules/attack` | core-mechanics-attack-rolls | Combat Bonus, attack tables per weapon type, damage types, critical tables, fumbles. |
| `rules/spellcasting` | core-mechanics-spell-casting-rolls, magic-spell-lores | Casting table, concentration, bolt and area spells, resonance, failure, overcasting, MP cost equal to the Weave. |
| `chargen/stats` | character-stats | 6 stats (Brawn, Swiftness, Fortitude, Wits, Wisdom, Bearing) and the generation method. |
| `chargen/kins` | character-kins | All 13 kins in the table. Stat mods, move, resistances, special traits. |
| `chargen/cultures` | character-cultures | Culture skill ranks, outfitting, starting Wealth Level. |
| `chargen/vocations` | character-vocations | 7 vocations (Warrior, Rogue, Wizard, Animist, Champion, Dabbler, Sage). Development Points per category per level, vocational bonuses, spell lore access. |
| `chargen/derived` | character-derived-attributes | Move rate, Defense, saves, HP, MP, size. |
| `items/wealth` | equipment-wealth-level | Wealth Level (WL), availability, barter, item quality. **Treasure Value 1-5**, which is the loot system. |
| `items/armor`, `items/weapons`, `items/gear`, `items/mounts` | equipment-* | Item tables, weapon qualities, encumbrance levels. |
| `items/encumbrance` | equipment-encumbrance | Encumbrance Level (EL) feeds overland and combat movement. |
| `combat/round` | combat-rounds | Tactical Round Sequence phases, action declaration, readied and multi-round actions. |
| `combat/movement` | combat-movement | Battlefield areas, full and half movement, arduous terrain. |
| `combat/conditions` | combat-conditions | Dying, Engaged, Frightened, Held, Incapacitated, Prone, Stunned, Surprised, Flanking, On Rear, Weary. |
| `combat/options` | combat-options | Aim, Charge, Mounted, Two Weapons, Disarm, Feint, Knock Down, Shield Bash. |
| `combat/health` | combat-health | HP, Bruised Value, bleeding, injuries, death, poison, disease, soul damage, herbs. |
| `world/travel` | travel-journeys | Overland Movement km/day by EL and terrain class. Water speeds and winds. Pathfinding. |
| `world/hazards` | travel-hazards, travel-perils | 6 hazard categories, resolution, chases, starvation, falling, heat and cold, drowning, visibility, foraging. |
| `world/havens` | travel-safe-havens | Camping, Safe Haven generator. |
| `magic/grimoire` | grimoire-aspects-of-nature | Spell data. **Only 1 of 38 lores is present.** |

## What the SRD defines for the world (answers to the Task 2 conditionals)

- **Terrain:** three movement classes only.
  - Normal: roads, plains, light forest.
  - Rough: woods, hills, desert.
  - Arduous: mountains, bogs and swamps, jungle, thick forest, underground.
  - Safe-haven terrain classes are Exposed, Dangerous Areas, Darklands and Normal.
  - Region density classes are Populated, Wilderness, Wasteland.
  - There is **no biome list**. The brief's fallback applies: forest, swamp, mountain, desert, tundra, river, lake, ocean, plains.
  - The fallback biomes map onto the movement classes above.
- **Structures:** none defined as map features. The only places are the Safe Haven generator results (Place column):
  - Half-Elven Lord, Elven Wizard, Mannish Clan-chief, Aenth, Wildfolk Animist, Dwarven Warlord, Wavemistress, Folk-Hero, Halfling Elders, High-Mannish Noble.
  - Several Special Features add to these, for example Tree-top Village, Cloistered Village, Secluded Farmstead, Sacred Grove, Crystal Cave, Hidden Harbour, Thieves' Hideout and Enchanted Palace.
  - There are **no villages, towns, cities, ruins, dungeons or lairs as structure types**. The brief's fallback applies and we add them.
  - Safe Havens feed in as a special "haven" structure type.
- **Creatures:** the SRD has no bestiary. The index page says "coming soon". The kins table includes Orc and Half-Orc.

## Gaps and risks

1. Bestiary missing, so monster stats must be authored by us. We use the SRD combat and save mechanics with original stat blocks.
2. Grimoire is 1 of 38 lores in the SRD. The other 37 would have to be designed by us, or taken from the full Core Rules, which cost $24.99 and cannot be redistributed.
3. Attack tables and critical tables are described but I haven't checked whether the SRD pages carry the full numeric tables. This needs a parse pass (`combat/tables`). If they are missing, we need our own tables with the same shape.
4. Kin count: the table has 8 rows and the index claims 13. This needs a check when the importer is built.
5. DriveThruRPG (Quickstart PDF) is behind a Cloudflare challenge and was not used. The only other direct download on vsdarkmaster.com is the adventure *The Beast of Willow Lake*, which isn't the rules.
6. Loot is only Treasure Value 1-5 and Wealth Level. There are no magic item tables, so item generation uses TV plus our own affix tables.
