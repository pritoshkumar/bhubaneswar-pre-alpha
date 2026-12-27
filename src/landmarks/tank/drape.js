// Geometry that lies exactly on the ground. world.terrainAt is piecewise linear: every grid cell is split along its
// (i, j)-(i+1, j+1) diagonal. A sheet that has vertices on every one of those creases therefore equals terrain + level
// everywhere, not only at its corners, which is what lets the picture and world.groundAt agree.
import { fbm2 } from '../../shared/noise.js';
import { signedArea, triangulate } from '../../shared/poly.js';

const SLIVER = 4e-4; // metres; thinner triangles flip once positions are stored as 32-bit floats

/** Part of a convex polygon where nx * x + nz * z <= d. */
export function clipHalf(poly, nx, nz, d) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + nz * a[1] - d;
    const db = nx * b[0] + nz * b[1] - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      // Always interpolate from the same end, so both neighbours of a shared edge get the identical point.
      const swap = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
      const [p, q, dp, dq] = swap ? [b, a, db, da] : [a, b, da, db];
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out.length >= 3 ? out : [];
}

const bounds = (poly) => {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of poly) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1];
};

/** Split a convex polygon along the terrain creases. */
export function drapePieces(terrain, poly) {
  const { x0, z0, step, nx, nz } = terrain;
  const b = bounds(poly);
  const col = (x) => Math.min(nx - 2, Math.max(0, Math.floor((x - x0) / step)));
  const row = (z) => Math.min(nz - 2, Math.max(0, Math.floor((z - z0) / step)));
  const [i0, i1, j0, j1] = [col(b[0]), col(b[2]), row(b[1]), row(b[3])];
  const out = [];
  for (let i = i0; i <= i1; i++) {
    // The outermost cells reach to infinity because terrainAt clamps there.
    let strip = poly;
    if (i > i0) strip = clipHalf(strip, -1, 0, -(x0 + i * step));
    if (i < i1) strip = clipHalf(strip, 1, 0, x0 + (i + 1) * step);
    if (!strip.length) continue;
    for (let j = j0; j <= j1; j++) {
      let cell = strip;
      if (j > j0) cell = clipHalf(cell, 0, -1, -(z0 + j * step));
      if (j < j1) cell = clipHalf(cell, 0, 1, z0 + (j + 1) * step);
      if (!cell.length) continue;
      const c = x0 + i * step - (z0 + j * step);
      const lower = clipHalf(cell, -1, 1, -c);
      const upper = clipHalf(cell, 1, -1, c);
      if (lower.length) out.push(lower);
      if (upper.length) out.push(upper);
    }
  }
  return out;
}

/** Convex polygon minus convex counter-clockwise polygon: a list of convex pieces. */
export function subtractConvex(poly, cut) {
  const p = bounds(poly);
  const q = bounds(cut);
  if (p[0] >= q[2] || p[2] <= q[0] || p[1] >= q[3] || p[3] <= q[1]) return [poly];
  const out = [];
  let rest = poly;
  for (let i = 0; i < cut.length && rest.length; i++) {
    const a = cut[i];
    const b = cut[(i + 1) % cut.length];
    const nx = -(b[1] - a[1]); // outward for a ring that is counter-clockwise from above
    const nz = b[0] - a[0];
    const d = nx * a[0] + nz * a[1];
    const outside = clipHalf(rest, -nx, -nz, -d);
    if (outside.length) out.push(outside);
    rest = clipHalf(rest, nx, nz, d);
  }
  return rest.length ? out : [poly];
}

/** Sorted parameters in (0, 1) at which the segment a-b crosses a terrain crease. */
export function creaseParams(terrain, a, b) {
  const { x0, z0, step } = terrain;
  const ts = [];
  const family = (fa, fb) => {
    const lo = Math.ceil(Math.min(fa, fb) - 1e-9);
    const hi = Math.floor(Math.max(fa, fb) + 1e-9);
    for (let k = lo; k <= hi; k++) {
      const t = (k - fa) / (fb - fa);
      if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
    }
  };
  const u = (p) => (p[0] - x0) / step;
  const v = (p) => (p[1] - z0) / step;
  if (Math.abs(u(a) - u(b)) > 1e-9) family(u(a), u(b));
  if (Math.abs(v(a) - v(b)) > 1e-9) family(v(a), v(b));
  if (Math.abs(u(a) - v(a) - u(b) + v(b)) > 1e-9) family(u(a) - v(a), u(b) - v(b));
  return ts.sort((s, t) => s - t);
}

/** Smooth terrain normal; a function of position only, so neighbouring sheets shade alike. */
export function terrainNormal(world, x, z) {
  const e = world.terrain.step / 2;
  const nx = -(world.terrainAt(x + e, z) - world.terrainAt(x - e, z)) / (2 * e);
  const nz = -(world.terrainAt(x, z + e) - world.terrainAt(x, z - e)) / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  return [nx / l, 1 / l, nz / l];
}

/** Slow brightness drift of old ground, 0.84..1. */
export const grime = (x, z) => 0.84 + 0.16 * fbm2(x / 11, z / 11, { octaves: 3, seed: 4129 });

/** Welded sheet in one material at terrain + level. Colour is evaluated per vertex. */
export class Sheet {
  constructor(builder, world, { mat, rgb = [255, 255, 255], level = 0, ao = 1, shade = grime }) {
    Object.assign(this, { builder, world, mat, rgb, level, ao, shade, ids: new Map() });
  }

  vertex(x, z) {
    const key = `${Math.round(x * 2000)},${Math.round(z * 2000)}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      const s = this.shade ? this.shade(x, z) : 1;
      this.builder.use(this.mat, this.rgb.map((c) => Math.min(255, c * s)), this.ao);
      id = this.builder.vertex(x, this.world.terrainAt(x, z) + this.level, z, ...terrainNormal(this.world, x, z), x, -z);
      this.ids.set(key, id);
    }
    return id;
  }

  /** Convex piece, any orientation. exact = false skips the creases (far levels of detail only). */
  convex(poly, exact = true) {
    if (poly.length < 3) return this;
    const ccw = signedArea(poly) >= 0 ? poly : [...poly].reverse();
    for (const piece of exact ? drapePieces(this.world.terrain, ccw) : [ccw]) {
      for (let k = 1; k + 1 < piece.length; k++) {
        const t = [piece[0], piece[k], piece[k + 1]];
        const longest = Math.max(...t.map((p, i) => Math.hypot(p[0] - t[(i + 1) % 3][0], p[1] - t[(i + 1) % 3][1])));
        if (2 * signedArea(t) < SLIVER * longest) continue;
        const [a, b, c] = t.map((p) => this.vertex(...p));
        if (a !== b && b !== c && a !== c) this.builder.tri(a, b, c);
      }
    }
    return this;
  }

  /** Simple polygon with holes, minus convex cuts. */
  polygon(outer, holes = [], { cuts = [], exact = true } = {}) {
    for (const tri of trianglesOf(outer, holes)) {
      let pieces = [tri];
      for (const cut of cuts) pieces = pieces.flatMap((p) => subtractConvex(p, cut));
      for (const p of pieces) this.convex(p, exact);
    }
    return this;
  }
}

const triangleCache = new WeakMap();
/** Counter-clockwise triangles of a polygon; cached because water and ground rings are asked for by several chunks. */
export function trianglesOf(outer, holes = []) {
  let tris = triangleCache.get(outer);
  if (!tris) {
    const { points, indices } = triangulate(outer, holes);
    tris = [];
    for (let i = 0; i < indices.length; i += 3) tris.push([points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]]);
    triangleCache.set(outer, tris);
  }
  return tris;
}
