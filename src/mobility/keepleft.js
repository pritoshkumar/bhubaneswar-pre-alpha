// India drives on the left. On streets too narrow for two lanes src/nav gives both directions the same line. A driver keeps to the left
// half of it, so that somebody coming the other way fits past, and takes the middle at a sharp bend to the left if a rear wheel would cut the corner otherwise.
// MODELLED: how far people really keep left in these lanes is not known.
import { clamp } from './geom.js';
import { closestOnSegment, lineLength, pointAlong } from '../shared/poly.js';
import { KINDS } from './kinds.js';
import { arc, axlesOnStreet, lockTo, poseLegal, rideBox } from './vehicles.js';

export const MARGIN = 0.3; // metres between the vehicle and the edge of the paving
const SWING = 0.15; // metres sideways per metre of way, at most
const TIGHTEST = 1.5; // left bends keep this many times the smallest turning radius
export const SHARP = 0.9; // radians within 4 m
export const SHARP_PACE = 1.5; // m/s round such a bend
/** Metres ahead at which a driver aims there: near enough to follow the line closely. */
export const aimAhead = (v) => 1.2 + 0.4 * v;
const [BEFORE, BEHIND] = [6, 4]; // points before and behind a sharp bend to the left on which a driver leaves the left side, if at all
const TRIAL = 0.25; // metres of one step of the vehicle that tries a bend
const ROUNDS = 4;
const PIECE = 24; // points that are decided at once
const OVERLAP = 10; // points decided again with the next piece: 1.2 m sideways at SWING take 8
const SPARE = 0.12; // metres kept to walls, poles and carts
const AROUND = 6; // points on each side of a place where the vehicle got stuck

/** Metres left of the centre of a street for somebody heading (dx, dz). */
export function leftOf(edge, x, z, dx, dz) {
  let best = { d: Infinity, left: 0 };
  for (let i = 0; i + 1 < edge.pts.length; i++) {
    const [a, b] = [edge.pts[i], edge.pts[i + 1]];
    const h = closestOnSegment(x, z, a, b);
    if (h.d >= best.d) continue;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const way = ux * dx + uz * dz >= 0 ? 1 : -1;
    best = { d: h.d, left: way * ((x - h.x) * uz - (z - h.z) * ux) };
  }
  return best.left;
}

/** Does a vehicle that is steered along this line like in chauffeur.js, at the pace of a sharp bend, keep both axles on the street? */
function staysOn(kind, pts, policy) {
  const spec = KINDS[kind];
  const total = lineLength(pts);
  const first = pointAlong(pts, 0);
  let pose = { x: first.x, z: first.z, yaw: Math.atan2(-first.dx, -first.dz) };
  let [s, i, steer] = [0, 0, 0];
  while (s + aimAhead(SHARP_PACE) < total) {
    const turned = (spec.steerRate * TRIAL) / SHARP_PACE;
    steer += clamp(lockTo(pose, spec, pointAlong(pts, s + aimAhead(SHARP_PACE))) - steer, -turned, turned);
    pose = arc(pose, spec, TRIAL, steer);
    if (!axlesOnStreet(kind, pose, policy)) return false;
    // How far along the line it is now; at least a little, so that this ends.
    let near = { d: Infinity, s: 0, i };
    for (let k = i, done = lineLength(pts.slice(0, i + 1)); k < Math.min(pts.length - 1, i + 3); k++) {
      const h = closestOnSegment(pose.x, pose.z, pts[k], pts[k + 1]);
      const l = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
      if (h.d < near.d) near = { d: h.d, s: done + h.t * l, i: k };
      done += l;
    }
    s = Math.max(s + TRIAL / 10, near.s);
    i = near.i;
  }
  return true;
}

/**
 * The line of a trip, points about a metre apart, moved to the left where the street has one line for both directions.
 *
 * Walls, poles and carts are loaded only around the player, so the far part of a route cannot be judged when the trip starts. grow()
 * decides the points that have come into the loaded surroundings (ctx.ready) since the last call; until then a point stays on the line
 * of src/nav, which is known to be free. The vehicle never gets as far as the undecided part.
 */
