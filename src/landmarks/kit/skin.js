// Stone surfaces built from stacked plan rings. Flat shading on purpose: these towers are piles of cut courses.
import { rathaRing } from './plan.js';

/**
 * rows: [{ ring: { pts, ao, side }, y, ao?, mat?, rgb? }] from bottom to top, equal point counts.
 * mat and rgb of a row colour the band above it. soot: { side, k, top } darkens one wall up to height top.
 */
export function skin(b, rows, { soot } = {}) {
  const n = rows[0].ring.pts.length;
  const u = [0];
  for (let i = 0; i < n; i++) {
    const p = rows[0].ring.pts[i];
    const q = rows[0].ring.pts[(i + 1) % n];
    u.push(u[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  for (let r = 0; r + 1 < rows.length; r++) {
    const lo = rows[r];
    const hi = rows[r + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = lo.ring.pts[i];
      const c = lo.ring.pts[j];
      const d = hi.ring.pts[j];
      const e = hi.ring.pts[i];
      const wide = Math.max(Math.hypot(c[0] - a[0], c[1] - a[1]), Math.hypot(d[0] - e[0], d[1] - e[1]));
      const tall = Math.hypot(hi.y - lo.y, e[0] - a[0], e[1] - a[1]) + Math.hypot(hi.y - lo.y, d[0] - c[0], d[1] - c[1]);
      if (wide < 1e-3 || tall < 2e-3) continue;
      const dark = soot && lo.y < soot.top && lo.ring.side[i] === soot.side ? soot.k : 1;
      if (lo.mat) b.use(lo.mat, (lo.rgb ?? [255, 255, 255]).map((v) => v * dark));
      const la = lo.ao ?? 1;
      const ha = hi.ao ?? 1;
      const { ao } = lo.ring;
      b.quad([a[0], lo.y, a[1]], [c[0], lo.y, c[1]], [d[0], hi.y, d[1]], [e[0], hi.y, e[1]], {
        u0: u[i],
        v0: lo.y,
        ao: [ao[i] * la, ao[j] * la, ao[j] * ha, ao[i] * ha],
      });
    }
  }
}

// Moulding profiles: [outward offset in moulding units, height fraction, occlusion].
// The pabhaga (foot) has five mouldings: khura, kumbha, pata, kani, basanta.
const PABHAGA = {
  plain: [[1, 0, 0.7], [1, 0.17, 1], [0.35, 0.19, 0.6], [0.35, 0.23, 0.6], [0.95, 0.25, 1], [0.95, 0.42, 1], [0.35, 0.44, 0.6], [0.35, 0.48, 0.6], [0.85, 0.5, 1], [0.85, 0.63, 1],
    [0.3, 0.65, 0.6], [0.3, 0.69, 0.6], [0.75, 0.71, 1], [0.75, 0.82, 1], [0.25, 0.84, 0.6], [0.25, 0.87, 0.6], [0.65, 0.89, 1], [0.65, 1, 1]],
  carved: [[1.1, 0, 0.7], [0.95, 0.13, 1], [0.4, 0.18, 0.6], [0.4, 0.21, 0.6], [0.8, 0.25, 0.9], [1.05, 0.33, 1], [0.85, 0.42, 1], [0.35, 0.46, 0.6], [0.35, 0.51, 0.6], [0.75, 0.53, 1],
    [0.75, 0.62, 1], [0.3, 0.65, 0.6], [0.3, 0.7, 0.6], [0.7, 0.74, 1], [0.3, 0.79, 0.6], [0.3, 0.83, 0.6], [0.65, 0.86, 1], [0.8, 1, 1]],
};

const ridges = (n, off, low) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = off(i / Math.max(1, n - 1));
    out.push([low, i / n, 0.6], [low, (i + 0.28) / n, 0.6], [o, (i + 0.34) / n, 1], [o, (i + 0.95) / n, 1]);
  }
  out.push([low, 1, 0.75]);
  return out;
};

/**
 * Sections of the vertical wall (bada). 'tri': foot, wall, cornice (three parts). 'pancha': foot, lower wall, waist band,
 * upper wall, cornice (five parts). Returns fractions of the wall height.
 */
export function badaSections(kind) {
  return kind === 'pancha'
    ? { foot: [0, 0.23], tala: [0.23, 0.47], waist: [0.47, 0.54], upara: [0.54, 0.79], cornice: [0.79, 1] }
    : { foot: [0, 0.27], tala: [0.27, 0.8], cornice: [0.8, 1] };
}

/** Rows for the vertical wall, from y = 0 to h. plan is passed to rathaRing. */
export function badaRows({ plan, h, kind, unit, detail, foot = 'carved', cornice = 5, material, band = 'sandstone_carved', shade }) {
  const parts = badaSections(kind);
  const rows = [];
  const add = (profile, [f0, f1], mat) => {
    for (const [o, f, ao] of profile) {
      rows.push({ ring: rathaRing({ ...plan, off: o * unit }), y: (f0 + (f1 - f0) * f) * h, ao, mat: mat ?? material, rgb: shade() });
    }
  };
  if (detail === 2) {
    add([[0.6, 0, 1], [0.3, 1, 1]], [0, 1]);
    return rows;
  }
  if (detail === 1) {
    add([[1, 0, 0.8], [0.9, 0.4, 1], [0.5, 1, 1]], parts.foot);
    add([[0, 0.03, 0.9], [0, 1, 0.85]], parts.tala);
    if (parts.waist) {
      add([[0.8, 0.1, 1], [0.8, 0.9, 1]], parts.waist);
      add([[0, 0.02, 0.9], [0, 1, 0.85]], parts.upara);
    }
    add([[0.7, 0.05, 1], [1.2, 1, 1]], parts.cornice);
    return rows;
  }
  add(PABHAGA[foot], parts.foot);
  add([[0, 0.02, 0.6], [0, 0.12, 1], [0, 0.88, 1], [0, 1, 0.6]], parts.tala, foot === 'plain' ? undefined : band);
  if (parts.waist) {
    add(ridges(3, () => 0.8, 0.2), parts.waist);
    add([[0, 0.02, 0.6], [0, 0.12, 1], [0, 0.88, 1], [0, 1, 0.6]], parts.upara, band);
  }
  add(ridges(cornice, (t) => 0.7 + 0.6 * t, 0.15), parts.cornice);
  return rows;
}

/** Lid over the top ring. */
export const lid = (b, ring, y) => b.cap(ring.pts, [], y);
