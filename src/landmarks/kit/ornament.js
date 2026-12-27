// Relief and small sculpture. Abstract on purpose: the shapes give the right shadow and scale, they do not depict
// identified figures or copy a particular carving. Local frame of every piece: x along the wall, y up, +z out of the wall.
import { multiply, prism, rotation, trs } from '../deps.js';

const BACK = ['north'];

/** Work in the frame of wall `side` (0 = +z, 1 = +x, 2 = -z, 3 = -x) at t along it, height y, distance d from the axis. */
export function onFace(b, side, t, y, d, fn) {
  b.at(trs(0, 0, 0, (side * Math.PI) / 2), () => b.at(trs(t, y, d), () => fn(b)));
}

/** How far the frames of doors and windows stand out of the wall of a hall; unit = 2 % of the shorter side of the hall. */
export const DOOR = (unit) => ({ off: 0.4 * unit, d: Math.max(0.14, 1.6 * unit) });
export const WINDOW = (unit) => ({ off: 0.2 * unit, d: Math.max(0.12, 1.4 * unit) });

/**
 * Colliders of the door and window frames of a hall in the temple frame. They stand out farther than the mouldings that the collider of the hall
 * allows for: without them the eyes of somebody who leans on the wall would be inside a door post.
 * place: { x, y, z } of the hall, its walls are parallel to the axes.
 */
export function frameSolids({ width, depth = width, doors = [], windows = [] }, { x = 0, y = 0, z = 0 }, tag) {
  const unit = 0.02 * Math.min(width, depth);
  const block = (side, t, half, reach, y0, y1) => {
    const [c, s] = [Math.cos((side * Math.PI) / 2), Math.sin((side * Math.PI) / 2)];
    const face = (side % 2 ? width : depth) / 2;
    const ring = [[t - half, face + reach], [t + half, face + reach], [t + half, face - 0.2], [t - half, face - 0.2]];
    return prism(ring.map(([u, v]) => [x + c * u + s * v, z - s * u + c * v]), y + y0, y + y1, tag);
  };
  const [door, window] = [DOOR(unit), WINDOW(unit)];
  return [
    ...doors.map((k) => block(k.side, k.t ?? 0, 0.92 * k.w, door.off + door.d, (k.y ?? 0) - 0.3, (k.y ?? 0) + k.h + 0.6 * k.w)),
    ...windows.map((k) => block(k.side, k.t ?? 0, k.w / 2 + 0.12 * Math.min(k.w, k.h), window.off + window.d, k.y - 0.12 * k.h, k.y + 1.12 * k.h)),
  ];
}

/** Pilaster in the form of a miniature shrine (mundi) with a niche. roof: 'khakhara' (barrel) or 'pidha' (steps). */
export function mundi(b, w, h, d, { roof = 'pidha', figure = true } = {}) {
  const box = (sx, y0, y1, dz) => b.box(-sx / 2, y0, -0.02, sx / 2, y1, dz, BACK);
  const body = 0.68 * h;
  box(w, 0, 0.07 * h, d);
  box(w * 0.86, 0.07 * h, 0.12 * h, d * 0.8);
  for (const s of [-1, 1]) b.box(s < 0 ? -0.42 * w : 0.24 * w, 0.12 * h, -0.02, s < 0 ? -0.24 * w : 0.42 * w, body, d * 0.75, BACK);
  if (figure) relief(b, 0.4 * w, 0.5 * h, d * 0.55, 0.14 * h);
  box(w * 0.94, body, body + 0.05 * h, d);
  if (roof === 'khakhara') {
    box(w * 0.7, body + 0.05 * h, body + 0.1 * h, d * 0.7);
    b.ellipsoid(0, body + 0.17 * h, d * 0.2, w * 0.44, 0.085 * h, d * 0.75, 8, 5);
    box(w * 0.12, body + 0.24 * h, h, d * 0.5);
  } else {
    for (let i = 0; i < 3; i++) box(w * (0.86 - 0.22 * i), body + (0.06 + 0.07 * i) * h, body + (0.115 + 0.07 * i) * h, d * (0.9 - 0.2 * i));
    box(w * 0.16, body + 0.25 * h, h, d * 0.45);
  }
}

