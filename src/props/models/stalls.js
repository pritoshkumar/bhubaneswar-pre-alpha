// Roadside stalls. Forms are MODELLED from general knowledge of coastal Odisha; docs/references/props.md says what is sourced.
// Goods near temples are offerings only (flowers, leaves, coconuts, lamps): no deities, no sacred pictures, no brand names.
import { ball, bar, basket, bucket, bud, drum, garland, hang, heap, jar, kettle, mixRgb, mound, move, packetStrips, pole, pose, sack, shade, sheet, speckle, standIn, stool, tarp, vessel, WHITE } from '../parts.js';
import { model } from './define.js';

export const BAMBOO = [198, 168, 114];
export const BAMBOO_GREY = [170, 154, 126];
const TARP_BLUE = [52, 96, 158];
const TARP_GREEN = [70, 112, 88];
const FLEX_BACK = [186, 188, 184];
const MARIGOLD = [246, 134, 18];
const MARIGOLD_Y = [252, 190, 30];
const HIBISCUS = [196, 30, 44];
const TUBEROSE = [238, 236, 218];
const BEL = [84, 122, 54];

/** Four-post bamboo frame with cross bars and rafters. Heights at front and back. */
function frame(b, d, [x0, z0, x1, z1], hf, hb, { mids = 1, rgb = BAMBOO, r = 0.032 } = {}) {
  b.use('wood_paint', rgb);
  for (const x of [x0, x1]) {
    pole(b, [x, -0.1, z0], [x, hf + 0.06, z0], r, d);
    pole(b, [x, -0.1, z1], [x, hb + 0.06, z1], r, d);
  }
  if (d > 1) return;
  pole(b, [x0 - 0.18, hf, z0 - 0.02], [x1 + 0.18, hf, z0 - 0.02], r * 0.85, d);
  pole(b, [x0 - 0.05, hb, z1 + 0.02], [x1 + 0.05, hb, z1 + 0.02], r * 0.85, d);
  if (d) return;
  for (let i = 0; i <= mids + 1; i++) {
    const x = x0 + ((x1 - x0) * i) / (mids + 1);
    const over = 0.28 * ((hf - hb) / (z1 - z0));
    pole(b, [x, hf + 0.05 + over, z0 - 0.28], [x, hb + 0.05, z1 + 0.08], r * 0.7, d);
  }
}

/** Old sheet hung as a back or side wall. from/to = [x, z] at the two ends, facing the side where from is on the right. */
function hangingSheet(b, d, from, to, top, bottom, seed, under) {
  sheet(b, d ? 2 : 9, d ? 1 : 4, (u, v) => {
    const x = from[0] + (to[0] - from[0]) * u;
    const z = from[1] + (to[1] - from[1]) * u;
    const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const n = [-(to[1] - from[1]) / l, (to[0] - from[0]) / l];
    const fold = d ? 0 : Math.sin(u * 23 + seed) * 0.018 * (1.2 - v) + Math.sin(u * 9 + seed * 2) * 0.02 * (1 - v);
    return [x + n[0] * fold, bottom + (top - bottom) * v - (d ? 0 : 0.05 * Math.sin(Math.PI * u * 3) ** 2 * v), z + n[1] * fold];
  }, { under });
}

export function lampBulb(b, x, y, z, d) {
  if (d > 1) return;
  if (d) return void b.use('lamp', [255, 236, 200]).boxAt(x, y - 0.08, z, 0.07, 0.08, 0.07);
  b.use('rubber').tube([[x, y + 0.22, z], [x, y, z]], 0.004, 3, { caps: false });
  b.use('lamp', [255, 236, 200]);
  ball(b, x, y - 0.04, z, 0.032, 0.045);
}

function gasCylinder(b, x, z, d) {
  b.use('metal_paint', [178, 44, 36]);
  if (d) return void b.cylinder(x, z, 0.16, 0, 0.56, 6);
  b.lathe(x, z, [[0.13, 0], [0.13, 0.03], [0.16, 0.08], [0.16, 0.42], [0.12, 0.5], [0.05, 0.53], [0, 0.53]], 12);
  b.lathe(x, z, [[0.095, 0.5], [0.095, 0.62], [0.09, 0.62], [0.09, 0.5]], 7);
}

