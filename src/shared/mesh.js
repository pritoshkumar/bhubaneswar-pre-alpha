// Renderer-independent geometry. Every content module produces MeshData; only src/render turns it into GPU buffers.
//
// MeshData = {
//   positions: Float32Array(3n), normals: Float32Array(3n), uvs: Float32Array(2n)  (METRES, see materials.js),
//   colors: Uint8Array(4n)  r, g, b = sRGB paint/tint multiplier, a = baked ambient occlusion (255 = open),
//   mats: Uint8Array(n)     material id, constant within a triangle,
//   indices: Uint32Array(3t) counter-clockwise seen from outside,
//   texture?: string        only for the 'sign' and 'foliage' buckets
// }
import { matId, MATERIALS } from './materials.js';
import { toCCW, triangulate } from './poly.js';

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** Column-major 4x4: translate * rotateY(yaw) * scale. yaw is counter-clockwise seen from above; yaw 0 keeps -z (north) forward. */
export function trs(x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}

export function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

/** Rotation about an arbitrary unit axis through the origin. */
export function rotation(ax, ay, az, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    t * ax * ax + c, t * ax * ay + s * az, t * ax * az - s * ay, 0,
    t * ax * ay - s * az, t * ay * ay + c, t * ay * az + s * ax, 0,
    t * ax * az + s * ay, t * ay * az - s * ax, t * az * az + c, 0,
    0, 0, 0, 1,
  ];
}

export function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function quadNormal(p0, p1, p2, p3) {
  const diagonal = sub(p2, p0);
  const n = cross(sub(p1, p0), diagonal);
  return unit(len(n) < 1e-12 ? cross(diagonal, sub(p3, p0)) : n);
}

