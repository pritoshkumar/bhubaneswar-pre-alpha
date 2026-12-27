// The air over the town: scattering of sun or moon light by molecules, haze and ozone, computed on the CPU in small slices.
// Nothing here knows three.js. The shaders only look results up, so what the tests and the inspection images show is what is drawn.
//
// Method after S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (EGSR 2020): ray marching with
// single scattering plus an isotropic estimate of all higher orders. Differences: eight wavelengths instead of three, analytic optical
// depths (Chapman function in the approximation of Smith and Smith 1972), and a tabulated view without the haze phase function, so
// that the glow around a low sun stays sharp in a small table. Haze throws most light almost straight on; part of that travels with
// the beam (delta-M scaling) while single scattering keeps the true phase function (Nakajima and Tanaka 1988). The higher orders are
// solved as a linear system on their own small table; Hillaire's geometric series takes the surrounding air to be lit like the point
// itself, which makes the horizon of a thin haze layer up to a third too dark and too yellow.
// Checked against workers/render-atmos/tools/monte_carlo.mjs, which solves the same air by brute force (tests/render/atmos/air.test.js).
//
// Units: one unit of illuminance is SUN_LUX / SUN lux. Sunlight outside the atmosphere is SUN, a white wall at noon is about 1.
import { K, NODES, ozoneAbsorption, rayleighScattering, spectrumToRgb } from './spectrum.js';

export const SUN = 4.2;
export const SUN_LUX = 133100;

const EARTH = 6371000;
const TOP = 60000;
const H_RAYLEIGH = 8000;
const H_FREE = 2500; // thin aerosol above the haze layer
export const FREE_550 = 1e-5;
const OZONE_COLUMN = 15000; // metres of the densest layer
const EYE = 12; // height of the observer above the plain, metres
/** Earth, laterite and leaves seen from above: dark in the blue. */
export const groundAlbedo = (nm) => 0.08 + 0.14 * Math.min(1, Math.max(0, (nm - 440) / 200));
const GROUND_ALBEDO = Float64Array.from(NODES, groundAlbedo);

const RAYLEIGH = Float64Array.from(NODES, rayleighScattering);
const OZONE = Float64Array.from(NODES, ozoneAbsorption);

/** Size of the sky table: columns by cosine of the azimuth from the light, rows by square root of the sine of the elevation. */
export const COLS = 16;
export const ROWS = 40;

const STEPS = 24;
const SPREAD = 3.4; // steps grow with this power of the distance

// ---- haze ---------------------------------------------------------------------------------------------------------------------------

/**
 * Haze at a wavelength in nm: [extinction relative to 550 nm, share of it that is scattered]. dust 0 is the winter smoke that drifts
 * out of the Ganges plain, 1 desert dust. The shares are those measured at 440 and 670 nm, 0.91 and 0.89 over the Maldives in the
 * outflow of India, 0.92 and 0.96 in Arabia (Dubovik et al. 2002, J. Atmos. Sci. 59, 590-608, table 1).
 */
export function hazeOptics(nm, dust, into = [0, 0]) {
  const red = Math.min(1, Math.max(-1, (nm - 555) / 115));
  const smoke = 0.9 - 0.01 * red;
  const mineral = 0.94 + 0.02 * red;
  into[0] = (nm / 550) ** -(1.25 - 0.85 * dust);
  into[1] = smoke + (mineral - smoke) * dust;
  return into;
}

// ---- phase functions ----------------------------------------------------------------------------------------------------------------

/** Haze: a sharp forward lobe from the few coarse particles, a broad one from smoke, a little light back. Mean cosine about 0.66. */
export const HAZE_LOBES = Object.freeze([
  [0.94, 0.1],
  [0.72, 0.8],
  [-0.12, 0.1],
]);
/** Share of the light scattered by haze that counts as not scattered at all. Fitted to the brute-force solution. */
const FORWARD = 0.38;
const hg = (g, c) => {
  const d = 1 + g * g - 2 * g * c;
  return (1 - g * g) / (4 * Math.PI * d * Math.sqrt(d));
};
export function hazePhase(c) {
  let p = 0;
  for (let i = 0; i < 3; i++) p += HAZE_LOBES[i][1] * hg(HAZE_LOBES[i][0], c);
  return p;
}
export const rayleighPhase = (c) => (3 / (16 * Math.PI)) * (1 + c * c);

// ---- optical depth ------------------------------------------------------------------------------------------------------------------

/**
 * Metres of ground-level density along a ray that starts at height h with cosine c to the zenith and leaves the atmosphere, for several
 * scale heights at once: into[i] belongs to scales[i]. Without return values, because this is called twenty thousand times per refresh.
 */