/** Aluminium-framed show case, 0.55 x 0.34 x 0.36, with a shelf of fried snacks. */
function snackCase(b, d, rng, x, y, z, w = 0.56) {
  if (d) return void b.use('glass_dark').boxAt(x, y, z, w, 0.36, 0.32);
  const [h, q] = [0.38, 0.17];
  b.use('metal_paint', [176, 178, 180]);
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) bar(b, [x + (i * w) / 2, y, z + j * q], [x + (i * w) / 2, y + h, z + j * q], 0.018, 0.018, { open: true });
    bar(b, [x + (i * w) / 2, y + h, z - q], [x + (i * w) / 2, y + h, z + q], 0.018);
    bar(b, [x - w / 2, y + h, z + i * q], [x + w / 2, y + h, z + i * q], 0.018);
  }
  b.use('metal_paint', [120, 122, 122]).box(x - w / 2, y, z + q - 0.003, x + w / 2, y + h, z + q + 0.003); // the back, held by the frame
  b.use('glass_dark', [255, 255, 255]).box(x - w / 2 + 0.01, y + 0.012, z - q + 0.01, x + w / 2 - 0.01, y + 0.02, z + q - 0.012);
  b.use('flat');
  heap(b, rng, x - w * 0.24, y + 0.02, z, 0.11, 0.1, 0.034, [[176, 104, 42], [150, 82, 32]], { small: true });
  heap(b, rng, x + w * 0.22, y + 0.02, z, 0.12, 0.09, 0.038, [[200, 140, 62], [184, 118, 48]], { squash: 0.6 });
  b.use('metal_paint', [170, 172, 172]).box(x - w / 2 + 0.01, y + 0.2, z - 0.03, x + w / 2 - 0.01, y + 0.21, z + q);
  b.use('flat');
  heap(b, rng, x, y + 0.21, z + 0.06, 0.09, 0.06, 0.03, [[206, 150, 70], [186, 120, 50]], { small: true });
}

function rack(b, d, rng, x, z, w, h) {
  if (d) return void b.use('wood_old', [200, 190, 180]).boxAt(x, 0, z, w, h, 0.3);
  b.use('wood_old');
  for (const s of [-1, 1]) for (const t of [-1, 1]) bar(b, [x + (s * w) / 2, -0.05, z + t * 0.13], [x + (s * w) / 2, h, z + t * 0.13], 0.04, 0.04, { up: [0, 0, 1] });
  const packs = [[196, 60, 44], [222, 176, 60], [60, 104, 150], [226, 220, 204], [108, 60, 40], [70, 128, 78], [206, 120, 52]];
  for (let k = 0; k < 3; k++) {
    const y = 0.28 + k * ((h - 0.35) / 2);
    b.use('wood_old').box(x - w / 2, y - 0.025, z - 0.147, x + w / 2, y, z + 0.147);
    let at = x - w / 2 + 0.04;
    while (at < x + w / 2 - 0.12) {
      const pw = rng.range(0.09, 0.2);
      const ph = rng.range(0.09, 0.24);
      if (rng.chance(0.85)) {
        b.use('flat', shade(rng.pick(packs), rng.range(0.7, 0.95)));
        b.box(at, y, z - rng.range(0.06, 0.12), Math.min(at + pw, x + w / 2 - 0.02), y + ph, z + 0.12, ['bottom']);
      }
      at += pw + 0.015;
    }
  }
}

function clayStove(b, d, x, z, w, h) {
  b.use('mud_wall', [226, 214, 204]);
  if (d) return void b.boxAt(x, -0.05, z, w, h + 0.05, w);
  b.box(x - w / 2, -0.05, z - w / 2, x + w / 2, h, z + w / 2, ['top', 'bottom']);
  b.use('mud_wall', [150, 138, 130]);
  b.box(x - w / 2, h - 0.01, z - w / 2, x + w / 2, h, z + w / 2, ['bottom', 'north', 'south', 'east', 'west']);
  b.use('flat', [26, 22, 20]).box(x - 0.12, 0.08, z - w / 2 - 0.006, x + 0.12, 0.3, z - w / 2, ['bottom', 'south']);
  // Collar of dried clay around the fire hole, dark with soot.
  b.use('mud_wall', [120, 104, 94]).lathe(x, z, [[0.2, h], [0.19, h + 0.06], [0.13, h + 0.06], [0.12, h - 0.02]], 12);
}

