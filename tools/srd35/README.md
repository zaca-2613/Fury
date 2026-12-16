# SRD 3.5 ingestion

Parses the System Reference Document v3.5 (Open Game Content) into `content/core/*.json`.

Source: the Markdown conversion of the original Wizards of the Coast SRD at https://github.com/olimot/srd-v3.5-md (OGC under OGL 1.0a).
Clone it next to the project (default path `../ruleset-d20/srd35md`, or set `SRD35=/path/to/srd35md`) and run:

```
python3 tools/srd35/build.py
npm run validate-content
```

The SRD text itself is not committed; only the parsed JSON, these scripts and the license (`docs/OGL.md`) are.
d20srd.org was deliberately not scraped: its Terms of Use forbid using its files to build a database.

| script | parses |
|---|---|
| `classes.py` | skills and the 11 core classes (tables, class skills, proficiency text) |
| `equipment.py` | weapons, armor and shields, adventuring gear |
| `monsters.py` | 437 stat blocks, including attacks, speeds, saves, special qualities and environment |
| `dragons.py` | the ten true dragons in twelve age categories (breath weapon, frightful presence, damage reduction) |
| `spells.py` | 599 spells (class lists from the Level line) and the feats |
| `treasure.py` | the treasure tables |
| `build.py` | combines the parsers, adds the hand-coded races, class proficiencies and magic items, writes the JSON |
