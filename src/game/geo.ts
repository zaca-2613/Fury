export interface Offset { dist: number; dir: string }
const DIRS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
export function offset(from: { x: number; y: number }, to: { x: number; y: number }): Offset {
  const dx = to.x - from.x, dy = to.y - from.y; const dist = Math.round(Math.hypot(dx, dy));
  return { dist, dir: dist === 0 ? 'here' : DIRS[Math.round((((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) / 45) % 8] };
}
/** Rough travel time on foot: mixed terrain averages about 4 tiles a day, and paths are ~30% longer than a straight line. */
export const walkDays = (dist: number) => Math.max(0.5, Math.round(((dist * 1.3) / 4) * 2) / 2);
export const fmtDays = (d: number) => (d < 1 ? 'less than a day' : `about ${d % 1 ? d.toFixed(1) : d} day${d === 1 ? '' : 's'}`);
