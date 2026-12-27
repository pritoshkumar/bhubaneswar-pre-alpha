// The near-level head: one generic face, shaped by a few smooth bumps on an egg. Proportions follow the usual drawing canon (eyes
// at half height, nose and mouth at thirds below), nobody is portrayed, and every body of the crowd shares the same recipe.
//
// Head space: unit = f.headR, x right, y up, -z forward. A point is addressed by the turn from the front `a` (radians, positive
// to the right) and the height `v` (-1 chin .. 1 crown).
const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
const step = (lo, hi, v) => {
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Surface of the head. soft: 0 = grown man, 1 = child; women in between. */
export function facePoint(a, v, soft = 0, form = {}) {
  const c = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.5)); // fuller than an egg
  let x = Math.sin(a) * c * 0.77 * (form.width ?? 1);
  let y = v * 1.17;
  let z = -Math.cos(a) * c * 0.96;
  // jaw: narrower than the skull, and the skull ends above the neck at the back
  const low = step(0.05, -0.95, v);
  x *= 1 - (0.145 + 0.045 * soft + (form.jaw ?? 0)) * low;
  if (z > 0) z *= 1 - 0.32 * low;
  else {
    // fuller lower face: the chin stands under the lips instead of curving back like an egg
    z -= 0.13 * step(-0.45, -0.88, v) * (1 - step(-0.9, -1, v)) * Math.exp(-((x / 0.34) ** 2));
    const s = Math.abs(x);
    const strength = 1 - 0.35 * soft;
    const nose = Math.exp(-((x / (0.085 + 0.045 * step(0.05, -0.3, y))) ** 2)) * step(0.2, -0.3, y) * (1 - step(-0.36, -0.47, y));
    z -= 0.235 * strength * (form.nose ?? 1) * nose;
    z -= 0.069 * bump(s, y, 0.125, -0.35, 0.06, 0.06); // nostril wings
    z += 0.078 * bump(s, y, 0.3, 0.02, 0.17, 0.1); // eye sockets
    z -= 0.035 * strength * bump(s, y, 0.27, 0.2, 0.2, 0.07); // brow
    z -= (0.055 + (form.cheek ?? 0)) * bump(s, y, 0.42, -0.22, 0.17, 0.13); // cheek bones
    z -= 0.047 * bump(x, y, 0, -0.565, 0.19, 0.035) + 0.058 * bump(x, y, 0, -0.66, 0.16, 0.045); // lips
    z += 0.03 * bump(x, y, 0, -0.76, 0.2, 0.04); // hollow above the chin
  }
  return [x, y - (0.105 + (form.chin ?? 0)) * low * low * (1 - 0.2 * soft), z];
}

/** Height of the hair line for a turn from the front, by style. */
const LINES = {
  short: [[0, 0.62], [0.45, 0.6], [0.8, 0.4], [1.05, 0.22], [1.2, -0.12], [1.36, -0.1], [1.45, 0.2], [1.85, 0.2], [2.1, -0.35], [3.15, -0.5]],
  long: [[0, 0.66], [0.4, 0.56], [0.8, 0.34], [1.1, 0.12], [1.3, 0.06], [1.45, 0.2], [1.85, 0.18], [2.1, -0.4], [3.15, -0.62]],
  helmet: [[0, 0.4], [0.7, 0.36], [1.0, 0.1], [1.15, -0.4], [1.6, -0.58], [3.15, -0.62]],
};

function lineAt(style, a) {
  const t = Math.abs(a);
  const l = LINES[style];
  for (let i = 1; i < l.length; i++) if (t <= l[i][0]) return l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * (t - l[i - 1][0])) / (l[i][0] - l[i - 1][0]);
  return l.at(-1)[1];
}

const ROWS = [-1, -0.965, -0.89, -0.8, -0.71, -0.64, -0.6, -0.565, -0.53, -0.485, -0.43, -0.38, -0.33, -0.28, -0.2, -0.11, -0.03, 0.04, 0.11, 0.18, 0.26, 0.36, 0.48, 0.6, 0.73, 0.86, 0.96, 1];
/** Hair rows between the hair line (0) and the crown (1). */
const HAIR_ROWS = [0, 0.03, 0.09, 0.2, 0.36, 0.54, 0.72, 0.87, 0.96, 1];
/** Columns stand closer together in front, where the features are. */
const turns = (n) => Array.from({ length: n + 1 }, (_, k) => {
  const u = -Math.PI + (k / n) * 2 * Math.PI;
  return u - 0.62 * Math.sin(u);
});

