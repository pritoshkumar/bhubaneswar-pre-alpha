// Near-level geometry of the vehicles (closer than VEHICLE_LODS[0]): pressed-sheet bodies with rounded edges and real wheel
// arches, framed windscreens, lamps with bezels, mirrors, number plates with an unreadable imprint, canvas with folds.
// rigs.js draws the simpler levels and decides where parts pivot; everything here is in rig coordinates (-z forward, +x right).
import { rotation } from '../shared/mesh.js';

const WHITE = [255, 255, 255];
const DARK = [44, 44, 46];
const CHROME = [196, 198, 200];
const SIDEWAYS = rotation(0, 0, 1, -Math.PI / 2);
const BOTH = [-1, 1];

const range = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);
/** Smooth curve through [[position, value], ...]. */
const curve = (table) => (v) => {
  if (v <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) if (v <= table[i][0]) {
    const t = (v - table[i - 1][0]) / (table[i][0] - table[i - 1][0]);
    return table[i - 1][1] + (table[i][1] - table[i - 1][1]) * t;
  }
  return table.at(-1)[1];
};

const THIN = 0.008; // metres: cloth and sheet metal up to this are modelled without a thickness

/**
 * Smooth skin over a grid of points. Faces look along cross(next row, next column).
 * back: thickness of a sheet that has a second, inner face. Only fronts are drawn, so the edges of a thick one are closed; the two
 * faces of a thin one lie at the same place, which leaves no slit.
 */
export function skin(b, grid, { back = 0, closed = false } = {}) {
  const m = grid[0].length;
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const normals = grid.map((row, i) => row.map((p, j) => {
    const di = sub(grid[Math.min(i + 1, grid.length - 1)][j], grid[Math.max(0, i - 1)][j]);
    const dj = closed ? sub(row[j === m - 1 ? 1 : j + 1], row[j === 0 ? m - 2 : j - 1]) : sub(row[Math.min(j + 1, m - 1)], row[Math.max(0, j - 1)]);
    const n = [di[1] * dj[2] - di[2] * dj[1], di[2] * dj[0] - di[0] * dj[2], di[0] * dj[1] - di[1] * dj[0]];
    const l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  }));
  const lay = (sign, shift) => {
    const ids = grid.map((row, i) => row.map((p, j) => {
      const n = normals[i][j];
      return b.vertex(p[0] - n[0] * shift, p[1] - n[1] * shift, p[2] - n[2] * shift, n[0] * sign, n[1] * sign, n[2] * sign, j / 8, i / 8);
    }));
    for (let i = 0; i + 1 < grid.length; i++) for (let j = 0; j + 1 < m; j++) {
      const [p, q, r, s] = [ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]];
      if (sign > 0) b.tri(p, q, r), b.tri(p, r, s);
      else b.tri(p, r, q), b.tri(p, s, r);
    }
  };
  lay(1, 0);
  if (!back) return;
  lay(-1, back > THIN ? back : 0);
  if (back <= THIN) return;
  const under = (i, j) => grid[i][j].map((v, c) => v - normals[i][j][c] * back);
  const edge = (i, j, k, l) => b.quad(under(i, j), under(k, l), grid[k][l], grid[i][j]);
  const end = grid.length - 1;
  for (let j = 0; j + 1 < m; j++) edge(0, j + 1, 0, j), edge(end, j, end, j + 1);
  if (!closed) for (let i = 0; i < end; i++) edge(i, 0, i + 1, 0), edge(i + 1, m - 1, i, m - 1);
}

/** Closed oval body along z: sections [{ z, y, hx, hy, e? }]; e < 1 squares the oval. */
function pod(b, sections, n = 16) {
  const grid = sections.map(({ x = 0, y, z, hx, hy, e = 1 }) => Array.from({ length: n + 1 }, (_, j) => {
    const a = ((j % n) / n) * Math.PI * 2;
    const bend = (v) => Math.sign(v) * Math.abs(v) ** e;
    return [x + bend(Math.cos(a)) * hx, y - bend(Math.sin(a)) * hy, z];
  }));
  skin(b, grid, { closed: true });
  // the small sections at both ends, over every second corner
  for (const [row, look] of [[grid[0], -1], [grid.at(-1), 1]]) {
    const rim = row.filter((_, j) => j < n && j % 2 === 0).map((p) => b.vertex(...p, 0, 0, look, p[0], p[1]));
    for (let j = 1; j + 1 < rim.length; j++) look < 0 ? b.tri(rim[0], rim[j], rim[j + 1]) : b.tri(rim[0], rim[j + 1], rim[j]);
  }
}

/** Outline of a car-like shell at one station, from the left sill over the top to the right sill. */
function outline({ z, low, top, half, round, crown = 0, tuck = 0 }) {
  const left = [];
  for (const u of range(5)) left.push([-(half - tuck * (1 - u) ** 2), low + (top - round - low) * u, z]);
  for (const u of range(5).slice(1)) {
    const a = (u * Math.PI) / 2;
    left.push([-(half - round + round * Math.cos(a)), top - round + round * Math.sin(a), z]);
  }
  const flat = half - round;
  for (const u of range(4).slice(1)) left.push([-flat * (1 - u), top + crown * (1 - (1 - u) ** 2), z]);
  return [...left, ...left.slice(0, -1).reverse().map(([x, y]) => [-x, y, z])];
}

/** Shell through stations front to back, closed at both ends, open below. */
function shell(b, stations) {
  const grid = stations.map(outline);
  skin(b, grid);
  for (const [row, n] of [[grid[0], -1], [grid.at(-1), 1]]) {
    const c = b.vertex(0, (row[0][1] + row[(row.length - 1) / 2][1]) / 2, row[0][2], 0, 0, n, 0, 0);
    const rim = row.map(([x, y, z]) => b.vertex(x, y, z, 0, 0, n, x, y));
    rim.push(rim[0]);
    for (let j = 0; j + 1 < rim.length; j++) n < 0 ? b.tri(c, rim[j], rim[j + 1]) : b.tri(c, rim[j + 1], rim[j]);
  }
}

/** Mudguard round an axle: angles from the front (0) over the top (PI/2) to the back. */
function guard(b, cy, cz, r, half, a0, a1, { n = 14, drop = 0.02, x = 0, thick = 0.006 } = {}) {
  skin(b, range(n).map((u) => {
    const a = a0 + (a1 - a0) * u;
    return [-1, -0.72, -0.3, 0.3, 0.72, 1].map((v) => {
      const rr = r - drop * v * v;
      return [x + v * half, cy + rr * Math.sin(a), cz - rr * Math.cos(a)];
    });
  }), { back: thick });
}

/** Painted lip and dark lining of a wheel arch on side s. */
function arch(b, s, x, cy, cz, r, depth) {
  const at = (u, q) => [q, cy + r * Math.sin(u * Math.PI), cz - r * Math.cos(u * Math.PI)];
  b.use('plastic', DARK).tube(range(12).map((u) => at(u, s * x)), 0.014, 6);
  const [x0, x1] = s > 0 ? [x - depth, x] : [-x, -x + depth];
  // seen from the wheel: faces look towards the axle
  skin(b, range(12).map((u) => [at(u, x1), at(u, x0)]));
  const wall = s > 0 ? x0 : x1;
  for (let k = 0; k < 12; k++) {
    const [p, q] = [at(k / 12, wall), at((k + 1) / 12, wall)];
    const f = [[wall, cy, cz], p, q];
    b.face(...(s > 0 ? f : [f[0], f[2], f[1]]));
  }
}

const ringOf = (x, y, z, r, n = 14) => range(n).map((u) => [x + r * Math.cos(u * 2 * Math.PI), y + r * Math.sin(u * 2 * Math.PI), z]);
/** Lamp with a bezel, looking forward (-1) or back (+1). */
function lamp(b, x, y, z, r, rgb, { look = -1, bezel = CHROME, deep = 0.45 } = {}) {
  b.use('metal_paint', bezel).tube(ringOf(x, y, z, r * 1.02), r * 0.13, 4, { caps: false });
  b.use('lamp', rgb).ellipsoid(x, y, z + look * r * 0.02, r, r, r * deep, 12, 6);
}
const HEAD = [255, 248, 230];
const TAIL = [214, 40, 34];
const AMBER = [246, 156, 52];

/** Mirror on a stalk; the glass looks back. */
function mirror(b, root, at, w, h) {
  b.use('metal_paint', DARK).tube([root, [(root[0] + at[0]) / 2, (root[1] + at[1]) / 2 + 0.02, (root[2] + at[2]) / 2], at], 0.006, 6);
  b.use('plastic', DARK).ellipsoid(at[0], at[1], at[2] - 0.006, w, h, 0.02, 14, 7);
  b.use('metal_paint', [172, 184, 192]).ellipsoid(at[0], at[1], at[2] + 0.009, w * 0.86, h * 0.84, 0.007, 14, 5);
}

