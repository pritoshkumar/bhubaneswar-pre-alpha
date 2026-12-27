// What surrounds a building: edge frames, room for projections, neighbours. Read-only questions to `world`.
import { bbox, contains, outwardNormal, segIntersect } from '../../shared/poly.js';

const FAR = 12; // metres looked at in front of a wall
const REACH = 2; // no part of an ordinary facade comes further forward than this
/**
 * Free height kept over ground that vehicles use, metres (modelled rule, not a cited standard): small vans pass under 2.6 m in
 * lanes, small lorries need about 3 m on roads.
 */
export const ROAD_CLEAR = Object.freeze({ lane: 2.6, service: 2.6, carriageway: 3, junction: 3 });
const WALKED = new Set([...Object.keys(ROAD_CLEAR), 'footpath', 'path', 'plaza', 'precinct']);

/** Local frame of ring edge i: s runs along the wall, y up, w outwards. `matrix` maps (s, y, w) to the world. */
export function edgeFrame(ring, i) {
  const a = ring[i];
  const b = ring[(i + 1) % ring.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0];
  const n = outwardNormal(a, b);
  return { i, a, b, len, u, n, matrix: [u[0], 0, u[1], 0, 0, 1, 0, 0, n[0], 0, n[1], 0, a[0], 0, a[1], 1] };
}

export const place = (f, s, w) => [f.a[0] + f.u[0] * s + f.n[0] * w, f.a[1] + f.u[1] * s + f.n[1] * w];

export function neighboursOf(world, b, margin) {
  const { minX, minZ, maxX, maxZ } = bbox(b.ring);
  return world.query('buildings', minX - margin, minZ - margin, maxX + margin, maxZ + margin).filter((o) => o !== b && o.id !== b.id);
}

/** Free distance in front of an edge up to the next building, at most FAR. 0 when something already touches it. */
export function gapAhead(f, others) {
  let gap = FAR;
  const inset = Math.min(0.05, f.len / 4);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const s = inset + (f.len - 2 * inset) * t;
    const p = place(f, s, 0);
    const q = place(f, s, FAR);
    const touch = place(f, s, 0.12);
    for (const { ring } of others) {
      if (contains(ring, touch[0], touch[1])) return 0;
      for (let k = 0; k < ring.length; k++) {
        const hit = segIntersect(p, q, ring[k], ring[(k + 1) % ring.length]);
        if (hit) gap = Math.min(gap, hit.t * FAR);
      }
    }
  }
  return gap;
}

/**
 * How far things may come forward from a street front.
 * floor  steps and plinths: up to the first ground that people or vehicles use
 * road   up to the first ground that vehicles use
 * sacred up to the first temple precinct or water; nothing at any height passes this
 * high   highest street-side ground along the front
 * lift   how much higher than that the roadway lies;  clear: free height it needs (0 when there is none within reach)
 */
export function streetRoom(world, f) {
  const room = { floor: REACH, road: REACH, sacred: REACH, high: -Infinity, lift: 0, clear: 0 };
  let roadTop = -Infinity;
  const step = 0.1;
  // Both ends and every metre between them: road edges are seldom parallel to the wall.
  const n = Math.max(3, Math.ceil(f.len));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    room.high = Math.max(room.high, world.groundAt(...place(f, f.len * t, 0.3)).y);
    for (let w = step / 2; w < REACH; w += step) {
      const [x, z] = place(f, f.len * t, w);
      const free = Math.max(0, w - step);
      if (world.waterAt(x, z) || world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct')) {
        for (const k of ['floor', 'road', 'sacred']) room[k] = Math.min(room[k], free);
        break;
      }
      const { kind, y } = world.groundAt(x, z);
      if (WALKED.has(kind)) room.floor = Math.min(room.floor, free);
      if (kind in ROAD_CLEAR) {
        room.road = Math.min(room.road, free);
        room.clear = Math.max(room.clear, ROAD_CLEAR[kind]);
        roadTop = Math.max(roadTop, y);
      }
    }
  }
  room.lift = Math.max(0, roadTop - room.high);
  return room;
}

/**
 * Allowed reach of a slab, balcony or awning. `above` = height of its underside over the street-side ground (room.high).
 * Things lower than ROAD_CLEAR over the roadway stay clear of it; higher ones may overhang a tight lane a little, as they do in old lanes,
 * but never take more than a fifth of the gap to the house opposite.
 */
export function reach(edge, want, above) {
  let r = Math.min(want, edge.gap * 0.2, edge.room.sacred);
  if (above < 2.0) return 0;
  if (above - edge.room.lift < edge.room.clear) r = Math.min(r, edge.room.road - 0.05);
  else if (above < 3.2) r = Math.min(r, Math.max(edge.room.road, 0.45));
  else r = Math.min(r, Math.max(edge.room.road, 0.9));
  return Math.max(0, r);
}

/** Does the plan rectangle s0..s1 x w0..w1 (local to f) lie inside the footprint and outside its holes? */
export function rectInside(ring, holes, f, s0, s1, w0, w1) {
  return quadInside(ring, holes, [place(f, s0, w1), place(f, s1, w1), place(f, s1, w0), place(f, s0, w0)]);
}

export function quadInside(ring, holes, quad) {
  if (!quad.every(([x, z]) => contains(ring, x, z))) return false;
  for (const r of [ring, ...(holes ?? [])]) {
    for (let i = 0; i < r.length; i++) {
      for (let k = 0; k < 4; k++) if (segIntersect(quad[k], quad[(k + 1) % 4], r[i], r[(i + 1) % r.length])) return false;
    }
  }
  return !(holes ?? []).some((h) => contains(h, ...quad[0]) || contains(quad, ...h[0]));
}

/** A free w x d rectangle inside the ring, aligned with axis u, keeping `margin` to every wall. Null when none is found. */
export function fitRect(ring, holes, u, w, d, margin, rng, tries = 16) {
  const { minX, minZ, maxX, maxZ } = bbox(ring);
  const v = [-u[1], u[0]];
  const corners = (cx, cz, hw, hd) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([p, q]) => [cx + u[0] * hw * p + v[0] * hd * q, cz + u[1] * hw * p + v[1] * hd * q]);
  for (let k = 0; k < tries; k++) {
    const cx = rng.range(minX, maxX);
    const cz = rng.range(minZ, maxZ);
    if (quadInside(ring, holes, corners(cx, cz, w / 2 + margin, d / 2 + margin))) return { cx, cz, w, d, u, ring: corners(cx, cz, w / 2, d / 2) };
  }
  return null;
}
