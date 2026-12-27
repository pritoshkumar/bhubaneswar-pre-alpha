// Polyline tools for lanes and walking lines. Points are [x, z]. "Left" is left of the direction of travel, seen from above.
import { closestOnSegment, segIntersect } from '../shared/poly.js';

export const DEG = Math.PI / 180;

export const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lerp = (a, b, t) => (t === 1 ? [b[0], b[1]] : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
export const step = (p, d, s) => [p[0] + d[0] * s, p[1] + d[1] * s];
export const leftOf = ([dx, dz]) => [dz, -dx];

export function unit(a, b) {
  const l = dist(a, b);
  return l > 0 ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [0, -1];
}

/** Signed angle from direction a to direction b, positive when b lies to the left of a. */
export const turnAngle = (a, b) => Math.atan2(a[1] * b[0] - a[0] * b[1], a[0] * b[0] + a[1] * b[1]);

export const startDir = (pts) => unit(pts[0], pts[1]);
export const endDir = (pts) => unit(pts[pts.length - 2], pts[pts.length - 1]);
export const reversed = (pts) => [...pts].reverse();

/** The part of a polyline between the distances s0 < s1. Inner points are kept, the two ends are interpolated. */
export function slice(pts, s0, s1) {
  const out = [];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const l = dist(a, b);
    if (l === 0) continue;
    if (!out.length && s + l > s0) out.push(lerp(a, b, Math.max(0, (s0 - s) / l)));
    if (out.length) {
      if (s + l >= s1 - 1e-9) {
        out.push(lerp(a, b, Math.min(1, (s1 - s) / l)));
        return out;
      }
      out.push([b[0], b[1]]);
    }
    s += l;
  }
  return out;
}

/** Closest point of a polyline: { d, s, i, t, x, z }, s = distance along it. */
export function project(pts, x, z) {
  let best = { d: Infinity };
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const c = closestOnSegment(x, z, pts[i - 1], pts[i]);
    const l = dist(pts[i - 1], pts[i]);
    if (c.d < best.d) best = { d: c.d, s: s + c.t * l, i: i - 1, t: c.t, x: c.x, z: c.z };
    s += l;
  }
  return best;
}

/** Largest change of direction at any point, radians. */
export function maxKink(pts) {
  let worst = 0;
  for (let i = 2; i < pts.length; i++) {
    worst = Math.max(worst, Math.abs(turnAngle(unit(pts[i - 2], pts[i - 1]), unit(pts[i - 1], pts[i]))));
  }
  return worst;
}

/** Drops points that follow another one more closely than eps. The two ends always stay. */
export function thin(pts, eps = 0.05) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (dist(out[out.length - 1], pts[i]) >= eps) out.push(pts[i]);
  while (out.length > 1 && dist(out[out.length - 1], pts[pts.length - 1]) < eps) out.pop();
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Parallel line d metres to the left (negative d = right). On the inner side of a tight bend a short segment would run backwards
 * after the shift; it is taken out and its neighbours are extended to meet, so the result never loops.
 */
export function offsetLeft(ptsIn, d) {
  const pts = thin(ptsIn);
  if (Math.abs(d) < 1e-9) return pts.map((p) => [p[0], p[1]]);
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const dir = unit(pts[i - 1], pts[i]);
    const n = leftOf(dir);
    segs.push({ a: step(pts[i - 1], n, d), b: step(pts[i], n, d), dir });
  }
  for (;;) {
    const joints = [[segs[0].a]];
    for (let i = 1; i < segs.length; i++) joints.push(joint(segs[i - 1], segs[i], Math.abs(d)));
    joints.push([segs[segs.length - 1].b]);
    let worst = -1;
    let least = 0;
    if (segs.length > 1) {
      segs.forEach((s, i) => {
        const p = joints[i][joints[i].length - 1];
        const q = joints[i + 1][0];
        const forward = (q[0] - p[0]) * s.dir[0] + (q[1] - p[1]) * s.dir[1];
        if (forward < least - 1e-9) {
          least = forward;
          worst = i;
        }
      });
    }
    if (worst < 0) return thin(joints.flat(), 0.02);
    segs.splice(worst, 1);
  }
}

// Where two shifted segments meet: their crossing point; two points when the corner is so sharp that the tip would stick out.
function joint(p, q, reach) {
  const cross = p.dir[0] * q.dir[1] - p.dir[1] * q.dir[0];
  const middle = lerp(p.b, q.a, 0.5);
  if (Math.abs(cross) < 0.03) return [middle];
  const t = ((q.a[0] - p.b[0]) * q.dir[1] - (q.a[1] - p.b[1]) * q.dir[0]) / cross;
  const tip = step(p.b, p.dir, t);
  if (dist(tip, middle) <= reach * 1.3 + dist(p.b, q.a) / 2) return [tip];
  return t > 0 ? [p.b, q.a] : [middle];
}

