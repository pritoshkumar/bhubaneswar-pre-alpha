// Everything the picture needs to know about light at one moment: sky table, sun or moon, air near the ground, exposure, lamps.
// Pure arithmetic without three.js. The tests, the CPU inspection images and the renderer read the same object.
//
//   const light = createLight();
//   light.update(env, dt, gaze)   env of contract section 8 (src/env); gaze: direction of the view. Spreads the expensive part over
//                                 frames; returns true while values move.
//   light.now                 see createLight(); valid after the first update
//
// Colours are linear sRGB radiance (or illuminance on a facing surface) in the units of air.js: 1 unit of illuminance = 31.7 klx.
// Physical by day. MODELLED: after sunset light falls slower than in nature, moonlight and the glow of the town are much stronger
// than in nature, so that nights stay readable on a screen; the picture is balanced a part of the way from warm or cold towards neutral
// light and all the way from pink or green, as an eye or a camera would do.
import { extinctionFromHaze, smooth01 } from '../../env/weather.js';
import { COLS, createAir, hazePhase, ROWS, sampleSky, slantColumn, SUN, UNITS } from './air.js';
import { luminance } from './spectrum.js';

const DEG = Math.PI / 180;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
const lum = (c, o = 0) => luminance(c[o], c[o + 1], c[o + 2]);

/** Below this height of the sun its light no longer matters and the moon takes over, without a step: it starts from nothing. */
const HANDOVER = -9.5 * DEG;
const MOON_COMES = 3 * DEG; // further way down for the sun until the moon has its full strength
const DUSK = 0.03; // units; below this illuminance daylight fades slower than in nature
const DUSK_POWER = 0.45;
const DUSK_MOST = 40;
const FULL_MOON = 8e-4; // strength of the full moon relative to the sun, about 300 times nature
const MOON_TINT = [0.74, 1.04, 1.45]; // moonlight is as warm as sunlight, but at night an eye sees it cool
const NIGHT_LOW = [0.00078, 0.00062, 0.00048]; // glow of the town in the haze at the horizon
const NIGHT_HIGH = [0.00026, 0.00033, 0.00048]; // and overhead
const SHADE_LEAST = 0.012; // surfaces in the shade never get less light than this: an eye adapts to dark ground, a screen cannot
const RAIN_EXTINCTION = 2.5e-3; // per metre at rain 1, grey
const GREY = [0.98, 1, 1.03]; // tint of a closed cloud layer
const MOON_DAY = 0.16;
const MOON_NIGHT = 0.1;

/** Shallow mist over the water: extinction per metre at its foot for mist 1, height over which it thins out. */
export const MIST = Object.freeze({ density: 1.3e-3, depth: 5 });

/** Average reflectance of roads, roofs, soil and trees seen from above, and the share of them that lies in the sun. */
export const GROUND = Object.freeze([0.2, 0.165, 0.125]);
const SUNNY_GROUND = 0.6;

const BALANCE = 0.4; // 0 keeps the colour of the light, 1 makes it neutral
/**
 * Factor for green that takes the pink or green cast out of a light and leaves it warm or cold: the point on the line of the CIE
 * daylight colours, on which the white of a screen lies, too. Unfiltered sunlight is a trace pink against that line, and dust adds to it.
 */
export function castOf(r, g, b) {
  let low = 0.85;
  let high = 1.2;
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2;
    const sum = 0.6443 * r + 1.192 * g * t + 1.2032 * b;
    const x = (0.4124 * r + 0.3576 * g * t + 0.1805 * b) / sum;
    const y = (0.2126 * r + 0.7152 * g * t + 0.0722 * b) / sum;
    if (y < -3 * x * x + 2.87 * x - 0.275) low = t;
    else high = t;
  }
  return (low + high) / 2;
}
const EXPOSURE = 0.41;
const EXPOSURE_POWER = 0.84; // 1 would make noon and dusk equally bright
const DIM = 0.04; // below this average radiance the picture is allowed to get darker faster
const DIM_POWER = 0.15;
const EXPOSURE_MOST = 100;
const DAZZLE = 0.3; // how strongly a bright part of the sky in the middle of the view closes the iris (0: not at all)
const DAZZLE_MOST = 6; // times brighter than the sky at right angles to the sun
const ADAPT = 1.4; // seconds

