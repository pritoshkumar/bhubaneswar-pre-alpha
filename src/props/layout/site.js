// Where a prop may stand. All rules that protect walkers, traffic, gates, monuments and views live here and nowhere else.
import { chunkColliders as plantColliders } from '../../ecology/index.js';
import { startPlaces, viewpoints } from '../../game/places.js';
import { chunkColliders as shrineColliders, sites as temples } from '../../landmarks/minor/index.js';
import { createPolicy } from '../../mobility/index.js';
import { createNav } from '../../nav/index.js';
import { STEP_UP, colliderBounds } from '../../shared/colliders.js';
import { bbox, closestOnRing, closestOnSegment, contains, lineLength, outwardNormal, pointAlong } from '../../shared/poly.js';
import { chunkColliders as signColliders } from '../../signs/index.js';
import { createLaneNet } from '../../traffic/lanenet.js';
import { chunkOf } from '../../world/world.js';
import { ringOf } from '../frame.js';
import { hang } from '../parts.js';
import { houseFront, yardsOf } from './houses.js';

export { facing, ringOf, toWorld } from '../frame.js';

const OPEN = new Set(['verge', 'yard', 'plaza', 'grass']);
const GATE_SIDE = 3.4; // metres kept free on both sides of a precinct gate ...
const GATE_FRONT = 7; // ... and in front of it
const FENCE_SIDE = 1.2; // the same for the gates of parks and other fences ...
const FENCE_FRONT = 4.3; // ... on both sides of the fence
const AXIS_SIDE = 8; // the way straight to the main gate of Lingaraj is wider ...
const AXIS_FRONT = 34; // ... and longer: nobody trades in the middle of its forecourt
const STAND = 2.6; // metres kept free around every place where a visit starts or a view is taken from ...
const LOOK = 9; // ... and this far in front of it
const PARKING_GAP = 1.6; // metres around ground on which vehicles stand and turn
export const WHEELS = { turn: 1.5, lane: 1.1 }; // metres from the line on which a vehicle turns, and from the one it drives on
const PRECINCT_GAP = 1.6; // strip along a monument's wall that stays walkable
const POSTS = 0.16; // the posts of fences and gates stick out of them by a little less than this
const TEMPLE_GAP = 0.9; // nobody trades against the wall of a temple, and one can walk round it
export const PASS = 0.68; // a walker, 0.56 m wide, gets through a gap of this width ...
export const SHUT = 0.5; // ... and does not even try one narrower than this
const TOWER_HALF = 11; // half widths of what is looked at
const GATE_HALF = 7.5;
const VAITAL_HALF = 7;
const VAITAL_FAR = 60; // metres from which the streets to its south and east show the barrel roof of Vaital Deula
const HIGH = 0.5; // whatever is lower than this can be stepped onto
const YARD = 12; // side walls of a yard reach this far out of the chunk they belong to ...
const SHRINE = 10; // ... and shrines and boards this far

/** Values that belong to one world and are worked out once. */
export const perWorld = (make) => {
  const cache = new WeakMap();
  return (world) => {
    if (!cache.has(world)) cache.set(world, make(world));
    return cache.get(world);
  };
};
const memo = perWorld(() => new Map());
export function remember(world, key, make) {
  const m = memo(world);
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}

/** Boxes of a prop between which and a wall a walker could get stuck; he goes round posts and steps onto low things. */
export const upright = (s) => Array.isArray(s) && s[5] > STEP_UP;
export const coresOf = (p, solid) => solid.filter(upright).map((s) => ringOf(p, s));
const segSeg = (a, b, c, d) => {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  return Math.min(closestOnSegment(a[0], a[1], c, d).d, closestOnSegment(b[0], b[1], c, d).d, closestOnSegment(c[0], c[1], a, b).d, closestOnSegment(d[0], d[1], a, b).d);
};

/** Distance between two rings or lines; 0 when they touch or one lies in the other. */
export function gapBetween(ring, other, closed = true) {
  if (closed && (contains(other, ring[0][0], ring[0][1]) || contains(ring, other[0][0], other[0][1]))) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    for (let j = 0; j < other.length - (closed ? 0 : 1); j++) {
      best = Math.min(best, segSeg(a, b, other[j], other[(j + 1) % other.length]));
      if (best === 0) return 0;
    }
  }
  return best;
}