/** Number plate with a worn imprint of bars instead of characters: nothing on it can be read, no registration is copied. */
function plate(b, y, z, look, yellow, w = 0.13, h = 0.09) {
  const rect = (x0, x1, y0, y1, d) => {
    const [a, c, at] = [look * x0, look * x1, z + look * d]; // left to right as the reader sees it
    b.quad([a, y0, at], [c, y0, at], [c, y1, at], [a, y1, at]);
  };
  b.use('metal_paint', DARK).box(-w - 0.008, y - 0.008, z - 0.004, w + 0.008, y + h + 0.008, z + 0.004);
  b.use('metal_paint', yellow ? [236, 196, 60] : [238, 238, 236]);
  rect(-w, w, y, y + h, 0.006);
  b.use('metal_paint', [86, 84, 80]);
  const rows = yellow ? 2 : 1;
  for (let r = 0; r < rows; r++) {
    const y0 = y + h * (rows === 2 ? 0.56 - r * 0.44 : 0.3);
    const tall = h * (rows === 2 ? 0.3 : 0.42);
    for (let i = 0; i < 6; i++) {
      const x = -w * 0.8 + i * w * 0.28;
      rect(x, x + w * (0.13 + 0.05 * ((i * 7 + r) % 3)), y0, y0 + tall, 0.008);
    }
  }
}

/** Glass pane with a frame round it. Corners anticlockwise as seen from outside. */
function screen(b, corners, frame, r, rgb = DARK) {
  const [p, q, s, t] = corners;
  b.use('glass_dark', WHITE).quad(p, q, s, t).quad(q, p, t, s);
  b.use(frame, rgb);
  for (const [a, c] of [[p, q], [q, s], [s, t], [t, p]]) b.tube([a, c], r, 7);
}

const wiper = (b, from, to) => b.use('plastic', DARK).tube([from, to], 0.005, 5);

/** Upholstery: a cushion with rounded edges and piping. */
function cushion(b, x0, y0, z0, x1, y1, z1, rgb, e = 0.32) {
  const [cx, cy, cz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const [hx, hy, hz] = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
  b.use('cloth', rgb);
  pod(b, [-1, -0.97, -0.86, -0.5, 0, 0.5, 0.86, 0.97, 1].map((v) => {
    const k = Math.max(0.02, 1 - Math.abs(v) ** 6);
    return { x: cx, y: cy, z: cz + v * hz, hx: hx * k ** 0.25 * (Math.abs(v) === 1 ? 0.02 : 1), hy: hy * k ** 0.4 * (Math.abs(v) === 1 ? 0.02 : 1), e };
  }), 16);
}

/**
 * Canvas over bows from z0 to z1: sags between the bows, puckers towards the lashed side edges.
 * Rolled hems in front and behind, the bows show underneath.
 */
function canvas(b, z0, z1, half, yEdge, yTop, bows, bowRgb = DARK) {
  const nz = bows * 4;
  const xs = [-1, -0.975, -0.91, -0.78, -0.55, -0.2, 0.2, 0.55, 0.78, 0.91, 0.975, 1];
  const yAt = (u) => yEdge + (yTop - yEdge) * (1 - Math.abs(u) ** 3.2);
  b.use('cloth', WHITE);
  skin(b, range(nz).map((t) => {
    const z = z0 + (z1 - z0) * t;
    const hang = Math.sin(t * bows * Math.PI) ** 2;
    return xs.map((u) => {
      const edge = Math.abs(u) ** 4;
      const pucker = edge * 0.007 * Math.sin(t * bows * 3 * Math.PI + u * 2);
      const drag = 0.004 * Math.sin(u * 9 + t * 11) * (1 - edge);
      return [u * half + Math.sign(u) * pucker, yAt(u) - 0.017 * hang * (1 - 0.6 * edge) + drag, z];
    });
  }), { back: 0.008 });
  for (const z of [z0, z1]) b.tube(xs.map((u) => [u * half, yAt(u), z]), 0.013, 6);
  b.use('metal_paint', bowRgb);
  for (let k = 1; k < bows; k++) b.tube(xs.map((u) => [u * (half - 0.018), yAt(u) - 0.024, z0 + ((z1 - z0) * k) / bows]), 0.009, 5);
}

/** Side curtain rolled up under the edge of the roof, tied with straps. */
function rolled(b, x, y, z0, z1, ties) {
  b.use('cloth', [236, 236, 236]).tube(range(14).map((u) => [x, y - 0.006 * Math.sin(u * Math.PI * ties), z0 + (z1 - z0) * u]), (u) => 0.03 * (1 + 0.16 * Math.cos(u * Math.PI * 2 * ties) + 0.06 * Math.sin(u * 31)), 7);
  b.use('cloth', [70, 66, 62]);
  for (let k = 0; k < ties; k++) {
    const z = z0 + ((z1 - z0) * (k + 0.5)) / ties;
    b.tube(range(8).map((u) => [x + 0.035 * Math.cos(u * 2 * Math.PI), y + 0.035 * Math.sin(u * 2 * Math.PI), z]), 0.004, 3, { caps: false });
  }
}

/** Rounded plan of a nose: flat behind at zb, bowed to zf. */
const nose = (half, zb, zf, m = 14, e = 0.62) => [[-half, zb], ...range(m).slice(0, -1).map((u) => {
  const c = Math.cos(u * Math.PI);
  return [half * Math.sign(c) * Math.abs(c) ** e, zb + (zf - zb) * Math.sin(u * Math.PI) ** e];
})];
/** The same turned round, for a tail. */
const tail = (half, zf, zb, m = 14, e = 0.62) => nose(half, zf, zb, m, e).map(([x, z]) => [-x, z]);

/** Side panel that bulges outwards: zs along the vehicle, low(z) lower edge, top edge, x at the foot and the bulge. */
function panel(b, s, zs, low, top, x, bulge, thick) {
  const vs = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1];
  const grid = zs.map((z) => vs.map((v) => [s * (x + bulge * Math.sin(v * Math.PI) ** 0.7), low(z) + (top - low(z)) * v, z]));
  skin(b, s < 0 ? grid : grid.map((r) => [...r].reverse()), { back: thick });
  b.tube(zs.map((z) => [s * (x - thick / 2), top, z]), thick * 0.75, 7);
}

const around = (cz, r, n = 10) => range(n).map((u) => cz - r * Math.cos(u * Math.PI));
const archLow = (sill, wheels, r, cy) => (z) => {
  for (const w of wheels) if (Math.abs(z - w) < r) return Math.max(sill, cy + Math.sqrt(r * r - (z - w) ** 2));
  return sill;
};

// ---- auto rickshaw ---------------------------------------------------------------------------------------------

