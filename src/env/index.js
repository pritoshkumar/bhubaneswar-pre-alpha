// Time of day, sun, moon and weather for the real place. No three.js: the simulation and the renderer share this object.
//
//   const env = createEnv({ epochMs, weather, seed, timeScale });
//   env.step(dt)                       dt in real seconds; the clock moves by dt * timeScale
//   env.state                          always the same object, see below; read only
//   env.set({ hour, date, weather })   hour 0..24 Indian time, date 'YYYY-MM-DD' or { year, month, day }, weather a kind or 'auto'
//   env.save() / env.load(data)        plain JSON; after a load the weather continues exactly as it would have without
//
// state = {
//   epochMs, hour, date: { year, month, day }, time,          time = real seconds simulated, for animation
//   sun:  { altitude, azimuth, dir },                         radians, azimuth clockwise from north, dir points to the sun
//   moon: { altitude, azimuth, dir, phase, illumination },
//   weather: { kind, cloud, rain, haze, wet, wind: [x, z], gust, mixing, mist, dust, held }
// }
// cloud 0..1 covered part of the sky; rain 0..1 (1 is about 25 mm/h); wet 0..1 how wet surfaces are; wind is the velocity of the
// air in m/s at 10 m (it points where the wind blows to); haze 0..1, see extinctionFromHaze() in weather.js; mixing is the depth of
// the haze layer in metres; mist 0..1 shallow mist above water and fields at dawn; dust 0..1 share of coarse dust.
import { istToEpoch, IST_OFFSET_MS, sunPosition } from '../shared/sun.js';
import { value2 } from '../shared/noise.js';
import { hash32, makeRng } from '../shared/rng.js';
import { moonPosition } from './moon.js';
import { inSeason, PARAMS, smooth01, SPELL_HOURS, spellWeights, TYPICAL_DATE, WEATHER_KINDS, weatherTarget } from './weather.js';

export { WEATHER_KINDS } from './weather.js';

/** A clear winter morning: the sun stands 14 degrees high in the south-east, the tank is still. */
export const DEFAULT_START = istToEpoch(2026, 12, 24, 7.5);
export const SAVE_SCHEMA = 1;

const NATURAL_CHANGE = 1500; // seconds of clock time for a change of weather that comes by itself
const CHOSEN_CHANGE = 12; // real seconds when somebody picks another weather

// Clouds gather before rain falls and rain ends before they open: each value moves in its own part of the change.
const WINDOW = { cloud: { rise: [0, 0.6], fall: [0.3, 1] }, rain: { rise: [0.55, 1], fall: [0, 0.45] } };

const finite = (x) => typeof x === 'number' && Number.isFinite(x);

function parseDate(date) {
  const p = typeof date === 'string' ? date.split('-').map(Number) : [date?.year, date?.month, date?.day];
  const [year, month, day] = p;
  if (![year, month, day].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > 31) throw new Error(`not a date: ${JSON.stringify(date)}`);
  return { year, month, day };
}

