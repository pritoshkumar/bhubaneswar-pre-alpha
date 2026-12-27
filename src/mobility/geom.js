// Oriented boxes against the plan shapes of src/shared/colliders.js. Yaw 0 looks north (-z), counter-clockwise from above.
import { closestOnRing, closestOnSegment, contains, segIntersect } from '../shared/poly.js';

export const forward = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
export const right = (yaw) => [Math.cos(yaw), -Math.sin(yaw)];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const approach = (v, target, by) => (v < target ? Math.min(target, v + by) : Math.max(target, v - by));

/** World [x, z] of a point given as metres to the right and ahead of a pose. */
export function local(pose, r, f) {
  const [fx, fz] = forward(pose.yaw);
  const [rx, rz] = right(pose.yaw);
  return [pose.x + rx * r + fx * f, pose.z + rz * r + fz * f];
}

/** Plan ring of a box { x, z, yaw, hl, hw }, counter-clockwise from above: front-left, rear-left, rear-right, front-right. */
export const boxRing = (b) => [local(b, -b.hw, b.hl), local(b, -b.hw, -b.hl), local(b, b.hw, -b.hl), local(b, b.hw, b.hl)];

export function segSegDist(a, b, c, d) {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(
    closestOnSegment(a[0], a[1], c, d).d,
    closestOnSegment(b[0], b[1], c, d).d,
    closestOnSegment(c[0], c[1], a, b).d,
    closestOnSegment(d[0], d[1], a, b).d,
  );
}

export const ringSegDist = (ring, a, b) => {
  if (contains(ring, a[0], a[1])) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length && best > 0; i++) best = Math.min(best, segSegDist(ring[i], ring[(i + 1) % ring.length], a, b));
  return best;
};

/** Do two simple rings share at least a point? eps closes the outlines. */
export function ringsTouch(r1, r2, eps = 0) {
  if (contains(r1, r2[0][0], r2[0][1]) || contains(r2, r1[0][0], r1[0][1])) return true;
  for (let i = 0; i < r1.length; i++) {
    for (let j = 0; j < r2.length; j++) {
      if (segSegDist(r1[i], r1[(i + 1) % r1.length], r2[j], r2[(j + 1) % r2.length]) <= eps) return true;
    }
  }
  return false;
}

/** Does the plan shape of a prism, wall or cylinder overlap this ring? */
export function shapeTouchesRing(c, ring) {
  if (c.kind === 'prism') return ringsTouch(c.ring, ring);
  if (c.kind === 'wall') return ringSegDist(ring, c.a, c.b) < c.r;
  return contains(ring, c.x, c.z) || closestOnRing(ring, c.x, c.z).d < c.r;
}

/** How far a cylinder or a convex prism reaches into a convex ring: the shortest way out in metres, 0 or less when they do not overlap. */
export function depthIn(c, ring) {
  if (c.kind === 'cyl') {
    const { d } = closestOnRing(ring, c.x, c.z);
    return c.r + (contains(ring, c.x, c.z) ? d : -d);
  }
  let least = Infinity;
  for (const r of [c.ring, ring]) {
    for (let i = 0; i < r.length; i++) {
      const [a, b] = [r[i], r[(i + 1) % r.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-9) continue;
      const along = (p) => ((b[1] - a[1]) * p[0] - (b[0] - a[0]) * p[1]) / l;
      const [p, q] = [c.ring.map(along), ring.map(along)];
      least = Math.min(least, Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)));
    }
  }
  return least;
}

/** Does the segment p-q touch the plan shape? */
export function shapeTouchesSegment(c, p, q) {
  if (c.kind === 'prism') return ringSegDist(c.ring, p, q) === 0;
  if (c.kind === 'wall') return segSegDist(c.a, c.b, p, q) < c.r;
  return closestOnSegment(c.x, c.z, p, q).d < c.r;
}

/** Circle against a plan shape: outward unit normal and penetration depth, or null when they do not overlap. */
export function circleContact(c, x, z, r) {
  let px;
  let pz;
  let reach;
  let normal;
  if (c.kind === 'prism') {
    const q = closestOnRing(c.ring, x, z);
    const inside = contains(c.ring, x, z);
    if (!inside && q.d >= r) return null;
    if (q.d > 1e-9) {
      const s = inside ? -1 : 1;
      return { nx: (s * (x - q.x)) / q.d, nz: (s * (z - q.z)) / q.d, depth: inside ? r + q.d : r - q.d };
    }
    // Exactly on the outline: the edge normal decides, on whichever side is free.
    const a = c.ring[q.i];
    const b = c.ring[(q.i + 1) % c.ring.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    normal = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    if (contains(c.ring, x + normal[0] * 1e-4, z + normal[1] * 1e-4)) normal = [-normal[0], -normal[1]];
    return { nx: normal[0], nz: normal[1], depth: r };
  }
  if (c.kind === 'wall') {
    const q = closestOnSegment(x, z, c.a, c.b);
    [px, pz, reach] = [q.x, q.z, c.r + r];
    const l = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) || 1;
    normal = [-(c.b[1] - c.a[1]) / l, (c.b[0] - c.a[0]) / l];
  } else {
    [px, pz, reach, normal] = [c.x, c.z, c.r + r, [1, 0]];
  }
  const d = Math.hypot(x - px, z - pz);
  if (d >= reach) return null;
  return d > 1e-9 ? { nx: (x - px) / d, nz: (z - pz) / d, depth: reach - d } : { nx: normal[0], nz: normal[1], depth: reach };
}