export const auto = {
  body(b, { back, fz, rz, r }) {
    b.use('metal_paint', WHITE);
    const levels = [[0.28, 0.42, -0.64, -1.02], [0.33, 0.45, -0.63, -1.075], [0.46, 0.48, -0.64, -1.12], [0.62, 0.5, -0.655, -1.14], [0.76, 0.512, -0.69, -1.115], [0.88, 0.518, -0.74, -1.05], [0.95, 0.515, -0.77, -1.0], [0.985, 0.49, -0.785, -0.965]];
    const ring = levels.map(([y, half, zb, zf]) => ({ y, ring: nose(half, zb, zf) }));
    b.loft(ring, { crease: 1.0 }).cap(ring.at(-1).ring, [], 0.985);
    const low = archLow(0.32, [rz], r + 0.05, r + 0.02);
    const zs = [0.32, 0.4, 0.55, 0.68, ...around(rz, r + 0.049), back - 0.05];
    for (const s of BOTH) panel(b, s, zs.sort((p, q) => p - q), low, 0.92, 0.6, 0.035, 0.03);
    b.loft([[0.34, 0.57, 0], [0.4, 0.6, 0.012], [0.7, 0.615, 0.018], [0.88, 0.605, 0.01], [0.92, 0.6, 0]].map(([y, half, out]) => ({ y, ring: tail(half, back - 0.1, back - 0.045 + out, 14, 0.3) })), { crease: 1.0 }).cap(tail(0.6, back - 0.1, back - 0.045, 14, 0.3), [], 0.92);
    guard(b, r, fz, r + 0.045, 0.085, 0.35, 2.75, { drop: 0.03 });
    for (const s of BOTH) b.tube([[s * 0.5, 0.31, -0.62], [s * 0.53, 0.3, -0.2], [s * 0.57, 0.31, 0.33]], 0.022, 8);
  },
  hood(b, { back }) {
    canvas(b, -0.84, back - 0.05, 0.63, 1.46, 1.69, 5);
    for (const s of BOTH) {
      // rear quarter curtains with vertical folds
      b.use('cloth', WHITE);
      const quarter = range(12).map((u) => range(2).map((v) => [s * (0.628 + 0.009 * Math.sin(u * 17 + v) * (1 - 0.4 * v)), 0.93 + 0.55 * v, 0.9 + (back - 0.05 - 0.9) * u]));
      skin(b, s < 0 ? quarter : quarter.map((r) => [...r].reverse()), { back: 0.008 });
      rolled(b, s * 0.632, 1.44, -0.05, 0.86, 3);
    }
    // back curtain round a window
    b.use('cloth', WHITE);
    const z = back - 0.05;
    const piece = (x0, x1, y0, y1) => skin(b, range(3).map((u) => range(6).map((v) => {
      const x = x1 + (x0 - x1) * (1 - v);
      return [x, y0 + (y1 - y0) * (1 - u), z + 0.005 * Math.sin(x * 34 + (1 - u) * 3)];
    })), { back: 0.007 });
    piece(-0.62, 0.62, 0.92, 1.1);
    piece(-0.62, 0.62, 1.36, 1.56);
    piece(-0.62, -0.34, 1.1, 1.36);
    piece(0.34, 0.62, 1.1, 1.36);
    b.use('cloth', [120, 116, 110]).tube([[-0.34, 1.1, z + 0.006], [0.34, 1.1, z + 0.006], [0.34, 1.36, z + 0.006], [-0.34, 1.36, z + 0.006], [-0.34, 1.1, z + 0.006]], 0.007, 5);
  },
  trim(b, { back, rz, r }) {
    b.use('metal_paint', DARK);
    b.box(-0.55, 0.25, -0.66, 0.55, 0.3, 0.68).box(-0.36, 0.25, 0.68, 0.36, 0.3, back - 0.1);
    for (const s of BOTH) b.tube([[s * 0.61, 0.9, 0.36], [s * 0.612, 1.47, 0.36]], 0.016, 9).tube([[s * 0.61, 1.46, -0.8], [s * 0.612, 1.465, 0.4], [s * 0.61, 1.46, back - 0.06]], 0.012, 7);
    b.box(-0.52, 0.3, -0.03, 0.52, 0.6, 0.0);
    cushion(b, -0.42, 0.62, -0.34, 0.42, 0.725, 0.02, [52, 50, 54]);
    b.use('metal_paint', DARK).box(-0.55, 0.3, 0.42, 0.55, 0.52, 0.78);
    cushion(b, -0.56, 0.52, 0.34, 0.56, 0.725, 0.82, [52, 50, 54]);
    cushion(b, -0.56, 0.72, 0.79, 0.56, 1.24, 0.92, [52, 50, 54]);
    for (const s of BOTH) arch(b, s, 0.605, r + 0.02, rz, r + 0.05, 0.2);

    screen(b, [[0.475, 1.0, -0.875], [-0.475, 1.0, -0.875], [-0.535, 1.45, -0.735], [0.535, 1.45, -0.735]], 'metal_paint', 0.02);
    b.use('rubber', WHITE).tube([[-0.45, 1.022, -0.878], [0.45, 1.022, -0.878]], 0.008, 5);
    wiper(b, [0.1, 1.01, -0.895], [-0.16, 1.3, -0.8]);
    lamp(b, 0, 0.8, -1.115, 0.088, HEAD);
    for (const s of BOTH) {
      lamp(b, s * 0.36, 0.8, -1.072, 0.036, AMBER, { bezel: DARK });
      lamp(b, s * 0.52, 0.82, back - 0.028, 0.045, TAIL, { look: 1, bezel: DARK });
      lamp(b, s * 0.52, 0.7, back - 0.022, 0.036, AMBER, { look: 1, bezel: DARK });
      mirror(b, [s * 0.525, 1.18, -0.82], [s * 0.625, 1.23, -0.88], 0.045, 0.07);
      b.use('rubber', WHITE).box(s * 0.5 - 0.09, 0.14, rz + r + 0.06, s * 0.5 + 0.09, 0.36, rz + r + 0.07); // mud flap
    }
    // louvres of the engine lid
    b.use('metal_paint', DARK);
    for (let i = 0; i < 5; i++) b.box(-0.3, 0.68 + i * 0.035, back - 0.04, 0.3, 0.69 + i * 0.035, back - 0.022);
    b.use('metal_paint', CHROME).tube([[-0.52, 0.36, back - 0.02], [-0.5, 0.36, back], [0.5, 0.36, back], [0.52, 0.36, back - 0.02]], 0.02, 8);
    plate(b, 0.46, back - 0.016, 1, true);
    plate(b, 0.4, -1.13, -1, true);
    b.use('rubber', WHITE).box(-0.5, 0.3, 0.06, 0.5, 0.312, 0.4);
    // meter beside the driver
    b.use('plastic', DARK).box(-0.44, 1.02, -0.78, -0.33, 1.12, -0.72);
  },
};

// ---- e-rickshaw ------------------------------------------------------------------------------------------------

export const erickshaw = {
  body(b, { back, fz, r }) {
    b.use('metal_paint', WHITE);
    const levels = [[0.3, 0.36, -0.7, -0.84], [0.36, 0.4, -0.68, -0.89], [0.6, 0.42, -0.72, -0.95], [0.85, 0.425, -0.78, -0.96], [0.98, 0.42, -0.82, -0.94], [1.02, 0.4, -0.84, -0.92]];
    const ring = levels.map(([y, half, zb, zf]) => ({ y, ring: nose(half, zb, zf, 14, 0.45) }));
    b.loft(ring, { crease: 1.0 }).cap(ring.at(-1).ring, [], 1.02);
    for (const s of BOTH) {
      panel(b, s, [0.76, 0.85, 1.0, 1.15, 1.3, back - 0.05], () => 0.46, 0.72, 0.47, 0.018, 0.02);
      guard(b, r, back - 0.44, r + 0.035, 0.055, 0.3, 2.9, { x: s * 0.44 });
    }
    b.loft([[0.3, 0.46, 0], [0.36, 0.48, 0.015], [0.9, 0.485, 0.015], [1.03, 0.475, 0.005], [1.05, 0.46, 0]].map(([y, half, out]) => ({ y, ring: tail(half, back - 0.09, back - 0.045 + out, 12, 0.3) })), { crease: 1.0 }).cap(tail(0.46, back - 0.09, back - 0.045, 12, 0.3), [], 1.05);
    guard(b, r, fz, r + 0.045, 0.07, 0.3, 2.8);
  },
  hood(b, { back }) {
    canvas(b, -0.96, back - 0.03, 0.49, 1.66, 1.79, 6, CHROME);
    for (const s of BOTH) {
      rolled(b, s * 0.5, 1.645, -0.1, back - 0.1, 4);
      // scalloped valance
      b.use('cloth', WHITE);
      const lace = range(36).map((u) => range(1).map((v) => [s * (0.492 + 0.004 * Math.sin(u * 60)), 1.665 - (1 - v) * (0.035 + 0.022 * Math.abs(Math.sin(u * Math.PI * 12))), -0.95 + (back - 0.03 + 0.95) * u]));
      skin(b, s < 0 ? lace : lace.map((r) => [...r].reverse()), { back: 0.004 });
    }
  },
  trim(b, { back, rz }) {
    b.use('metal_paint', DARK).box(-0.47, 0.26, -0.72, 0.47, 0.31, back - 0.07);
    b.use('metal_paint', CHROME);
    for (const s of BOTH) {
      for (const z of [-0.12, 0.62, back - 0.08]) b.tube([[s * 0.47, 0.31, z], [s * 0.47, 1.67, z]], 0.013, 9);
      b.tube([[s * 0.475, 0.98, 0.62], [s * 0.475, 0.98, back - 0.08]], 0.011, 8).tube([[s * 0.475, 0.84, 0.62], [s * 0.475, 0.84, back - 0.08]], 0.009, 7);
      b.tube([[s * 0.47, 1.66, -0.92], [s * 0.47, 1.665, back - 0.06]], 0.012, 7);
      b.tube([[s * 0.47, 0.34, -0.12], [s * 0.49, 0.34, 0.25], [s * 0.47, 0.34, 0.62]], 0.011, 7);
      b.tube([[s * 0.36, 0.3, 0.3], [s * 0.45, 0.24, 0.32], [s * 0.45, 0.24, 0.56], [s * 0.36, 0.3, 0.58]], 0.01, 6); // step
    }
    b.use('metal_paint', DARK).box(-0.34, 0.31, -0.48, 0.34, 0.65, -0.22).box(-0.43, 0.31, -0.1, 0.43, 0.52, 0.16).box(-0.43, 0.31, 0.72, 0.43, 0.52, 1.04);
    const seat = [108, 40, 44];
    cushion(b, -0.36, 0.64, -0.5, 0.36, 0.745, -0.2, seat);
    cushion(b, -0.45, 0.52, -0.12, 0.45, 0.725, 0.18, seat);
    cushion(b, -0.45, 0.52, 0.68, 0.45, 0.725, 1.08, seat);
    cushion(b, -0.45, 0.73, 1.05, 0.45, 1.15, 1.15, seat);
    screen(b, [[0.395, 1.04, -0.905], [-0.395, 1.04, -0.905], [-0.44, 1.63, -0.9], [0.44, 1.63, -0.9]], 'metal_paint', 0.014, CHROME);
    wiper(b, [0.12, 1.05, -0.92], [-0.12, 1.36, -0.915]);
    lamp(b, 0, 0.84, -0.965, 0.078, HEAD);
    for (const s of BOTH) {
      lamp(b, s * 0.29, 0.84, -0.94, 0.032, AMBER, { bezel: DARK });
      lamp(b, s * 0.4, 0.88, back - 0.026, 0.036, TAIL, { look: 1, bezel: DARK });
      lamp(b, s * 0.4, 0.78, back - 0.026, 0.03, AMBER, { look: 1, bezel: DARK });
      mirror(b, [s * 0.44, 1.24, -0.89], [s * 0.53, 1.27, -0.93], 0.045, 0.065);
    }
    plate(b, 0.5, back - 0.02, 1, true);
    b.use('metal_paint', CHROME).tube([[-0.44, 0.33, back - 0.03], [-0.42, 0.33, back], [0.42, 0.33, back], [0.44, 0.33, back - 0.03]], 0.014, 8);
    b.use('metal_paint', DARK);
    for (const s of BOTH) for (let i = 0; i < 4; i++) b.box(s * 0.33 - 0.025, 0.235 + i * 0.008, rz - 0.28 + i * 0.03, s * 0.33 + 0.025, 0.243 + i * 0.008, rz + 0.28 - i * 0.03); // leaf springs
  },
};