/** Closed-ring surface from rows of points, normals averaged from the grid. */
function surface(b, grid, paint) {
  const keep = [b.rgb, b.ao];
  const n = grid[0].length - 1;
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const ids = new Map();
  const id = (i, k) => {
    const key = i * (n + 1) + k;
    if (ids.has(key)) return ids.get(key);
    const p = grid[i][k];
    const along = sub(grid[i][k === n ? 1 : k + 1], grid[i][k === 0 ? n - 1 : k - 1]);
    const up = sub(grid[Math.min(grid.length - 1, i + 1)][k], grid[Math.max(0, i - 1)][k]);
    let m = [up[1] * along[2] - up[2] * along[1], up[2] * along[0] - up[0] * along[2], up[0] * along[1] - up[1] * along[0]];
    const l = Math.hypot(...m);
    if (l < 1e-9) m = [0, Math.sign(p[1]), 0];
    else m = m.map((q) => q / l);
    if (paint) [b.rgb, b.ao] = paint(i, k % n);
    ids.set(key, b.vertex(...p, ...m, k / n, p[1]));
    return ids.get(key);
  };
  for (let i = 0; i + 1 < grid.length; i++) {
    for (let k = 0; k < n; k++) {
      // columns run from the back over the left to the front: outwards is up x along. Where a row is a single point (chin, crown)
      // the triangle that has two corners in it is left out.
      const wide = (row) => Math.hypot(...sub(grid[row][k], grid[row][k + 1])) > 1e-6;
      if (i > 0 || wide(0)) b.tri(id(i, k), id(i + 1, k + 1), id(i, k + 1));
      if (i + 1 < grid.length - 1 || wide(i + 1)) b.tri(id(i, k), id(i + 1, k), id(i + 1, k + 1));
    }
  }
  [b.rgb, b.ao] = keep;
}

/** Complexion as a multiplier of the skin tint: warm cheeks, shaded sockets, shaved jaw of grown men, shade under the chin. */
function complexion(a, v, soft, old) {
  const s = Math.abs(a);
  const cheek = bump(s, v, 0.66, -0.22, 0.28, 0.17);
  const socket = bump(s, v, 0.42, 0.04, 0.2, 0.12);
  const shaved = soft === 0 ? step(-0.4, -0.56, v) * Math.exp(-((a / 1.05) ** 2)) : 0;
  const mottle = (old ? 7 : 3) * Math.sin(a * 17 + v * 29) * Math.sin(a * 7 - v * 13);
  const dark = (old ? 24 : 15) * socket + mottle;
  const rgb = [255 - dark - 16 * shaved, 251 - dark - 12 * cheek - 16 * shaved, 249 - dark - 14 * cheek - 11 * shaved].map((q) => Math.round(Math.min(255, q)));
  return [rgb, Math.round(255 * (1 - 0.16 * step(-0.8, -0.98, v)))];
}

/** Small patch lying on the face: rows of [a, v] addresses, lifted off the skin by `lift`. */
function patch(b, r, soft, lift, rows, form = {}) {
  const at = ([x, y, extra = 0]) => {
    // from face coordinates to an address on the surface
    const v = y / 1.17;
    const c = Math.sqrt(1 - Math.abs(v) ** 2.5) * 0.77 * (form.width ?? 1) * (1 - (0.145 + 0.045 * soft + (form.jaw ?? 0)) * step(0.05, -0.95, v));
    const p = facePoint(Math.asin(Math.max(-1, Math.min(1, x / c))), v, soft, form);
    return [p[0] * r, p[1] * r, (p[2] - lift - extra) * r];
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let k = 0; k + 1 < rows[i].length; k++) b.quad(at(rows[i][k + 1]), at(rows[i][k]), at(rows[i + 1][k]), at(rows[i + 1][k + 1]));
  }
}

/**
 * Draws the head around the origin of the builder. use(slot, material, rgb) picks tint slot and material.
 * hair: 'short' | 'bun' | 'plait' | 'helmet'.
 */
