// Rajarani: one tower wrapped in smaller towers, beside a plain hall.
import { flight, prism, trs } from '../deps.js';
import { addPidha, addPlatform, frameSolids } from '../kit/index.js';
import { link, rect } from '../kit/site.js';
import { onFace } from '../kit/ornament.js';
import { clusteredTower, hallWindow, roofProjection, WARM } from './rajarani_craft.js';

export const PLAN = {
  height: 17.98, // [doc, secondary] F-RAJA-001; taken from the ground, the source does not say
  platform: 0.9, // about 3 ft [secondary, see evidence.js]
  tower: { z: 5.75, width: 8.8, depth: 9.4 }, // [doc, secondary]; which figure is along the axis is not stated
  hall: { z: -4.95, side: 11, height: 9 }, // plan [doc, secondary], height modelled
  deck: { x: 6.7, z0: -11.5, z1: 11.5 }, // modelled
};
const STONE = 'sandstone_red';
const HALL_STONE = 'sandstone_plain'; // calmer blocks than sandstone_red; tinted to the same warm mean
const RED = [255, 232, 214];
const YELLOW = [255, 222, 180];
const { tower, hall, deck } = PLAN;

const HALL = {
  width: hall.side, depth: hall.side, doors: [{ side: 2, w: 1.5, h: 2.7 }],
  windows: [1, 3].map((side) => ({ side, w: 1.8, h: 1.7, y: 1.7, type: 'baluster', n: 5 })),
};
const HALL_ROOF = { badaRatio: 0.52, top: 0.14, eaves: hall.height * 0.52, summit: 8.01 };

/** Middle face of the stepped hall roof at height y, measured from the wall face (negative = behind it). */
const roofAt = (y) => (hall.side / 2) * (0.09 - 0.95 * Math.max(0, (y - HALL_ROOF.eaves) / (HALL_ROOF.summit - HALL_ROOF.eaves)));

function hallMasonry(b, detail) {
  if (detail === 0) for (const k of HALL.windows) onFace(b, k.side, 0, 0, hall.side / 2, () => hallWindow(b, k));
  for (const side of [1, 2, 3]) onFace(b, side, 0, 0, hall.side / 2, () => roofProjection(b, detail, { half: 1.65, roofAt }));
}

export function draw(b, detail) {
  addPlatform(b, { ring: rect(-deck.x, deck.z0, deck.x, deck.z1), height: PLAN.platform, mouldings: 3, detail, material: STONE, tint: RED, seed: 1001 });
  b.at(trs(0, PLAN.platform, 0), () => {
    b.at(trs(0, 0, tower.z), () => clusteredTower(b, detail, { width: tower.width, depth: tower.depth, height: PLAN.height - PLAN.platform }));
    b.at(trs(0, 0, hall.z), () => addPidha(b, {
      ...HALL, height: hall.height, ratha: 3, badaRatio: HALL_ROOF.badaRatio, tiers: [12], finial: 'kalasa', top: HALL_ROOF.top, foot: 'plain', cornice: 2,
      detail, material: HALL_STONE, tint: WARM[HALL_STONE], seed: 1003, mundis: false,
      windows: [], // built in hallMasonry; the frame colliders in solids() still come from HALL
    }));
    b.at(trs(0, 0, hall.z), () => hallMasonry(b, detail));
    link(b, { w: 6, z0: hall.z + hall.side / 2 - 0.3, z1: tower.z - tower.depth / 2 + 0.3, y0: 0, y1: 4.4, material: HALL_STONE, tint: WARM[HALL_STONE] });
  });
  b.use(STONE, YELLOW);
  steps(b);
}

const steps = (mesh) => flight({ from: [0, deck.z0 - 3 * 0.34], dir: [0, 1], width: 2.8, y0: 0, rise: PLAN.platform / 3, run: 0.34, n: 3, tag: 'rajarani:step', mesh });

export function solids() {
  const block = (cz, w, d, y1) => prism(rect(-w / 2, cz - d / 2, w / 2, cz + d / 2), -0.5, y1, 'rajarani:temple');
  return [
    prism(rect(-deck.x, deck.z0, deck.x, deck.z1), -0.5, PLAN.platform, 'rajarani:platform', true),
    block(tower.z, tower.width + 0.34, tower.depth + 0.34, 15),
    block(hall.z, hall.side + 0.4, hall.side + 0.4, 8),
    ...frameSolids(HALL, { y: PLAN.platform, z: hall.z }, 'rajarani:temple'),
    block((hall.z + hall.side / 2 + tower.z - tower.depth / 2) / 2, 6, 1, 5),
    ...steps(),
  ];
}
