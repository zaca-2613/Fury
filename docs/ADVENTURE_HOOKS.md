# Adventure hooks

Templates live in `content/<pack>/quests.json` (schema: `content/_schema/quest-template.schema.json`).
At runtime `src/quests/quests.ts` instantiates a template into a concrete `Quest` (types in that file).

## How a hook is built
1. **Level.** Standard hooks target party level -1..+1. Stretch hooks target party level +2..+4 and carry a star and a purple tag.
2. **Template.** Chosen by weight, filtered by `source` and `minLevel`.
3. **Locations.** Each stage asks the world generator for a real structure of the required type near the previous stage
   (never reused within a quest). If the world cannot supply one, the template is rejected and another is tried.
4. **Encounters.** `boss` and `minions` are drawn from monsters native to the site's biome and habitat, near the quest level.
   Counts grow with party size (escorts for bosses, more minions per member).
5. **Rewards.** Gold = `40 * level^1.4 * rewardMult * stageMult * partyMult` (x1.5 stretch), XP similar, treasure value 1-5 (SRD Treasure Value).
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
