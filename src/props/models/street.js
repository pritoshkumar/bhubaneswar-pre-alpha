// Things that stand about in the lanes: water, seats, bins, boards, cycles, pots, tulsi plinths, washing. MODELLED; nothing carries writing.
import { ball, bar, basket, bucket, drum, hang, jar, mound, move, plankBench, pole, pose, sack, shade, sheet, speckle, stool, vessel, wheel, WHITE } from '../parts.js';
import { model } from './define.js';

const TERRACOTTA = [158, 90, 62];
const LIME = [236, 232, 220];

// ---- water ----------------------------------------------------------------------------------------------------

/** Deep-well hand pump on its concrete apron with a drain channel. Head, long arm, spout; the pedestal stands on three legs. */
function handPump(b, d) {
  const R = 0.72;
  b.use('concrete', [206, 200, 190]);
  b.cylinder(0, 0, R, -0.2, 0.08, d ? 8 : 18);
  if (!d) b.lathe(0, 0, [[R, 0.08], [R, 0.14], [R - 0.09, 0.14], [R - 0.11, 0.081]], 18);
  if (!d) {
    for (const s of [-1, 1]) b.box(s > 0 ? 0.05 : -0.14, -0.1, -1.08, s > 0 ? 0.14 : -0.05, 0.1, -R + 0.06, ['bottom']);
    b.use('concrete', [150, 146, 136]).box(-0.05, -0.1, -1.08, 0.05, 0.03, -R + 0.06, ['bottom']);
  }
  const blue = [70, 116, 150];
  b.use('metal_paint', blue);
  b.lathe(0, 0, [[0.085, 0.08], [0.085, 0.62], [0.1, 0.63], [0.1, 0.66], [0.085, 0.67], [0.085, 0.9]], d ? 6 : 10);
  if (!d) for (let i = 0; i < 3; i++) bar(b, [Math.cos(i * 2.094) * 0.24, 0.05, Math.sin(i * 2.094) * 0.24], [Math.cos(i * 2.094) * 0.08, 0.42, Math.sin(i * 2.094) * 0.08], 0.035, 0.02);
  b.box(-0.13, 0.9, -0.15, 0.13, 0.94, 0.15);
  b.box(-0.09, 0.94, -0.12, 0.09, 1.22, 0.14);
  b.tube([[0, 0.8, -0.06], [0, 0.8, -0.26], [0, 0.72, -0.36], [0, 0.6, -0.37]], 0.032, d ? 4 : 8, { caps: true });
  // Handle: square bar through the head, long arm to the back and down.
  b.use('metal_paint', [120, 124, 126]);
  bar(b, [0, 1.12, -0.2], [0, 1.06, 0.22], 0.035, 0.05);
  bar(b, [0, 1.07, 0.18], [0, 0.72, 1.16], 0.03, 0.035);
}

/** Municipal tap post on a small wet slab with a plastic pot waiting. */
function tapPost(b, d) {
  b.use('concrete', [196, 190, 178]).box(-0.55, -0.2, -0.4, 0.55, 0.06, 0.31, ['bottom']);
  b.use('concrete', [218, 212, 200]).box(-0.12, 0.06, 0.1, 0.12, 0.98, 0.28, ['bottom']);
  b.use('metal_paint', [150, 154, 156]);
  b.tube([[0, 0.72, 0.11], [0, 0.72, -0.04], [0, 0.66, -0.08]], 0.016, d ? 3 : 6);
  if (d) return void b.use('plastic', [196, 84, 44]).cylinder(0.05, -0.18, 0.14, 0.06, 0.36, 6);
  b.use('brass').boxAt(0, 0.735, -0.02, 0.07, 0.02, 0.015);
  waterPot(b, 0.02, 0.06, -0.16, 0.16, [202, 88, 46], 0);
  bucket(b, -0.33, 0.06, -0.22, 0.13, 0.25, [54, 112, 160]);
}

/** The narrow-necked plastic or metal pot every household carries to the tap. */
function waterPot(b, x, y, z, r, rgb, d, mat = 'plastic') {
  b.use(mat, rgb);
  const p = [[r * 0.5, 0], [r * 0.86, r * 0.3], [r, r * 0.8], [r * 0.88, r * 1.3], [r * 0.45, r * 1.62], [r * 0.4, r * 1.8], [r * 0.56, r * 1.95]];
  if (d) return b.lathe(x, z, p.filter((_, i) => i % 2 === 0).map(([q, h]) => [q, y + h]), 7);
  return vessel(b, x, y, z, p, { segs: 12, inside: shade(rgb, 0.4) });
}

/** Plastic roto tank on a masonry or angle-iron stand, with taps. */
function waterTank(b, d, rng, { rgb }) {
  b.use('brick', [226, 216, 206]);
  b.box(-0.58, -0.2, -0.54, 0.58, 0.62, 0.54, ['bottom']);
  b.use('concrete', [208, 202, 190]).box(-0.62, 0.62, -0.58, 0.62, 0.7, 0.58);
  b.use('plastic', rgb);
  if (d) return void b.lathe(0, 0, [[0.52, 0.7], [0.54, 1.6], [0.2, 1.82], [0, 1.84]], 9);
  const p = [[0.51, 0.7]];
  for (let i = 0; i < 5; i++) {
    const y = 0.76 + i * 0.17;
    p.push([0.54, y], [0.54, y + 0.1], [0.522, y + 0.12], [0.522, y + 0.15]);
  }
  p.push([0.54, 1.62], [0.44, 1.76], [0.22, 1.84]);
  b.lathe(0, 0, p, 18);
  b.use('plastic', shade(rgb, 0.8)).lathe(0, 0, [[0.23, 1.82], [0.23, 1.9], [0.2, 1.92], [0, 1.93]], 14);
  b.use('metal_paint', [170, 174, 176]);
  b.tube([[0.2, 0.8, -0.5], [0.2, 0.8, -0.64], [0.2, 0.42, -0.64], [-0.42, 0.42, -0.64]], 0.016, 5);
  for (const x of [-0.38, -0.1, 0.18]) {
    b.use('brass').tube([[x, 0.42, -0.64], [x, 0.42, -0.71], [x, 0.37, -0.73]], 0.013, 5);
  }
  b.use('concrete', [186, 180, 168]).box(-0.58, -0.1, -0.88, 0.58, 0.07, -0.54, ['bottom']);
}

// ---- seats, bins, boards ----------------------------------------------------------------------------------------

function concreteBench(b, d) {
  b.use('concrete', [216, 208, 194]);
  for (const x of [-0.62, 0.62]) {
    b.box(x - 0.05, -0.15, -0.2, x + 0.05, 0.4, 0.2, ['bottom']);
    if (!d) bar(b, [x, 0.38, 0.17], [x, 0.86, 0.29], 0.09, 0.07, { up: [1, 0, 0] });
  }
  if (d) {
    b.box(-0.8, 0.4, -0.23, 0.8, 0.46, 0.2);
    b.box(-0.8, 0.56, 0.2, 0.8, 0.84, 0.26);
    return;
  }
  for (let i = 0; i < 3; i++) b.box(-0.8, 0.4, -0.24 + i * 0.15, 0.8, 0.455, -0.11 + i * 0.15);
  for (let i = 0; i < 2; i++) b.at(pose(0, 0.53 + i * 0.17, 0.185 + i * 0.045, 0, 0.24), () => b.box(-0.8, 0, -0.02, 0.8, 0.13, 0.03));
}

