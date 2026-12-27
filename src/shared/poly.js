// Plan-view polygon helpers. A ring is [[x, z], ...] without a repeated closing point.
// "Counter-clockwise" always means: seen from above with north up. Because z points south,
// signedArea() flips the sign for you. A CCW ring triangulates to upward-facing (+y) triangles.

/** Signed area in square metres; positive when the ring is counter-clockwise seen from above. */
export function signedArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return s / 2;
}

export const toCCW = (ring) => (signedArea(ring) >= 0 ? ring : [...ring].reverse());
export const toCW = (ring) => (signedArea(ring) <= 0 ? ring : [...ring].reverse());

export function bbox(ring) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

export function centroid(ring) {
  const [ox, oz] = ring[0];
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0] - ox;
    const zi = ring[i][1] - oz;
    const xj = ring[j][0] - ox;
    const zj = ring[j][1] - oz;
    const f = xj * zi - xi * zj;
    a += f;
    cx += (xi + xj) * f;
    cz += (zi + zj) * f;
  }
  if (Math.abs(a) < 1e-12) {
    const n = ring.length;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [ox + cx / (3 * a), oz + cz / (3 * a)];
}

/** Even-odd point-in-ring test. */
export function contains(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const zi = ring[i][1];
    const zj = ring[j][1];
    if (zi > z !== zj > z) {
      const xi = ring[i][0];
      if (x < ((ring[j][0] - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

export const containsWithHoles = (outer, holes, x, z) =>
  contains(outer, x, z) && !(holes ?? []).some((h) => contains(h, x, z));

/** Closest point on segment a-b: { x, z, t, d }. */
export function closestOnSegment(x, z, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  const px = a[0] + dx * t;
  const pz = a[1] + dz * t;
  return { x: px, z: pz, t, d: Math.hypot(x - px, z - pz) };
}

/** Closest point on the ring's outline: { x, z, t, d, i } where i is the edge i -> i+1. */
export function closestOnRing(ring, x, z) {
  let best = { d: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const c = closestOnSegment(x, z, ring[i], ring[(i + 1) % ring.length]);
    if (c.d < best.d) best = { ...c, i };
  }
  return best;
}

/** Proper or touching intersection of segments p-q and r-s: { x, z, t, u } or null. Parallel segments give null. */
export function segIntersect(p, q, r, s) {
  const ax = q[0] - p[0];
  const az = q[1] - p[1];
  const bx = s[0] - r[0];
  const bz = s[1] - r[1];
  const den = ax * bz - az * bx;
  if (Math.abs(den) < 1e-14) return null;
  const cx = r[0] - p[0];
  const cz = r[1] - p[1];
  const t = (cx * bz - cz * bx) / den;
  const u = (cx * az - cz * ax) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: p[0] + ax * t, z: p[1] + az * t, t, u };
}

/** Clip a ring to an axis-aligned rectangle. The result can contain edges that run along the rectangle. */
export function clipToRect(ring, { minX, minZ, maxX, maxZ }) {
  const passes = [
    [0, minX, 1],
    [0, maxX, -1],
    [1, minZ, 1],
    [1, maxZ, -1],
  ];
  let out = ring;
  for (const [axis, limit, sign] of passes) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i];
      const b = input[(i + 1) % input.length];
      const da = (a[axis] - limit) * sign;
      const db = (b[axis] - limit) * sign;
      if (da >= 0) out.push(a);
      if (da > 0 !== db > 0 && da !== 0 && db !== 0) {
        const t = da / (da - db);
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        p[axis] = limit;
        out.push(p);
      }
    }
    if (out.length < 3) return [];
  }
  return dedupeRing(out);
}

/** Drop repeated points and points that lie on a straight line between their neighbours. */
export function dedupeRing(ring, eps = 1e-6, collinear = false) {
  let out = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > eps;
  });
  if (collinear) {
    out = out.filter((p, i) => {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[(i + 1) % out.length];
      const cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
      return Math.abs(cross) > eps * Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
  }
  return out;
}

/** Miter inset of a CCW ring by d metres (d > 0 shrinks). Returns null when the result is not a simple smaller ring. */
export function insetRing(ringIn, d) {
  const ring = toCCW(dedupeRing(ringIn, 1e-6, true));
  const n = ring.length;
  if (n < 3) return null;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n];
    const c = ring[i];
    const q = ring[(i + 1) % n];
    const [n1x, n1z] = inwardNormal(p, c);
    const [n2x, n2z] = inwardNormal(c, q);
    const k = 1 + n1x * n2x + n1z * n2z;
    if (k < 0.15) return null;
    out.push([c[0] + ((n1x + n2x) * d) / k, c[1] + ((n1z + n2z) * d) / k]);
  }
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const a2 = out[i];
    const b2 = out[(i + 1) % n];
    if ((b[0] - a[0]) * (b2[0] - a2[0]) + (b[1] - a[1]) * (b2[1] - a2[1]) <= 0) return null;
  }
  if (isSelfIntersecting(out)) return null;
  const a0 = signedArea(ring);
  const a1 = signedArea(out);
  return d >= 0 ? (a1 > 0 && a1 < a0 ? out : null) : a1 > a0 ? out : null;
}