function teaStall(b, d, rng, { tarpRgb, sheetRgb, front, mirrored }) {
  const m = mirrored ? -1 : 1;
  if (d > 1) {
    const [x0, x1] = m > 0 ? [-0.37, 1.13] : [-1.13, 0.37];
    return standIn(b, [['metal_paint', front, x0, 0, -0.73, x1, 0.8, -0.3], ['flat', [150, 120, 84], x0 + 0.2, 0.8, -0.7, x1, 1.1, -0.4], ['cloth', sheetRgb, -1.22, 0.1, 0.6, 1.22, 1.95, 0.64]], [[tarpRgb, [-1.5, 2.33, -1.08], [1.5, 2.33, -1.08], [1.46, 2.0, 0.7], [-1.46, 2.0, 0.7]]]);
  }
  frame(b, d, [-1.25, -0.72, 1.25, 0.58], 2.26, 2.0, { mids: 2 });
  b.use('cloth', tarpRgb);
  tarp(b, [[-1.52, 2.39, -1.08], [1.52, 2.39, -1.08], [1.46, 2.07, 0.7], [-1.46, 2.07, 0.7]], { sag: 0.13, lip: 0.18, seed: 7 + m, detail: d, under: shade(tarpRgb, 0.75) });
  b.use('cloth', sheetRgb);
  hangingSheet(b, d, [1.2, 0.62], [-1.2, 0.62], 1.96, 0.12, 3, shade(sheetRgb, 0.8));
  b.use('cloth', [156, 130, 92]);
  hangingSheet(b, d, [1.27 * m, m > 0 ? 0.53 : -0.06], [1.27 * m, m > 0 ? -0.06 : 0.53], 1.76, 0.35, 5);
  // Counter: planks on a frame, tin sheet nailed to the front.
  const [cx, cz, cw, cd, ch] = [0.38 * m, -0.5, 1.5, 0.46, 0.8];
  b.use('metal_paint', front).box(cx - cw / 2, 0.05, cz - cd / 2, cx + cw / 2, ch - 0.04, cz - cd / 2 + 0.02);
  if (!d) {
    b.use('wood_old');
    for (const s of [-1, 1]) for (const t of [-1, 1]) bar(b, [cx + s * (cw / 2 - 0.04), -0.08, cz + t * (cd / 2 - 0.05)], [cx + s * (cw / 2 - 0.04), ch - 0.04, cz + t * (cd / 2 - 0.05)], 0.06, 0.06, { up: [0, 0, 1], open: true });
    b.use('metal_paint', shade(front, 0.85));
    for (const s of [-1, 1]) b.box(cx + s * (cw / 2) - 0.01, 0.05, cz - cd / 2 + 0.004, cx + s * (cw / 2) + 0.01, ch - 0.04, cz + cd / 2);
  }
  b.use('wood_old', [236, 226, 214]).box(cx - cw / 2 - 0.05, ch - 0.04, cz - cd / 2 - 0.05, cx + cw / 2 + 0.05, ch, cz + cd / 2 + 0.03);
  clayStove(b, d, -0.86 * m, -0.47, 0.54, 0.62);
  b.use('metal_rust', [90, 86, 84]);
  if (d) b.cylinder(-0.86 * m, -0.47, 0.2, 0.62, 0.78, 6);
  else {
    vessel(b, -0.86 * m, 0.66, -0.47, [[0.12, 0], [0.18, 0.08], [0.19, 0.14]], { segs: 14, fill: [146, 92, 56], inside: [60, 50, 44] });
    b.use('metal_rust', [70, 66, 64]);
    bar(b, [-0.7 * m, 0.78, -0.42], [-0.42 * m, 0.8, -0.34], 0.025, 0.02);
    kettle(b, -0.24 * m, ch, -0.5, 0.12, 2.4);
    b.use('metal_paint', [188, 188, 184]).lathe(0.07 * m, -0.56, [[0.15, ch], [0.16, ch + 0.015], [0.15, ch + 0.012], [0, ch + 0.012]], 12);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05;
      b.use('plastic', [176, 116, 66]).cylinder(0.07 * m + Math.cos(a) * 0.09, -0.56 + Math.sin(a) * 0.09, 0.027, ch + 0.012, ch + 0.09, 6, { rTop: 0.033 });
    }
    b.use('flat', [232, 228, 216]).cylinder(0.27 * m, -0.38, 0.036, ch, ch + 0.34, 8, { rTop: 0.04 });
  }
  const fills = [[208, 160, 92], [150, 88, 50], [226, 178, 70], [224, 214, 190], [186, 74, 58], [196, 140, 80]];
  const lids = [[190, 38, 34], [40, 84, 150], [190, 38, 34], [222, 178, 40], [190, 38, 34], [46, 122, 72]];
  for (let i = 0; i < (d ? 3 : 6); i++) jar(b, (0.36 + i * (d ? 0.17 : 0.128)) * m, ch, -0.65, 0.056, i % 2 ? 0.2 : 0.23, fills[i], lids[i], d);
  snackCase(b, d, rng, 0.8 * m, ch, -0.4);
  packetStrips(b, rng, -0.1 * m, 1.12 * m, 2.18, -0.735, d ? 4 : 10, { length: 0.58, detail: d });
  rack(b, d, rng, 0.42 * m, 0.42, 1.3, 1.45);
  drum(b, -0.92 * m, 0.3, 0.27, 0.84, [44, 92, 160], d);
  gasCylinder(b, -0.44 * m, 0.4, d);
  lampBulb(b, -0.2 * m, 1.95, -0.45, d);
  if (!d) {
    bucket(b, -0.42 * m, 0, 0.02, 0.14, 0.26, [170, 60, 52]);
    b.use('cloth', [186, 92, 60]);
    hangingSheet(b, 1, [-1.02 * m + 0.14, -0.75], [-1.02 * m - 0.14, -0.75], 2.2, 1.7, 1);
    b.use('rubber').tube(hang([1.25, 2.28, -0.73], [1.44, 2.36, -1.06], 0.01, 2), 0.006, 3, { caps: false });
    b.tube(hang([-1.25, 2.28, -0.73], [-1.44, 2.36, -1.06], 0.01, 2), 0.006, 3, { caps: false });
  }
}

