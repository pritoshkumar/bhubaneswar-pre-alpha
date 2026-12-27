// Turns MeshData (contract section 4) into compact, transferable vertex buffers. Runs in the workers.
//
// Vertex, 24 bytes. All integer attributes are normalised and four components wide: those are the formats Direct3D reads natively,
// anything else is converted on the CPU by the browser's GL layer.
//   pos  Int16 x4   (p - origin) / step, w = tint slot of a body vertex (0 = none)
//   nor  Int8 x4    unit normal * 127, w = material id; foliage: layer of the leaf card instead, 127 = the opaque white one
//   uv   Float32 x2 metres, exactly as authored
//   col  Uint8 x4   sRGB tint, a = baked ambient occlusion
//
// step is a power of two and origins are whole metres, so all meshes with the same step lie on one grid across the whole town and
// shared borders of neighbouring chunks stay closed.
import { MATERIALS } from '../../shared/materials.js';

export const VERTEX_BYTES = 24;
export const MAX_VERTICES = 65535; // 16-bit indices; index 65535 itself is the restart marker of WebGL 2
const Q = 32767;
const FINEST = 1 / 512; // about 2 mm, reaches 64 m from the origin
/** Beyond the last leaf card; an array texture answers with its last layer, which is opaque and white (worker-core.js). */
export const PLAIN_LAYER = 127;

// Lamps are ordinary surfaces that glow at night; they do not need draw calls of their own.
const BUCKET = MATERIALS.map((m) => (m.bucket === 'lamp' ? 'solid' : m.bucket));
const IS_SOLID = Uint8Array.from(BUCKET, (b) => (b === 'solid' ? 1 : 0));
/** Waters that lie flat, each at its own height. A mirror picture belongs to one height, so each height is a piece of its own. */
const STILL_WATER = new Set(['tank', 'pond']);

/** Buffers that grow and are used again for the next job, so a worker does not produce garbage. */
class Scratch {
  constructor() {
    this.v = 0;
    this.i = 0;
    this.pos = new Float32Array(3 * 4096);
    this.nor = new Int8Array(4 * 4096);
    this.uv = new Float32Array(2 * 4096);
    this.col = new Uint8Array(4 * 4096);
    this.slot = new Uint8Array(4096);
    this.index = new Uint32Array(3 * 4096);
  }

  reserve(v, i) {
    const grow = (a, need, Type) => {
      if (a.length >= need) return a;
      const bigger = new Type(Math.max(need, a.length * 2));
      bigger.set(a);
      return bigger;
    };
    this.pos = grow(this.pos, (this.v + v) * 3, Float32Array);
    this.nor = grow(this.nor, (this.v + v) * 4, Int8Array);
    this.uv = grow(this.uv, (this.v + v) * 2, Float32Array);
    this.col = grow(this.col, (this.v + v) * 4, Uint8Array);
    this.slot = grow(this.slot, this.v + v, Uint8Array);
    this.index = grow(this.index, this.i + i, Uint32Array);
  }
}

const spares = [];

/** One growing output mesh: everything in one bucket with one texture. */
class Sink {
  constructor(bucket, texture) {
    this.bucket = bucket;
    this.texture = texture;
    this.layer = -1; // replaces the material id when not negative
    this.plain = false; // vertices take the mean colour of their material with them
    this.s = spares.pop() ?? new Scratch();
    this.s.v = 0;
    this.s.i = 0;
    this.pieces = [];
    this.marks = []; // [mark, first index of this piece] for index ranges
  }

