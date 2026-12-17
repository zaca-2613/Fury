# Fury's Playground

A tile-based exploration RPG on the **d20 System Reference Document 3.5** (Open Game Content, OGL 1.0a). Endless, seed-based world with fog of war, villages and cities,
dungeons and lairs, ferries and ports, quest chains, a party of up to five, and grid combat using the SRD's rules.

## Run the playtest launcher (web)
```
npm install
npm run dev              # serves http://localhost:5173
npm run typecheck
npm run validate-content # checks the SRD data and the spell/feat tables against each other
npm run smoke            # headless playthrough: all 11 classes, every implemented spell, every random-encounter monster, quests, loot, saves
npm run skills          # checks that skills change outcomes (stealth, Intimidate, Appraise, Search, Survival, ...) and that sneak attack and stealth rules hold
npm run highlevel        # what a level 16-20 party meets and how often it wins, by the difficulty label shown to the player
npm run reach            # verifies every generated place is reachable on foot or by ferry, and that ferry routes run both ways (add a seed count)
npm run magic-table      # regenerates docs/MAGIC_ITEMS.md: every magic item with price, craft cost and time, and observed drop rates
npm run items            # combat simulations of every weapon/armor ability and every scroll, wand, staff and rod (functional checks)
npm run items:balance    # balance report: damage per round of abilities vs plain enchantment, paired party battles (WHAT=weapons|armor|micro|rep, LEVEL, TRIALS, RATIO)
npm run progression      # a party fights up the levels; loot only (add -- --shop to buy gear too; --size 3 --classes cleric,wizard,rogue)
npm run balance          # win rate against groups at encounter level +0/+2/+4 for levels 1-14
npm run encounters       # encounter difficulty mix report
npm run spells           # which SRD spells are implemented, per class and spell level
npm run build-content    # re-generate content/core from the SRD text (needs python3 and the SRD Markdown; see tools/srd35/README.md)
```
On the title screen tick **Playtest tools** for quick-start parties at any level, a dev panel (backtick in the world view: teleport, reveal, spawn fights,
balance simulator, hook report, JSON dumps) and save import/export.

## Standalone app (Windows / macOS)
Electron wraps the same build: `npm run electron` (run locally), `npm run dist:win`, `npm run dist:mac` (electron-builder).
Build each installer on its own OS (or CI runner); macOS DMGs need macOS. These installers have NOT been built or tested.

## Layout
- `content/core/` data pack generated from the SRD (races, classes, skills, feats, spells, weapons, armor, goods, magic items, treasure tables, 557 creatures) plus authored structures, quest templates and names. See `content/README.md`.
- `src/rules/` dice, tables, characters, feats, spells (`spellbook.ts`), items and treasure, units, combat, AI, challenge ratings and ranked creatures. `src/world/` terrain, structures, fog, encounters. `src/quests/` hooks. `src/game/` orchestration, detection, save/load.
- `src/render/` procedural tiles and sprites. `src/ui/` screens. `tools/` validators, simulators and the SRD parsers in `tools/srd35/`.
- `docs/OGL.md` the Open Game License and copyright notice. `docs/ADVENTURE_HOOKS.md` hook schema and generation.

