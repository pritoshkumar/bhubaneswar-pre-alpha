// Poles, transformers and street lights of the local network. Pole length and rectangular solid section follow the PSC pole specification
// quoted in docs/references/props.md; the sections in millimetres and all fittings are MODELLED. No numbers, plates or agency names.
// Street side is -z, the line runs along x.
import { bar, hang, lerp, move, pose, shade } from '../parts.js';
import { model } from './define.js';

const PSC = [214, 210, 200];
const STEEL = [150, 154, 158];
const RUST = [150, 120, 100];
const PORCELAIN = [104, 58, 40];

/** Rectangular tapered column round the origin; w across the line of sight of the street, d along the line of the wires. */
function taper(b, w0, d0, w1, d1, y0, y1) {
  const at = (w, d, y) => [[-w / 2, y, d / 2], [w / 2, y, d / 2], [w / 2, y, -d / 2], [-w / 2, y, -d / 2]];
  const lo = at(w0, d0, y0);
  const hi = at(w1, d1, y1);
  for (let i = 0; i < 4; i++) b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]);
  return b.quad(hi[0], hi[1], hi[2], hi[3]);
}

const [LT_TOP, HT_TOP] = [6.5, 7.6];
const FOOT = -0.4;
/** Height of the shaft; its width and depth at the foot, width and depth at the top. The bigger ones carry the high-tension line. */
const shaft = (big) => (big ? [HT_TOP, 0.13, 0.29, 0.11, 0.17] : [LT_TOP, 0.105, 0.25, 0.09, 0.15]);
/** Distance of the street side of a shaft from its middle at height y. */
const front = (big, y) => {
  const [top, , d0, , d1] = shaft(big);
  return lerp(d0, d1, (y - FOOT) / (top - FOOT)) / 2;
};

/**
 * Something flat on the street side of a shaft, whose taper it follows: corners [x, y] counter-clockwise as seen from the street. It stands `out` metres
 * off, or the two would flicker, and its edges (`closed`: those from these corners on) reach back to the shaft.
 */
function onShaft(b, big, corners, out, closed = [0, 1, 2, 3]) {
  const at = ([x, y], off) => [x, y, -front(big, y) - off];
  b.quad(...corners.map((c) => at(c, out)));
  for (const i of closed) {
    const [p, q] = [corners[i], corners[(i + 1) % 4]];
    b.quad(at(p, 0), at(q, 0), at(q, out), at(p, out));
  }
}

function pscPole(b, d, big = false) {
  const [top, ...section] = shaft(big);
  b.use('concrete', PSC);
  taper(b, ...section, FOOT, top);
  if (d) return;
  // Earth wire and lifting hook.
  b.use('metal_paint', STEEL);
  onShaft(b, big, [[0.0325, -0.1], [0.0275, -0.1], [0.0275, top - 0.2], [0.0325, top - 0.2]], 0.006, [1, 3]);
  b.tube([[-0.05, 1.05, 0.11], [0, 1.14, 0.17], [0.05, 1.05, 0.11]], 0.006, 4, { caps: false });
}

/** Clamp around the shaft; closed below, or one would look up between the two. */
function hoop(b, x, z, y, w, d, h = 0.05) {
  b.use('metal_paint', RUST);
  b.boxAt(x, y, z, w, h, d, ['top']);
}

/** Pin or disc insulator standing at y; `free` = on nothing, so its foot shows. */
function insulator(b, d, x, y, z, s = 1, free = false) {
  b.use('flat', PORCELAIN);
  if (d) return void b.cylinder(x, z, 0.055 * s, y, y + 0.2 * s, 4);
  b.lathe(x, z, [...(free ? [[0, y]] : []), [0.025 * s, y], [0.078 * s, y + 0.045 * s], [0.03 * s, y + 0.08 * s], [0.06 * s, y + 0.13 * s], [0.028 * s, y + 0.2 * s]], 6);
}

