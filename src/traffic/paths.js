// Polylines with arc length, shared by vehicles and walkers.

/** Attach cumulative length to a polyline and drop repeated points. */
export function track(ptsIn) {
  const pts = ptsIn.filter((p, i) => i === 0 || Math.hypot(p[0] - ptsIn[i - 1][0], p[1] - ptsIn[i - 1][1]) > 1e-4);
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return { pts, cum, len: cum[pts.length - 1] };
}

/** Point and unit direction at distance s into out = { x, z, dx, dz }. Extrapolates straight past both ends. */
export function trackAt(t, s, out) {
  const { pts, cum } = t;
  let i = 1;
  const last = pts.length - 1;
  if (last > 8) {
    let lo = 1;
    let hi = last;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    i = lo;
  } else while (i < last && cum[i] < s) i++;
  const a = pts[i - 1];
  const b = pts[i];
  const l = cum[i] - cum[i - 1] || 1;
  out.dx = (b[0] - a[0]) / l;
  out.dz = (b[1] - a[1]) / l;
  const d = s - cum[i - 1];
  out.x = a[0] + out.dx * d;
  out.z = a[1] + out.dz * d;
  out.leg = i;
  return out;
}

const EASE = 0.6; // metres to either side of a vertex over which the direction turns

/**
 * Point at distance s along a chain of tracks, its direction turning evenly where the line bends. A body that keeps some metres to the side of
 * the line then goes round the bend, where the bare direction of the legs would make it jump. Returns the index of the track.
 */
export function chainAt(chain, s, out) {
  let i = 0;
  let at = 0;
  while (i < chain.length - 1 && s > at + chain[i].len) at += chain[i++].len;
  const { pts, cum } = chain[i];
  trackAt(chain[i], s - at, out);
  const k = out.leg;
  const [into, left] = [s - at - cum[k - 1], cum[k] - (s - at)];
  const w = Math.min(EASE, (into + left) / 2);
  if (Math.min(into, left) >= w || Math.min(into, left) < 0) return i;
  // The leg beyond the nearer vertex: of this track, or of the one before or after it.
  const near = into < left ? [pts[k - 2] ?? chain[i - 1]?.pts.at(-2), pts[k - 1]] : [pts[k], pts[k + 1] ?? chain[i + 1]?.pts[1]];
  if (!near[0] || !near[1]) return i;
  const share = (1 - Math.min(into, left) / w) / 2;
  const l = Math.hypot(near[1][0] - near[0][0], near[1][1] - near[0][1]) || 1;
  const dx = out.dx + ((near[1][0] - near[0][0]) / l - out.dx) * share;
  const dz = out.dz + ((near[1][1] - near[0][1]) / l - out.dz) * share;
  const n = Math.hypot(dx, dz) || 1;
  out.dx = dx / n;
  out.dz = dz / n;
  return i;
}

/** Part of a polyline between two distances. */
export function cut(ptsIn, from, to) {
  const t = track(ptsIn);
  const p = {};
  const out = [];
  trackAt(t, from, p);
  out.push([p.x, p.z]);
  for (let i = 0; i < t.pts.length; i++) if (t.cum[i] > from + 0.05 && t.cum[i] < to - 0.05) out.push(t.pts[i]);
  trackAt(t, to, p);
  out.push([p.x, p.z]);
  return out;
}

/**
 * Cubic curve that leaves point a along unit direction da and arrives at b along db. The handles are those of a circular arc
 * of the same turning angle, so a right angle becomes a quarter circle and a reversal a half circle.
 * Returns { pts, radius } (radius Infinity when straight on).
 */
export function turnCurve(a, da, b, db) {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const angle = Math.acos(Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1])));
  const radius = angle < 0.05 ? Infinity : dist / (2 * Math.sin(angle / 2));
  const h = angle < 0.05 ? dist / 3 : (4 / 3) * Math.tan(angle / 4) * radius;
  const c1 = [a[0] + da[0] * h, a[1] + da[1] * h];
  const c2 = [b[0] - db[0] * h, b[1] - db[1] * h];
  const n = Math.max(3, Math.ceil(Math.max(dist, h * 2) / 0.6));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const [w0, w1, w2, w3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    pts.push([w0 * a[0] + w1 * c1[0] + w2 * c2[0] + w3 * b[0], w0 * a[1] + w1 * c1[1] + w2 * c2[1] + w3 * b[1]]);
  }
  return { pts, radius };
}

/** Heading for the contract's yaw convention: 0 looks north (-z), counter-clockwise from above. */
export const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

export const wrapAngle = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