/** Apparent height of a body: refraction lifts it by half a degree at the horizon (Saemundsson 1986). */
export function apparentAltitude(altitude) {
  const h = altitude / DEG;
  if (h < -3) return altitude;
  const lift = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG) / 60;
  return altitude + Math.max(0, lift) * DEG * clamp01((h + 3) / 2);
}

/** 0 by day, 1 when the sky no longer gets light from the sun. */
export const nightness = (altitude) => smooth01((-3.4 - altitude / DEG) / 4.6);

/**
 * Light that surfaces get, as a multiple of what the drawn sky, sun and moon give. skylight: illuminance of the sky on level ground. It
 * follows the light and not the clock, so that a dusk under clouds does not get darker than the night after it.
 */
export const liftOf = (skylight) => Math.sqrt(1 + (SHADE_LEAST / skylight) ** 2);

/** Share of the street lamps that burn: they come on around sunset, earlier under a dark sky. */
export const lampShare = (altitude, deck = 0) => 1 - smooth01((altitude / DEG - deck * 2.5 + 2.5) / 4);

/** How far a covered sky has closed: single clouds below, one grey layer above. */
export const deckOf = (cloud) => smooth01((cloud - 0.62) / 0.28);

// Layout of the state: one flat array, so that easing and copying are single loops.
const TABLE = COLS * ROWS * 3;
const FIELDS = [
  ['smooth', TABLE],
  ['haze', TABLE],
  ['direct', 3], // of sun or moon, on a facing surface, without single clouds
  ['skylight', 3], // of the whole sky on level ground
  ['cloudLit', 3], // radiance of a cloud where the light shines through or on it
  ['cloudDark', 3], // and of its shaded side
  ['fogSmooth', 3], // air near the ground, per unit of (1 - transmittance)
  ['fogHaze', 3],
  ['farSmooth', 9], // the horizon of the table as a parabola in the cosine of the azimuth from the light: constant, slope, curve
  ['farHaze', 9],
  ['extinction', 3], // per metre, with rain
  ['ground', 3], // radiance of the ground seen from above
  ['sunDisc', 3], // radiance of the discs in the sky
  ['moonDisc', 3],
  ['deck', 1], // 0..1 closed grey layer
  ['heaps', 1], // covered share of the sky by heaped clouds
  ['ice', 1], // and by thin streaks
  ['mist', 1], // extinction per metre at the foot of the mist
  ['veil', 1], // optical depth of the air straight up, for clouds and stars
];
const SIZE = FIELDS.reduce((n, [, k]) => n + k, 0);
function record() {
  const all = new Float32Array(SIZE);
  const r = { all };
  let at = 0;
  for (const [name, n] of FIELDS) {
    r[name] = all.subarray(at, at + n);
    at += n;
  }
  return r;
}

/**
 * light.now = {
 *   smooth, haze ... veil      see FIELDS
 *   dir [x, y, z]              towards the light, exact at every frame
 *   sun                        true while the light is the sun
 *   night 0..1, lamps 0..1, stars 0..1
 *   foot                       height of the foot of the mist, metres
 *   lift                       factor for all light that surfaces get except that of lamps, 1 by day
 *   exposure                   multiply radiance by this before the tone curve
 *   version                    grows when the table, the air or the ground have changed enough to matter
 * }
 */
