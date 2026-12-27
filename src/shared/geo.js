// Local metric frame for the whole project.
// Transverse Mercator on WGS84, scale 1 on the central meridian, centred on ORIGIN.
// World axes: x = east, y = up, z = SOUTH (so north is -z), metres.

export const ORIGIN = Object.freeze({ lat: 20.241, lon: 85.838 });

const A_ELL = 6378137;
const F = 1 / 298.257223563;
const N1 = F / (2 - F);
const E = (2 * Math.sqrt(N1)) / (1 + N1);
const N2 = N1 * N1;
const N3 = N2 * N1;
const N4 = N3 * N1;
const RECT = (A_ELL / (1 + N1)) * (1 + N2 / 4 + N4 / 64);
const ALPHA = [
  N1 / 2 - (2 * N2) / 3 + (5 * N3) / 16 + (41 * N4) / 180,
  (13 * N2) / 48 - (3 * N3) / 5 + (557 * N4) / 1440,
  (61 * N3) / 240 - (103 * N4) / 140,
  (49561 * N4) / 161280,
];
const BETA = [
  N1 / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360,
  N2 / 48 + N3 / 15 - (437 * N4) / 1440,
  (17 * N3) / 480 - (37 * N4) / 840,
  (4397 * N4) / 161280,
];
const RAD = Math.PI / 180;

function conformalTan(latRad) {
  const s = Math.sin(latRad);
  return Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
}

function northing(latRad) {
  const xi0 = Math.atan2(conformalTan(latRad), 1);
  let xi = xi0;
  for (let j = 0; j < 4; j++) xi += ALPHA[j] * Math.sin(2 * (j + 1) * xi0);
  return RECT * xi;
}

const N0 = northing(ORIGIN.lat * RAD);

/** WGS84 degrees -> [x, z] metres. */
export function lonLatToLocal(lon, lat) {
  const t = conformalTan(lat * RAD);
  const dl = (lon - ORIGIN.lon) * RAD;
  const c = Math.cos(dl);
  const xi0 = Math.atan2(t, c);
  const eta0 = Math.asinh(Math.sin(dl) / Math.hypot(t, c));
  let xi = xi0;
  let eta = eta0;
  for (let j = 0; j < 4; j++) {
    const k = 2 * (j + 1);
    xi += ALPHA[j] * Math.sin(k * xi0) * Math.cosh(k * eta0);
    eta += ALPHA[j] * Math.cos(k * xi0) * Math.sinh(k * eta0);
  }
  return [RECT * eta, -(RECT * xi - N0)];
}

/** [x, z] metres -> { lon, lat } degrees. */
export function localToLonLat(x, z) {
  const xi = (-z + N0) / RECT;
  const eta = x / RECT;
  let xi0 = xi;
  let eta0 = eta;
  for (let j = 0; j < 4; j++) {
    const k = 2 * (j + 1);
    xi0 -= BETA[j] * Math.sin(k * xi) * Math.cosh(k * eta);
    eta0 -= BETA[j] * Math.cos(k * xi) * Math.sinh(k * eta);
  }
  const sh = Math.sinh(eta0);
  const c = Math.cos(xi0);
  const target = Math.sin(xi0) / Math.hypot(sh, c);
  // Newton on the conformal latitude; converges in two or three steps at this latitude.
  let tau = target;
  for (let i = 0; i < 6; i++) {
    const root = Math.hypot(1, tau);
    const sigma = Math.sinh(E * Math.atanh((E * tau) / root));
    const value = tau * Math.hypot(1, sigma) - sigma * root;
    const step =
      ((target - value) / Math.hypot(1, value)) *
      ((1 + (1 - E * E) * tau * tau) / ((1 - E * E) * root));
    tau += step;
    if (Math.abs(step) < 1e-14) break;
  }
  return { lat: Math.atan(tau) / RAD, lon: ORIGIN.lon + Math.atan2(sh, c) / RAD };
}

/** Compass bearing (degrees clockwise from north) of the direction (dx, dz). */
export function bearingDeg(dx, dz) {
  return (Math.atan2(dx, -dz) / RAD + 360) % 360;
}

/** Unit [dx, dz] for a compass bearing in degrees. */
export function bearingToDir(deg) {
  return [Math.sin(deg * RAD), -Math.cos(deg * RAD)];
}
