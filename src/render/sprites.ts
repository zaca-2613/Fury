import type { Monster } from '../content/types';
import type { Character } from '../rules/types';

/** All sprites are drawn on a 16x16 pixel grid and cached; the UI scales them up with nearest-neighbour. */
type G = CanvasRenderingContext2D;
const cache = new Map<string, HTMLCanvasElement>();
function canvas(): [HTMLCanvasElement, G] { const c = document.createElement('canvas'); c.width = 16; c.height = 16; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; return [c, g]; }
const px = (g: G, x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
function shade(hex: string, amt: number) {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16); const f = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// ---------------- party members ----------------
const ELVES = ['halfelf', 'duskelf', 'silverelf', 'starelf'];
export interface Kin { id: string; look: { skin: string; hair: string; scale: number } }
/** Race -> the sprite family it is drawn with, and its colouring. */
const RACE_KIN: Record<string, Kin> = { human: { id: 'man', look: { skin: '#e0b48a', hair: '#5a3a22', scale: 1 } }, dwarf: { id: 'dwarf', look: { skin: '#d9a77c', hair: '#8a4a22', scale: 1 } }, elf: { id: 'duskelf', look: { skin: '#cfd6e6', hair: '#d8d8f0', scale: 1 } }, gnome: { id: 'halfling', look: { skin: '#e0a98a', hair: '#c47a3a', scale: 1 } }, half_elf: { id: 'halfelf', look: { skin: '#e3bf9a', hair: '#6a4a2a', scale: 1 } }, half_orc: { id: 'halforc', look: { skin: '#8aa86a', hair: '#2a2a22', scale: 1 } }, halfling: { id: 'halfling', look: { skin: '#e7b98f', hair: '#7a4a22', scale: 1 } } };
const CLASS_OUTFIT: Record<string, string> = { fighter: 'warrior', barbarian: 'warrior', paladin: 'champion', cleric: 'champion', rogue: 'rogue', monk: 'rogue', bard: 'dabbler', wizard: 'wizard', sorcerer: 'wizard', druid: 'animist', ranger: 'animist' };
export const heroSprite = (c: Pick<Character, 'raceId' | 'classId' | 'portrait'>) => charSprite(RACE_KIN[c.raceId] ?? RACE_KIN.human, CLASS_OUTFIT[c.classId] ?? 'warrior', c.portrait.accent, c.portrait.skin, c.portrait.hair);
export function charSprite(kin: Pick<Kin, 'id' | 'look'>, vocationId: string, accent: string, skin?: string, hair?: string): HTMLCanvasElement {
  const key = `c:${kin.id}:${vocationId}:${accent}:${skin ?? ''}:${hair ?? ''}`; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(); const sk = skin ?? kin.look.skin, hr = hair ?? kin.look.hair; const k = kin.id;
  const big = k === 'stonetroll' || k === 'firbolg'; const small = k === 'halfling' || k === 'dwarf';
  g.save(); if (k === 'halfling') { g.translate(0, 16 * 0.28); g.scale(1, 0.72); } else if (k === 'dwarf') { g.translate(0, 16 * 0.12); g.scale(1, 0.88); }
  // outfit colors by vocation
  const robe = ({ warrior: '#8e98a6', rogue: '#33333f', wizard: shade(accent, -20), animist: '#3b7a48', champion: '#ece4c4', dabbler: '#7a5a38', sage: '#cfd2d8' } as Record<string, string>)[vocationId] ?? '#777';
  const legs = vocationId === 'wizard' || vocationId === 'sage' || vocationId === 'animist' ? robe : '#4a3a2a';
  // legs / feet
  px(g, 5, 12, 2, 3, legs); px(g, 9, 12, 2, 3, legs); px(g, 5, 15, 2, 1, '#2a1a10'); px(g, 9, 15, 2, 1, '#2a1a10');
  if (k === 'halfling') { px(g, 4, 15, 3, 1, '#7a4a22'); px(g, 9, 15, 3, 1, '#7a4a22'); }
  // torso + arms
  px(g, 4, 7, 8, 5, robe); px(g, 4, 11, 8, 1, shade(robe, -35)); px(g, 3, 7, 1, 4, sk); px(g, 12, 7, 1, 4, sk);
  if (big) { px(g, 2, 7, 2, 5, sk); px(g, 12, 7, 2, 5, sk); px(g, 3, 6, 10, 2, shade(sk, -25)); }
  // head
  px(g, 5, 2, 6, 5, sk); px(g, 6, 4, 1, 1, '#111'); px(g, 9, 4, 1, 1, '#111'); px(g, 7, 6, 2, 1, shade(sk, -40));
  px(g, 5, 1, 6, 2, hr); px(g, 4, 2, 1, 3, hr); px(g, 11, 2, 1, 3, hr);
  // kin features
  if (ELVES.includes(k)) { px(g, 3, 3, 2, 1, sk); px(g, 11, 3, 2, 1, sk); if (k === 'silverelf') px(g, 4, 5, 1, 5, hr), px(g, 11, 5, 1, 5, hr); if (k === 'starelf') { px(g, 6, 0, 1, 1, '#fff6a0'); px(g, 9, 0, 1, 1, '#fff6a0'); px(g, 7, 2, 2, 1, '#fff6a0'); } }
  if (k === 'dwarf') { px(g, 5, 6, 6, 4, hr); px(g, 7, 5, 2, 1, shade(sk, -30)); px(g, 6, 9, 4, 1, shade(hr, -30)); }
  if (k === 'orc' || k === 'halforc') { px(g, 6, 6, 1, 1, '#f4f0e0'); px(g, 9, 6, 1, 1, '#f4f0e0'); px(g, 5, 3, 6, 1, shade(sk, -50)); if (k === 'orc') px(g, 4, 7, 8, 1, shade(sk, -20)); }
  if (k === 'stonetroll') { px(g, 5, 2, 6, 1, '#6e7178'); px(g, 6, 3, 1, 1, '#555'); px(g, 10, 5, 1, 2, '#6e7178'); px(g, 4, 9, 2, 1, '#6e7178'); }
  if (k === 'firbolg') { px(g, 4, 0, 1, 2, '#d9cfa8'); px(g, 11, 0, 1, 2, '#d9cfa8'); px(g, 5, 6, 6, 3, hr); }
  if (k === 'wildfolk') { px(g, 5, 5, 1, 1, '#e8a02a'); px(g, 10, 5, 1, 1, '#e8a02a'); px(g, 11, 0, 1, 2, '#6aa84f'); px(g, 12, 1, 1, 1, '#e8a02a'); }
  if (k === 'highman') px(g, 5, 1, 6, 1, '#e8c84a');
  if (k === 'halfling') px(g, 4, 3, 1, 3, hr), px(g, 11, 3, 1, 3, hr);
  // vocation gear
  switch (vocationId) {
    case 'warrior': px(g, 5, 1, 6, 2, '#aab4c0'); px(g, 5, 3, 1, 2, '#aab4c0'); px(g, 10, 3, 1, 2, '#aab4c0'); px(g, 7, 0, 2, 1, accent); px(g, 13, 3, 1, 8, '#e6edf5'); px(g, 12, 10, 3, 1, '#c9a24a'); px(g, 0, 7, 4, 5, accent); px(g, 1, 8, 2, 3, shade(accent, 50)); px(g, 5, 7, 6, 1, '#6a7480'); break;
    case 'rogue': px(g, 4, 1, 8, 3, '#2a2a34'); px(g, 4, 4, 1, 3, '#2a2a34'); px(g, 11, 4, 1, 3, '#2a2a34'); px(g, 5, 3, 6, 1, '#14141a'); px(g, 13, 8, 1, 4, '#d8dee8'); px(g, 12, 12, 3, 1, '#7a5a38'); px(g, 3, 11, 10, 1, '#7a5a38'); px(g, 11, 6, 2, 3, accent); break;
    case 'wizard': px(g, 4, 2, 8, 1, shade(accent, -30)); px(g, 5, 0, 6, 2, shade(accent, -30)); px(g, 7, -1, 3, 1, shade(accent, -30)); px(g, 9, 0, 2, 1, '#ffe27a'); px(g, 1, 3, 1, 12, '#7a5a38'); px(g, 0, 1, 3, 3, '#6ae0ff'); px(g, 1, 2, 1, 1, '#fff'); px(g, 6, 8, 4, 1, '#ffe27a'); break;
    case 'animist': px(g, 4, 1, 8, 1, '#3b7a48'); px(g, 5, 0, 1, 1, '#6aa84f'); px(g, 8, 0, 1, 1, '#6aa84f'); px(g, 10, 0, 1, 1, '#6aa84f'); px(g, 13, 2, 1, 13, '#7a5a38'); px(g, 12, 1, 3, 2, '#6aa84f'); px(g, 6, 9, 4, 2, '#8a6a3a'); break;
    case 'champion': px(g, 5, 1, 6, 2, '#d6dde6'); px(g, 7, -1, 2, 2, accent); px(g, 7, 8, 2, 3, accent); px(g, 6, 9, 4, 1, accent); px(g, 13, 2, 1, 9, '#fff6c0'); px(g, 12, 10, 3, 1, '#e8c84a'); px(g, 0, 6, 3, 6, '#e8c84a'); px(g, 1, 7, 1, 4, accent); break;
    case 'dabbler': px(g, 4, 1, 8, 2, '#5a3a22'); px(g, 11, 0, 2, 2, accent); px(g, 12, -1, 1, 2, '#fff'); px(g, 5, 8, 6, 3, '#9a7a4a'); px(g, 13, 5, 1, 6, '#7a5a38'); px(g, 12, 4, 3, 1, '#b06aff'); break;
    case 'sage': px(g, 5, 1, 6, 1, '#e8e8ee'); px(g, 6, 4, 4, 1, '#222'); px(g, 5, 4, 1, 1, '#222'); px(g, 10, 4, 1, 1, '#222'); px(g, 11, 8, 4, 4, '#8a3a2a'); px(g, 12, 9, 2, 2, '#e8d8a0'); px(g, 5, 8, 6, 1, accent); break;
  }
  g.restore(); cache.set(key, c); return c;
}

// ---------------- monsters ----------------
type Form = 'quad' | 'serpent' | 'fish' | 'spider' | 'rat' | 'frog' | 'biped' | 'skeleton' | 'zombie' | 'wraith' | 'dragon' | 'wyvern' | 'giant' | 'tree' | 'shroom' | 'golem' | 'tentacle' | 'harpy' | 'wisp' | 'gargoyle' | 'leech' | 'thorn' | 'mage' | 'croc' | 'knight' | 'scorpion' | 'troll';
const FORM_BY_GENO: Record<string, Form> = { beast: 'quad', humanoid: 'biped', undead: 'skeleton', dragonkin: 'dragon', vermin: 'spider', giant: 'giant', aberration: 'tentacle', spirit: 'wraith', plant: 'tree', construct: 'golem' };
const FORM_WORDS: [RegExp, Form][] = [[/swarm|rat|rodent|mouse/, 'rat'], [/leech/, 'leech'], [/frog|toad/, 'frog'], [/scorpion|crab|beetle|ant|ankheg|centipede|mantis/, 'scorpion'], [/spider|wasp|hellwasp|bee|fly|locust|stirge|mosquito/, 'spider'],
  [/hydra|snake|serpent|viper|naga|worm|eel|basilisk|lamia|couatl|constrictor|asp/, 'serpent'], [/shark|fish|ray|orca|whale|dolphin|sahuagin|lizardfolk/, 'fish'], [/octopus|squid|kraken|aboleth|beholder|mind flayer|otyugh|carrion|roper|ooze|pudding|jelly|cube|slime|gelatinous|chuul/, 'tentacle'],
  [/dragon|drake|wyrm|dragonne|pseudodragon|dinosaur|deinonychus|tyrannosaurus|elasmosaurus|megaraptor|triceratops/, 'dragon'], [/wyvern|griffon|hippogriff|manticore|chimera|pegasus|roc|owlbear|cockatrice|dire bat|bat/, 'wyvern'], [/harpy|eagle|hawk|owl|raven|bird|vulture|avoral|erinyes|succubus|bralani/, 'harpy'],
  [/skeleton/, 'skeleton'], [/zombie|ghoul|ghast|mummy|mohrg|wight|ooze mephit|corpse|devourer/, 'zombie'], [/wraith|ghost|spectre|shadow|banshee|will-o|wisp|elemental|mephit|xorn|azer|salamander|invisible stalker|phantom|vampire spawn|allip|spirit|djinni|efreeti|marid|genie/, 'wraith'],
  [/lich|vampire|mage|wizard|sorcerer|hag|priest|cleric|druid|shaman|medusa|drow|illithid/, 'mage'], [/treant|tree|shambling|dryad|assassin vine|vine|plant|thorn|twig|blight|shrieker|violet fungus/, 'tree'], [/fungus|myconid|mold|shroom|mushroom|slaad/, 'shroom'],
  [/gargoyle|imp|quasit|gremlin|kobold|stirge/, 'gargoyle'], [/golem|animated|construct|statue|scarecrow|homunculus|shield guardian|iron/, 'golem'], [/troll|ettin|ogre|giant|titan|cyclops|bugbear|minotaur|yeti|ape|gorilla|mammoth|bulette|umber|rhinoceros|elephant|behir|purple worm/, 'giant'],
  [/crocodile|alligator|lizard|monitor|tortoise|turtle|basilisk/, 'croc'], [/knight|captain|warlord|champion|warrior|paladin|templar|marshal|hero|blackguard|barbarian/, 'knight'], [/goblin|orc|hobgoblin|gnoll|human|elf|dwarf|gnome|halfling|bandit|thug|guard|noble|commoner|expert|adept|aristocrat|mercenary|merfolk|centaur|satyr|nymph|pixie|sprite|grig|nixie|kobold|troglodyte|lizardfolk|githyanki|svirfneblin|duergar|aasimar|tiefling|doppelganger|rakshasa|yuan-ti|bugbear/, 'biped'],
  [/wolf|dog|jackal|hound|worg|lion|tiger|bear|boar|badger|cat|panther|leopard|horse|pony|mule|ox|bull|camel|dire|ape|hyena|wolverine|owlbear|displacer|blink dog|winter wolf|phase spider|ape|baboon|fox|stag|deer|lynx|cheetah|rhino|hippo/, 'quad']];
export const monsterForm = (m: Pick<Monster, 'id' | 'name' | 'genotype'> & { base?: string }): Form => { const t = `${m.base ?? m.id} ${m.name}`.toLowerCase().replace(/_/g, ' '); for (const [re, f] of FORM_WORDS) if (re.test(t)) return f; return FORM_BY_GENO[m.genotype]; };

export function monsterSprite(m: Pick<Monster, 'id' | 'name' | 'genotype' | 'color' | 'cr' | 'tags' | 'habitat' | 'base' | 'rank'>): HTMLCanvasElement {
  const key = `m:${m.id}`; const hit = cache.get(key); if (hit) return hit;
  const bid = m.base ?? m.id; const [c, g] = canvas(); const col = m.color, dk = shade(col, -55), lt = shade(col, 45); const form = monsterForm(m); const eye = m.genotype === 'undead' || m.genotype === 'spirit' ? '#7affb0' : '#ff3a3a';
  switch (form) {
    case 'quad': px(g, 3, 6, 10, 5, col); px(g, 3, 5, 10, 1, dk); px(g, 11, 4, 4, 4, col); px(g, 14, 6, 2, 2, dk); px(g, 12, 3, 1, 1, dk); px(g, 14, 3, 1, 1, dk); px(g, 13, 5, 1, 1, eye); px(g, 3, 11, 2, 4, dk); px(g, 6, 11, 2, 4, col); px(g, 9, 11, 2, 4, dk); px(g, 12, 11, 2, 4, col); px(g, 1, 5, 3, 1, dk); px(g, 0, 4, 2, 1, dk); px(g, 14, 8, 1, 1, '#fff'); if (bid.includes('bear')) { px(g, 4, 3, 7, 3, col); px(g, 11, 3, 1, 1, col); } if (bid === 'boar') { px(g, 14, 7, 2, 1, '#f4f0e0'); } if (bid === 'lion') px(g, 10, 3, 3, 5, '#8a5a1a'); if (bid === 'basilisk') { px(g, 5, 4, 1, 2, '#c9a24a'); px(g, 7, 3, 1, 3, '#c9a24a'); px(g, 9, 4, 1, 2, '#c9a24a'); } break;
    case 'croc': px(g, 1, 8, 14, 3, col); px(g, 11, 6, 5, 3, col); px(g, 13, 9, 3, 1, '#f4f0e0'); px(g, 12, 6, 1, 1, eye); px(g, 3, 11, 2, 2, dk); px(g, 9, 11, 2, 2, dk); px(g, 0, 9, 2, 1, dk); for (let i = 2; i < 10; i += 2) px(g, i, 7, 1, 1, dk); break;
    case 'serpent': for (let i = 0; i < 12; i++) px(g, 2 + i, 9 + Math.round(Math.sin(i / 1.6) * 2), 2, 2, i % 2 ? col : lt); px(g, 12, 4, 3, 4, col); px(g, 12, 5, 1, 1, eye); px(g, 14, 7, 1, 2, '#ff6a8a'); if (/hydra/.test(bid)) { px(g, 7, 2, 2, 5, col); px(g, 3, 3, 2, 4, col); px(g, 7, 1, 1, 1, eye); px(g, 3, 2, 1, 1, eye); } if (m.cr > 6) px(g, 12, 3, 3, 1, '#e8c84a'); break;
    case 'fish': px(g, 3, 6, 9, 5, col); px(g, 1, 5, 3, 7, dk); px(g, 11, 7, 2, 2, lt); px(g, 10, 7, 1, 1, '#111'); px(g, 5, 4, 3, 2, dk); px(g, 12, 9, 3, 1, '#f4f0e0'); px(g, 5, 8, 5, 1, lt); break;
    case 'spider': px(g, 5, 6, 6, 5, col); px(g, 10, 5, 4, 4, dk); px(g, 12, 6, 1, 1, '#f33'); px(g, 13, 6, 1, 1, '#f33'); for (let i = 0; i < 4; i++) { px(g, 3 - i % 2, 5 + i * 2, 3, 1, dk); px(g, 11 + i % 2, 9 + i - 2, 3, 1, dk); } px(g, 6, 8, 3, 1, '#c33'); break;
    case 'scorpion': px(g, 3, 9, 8, 4, col); px(g, 11, 8, 3, 3, dk); px(g, 12, 6, 2, 2, dk); px(g, 14, 8, 2, 1, col); px(g, 2, 5, 1, 4, col); px(g, 3, 3, 3, 2, col); px(g, 6, 3, 1, 2, '#f33'); for (let i = 0; i < 3; i++) px(g, 4 + i * 2, 13, 1, 2, dk); break;
    case 'rat': px(g, 4, 8, 8, 4, col); px(g, 11, 7, 4, 3, col); px(g, 14, 8, 2, 1, '#e8a0a0'); px(g, 12, 5, 2, 2, '#e8a0a0'); px(g, 13, 8, 1, 1, '#f33'); px(g, 0, 11, 5, 1, '#d8a0a0'); px(g, 5, 12, 2, 2, dk); px(g, 10, 12, 2, 2, dk); break;
    case 'frog': px(g, 3, 8, 10, 5, col); px(g, 4, 6, 3, 3, col); px(g, 9, 6, 3, 3, col); px(g, 5, 7, 1, 1, '#111'); px(g, 10, 7, 1, 1, '#111'); px(g, 5, 11, 6, 1, lt); px(g, 2, 13, 3, 2, dk); px(g, 11, 13, 3, 2, dk); break;
    case 'leech': for (let i = 0; i < 8; i++) px(g, 3 + i, 9 + (i % 2), 2, 3, i % 2 ? col : dk); px(g, 11, 9, 2, 3, '#a33'); px(g, 12, 10, 1, 1, '#fff'); break;
    case 'biped': case 'knight': { const arm = form === 'knight' ? '#9aa4b0' : col; px(g, 5, 12, 2, 3, dk); px(g, 9, 12, 2, 3, dk); px(g, 4, 7, 8, 5, form === 'knight' ? '#6a7480' : dk); px(g, 3, 7, 1, 4, arm); px(g, 12, 7, 1, 4, arm); px(g, 5, 2, 6, 5, col); px(g, 6, 4, 1, 1, eye); px(g, 9, 4, 1, 1, eye); px(g, 6, 6, 4, 1, dk); if (form === 'knight') { px(g, 5, 1, 6, 3, '#9aa4b0'); px(g, 7, -1, 2, 2, '#c33'); px(g, 13, 2, 1, 10, '#dfe6ee'); px(g, 0, 7, 4, 5, '#6a2a2a'); } else { px(g, 13, 5, 1, 7, '#c8ccd2'); px(g, 12, 11, 3, 1, '#6a4a2a'); if (bid.includes('goblin') || bid === 'gnoll') { px(g, 3, 2, 2, 2, col); px(g, 11, 2, 2, 2, col); } if (bid.includes('orc')) { px(g, 6, 6, 1, 1, '#f4f0e0'); px(g, 9, 6, 1, 1, '#f4f0e0'); } if (bid === 'bandit') px(g, 5, 2, 6, 2, '#3a2a2a'); } break; }
    case 'mage': px(g, 4, 6, 8, 8, dk); px(g, 3, 7, 1, 4, col); px(g, 12, 7, 1, 4, col); px(g, 5, 2, 6, 5, col); px(g, 6, 4, 1, 1, eye); px(g, 9, 4, 1, 1, eye); px(g, 4, 1, 8, 2, dk); px(g, 7, -1, 2, 2, dk); px(g, 13, 1, 1, 13, '#6a4a2a'); px(g, 12, 0, 3, 3, eye); if (bid === 'lich' || bid === 'vampire_lord') { px(g, 5, 2, 6, 5, '#e8e4d4'); px(g, 6, 4, 1, 2, '#111'); px(g, 9, 4, 1, 2, '#111'); px(g, 7, 6, 2, 1, '#111'); } break;
    case 'skeleton': px(g, 5, 2, 6, 5, '#e8e4d4'); px(g, 6, 4, 1, 2, '#111'); px(g, 9, 4, 1, 2, '#111'); px(g, 7, 6, 2, 1, '#111'); px(g, 7, 7, 2, 5, '#d8d4c4'); for (let i = 0; i < 3; i++) px(g, 4, 8 + i * 1.5 | 0, 8, 1, '#e8e4d4'); px(g, 5, 12, 1, 3, '#d8d4c4'); px(g, 10, 12, 1, 3, '#d8d4c4'); px(g, 13, 4, 1, 8, '#a8aab0'); px(g, 3, 8, 1, 4, '#d8d4c4'); px(g, 12, 8, 1, 4, '#d8d4c4'); break;
    case 'zombie': px(g, 5, 12, 2, 3, dk); px(g, 9, 12, 2, 3, dk); px(g, 4, 7, 8, 5, shade(col, -30)); px(g, 2, 7, 3, 2, col); px(g, 11, 7, 3, 2, col); px(g, 5, 2, 6, 5, col); px(g, 6, 4, 1, 1, '#ffe27a'); px(g, 9, 4, 1, 1, '#ffe27a'); px(g, 6, 6, 4, 1, '#411'); px(g, 5, 9, 2, 1, '#411'); if (m.habitat === 'water') { px(g, 3, 13, 10, 1, '#2f7f8f'); px(g, 4, 11, 2, 1, '#4cb36a'); } break;
    case 'wraith': g.globalAlpha = 0.85; px(g, 5, 2, 6, 5, col); px(g, 4, 6, 8, 7, col); px(g, 3, 8, 10, 3, col); for (let i = 0; i < 4; i++) px(g, 4 + i * 2.5 | 0, 13, 2, 2 + (i % 2), shade(col, -20)); g.globalAlpha = 1; px(g, 6, 4, 1, 2, eye); px(g, 9, 4, 1, 2, eye); px(g, 7, 7, 2, 1, '#222'); break;
    case 'wisp': g.globalAlpha = 0.4; px(g, 3, 3, 10, 10, col); g.globalAlpha = 0.8; px(g, 5, 5, 6, 6, col); g.globalAlpha = 1; px(g, 7, 7, 2, 2, '#fff'); px(g, 7, 1, 2, 2, col); px(g, 1, 7, 2, 2, col); px(g, 13, 7, 2, 2, col); break;
    case 'dragon': px(g, 3, 7, 9, 5, col); px(g, 11, 4, 4, 4, col); px(g, 14, 6, 2, 2, dk); px(g, 12, 5, 1, 1, '#ffe27a'); px(g, 11, 2, 1, 2, dk); px(g, 13, 2, 1, 2, dk); px(g, 0, 9, 4, 2, col); px(g, 0, 8, 2, 1, dk); px(g, 3, 12, 2, 3, dk); px(g, 9, 12, 2, 3, dk); px(g, 4, 2, 4, 5, dk); px(g, 3, 3, 2, 3, shade(col, -30)); px(g, 8, 3, 3, 4, dk); px(g, 5, 11, 6, 1, lt); if (m.tags.includes('fire')) px(g, 15, 7, 1, 2, '#ff9a2a'); if (m.tags.includes('frost')) px(g, 15, 7, 1, 2, '#bfe8ff'); if (m.cr >= 14) { px(g, 4, 1, 1, 2, '#e8c84a'); px(g, 7, 1, 1, 2, '#e8c84a'); } break;
    case 'wyvern': px(g, 4, 7, 7, 4, col); px(g, 10, 4, 4, 4, col); px(g, 13, 6, 2, 2, dk); px(g, 11, 5, 1, 1, '#ffe27a'); px(g, 1, 3, 6, 4, dk); px(g, 0, 2, 3, 2, dk); px(g, 8, 3, 5, 3, dk); px(g, 0, 10, 5, 1, col); px(g, 0, 11, 2, 1, '#c3a'); px(g, 6, 11, 2, 3, dk); px(g, 9, 11, 2, 3, dk); break;
    case 'giant': case 'troll': { px(g, 4, 12, 3, 4, dk); px(g, 9, 12, 3, 4, dk); px(g, 3, 6, 10, 6, col); px(g, 1, 6, 3, 6, shade(col, -15)); px(g, 12, 6, 3, 6, shade(col, -15)); px(g, 5, 1, 6, 5, shade(col, 10)); px(g, 6, 3, 1, 1, eye); px(g, 9, 3, 1, 1, eye); px(g, 6, 5, 4, 1, dk); px(g, 14, 2, 2, 8, '#6a4a2a'); px(g, 13, 1, 4, 3, '#8a8a90'); px(g, 3, 9, 10, 1, dk); if (bid.includes('frost')) { px(g, 4, 0, 8, 2, '#e8f4ff'); } if (bid === 'fire_giant') px(g, 4, 0, 8, 1, '#ff7a2a'); if (form === 'troll') { px(g, 3, 5, 10, 2, '#4a7a60'); px(g, 8, 11, 1, 3, '#9ad0b0'); } break; }
    case 'tree': px(g, 6, 8, 4, 8, '#5a3a1e'); px(g, 2, 1, 12, 9, col); px(g, 1, 3, 3, 5, shade(col, -20)); px(g, 12, 3, 3, 5, shade(col, -20)); px(g, 5, 9, 1, 2, '#ffe27a'); px(g, 10, 9, 1, 2, '#ffe27a'); px(g, 3, 9, 2, 5, '#5a3a1e'); px(g, 11, 9, 2, 5, '#5a3a1e'); px(g, 5, 4, 2, 2, shade(col, 40)); px(g, 6, 12, 4, 1, '#3a2a14'); break;
    case 'thorn': px(g, 6, 5, 4, 10, col); for (let i = 0; i < 5; i++) { px(g, 3 + i, 4 + i, 2, 1, dk); px(g, 11 - i, 6 + i, 2, 1, dk); } px(g, 4, 2, 2, 3, col); px(g, 10, 1, 2, 4, col); px(g, 7, 7, 1, 1, '#f33'); px(g, 9, 7, 1, 1, '#f33'); px(g, 5, 14, 6, 2, '#5a3a1e'); break;
    case 'shroom': px(g, 2, 2, 12, 5, col); px(g, 1, 4, 14, 2, shade(col, -25)); px(g, 4, 3, 2, 2, '#fff'); px(g, 9, 2, 2, 2, '#fff'); px(g, 6, 7, 4, 6, '#e8e0cc'); px(g, 5, 13, 2, 2, '#e8e0cc'); px(g, 9, 13, 2, 2, '#e8e0cc'); px(g, 7, 8, 1, 1, '#222'); px(g, 9, 8, 1, 1, '#222'); break;
    case 'golem': px(g, 3, 6, 10, 7, col); px(g, 1, 6, 3, 6, dk); px(g, 12, 6, 3, 6, dk); px(g, 5, 1, 6, 5, shade(col, 15)); px(g, 6, 3, 4, 1, '#ff9a2a'); px(g, 4, 13, 3, 3, dk); px(g, 9, 13, 3, 3, dk); px(g, 6, 8, 4, 2, '#ff9a2a'); for (let i = 0; i < 3; i++) px(g, 4 + i * 3, 11, 1, 1, '#222'); break;
    case 'tentacle': px(g, 4, 3, 8, 6, col); px(g, 5, 1, 6, 3, shade(col, 10)); px(g, 6, 4, 2, 2, '#ffe27a'); px(g, 9, 4, 2, 2, '#ffe27a'); px(g, 7, 5, 1, 1, '#111'); px(g, 10, 5, 1, 1, '#111'); for (let i = 0; i < 5; i++) { px(g, 2 + i * 3, 9, 2, 3, col); px(g, 2 + i * 3 + (i % 2 ? 1 : -1), 12, 2, 3, dk); } break;
    case 'harpy': px(g, 5, 4, 6, 7, col); px(g, 5, 1, 6, 4, shade(col, 25)); px(g, 6, 3, 1, 1, eye); px(g, 9, 3, 1, 1, eye); px(g, 7, 4, 2, 1, '#e8c84a'); px(g, 0, 3, 5, 6, shade(col, -25)); px(g, 11, 3, 5, 6, shade(col, -25)); px(g, 0, 8, 3, 2, col); px(g, 13, 8, 3, 2, col); px(g, 6, 11, 1, 3, '#e8c84a'); px(g, 9, 11, 1, 3, '#e8c84a'); if (bid === 'siren') { px(g, 5, 11, 6, 3, '#6ac0b0'); px(g, 6, 14, 4, 1, '#3a8a8a'); } break;
    case 'gargoyle': px(g, 4, 6, 8, 6, col); px(g, 5, 2, 6, 5, shade(col, 15)); px(g, 4, 1, 1, 2, dk); px(g, 11, 1, 1, 2, dk); px(g, 6, 4, 1, 1, '#ff5a3a'); px(g, 9, 4, 1, 1, '#ff5a3a'); px(g, 0, 3, 4, 6, dk); px(g, 12, 3, 4, 6, dk); px(g, 5, 12, 2, 3, dk); px(g, 9, 12, 2, 3, dk); break;
  }
  if (m.tags.includes('boss') || m.cr >= 14) { px(g, 0, 15, 16, 1, 'rgba(255,215,0,.8)'); }
  // rank marks: alpha = red scar and eyes, boss = gold crown, area boss = crown + red base, region boss = violet aura + crown
  if (m.rank) {
    if (m.rank === 'region') { g.globalCompositeOperation = 'destination-over'; px(g, 0, 0, 16, 16, 'rgba(160,80,255,.35)'); g.globalCompositeOperation = 'source-over'; }
    if (m.rank === 'alpha') { px(g, 1, 1, 2, 1, '#ff3a3a'); px(g, 2, 0, 1, 3, '#ff3a3a'); }
    else { px(g, 4, 0, 8, 1, '#ffd24a'); px(g, 4, -1, 1, 1, '#ffd24a'); px(g, 7, -1, 2, 1, '#ffd24a'); px(g, 11, -1, 1, 1, '#ffd24a'); if (m.rank !== 'boss') px(g, 0, 14, 16, 2, m.rank === 'area' ? 'rgba(255,60,40,.8)' : 'rgba(190,110,255,.9)'); }
  }

  cache.set(key, c); return c;
}
export function sizeOfMonster(m: Pick<Monster, 'genotype' | 'id' | 'name' | 'cr' | 'size'> & { base?: string; rank?: string }): number {
  const f = monsterForm(m); const bySize = ({ Fine: 0.55, Diminutive: 0.6, Tiny: 0.7, Small: 0.85, Medium: 1, Large: 1.15, Huge: 1.3, Gargantuan: 1.4, Colossal: 1.5 } as Record<string, number>)[m.size] ?? 1; const base = bySize * ((['rat', 'frog', 'leech', 'wisp'] as Form[]).includes(f) ? 0.9 : 1);
  return base * ({ alpha: 1.1, boss: 1.2, area: 1.3, region: 1.4 } as Record<string, number>)[m.rank ?? ''] || base;
}
export function drawSprite(ctx: CanvasRenderingContext2D, spr: HTMLCanvasElement, x: number, y: number, size: number, flip = false) {
  ctx.imageSmoothingEnabled = false; ctx.save();
  if (flip) { ctx.translate(x + size, y); ctx.scale(-1, 1); ctx.drawImage(spr, 0, 0, size, size); } else ctx.drawImage(spr, x, y, size, size);
  ctx.restore();
}
