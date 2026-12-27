// Birds of the Old Town, built from the same few curves in every pose, so that all frames of a level share vertices and indices.
// House crow, rock pigeon, common myna, cattle egret, lesser whistling duck. Sizes: usual field-guide lengths. Feet on y = 0, front is -z.
import { MeshBuilder } from '../../shared/mesh.js';

const TAU = Math.PI * 2;
const sin = (x) => Math.sin(x * TAU);
const cos = (x) => Math.cos(x * TAU);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ease = (t) => t * t * (3 - 2 * t);
const ramp = (a, b, v) => ease(Math.max(0, Math.min(1, (v - a) / (b - a))));

/**
 * len     beak to tail, metres          leg     height of the trunk's centre above the feet when standing
 * trunk   half length, half thickness   neck    length from the breast to the skull
 * head    radius of the skull           beak    [length, thickness]
 * tail    [length, half width]          wing    [folded length, spread half span, chord]
 * lean    pitch of the trunk at rest    colours by part
 */
const BIRDS = {
  crow: {
    leg: 0.125, trunk: [0.105, 0.052], neck: 0.062, head: 0.029, beak: [0.045, 0.0095], tail: [0.15, 0.036], wing: [0.24, 0.4, 0.13], lean: 0.42, stride: 0.2,
    rgb: { back: [40, 40, 46], belly: [66, 63, 62], breast: [122, 116, 110], neck: [150, 143, 135], head: [28, 28, 33], beak: [24, 24, 26], leg: [30, 30, 32], wing: [32, 33, 40], bar: [28, 29, 36], tail: [30, 31, 37] },
  },
  pigeon: {
    leg: 0.088, trunk: [0.088, 0.053], neck: 0.052, head: 0.02, beak: [0.018, 0.005], tail: [0.1, 0.03], wing: [0.18, 0.31, 0.11], lean: 0.3, stride: 0.15,
    rgb: { back: [148, 152, 162], belly: [122, 126, 138], neck: [74, 100, 92], head: [92, 98, 114], beak: [60, 56, 56], leg: [176, 72, 66], wing: [158, 162, 172], bar: [52, 54, 62], tail: [92, 95, 106] },
  },
  myna: {
    leg: 0.08, trunk: [0.066, 0.036], neck: 0.036, head: 0.0185, beak: [0.022, 0.0052], tail: [0.075, 0.02], wing: [0.13, 0.2, 0.075], lean: 0.45, stride: 0.13,
    rgb: { back: [96, 64, 46], belly: [142, 112, 88], neck: [44, 38, 38], head: [30, 28, 30], beak: [226, 172, 52], leg: [214, 164, 56], wing: [90, 60, 44], bar: [232, 228, 220], tail: [40, 34, 34] },
  },
  egret: {
    leg: 0.225, trunk: [0.115, 0.05], neck: 0.16, head: 0.021, beak: [0.062, 0.0075], tail: [0.055, 0.026], wing: [0.2, 0.42, 0.14], lean: 0.5, stride: 0.34,
    rgb: { back: [240, 239, 233], belly: [236, 235, 229], neck: [240, 239, 233], head: [241, 240, 233], beak: [222, 176, 62], leg: [54, 56, 46], wing: [239, 238, 232], bar: [232, 231, 225], tail: [238, 237, 231] },
  },
  duck: {
    leg: 0.1, trunk: [0.125, 0.062], neck: 0.095, head: 0.026, beak: [0.042, 0.01], tail: [0.05, 0.026], wing: [0.19, 0.36, 0.12], lean: 0.12, stride: 0.14,
    rgb: { back: [84, 60, 46], belly: [150, 92, 58], neck: [186, 146, 102], head: [160, 122, 86], beak: [58, 60, 64], leg: [62, 64, 68], wing: [92, 66, 50], bar: [62, 46, 38], tail: [60, 44, 36] },
  },
};

const LEVEL = [{ ring: 8, along: 13, leg: 4 }, { ring: 5, along: 7, leg: 3 }, { ring: 3, along: 4, leg: 0 }];

/** Smooth curve through points, evaluated at t in 0..1. */
function curve(pts, t) {
  const s = t * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(s));
  const f = s - i;
  const p = (k) => pts[Math.max(0, Math.min(pts.length - 1, k))];
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f));
}

/**
 * pose: { pitch, lift, reach [y, z] of the skull from its resting place, look (turn of the head), nod, steps: [r, l] foot z offsets with
 *         lifts, tucked (legs drawn in), spread 0..1 (wings), flap (angle), float (sits in the water) }
 */