// ---- pedal vehicles --------------------------------------------------------------------------------------------

export const rickshaw = {
  /** Side boxes, foot well and mudguards of the passenger tricycle. */
  seat(b, { rz, r }) {
    b.use('metal_paint', WHITE);
    b.box(-0.42, 0.46, 0.46, 0.42, 0.74, 0.49);
    for (const s of BOTH) {
      panel(b, s, [0.49, 0.6, 0.75, 0.9, 1.03], (z) => 0.52 + 0.1 * Math.max(0, z - 0.8), 0.97, 0.425, 0.022, 0.018);
      b.tube([[s * 0.44, 0.97, 0.5], [s * 0.45, 1.02, 0.62], [s * 0.45, 1.03, 0.85], [s * 0.44, 1.0, 1.02]], 0.015, 8); // arm rest
      guard(b, r, rz, r + 0.05, 0.05, 0.25, 2.95, { x: s * 0.48, n: 18 });
    }
  },
  /** Folding hood: cloth in pleats over five bows, hinged at the arm rests. */
  hood(b) {
    const hinge = [0.98, 0.98];
    const bows = 5;
    const p = (t, k = 1) => {
      const a = t * 1.8;
      const y = 1.02 + 0.92 * Math.sin(a) ** 0.8;
      const z = 1.16 - 0.86 * (1 - Math.cos(a)) * 0.72;
      return [hinge[0] + (y - hinge[0]) * k, hinge[1] + (z - hinge[1]) * k];
    };
    const n = bows * 6;
    const tuck = (t) => 1 - 0.05 * Math.sin(t * bows * Math.PI) ** 2;
    const xs = [-1, -0.97, -0.88, -0.6, -0.3, 0, 0.3, 0.6, 0.88, 0.97, 1];
    b.use('cloth', WHITE);
    skin(b, range(n).map((t) => xs.map((u) => {
      const [y, z] = p(t, tuck(t) * (1 - 0.05 * Math.abs(u) ** 8));
      return [u * 0.475, y, z];
    })).reverse(), { back: 0.008 });
    for (const s of BOTH) {
      const side = range(n).map((t) => [0.4, 0.62, 0.82, 0.945].map((k) => {
        const [y, z] = p(t, tuck(t) * k);
        return [s * (0.476 + 0.008 * Math.cos(t * bows * 2 * Math.PI)), y, z];
      })).reverse();
      skin(b, s > 0 ? side : side.map((r) => [...r].reverse()), { back: 0.006 });
    }
    b.use('metal_paint', DARK);
    for (let i = 0; i <= bows; i++) {
      const [y, z] = p(i / bows, 0.975);
      b.tube([[-0.462, hinge[0], hinge[1]], [-0.462, y, z], [0.462, y, z], [0.462, hinge[0], hinge[1]]], 0.008, 6);
    }
    // painted border of the front edge
    b.use('cloth', [230, 214, 160]).tube(xs.map((u) => {
      const [y, z] = p(1);
      return [u * 0.476, y, z];
    }), 0.014, 7);
  },
  trim(b) {
    b.use('wood_old', WHITE).box(-0.4, 0.4, 0.12, 0.4, 0.43, 0.5);
    cushion(b, -0.42, 0.73, 0.48, 0.42, 0.845, 0.95, [150, 44, 48]);
    cushion(b, -0.42, 0.84, 0.92, 0.42, 1.26, 1.03, [150, 44, 48]);
  },
  goods(b, { back }) {
    // sacks: tied mouths and slack cloth
    b.use('cloth', WHITE);
    for (const [x, z, k] of [[-0.24, 0.32, 1], [0.24, 0.36, 0.9], [-0.02, 0.86, 1.1]]) {
      const rows = [[-1, 0.3], [-0.95, 0.7], [-0.8, 0.94], [-0.5, 1.02], [-0.1, 1], [0.3, 0.98], [0.62, 0.86], [0.82, 0.62], [0.92, 0.3], [0.96, 0.16], [1.08, 0.2], [1.12, 0.05]];
      const n = 20;
      skin(b, rows.map(([v, w]) => Array.from({ length: n + 1 }, (_, j) => {
        const a = ((j % n) / n) * Math.PI * 2;
        const slack = 1 + 0.035 * Math.sin(a * 5 + v * 6) + 0.02 * Math.sin(a * 9 - v * 4);
        return [x + Math.cos(a) * 0.22 * w * slack, 0.75 + 0.16 * k + v * 0.16 * k - 0.012, z + Math.sin(a) * 0.25 * w * slack];
      })), { closed: true });
    }
    // rope over the load
    b.use('cloth', [150, 128, 92]).tube([[-0.5, 0.75, 0.4], [-0.36, 0.98, 0.38], [0, 1.03, 0.4], [0.36, 0.96, 0.4], [0.5, 0.75, 0.4]], 0.008, 6).tube([[-0.5, 0.75, back - 0.4], [-0.2, 1.06, 0.88], [0.18, 1.06, 0.88], [0.5, 0.75, back - 0.4]], 0.008, 6);
  },
  deck(b, { back }) {
    b.use('wood_old', WHITE);
    for (let i = 0; i < 7; i++) b.box(-0.51 + i * 0.1465, 0.7, 0.0, -0.375 + i * 0.1465, 0.738, back - 0.03);
    b.box(-0.51, 0.66, 0.08, 0.51, 0.7, 0.13).box(-0.51, 0.66, back - 0.2, 0.51, 0.7, back - 0.15);
  },
};

export function cycleGuard(b, r, cz, a0, a1) {
  guard(b, r, cz, r + 0.03, 0.03, a0, a1, { n: 16, drop: 0.012, thick: 0.003 });
}