/** Betel and sundries cabin (gumuti): a painted box on legs with its front flap propped up. */
function cabin(b, d, rng, { body, trim, roof }) {
  const [w, z0, z1, floor, top] = [0.78, -0.55, 0.55, 0.42, 1.86];
  if (d > 1) {
    return standIn(b, [
      ['wood_paint', body, -w, 0.35, z0, w, 0.88, z1], ['wood_paint', body, -w, 0.88, 0.1, w, top, z1], ['flat', [120, 88, 66], -w + 0.05, 0.9, -0.1, w - 0.05, 1.7, 0.1],
      ['tin_sheet', roof, -w - 0.04, top, z0 - 0.06, w + 0.04, top + 0.06, z1 + 0.02],
    ], [[shade(body, 0.95), [-w, 2.22, -0.99], [w, 2.22, -0.99], [w, 1.82, z0], [-w, 1.82, z0]]]);
  }
  b.use('brick', [220, 210, 200]);
  if (!d) for (const x of [-0.66, 0.66]) for (const z of [-0.42, 0.42]) b.boxAt(x, -0.1, z, 0.24, 0.24, 0.24, ['bottom']);
  b.use('wood_old', [200, 190, 180]);
  for (const x of [-0.7, 0.7]) for (const z of [-0.46, 0.46]) b.boxAt(x, d ? -0.05 : 0.14, z, 0.07, floor - (d ? 0 : 0.14), 0.07, ['top', 'bottom']);
  b.box(-w, floor, z0, w, floor + 0.05, z1);
  // Boarded sides and back; the inside is a dark lining so that no room is implied.
  b.use('wood_paint', body);
  const boards = d ? 1 : 6;
  for (let i = 0; i < boards; i++) {
    const [a, c] = [z0 + ((z1 - z0) * i) / boards, z0 + ((z1 - z0) * (i + 1)) / boards - (d ? 0 : 0.008)];
    b.use('wood_paint', d ? body : speckle(rng, body, 0.06));
    for (const s of [-1, 1]) b.box(s > 0 ? w - 0.025 : -w, floor + 0.05, a, s > 0 ? w : -w + 0.025, top, c, ['top', 'bottom']);
  }
  const planks = d ? 1 : 8;
  for (let i = 0; i < planks; i++) {
    b.use('wood_paint', d ? body : speckle(rng, body, 0.06));
    b.box(-w + (2 * w * i) / planks, floor + 0.05, z1 - 0.025, -w + (2 * w * (i + 1)) / planks - (d ? 0 : 0.008), top, z1, ['top', 'bottom']);
  }
  b.use('wood_paint', body).box(-w, floor + 0.05, z0, w, 0.86, z0 + 0.025);
  b.use('wood_paint', trim);
  b.box(-w - 0.02, 0.86, z0 - 0.16, w + 0.02, 0.9, z0 + 0.3);
  for (const s of [-1, 1]) b.boxAt(s * (w - 0.023), 0.9, z0 + 0.0125, 0.054, top - 0.9, 0.045); // proud of the side boards
  b.box(-w + 0.01, top - 0.1, z0 - 0.008, w - 0.01, top, z0 + 0.035);
  // Flap: the upper half of the front, hinged at the top and propped up steeply by two iron stays, clear of the heads of those who stand before it.
  b.at(pose(0, top - 0.06, z0 - 0.02, 0, 0.78), () => {
    b.use('wood_paint', shade(body, 0.95)).box(-w + 0.02, -0.02, -0.6, w - 0.02, 0.005, 0);
    if (!d) b.use('wood_paint', trim).box(-w + 0.02, -0.045, -0.6, w - 0.02, -0.02, -0.55);
  });
  if (!d) {
    b.use('metal_rust');
    for (const s of [-1, 1]) bar(b, [s * (w - 0.03), 1.35, z0], [s * (w - 0.03), 1.97, z0 - 0.2], 0.014, 0.014);
  }
  b.use('tin_sheet', roof);
  b.at(pose(0, top + 0.03, 0, 0, 0.07), () => b.box(-w - 0.04, 0, z0 - 0.06, w + 0.04, 0.025, z1 + 0.02));
  // Goods: shelf wall, jars, leaf basin, strips.
  const packs = [[190, 52, 44], [226, 184, 66], [52, 96, 150], [230, 226, 212], [70, 128, 74], [222, 124, 44], [120, 62, 120]];
  if (d) {
    b.use('flat', [96, 74, 58]).box(-w + 0.03, 0.92, 0.1, w - 0.03, top - 0.1, 0.12);
    b.use('flat', [190, 120, 66]).box(-w + 0.08, 1.16, 0.02, w - 0.08, 1.3, 0.1);
    b.use('flat', [70, 104, 130]).box(-w + 0.08, 1.46, 0.02, w - 0.08, 1.6, 0.1);
  } else {
    b.use('wood_old', [150, 140, 130]).box(-w + 0.03, 0.9, 0.36, w - 0.03, top - 0.05, 0.38);
    for (const [k, y] of [1.08, 1.32, 1.56].entries()) {
      b.use('wood_old').box(-w + 0.035, y - 0.02, 0.12, w - 0.035, y, 0.37, ['south']); // ends in the lining
      let x = -w + 0.07;
      while (x < w - 0.14) {
        const pw = rng.range(0.06, 0.15);
        b.use('plastic', shade(rng.pick(packs), rng.range(0.75, 1)));
        b.box(x, y, 0.16 + rng.range(0, 0.06), x + pw, y + rng.range(0.08, k === 2 ? 0.14 : 0.19), 0.34, ['bottom']);
        x += pw + 0.012;
      }
    }
    for (let i = 0; i < 5; i++) jar(b, -0.62 + i * 0.15, 0.9, -0.55, 0.055, 0.17, rng.pick([[208, 160, 92], [150, 88, 50], [226, 178, 70], [196, 74, 58], [120, 74, 52]]), rng.pick([[190, 38, 34], [40, 84, 150], [222, 178, 40]]));
    b.use('brass').lathe(0.3, -0.52, [[0.13, 0.9], [0.17, 0.98], [0.165, 0.98], [0.13, 0.92], [0, 0.92]], 14);
    b.use('flat', [66, 116, 48]);
    for (let i = 0; i < 7; i++) b.at(pose(0.3 + rng.range(-0.05, 0.05), 0.935 + i * 0.008, -0.52 + rng.range(-0.05, 0.05), rng.range(0, 6), 0.12), () => b.lathe(0, 0, [[0.085, 0], [0, 0.012]], 7));
    b.use('plastic', [200, 60, 50]).cylinder(0.55, -0.55, 0.04, 0.9, 1.0, 8);
  }
  packetStrips(b, rng, -w + 0.1, w - 0.1, top - 0.13, z0 - 0.05, d ? 5 : 15, { length: 0.5, detail: d, w: 0.07 });
  lampBulb(b, 0, top - 0.18, -0.2, d);
}