function build(name, pose, lod) {
  const S = BIRDS[name];
  const D = LEVEL[lod];
  const { rgb } = S;
  const { pitch = S.lean, lift = 0, reach = [0, 0], look = 0, nod = 0, steps = [[0, 0], [0, 0]], tucked = false, spread = 0, flap = 0, float = 0 } = pose;
  const b = new MeshBuilder();
  const [L, R] = S.trunk;
  const base = [0, (float ? R * 0.35 : S.leg) + lift, 0];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  /** Trunk frame (x, up, back) to bird frame. */
  const T = (x, u, w) => [base[0] + x, base[1] + u * cp - w * sp, base[2] + w * cp + u * sp];
  const breast = T(0, 0.12 * R, -L * 0.72);
  // The neck goes up and forward from the breast; long necks bend like an S.
  const rest = [breast[1] + S.neck * 0.86, breast[2] - S.neck * 0.42];
  const skull = [0, rest[0] + reach[0], rest[1] + reach[1]];
  const bow = Math.max(0, S.neck - 0.05) * 0.55;
  const spine = [
    [...T(0, 0.25 * R, L * 1.12), R * 0.16], [...T(0, 0.12 * R, L * 0.72), R * 0.55], [...T(0, 0, L * 0.12), R * 1.02], [...T(0, 0, -L * 0.45), R],
    [breast[0], breast[1], breast[2], R * 0.72],
    [0, lerp(breast[1], skull[1], 0.52), lerp(breast[2], skull[2], 0.52) - (bow ? bow * 0.35 : 0) + (S.neck > 0.12 ? bow * 0.75 : 0), Math.max(S.head * 0.62, R * (S.neck > 0.12 ? 0.24 : 0.5))],
    [skull[0], skull[1] - S.head * 0.35, skull[2] + S.head * 0.25, S.head * 0.86],
  ];
  const paint = [rgb.tail, rgb.back, rgb.back, rgb.belly, rgb.breast ?? rgb.belly, rgb.neck, rgb.neck];
  skinAlong(b, spine, D.along, D.ring, (t, up) => {
    const c = curve(paint, t);
    return t < 0.5 ? mix(c, up > 0 ? rgb.back : rgb.belly, 0.55) : c;
  });
  // Skull, beak and eyes turn together.
  const [cl, sl, cn, sn] = [Math.cos(look), Math.sin(look), Math.cos(nod), Math.sin(nod)];
  const H = (x, y, z) => {
    const [y1, z1] = [y * cn - z * sn, y * sn + z * cn];
    return [skull[0] + x * cl + z1 * sl, skull[1] + y1, skull[2] - x * sl + z1 * cl];
  };
  const h = S.head;
  b.use('skin', rgb.head);
  const headSpine = [[...H(0, 0.05 * h, 0.95 * h), h * 0.3], [...H(0, 0.12 * h, 0.35 * h), h * 0.92], [...H(0, 0.06 * h, -0.45 * h), h * 0.86], [...H(0, -0.08 * h, -1.12 * h), h * 0.36]];
  skinAlong(b, headSpine, lod ? (lod > 1 ? 2 : 3) : 6, D.ring, () => rgb.head);
  const [bl, bt] = S.beak;
  b.use('skin', rgb.beak).tube([H(0, -0.05 * h, -0.8 * h), H(0, -0.06 * h, -h - bl * 0.45), H(0, -0.06 * h - bl * 0.14, -h - bl)], (t) => bt * (1.05 - 0.85 * t * t), lod ? 3 : 5);
  if (!lod) for (const s of [1, -1]) b.use('flat', name === 'myna' ? [232, 186, 60] : name === 'pigeon' ? [214, 112, 48] : [20, 18, 18]).ellipsoid(...H(s * h * 0.74, 0.16 * h, -0.42 * h), h * 0.16, h * 0.2, h * 0.2, 5, 4);
  // Tail: a flat fan with two sides.
  const [tl, tw] = S.tail;
  sheet(b, [[-tw * 0.42, tw * 0.42], [-tw, tw]].map(([x0, x1], i) => [x0, 0, x1].map((x) => T(x * (1 + spread * 0.7), 0.24 * R - Math.abs(x) * 0.18, L * 0.72 + i * tl))), () => [rgb.tail, 'skin']);
  // Wings: folded along the flanks, or spread and beating.
  const [wf, half, chord] = S.wing;
  for (const s of [1, -1]) {
    const rows = [];
    const n = lod ? 2 : 4;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const row = [];
      for (let j = 0; j <= 2; j++) {
        const v = j / 2;
        // Folded: u runs from the shoulder back to the crossed tips, v from the back down the flank.
        const a = lerp(0.3, 1.72, v) * (1 - 0.5 * u);
        const thick = R * (0.8 + 0.42 * Math.min(1, u * 2.6)) * Math.sqrt(Math.max(0.05, 1 - (u * 0.92) ** 2.4));
        const folded = T(s * Math.sin(a) * thick * (1 - 0.25 * u), Math.cos(a) * thick + R * 0.05, -L * 0.62 + u * wf);
        const w = 0.1 + Math.sin(Math.PI * (0.25 + 0.75 * u) ** 1.1) * 0.3 + 0.6 * (1 - u ** 3);
        const beat = flap * (0.55 + 0.75 * u);
        const x = R * 0.55 + u * half;
        const open = T(s * x * Math.cos(beat * u), R * 0.45 + x * Math.sin(beat * u) + (u > 0.6 ? flap * 0.02 : 0), -L * 0.42 + v * chord * w - 0.12 * half * Math.sin(Math.PI * Math.min(1, u * 1.35)) + 0.16 * half * u * u);
        row.push(folded.map((c, k) => lerp(c, open[k], spread)));
      }
      rows.push(s > 0 ? row : row.reverse());
    }
    sheet(b, rows, (i, j) => [((s > 0 ? j : 2 - j) === 2 || (i >= n - 0 && !lod)) && i > 0 ? rgb.bar : rgb.wing, 'skin']);
  }
  if (D.leg) for (const [q, s] of [[0, 1], [1, -1]]) {
    const hip = T(s * R * 0.42, -R * 0.62, L * 0.05);
    const [dz, dy] = steps[q];
    const foot = tucked || float ? T(s * R * 0.35, -R * 0.75, L * 0.75) : [s * R * 0.45, 0.004 + dy, dz];
    const knee = [(hip[0] + foot[0]) / 2, (hip[1] + foot[1]) / 2, (hip[2] + foot[2]) / 2 + (tucked || float ? 0 : S.leg * 0.1)];
    const r = R * 0.075;
    b.use('skin', rgb.leg).tube([hip, knee, foot], r, D.leg, { caps: false });
    if (!lod) for (const a of [-0.55, 0, 0.55, Math.PI]) {
      const l = (a === Math.PI ? 0.55 : 1) * R * 0.62 * (tucked || float ? 0.3 : 1);
      b.tube([foot, [foot[0] + Math.sin(a) * l, foot[1], foot[2] - Math.cos(a) * l]], r * 0.8, 3, { caps: false });
    }
  }
  return b.build();
}

