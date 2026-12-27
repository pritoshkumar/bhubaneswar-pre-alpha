// Collects draped surfaces and small solids of one chunk into MeshData. Everything that lies on the ground goes through
// drape(): pieces are cut where the terrain folds, so a surface at `terrain + lift` is exact, not approximate.
import { matId } from '../shared/materials.js';
import { triangulate } from '../shared/poly.js';
import { boundsOf, split } from './region.js';

/**
 * A layer lies this much above the one below: three steps of the vertex grid of src/render/core/pack.js. Two are less than a depth buffer tells
 * apart on the far side of a square, and of two faces in one plane nobody can say which one is seen: they flicker. So layers never share a plane.
 */
export const FILM = 3 / 512;
const GROW = 1.7;
const WHITE = [255, 255, 255];
const POINT = 0.22; // metres over which a hem narrows to its end; the corners of two pieces can be as sharp as needles

/** Terrain of a world as planes: tells where it folds and gives a smoothed normal. Cached per world. */
const cache = new WeakMap();
export function landOf(world) {
  let land = cache.get(world);
  if (!land) cache.set(world, (land = makeLand(world)));
  return land;
}

function makeLand(world) {
  const { x0, z0, step, nx, nz, h } = world.terrain;
  const flatCell = new Uint8Array(nx * nz);
  const at = (i, j) => h[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      // The two halves of a cell are one plane when the diagonals agree.
      if (Math.abs(at(i, j) + at(i + 1, j + 1) - at(i + 1, j) - at(i, j + 1)) < 2e-4) flatCell[j * nx + i] = 1;
    }
  }
  let allFlat = true;
  for (let k = 1; k < h.length && allFlat; k++) if (Math.abs(h[k] - h[0]) > 1e-6) allFlat = false;

  /** Call leaf(region) for every part of a region that lies on a single terrain plane. */
  function pieces(reg, leaf) {
    if (allFlat) {
      leaf(reg);
      return;
    }
    const b = boundsOf(reg.outer);
    const i0 = Math.floor((b.minX - x0) / step + 1e-6);
    const i1 = Math.max(i0, Math.ceil((b.maxX - x0) / step - 1e-6) - 1);
    const j0 = Math.floor((b.minZ - z0) / step + 1e-6);
    const j1 = Math.max(j0, Math.ceil((b.maxZ - z0) / step - 1e-6) - 1);
    let rows = [[i0, i1, j0, j1, reg]];
    while (rows.length) {
      const next = [];
      for (const [a, c, e, f, r] of rows) {
        if (a === c && e === f) {
          const cell = Math.min(nz - 2, Math.max(0, e)) * nx + Math.min(nx - 2, Math.max(0, a));
          if (flatCell[cell]) leaf(r);
          else {
            const [p, q] = split(r, x0 + a * step, z0 + e * step, Math.SQRT1_2, -Math.SQRT1_2);
            p.forEach(leaf);
            q.forEach(leaf);
          }
          continue;
        }
        const alongX = c - a >= f - e;
        const m = alongX ? (a + c + 1) >> 1 : (e + f + 1) >> 1;
        const line = alongX ? x0 + m * step : z0 + m * step;
        const [p, q] = alongX ? split(r, line, 0, 1, 0) : split(r, 0, line, 0, 1);
        for (const x of p) next.push(alongX ? [m, c, e, f, x] : [a, c, m, f, x]);
        for (const x of q) next.push(alongX ? [a, m - 1, e, f, x] : [a, c, e, m - 1, x]);
      }
      rows = next;
    }
  }

  /** Slopes (dy/dx, dy/dz) averaged over a cell's width, so that shading does not show the grid. */
  const slope = new Float64Array(2);
  const terrainAt = world.terrainAt;
  function slopeAt(x, z) {
    if (allFlat) {
      slope[0] = 0;
      slope[1] = 0;
      return slope;
    }
    const e = step / 2;
    slope[0] = (terrainAt(x + e, z) - terrainAt(x - e, z)) / (2 * e);
    slope[1] = (terrainAt(x, z + e) - terrainAt(x, z - e)) / (2 * e);
    return slope;
  }

  /** Points that a straight plan segment needs so that it follows the terrain: parameters in (0, 1), ascending. */
  function folds(a, b) {
    if (allFlat) return [];
    const out = [];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const lines = (p, d) => {
      if (Math.abs(d) < 1e-9) return;
      const lo = Math.min(p, p + d);
      const hi = Math.max(p, p + d);
      for (let k = Math.ceil(lo / step); k * step <= hi; k++) {
        const t = (k * step - p) / d;
        if (t > 1e-4 && t < 1 - 1e-4) out.push(t);
      }
    };
    const inFlatCell = (t) => flatCell[Math.floor((a[1] - z0 + dz * t) / step) * nx + Math.floor((a[0] - x0 + dx * t) / step)] === 1;
    lines(a[0] - x0 - (a[1] - z0), dx - dz);
    // pieces() leaves a flat cell whole, and what stands along a surface has to have the corners of that surface.
    for (let k = out.length - 1; k >= 0; k--) if (inFlatCell(out[k])) out.splice(k, 1);
    lines(a[0] - x0, dx);
    lines(a[1] - z0, dz);
    return out.sort((p, q) => p - q).filter((t, i, l) => i === 0 || t - l[i - 1] > 1e-4);
  }

  /** Like folds(), without those that a straight line passes by less than tol metres. */
  function bends(a, b, tol) {
    const at = [0, ...folds(a, b), 1].map((t) => [t, terrainAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)]);
    const keep = (i, j) => {
      let [worst, k] = [tol, -1];
      for (let n = i + 1; n < j; n++) {
        const d = Math.abs(at[n][1] - at[i][1] - ((at[j][1] - at[i][1]) * (at[n][0] - at[i][0])) / (at[j][0] - at[i][0]));
        if (d > worst) [worst, k] = [d, n];
      }
      return k < 0 ? [] : [...keep(i, k), at[k][0], ...keep(k, j)];
    };
    return keep(0, at.length - 1);
  }

  return { pieces, slopeAt, folds, bends, terrainAt, allFlat, step };
}