/** Leather saddle with springs, centre at y, z. */
export function saddle(b, y, z) {
  b.use('cloth', [58, 44, 36]);
  pod(b, [[-0.15, 0.012, 0.012], [-0.14, 0.022, 0.02], [-0.08, 0.03, 0.026], [0, 0.05, 0.03], [0.06, 0.085, 0.034], [0.1, 0.1, 0.034], [0.135, 0.085, 0.028], [0.15, 0.03, 0.01]].map(([dz, hx, hy]) => ({ z: z + dz, y: y + 0.004 + 0.012 * Math.max(0, dz) * 8 * 0.5, hx, hy })), 16);
  b.use('metal_paint', CHROME);
  for (const s of BOTH) {
    b.tube(range(20).map((u) => [s * 0.055 + 0.014 * Math.cos(u * 8 * Math.PI), y - 0.075 + u * 0.05, z + 0.1 + 0.014 * Math.sin(u * 8 * Math.PI)]), 0.003, 4);
    b.tube([[s * 0.055, y - 0.075, z + 0.1], [s * 0.02, y - 0.07, z], [0, y - 0.03, z - 0.12]], 0.004, 5);
  }
}

/** Bell, brake levers and lamp bracket of a roadster handlebar; g = right grip. */
export function cycleBar(b, g, topZ) {
  b.use('metal_paint', CHROME).ellipsoid(0.09, g[1] + 0.012, g[2] - 0.1, 0.024, 0.018, 0.024, 12, 6);
  for (const s of BOTH) {
    b.tube([[s * (g[0] - 0.02), g[1] - 0.02, g[2] - 0.02], [s * 0.2, g[1] - 0.03, g[2] - 0.13], [0, g[1] - 0.06, topZ]], 0.004, 5);
    b.use('rubber', WHITE).tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.02), g[1], g[2] - 0.05], [s * (g[0] - 0.045), g[1], g[2] - 0.1]], 0.016, 9).use('metal_paint', CHROME);
  }
}

// ---- motor two-wheelers ----------------------------------------------------------------------------------------

const seatPad = (b, table, rgb) => {
  b.use('cloth', rgb);
  pod(b, table.map(([z, y, hx, hy]) => ({ z, y, hx, hy, e: 0.6 })), 18);
};

export const motorbike = {
  body(b) {
    b.use('metal_paint', WHITE);
    pod(b, [[-0.475, 0.83, 0.02, 0.02], [-0.465, 0.83, 0.06, 0.05], [-0.42, 0.825, 0.1, 0.085], [-0.34, 0.82, 0.13, 0.108], [-0.24, 0.81, 0.138, 0.112], [-0.14, 0.795, 0.122, 0.1], [-0.05, 0.775, 0.095, 0.078], [0.02, 0.76, 0.07, 0.05], [0.035, 0.757, 0.03, 0.02]].map(([z, y, hx, hy]) => ({ z, y, hx, hy, e: 0.82 })), 20);
    for (const s of BOTH) pod(b, [[0.03, 0.62, 0.01, 0.02], [0.05, 0.62, 0.02, 0.07], [0.15, 0.615, 0.03, 0.095], [0.28, 0.625, 0.028, 0.085], [0.4, 0.66, 0.018, 0.045], [0.44, 0.67, 0.006, 0.012]].map(([z, y, hx, hy]) => ({ x: s * 0.105, z, y, hx, hy })), 14);
    pod(b, [[0.4, 0.73, 0.08, 0.05], [0.5, 0.735, 0.1, 0.062], [0.65, 0.745, 0.098, 0.06], [0.78, 0.765, 0.078, 0.048], [0.87, 0.785, 0.05, 0.03], [0.89, 0.79, 0.02, 0.012]].map(([z, y, hx, hy]) => ({ z, y, hx, hy, e: 0.8 })), 16);
  },
  trim(b, { r, rz }) {
    seatPad(b, [[-0.06, 0.765, 0.03, 0.012], [-0.04, 0.768, 0.075, 0.028], [0.06, 0.755, 0.105, 0.036], [0.2, 0.75, 0.13, 0.04], [0.3, 0.765, 0.132, 0.042], [0.36, 0.785, 0.128, 0.042], [0.55, 0.795, 0.115, 0.04], [0.68, 0.8, 0.09, 0.034], [0.71, 0.8, 0.03, 0.014]], [34, 33, 36]);
    b.use('metal_paint', DARK).tube([[0, 0.76, -0.42], [0, 0.4, -0.26], [0, 0.27, -0.12], [0, 0.27, 0.12]], 0.02, 9);
    for (const s of BOTH) {
      b.tube([[s * 0.09, 0.36, 0.1], [s * 0.1, r, rz]], 0.019, 9);
      b.use('metal_paint', DARK).tube([[s * 0.11, 0.66, 0.46], [s * 0.11, r + 0.02, rz]], 0.012, 8);
      b.use('metal_paint', CHROME).tube(range(36).map((u) => [s * 0.11 + 0.025 * Math.cos(u * 14 * Math.PI), 0.65 - u * 0.2, 0.465 + u * 0.07 + 0.025 * Math.sin(u * 14 * Math.PI)]), 0.005, 4).use('metal_paint', DARK);
    }
    // engine: crankcase, inclined barrel with fins, head, carburettor
    b.use('metal_paint', [120, 121, 124]);
    b.at(SIDEWAYS, () => {
      for (const [y, z, rad] of [[0.36, -0.08, 0.095], [0.35, 0.05, 0.085]]) b.lathe(-y, z, [[0, -0.12], [rad * 0.8, -0.12], [rad, -0.1], [rad, 0.1], [rad * 0.8, 0.12], [0, 0.12]], 18, { smooth: false });
    });
    for (let i = 0; i < 7; i++) b.box(-0.085, 0.44 + i * 0.024, -0.2 - i * 0.004, 0.085, 0.45 + i * 0.024, -0.04 - i * 0.004);
    b.box(-0.06, 0.4, -0.18, 0.06, 0.6, -0.06).box(-0.05, 0.6, -0.19, 0.05, 0.64, -0.08);
    b.use('plastic', DARK).box(-0.05, 0.5, -0.04, 0.05, 0.58, 0.06);
    b.use('metal_paint', CHROME).tube([[0.05, 0.56, -0.2], [0.08, 0.5, -0.29], [0.12, 0.36, -0.29], [0.15, 0.25, -0.16], [0.16, 0.24, 0.1], [0.165, 0.27, 0.3], [0.17, 0.35, 0.82]], (u) => 0.018 + 0.024 * Math.min(1, Math.max(0, (u - 0.55) * 5)), 12);
    b.use('plastic', DARK).box(0.19, 0.27, 0.42, 0.205, 0.36, 0.72); // heat guard
    b.use('metal_paint', DARK);
    b.at(SIDEWAYS, () => b.prism([[-(r + 0.05), rz], [-(r + 0.03), rz + 0.06], [-(r - 0.03), rz + 0.06], [-(r - 0.05), rz], [-0.3, 0.06], [-0.41, 0.06]], -0.135, -0.115, { bottom: true })); // chain case
    guard(b, r, rz, r + 0.045, 0.06, 1.1, 2.9, { n: 14, drop: 0.018 });
    b.use('rubber', WHITE);
    for (const s of BOTH) b.tube([[s * 0.1, 0.3, 0], [s * 0.24, 0.3, 0]], 0.014, 8).tube([[s * 0.1, 0.36, 0.34], [s * 0.22, 0.38, 0.34]], 0.012, 8);
    b.use('metal_paint', CHROME).tube([[0.1, 0.3, -0.06], [0.15, 0.27, -0.13], [0.2, 0.28, -0.14]], 0.007, 6).tube([[-0.1, 0.3, -0.06], [-0.15, 0.27, -0.13], [-0.2, 0.28, -0.14]], 0.007, 6).tube([[-0.06, 0.24, 0.12], [-0.16, 0.12, 0.2]], 0.008, 6);
    b.tube([[-0.1, 0.79, 0.52], [-0.125, 0.87, 0.66], [-0.09, 0.89, 0.8], [0.09, 0.89, 0.8], [0.125, 0.87, 0.66], [0.1, 0.79, 0.52]], 0.009, 8);
    lamp(b, 0, 0.775, 0.9, 0.042, TAIL, { look: 1, bezel: DARK });
    for (const s of BOTH) {
      b.use('metal_paint', DARK).tube([[s * 0.05, 0.75, 0.86], [s * 0.14, 0.75, 0.87]], 0.007, 5);
      b.use('lamp', AMBER).ellipsoid(s * 0.155, 0.75, 0.875, 0.026, 0.022, 0.03, 10, 6);
    }
    plate(b, 0.56, 0.915, 1, false, 0.1, 0.075);
    b.use('plastic', DARK).box(-0.09, 0.44, 0.885, 0.09, 0.74, 0.905);
  },
  fork(b, { g, r, fz }) {
    b.use('metal_paint', CHROME);
    for (const s of BOTH) {
      b.tube([[s * 0.09, 0.9, -0.42], [s * 0.09, 0.56, (fz - 0.42) / 2 - 0.02]], 0.016, 9);
      b.use('metal_paint', DARK).tube([[s * 0.09, 0.62, (fz - 0.42) / 2 + 0.02], [s * 0.09, r, fz]], 0.022, 9).use('metal_paint', CHROME);
    }
    b.use('metal_paint', DARK).tube([[-0.11, 0.86, -0.43], [0.11, 0.86, -0.43]], 0.018, 8).tube([[-0.11, 0.7, -0.5], [0.11, 0.7, -0.5]], 0.018, 8);
    b.use('metal_paint', CHROME).tube([[-g[0], g[1], g[2]], [-0.14, g[1], g[2] - 0.07], [0, g[1] - 0.05, g[2] - 0.06], [0.14, g[1], g[2] - 0.07], [g[0], g[1], g[2]]], 0.012, 9);
    for (const s of BOTH) {
      b.use('rubber', WHITE).tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.1), g[1], g[2] - 0.047]], 0.018, 10);
      b.use('metal_paint', CHROME).tube([[s * (g[0] - 0.11), g[1] - 0.005, g[2] - 0.07], [s * (g[0] - 0.05), g[1] - 0.012, g[2] - 0.085], [s * (g[0] + 0.01), g[1] - 0.012, g[2] - 0.05]], 0.006, 6);
      mirror(b, [s * 0.17, g[1], g[2] - 0.055], [s * 0.265, 1.01, g[2] - 0.03], 0.052, 0.036);
      b.use('metal_paint', DARK).tube([[s * 0.08, 0.8, -0.5], [s * 0.16, 0.8, -0.51]], 0.007, 5);
      b.use('lamp', AMBER).ellipsoid(s * 0.175, 0.8, -0.512, 0.026, 0.022, 0.03, 10, 6);
      b.use('plastic', DARK).ellipsoid(s * 0.045, 0.955, -0.455, 0.042, 0.03, 0.042, 12, 6); // instruments
    }
    // headlamp in its shell
    b.use('plastic', DARK);
    pod(b, [[-0.45, 0.02], [-0.46, 0.055], [-0.5, 0.09], [-0.555, 0.1], [-0.57, 0.098]].reverse().map(([z, h]) => ({ z, y: 0.835, hx: h, hy: h })), 18);
    lamp(b, 0, 0.835, -0.568, 0.09, HEAD, { deep: 0.3 });
    b.use('metal_paint', DARK);
    guard(b, r, fz, r + 0.035, 0.055, 0.45, 2.55, { n: 16, drop: 0.016 });
    for (const s of BOTH) b.tube([[s * 0.055, r + 0.24, fz + 0.24], [s * 0.085, r + 0.02, fz + 0.01]], 0.005, 5);
  },
};