export function drawHead(b, use, { r, soft = 0, hair, moustache = false, grey = false, form = {} }) {
  const cols = turns(26);
  const facePatch = (lift, rows) => patch(b, r, soft, lift, rows, form);
  use('skin', 'skin');
  surface(b, ROWS.map((v) => cols.map((a) => facePoint(a, v, soft, form).map((q) => q * r))), (i, k) => complexion(cols[k], ROWS[i], soft, grey));

  for (const s of [-1, 1]) {
    // ears: a flat shell with a darker hollow
    use('skin', 'skin', [246, 236, 232]);
    b.ellipsoid(s * 0.77 * (form.width ?? 1) * r, -0.08 * r, 0.1 * r, 0.072 * r, 0.216 * r, 0.135 * r, 9, 6);
    use('skin', 'skin', [176, 150, 142]);
    b.ellipsoid(s * 0.805 * (form.width ?? 1) * r, -0.06 * r, 0.085 * r, 0.037 * r, 0.132 * r, 0.074 * r, 6, 4);

    const socket = facePoint(s * (form.eye ?? 0.4), 0.01, soft, form);
    const [ex, ey, ez] = [socket[0] * r, 0.012 * r, socket[2] * r];
    use(null, 'flat', [176, 170, 160]);
    b.ellipsoid(ex, ey, ez + 0.031 * r, 0.119 * r, 0.050 * r, 0.053 * r, 10, 5);
    use(null, 'flat', [62, 37, 22]);
    b.ellipsoid(ex - s * 0.006 * r, ey, ez - 0.015 * r, 0.051 * r, 0.050 * r, 0.019 * r, 10, 4);
    use(null, 'flat', [10, 7, 6]);
    b.ellipsoid(ex - s * 0.006 * r, ey, ez - 0.030 * r, 0.023 * r, 0.026 * r, 0.008 * r, 6, 3);
    use(null, 'flat', [232, 232, 228]);
    const [gx, gy, gz, gd] = [ex - s * 0.006 * r - 0.015 * r, ey + 0.013 * r, ez - 0.040 * r, 0.008 * r];
    b.quad([gx + gd, gy - gd, gz], [gx - gd, gy - gd, gz], [gx - gd, gy + gd, gz], [gx + gd, gy + gd, gz]);
    // lids: skin above and below the opening, a dark lash line between lid and eye
    const lid = (dy, h, out) => [-0.155, -0.08, 0, 0.08, 0.155].map((d) => [ex + s * d * r, ey + (dy + h * (1 - (d / 0.165) ** 2)) * r, ez + (out + 0.035 * (d / 0.155) ** 2) * r]);
    const band = (lo, hi) => {
      for (let k = 0; k < 4; k++) {
        const q = [lo[k], lo[k + 1], hi[k + 1], hi[k]];
        b.quad(...(s > 0 ? [q[1], q[0], q[3], q[2]] : q));
      }
    };
    use('skin', 'skin', [226, 208, 200]);
    band(lid(0.008, 0.035, -0.036), lid(0.052, 0.060, -0.015));
    band(lid(-0.05, -0.044, -0.010), lid(-0.004, -0.035, -0.031));
    use(null, 'flat', [30, 22, 20]);
    band(lid(0.003, 0.034, -0.038), lid(0.009, 0.042, -0.038));
    use('hair', grey ? 'cloth' : 'hair');
    const brow = [0.12, 0.21, 0.31, 0.41, 0.49];
    const rise = [0.165, 0.2, 0.222, 0.21, 0.16];
    const thick = [0.039, 0.043, 0.041, 0.03, 0.012].map((t) => t * (1 - 0.35 * soft));
    const row = (top) => brow.map((x, k) => [s * x, rise[k] + (top ? thick[k] : 0)]);
    facePatch(0.014, s > 0 ? [row(false), row(true)] : [row(false).reverse(), row(true).reverse()]);
  }

  // lips: the skin colour made redder, so they follow every complexion
  const mouth = [-0.18, -0.13, -0.06, 0, 0.06, 0.13, 0.18];
  const line = [-0.6, -0.606, -0.612, -0.61, -0.612, -0.606, -0.6];
  use('skin', 'skin', [232, 208, 194]);
  facePatch(0.008, [mouth.map((x, k) => [x, line[k]]), mouth.map((x, k) => [x, [-0.598, -0.56, -0.525, -0.535, -0.525, -0.56, -0.598][k]])]);
  facePatch(0.008, [mouth.map((x, k) => [x, [-0.602, -0.665, -0.705, -0.715, -0.705, -0.665, -0.602][k]]), mouth.map((x, k) => [x, line[k]])]);
  use('skin', 'flat', [151, 135, 129]); // relative to the tint of the skin, like every colour in this slot
  facePatch(0.013, [mouth.map((x, k) => [x, line[k] - 0.007]), mouth.map((x, k) => [x, line[k] + 0.006])]);
  for (const s of [-1, 1]) facePatch(0.006, [[[s * 0.075 - 0.028, -0.435], [s * 0.075 + 0.028, -0.435]], [[s * 0.075 - 0.024, -0.405], [s * 0.075 + 0.024, -0.405]]]);
  if (moustache) {
    use('hair', grey ? 'cloth' : 'hair');
    const x = [-0.27, -0.18, -0.08, 0, 0.08, 0.18, 0.27];
    facePatch(0.03, [x.map((q, k) => [q, [-0.6, -0.575, -0.545, -0.535, -0.545, -0.575, -0.6][k]]), x.map((q, k) => [q, [-0.585, -0.5, -0.468, -0.475, -0.468, -0.5, -0.585][k]])]);
  }

  if (grey) {
    // age: folds from nose to mouth, two forehead lines, lines at the outer corners of the eyes
    use('skin', 'skin', [222, 202, 192]);
    for (const s of [-1, 1]) {
      facePatch(0.011, [[0.265, -0.68], [0.225, -0.56], [0.155, -0.43]].map(([x, y]) => [[s * x - 0.011, y], [s * x + 0.011, y]]));
      for (const y of [0.035, -0.055]) {
        const q = [[s * 0.44, y * 0.5], [s * 0.55, y]].sort((p, w) => p[0] - w[0]);
        facePatch(0.012, [q, q.map(([x, h]) => [x, h + 0.014])]);
      }
    }
    for (const y of [0.37, 0.47]) {
      const x = [-0.27, -0.14, 0, 0.14, 0.27];
      facePatch(0.016, [x.map((q) => [q, y - 0.3 * q * q]), x.map((q) => [q, y + 0.014 - 0.3 * q * q])]);
    }
  }

  // Hair (or helmet) is a second skin from the hair line to the crown; its first row lies just under the head.
  const style = hair === 'helmet' ? 'helmet' : hair === 'short' ? 'short' : 'long';
  const helmet = style === 'helmet';
  const thick = { short: 0.085, long: 0.07, helmet: 0.24 }[style] * (helmet ? 1 : form.volume ?? 1);
  const hairCols = turns(helmet ? 20 : 28);
  // Locks run from the crown to the hair line and are combed to the side of the parting.
  const lock = (a, w) => Math.cos(a * (style === 'short' ? 9 : 7) + w * ((form.part ?? 0) < 0 ? -3.4 : 3.4));
  const strand = (i, k) => {
    const [a, w] = [hairCols[k], HAIR_ROWS[i]];
    const tone = Math.round(218 + 37 * lock(a, w));
    const white = grey && Math.sin(k * 12.9 + i * 4.7) > 0.55 ? 1.14 : 1;
    const q = Math.min(255, Math.round(tone * white));
    return [[q, q, q], 255];
  };
  if (style === 'helmet') use('accent', 'plastic');
  else use('hair', grey ? 'cloth' : 'hair');
  surface(b, HAIR_ROWS.map((w) => hairCols.map((a) => {
    const fringe = (form.fringe ?? 0) * Math.exp(-((a / 0.62) ** 2)) * (1 + 0.45 * Math.sin(a * 8 + (form.part ?? 0) * 40));
    const line = Math.max(-.72, Math.min(.82, lineAt(style, a) + (helmet ? 0 : (form.hairline ?? 0) * Math.exp(-((a/.90)**2)) + (form.part ?? 0) * Math.sin(a*2) * Math.exp(-((a/1.4)**2)) - fringe)));
    const v = line + (1 - line) * w;
    const [x, y, z] = facePoint(a, v, soft, form);
    const parting = style === 'long' ? 0.03 * Math.exp(-((a / 0.16) ** 2)) * step(0.5, 0.75, v) : 0;
    const tuft = helmet ? 0 : (style === 'short' ? 0.03 : 0.022) * lock(a, w) * Math.min(1, w * 5) * (1 - w * w);
    const full = [-0.03, 0.4 * thick, 0.85 * thick][HAIR_ROWS.indexOf(w)] ?? thick;
    const k = 1 + (full + tuft - parting + 0.03 * Math.max(0, v) * w) / Math.max(0.6, Math.hypot(x, y, z));
    return [x * k * r, y * k * r, z * k * r];
  })), helmet ? null : strand);
  if (hair === 'bun') {
    b.ellipsoid(0, -0.05 * r, 1.08 * r, 0.4 * r, 0.38 * r, 0.32 * r, 12, 8);
    // the coil wound round the knot
    b.tube(Array.from({ length: 11 }, (_, i) => {
      const t = (i / 10) * Math.PI * 1.85;
      const q = 0.27 - 0.1 * (i / 10);
      return [Math.cos(t) * q * r, (-0.05 + Math.sin(t) * q) * r, (1.33 + 0.05 * (i / 10)) * r];
    }), 0.07 * r, 5);
  }
  if (hair === 'plait') {
    const n = 7;
    const back = (i) => 0.98 + 0.12 * Math.sin((i / n) * 2.4);
    for (let i = 0; i < n; i++) b.ellipsoid((i % 2 ? 0.075 : -0.075) * r, (-0.35 - i * 0.42) * r, back(i) * r, (0.2 - i * 0.012) * r, 0.27 * r, 0.16 * r, 6, 4);
    b.ellipsoid(0, (-0.35 - (n - 0.2) * 0.42) * r, back(n) * r, 0.07 * r, 0.2 * r, 0.07 * r, 6, 3); // loose end
    use('accent', 'cloth');
    b.ellipsoid(0, (-0.35 - (n - 0.55) * 0.42) * r, back(n) * r, 0.13 * r, 0.075 * r, 0.13 * r, 6, 3); // tie
    use('hair', grey ? 'cloth' : 'hair');
  }
  if (form.locks) {
    // a loose strand in front of each ear
    for (const s of [-1, 1]) {
      const at = [[0.93, 0.3], [1.1, 0.04], [1.14, -0.24], [1.1, -0.46]].map(([a, v]) => {
        const [x, y, z] = facePoint(s * a, v, soft, form);
        return [x * 1.07 * r, y * r, z * 1.07 * r];
      });
      b.tube(at, (u) => r * (0.05 - 0.038 * u), 5);
    }
  }
  if (hair === 'helmet') {
    use(null, 'glass_dark');
    // short peak over the brow
    for (let k = 0; k < 8; k++) {
      const p = (i, out, y) => {
        const a = -0.85 + (i / 8) * 1.7;
        return [Math.sin(a) * (0.93 + out) * r, y * r, -Math.cos(a) * (1.14 + out) * r];
      };
      const [q, w] = [k, k + 1];
      b.quad(p(w, 0, 0.56), p(q, 0, 0.56), p(q, 0.22, 0.4), p(w, 0.22, 0.4));
      b.quad(p(q, 0, 0.54), p(w, 0, 0.54), p(w, 0.22, 0.38), p(q, 0.22, 0.38));
    }
    use(null, 'cloth', [40, 40, 44]);
    for (const s of [-1, 1]) {
      const strap = [[0.7, -0.4, 0.02], [0.58, -0.85, -0.2], [0.2, -1.2, -0.42], [0, -1.22, -0.46]].map(([x, y, z]) => [s * x * r, y * r, z * r]);
      for (let i = 0; i + 1 < strap.length; i++) {
        const [p, q] = [strap[i], strap[i + 1]];
        const w = 0.05 * r;
        const quad = [[p[0], p[1], p[2] - w], [p[0], p[1], p[2] + w], [q[0], q[1], q[2] + w], [q[0], q[1], q[2] - w]];
        b.quad(...quad);
        b.quad(quad[1], quad[0], quad[3], quad[2]);
      }
    }
  }
}
