// Renderer-independent collision shapes. Content modules return plain arrays of these; the mobility core indexes them.
//
//  { kind: 'prism', ring, y0, y1, walk }   vertical extrusion of a simple plan ring. Blocks between y0 and y1.
//                                          walk: true = people may stand on the flat top (plinth, step, platform).
//  { kind: 'wall', a, b, r, y0, y1 }       thin wall: segment a-b with half thickness r.
//  { kind: 'cyl', x, z, r, y0, y1, walk? } column, trunk, post.
//  { kind: 'floor', ring: [[x, y, z]...] } convex, planar, walkable surface that need not be horizontal (ramps, slabs, bridges).
//  { kind: 'water', ring, y }              water surface; nobody walks in where it is deeper than WADE_DEPTH.
//  { kind: 'gate', a, b, id }              opening in a precinct wall; informational, never blocks.
// Every collider carries `tag`, a short string for reports ("building:w123", "ghat:step", "tree").
//
// A walker can step up at most STEP_UP without jumping (there is no jump). Author stairs with rises at or below MAX_RISE.
import { bbox, closestOnRing, closestOnSegment, contains, isSelfIntersecting, signedArea } from './poly.js';

export const STEP_UP = 0.42;
export const MAX_RISE = 0.34;
export const WADE_DEPTH = 0.45;
export const WALKER_RADIUS = 0.28;
export const WALKER_HEIGHT = 1.72;

export const prism = (ring, y0, y1, tag, walk = false) => ({ kind: 'prism', ring, y0, y1, walk, tag });
export const wall = (a, b, r, y0, y1, tag) => ({ kind: 'wall', a, b, r, y0, y1, tag });
export const cyl = (x, z, r, y0, y1, tag, walk = false) => ({ kind: 'cyl', x, z, r, y0, y1, walk, tag });
export const floor = (ring, tag) => ({ kind: 'floor', ring, tag });
export const water = (ring, y, tag) => ({ kind: 'water', ring, y, tag });

/**
 * Pieces of a wall along a ring or an open line: [{ a, b, openA, openB }]. openings = [{ at: [x, z], width }] leave gaps (gates, doors);
 * openA, openB tell which ends lie at one. For drawing; wallsAlong makes the colliders.
 */
export function wallSpans(pts, { closed = true, r = 0.1, openings = [] } = {}) {
  const out = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let spans = [[0, l]];
    for (const o of openings) {
      const t = (o.at[0] - a[0]) * d[0] + (o.at[1] - a[1]) * d[1];
      const off = Math.abs((o.at[0] - a[0]) * -d[1] + (o.at[1] - a[1]) * d[0]);
      if (off > Math.max(1, r * 2 + 0.5)) continue;
      const lo = t - o.width / 2;
      const hi = t + o.width / 2;
      spans = spans.flatMap(([s, e]) => (hi <= s || lo >= e ? [[s, e]] : [[s, Math.max(s, lo)], [Math.min(e, hi), e]].filter(([p, q]) => q - p > 0.02)));
    }
    for (const [s, e] of spans) {
      out.push({ a: [a[0] + d[0] * s, a[1] + d[1] * s], b: [a[0] + d[0] * e, a[1] + d[1] * e], openA: s > 0, openB: e < l });
    }
  }
  return out;
}

/** Colliders of one piece. A `wall` has round ends, which would reach into an opening; there the last bit is a rectangular block. */
export function spanColliders({ a, b, openA, openB }, r, y0, y1, tag) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (r <= 0 || !(openA || openB)) return [wall(a, b, r, y0, y1, tag)];
  const d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const at = (t, o) => [a[0] + d[0] * t - d[1] * o, a[1] + d[1] * t + d[0] * o];
  const block = (s, e) => prism([at(s, -r), at(e, -r), at(e, r), at(s, r)], y0, y1, tag);
  if (l <= r * (openA && openB ? 2 : 1) + 0.02) return [block(0, l)];
  return [
    ...(openA ? [block(0, r)] : []),
    wall(at(openA ? r : 0, 0), at(openB ? l - r : l, 0), r, y0, y1, tag),
    ...(openB ? [block(l - r, l)] : []),
  ];
}

