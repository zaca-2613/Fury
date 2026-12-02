import type { BiomeId } from '../content/types';
import { Rng } from '../core/rng';

export const TS = 32; // tile size in px (atlas); the view scales it
const VARIANTS = 4;

function mk(w = TS, h = TS): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; return [c, g];
}
const r = (g: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
const speckle = (g: CanvasRenderingContext2D, rng: Rng, cols: string[], n: number, size = 1) => { for (let i = 0; i < n; i++) r(g, rng.pick(cols), rng.int(0, TS - size), rng.int(0, TS - size), size, size); };

type Painter = (g: CanvasRenderingContext2D, rng: Rng) => void;
const tri = (g: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w / 2, y); g.lineTo(x + w, y + h); g.closePath(); g.fill(); };
const circle = (g: CanvasRenderingContext2D, col: string, x: number, y: number, rad: number) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); };

const PAINT: Record<BiomeId, Painter> = {
  plains: (g, rng) => {
    r(g, '#7fb55a', 0, 0, TS, TS); speckle(g, rng, ['#8cc464', '#74a850', '#98cf70'], 40, 2);
    for (let i = 0; i < 7; i++) { const x = rng.int(2, 28), y = rng.int(4, 28); r(g, '#4f8a3a', x, y, 1, 3); r(g, '#4f8a3a', x + 2, y + 1, 1, 2); }
    if (rng.chance(0.5)) for (let i = 0; i < 3; i++) r(g, rng.pick(['#fff3a0', '#ffffff', '#f7a8c8']), rng.int(3, 28), rng.int(3, 28), 2, 2);
  },
  forest: (g, rng) => {
    r(g, '#3c7a3a', 0, 0, TS, TS); speckle(g, rng, ['#2f6a30', '#4a8a44'], 30, 2);
    const n = rng.int(2, 4); for (let i = 0; i < n; i++) {
      const x = 4 + (i * 24) / n + rng.int(-2, 2), y = 5 + rng.int(0, 14);
      r(g, '#5a3a1e', x + 3, y + 11, 3, 5);
      if (rng.chance(0.5)) { tri(g, '#1f5a2a', x - 1, y + 5, 12, 10); tri(g, '#2a7a36', x, y + 1, 10, 9); }
      else { circle(g, '#256b2e', x + 4.5, y + 7, 7); circle(g, '#32823c', x + 3, y + 5, 4.5); }
    }
  },
  swamp: (g, rng) => {
    r(g, '#5b6b3a', 0, 0, TS, TS); speckle(g, rng, ['#4a5a30', '#6a7a44'], 28, 2);
    for (let i = 0; i < 3; i++) { const x = rng.int(2, 22), y = rng.int(4, 24); g.fillStyle = '#2f5a52'; g.beginPath(); g.ellipse(x + 4, y + 3, 6, 3, 0, 0, 7); g.fill(); r(g, '#4a8a7a', x + 2, y + 2, 3, 1); }
    for (let i = 0; i < 4; i++) { const x = rng.int(2, 28), y = rng.int(8, 26); r(g, '#8a7a3a', x, y - 5, 1, 6); r(g, '#6a4a22', x - 1, y - 7, 3, 3); }
    if (rng.chance(0.5)) { r(g, '#3a2a1a', 20, 6, 2, 12); r(g, '#3a2a1a', 16, 8, 6, 1); r(g, '#3a2a1a', 22, 11, 5, 1); }
    speckle(g, rng, ['#b6e6a0'], 2, 1);
  },
  mountain: (g, rng) => {
    r(g, '#8a8478', 0, 0, TS, TS); speckle(g, rng, ['#7a746a', '#9a9488'], 24, 2);
    const o = rng.int(-2, 2); tri(g, '#5f5a52', 1 + o, 8, 20, 22); tri(g, '#76706a', 12 + o, 4, 19, 26);
    tri(g, '#f2f4f8', 8 + o, 4, 5, 6); tri(g, '#f2f4f8', 18 + o, 9, 7, 8); tri(g, '#4a463f', 20 + o, 14, 4, 16);
    for (let i = 0; i < 3; i++) r(g, '#4a463f', rng.int(2, 28), rng.int(18, 30), 3, 2);
  },
  desert: (g, rng) => {
    r(g, '#e4c27a', 0, 0, TS, TS); speckle(g, rng, ['#d8b468', '#f0d28e'], 30, 2);
    for (let i = 0; i < 3; i++) { const y = 6 + i * 9 + rng.int(-1, 1); g.strokeStyle = '#c9a458'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(10, y - 5, 20, y); g.quadraticCurveTo(26, y + 3, 32, y - 2); g.stroke(); }
    if (rng.chance(0.45)) { const x = rng.int(6, 22), y = rng.int(10, 20); r(g, '#3d8a46', x, y, 3, 10); r(g, '#3d8a46', x - 3, y + 3, 3, 2); r(g, '#3d8a46', x - 3, y, 2, 4); r(g, '#3d8a46', x + 3, y + 5, 3, 2); r(g, '#3d8a46', x + 5, y + 2, 2, 4); }
    if (rng.chance(0.3)) { r(g, '#a8895a', 22, 24, 5, 3); r(g, '#b99a68', 22, 23, 4, 1); }
  },
  tundra: (g, rng) => {
    r(g, '#dfeaf2', 0, 0, TS, TS); speckle(g, rng, ['#cfdce8', '#f4f9fc', '#b8cce0'], 36, 2);
    for (let i = 0; i < 2; i++) { g.fillStyle = '#c3d6e6'; g.beginPath(); g.ellipse(rng.int(6, 26), rng.int(6, 26), 8, 3, 0, 0, 7); g.fill(); }
    if (rng.chance(0.6)) { const x = rng.int(4, 24), y = rng.int(4, 18); tri(g, '#2a4a46', x, y, 8, 12); tri(g, '#35605a', x + 1, y - 3, 6, 8); r(g, '#f4f9fc', x + 2, y - 1, 4, 2); r(g, '#4a3a2a', x + 3, y + 12, 2, 3); }
    r(g, '#9fd0ec', rng.int(2, 24), rng.int(20, 28), 6, 2);
  },
  river: (g, rng) => {
    r(g, '#3b8fd0', 0, 0, TS, TS); speckle(g, rng, ['#4fa6e6', '#2f7cbc'], 30, 2);
    r(g, '#6fb35a', 0, 0, TS, 3); r(g, '#6fb35a', 0, 29, TS, 3); r(g, '#c7b27a', 0, 3, TS, 1); r(g, '#c7b27a', 0, 28, TS, 1);
    for (let i = 0; i < 3; i++) { const y = 8 + i * 7; g.strokeStyle = '#d6f0ff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(rng.int(0, 6), y); g.quadraticCurveTo(14, y - 3, 22 + rng.int(0, 8), y + 1); g.stroke(); }
  },
  lake: (g, rng) => {
    r(g, '#2f7f8f', 0, 0, TS, TS); speckle(g, rng, ['#3b95a6', '#266f7e'], 30, 2);
    for (let i = 0; i < 3; i++) { g.strokeStyle = '#9fe0e8'; g.lineWidth = 1; g.beginPath(); g.ellipse(rng.int(6, 26), rng.int(6, 26), 5, 2, 0, 0, Math.PI); g.stroke(); }
    r(g, '#4cb36a', rng.int(2, 24), rng.int(2, 24), 4, 3); r(g, '#f6a8c0', rng.int(2, 24), rng.int(2, 24), 2, 2);
  },
  ocean: (g, rng) => {
    r(g, '#17335f', 0, 0, TS, TS); speckle(g, rng, ['#1d3f72', '#122a50'], 30, 2);
    for (let i = 0; i < 3; i++) { const y = 6 + i * 9; g.strokeStyle = '#4b7bb8'; g.lineWidth = 1.5; g.beginPath(); for (let x = 0; x <= TS; x += 8) g.quadraticCurveTo(x + 2, y - 3, x + 4, y); g.stroke(); }
    r(g, '#ffffff', rng.int(2, 28), rng.int(4, 26), 3, 1);
  },
};

const biomeAtlas = new Map<string, HTMLCanvasElement>();
export function biomeTile(b: BiomeId, variant: number): HTMLCanvasElement {
  const k = `${b}:${variant % VARIANTS}`; let c = biomeAtlas.get(k);
  if (!c) { const [cv, g] = mk(); PAINT[b](g, new Rng(variant * 977 + b.length * 31 + b.charCodeAt(0))); c = cv; biomeAtlas.set(k, c); }
  return c;
}

// ---------- structures ----------
type SPaint = (g: CanvasRenderingContext2D) => void;
const house = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, wall: string, roof: string) => { r(g, wall, x, y, w, h); tri(g, roof, x - 1, y - 6, w + 2, 7); r(g, '#3a2a1a', x + w / 2 - 1, y + h - 5, 3, 5); r(g, '#ffe27a', x + 1, y + 2, 2, 2); };
const STRUCT: Record<string, SPaint> = {
  village: (g) => { house(g, 3, 14, 10, 9, '#d9b98a', '#a84a32'); house(g, 17, 18, 9, 8, '#cfae7e', '#8a3a28'); r(g, '#6a8a3a', 13, 24, 5, 3); },
  town: (g) => { r(g, '#8a8f98', 1, 24, 30, 3); house(g, 2, 12, 9, 10, '#e0c9a0', '#3a6a9a'); house(g, 13, 8, 10, 14, '#d8c298', '#9a3a3a'); house(g, 24, 15, 7, 8, '#e0c9a0', '#3a6a9a'); r(g, '#c9a24a', 17, 4, 2, 4); },
  city: (g) => { r(g, '#9aa0aa', 1, 10, 30, 18); r(g, '#7a808a', 1, 10, 30, 2); for (let i = 0; i < 6; i++) r(g, '#9aa0aa', 1 + i * 6, 7, 4, 4); r(g, '#b8bec8', 11, 3, 10, 22); tri(g, '#c33', 10, -2, 12, 7); r(g, '#2a2a3a', 14, 20, 4, 8); r(g, '#ffd24a', 3, 15, 3, 3); r(g, '#ffd24a', 26, 15, 3, 3); r(g, '#ffd24a', 14, 9, 4, 3); },
  haven: (g) => { circle(g, 'rgba(160,255,190,.35)', 16, 18, 14); r(g, '#5a3a1e', 14, 16, 4, 12); circle(g, '#3aa65a', 16, 12, 9); circle(g, '#68d684', 13, 10, 4); r(g, '#fff9a8', 8, 8, 2, 2); r(g, '#fff9a8', 22, 14, 2, 2); r(g, '#fff9a8', 18, 5, 2, 2); },
  ruin: (g) => { r(g, '#8d887f', 3, 22, 26, 5); r(g, '#b4afa5', 5, 8, 5, 15); r(g, '#b4afa5', 5, 6, 7, 3); r(g, '#b4afa5', 15, 14, 4, 9); r(g, '#9d988e', 23, 11, 4, 12); r(g, '#6a665d', 22, 9, 6, 3); r(g, '#4a463f', 11, 23, 4, 4); r(g, '#5a8a4a', 8, 24, 3, 2); },
  dungeon: (g) => { r(g, '#4a4458', 2, 6, 28, 22); r(g, '#38334a', 2, 6, 28, 3); g.fillStyle = '#0c0a12'; g.beginPath(); g.moveTo(9, 28); g.lineTo(9, 14); g.quadraticCurveTo(16, 4, 23, 14); g.lineTo(23, 28); g.closePath(); g.fill(); r(g, '#6a6480', 12, 24, 8, 2); r(g, '#5a5470', 13, 21, 6, 2); r(g, '#4a4460', 14, 18, 4, 2); r(g, '#ff6a3a', 5, 16, 2, 3); r(g, '#ff6a3a', 25, 16, 2, 3); },
  lair: (g) => { g.fillStyle = '#2a1410'; g.beginPath(); g.ellipse(16, 22, 14, 8, 0, 0, 7); g.fill(); g.fillStyle = '#0a0404'; g.beginPath(); g.ellipse(16, 22, 8, 5, 0, 0, 7); g.fill(); r(g, '#e8e0cc', 4, 20, 2, 5); r(g, '#e8e0cc', 25, 22, 3, 3); r(g, '#e8e0cc', 21, 12, 5, 2); circle(g, '#e8e0cc', 8, 14, 3); r(g, '#222', 7, 13, 1, 1); r(g, '#222', 9, 13, 1, 1); r(g, '#ff3a3a', 13, 21, 2, 2); r(g, '#ff3a3a', 18, 21, 2, 2); },
  oddity: (g) => { circle(g, 'rgba(210,120,255,.35)', 16, 16, 14); tri(g, '#7a4ac0', 11, 2, 10, 26); tri(g, '#b07aff', 14, 6, 4, 14); r(g, '#e8c8ff', 15, 10, 2, 8); for (const [x, y] of [[5, 6], [26, 9], [7, 24], [25, 25]]) r(g, '#f0d8ff', x, y, 2, 2); },
  ferry: (g) => { r(g, '#2f7f8f', 0, 17, 32, 15); r(g, '#4cb3c4', 2, 22, 6, 1); r(g, '#4cb3c4', 20, 27, 8, 1); r(g, '#8a5a2a', 0, 14, 12, 5); for (let i = 0; i < 4; i++) r(g, '#6a421e', 2 + i * 3, 14, 1, 5); r(g, '#5a3a1e', 3, 8, 2, 7); r(g, '#5a3a1e', 9, 8, 2, 7); r(g, '#d9b98a', 3, 6, 8, 3); g.fillStyle = '#7a4a22'; g.beginPath(); g.moveTo(14, 21); g.lineTo(30, 21); g.lineTo(27, 27); g.lineTo(17, 27); g.closePath(); g.fill(); r(g, '#5a3a1e', 21, 12, 1, 9); tri(g, '#f2e9d0', 22, 12, 7, 8); r(g, '#3a2a1a', 15, 20, 14, 1); },
  port: (g) => { r(g, '#17335f', 0, 18, 32, 14); r(g, '#4b7bb8', 3, 24, 8, 1); r(g, '#4b7bb8', 22, 28, 7, 1); r(g, '#9aa0aa', 0, 12, 32, 7); r(g, '#7a808a', 0, 12, 32, 2); r(g, '#8a5a2a', 2, 6, 6, 6); r(g, '#6a421e', 2, 8, 6, 1); r(g, '#8a5a2a', 9, 8, 5, 4); r(g, '#3a3a4a', 24, 3, 4, 9); r(g, '#c33', 24, 1, 4, 3); g.fillStyle = '#4a3020'; g.beginPath(); g.moveTo(12, 22); g.lineTo(30, 22); g.lineTo(27, 29); g.lineTo(15, 29); g.closePath(); g.fill(); r(g, '#3a2a1a', 20, 6, 2, 16); tri(g, '#f2e9d0', 14, 7, 6, 14); tri(g, '#e0d0b0', 22, 8, 7, 13); r(g, '#c33', 19, 4, 4, 2); },
  camp: (g) => { tri(g, '#c9885a', 3, 12, 14, 14); tri(g, '#7a9ac9', 16, 14, 13, 12); r(g, '#2a1a10', 9, 21, 3, 5); r(g, '#3a2a1a', 11, 27, 10, 2); tri(g, '#ff9a2a', 12, 20, 6, 8); tri(g, '#ffe27a', 14, 23, 3, 5); },
};
const structAtlas = new Map<string, HTMLCanvasElement>();
export function structureTile(type: string, color = '#fff'): HTMLCanvasElement {
  let c = structAtlas.get(type);
  if (!c) {
    const [cv, g] = mk(); (STRUCT[type] ?? STRUCT.oddity)(g);
    // coloured badge so structure kinds are distinguishable at a glance, independent of biome
    circle(g, 'rgba(0,0,0,.65)', 26, 26, 6.5); circle(g, color, 26, 26, 5); g.fillStyle = '#111'; g.font = 'bold 8px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(({ village: 'V', town: 'T', city: 'C', haven: 'H', ruin: 'R', dungeon: 'D', lair: 'L', oddity: '?', camp: 'c', ferry: 'F', port: 'P' } as Record<string, string>)[type] ?? '•', 26, 26.5);
    c = cv; structAtlas.set(type, c);
  }
  return c;
}
export const BIOME_COLOR: Record<BiomeId, string> = { plains: '#7fb55a', forest: '#3c7a3a', swamp: '#5b6b3a', mountain: '#8a8478', desert: '#e4c27a', tundra: '#dfeaf2', river: '#3b8fd0', lake: '#2f7f8f', ocean: '#17335f' };
export const BIOME_LABEL: Record<BiomeId, string> = { plains: 'Plains', forest: 'Forest', swamp: 'Swamp', mountain: 'Mountains', desert: 'Desert', tundra: 'Tundra', river: 'River', lake: 'Lake', ocean: 'Ocean' };
