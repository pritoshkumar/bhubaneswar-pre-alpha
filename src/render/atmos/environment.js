// Light from all around as a small prefiltered cube, computed on the CPU in slices whenever the light has changed. Pure.
//
// three.js 0.188 takes a cube texture with `isPMREMTexture` as it is: level l of MAX_LOD holds the surroundings seen by a surface of
// roughness 1 - sqrt(1 - l / MAX_LOD), level MAX_LOD irradiance / pi. For a cube that is not a render target it counts one level less
// than there are, so the level after MAX_LOD exists only for that count. Doing this here instead of with PMREMGenerator keeps render
// targets, shader compilation and a frame spike out of it, and the tests can read the result.
import { skyRadiance } from './light.js';

/** Edge of the faces per level; roughness 0, 0.18, 0.42, 1 and the uncounted one. */
export const LEVELS = Object.freeze([32, 16, 8, 4, 2]);
const DIFFUSE = 3; // from this level on: irradiance / pi
const LOBE = [0, 0.085, 0.3, 0, 0]; // half-angle of the filter in radians for the middle levels
const TAPS = [1, 7, 19, 1, 1];

/** Direction that a texel stands for. three mirrors x when it looks into a cube texture, so the faces are stored mirrored. */
export function texelDirection(face, col, row, size, out) {
  const s = ((col + 0.5) / size) * 2 - 1;
  const t = ((row + 0.5) / size) * 2 - 1;
  const x = face === 0 ? 1 : face === 1 ? -1 : face === 5 ? -s : s;
  const y = face === 2 ? 1 : face === 3 ? -1 : -t;
  const z = face === 0 ? -s : face === 1 ? s : face === 2 ? t : face === 3 ? -t : face === 4 ? 1 : -1;
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[0] = -x * l;
  out[1] = y * l;
  out[2] = z * l;
  return out;
}

const HALF = new Float32Array(1);
const BITS = new Uint32Array(HALF.buffer);
/** Half float of a value >= 0. */
export function toHalf(x) {
  if (!(x > 5.97e-8)) return 0;
  if (x >= 65504) return 0x7bff;
  HALF[0] = x;
  const b = BITS[0];
  const e = (b >>> 23) - 112;
  if (e <= 0) return Math.round(x * 16777216);
  return ((e << 10) | ((b >>> 13) & 0x3ff)) + ((b >>> 12) & 1);
}
export function fromHalf(h) {
  const e = (h >>> 10) & 31;
  const m = h & 1023;
  return e ? 2 ** (e - 15) * (1 + m / 1024) : m / 16777216;
}

// Real spherical harmonics up to the second order.
function basis(x, y, z, o) {
  o[0] = 0.282095;
  o[1] = 0.488603 * y;
  o[2] = 0.488603 * z;
  o[3] = 0.488603 * x;
  o[4] = 1.092548 * x * y;
  o[5] = 1.092548 * y * z;
  o[6] = 0.315392 * (3 * z * z - 1);
  o[7] = 1.092548 * x * z;
  o[8] = 0.546274 * (x * x - y * y);
}
const COSINE = [1, 2 / 3, 2 / 3, 2 / 3, 1 / 4, 1 / 4, 1 / 4, 1 / 4, 1 / 4]; // cosine lobe divided by pi

const RINGS = 24;
const SECTORS = 36;

/**
 * const surroundings = createSurroundings();
 * surroundings.begin(light.now, cloud);  cloud(x, y, z, colour) may put the average clouds in front of the sky
 * while (!surroundings.work(units));     one unit is about one look at the sky, 0.3 microseconds
 * surroundings.levels[l][face]           Uint16Array RGBA half floats, size LEVELS[l], ready for a CubeTexture
 * surroundings.irradiance(x, y, z, out)  light on a surface with that normal, without the direct light
 */