/** Unit normal pointing into a CCW ring for the edge a -> b. */
export function inwardNormal(a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [dz / l, -dx / l];
}

/** Unit normal pointing out of a CCW ring for the edge a -> b. */
export function outwardNormal(a, b) {
  const [x, z] = inwardNormal(a, b);
  return [-x, -z];
}

export function isSelfIntersecting(ring) {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segIntersect(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Minimum-area oriented box: centre, long unit axis u, short unit axis v, half sizes hu >= hv. */
export function orientedBox(ring) {
  const hull = convexHull(ring);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-9) continue;
    const ux = (b[0] - a[0]) / l;
    const uz = (b[1] - a[1]) / l;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of hull) {
      const pu = x * ux + z * uz;
      const pv = -x * uz + z * ux;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const size = (maxU - minU) * (maxV - minV);
    if (!best || size < best.size) best = { size, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) return null;
  let { ux, uz } = best;
  const cu = (best.minU + best.maxU) / 2;
  const cv = (best.minV + best.maxV) / 2;
  let hu = (best.maxU - best.minU) / 2;
  let hv = (best.maxV - best.minV) / 2;
  const cx = cu * ux - cv * uz;
  const cz = cu * uz + cv * ux;
  if (hv > hu) {
    [hu, hv] = [hv, hu];
    [ux, uz] = [-uz, ux];
  }
  return { cx, cz, u: [ux, uz], v: [-uz, ux], hu, hv };
}

export function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return toCCW([...half(pts), ...half(pts.reverse())]);
}

/** Polyline helpers: total length, point at distance, offset to the left of travel, even resampling. */
export function lineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/** { x, z, dx, dz, i } at distance s along the polyline (clamped); (dx, dz) is the unit direction of travel. */
export function pointAlong(pts, s) {
  let left = Math.max(0, s);
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0];
    const az = pts[i - 1][1];
    const vx = pts[i][0] - ax;
    const vz = pts[i][1] - az;
    const l = Math.hypot(vx, vz);
    if (left <= l || i === pts.length - 1) {
      const t = l > 0 ? Math.min(1, left / l) : 0;
      return { x: ax + vx * t, z: az + vz * t, dx: l ? vx / l : 1, dz: l ? vz / l : 0, i: i - 1 };
    }
    left -= l;
  }
  return { x: pts[0][0], z: pts[0][1], dx: 1, dz: 0, i: 0 };
}

export function resample(pts, step) {
  const total = lineLength(pts);
  const n = Math.max(1, Math.round(total / step));
  const out = [];
  for (let k = 0; k <= n; k++) {
    const p = pointAlong(pts, (total * k) / n);
    out.push([p.x, p.z]);
  }
  return out;
}