const near = (b, m) => [b.minX - m, b.minZ - m, b.maxX + m, b.maxZ + m];
/** The straight pieces of a fence, as thick as it is: [{ a, b, r }]. */
const piecesOf = ({ pts, closed, thickness = 0.1 }) => (closed ? [...pts, pts[0]] : pts).slice(1).map((b, i) => ({ a: pts[i], b, r: thickness / 2 }));

// ---- gates and views ----------------------------------------------------------------------------------------------

/** Points every `step` metres along streets. */
const walk = (edges, step) => edges.flatMap((e) => Array.from({ length: Math.ceil(lineLength(e.pts) / step) }, (_, i) => pointAlong(e.pts, i * step))).map((p) => [p.x, p.z]);

/**
 * Every gate, the places where visitors stand and look, and the lines of sight that nothing tall may cross: to the Lingaraj tower, to its gate
 * and to the barrel roof of Vaital Deula.
 */
const guard = perWorld((world) => {
  const gates = [];
  for (const [key, l] of Object.entries(world.landmarks)) {
    for (const g of l.precinct?.gates ?? []) gates.push({ key, id: g.id, at: g.at, out: g.outDir, half: (g.width ?? 2) / 2 });
  }
  for (const b of world.barriers) {
    (b.gates ?? []).forEach((g, id) => {
      if (gates.some((q) => Math.hypot(q.at[0] - g.at[0], q.at[1] - g.at[1]) < 1.5)) return;
      const { i } = closestOnRing(b.pts, ...g.at);
      gates.push({ key: b.id, id, at: g.at, out: outwardNormal(b.pts[i], b.pts[(i + 1) % b.pts.length]), half: (g.width ?? 2) / 2, fence: true });
    });
  }
  const stands = [...startPlaces(world), ...viewpoints(world).map((v) => ({ x: v.eye[0], z: v.eye[2], yaw: v.yaw }))].map((s) => ({ x: s.x, z: s.z, dir: [-Math.sin(s.yaw), -Math.cos(s.yaw)] }));
  const eyes = [];
  const look = (eye, [x, z], half) => eyes.push({ e: eye, d: [x - eye[0], z - eye[1]], l: Math.hypot(x - eye[0], z - eye[1]), half });
  const lingaraj = world.landmarks.lingaraj;
  if (lingaraj?.precinct) {
    const a = (lingaraj.axisDeg * Math.PI) / 180;
    // The tower is the western end of the temple row.
    const tower = [lingaraj.anchor[0] - Math.sin(a) * 26, lingaraj.anchor[1] + Math.cos(a) * 26];
    const main = lingaraj.precinct.gates.find((g) => g.id === 'main') ?? lingaraj.precinct.gates[0];
    for (const d of [6, 14, 22, 32, 45, 58]) for (const q of [-16, -8, 0, 8, 16]) {
      const eye = [main.at[0] + main.outDir[0] * d - main.outDir[1] * q, main.at[1] + main.outDir[1] * d + main.outDir[0] * q];
      look(eye, tower, TOWER_HALF);
      if (d > 20) look(eye, main.at, GATE_HALF);
    }
    for (const g of lingaraj.precinct.gates.filter((q) => q !== main)) for (const s of [0, 14]) look([g.at[0] + g.outDir[0] * 9 - g.outDir[1] * s, g.at[1] + g.outDir[1] * 9 + g.outDir[0] * s], tower, TOWER_HALF);
    for (const eye of walk(world.streets.edges.filter((e) => e.name === 'Rath Road'), 2.5)) {
      const inFront = (eye[0] - main.at[0]) * main.outDir[0] + (eye[1] - main.at[1]) * main.outDir[1] > 4;
      if (inFront && Math.hypot(eye[0] - tower[0], eye[1] - tower[1]) < 420) look(eye, tower, TOWER_HALF);
    }
  }
  const vaital = world.landmarks.vaital?.anchor;
  if (vaital) {
    for (const eye of walk(world.streets.edges, 4)) {
      const [dx, dz] = [eye[0] - vaital[0], eye[1] - vaital[1]];
      if (dx > -10 && dz > 0 && Math.hypot(dx, dz) < VAITAL_FAR) look(eye, vaital, VAITAL_HALF);
    }
  }
  return { gates, stands, eyes };
});