export function createLight(water = 0) {
  const air = createAir();
  const now = { ...record(), dir: [0, 1, 0], sun: true, night: 0, lamps: 0, stars: 0, lift: 1, exposure: 1, foot: water, version: 0 };
  const goal = record();
  const asked = { sun: true, altitude: NaN, extinction: 0, mixing: 0, dust: 0 };
  const shown = { cloud: -1, rain: -1, mist: -1 };
  const want = { sun: true, altitude: NaN, extinction: 0, mixing: 0, dust: 0 };
  const level = new Float64Array(3); // light of the sky on level ground
  const under = new Float64Array(3); // the same under a closed layer of cloud
  const all = new Float64Array(3);
  const wb = new Float64Array(3);
  const q = new Float64Array(6);
  let first = true;
  const last = { altitude: NaN }; // of the sun
  let moving = false;

  function strengthOf(env) {
    const m = env.moon;
    if (!m) return 0;
    const a = apparentAltitude(m.altitude);
    // A half moon gives a tenth of the light of a full one; here a third, so that the nights before and after are not empty.
    return FULL_MOON * m.illumination ** 1.5 * smooth01((a / DEG + 1) / 5) * smooth01((HANDOVER - apparentAltitude(env.sun.altitude)) / MOON_COMES);
  }

  function look(env) {
    const w = env.weather;
    const sunAt = apparentAltitude(env.sun.altitude);
    want.sun = sunAt > HANDOVER || !env.moon;
    want.altitude = want.sun ? Math.max(sunAt, HANDOVER) : Math.max(-3 * DEG, apparentAltitude(env.moon.altitude));
    want.extinction = extinctionFromHaze(w.haze);
    want.mixing = w.mixing || 1000;
    want.dust = w.dust || 0;
  }

  const stale = (a, b) => a.sun !== b.sun || !(Math.abs(a.altitude - b.altitude) < 0.06 * DEG) || Math.abs(a.extinction / b.extinction - 1) > 0.012 || Math.abs(a.mixing / b.mixing - 1) > 0.012 || Math.abs(a.dust - b.dust) > 0.01;

  /** Illuminance on level ground from a sky table. */
  function onGround(smooth, haze, sinA, out) {
    out.fill(0);
    const cosA = Math.sqrt(1 - sinA * sinA);
    for (let i = 0; i < ROWS - 1; i++) {
      const v0 = i / (ROWS - 1);
      const v1 = (i + 1) / (ROWS - 1);
      const y = ((v0 + v1) / 2) ** 2;
      const flat = Math.sqrt(1 - y * y);
      const ring = y * (v1 * v1 - v0 * v0) * 2; // both halves of the circle
      for (let j = 0; j < 24; j++) {
        const cosAz = Math.cos(((j + 0.5) * Math.PI) / 24);
        sampleSky(smooth, haze, y, cosAz, q);
        const p = hazePhase(y * sinA + flat * cosAz * cosA);
        for (let k = 0; k < 3; k++) out[k] += (q[k] + q[k + 3] * p) * ring * (Math.PI / 24);
      }
    }
  }

  /** Combines the clear air with clouds, rain, mist and the night into `goal`. */
  function compose(env) {
    const o = air.out;
    const w = env.weather;
    const g = goal;
    const sinA = Math.sin(asked.altitude);
    const up = Math.max(0, sinA);
    const deck = deckOf(w.cloud);
    const town = lampShare(env.sun.altitude, deck); // its glow comes and goes with its lamps

    onGround(o.smooth, o.haze, sinA, level);
    let scale = asked.sun ? 1 : strengthOf(env);
    const bright = lum(level) + lum(o.direct) * up;
    if (asked.sun && bright < DUSK) scale = Math.min(DUSK_MOST, (Math.max(bright, 1e-9) / DUSK) ** (DUSK_POWER - 1));
    // Light under a closed sky: a third of the clear one, half of that again in heavy rain.
    const pass = mix(0.3, 0.16, clamp01(w.rain / 0.75)) * scale;
    // Partial white balance against all light that falls on the ground.
    for (let k = 0; k < 3; k++) {
      const clear = level[k] + o.direct[k] * up;
      under[k] = clear * pass;
      all[k] = mix(clear * scale, under[k], deck) + town * NIGHT_LOW[k] * 2.2;
    }
    const total = lum(all);
    for (let k = 0; k < 3; k++) wb[k] = (all[k] / total) ** -BALANCE;
    wb[1] *= castOf(all[0] * wb[0], all[1] * wb[1], all[2] * wb[2]);
    const keep = total / (luminance(all[0] * wb[0], all[1] * wb[1], all[2] * wb[2]) || 1);
    for (let k = 0; k < 3; k++) wb[k] *= keep;

    const rain = RAIN_EXTINCTION * w.rain;
    const beta = extinctionFromHaze(w.haze);
    const gloom = 1 + 0.8 * deck; // clouds throw the light of the town back
    for (let i = 0; i < ROWS; i++) {
      const y = (i / (ROWS - 1)) ** 2;
      const clearView = Math.exp(-Math.min(60, beta * slantColumn(12, y, w.mixing) + rain * Math.min(20000, 900 / Math.max(y, 1e-3))));
      const glow = (1 - y) ** 3;
      for (let k = 0; k < 3; k++) {
        // Overcast sky after Moon and Spencer (1942), three times brighter overhead than at the horizon; far away the haze takes over.
        const grey = (under[k] * GREY[k] * 3) / (7 * Math.PI) * mix(1.2, 1 + 2 * y, clearView);
        const floor = town * mix(NIGHT_HIGH[k], NIGHT_LOW[k], glow) * gloom;
        for (let j = 0; j < COLS; j++) {
          const n = (i * COLS + j) * 3 + k;
          g.smooth[n] = wb[k] * (o.smooth[n] * scale * (1 - deck) + grey * deck + floor);
          g.haze[n] = wb[k] * o.haze[n] * scale * (1 - deck);
        }
      }
    }
    const beam = lum(o.direct);
    const slant = 0.35 + 0.65 * Math.sqrt(up);
    // Few clouds are thin streaks high up, which still see the sun when it has set below; more of them are heaps.
    const heaped = smooth01((w.cloud - 0.27) / 0.3);
    for (let k = 0; k < 3; k++) {
      const cover = (under[k] * GREY[k] * 3) / (7 * Math.PI);
      g.direct[k] = wb[k] * o.direct[k] * scale * (1 - deck) * (asked.sun ? 1 : MOON_TINT[k]);
      g.skylight[k] = wb[k] * (mix(level[k] * scale, under[k], deck) + town * Math.PI * mix(NIGHT_HIGH[k], NIGHT_LOW[k], 0.3) * gloom);
      g.fogSmooth[k] = wb[k] * (o.fogSmooth[k] * scale * (1 - deck) + cover * 1.2 * deck + town * NIGHT_LOW[k] * gloom);
      g.fogHaze[k] = wb[k] * o.fogHaze[k] * scale * (1 - deck);
      for (let t = 0; t < 2; t++) {
        const table = t ? g.haze : g.smooth;
        const far = t ? g.farHaze : g.farSmooth;
        const towards = table[(COLS - 1) * 3 + k];
        const away = table[k];
        const side = (table[(COLS / 2 - 1) * 3 + k] + table[(COLS / 2) * 3 + k]) / 2;
        far[k] = side;
        far[k + 3] = (towards - away) / 2;
        far[k + 6] = (towards + away) / 2 - side;
      }
      g.extinction[k] = o.extinction[k] + rain;
      g.ground[k] = (GROUND[k] / Math.PI) * (g.skylight[k] + g.direct[k] * up * SUNNY_GROUND);
      // A cloud passes on what it gets from the light above it and from the sky and ground around it.
      const around = (level[k] * scale) / Math.PI;
      const above = (mix(o.ice[k], o.aloft[k], heaped) * scale * slant) / Math.PI;
      g.cloudLit[k] = wb[k] * (above + 0.75 * around + town * NIGHT_LOW[k]);
      g.cloudDark[k] = wb[k] * (0.22 * above + 0.85 * around + town * NIGHT_LOW[k] * 0.8);
      // The sun outshines any screen. What counts: it is brighter than its surroundings, turns red and faint in the haze of the horizon
      // and never drowns everything in glare.
      g.sunDisc[k] = asked.sun && beam > 0 ? wb[k] * o.direct[k] * Math.min(120, 90 / beam) * (1 - deck) : 0;
      // The moon reflects an eighth of the sunlight; by day that is about as bright as the sky. At night it is drawn weaker than it is.
      g.moonDisc[k] = asked.sun ? wb[k] * MOON_DAY * Math.exp(-o.extinction[k] * w.mixing * 2) * (1 - deck) : (wb[k] * o.direct[k] * MOON_NIGHT * (1 - deck)) / SUN;
    }
    g.deck[0] = deck;
    g.heaps[0] = w.cloud * heaped;
    g.ice[0] = Math.min(0.6, w.cloud * (1.5 - heaped));
    g.mist[0] = MIST.density * (w.mist || 0);
    g.veil[0] = (o.extinction[1] + rain) * w.mixing;
    shown.cloud = w.cloud;
    shown.rain = w.rain;
    shown.mist = w.mist || 0;
  }

  /** Moves `now` towards `goal`. Returns true while there is still a visible difference. */
  function ease(k) {
    const a = now.all;
    const b = goal.all;
    let off = 0;
    for (let i = 0; i < SIZE; i++) {
      const d = b[i] - a[i];
      a[i] += d * k;
      const r = Math.abs(d) - Math.abs(b[i]) * 0.002;
      if (r > off) off = r;
    }
    return k < 1 && off > 1e-7;
  }

  /**
   * The goal depends on the light and on the direction of the view, never on what the picture shows, so nothing can pump.
   * gaze: direction of the view or null.
   */
  function exposureGoal(sinA, gaze) {
    // What an eye that looks around would average: ground and walls in sun and shade, and a good part of sky near the horizon.
    const ground = (lum(now.skylight) + lum(now.direct) * Math.max(0.12, sinA)) * now.lift;
    const horizon = lum(now.fogSmooth) + lum(now.fogHaze) * 0.055; // at right angles to the light
    const seen = 0.6 * 0.16 * (ground / Math.PI) + 0.4 * horizon + now.lamps * 0.0011;
    let e = (EXPOSURE / seen ** EXPOSURE_POWER) * Math.min(1, seen / DIM) ** DIM_POWER;
    if (gaze) {
      let bright = 0;
      for (let i = 0; i < 5; i++) {
        // The middle of the view and a point 20 degrees to each side of it.
        const side = i === 1 ? 0.36 : i === 2 ? -0.36 : 0;
        const y = Math.max(0.03, gaze[1] + (i === 3 ? 0.36 : i === 4 ? -0.36 : 0));
        const x = gaze[0] - gaze[2] * side;
        const z = gaze[2] + gaze[0] * side;
        const k = 1 / Math.sqrt(x * x + y * y + z * z);
        bright += lum(skyRadiance(now, x * k, y * k, z * k, look3)) / 5;
      }
      e /= Math.min(DAZZLE_MOST, Math.max(1, bright / horizon)) ** DAZZLE;
    }
    return Math.min(EXPOSURE_MOST, e);
  }

  function update(env, dt = 0, gaze = null, units = 24) {
    const w = env.weather;
    look(env);
    // Somebody has set the clock: everything follows at once. The change from sun to moon also needs a complete table, because the
    // table is turned towards the light, but nothing that the eye would notice.
    const jump = first || Math.abs(env.sun.altitude - last.altitude) > 1.2 * DEG * Math.max(1, dt * 4);
    const whole = jump || want.sun !== asked.sun;
    if (whole || (!air.busy && stale(want, asked))) {
      Object.assign(asked, want);
      air.begin(want);
      if (whole) air.work();
    }
    let fresh = whole;
    if (air.busy) fresh = air.work(units) || fresh;
    last.altitude = env.sun.altitude;
    const turned = Math.abs(shown.cloud - w.cloud) > 0.004 || Math.abs(shown.rain - w.rain) > 0.004 || Math.abs(shown.mist - (w.mist || 0)) > 0.004;
    if (fresh || (turned && !air.busy)) {
      compose(env);
      moving = true;
    }
    if (moving) {
      moving = ease(whole ? 1 : 1 - Math.exp(-dt / 0.35));
      now.version++;
    }

    const body = asked.sun ? env.sun : env.moon;
    const a = apparentAltitude(body.altitude);
    const flat = Math.cos(a);
    now.dir[0] = Math.sin(body.azimuth) * flat;
    now.dir[1] = Math.sin(a);
    now.dir[2] = -Math.cos(body.azimuth) * flat;
    now.sun = asked.sun;
    now.night = nightness(env.sun.altitude);
    now.lamps = lampShare(env.sun.altitude, now.deck[0]);
    now.stars = now.night * (1 - now.deck[0]);
    now.lift = liftOf(lum(now.skylight));
    const e = exposureGoal(Math.max(0, now.dir[1]), gaze);
    now.exposure = jump ? e : now.exposure * (e / now.exposure) ** (1 - Math.exp(-dt / ADAPT));
    first = false;
    return moving || air.busy;
  }

  return { update, now, air };
}