/** Bundled low-tension cable clamp, eye hook and the tails that leave it. */
function abClamp(b, d, y) {
  if (d) return;
  hoop(b, 0, 0, y - 0.03, 0.125, 0.205);
  b.use('metal_paint', STEEL);
  bar(b, [0, y, -0.1], [0, y + 0.02, -0.2], 0.03, 0.02);
  b.use('rubber', [140, 140, 140]).boxAt(0, y - 0.07, -0.2, 0.13, 0.09, 0.055);
}

/** Bracket, arm and LED head. Returns nothing; the light sits at LAMP (local frame). */
function ledArm(b, d, y, reach, rise, rgb = STEEL) {
  b.use('metal_paint', rgb);
  if (d > 1) return;
  const end = [0, y + rise, -reach];
  b.tube([[0, y - 0.25, -0.08], [0, y + 0.05, -0.16], [0, y + rise * 0.8, -reach * 0.62], end], 0.022, d ? 3 : 5, { caps: false });
  b.at(pose(end[0], end[1], end[2], 0, -0.16), () => {
    b.use('metal_paint', [120, 124, 130]);
    b.box(-0.1, -0.03, -0.52, 0.1, 0.045, 0.06, ['bottom']);
    if (!d) for (let i = 0; i < 4; i++) b.box(-0.085 + i * 0.05, 0.045, -0.44, -0.075 + i * 0.05, 0.075, -0.1, ['bottom']);
    b.use('lamp', [255, 250, 240]).box(-0.085, -0.036, -0.5, 0.085, -0.03, -0.14, ['top', 'north', 'south', 'east', 'west']);
    b.use('metal_paint', [120, 124, 130]).box(-0.1, -0.031, -0.52, 0.1, -0.03, 0.06, ['top', 'north', 'south', 'east', 'west']);
  });
  if (!d) hoop(b, 0, 0, y - 0.28, 0.13, 0.23);
}

/** Slack fibre and television cable tied to the pole in loops, with a splice closure. */
function fibreLoops(b, d, y) {
  if (d) return void b.use('rubber', [150, 150, 150]).boxAt(0, y - 0.3, -0.16, 0.42, 0.36, 0.03);
  b.use('rubber', [150, 150, 156]);
  const ring = (cx, cy, r, z, squash, lean) => {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash, z + Math.sin(a) * lean]);
    }
    b.tube(pts, 0.006, 3, { caps: false });
  };
  ring(0.03, y - 0.15, 0.23, -0.17, 1.15, 0.03);
  ring(-0.02, y - 0.12, 0.2, -0.18, 1.3, -0.02);
  ring(0.08, y - 0.24, 0.26, -0.19, 0.95, 0.04);
  ring(-0.06, y - 0.2, 0.17, -0.2, 1.5, 0.02);
  b.use('rubber', [170, 170, 176]);
  b.tube([[-0.13, y - 0.28, -0.2], [0.17, y - 0.33, -0.2]], 0.055, 6);
}

/** Distribution box with its tails, about head height plus a bit. The lower tail runs down the shaft, where nobody's face comes near it. */
function poleBox(b, d, y, big, rgb = [168, 174, 168]) {
  b.use('metal_paint', rgb).box(-0.2, y, -0.33, 0.2, y + 0.55, -0.13);
  if (d) return;
  b.use('metal_paint', shade(rgb, 0.82)).box(-0.17, y + 0.04, -0.336, 0.17, y + 0.5, -0.33, ['south']);
  b.use('metal_rust').box(0.1, y + 0.24, -0.35, 0.125, y + 0.32, -0.336);
  b.use('rubber', [150, 150, 150]);
  b.tube(hang([-0.1, y + 0.55, -0.2], [0, 6.1, -0.16], 0.12, 5), 0.013, 4, { caps: false });
  b.tube(hang([0.08, y + 0.55, -0.2], [0.05, 6.1, -0.14], 0.04, 5), 0.011, 4, { caps: false });
  b.tube([[0.02, y, -0.2], ...[y - 0.22, -0.05].map((h) => [0.03, h, -front(big, h) - 0.011])], 0.013, 4, { caps: false });
}