/** Would something tall at x, z stand in one of the protected views? */
export function blocksView(world, x, z, r = 0.2) {
  for (const { e, d, l, half } of guard(world).eyes) {
    const along = ((x - e[0]) * d[0] + (z - e[1]) * d[1]) / l;
    if (along < 1.5 || along > l) continue;
    const side = Math.abs((x - e[0]) * d[1] - (z - e[1]) * d[0]) / l;
    if (side < 0.5 + r + (half * along) / l) return true;
  }
  return false;
}

export const gatesOf = (world) => guard(world).gates;

const parkings = perWorld((world) => world.chunks().flatMap(([cx, cz]) => world.inChunk('ground', cx, cz)).filter((g) => g.parking).map((g) => ({ ring: g.outer, box: bbox(g.outer) })));

/** Is the ring on parking ground or close to it? */
const onParking = (world, ring, box) => parkings(world).some((p) =>
  p.box.minX < box.maxX + PARKING_GAP && p.box.maxX > box.minX - PARKING_GAP && p.box.minZ < box.maxZ + PARKING_GAP && p.box.maxZ > box.minZ - PARKING_GAP && gapBetween(ring, p.ring) < PARKING_GAP);

const CELL = 8;
const cellsIn = (minX, minZ, maxX, maxZ) => {
  const out = [];
  for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) out.push(`${i},${j}`);
  return out;
};

/**
 * The lines that vehicles follow, kind `lane` or `turn`, and the ways that people take over open ground, kind `walk`, cut into straight pieces
 * { kind, line: [a, b] } and sorted into cells. Turning loops leave the paving.
 */
const drives = perWorld((world) => {
  const cells = new Map();
  const { lanes, walkGraph } = createNav(world);
  for (const { kind, pts } of [...lanes, ...walkGraph.edges.filter((e) => e.kind === 'ground').map((e) => ({ kind: 'walk', pts: e.pts }))]) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const piece = { kind, line: [pts[i], pts[i + 1]] };
      for (const k of cellsIn(...near(bbox(piece.line), 0.01))) cells.set(k, [...(cells.get(k) ?? []), piece]);
    }
  }
  return cells;
});

/** Would something on this ring touch a vehicle that drives or turns there, or with keep.walk somebody who walks there? */
function underWheels(world, ring, box, keep) {
  const most = Math.max(...Object.values(keep));
  if (!most) return false;
  const pieces = new Set(cellsIn(...near(box, most)).flatMap((k) => drives(world).get(k) ?? []));
  return [...pieces].some(({ kind, line }) => gapBetween(ring, line, false) < keep[kind]);
}

/** Is a point within so many metres of a line that vehicles follow? */
export const nearLane = (world, x, z, metres) => underWheels(world, [[x, z]], bbox([[x, z]]), { turn: metres, lane: metres });

const VERGE = 0.12; // metres that a driver keeps from the edge of the room of a lane, see lateralRoom in src/traffic/sim.js
/** Pieces of lanes whose left edge of travel lies outside the mapped paving, as where a lane cuts across a bend: [{ a, b, reach }]. */
const strays = perWorld((world) => createLaneNet(world, createNav(world), createPolicy(world)).lanes.filter((l) => l.kind === 'lane').flatMap((l) => l.pts.slice(1).map((b, i) => ({ a: l.pts[i], b, reach: l.toLeft - VERGE, edge: l.edge }))));
/** Can the side of a vehicle that keeps to its lane, but leaves the paving there, touch a body of this radius? */
export function drivenPast(world, x, z, radius) {
  return strays(world).some(({ a, b, reach, edge }) => {
    const c = closestOnSegment(x, z, a, b);
    if (c.t <= 0 || c.t >= 1 || c.d >= reach + radius) return false;
    if ((x - c.x) * (b[1] - a[1]) - (z - c.z) * (b[0] - a[0]) <= 0) return false; // on its right
    const off = Math.min(...edge.pts.slice(1).map((q, i) => closestOnSegment(c.x, c.z, edge.pts[i], q).d));
    return off + reach > edge.width / 2;
  });
}