export class MeshBuilder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.m = [];
    this.idx = [];
    this.mat = matId('flat');
    this.rgb = [255, 255, 255];
    this.ao = 255;
    this.matrix = null;
    this.cofactors = null; // for the normals, of the matrix below
    this.cofactorsOf = null;
    this.stack = [];
    this.texture = undefined;
  }

  get vertexCount() {
    return this.m.length;
  }

  get triangleCount() {
    return this.idx.length / 3;
  }

  /** Current material, sRGB tint and ambient occlusion (0..1) for the vertices that follow. */
  use(name, rgb = [255, 255, 255], ao = 1) {
    this.mat = typeof name === 'number' ? name : matId(name);
    this.rgb = rgb;
    this.ao = Math.round(Math.min(1, Math.max(0, ao)) * 255);
    return this;
  }

  /** Run fn with an extra local transform (column-major 4x4). */
  at(matrix, fn) {
    this.stack.push(this.matrix);
    this.matrix = this.matrix ? multiply(this.matrix, matrix) : matrix;
    try {
      fn(this);
    } finally {
      this.matrix = this.stack.pop();
    }
    return this;
  }

  vertex(x, y, z, nx, ny, nz, u, v, ao = this.ao) {
    this.place(x, y, z, nx, ny, nz);
    this.uv.push(u, v);
    this.c.push(this.rgb[0], this.rgb[1], this.rgb[2], ao);
    this.m.push(this.mat);
    return this.m.length - 1;
  }

  /** Position and normal of a vertex, under the transform in force. */
  place(x, y, z, nx, ny, nz) {
    const m = this.matrix;
    if (m) {
      const px = m[0] * x + m[4] * y + m[8] * z + m[12];
      const py = m[1] * x + m[5] * y + m[9] * z + m[13];
      const pz = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (m !== this.cofactorsOf) {
        this.cofactors = cofactors(m);
        this.cofactorsOf = m;
      }
      const k = this.cofactors;
      let qx = k[0] * nx + k[3] * ny + k[6] * nz;
      let qy = k[1] * nx + k[4] * ny + k[7] * nz;
      let qz = k[2] * nx + k[5] * ny + k[8] * nz;
      const s = k[9] / (Math.sqrt(qx * qx + qy * qy + qz * qz) || 1);
      qx *= s;
      qy *= s;
      qz *= s;
      this.p.push(px, py, pz);
      this.n.push(qx, qy, qz);
    } else {
      this.p.push(x, y, z);
      this.n.push(nx, ny, nz);
    }
  }

  tri(a, b, c) {
    if (this.matrix && det3(this.matrix) < 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
    return this;
  }

  /** Flat quad p0..p3 counter-clockwise seen from outside. UVs in metres from p0 along p0->p1 (u) and p0->p3 (v). */
  quad(p0, p1, p2, p3, { u0 = 0, v0 = 0, ao } = {}) {
    const n = quadNormal(p0, p1, p2, p3);
    const eu = unit(sub(p1, p0));
    const ev = cross(n, eu);
    const put = (p, k) => {
      const d = sub(p, p0);
      const u = d[0] * eu[0] + d[1] * eu[1] + d[2] * eu[2];
      const v = d[0] * ev[0] + d[1] * ev[1] + d[2] * ev[2];
      const shade = ao ? Math.round(ao[k] * 255) : this.ao;
      return this.vertex(p[0], p[1], p[2], n[0], n[1], n[2], u0 + u, v0 + v, shade);
    };
    const a = put(p0, 0);
    const b = put(p1, 1);
    const c = put(p2, 2);
    const d = put(p3, 3);
    this.tri(a, b, c);
    return this.tri(a, c, d);
  }

  /** Flat triangle, counter-clockwise seen from outside. */
  face(p0, p1, p2) {
    const n = unit(cross(sub(p1, p0), sub(p2, p0)));
    const eu = unit(sub(p1, p0));
    const ev = cross(n, eu);
    const put = (p) => {
      const d = sub(p, p0);
      return this.vertex(p[0], p[1], p[2], n[0], n[1], n[2], d[0] * eu[0] + d[1] * eu[1] + d[2] * eu[2], d[0] * ev[0] + d[1] * ev[1] + d[2] * ev[2]);
    };
    return this.tri(put(p0), put(p1), put(p2));
  }

  /** Axis-aligned box. skip: any of 'top','bottom','north','south','east','west'. */
  box(x0, y0, z0, x1, y1, z1, skip = []) {
    const s = new Set(skip);
    if (!s.has('south')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], { u0: x0, v0: y0 });
    if (!s.has('north')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], { u0: -x1, v0: y0 });
    if (!s.has('east')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], { u0: -z1, v0: y0 });
    if (!s.has('west')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], { u0: z0, v0: y0 });
    if (!s.has('top')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], { u0: x0, v0: -z1 });
    if (!s.has('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], { u0: x0, v0: z0 });
    return this;
  }

  /** Box by centre of its base and full sizes. */
  boxAt(cx, y0, cz, sx, sy, sz, skip) {
    return this.box(cx - sx / 2, y0, cz - sz / 2, cx + sx / 2, y0 + sy, cz + sz / 2, skip);
  }

  /** Horizontal or height-field polygon. y: number or (x, z) => number. up=false flips it to face down. UV = plan metres. */
  cap(ring, holes, y, { up = true } = {}) {
    const { points, indices } = triangulate(ring, holes ?? []);
    const h = typeof y === 'function' ? y : () => y;
    const base = points.map(([x, z]) => {
      const hy = h(x, z);
      let nx = 0;
      let ny = 1;
      let nz = 0;
      if (typeof y === 'function') {
        const e = 0.25;
        nx = -(h(x + e, z) - h(x - e, z)) / (2 * e);
        nz = -(h(x, z + e) - h(x, z - e)) / (2 * e);
        const l = Math.hypot(nx, 1, nz);
        nx /= l;
        nz /= l;
        ny = 1 / l;
      }
      return up ? this.vertex(x, hy, z, nx, ny, nz, x, -z) : this.vertex(x, hy, z, -nx, -ny, -nz, x, z);
    });
    for (let i = 0; i < indices.length; i += 3) {
      if (up) this.tri(base[indices[i]], base[indices[i + 1]], base[indices[i + 2]]);
      else this.tri(base[indices[i]], base[indices[i + 2]], base[indices[i + 1]]);
    }
    return this;
  }

  /** Vertical walls around a plan ring from y0 to y1 (numbers or per-point functions), facing out. u runs along the perimeter. */
  walls(ringIn, y0, y1, { inward = false, skipEdges } = {}) {
    const ring = toCCW(ringIn);
    const lo = typeof y0 === 'function' ? y0 : () => y0;
    const hi = typeof y1 === 'function' ? y1 : () => y1;
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!skipEdges?.has(i)) {
        const A = [a[0], lo(...a), a[1]];
        const B = [b[0], lo(...b), b[1]];
        const C = [b[0], hi(...b), b[1]];
        const D = [a[0], hi(...a), a[1]];
        if (inward) this.quad(B, A, D, C, { u0: -u - l, v0: A[1] });
        else this.quad(A, B, C, D, { u0: u, v0: A[1] });
      }
      u += l;
    }
    return this;
  }

  /** Extruded ring: walls plus top (and optionally bottom). */
  prism(ring, y0, y1, { holes, top = true, bottom = false } = {}) {
    this.walls(ring, y0, y1);
    for (const h of holes ?? []) this.walls(h, y0, y1, { inward: true });
    if (top) this.cap(ring, holes, y1);
    if (bottom) this.cap(ring, holes, y0, { up: false });
    return this;
  }

  /** Surface of revolution about the vertical axis through (x, z). profile: [[r, y], ...] from bottom to top. */
  lathe(x, z, profile, segments = 16, { smooth = true } = {}) {
    const rings = [];
    let v = 0;
    for (let i = 0; i < profile.length; i++) {
      if (i) v += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
      rings.push({ r: profile[i][0], y: profile[i][1], v });
    }
    const slope = (i, j) => {
      const dr = rings[j].r - rings[i].r;
      const dy = rings[j].y - rings[i].y;
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l]; // outward radial part, vertical part
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      const flat = slope(i, i + 1);
      const mix = (a, b) => {
        const s = [a[0] + b[0], a[1] + b[1]];
        const l = Math.hypot(s[0], s[1]) || 1;
        return [s[0] / l, s[1] / l];
      };
      const n0 = smooth && i > 0 ? mix(flat, slope(i - 1, i)) : flat;
      const n1 = smooth && i + 2 < rings.length ? mix(flat, slope(i + 1, i + 2)) : flat;
      const row = (ring, n) => {
        const ids = [];
        for (let k = 0; k <= segments; k++) {
          const t = (k / segments) * Math.PI * 2;
          const cx = Math.cos(t);
          const cz = -Math.sin(t);
          ids.push(this.vertex(x + cx * ring.r, ring.y, z + cz * ring.r, cx * n[0], n[1], cz * n[0], t * Math.max(ring.r, 0.05), ring.v));
        }
        return ids;
      };
      const lo = row(rings[i], n0);
      const hi = row(rings[i + 1], n1);
      for (let k = 0; k < segments; k++) {
        if (rings[i].r > 1e-9) this.tri(lo[k], lo[k + 1], hi[k + 1]);
        if (rings[i + 1].r > 1e-9) this.tri(lo[k], hi[k + 1], hi[k]);
      }
    }
    return this;
  }

  cylinder(x, z, r, y0, y1, segments = 12, { rTop = r, top = true, bottom = false } = {}) {
    this.lathe(x, z, [[r, y0], [rTop, y1]], segments);
    if (top && rTop > 0) this.lathe(x, z, [[rTop, y1], [0, y1]], segments);
    if (bottom && r > 0) this.lathe(x, z, [[0, y0], [r, y0]], segments);
    return this;
  }

  /** Round tube along 3D points. */
  tube(points, r, segments = 6, { caps = true } = {}) {
    const rad = typeof r === 'function' ? r : () => r;
    const rows = [];
    let v = 0;
    let side = null;
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = unit(sub(b, a));
      if (i) v += len(sub(points[i], points[i - 1]));
      let s = side ?? (Math.abs(d[1]) < 0.9 ? cross([0, 1, 0], d) : cross([1, 0, 0], d));
      const k = s[0] * d[0] + s[1] * d[1] + s[2] * d[2];
      s = unit([s[0] - d[0] * k, s[1] - d[1] * k, s[2] - d[2] * k]);
      side = s;
      const w = cross(d, s);
      const rr = rad(points.length > 1 ? i / (points.length - 1) : 0);
      const ids = [];
      for (let j = 0; j <= segments; j++) {
        const t = (j / segments) * Math.PI * 2;
        const c = Math.cos(t);
        const e = Math.sin(t);
        const n = [s[0] * c + w[0] * e, s[1] * c + w[1] * e, s[2] * c + w[2] * e];
        const p = points[i];
        ids.push(this.vertex(p[0] + n[0] * rr, p[1] + n[1] * rr, p[2] + n[2] * rr, n[0], n[1], n[2], t * rr, v));
      }
      rows.push({ ids, d });
    }
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j < segments; j++) {
        const a = rows[i].ids;
        const b = rows[i + 1].ids;
        this.tri(a[j], a[j + 1], b[j + 1]);
        this.tri(a[j], b[j + 1], b[j]);
      }
    }
    if (caps) {
      const end = (i, sign) => {
        const p = points[i];
        const d = rows[i].d;
        const c = this.vertex(p[0], p[1], p[2], d[0] * sign, d[1] * sign, d[2] * sign, 0, 0);
        const rim = rows[i].ids.map((id) => {
          const q = id * 3;
          const save = this.matrix;
          this.matrix = null;
          const nn = save ? this.n.slice(c * 3, c * 3 + 3) : [d[0] * sign, d[1] * sign, d[2] * sign];
          const out = this.vertex(this.p[q], this.p[q + 1], this.p[q + 2], nn[0], nn[1], nn[2], this.uv[id * 2], 0);
          this.matrix = save;
          return out;
        });
        for (let j = 0; j < segments; j++) {
          if (sign > 0) this.tri(c, rim[j], rim[j + 1]);
          else this.tri(c, rim[j + 1], rim[j]);
        }
      };
      end(0, -1);
      end(points.length - 1, 1);
    }
    return this;
  }

  /** Ellipsoid centred at (x, y, z). */
  ellipsoid(x, y, z, rx, ry, rz, segments = 12, rings = 8) {
    const rows = [];
    for (let i = 0; i <= rings; i++) {
      const phi = -Math.PI / 2 + (i / rings) * Math.PI;
      const ids = [];
      for (let k = 0; k <= segments; k++) {
        const t = (k / segments) * Math.PI * 2;
        const c = Math.cos(phi) * Math.cos(t);
        const s = Math.sin(phi);
        const e = -Math.cos(phi) * Math.sin(t);
        const n = unit([c / rx, s / ry, e / rz]);
        ids.push(this.vertex(x + c * rx, y + s * ry, z + e * rz, n[0], n[1], n[2], t * rx, phi * ry));
      }
      rows.push(ids);
    }
    for (let i = 0; i < rings; i++) {
      for (let k = 0; k < segments; k++) {
        if (i > 0) this.tri(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1]);
        if (i < rings - 1) this.tri(rows[i][k], rows[i + 1][k + 1], rows[i + 1][k]);
      }
    }
    return this;
  }

  /**
   * Skin between successive closed plan rings: rings = [{ ring: [[x, z], ...] CCW, y }, ...] with equal point counts.
   * crease (radians): plan corners sharper than this keep a hard edge. Used for towers whose plan shrinks with height.
   */
  loft(rings, { crease = 0.35 } = {}) {
    const count = rings[0].ring.length;
    const u = [0];
    for (let i = 1; i <= count; i++) {
      const a = rings[0].ring[i - 1];
      const b = rings[0].ring[i % count];
      u.push(u[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const pos = (r, i) => {
      const p = rings[r].ring[i % count];
      return [p[0], rings[r].y, p[1]];
    };
    let v = 0;
    const vs = [0];
    for (let r = 1; r < rings.length; r++) {
      v += Math.max(1e-4, len(sub(pos(r, 0), pos(r - 1, 0))));
      vs.push(v);
    }
    const quadNormal = (r, i) => unit(cross(sub(pos(r, i + 1), pos(r, i)), sub(pos(r + 1, i), pos(r, i))));
    for (let i = 0; i < count; i++) {
      for (let r = 0; r + 1 < rings.length; r++) {
        const base = quadNormal(r, i);
        const corner = (rr, ii) => {
          // average the neighbouring facets that are close enough in direction
          const acc = [...base];
          for (const [dr, di] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const r2 = rr === r ? r + Math.min(0, dr) : r + Math.max(0, dr);
            const i2 = ii === i ? i + Math.min(0, di) : i + Math.max(0, di);
            if ((r2 === r && i2 === i) || r2 < 0 || r2 + 1 >= rings.length) continue;
            const n = quadNormal(r2, (i2 + count) % count);
            const d = n[0] * base[0] + n[1] * base[1] + n[2] * base[2];
            if (d > Math.cos(crease)) {
              acc[0] += n[0];
              acc[1] += n[1];
              acc[2] += n[2];
            }
          }
          return unit(acc);
        };
        const put = (rr, ii) => {
          const p = pos(rr, ii);
          const n = corner(rr, ii);
          return this.vertex(p[0], p[1], p[2], n[0], n[1], n[2], u[ii], vs[rr]);
        };
        const a = put(r, i);
        const b = put(r, i + 1);
        const c = put(r + 1, i + 1);
        const d = put(r + 1, i);
        this.tri(a, b, c);
        this.tri(a, c, d);
      }
    }
    return this;
  }

  /** Append finished MeshData, transformed by the current matrix; tint multiplies its colours. */
  append(mesh, tint) {
    const base = this.vertexCount;
    const count = mesh.mats.length;
    const keep = [this.mat, this.rgb, this.ao];
    for (let i = 0; i < count; i++) {
      this.mat = mesh.mats[i];
      this.rgb = tint
        ? [(mesh.colors[i * 4] * tint[0]) / 255, (mesh.colors[i * 4 + 1] * tint[1]) / 255, (mesh.colors[i * 4 + 2] * tint[2]) / 255]
        : [mesh.colors[i * 4], mesh.colors[i * 4 + 1], mesh.colors[i * 4 + 2]];
      this.vertex(
        mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2],
        mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2],
        mesh.uvs[i * 2], mesh.uvs[i * 2 + 1], mesh.colors[i * 4 + 3],
      );
    }
    [this.mat, this.rgb, this.ao] = keep;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      this.tri(base + mesh.indices[i], base + mesh.indices[i + 1], base + mesh.indices[i + 2]);
    }
    return this;
  }

  build() {
    // new XArray(list) is several times faster than XArray.from(list).
    const mesh = {
      positions: new Float32Array(this.p),
      normals: new Float32Array(this.n),
      uvs: new Float32Array(this.uv),
      // A plain byte array wraps round: 256 would be 0 and -20 would be 236.
      colors: new Uint8Array(new Uint8ClampedArray(this.c).buffer),
      mats: new Uint8Array(this.m),
      indices: new Uint32Array(this.idx),
    };
    if (this.texture !== undefined) mesh.texture = this.texture;
    return mesh;
  }
}

