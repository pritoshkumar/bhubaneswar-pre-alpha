// Parts of the khakhara order: towers on an oblong plan that end in a barrel vault instead of a ribbed cushion.
// Used for Vaital and Gouri. Local frame as in the kit; the ridge of the vault runs along x, the front is -z.
import { rotation } from '../deps.js';
import { ribbed } from '../kit/crown.js';

/** Extruded upright outline: points [x, y] seen from +z, solid from depth z0 to z1. */
export function plate(b, outline, z0, z1) {
  b.at(rotation(1, 0, 0, Math.PI / 2), () => b.prism(outline.map(([x, y]) => [x, -y]), z0, z1));
}

/**
 * Plan with equal pilasters standing in one plane: nx on the front and back, nz on the gable sides, dark chases between them.
 * Same result as rathaRing of the kit: { pts, ao, side }.
 */
export function pilasterRing({ hx, hz, nx, nz, gap, depth, off = 0 }) {
  const out = { pts: [], ao: [], side: [] };
  for (let s = 0; s < 4; s++) {
    const [half, face, n] = s % 2 ? [hz, hx, nz] : [hx, hz, nx];
    const w = (2 * half - (n - 1) * gap) / n;
    const lat = Math.max(-0.3 * gap, Math.min(0.3 * gap, off));
    const line = [[-half - off, face + off, 1]];
    for (let i = 0; i + 1 < n; i++) {
      const t = -half + i * (w + gap) + w;
      line.push([t + lat, face + off, 1], [t + lat, face - depth, 0.45], [t + gap - lat, face - depth, 0.45], [t + gap - lat, face + off, 1]);
    }
    for (const [t, d, a] of line) {
      out.pts.push([[t, d], [d, -t], [-t, -d], [-d, t]][s]);
      out.ao.push(a);
      out.side.push(s);
    }
  }
  return out;
}

/** Middle of every pilaster of the plan above: [side, position along it, width]. */
export function pilasters({ hx, hz, nx, nz, gap }) {
  return [0, 1, 2, 3].flatMap((s) => {
    const [half, n] = s % 2 ? [hz, nz] : [hx, nx];
    const w = (2 * half - (n - 1) * gap) / n;
    return Array.from({ length: n }, (_, i) => [s, -half + i * (w + gap) + w / 2, w]);
  });
}

/** Barrel vault: half length lx (at the foot) to lxTop, half depth lz, springing at y0, h high. Smoothly shaded, closed on all sides. */
export function barrel(b, { lx, lxTop = lx, lz, y0, h, detail, sag = 0 }) {
  const n = [18, 8, 4][detail];
  const m = [6, 2, 1][detail];
  const at = (i, j) => {
    const a = (Math.PI * i) / n;
    const up = Math.sin(a) ** 0.92;
    const u = -1 + (2 * j) / m;
    const half = lx + (lxTop - lx) * up;
    return [u * half, y0 + h * up + sag * u * u * up, Math.sign(Math.cos(a)) * lz * Math.abs(Math.cos(a)) ** 0.86];
  };
  const point = (i, j) => {
    const p = at(i, j);
    const [q, r] = [at(Math.max(0, i - 1), j), at(Math.min(n, i + 1), j)];
    const ny = -(r[2] - q[2]);
    const nz = r[1] - q[1];
    const l = Math.hypot(ny, nz) || 1;
    return b.vertex(...p, 0, ny / l, nz / l, p[0], (Math.PI * i * lz) / n);
  };
  const ids = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_x, j) => point(i, j)));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const [p, q, r, s] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]];
    b.tri(p, q, r).tri(p, r, s);
  }
  b.quad([-lx, y0, -lz], [lx, y0, -lz], [lx, y0, lz], [-lx, y0, lz]); // underside: it may stand out over the neck below
  // Gable ends as one flat fan: the stone runs through without a seam.
  for (const j of [0, m]) {
    const k = j ? 1 : -1;
    const put = (p) => b.vertex(...p, k, 0, 0, -k * p[2], p[1]);
    const mid = put([at(0, j)[0], y0, 0]);
    const rim = Array.from({ length: n + 1 }, (_, i) => put(at(i, j)));
    for (let i = 0; i < n; i++) b.tri(mid, rim[j ? i + 1 : i], rim[j ? i : i + 1]);
  }
}

// Half outline of a vajramastaka: [half width, height] as shares of its size.
const VAJRA = [[0.5, 0], [0.5, 0.07], [0.43, 0.1], [0.42, 0.26], [0.35, 0.38], [0.28, 0.42], [0.31, 0.5], [0.35, 0.62], [0.33, 0.74], [0.24, 0.85], [0.12, 0.91], [0.09, 0.97], [0.03, 1]];