/** Is the ring inside the free space in front of a gate? tall things keep the whole approach open. */
function nearGate(world, ring, extra = 0) {
  for (const g of guard(world).gates) {
    const [ox, oz] = g.out;
    let [s0, s1, f0, f1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) {
      const f = (x - g.at[0]) * ox + (z - g.at[1]) * oz;
      const s = -(x - g.at[0]) * oz + (z - g.at[1]) * ox;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      f0 = Math.min(f0, f);
      f1 = Math.max(f1, f);
    }
    const [m, back, front] = g.fence ? [g.half + FENCE_SIDE + extra, -FENCE_FRONT, FENCE_FRONT] : [g.half + GATE_SIDE + extra, -3, GATE_FRONT + extra * 2];
    if (s1 > -m && s0 < m && f1 > back && f0 < front) return true;
    if (g.key === 'lingaraj' && g.id === 'main' && s1 > -g.half - AXIS_SIDE && s0 < g.half + AXIS_SIDE && f1 > -3 && f0 < AXIS_FRONT) return true;
  }
  return false;
}

/** Does the ring stand where a visitor starts or in the first metres of a view? */
const inTheWay = (world, ring, box) => guard(world).stands.some(({ x, z, dir }) => {
  if (Math.hypot(x - (box.minX + box.maxX) / 2, z - (box.minZ + box.maxZ) / 2) > LOOK + 4) return false;
  return gapBetween(ring, [[x, z], [x + dir[0] * LOOK, z + dir[1] * LOOK]], false) < 1.3 || ringToPoint(ring, x, z) < STAND;
});

// ---- solids of other modules ----------------------------------------------------------------------------------------

const boxed = (list, temple) => list.filter((c) => c.kind !== 'floor' && c.kind !== 'water').map((c) => ({ c, box: colliderBounds(c), temple }));

/** Trees, signs and temples near a box: [{ c: collider, box, temple }]. Shrines come with the chunks, the named temples as sites. */
function strangers(world, minX, minZ, maxX, maxZ) {
  const meets = (b) => b.maxX > minX && b.minX < maxX && b.maxZ > minZ && b.minZ < maxZ;
  const [cx0, cz0] = chunkOf(minX - SHRINE, minZ - SHRINE);
  const [cx1, cz1] = chunkOf(maxX + SHRINE, maxZ + SHRINE);
  const out = [];
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const all = remember(world, `foreign:${cx},${cz}`, () => [
        ...boxed([...plantColliders(world, cx, cz), ...signColliders(world, cx, cz)], false), ...boxed(shrineColliders(world, cx, cz), true),
      ]);
      out.push(...all.filter((s) => meets(s.box)));
    }
  }
  for (const t of temples) if (meets(t.bounds)) out.push(...remember(world, `temple:${t.key}`, () => boxed(t.colliders(world), true)).filter((s) => meets(s.box)));
  return out;
}

/** Yard walls, gates and solids near a box. */
function yardsNear(world, minX, minZ, maxX, maxZ) {
  const [cx0, cz0] = chunkOf(minX - YARD, minZ - YARD);
  const [cx1, cz1] = chunkOf(maxX + YARD, maxZ + YARD);
  const out = { walls: [], gates: [], solids: [] };
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const { walls, gates, solids } = yardsOf(world, cx, cz);
      const inside = (b) => b.maxX > minX && b.minX < maxX && b.maxZ > minZ && b.minZ < maxZ;
      out.walls.push(...walls.filter(inside));
      out.solids.push(...solids.filter((q) => inside(q.box)).map((q) => q.c));
      for (const g of gates) if (Math.hypot(g.a[0] - (minX + maxX) / 2, g.a[1] - (minZ + maxZ) / 2) < 12 + (maxX - minX + maxZ - minZ) / 2) out.gates.push(g);
    }
  }
  return out;
}