/** Offset a polyline by d metres to the LEFT of its direction of travel (negative d = right). Mitred, miter capped. */
export function offsetLine(pts, d) {
  const n = pts.length;
  const normals = [];
  for (let i = 1; i < n; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dz = pts[i][1] - pts[i - 1][1];
    const l = Math.hypot(dx, dz) || 1;
    normals.push([dz / l, -dx / l]);
  }
  return pts.map((p, i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(n - 2, i)];
    const k = Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + ((a[0] + b[0]) * d) / k, p[1] + ((a[1] + b[1]) * d) / k];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Triangulation

/**
 * Triangulate a polygon with holes. Returns { points: [[x, z], ...], indices: number[] } with every triangle
 * counter-clockwise seen from above. The triangle areas are checked against the polygon area; if ear clipping
 * cannot reproduce it (touching holes, spikes), a scan-line decomposition is used, which always can.
 */
export function triangulate(outerIn, holesIn = []) {
  const outer = toCCW(dedupeRing(outerIn));
  const holes = holesIn.map((h) => toCW(dedupeRing(h))).filter((h) => h.length >= 3);
  if (outer.length < 3) return { points: [], indices: [] };
  const want = holes.reduce((s, h) => s + signedArea(h), signedArea(outer));
  const ears = earClip(outer, holes);
  if (ears && closeTo(trianglesArea(ears), want)) return ears;
  return scanDecompose([outer, ...holes]);
}

const closeTo = (a, b) => Math.abs(a - b) <= 1e-7 + 1e-6 * Math.abs(b);

export function trianglesArea({ points, indices }) {
  let s = 0;
  for (let i = 0; i < indices.length; i += 3) {
    s += Math.abs(signedArea([points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]]));
  }
  return s;
}

// orient > 0: a, b, c turn counter-clockwise seen from above.
const orient = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);

function earClip(outer, holes) {
  const points = [...outer];
  let loop = outer.map((_, i) => i);
  // Bridge holes from right to left, each to a visible vertex of the current loop.
  const order = holes
    .map((ring) => ({ ring, start: ring.reduce((b, p, i) => (p[0] > ring[b][0] ? i : b), 0) }))
    .sort((a, b) => b.ring[b.start][0] - a.ring[a.start][0]);
  for (const { ring, start } of order) {
    const base = points.length;
    points.push(...ring);
    const inner = ring.map((_, i) => base + ((start + i) % ring.length));
    const at = findBridge(points, loop, points[inner[0]], holes);
    if (at < 0) return null;
    loop = [...loop.slice(0, at + 1), ...inner, inner[0], ...loop.slice(at)];
  }
  const indices = [];
  let guard = loop.length * loop.length + 8;
  let i = 0;
  let sinceCut = 0;
  while (loop.length > 3 && guard-- > 0) {
    const n = loop.length;
    const ia = loop[(i + n - 1) % n];
    const ib = loop[i % n];
    const ic = loop[(i + 1) % n];
    const a = points[ia];
    const b = points[ib];
    const c = points[ic];
    const o = orient(a, b, c);
    let ear = o > 1e-12;
    if (ear) {
      for (let k = 0; k < n; k++) {
        const ip = loop[k];
        if (ip === ia || ip === ib || ip === ic) continue;
        const p = points[ip];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (orient(a, b, p) >= -1e-12 && orient(b, c, p) >= -1e-12 && orient(c, a, p) >= -1e-12) {
          ear = false;
          break;
        }
      }
    }
    const flat = Math.abs(o) <= 1e-12;
    if (ear || flat) {
      if (ear) indices.push(ia, ib, ic);
      loop.splice(i % n, 1);
      i = i % n === 0 ? 0 : (i % n) - 1;
      sinceCut = 0;
    } else {
      i = (i + 1) % n;
      if (++sinceCut > n) return null;
    }
  }
  if (loop.length === 3) {
    const o = orient(points[loop[0]], points[loop[1]], points[loop[2]]);
    if (o > 1e-12) indices.push(loop[0], loop[1], loop[2]);
  }
  return { points, indices };
}