/**
 * The great gable ornament of the early temples: a scroll-framed plate with a rectangular panel below and a round medallion above.
 * The figures that fill them in reality are left out on purpose: the panel is empty, the medallion a plain boss. w, h: size, d: relief,
 * back: how far the plate reaches into the wall behind (the roof recedes, the ornament stands upright).
 */
export function vajramastaka(b, { w, h, d, back, detail, stone }) {
  const right = VAJRA.map(([x, y]) => [x * w, y * h]);
  const keep = detail === 0 ? right : right.filter((_, i) => [0, 1, 3, 5, 7, 9, 12].includes(i));
  plate(b, [...keep, ...[...keep].reverse().map(([x, y]) => [-x, y])], -back, d * 0.55);
  if (detail) return;
  // Rectangular panel, empty.
  const [pw, p0, p1] = [0.2 * w, 0.13 * h, 0.35 * h];
  const f = 0.045 * w;
  b.box(-pw - f, p0 - f, 0, pw + f, p0, d, ['north']);
  b.box(-pw - f, p1, 0, pw + f, p1 + f, d, ['north']);
  b.box(-pw - f, p0, 0, -pw, p1, d, ['north', 'top', 'bottom']);
  b.box(pw, p0, 0, pw + f, p1, d, ['north', 'top', 'bottom']);
  b.use('flat', [52, 45, 38], 0.6).quad([-pw, p0, d * 0.56], [pw, p0, d * 0.56], [pw, p1, d * 0.56], [-pw, p1, d * 0.56]);
  stone();
  // Round medallion: two rings and a boss.
  const [cy, r] = [0.62 * h, 0.27 * w];
  const circle = (q, z, n) => Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * q, cy + Math.sin((i / n) * 2 * Math.PI) * q, z]);
  b.tube(circle(r, d * 0.62, 20), 0.05 * w, 6, { caps: false });
  b.tube(circle(r * 0.7, d * 0.56, 16), 0.022 * w, 4, { caps: false });
  b.ellipsoid(0, cy, d * 0.5, r * 0.5, r * 0.5, d * 0.45, 12, 6);
  // Scrolls that roll outwards at the shoulders, and the knob on top.
  for (const s of [-1, 1]) {
    for (const [x, y, q] of [[0.4, 0.19, 0.075], [0.39, 0.33, 0.055], [0.33, 0.79, 0.05]]) b.ellipsoid(s * x * w, y * h, d * 0.6, q * w, q * w, d * 0.55, 8, 5);
    b.tube([[s * 0.47 * w, 0.09 * h, d * 0.55], [s * 0.38 * w, 0.27 * h, d * 0.62], [s * 0.3 * w, 0.4 * h, d * 0.62], [s * 0.35 * w, 0.52 * h, d * 0.55]], 0.03 * w, 5);
  }
  b.ellipsoid(0, 0.93 * h, d * 0.45, 0.075 * w, 0.055 * h, d * 0.6, 8, 5);
}

/** Finial of the vault: neck, ribbed cushion, pot; h is its whole height without the iron on top. The neck lifts the cushion over the curve of the vault. */
export function vaultFinial(b, h, detail) {
  const shape = [
    (q) => {
      q.lathe(0, 0, [[0.38, -0.08], [0.33, 0.03], [0.3, 0.12], [0.3, 0.25]], 12);
      ribbed(q, [[0.27, 0.23], [0.47, 0.28], [0.51, 0.37], [0.46, 0.46], [0.25, 0.51]], { ribs: 16, depth: 0.12 });
      q.lathe(0, 0, [[0.2, 0.47], [0.13, 0.55], [0.21, 0.61], [0.26, 0.71], [0.2, 0.82], [0.09, 0.87], [0.15, 0.91], [0.05, 0.96], [0, 1]], 12);
    },
    (q) => q.lathe(0, 0, [[0.32, -0.08], [0.3, 0.24], [0.5, 0.3], [0.48, 0.45], [0.14, 0.54], [0.26, 0.71], [0, 1]], 7),
    (q) => q.lathe(0, 0, [[0.48, 0], [0.4, 0.5], [0, 1]], 4),
  ][detail];
  b.stamp(`vault-finial-${detail}`, h, shape);
}

/** Small ribbed cushion that marks the corner of a storey. */
export function cornerCushion(b, r) {
  b.stamp('corner-cushion', r, (q) => ribbed(q, [[0.8, -0.36], [1.08, -0.18], [1.08, 0.18], [0.8, 0.36]], { ribs: 14, depth: 0.14 }));
}
