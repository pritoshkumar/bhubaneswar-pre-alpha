// A MeshBuilder with a second, typed store. Towers are tens of thousands of almost equal quads and must build within the time of a chunk,
// so stacked plan rings and repeated parts (crowns, niches) are written straight into typed arrays, without temporary objects.
import { matId } from '../../shared/materials.js';
import { MeshBuilder } from '../deps.js';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const byte = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
const stamps = new Map();

const grown = (old, size) => {
  const out = new old.constructor(size);
  out.set(old);
  return out;
};

/** Vertices and indices in typed arrays that grow by doubling. */
class Store {
  constructor() {
    this.count = 0; // vertices written
    this.used = 0; // indices written
    Object.assign(this, { P: new Float32Array(0), N: new Float32Array(0), T: new Float32Array(0), C: new Uint8Array(0), M: new Uint8Array(0), I: new Uint32Array(0) });
  }

  /** Makes sure that so many more vertices and indices fit. */
  room(vertices, indices) {
    if (this.count + vertices > this.M.length) {
      const size = Math.max(2 * this.M.length, this.count + vertices, 1024);
      this.P = grown(this.P, size * 3);
      this.N = grown(this.N, size * 3);
      this.T = grown(this.T, size * 2);
      this.C = grown(this.C, size * 4);
      this.M = grown(this.M, size);
    }
    if (this.used + indices > this.I.length) this.I = grown(this.I, Math.max(2 * this.I.length, this.used + indices, 2048));
  }
}

export class PieceBuilder extends MeshBuilder {
  constructor() {
    super();
    this.store = new Store();
  }

  /** Same result as skin() of the kit: rows = [{ ring: { pts, ao }, y, ao, mat, rgb }], a row colours the band above it. */
  bands(rows) {
    writeBands(this.store, rows, this.matrix ?? IDENTITY);
    return this;
  }

  /**
   * Part that is drawn once at unit size and then placed many times, scaled by k. key names the shape; draw(b) must not depend on
   * anything else. The stamped copy takes the current material and tint.
   */
  stamp(key, k, draw) {
    let mesh = stamps.get(key);
    if (!mesh) {
      const b = new PieceBuilder();
      b.use('flat');
      draw(b);
      mesh = b.build();
      stamps.set(key, mesh);
    }
    writeCopy(this.store, mesh, this.matrix ?? IDENTITY, k, this.mat, this.rgb);
    return this;
  }

  /** Same as MeshBuilder.quad, written out without temporary arrays: the kit's ornament is made of thousands of these. */
  quad(p0, p1, p2, p3, { u0 = 0, v0 = 0, ao } = {}) {
    const x0 = p0[0];
    const y0 = p0[1];
    const z0 = p0[2];
    const ex = p1[0] - x0;
    const ey = p1[1] - y0;
    const ez = p1[2] - z0;
    const dx = p2[0] - x0;
    const dy = p2[1] - y0;
    const dz = p2[2] - z0;
    const fx = p3[0] - x0;
    const fy = p3[1] - y0;
    const fz = p3[2] - z0;
    let nx = ey * dz - ez * dy;
    let ny = ez * dx - ex * dz;
    let nz = ex * dy - ey * dx;
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) {
      nx = dy * fz - dz * fy;
      ny = dz * fx - dx * fz;
      nz = dx * fy - dy * fx;
      l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    }
    nx /= l;
    ny /= l;
    nz /= l;
    const k = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
    const ux = ex / k;
    const uy = ey / k;
    const uz = ez / k;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    const c = this.vertex(x0, y0, z0, nx, ny, nz, u0, v0, ao ? Math.round(ao[0] * 255) : this.ao);
    this.vertex(p1[0], p1[1], p1[2], nx, ny, nz, u0 + k, v0, ao ? Math.round(ao[1] * 255) : this.ao);
    this.vertex(p2[0], p2[1], p2[2], nx, ny, nz, u0 + dx * ux + dy * uy + dz * uz, v0 + dx * vx + dy * vy + dz * vz, ao ? Math.round(ao[2] * 255) : this.ao);
    this.vertex(p3[0], p3[1], p3[2], nx, ny, nz, u0 + fx * ux + fy * uy + fz * uz, v0 + fx * vx + fy * vy + fz * vz, ao ? Math.round(ao[3] * 255) : this.ao);
    this.tri(c, c + 1, c + 2);
    return this.tri(c, c + 2, c + 3);
  }

  get triangleCount() {
    return (this.idx.length + this.store.used) / 3;
  }

  build() {
    const own = super.build();
    const s = this.store;
    if (!s.count) return own;
    const join = (typed, length, rest) => {
      const out = new typed.constructor(length + rest.length);
      out.set(typed.subarray(0, length));
      out.set(rest, length);
      return out;
    };
    const mesh = {
      positions: join(s.P, s.count * 3, own.positions),
      normals: join(s.N, s.count * 3, own.normals),
      uvs: join(s.T, s.count * 2, own.uvs),
      colors: join(s.C, s.count * 4, own.colors),
      mats: join(s.M, s.count, own.mats),
      indices: join(s.I, s.used, own.indices),
    };
    for (let i = s.used; i < mesh.indices.length; i++) mesh.indices[i] += s.count;
    return mesh;
  }
}

