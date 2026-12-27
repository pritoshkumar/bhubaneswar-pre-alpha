// Moon position and phase for the real place and a real date.
// Largest periodic terms of the lunar theory as given by J. Meeus, Astronomical Algorithms, chapter 47; about 0.02 degrees.
import { ORIGIN } from '../shared/geo.js';

const RAD = Math.PI / 180;
const EARTH_RADIUS = 6378.14; // km
const MOON_RADIUS = 1737.4; // km
const DELTA_T = 69.2 / 86400; // terrestrial minus universal time in the 2020s, days

// [D, M, M', F, longitude (sin), distance km (cos)]
const LON = [
  [0, 0, 1, 0, 6.288774, -20905.355],
  [2, 0, -1, 0, 1.274027, -3699.111],
  [2, 0, 0, 0, 0.658314, -2955.968],
  [0, 0, 2, 0, 0.213618, -569.925],
  [0, 1, 0, 0, -0.185116, 48.888],
  [0, 0, 0, 2, -0.114332, -3.149],
  [2, 0, -2, 0, 0.058793, 246.158],
  [2, -1, -1, 0, 0.057066, -152.138],
  [2, 0, 1, 0, 0.053322, -170.733],
  [2, -1, 0, 0, 0.045758, -204.586],
  [0, 1, -1, 0, -0.040923, -129.62],
  [1, 0, 0, 0, -0.03472, 108.743],
  [0, 1, 1, 0, -0.030383, 104.755],
  [2, 0, 0, -2, 0.015327, 10.321],
  [0, 0, 1, 2, -0.012528, 0],
  [0, 0, 1, -2, 0.01098, 79.661],
  [4, 0, -1, 0, 0.010675, -34.782],
  [0, 0, 3, 0, 0.010034, -23.21],
  [4, 0, -2, 0, 0.008548, -21.636],
  [2, 1, -1, 0, -0.007888, 24.208],
  [2, 1, 0, 0, -0.006766, 30.824],
  [1, 0, -1, 0, -0.005163, -8.379],
  [1, 1, 0, 0, 0.004987, -16.675],
  [2, -1, 1, 0, 0.004036, -12.831],
  [2, 0, 2, 0, 0.003994, -10.445],
];

// [D, M, M', F, latitude (sin)]
const LAT = [
  [0, 0, 0, 1, 5.128122],
  [0, 0, 1, 1, 0.280602],
  [0, 0, 1, -1, 0.277693],
  [2, 0, 0, -1, 0.173237],
  [2, 0, -1, 1, 0.055413],
  [2, 0, -1, -1, 0.046271],
  [2, 0, 0, 1, 0.032573],
  [0, 0, 2, 1, 0.017198],
  [2, 0, 1, -1, 0.009266],
  [0, 0, 2, -1, 0.008822],
  [2, -1, 0, -1, 0.008216],
  [2, 0, -2, -1, 0.004324],
  [2, 0, 1, 1, 0.0042],
];

/**
 * { azimuth, altitude, dir, phase, illumination, angularRadius } in radians, seen from the place itself (parallax included,
 * refraction not). phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. illumination: lit part of the disc.
 */
export function moonPosition(epochMs, lat = ORIGIN.lat, lon = ORIGIN.lon) {
  const jd = epochMs / 86400000 + 2440587.5;
  const t = (jd + DELTA_T - 2451545) / 36525;
  const d = (297.8501921 + t * (445267.1114034 - 0.0018819 * t)) * RAD;
  const m = (357.5291092 + t * (35999.0502909 - 0.0001536 * t)) * RAD;
  const mp = (134.9633964 + t * (477198.8675055 + 0.0087414 * t)) * RAD;
  const f = (93.272095 + t * (483202.0175233 - 0.0036539 * t)) * RAD;
  let l = 218.3164477 + t * (481267.88123421 - 0.0015786 * t);
  let b = 0;
  let r = 385000.56;
  for (const [a, c, e, g, s, k] of LON) {
    const arg = a * d + c * m + e * mp + g * f;
    l += s * Math.sin(arg);
    r += k * Math.cos(arg);
  }
  for (const [a, c, e, g, s] of LAT) b += s * Math.sin(a * d + c * m + e * mp + g * f);
  const omega = (125.04 - 1934.136 * t) * RAD;
  const lambda = (l - 0.00478 * Math.sin(omega)) * RAD;
  const beta = b * RAD;
  const eps = (23.439291 - 0.0130042 * t + 0.00256 * Math.cos(omega)) * RAD;

  // Equatorial rectangular coordinates, then minus the observer: the moon is close enough for one degree of parallax.
  const cb = Math.cos(beta);
  const ex = r * cb * Math.cos(lambda);
  const ey = r * (cb * Math.sin(lambda) * Math.cos(eps) - Math.sin(beta) * Math.sin(eps));
  const ez = r * (cb * Math.sin(lambda) * Math.sin(eps) + Math.sin(beta) * Math.cos(eps));
  const theta = (((280.46061837 + 360.98564736629 * (jd - 2451545)) % 360) + lon) * RAD;
  const phi = lat * RAD;
  const px = ex - EARTH_RADIUS * Math.cos(phi) * Math.cos(theta);
  const py = ey - EARTH_RADIUS * Math.cos(phi) * Math.sin(theta);
  const pz = ez - EARTH_RADIUS * Math.sin(phi) * 0.9966;

  const east = -px * Math.sin(theta) + py * Math.cos(theta);
  const north = -Math.sin(phi) * (px * Math.cos(theta) + py * Math.sin(theta)) + pz * Math.cos(phi);
  const up = Math.cos(phi) * (px * Math.cos(theta) + py * Math.sin(theta)) + pz * Math.sin(phi);
  const dist = Math.hypot(east, north, up);

  const elongation = (((l - sunLongitude(t)) % 360) + 360) % 360;
  const phaseAngle = Math.acos(Math.max(-1, Math.min(1, cb * Math.cos(elongation * RAD))));
  return {
    azimuth: (Math.atan2(east, north) + 2 * Math.PI) % (2 * Math.PI),
    altitude: Math.asin(up / dist),
    dir: [east / dist, up / dist, -north / dist],
    phase: elongation / 360,
    illumination: (1 - Math.cos(phaseAngle)) / 2,
    angularRadius: Math.asin(MOON_RADIUS / dist),
  };
}

/** Geometric longitude of the sun in degrees; the same series as src/shared/sun.js. */
function sunLongitude(t) {
  const m = (357.52911 + t * (35999.05029 - 0.0001537 * t)) * RAD;
  return (
    280.46646 + t * (36000.76983 + 0.0003032 * t) +
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289
  );
}

/** Local sidereal time in radians: turns the star sphere. */
export function siderealTime(epochMs, lon = ORIGIN.lon) {
  const days = epochMs / 86400000 + 2440587.5 - 2451545;
  return ((((280.46061837 + 360.98564736629 * days + lon) % 360) + 360) % 360) * RAD;
}
