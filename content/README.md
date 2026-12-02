# Content packs

Everything the game knows about rules data, creatures, spells, items, structures and adventure tropes lives here as JSON.
Every folder directly under `content/` (except those starting with `_`) is a **pack**. Packs are merged by `id` at load time;
a later pack (sorted by `pack.json` `priority`, then folder name) overrides or extends an earlier one. Add your own pack by copying `content/core`
to `content/mypack`, trimming it down to what you want to add or change, and running `npm run validate-content`.

| file | what it holds | provenance |
|---|---|---|
| `kins.json`, `cultures.json` | the 13 kins and 13 cultures | numbers imported from the Open00 SRD by `tools/import_srd.py`; descriptions original |
| `skills.json`, `vocations.json` | 22 skills, 7 vocations | SRD numbers; descriptions original. Rank-to-bonus curve is **authored** (`rules/skills.ts`) |
| `weapons.json`, `armor.json` | weapons; 31 armor pieces by slot (helm, torso, gloves, legs, boots, shield) | SRD rows where it lists them (body armor, helmets, greaves, gauntlets); other pieces, prices and half/full plate are **authored** |
| `bestiary.json` | 62 creatures | **authored** (the SRD bestiary is not yet published), then HP/accuracy tuned by `tools/tune-bestiary.ts`; the untuned baseline is `_reference/bestiary.authored-baseline.json` |
| `lores.json`, `spells.json` | 10 spell lores x 10 weaves | Aspects of Nature uses SRD spell names; effects and the other 9 lores are **authored** |
| `items.json` | quality tiers, affixes per slot, trinket bases (belt, neck, ring, cloak), consumables, trade goods, **loot table** | **authored**, keyed to the SRD Treasure Value (1-5) |
| `structures.json` | settlements, havens, sites, ferry landings and ports | **authored** (the SRD defines only Safe Haven results). Docks have weight 0 and are placed on shorelines by the world generator |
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

## Loot table (`items.json` -> `loot`)
`categoryWeights` set how often each slot drops; `genotypeBias` multiplies those weights by creature type (undead drop jewelry, humanoids drop weapons and armor);
`magicChanceByTV` and `maxAffixesByTV` set how often gear is magical and how many affixes it carries at Treasure Value 0-5; trinkets are always magical.
An affix's `slots` list names the categories it can roll on: `weapon`, `shield`, `armor` (any armor piece), `helm`, `torso`, `gloves`, `legs`, `boots`, `trinket` (any trinket), `belt`, `neck`, `ring`, `cloak`.
Affix mods: `cmb`, `def`, `hp`, `mp`, `tsr`, `wsr`, and `skill:<skillId>` (e.g. `skill:perception`, `skill:nature`, `skill:stealth`).

### Drop scaling
`loot.rolls`: gear rolls per fight = 1 + one per `perFoes` extra foes + 1 if the fight is 1.2x the party's strength (+1 more at 2x); each roll succeeds with `chanceBase + chancePerTier*tier + chancePerRatio*(ratio-1)`. `rankRolls` are guaranteed drops for alpha/boss/area/region leaders.
`loot.smart`: `chance` of a party-aware roll, `needWeight` for slots where the hero's gear tier is behind, `skillWeight` favoring weapons for trained skills, and class dampeners for shields and weapons on casters.