/** Takes the same calls and keeps positions and normals only: for the frames of an animated body, whose faces and colours never change. */
export class PoseBuilder extends MeshBuilder {
  get vertexCount() {
    return this.p.length / 3;
  }

  vertex(x, y, z, nx, ny, nz) {
    this.place(x, y, z, nx, ny, nz);
    return this.p.length / 3 - 1;
  }

  tri() {
    return this;
  }

  quad(...corners) {
    const n = quadNormal(...corners);
    for (const p of corners.slice(0, 4)) this.place(p[0], p[1], p[2], n[0], n[1], n[2]);
    return this;
  }

  build() {
    return { positions: new Float32Array(this.p), normals: new Float32Array(this.n) };
  }
}

/** What turns normals with a matrix: the inverse transpose up to a positive scale, column by column, and last the sign for mirrored parts. */
function cofactors(m) {
  const a = m[5] * m[10] - m[9] * m[6];
  const b = m[8] * m[6] - m[4] * m[10];
  const c = m[4] * m[9] - m[8] * m[5];
  const det = m[0] * a + m[1] * b + m[2] * c;
  return [
    a, b, c,
    m[9] * m[2] - m[1] * m[10], m[0] * m[10] - m[8] * m[2], m[8] * m[1] - m[0] * m[9],
    m[1] * m[6] - m[5] * m[2], m[4] * m[2] - m[0] * m[6], m[0] * m[5] - m[4] * m[1],
    det < 0 ? -1 : 1,
  ];
}

