# Content packs

Everything the game knows about rules data, creatures, spells, items, structures and adventure tropes lives here as JSON.
Every folder directly under `content/` (except those starting with `_`) is a **pack**. Packs are merged by `id` at load time;
a later pack (sorted by `pack.json` `priority`, then folder name) overrides or extends an earlier one. Add your own pack by copying `content/core`
to `content/mypack`, trimming it down to what you want to add or change, and running `npm run validate-content`.

| file | what it holds | provenance |
|---|---|---|
| `kins.json`, `cultures.json` | the 13 kins and 13 cultures | numbers imported from the Open00 SRD by `tools/import_srd.py`; descriptions original |
| `skills.json`, `vocations.json` | 22 skills, 7 vocations | SRD numbers; descriptions original. Rank-to-bonus curve is **authored** (`rules/skills.ts`) |
| `weapons.json`, `armor.json` | weapons and armor | SRD rows for the names it lists; any row marked in `notes` and half plate / shields are **authored** |
| `bestiary.json` | 62 creatures | **authored** (the SRD bestiary is not yet published) |
| `lores.json`, `spells.json` | 10 spell lores x 10 weaves | Aspects of Nature uses SRD spell names; effects and the other 9 lores are **authored** |
| `items.json` | quality tiers, affixes, consumables, trade goods, treasure by level | **authored**, keyed to the SRD Treasure Value (1-5) |
| `structures.json` | settlements, havens, sites | **authored** (the SRD defines only Safe Haven results) |
| `quests.json` | adventure-hook templates | **authored** |
| `names.json` | name pools | **authored** |

## Adapting new material later
Drop reference documents into `content/_reference/` (ignored by the loader). Then ask for a pack to be synthesized from them: new monsters,
spells, items, or quest templates are added as a new pack folder rather than editing `core`, so the originals stay intact.

## Schemas
See `src/content/types.ts` for the TypeScript definitions. `npm run validate-content` checks every pack: required fields, id uniqueness,
cross-references (spells to lores, monsters to biomes, vocations to lores, quest stage site types to structures).

## Quest template placeholders
`{giver} {town} {town1} {monster} {genotype} {site0} {site1} {site2} {villain} {item} {relic} {role}`.
Stage `site` is a structure id (`lair`, `ruin`, `dungeon`, `oddity`, `camp`), `settlement` (another town), or `origin` (the quest-giving town).
Stage `monster` is `boss`, `minions`, or `none`. Optional `genotype` restricts the monster pool.

## License
Powered by Open00. See `ruleset/LICENSE_NOTICE.md`. SRD prose is not reproduced; all descriptive text here is original.