/** Copy of a mesh under a matrix without mirroring or uneven scale; texture metres grow with k. */
function writeCopy(out, src, m, k, mat, rgb) {
  const n = src.mats.length;
  out.room(n, src.indices.length);
  const { P, N, T, C, M, I } = out;
  const at = out.count;
  const [sp, sn, st, sc, si] = [src.positions, src.normals, src.uvs, src.colors, src.indices];
  const unit = 1 / (Math.hypot(m[0], m[1], m[2]) || 1);
  const [red, green, blue] = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
  for (let i = 0; i < n; i++) {
    const a = i * 3;
    const q = (at + i) * 3;
    const x = sp[a] * k;
    const y = sp[a + 1] * k;
    const z = sp[a + 2] * k;
    P[q] = m[0] * x + m[4] * y + m[8] * z + m[12];
    P[q + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    P[q + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    const nx = sn[a];
    const ny = sn[a + 1];
    const nz = sn[a + 2];
    N[q] = (m[0] * nx + m[4] * ny + m[8] * nz) * unit;
    N[q + 1] = (m[1] * nx + m[5] * ny + m[9] * nz) * unit;
    N[q + 2] = (m[2] * nx + m[6] * ny + m[10] * nz) * unit;
    T[(at + i) * 2] = st[i * 2] * k;
    T[(at + i) * 2 + 1] = st[i * 2 + 1] * k;
    const c = (at + i) * 4;
    C[c] = byte(sc[i * 4] * red);
    C[c + 1] = byte(sc[i * 4 + 1] * green);
    C[c + 2] = byte(sc[i * 4 + 2] * blue);
    C[c + 3] = sc[i * 4 + 3];
    M[at + i] = mat;
  }
  for (let i = 0; i < si.length; i++) I[out.used + i] = si[i] + at;
  out.count += n;
  out.used += si.length;
}

/** World positions of one row of ring points. */
function placeRow({ ring, y }, m, into) {
  for (let i = 0; i < ring.pts.length; i++) {
    const p = ring.pts[i];
    into[i * 3] = m[0] * p[0] + m[4] * y + m[8] * p[1] + m[12];
    into[i * 3 + 1] = m[1] * p[0] + m[5] * y + m[9] * p[1] + m[13];
    into[i * 3 + 2] = m[2] * p[0] + m[6] * y + m[10] * p[1] + m[14];
  }
}

function writeBands(out, rows, m) {
  const first = rows[0].ring.pts;
  const n = first.length;
  out.room((rows.length - 1) * n * 4, (rows.length - 1) * n * 6);
  const { P, N, T, C, M, I } = out;
  const along = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) along[i + 1] = along[i] + Math.hypot(first[(i + 1) % n][0] - first[i][0], first[(i + 1) % n][1] - first[i][1]);
  let A = new Float64Array(n * 3); // lower row
  let B = new Float64Array(n * 3); // upper row
  placeRow(rows[0], m, A);
  let v = out.count;
  let t = out.used;
  for (let r = 0; r + 1 < rows.length; r++) {
    const lo = rows[r];
    placeRow(rows[r + 1], m, B);
    const mat = typeof lo.mat === 'number' ? lo.mat : matId(lo.mat);
    const rgb = lo.rgb ?? [255, 255, 255];
    const red = byte(rgb[0]);
    const green = byte(rgb[1]);
    const blue = byte(rgb[2]);
    const light0 = (lo.ao ?? 1) * 255;
    const light1 = (rows[r + 1].ao ?? 1) * 255;
    const ao = lo.ring.ao;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      const a = i * 3;
      const b = j * 3;
      // Corners: a and b below, c above b, d above a. Edges from a: e to b, h to c, f to d.
      const ax = A[a];
      const ay = A[a + 1];
      const az = A[a + 2];
      const ex = A[b] - ax;
      const ey = A[b + 1] - ay;
      const ez = A[b + 2] - az;
      const hx = B[b] - ax;
      const hy = B[b + 1] - ay;
      const hz = B[b + 2] - az;
      const fx = B[a] - ax;
      const fy = B[a + 1] - ay;
      const fz = B[a + 2] - az;
      const bottom = Math.sqrt(ex * ex + ey * ey + ez * ez);
      const tx = hx - fx;
      const ty = hy - fy;
      const tz = hz - fz;
      const top = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (bottom < 1e-3 && top < 1e-3) continue;
      const left = Math.sqrt(fx * fx + fy * fy + fz * fz);
      const right = Math.sqrt((hx - ex) * (hx - ex) + (hy - ey) * (hy - ey) + (hz - ez) * (hz - ez));
      if (left + right < 2e-3) continue;
      let nx = ey * hz - ez * hy;
      let ny = ez * hx - ex * hz;
      let nz = ex * hy - ey * hx;
      let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l < 1e-12) {
        nx = hy * fz - hz * fy;
        ny = hz * fx - hx * fz;
        nz = hx * fy - hy * fx;
        l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      }
      nx /= l;
      ny /= l;
      nz /= l;
      // u runs along the longer horizontal edge, w up the face.
      const flat = bottom > 1e-6;
      const ux = flat ? ex / bottom : tx / top;
      const uy = flat ? ey / bottom : ty / top;
      const uz = flat ? ez / bottom : tz / top;
      const wx = ny * uz - nz * uy;
      const wy = nz * ux - nx * uz;
      const wz = nx * uy - ny * ux;
      const p = v * 3;
      P[p] = ax;
      P[p + 1] = ay;
      P[p + 2] = az;
      P[p + 3] = A[b];
      P[p + 4] = A[b + 1];
      P[p + 5] = A[b + 2];
      P[p + 6] = B[b];
      P[p + 7] = B[b + 1];
      P[p + 8] = B[b + 2];
      P[p + 9] = B[a];
      P[p + 10] = B[a + 1];
      P[p + 11] = B[a + 2];
      for (let q = p; q < p + 12; q += 3) {
        N[q] = nx;
        N[q + 1] = ny;
        N[q + 2] = nz;
      }
      const u = along[i];
      const y = lo.y;
      const s = v * 2;
      T[s] = u;
      T[s + 1] = y;
      T[s + 2] = u + ex * ux + ey * uy + ez * uz;
      T[s + 3] = y + ex * wx + ey * wy + ez * wz;
      T[s + 4] = u + hx * ux + hy * uy + hz * uz;
      T[s + 5] = y + hx * wx + hy * wy + hz * wz;
      T[s + 6] = u + fx * ux + fy * uy + fz * uz;
      T[s + 7] = y + fx * wx + fy * wy + fz * wz;
      const c = v * 4;
      for (let q = c; q < c + 16; q += 4) {
        C[q] = red;
        C[q + 1] = green;
        C[q + 2] = blue;
      }
      C[c + 3] = byte(ao[i] * light0);
      C[c + 7] = byte(ao[j] * light0);
      C[c + 11] = byte(ao[j] * light1);
      C[c + 15] = byte(ao[i] * light1);
      M[v] = mat;
      M[v + 1] = mat;
      M[v + 2] = mat;
      M[v + 3] = mat;
      I[t] = v;
      I[t + 1] = v + 1;
      I[t + 2] = v + 2;
      I[t + 3] = v;
      I[t + 4] = v + 2;
      I[t + 5] = v + 3;
      v += 4;
      t += 6;
    }
    const swap = A;
    A = B;
    B = swap;
  }
  out.count = v;
  out.used = t;
}