export const scooter = {
  body(b) {
    b.use('metal_paint', WHITE);
    // tail with bulging side covers
    pod(b, [[-0.03, 0.48, 0.05, 0.1], [0.0, 0.49, 0.11, 0.17], [0.12, 0.5, 0.15, 0.185], [0.32, 0.51, 0.185, 0.18], [0.52, 0.525, 0.19, 0.165], [0.7, 0.555, 0.16, 0.13], [0.82, 0.59, 0.105, 0.085], [0.865, 0.61, 0.05, 0.04]].map(([z, y, hx, hy]) => ({ z, y, hx, hy, e: 0.75 })), 22);
    // leg shield: a curved sheet that wraps round the knees
    const sheet = range(12).map((v) => [-1, -0.92, -0.75, -0.5, -0.2, 0.2, 0.5, 0.75, 0.92, 1].map((u) => {
      const y = 0.29 + 0.64 * v;
      const half = 0.2 - 0.05 * v ** 3 - 0.03 * (1 - v) ** 4;
      return [u * half, y, -0.545 + 0.085 * v + 0.075 * Math.abs(u) ** 2.4 + 0.05 * (1 - v) ** 3];
    }));
    skin(b, sheet, { back: 0.02 });
  },
  trim(b, { rz }) {
    seatPad(b, [[-0.04, 0.715, 0.03, 0.012], [-0.02, 0.715, 0.075, 0.03], [0.08, 0.71, 0.105, 0.045], [0.24, 0.71, 0.135, 0.05], [0.34, 0.725, 0.14, 0.05], [0.55, 0.74, 0.13, 0.045], [0.74, 0.745, 0.095, 0.035], [0.8, 0.745, 0.03, 0.012]], [36, 35, 38]);
    b.use('plastic', DARK);
    b.loft([[0.24, 0.15], [0.255, 0.17], [0.285, 0.17], [0.292, 0.16]].map(([y, half]) => ({ y, ring: [[-half, 0.08], [half, 0.08], [half, -0.4], [half * 0.8, -0.45], [-half * 0.8, -0.45], [-half, -0.4]] }))).cap([[-0.16, 0.08], [0.16, 0.08], [0.16, -0.4], [0.128, -0.45], [-0.128, -0.45], [-0.16, -0.4]], [], 0.292);
    b.use('rubber', WHITE);
    for (let i = 0; i < 5; i++) b.box(-0.12 + i * 0.055, 0.292, -0.36, -0.1 + i * 0.055, 0.298, 0.02);
    b.use('metal_paint', [120, 121, 124]);
    b.at(SIDEWAYS, () => b.lathe(-0.25, 0.22, [[0, -0.1], [0.07, -0.1], [0.085, -0.08], [0.085, 0.06], [0, 0.06]], 16, { smooth: false }));
    b.box(-0.12, 0.19, 0.2, -0.06, 0.28, rz + 0.04);
    b.use('metal_paint', DARK).tube([[-0.1, 0.24, rz], [-0.11, 0.52, rz - 0.06]], 0.018, 8);
    b.use('metal_paint', CHROME).tube([[0.1, 0.24, 0.22], [0.14, 0.2, 0.34], [0.155, 0.23, 0.52], [0.16, 0.27, 0.84]], (u) => 0.016 + 0.024 * Math.min(1, Math.max(0, (u - 0.3) * 4)), 12);
    b.tube([[-0.09, 0.73, 0.62], [-0.115, 0.79, 0.76], [-0.08, 0.8, 0.88], [0.08, 0.8, 0.88], [0.115, 0.79, 0.76], [0.09, 0.73, 0.62]], 0.01, 8);
    lamp(b, 0, 0.62, 0.865, 0.05, TAIL, { look: 1, bezel: DARK });
    for (const s of BOTH) b.use('lamp', AMBER).ellipsoid(s * 0.09, 0.61, 0.83, 0.026, 0.022, 0.026, 10, 6);
    b.use('plastic', DARK);
    guard(b, 0.22, rz, 0.27, 0.065, 1.3, 2.95, { n: 10 });
    b.box(-0.09, 0.34, 0.868, 0.09, 0.54, 0.88);
    plate(b, 0.42, 0.888, 1, false, 0.1, 0.075);
  },
  front(b, { g, r, fz }) {
    b.use('metal_paint', WHITE);
    pod(b, [[g[2] - 0.155, 0.03, 0.02], [g[2] - 0.145, 0.09, 0.05], [g[2] - 0.1, 0.16, 0.078], [g[2] - 0.04, 0.17, 0.07], [g[2] + 0.0, 0.12, 0.045], [g[2] + 0.015, 0.04, 0.015]].map(([z, hx, hy]) => ({ z, y: g[1] + 0.03, hx, hy, e: 0.8 })), 20);
    b.tube([[-g[0], g[1], g[2]], [0, g[1], g[2] - 0.06], [g[0], g[1], g[2]]], 0.014, 8);
    b.tube([[0, 0.9, -0.42], [0, 0.44, -0.6], [0.075, 0.4, fz], [0.075, r, fz]], 0.02, 9);
    guard(b, r, fz, r + 0.05, 0.075, 0.1, 2.5, { n: 16, drop: 0.045 });
  },
  grips(b, { g }) {
    for (const s of BOTH) {
      b.use('rubber', WHITE).tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.09), g[1], g[2] - 0.02]], 0.019, 10);
      b.use('metal_paint', CHROME).tube([[s * (g[0] - 0.1), g[1], g[2] - 0.05], [s * (g[0] - 0.04), g[1] - 0.005, g[2] - 0.055], [s * (g[0] + 0.01), g[1] - 0.005, g[2] - 0.035]], 0.006, 6);
      mirror(b, [s * 0.13, g[1] + 0.06, g[2] - 0.05], [s * 0.215, 1.095, g[2] - 0.04], 0.048, 0.042);
      b.use('lamp', AMBER).ellipsoid(s * 0.125, g[1] + 0.035, g[2] - 0.12, 0.03, 0.018, 0.02, 10, 6);
    }
    lamp(b, 0, g[1] + 0.035, g[2] - 0.148, 0.055, HEAD, { deep: 0.35 });
  },
};

