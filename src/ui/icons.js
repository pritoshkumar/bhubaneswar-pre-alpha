// Small drawings for the HUD, as commands for map/canvas.js: the arrow for the next turn and the walker's compass.
import { HUD } from './theme.js';

const DEG = Math.PI / 180;

/** A drawing area of s by s pixels in which world units are pixels, so every command of the painter works. */
export const iconView = (s) => ({ width: s, height: s, scale: 1, cx: s / 2, cz: s / 2 });

/** Where the arrow of each turn points, in degrees clockwise from straight on. */
const POINTS = {
  straight: 0, 'slight-right': 40, right: 90, 'sharp-right': 135, 'slight-left': -40, left: -90, 'sharp-left': -135,
};

/** dir: a turn of turns.js, or 'behind' | 'goal' | 'lost'. */
export function turnIcon(dir, s = 46, color = HUD.accent) {
  const m = s / 2;
  const u = s / 46;
  const w = 5 * u;
  const stroke = (pts) => ({ op: 'lines', lines: [pts], color, width: w, dash: null, cap: 'round' });
  const head = ([x, y], angle) => {
    const at = (f, r) => [x + Math.sin(angle) * f + Math.cos(angle) * r, y - Math.cos(angle) * f + Math.sin(angle) * r];
    return { op: 'poly', pts: [at(9 * u, 0), at(-3 * u, 9 * u), at(-3 * u, -9 * u)], fill: color };
  };
  if (dir === 'goal') {
    return [{ op: 'disc', x: m, y: m, r: 13 * u, stroke: color, width: 4 * u }, { op: 'disc', x: m, y: m, r: 5 * u, fill: color }];
  }
  if (dir === 'lost') {
    return [{ op: 'disc', x: m, y: m, r: 14 * u, stroke: color, width: 4 * u }, stroke([[m - 9 * u, m + 9 * u], [m + 9 * u, m - 9 * u]])];
  }
  if (dir === 'uturn' || dir === 'behind') {
    const arc = Array.from({ length: 13 }, (_, i) => [m - 8 * u * Math.cos(i * 15 * DEG), m - 6 * u - 8 * u * Math.sin(i * 15 * DEG)]);
    return [stroke([[m - 8 * u, m + 15 * u], ...arc, [m + 8 * u, m + 4 * u]]), head([m + 8 * u, m + 6 * u], Math.PI)];
  }
  const a = (POINTS[dir] ?? 0) * DEG;
  const sharp = Math.abs(a) > Math.PI / 2 + 0.1; // the arrow comes back down: bend higher up and reach further out
  const bend = [m - (sharp ? Math.sign(a) * 6 * u : 0), m + (sharp ? -11 : 1) * u];
  const reach = (sharp ? 19 : 11) * u;
  const tip = [bend[0] + Math.sin(a) * reach, bend[1] - Math.cos(a) * reach];
  return [stroke([[bend[0], m + 16 * u], bend, tip]), head(tip, a)];
}

/** heading: compass degrees the player looks to. way: bearing of the way, or null. */
export function compassIcon(heading, way, s = 70) {
  const m = s / 2;
  const u = s / 70;
  const at = (bearing, r) => [m + Math.sin((bearing - heading) * DEG) * r * u, m - Math.cos((bearing - heading) * DEG) * r * u];
  const out = [{ op: 'disc', x: m, y: m, r: 29 * u, fill: HUD.scrim, alpha: HUD.scrimAlpha }];
  for (let b = 0; b < 360; b += 30) {
    if (b % 90) out.push({ op: 'lines', lines: [[at(b, 26), at(b, 22)]], color: HUD.text2, width: 1.4 * u, dash: null, cap: 'butt' });
  }
  for (const [b, letter] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']]) {
    const [x, y] = at(b, 20);
    out.push({ op: 'text', x, y, angle: 0, text: letter, odia: false, size: (letter === 'N' ? 15 : 12) * u, weight: letter === 'N' ? 700 : 600, color: letter === 'N' ? HUD.text : HUD.text2, halo: null });
  }
  out.push({ op: 'poly', pts: [[m, m - 9 * u], [m - 5 * u, m + 7 * u], [m, m + 3.5 * u], [m + 5 * u, m + 7 * u]], fill: HUD.text });
  if (way !== null) {
    out.push({ op: 'poly', pts: [at(way, 35), at(way - 14, 26), at(way + 14, 26)], fill: HUD.accent, stroke: HUD.scrim, width: 1.5 * u });
  }
  return out;
}