// Outline of a standing figure: [height, half width, sideways shift, relative relief]. Soft and without attributes.
const FIGURE = [[0, 0.03, 0.05, 0.05], [0.012, 0.3, 0.05, 0.5], [0.07, 0.2, 0.05, 0.45], [0.26, 0.3, 0.03, 0.7], [0.46, 0.44, -0.05, 0.95], [0.57, 0.28, -0.02, 0.75], [0.69, 0.4, 0.05, 1], [0.76, 0.42, 0.06, 0.8],
  [0.815, 0.13, 0.04, 0.5], [0.89, 0.24, 0.01, 0.85], [0.96, 0.19, 0, 0.65], [1, 0.03, 0, 0.1]];

/** Standing figure in shallow relief: one continuous rounded surface. round: closed at the back, for free-standing use. */
export function relief(b, w, h, d, y0 = 0, { round = false } = {}) {
  const cols = 6;
  const p = (i, j, s) => {
    const [y, half, shift, dome] = FIGURE[Math.max(0, Math.min(FIGURE.length - 1, i))];
    const a = -1 + (2 * Math.max(0, Math.min(cols, j))) / cols;
    return [(shift + half * a) * w, y0 + y * h, s * d * dome * Math.sqrt(Math.max(0, 1 - a * a))];
  };
  for (const s of round ? [1, -1] : [1]) {
    const ids = FIGURE.map((_, i) => Array.from({ length: cols + 1 }, (_x, j) => {
      const [u0, u1, v0, v1] = [p(i, j - 1, s), p(i, j + 1, s), p(i - 1, j, s), p(i + 1, j, s)];
      const u = u1.map((v, k) => v - u0[k]);
      const v = v1.map((q, k) => q - v0[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((q) => q * s);
      const l = Math.hypot(...n) || 1;
      const q = p(i, j, s);
      return b.vertex(...q, n[0] / l, n[1] / l, n[2] / l, q[0], q[1], Math.round(150 + 105 * Math.abs(q[2] / d)));
    }));
    for (let i = 0; i + 1 < FIGURE.length; i++) for (let j = 0; j < cols; j++) {
      const [a, c, e, f] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]];
      if (s > 0) b.tri(a, c, e).tri(a, e, f);
      else b.tri(a, e, c).tri(a, f, e);
    }
  }
}

/** Horseshoe medallion (chaitya or vajramastaka shape). r: outer radius. */
export function medallion(b, r, d) {
  const arc = [];
  for (let i = 0; i <= 12; i++) {
    const a = -0.6 + (i / 12) * (Math.PI + 1.2);
    arc.push([Math.cos(a) * r * 0.82, r * 0.75 + Math.sin(a) * r * 0.82, d * 0.6]);
  }
  b.tube(arc, r * 0.16, 5);
  b.ellipsoid(0, r * 0.72, d * 0.2, r * 0.5, r * 0.5, d * 0.7, 8, 4);
  b.box(-r * 1.05, 0, -0.02, r * 1.05, r * 0.2, d, BACK);
  b.ellipsoid(0, r * 1.78, d * 0.5, r * 0.2, r * 0.24, r * 0.2, 6, 4);
}

/**
 * Seated guardian lion facing +z, s = height, feet at y = 0. An original stylised shape, not a copy of a particular statue.
 * quality: 2 close up (about 4,000 triangles), 1 for lions high on a tower, 0 for the middle distance.
 * paint: { coat, mane, white, dark } callbacks that set a material; without it everything keeps the current one.
 */