  vertex(mesh, k) {
    const s = this.s;
    const v = s.v++;
    const p = mesh.positions;
    const n = mesh.normals;
    s.pos[v * 3] = p[k * 3];
    s.pos[v * 3 + 1] = p[k * 3 + 1];
    s.pos[v * 3 + 2] = p[k * 3 + 2];
    s.nor[v * 4] = Math.round(n[k * 3] * 127);
    s.nor[v * 4 + 1] = Math.round(n[k * 3 + 1] * 127);
    s.nor[v * 4 + 2] = Math.round(n[k * 3 + 2] * 127);
    s.nor[v * 4 + 3] = this.layer < 0 ? mesh.mats[k] : this.layer;
    s.uv[v * 2] = mesh.uvs[k * 2];
    s.uv[v * 2 + 1] = mesh.uvs[k * 2 + 1];
    s.col[v * 4] = mesh.colors[k * 4];
    s.col[v * 4 + 1] = mesh.colors[k * 4 + 1];
    s.col[v * 4 + 2] = mesh.colors[k * 4 + 2];
    s.col[v * 4 + 3] = mesh.colors[k * 4 + 3];
    s.slot[v] = mesh.slots ? mesh.slots[k] : 0;
    if (this.plain) for (let q = 0; q < 3; q++) s.col[v * 4 + q] = Math.round((s.col[v * 4 + q] * MATERIALS[mesh.mats[k]].color[q]) / 255);
    return v;
  }

  /** Start of a new index range (a chunk inside a tile). */
  mark(id) {
    this.current = id;
    this.marks.push({ id, start: this.s.i });
  }

  flush() {
    const { s } = this;
    if (s.i) this.pieces.push(finish(this, s));
    s.v = 0;
    s.i = 0;
    this.marks = this.current === undefined ? [] : [{ id: this.current, start: 0 }];
  }

  close(step) {
    this.step = step;
    this.flush();
    spares.push(this.s);
    this.s = null;
    return this.pieces;
  }

  /** Largest coordinate, for models that keep their own origin. */
  span() {
    let most = 0;
    const { pos, v } = this.s;
    for (let k = 0; k < v * 3; k++) most = Math.max(most, Math.abs(pos[k]));
    return most;
  }
}

const stepFor = (span, start) => {
  let step = start;
  while (span > step * Q) step *= 2;
  return step;
};