function slantColumns(h, c, scales, into) {
  const r = EARTH + h;
  const lowest = r * Math.sqrt(1 - c * c); // of a ray that first goes down
  for (let i = 0; i < scales.length; i++) {
    const s = scales[i];
    const y = Math.sqrt(r / (2 * s)) * Math.abs(c);
    const erfcx = y <= 8 ? (1.0606963 + 0.55643831 * y) / (1.0619896 + 1.7245609 * y + y * y) : 0.56498823 / (0.06651874 + y); // exp(y^2) erfc(y)
    const rising = Math.exp(-h / s) * Math.sqrt((Math.PI / 2) * s * r) * erfcx;
    into[i] = c >= 0 ? rising : 2 * Math.exp(Math.min(400, (EARTH - lowest) / s)) * Math.sqrt((Math.PI / 2) * s * lowest) - rising;
  }
}
const oneScale = new Float64Array(1);
const oneColumn = new Float64Array(1);
export function slantColumn(h, c, scale) {
  oneScale[0] = scale;
  slantColumns(h, c, oneScale, oneColumn);
  return oneColumn[0];
}

function ozoneAbove(z) {
  if (z <= 10000) return OZONE_COLUMN;
  if (z <= 25000) return OZONE_COLUMN - (z - 10000) ** 2 / 30000;
  return z < 40000 ? (40000 - z) ** 2 / 30000 : 0;
}
function risingOzone(z, c) {
  const q = ((EARTH + z) * Math.sqrt(Math.max(0, 1 - c * c))) / (EARTH + Math.max(25000, z + 1500));
  return ozoneAbove(z) / Math.sqrt(1 - Math.min(0.99999, q * q));
}
/** The same as slantColumn for the ozone layer, a tent from 10 to 40 km. */
export function ozoneColumn(h, c) {
  if (c >= 0) return risingOzone(h, c);
  const z0 = (EARTH + h) * Math.sqrt(1 - c * c) - EARTH;
  return Math.max(0, 2 * risingOzone(Math.max(0, z0), 0) - risingOzone(h, -c));
}

// ---- the model ----------------------------------------------------------------------------------------------------------------------

// Table of the higher orders: heights follow the haze layer near the ground; the columns are cosines of the light's zenith angle
// around the present one, because far away the sun stands higher or lower.
const LAYER_NODES = [0, 0.3, 0.8, 1.6, 3];
const UPPER_NODES = [10000, 16000, 26000, 45000];
const HEIGHTS = LAYER_NODES.length + 1 + UPPER_NODES.length;
const OFFSETS = [-0.035, 0, 0.035];
const ENTRIES = HEIGHTS * OFFSETS.length;
// Gauss-Legendre nodes for the directions of the light arriving at a point.
const GL_X = [-0.932469514203152, -0.661209386466265, -0.238619186083197, 0.238619186083197, 0.661209386466265, 0.932469514203152];
const GL_W = [0.171324492379170, 0.360761573048139, 0.467913934572691, 0.467913934572691, 0.360761573048139, 0.171324492379170];
const TABLE_STEPS = 12;
const ROUNDS = 24; // Gauss-Seidel sweeps; the densest haze needs about 20 to settle within 0.1 %

/**
 * const air = createAir();
 * air.begin({ altitude, extinction, mixing, dust });   light altitude in radians, haze extinction per metre at 550 nm, depth in metres, 0..1
 * while (!air.work(units)) ...                          one unit is one ray of the sky; a full refresh is about UNITS of them
 * air.out                                               valid after work() has returned true
 *
 * out.smooth, out.haze   Float32Array(COLS * ROWS * 3): radiance = smooth + haze * hazePhase(cos of the angle to the light)
 * out.direct[3]          light arriving from the disc itself, on a surface facing it
 * out.aloft[3], ice[3]   the same at the height of heaped clouds and of ice clouds
 * out.fogSmooth, fogHaze radiance of the air close to the ground, same split, per unit of (1 - transmittance)
 * out.extinction[3]      total extinction of that air per metre for red, green, blue
 * All values are for a light of strength SUN outside the atmosphere.
 */