/** Number of units() a refresh of the sky takes; update() spends 24 per frame. */
export const REFRESH_UNITS = UNITS;

// ---- reading the state --------------------------------------------------------------------------------------------------------------

const q6 = new Float64Array(6);
const look3 = [0, 0, 0];
const cosToLight = (now, x, y, z) => x * now.dir[0] + y * now.dir[1] + z * now.dir[2];

/** Radiance of the cloudless sky in a direction (unit vector). Below the horizon it repeats the horizon. */
export function skyRadiance(now, x, y, z, out) {
  const up = Math.max(0, y);
  const l = Math.sqrt((now.dir[0] ** 2 + now.dir[2] ** 2) * (x * x + z * z));
  sampleSky(now.smooth, now.haze, up, l > 1e-6 ? (x * now.dir[0] + z * now.dir[2]) / l : 0, q6);
  const p = hazePhase(cosToLight(now, x, up, z));
  for (let k = 0; k < 3; k++) out[k] = q6[k] + q6[k + 3] * p;
  return out;
}

/** Optical depth of the mist along a path of `d` metres between two heights. It lies mirrored below its foot, for the view into the water. */
export function mistDepth(density, foot, y0, y1, d) {
  const a = (y0 - foot) / MIST.depth;
  const b = (y1 - foot) / MIST.depth;
  const f = (u) => Math.sign(u) * (1 - Math.exp(-Math.abs(u)));
  return density * d * (Math.abs(b - a) < 1e-3 ? Math.exp(-Math.abs(a)) : (f(b) - f(a)) / (b - a));
}

