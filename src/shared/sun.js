// Sun position for the real place and a real date (NOAA low-accuracy formulae, good to about 0.02 degrees).
import { ORIGIN } from './geo.js';

const RAD = Math.PI / 180;
export const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** Epoch milliseconds for a wall-clock time in India (UTC+5:30, no daylight saving). */
export function istToEpoch(year, month, day, hours) {
  return Date.UTC(year, month - 1, day) + hours * 3600 * 1000 - IST_OFFSET_MS;
}

/** { azimuth, altitude, dir } in radians; azimuth clockwise from north; dir = unit vector towards the sun (x, y, z). */
export function sunPosition(epochMs, lat = ORIGIN.lat, lon = ORIGIN.lon) {
  const jd = epochMs / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360;
  const m = (357.52911 + t * (35999.05029 - 0.0001537 * t)) * RAD;
  const c =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289;
  const omega = (125.04 - 1934.136 * t) * RAD;
  const lambda = (l0 + c - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const eps = (23.439291 - 0.0130042 * t + 0.00256 * Math.cos(omega)) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (280.46061837 + 360.98564736629 * (jd - 2451545)) % 360;
  const ha = (gmst + lon) * RAD - ra;
  const phi = lat * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const altitude = Math.asin(sinAlt);
  const azimuth =
    (Math.atan2(-Math.sin(ha), Math.tan(decl) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha)) +
      2 * Math.PI) %
    (2 * Math.PI);
  const ca = Math.cos(altitude);
  return {
    azimuth,
    altitude,
    dir: [ca * Math.sin(azimuth), sinAlt, -ca * Math.cos(azimuth)],
  };
}