const SWAGS = [[MARIGOLD, MARIGOLD, MARIGOLD_Y], [MARIGOLD_Y], [MARIGOLD], [MARIGOLD, HIBISCUS, MARIGOLD], [TUBEROSE, TUBEROSE, HIBISCUS], [MARIGOLD_Y, MARIGOLD, BEL]];

function hangingGarlands(b, d, rng, x0, x1, y, z, n) {
  b.use('flower');
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
    const pattern = SWAGS[i % SWAGS.length].map((c) => speckle(rng, c, 0.05));
    const drop = rng.range(0.42, 0.62);
    const half = Math.min(0.055, ((x1 - x0) / n) * 0.36);
    if (d) {
      b.rgb = pattern[0];
      b.boxAt(x, y - drop, z, half * 2 + 0.03, drop, 0.05, ['top', 'bottom']);
      continue;
    }
    const pts = [];
    const m = 3;
    for (let k = 0; k <= m; k++) pts.push([x - half * (1 - 0.25 * (k / m)), y - (drop * k) / m, z]);
    for (let k = m; k >= 0; k--) pts.push([x + half * (1 - 0.25 * (k / m)), y - (drop * k) / m, z + 0.012]);
    garland(b, pts, 0.028, pattern, { sides: 3 });
  }
}

function flowerTray(b, d, rng, x, y, z, r, rgb, spots, seed) {
  if (d) {
    b.use('flower', rgb);
    return void mound(b, x, y, z, r, r, r * 0.55, { rings: 2, segs: 7, seed });
  }
  b.use('wood_paint', [176, 140, 92]).lathe(x, z, [[r * 0.72, y], [r * 0.98, y + 0.05], [r * 1.04, y + 0.09], [r * 0.5, y + 0.045]], 10); // the inside runs under the flowers
  b.use('flower', rgb);
  const [R, h] = [r * 0.84, r * 0.37];
  mound(b, x, y + 0.08, z, R, R, h, { rings: 3, segs: 10, seed, rough: 0.4, lump: 9 });
  if (spots) {
    for (let i = 0; i < 14; i++) {
      const a = rng.range(0, 6.28);
      const q = Math.sqrt(rng.next()) * R * 0.8;
      b.rgb = speckle(rng, rng.pick(spots), 0.08);
      // Each turned by 0.6 more than the last: no two of them have petals in one plane.
      b.at(move(x + Math.cos(a) * q, y + 0.085 + h * Math.cos((q / R) * 1.5) ** 0.8, z + Math.sin(a) * q, i * 0.6), () => bud(b, 0, 0, 0, 0.033, 0.022, true));
    }
  }
}