function finish(sink, s) {
  const n = s.v;
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) {
    const x = s.pos[k * 3];
    const y = s.pos[k * 3 + 1];
    const z = s.pos[k * 3 + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const origin = sink.step ? [0, 0, 0] : [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2), Math.round((z0 + z1) / 2)];
  const span = Math.max(Math.abs(x0 - origin[0]), Math.abs(x1 - origin[0]), Math.abs(y0 - origin[1]), Math.abs(y1 - origin[1]), Math.abs(z0 - origin[2]), Math.abs(z1 - origin[2]));
  const step = sink.step || stepFor(span, FINEST);

  const pos = new Int16Array(n * 4);
  const inv = 1 / step;
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  let r2 = 0;
  for (let k = 0; k < n; k++) {
    const x = s.pos[k * 3];
    const y = s.pos[k * 3 + 1];
    const z = s.pos[k * 3 + 2];
    pos[k * 4] = Math.round((x - origin[0]) * inv);
    pos[k * 4 + 1] = Math.round((y - origin[1]) * inv);
    pos[k * 4 + 2] = Math.round((z - origin[2]) * inv);
    pos[k * 4 + 3] = s.slot[k];
    const d = (x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2;
    if (d > r2) r2 = d;
  }
  const index = (n <= MAX_VERTICES ? Uint16Array : Uint32Array).from(s.index.subarray(0, s.i));
  const piece = {
    bucket: sink.bucket,
    texture: sink.texture,
    origin,
    scale: step * Q, // position = origin + scale * (normalised attribute)
    vertices: n,
    triangles: s.i / 3,
    pos,
    nor: s.nor.slice(0, n * 4),
    uv: s.uv.slice(0, n * 2),
    col: s.col.slice(0, n * 4),
    index,
    box: [x0, y0, z0, x1, y1, z1],
    sphere: [c[0], c[1], c[2], Math.sqrt(r2) + step],
  };
  if (sink.marks.length) piece.ranges = rangesOf(sink.marks, s.i);
  return piece;
}

function rangesOf(marks, end) {
  const out = new Uint32Array(32);
  marks.forEach(({ id, start }, i) => {
    out[id * 2] = start;
    out[id * 2 + 1] = (marks[i + 1]?.start ?? end) - start;
  });
  return out;
}

let remap = new Int32Array(65536);

/** Triangles (positions of their first corners in the index list) by a key; of the whole list or of the given ones. */
function groupBy(indices, keyOf, triangles = null) {
  const out = new Map();
  const n = triangles ? triangles.length : indices.length / 3;
  for (let i = 0; i < n; i++) {
    const t = triangles ? triangles[i] : i * 3;
    const key = keyOf(t);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(t);
  }
  return out;
}

/**
 * Packs any number of MeshData into pieces per bucket and texture.
 *
 * local      true for models that are drawn through instances: they keep their origin, and all pieces share one scale, because the
 *            scale travels in the instance matrices. Otherwise pieces are split at 65535 vertices and get an origin of their own.
 * waterKind  (mesh, firstVertex) names the kind of a water surface, which becomes the texture key of its piece
 * leafLayer  (texture) gives the layer of a leaf card
 * joined     trunks go into the draw call of the leaves, without their texture: for plants so far away that nobody sees bark
 */
export class Packer {
  constructor({ local = false, waterKind = () => 'tank', leafLayer = () => 0, joined = false } = {}) {
    this.local = local;
    this.joined = joined;
    this.waterKind = waterKind;
    this.leafLayer = leafLayer;
    this.limit = local ? Infinity : MAX_VERTICES;
    this.sinks = new Map();
    this.markId = undefined;
  }

  sink(bucket, texture, part = '') {
    const key = `${bucket}|${texture ?? ''}|${part}`;
    let k = this.sinks.get(key);
    if (!k) {
      k = new Sink(bucket, texture ?? null);
      if (this.markId !== undefined) k.mark(this.markId);
      this.sinks.set(key, k);
    }
    return k;
  }

  /** All following triangles belong to range `id` (0..15). */
  mark(id) {
    this.markId = id;
    for (const k of this.sinks.values()) k.mark(id);
  }

  add(mesh) {
    const { mats, indices, positions } = mesh;
    const count = mats.length;
    if (!indices.length) return;
    // One such number would blow up the bounds of everything it is packed together with. A sum shows it without a test per value.
    let sum = 0;
    for (let k = 0; k < positions.length; k++) sum += positions[k];
    if (!Number.isFinite(sum)) throw new Error('a vertex position is not a finite number');
    let solid = 1;
    for (let k = 0; k < count && solid; k++) solid = IS_SOLID[mats[k]];
    if (solid && count <= this.limit) this.addWhole(this.sink('solid', null), mesh);
    else this.addSplit(mesh);
  }

  /** Adds the copies of a model that an InstanceBatch places (contract section 4), with the same tint and normals as the shader. */
  addCopies(mesh, { count, matrices, tints }) {
    const { positions: p, normals: n, colors: c } = mesh;
    const copy = { ...mesh, positions: new Float32Array(p.length), normals: new Float32Array(n.length), colors: tints ? new Uint8Array(c) : c };
    for (let i = 0; i < count; i++) {
      const m = matrices.subarray(i * 16, i * 16 + 16);
      const sx = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
      const sy = m[4] * m[4] + m[5] * m[5] + m[6] * m[6];
      const sz = m[8] * m[8] + m[9] * m[9] + m[10] * m[10];
      for (let k = 0; k < p.length; k += 3) {
        const [x, y, z] = [p[k], p[k + 1], p[k + 2]];
        const [u, v, w] = [n[k] / sx, n[k + 1] / sy, n[k + 2] / sz];
        const len = Math.hypot(m[0] * u + m[4] * v + m[8] * w, m[1] * u + m[5] * v + m[9] * w, m[2] * u + m[6] * v + m[10] * w) || 1;
        for (let q = 0; q < 3; q++) {
          copy.positions[k + q] = m[q] * x + m[4 + q] * y + m[8 + q] * z + m[12 + q];
          copy.normals[k + q] = (m[q] * u + m[4 + q] * v + m[8 + q] * w) / len;
        }
      }
      if (tints) for (let k = 0; k < c.length; k += 4) for (let q = 0; q < 3; q++) copy.colors[k + q] = Math.round((c[k + q] * tints[i * 3 + q]) / 255);
      this.add(copy);
    }
  }

  addWhole(sink, mesh) {
    const count = mesh.mats.length;
    if (sink.s.v + count > this.limit) sink.flush();
    const s = sink.s;
    s.reserve(count, mesh.indices.length);
    const base = s.v;
    for (let k = 0; k < count; k++) sink.vertex(mesh, k);
    for (let i = 0; i < mesh.indices.length; i++) s.index[s.i++] = base + mesh.indices[i];
  }

  addSplit(mesh) {
    const { mats, indices, positions } = mesh;
    const byBucket = groupBy(indices, (t) => BUCKET[mats[indices[t]]]);
    const joined = this.joined && byBucket.has('foliage');
    for (const [bucket, triangles] of byBucket) {
      if (bucket === 'water') {
        const kind = this.waterKind(mesh, indices[triangles[0]]);
        const heights = groupBy(indices, (t) => (STILL_WATER.has(kind) ? Math.round(positions[indices[t] * 3 + 1] * 100) : 0), triangles);
        for (const [height, some] of heights) this.addTriangles(this.sink(bucket, kind, height), mesh, some);
        continue;
      }
      const plain = joined && bucket === 'solid';
      const sink = this.sink(plain ? 'foliage' : bucket, bucket === 'sign' ? mesh.texture : null);
      sink.plain = plain;
      sink.layer = plain ? PLAIN_LAYER : bucket === 'foliage' ? this.leafLayer(mesh.texture) : -1;
      this.addTriangles(sink, mesh, triangles);
    }
  }

  /** triangles: positions of their first corners in the index list */
  addTriangles(sink, mesh, triangles) {
    const { indices } = mesh;
    const count = mesh.mats.length;
    if (remap.length < count) remap = new Int32Array(count * 2);
    remap.fill(-1, 0, count);
    sink.s.reserve(Math.min(count, triangles.length * 3), triangles.length * 3);
    for (const t of triangles) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
      const fresh = (remap[a] < 0) + (remap[b] < 0) + (remap[c] < 0);
      if (sink.s.v + fresh > this.limit) {
        sink.flush();
        remap.fill(-1, 0, count);
      }
      const s = sink.s;
      for (const k of [a, b, c]) {
        if (remap[k] < 0) remap[k] = sink.vertex(mesh, k);
        s.index[s.i++] = remap[k];
      }
    }
  }

  finish() {
    const pieces = [];
    const step = this.local ? stepFor(Math.max(0, ...[...this.sinks.values()].map((k) => k.span())), FINEST / 8) : 0; // a hand needs a finer grid than a street
    for (const k of this.sinks.values()) pieces.push(...k.close(step));
    this.sinks.clear();
    return pieces;
  }
}

/** Bytes a piece takes on the graphics card. */
export const pieceBytes = (p) => p.vertices * VERTEX_BYTES + p.index.byteLength;

/** ArrayBuffers of the pieces, for postMessage's transfer list. */
export function transferOf(pieces, out = []) {
  for (const p of pieces) out.push(p.pos.buffer, p.nor.buffer, p.uv.buffer, p.col.buffer, p.index.buffer);
  return out;
}

/** World position, normal, tint... of vertex k as the shader will see it. For tests and inspection. */
export function unpackVertex(p, k) {
  const at = (q) => p.origin[q] + p.scale * Math.max(-1, p.pos[k * 4 + q] / Q);
  return {
    position: [at(0), at(1), at(2)],
    normal: [p.nor[k * 4] / 127, p.nor[k * 4 + 1] / 127, p.nor[k * 4 + 2] / 127],
    uv: [p.uv[k * 2], p.uv[k * 2 + 1]],
    color: [...p.col.subarray(k * 4, k * 4 + 4)],
    mat: p.nor[k * 4 + 3],
    slot: p.pos[k * 4 + 3],
  };
}
