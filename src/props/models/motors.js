// Parked scooters and commuter motorcycles, the most common things in front of a house. MODELLED after the classes and the published sizes in
// src/traffic/spec.js; no make, plates are blank. They run along x like the cycles that lean on a wall, front towards -x, and rest on their stands.
import { rotation, trs } from '../../shared/mesh.js';
import { ball, bar, lerp, pose, sheet, skin, wheel } from '../parts.js';
import { model } from './define.js';

const BLACK = [214, 212, 210]; // rubber is dark by itself
const DARK = [52, 52, 56];
const STEEL = [150, 152, 156];
const CHROME = [172, 174, 178];
const PLATE = [226, 226, 216];
const STEER = 0.42; // handlebars turned to the side of the stand

/** Rounded body along z, flat at both ends; rows: [z, half width, lowest, highest] from the front to the back. */
function hull(b, rows, sides, square = 0.7) {
  const last = rows.length - 1;
  const k = (v) => Math.sign(v) * Math.abs(v) ** square;
  const at = (a, j) => {
    const [z, w, y0, y1] = rows[j];
    return [k(Math.cos(a)) * w, lerp(y0, y1, 0.5 + 0.5 * k(Math.sin(a))), z];
  };
  skin(b, sides, last, (a, t) => at(a, Math.round(t * last)));
  for (const [j, turn] of [[0, -1], [last, 1]]) {
    const rim = Array.from({ length: sides }, (_, i) => at((turn * i * Math.PI * 2) / sides, j)).map(([x, y, z]) => b.vertex(x, y, z, 0, 0, turn, turn * x, y));
    for (let i = 1; i + 1 < sides; i++) b.tri(rim[0], rim[i], rim[i + 1]);
  }
}

/** Mudguard around the wheel at z, from angle a0 to a1; 0 = straight behind the axle, a quarter turn = above it. */
const mudguard = (b, z, R, a0, a1, half, d) => sheet(b, d ? 1 : 2, d ? 4 : 8, (u, v) => {
  const [q, r] = [a0 + (a1 - a0) * v, R + 0.025 + 0.02 * (1 - (2 * u - 1) ** 2)];
  return [half * (1 - 2 * u), R + Math.sin(q) * r, z + Math.cos(q) * r];
});

const smallWheel = (b, z, R, w, d) => b.at(pose(0, R, z, 0, 0, Math.PI / 2), () => {
  const n = d ? 9 : 18;
  b.use('rubber', BLACK).lathe(0, 0, d ? [[R * 0.6, -w / 2], [R, -w * 0.4], [R, w * 0.4], [R * 0.6, w / 2]] : [[R * 0.6, -w / 2], [R * 0.92, -w / 2], [R, -w / 4], [R, w / 4], [R * 0.92, w / 2], [R * 0.6, w / 2]], n);
  b.use('metal_paint', STEEL).lathe(0, 0, [[0, -w * 0.32], [R * 0.6, -w / 2]], n).lathe(0, 0, [[R * 0.6, w / 2], [0, w * 0.32]], n);
});

/** Grips, levers and mirrors of a handlebar whose ends lie at (+-x, y, z). */
function controls(b, x, y, z, d) {
  b.use('rubber', BLACK);
  for (const s of [-1, 1]) b.tube([[s * x, y, z], [s * (x - 0.12), y + 0.004, z - 0.045]], 0.018, d ? 4 : 7);
  if (d) return;
  for (const s of [-1, 1]) {
    b.use('metal_paint', STEEL).tube([[s * (x - 0.02), y - 0.01, z - 0.07], [s * (x - 0.15), y + 0.005, z - 0.085]], 0.005, 4);
    b.use('plastic', DARK).tube([[s * (x - 0.15), y, z - 0.05], [s * (x - 0.09), y + 0.15, z - 0.04]], 0.005, 4);
    // Mirror: a shallow oval shell, closed by the glass on the rider's side.
    b.at(trs(s * (x - 0.075), y + 0.18, z - 0.025, 0, 0.058, 0.038, 1), () => b.at(rotation(1, 0, 0, Math.PI / 2), () => {
      b.lathe(0, 0, [[0, -0.02], [1, 0]], 9);
      b.use('glass_dark').lathe(0, 0, [[1, 0], [0, 0]], 9);
    }));
  }
}