export function lion(b, s, { quality = 1, paint } = {}) {
  const as = (name) => paint?.[name]?.();
  const seg = [5, 7, 10][quality];
  const rings = [3, 4, 7][quality];
  const e = (x, y, z, rx, ry, rz, g = seg, r = rings) => b.ellipsoid(x * s, y * s, z * s, rx * s, ry * s, rz * s, g, r);
  const tube = (pts, r, g = seg) => b.tube(pts.map((q) => q.map((v) => v * s)), (t) => r(t) * s, g);
  const both = (fn) => [-1, 1].forEach(fn);
  as('coat');
  // Back rising steeply from the rump to the shoulders, slim waist, deep chest.
  tube([[0, 0.13, -0.27], [0, 0.22, -0.23], [0, 0.36, -0.12], [0, 0.5, -0.02], [0, 0.64, 0.05]], (t) => 0.135 + 0.035 * Math.sin(t * Math.PI * 1.6));
  e(0, 0.47, 0.08, 0.145, 0.19, 0.125);
  both((k) => {
    e(k * 0.135, 0.17, -0.12, 0.085, 0.165, 0.18); // haunch
    e(k * 0.17, 0.045, 0.06, 0.06, 0.045, 0.12); // hind foot
    tube([[k * 0.1, 0.48, 0.1], [k * 0.115, 0.27, 0.165], [k * 0.115, 0.05, 0.17]], (t) => 0.06 - 0.018 * t);
    e(k * 0.115, 0.04, 0.215, 0.058, 0.04, 0.08); // forepaw
    if (quality === 2) for (const t of [-1, 0, 1]) {
      e(k * 0.115 + t * 0.034, 0.03, 0.283, 0.019, 0.026, 0.022, 5, 3);
      e(k * 0.17 + t * 0.034, 0.03, 0.165, 0.019, 0.026, 0.022, 5, 3);
    }
  });
  if (quality) tube([[0, 0.08, -0.3], [0.13, 0.05, -0.35], [0.2, 0.12, -0.32], [0.17, 0.27, -0.27], [0.1, 0.38, -0.23]], () => 0.024, quality ? 6 : 4);
  if (quality) e(0.09, 0.42, -0.21, 0.045, 0.065, 0.04);
  // Head: skull, brow, square muzzle over an open jaw.
  e(0, 0.8, 0.12, 0.125, 0.125, 0.13);
  e(0, 0.775, 0.245, 0.078, 0.05, 0.075);
  e(0, 0.7, 0.21, 0.062, 0.028, 0.07);
  if (quality) both((k) => {
    e(k * 0.055, 0.86, 0.205, 0.05, 0.022, 0.035);
    e(k * 0.115, 0.915, 0.09, 0.034, 0.05, 0.022);
  });
  // Mane: overlapping rows of pointed locks around the face and down the chest.
  as('mane');
  if (quality === 0) {
    e(0, 0.77, 0.03, 0.2, 0.2, 0.09);
  } else {
    e(0, 0.765, 0.03, 0.165, 0.175, 0.1);
    const lock = (x, y, z, angle, lean, size) => b.at(multiply(multiply(trs(x * s, y * s, z * s), rotation(0, 0, 1, angle)), rotation(1, 0, 0, lean)), () => {
      b.ellipsoid(0, size * 0.55 * s, 0, size * 0.3 * s, size * 0.75 * s, size * 0.22 * s, 5, quality === 2 ? 4 : 3);
    });
    const rows = quality === 2 ? [[0.13, 0.13, 15, 0.075], [0.16, 0.07, 17, 0.09], [0.17, -0.005, 15, 0.1]] : [[0.14, 0.11, 11, 0.09], [0.17, 0.02, 11, 0.11]];
    rows.forEach(([radius, z, n, size], r) => {
      for (let i = 0; i < n; i++) {
        const a = ((i + r * 0.5) / n) * Math.PI * 2;
        lock(-Math.sin(a) * radius, 0.775 + Math.cos(a) * radius, z, a, -0.35 - 0.2 * r, size);
      }
    });
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) lock((i - (3 - r) / 2) * 0.07, 0.6 - 0.07 * r, 0.165 + 0.012 * r, Math.PI, 0.25, 0.085);
  }
  if (quality < 2) return;
  as('white');
  both((k) => e(k * 0.052, 0.828, 0.226, 0.026, 0.022, 0.018, 8, 5));
  both((k) => e(k * 0.03, 0.722, 0.29, 0.009, 0.02, 0.009, 5, 4)); // fangs
  as('dark');
  both((k) => e(k * 0.052, 0.826, 0.24, 0.012, 0.013, 0.008, 6, 4));
  e(0, 0.8, 0.312, 0.026, 0.017, 0.014, 6, 4);
  e(0, 0.737, 0.225, 0.05, 0.022, 0.06, 8, 4); // open mouth
  as('coat');
}

