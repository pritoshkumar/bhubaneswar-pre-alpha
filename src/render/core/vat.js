// Bakes the clips of a body (contract section 8) into one table of vertex positions and normals that the vertex shader reads
// with texelFetch: entry = (first row of the clip + frame) * vertices + vertex. Runs in the workers.
export const VAT_WIDTH = 1024;

/** Unit vector to a whole number below 2^24, which a 32-bit float holds exactly. */
export function packNormal(x, y, z) {
  const q = (v) => Math.max(0, Math.min(255, Math.round((v + 1) * 127.5)));
  return q(x) + q(y) * 256 + q(z) * 65536;
}

export function unpackNormal(f) {
  const z = Math.floor(f / 65536);
  const y = Math.floor((f - z * 65536) / 256);
  return [(f - z * 65536 - y * 256) / 127.5 - 1, y / 127.5 - 1, z / 127.5 - 1];
}

/**
 * vertices  number of vertices of the level's mesh; every frame must have the same number
 * clips     { name: { frames, stride?, sample(frame, level) -> { positions, normals } } }
 * Returns { width, height, data: Float32Array RGBA, clips: { name: { start, frames, stride } }, sphere } (sphere holds every pose).
 */
export function bakeClips(clips, level, vertices) {
  const table = {};
  let rows = 0;
  for (const [name, clip] of Object.entries(clips)) {
    table[name] = { start: rows, frames: clip.frames, stride: clip.stride ?? 0 };
    rows += clip.frames;
  }
  const height = Math.max(1, Math.ceil((rows * vertices) / VAT_WIDTH));
  const data = new Float32Array(VAT_WIDTH * height * 4);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const [name, clip] of Object.entries(clips)) {
    for (let f = 0; f < clip.frames; f++) {
      const { positions, normals } = clip.sample(f, level);
      if (positions.length !== vertices * 3 || normals.length !== vertices * 3) {
        throw new Error(`clip "${name}" frame ${f} has ${positions.length / 3} vertices, the mesh of level ${level} has ${vertices}`);
      }
      let o = (table[name].start + f) * vertices * 4;
      for (let k = 0; k < vertices * 3; k += 3) {
        for (let q = 0; q < 3; q++) {
          const p = positions[k + q];
          data[o + q] = p;
          if (p < lo[q]) lo[q] = p;
          if (p > hi[q]) hi[q] = p;
        }
        data[o + 3] = packNormal(normals[k], normals[k + 1], normals[k + 2]);
        o += 4;
      }
    }
  }
  const c = [0, 1, 2].map((q) => (lo[q] + hi[q]) / 2);
  return { width: VAT_WIDTH, height, data, clips: table, sphere: [...c, Math.hypot(hi[0] - c[0], hi[1] - c[1], hi[2] - c[2])] };
}
