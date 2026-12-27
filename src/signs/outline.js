// Glyph contours -> polygons in font units (y up) and triangles.
import { triangulate } from './deps.js';

/** Straight-line version of quadratic contours; tolerance = largest distance from the true curve, font units. */
export function flatten(contours, tolerance) {
  return contours.map((c) => {
    const pts = [];
    const at = (i) => c[(i + c.length) % c.length];
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let i = 0; i < c.length; i++) {
      const p = c[i];
      if (p[2]) {
        pts.push([p[0], p[1]]);
        continue;
      }
      const from = at(i - 1)[2] ? at(i - 1) : mid(at(i - 1), p);
      const to = at(i + 1)[2] ? at(i + 1) : mid(p, at(i + 1));
      const bend = Math.hypot(from[0] - 2 * p[0] + to[0], from[1] - 2 * p[1] + to[1]) / 4;
      const n = Math.max(1, Math.ceil(Math.sqrt(bend / tolerance)));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const [a, b, d] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
        pts.push([a * from[0] + b * p[0] + d * to[0], a * from[1] + b * p[1] + d * to[1]]);
      }
      if (!at(i + 1)[2]) pts.push(to);
    }
    return pts;
  }).filter((r) => r.length > 2);
}

/** Positive for clockwise contours (TrueType outer contours), y up. */
export const windingArea = (r) => r.reduce((s, p, i) => s + (r[(i + 1) % r.length][0] - p[0]) * (r[(i + 1) % r.length][1] + p[1]) / 2, 0);

const inside = (r, [x, y]) => {
  let odd = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd;
  }
  return odd;
};

/** Triangles of one glyph: { points: [[x, y]], indices } counter-clockwise with y up. Overlapping parts stay separate. */
export function glyphTriangles(font, g, tolerance) {
  const rings = flatten(font.contours(g), tolerance);
  const outers = rings.filter((r) => windingArea(r) > 0).map((ring) => ({ ring, area: windingArea(ring), holes: [] }));
  for (const h of rings.filter((r) => windingArea(r) < 0)) {
    const host = outers.filter((o) => h.every((p) => inside(o.ring, p) || o.ring.some((q) => q[0] === p[0] && q[1] === p[1]))).sort((a, b) => a.area - b.area)[0];
    if (!host) throw new Error(`glyph ${g}: counter without an outline around it`);
    host.holes.push(h);
  }
  const out = { points: [], indices: [] };
  const flip = (r) => r.map(([x, y]) => [x, -y]); // the shared triangulator works in plan view, where z points down the page
  for (const o of outers) {
    const t = triangulate(flip(o.ring), o.holes.map(flip));
    const base = out.points.length;
    out.points.push(...flip(t.points));
    out.indices.push(...t.indices.map((i) => i + base));
  }
  return out;
}
