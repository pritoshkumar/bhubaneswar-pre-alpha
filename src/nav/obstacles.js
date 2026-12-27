// What a walker cannot pass: buildings, water, walls and fences (with their gate openings) and, when given, the colliders of the
// landmark modules. Answers "is this straight step free?" so that no link and no snap ever leads through a wall.
import { bbox, closestOnSegment, containsWithHoles, segIntersect } from '../shared/poly.js';
import { STEP_UP, WALKER_HEIGHT, wallsAlong } from '../shared/colliders.js';
import { segmentGap } from './line.js';

const CELL = 8;
const key = (i, j) => (i + 4096) * 8192 + (j + 4096);
const NOTHING = { buildings: [], water: [], barriers: [], landmarks: {} };

/** Obstacles that are not on the map and become known one after the other, with add(). */
export const createFinds = (world) => createObstacles({ ...NOTHING, groundAt: world.groundAt });

/** Two sets of obstacles as one, for somebody on foot. A place stands for a house or a temple only where the first set has one: that is the map. */
export const together = (map, finds) => ({
  hosts: map.hosts,
  outlines: map.outlines,
  inside: (x, z) => [...map.inside(x, z), ...finds.inside(x, z)],
  near: (box, pad, visit) => map.near(box, pad, visit) || finds.near(box, pad, visit),
  free: (...step) => map.free(...step) && finds.free(...step),
  leaves: (...step) => map.leaves(...step) && finds.leaves(...step),
});

