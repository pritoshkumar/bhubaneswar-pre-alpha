// Seasonal weather of coastal Odisha as target values for five states. Pure functions; src/env/index.js moves between them.
//
// Sources: rainy days, rainfall and sunshine hours per month are the 1991-2020 normals of Bhubaneswar airport (IMD, as tabulated on
// Wikipedia, "Bhubaneswar"); the aerosol column lies in the range 0.39-0.96 measured there (Mukherjee and Vinoj 2020, Natural Hazards
// 102, 591-605) and the visual range follows the measured seasons, under 9 km in winter to under 27 km in the monsoon (J. Earth Syst.
// Sci. 2022, 10.1007/s12040-022-02043-4). Wind directions and speeds, the daily course and the length of spells are modelled.

export const WEATHER_KINDS = Object.freeze(['clear', 'haze', 'heat', 'overcast', 'rain']);

/** Month in which each state is typical (index 0 = January): used when somebody asks for a state out of its season. */
export const TYPICAL_DATE = Object.freeze({ haze: [1, 8], heat: [5, 15], overcast: [7, 20], rain: [7, 20] });
const SEASON = { haze: [10, 11, 0, 1, 2], heat: [2, 3, 4, 5], overcast: [4, 5, 6, 7, 8, 9], rain: [2, 3, 4, 5, 6, 7, 8, 9, 10] };

export const inSeason = (kind, month) => !SEASON[kind] || SEASON[kind].includes(month - 1);

const RAINY_DAYS = [0.8, 1.1, 1.4, 2.2, 4.5, 9.9, 15.0, 15.6, 12.7, 7.9, 1.5, 0.4];
const SUNSHINE = [253.4, 234.0, 237.8, 238.8, 242.9, 140.7, 107.2, 128.6, 150.8, 221.8, 217.5, 255.0]; // hours per month
const DAYLIGHT = [10.95, 11.4, 12.0, 12.6, 13.1, 13.35, 13.25, 12.85, 12.25, 11.65, 11.1, 10.85]; // hours per day
const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const sunFraction = (month) => SUNSHINE[month - 1] / (DAYS[month - 1] * DAYLIGHT[month - 1]);

// Wind by month: compass bearing it comes FROM and usual speed in m/s at 10 m in the afternoon.
const WIND_FROM = [20, 60, 190, 195, 195, 205, 225, 225, 210, 20, 10, 10];
const WIND_SPEED = [1.8, 2.2, 3.4, 4.4, 4.6, 3.9, 3.5, 3.3, 2.6, 1.9, 1.9, 1.8];

// Surface extinction per metre at haze 0 and haze 1 (visual range 39 km and 1 km).
const BETA_CLEAN = 1e-4;
const BETA_DENSE = 4e-3;
const SPAN = Math.log(BETA_DENSE / BETA_CLEAN);

/** `haze` 0..1 is the logarithm of the aerosol extinction near the ground. */
export const extinctionFromHaze = (haze) => BETA_CLEAN * Math.exp(SPAN * haze);
export const hazeFromExtinction = (beta) => Math.min(1, Math.max(0, Math.log(beta / BETA_CLEAN) / SPAN));
/** Distance in metres at which a dark object just disappears against the sky (Koschmieder, 2 % contrast). */
export const visualRange = (haze) => 3.912 / extinctionFromHaze(haze);

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth01 = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** 1 around the given hour, 0 further away than `half` hours, periodic over the day. */
const around = (hour, centre, half) => {
  const d = Math.abs(((hour - centre + 36) % 24) - 12);
  return 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, d / half));
};

/** How far the lowest air has been stirred: 0 on a still morning, 1 in mid-afternoon. */
const stirred = (hour) => around(hour, 14.5, 7.5);