function coconuts(b, d, rng, x, y, z, R, H) {
  b.use('bark', [226, 190, 150]);
  heap(b, rng, x, y, z, R, H, 0.066, [[226, 186, 146], [200, 158, 118], [240, 206, 166]], { detail: d, squash: 1.12 });
}

function clayLamps(b, d, rng, x, y, z, n) {
  b.use('flat', [186, 98, 58]);
  if (d) return void b.cylinder(x, z, 0.12, y, y + 0.08, 6);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const q = 0.037 * Math.sqrt(i);
    const h = y + Math.max(0, 5 - Math.floor(i / 5)) * 0.012;
    b.rgb = speckle(rng, [186, 98, 58], 0.12);
    b.lathe(x + Math.cos(a) * q, z + Math.sin(a) * q, [[0.024, h], [0.042, h + 0.022], [0, h + 0.009]], 6);
  }
}

function flowerStall(b, d, rng, { cloth, under }) {
  if (d > 1) {
    return standIn(b, [['cloth', [168, 52, 46], -0.95, 0, -0.6, 0.95, 0.62, 0.3], ['flower', MARIGOLD, -0.9, 0.62, -0.55, 0.35, 0.74, -0.1], ['flower', MARIGOLD, -0.95, 1.55, -0.62, 0.95, 2.05, -0.56]],
      [[cloth, [-1.2, 2.18, -0.95], [1.2, 2.18, -0.95], [1.16, 1.95, 0.69], [-1.16, 1.95, 0.69]]]);
  }
  frame(b, d, [-1.0, -0.6, 1.0, 0.6], 2.1, 1.9, { mids: 1, r: 0.028 });
  b.use('cloth', cloth);
  tarp(b, [[-1.2, 2.22, -0.95], [1.2, 2.22, -0.95], [1.16, 1.97, 0.69], [-1.16, 1.97, 0.69]], { sag: 0.1, lip: 0.15, seed: 21, detail: d, under });
  b.use('cloth', [150, 126, 92]);
  hangingSheet(b, d, [0.98, 0.63], [-0.98, 0.63], 1.84, 0.4, 9);
  // Stepped plank table draped with cloth.
  b.use('cloth', [168, 52, 46]);
  if (d) b.box(-0.95, 0, -0.6, 0.95, 0.62, -0.05, ['bottom']);
  else {
    sheet(b, 14, 2, (u, v) => [0.95 - 1.9 * u, 0.06 + 0.54 * v, -0.62 - 0.012 * Math.sin(u * 40) * (1.3 - v)]);
    b.box(-0.95, 0.56, -0.62, 0.95, 0.6, -0.02);
    b.use('wood_old').box(-0.95, 0.8, -0.02, 0.95, 0.84, 0.34);
    for (const x of [-0.88, 0.88]) for (const z of [0.02, 0.3]) b.boxAt(x, -0.05, z, 0.05, 0.86, 0.05, ['top', 'bottom']);
    b.use('cloth', [168, 52, 46]).box(-0.95, 0.58, -0.022, 0.95, 0.8, -0.01);
  }
  const [low, high] = [0.6, 0.84];
  flowerTray(b, d, rng, -0.7, low, -0.36, 0.2, MARIGOLD, [MARIGOLD_Y, shade(MARIGOLD, 0.85)], 3);
  flowerTray(b, d, rng, -0.26, low, -0.38, 0.2, MARIGOLD_Y, [MARIGOLD, [255, 214, 80]], 4);
  flowerTray(b, d, rng, 0.17, low, -0.37, 0.18, BEL, [[104, 144, 66], [66, 100, 44]], 5);
  if (!d) flowerTray(b, d, rng, 0.56, low, -0.42, 0.15, HIBISCUS, [[222, 48, 60], [240, 236, 224]], 6);
  coconuts(b, d, rng, 0.62, d ? low : high, d ? -0.3 : 0.16, 0.18, 0.15);
  clayLamps(b, d, rng, 0.82, low, -0.2, d ? 1 : 15);
  if (!d) {
    flowerTray(b, d, rng, -0.72, high, 0.16, 0.17, TUBEROSE, [[250, 248, 236]], 7);
    flowerTray(b, d, rng, -0.32, high, 0.16, 0.16, [214, 120, 150], [[236, 160, 184], [120, 150, 70]], 8);
    // Offering baskets nested in a stack, incense bundles, coils of red thread.
    for (let i = 0; i < 3; i++) basket(b, 0.12, high + i * 0.045, 0.17, 0.13, 0.07, { segs: 9 });
    const box = [[150, 40, 90], [214, 160, 40], [60, 110, 70], [40, 70, 130], [190, 60, 40]];
    for (let i = 0; i < 8; i++) {
      b.use('flat', shade(box[i % box.length], rng.range(0.8, 1)));
      b.at(move(0.3 + (i % 4) * 0.035, high + Math.floor(i / 4) * 0.03, 0.2, 0.05), () => b.box(-0.014, 0, -0.12, 0.014, 0.028, 0.12, ['bottom']));
    }
    b.use('cloth', [196, 30, 40]);
    for (let i = 0; i < 3; i++) b.lathe(0.86, 0.06 + i * 0.09, [[0.035, high], [0.045, high + 0.015], [0.035, high + 0.03], [0, high + 0.03]], 8);
  }
  hangingGarlands(b, d, rng, -0.95, 0.95, 2.06, -0.58, d ? 7 : 12);
  if (!d) hangingGarlands(b, d, rng, -0.9, 0.1, 1.92, 0.3, 4);
  bucket(b, 0.78, 0, 0.44, 0.15, 0.27, [48, 110, 70], { detail: d });
  stool(b, -0.15, 0.47, 0.42, 0.28, [150, 40, 44], d);
  lampBulb(b, 0.1, 1.78, 0, d);
}