export function createObstacles(world, colliders = []) {
  const sides = []; // { a, b, r, solid, bars }: bars = closes a street that it crosses (everything but water, which has bridges)
  const areas = []; // { outer, holes, solid }: standing inside is not possible
  const grid = new Map();
  const areaGrid = new Map();
  const outlines = new Map(); // solid -> its rings

  const cellsOf = (b, pad, visit) => {
    const [i0, j0, i1, j1] = [b.minX - pad, b.minZ - pad, b.maxX + pad, b.maxZ + pad].map((v) => Math.floor(v / CELL));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) visit(key(i, j));
  };
  const put = (map, b, pad, id) =>
    cellsOf(b, pad, (k) => {
      const list = map.get(k);
      if (list) list.push(id);
      else map.set(k, [id]);
    });
  const addSide = (a, b, r, solid, bars) => {
    put(grid, bbox([a, b]), r, sides.length);
    sides.push({ a, b, r, solid, bars });
  };
  const addArea = (outer, holes, solid, bars) => {
    put(areaGrid, bbox(outer), 0, areas.length);
    areas.push({ outer, holes, solid });
    const rings = [outer, ...(holes ?? [])];
    outlines.set(solid, [...(outlines.get(solid) ?? []), ...rings]);
    for (const ring of rings) ring.forEach((p, i) => addSide(p, ring[(i + 1) % ring.length], 0, solid, bars));
  };

  // The mapped outline of a monument is wider than what the landmark modules build on it. Once their colliders are known those count, otherwise
  // somebody who stands between the temple and the outline would be inside a house.
  const built = new Set(colliders.map((c) => c.tag?.split(':')[0]));
  for (const b of world.buildings) if (!built.has(b.landmark)) addArea(b.ring, b.holes, `building:${b.id}`, true);
  for (const w of world.water) addArea(w.outer, w.holes, `water:${w.id}`, false);
  const walls = new Set(); // solids that are walls: a place in the middle of one does not stand for it as it would for a house
  const addWalls = (pts, closed, r, openings, solid) => {
    walls.add(solid);
    for (const w of wallsAlong(pts, { closed, r, y0: 0, y1: 1, tag: solid, openings })) {
      if (w.kind === 'prism') addArea(w.ring, [], solid, true);
      else addSide(w.a, w.b, w.r, solid, true);
    }
  };
  for (const b of world.barriers) addWalls(b.pts, b.closed, (b.thickness ?? 0.1) / 2, b.gates ?? [], `barrier:${b.id}`);
  // A precinct is closed except at its gates, even where the data have no barrier line for it.
  for (const [name, l] of Object.entries(world.landmarks)) {
    if (l.precinct) addWalls(l.precinct.ring, true, 0.05, l.precinct.gates, `precinct:${name}`);
  }
  function add(list) {
    for (const c of list) {
      const solid = `collider:${c.tag}`;
      if (c.kind === 'gate' || c.kind === 'floor' || c.kind === 'water') continue;
      if (/(^|:)wall$/.test(c.tag)) walls.add(solid);
      // Low enough to step onto, or high enough to walk under, all round it: the ground may slope. A platform that people can stand on
      // still has to be walked around, because the way up is not known here.
      const ground = (c.ring ?? (c.a ? [c.a, c.b] : [[c.x, c.z]])).map((p) => world.groundAt(p[0], p[1]).y);
      if (c.y1 < Math.min(...ground) + STEP_UP || c.y0 > Math.max(...ground) + WALKER_HEIGHT) continue;
      if (c.kind === 'wall') addSide(c.a, c.b, c.r, solid, true);
      else if (c.kind === 'cyl') addSide([c.x, c.z], [c.x, c.z], c.r, solid, true);
      else addArea(c.ring, [], solid, true);
    }
    if (stamps.length < sides.length) stamps = new Uint32Array(sides.length * 1.5);
  }

  let stamps = new Uint32Array(0); // the question for which each side was looked at last
  let stamp = 0;
  add(colliders);

  /** Solids that contain the point (a building or a water surface). */
  function inside(x, z) {
    const out = [];
    for (const id of areaGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      if (containsWithHoles(areas[id].outer, areas[id].holes, x, z)) out.push(areas[id].solid);
    }
    return out;
  }

  /** Calls visit(side) once for every side near the box until it returns true. */
  function near(b, pad, visit) {
    stamp++;
    const [i0, i1] = [Math.floor((b.minX - pad) / CELL), Math.floor((b.maxX + pad) / CELL)];
    for (let i = i0; i <= i1; i++) if (column(i, b.minZ - pad, b.maxZ + pad, visit)) return true;
    return false;
  }

  /** The same for a line from a to b. Only the cells along the line are looked at, which matters for long slanting ones. */
  function along(a, b, pad, visit) {
    stamp++;
    const [p, q] = a[0] <= b[0] ? [a, b] : [b, a];
    const slope = q[0] - p[0] > 1e-9 ? (q[1] - p[1]) / (q[0] - p[0]) : null;
    for (let i = Math.floor((p[0] - pad) / CELL); i <= Math.floor((q[0] + pad) / CELL); i++) {
      const [z0, z1] = slope === null ? [p[1], q[1]] : [i * CELL - pad, (i + 1) * CELL + pad].map((x) => p[1] + slope * (Math.max(p[0], Math.min(q[0], x)) - p[0]));
      if (column(i, Math.min(z0, z1) - pad, Math.max(z0, z1) + pad, visit)) return true;
    }
    return false;
  }

  function column(i, minZ, maxZ, visit) {
    for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
      const list = grid.get(key(i, j));
      if (!list) continue;
      for (const id of list) {
        if (stamps[id] === stamp) continue;
        stamps[id] = stamp;
        if (visit(sides[id])) return true;
      }
    }
    return false;
  }

  /** The solid nearest to a point: { d, solid }, d = 0 inside one; { d: max, solid: null } when none is that near. */
  function closest(x, z, max = 6, ignore = null) {
    const within = inside(x, z).find((s) => !ignore?.has(s));
    if (within) return { d: 0, solid: within };
    let [d, solid] = [max, null];
    near({ minX: x, minZ: z, maxX: x, maxZ: z }, max, (s) => {
      if (ignore?.has(s.solid)) return false;
      const room = closestOnSegment(x, z, s.a, s.b).d - s.r;
      if (room < d) [d, solid] = [Math.max(0, room), s.solid];
      return d <= 0;
    });
    return { d, solid };
  }

  return {
    add,
    inside,
    closest,
    near,

    /** Houses, ponds and temples around a point: a place inside one of them stands for the whole of it. */
    hosts: (x, z) => inside(x, z).filter((s) => !walls.has(s)),

    /** Outlines of buildings and water bodies, given a set of their names. */
    outlines: (solids) => [...solids].flatMap((s) => outlines.get(s) ?? []),

    /** Distance from a point to the nearest solid, at most `max`; 0 inside one. */
    clearance: (x, z, max, ignore) => closest(x, z, max, ignore).d,

    /** Can a walker of radius r go straight from a to b? `ignore` is a set of solids that do not count. */
    free(a, b, r = 0.35, ignore = null) {
      const solid = (list) => list.some((s) => !ignore?.has(s));
      if (solid(inside(a[0], a[1])) || solid(inside(b[0], b[1]))) return false;
      return !along(a, b, r + 1.5, (s) => !ignore?.has(s.solid) && segmentGap(a, b, s.a, s.b) < r + s.r);
    },

    /** The same for somebody who may stand right against something at a: it must not come any closer, that is all. */
    leaves(a, b, r = 0.35, ignore = null) {
      if (inside(b[0], b[1]).some((s) => !ignore?.has(s))) return false;
      return !along(a, b, r + 1.5, (s) => {
        if (ignore?.has(s.solid)) return false;
        return segmentGap(a, b, s.a, s.b) < Math.min(r + s.r, closestOnSegment(a[0], a[1], s.a, s.b).d - 1e-6);
      });
    },

    /** Does a box of these half measures touch something solid while its middle goes straight from a to b, pointing that way? */
    sweeps(a, b, halfWidth, halfLength, ignore = null) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const reach = l / 2 + halfLength;
      const ahead = (p) => (p[0] - mx) * dx + (p[1] - mz) * dz;
      const aside = (p) => (p[0] - mx) * dz - (p[1] - mz) * dx;
      return along([mx - dx * reach, mz - dz * reach], [mx + dx * reach, mz + dz * reach], halfWidth + 1.5, (s) =>
        !ignore?.has(s.solid) && meetsBox([ahead(s.a), aside(s.a)], [ahead(s.b), aside(s.b)], reach + s.r, halfWidth + s.r));
    },

    /** Walls, fences and houses crossed on the way from a to b: [{ t, solid }] with t in 0..1, in order. */
    bars(a, b) {
      const out = [];
      along(a, b, 0.1, (s) => {
        const hit = s.bars && segIntersect(a, b, s.a, s.b);
        if (hit) out.push({ t: hit.t, solid: s.solid });
        return false;
      });
      return out.sort((p, q) => p.t - q.t);
    },
  };
}

/** Does the segment p-q touch the rectangle [-x, x] x [-y, y]? */
function meetsBox(p, q, x, y) {
  let [t0, t1] = [0, 1];
  for (const [a, d, h] of [[p[0], q[0] - p[0], x], [p[1], q[1] - p[1], y]]) {
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(a) > h) return false;
      continue;
    }
    const [u, v] = [(-h - a) / d, (h - a) / d];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return false;
  }
  return true;
}