/** Buffers go from one finished sheet to the next: growing new ones for every chunk takes longer than filling them. */
const spare = [];
const fresh = () => ({
  pos: new Float32Array(3 * 2048),
  nor: new Float32Array(3 * 2048),
  tex: new Float32Array(2 * 2048),
  col: new Uint8ClampedArray(4 * 2048), // a tint below 0 or above 255 must not wrap round
  mat: new Uint8Array(2048),
  idx: new Uint32Array(3 * 4096),
});

export class Sheet {
  constructor(world, cx = 0, cz = 0) {
    this.land = landOf(world);
    this.ox = cx * 64;
    this.oz = cz * 64;
    this.n = 0;
    this.t = 0;
    Object.assign(this, spare.pop() ?? fresh());
    this.seen = new Map();
    this.paint = [255, 255, 255, 255];
    this.hit = 0; // triangle in which colorAt() found its last place
    this.hitY = 0; // and how high it is there
  }

  get triangles() {
    return this.t / 3;
  }

  /** Run draw(); if the sheet then holds more than `limit` triangles, forget what it drew. Returns whether it stayed. */
  within(limit, draw) {
    const [n, t] = [this.n, this.t];
    draw();
    if (this.triangles <= limit) return true;
    this.n = n;
    this.t = t;
    return false;
  }

  vertex(x, y, z, nx, ny, nz, u, v, r, g, b, a, mat) {
    const i = this.n++;
    if (i >= this.mat.length) {
      const size = Math.ceil(this.mat.length * GROW);
      const bigger = (old, k) => {
        const next = new old.constructor(size * k);
        next.set(old);
        return next;
      };
      this.pos = bigger(this.pos, 3);
      this.nor = bigger(this.nor, 3);
      this.tex = bigger(this.tex, 2);
      this.col = bigger(this.col, 4);
      this.mat = bigger(this.mat, 1);
    }
    const p = i * 3;
    this.pos[p] = x;
    this.pos[p + 1] = y;
    this.pos[p + 2] = z;
    this.nor[p] = nx;
    this.nor[p + 1] = ny;
    this.nor[p + 2] = nz;
    this.tex[i * 2] = u;
    this.tex[i * 2 + 1] = v;
    this.col[i * 4] = r;
    this.col[i * 4 + 1] = g;
    this.col[i * 4 + 2] = b;
    this.col[i * 4 + 3] = a;
    this.mat[i] = mat;
    return i;
  }