/** Colliders of walls along a ring or an open line with openings, see wallSpans: `wall` pieces, and `prism` blocks beside openings. */
export function wallsAlong(pts, { closed = true, r = 0.1, y0, y1, tag, openings = [] }) {
  return wallSpans(pts, { closed, r, openings }).flatMap((s) => spanColliders(s, r, y0, y1, tag));
}

/**
 * A straight flight of steps: walkable prisms, optionally drawn into a MeshBuilder with the current material.
 * from = [x, z] middle of the lower edge, dir = unit [dx, dz] uphill, rises n steps of `rise`, each `run` deep.
 */
export function flight({ from, dir, width, y0, rise, run, n, tag, mesh, depthBelow = 0.3 }) {
  if (rise > MAX_RISE + 1e-9) throw new Error(`step rise ${rise} exceeds ${MAX_RISE}`);
  const side = [-dir[1], dir[0]];
  const out = [];
  const corner = (s, t) => [from[0] + side[0] * s + dir[0] * t, from[1] + side[1] * s + dir[1] * t];
  for (let i = 0; i < n; i++) {
    const ring = [corner(width / 2, i * run), corner(-width / 2, i * run), corner(-width / 2, n * run), corner(width / 2, n * run)];
    const ccw = signedArea(ring) > 0 ? ring : ring.reverse();
    const top = y0 + rise * (i + 1);
    out.push(prism(ccw, y0 - depthBelow, top, tag, true));
    if (mesh) {
      const tread = [corner(width / 2, i * run), corner(-width / 2, i * run), corner(-width / 2, (i + 1) * run), corner(width / 2, (i + 1) * run)];
      mesh.prism(signedArea(tread) > 0 ? tread : tread.reverse(), i === 0 ? y0 - depthBelow : y0, top);
    }
  }
  return out;
}

export function colliderBounds(c) {
  if (c.kind === 'cyl') return { minX: c.x - c.r, minZ: c.z - c.r, maxX: c.x + c.r, maxZ: c.z + c.r };
  if (c.kind === 'wall' || c.kind === 'gate') {
    const r = c.r ?? 0;
    return {
      minX: Math.min(c.a[0], c.b[0]) - r,
      minZ: Math.min(c.a[1], c.b[1]) - r,
      maxX: Math.max(c.a[0], c.b[0]) + r,
      maxZ: Math.max(c.a[1], c.b[1]) + r,
    };
  }
  if (c.kind === 'floor') return bbox(c.ring.map((p) => [p[0], p[2]]));
  return bbox(c.ring);
}

/** Metres in plan from a point to a collider, 0 inside it, whatever the heights. Water and gates are no obstacles: Infinity. */
export function gapInPlan(c, x, z) {
  if (c.kind === 'cyl') return Math.max(0, Math.hypot(c.x - x, c.z - z) - c.r);
  if (c.kind === 'wall') return Math.max(0, closestOnSegment(x, z, c.a, c.b).d - c.r);
  if (c.kind !== 'prism' && c.kind !== 'floor') return Infinity;
  const ring = c.kind === 'floor' ? c.ring.map((p) => [p[0], p[2]]) : c.ring;
  return contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d;
}

/** Problems that would make a collider misbehave. An empty list means usable. */
export function checkColliders(list) {
  const issues = [];
  list.forEach((c, i) => {
    const at = `${i} ${c.kind} ${c.tag}`;
    if (!c.tag) issues.push(`${at}: no tag`);
    const nums = [c.y0, c.y1, c.x, c.z, c.r, c.y].filter((v) => v !== undefined);
    const pts = c.ring ?? (c.a ? [c.a, c.b] : []);
    if (![...nums, ...pts.flat()].every(Number.isFinite)) issues.push(`${at}: not finite`);
    if (c.y1 !== undefined && c.y1 <= c.y0) issues.push(`${at}: y1 <= y0`);
    if (c.kind === 'prism' || c.kind === 'water') {
      if (c.ring.length < 3) issues.push(`${at}: fewer than 3 points`);
      else if (Math.abs(signedArea(c.ring)) < 1e-4) issues.push(`${at}: no area`);
      else if (c.ring.length <= 200 && isSelfIntersecting(c.ring)) issues.push(`${at}: self-intersecting`);
    }
    if (!['prism', 'wall', 'cyl', 'floor', 'water', 'gate'].includes(c.kind)) issues.push(`${at}: unknown kind`);
  });
  return issues;
}