/** Crusts of old paper on the street side of the shaft, one above the other beside the earth wire. No text. */
function streetWear(b, d, rng, big) {
  if (d) return;
  for (let i = 0; i < 3; i++) {
    b.use('flat', rng.pick([[196, 188, 168], [170, 90, 70], [186, 176, 120], [120, 140, 150]]));
    const [y, w, h] = [0.95 + 0.33 * i + rng.range(0, 0.1), rng.range(0.032, 0.058), rng.range(0.08, 0.21)];
    const x = rng.range(-0.045, 0.015 - w);
    onShaft(b, big, [[x + w, y], [x, y + 0.01], [x, y + h], [x + w, y + h - 0.02]], 0.005);
  }
}

export const WIRE = { ab: [0, 6.12, -0.2], htTop: [0, HT_TOP + 0.3, 0], htSide: 0.56, htY: 7.42, fibre: [0, 4.95, -0.18], lampLt: [0, 6.32, -1.72], lampHt: [0, 6.5, -1.9], drop: 5.95 };

function ltPole(b, d, rng, { lamp, box, loops }) {
  pscPole(b, d);
  if (d > 1) return;
  abClamp(b, d, WIRE.ab[1]);
  if (lamp) ledArm(b, d, 5.75, 1.3, 0.6);
  if (box) poleBox(b, d, 2.35, false);
  if (loops) fibreLoops(b, d, WIRE.fibre[1]);
  streetWear(b, d, rng, false);
}

function htPole(b, d, rng, { lamp, loops, box }) {
  pscPole(b, d, true);
  if (d > 1) return;
  // V cross-arm: pins at both ends and one on the pole top, line along x.
  b.use('metal_paint', RUST);
  for (const s of [-1, 1]) bar(b, [0, HT_TOP - 0.72, s * 0.06], [0, WIRE.htY - 0.05, s * WIRE.htSide], 0.065, 0.05, { up: [1, 0, 0] });
  if (!d) hoop(b, 0, 0, HT_TOP - 0.76, 0.15, 0.24, 0.07);
  for (const s of [-1, 1]) insulator(b, d, 0, WIRE.htY - 0.03, s * WIRE.htSide, 1.25);
  insulator(b, d, 0, HT_TOP, 0, 1.4);
  abClamp(b, d, WIRE.ab[1]);
  if (lamp) ledArm(b, d, 5.9, 1.5, 0.65);
  if (box) poleBox(b, d, 2.4, true);
  if (loops) fibreLoops(b, d, WIRE.fibre[1]);
  streetWear(b, d, rng, true);
}

const DP = 1.2; // half distance between the two poles

function transformer(b, d, y) {
  b.use('metal_paint', [142, 150, 150]);
  b.box(-0.48, y, -0.27, 0.48, y + 0.82, 0.27);
  b.box(-0.53, y + 0.82, -0.32, 0.53, y + 0.86, 0.32);
  if (d) {
    b.box(-0.42, y + 0.1, -0.5, 0.42, y + 0.72, 0.5, ['bottom']);
    b.tube([[0.62, y + 1.08, -0.3], [0.62, y + 1.08, 0.3]], 0.14, 5);
    return;
  }
  // Banks of cooling fins in front and behind.
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) b.box(-0.4 + i * 0.128, y + 0.1, s > 0 ? 0.27 : -0.52, -0.375 + i * 0.128, y + 0.72, s > 0 ? 0.52 : -0.27);
  b.tube([[0.62, y + 1.08, -0.34], [0.62, y + 1.08, 0.34]], 0.14, 10);
  b.tube([[0.56, y + 0.95, 0], [0.4, y + 0.86, 0]], 0.025, 5, { caps: false });
  for (const x of [-0.3, 0, 0.3]) {
    insulator(b, d, x, y + 0.86, 0.12, 1.7);
    insulator(b, d, x, y + 0.86, -0.18, 0.9);
  }
}