/** Wet and dry pair on one frame, tilting buckets. Colours follow the city's green and blue scheme. */
function twinBins(b, d) {
  b.use('metal_paint', [130, 134, 138]);
  for (const x of [-0.56, 0, 0.56]) {
    b.boxAt(x, -0.1, 0, 0.045, 1.15, 0.045, ['bottom']);
    if (!d) b.boxAt(x, -0.05, 0, 0.14, 0.06, 0.4, ['bottom']);
  }
  bar(b, [-0.58, 1.02, 0], [0.58, 1.02, 0], 0.04, 0.04);
  for (const [x, rgb] of [[-0.28, [44, 128, 70]], [0.28, [42, 96, 168]]]) {
    b.at(pose(x, 0.34, 0, 0, 0.05), () => {
      b.use('plastic', rgb);
      if (d) return void b.box(-0.2, 0, -0.19, 0.2, 0.6, 0.19);
      const lo = [[-0.16, 0, 0.14], [0.16, 0, 0.14], [0.16, 0, -0.14], [-0.16, 0, -0.14]];
      const hi = [[-0.21, 0.6, 0.19], [0.21, 0.6, 0.19], [0.21, 0.6, -0.19], [-0.21, 0.6, -0.19]];
      for (let i = 0; i < 4; i++) b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]);
      b.quad(lo[3], lo[2], lo[1], lo[0]);
      b.box(-0.23, 0.57, -0.21, 0.23, 0.62, 0.21);
      b.use('flat', [30, 32, 34]).box(-0.18, 0.62, -0.16, 0.18, 0.626, 0.16, ['bottom']);
      b.use('plastic', shade(rgb, 0.8));
      for (const s of [-0.1, 0.1]) b.at(pose(0, 0.3, -0.172, 0, -0.08), () => b.box(s - 0.012, -0.2, -0.006, s + 0.012, 0.2, 0));
    });
  }
}

function chair(b, x, z, yaw, rgb, d, tilt = 0) {
  b.at(pose(x, 0, z, yaw, tilt), () => {
    b.use('plastic', rgb);
    if (d) {
      b.box(-0.22, 0.39, -0.23, 0.22, 0.42, 0.19);
      b.box(-0.21, 0.42, 0.18, 0.21, 0.84, 0.22);
      for (const s of [-1, 1]) b.box(s * 0.21 - 0.02, 0, -0.21, s * 0.21 + 0.02, 0.4, 0.23, ['top', 'bottom']);
      return;
    }
    // Moulded in one piece: a shell bent from the front lip into the back, slots in the back, ribbon arms, splayed legs.
    const shell = [[-0.262, 0.372, 0.2], [-0.245, 0.408, 0.22], [-0.1, 0.402, 0.226], [0.08, 0.388, 0.218], [0.168, 0.41, 0.208], [0.202, 0.49, 0.2]];
    const on = (list, v) => {
      const t = v * (list.length - 1);
      const i = Math.min(list.length - 2, Math.floor(t));
      return list[i].map((q, k) => q + (list[i + 1][k] - q) * (t - i));
    };
    sheet(b, 6, 5, (u, v) => {
      const [zz, y, w] = on(shell, v);
      const c = 1 - (2 * u - 1) ** 2;
      return [w * (1 - 2 * u), y - 0.016 * c * Math.sin(Math.PI * Math.min(1, v * 1.2)), zz + 0.016 * c * Math.max(0, v - 0.7) * 3];
    }, { thick: 0.007 });
    const back = (y) => 0.202 + (y - 0.49) * 0.17;
    const curve = (px) => 0.016 * (1 - (px / 0.2) ** 2);
    for (const [px, w] of [[-0.183, 0.036], [-0.12, 0.034], [-0.06, 0.034], [0, 0.034], [0.06, 0.034], [0.12, 0.034], [0.183, 0.036]]) {
      sheet(b, 1, 2, (u, v) => [px + w * (0.5 - u), 0.487 + 0.27 * v, back(0.487 + 0.27 * v) + curve(px)], { thick: 0.006 });
    }
    sheet(b, 6, 3, (u, v) => {
      const px = (0.2 - 0.035 * v * v) * (1 - 2 * u);
      const y = 0.755 + 0.1 * v - 0.02 * v * (px / 0.2) ** 2;
      return [px, y, back(y) + curve(px) + 0.018 * v * v];
    }, { thick: 0.009 });
    for (const s of [-1, 1]) {
      const arm = [[0.2, 0.4, -0.2], [0.232, 0.54, -0.226], [0.246, 0.624, -0.2], [0.248, 0.64, -0.08], [0.244, 0.648, 0.1], [0.2, 0.668, 0.226]];
      sheet(b, 1, 5, (u, v) => {
        const p = on(arm, v);
        const flat = Math.min(1, Math.max(0, (v - 0.2) * 5)); // the ribbon turns from upright to level
        return [s * p[0] + (u - 0.5) * 0.048 * flat, p[1], p[2] + (u - 0.5) * 0.05 * (1 - flat)];
      }, { thick: 0.008 });
      for (const [z0, z1] of [[-0.272, -0.2], [0.272, 0.17]]) {
        bar(b, [s * 0.236, -0.01, z0], [s * 0.2, 0.405, z1], 0.014, 0.046, { up: [0, 0, 1], open: true });
        bar(b, [s * 0.222, -0.01, z0 * 1.06], [s * 0.178, 0.4, z1 * 1.08], 0.042, 0.012, { up: [0, 0, 1], open: true });
      }
    }
  });
}

function chairStack(b, d) {
  const n = d ? 2 : 4;
  for (let i = 0; i < n; i++) b.at(move(0, i * (d ? 0.24 : 0.085), i * 0.012), () => chair(b, 0, 0, 0, [176, 44, 40], d || (i > 0 && i < n - 1) ? 1 : 0));
}

// ---- cycles ---------------------------------------------------------------------------------------------------