export const UNITS = ENTRIES * 9 + COLS * ROWS;
export function createAir() {
  const out = {
    smooth: new Float32Array(COLS * ROWS * 3),
    haze: new Float32Array(COLS * ROWS * 3),
    direct: new Float64Array(3),
    aloft: new Float64Array(3),
    ice: new Float64Array(3),
    fogSmooth: new Float64Array(3),
    fogHaze: new Float64Array(3),
    extinction: new Float64Array(3),
  };
  // Ext: true extinction. Way: extinction along the path of the light after scaling. Sca: true scattering. Iso: what is left for the
  // higher orders.
  const hazeExt = new Float64Array(K);
  const hazeWay = new Float64Array(K);
  const hazeSca = new Float64Array(K);
  const hazeIso = new Float64Array(K);
  const freeExt = new Float64Array(K);
  const freeWay = new Float64Array(K);
  const freeSca = new Float64Array(K);
  const freeIso = new Float64Array(K);
  const heights = new Float64Array(HEIGHTS);
  const psi = new Float64Array(ENTRIES * K); // all orders above the first, for light that scatters evenly
  const source = new Float64Array(ENTRIES * K); // the second order alone
  const link = new Float64Array(ENTRIES * ENTRIES * K); // light an entry receives from the others, by one more scattering
  const cell = new Int32Array(4);
  const share = new Float64Array(4);
  const sun = new Float64Array(K); // transmittance towards the light
  const view = new Float64Array(K); // transmittance back to the eye
  const sumS = new Float64Array(K);
  const sumH = new Float64Array(K);
  const here = new Float64Array(K);
  const scales = Float64Array.of(H_RAYLEIGH, 1000, H_FREE); // the middle one is the depth of the haze
  const columns = new Float64Array(3);
  let mixing = 1000;
  let sinA = 0;
  let cosA = 1;
  let stage = 0;
  let cursor = 0;

  function towardsLight(h, c, into, haze = hazeWay, free = freeWay) {
    slantColumns(h, c, scales, columns);
    const ozone = ozoneColumn(h, c);
    for (let k = 0; k < K; k++) into[k] = Math.exp(-(RAYLEIGH[k] * columns[0] + haze[k] * columns[1] + free[k] * columns[2] + OZONE[k] * ozone));
  }

  /** The four entries around height h and zenith cosine c of the light, with their weights, into `cell` and `share`. */
  function locate(h, c) {
    let i = 0;
    while (i < HEIGHTS - 2 && heights[i + 1] < h) i++;
    const fh = Math.min(1, Math.max(0, (h - heights[i]) / (heights[i + 1] - heights[i])));
    const d = c - sinA;
    let j = 0;
    while (j < OFFSETS.length - 2 && OFFSETS[j + 1] < d) j++;
    const fc = Math.min(1, Math.max(0, (d - OFFSETS[j]) / (OFFSETS[j + 1] - OFFSETS[j])));
    const n = i * OFFSETS.length + j;
    cell[0] = n;
    cell[1] = n + 1;
    cell[2] = n + OFFSETS.length;
    cell[3] = n + OFFSETS.length + 1;
    share[0] = (1 - fh) * (1 - fc);
    share[1] = (1 - fh) * fc;
    share[2] = fh * (1 - fc);
    share[3] = fh * fc;
  }

  /** Higher orders at height h for a light with zenith cosine c, into `here`. */
  function higherOrders(h, c) {
    locate(h, c);
    for (let k = 0; k < K; k++) here[k] = psi[cell[0] * K + k] * share[0] + psi[cell[1] * K + k] * share[1] + psi[cell[2] * K + k] * share[2] + psi[cell[3] * K + k] * share[3];
  }

  /** One row of the system: what an entry gets from singly scattered light, and its links to all entries. */
  function entry(n) {
    const h0 = heights[Math.floor(n / OFFSETS.length)];
    const mu = Math.min(1, Math.max(-1, sinA + OFFSETS[n % OFFSETS.length]));
    const sinMu = Math.sqrt(1 - mu * mu);
    const row = n * ENTRIES * K;
    source.fill(0, n * K, n * K + K);
    link.fill(0, row, row + ENTRIES * K);
    const r0 = EARTH + h0;
    for (let a = 0; a < 6; a++) {
      const c = GL_X[a];
      const s = Math.sqrt(1 - c * c);
      const down = r0 * r0 * (c * c - 1) + EARTH * EARTH;
      const hits = c < 0 && down > 0;
      const length = hits ? -r0 * c - Math.sqrt(down) : -r0 * c + Math.sqrt(Math.max(0, r0 * r0 * (c * c - 1) + (EARTH + TOP) ** 2));
      for (let q = 0; q < 3; q++) {
        const across = Math.cos(((q + 0.5) * Math.PI) / 3) * s;
        const w = GL_W[a] / 2 / 3;
        view.fill(1);
        let from = 0;
        for (let i = 0; i < TABLE_STEPS; i++) {
          const to = length * ((i + 1) / TABLE_STEPS) ** SPREAD;
          const t = length * ((i + 0.5) / TABLE_STEPS) ** SPREAD;
          const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * c);
          const h = Math.max(0, r - EARTH);
          const cl = Math.min(1, (r0 * mu + t * (c * mu + across * sinMu)) / r);
          towardsLight(h, cl, sun);
          locate(h, cl);
          const nr = Math.exp(-h / H_RAYLEIGH);
          const nh = Math.exp(-h / mixing);
          const nf = Math.exp(-h / H_FREE);
          const no = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
          for (let k = 0; k < K; k++) {
            const sca = RAYLEIGH[k] * nr + hazeIso[k] * nh + freeIso[k] * nf;
            const ext = RAYLEIGH[k] * nr + hazeWay[k] * nh + freeWay[k] * nf + OZONE[k] * no;
            const pass = Math.exp(-ext * (to - from));
            const seg = (w * view[k] * sca * (1 - pass)) / ext;
            source[n * K + k] += (seg * sun[k]) / (4 * Math.PI);
            for (let m = 0; m < 4; m++) link[row + cell[m] * K + k] += seg * share[m];
            view[k] *= pass;
          }
          from = to;
        }
        if (hits) {
          const cl = Math.min(1, (r0 * mu + length * (c * mu + across * sinMu)) / EARTH);
          if (cl > 0) towardsLight(0, cl, sun);
          else sun.fill(0);
          locate(0, cl);
          for (let k = 0; k < K; k++) {
            const back = w * view[k] * GROUND_ALBEDO[k];
            source[n * K + k] += (back * Math.max(0, cl) * sun[k]) / Math.PI;
            // Diffuse light on the ground: twice the mean radiance there, less what comes from the ground itself.
            for (let m = 0; m < 4; m++) link[row + cell[m] * K + k] += (back * 2 * share[m]) / (1 + GROUND_ALBEDO[k]);
          }
        }
      }
    }
  }

  function solve() {
    psi.set(source);
    for (let round = 0; round < ROUNDS; round++) {
      for (let n = ENTRIES - 1; n >= 0; n--) {
        const row = n * ENTRIES * K;
        for (let k = 0; k < K; k++) {
          let x = source[n * K + k];
          for (let m = 0; m < ENTRIES; m++) if (m !== n) x += link[row + m * K + k] * psi[m * K + k];
          psi[n * K + k] = x / (1 - link[row + n * K + k]);
        }
      }
    }
  }

  /** One ray of the sky, from the eye to the top of the atmosphere. */
  function skyRay(n) {
    const col = n % COLS;
    const row = (n - col) / COLS;
    const y = (row / (ROWS - 1)) ** 2;
    const flat = Math.sqrt(1 - y * y);
    const cosAz = (2 * col) / (COLS - 1) - 1;
    const toLight = y * sinA + flat * cosAz * cosA;
    const phase = rayleighPhase(toLight);
    const r0 = EARTH + EYE;
    const length = -r0 * y + Math.sqrt(r0 * r0 * (y * y - 1) + (EARTH + TOP) ** 2);
    sumS.fill(0);
    sumH.fill(0);
    view.fill(1);
    let from = 0;
    for (let i = 0; i < STEPS; i++) {
      const to = length * ((i + 1) / STEPS) ** SPREAD;
      const t = length * ((i + 0.5) / STEPS) ** SPREAD;
      const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * y);
      const h = r - EARTH;
      const c = (r0 * sinA + t * toLight) / r;
      towardsLight(h, c, sun);
      higherOrders(h, c);
      const nr = Math.exp(-h / H_RAYLEIGH);
      const nh = Math.exp(-h / mixing);
      const nf = Math.exp(-h / H_FREE);
      const no = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
      for (let k = 0; k < K; k++) {
        const sr = RAYLEIGH[k] * nr;
        const ext = sr + hazeWay[k] * nh + freeWay[k] * nf + OZONE[k] * no;
        const pass = Math.exp(-ext * (to - from));
        const seg = (view[k] * (1 - pass)) / ext;
        sumS[k] += seg * (sr * phase * sun[k] + (sr + hazeIso[k] * nh + freeIso[k] * nf) * here[k]);
        sumH[k] += seg * (hazeSca[k] * nh + freeSca[k] * nf) * sun[k];
        view[k] *= pass;
      }
      from = to;
    }
    const o = n * 3;
    toUnits(sumS, out.smooth, o);
    toUnits(sumH, out.haze, o);
  }

  function toUnits(spectrum, into, o) {
    spectrumToRgb(spectrum, into, o);
    into[o] *= SUN;
    into[o + 1] *= SUN;
    into[o + 2] *= SUN;
  }

  function nearGround() {
    towardsLight(EYE, sinA, sun, hazeExt, freeExt);
    toUnits(sun, out.direct, 0);
    towardsLight(EYE, sinA, sun);
    higherOrders(EYE, sinA);
    for (let k = 0; k < K; k++) {
      // What an endless layer of this air looks like: the colour into which everything far away dissolves, and the horizon of the sky.
      const way = RAYLEIGH[k] + hazeWay[k] + freeWay[k];
      sumS[k] = (RAYLEIGH[k] * sun[k] * (1 / (4 * Math.PI)) + (RAYLEIGH[k] + hazeIso[k] + freeIso[k]) * here[k]) / way;
      sumH[k] = ((hazeSca[k] + freeSca[k]) * sun[k]) / way;
      view[k] = Math.exp(-(RAYLEIGH[k] + hazeExt[k] + freeExt[k]) * 300);
    }
    toUnits(sumS, out.fogSmooth, 0);
    toUnits(sumH, out.fogHaze, 0);
    // Extinction per channel: what white light loses over 300 m.
    spectrumToRgb(view, out.extinction);
    view.fill(1);
    spectrumToRgb(view, WHITE);
    for (let q = 0; q < 3; q++) out.extinction[q] = -Math.log(Math.min(1, out.extinction[q] / WHITE[q])) / 300;
    towardsLight(2500, sinA, sun);
    toUnits(sun, out.aloft, 0);
    towardsLight(9000, sinA, sun);
    toUnits(sun, out.ice, 0);
  }
  const WHITE = new Float64Array(3);
  const optics = [0, 0];

  function begin({ altitude, extinction, mixing: depth, dust = 0 }) {
    sinA = Math.sin(altitude);
    cosA = Math.cos(altitude);
    mixing = depth;
    scales[1] = depth;
    for (let k = 0; k < K; k++) {
      hazeOptics(NODES[k], dust, optics);
      hazeExt[k] = extinction * optics[0];
      hazeSca[k] = hazeExt[k] * optics[1];
      freeExt[k] = (FREE_550 * 550) / NODES[k];
      freeSca[k] = freeExt[k] * 0.95;
      hazeWay[k] = hazeExt[k] - FORWARD * hazeSca[k];
      freeWay[k] = freeExt[k] - FORWARD * freeSca[k];
      hazeIso[k] = (1 - FORWARD) * hazeSca[k];
      freeIso[k] = (1 - FORWARD) * freeSca[k];
    }
    for (let i = 0; i < LAYER_NODES.length; i++) heights[i] = LAYER_NODES[i] * mixing;
    heights[LAYER_NODES.length] = (LAYER_NODES[LAYER_NODES.length - 1] * mixing + UPPER_NODES[0]) / 2;
    heights.set(UPPER_NODES, LAYER_NODES.length + 1);
    stage = 1;
    cursor = 0;
  }

  /** Does about `units` rays of work. Returns true once the result is complete. */
  function work(units = Infinity) {
    let left = units;
    while (left > 0 && stage) {
      if (stage === 1) {
        entry(cursor);
        left -= 9;
        if (++cursor === ENTRIES) {
          solve();
          stage = 2;
          cursor = 0;
        }
      } else {
        skyRay(cursor);
        left -= 1;
        if (++cursor === COLS * ROWS) {
          nearGround();
          stage = 0;
        }
      }
    }
    return stage === 0;
  }

  return { begin, work, out, get busy() { return stage !== 0; } };
}

/**
 * Reads the table: `into[0..2]` gets the smooth part, `into[3..5]` the haze part for a direction with sine of elevation y and cosine
 * of the azimuth from the light. The same arithmetic as in the shader.
 */
export function sampleSky(smooth, haze, y, cosAz, into) {
  const u = (0.5 + 0.5 * Math.min(1, Math.max(-1, cosAz))) * (COLS - 1);
  const v = Math.sqrt(Math.min(1, Math.max(0, y))) * (ROWS - 1);
  const i = Math.min(COLS - 2, Math.floor(u));
  const j = Math.min(ROWS - 2, Math.floor(v));
  const fu = u - i;
  const fv = v - j;
  const a = (j * COLS + i) * 3;
  const b = a + COLS * 3;
  for (let q = 0; q < 3; q++) {
    into[q] = (smooth[a + q] * (1 - fu) + smooth[a + 3 + q] * fu) * (1 - fv) + (smooth[b + q] * (1 - fu) + smooth[b + 3 + q] * fu) * fv;
    into[q + 3] = (haze[a + q] * (1 - fu) + haze[a + 3 + q] * fu) * (1 - fv) + (haze[b + q] * (1 - fu) + haze[b + 3 + q] * fu) * fv;
  }
  return into;
}