function findBridge(points, loop, m, holes) {
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < loop.length; k++) {
    const p = points[loop[k]];
    const d = (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2;
    if (d >= bestD) continue;
    if (!inCone(points, loop, k, m)) continue;
    if (blocked(points, loop, p, m) || holes.some((h) => blockedByRing(h, p, m))) continue;
    best = k;
    bestD = d;
  }
  return best;
}

// Is the direction from loop vertex k towards m inside the polygon's interior angle at k?
function inCone(points, loop, k, m) {
  const n = loop.length;
  const a = points[loop[(k + n - 1) % n]];
  const b = points[loop[k]];
  const c = points[loop[(k + 1) % n]];
  if (orient(a, b, c) > 0) return orient(a, b, m) > 0 && orient(b, c, m) > 0;
  return orient(a, b, m) > 0 || orient(b, c, m) > 0;
}

function crosses(a, b, p, m) {
  const same = (u, v) => u[0] === v[0] && u[1] === v[1];
  if (same(a, p) || same(b, p) || same(a, m) || same(b, m)) {
    // Shares an end: only a collinear overlap blocks.
    const other = same(a, p) || same(a, m) ? b : a;
    if (Math.abs(orient(p, m, other)) > 1e-12) return false;
    const t = ((other[0] - p[0]) * (m[0] - p[0]) + (other[1] - p[1]) * (m[1] - p[1])) / ((m[0] - p[0]) ** 2 + (m[1] - p[1]) ** 2 || 1);
    return t > 1e-9 && t < 1 - 1e-9;
  }
  return segIntersect(a, b, p, m) !== null;
}

function blocked(points, loop, p, m) {
  for (let i = 0; i < loop.length; i++) {
    if (crosses(points[loop[i]], points[loop[(i + 1) % loop.length]], p, m)) return true;
  }
  return false;
}

function blockedByRing(ring, p, m) {
  for (let i = 0; i < ring.length; i++) if (crosses(ring[i], ring[(i + 1) % ring.length], p, m)) return true;
  return false;
}

// Even-odd trapezoids between consecutive vertex rows. More triangles than ears, but exact for any input.
function scanDecompose(rings) {
  const rows = new Set();
  const segs = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      rows.add(a[1]);
      if (a[1] !== b[1]) segs.push(a[1] < b[1] ? [a, b] : [b, a]);
    }
  }
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const hit = segIntersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
      if (hit) rows.add(hit.z);
    }
  }
  const zs = [...rows].sort((a, b) => a - b);
  const points = [];
  const indices = [];
  const lookup = new Map();
  const vertex = (x, z) => {
    const key = `${x},${z}`;
    let id = lookup.get(key);
    if (id === undefined) {
      id = points.length;
      points.push([x, z]);
      lookup.set(key, id);
    }
    return id;
  };
  const push = (a, b, c) => {
    const o = orient(points[a], points[b], points[c]);
    if (Math.abs(o) < 1e-14) return;
    if (o > 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  };
  for (let r = 0; r + 1 < zs.length; r++) {
    const z0 = zs[r];
    const z1 = zs[r + 1];
    if (z1 - z0 < 1e-10) continue;
    const mid = (z0 + z1) / 2;
    const at = (s, z) => (z === s[0][1] ? s[0][0] : z === s[1][1] ? s[1][0] : s[0][0] + ((s[1][0] - s[0][0]) * (z - s[0][1])) / (s[1][1] - s[0][1]));
    const active = segs.filter((s) => s[0][1] <= z0 && s[1][1] >= z1).sort((p, q) => at(p, mid) - at(q, mid));
    for (let k = 0; k + 1 < active.length; k += 2) {
      const l = active[k];
      const rgt = active[k + 1];
      const a = vertex(at(l, z0), z0);
      const b = vertex(at(rgt, z0), z0);
      const c = vertex(at(rgt, z1), z1);
      const d = vertex(at(l, z1), z1);
      push(a, b, c);
      push(a, c, d);
    }
  }
  return { points, indices };
}