/** Round skin along a curve of [x, y, z, radius]; colour(t, up) per vertex. */
function skinAlong(b, spine, along, ring, colour) {
  const rows = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const [x, y, z, r] = curve(spine, t);
    const [p, q] = [curve(spine, Math.max(0, t - 0.02)), curve(spine, Math.min(1, t + 0.02))];
    const d = [q[1] - p[1], q[2] - p[2]];
    const l = Math.hypot(...d) || 1;
    const up = [-d[1] / l, d[0] / l]; // across the curve in its own plane; the curve runs from the tail forwards
    const slope = (q[3] - p[3]) / l;
    const row = [];
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * TAU;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const n = [s, c * up[0] - (slope * d[0]) / l, c * up[1] - (slope * d[1]) / l];
      const m = Math.hypot(...n);
      b.use('skin', colour(t, c * up[0]));
      row.push(b.vertex(x + s * Math.max(0.0015, r), y + c * up[0] * Math.max(0.0015, r), z + c * up[1] * Math.max(0.0015, r), n[0] / m, n[1] / m, n[2] / m, a * r, t * 0.3));
    }
    rows.push(row);
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < ring; j++) {
    b.tri(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]);
    b.tri(rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]);
  }
}

/** Thin surface with an upper and a lower side through rows of points. */
function sheet(b, rows, look) {
  for (const side of [1, -1]) {
    const ids = rows.map((row, i) => row.map((p, j) => {
      const at = (r, c) => rows[Math.max(0, Math.min(rows.length - 1, r))][Math.max(0, Math.min(row.length - 1, c))];
      const [a, c, d, e] = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)];
      const u = c.map((v, k) => v - a[k]);
      const w = e.map((v, k) => v - d[k]);
      const n = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]].map((v) => -v * side);
      const l = Math.hypot(...n) || 1;
      const [rgb, mat] = look(i, j);
      b.use(mat, rgb);
      return b.vertex(p[0] + (n[0] / l) * 0.0012, p[1] + (n[1] / l) * 0.0012, p[2] + (n[2] / l) * 0.0012, n[0] / l, n[1] / l, n[2] / l, p[0], p[2]);
    }));
    for (let i = 0; i + 1 < ids.length; i++) for (let j = 0; j + 1 < ids[i].length; j++) {
      const [p, q, r, s] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]];
      if (side > 0) { b.tri(p, r, q); b.tri(p, s, r); } else { b.tri(p, q, r); b.tri(p, r, s); }
    }
  }
}

