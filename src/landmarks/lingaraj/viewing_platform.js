// The public viewing platform outside the north wall of Lingaraj (F-LING-010, 011, 019).
// Documented: it exists, outside, against the wall, near the north gate; in 2017 it had a dark red block-patterned base
// with white joints, an outside stair, metal railings and four taller corner posts. Modelled: every dimension, the side
// of the stair, the current finish. There is no way down into the court: the wall side is railed like the others.
import { closestOnRing, flight, prism, wall } from '../deps.js';
import { barrierOf } from '../kit/precinct.js';
import { rect } from '../kit/site.js';

export const DECK = { width: 6.4, rail: 1.05, stair: 1.5, rise: 0.25, run: 0.26 };
const TAG = 'lingaraj:viewing_platform';
const VIEWPOINT = '11612622070'; // OSM node id, tourism=viewpoint

/** Frame on the outer wall face: +z out of the precinct, x along the wall. Null when the world has nothing to stand it on. */
export function locate(world) {
  const lm = world.landmarks?.lingaraj;
  if (!lm?.precinct) return null;
  const poi = (world.pois ?? []).find((p) => String(p.id).includes(VIEWPOINT));
  if (!poi) return null; // never guess the position
  const q = closestOnRing(lm.precinct.ring, poi.x, poi.z);
  const n = [poi.x - q.x, poi.z - q.z];
  const l = Math.hypot(...n);
  if (l < 1 || l > 12) return null;
  const yaw = Math.atan2(n[0] / l, n[1] / l);
  // The purpose of the platform is to look over the wall, so the deck follows the wall height in the data (modelled there).
  const wallTop = barrierOf(world, lm.precinct.ring)?.height ?? 4.2;
  const steps = Math.round(Math.min(4.2, Math.max(3, wallTop - 0.6)) / DECK.rise);
  return {
    steps, height: steps * DECK.rise,
    x: q.x, z: q.z, y: world.terrainAt(poi.x, poi.z), yaw,
    depth: Math.min(6.6, Math.max(4.2, l + 0.6)), // the mapped point is on the deck
    east: Math.cos(yaw) >= 0 ? 1 : -1, // the stair goes down eastwards, where the mapped lane arrives
  };
}

const stairs = (p, mesh) => flight({
  from: [p.east * (DECK.width / 2 + p.steps * DECK.run), p.depth - DECK.stair / 2], dir: [-p.east, 0], width: DECK.stair,
  y0: 0, rise: DECK.rise, run: DECK.run, n: p.steps, tag: TAG, mesh,
});

export function draw(b, detail, p) {
  const w = DECK.width / 2;
  const h = p.height;
  const red = [122, 40, 34];
  b.use('plaster_paint', red).box(-w, -0.5, 0.06, w, h - 0.12, p.depth, ['bottom', 'top']);
  // The slab lies 8 mm above the top step that it covers: in one plane they would flicker.
  b.use('concrete').box(-w - 0.1, h - 0.12, 0.06, w + 0.1, h + 0.008, p.depth + 0.1);
  b.use('plaster_paint', red);
  stairs(p, b);
  // Corner posts taller than the rail, as photographed.
  for (const [x, z] of [[-w, 0.21], [w, 0.21], [w, p.depth - 0.14], [-w, p.depth - 0.14]]) b.boxAt(x - Math.sign(x) * 0.14, h, z, 0.28, 1.7, 0.28, ['bottom']);
  if (detail === 2) return;
  b.use('metal_paint', [182, 184, 186]);
  for (const [a, c] of rails(p)) {
    const l = Math.hypot(c[0] - a[0], c[2] - a[2]);
    const up = (q, y) => [q[0], q[1] + y, q[2]];
    for (const y of detail ? [DECK.rail] : [DECK.rail, 0.72, 0.4]) b.tube([up(a, y), up(c, y)], 0.025, detail ? 4 : 6);
    if (detail) continue;
    const n = Math.max(1, Math.round(l / 1.1));
    for (let i = 0; i <= n; i++) {
      const q = a.map((v, k) => v + ((c[k] - v) * i) / n);
      b.cylinder(q[0], q[2], 0.022, q[1] - 0.05, q[1] + DECK.rail, 6);
    }
  }
  if (detail) return;
  // White joints of the painted block pattern, on the three open faces.
  b.use('plaster_paint', [236, 230, 216]);
  const face = (len, put) => {
    const course = 0.42;
    const rowsN = Math.floor((h - 0.12) / course);
    for (let r = 1; r <= rowsN; r++) put(0, len, r * course - 0.012, r * course + 0.012);
    for (let r = 0; r < rowsN; r++) for (let x = r % 2 ? 0.45 : 0.9; x < len; x += 0.9) put(x - 0.012, x + 0.012, r * course, (r + 1) * course);
  };
  const o = 0.006;
  face(DECK.width, (s0, s1, y0, y1) => b.quad([-w + s0, y0, p.depth + o], [-w + s1, y0, p.depth + o], [-w + s1, y1, p.depth + o], [-w + s0, y1, p.depth + o]));
  face(p.depth - 0.06, (s0, s1, y0, y1) => {
    b.quad([w + o, y0, p.depth - s0], [w + o, y0, p.depth - s1], [w + o, y1, p.depth - s1], [w + o, y1, p.depth - s0]);
    b.quad([-w - o, y0, 0.06 + s0], [-w - o, y0, 0.06 + s1], [-w - o, y1, 0.06 + s1], [-w - o, y1, 0.06 + s0]);
  });
}

/** Rail lines as [start, end] with feet at deck or stair level; the only gap is the stair head. */
function rails(p) {
  const w = DECK.width / 2 - 0.06;
  const h = p.height;
  const e = p.east;
  const [back, front] = [0.14, p.depth - 0.06];
  const head = p.depth - DECK.stair;
  const foot = e * (DECK.width / 2 + p.steps * DECK.run);
  const top = e * (DECK.width / 2);
  return [
    [[-w, h, back], [w, h, back]],
    [[-w, h, front], [w, h, front]],
    [[-e * w, h, back], [-e * w, h, front]],
    [[e * w, h, back], [e * w, h, head]],
    [[top, h, front], [foot, DECK.rise, front]],
    [[top, h, head + 0.06], [foot, DECK.rise, head + 0.06]],
  ];
}

export function solids(p) {
  const w = DECK.width / 2;
  const out = [prism(rect(-w, 0.06, w, p.depth), -0.5, p.height, TAG, true), ...stairs(p)];
  rails(p).forEach(([a, c], i) => {
    const parts = i < 4 ? 1 : 8; // sloping rails follow the stair in short pieces
    for (let k = 0; k < parts; k++) {
      const q = (t) => a.map((v, j) => v + (c[j] - v) * t);
      const [s, t] = [q(k / parts), q((k + 1) / parts)];
      out.push(wall([s[0], s[2]], [t[0], t[2]], 0.05, i < 4 ? p.height : -0.3, Math.max(s[1], t[1]) + DECK.rail, TAG));
    }
  });
  return out;
}