const IN_WALL = -0.3; // the frame reaches this far into the wall: between its mouldings a wall stands back, and one would look behind the frame

/** Closed doorway: stepped stone frame, lintel slab, two dark leaves. Nothing behind it. w, h: opening. */
export function closedDoor(b, w, h, { d = 0.2, stone, leaf = 'wood_old', bands = 3 }) {
  stone();
  const bw = w * 0.14;
  for (let i = 0; i < bands; i++) {
    const x = w / 2 + i * bw;
    const z = d * (0.55 + (0.45 * (i + 1)) / bands);
    b.box(-x - bw, 0, IN_WALL, -x, h + i * bw, z, BACK);
    b.box(x, 0, IN_WALL, x + bw, h + i * bw, z, BACK);
    b.box(-x - bw, h + i * bw, IN_WALL, x + bw, h + (i + 1) * bw, z, BACK);
  }
  const half = w / 2 + bands * bw;
  b.box(-half - bw * 0.6, h + bands * bw, IN_WALL, half + bw * 0.6, h + (bands + 1.3) * bw, d * 1.35, BACK);
  b.use(leaf, [255, 255, 255], 0.75);
  b.box(-w / 2, 0, -0.02, -0.012, h, d * 0.3, BACK);
  b.box(0.012, 0, -0.02, w / 2, h, d * 0.3, BACK);
  b.use('flat', [22, 19, 17], 0.6).quad([-0.012, 0, d * 0.05], [0.012, 0, d * 0.05], [0.012, h, d * 0.05], [-0.012, h, d * 0.05]);
}

/** Stone window over a dark backing: 'diamond' lattice or upright 'baluster'. Closed, no view inside. */
export function stoneWindow(b, w, h, { d = 0.16, stone, type = 'diamond', n = 5 }) {
  b.use('flat', [30, 26, 23], 0.6).quad([-w / 2, 0, 0.015], [w / 2, 0, 0.015], [w / 2, h, 0.015], [-w / 2, h, 0.015]);
  stone();
  const f = 0.12 * Math.min(w, h);
  b.box(-w / 2 - f, -f, -0.02, w / 2 + f, 0, d, BACK);
  b.box(-w / 2 - f, h, -0.02, w / 2 + f, h + f, d, BACK);
  b.box(-w / 2 - f, 0, -0.02, -w / 2, h, d, BACK);
  b.box(w / 2, 0, -0.02, w / 2 + f, h, d, BACK);
  if (type === 'baluster') {
    for (let i = 0; i < n; i++) b.cylinder(-w / 2 + ((i + 0.5) * w) / n, d * 0.45, (0.3 * w) / n, 0, h, 8, { top: false });
    return;
  }
  // Diagonal bars clipped to the opening by construction: rhombs with corners on a grid.
  const m = Math.max(2, Math.round((n * h) / w));
  const cx = w / n;
  const cy = h / m;
  const bar = 0.24 * Math.min(cx, cy);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const c = [-w / 2 + (i + 0.5) * cx, (j + 0.5) * cy];
      const P = [[c[0], c[1] - cy / 2], [c[0] + cx / 2, c[1]], [c[0], c[1] + cy / 2], [c[0] - cx / 2, c[1]]];
      const k = 1 - (2 * bar) / Math.min(cx, cy);
      const Q = P.map(([x, y]) => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]);
      for (let e = 0; e < 4; e++) {
        const g = (e + 1) % 4;
        const z = d * 0.6;
        b.quad([...P[e], z], [...P[g], z], [...Q[g], z], [...Q[e], z]);
        b.quad([...Q[e], z], [...Q[g], z], [...Q[g], 0.02], [...Q[e], 0.02], { ao: [0.8, 0.8, 0.5, 0.5] });
      }
    }
  }
}