// ---- movements ---------------------------------------------------------------------------------------------------------

/** Birds look about in jerks: held angles with quick turns between them. */
function glance(p, angles) {
  const s = p * angles.length;
  const i = Math.floor(s) % angles.length;
  return lerp(angles[i], angles[(i + 1) % angles.length], ramp(0.86, 1, s - Math.floor(s)));
}

function clipsOf(name) {
  const S = BIRDS[name];
  const long = S.neck > 0.12;
  const ground = S.leg + 0.12 * S.trunk[1] + S.neck * 0.86; // height of the skull above the feet at rest, roughly
  const stand = (p) => ({ look: glance(p, [0, 0.5, 0.65, -0.3, -0.8, -0.1]), nod: 0.12 * sin(2 * p) * (long ? 0.3 : 1), lift: 0.0015 * sin(3 * p) });
  const peck = (p) => {
    const down = (c) => ramp(c - 0.09, c - 0.02, p) - ramp(c + 0.05, c + 0.14, p);
    const q = Math.max(down(0.25), down(0.42), down(0.72));
    return { pitch: lerp(S.lean, long ? S.lean - 0.25 : -0.32, q), reach: [-(ground - S.head * 0.6 - S.beak[0] * 0.75) * q * (long ? 0.94 : 0.9), -(long ? 0.09 : S.neck * 0.75) * q], nod: -1.05 * q, look: 0.35 * sin(p) * (1 - q) };
  };
  const walk = (p) => {
    const foot = (u) => {
      const A = S.stride * 0.31;
      const f = u - Math.floor(u);
      return f < 0.62 ? [A * ((2 * f) / 0.62 - 1), 0] : [A * (1 - 2 * ease((f - 0.62) / 0.38)), S.leg * 0.24 * Math.sin((Math.PI * (f - 0.62)) / 0.38)];
    };
    // The head stays in place while the body moves on, then jerks forward: plain in pigeons, slight in the others.
    const f = (2 * p) % 1;
    const bobbing = name === 'pigeon' ? 1 : long ? 0.8 : 0.35;
    return { steps: [foot(p), foot(p + 0.5)], reach: [0, bobbing * S.stride * 0.2 * (f < 0.7 ? (2 * f) / 0.7 - 1 : 1 - (2 * (f - 0.7)) / 0.3)], lift: 0.004 * cos(2 * p) };
  };
  const flight = (p) => ({ pitch: 0.06, tucked: true, spread: 1, flap: 0.12 + 0.72 * cos(p), lift: -0.012 * cos(p), reach: [-S.neck * (long ? 0.75 : 0.35), long ? S.neck * 0.05 : -S.neck * 0.2] });
  const clips = {
    stand: { frames: 24, seconds: 7, pose: stand },
    peck: { frames: 24, seconds: long ? 5 : 2.6, pose: peck },
    walk: { frames: 12, stride: S.stride, pose: walk },
    fly: { frames: 10, seconds: { crow: 0.27, pigeon: 0.17, myna: 0.15, egret: 0.36, duck: 0.2 }[name], pose: flight },
    glide: { frames: 4, seconds: 1.6, pose: (p) => ({ ...flight(0.21), flap: 0.2 + 0.03 * sin(p) }) },
  };
  if (name === 'duck') clips.swim = { frames: 20, seconds: 5, pose: (p) => ({ float: 1, look: glance(p, [0, 0.25, -0.35, 0]), lift: 0.004 * sin(2 * p), pitch: S.lean + 0.02 * sin(2 * p) }) };
  return clips;
}

/** bird name -> clips { name: { frames, seconds?, stride?, pose(phase) } } */
export const BIRD_CLIPS = Object.freeze(Object.fromEntries(Object.keys(BIRDS).map((name) => [name, clipsOf(name)])));
export const buildBird = (name, clip, phase, lod) => build(name, BIRD_CLIPS[name][clip].pose(phase), lod);