function doublePole(b, d, rng, { fence }) {
  for (const s of [-1, 1]) {
    b.at(move(s * DP, 0, 0, Math.PI / 2), () => pscPole(b, d, true));
  }
  if (d > 1) {
    b.use('metal_paint', [142, 150, 150]).box(-0.5, 2.95, -0.4, 0.5, 4, 0.4);
    b.use('metal_paint', RUST).box(-1.6, HT_TOP - 0.25, -0.06, 1.6, HT_TOP - 0.13, 0.06);
    return;
  }
  b.use('metal_paint', RUST);
  const channel = (y, z, half = DP + 0.35, h = 0.09) => b.box(-half, y, z - 0.03, half, y + h, z + 0.03);
  for (const z of [-0.2, 0.2]) channel(2.84, z, DP + 0.2, 0.1);
  for (const [y, z] of [[HT_TOP - 0.22, -0.15], [HT_TOP - 0.22, 0.15], [6.1, -0.15], [5.0, -0.15]]) if (!d || y > 7) channel(y, z);
  transformer(b, d, 2.94);
  for (const x of [-0.85, 0, 0.85]) {
    insulator(b, d, x, HT_TOP - 0.12, 0, 1.4, true);
    if (d) continue;
    insulator(b, d, x, 6.19, -0.15, 1.2);
    insulator(b, d, x, 5.09, -0.15, 1.2);
    insulator(b, d, x, 5.45, -0.15, 0.9, true);
    b.use('metal_paint', STEEL);
    b.tube([[x, HT_TOP + 0.12, 0], [x + 0.04, 6.9, -0.12], [x, 6.42, -0.15]], 0.006, 3, { caps: false });
    b.tube([[x, 6.4, -0.15], [x + 0.05, 5.95, -0.2], [x, 5.62, -0.15]], 0.006, 3, { caps: false });
    b.tube([[x, 5.3, -0.15], [x * 0.7, 4.8, -0.05], [x * 0.35, 4.15, 0.12]], 0.006, 3, { caps: false });
  }
  // Low-tension box on one leg with its cables.
  b.at(move(-DP, 0, 0, 0), () => {
    b.use('metal_paint', [150, 160, 150]).box(-0.32, 1.15, -0.412, 0.32, 1.95, -0.16);
    if (d) return;
    b.use('metal_paint', [128, 138, 130]).box(-0.28, 1.2, -0.42, -0.01, 1.9, -0.412, ['south']);
    b.box(0.01, 1.2, -0.42, 0.28, 1.9, -0.412, ['south']);
    b.use('rubber', [140, 140, 140]);
    for (let i = 0; i < 3; i++) b.tube(hang([-0.2 + i * 0.1, 1.95, -0.28], [DP - 0.35 + i * 0.1, 3.9, -0.2], 0.16 + i * 0.05, 7), 0.016, 4, { caps: false });
    for (let i = 0; i < 2; i++) b.tube([[0.05 + i * 0.1, 1.15, -0.28], [0.05 + i * 0.1, 0.5, -0.3], [0.04 + i * 0.1, -0.05, -0.26]], 0.017, 4, { caps: false });
  });
  b.use('concrete', [200, 196, 188]);
  for (const s of [-1, 1]) b.boxAt(s * DP, -0.15, 0, 0.55, 0.27, 0.55, ['bottom']);
  if (!fence) return;
  const [fx, fz, fh] = [1.85, 0.95, 1.55];
  b.use('metal_paint', [86, 112, 96]);
  const step = d ? 0.92 : 0.155;
  for (const [a, c] of [[[-fx, -fz], [fx, -fz]], [[fx, -fz], [fx, fz]], [[fx, fz], [-fx, fz]], [[-fx, fz], [-fx, -fz]]]) {
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const n = Math.round(l / step);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const post = i % (d ? 1 : 8) === 0;
      const r = post ? 0.045 : 0.012;
      b.boxAt(a[0] + (c[0] - a[0]) * t, post ? -0.1 : 0.12, a[1] + (c[1] - a[1]) * t, r, (post ? fh + 0.12 : fh - 0.12) - (post ? 0 : 0.12), r, post ? ['bottom'] : ['top', 'bottom']);
    }
    for (const y of [0.14, fh - 0.12]) bar(b, [a[0], y, a[1]], [c[0], y, c[1]], 0.03, 0.03, { open: true });
  }
}

