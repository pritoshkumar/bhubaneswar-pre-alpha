// Views that planting must not close: the Lingaraj tower seen across Bindusagar (VP-07, VP-08, VP-17) and along Rath Road
// (VP-18). The real skyline has trees in it, so a tree is refused only if it would hide more than the foot of the tower.
import { closestOnRing, contains } from '../shared/poly.js';

const EYE = 1.6;
const TOWER = Object.freeze({ height: 45.11, half: 9, back: 26 }); // C-01: government record, disputed. back: the tower stands west of the anchor
const FOOT = 1 / 3; // share of the tower, from the ground, that greenery may cover
const CLEAR = 5; // metres kept free on either side of a line, whatever the crown
const ROAD_VIEW = 350; // metres of Rath Road in front of the main gate

const cache = new WeakMap();

/** { targets: [[x, z]...], eyes: [[x, z]...], road: [[x, z]...] }; road is the part of eyes on Rath Road. Empty when the world has no Lingaraj. */
export function lingarajViews(world) {
  if (!cache.has(world)) cache.set(world, find(world));
  return cache.get(world);
}

function find(world) {
  const temple = world.landmarks.lingaraj;
  if (!temple) return { targets: [], eyes: [], road: [] };
  const a = (temple.axisDeg * Math.PI) / 180;
  const tower = [temple.anchor[0] - Math.sin(a) * TOWER.back, temple.anchor[1] + Math.cos(a) * TOWER.back];
  const road = roadEyes(world, temple);
  return { targets: [tower, temple.anchor], eyes: [...bankEyes(world, tower), ...road], road };
}

/** Points on the bank, 5 m inland, from which the tower is seen across the water. */
function bankEyes(world, tower) {
  const tank = world.water.find((w) => w.landmark === 'bindusagar');
  if (!tank) return [];
  const out = [];
  each(tank.outer, true, 6, (x, z, dx, dz) => {
    const eye = [x - dz * 5, z + dx * 5]; // outward of a counter-clockwise ring
    const d = Math.hypot(tower[0] - eye[0], tower[1] - eye[1]);
    const over = [eye[0] + ((tower[0] - eye[0]) / d) * 30, eye[1] + ((tower[1] - eye[1]) / d) * 30];
    if (contains(tank.outer, ...over)) out.push(eye);
  });
  return out;
}

function roadEyes(world, temple) {
  const gate = temple.precinct?.gates.find((g) => g.id === 'main');
  if (!gate) return [];
  const out = [];
  for (const e of world.streets.edges) {
    if (e.name !== 'Rath Road') continue;
    each(e.pts, false, 2, (x, z) => {
      const [dx, dz] = [x - gate.at[0], z - gate.at[1]];
      const d = Math.hypot(dx, dz);
      if (d < ROAD_VIEW && dx * gate.outDir[0] + dz * gate.outDir[1] > 0.5 * d) out.push([x, z]);
    });
  }
  return out;
}

function each(pts, closed, step, visit) {
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const count = Math.max(1, Math.round(l / step));
    for (let k = 0; k < count; k++) visit(a[0] + ((b[0] - a[0]) * (k + 0.5)) / count, a[1] + ((b[1] - a[1]) * (k + 0.5)) / count, (b[0] - a[0]) / l, (b[1] - a[1]) / l);
  }
}

/** Would a plant with this height and crown radius at (x, z) hide more than the foot of the tower from any of the views? */
export function closesView(world, x, z, height, crown) {
  if (height <= 3) return false;
  const { targets, eyes, road } = lingarajViews(world);
  if (road.some((p) => Math.hypot(p[0] - x, p[1] - z) < CLEAR + 0.2)) return true; // the axis itself stays open, however low the tree
  return eyes.some((eye) =>
    targets.some((t) => {
      const [dx, dz] = [t[0] - eye[0], t[1] - eye[1]];
      const far = Math.hypot(dx, dz);
      const along = ((x - eye[0]) * dx + (z - eye[1]) * dz) / far;
      if (along < -crown || along > far - TOWER.half) return false;
      const aside = Math.abs((x - eye[0]) * dz - (z - eye[1]) * dx) / far;
      if (aside > Math.max(CLEAR, (TOWER.half * Math.max(0, along)) / far + crown + 1)) return false;
      const near = Math.max(1, along - crown);
      return (height - EYE) / near > (FOOT * TOWER.height - EYE) / far;
    }),
  );
}

/** Outer corners of landmark tanks, where old peepal and banyan trees tend to stand. */
export function nearTankCorner(world, x, z, reach) {
  return world.query('water', x - reach, z - reach, x + reach, z + reach).some((w) => {
    if (!w.landmark || closestOnRing(w.outer, x, z).d > reach) return false;
    const n = w.outer.length;
    return w.outer.some((c, i) => {
      if (Math.hypot(c[0] - x, c[1] - z) > reach) return false;
      const [p, q] = [w.outer[(i + n - 1) % n], w.outer[(i + 1) % n]];
      const turn = Math.atan2(c[1] - p[1], c[0] - p[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]);
      return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.6;
    });
  });
}
