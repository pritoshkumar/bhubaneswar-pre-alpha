// Space a board needs around it: the view of a landmark it must not enter, things it must not touch, room for its readers.
import { closestOnRing, closestOnSegment, contains, convexHull } from './deps.js';

export const APPROACH = 12; // metres in front of a gate from where a visitor first takes in the landmark
export const OBSTACLE_GAP = 0.4; // free air between a board or post and anything solid
export const READER_ROOM = 2; // free ground in front of a face

const BOARD_VIEW = 9; // no board stands within this distance in front of another
const VIEW_MARGIN = 0.3;
const UNKNOWN_RADIUS = 8; // stand-in outline for landmarks without a mapped footprint: about the size of the smaller halls
const HALF_DEPTH = 0.09; // board plus the posts behind it
const FINE = 0.2; // sampling along a board
const GRID = 0.25; // sampling of the readers' ground

const outline = (l) => l.footprint ?? Array.from({ length: 8 }, (_, i) => [l.anchor[0] + UNKNOWN_RADIUS * Math.cos((i * Math.PI) / 4), l.anchor[1] + UNKNOWN_RADIUS * Math.sin((i * Math.PI) / 4)]);

/** Plan area between the approach to a gate, the gate opening and the whole landmark. */
function viewWedge(l, at, out, width) {
  const across = (d) => [-1, 1].map((s) => [at[0] + out[0] * d - out[1] * s * (width / 2), at[1] + out[1] * d + out[0] * s * (width / 2)]);
  return convexHull([...across(APPROACH), ...across(0), ...outline(l)]);
}

/** One wedge per gate of every landmark. */
export function viewWedges(world) {
  return Object.values(world.landmarks).flatMap((l) => (l.precinct?.gates ?? []).map((g) => viewWedge(l, g.at, g.outDir, g.width)));
}

/** The same for a landmark that is announced at the street because it has no gate. A tank is its own foreground: no wedge. */
export function streetWedge(world, key, at, out) {
  const l = world.landmarks[key];
  const tank = world.water.some((w) => w.landmark === key && contains(w.outer, ...l.anchor));
  return tank ? null : viewWedge(l, at, out, 2);
}

/** Points along a board, ends included. */
export function along([x, z], normal, width, step = FINE) {
  const n = Math.ceil(width / step);
  return Array.from({ length: n + 1 }, (_, i) => (i / n - 0.5) * width).map((t) => [x + normal[2] * t, z - normal[0] * t]);
}

export const blocksView = (wedges, points) => wedges.some((w) => points.some(([x, z]) => contains(w, x, z) || closestOnRing(w, x, z).d < VIEW_MARGIN));

/** Plan distance from a point to a collider of contract section 6; 0 inside. */
function distance(c, x, z) {
  if (c.kind === 'cyl') return Math.max(0, Math.hypot(x - c.x, z - c.z) - c.r);
  if (c.kind === 'wall') return Math.max(0, closestOnSegment(x, z, c.a, c.b).d - c.r);
  if (c.kind === 'gate') return Infinity; // an opening, not a thing
  const ring = c.kind === 'floor' ? c.ring.map((p) => [p[0], p[2]]) : c.ring;
  return contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d;
}

function span(c) {
  if (c.kind === 'floor') return [-Infinity, Math.max(...c.ring.map((p) => p[1]))];
  if (c.kind === 'water') return [-Infinity, Infinity];
  return [c.y0, c.y1];
}

const box = (points, by) => [
  Math.min(...points.map((p) => p[0])) - by, Math.min(...points.map((p) => p[1])) - by,
  Math.max(...points.map((p) => p[0])) + by, Math.max(...points.map((p) => p[1])) + by,
];

/** Is any obstacle nearer than OBSTACLE_GAP to the board between the heights lo and hi? */
export function touches(world, obstacles, at, normal, width, lo, hi) {
  const points = along(at, normal, width);
  const reach = OBSTACLE_GAP + HALF_DEPTH + 0.015; // the last term covers the gaps between sample points
  return obstacles(world, ...box(points, reach)).some((c) => {
    const [y0, y1] = span(c);
    return y1 > lo && y0 < hi && points.some(([x, z]) => distance(c, x, z) < reach);
  });
}

/** Points covering the ground in front of a face. */
const readerGround = (at, normal, width) => Array.from({ length: READER_ROOM / GRID + 1 }, (_, i) => i * GRID)
  .flatMap((d) => along([at[0] + normal[0] * d, at[1] + normal[2] * d], normal, width, GRID));

/** Does something stand on the readers' ground? What people can step onto does not count; nor does what hangs above hi. */
export function crowded(world, obstacles, at, normal, width, ground, hi) {
  const points = readerGround(at, normal, width);
  return obstacles(world, ...box(points, GRID)).some((c) => {
    const [y0, y1] = span(c);
    return y1 > ground + 0.42 && y0 < hi && points.some(([x, z]) => distance(c, x, z) < GRID * Math.SQRT1_2);
  });
}

/** Does either of two boards hide the other from people coming towards it? Boards: { at, normal, width, twoSided }. */
export function inEachOthersWay(a, b) {
  const over = (p, q) => along(p.at, p.normal, p.width).some(([x, z]) => {
    const [dx, dz] = [x - q.at[0], z - q.at[1]];
    const front = dx * q.normal[0] + dz * q.normal[2];
    return Math.abs(dx * q.normal[2] - dz * q.normal[0]) < q.width / 2 + 0.2 && front < BOARD_VIEW && front > (q.twoSided ? -BOARD_VIEW : -0.4);
  });
  return over(a, b) || over(b, a);
}