/** Roadster of the usual Indian pattern: 28 inch wheels, double top tube, rod brakes, carrier, chain case, stand. Front towards -z. */
export function roadster(b, d, { rgb = [34, 40, 44], load } = {}) {
  const R = 0.345;
  const [f, r] = [-0.56, 0.53]; // wheel centres along z
  b.at(move(0, R, f), () => wheel(b, R, { detail: d, spokes: 14 }));
  b.at(move(0, R, r), () => wheel(b, R, { detail: d, spokes: 14 }));
  const seat = [0, 0.8, 0.22];
  const bb = [0, 0.29, 0.1];
  const head = [0, 0.84, -0.36];
  const headLow = [0, 0.7, -0.4];
  const s = d ? 3 : 6;
  b.use('metal_paint', rgb);
  const t = (a, c, q = 0.015) => b.tube([a, c], q, s, { caps: false });
  t(bb, seat);
  t(seat, head);
  t([0, 0.72, 0.2], headLow, 0.013);
  t(bb, headLow, 0.016);
  b.tube([[0, 0.92, -0.335], [0, 0.66, -0.415]], 0.02, s, { caps: !d });
  for (const x of [-0.055, 0.055]) {
    t([x, 0.68, -0.41], [x, R, f], 0.011);
    t([x * 0.9, 0.29, 0.12], [x, R, r], 0.01);
    t([x * 0.2, 0.775, 0.214], [x, R, r], 0.009); // from inside the seat tube
  }
  if (!d) b.box(-0.068, 0.672, -0.424, 0.068, 0.69, -0.396); // fork crown, on the open ends of the blades
  // Mudguards, chain case, carrier.
  const guard = (z0, a0, a1) => {
    const n = d ? 4 : 9;
    for (let i = 0; i < n; i++) {
      const at = (q) => [Math.cos(q) * (R + 0.022), R + Math.sin(q) * (R + 0.022)];
      const [c0, c1] = [at(a0 + ((a1 - a0) * i) / n), at(a0 + ((a1 - a0) * (i + 1)) / n)];
      const [p0, p1, p2, p3] = [[-0.032, c0[1], z0 + c0[0]], [0.032, c0[1], z0 + c0[0]], [0.032, c1[1], z0 + c1[0]], [-0.032, c1[1], z0 + c1[0]]];
      b.quad(p0, p1, p2, p3);
      b.quad(p3, p2, p1, p0);
    }
  };
  guard(f, 0.25, 2.3);
  guard(r, 0.1, 2.75);
  b.box(0.05, 0.25, 0.04, 0.075, 0.38, 0.56);
  b.use('metal_paint', [150, 152, 154]);
  if (d) for (const x of [-0.07, 0.07]) t([x, 0.74, 0.3], [x, 0.74, 0.82], 0.007);
  else {
    b.tube([[-0.07, 0.74, 0.3], [-0.07, 0.74, 0.82], [0.07, 0.74, 0.82], [0.07, 0.74, 0.3]], 0.007, s, { caps: false });
    for (const z of [0.36, 0.52, 0.68]) t([-0.07, 0.74, z], [0.07, 0.74, z], 0.005);
    for (const x of [-0.07, 0.07]) t([x, 0.74, 0.78], [x * 0.8, R, r], 0.005);
    b.tube([[0.1, 0.29, 0.1], [0.1, 0.15, 0.02]], 0.01, 4);
    b.tube([[-0.1, 0.29, 0.1], [-0.1, 0.43, 0.18]], 0.01, 4);
    b.use('rubber', [170, 170, 170]).boxAt(0.14, 0.135, 0.02, 0.09, 0.025, 0.06);
    b.boxAt(-0.14, 0.42, 0.18, 0.09, 0.025, 0.06);
  }
  // Raised bars with grips, saddle.
  b.use('metal_paint', [176, 178, 180]);
  b.tube([[-0.25, 0.99, -0.13], [-0.24, 1.0, -0.28], [-0.1, 0.96, -0.36], [0, 0.95, -0.35], [0.1, 0.96, -0.36], [0.24, 1.0, -0.28], [0.25, 0.99, -0.13]], 0.011, d ? 3 : 5);
  t([0, 0.84, -0.36], [0, 0.95, -0.35], 0.011);
  b.use('rubber', [150, 90, 70]);
  if (!d) for (const x of [-0.25, 0.25]) b.tube([[x, 0.99, -0.21], [x, 0.99, -0.1]], 0.016, 5);
  b.use('rubber', [150, 96, 66]);
  b.at(pose(0, 0.88, 0.24, 0, 0), () => {
    if (d) return void b.box(-0.09, 0, -0.13, 0.09, 0.06, 0.12);
    const rows = [[0.12, 0.085, 0.05], [0.03, 0.09, 0.062], [-0.06, 0.04, 0.056], [-0.17, 0.022, 0.045]];
    for (let i = 0; i + 1 < rows.length; i++) {
      const [[z0, w0, h0], [z1, w1, h1]] = [rows[i], rows[i + 1]];
      b.quad([-w0, h0, z0], [w0, h0, z0], [w1, h1, z1], [-w1, h1, z1]);
      b.quad([w0, 0, z0], [w1, 0, z1], [w1, h1, z1], [w0, h0, z0]);
      b.quad([-w1, 0, z1], [-w0, 0, z0], [-w0, h0, z0], [-w1, h1, z1]);
      b.quad([-w1, 0, z1], [w1, 0, z1], [w0, 0, z0], [-w0, 0, z0]);
    }
    b.quad([-0.085, 0, 0.12], [0.085, 0, 0.12], [0.085, 0.05, 0.12], [-0.085, 0.05, 0.12]);
    b.quad([0.022, 0, -0.17], [-0.022, 0, -0.17], [-0.022, 0.045, -0.17], [0.022, 0.045, -0.17]);
    b.use('metal_paint', [150, 152, 154]).tube([[0, -0.08, -0.02], [0, 0.01, 0]], 0.013, 5, { caps: false });
  });
  if (load && !d) load(b);
}

const LEAN = 0.14;
/** Leaned against a wall that stands at +z of the prop; the cycle runs along x. */
const leaning = (rgb, load) => (b, d) => b.at(pose(0, 0.01, 0.1, Math.PI / 2, 0, 0), () => b.at(pose(0, 0, 0, 0, 0, -LEAN), () => roadster(b, d, { rgb, load })));
/** On its stand, slightly tilted. */
const parked = (rgb, load) => (b, d) => b.at(pose(0, 0, 0, 0, 0, 0.07), () => {
  roadster(b, d, { rgb, load });
  if (!d) b.use('metal_paint', [150, 152, 154]).tube([[-0.03, 0.3, 0.34], [-0.2, 0.0, 0.42]], 0.008, 4);
});