export function leftLine(ride, pts, ctx) {
  const { world, collision, policy, ready = () => true } = ctx;
  const spec = KINDS[ride.kind];
  const { hw } = rideBox(ride);
  const n = pts.length;
  const dir = pts.map((p, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(n - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  });
  const gap = pts.map((p, i) => (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
  const tightest = (TIGHTEST * spec.wheelbase) / Math.tan(spec.maxSteer);
  const shift = new Float64Array(n); // metres to the left
  let known = n < 4 ? n : 1;

  /** Radians by which the line turns to the left within the 4 m around a point. */
  const bend = (i) => {
    const [u, v] = [dir[Math.max(0, i - 2)], dir[Math.min(n - 1, i + 2)]];
    return Math.atan2(u[1] * v[0] - u[0] * v[1], u[0] * v[0] + u[1] * v[1]);
  };

  /** How far a point may and should move. Junctions have no wish of their own; the streets before and after decide. */
  const wish = (i) => {
    const [x, z] = pts[i];
    let most = 1.2;
    const turn = bend(i);
    if (turn > 0.05) most = clamp(4 / turn - tightest, 0, most);
    const edge = world.streets.edges[world.groundAt(x, z).item?.edge];
    if (!edge) return most;
    if (edge.oneway) return 0;
    const wanted = Math.min(edge.width / 2 - hw - MARGIN, edge.width / 4);
    return clamp(wanted - leftOf(edge, x, z, ...dir[i]), 0, most);
  };

  /** Nobody jumps sideways: the lower envelope with a limited slope, on the points from..end-1. What lies beyond `end` is still in the middle. */
  const smooth = (from, end) => {
    for (let i = from; i < end; i++) shift[i] = Math.min(shift[i], shift[i - 1] + SWING * gap[i]);
    for (let i = Math.min(end, n - 1) - 1; i >= from; i--) shift[i] = Math.min(shift[i], shift[i + 1] + SWING * gap[i + 1]);
  };
  const at = (i) => [pts[i][0] + dir[i][1] * shift[i], pts[i][1] - dir[i][0] * shift[i]];

  /** Whoever hugs the left edge into a sharp bend to the left cuts the corner with the rear wheels: the middle of the street there, if that is so. */
  const roundCorners = (from, end) => {
    for (let k = from; k < end; k++) {
      if (bend(k) <= SHARP) continue;
      let last = k; // points of the same bend
      while (last + 1 < end && bend(last + 1) > SHARP) last++;
      const [a, b] = [Math.max(from, k - BEFORE), Math.min(end, last + BEHIND + 1)];
      const first = Math.max(0, a - 2);
      if (!staysOn(ride.kind, Array.from({ length: Math.min(n, b + BEHIND) - first }, (_, i) => at(first + i)), policy)) shift.fill(0, a, b);
      k = last;
    }
    smooth(from, end);
  };
  // Only what stays where it is counts here; people and traffic are looked at while driving.
  const still = { ...ctx, collision: { ...collision, poseFree: (box, o) => collision.poseFree({ ...box, hw: box.hw + SPARE }, { ...o, only: 'static' }) } };
  const free = (i) => {
    const [[x, z], a, b] = [at(i), at(i - 1), at(Math.min(n - 1, i + 1))];
    return poseLegal(ride, { x, z, yaw: Math.atan2(a[0] - b[0], a[1] - b[1]) }, still).ok;
  };

  /** Returns true when the line has changed. */
  function grow() {
    let end = known;
    while (end < n && ready(pts[end][0], pts[end][1])) end++;
    if (end === known || (end < n && end - known < PIECE)) return false;
    const from = Math.max(1, known - OVERLAP); // the last metres led back to the middle because nothing was known beyond them
    for (let i = from; i < end; i++) shift[i] = wish(i);
    smooth(from, end);
    roundCorners(from, end);
    // Every other point is enough, because the line moves sideways by a third of a metre at most in between.
    let look = [];
    for (let i = from; i < end; i++) if (i % 2 && i + 1 < n && shift[i] >= 0.02) look.push(i);
    for (let round = 0; round <= ROUNDS && look.length; round++) {
      const bad = look.filter((i) => !free(i));
      if (!bad.length) break;
      const before = shift.slice();
      for (const i of bad) shift[i] = round < ROUNDS - 1 ? shift[i] / 2 : 0;
      smooth(from, end);
      look = look.filter((i) => shift[i] >= 0.02 && [i - 1, i, i + 1].some((k) => shift[k] !== before[k]));
    }
    known = end;
    return true;
  }

  /** Back to the middle for some metres around a place where the vehicle touched something after all. Returns true when the line has changed. */
  function centre(x, z) {
    let near = 0;
    let best = Infinity;
    for (let i = 0; i < known; i++) {
      const [a, b] = at(i);
      const d = Math.hypot(a - x, b - z);
      if (d < best) [near, best] = [i, d];
    }
    const [from, end] = [Math.max(1, near - AROUND), Math.min(known, near + AROUND)];
    let moved = 0;
    for (let i = from; i < end; i++) {
      moved = Math.max(moved, shift[i]);
      shift[i] = 0;
    }
    smooth(1, known);
    return moved > 0.02;
  }

  return { grow, centre, line: () => pts.map((_, i) => at(i)) };
}