/** Seller's pitch on the ground: gunny cloth, flat baskets, an old umbrella on a bamboo stick. */
function flowerMat(b, d, rng) {
  b.use('cloth', [172, 142, 102]);
  if (d) b.box(-0.85, 0, -0.55, 0.85, 0.012, 0.5, ['bottom']);
  else sheet(b, 9, 6, (u, v) => [0.86 - 1.72 * u + 0.02 * Math.sin(v * 9), 0.012 + 0.006 * Math.sin(u * 13) * Math.sin(v * 11), -0.56 + 1.08 * v + 0.02 * Math.sin(u * 7)], { thick: 0.003 });
  flowerTray(b, d, rng, -0.58, 0.015, -0.28, 0.23, MARIGOLD, [MARIGOLD_Y], 11);
  flowerTray(b, d, rng, -0.1, 0.015, -0.32, 0.21, BEL, [[104, 144, 66], [66, 100, 44]], 12);
  flowerTray(b, d, rng, 0.33, 0.015, -0.29, 0.2, HIBISCUS, [TUBEROSE, [222, 48, 60]], 13);
  coconuts(b, d, rng, 0.66, 0.015, 0.05, 0.17, 0.12);
  clayLamps(b, d, rng, 0.02, 0.015, 0.06, 16);
  b.use('flower');
  if (!d) {
    for (let i = 0; i < 4; i++) {
      const pts = Array.from({ length: 9 }, (_, k) => [-0.66 + 0.09 * Math.cos((k * Math.PI) / 4), 0.05 + i * 0.034, 0.12 + 0.09 * Math.sin((k * Math.PI) / 4)]);
      garland(b, pts, 0.024, SWAGS[i % 3], { sides: 4 });
    }
  }
  // Umbrella
  const [ux, uy, uz] = [0.28, 2.06, 0.02]; // its rim just above the tallest heads
  b.use('wood_paint', BAMBOO_GREY);
  pole(b, [ux + 0.05, -0.1, uz + 0.4], [ux, uy + 0.24, uz], 0.018, d);
  b.use('cloth', [40, 40, 46]);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const [a0, a1] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    const rim = (a, k, y) => [ux + Math.cos(a) * 0.66 * k, uy + y, uz - Math.sin(a) * 0.66 * k];
    const [t, p0, p1, q0, q1] = [[ux, uy + 0.22, uz], rim(a0, 0.6, 0.12), rim(a1, 0.6, 0.12), rim(a0, 1, -0.04), rim(a1, 1, -0.04)];
    b.rgb = i % 4 === 1 ? [56, 56, 64] : [40, 40, 46];
    b.face(t, p0, p1);
    b.quad(p0, q0, q1, p1);
    b.rgb = [30, 30, 34];
    b.face(t, p1, p0);
    b.quad(p1, q1, q0, p0);
  }
}

/** Green coconuts for drinking, heaped by the road, with a chopping block and a heap of husks. */
function coconutHeap(b, d, rng) {
  b.use('flat', [96, 124, 52]);
  heap(b, rng, -0.35, 0, 0.02, 0.54, 0.4, 0.105, [[104, 134, 56], [128, 146, 62], [86, 116, 50], [150, 152, 74]], { detail: d, squash: 1.18, fine: true });
  b.use('bark').cylinder(0.62, 0.05, 0.15, -0.05, 0.42, d ? 6 : 12);
  if (!d) {
    b.use('wood_old', [255, 240, 220]).lathe(0.62, 0.05, [[0.14, 0.421], [0, 0.424]], 12);
    b.use('flat', [150, 140, 96]);
    for (let i = 0; i < 9; i++) {
      const [x, z] = [0.75 + rng.range(-0.25, 0.3), -0.34 + rng.range(-0.16, 0.18)];
      b.rgb = speckle(rng, rng.pick([[176, 160, 112], [120, 132, 66], [208, 200, 170]]), 0.1);
      ball(b, x, 0.05 + rng.range(0, 0.04), z, 0.1, 0.05, 0.085, rng.range(0, 3));
    }
    b.use('plastic', [230, 226, 216]).boxAt(0.95, 0, 0.34, 0.3, 0.2, 0.2);
  }
  stool(b, 0.42, 0.46, 0.36, 0.28, [40, 92, 150], d);
}

