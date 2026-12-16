# Content packs

Everything the game knows about rules data, creatures, spells, items, structures and adventure tropes lives here as JSON.
Every folder directly under `content/` (except those starting with `_`) is a **pack**. Packs are merged by `id` at load time;
a later pack (sorted by `pack.json` `priority`, then folder name) overrides or extends an earlier one. Add your own pack by copying `content/core`
to `content/mypack`, trimming it down to what you want to add or change, and running `npm run validate-content`.

| file | what it holds | provenance |
|---|---|---|
| `races.json`, `classes.json`, `skills.json` | 7 races, 11 classes (tables for BAB, saves, spells per day and known), 29 skills (7 SRD skills the game has no use for are dropped by `build.py`) | SRD tables parsed by `tools/srd35/classes.py`; races hand-transcribed; class proficiencies hand-coded from the class text |
| `feats.json` | all 110 SRD feats with prerequisite and benefit text | parsed from the SRD; the 45 whose effects the engine implements are listed in `src/rules/feats.ts` |
| `spells.json` | all 599 SRD spells for the six casting classes | parsed from the SRD; the 188 with effects are listed in `src/rules/spellbook.ts` |
| `weapons.json`, `armor.json`, `goods.json` | 72 weapons, 18 armors and shields, adventuring gear | SRD equipment tables |
| `magic-items.json` | enhancement bonuses, ability items, rings, cloaks, potions, skill items | priced with the SRD formulas |
| `treasure.json` | treasure per encounter, the Treasure table by level, gems, art objects | SRD Treasure chapter |
| `bestiary.json` | 557 creature stat blocks, including 120 dragons | parsed from the SRD monster chapters (`monsters.py`) and the dragon age tables (`dragons.py`); the loader works out biomes, habitat, tags and eligibility |
| `structures.json` | settlements, havens, sites, ferry landings and ports | **authored**. Docks have weight 0 and are placed on shorelines by the world generator |
| `quests.json` | adventure-hook templates | **authored** |
| `names.json` | name pools | **authored** |

The SRD files are generated: edit the parsers in `tools/srd35/` and run `npm run build-content` rather than editing them by hand. See `tools/srd35/README.md`.

## Creatures and the world
Creature environment text becomes biomes (cold -> tundra, hills -> mountain, marsh -> swamp, aquatic -> lakes and oceans, "any" -> all land); underground creatures appear in
dungeons, ruins and lairs. `group` becomes `genotype` (the SRD creature type folded into ten groups) and drives sprites, quest templates and the "Raider / Beast / Undead" titles.
A creature is eligible for random encounters unless it is planar-only, has no attacks, or needs a mechanic the game does not model (gaze, swallow whole, incorporeal).

## Quest template placeholders
`{giver} {town} {town1} {monster} {genotype} {site0} {site1} {site2} {villain} {item} {relic} {role}`.
Stage `site` is a structure id (`lair`, `ruin`, `dungeon`, `oddity`, `camp`), `settlement` (another town), or `origin` (the quest-giving town).
Stage `monster` is `boss`, `minions`, or `none`. Optional `genotype` restricts the monster pool.

## License
The SRD data is Open Game Content under OGL 1.0a; see `docs/OGL.md`. Authored files (structures, quests, names) are original.