/** Repair corner: upturned cycle, tyres on a pole, pump, tub, tool box, tin box to sit on. */
function cycleRepair(b, d, rng) {
  b.at(multiplyTurn(-0.45, 1.07, -0.15), () => roadster(b, d, { rgb: [34, 60, 92] }));
  const tyre = (x, y, z, R, tilt, yaw, r = 0.022) => b.at(pose(x, y, z, yaw, tilt), () => {
    b.use('rubber', [180, 180, 178]);
    const n = d ? 9 : 14;
    b.tube(Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * 6.2832) * R, 0, Math.sin((i / n) * 6.2832) * R]), r, d ? 3 : 4, { caps: false });
  });
  for (let i = 0; i < (d ? 3 : 7); i++) tyre(0.95, 0.03 + i * (d ? 0.1 : 0.045), 0.35, 0.33 - (i % 2) * 0.03, 0, i);
  // Wooden post with tubes and tyres hung on nails.
  b.use('wood_old');
  pole(b, [0.45, -0.1, 0.6], [0.45, 1.95, 0.6], 0.035, d);
  for (let i = 0; i < (d ? 2 : 4); i++) tyre(0.45 + (i - 1) * 0.05, 1.35 - (i % 2) * 0.12, 0.55 - i * 0.03, 0.3 - i * 0.015, Math.PI / 2, 0.15 * i, i % 2 ? 0.013 : 0.02);
  b.use('wood_paint', [66, 104, 92]).boxAt(0.2, 0, 0.05, 0.5, 0.24, 0.3);
  if (d) return;
  b.use('metal_rust');
  for (let i = 0; i < 6; i++) b.at(move(0.05 + i * 0.05, 0.24, 0.05 + rng.range(-0.08, 0.08), rng.range(-1, 1)), () => b.box(-0.008, 0, -0.08, 0.008, 0.012, 0.08));
  // Foot pump.
  b.use('metal_paint', [170, 60, 48]).tube([[-0.02, 0.02, -0.42], [-0.02, 0.5, -0.42]], 0.024, 7);
  b.use('metal_paint', [170, 172, 174]).tube([[-0.02, 0.5, -0.42], [-0.02, 0.74, -0.42]], 0.007, 4);
  b.use('wood_old').tube([[-0.13, 0.75, -0.42], [0.09, 0.75, -0.42]], 0.015, 5);
  b.use('metal_rust').boxAt(-0.02, 0, -0.42, 0.22, 0.02, 0.08);
  b.use('rubber', [170, 170, 170]).tube([[0, 0.04, -0.42], [0.1, 0.02, -0.55], [-0.15, 0.02, -0.62], [-0.3, 0.05, -0.5]], 0.008, 4, { caps: false });
  // Water tub for finding leaks.
  b.use('metal_paint', [120, 126, 128]);
  vessel(b, 0.55, 0, -0.4, [[0.2, 0], [0.27, 0.13], [0.28, 0.14]], { segs: 14, fill: [92, 104, 104] });
  stool(b, 0.72, -0.05, 0.3, 0.27, [48, 96, 150], 0);
  jar(b, 0.3, 0.24, 0.12, 0.04, 0.1, [214, 190, 120]);
}

/** Turned upside down at height y: the cycle stands on saddle and bars. */
function multiplyTurn(x, y, z) {
  const m = move(x, y, z, 0.35);
  // Rotating by pi about z flips both x and y, which keeps the winding.
  m[0] *= -1;
  m[1] *= -1;
  m[2] *= -1;
  m[4] *= -1;
  m[5] *= -1;
  m[6] *= -1;
  return m;
}

// ---- pots, baskets, brooms, loads -------------------------------------------------------------------------------

/** Round-bottomed cooking pot (kudua) as used for temple food. */
function kudua(b, x, y, z, r, rgb, d, tilt = 0) {
  b.at(pose(x, y, z, 0, tilt), () => {
    b.use('flat', rgb);
    const p = [[r * 0.45, 0.004], [r * 0.85, r * 0.26], [r, r * 0.66], [r * 0.9, r * 1.02], [r * 0.62, r * 1.24], [r * 0.6, r * 1.32], [r * 0.78, r * 1.46]];
    if (d) b.lathe(0, 0, [p[0], p[2], p[4], p[6]], 7).use('flat', shade(rgb, 0.45)).lathe(0, 0, [p[6], [0, r * 1.2]], 7); // dark mouth
    else vessel(b, 0, 0, 0, p, { segs: 9, inside: shade(rgb, 0.45) });
  });
}

function potStack(b, d, rng) {
  const c = () => speckle(rng, TERRACOTTA, 0.13);
  const r = 0.135;
  const rows = d ? [[3, 0]] : [[4, 0], [3, 1], [1, 2]];
  for (const [n, k] of rows) {
    for (let i = 0; i < n; i++) kudua(b, (i - (n - 1) / 2) * (d ? 0.42 : 0.275), k * r * 1.42, (k % 2) * 0.03, d ? 0.2 : r, c(), d);
  }
  if (d) return;
  for (let i = 0; i < 3; i++) kudua(b, (i - 1.1) * 0.3, 0, -0.3, r * 0.9, c(), 0, i === 2 ? -0.5 : 0);
  b.use('flat', shade(TERRACOTTA, 0.9));
  for (let i = 0; i < 6; i++) b.lathe(0.72, -0.25, [[0.07, i * 0.022], [0.11, 0.03 + i * 0.022], [0, 0.014 + i * 0.022]], 9);
}

function basketStack(b, d, rng) {
  const cane = [[190, 152, 98], [176, 136, 84], [200, 166, 116]];
  if (d) {
    b.use('wood_paint', cane[0]).lathe(0, 0, [[0.2, 0], [0.28, 0.3], [0, 0.34]], 7);
    return void b.lathe(0.55, 0, [[0.2, 0], [0.26, 0.2], [0, 0.22]], 7);
  }
  for (let i = 0; i < 5; i++) basket(b, 0.0 + rng.range(-0.012, 0.012), i * 0.055, 0, 0.28, 0.14, { segs: 14, rgb: rng.pick(cane) });
  for (let i = 0; i < 3; i++) basket(b, 0.6, i * 0.05, 0.02, 0.24, 0.12, { segs: 14, rgb: rng.pick(cane) });
  // Winnowing trays leaning on the stack.
  b.use('wood_paint', cane[2]);
  b.at(pose(0.3, 0.02, 0.24, 0, 0.35), () => b.at(pose(0, 0.24, 0, 0, Math.PI / 2), () => vessel(b, 0, -0.02, 0, [[0.22, 0], [0.24, 0.04]], { segs: 14, inside: shade(cane[2], 0.8), fill: shade(cane[2], 0.85) })));
}

/** Bundles of coconut-leaf brooms standing in a drum, some loose against the wall. */
function brooms(b, d, rng) {
  const one = (x, z, lean, turn) => b.at(pose(x, 0, z, turn, lean), () => {
    b.use('wood_paint', [150, 118, 74]);
    if (d) return void b.lathe(0, 0, [[0.075, 0], [0.03, 0.55], [0.028, 0.95], [0, 0.96]], 4);
    b.lathe(0, 0, [[0.095, 0], [0.06, 0.3], [0.03, 0.58]], 8, { smooth: false });
    b.lathe(0, 0, [[0.028, 0.56], [0.026, 0.95], [0, 0.965]], 6);
    b.use('cloth', [170, 60, 50]).lathe(0, 0, [[0.038, 0.56], [0.02, 0.63]], 6); // ends in the handle
  });
  const n = d ? 3 : 7;
  for (let i = 0; i < n; i++) one(-0.4 + (i * 0.8) / (n - 1), 0.08 + (i % 2) * 0.03, 0.12 + rng.range(-0.03, 0.05), rng.range(-0.15, 0.15));
}