const det3 = (m) =>
  m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/** Concatenate MeshData objects (all in the same space, all with the same texture key). */
export function mergeMeshes(meshes) {
  const list = meshes.filter((m) => m && m.indices.length);
  const total = list.reduce((s, m) => s + m.mats.length, 0);
  const tris = list.reduce((s, m) => s + m.indices.length, 0);
  const out = {
    positions: new Float32Array(total * 3),
    normals: new Float32Array(total * 3),
    uvs: new Float32Array(total * 2),
    colors: new Uint8Array(total * 4),
    mats: new Uint8Array(total),
    indices: new Uint32Array(tris),
  };
  let v = 0;
  let t = 0;
  for (const m of list) {
    out.positions.set(m.positions, v * 3);
    out.normals.set(m.normals, v * 3);
    out.uvs.set(m.uvs, v * 2);
    out.colors.set(m.colors, v * 4);
    out.mats.set(m.mats, v);
    for (let i = 0; i < m.indices.length; i++) out.indices[t + i] = m.indices[i] + v;
    v += m.mats.length;
    t += m.indices.length;
    if (m.texture !== undefined) out.texture = m.texture;
  }
  return out;
}

export function meshBounds(mesh) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i++) {
    const a = i % 3;
    const v = mesh.positions[i];
    if (v < min[a]) min[a] = v;
    if (v > max[a]) max[a] = v;
  }
  return { min, max };
}