/**
 * What is left of a colour after its way to the eye, plus the light the air adds. (x, y, z): from the eye to the point, metres. Changes c.
 * Near air is lit like the place of the eye. Far away the sun stands at another height, so with growing depth the colour passes into
 * that of the horizon, and the furthest roof and the sky behind it meet. The shader does the same (glsl.js, atmosAir).
 */
export function throughAir(now, eyeY, x, y, z, c) {
  const d = Math.hypot(x, y, z) || 1e-6;
  const p = hazePhase(cosToLight(now, x, y, z) / d);
  const m = mistDepth(now.mist[0], now.foot, eyeY, eyeY + y, d);
  const l = Math.hypot(now.dir[0], now.dir[2]) * Math.hypot(x, z);
  const a = l > 1e-6 ? (x * now.dir[0] + z * now.dir[2]) / l : 0;
  for (let k = 0; k < 3; k++) {
    const t = Math.exp(-now.extinction[k] * d - m);
    const near = now.fogSmooth[k] + now.fogHaze[k] * p;
    const far = now.farSmooth[k] + (now.farSmooth[k + 3] + now.farSmooth[k + 6] * a) * a + (now.farHaze[k] + (now.farHaze[k + 3] + now.farHaze[k + 6] * a) * a) * p;
    c[k] = c[k] * t + mix(near, far, 1 - t) * (1 - t);
  }
  return c;
}

/** Light on a surface with normal n from the open sky and the ground around it, without the direct light. For tests and CPU images. */
export function ambientOn(now, nx, ny, nz, out, rings = 16, sectors = 32) {
  out.fill(0);
  const c = [0, 0, 0];
  const dw = (4 * Math.PI) / (rings * 2 * sectors);
  for (let i = -rings; i < rings; i++) {
    const y = (i + 0.5) / rings;
    const s = Math.sqrt(1 - y * y);
    for (let j = 0; j < sectors; j++) {
      const a = ((j + 0.5) * 2 * Math.PI) / sectors;
      const x = Math.cos(a) * s;
      const z = Math.sin(a) * s;
      const w = x * nx + y * ny + z * nz;
      if (w <= 0) continue;
      if (y > 0) skyRadiance(now, x, y, z, c);
      for (let k = 0; k < 3; k++) out[k] += (y > 0 ? c[k] : now.ground[k]) * w * dw;
    }
  }
  return out;
}