function crates(b, d, rng) {
  const slat = (x, y, z, yaw, w = 0.52, h = 0.29, q = 0.34, fill) => b.at(move(x, y, z, yaw), () => {
    b.use('wood_old', [235, 215, 190]);
    if (d) return void b.box(-w / 2, 0, -q / 2, w / 2, h, q / 2);
    for (const i of [-1, 1]) for (const j of [-1, 1]) b.boxAt(i * (w / 2 - 0.016), 0, j * (q / 2 - 0.016), 0.032, h, 0.032);
    for (let k = 0; k < 3; k++) {
      const y0 = 0.012 + k * (h / 3);
      for (const s of [-1, 1]) {
        b.box(-w / 2, y0, s * (q / 2) - 0.006, w / 2, y0 + h / 3 - 0.028, s * (q / 2) + 0.006);
        b.box(s * (w / 2) - 0.006, y0, -q / 2, s * (w / 2) + 0.006, y0 + h / 3 - 0.028, q / 2);
      }
    }
    b.use('flat', fill ?? [54, 42, 32]).box(-w / 2 + 0.01, 0.01, -q / 2 + 0.01, w / 2 - 0.01, fill ? h * 0.8 : 0.03, q / 2 - 0.01, ['bottom', 'north', 'south', 'east', 'west']);
  });
  slat(-0.3, 0, 0, 0.05);
  slat(-0.28, 0.3, 0.01, -0.06, 0.52, 0.29, 0.34, [124, 134, 70]);
  slat(0.32, 0, 0.03, 0.12);
  const crate = (x, y, z, rgb, yaw) => b.at(move(x, y, z, yaw), () => {
    b.use('plastic', rgb);
    if (d) return void b.box(-0.2, 0, -0.15, 0.2, 0.27, 0.15);
    for (const s of [-1, 1]) {
      b.box(-0.2, 0, s * 0.15 - 0.006, 0.2, 0.06, s * 0.15 + 0.006);
      b.box(-0.2, 0.2, s * 0.15 - 0.008, 0.2, 0.27, s * 0.15 + 0.008);
      b.box(s * 0.2 - 0.006, 0, -0.15, s * 0.2 + 0.006, 0.27, 0.15);
      for (const x0 of [-0.2, -0.08, 0.04, 0.16]) b.box(x0, 0.06, s * 0.15 - 0.005, x0 + 0.04, 0.2, s * 0.15 + 0.005);
    }
    b.box(-0.2, 0, -0.15, 0.2, 0.012, 0.15);
  });
  for (let i = 0; i < (d ? 2 : 3); i++) crate(0.35 + rng.range(-0.01, 0.01), 0.29 + i * 0.275, 0.02, i % 2 ? [44, 92, 160] : [182, 48, 42], rng.range(-0.05, 0.05));
}

function sackPile(b, d) {
  const j = [178, 148, 104];
  sack(b, -0.42, 0, 0.05, 0.44, 0.72, 0.36, { rgb: j, detail: d, seed: 2, open: d ? undefined : [206, 176, 120] });
  sack(b, 0.05, 0, 0.1, 0.46, 0.66, 0.38, { rgb: [204, 196, 178], detail: d, seed: 4 });
  sack(b, 0.5, 0, 0.02, 0.42, 0.7, 0.36, { rgb: shade(j, 0.9), detail: d, seed: 6, open: d ? undefined : [150, 60, 44] });
}

function drums(b, d) {
  drum(b, -0.32, 0.02, 0.28, 0.88, [40, 88, 156], d);
  drum(b, 0.3, 0.05, 0.28, 0.88, [44, 92, 60], d);
  if (!d) bucket(b, 0.78, 0, 0.06, 0.14, 0.26, [190, 60, 50]);
}

/** Rolled leaf mats leaning on a wall, one spread end. */
function mats(b, d, rng) {
  const c = [[202, 178, 122], [184, 158, 104], [196, 150, 100]];
  for (let i = 0; i < (d ? 2 : 4); i++) {
    const x = -0.24 + i * (d ? 0.32 : 0.15);
    b.use('wood_paint', speckle(rng, c[i % 3], 0.05));
    b.at(pose(x, 0, 0.05, 0, 0.16 + 0.02 * i, rng.range(-0.03, 0.03)), () => b.cylinder(0, 0, 0.055, 0, 1.12 + 0.06 * (i % 2), d ? 5 : 9));
  }
}

/** Plants of the household in whatever holds soil: clay pots, paint tins, an old bucket. Along a wall, 0.3 m deep. */
function plantPots(b, d, rng, { count = 6, first = 0 } = {}) {
  const greens = [[92, 134, 62], [112, 150, 70], [78, 118, 66], [130, 146, 74]];
  const holders = [[TERRACOTTA, 'flat', 0.115, 0.2], [[150, 156, 158], 'metal_rust', 0.1, 0.24], [TERRACOTTA, 'flat', 0.13, 0.22], [[60, 104, 150], 'plastic', 0.12, 0.23], [TERRACOTTA, 'flat', 0.1, 0.17], [[196, 188, 170], 'metal_paint', 0.1, 0.23]];
  for (let i = 0; i < count; i++) {
    const [rgb, mat, r, h] = holders[(i * (first + 1) + first) % holders.length];
    const [x, z] = [(i - (count - 1) / 2) * 0.285 + rng.range(-0.03, 0.03), rng.range(-0.02, 0.03)];
    b.use(mat, speckle(rng, rgb, 0.08));
    if (d) b.cylinder(x, z, r, 0, h, 5, { rTop: r * 1.1 });
    else vessel(b, x, 0, z, [[r * 0.76, 0], [r, h * 0.86], [r * 1.12, h * 0.88], [r * 1.12, h]], { segs: 9, inside: [74, 58, 46], fill: [74, 58, 46] });
    const green = speckle(rng, rng.pick(greens), 0.1);
    const kind = (i + first) % 3;
    const tall = [0.42, 0.24, 0.34][kind] * rng.range(0.85, 1.25);
    if (d) {
      b.use('flat', shade(green, 0.85));
      ball(b, x, h + tall * 0.55, z, 0.12, tall * 0.55);
      continue;
    }
    if (kind !== 1) b.use('flat', [104, 90, 62]).tube([[x, h * 0.8, z], [x + rng.range(-0.02, 0.02), h + tall * 0.75, z + rng.range(-0.02, 0.02)]], 0.007, 3, { caps: false });
    // Crotons and hibiscus carry leaves up the stem, aloes a rosette from the soil.
    const n = kind === 1 ? 12 : 22;
    for (let k = 0; k < n; k++) {
      const a = k * 2.4;
      const t = k / n;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      const y0 = kind === 1 ? h * 0.9 : h + tall * (0.16 + 0.72 * t);
      const l = kind === 1 ? tall * (0.75 + 0.4 * t) : (0.15 - 0.07 * t) * (kind ? 0.8 : 1.1);
      const [out, up] = kind === 1 ? [0.45 - 0.25 * t, 0.85] : [0.92, 0.35 + 0.5 * t];
      const w = kind === 1 ? 0.017 : l * 0.24;
      const p0 = [x + ca * 0.01, y0, z + sa * 0.01];
      const p2 = [x + ca * out * l, y0 + up * l, z + sa * out * l];
      const m = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2 + l * 0.08, (p0[2] + p2[2]) / 2];
      const [wx, wz] = [-sa * w, ca * w];
      b.use('flat', speckle(rng, !kind && k % 3 === 0 ? [168, 96, 58] : green, 0.14));
      const [q0, q1] = [[m[0] - wx, m[1], m[2] - wz], [m[0] + wx, m[1], m[2] + wz]];
      b.face(p0, q1, q0).face(q0, q1, p2).face(p0, q0, q1).face(q1, q0, p2);
    }
    if (kind === 2) {
      b.use('flower', [206, 44, 60]);
      for (let k = 0; k < 3; k++) ball(b, x + Math.cos(k * 2.1) * 0.08, h + tall * (0.55 + 0.17 * k), z + Math.sin(k * 2.1) * 0.08, 0.032, 0.026);
    }
  }
}