  tri(a, b, c) {
    if (this.t + 3 > this.idx.length) {
      const next = new Uint32Array(Math.ceil(this.idx.length * GROW));
      next.set(this.idx);
      this.idx = next;
    }
    this.idx[this.t++] = a;
    this.idx[this.t++] = b;
    this.idx[this.t++] = c;
  }

  /**
   * Lay regions on the terrain.
   *   mat     material name or id
   *   lift    metres above the terrain, a number or (x, z) => number (then linear inside every region)
   *   shade   (x, z, out[4]) => void: sRGB tint 0..255 and occlusion 0..255; default white, open
   *   uv      (x, z, out[2]) => void; default world metres
   */
  drape(regs, { mat, lift = 0, shade, uv }) {
    const id = typeof mat === 'number' ? mat : matId(mat);
    const { land, seen } = this;
    const { terrainAt } = land;
    const rise = typeof lift === 'function' ? lift : null;
    const at = [0, 0];
    seen.clear();
    const put = (p) => {
      const x = p[0];
      const z = p[1];
      const key = Math.round((x - this.ox + 64) * 4000) * 1048576 + Math.round((z - this.oz + 64) * 4000);
      const old = seen.get(key);
      if (old !== undefined) return old;
      const c = this.paint;
      c[0] = 255;
      c[1] = 255;
      c[2] = 255;
      c[3] = 255;
      if (shade) shade(x, z, c);
      if (uv) uv(x, z, at);
      else {
        at[0] = x;
        at[1] = -z;
      }
      const s = land.slopeAt(x, z);
      const l = 1 / Math.hypot(s[0], 1, s[1]);
      const i = this.vertex(x, terrainAt(x, z) + (rise ? rise(x, z) : lift), z, -s[0] * l, l, -s[1] * l, at[0], at[1], c[0], c[1], c[2], c[3], id);
      seen.set(key, i);
      return i;
    };
    const leaf = (r) => {
      if (r.convex) {
        const ring = r.outer;
        const n = ring.length;
        if (n === 4) {
          // Shorter diagonal: rounder triangles, smoother colour.
          const d0 = (ring[0][0] - ring[2][0]) ** 2 + (ring[0][1] - ring[2][1]) ** 2;
          const d1 = (ring[1][0] - ring[3][0]) ** 2 + (ring[1][1] - ring[3][1]) ** 2;
          const [a, b, c, d] = [put(ring[0]), put(ring[1]), put(ring[2]), put(ring[3])];
          if (d0 <= d1) {
            this.solidTri(ring[0], ring[1], ring[2], a, b, c);
            this.solidTri(ring[0], ring[2], ring[3], a, c, d);
          } else {
            this.solidTri(ring[1], ring[2], ring[3], b, c, d);
            this.solidTri(ring[1], ring[3], ring[0], b, d, a);
          }
          return;
        }
        const first = widest(ring);
        const ids = ring.map(put);
        for (let k = 1; k + 1 < n; k++) {
          const b = (first + k) % n;
          const c = (first + k + 1) % n;
          this.solidTri(ring[first], ring[b], ring[c], ids[first], ids[b], ids[c]);
        }
        return;
      }
      const { points, indices } = triangulate(r.outer, r.holes);
      const ids = points.map(put);
      for (let k = 0; k < indices.length; k += 3) this.solidTri(points[indices[k]], points[indices[k + 1]], points[indices[k + 2]], ids[indices[k]], ids[indices[k + 1]], ids[indices[k + 2]]);
    };
    for (const r of regs) land.pieces(r, leaf);
    return this;
  }

