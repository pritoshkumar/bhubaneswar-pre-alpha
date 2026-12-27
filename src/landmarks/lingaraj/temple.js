// Lingaraj: four units on one axis. Sizes marked [doc] come from the ledger or the sources in evidence.js; the rest is modelled.
import { flight, prism, trs } from '../deps.js';
import { addPidha, addPlatform, frameSolids } from '../kit/index.js';
import { link, rect } from '../kit/site.js';
import { drawHall } from './hall.js';
import { STONE as BODY, weather } from './stonework.js';
import { drawTower } from './tower.js';

export const PLAN = {
  length: 75.65, // [doc] F-LING-001
  breadth: 18.8, // [doc] F-LING-001, without the nisha shrines
  height: 45.11, // [doc, disputed] C-01: 38.71 to 54.86 m elsewhere
  platform: 1, // [doc] F-LING-006, under the two eastern halls
  // z runs from the back of the tower (+) to the front of the bhogamandapa (-).
  tower: { z: 28.425, side: 18.8 },
  porch: { z: 9.3, width: 18, depth: 18.6, height: 27 }, // jagamohana
  dance: { z: -11.22, side: 15.24, height: 9.6 }, // natamandira, 50 ft outside [doc, secondary]
  offering: { z: -28.63, side: 17.15, height: 13.4 }, // bhogamandapa, 56.25 ft outside [doc, secondary]
  hallPlatform: { x: 9.2, z0: -37.825, z1: -2.6 },
  nisha: { width: 5.2, depth: 3.4, height: 10.5, out: 1.35 },
};
const STONE = 'sandstone_dark'; // hall platform and steps, as before; everything that stands on them is BODY
const { tower, porch, dance, offering, hallPlatform: hp, nisha } = PLAN;
// Walls with doors in them: the drawing and the colliders use the same ones. The windows of the porch are above everybody's head.
const NISHA = (side) => ({ width: side ? nisha.depth : nisha.width, depth: side ? nisha.width : nisha.depth, doors: [{ side, w: 1.3, h: 2.5 }] });
const DANCE = { width: dance.side, depth: dance.side, doors: [{ side: 1, w: 1.8, h: 3 }, { side: 3, w: 1.8, h: 3 }] };
const OFFERING = { width: offering.side, depth: offering.side, doors: [{ side: 2, w: 2.2, h: 3.4 }] };
const nishaAt = (side) => ({ 0: [0, tower.z + tower.side / 2 + nisha.out], 1: [tower.side / 2 + nisha.out, tower.z], 3: [-tower.side / 2 - nisha.out, tower.z] })[side];

export function draw(b, detail) {
  const from = b.vertexCount;
  drawRow(b, detail);
  weather(b, detail, from);
}

function drawRow(b, detail) {
  addAt(b, 0, tower.z, () => drawTower(b, { side: tower.side, height: PLAN.height, wall: 0.27 * PLAN.height, blind: [2], flag: 3.4, detail, seed: 1101 }));
  for (const side of [0, 1, 3]) {
    addAt(b, ...nishaAt(side), () => addPidha(b, {
      ...NISHA(side), height: nisha.height, ratha: 3, tiers: [4, 3], badaRatio: 0.5, detail, material: BODY, seed: 1110 + side, mundis: false,
    }));
  }
  addAt(b, 0, porch.z, () => drawHall(b, {
    width: porch.width, depth: porch.depth, height: porch.height, ratha: 5, bada: 'pancha', badaRatio: 0.41, tiers: [7, 5], top: 0.41, bell: 3.2,
    detail, seed: 1102, blind: [0, 2], cornice: 5, walls: 'shrines', panels: [1, 2, 3], lions: true, knobs: 1.5,
    windows: [{ side: 1, w: 3, h: 3.2, y: 3.4, type: 'baluster', n: 5 }, { side: 3, w: 3, h: 3.2, y: 3.4, type: 'baluster', n: 5 }],
  }));
  addPlatform(b, { ring: rect(-hp.x, hp.z0, hp.x, hp.z1), height: PLAN.platform, mouldings: 3, detail, material: STONE, seed: 1105 });
  b.at(trs(0, PLAN.platform, 0), () => {
    addAt(b, 0, dance.z, () => drawHall(b, { ...DANCE, height: dance.height, badaRatio: 0.62, tiers: [3], top: 0.42, detail, seed: 1103, blind: [0, 2], walls: 'bays', knobs: 1.3 }));
    addAt(b, 0, offering.z, () => drawHall(b, { ...OFFERING, height: offering.height, badaRatio: 0.44, tiers: [6], top: 0.25, bell: 1.8, detail, seed: 1104, blind: [0], walls: 'pilasters', panels: [1, 2, 3], panelScale: 0.45 }));
  });
  link(b, { w: 11, z0: porch.z + porch.depth / 2 - 0.4, z1: tower.z - tower.side / 2 + 0.6, y0: -0.3, y1: 10, material: BODY });
  passage(b, { w: 9, z0: dance.z + dance.side / 2 - 0.4, z1: porch.z - porch.depth / 2 + 0.6, y0: -0.3, y1: 6 }, detail);
  passage(b, { w: 9, z0: offering.z + offering.side / 2 - 0.4, z1: dance.z - dance.side / 2 + 0.4, y0: 0.5, y1: 6 }, detail);
  b.use(STONE);
  steps(b);
}