const keeper = (x, z, clip = 'stand', y) => ({ x, z, yaw: 0, clip, y, own: true });
const buyer = (x, z) => ({ x, z, yaw: Math.PI, clip: 'stand' });
/** Two who talk over their tea, side by side with the street. */
const talkers = (x, z) => ({ x: x - 0.42, z, yaw: -Math.PI / 2, clip: 'talk', partner: { x: x + 0.42, z, yaw: Math.PI / 2 } });

const RICH = { near: 18, far: 260 }; // full of small goods: drawn in full only where these can be told apart
const TEA = {
  ...RICH,
  solid: [[-1.3, -0.78, 1.3, 0.62, 0, 0.8], [-1.3, 0.55, 1.3, 0.67, 0, 1.9]],
  foot: [-1.32, -0.79, 1.32, 0.68], size: [-1.55, -1.13, 1.55, 0.72],
};
const CABIN = { ...RICH, solid: [[-0.8, -0.72, 0.8, 0.58, 0, 1.9]], foot: [-0.84, -0.74, 0.84, 0.6], size: [-0.95, -1.16, 0.95, 0.62], light: [0, 1.64, -0.2] };
const FLOWERS = { ...RICH, solid: [[-1.03, -0.63, 1.03, 0.64, 0, 0.84]], foot: [-1.04, -0.68, 1.04, 0.68], size: [-1.24, -1.0, 1.24, 0.72], light: [0.1, 1.74, 0] };

export const stalls = {
  tea_stall_a: model('tea_stall_a', (b, d, rng) => teaStall(b, d, rng, { tarpRgb: TARP_BLUE, sheetRgb: FLEX_BACK, front: [66, 116, 120] }), { ...TEA, light: [-0.2, 1.91, -0.45], spots: [keeper(-0.35, 0), buyer(0.75, -1.2), talkers(-0.75, -1.25)] }),
  tea_stall_b: model('tea_stall_b', (b, d, rng) => teaStall(b, d, rng, { tarpRgb: [150, 146, 134], sheetRgb: TARP_GREEN, front: [168, 116, 62], mirrored: true }), { ...TEA, light: [0.2, 1.91, -0.45], spots: [keeper(0.35, 0), buyer(-0.75, -1.2), talkers(0.75, -1.25)] }),
  cabin_green: model('cabin_green', (b, d, rng) => cabin(b, d, rng, { body: [70, 128, 104], trim: [196, 170, 96], roof: [220, 216, 206] }), { ...CABIN, spots: [keeper(0.1, -0.02, 'squat', 0.47), buyer(-0.2, -1.15)] }),
  cabin_blue: model('cabin_blue', (b, d, rng) => cabin(b, d, rng, { body: [66, 116, 168], trim: [224, 216, 196], roof: [190, 170, 150] }), { ...CABIN, spots: [keeper(-0.1, -0.02, 'squat', 0.47), buyer(0.25, -1.15)] }),
  flower_stall_a: model('flower_stall_a', (b, d, rng) => flowerStall(b, d, rng, { cloth: [196, 70, 44], under: [170, 74, 50] }), { ...FLOWERS, spots: [keeper(-0.15, 0.47, 'sit', 0.42), buyer(-0.3, -1.05)] }),
  flower_stall_b: model('flower_stall_b', (b, d, rng) => flowerStall(b, d, rng, { cloth: [58, 104, 156], under: [70, 104, 140] }), { ...FLOWERS, spots: [keeper(-0.15, 0.47, 'sit', 0.42), buyer(0.4, -1.05)] }),
  flower_mat: model('flower_mat', flowerMat, {
    solid: [[-0.85, -0.55, 0.85, 0.3, 0, 0.3]], size: [-0.9, -0.66, 0.96, 0.7], spots: [keeper(-0.2, 0.42, 'squat'), buyer(0, -1.05)], near: 18, mid: 80,
  }),
  coconut_heap: model('coconut_heap', coconutHeap, { solid: [[-0.94, -0.45, 0.8, 0.55, 0, 0.45]], size: [-1.0, -0.65, 1.15, 0.68], spots: [[{ x: 0.3, z: 1.05, yaw: 0, clip: 'stand' }, { x: 1.55, z: 0, yaw: Math.PI / 2, clip: 'stand' }], buyer(0.1, -1.05)], near: 22, mid: 80 }),
};