/** Tail lamp and a blank plate behind the wheel. */
function tail(b, z, y, d) {
  b.use('plastic', [172, 28, 24]).box(-0.07, y, z - 0.03, 0.07, y + 0.055, z + 0.012);
  b.use('plastic', DARK).box(-0.075, y - 0.27, z - 0.035, 0.075, y, z - 0.02);
  if (!d) b.use('metal_paint', PLATE).box(-0.1, y - 0.19, z - 0.02, 0.1, y - 0.085, z - 0.014);
}

function scooter(b, d, paint) {
  const R = 0.215;
  const n = d ? 6 : 10;
  smallWheel(b, 0.6, R, 0.09, d);
  // Everything that turns with the bars, around an upright axis at z = -0.5.
  b.at(pose(0, 0, -0.5, STEER), () => {
    smallWheel(b, -0.14, R, 0.09, d);
    b.use('metal_paint', paint);
    mudguard(b, -0.14, R, 0.2, 2.95, 0.075, d);
    ball(b, 0, 0.985, 0.08, 0.13, 0.075, 0.1);
    b.use('metal_paint', STEEL);
    for (const x of [-0.058, 0.058]) b.tube([[x, R, -0.14], [x, 0.5, -0.05]], 0.013, d ? 3 : 6, { caps: false });
    if (!d) b.box(-0.075, 0.49, -0.066, 0.075, 0.51, -0.034); // bridge, on the open ends of the fork
    b.use('plastic', [232, 232, 226]);
    ball(b, 0, 0.985, -0.005, 0.085, 0.045, 0.03);
    b.use('metal_paint', STEEL).tube([[-0.31, 1.0, 0.17], [-0.16, 1.0, 0.1], [0.16, 1.0, 0.1], [0.31, 1.0, 0.17]], 0.012, d ? 3 : 5);
    controls(b, 0.33, 1.0, 0.18, d);
  });
  // Leg shield, swept back to both sides, with the column behind it.
  b.use('metal_paint', paint);
  sheet(b, d ? 4 : 8, d ? 3 : 6, (u, v) => {
    const x = (0.17 + 0.085 * Math.sin(Math.PI * Math.min(1, v * 1.15))) * (1 - 2 * u);
    return [x, 0.26 + 0.68 * v, -0.53 + 0.11 * v + 1.9 * x * x];
  }, { thick: 0.006, under: [96, 96, 100] });
  if (!d) for (const s of [-1, 1]) ball(b.use('plastic', [214, 124, 40]), s * 0.155, 0.72, -0.43, 0.035, 0.024, 0.02);
  b.use('plastic', DARK).tube([[0, 0.3, -0.43], [0, 0.94, -0.35]], 0.042, d ? 4 : 8);
  b.box(-0.175, 0.24, -0.48, 0.175, 0.3, 0.04);
  b.use('metal_paint', paint);
  for (const s of [-1, 1]) b.box(s * 0.185 - 0.014, 0.23, -0.45, s * 0.185 + 0.014, 0.33, 0.1);
  hull(b, [[-0.02, 0.1, 0.26, 0.62], [0.05, 0.17, 0.24, 0.71], [0.26, 0.195, 0.29, 0.735], [0.5, 0.19, 0.39, 0.745], [0.7, 0.16, 0.45, 0.755], [0.84, 0.115, 0.55, 0.755], [0.9, 0.07, 0.64, 0.735]], n);
  b.use('rubber', BLACK);
  hull(b, [[-0.01, 0.09, 0.66, 0.75], [0.07, 0.15, 0.68, 0.79], [0.34, 0.168, 0.69, 0.8], [0.46, 0.168, 0.7, 0.825], [0.7, 0.145, 0.72, 0.83], [0.79, 0.09, 0.735, 0.8]], n, 0.55);
  b.use('plastic', DARK);
  mudguard(b, 0.6, R, -0.35, 1.9, 0.06, d);
  b.use('metal_paint', [112, 114, 118]).box(-0.17, 0.2, 0.2, -0.055, 0.33, 0.64);
  b.tube([[0.08, 0.2, 0.2], [0.12, 0.21, 0.42], [0.135, 0.26, 0.84]], (t) => (t < 0.4 ? 0.018 : 0.04), d ? 4 : 8);
  if (!d) b.use('metal_paint', STEEL).tube([[-0.13, 0.76, 0.6], [-0.12, 0.83, 0.86], [0.12, 0.83, 0.86], [0.13, 0.76, 0.6]], 0.011, 5);
  tail(b, 0.915, 0.655, d);
  if (!d) b.use('metal_paint', STEEL).tube([[-0.12, 0.26, 0.02], [-0.25, 0.02, 0.07]], 0.011, 5);
}