  /**
   * Thin layer over whatever lies there: a convex piece with corners [x, z, lift, r, g, b, occlusion 0..255], counter-clockwise. Cut
   * where the terrain folds, so that it can lie a few millimetres above a slab without ever sinking into it. uv as for drape().
   */
  lay(corners, mat, uv = null) {
    const id = typeof mat === 'number' ? mat : matId(mat);
    const { terrainAt, slopeAt, pieces } = this.land;
    pieces({ outer: corners, holes: [], convex: true }, ({ outer }) => {
      const ids = outer.map((c) => {
        const s = slopeAt(c[0], c[1]);
        const l = 1 / Math.hypot(s[0], 1, s[1]);
        const at = [c[0], -c[1]];
        uv?.(c[0], c[1], at);
        return this.vertex(c[0], terrainAt(c[0], c[1]) + c[2], c[1], -s[0] * l, l, -s[1] * l, at[0], at[1], c[3], c[4], c[5], c[6], id);
      });
      for (let k = 1; k + 1 < ids.length; k++) this.solidTri(outer[0], outer[k], outer[k + 1], ids[0], ids[k], ids[k + 1]);
    });
  }

  /** Band between two lines of corners as for lay(); `right` lies to the right of `left` when walking along them. */
  band(left, right, mat) {
    for (let i = 0; i + 1 < left.length; i++) {
      const [a, b, c, d] = [left[i], right[i], right[i + 1], left[i + 1]];
      if (turn(a, b, c) > 0 && turn(b, c, d) > 0 && turn(c, d, a) > 0 && turn(d, a, b) > 0) this.lay([a, b, c, d], mat);
      else for (const t of [[a, b, c], [a, c, d]]) if (turn(...t) > 1e-6) this.lay(t, mat);
    }
  }

  /** Triangle by plan points; collapsed ones are left out. */
  solidTri(p, q, r, a, b, c) {
    if (a === b || b === c || a === c) return;
    if (turn(p, q, r) < 1e-9) return;
    this.tri(a, b, c);
  }

  /**
   * Flat quad p0..p3 (3D points), counter-clockwise seen from outside; u along p0-p1 starting at u0, v upwards from v0. ao: four values 0..1.
   * round: 0 = a sharp edge, 1 = crumbled or rounded, so it takes nearly as much light as the ground beside it.
   */
  quad(p0, p1, p2, p3, mat, rgb = WHITE, { u0 = 0, v0 = 0, ao, round = 0 } = {}) {
    return this.flat([p0, p1, p2, p3], mat, rgb, u0, v0, ao, round);
  }