export function createSurroundings() {
  const levels = LEVELS.map((n) => Array.from({ length: 6 }, () => new Uint16Array(n * n * 4).fill(toHalf(1))));
  const sh = new Float64Array(27);
  const next = new Float64Array(27);
  const b = new Float64Array(9);
  const c = [0, 0, 0];
  const sum = [0, 0, 0];
  const d = [0, 0, 0];
  let now = null;
  let cloud = null;
  let stage = 0; // 0 idle, 1 harmonics, 2 + l level l
  let cursor = 0;

  /** Sky above, ground below, with a hazy seam: far ground is seen through air. */
  function look(x, y, z, out) {
    skyRadiance(now, x, y, z, out);
    if (y > 0) {
      cloud?.(x, y, z, out);
      return out;
    }
    const t = Math.exp((now.extinction[1] * 12) / Math.min(-1e-4, y)); // twelve metres above the plain, like the sky table
    for (let k = 0; k < 3; k++) out[k] = out[k] * (1 - t) + now.ground[k] * t;
    return out;
  }

  function harmonics(ring) {
    const y = (ring + 0.5) / RINGS * 2 - 1;
    const s = Math.sqrt(1 - y * y);
    const w = (4 * Math.PI) / (RINGS * SECTORS);
    for (let j = 0; j < SECTORS; j++) {
      const a = ((j + 0.5) * 2 * Math.PI) / SECTORS;
      const x = Math.cos(a) * s;
      const z = Math.sin(a) * s;
      look(x, y, z, c);
      basis(x, y, z, b);
      for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) next[i * 3 + k] += c[k] * b[i] * w;
    }
  }

  function fromHarmonics(x, y, z, out) {
    basis(x, y, z, b);
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) out[k] += sh[i * 3 + k] * b[i] * COSINE[i];
    for (let k = 0; k < 3; k++) out[k] = Math.max(0, out[k]);
    return out;
  }

  function texel(l, n) {
    const size = LEVELS[l];
    const face = Math.floor(n / (size * size));
    const at = n - face * size * size;
    texelDirection(face, at % size, Math.floor(at / size), size, d);
    if (l >= DIFFUSE) fromHarmonics(d[0], d[1], d[2], sum);
    else {
      sum[0] = 0;
      sum[1] = 0;
      sum[2] = 0;
      // A spiral of looks inside the lobe; the sky is smooth enough for few of them.
      const flat = Math.sqrt(d[0] * d[0] + d[2] * d[2]);
      const ux = flat > 1e-4 ? d[2] / flat : 1;
      const uz = flat > 1e-4 ? -d[0] / flat : 0;
      const vx = d[1] * uz;
      const vy = d[2] * ux - d[0] * uz;
      const vz = -d[1] * ux;
      const taps = TAPS[l];
      for (let i = 0; i < taps; i++) {
        const r = LOBE[l] * Math.sqrt(i / taps) * 1.4;
        const a = i * 2.399963;
        const p = Math.cos(a) * r;
        const q = Math.sin(a) * r;
        const x = d[0] + ux * p + vx * q;
        const y = d[1] + vy * q;
        const z = d[2] + uz * p + vz * q;
        const k = 1 / Math.sqrt(x * x + y * y + z * z);
        look(x * k, y * k, z * k, c);
        sum[0] += c[0];
        sum[1] += c[1];
        sum[2] += c[2];
      }
      for (let k = 0; k < 3; k++) sum[k] /= taps;
    }
    const o = levels[l][face];
    o[at * 4] = toHalf(sum[0]);
    o[at * 4 + 1] = toHalf(sum[1]);
    o[at * 4 + 2] = toHalf(sum[2]);
  }

  return {
    levels,
    get busy() {
      return stage !== 0;
    },
    begin(state, clouds = null) {
      now = state;
      cloud = clouds;
      next.fill(0);
      stage = 1;
      cursor = 0;
    },
    work(units = Infinity) {
      let left = units;
      while (left > 0 && stage) {
        if (stage === 1) {
          harmonics(cursor);
          left -= SECTORS;
          if (++cursor === RINGS) {
            sh.set(next);
            stage = 2;
            cursor = 0;
          }
        } else {
          const l = stage - 2;
          texel(l, cursor);
          left -= TAPS[l];
          if (++cursor === LEVELS[l] ** 2 * 6) {
            cursor = 0;
            stage = l + 1 < LEVELS.length ? stage + 1 : 0;
          }
        }
      }
      return stage === 0;
    },
    /** Irradiance (not divided by pi). */
    irradiance(x, y, z, out) {
      fromHarmonics(x, y, z, out);
      for (let k = 0; k < 3; k++) out[k] *= Math.PI;
      return out;
    },
  };
}

/** Looks at the sky that one complete refresh takes. */
export const LOOKS = RINGS * SECTORS + LEVELS.reduce((n, s, l) => n + s * s * 6 * TAPS[l], 0);