const crosses = (a, b, c, d) => {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

/** Does a yard wall or gate, a fence or a house stand between two points? */
export function cutOff(world, a, b) {
  const box = near(bbox([a, b]), 0.1);
  const hit = (pts, closed) => pts.some((p, i) => (closed || i + 1 < pts.length) && crosses(a, b, p, pts[(i + 1) % pts.length]));
  const { walls, gates } = yardsNear(world, ...box);
  return [...walls, ...gates].some((w) => crosses(a, b, w.a, w.b)) || world.query('barriers', ...box).some((f) => hit(f.pts, f.closed)) || world.query('buildings', ...box).some((h) => hit(h.ring, true));
}

/** Would an awning over this ring cut into a house? */
export const inHouse = (world, ring) => world.query('buildings', ...near(bbox(ring), 0.05)).some((h) => gapBetween(ring, h.ring) < 0.02);

const ringToPoint = (ring, x, z) => (contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d);
/** Metres in plan between a ring, or a line of two points, and a collider. */
const gapTo = (ring, c) => (c.kind === 'cyl' ? ringToPoint(ring, c.x, c.z) : gapBetween(ring, c.ring ?? [c.a, c.b], Boolean(c.ring))) - (c.r ?? 0);

/** Does a house, wall, fence or shrine reach into this ring, or stand between it and the tree at `from`? */
export function walledIn(world, from, ring) {
  const box = near(bbox(ring), 0.3);
  return ring.some((p) => cutOff(world, from, p))
    || yardsNear(world, ...box).walls.some((w) => gapBetween(ring, [w.a, w.b], false) < w.r)
    || world.query('barriers', ...box).some((f) => piecesOf(f).some((c) => gapTo(ring, c) < 0))
    || strangers(world, ...box).some(({ c }) => !c.tag.startsWith('tree') && gapTo(ring, c) <= 0);
}

const JUTS = 1.6; // balconies and canopies reach this far out of the outline of a house
const PIECE = 3; // metres of a cable that are judged as if they were straight
const LANDING = 0.6; // metres before the wall of its own house in which a cable may come near to it

/**
 * Does a cable between two points [x, y, z] that hangs `sag` metres through run over a temple, or come nearer than `clear` metres to a house with its
 * parapet and balconies, a trunk or a sign? own = the house whose wall it ends at.
 */
export function cableHits(world, a, b, sag, clear, own = null) {
  const box = bbox([[a[0], a[2]], [b[0], b[2]]]);
  const things = strangers(world, ...near(box, clear));
  for (const h of world.query('buildings', ...near(box, clear + JUTS))) {
    if (h.landmark || h.backdrop) {
      things.push({ c: h, temple: true });
      continue;
    }
    const { walls, solids } = houseFront(world, h);
    // The whole outline counts up to its mapped height, also where src/arch builds a lower part: nobody wants a cable just above his roof.
    const shell = [...walls, { kind: 'prism', ring: h.ring, y0: h.baseY, y1: h.baseY + h.height }];
    for (const c of h === own ? solids : [...shell, ...solids]) things.push({ c, home: h === own });
  }
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / PIECE);
  const points = hang(a, b, sag, n);
  const [before, wall] = points.slice(-2);
  const landing = Math.min(0.5, LANDING / Math.hypot(wall[0] - before[0], wall[2] - before[2]));
  const arrival = wall.map((v, k) => v + (before[k] - v) * landing);
  return things.some(({ c, temple, home }) => points.slice(1).some((to, i) => {
    const [p, q, room] = [points[i], home && i === n - 1 ? arrival : to, home ? 0 : clear];
    const passes = !temple && (c.y1 < Math.min(p[1], q[1]) - room || c.y0 > Math.max(p[1], q[1]) + room);
    return !passes && gapTo([[p[0], p[2]], [q[0], q[2]]], c) <= room;
  }));
}

// ---- the test ---------------------------------------------------------------------------------------------------------

/**
 * Can something with this ground ring stand here? Returns { y } or null.
 *   cores    rings of its upright parts, see coresOf; the whole ring when not given, none for what nobody bumps into
 *   behind   free metres wanted between it and a house; doors, shops and gates always keep theirs
 *   tall     keeps out of the protected views
 *   flat     greatest height difference of the ground below it
 *   parking  true for birds, which may settle on ground where vehicles stand
 *   wheels   metres kept to the lines on which vehicles turn and drive
 */
