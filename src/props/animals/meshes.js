// The sculpted animals: unpacking, posing by bones, and plain meshes for the renderer.
import { BAKED } from './baked.js';
import { BONES, SKELETONS } from './skeletons.js';

const PARENT = BONES.map(([, parent]) => BONES.findIndex(([name]) => name === parent));
const cache = new Map();

/** One level of detail: MeshData arrays of the resting pose plus bones and weights, four per vertex. */
export function restMesh(name, lod) {
  const key = `${name}:${lod}`;
  if (cache.has(key)) return cache.get(key);
  const { vertices: n, triangles, data } = BAKED[name][lod];
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  let at = 0;
  const take = (Type, count) => {
    const part = new Type(bytes.buffer.slice(at, at + count * Type.BYTES_PER_ELEMENT));
    at += count * Type.BYTES_PER_ELEMENT;
    return part;
  };
  const positions = Float32Array.from(take(Int16Array, n * 3), (v) => v * 1e-4);
  const indices = Uint32Array.from(take(Uint16Array, triangles * 3));
  const normals = Float32Array.from(take(Int8Array, n * 3), (v) => v / 127);
  for (let i = 0; i < n * 3; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    for (let k = 0; k < 3; k++) normals[i + k] /= l;
  }
  const colors = take(Uint8Array, n * 4);
  const mats = take(Uint8Array, n);
  const slots = take(Uint8Array, n);
  const bones = take(Uint8Array, n * 4);
  const weights = Float32Array.from(take(Uint8Array, n * 4), (v) => v / 255);
  // One oblique projection: no seams, and never edge-on to a side, the back or the front.
  const uvs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    uvs[i * 2] = positions[i * 3 + 2] + positions[i * 3] * 0.55;
    uvs[i * 2 + 1] = positions[i * 3 + 1] + positions[i * 3] * 0.55;
  }
  const mesh = { positions, normals, uvs, colors, mats, slots, indices, texture: null, bones, weights };
  cache.set(key, mesh);
  return mesh;
}

/**
 * World matrices of all bones, 12 numbers each (rows of 3 x 4). pose: { bone: { r: [x, y, z] turns, t: [x, y, z] shift, s: [x, y, z] scale } }.
 * Turns are applied z, then y, then x about the bone's joint, in the frame of its parent.
 */
export function boneMatrices(name, pose) {
  const { pivots } = SKELETONS[name];
  const out = new Float64Array(BONES.length * 12);
  const m = new Float64Array(12);
  for (let i = 0; i < BONES.length; i++) {
    const { r = [0, 0, 0], t = [0, 0, 0], s = [1, 1, 1] } = pose[BONES[i][0]] ?? {};
    const [px, py, pz] = pivots[i];
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(r[0]), Math.sin(r[0]), Math.cos(r[1]), Math.sin(r[1]), Math.cos(r[2]), Math.sin(r[2])];
    // Rx * Ry * Rz * S
    m[0] = cy * cz * s[0]; m[1] = -cy * sz * s[1]; m[2] = sy * s[2];
    m[4] = (cx * sz + sx * sy * cz) * s[0]; m[5] = (cx * cz - sx * sy * sz) * s[1]; m[6] = -sx * cy * s[2];
    m[8] = (sx * sz - cx * sy * cz) * s[0]; m[9] = (sx * cz + cx * sy * sz) * s[1]; m[10] = cx * cy * s[2];
    m[3] = px + t[0] - m[0] * px - m[1] * py - m[2] * pz;
    m[7] = py + t[1] - m[4] * px - m[5] * py - m[6] * pz;
    m[11] = pz + t[2] - m[8] * px - m[9] * py - m[10] * pz;
    const o = i * 12;
    if (PARENT[i] < 0) {
      out.set(m, o);
      continue;
    }
    const q = PARENT[i] * 12;
    for (let a = 0; a < 12; a += 4) {
      for (let b = 0; b < 4; b++) out[o + a + b] = out[q + a] * m[b] + out[q + a + 1] * m[4 + b] + out[q + a + 2] * m[8 + b] + (b === 3 ? out[q + a + 3] : 0);
    }
  }
  return out;
}

/** { positions, normals } of a level under a pose. */
export function skinned(name, lod, pose) {
  const rest = restMesh(name, lod);
  const M = boneMatrices(name, pose);
  const n = rest.mats.length;
  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const [x, y, z, nx, ny, nz] = [rest.positions[v * 3], rest.positions[v * 3 + 1], rest.positions[v * 3 + 2], rest.normals[v * 3], rest.normals[v * 3 + 1], rest.normals[v * 3 + 2]];
    let [px, py, pz, qx, qy, qz] = [0, 0, 0, 0, 0, 0];
    for (let k = v * 4; k < v * 4 + 4; k++) {
      const w = rest.weights[k];
      if (w === 0) continue;
      const o = rest.bones[k] * 12;
      px += w * (M[o] * x + M[o + 1] * y + M[o + 2] * z + M[o + 3]);
      py += w * (M[o + 4] * x + M[o + 5] * y + M[o + 6] * z + M[o + 7]);
      pz += w * (M[o + 8] * x + M[o + 9] * y + M[o + 10] * z + M[o + 11]);
      qx += w * (M[o] * nx + M[o + 1] * ny + M[o + 2] * nz);
      qy += w * (M[o + 4] * nx + M[o + 5] * ny + M[o + 6] * nz);
      qz += w * (M[o + 8] * nx + M[o + 9] * ny + M[o + 10] * nz);
    }
    const l = Math.hypot(qx, qy, qz) || 1;
    positions.set([px, py, pz], v * 3);
    normals.set([qx / l, qy / l, qz / l], v * 3);
  }
  return { positions, normals };
}
