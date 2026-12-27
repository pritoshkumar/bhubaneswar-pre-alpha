// How much moves, and what. All numbers are MODELLED: no traffic count for these streets was found.
// The motorised split leans on the city-wide 2023 trip shares (two-wheelers 55 %, autos 17 %, cars 7 %, other modes incl. cycles
// and walking 13 %; see SOURCES.modeShare), then tilts lanes towards small vehicles.

// Share of the daily peak for each hour, 0..23. Early temple visits, a midday lull, a long evening market peak.
const VEHICLE_HOURS = [0.05, 0.03, 0.03, 0.04, 0.1, 0.25, 0.45, 0.65, 0.85, 0.95, 0.9, 0.8, 0.7, 0.6, 0.55, 0.6, 0.75, 0.9, 1, 1, 0.85, 0.6, 0.3, 0.12];
const WALKER_HOURS = [0.02, 0.01, 0.01, 0.05, 0.25, 0.5, 0.75, 0.8, 0.8, 0.75, 0.65, 0.5, 0.4, 0.35, 0.35, 0.5, 0.75, 0.95, 1, 0.95, 0.75, 0.45, 0.18, 0.06];

const curve = (table, hour) => {
  const h = ((hour % 24) + 24) % 24;
  const i = Math.floor(h);
  return table[i] + (table[(i + 1) % 24] - table[i]) * (h - i);
};

export const vehicleLevel = (env) => curve(VEHICLE_HOURS, env.hour ?? 10) * (1 - 0.35 * (env.weather?.rain ?? 0));
export const walkerLevel = (env) => curve(WALKER_HOURS, env.hour ?? 10) * (1 - 0.6 * (env.weather?.rain ?? 0));

/** Vehicles per kilometre of lane (one direction) at the peak, by importance of the street (rankOf). */
export const VEHICLES_PER_KM = [3, 5, 8, 18, 24, 28, 28];

/** People per kilometre of walking line at the peak. */
export const WALKERS_PER_KM = [16, 22, 26, 34, 30, 24, 20];

/** Vehicle classes offered on a street of this rank: [name, weight]. */
export function vehicleMix(rank, env) {
  const rain = env.weather?.rain ?? 0;
  const night = (env.hour ?? 10) < 5 || (env.hour ?? 10) > 22;
  const dry = 1 - 0.5 * rain;
  const small = rank <= 2;
  return [
    ['motorbike', 34 * dry],
    ['scooter', 21 * dry],
    ['auto', small ? 11 : 17],
    ['erickshaw', night ? 1 : small ? 6 : 5],
    ['bicycle', (small ? 16 : 9) * dry],
    ['cycle_rickshaw', night ? 0.5 : 4],
    ['goods_tricycle', night ? 0.2 : 3],
    ['hatchback', small ? 2.5 : 8],
    ['mini_truck', small ? 1 : 3],
  ];
}
