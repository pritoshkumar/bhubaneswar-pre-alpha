// Two small tiling pictures made once on the CPU: clouds and ripples. Pure, no three.js.
import { makeRng } from '../../shared/rng.js';
import { toHalf } from './environment.js';

/** Edge of both pictures in texels. */
export const SIZE = 256;

/** Halves a square picture of floats again and again: [level 1, level 2, ... 1 x 1]. */
function shrink(data, size, channels) {
  const levels = [];
  let from = data;
  for (let n = size; n > 1; n >>= 1) {
    const h = n >> 1;
    const to = new Float32Array(h * h * channels);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < h; x++) {
        for (let c = 0; c < channels; c++) {
          const a = ((2 * y) * n + 2 * x) * channels + c;
          to[(y * h + x) * channels + c] = (from[a] + from[a + channels] + from[a + n * channels] + from[a + (n + 1) * channels]) / 4;
        }
      }
    }
    levels.push(to);
    from = to;
  }
  return levels;
}

/** Replaces every value by its rank, 0..1: afterwards the share of values above 1 - c is exactly c. */
function equalise(field) {
  const bins = 4096;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < field.length; i++) {
    if (field[i] < low) low = field[i];
    if (field[i] > high) high = field[i];
  }
  const scale = (bins - 1) / (high - low);
  const below = new Float64Array(bins + 1);
  for (let i = 0; i < field.length; i++) below[Math.floor((field[i] - low) * scale) + 1]++;
  for (let b = 1; b <= bins; b++) below[b] += below[b - 1];
  for (let i = 0; i < field.length; i++) {
    const x = (field[i] - low) * scale;
    const b = Math.floor(x);
    field[i] = (below[b] + (below[b + 1] - below[b]) * (x - b)) / field.length;
  }
  return field;
}

/**
 * Tiling value noise with several octaves as a function of a position in tiles. Same idea as fbm2 in src/shared/noise.js, but with the
 * lattices drawn up in advance: the pictures below need two million values while the page is loading.
 */
function noise(rng, period, octaves, gain) {
  const layers = [];
  let all = 0;
  for (let o = 0, amp = 1; o < octaves; o++, amp *= gain) {
    const p = period << o;
    layers.push({ p, amp, grid: Float32Array.from({ length: p * p }, () => rng.next()) });
    all += amp;
  }
  return (u, v) => {
    let sum = 0;
    for (let l = 0; l < layers.length; l++) {
      const { p, amp, grid } = layers[l];
      const x = (u - Math.floor(u)) * p;
      const y = (v - Math.floor(v)) * p;
      const i = Math.min(p - 1, Math.floor(x));
      const j = Math.min(p - 1, Math.floor(y));
      const s = x - i;
      const t = y - j;
      const fx = s * s * s * (s * (s * 6 - 15) + 10);
      const fy = t * t * t * (t * (t * 6 - 15) + 10);
      const a = j * p;
      const b = (j + 1 === p ? 0 : j + 1) * p;
      const e = i + 1 === p ? 0 : i + 1;
      sum += amp * ((grid[a + i] * (1 - fx) + grid[a + e] * fx) * (1 - fy) + (grid[b + i] * (1 - fx) + grid[b + e] * fx) * fy);
    }
    return sum / all;
  };
}

/**
 * Clouds, RGBA8: R heaped clouds, G their frayed detail, B streaks of ice cloud, A broad patches (also used for gusts on the water).
 * All are evenly distributed, so a cover of 0.3 is the part above 0.7.
 */