## The ruleset
- **Characters:** the 7 SRD races and 11 core classes, levels 1-20, 29 skills, feats, 4d6 / standard array / 25-point buy ability scores. Hit points, saves, base attack bonus, spell slots and skill points follow the SRD class tables.
- **Combat:** a 5-ft grid. A move action plus a standard action (or a full-round action such as a full attack or charge), iterative attacks, attacks of opportunity, 5-ft steps, flanking and sneak attack, critical threat ranges, damage reduction, energy resistance and immunity, spell resistance, saving throws, and the dying rules (bleed at 0 to -9, dead at -10). Creatures act by their SRD stat blocks.
- **Spells:** 188 SRD spells are implemented (damage, healing, buffs, debuffs, conditions, save-or-die), plus map spells (detect magic, create food and water, find the path and more). Wizards, clerics, druids, paladins and rangers prepare spells (clerics can convert any slot to a cure spell); sorcerers and bards know a few and cast freely.
- **Class features:** rage, sneak attack, smite evil, lay on hands, turn undead, bardic inspire courage, flurry of blows, favored enemy, fighter bonus feats, and the weapon, armor and shield proficiencies of every class.
- **Encounters:** 557 SRD creatures are parsed (including the ten true dragons in all twelve age categories); 390 appear in random encounters (the rest are planar-only or need gaze attacks). Difficulty is measured in encounter levels (each +2 CR doubles power). The mix is 60 even / 10 easier / 5 much easier / 10 harder / 5 much harder (weights normalized, since they sum to 90). "Much harder" fights are built around a ranked creature (an SRD "advanced" version with extra Hit Dice): 75% alpha, 10% boss, 10% area boss, 5% region boss. Creatures with damage reduction the party cannot pierce (a stone golem's 10/adamantine against weapons that are not adamantine, an incorporeal wraith against mundane weapons) are never chosen for a party that has no way to hurt them. Silver, cold iron and adamantine weapons are sold in bigger towns and turn up as loot. Above level 13 the party's effective strength is discounted (`HIGH_LEVEL_DRAG`), because the SRD's high challenge ratings assume optimized play. Creatures with class levels in their name (a mummy lord, an aboleth mage) cast real spells; dragons use their breath weapon and frightful presence. Spot and Listen set how far away you notice them and how much you learn; Hide and Move Silently against their senses set your odds of slipping away.
- **Skills that matter:** Hide and Move Silently (slipping past encounters, fleeing, starting hidden), Spot, Listen and Knowledge (how far away and how much you learn), Survival (foraging), Intimidate (shaken or frightened foes, a combat action), Bluff (feint: the next attack ignores Dex, so sneak attack applies), Heal (stabilize dying allies), Tumble (past attacks of opportunity), Escape Artist (grapples), Concentration (casting while threatened), Appraise (selling) and Diplomacy (buying, hiring), Search (more caches on the road, hidden chests in cleared sites), Open Lock and Disable Device (those chests and their traps), Decipher Script (inscriptions reveal the map), Gather Information (extra tavern rumors), Perform, Profession and Craft (earn coin), Swim and Climb (fording rivers, steep ground), Sense Motive (deliveries), Spellcraft (damaging spells can score a spell critical hit for double damage: threat on a natural 20, widening by one per 6 points to 16-20, confirmed by a Spellcraft check against 18 + spell level; and +1 per 3 points on the caster level check to overcome spell resistance), plus the SRD synergies. Disguise, Forgery, Handle Animal, Ride, Sleight of Hand, Speak Language and Use Magic Device were removed as unused: the game has 29 skills.
- **Stealth and sneak attack:** sneak attack applies against flanked, flat-footed, stunned, blinded, held, feinted or unaware foes, and from hiding. When the party chooses to fight an encounter it spotted, rogues start hidden (the first attack is a sneak attack and ends hiding; foes can spot a hidden hero who gets close). At ruins, dungeons and lairs, rogues can roll to sneak in (Hide and Move Silently against the defenders' Spot and Listen; armor penalties apply).
- **Village rumors:** a village will tell you about the nearest town or city once a week. Gather Information decides the answer: wrong or vague at low scores, roughly right, then exact with the place marked on your map.
- **Reachability:** the world is checked when it is generated: any place cut off by water with no chain of ferries and ports back to the start is left out (about 0.3% of places), and every ferry route runs both ways. Checked out to 300 tiles from the start; beyond that places are generated as they come.
- **Crafting and selling:** every shop has a Craft tab. A magic item costs 1.25 x its market value and takes 1 day (minor), 3 days (medium) or 7 days (major); villages make minor items, towns up to medium, cities all. Orders are collected in the shop where they were placed, and you can wait in town until they are ready. The Sell tab can sell all gems, art objects and trade goods at once, or do it automatically whenever the party enters a shop. The full item list is in `docs/MAGIC_ITEMS.md`.
- **Treasure:** the SRD treasure tables by encounter level, scaled by each creature's Treasure entry and by party size; gems, art objects, masterwork gear and magic items priced by the SRD formulas. Starting wealth is the class average, spent on a kit that follows the fighting style you choose.
- **Equipment:** main hand + off hand (shield, a second one-handed weapon, or empty for a two-handed weapon); helm, armor, gloves, legs, boots; belt, necklace, two rings, cloak. Items list their real stats and what changes if a chosen hero wears them.
- **Water:** lakes and oceans are impassable on foot. Ferry landings (lakes) and ports (oceans) sit on shorelines; each lists other docks on the same water with a price and travel time. Crossings eat rations and can meet sea creatures.
- **Food:** each living member eats a ration a day. Press F to forage (a quarter day): a Survival check against DC 10, adjusted by terrain, yields 1d4-1 rations plus one per 5 over the DC.

## Known simplifications
- The SRD has no XP award table, encounter-level table or character wealth table. XP is 300 x EL (shared by the party, less for easy fights), pacing levels at about 13 even fights as the SRD suggests; encounter levels use 2^(CR/2); party strength is calibrated by simulation (`PARTY_FACTOR` in `src/rules/challenge.ts`).
- Heroes have one class (no multiclassing, prestige classes, domains, familiars or animal companions). Level-ups are automatic from per-class priorities (skills, feats, spells); you choose at creation. Wizards, clerics, druids, rangers and paladins can prepare any implemented spell on their class list that they have slots for (no spellbook tracking or domain slots). 188 of 599 SRD spells are implemented; the rest are in the data but not offered.
- Creatures keep their stat blocks, but spell-like abilities, gaze attacks, incorporeal creatures, swallow whole, trample and most special attacks beyond poison, paralysis, level drain, grab, constrict, breath weapons, regeneration and energy damage are not modeled, and creatures that rely on them are kept out of random encounters. Swarms attack automatically. Creatures die at 0 HP (heroes use the dying rules).
- Diagonal moves cost 1.5 squares, no encumbrance, no ammunition tracking or reloading, a creature occupies one square regardless of size (its reach still applies), ranged attacks do not provoke attacks of opportunity, casting while threatened uses a concentration check instead of provoking.
- Tumble avoids attacks of opportunity on a DC 15 check without the SRD's half-speed rule; Climb and Swim checks happen when entering steep ground or a river rather than on every tile.
- Resting restores all hit points and spells (the SRD's slow healing is skipped). Raising the dead costs 150 gp per level at a temple.

## License
Fury's Playground is an independent production, not affiliated with or endorsed by Wizards of the Coast. It uses the System Reference Document v3.5 (Open Game Content) under the Open Game License v1.0a; the license text and copyright notice are in `docs/OGL.md` and on the title screen. Product Identity named in the SRD is not used. Game code and authored content (structures, quest templates, names) are original.