function doubleLamp(b, d) {
  const [height, reach] = [7.4, 1.6];
  b.use('metal_paint', [176, 180, 182]);
  b.lathe(0, 0, [[0.085, -0.1], [0.08, 0.05], [0.042, height]], d ? 5 : 8);
  if (d > 1) return;
  if (!d) {
    b.use('concrete', [206, 202, 194]).boxAt(0, -0.2, 0, 0.42, 0.29, 0.42, ['bottom']);
    b.use('metal_paint', [160, 164, 166]).boxAt(0, 0.09, 0, 0.28, 0.02, 0.28, ['bottom']);
    b.box(-0.045, 0.55, -0.088, 0.045, 0.95, -0.06);
  }
  for (const turn of [0, Math.PI]) {
    b.at(move(0, 0, 0, turn), () => {
      b.use('metal_paint', [176, 180, 182]);
      b.tube([[0, height - 0.15, 0], [0, height + 0.12, -reach * 0.25], [0, height + 0.28, -reach]], 0.026, d ? 3 : 6, { caps: false });
      b.at(pose(0, height + 0.28, -reach, 0, -0.1), () => {
        b.use('metal_paint', [96, 100, 106]).box(-0.13, -0.035, -0.6, 0.13, 0.05, 0.06);
        b.use('lamp', [255, 250, 240]).box(-0.11, -0.042, -0.57, 0.11, -0.036, -0.14, ['top', 'north', 'south', 'east', 'west']);
      });
    });
  }
}

const MAST = 16;

function highMast(b, d) {
  b.use('metal_paint', [184, 188, 190]);
  b.lathe(0, 0, [[0.23, -0.1], [0.22, 0.4], [0.1, MAST]], d ? 6 : 12);
  b.use('metal_paint', [136, 140, 144]);
  b.lathe(0, 0, [[0.11, MAST - 0.1], [0.17, MAST - 0.08], [0.17, MAST + 0.06], [0.05, MAST + 0.16], [0, MAST + 0.17]], d ? 6 : 10);
  // The ring that is let down for repairs carries the floodlights.
  const [R, y] = [0.74, MAST - 0.42];
  const seg = d ? 8 : 20;
  b.tube(Array.from({ length: seg + 1 }, (_, i) => [Math.cos((i / seg) * Math.PI * 2) * R, y, -Math.sin((i / seg) * Math.PI * 2) * R]), 0.03, d ? 3 : 5, { caps: false });
  for (let i = 0; i < 4; i++) bar(b, [Math.cos(i * 1.571) * 0.1, y, Math.sin(i * 1.571) * 0.1], [Math.cos(i * 1.571) * R, y, Math.sin(i * 1.571) * R], 0.035, 0.05, { open: true });
  const n = d > 1 ? 4 : 8;
  for (let i = 0; i < n; i++) {
    b.at(pose(0, y, 0, ((i + 0.5) / n) * Math.PI * 2), () => {
      b.at(pose(0, -0.02, -R - 0.04, 0, -0.85), () => {
        b.use('metal_paint', [96, 100, 106]).box(-0.19, -0.34, -0.06, 0.19, 0.04, 0.06);
        b.use('lamp', [255, 250, 240]).box(-0.16, -0.31, -0.065, 0.16, 0.01, -0.06, ['top', 'bottom', 'east', 'west', 'south']);
      });
    });
  }
  if (d) return;
  b.use('concrete', [206, 202, 194]).boxAt(0, -0.3, 0, 1.3, 0.55, 1.3, ['bottom']);
  b.use('metal_paint', [170, 174, 176]).cylinder(0, 0, 0.36, 0.25, 0.29, 12);
  b.box(-0.09, 0.7, -0.235, 0.09, 1.35, -0.18);
}