/** Washing on a rope between two bamboo poles. */
function clothLine(b, d, rng) {
  const L = 1.55;
  b.use('wood_paint', [184, 160, 116]);
  for (const s of [-1, 1]) pole(b, [s * L, -0.1, 0], [s * (L + 0.05), 1.86, 0], 0.024, d);
  const rope = (t) => 1.8 - 0.16 * 4 * t * (1 - t);
  b.use('cloth', [200, 190, 170]).tube(hang([-L, 1.8, 0], [L, 1.8, 0], 0.16, 6), 0.004, 3, { caps: false });
  const wash = [[[186, 60, 70], 0.95, 0.5], [[236, 232, 222], 0.8, 0.42], [[60, 104, 150], 0.6, 0.5], [[226, 170, 60], 1.05, 0.55], [[96, 140, 96], 0.5, 0.36]];
  let at = 0.05;
  for (const [i, [rgb, drop, w]] of wash.entries()) {
    const u0 = at;
    const u1 = Math.min(0.97, at + w / (2 * L));
    at = u1 + 0.025;
    if (u1 - u0 < 0.06) break;
    b.use('cloth', speckle(rng, rgb, 0.06));
    sheet(b, d ? 1 : 6, d ? 1 : 4, (u, v) => {
      const t = u0 + (u1 - u0) * u;
      return [-L + 2 * L * t, rope(t) - drop * (1 - v), d ? 0 : (0.03 * Math.sin(u * 11 + i) + 0.02 * Math.sin(u * 5 + v * 4)) * (1.15 - v)];
    });
  }
}

/**
 * Washing spread over a yard wall that is `thick` metres deep. The origin lies on top of the wall, -z hangs over the street.
 * pieces: [x0, x1, colour, drop to the street, drop behind, colour of the hem or of the stripes, striped]
 */
const overWall = (thick, pieces) => (b, d, rng) => {
  const [edge, out] = [thick / 2 + 0.044, thick / 2 + 0.05]; // round a coping, also at a place rounded to centimetres, and no farther: people walk close along the wall
  for (const [i, [x0, x1, rgb, front, back, second, striped]] of pieces.entries()) {
    const c = speckle(rng, rgb, 0.05);
    const line = d
      ? [[-out - 0.014, -front], [-out - 0.008, 0.005], [out + 0.008, 0.005], [out + 0.014, -back]] // seen from 18 m on: farther from the piers, so that nothing flickers
      : [[-out - 0.004, -front], [-out - 0.004, -front * 0.55], [-out - 0.002, -0.09], [-edge, 0.006], [0, 0.02], [edge, 0.006], [out + 0.002, -0.09], [out + 0.004, -back]];
    const at = (x, v, off = 0) => {
      const k = Math.min(line.length - 2, Math.floor(v * (line.length - 1)));
      const t = v * (line.length - 1) - k;
      const [z, y] = [0, 1].map((q) => line[k][q] + (line[k + 1][q] - line[k][q]) * t);
      const loose = d ? 0 : Math.max(0, -y - 0.05); // folds open towards the hem
      return [x + 0.03 * loose * Math.sin(x * 3 + i), y + 0.012 * Math.sin(x * 5 + i) * Math.min(1, loose * 3), z + Math.sign(z) * (off + Math.min(0.018, loose * 0.05) * (0.5 + 0.5 * Math.sin(x * 21 + i * 2)))];
    };
    const n = striped && !d ? 5 : 1;
    for (let k = 0; k < n; k++) {
      const [a, e] = [x0 + ((x1 - x0) * k) / n, x0 + ((x1 - x0) * (k + 1)) / n];
      b.use('cloth', k % 2 ? second : c);
      sheet(b, d ? 1 : Math.max(2, Math.round((e - a) / 0.09)), line.length - 1, (u, v) => at(a + (e - a) * u, v));
    }
    if (d || striped || !second) continue;
    // Woven border along the hem of a sari.
    b.use('cloth', second);
    const h = 0.055 / front / (line.length - 1) / 0.45;
    sheet(b, Math.max(2, Math.round((x1 - x0) / 0.09)), 1, (u, v) => at(x0 + (x1 - x0) * u, 0.004 + v * h, 0.006));
  }
};
const WASHING = {
  a: [[-0.78, 0.42, [172, 40, 52], 0.92, 0.55, [214, 164, 70]], [0.5, 0.92, [232, 228, 216], 0.5, 0.42]],
  b: [[-0.8, -0.18, [226, 222, 208], 0.62, 0.5, [178, 52, 48], true], [-0.06, 0.74, [56, 88, 128], 0.7, 0.5]],
  c: [[-0.85, 0.6, [222, 176, 74], 0.72, 0.62, [150, 60, 84]]],
};

// ---- forecourts and precinct surroundings ------------------------------------------------------------------------------

/** Tulsi plinth (chaura): stepped masonry pedestal with a niche for a lamp, holding the plant. */
function tulsi(b, d, rng, { rgb, trim }) {
  b.use('plaster_paint', rgb);
  b.boxAt(0, -0.1, 0, 0.78, 0.24, 0.78, ['bottom']);
  if (d) b.boxAt(0, 0.14, 0, 0.5, 0.72, 0.5, ['bottom']);
  else {
    b.use('plaster_paint', trim).boxAt(0, 0.14, 0, 0.66, 0.07, 0.66, ['bottom']);
    b.use('plaster_paint', rgb).boxAt(0, 0.21, 0, 0.46, 0.46, 0.46, ['bottom']);
    b.use('plaster_paint', trim).boxAt(0, 0.67, 0, 0.56, 0.05, 0.56);
    b.use('plaster_paint', rgb).boxAt(0, 0.72, 0, 0.62, 0.08, 0.62);
    b.use('flat', [58, 44, 36]).box(-0.07, 0.34, -0.236, 0.07, 0.5, -0.23, ['bottom', 'south']);
    b.use('flat', TERRACOTTA).lathe(0, -0.25, [[0.02, 0.34], [0.04, 0.36], [0, 0.352]], 7);
    b.box(-0.09, 0.32, -0.29, 0.09, 0.34, -0.23);
    // Rim of the planter with soil.
    b.use('plaster_paint', trim);
    for (const s of [-1, 1]) {
      b.box(-0.29, 0.8, s * 0.26 - 0.03, 0.29, 0.92, s * 0.26 + 0.03);
      b.box(s * 0.26 - 0.03, 0.8, -0.23, s * 0.26 + 0.03, 0.92, 0.23);
    }
  }
  b.use('earth', [150, 130, 112]).box(-0.23, 0.79, -0.23, 0.23, 0.87, 0.23, ['bottom', 'north', 'south', 'east', 'west']);
  // Bushy plant: a few stems, each with a clump of small leaves.
  const n = d ? 3 : 8;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const q = 0.03 + 0.17 * Math.sqrt(i / n);
    const [x, y, z] = [Math.cos(a) * q, 1.12 + rng.range(0.02, 0.2) - q * 0.35, Math.sin(a) * q];
    const green = speckle(rng, rng.chance(0.25) ? [120, 122, 84] : [104, 142, 70], 0.12);
    if (d) {
      b.use('flat', shade(green, 0.85));
      ball(b, x, y - 0.05, z, 0.13, 0.16);
      continue;
    }
    b.use('flat', [104, 90, 62]).tube([[Math.cos(a) * 0.03, 0.85, Math.sin(a) * 0.03], [x, y, z]], 0.006, 3, { caps: false });
    for (let k = 0; k < 16; k++) {
      const t = k * 2.4;
      const h = y + 0.08 - 0.26 * (k / 16);
      const out = 0.03 + 0.05 * (k / 16);
      const l = rng.range(0.06, 0.09);
      const [cx, cz] = [Math.cos(t), Math.sin(t)];
      const [px, pz] = [x + cx * out * 0.4, z + cz * out * 0.4];
      const [wx, wz] = [-cz * l * 0.36, cx * l * 0.36];
      const rise = rng.range(-0.02, 0.05);
      b.rgb = shade(green, rng.range(0.8, 1.2));
      const [p0, p1, p2, p3] = [[px, h, pz], [px + cx * l * 0.5 + wx, h + rise * 0.6 + 0.01, pz + cz * l * 0.5 + wz], [px + cx * l, h + rise, pz + cz * l], [px + cx * l * 0.5 - wx, h + rise * 0.6 + 0.01, pz + cz * l * 0.5 - wz]];
      b.quad(p0, p3, p2, p1);
      b.quad(p0, p1, p2, p3);
    }
  }
}