export function cloudPicture(seed = 11) {
  const n = SIZE;
  const rng = makeRng(seed);
  const wide = noise(rng, 3, 2, 0.5);
  const heap = noise(rng, 7, 5, 0.52);
  const lump = noise(rng, 11, 3, 0.45);
  const fine = noise(rng, 20, 3, 0.55);
  const bend = noise(rng, 4, 3, 0.5);
  const comb = noise(rng, 5, 4, 0.6);
  const hair = noise(rng, 4, 3, 0.7);
  const veil = noise(rng, 4, 2, 0.5);
  const heaps = new Float32Array(n * n);
  const fray = new Float32Array(n * n);
  const streaks = new Float32Array(n * n);
  const broad = new Float32Array(n * n);
  for (let j = 0, k = 0; j < n; j++) {
    for (let i = 0; i < n; i++, k++) {
      const u = i / n;
      const v = j / n;
      const patch = wide(u, v);
      // Folding a noise at its middle gives the round tops of heaped clouds.
      heaps[k] = 0.6 * heap(u, v) + 0.25 * (1 - Math.abs(2 * lump(u, v) - 1)) + 0.38 * patch;
      fray[k] = fine(u, v);
      // Fibres drawn out along u in loose bundles; the bend hides that the pattern repeats across.
      const b = bend(u, v);
      const along = u + b * 0.2;
      const across = v + b * 0.12;
      streaks[k] = 0.4 * comb(along, across * 7) + 0.18 * hair(along * 2, across * 19) + 0.42 * veil(u, v);
      broad[k] = patch;
    }
  }
  const data = new Float32Array(n * n * 4);
  [heaps, fray, streaks, broad].forEach((field, c) => {
    equalise(field);
    for (let k = 0; k < n * n; k++) data[k * 4 + c] = field[k] * 255;
  });
  return [data, ...shrink(data, n, 4)].map((level, l) => {
    const bytes = new Uint8Array(level.length);
    for (let k = 0; k < bytes.length; k++) bytes[k] = Math.min(255, level[k] + 0.5);
    return { width: n >> l, height: n >> l, data: bytes };
  });
}

const WAVES = 72;
const SHORTEST = 34; // waves per tile
const LONGEST = 4;
/** Share of the slope variance that survives an average over a stretch of `a` tiles, fitted to the levels below. Also in the shader. */
export const WAVE_FADE = 22.8;
export const waveKept = (a) => (1 + (a * WAVE_FADE) ** 2) ** -1.5;

/**
 * Slopes of a rippled surface, two half floats per texel: slope along u and along v, each with a mean square of 1 (averaged over
 * both). The crests run mostly across u, the direction of the wind.
 */
export function wavePicture(seed = 5) {
  const n = SIZE;
  const rng = makeRng(seed);
  const data = new Float32Array(n * n * 2);
  const cu = new Float64Array(n);
  const su = new Float64Array(n);
  const cv = new Float64Array(n);
  const sv = new Float64Array(n);
  for (let w = 0; w < WAVES; w++) {
    // Even steps in the logarithm of the wavelength; short and long waves are equally steep.
    const k = LONGEST * (SHORTEST / LONGEST) ** ((w + rng.next()) / WAVES);
    const turn = rng.gauss(0, 0.75);
    const i = Math.round(k * Math.cos(turn));
    const j = Math.round(k * Math.sin(turn));
    const long = Math.hypot(i, j) || 1;
    const phase = rng.range(0, 2 * Math.PI);
    for (let q = 0; q < n; q++) {
      const a = (2 * Math.PI * i * q) / n + phase;
      const b = (2 * Math.PI * j * q) / n;
      cu[q] = Math.cos(a);
      su[q] = Math.sin(a);
      cv[q] = Math.cos(b);
      sv[q] = Math.sin(b);
    }
    const du = i / long;
    const dv = j / long;
    for (let y = 0, o = 0; y < n; y++) {
      const cy = cv[y];
      const sy = sv[y];
      for (let x = 0; x < n; x++, o += 2) {
        const c = cu[x] * cy - su[x] * sy;
        data[o] += c * du;
        data[o + 1] += c * dv;
      }
    }
  }
  let sum = 0;
  for (let k = 0; k < data.length; k++) sum += data[k] * data[k];
  const scale = 1 / Math.sqrt(sum / data.length);
  for (let k = 0; k < data.length; k++) data[k] *= scale;
  return [data, ...shrink(data, n, 2)].map((level, l) => {
    const halves = new Uint16Array(level.length);
    for (let k = 0; k < halves.length; k++) halves[k] = level[k] < 0 ? toHalf(-level[k]) | 0x8000 : toHalf(level[k]);
    return { width: n >> l, height: n >> l, data: halves };
  });
}
