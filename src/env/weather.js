// Art direction for a fictional sky. No observations or calendar inputs.
// Cloud, rain, haze, mist and dust are unitless. Mixing is a scene depth.
const looks = Object.freeze({
  clear:    { cloud: .14, rain: 0,   haze: .12, mixing: 1320, mist: .04, dust: .06, windX: .85, windZ: -.55 },
  haze:     { cloud: .32, rain: 0,   haze: .78, mixing:  390, mist: .46, dust: .13, windX: .35, windZ:  .25 },
  heat:     { cloud: .07, rain: 0,   haze: .52, mixing: 1510, mist: 0,   dust: .84, windX: 2.4, windZ:  .65 },
  overcast: { cloud: .87, rain: 0,   haze: .37, mixing:  870, mist: .17, dust: .04, windX: -.9, windZ: 1.45 },
  rain:     { cloud: .98, rain: .68, haze: .44, mixing:  680, mist: .29, dust: 0,   windX: -2.1, windZ: 1.8 },
});

export const WEATHER_KINDS = Object.freeze(Object.keys(looks));
export const PARAMS = Object.freeze(Object.keys(looks.clear));
const interval = Object.freeze([1.75, 4.25]);
export const SPELL_HOURS = Object.freeze(Object.fromEntries(WEATHER_KINDS.map(key => [key, interval])));

// Keep the clock arguments for the native environment interface.
export function spellWeights(_month, _hour, current) {
  return WEATHER_KINDS.map(key => [key, Number(key !== current)]);
}

export function weatherTarget(kind, _month, _hour, out = {}) {
  if (!WEATHER_KINDS.includes(kind)) throw new RangeError('Choose a weather preset');
  return Object.assign(out, looks[kind]);
}

const unit = x => Math.max(0, Math.min(1, x));
export const smooth01 = x => (1 - Math.cos(Math.PI * unit(x))) / 2;
export const extinctionFromHaze = haze => .000042 + .00072 * unit(haze) ** 2;
