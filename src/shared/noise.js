// Seeded noise. Every function accepts an integer `period` so that textures can tile.

function lattice(ix, iy, seed) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (i, p) => (p ? ((i % p) + p) % p : i);
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise in [0, 1]. */
export function value2(x, y, seed = 0, period = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const x0 = wrap(ix, period);
  const x1 = wrap(ix + 1, period);
  const y0 = wrap(iy, period);
  const y1 = wrap(iy + 1, period);
  const a = lattice(x0, y0, seed);
  const b = lattice(x1, y0, seed);
  const c = lattice(x0, y1, seed);
  const d = lattice(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal value noise in [0, 1]. With a period, frequencies double exactly so the result tiles. */
export function fbm2(x, y, { octaves = 4, gain = 0.5, seed = 0, period = 0 } = {}) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * value2(x * f, y * f, seed + o * 1013, period ? period * f : 0);
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return sum / norm;
}

/** Cellular noise: { d1, d2, id } = nearest and second-nearest feature distance, and a random value of the cell. */
export function worley2(x, y, seed = 0, period = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = Infinity;
  let d2 = Infinity;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(ix + i, period);
      const cy = wrap(iy + j, period);
      const px = ix + i + lattice(cx, cy, seed);
      const py = iy + j + lattice(cx, cy, seed + 7919);
      const d = Math.hypot(px - x, py - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = lattice(cx, cy, seed + 104729);
      } else if (d < d2) d2 = d;
    }
  }
  return { d1, d2, id };
}