/** Problems a renderer would choke on or show as holes. An empty list means the mesh is technically sound. */
export function checkMesh(mesh, { maxDegenerate = 0.02, maxFlipped = 0.002 } = {}) {
  const issues = [];
  const n = mesh.mats.length;
  if (mesh.positions.length !== n * 3) issues.push('positions length');
  if (mesh.normals.length !== n * 3) issues.push('normals length');
  if (mesh.uvs.length !== n * 2) issues.push('uvs length');
  if (mesh.colors.length !== n * 4) issues.push('colors length');
  if (mesh.indices.length % 3) issues.push('indices not a multiple of 3');
  for (const key of ['positions', 'normals', 'uvs']) {
    if (mesh[key].some((v) => !Number.isFinite(v))) issues.push(`${key} contain NaN or Infinity`);
  }
  if (mesh.mats.some((m) => m >= MATERIALS.length)) issues.push('unknown material id');
  if (mesh.indices.some((i) => i >= n)) {
    issues.push('index out of range');
    return issues;
  }
  let badNormals = 0;
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]);
    if (Math.abs(l - 1) > 0.01) badNormals++;
  }
  if (badNormals) issues.push(`${badNormals} normals are not unit length`);
  let degenerate = 0;
  let flipped = 0;
  let mixed = 0;
  const P = mesh.positions;
  const N = mesh.normals;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    if (mesh.mats[a] !== mesh.mats[b] || mesh.mats[a] !== mesh.mats[c]) mixed++;
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
    const e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const g = cross(e1, e2);
    const l = len(g);
    if (l < 1e-9) {
      degenerate++;
      continue;
    }
    const s = [0, 1, 2].map((k) => N[a * 3 + k] + N[b * 3 + k] + N[c * 3 + k]);
    if ((g[0] * s[0] + g[1] * s[1] + g[2] * s[2]) / (l * (len(s) || 1)) < -0.05) flipped++;
  }
  const t = mesh.indices.length / 3 || 1;
  if (mixed) issues.push(`${mixed} triangles mix materials`);
  if (degenerate / t > maxDegenerate) issues.push(`${degenerate} of ${t} triangles are degenerate`);
  if (flipped / t > maxFlipped) issues.push(`${flipped} of ${t} triangles face against their normals`);
  return issues;
}