const KIND = {
  // column = aerosol optical depth at 550 nm, low/high = depth of the haze layer in metres on a still morning and in the afternoon,
  // mist = share of the shallow ground mist of a winter dawn.
  // Clear air is thinner than the monthly mean on purpose: the Lingaraj tower has to stand out 560 m away across the tank at half past
  // seven (tests/render/atmos/contrast.test.js). Days like the mean are the state `haze`.
  clear: { cloud: 0.2, rain: 0, column: 0.27, low: 900, high: 1500, mist: 0.55, dust: 0.1, breeze: 1 },
  haze: { cloud: 0.12, rain: 0, column: 0.62, low: 560, high: 1300, mist: 1, dust: 0.05, breeze: 0.6 },
  heat: { cloud: 0.1, rain: 0, column: 0.52, low: 1100, high: 2300, mist: 0, dust: 0.5, breeze: 1.25 },
  overcast: { cloud: 0.93, rain: 0, column: 0.24, low: 900, high: 1300, mist: 0.1, dust: 0, breeze: 1.05 },
  rain: { cloud: 1, rain: 0.75, column: 0.2, low: 900, high: 1100, mist: 0, dust: 0, breeze: 1.5 },
};
/** Months with cool, still nights, in which the air over water and fields turns milky before sunrise (0..1, modelled). */
const COOL_NIGHTS = [1, 0.8, 0.3, 0, 0, 0, 0, 0, 0, 0.2, 0.7, 1];

export const PARAMS = Object.freeze(['cloud', 'rain', 'haze', 'mixing', 'mist', 'dust', 'windX', 'windZ']);

/** Target values of a state at a month (1-12) and local hour. Writes into `out` and returns it. */
export function weatherTarget(kind, month, hour, out = {}) {
  const k = KIND[kind];
  const m = month - 1;
  const day = stirred(hour);
  out.cloud = clamp01(k.cloud + (kind === 'clear' ? 0.16 * day * (1.2 - sunFraction(month)) : 0));
  out.rain = k.rain;
  out.mixing = k.low + (k.high - k.low) * day;
  out.haze = hazeFromExtinction(k.column / out.mixing);
  // The mist forms after midnight, is thickest around sunrise and has gone two hours later.
  out.mist = k.mist * COOL_NIGHTS[m] * smooth01(hour / 5) * (1 - smooth01((hour - 6.6) / 2.6));
  out.dust = k.dust;
  // Still mornings, a breeze after noon; in winter the air hardly moves before nine.
  const speed = WIND_SPEED[m] * k.breeze * (0.32 + 0.68 * day);
  const towards = ((WIND_FROM[m] + 180) * Math.PI) / 180;
  out.windX = speed * Math.sin(towards);
  out.windZ = -speed * Math.cos(towards);
  return out;
}

/** Relative likelihood of each state as the next spell. */
export function spellWeights(month, hour, previous) {
  const m = month - 1;
  const sunny = sunFraction(month);
  const afternoon = around(hour, 16, 6);
  const morning = around(hour, 6, 6);
  const w = {
    clear: sunny,
    haze: [0.5, 0.35, 0.12, 0, 0, 0, 0, 0, 0, 0.05, 0.3, 0.5][m] * (0.2 + morning),
    heat: [0, 0, 0.3, 0.7, 0.8, 0.25, 0, 0, 0, 0, 0, 0][m] * around(hour, 13, 5),
    overcast: Math.max(0.02, 0.8 - sunny),
    rain: (RAINY_DAYS[m] / DAYS[m]) * (0.25 + 0.75 * afternoon),
  };
  w[previous] *= 0.35; // a spell that has just ended seldom starts again at once
  if (previous !== 'overcast' && previous !== 'rain') w.rain *= 0.4; // showers mostly grow out of a covered sky
  return WEATHER_KINDS.map((k) => [k, w[k]]);
}

/** Length of a spell in hours: [shortest, longest]. */
export const SPELL_HOURS = Object.freeze({ clear: [3, 8], haze: [2, 5], heat: [3, 7], overcast: [2, 6], rain: [0.3, 1.4] });
