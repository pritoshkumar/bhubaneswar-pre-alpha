// Mukteswar: small, squat, richly cut, on a low platform inside a low octagonal wall. Tower and hall are shaped in mukteswar_form.js; the torana is its own module.
import { MeshBuilder, prism, trs } from '../deps.js';
import { addCompoundWall, addPlatform, frameSolids } from '../kit/index.js';
import { rect } from '../kit/site.js';
import { addHall, addPassage, addTower, STONE as CARVED, wallNiche } from './mukteswar_form.js';

export const PLAN = {
  length: 13.68, breadth: 8.1, height: 10.67, // [doc] F-MUKT-001; mapped outline 14.5 x 8.6 m
  platform: 0.34, // low platform documented (F-MUKT-002), height modelled as one step
  tower: { z: 4.04, side: 5 },
  hall: { z: -2.5, width: 7, depth: 6.8, height: 5.7 }, // lower than the tower: C-08
  // Octagonal wall documented (F-MUKT-003); its size, height and thickness are modelled.
  octagon: { z0: -9.6, z1: 8.9, x: 6.3, cut: 3.4, height: 1.05, thickness: 0.45, opening: 2.1 },
};
const STONE = 'sandstone_red';
const TINT = [255, 203, 170]; // plain ashlar of low wall and platform
const WARM = [157, 100, 76]; // carved stone: red-brown as in the photograph named in mukteswar_form.js, judged by eye
const { tower, hall, octagon: o } = PLAN;
const OCT = [[-o.x + o.cut, o.z1], [o.x - o.cut, o.z1], [o.x, o.z1 - o.cut], [o.x, o.z0 + o.cut], [o.x - o.cut, o.z0], [-o.x + o.cut, o.z0], [-o.x, o.z0 + o.cut], [-o.x, o.z1 - o.cut]];
const enclosure = (b, detail) => addCompoundWall(b, {
  pts: OCT, height: o.height, thickness: o.thickness, coping: 'flat', material: STONE, tint: TINT, detail, tag: 'mukteswar:octagon',
  gates: [{ at: [0, o.z0], width: o.opening }],
});

// A side window closed by a fine diamond lattice is seen in the photograph named in mukteswar_form.js; size and mesh count are modelled.
const HALL = {
  width: hall.width, depth: hall.depth, doors: [{ side: 2, w: 1.1, h: 1.9 }],
  windows: [1, 3].map((side) => ({ side, w: 1.7, h: 1.15, y: 0.95, type: 'diamond', n: 10 })),
};

export function draw(b, detail) {
  addPlatform(b, { ring: rect(-PLAN.breadth / 2, -PLAN.length / 2, PLAN.breadth / 2, PLAN.length / 2), height: PLAN.platform, mouldings: 1, detail, material: STONE, tint: TINT, seed: 951 });
  b.at(trs(0, PLAN.platform, 0), () => {
    b.at(trs(0, 0, tower.z), () => addTower(b, { side: tower.side, height: PLAN.height - PLAN.platform, detail, tint: WARM, seed: 952 }));
    b.at(trs(0, 0, hall.z), () => addHall(b, { ...HALL, height: hall.height, detail, tint: WARM, seed: 953 }));
    addPassage(b, { w: 3.4, z0: hall.z + hall.depth / 2 - 0.3, z1: tower.z - tower.side / 2 + 0.3, h: 2.9, detail, tint: WARM, seed: 954 });
  });
  enclosure(b, detail);
  if (detail) return;
  // Close row of small shrine-shaped niches along the outside of the low wall, as in the photograph; empty, spacing modelled.
  b.use(CARVED, WARM);
  OCT.forEach((p, i) => {
    const q = OCT[(i + 1) % 8];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    const count = Math.floor(l / 0.6);
    for (let k = 0; k < count; k++) {
      const f = (k + 0.5) / count;
      const x = p[0] + (q[0] - p[0]) * f;
      const z = p[1] + (q[1] - p[1]) * f;
      if (i === 4 && Math.abs(x) < o.opening / 2 + 0.9) continue; // the torana pillars stand here
      b.at(trs(x + (n[0] * o.thickness) / 2, 0.08, z + (n[1] * o.thickness) / 2, Math.atan2(n[0], n[1])), () => wallNiche(b, 0.5, 0.76, 0.07));
    }
  });
}

export function solids() {
  const y = PLAN.platform;
  const block = (cz, w, d, y1) => prism(rect(-w / 2, cz - d / 2, w / 2, cz + d / 2), -0.5, y1, 'mukteswar:temple');
  return [
    prism(rect(-PLAN.breadth / 2, -PLAN.length / 2, PLAN.breadth / 2, PLAN.length / 2), -0.5, y, 'mukteswar:platform', true),
    block(tower.z, tower.side + 0.2, tower.side + 0.2, 9),
    block(hall.z, hall.width + 0.26, hall.depth + 0.26, 5),
    ...frameSolids(HALL, { y, z: hall.z }, 'mukteswar:temple'),
    block((hall.z + hall.depth / 2 + tower.z - tower.side / 2) / 2, 3.4, 1, 3.2),
    ...enclosure(new MeshBuilder(), 2),
  ];
}