export function createEnv({ epochMs = DEFAULT_START, weather = 'auto', seed = 1, timeScale = 1 } = {}) {
  let noiseSeed = hash32('weather', seed) & 0xffff;
  const state = {
    epochMs,
    hour: 0,
    date: { year: 0, month: 0, day: 0 },
    time: 0,
    sun: { altitude: 0, azimuth: 0, dir: [0, 1, 0] },
    moon: { altitude: 0, azimuth: 0, dir: [0, 1, 0], phase: 0, illumination: 0 },
    weather: { kind: 'clear', cloud: 0, rain: 0, haze: 0, wet: 0, wind: [0, 0], gust: 0, mixing: 0, mist: 0, dust: 0, held: weather !== 'auto' },
  };
  const w = state.weather;

  const now = {}; // smoothed values before gusts
  const from = {};
  const to = {};
  let change = null; // { t, length, clock } while the weather is changing; clock: counts clock time instead of real time
  let spell = 0; // number of the current spell: the only state of the random sequence
  let spellEnd = 0; // epoch ms
  let skyAt = -Infinity; // epoch ms for which sun and moon were computed

  function place(ms) {
    state.epochMs = ms;
    const local = new Date(ms + IST_OFFSET_MS);
    state.date.year = local.getUTCFullYear();
    state.date.month = local.getUTCMonth() + 1;
    state.date.day = local.getUTCDate();
  }

  function sky(force) {
    // The sun moves by 0.004 degrees a second: once a second of clock time is enough.
    if (!force && Math.abs(state.epochMs - skyAt) < 1000) return;
    skyAt = state.epochMs;
    place(state.epochMs);
    Object.assign(state.sun, sunPosition(state.epochMs));
    const m = moonPosition(state.epochMs);
    state.moon.altitude = m.altitude;
    state.moon.azimuth = m.azimuth;
    state.moon.dir = m.dir;
    state.moon.phase = m.phase;
    state.moon.illumination = m.illumination;
  }

  const localHour = (ms) => (((ms + IST_OFFSET_MS) / 3600000) % 24 + 24) % 24;

  function newSpell(kind) {
    const rng = makeRng('spell', seed, spell);
    const [lo, hi] = SPELL_HOURS[kind];
    w.kind = kind;
    spellEnd = state.epochMs + rng.range(lo, hi) * 3600000;
  }

  /** Starts moving towards `kind`; the goal is fixed for the time at which the change ends, so nothing overshoots. */
  function changeTo(kind, length, clock) {
    newSpell(kind);
    for (const p of PARAMS) from[p] = now[p];
    const end = state.epochMs + length * 1000 * (clock ? 1 : timeScale);
    weatherTarget(kind, state.date.month, localHour(end), to);
    change = { t: 0, length: Math.max(1e-6, length), clock };
  }

  function arrive() {
    change = null;
    weatherTarget(w.kind, state.date.month, state.hour, now);
  }

  function publish() {
    w.cloud = now.cloud;
    w.rain = now.rain;
    w.haze = now.haze;
    w.mixing = now.mixing;
    w.mist = now.mist;
    w.dust = now.dust;
    // Gusts: two slow noises for strength and direction. The noise runs on the clock, so a saved walk continues unchanged.
    const t = (state.epochMs / 1000) % 1e6;
    const strength = value2(t / 23, 0.5, noiseSeed) * 0.6 + value2(t / 7, 3.5, noiseSeed) * 0.4;
    const turn = (value2(t / 41, 7.5, noiseSeed) - 0.5) * 0.9;
    w.gust = strength;
    const k = 0.45 + 1.1 * strength;
    const c = Math.cos(turn) * k;
    const s = Math.sin(turn) * k;
    w.wind[0] = now.windX * c - now.windZ * s;
    w.wind[1] = now.windX * s + now.windZ * c;
  }

  /** Rain wets a street within a few minutes; it dries in a quarter of an hour in sun and wind and over an hour under a grey sky. */
  function moisture(seconds) {
    if (w.rain > 0.01) w.wet += (1 - w.wet) * (1 - Math.exp((-seconds * w.rain) / 110));
    else if (w.wet > 0) {
      const sun = Math.max(0, Math.sin(state.sun.altitude)) * (1 - 0.8 * w.cloud);
      const rate = (0.18 + 1.6 * sun + 0.08 * Math.hypot(now.windX, now.windZ)) / 1500;
      w.wet = Math.max(0, w.wet - rate * seconds * (0.35 + 0.65 * w.wet));
      if (w.wet < 0.002) w.wet = 0;
    }
  }

  function advanceWeather(realSeconds, clockSeconds) {
    if (!change && !w.held && state.epochMs >= spellEnd) {
      spell++;
      changeTo(makeRng('next', seed, spell).weighted(spellWeights(state.date.month, state.hour, w.kind)), NATURAL_CHANGE, true);
    }
    if (change) {
      change.t += change.clock ? clockSeconds : realSeconds;
      const u = Math.min(1, change.t / change.length);
      for (const p of PARAMS) {
        const win = WINDOW[p]?.[to[p] >= from[p] ? 'rise' : 'fall'];
        const v = win ? (u - win[0]) / (win[1] - win[0]) : u;
        now[p] = from[p] + (to[p] - from[p]) * smooth01(v);
      }
      // A chosen weather should look right as soon as it has arrived: rain that was asked for has already been falling for a while.
      if (!change.clock && to.rain > 0) w.wet = Math.max(w.wet, smooth01((u - 0.55) / 0.45));
      if (u >= 1) arrive();
    } else weatherTarget(w.kind, state.date.month, state.hour, now);
    moisture(clockSeconds);
    publish();
  }

  function step(dt) {
    const clock = dt * timeScale;
    state.time += dt;
    state.epochMs += clock * 1000;
    state.hour = localHour(state.epochMs);
    sky(false);
    advanceWeather(dt, clock);
  }

  function set({ hour, date, weather: wanted, timeScale: scale, over = CHOSEN_CHANGE } = {}) {
    if (wanted !== undefined && wanted !== 'auto' && !WEATHER_KINDS.includes(wanted)) throw new Error(`unknown weather "${wanted}"; known: auto, ${WEATHER_KINDS.join(', ')}`);
    if (hour !== undefined && !finite(hour)) throw new Error(`hour is not a number: ${hour}`);
    if (scale !== undefined) timeScale = Math.max(0, Number(scale) || 0);

    let day = date !== undefined ? parseDate(date) : { ...state.date };
    if (wanted !== undefined && wanted !== 'auto' && date === undefined && !inSeason(wanted, day.month)) {
      // Summer dust under a December sun does not exist: the calendar follows the weather.
      const [month, d] = TYPICAL_DATE[wanted];
      day = { year: day.year, month, day: d };
    }
    const h = hour !== undefined ? Math.min(23.9999, Math.max(0, hour)) : state.hour;
    const moved = hour !== undefined || day.year !== state.date.year || day.month !== state.date.month || day.day !== state.date.day;
    if (moved) {
      place(istToEpoch(day.year, day.month, day.day, h));
      state.hour = localHour(state.epochMs);
      sky(true);
      // The rest of the spell moves along; a change that was under way is over at the new time.
      if (wanted === undefined) {
        newSpell(w.kind);
        arrive();
      }
    }
    if (wanted === 'auto') w.held = false;
    else if (wanted !== undefined) {
      w.held = true;
      if (wanted !== w.kind || change) {
        changeTo(wanted, over, false);
        if (over <= 0) {
          arrive();
          w.wet = now.rain > 0 ? 1 : w.wet;
        }
      } else arrive();
    }
    publish();
  }

  function save() {
    return {
      schema: SAVE_SCHEMA,
      seed,
      epochMs: state.epochMs,
      time: state.time,
      timeScale,
      kind: w.kind,
      held: w.held,
      wet: w.wet,
      spell,
      spellEnd,
      change: change && { ...change, from: { ...from }, to: { ...to } },
    };
  }

  /** Returns false and changes nothing when the data are not usable. */
  function load(data) {
    const ok =
      data && data.schema <= SAVE_SCHEMA && finite(data.epochMs) && finite(data.spellEnd) && Number.isInteger(data.spell) && WEATHER_KINDS.includes(data.kind) && data.wet >= 0 && data.wet <= 1;
    const c = ok && data.change;
    if (!ok || (c && !(finite(c.t) && c.length > 0 && PARAMS.every((p) => finite(c.from?.[p]) && finite(c.to?.[p]))))) return false;
    if (Number.isInteger(data.seed)) {
      seed = data.seed;
      noiseSeed = hash32('weather', seed) & 0xffff;
    }
    if (finite(data.timeScale) && data.timeScale >= 0) timeScale = data.timeScale;
    state.time = finite(data.time) ? data.time : 0;
    w.kind = data.kind;
    w.held = Boolean(data.held);
    w.wet = data.wet;
    spell = data.spell;
    spellEnd = data.spellEnd;
    place(data.epochMs);
    state.hour = localHour(state.epochMs);
    sky(true);
    arrive();
    if (c) {
      change = { t: c.t, length: c.length, clock: Boolean(c.clock) };
      Object.assign(from, c.from);
      Object.assign(to, c.to);
    }
    advanceWeather(0, 0);
    return true;
  }

  if (weather !== 'auto' && !WEATHER_KINDS.includes(weather)) throw new Error(`unknown weather "${weather}"; known: auto, ${WEATHER_KINDS.join(', ')}`);
  place(epochMs);
  state.hour = localHour(epochMs);
  sky(true);
  newSpell(weather === 'auto' ? 'clear' : weather);
  arrive();
  if (now.rain > 0) w.wet = 1;
  publish();

  return { state, step, set, save, load };
}