// ---- four wheels -----------------------------------------------------------------------------------------------

const rounded = (x, z0, z1, c) => {
  const corner = (cx, cz, a0) => [0, 0.5, 1].map((u) => [cx + c * Math.cos(a0 + (u * Math.PI) / 2), cz - c * Math.sin(a0 + (u * Math.PI) / 2)]);
  return [...corner(-x + c, z1 - c, Math.PI), ...corner(x - c, z1 - c, -Math.PI / 2), ...corner(x - c, z0 + c, 0), ...corner(-x + c, z0 + c, Math.PI / 2)];
};

/** The flanks draw in towards the sill, but not over the wheels, where they end at the lip of the arch. */
function stationsOf(zs, tables, low) {
  const sill = Math.min(...zs.map(low));
  const tuck = (z) => 0.035 * Math.max(0, 1 - (low(z) - sill) / 0.12);
  return [...new Set(zs)].sort((p, q) => p - q).map((z) => ({ z, low: low(z), top: tables.top(z), half: tables.half(z), round: tables.round(z), crown: 0.012, tuck: tuck(z) }));
}
/** Door gap: a dark line on the flank of a shell. */
function seam(b, s, half, z, y0, y1, z1 = z) {
  b.use('plastic', DARK).tube(range(4).map((u) => [s * (half + 0.0005), y0 + (y1 - y0) * u, z + (z1 - z) * u]), 0.0035, 4);
}

export const car = {
  body(b, { half: h, w, fz, rz, r }) {
    b.use('metal_paint', WHITE);
    const R = r + 0.045;
    const tables = {
      top: curve([[-h + 0.01, 0.5], [-h + 0.02, 0.58], [-h + 0.05, 0.65], [-h + 0.12, 0.72], [-1.35, 0.81], [-0.95, 0.88], [-0.66, 0.925], [0.6, 0.95], [1.45, 0.95], [h - 0.1, 0.92], [h - 0.035, 0.85], [h - 0.02, 0.76]]),
      half: curve([[-h + 0.01, 0.5], [-h + 0.02, 0.56], [-h + 0.05, 0.62], [-h + 0.12, 0.67], [-1.35, 0.715], [-0.8, w - 0.012], [1.1, w - 0.012], [h - 0.25, 0.7], [h - 0.1, 0.66], [h - 0.035, 0.61], [h - 0.02, 0.55]]),
      round: curve([[-h + 0.02, 0.04], [-h + 0.12, 0.08], [-0.7, 0.07], [1.4, 0.06], [h - 0.02, 0.05]]),
    };
    shell(b, stationsOf([-h + 0.01, -h + 0.02, -h + 0.05, -h + 0.12, -h + 0.2, -h + 0.26, h - 0.28, h - 0.2, -0.66, -0.4, 0, 0.4, h - 0.1, h - 0.035, h - 0.02, ...around(fz, R - 0.001), ...around(rz, R - 0.001)], tables, (z) => Math.max(archLow(0.25, [fz, rz], R, r + 0.01)(z), Math.abs(z) > h - 0.21 ? 0.43 : 0)));
    // roof
    const roof = [[1.41, 0.61, -0.19, h - 0.39, 0.12], [1.435, 0.615, -0.2, h - 0.37, 0.12], [1.46, 0.6, -0.17, h - 0.4, 0.12], [1.478, 0.54, -0.08, h - 0.5, 0.12]].map(([y, x, z0, z1, c]) => ({ y, ring: rounded(x, z0, z1, c) }));
    b.loft(roof, { crease: 1.0 }).cap(roof.at(-1).ring, [], 1.478);
    for (const s of BOTH) {
      b.tube([[s * 0.655, 0.92, -0.72], [s * 0.585, 1.42, -0.16]], 0.027, 9).tube([[s * 0.65, 0.92, h - 0.14], [s * 0.58, 1.42, h - 0.46]], 0.042, 9);
      b.tube([[s * 0.668, 0.92, 0.42], [s * 0.602, 1.42, 0.4]], 0.026, 8);
      pod(b, [[-0.59, 0.01, 0.01], [-0.58, 0.05, 0.04], [-0.53, 0.066, 0.056], [-0.5, 0.06, 0.052], [-0.495, 0.02, 0.02]].map(([z, hx, hy]) => ({ x: s * 0.745, z, y: 0.99, hx, hy })), 14); // mirror housing
    }
  },
  trim(b, { half: h, w, fz, rz, r }) {
    b.use('glass_dark', WHITE).loft([[0.9, 0.665, -0.76, h - 0.1, 0.09], [1.18, 0.632, -0.445, h - 0.25, 0.09], [1.425, 0.6, -0.17, h - 0.41, 0.1]].map(([y, x, z0, z1, c]) => ({ y, ring: rounded(x, z0, z1, c) })), { crease: 1.0 });
    b.use('plastic', DARK).box(-0.4, 0.24, -h + 0.2, 0.4, 0.27, h - 0.2);
    const bump = (rings, plan) => b.loft(rings.map(([y, half, z]) => ({ y, ring: plan(half, z) })), { crease: 1.0 }).cap(plan(rings.at(-1)[1], rings.at(-1)[2]), [], rings.at(-1)[0]);
    bump([[0.22, 0.64, -h + 0.05], [0.26, 0.68, -h + 0.01], [0.42, 0.7, -h - 0.004], [0.48, 0.69, -h + 0.008], [0.5, 0.65, -h + 0.05]], (half, z) => nose(half, -h + 0.3, z, 14, 0.5));
    bump([[0.25, 0.65, h - 0.05], [0.29, 0.68, h - 0.01], [0.44, 0.69, h + 0.004], [0.49, 0.68, h - 0.008], [0.51, 0.64, h - 0.05]], (half, z) => tail(half, h - 0.26, z, 14, 0.4));
    b.box(-0.3, 0.53, -h - 0.002, 0.3, 0.63, -h + 0.04);
    b.use('metal_paint', CHROME);
    for (let i = 0; i < 3; i++) b.box(-0.29, 0.545 + i * 0.03, -h - 0.008, 0.29, 0.553 + i * 0.03, -h);
    for (const s of BOTH) {
      arch(b, s, w - 0.014, r + 0.01, fz, r + 0.045, 0.2);
      arch(b, s, w - 0.014, r + 0.01, rz, r + 0.045, 0.2);
      b.use('metal_paint', CHROME).ellipsoid(s * 0.455, 0.6, -h + 0.1, 0.135, 0.075, 0.09, 16, 8);
      b.use('lamp', HEAD).ellipsoid(s * 0.455, 0.6, -h + 0.092, 0.12, 0.062, 0.09, 16, 8);
      b.use('lamp', AMBER).ellipsoid(s * 0.6, 0.6, -h + 0.165, 0.04, 0.05, 0.06, 10, 6);
      b.use('lamp', TAIL).ellipsoid(s * 0.6, 0.74, h - 0.08, 0.06, 0.11, 0.06, 12, 8);
      b.use('lamp', AMBER).ellipsoid(s * 0.6, 0.6, h - 0.075, 0.05, 0.04, 0.05, 10, 6);
      for (const [z, z1] of [[-0.6, -0.66], [0.42, 0.42], [0.95, 0.95]]) seam(b, s, w - 0.012, z, z > 0.9 ? 0.69 : 0.33, 0.87, z1);
      b.use('plastic', DARK).tube([[s * (w - 0.03), 0.3, -0.62], [s * (w - 0.03), 0.3, 1.0 - 0.28]], 0.012, 6);
      b.use('plastic', DARK).tube([[s * (w - 0.004), 0.56, -0.56], [s * (w - 0.004), 0.57, 0.8]], 0.01, 6); // rub strip
      for (const z of [0.26, 0.88]) b.use('metal_paint', DARK).tube([[s * (w - 0.012), 0.8, z], [s * (w + 0.008), 0.803, z + 0.03], [s * (w + 0.008), 0.803, z + 0.09], [s * (w - 0.012), 0.8, z + 0.12]], 0.007, 6);
      b.use('metal_paint', [172, 184, 192]).ellipsoid(s * 0.745, 0.99, -0.494, 0.052, 0.044, 0.006, 14, 5);
      b.use('plastic', DARK).tube([[s * 0.66, 0.945, -0.53], [s * 0.71, 0.97, -0.535]], 0.014, 7);
      wiper(b, [s * 0.18 - 0.1, 0.935, -0.755], [s * 0.18 + 0.2, 1.14, -0.505]);
    }
    // rubber frames of windscreen and rear window
    b.use('rubber', WHITE);
    b.tube([[-0.63, 0.94, -0.725], [0.63, 0.94, -0.725], [0.555, 1.4, -0.2], [-0.555, 1.4, -0.2], [-0.63, 0.94, -0.725]], 0.012, 6);
    b.tube([[-0.58, 0.97, h - 0.125], [0.58, 0.97, h - 0.125], [0.52, 1.38, h - 0.375], [-0.52, 1.38, h - 0.375], [-0.58, 0.97, h - 0.125]], 0.011, 6);
    b.use('plastic', DARK).tube([[-0.5, 0.62, h - 0.012], [0.5, 0.62, h - 0.012]], 0.004, 4);
    plate(b, 0.68, h - 0.008, 1, false, 0.2, 0.09);
    plate(b, 0.31, -h - 0.014, -1, false, 0.2, 0.09);
    b.use('plastic', DARK).tube([[0.3, 1.47, h - 0.55], [0.3, 1.5, h - 0.42]], 0.004, 5);
  },
};