function feederPillar(b, d) {
  b.use('concrete', [204, 200, 190]).box(-0.52, -0.2, -0.26, 0.52, 0.28, 0.26, ['bottom']);
  b.use('metal_paint', [150, 168, 158]).box(-0.46, 0.28, -0.21, 0.46, 1.4, 0.21, ['bottom']);
  b.box(-0.5, 1.4, -0.27, 0.5, 1.44, 0.25);
  if (d) return;
  b.use('metal_paint', [138, 156, 146]);
  for (const s of [0, 1]) {
    const x = -0.44 + s * 0.45;
    b.box(x, 0.33, -0.218, x + 0.43, 1.35, -0.21, ['south']);
    for (let i = 0; i < 4; i++) b.box(x + 0.09, 1.1 + i * 0.045, -0.226, x + 0.34, 1.118 + i * 0.045, -0.218, ['south']);
  }
  b.use('metal_rust').box(-0.05, 0.82, -0.236, -0.03, 0.94, -0.218);
  b.box(0.03, 0.82, -0.236, 0.05, 0.94, -0.218);
}

const POLE = { near: 32, mid: 130, far: 460, solid: [[-0.1, -0.16, 0.1, 0.16, 0, 6.4]], size: [-0.2, -0.18, 0.2, 0.18] };
const lt = (o) => model(`lt${Number(!!o.lamp)}${Number(!!o.box)}${Number(!!o.loops)}`, (b, d, rng) => ltPole(b, d, rng, o), { ...POLE, ...(o.lamp && { light: WIRE.lampLt }) });
const ht = (o) => model(`ht${Number(!!o.lamp)}${Number(!!o.loops)}`, (b, d, rng) => htPole(b, d, rng, o), { ...POLE, ...(o.lamp && { light: WIRE.lampHt }) });

export const power = {
  pole_lt: lt({ loops: true }),
  pole_lt_lamp: lt({ lamp: true }),
  pole_lt_lamp_loops: lt({ lamp: true, loops: true }),
  pole_lt_box: lt({ box: true, loops: true }),
  pole_ht: ht({ loops: true }),
  pole_ht_lamp: ht({ lamp: true }),
  pole_ht_lamp_loops: ht({ lamp: true, loops: true, box: true }),
  transformer_fenced: model('dpf', (b, d, rng) => doublePole(b, d, rng, { fence: true }), { near: 36, mid: 140, far: 460, solid: [[-1.88, -0.98, 1.88, 0.98, 0, 1.6], [-1.45, -0.3, 1.45, 0.3, 1.6, 7.6]], size: [-1.95, -1.05, 1.95, 1.05] }),
  transformer_open: model('dpo', (b, d, rng) => doublePole(b, d, rng, { fence: false }), {
    near: 36, mid: 140, far: 460, solid: [[-1.52, -0.42, -0.86, 0.28, 0, 7.6], [0.92, -0.28, 1.48, 0.28, 0, 7.6], [-0.86, -0.5, 0.92, 0.5, 2.8, 4.2]], size: [-1.6, -0.6, 1.6, 0.6],
  }),
  lamp_double: model('lamp2', doubleLamp, { near: 32, mid: 130, far: 460, solid: [[-0.21, -0.21, 0.21, 0.21, 0, 7.4]], size: [-0.25, -0.25, 0.25, 0.25], light: [0, 7.6, -1.9] }),
  high_mast: model('mast', highMast, { near: 45, mid: 220, far: 900, solid: [[-0.65, -0.65, 0.65, 0.65, 0, 0.25], { x: 0, z: 0, r: 0.24, y0: 0, y1: 16 }], size: [-0.8, -0.8, 0.8, 0.8], light: [0, 15.7, 0] }),
  feeder_pillar: model('pillar', feederPillar, { near: 24, mid: 90, solid: [[-0.52, -0.27, 0.52, 0.26, 0, 1.44]], size: [-0.55, -0.4, 0.55, 0.3] }),
};