/** Wooden wheel of a dismantled festival car, axle along x, centre at the origin; sixteen spokes, thick rim. Size is MODELLED. */
function chariotWheel(b, d, R, rgb, hub) {
  const seg = d ? 12 : 26;
  const at = (r, a, x) => [x, Math.sin(a) * r, Math.cos(a) * r];
  const [x0, x1, r1] = [-0.07, 0.07, R - 0.17];
  b.use('wood_paint', rgb);
  for (let i = 0; i < seg; i++) {
    const [a0, a1] = [(i / seg) * 6.28319, ((i + 1) / seg) * 6.28319];
    b.quad(at(R, a0, x0), at(R, a0, x1), at(R, a1, x1), at(R, a1, x0));
    b.quad(at(r1, a1, x0), at(r1, a1, x1), at(r1, a0, x1), at(r1, a0, x0));
    b.quad(at(R, a0, x1), at(r1, a0, x1), at(r1, a1, x1), at(R, a1, x1));
    b.quad(at(r1, a0, x0), at(R, a0, x0), at(R, a1, x0), at(r1, a1, x0));
  }
  b.use('wood_paint', hub);
  const n = d ? 8 : 16;
  for (let i = 0; i < n; i++) bar(b, at(0.12, (i / n) * 6.28319, 0), at(r1 + 0.01, (i / n) * 6.28319, 0), 0.055, 0.06, { up: [1, 0, 0], open: true });
  b.tube([[-0.13, 0, 0], [0.13, 0, 0]], 0.16, d ? 8 : 16);
  if (!d) b.use('metal_rust').tube([[-0.14, 0, 0], [0.14, 0, 0]], 0.05, 8);
}

/** Wheels and timbers of the car as they lie in store: beams stacked on blocks, two wheels leaning, one flat on top. */
function chariotStore(b, d) {
  const [red, gold] = [[164, 54, 46], [198, 168, 92]];
  const R = 0.9;
  for (const x of [-1.5, 1.45]) b.use('wood_old', [220, 206, 190]).boxAt(x, -0.1, 0.5, 0.26, 0.26, 1.0, ['bottom']);
  const beams = [[0.2, 0.14, red], [0.52, 0.12, [190, 182, 166]], [0.84, 0.13, red], [0.36, 0.42, [70, 104, 86]], [0.68, 0.42, [190, 182, 166]]];
  for (const [i, [z, y, c]] of beams.entries()) {
    b.use('wood_paint', c).box(-2.05 + i * 0.07, y + 0.02, z - 0.13, 2.0 - i * 0.09, y + 0.28, z + 0.13);
    if (!d) for (const x of [-1.2, 0.1, 1.3]) b.use('wood_paint', shade(c, 0.45)).box(x, y + 0.1, z - 0.134, x + 0.12, y + 0.2, z - 0.13, ['south', 'top', 'bottom', 'east', 'west']);
  }
  for (const [x, lean] of [[-0.98, 0.3], [1.02, 0.34]]) {
    b.at(pose(x, R * Math.cos(lean) + 0.01, 0.07 - 0.02, Math.PI / 2, 0, -lean), () => chariotWheel(b, d, R, red, gold));
  }
  b.at(pose(0.1, 0.8, 0.55, 0.4, 0, Math.PI / 2), () => chariotWheel(b, d, R * 0.96, red, gold));
}

const SMALL = { near: 18, mid: 70 };
const TINY = { near: 14, mid: 48 };
const b0 = (w, z0, z1, h) => [[-w / 2, z0, w / 2, z1, 0, h]];
const sz = (w, z0, z1) => [-w / 2, z0, w / 2, z1];
const sitter = (x, z, y) => ({ x, z, y, yaw: 0, clip: 'sit', own: true });