export const miniTruck = {
  body(b, { half: h, w, fz, r }) {
    b.use('metal_paint', WHITE);
    const R = r + 0.045;
    const tables = {
      top: curve([[-h + 0.015, 0.8], [-h + 0.03, 0.88], [-h + 0.08, 0.95], [-h + 0.16, 0.985], [-0.42, 0.985]]),
      half: curve([[-h + 0.015, 0.6], [-h + 0.03, 0.66], [-h + 0.08, 0.705], [-h + 0.2, w - 0.02], [-0.42, w - 0.02]]),
      round: curve([[-h + 0.015, 0.05], [-h + 0.16, 0.05], [-0.42, 0.04]]),
    };
    shell(b, stationsOf([-h + 0.015, -h + 0.03, -h + 0.08, -h + 0.16, -h + 0.2, -0.6, -0.42, ...around(fz, R - 0.001, 12)], tables, (z) => Math.max(archLow(0.28, [fz], R, r + 0.01)(z), z < -h + 0.17 ? 0.44 : 0)));
    const roof = [[1.61, 0.605, -h + 0.38, -0.44, 0.1], [1.64, 0.615, -h + 0.36, -0.42, 0.1], [1.67, 0.6, -h + 0.4, -0.44, 0.1], [1.69, 0.53, -h + 0.48, -0.5, 0.1]].map(([y, x, z0, z1, c]) => ({ y, ring: rounded(x, z0, z1, c) }));
    b.loft(roof, { crease: 1.0 }).cap(roof.at(-1).ring, [], 1.69);
    for (const s of BOTH) {
      b.tube([[s * 0.66, 0.96, -h + 0.16], [s * 0.585, 1.62, -h + 0.43]], 0.028, 9).tube([[s * 0.68, 0.96, -0.47], [s * 0.6, 1.62, -0.47]], 0.035, 9);
    }
    b.box(-0.6, 0.96, -0.455, 0.6, 1.18, -0.43);
  },
  trim(b, { half: h, w, fz, rz, r }) {
    b.use('glass_dark', WHITE).loft([[0.95, 0.685, -h + 0.12, -0.45, 0.07], [1.3, 0.648, -h + 0.27, -0.455, 0.08], [1.62, 0.605, -h + 0.41, -0.46, 0.08]].map(([y, x, z0, z1, c]) => ({ y, ring: rounded(x, z0, z1, c) })), { crease: 1.0 });
    b.use('metal_paint', DARK).box(-0.36, 0.36, -0.42, 0.36, 0.5, h - 0.02).box(-0.5, 0.28, -h + 0.2, 0.5, 0.34, -0.45);
    b.tube([[-0.66, r, rz], [0.66, r, rz]], 0.035, 8);
    for (const s of BOTH) for (let i = 0; i < 4; i++) b.box(s * 0.48 - 0.03, r + 0.05 + i * 0.01, rz - 0.42 + i * 0.05, s * 0.48 + 0.03, r + 0.06 + i * 0.01, rz + 0.42 - i * 0.05);
    // load bed: ribbed drop sides with stakes and hinges
    b.use('metal_paint', [206, 206, 200]);
    b.box(-w, 0.66, -0.36, w, 0.72, h).box(-w, 0.72, -0.36, -w + 0.022, 1.06, h).box(w - 0.022, 0.72, -0.36, w, 1.06, h).box(-w, 0.72, h - 0.022, w, 1.06, h).box(-w + 0.02, 0.72, -0.36, w - 0.02, 1.3, -0.335);
    for (const s of BOTH) {
      b.tube([[s * (w - 0.011), 1.065, -0.35], [s * (w - 0.011), 1.065, h - 0.011]], 0.017, 8);
      for (const y of [0.79, 0.88, 0.97]) b.tube([[s * (w + 0.0), y, -0.33], [s * (w + 0.0), y, h - 0.03]], 0.01, 6);
      for (const z of [-0.33, 0.4, 1.1, h - 0.03]) b.box(s * w - 0.014, 0.62, z - 0.02, s * w + 0.014, 1.07, z + 0.02);
      b.tube([[s * 0.6, 1.3, -0.35], [s * 0.6, 1.5, -0.35]], 0.016, 8);
    }
    b.tube([[-w + 0.01, 1.065, h - 0.011], [w - 0.01, 1.065, h - 0.011]], 0.017, 8).tube([[-0.6, 1.5, -0.35], [0.6, 1.5, -0.35]], 0.016, 8);
    for (const x of [-0.4, 0, 0.4]) b.box(x - 0.02, 0.62, h - 0.012, x + 0.02, 1.07, h + 0.012);
    b.use('plastic', DARK);
    const ring = (half, z) => nose(half, -h + 0.2, z, 14, 0.45);
    b.loft([[0.27, 0.66, -h + 0.04], [0.31, 0.7, -h + 0.005], [0.44, 0.705, -h], [0.48, 0.69, -h + 0.03]].map(([y, half, z]) => ({ y, ring: ring(half, z) })), { crease: 1.0 }).cap(ring(0.69, -h + 0.03), [], 0.48);
    b.box(-0.34, 0.58, -h + 0.004, 0.34, 0.74, -h + 0.03);
    b.use('metal_paint', CHROME);
    for (let i = 0; i < 4; i++) b.box(-0.33, 0.6 + i * 0.036, -h - 0.002, 0.33, 0.607 + i * 0.036, -h + 0.01);
    for (const s of BOTH) {
      arch(b, s, w - 0.022, r + 0.01, fz, r + 0.045, 0.2);
      lamp(b, s * 0.5, 0.66, -h + 0.03, 0.085, HEAD, { bezel: CHROME });
      b.use('lamp', AMBER).ellipsoid(s * 0.62, 0.66, -h + 0.06, 0.03, 0.05, 0.045, 10, 6);
      lamp(b, s * 0.6, 0.57, h - 0.005, 0.05, TAIL, { look: 1, bezel: DARK });
      lamp(b, s * 0.48, 0.57, h - 0.005, 0.042, AMBER, { look: 1, bezel: DARK });
      seam(b, s, w - 0.02, -h + 0.24, 0.72, 0.93);
      seam(b, s, w - 0.02, -0.5, 0.32, 0.93);
      b.use('metal_paint', DARK).tube([[s * (w - 0.02), 0.86, -0.68], [s * w, 0.862, -0.66], [s * w, 0.862, -0.59], [s * (w - 0.02), 0.86, -0.57]], 0.007, 6);
      mirror(b, [s * 0.69, 1.02, -h + 0.2], [s * 0.75, 1.2, -h + 0.17], 0.055, 0.085);
      wiper(b, [s * 0.2 - 0.1, 0.99, -h + 0.125], [s * 0.2 + 0.2, 1.22, -h + 0.215]);
      b.use('rubber', WHITE).box(s * 0.62 - 0.1, 0.16, rz + r + 0.08, s * 0.62 + 0.1, 0.62, rz + r + 0.09);
    }
    b.use('rubber', WHITE).tube([[-0.655, 0.99, -h + 0.128], [0.655, 0.99, -h + 0.128], [0.58, 1.59, -h + 0.385], [-0.58, 1.59, -h + 0.385], [-0.655, 0.99, -h + 0.128]], 0.014, 6);
    b.use('metal_paint', DARK).box(-0.66, 0.4, h - 0.05, 0.66, 0.48, h - 0.01);
    plate(b, 0.5, h + 0.004, 1, true, 0.18, 0.1);
    plate(b, 0.32, -h - 0.008, -1, true, 0.18, 0.1);
  },
};
