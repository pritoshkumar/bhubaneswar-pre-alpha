// Lines measured by distance, and the turns a walker has to be told about. The turns are read from the line itself: a
// staggered crossing is one turn for a person, however many pieces the street graph has there.
import { closestOnSegment } from '../shared/poly.js';

const CHORD = 10; // metres before and after a point over which a change of direction is judged
const STEP = 1.5;
const APART = 12; // two turns to the same side closer than this are one turn
const JUNCTION = 14; // metres from a junction within which a change of direction is a turn, not a bend of the street
const DEG = 180 / Math.PI;

/** A polyline with distances: { pts, cum, length }. Repeated points are dropped. */
export function makeLine(raw) {
  const pts = [];
  for (const p of raw) {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3) pts.push([p[0], p[1]]);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, length: cum[cum.length - 1] };
}

function segmentAt(line, s) {
  let lo = 0;
  let hi = line.pts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (line.cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Point [x, z] at distance s, clamped to the ends. */
export function pointAt(line, s) {
  if (line.pts.length < 2 || s <= 0) return line.pts[0];
  if (s >= line.length) return line.pts[line.pts.length - 1];
  const i = segmentAt(line, s);
  const [a, b] = [line.pts[i], line.pts[i + 1]];
  const t = (s - line.cum[i]) / (line.cum[i + 1] - line.cum[i]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The part between two distances, ends included. */
export function cutLine(line, from, to) {
  const lo = Math.max(0, from);
  const hi = Math.min(line.length, to);
  if (hi <= lo) return [];
  const inner = line.pts.filter((_, i) => line.cum[i] > lo && line.cum[i] < hi);
  return [pointAt(line, lo), ...inner, pointAt(line, hi)];
}

/** Nearest place on the line between the distances lo and hi: { s, d }. */
export function locate(line, x, z, lo = 0, hi = line.length) {
  let best = { s: Math.max(0, lo), d: Infinity };
  if (line.pts.length < 2) return { s: 0, d: Math.hypot(x - line.pts[0][0], z - line.pts[0][1]) };
  for (let i = segmentAt(line, Math.max(0, lo)); i < line.pts.length - 1 && line.cum[i] <= hi; i++) {
    const c = closestOnSegment(x, z, line.pts[i], line.pts[i + 1]);
    if (c.d < best.d) best = { s: line.cum[i] + c.t * (line.cum[i + 1] - line.cum[i]), d: c.d };
  }
  return best;
}

/** Signed change of direction at s in degrees, positive to the right. */
function bend(line, s) {
  const p = pointAt(line, s);
  const a = pointAt(line, s - CHORD);
  const b = pointAt(line, s + CHORD);
  const inX = p[0] - a[0];
  const inZ = p[1] - a[1];
  const outX = b[0] - p[0];
  const outZ = b[1] - p[1];
  if (Math.hypot(inX, inZ) < 2.5 || Math.hypot(outX, outZ) < 2.5) return 0;
  return Math.atan2(inX * outZ - inZ * outX, inX * outX + inZ * outZ) * DEG;
}

export function turnName(degrees) {
  const a = Math.abs(degrees);
  if (a > 160) return 'uturn';
  const side = degrees > 0 ? 'right' : 'left';
  if (a < 35) return 'straight';
  if (a < 60) return `slight-${side}`;
  return a > 130 ? `sharp-${side}` : side;
}

/**
 * Turns along a line: [{ s, dir, street }], s = metres from the start, street = the edge entered (or null on open ground).
 * Bends of a street without a junction are not turns: whoever follows the street takes them anyway.
 */
export function findTurns(line, world) {
  const found = [];
  for (let s = 2.5; s < line.length - 2.5; s += STEP) {
    const angle = bend(line, s);
    if (Math.abs(angle) < 35) continue;
    const last = found[found.length - 1];
    if (last && s - last.s < APART && Math.sign(last.angle) === Math.sign(angle)) {
      if (Math.abs(angle) > Math.abs(last.angle)) Object.assign(last, { s, angle });
    } else found.push({ s, angle });
  }
  const isJunction = ([x, z]) => {
    for (const { edge } of near(world, x, z, JUNCTION)) {
      for (const n of [edge.a, edge.b]) {
        const node = world.streets.nodes[n];
        if (Math.hypot(node[0] - x, node[1] - z) <= JUNCTION && world.edgesAt(n).filter((e) => e.modes.foot).length > 2) return true;
      }
    }
    return false;
  };
  return found
    .filter((t) => isJunction(pointAt(line, t.s)))
    .map((t) => {
      const [x, z] = pointAt(line, Math.min(line.length, t.s + CHORD + 2));
      return { s: t.s, dir: turnName(t.angle), street: world.nearestStreet(x, z, { maxDist: 9, filter: (e) => e.modes.foot })?.edge ?? null };
    });
}

const near = (world, x, z, r) => world.query('segments', x - r, z - r, x + r, z + r);