export const street = {
  hand_pump: model('hand_pump', handPump, { ...SMALL, solid: [{ x: 0, z: 0, r: 0.72, y0: -0.1, y1: 0.09, walk: true }, [-0.13, -0.3, 0.13, 0.3, 0.09, 1.25], [-0.04, 0.3, 0.04, 1.18, 0.6, 1.1]], size: [-0.74, -1.1, 0.74, 1.2], spots: [{ x: 0, z: 1.56, yaw: 0, clip: 'stand' }, { x: -1.12, z: -0.35, yaw: -Math.PI / 2, clip: 'stand' }] }),
  tap_post: model('tap_post', tapPost, { ...SMALL, solid: [[-0.5, -0.38, 0.22, 0.3, 0, 0.98]], size: [-0.6, -0.41, 0.6, 0.32], spots: [{ x: 0.1, z: -0.8, yaw: Math.PI, clip: 'stand' }] }),
  water_tank_black: model('water_tank_black', (b, d, rng) => waterTank(b, d, rng, { rgb: [46, 48, 52] }), { near: 22, mid: 95, solid: b0(1.24, -0.75, 0.58, 1.9), size: sz(1.28, -0.9, 0.61) }),
  water_tank_blue: model('water_tank_blue', (b, d, rng) => waterTank(b, d, rng, { rgb: [70, 120, 170] }), { near: 22, mid: 95, solid: b0(1.24, -0.75, 0.58, 1.9), size: sz(1.28, -0.9, 0.61) }),
  bench_concrete: model('bench_concrete', concreteBench, { ...SMALL, solid: b0(1.64, -0.26, 0.34, 0.86), size: sz(1.7, -0.3, 0.36), spots: [sitter(-0.35, -0.02, 0.455), sitter(0.4, -0.02, 0.455)] }),
  bench_wood: model('bench_wood', (b, d) => plankBench(b, 0, 0, 1.5, 0.44, 0.3, 0, WHITE, d), { ...TINY, solid: b0(1.5, -0.17, 0.17, 0.44), size: sz(1.55, -0.2, 0.2), foot: sz(1.55, -0.2, 0.33), spots: [sitter(-0.3, 0, 0.44), sitter(0.35, 0, 0.44)] }), // foot: with the backs of those who sit
  twin_bins: model('twin_bins', twinBins, { ...SMALL, solid: b0(1.2, -0.23, 0.23, 1.06), size: sz(1.24, -0.26, 0.26) }),
  chair_red: model('chair_red', (b, d) => chair(b, 0, 0, 0, [170, 44, 40], d), { ...TINY, solid: b0(0.48, -0.25, 0.29, 0.86), size: sz(0.56, -0.3, 0.32), spots: [sitter(0, -0.02, 0.405)] }),
  chair_blue: model('chair_blue', (b, d) => chair(b, 0, 0, 0, [48, 92, 150], d), { ...TINY, solid: b0(0.48, -0.25, 0.29, 0.86), size: sz(0.56, -0.3, 0.32), spots: [sitter(0, -0.02, 0.405)] }),
  chair_stack: model('chair_stack', chairStack, { ...TINY, solid: b0(0.5, -0.25, 0.32, 1.1), size: sz(0.56, -0.3, 0.35) }),
  bicycle_wall_black: model('bw1', leaning([30, 34, 38]), { ...SMALL, near: 16, solid: b0(1.75, -0.14, 0.2, 1.0), size: sz(1.82, -0.32, 0.23) }),
  bicycle_wall_green: model('bw2', leaning([32, 72, 54], (b) => sack(b, 0, 0.75, 0.56, 0.3, 0.3, 0.42, { seed: 12 })), { ...SMALL, near: 16, solid: b0(1.75, -0.14, 0.2, 1.05), size: sz(1.82, -0.32, 0.23) }),
  bicycle_stand_red: model('bs1', parked([128, 34, 34]), { ...SMALL, near: 16, solid: b0(0.42, -0.95, 0.92, 1.0), size: [-0.35, -0.98, 0.29, 0.95] }),
  bicycle_stand_black: model('bs2', parked([30, 34, 38], (b) => basket(b, 0, 0.75, 0.56, 0.19, 0.17, { segs: 9 })), { ...SMALL, near: 16, solid: b0(0.42, -0.95, 0.92, 1.0), size: [-0.35, -0.98, 0.29, 0.95] }),
  cycle_repair: model('cycle_repair', cycleRepair, { ...SMALL, near: 20, solid: [[-0.8, -1.05, -0.1, 0.8, 0, 1.0], [-0.1, -0.1, 0.5, 0.65, 0, 0.9], [0.5, -0.65, 1.3, 0.7, 0, 0.45]], size: [-0.95, -1.15, 1.32, 0.82], spots: [{ x: 0.15, z: -0.75, yaw: Math.PI / 2, clip: 'squat', own: true }, { x: -1.35, z: -0.3, yaw: -Math.PI / 2, clip: 'stand' }] }),
  clay_pots: model('clay_pots', potStack, { ...TINY, solid: [[-0.72, -0.44, 0.84, 0.17, 0, 0.42]], size: [-0.75, -0.46, 0.86, 0.2], spots: [{ x: 1.25, z: 0, yaw: Math.PI / 2, clip: 'squat' }] }),
  baskets: model('baskets', basketStack, { ...TINY, solid: [[-0.3, -0.29, 0.86, 0.3, 0, 0.36]], size: [-0.32, -0.32, 0.88, 0.44] }),
  brooms: model('brooms', brooms, { ...TINY, solid: b0(1.0, -0.1, 0.24, 0.96), size: sz(1.05, -0.12, 0.3) }),
  crates: model('crates', crates, { ...TINY, solid: [[-0.58, -0.2, 0.62, 0.24, 0, 0.62], [0.12, -0.16, 0.58, 0.2, 0.6, 1.12]], size: sz(1.26, -0.22, 0.26) }),
  sacks: model('sacks', sackPile, { ...TINY, solid: b0(1.4, -0.2, 0.28, 0.7), size: sz(1.45, -0.22, 0.3) }),
  drums: model('drums', drums, { ...TINY, solid: [[-0.62, -0.28, 0.6, 0.34, 0, 0.88]], size: [-0.64, -0.3, 0.94, 0.36] }),
  mats: model('mats', mats, { ...TINY, solid: b0(0.75, -0.02, 0.32, 1.1), size: sz(0.8, -0.05, 0.38) }),
  plant_pots_a: model('plant_pots_a', plantPots, { ...TINY, solid: b0(1.7, -0.11, 0.13, 0.24), size: sz(1.75, -0.15, 0.18) }),
  plant_pots_b: model('plant_pots_b', (b, d, rng) => plantPots(b, d, rng, { count: 4, first: 1 }), { ...TINY, solid: b0(1.12, -0.11, 0.13, 0.24), size: sz(1.17, -0.15, 0.18) }),
  plant_pots_c: model('plant_pots_c', (b, d, rng) => plantPots(b, d, rng, { count: 3, first: 4 }), { ...TINY, solid: b0(0.84, -0.11, 0.13, 0.24), size: sz(0.89, -0.15, 0.18) }),
  cloth_line: model('cloth_line', clothLine, { near: 20, mid: 80, solid: [{ x: -1.55, z: 0, r: 0.04, y0: 0, y1: 1.86 }, { x: 1.55, z: 0, r: 0.04, y0: 0, y1: 1.86 }], cloth: b0(3.18, -0.06, 0.06, 1.86), size: sz(3.3, -0.2, 0.2) }),
  ...Object.fromEntries(Object.entries({ thin: 0.2, thick: 0.3 }).flatMap(([wall, t]) => Object.entries(WASHING).map(([k, pieces]) => [
    `washing_${wall}_${k}`, model(`washing_${k}`, overWall(t, pieces), { near: 18, mid: 90, ao: false, worn: { dust: 0 }, size: sz(1.95, -t / 2 - 0.16, t / 2 + 0.16) }),
  ]))),
  tulsi_white: model('tulsi_white', (b, d, rng) => tulsi(b, d, rng, { rgb: LIME, trim: [184, 78, 60] }), { ...SMALL, solid: b0(0.78, -0.39, 0.39, 1.0), size: sz(0.82, -0.42, 0.42) }),
  tulsi_blue: model('tulsi_blue', (b, d, rng) => tulsi(b, d, rng, { rgb: [150, 186, 200], trim: [226, 208, 150] }), { ...SMALL, solid: b0(0.78, -0.39, 0.39, 1.0), size: sz(0.82, -0.42, 0.42) }),
  chariot_store: model('chariot_store', (b, d) => chariotStore(b, d), { near: 26, mid: 110, solid: [[-2.05, -0.3, 2.0, 1.1, 0, 0.95], [-1.9, -0.45, 1.95, -0.1, 0, 0.9]], size: [-2.15, -0.5, 2.1, 1.45] }),
};