function motorcycle(b, d, paint) {
  const R = 0.3;
  const n = d ? 6 : 10;
  const wheels = { width: 0.075, spokes: 18, detail: d };
  b.at(pose(0, R, 0.62), () => wheel(b, R, wheels));
  b.at(pose(0, 0, -0.44, STEER), () => {
    b.at(pose(0, R, -0.18), () => wheel(b, R, wheels));
    b.use('metal_paint', paint);
    mudguard(b, -0.18, R, 0.3, 2.5, 0.055, d);
    ball(b, 0, 0.87, -0.045, 0.105, 0.12, 0.085);
    b.use('plastic', [236, 236, 230]);
    ball(b, 0, 0.855, -0.115, 0.075, 0.07, 0.025);
    b.use('metal_paint', CHROME);
    for (const x of [-0.085, 0.085]) b.tube([[x, R, -0.18], [x, 0.58, -0.09], [x, 0.958, 0.03]], (t) => (t < 0.55 ? 0.022 : 0.01), d ? 3 : 6, { caps: false }); // ends in the handlebar
    b.use('metal_paint', STEEL).tube([[-0.34, 1.01, 0.19], [-0.28, 1.03, 0.11], [-0.09, 0.96, 0.03], [0.09, 0.96, 0.03], [0.28, 1.03, 0.11], [0.34, 1.01, 0.19]], 0.011, d ? 3 : 5);
    controls(b, 0.36, 1.01, 0.22, d);
  });
  b.use('metal_paint', paint);
  hull(b, [[-0.37, 0.05, 0.74, 0.84], [-0.29, 0.115, 0.7, 0.91], [-0.08, 0.14, 0.7, 0.935], [0.08, 0.11, 0.72, 0.88], [0.15, 0.06, 0.74, 0.81]], d ? 7 : 12);
  hull(b, [[0.1, 0.08, 0.52, 0.72], [0.24, 0.125, 0.47, 0.75], [0.44, 0.115, 0.58, 0.77], [0.68, 0.09, 0.68, 0.785], [0.92, 0.045, 0.73, 0.78]], n);
  b.use('rubber', BLACK);
  hull(b, [[0.04, 0.07, 0.73, 0.81], [0.14, 0.12, 0.74, 0.825], [0.42, 0.135, 0.76, 0.835], [0.7, 0.12, 0.78, 0.865], [0.82, 0.07, 0.79, 0.84]], n, 0.55);
  // Engine under a finned cylinder, cradle, silencer.
  b.use('metal_paint', [122, 124, 128]);
  b.box(-0.12, 0.25, -0.12, 0.12, 0.45, 0.2);
  if (d) b.box(-0.08, 0.45, -0.16, 0.08, 0.66, 0.02);
  else {
    b.at(pose(0, 0.44, -0.05, 0, -0.18), () => { for (let i = 0; i < 6; i++) b.box(-0.09, i * 0.036, -0.08, 0.09, i * 0.036 + 0.016, 0.09); });
    b.at(pose(0, 0.35, 0.05, 0, 0, Math.PI / 2), () => b.cylinder(0, 0, 0.085, -0.15, 0.15, 14, { bottom: true }));
  }
  b.use('metal_paint', DARK);
  bar(b, [0, 0.8, -0.38], [0, 0.3, -0.2], 0.035);
  for (const x of [-0.075, 0.075]) bar(b, [x, 0.33, 0.12], [x, R, 0.62], 0.025, 0.04);
  mudguard(b, 0.62, R, -0.25, 1.75, 0.06, d);
  if (!d) b.box(-0.105, 0.27, 0.16, -0.085, 0.38, 0.62);
  b.use('metal_paint', CHROME);
  b.tube([[0.05, 0.56, -0.13], [0.09, 0.34, -0.24], [0.11, 0.24, -0.1], [0.13, 0.25, 0.3], [0.14, 0.3, 0.88]], (t) => (t < 0.7 ? 0.018 : 0.042), d ? 4 : 8);
  for (const s of [-1, 1]) {
    if (d) continue;
    b.use('metal_paint', DARK).tube([0, 0.15, 0.2, 0.8, 0.85, 1].map((t) => [s * (0.1 + 0.01 * t), 0.33 + 0.37 * t, 0.6 - 0.13 * t]), (t) => (t < 0.2 || t > 0.8 ? 0.014 : 0.024), 6);
    // The guard before the rider's legs that nearly every one of them carries.
    b.use('metal_paint', CHROME).tube([[0, 0.66, -0.36], [s * 0.23, 0.64, -0.35], [s * 0.27, 0.56, -0.33], [s * 0.27, 0.4, -0.29], [s * 0.08, 0.3, -0.18]], 0.011, 5);
  }
  if (!d) {
    b.tube([[-0.12, 0.8, 0.6], [-0.1, 0.86, 0.93], [0.1, 0.86, 0.93], [0.12, 0.8, 0.6]], 0.011, 5);
    // Cloth guard on the left side for the one who sits sideways, foot rests.
    b.tube([[-0.15, 0.62, 0.36], [-0.15, 0.34, 0.42], [-0.15, 0.34, 0.8], [-0.15, 0.66, 0.84]], 0.008, 4);
    for (const z of [0.5, 0.58, 0.66, 0.74]) b.tube([[-0.15, 0.34, z], [-0.15, 0.64, z + 0.02]], 0.004, 3);
    b.use('rubber', BLACK).tube([[-0.24, 0.3, 0.02], [0.24, 0.3, 0.02]], 0.014, 5);
  }
  tail(b, 0.945, 0.7, d);
  if (!d) b.use('metal_paint', STEEL).tube([[-0.1, 0.28, 0.06], [-0.27, 0.02, 0.1]], 0.011, 5);
}

const RULES = { near: 17, mid: 75, solid: [[-0.9, -0.24, 0.92, 0.3, 0, 1.0]], size: [-0.98, -0.36, 1.0, 0.46] };
const parked = (build, paint, lean) => (b, d) => b.at(pose(0, 0, 0, Math.PI / 2), () => b.at(pose(0, 0, 0, 0, 0, lean), () => build(b, d, paint)));

export const motors = {
  scooter_white: model('scooter', parked(scooter, [214, 214, 206], 0.11), RULES),
  scooter_red: model('scooter', parked(scooter, [150, 34, 34], 0.11), RULES),
  scooter_grey: model('scooter', parked(scooter, [92, 104, 118], 0.11), RULES),
  motorcycle_black: model('motorcycle', parked(motorcycle, [36, 38, 42], 0.12), RULES),
  motorcycle_red: model('motorcycle', parked(motorcycle, [134, 28, 30], 0.12), RULES),
  motorcycle_blue: model('motorcycle', parked(motorcycle, [38, 62, 112], 0.12), RULES),
};