/** Replaces every corner sharper than 8 degrees by an arc that leaves the corner point by at most maxShift metres. */
export function roundCorners(ptsIn, maxShift, stepDeg = 9) {
  const pts = thin(ptsIn, 0.12);
  const out = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const u = unit(pts[i - 1], pts[i]);
    const v = unit(pts[i], pts[i + 1]);
    const angle = turnAngle(u, v);
    const size = Math.abs(angle);
    if (size < 8 * DEG) {
      out.push(pts[i]);
      continue;
    }
    const half = Math.min(size / 2, 89 * DEG);
    const before = dist(pts[i - 1], pts[i]) * (i === 1 ? 0.95 : 0.49);
    const after = dist(pts[i], pts[i + 1]) * (i + 2 === pts.length ? 0.95 : 0.49);
    const radius = Math.min(maxShift / (1 / Math.cos(half) - 1), before / Math.tan(half), after / Math.tan(half));
    out.push(...arc(step(pts[i], u, -radius * Math.tan(half)), u, radius, angle, stepDeg));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Points of a circular arc that starts at p in direction u and turns by angle (left positive). */
export function arc(p, u, radius, angle, stepDeg = 9) {
  const n = Math.max(1, Math.ceil(Math.abs(angle) / (stepDeg * DEG)));
  const side = leftOf(u);
  const sign = Math.sign(angle) || 1;
  const out = [];
  for (let k = 0; k <= n; k++) {
    const f = (Math.abs(angle) * k) / n;
    const along = radius * Math.sin(f);
    const across = radius * (1 - Math.cos(f)) * sign;
    out.push([p[0] + u[0] * along + side[0] * across, p[1] + u[1] * along + side[1] * across]);
  }
  return out;
}

/**
 * Smooth line from p0 (heading d0) to p1 (heading d1). A normal turn is one arc with the largest radius that fits, but not more than
 * `widest`, and a straight run before and after it as needed; everything else (small shifts, hairpins) is a cubic curve.
 */
export function blend(p0, d0, p1, d1, widest = Infinity) {
  const gap = dist(p0, p1);
  const angle = turnAngle(d0, d1);
  const size = Math.abs(angle);
  if (size > 12 * DEG && size < 150 * DEG) {
    const cross = d0[0] * d1[1] - d0[1] * d1[0];
    const u = ((p1[0] - p0[0]) * d1[1] - (p1[1] - p0[1]) * d1[0]) / cross; // from p0 to where the two headings cross
    const v = ((p1[1] - p0[1]) * d0[0] - (p1[0] - p0[0]) * d0[1]) / cross; // from there to p1
    const run = Math.min(u, v, widest * Math.tan(size / 2));
    if (run > 0.15) {
      const start = step(p0, d0, u - run);
      const pts = arc(start, d0, run / Math.tan(size / 2), angle);
      if (u - run > 0.05) pts.unshift(p0);
      else pts[0] = p0;
      if (v - run > 0.05) pts.push(p1);
      else pts[pts.length - 1] = p1;
      return pts;
    }
  }
  if (size < 1.5 * DEG && Math.abs(turnAngle(d0, unit(p0, p1))) < 1.5 * DEG) return [p0, p1];
  const reach = gap * (size > 0.05 ? Math.min(1.1, ((2 / 3) * Math.tan(size / 4)) / Math.sin(size / 2)) : 1 / 3);
  const c0 = step(p0, d0, reach);
  const c1 = step(p1, d1, -reach);
  for (let n = 6; ; n += 6) {
    const pts = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const m = 1 - t;
      const [a, b, c, e] = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
      pts.push([a * p0[0] + b * c0[0] + c * c1[0] + e * p1[0], a * p0[1] + b * c0[1] + c * c1[1] + e * p1[1]]);
    }
    if (n >= 48 || maxKink([step(p0, d0, -1), ...pts, step(p1, d1, 1)]) < 14 * DEG) return pts;
  }
}

/** Joins polylines end to start, dropping repeated points. */
export function concat(parts) {
  const out = [];
  for (const part of parts) {
    for (const p of part) if (!out.length || dist(out[out.length - 1], p) > 1e-6) out.push([p[0], p[1]]);
  }
  return out;
}

/** Smallest distance between two segments. */
export function segmentGap(a, b, c, d) {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(
    closestOnSegment(a[0], a[1], c, d).d,
    closestOnSegment(b[0], b[1], c, d).d,
    closestOnSegment(c[0], c[1], a, b).d,
    closestOnSegment(d[0], d[1], a, b).d,
  );
}