  /** Flat convex polygon with at least three corners, see quad(). */
  flat(points, mat, rgb = WHITE, u0 = 0, v0 = 0, ao = null, round = 0) {
    const [p0, p1, p2] = points;
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    let nx = uy * (p2[2] - p0[2]) - uz * (p2[1] - p0[1]);
    let ny = uz * (p2[0] - p0[0]) - ux * (p2[2] - p0[2]);
    let nz = ux * (p2[1] - p0[1]) - uy * (p2[0] - p0[0]);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-10) return this;
    nx /= l;
    ny /= l;
    nz /= l;
    const lu = Math.hypot(ux, uy, uz) || 1;
    const [ex, ey, ez] = [ux / lu, uy / lu, uz / lu];
    const fx = ny * ez - nz * ey;
    const fy = nz * ex - nx * ez;
    const fz = nx * ey - ny * ex;
    const id = typeof mat === 'number' ? mat : matId(mat);
    const first = this.n;
    const k1 = 1 / Math.hypot(nx, ny + 1.6 * round, nz);
    const [lx, ly, lz] = [nx * k1, (ny + 1.6 * round) * k1, nz * k1];
    points.forEach((p, k) => {
      const dx = p[0] - p0[0];
      const dy = p[1] - p0[1];
      const dz = p[2] - p0[2];
      this.vertex(p[0], p[1], p[2], lx, ly, lz, u0 + dx * ex + dy * ey + dz * ez, v0 + dx * fx + dy * fy + dz * fz, rgb[0], rgb[1], rgb[2], ao ? ao[k] * 255 : 255, id);
    });
    for (let k = 1; k + 1 < points.length; k++) this.tri(first, first + k, first + k + 1);
    return this;
  }

  /**
   * Box along a line { a: [x, z], t: unit direction, y: (s) => height of the foot }: from s0 to s1 along it, d0 to d1 to the right of it,
   * lo to hi above the foot. ends, top, under: draw the end faces, the top, the underside?
   */
  box({ a, t, y }, s0, s1, d0, d1, lo, hi, mat, rgb = WHITE, { ends = true, top = true, under = false } = {}) {
    const at = (s, d, h) => [a[0] + t[0] * s - t[1] * d, y(s) + h, a[1] + t[1] * s + t[0] * d];
    const face = (p, q) => this.quad(at(...p, lo), at(...q, lo), at(...q, hi), at(...p, hi), mat, rgb, { ao: [0.8, 0.8, 1, 1] });
    face([s0, d1], [s1, d1]);
    face([s1, d0], [s0, d0]);
    if (ends) {
      face([s1, d1], [s1, d0]);
      face([s0, d0], [s0, d1]);
    }
    if (top) this.quad(at(s0, d1, hi), at(s1, d1, hi), at(s1, d0, hi), at(s0, d0, hi), mat, rgb);
    if (under) this.quad(at(s0, d0, lo), at(s1, d0, lo), at(s1, d1, lo), at(s0, d1, lo), mat, rgb, { ao: [0.6, 0.6, 0.6, 0.6] });
    return this;
  }

  /**
   * Vertical face along the plan segment a-b that shows to the RIGHT of travel, from terrain + lo to terrain + hi; hi may be a pair of
   * heights, at a and at b. For a counter-clockwise outline walked in order that is the outside.
   * foot: height above the sea at which the face ends instead of terrain + lo; slack: metres the edges may leave the terrain; lean: metres that
   * its upper edge stands back from the line; round: see quad().
   */
  curtain(a, b, lo, hi, mat, rgb = WHITE, { ao = [0.75, 1], slack = 0, foot = null, lean = 0, round = 0 } = {}) {
    const [ha, hb] = typeof hi === 'number' ? [hi, hi] : hi;
    const cuts = [0, ...(slack ? this.land.bends(a, b, slack) : this.land.folds(a, b)), 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const back = [((b[1] - a[1]) * lean) / l, ((a[0] - b[0]) * lean) / l];
    const { terrainAt } = this.land;
    const at = (t) => {
      const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const [u, v] = [x + back[0], z + back[1]];
      return [[x, foot ?? terrainAt(x, z) + lo, z], [u, terrainAt(u, v) + ha + (hb - ha) * t, v]];
    };
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [[p, p1], [q, q1]] = [at(cuts[k]), at(cuts[k + 1])];
      this.quad(p, q, q1, p1, mat, rgb, { u0: l * cuts[k], ao: [ao[0], ao[0], ao[1], ao[1]], round });
    }
    return this;
  }

  /**
   * Narrow strip `below` metres under the joint a-b of two surfaces. It reaches `half` metres under both and is pointed at its ends, where
   * nothing may lie above it. line = heights of the joint above the terrain, [[t, height], ...] with t from 0 to 1.
   */
  hem(a, b, line, half, below, mat, rgb, ao) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const point = Math.min(0.5, POINT / l);
    const cuts = [0, ...[point, 1 - point, ...line.slice(1, -1).map(([t]) => t), ...this.land.bends(a, b, 0.001)].sort((p, q) => p - q), 1];
    const at = (t, side) => {
      const w = side * half * Math.min(1 / l, t / POINT, (1 - t) / POINT);
      const [x, z] = [a[0] + (b[0] - a[0]) * t + (a[1] - b[1]) * w, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) * w];
      const k = Math.max(1, line.findIndex((p) => p[0] >= t));
      const [[t0, h0], [t1, h1]] = [line[k - 1], line[k]];
      return [x, this.land.terrainAt(x, z) + h0 + ((h1 - h0) * (t - t0)) / (t1 - t0) - below, z];
    };
    let from = 0;
    for (const to of cuts) {
      if (to < 1 ? (to - from) * l < 0.002 || (1 - to) * l < 0.002 : to === from) continue;
      const [left, right] = [from > 0 ? [at(from, -1), at(from, 1)] : [at(0, 0)], to < 1 ? [at(to, 1), at(to, -1)] : [at(1, 0)]];
      this.flat([...left, ...right], mat, rgb, l * from, 0, [ao, ao, ao, ao]);
      from = to;
    }
  }

  /** Material number of the triangle in which colorAt() has just found a place. */
  get matHit() {
    return this.mat[this.idx[this.hit]];
  }

  /** Colour at a plan point among the triangles [from, to) that face up, blended between their corners: out[0..3]. False off them. */
  colorAt(from, to, x, z, out) {
    // Places asked for in turn lie close together, and so do the triangles of a street: search outwards from the last one.
    const start = this.hit >= from && this.hit < to ? this.hit : from;
    for (let up = start, down = start - 3; up < to || down >= from; up += 3, down -= 3) {
      if (up < to && this.colorIn(up, x, z, out)) return true;
      if (down >= from && this.colorIn(down, x, z, out)) return true;
    }
    return false;
  }

  colorIn(k, x, z, out) {
    const { pos, idx, col } = this;
    const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]];
    const ax = pos[a * 3] - x;
    const bx = pos[b * 3] - x;
    const cx = pos[c * 3] - x;
    if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) return false;
    const az = pos[a * 3 + 2] - z;
    const bz = pos[b * 3 + 2] - z;
    const cz = pos[c * 3 + 2] - z;
    const u = cx * bz - bx * cz;
    const v = ax * cz - cx * az;
    const w = bx * az - ax * bz;
    const all = u + v + w;
    if (all < 1e-9 || u < -1e-6 || v < -1e-6 || w < -1e-6) return false;
    for (let n = 0; n < 4; n++) out[n] = (col[a * 4 + n] * u + col[b * 4 + n] * v + col[c * 4 + n] * w) / all;
    this.hit = k;
    this.hitY = (pos[a * 3 + 1] * u + pos[b * 3 + 1] * v + pos[c * 3 + 1] * w) / all;
    return true;
  }

  append(mesh) {
    const base = this.n;
    const { positions: P, normals: N, uvs: U, colors: C, mats: M, indices: I } = mesh;
    for (let i = 0; i < M.length; i++) {
      this.vertex(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], U[i * 2], U[i * 2 + 1], C[i * 4], C[i * 4 + 1], C[i * 4 + 2], C[i * 4 + 3], M[i]);
    }
    for (let i = 0; i < I.length; i += 3) this.tri(base + I[i], base + I[i + 1], base + I[i + 2]);
    return this;
  }

  /** The finished mesh; the sheet cannot be drawn on afterwards. */
  build() {
    const { pos, nor, tex, col, mat, idx, n, t } = this;
    spare.push({ pos, nor, tex, col, mat, idx });
    this.pos = null;
    return {
      positions: pos.slice(0, n * 3),
      normals: nor.slice(0, n * 3),
      uvs: tex.slice(0, n * 2),
      colors: Uint8Array.from(col.subarray(0, n * 4)),
      mats: mat.slice(0, n),
      indices: idx.slice(0, t),
    };
  }
}

/** Twice the area of a plan triangle, positive when it is counter-clockwise seen from above. */
const turn = (p, q, r) => (r[0] - p[0]) * (q[1] - p[1]) - (q[0] - p[0]) * (r[1] - p[1]);

/** Where to begin a fan: at the corner with the widest angle, so that collinear corners do not make empty triangles. */
function widest(ring) {
  const n = ring.length;
  let best = 0;
  let top = -1;
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    const turn = (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (turn > top) {
      top = turn;
      best = i;
    }
  }
  return best;
}
