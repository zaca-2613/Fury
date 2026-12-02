# Adventure hooks

Templates live in `content/<pack>/quests.json` (schema: `content/_schema/quest-template.schema.json`).
At runtime `src/quests/quests.ts` instantiates a template into a concrete `Quest` (types in that file).

## How a hook is built
1. **Level.** Standard hooks target party level -1..+1. Stretch hooks target party level +2..+4 and carry a star and a purple tag.
2. **Template.** Chosen by weight, filtered by `source` and `minLevel`.
3. **Locations.** Each stage asks the world generator for a real structure of the required type near the previous stage
   (never reused within a quest). If the world cannot supply one, the template is rejected and another is tried.
4. **Encounters.** `boss` and `minions` are drawn from SRD creatures native to the site's biome (underground creatures for dungeons, ruins and lairs), near the quest level.
   Group size is chosen so the group's challenge matches the party's strength (see `src/rules/challenge.ts`).
5. **Rewards.** Gold = half the SRD "Treasure Values per Encounter" figure for the quest level, times (stages + 1), scaled by party size / 4 and `rewardMult`. XP = 300 x level x (0.6 + 0.4 x stages), x1.4 for stretch hooks. On completion the party also rolls the SRD Treasure table at the quest level (twice for stretch hooks).
6. **Chain reveal.** Stage 1 is marked on the map on accept. Each later stage stays hidden until the previous stage's `reveal` clue is delivered,
   which also lifts the fog around the next location.

## Sources
- **Board:** 3 public hooks per settlement per week (50% chance that the third is a stretch hook).
- **Guild** (town, city): 4 contracts per week, always including one stretch contract.
- **Tavern:** 2 rumors per week.
- **Encounter:** a wanderer on the road offers a hook; 25% chance it is a stretch hook.
Hooks regenerate weekly and re-scale when party level or size changes.

## Shipped tropes
bounty, clear lair, fetch heirloom, courier, missing person (talk, then rescue), relic chain (fragment, map, hidden cave),
lair trail (lair, lair, queen, villain's ledger, expose the villain who wanted cheap land), haunting, warlord.
Add more by appending to a pack's `quests.json`. No code change is needed unless you add a new stage `kind` with its own resolution rules.
