// Repeated things that are drawn as instances: cover slabs of the drains, manhole covers, fallen leaves, crumbs of broken paving, all flat
// enough to walk over, and the units of barricades and garden fences, whose colliders are in barriers.js.
import { MeshBuilder, trs } from '../shared/mesh.js';
import { Rng } from '../shared/rng.js';
import { FILM } from './sheet.js';

const once = (build) => {
  let mesh = null;
  return () => (mesh ??= build());
};

/** One flat triangle with its own corners, textured from above. up: how far its light is that of the ground it lies on, 0..1. */
function facet(b, p, q, r, up = 0) {
  const [u, v] = [[q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  n[1] += up * Math.hypot(...n);
  const l = Math.hypot(...n) || 1;
  b.tri(...[p, q, r].map((c) => b.vertex(...c, n[0] / l, n[1] / l, n[2] / l, c[0], -c[2])));
}

/** Cover slab, 1 m along the drain (scaled per instance), reaching across it along x; y = 0 is its top. */
function slab() {
  const b = new MeshBuilder().use('concrete', [226, 222, 214]);
  const [x, z, h] = [0.2, 0.5, 0.055];
  const top = [[-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z]];
  b.quad(...top);
  const side = (p, q) => b.quad([p[0], -h, p[2]], [q[0], -h, q[2]], q, p);
  for (let i = 0; i < 4; i++) side(top[i], top[(i + 1) % 4]);
  return b.build();
}

export const MANHOLE = 0.44; // metres from the middle of a manhole to the sides of its frame

/** Cast-iron lid in a square concrete frame, flush with the road. */
function manhole(sides) {
  const b = new MeshBuilder().use('concrete', [206, 202, 194]);
  const at = (k, r, h) => [Math.cos((k / sides) * Math.PI * 2) * r, h, -Math.sin((k / sides) * Math.PI * 2) * r];
  const h = MANHOLE;
  b.quad([-h, 0, h], [h, 0, h], [h, 0, -h], [-h, 0, -h]);
  b.use('metal_rust', [150, 142, 136]);
  for (let k = 1; k + 1 < sides; k++) facet(b, at(0, 0.29, FILM), at(k, 0.29, FILM), at(k + 1, 0.29, FILM));
  return b.build();
}

const DRY_LEAF = [[126, 95, 64], [140, 110, 75], [106, 80, 55], [150, 130, 97], [90, 69, 51]];

/** Leaves of one gust, within 0.7 m: curled quads that lie at all angles. */
function leaves(count) {
  const r = new Rng(4711);
  const b = new MeshBuilder();
  for (let i = 0; i < count; i++) {
    const [a, d] = [r.range(0, Math.PI * 2), 0.7 * Math.sqrt(r.next())];
    const [x, z, yaw, s] = [Math.cos(a) * d, Math.sin(a) * d, r.range(0, Math.PI * 2), r.range(0.03, 0.06)];
    const dry = r.range(0.75, 1);
    b.use('flat', r.pick(DRY_LEAF).map((v) => v * dry));
    const [c, n] = [Math.cos(yaw) * s, Math.sin(yaw) * s];
    const [lo, hi] = [0.004, r.range(0.008, 0.02)];
    // Lit like the ground they lie on, a little to one side: the true normals of such small folds would turn half of them black.
    const [lx, lz] = [r.range(-0.3, 0.3), r.range(-0.3, 0.3)];
    const l = Math.hypot(lx, 1, lz);
    const at = (px, py, pz) => b.vertex(px, py, pz, lx / l, 1 / l, lz / l, px, -pz);
    const [p0, p1, p2, p3] = [at(x - c, hi, z - n), at(x + n * 0.45, lo, z - c * 0.45), at(x + c, hi, z + n), at(x - n * 0.45, lo, z + c * 0.45)];
    b.tri(p0, p3, p2);
    b.tri(p0, p2, p1);
  }
  return b.build();
}

/** Crumbs of asphalt and gravel, within 0.5 m. */
function crumbs(count) {
  const r = new Rng(815);
  const b = new MeshBuilder();
  for (let i = 0; i < count; i++) {
    const [x, z, s, yaw] = [r.range(-0.5, 0.5), r.range(-0.3, 0.3), r.range(0.012, 0.04), r.range(0, 6.28)];
    const tone = r.range(170, 250);
    b.use('dust_verge', [tone * 0.86, tone * 0.88, tone * 0.9]);
    const p = [0, 1, 2].map((k) => [x + Math.cos(yaw + k * 2.1) * s, 0, z - Math.sin(yaw + k * 2.1) * s]);
    const peak = [x + s * 0.2, s * r.range(0.28, 0.5), z];
    for (let k = 0; k < 3; k++) facet(b, p[k], p[(k + 1) % 3], peak, 0.9);
  }
  return b.build();
}

/** Length of one barricade and of one panel of fence; instances are stretched a little so that a whole number fits. */
export const BARRICADE = 1.95;
export const FENCE = 2.4;

const YELLOW = [240, 182, 34];

/** Movable barricade as the police and the municipality use them: steel tubes on feet, a sheet for the notice. No agency is named. */
function barricade(near) {
  const b = new MeshBuilder();
  const h = BARRICADE / 2 - 0.05;
  const tube = (p, q, r = 0.019, n = near ? 6 : 3) => b.tube([p, q], r, n, { caps: near && r > 0.015 });
  b.use('metal_paint', YELLOW);
  tube([-h, 1.08, 0], [h, 1.08, 0]);
  for (const x of [-h, h]) {
    tube([x, 0.03, 0], [x, 1.08, 0]);
    if (near) for (const z of [-0.3, 0.3]) tube([x, 0.28, 0], [x, 0.03, z], 0.014, 5);
  }
  const sheet = (x0, x1, y0, y1, z, skew = 0) => {
    b.quad([x0, y0, z], [x1, y0, z], [x1 + skew, y1, z], [x0 + skew, y1, z]);
    b.quad([x1, y0, -z], [x0, y0, -z], [x0 + skew, y1, -z], [x1 + skew, y1, -z]);
  };
  sheet(-h, h, 0.42, 1.02, 0.004);
  if (!near) return b.build();
  b.quad([-h, 1.02, 0.004], [h, 1.02, 0.004], [h, 1.02, -0.004], [-h, 1.02, -0.004]);
  tube([-h, 0.42, 0], [h, 0.42, 0]);
  tube([-h, 0.17, 0], [h, 0.17, 0]);
  for (let k = 1; k < 6; k++) tube([-h + (2 * h * k) / 6, 0.17, 0], [-h + (2 * h * k) / 6, 0.42, 0], 0.009, 4);
  b.use('metal_paint', [38, 36, 36]);
  for (let k = 0; k < 8; k++) sheet(-h + 0.02 + k * 0.23, -h + 0.13 + k * 0.23, 0.45, 0.55, 0.007, 0.07);
  b.use('metal_rust', [190, 180, 176]);
  for (const x of [-h, h]) tube([x, 0.022, -0.34], [x, 0.022, 0.34], 0.022, 5);
  return b.build();
}

/** Panel of a municipal garden fence on a low cement foot. every: which bars are drawn. */
function fence(every, n) {
  const b = new MeshBuilder().use('concrete', [214, 206, 192]);
  const h = FENCE / 2;
  b.box(-h, -0.35, -0.06, h, 0.17, 0.06, ['bottom']);
  b.use('metal_paint', [78, 112, 92]);
  b.box(-h - 0.025, 0.17, -0.025, -h + 0.025, 1.4, 0.025, ['bottom']);
  for (const y of [0.3, 1.2]) b.box(-h, y, -0.008, h, y + 0.035, 0.008, ['east', 'west']);
  const bars = 18;
  for (let k = every; k < bars; k += every) {
    const [x, top] = [-h + (FENCE * k) / bars, k & 1 ? 1.32 : 1.4];
    if (every === 1) b.box(x - 0.0065, 0.24, -0.0065, x + 0.0065, top, 0.0065, ['bottom']); // one looks down on the ends
    else b.tube([[x, 0.24, 0], [x, top, 0]], 0.0075, n, { caps: false });
  }
  return b.build();
}

export const archetypes = {
  ground_slab: { castShadow: false, lods: [{ maxDist: 90, build: once(slab) }] },
  ground_manhole: { castShadow: false, lods: [{ maxDist: 25, build: once(() => manhole(14)) }, { maxDist: 70, build: once(() => manhole(6)) }] },
  ground_leaves: { castShadow: false, lods: [{ maxDist: 14, build: once(() => leaves(26)) }, { maxDist: 32, build: once(() => leaves(12)) }] },
  ground_crumbs: { castShadow: false, lods: [{ maxDist: 16, build: once(() => crumbs(14)) }] },
  ground_barricade: { castShadow: true, lods: [{ maxDist: 45, build: once(() => barricade(true)) }, { maxDist: 260, build: once(() => barricade(false)) }] },
  ground_fence: { castShadow: true, lods: [{ maxDist: 40, build: once(() => fence(1)) }, { maxDist: 110, build: once(() => fence(3, 3)) }, { maxDist: 240, build: once(() => fence(9, 3)) }] },
};

/** Collects instances of a chunk: put(archetype, x, y, z, yaw, scale [x, y, z], tint). */
export class Scatter {
  constructor() {
    this.kinds = new Map();
  }

  put(archetype, x, y, z, yaw, [sx, sy, sz] = [1, 1, 1], tint = [255, 255, 255]) {
    this.add(archetype, trs(x, y, z, yaw, sx, sy, sz), tint);
  }

  add(archetype, matrix, tint) {
    let k = this.kinds.get(archetype);
    if (!k) this.kinds.set(archetype, (k = { matrices: [], tints: [] }));
    k.matrices.push(...matrix);
    k.tints.push(...tint.map((v) => Math.min(255, Math.max(0, Math.round(v)))));
  }

  /** A unit that is `length` long along x, stretched between two plan points and leaning with the ground: its foot at y0 and at y1. */
  between(archetype, p, q, y0, y1, length, tint) {
    const [dx, dy, dz] = [(q[0] - p[0]) / length, (y1 - y0) / length, (q[1] - p[1]) / length];
    const l = Math.hypot(dx, dz);
    this.add(archetype, [dx, dy, dz, 0, 0, 1, 0, 0, -dz / l, 0, dx / l, 0, (p[0] + q[0]) / 2, (y0 + y1) / 2, (p[1] + q[1]) / 2, 1], tint);
  }

  build() {
    return [...this.kinds].map(([archetype, k]) => ({ archetype, count: k.matrices.length / 16, matrices: Float32Array.from(k.matrices), tints: Uint8Array.from(k.tints) }));
  }
}