/** Closed link with a low stepped roof, no wider than the link itself: the slabs lie above its collider. */
function passage(b, { w, z0, z1, y0, y1 }, detail) {
  link(b, { w, z0, z1, y0, y1, material: BODY });
  if (detail === 2) return;
  b.use(BODY);
  for (let i = 0; i < 3; i++) {
    const [x, y] = [w / 2 - 0.7 * i, y1 + 0.42 * i];
    b.box(0.25 - x, y - 0.02, z0, x - 0.25, y + 0.14, z1, ['bottom', 'top']);
    b.box(-x, y + 0.14, z0, x, y + 0.42, z1);
  }
}

const steps = (mesh) => flight({ from: [0, hp.z0 - 4 * 0.32], dir: [0, 1], width: 4.2, y0: 0, rise: PLAN.platform / 4, run: 0.32, n: 4, tag: 'lingaraj:step', mesh });
const addAt = (b, x, z, fn) => b.at(trs(x, 0, z), fn);
const block = (cx, cz, w, d, y1, y0 = -0.5) => prism(rect(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2), y0, y1, 'lingaraj:temple');

/** Every unit is a closed solid: there is no way into a hall or the sanctum. */
export function solids() {
  const m = 0.3; // foot mouldings stand proud of the wall face
  const d = tower.side / 2 + nisha.out;
  const [w, n] = [nisha.width + 0.12, nisha.depth + 0.12];
  return [
    block(0, tower.z, tower.side + 2 * m, tower.side + 2 * m, PLAN.height * 0.8),
    block(0, tower.z + d, w, n, nisha.height),
    block(d, tower.z, n, w, nisha.height),
    block(-d, tower.z, n, w, nisha.height),
    block(0, porch.z, porch.width + 2 * m, porch.depth + 2 * m, porch.height * 0.8),
    block(0, (porch.z + porch.depth / 2 + tower.z - tower.side / 2) / 2, 11, 2, 10),
    block(0, dance.z, dance.side + 2 * m, dance.side + 2 * m, dance.height + 1),
    block(0, (dance.z + dance.side / 2 + porch.z - porch.depth / 2) / 2, 9, 4.5, 6),
    block(0, offering.z, offering.side + 2 * m, offering.side + 2 * m, offering.height * 0.8 + 1),
    block(0, (offering.z + offering.side / 2 + dance.z - dance.side / 2) / 2, 9, 2, 6),
    ...[0, 1, 3].flatMap((side) => frameSolids(NISHA(side), { x: nishaAt(side)[0], z: nishaAt(side)[1] }, 'lingaraj:temple')),
    ...frameSolids(DANCE, { y: PLAN.platform, z: dance.z }, 'lingaraj:temple'),
    ...frameSolids(OFFERING, { y: PLAN.platform, z: offering.z }, 'lingaraj:temple'),
    // The miniature shrines on its long sides begin at the height of a forehead and reach over the edge of the platform.
    ...[-1, 1].map((s) => block(s * (offering.side / 2 + 0.27), offering.z, 0.5, 4.94, 4.7, 2.66)),
    prism(rect(-hp.x, hp.z0, hp.x, hp.z1), -0.5, PLAN.platform, 'lingaraj:platform', true),
    ...steps(),
  ];
}
