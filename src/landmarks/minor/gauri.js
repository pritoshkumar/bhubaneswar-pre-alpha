// Gauri beside Kedaresvara: a small tower of the khakhara order without a ribbed cushion, and a square stepped hall in front of it.
// Whole length 10.50, breadth 5.50, height 7.73 m; tower painted red from time to time, hall white-washed [doc]. Heights: Ganguly 1912.
import { makeRng } from '../deps.js';
import { onFace } from '../kit/ornament.js';
import { rathaRing } from '../kit/plan.js';
import { stoneShade } from '../kit/rekha.js';
import { lid } from '../kit/skin.js';
import { darkCorners, guardian, niche } from './great.js';
import { barrel } from './khakhara.js';
import { stairsTo } from './plans.js';
import { finish, rooted } from './small.js';

const RED = finish('plaster_stained', [166, 104, 88]);
const HX = 1.98; // 13 feet from north to south [doc]
const HZ = 1.8; // depth modelled
const PLINTH = 0.46; // raised pavement 1 ft 6 in [doc]

// [height, share of the plan, projection, light]: plinth 0.43, foot 0.67, wall 1.49, lotus band 0.36 at twice the height of the wall part [doc].
const ROWS = [
  [0, 1, 0.12, 0.66], [0.36, 1, 0.12, 1], [0.43, 1, 0.03, 0.6],
  [0.45, 1, 0.1, 0.8], [0.6, 1, 0.13, 1], [0.7, 1, 0.02, 0.6], [0.75, 1, 0.02, 0.6], [0.8, 1, 0.1, 1], [0.92, 1, 0.1, 1], [0.95, 1, 0.01, 0.6], [1, 1, 0.08, 1], [1.08, 1, 0.08, 1], [1.1, 1, 0, 0.65],
  [1.12, 1, 0, 1], [1.8, 1, 0, 1], [1.83, 1, 0.07, 1], [1.93, 1, 0.07, 1], [1.96, 1, 0, 0.65], [2.58, 1, 0, 1],
  [2.6, 1, 0.05, 0.7], [2.68, 1, 0.12, 1], [2.78, 1, 0.13, 1], [2.81, 0.99, 0.02, 0.55], [2.88, 0.99, 0.02, 0.6], [2.91, 0.99, 0.13, 1], [3.05, 0.99, 0.14, 1], [3.09, 0.97, 0, 0.6],
  [3.2, 0.965, 0, 0.8], [3.55, 0.955, 0, 1], [3.6, 0.95, 0.05, 1], [3.7, 0.95, 0.05, 1], [3.73, 0.945, -0.02, 0.6], [4.2, 0.93, 0, 1], [4.25, 0.925, 0.05, 1], [4.35, 0.92, 0.05, 1], [4.38, 0.915, -0.02, 0.6],
  [4.85, 0.885, 0, 1], [4.9, 0.87, 0.05, 1], [4.98, 0.86, 0.05, 0.8],
  [5, 0.8, -0.04, 0.5], [5.27, 0.8, -0.04, 0.5], [5.3, 0.86, 0.1, 1], [5.46, 0.88, 0.14, 1], [5.62, 0.86, 0.08, 1], [5.64, 0.8, 0, 0.7],
];
const FAR = [0, 2, 12, 18, 21, 25, 26, 31, 35, 37, 39, 42, 44];
const TOP = 7.27; // 7.73 m from the ground less the pavement

function tower(b, detail) {
  const shade = stoneShade(makeRng(93), RED.tint);
  const stone = () => b.use(RED.material, RED.tint);
  const rows = detail === 0 ? ROWS : FAR.filter((_, i) => detail === 1 || i % 2 === 0).map((i) => ROWS[i]);
  const plan = detail === 2 ? { hx: HX, hz: HZ, ratha: 1, step: 0 } : { hx: HX, hz: HZ, ratha: 5, step: 0.13 };
  b.bands(rooted(rows.map(([y, k, off, ao]) => ({ ring: darkCorners(rathaRing({ ...plan, hx: HX * k, hz: HZ * k, step: plan.step * k, off })), y, ao, mat: RED.material, rgb: shade() }))));
  stone();
  const y = rows.at(-1)[0];
  lid(b, rathaRing({ ...plan, hx: 0.8 * HX, hz: 0.8 * HZ, step: plan.step * 0.8 }), y);
  // Vault without a cushion: only a plain pot stands on the ridge.
  barrel(b, { lx: 0.88 * HX, lxTop: 0.78 * HX, lz: 0.8 * HZ, y0: y - 0.01, h: 1.12, sag: 0.05, detail });
  const ridge = y + 1.08;
  b.lathe(0, 0, [[0.34, ridge - 0.06], [0.18, ridge + 0.05], [0.29, ridge + 0.2], [0.2, ridge + 0.36], [0.08, ridge + 0.41], [0, TOP]], [12, 6, 4][detail]);
  if (detail === 2) return;
  for (const side of [0, 1, 2, 3]) onFace(b, side, 0, 3.86, (side % 2 ? HX : HZ) * 0.93, () => guardian(b, 0.42, detail));
  if (detail) return;
  for (const side of [0, 1, 3]) {
    const [half, face] = side % 2 ? [HZ, HX] : [HX, HZ];
    for (const [t, d] of [[0, 0], [0.62, 0.13], [-0.62, 0.13], [0.9, 0.26], [-0.9, 0.26]]) {
      onFace(b, side, t * half * 0.94, 1.13, face - d, () => niche(b, t ? 0.32 : 0.7, 0.64, 0.07, 'khakhara', false));
      onFace(b, side, t * half * 0.94, 1.98, face - d, () => niche(b, t ? 0.3 : 0.62, 0.58, 0.07, 'pidha', false));
    }
  }
}

/** Plan of Gauri, entrance towards -z. ground: terrain under it, white: finish of the hall. */
export function gauri(ground, white) {
  const half = 5.25;
  const hall = 5.5;
  return [
    { kind: 'plinth', half: 3.1, z0: -half - 0.45, z1: half + 0.4, h: PLINTH, look: finish('sandstone_dark', [250, 240, 226]) },
    ...stairsTo(ground, { z: -half - 0.48, w: 1.6, top: PLINTH, look: finish('sandstone_dark', [250, 240, 226]) }),
    { kind: 'custom', at: half - HZ - 0.1, y: PLINTH, draw: tower,
      solids: (tag) => [{ kind: 'prism', ring: [[-HX, HZ], [HX, HZ], [HX, -HZ], [-HX, -HZ]], y0: -0.8, y1: 6, tag: `${tag}:temple`, walk: false }] },
    { kind: 'block', at: 0.8, y: PLINTH, w: 2.6, d: 1.5, h: 2.3, look: white },
    { kind: 'hall', at: -half + hall / 2, y: PLINTH, w: hall, wall: 2.35, roof: 1.75, crown: 1.55, tiers: 5, ratha: 7, look: white, seed: 68, door: { w: 0.9, h: 1.65 }, windows: [{ side: 1, y: 0.85, w: 0.95, h: 0.8 }, { side: 3, y: 0.85, w: 0.95, h: 0.8 }] },
  ];
}