export function standsFree(world, ring, { cores = [ring], behind = 0, tall = false, flat = 0.16, kinds = OPEN, step = 0.6, parking = false, wheels = WHEELS } = {}) {
  if (!ring.every(([x, z]) => world.inCoverage(x, z))) return null;
  let [lo, hi, sum, n] = [Infinity, -Infinity, 0, 0];
  const [a, b, , d] = ring;
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const l = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const [nu, nv] = [Math.max(1, Math.ceil(w / step)), Math.max(1, Math.ceil(l / step))];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const x = a[0] + ((b[0] - a[0]) * i) / nu + ((d[0] - a[0]) * j) / nv;
      const z = a[1] + ((b[1] - a[1]) * i) / nu + ((d[1] - a[1]) * j) / nv;
      const g = world.groundAt(x, z);
      if (!kinds.has(g.kind)) return null;
      lo = Math.min(lo, g.y);
      hi = Math.max(hi, g.y);
      if (hi - lo > flat) return null;
      sum += g.y;
      n++;
    }
  }
  const box = bbox(ring);
  if (nearGate(world, ring, tall ? 0.8 : 0) || inTheWay(world, ring, box) || (!parking && onParking(world, ring, box)) || underWheels(world, ring, box, wheels)) return null;
  for (const zone of world.query('zones', ...near(box, PRECINCT_GAP))) if (zone.kind === 'temple_precinct' && gapBetween(ring, zone.ring) < PRECINCT_GAP) return null;
  for (const w2 of world.query('water', ...near(box, 1.2))) if (gapBetween(ring, w2.outer) < 1.2) return null;
  // Does the nearest of these parts of one house, fence or row of yards leave a gap that a walker gets stuck in? A niche that ends at the
  // same wall is none.
  const stuck = (parts) => cores.some((core) => {
    const gap = Math.min(...parts.filter((c) => c.kind !== 'cyl' && !c.walk && !(c.y1 < lo + HIGH)).map((c) => gapTo(core, c)));
    return gap > SHUT && gap < PASS;
  });
  for (const h of world.query('buildings', ...near(box, Math.max(PASS, behind)))) {
    const gap = gapBetween(ring, h.ring);
    if (gap === 0 || gap < behind || ((h.landmark || h.backdrop) && stuck([h]))) return null;
  }
  for (const h of world.query('buildings', ...near(box, 2.2))) {
    if (h.landmark || h.backdrop) continue;
    const { approaches, solids } = houseFront(world, h);
    if (approaches.some((q) => gapBetween(ring, q) === 0)) return null;
    if (solids.some((c) => gapTo(ring, c) < 0.05) || stuck([{ ring: h.ring }, ...solids])) return null;
  }
  for (const f of world.query('barriers', ...near(box, PASS + 0.3))) {
    const gap = gapBetween(ring, f.pts, f.closed) - (f.thickness ?? 0.1) / 2;
    if (gap < POSTS || (f.kind === 'barricade' && gap < 1.5) || stuck(piecesOf(f))) return null;
  }
  const yards = yardsNear(world, ...near(box, PASS));
  for (const w2 of yards.walls) {
    const gap = gapBetween(ring, [w2.a, w2.b], false) - w2.r;
    if (gap < 0.04) return null;
  }
  if (yards.gates.some((g) => gapBetween(ring, g.ring) === 0) || stuck(yards.solids)) return null;
  if (strangers(world, ...near(box, TEMPLE_GAP)).some(({ c, temple }) => gapTo(ring, c) < (temple ? TEMPLE_GAP : 0.06))) return null;
  if (tall) {
    const [mx, mz] = [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
    if (blocksView(world, mx, mz, Math.max(w, l) / 2)) return null;
  }
  return { y: sum / n };
}

/**
 * The clear strip outwards from (x, z) along (nx, nz): { room, by } = metres until a house, wall, fence, water or another surface begins, and what
 * stands there: 'house', 'yard', 'fence', or null where nothing does that one could lean on.
 */
export function stripBeside(world, x, z, nx, nz, max = 6, kinds = OPEN) {
  let room = 0;
  let by = null;
  while (room < max && kinds.has(world.groundAt(x + nx * (room + 0.1), z + nz * (room + 0.1)).kind)) room += 0.2;
  room = Math.min(room, max);
  const q = [x + nx * room, z + nz * room];
  const box = bbox([[x, z], q]);
  const cut = (what, pts, closed, half = 0) => {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
      const det = nx * ez - nz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((a[0] - x) * ez - (a[1] - z) * ex) / det;
      const u = ((a[0] - x) * nz - (a[1] - z) * nx) / det;
      if (t < 0 || u < 0 || u > 1 || t - half > room + 0.1) continue; // the ground is only looked at every 0.2 m
      room = Math.min(room, t - half);
      by = what;
    }
  };
  for (const h of world.query('buildings', ...near(box, 0.1))) cut('house', h.ring, true);
  for (const f of world.query('barriers', ...near(box, 0.1))) cut('fence', f.pts, f.closed);
  for (const w of yardsNear(world, ...near(box, 0.1)).walls) cut('yard', [w.a, w.b], false, w.r);
  return { room: Math.max(0, room), by };
}
export const roomBeside = (...from) => stripBeside(...from).room;
