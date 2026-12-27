// What stands in an open shop: recessed counter, shelves on three walls, floor fixtures and goods, all modelled shapes without brands, names,
// lettering or pictures. The trade layouts are plausible inventions, not surveys of any real shop.
// Frame of a bay (core.js): s along the wall, y up, w out of it. EVERYTHING here lies at -d <= w <= -0.01, that is behind the front
// line of the house, and between 0 and L: no collider, path or neighbour is affected.
import { block, dim, panel } from './core.js';

/** How far counter and showcase stand back from their old place on the front line. */
const RECESS = 0.14;
const STEEL = [176, 180, 182];
const JUTE = [172, 142, 98];
const PACKS = [[192, 56, 46], [224, 178, 56], [56, 100, 152], [226, 220, 204], [72, 130, 80], [214, 118, 46], [122, 64, 118]];
const FABRICS = [[168, 40, 52], [38, 86, 140], [222, 164, 44], [44, 112, 90], [204, 96, 60], [112, 56, 120], [226, 216, 194], [196, 70, 112]];
const BOXES = [[232, 232, 226], [218, 228, 232], [86, 140, 180], [96, 156, 120], [200, 86, 76]];
const MARIGOLD = [[246, 134, 18], [252, 190, 30]];
const TUB = [[176, 62, 50], [46, 96, 160], [52, 128, 88], [208, 168, 50]];

/** Counter faces: glazed tiles on newer shops, planks on old ones. */
const COUNTERS = {
  old: [['wood_old', [235, 225, 215]], ['wood_old', [190, 176, 164]], ['plaster_stained', [178, 112, 90]]],
  modern: [['tile_ceramic', [206, 196, 178]], ['tile_ceramic', [168, 120, 96]], ['tile_ceramic', [196, 204, 206]], ['plaster_paint', [92, 124, 140]], ['wood_old', [235, 225, 215]]],
};

const solid = (c, rgb, mat = 'flat', ao = 0.92) => c.mb.use(mat, rgb, ao);
/** Box seen from the street: no back, no bottom, and no top above the eyes. */
const crate = (c, s0, s1, y0, y1, w0, w1) => c.mb.box(s0, y0, w0, s1, y1, w1, y1 - c.y0 > 1.55 ? ['north', 'bottom', 'top'] : ['north', 'bottom']);
const round = (c, s, w, r, y0, y1, segs = 5, rTop = r) => c.mb.cylinder(s, w, r, y0, y1, segs, { rTop, top: y1 - c.y0 <= 1.55 });
const lathe = (c, s, w, y, profile, segs = 5) => c.mb.lathe(s, w, profile.map(([r, h]) => [r, y + h]), segs);

/** A fruit or a small round thing: a six-sided dome towards the street, leaning back so that it also shows from above. */
function lump(c, s, y, w, r, h = r) {
  const rim = Array.from({ length: 6 }, (_, k) => [s + r * Math.cos((k * Math.PI) / 3), y + h * Math.sin((k * Math.PI) / 3), w - 0.6 * h * Math.sin((k * Math.PI) / 3)]);
  for (let k = 0; k < 6; k++) c.mb.face(rim[k], rim[(k + 1) % 6], [s, y, w + 0.7 * r]);
}
/** Puts items side by side from s0 to s1; each(s, width) draws one. */
function along(c, s0, s1, lo, hi, each, gap = 0.03) {
  for (let s = s0; ; ) {
    const w = c.rng.range(lo, hi);
    if (s + w > s1) return;
    each(s, w);
    s += w + c.rng.range(gap * 0.4, gap * 1.6);
  }
}

// ---- things on a shelf: (c, y, s0, s1, w) with w = the front of what stands there --------------------------------------

const tins = (c, y, s0, s1, w) => along(c, s0, s1, 0.18, 0.24, (s, d) => {
  solid(c, c.rng.pick([STEEL, ...PACKS]));
  round(c, s + d / 2, w - d / 2, d / 2, y, y + c.rng.range(0.16, 0.26));
}, 0.13);

const jars = (c, y, s0, s1, w) => along(c, s0, s1, 0.13, 0.18, (s, d) => {
  const h = c.rng.range(0.15, 0.22);
  solid(c, c.rng.pick([[208, 160, 92], [150, 88, 50], [226, 178, 70], [224, 214, 190], [186, 74, 58]]));
  round(c, s + d / 2, w - d / 2, d / 2, y, y + h);
  solid(c, c.rng.pick([[190, 38, 34], [40, 84, 150], STEEL]), 'plastic');
  panel(c.mb, s + d * 0.12, s + d * 0.88, y + h, y + h + 0.035, w - d * 0.15); // the lid
}, 0.12);

const packets = (c, y, s0, s1, w) => along(c, s0, s1, 0.14, 0.3, (s, d) => {
  solid(c, dim(c.rng.pick(PACKS), c.rng.range(0.75, 1)));
  crate(c, s, s + d, y, y + c.rng.range(0.13, 0.27), w - 0.2, w - c.rng.range(0, 0.06));
}, 0.04);

const medicines = (c, y, s0, s1, w) => along(c, s0, s1, 0.16, 0.28, (s, d) => {
  const rgb = c.rng.pick(BOXES);
  const h = c.rng.range(0.08, 0.13);
  for (let k = 0; k < 2; k++) {
    solid(c, dim(rgb, k ? 0.86 : 1));
    crate(c, s, s + d, y + k * (h + 0.006), y + k * (h + 0.006) + h, w - 0.18, w - 0.02 * k);
  }
}, 0.04);

/** Folded cloth in piles. */
const folds = (c, y, s0, s1, w) => along(c, s0, s1, 0.2, 0.3, (s, d) => {
  const n = c.rng.int(3, 5);
  for (let k = 0; k < n; k++) {
    solid(c, dim(c.rng.pick(FABRICS), c.rng.range(0.8, 1)), 'cloth');
    crate(c, s + 0.006 * (k % 2), s + d - 0.006 * ((k + 1) % 2), y + k * 0.048, y + k * 0.048 + 0.044, w - 0.22, w - 0.012 * (k % 2));
  }
}, 0.04);

const pots = (c, y, s0, s1, w) => along(c, s0, s1, 0.19, 0.27, (s, d) => {
  const r = d / 2;
  const brass = c.rng.chance(0.4);
  solid(c, brass ? [255, 255, 255] : STEEL, brass ? 'brass' : 'flat');
  if (c.rng.chance(0.55)) lathe(c, s + r, w - r, y, [[r * 0.6, 0], [r, r * 0.8], [r * 0.55, r * 1.6]]);
  else for (let k = 0; k < 2; k++) potBand(c, s + r, w - r, r * (1 - k * 0.14), y + k * 0.082, y + k * 0.082 + 0.072);
}, 0.11);

/** round() for a pot's flat band, with the same five sides; the lid is cut in three triangles instead of five about its centre. */
function potBand(c, s, w, r, y0, y1) {
  c.mb.cylinder(s, w, r, y0, y1, 5, { top: false });
  if (y1 - c.y0 > 1.55) return; // above the eyes, as in round()
  const rim = Array.from({ length: 5 }, (_, k) => [s + r * Math.cos((k * 2 * Math.PI) / 5), y1, w - r * Math.sin((k * 2 * Math.PI) / 5)]);
  for (let k = 1; k < 4; k++) c.mb.face(rim[0], rim[k], rim[k + 1]);
}

const books = (c, y, s0, s1, w) => along(c, s0, s1, 0.07, 0.15, (s, d) => {
  solid(c, dim(c.rng.pick(PACKS), c.rng.range(0.6, 0.95)));
  crate(c, s, s + d, y, y + c.rng.range(0.19, 0.29), w - 0.18, w - c.rng.range(0, 0.02));
}, 0.015);

const baskets = (c, y, s0, s1, w) => along(c, s0, s1, 0.22, 0.27, (s, d) => {
  const r = d / 2;
  solid(c, [176, 140, 92]);
  round(c, s + r, w - r, r * 0.72, y, y + 0.08, 5, r);
  solid(c, c.rng.pick([...MARIGOLD, [236, 232, 214], [190, 36, 50]]), 'flower');
  round(c, s + r, w - r, r * 0.86, y + 0.08, y + 0.14, 5, r * 0.35);
}, 0.12);

// ---- things that hang from under the shutter box: (c, top) -------------------------------------------------------------

function hangers(c, top, pitch, each) {
  const n = Math.max(1, Math.floor((c.L - 0.2) / pitch));
  for (let k = 0; k < n; k++) each(0.1 + ((c.L - 0.2) * (k + 0.5)) / n, k);
}

const strips = (c, top) => hangers(c, top, 0.34, (s) => {
  const n = c.rng.int(3, 5);
  for (let k = 0; k < n; k++) {
    solid(c, dim(c.rng.pick(PACKS), c.rng.range(0.8, 1)));
    panel(c.mb, s - 0.035, s + 0.035, top - 0.09 * (k + 1), top - 0.09 * k - 0.012, -0.14);
  }
});

const garlands = (c, top) => hangers(c, top, 0.22, (s, k) => {
  const drop = c.rng.range(0.3, 0.55);
  solid(c, MARIGOLD[k % 2], 'flower');
  panel(c.mb, s - 0.026, s + 0.026, top - drop, top, -0.12 - 0.012 * (k % 2));
  lump(c, s, top - drop - 0.035, -0.125, 0.042);
});

/** Cloth lengths over a rod, each in two folds so that it catches the light. */
const drapes = (c, top) => {
  solid(c, [120, 96, 72]);
  block(c.mb, 0.04, c.L - 0.04, top - 0.05, top - 0.025, -0.2, -0.175, ['north']);
  hangers(c, top, 0.36, (s) => {
    const rgb = c.rng.pick(FABRICS);
    const h = c.rng.range(0.55, 0.78);
    const [a, m, b, y0, y1] = [s - 0.13, s, s + 0.13, top - 0.04 - h, top - 0.04];
    solid(c, rgb, 'cloth');
    c.mb.quad([a, y0, -0.19], [m, y0, -0.15], [m, y1, -0.16], [a, y1, -0.19]);
    solid(c, dim(rgb, 0.82), 'cloth');
    c.mb.quad([m, y0, -0.15], [b, y0, -0.19], [b, y1, -0.19], [m, y1, -0.16]);
    solid(c, [222, 182, 80], 'cloth');
    panel(c.mb, a, b, y0 + 0.04, y0 + 0.075, -0.145);
  });
};

/** Stitched shirts on hangers. */
const shirts = (c, top) => hangers(c, top, 0.52, (s) => {
  const rgb = c.rng.pick([[232, 230, 222], [150, 176, 204], [204, 180, 150], [96, 110, 134], [184, 96, 90]]);
  const y = top - 0.12;
  solid(c, [120, 96, 72]);
  panel(c.mb, s - 0.008, s + 0.008, y, top, -0.17);
  solid(c, rgb, 'cloth');
  panel(c.mb, s - 0.13, s + 0.13, y - 0.46, y, -0.16);
  solid(c, dim(rgb, 0.84), 'cloth');
  for (const side of [-1, 1]) {
    const q = [[s + side * 0.13, y], [s + side * 0.13, y - 0.14], [s + side * 0.21, y - 0.3], [s + side * 0.24, y - 0.24]].map(([x, h]) => [x, h, -0.165]);
    c.mb.quad(...(side < 0 ? q.reverse() : q));
  }
});

const pans = (c, top) => hangers(c, top, 0.42, (s, k) => {
  solid(c, [120, 100, 80]);
  panel(c.mb, s - 0.006, s + 0.006, top - 0.14, top, -0.14);
  if (k % 2) {
    solid(c, c.rng.pick(TUB), 'plastic');
    c.mb.cylinder(s, -0.14, 0.09, top - 0.33, top - 0.14, 7, { rTop: 0.12, top: false });
  } else {
    solid(c, STEEL);
    lump(c, s, top - 0.24, -0.14, 0.105, 0.105);
  }
});

const bananas = (c, top) => hangers(c, top, 1.1, (s) => {
  solid(c, [88, 100, 50]);
  panel(c.mb, s - 0.012, s + 0.012, top - 0.5, top, -0.16);
  for (let k = 0; k < 4; k++) {
    for (const side of [-1, 1]) {
      solid(c, c.rng.pick([[230, 190, 46], [214, 176, 44], [156, 168, 60]]));
      lump(c, s + side * 0.05, top - 0.14 - k * 0.1, -0.15, 0.052, 0.035);
    }
  }
});

// ---- counter and what lies on it ----------------------------------------------------------------------------------------

/** Masonry or plank counter from s0 to s1, with sunk panels in front and a top of its own colour. */
function counter(c, s0, s1) {
  const [mat, rgb] = c.face;
  const h = c.y0 + 0.8;
  c.mb.use(mat, rgb);
  c.mb.box(s0, c.y0, -0.5, s1, h, -0.04, ['north', 'bottom', 'top']);
  c.mb.use(mat, dim(rgb, 0.72));
  const n = Math.max(1, Math.round((s1 - s0) / 0.75));
  for (let k = 0; k < n; k++) panel(c.mb, s0 + ((s1 - s0) * k) / n + 0.07, s0 + ((s1 - s0) * (k + 1)) / n - 0.07, c.y0 + 0.14, h - 0.12, -0.036);
  c.mb.use(c.look.old ? 'wood_old' : 'stone_marble', c.look.old ? [200, 186, 170] : [214, 210, 202]);
  c.mb.box(s0, h, -0.52, s1, c.y0 + 0.84, -0.015, ['north', ...(s0 > 0 ? [] : ['west']), ...(s1 < c.L ? [] : ['east'])]);
}

/** Counter with an open front behind posts: two rows of trays or boxes to look into. */
function showcase(c, s0, s1, fill) {
  const h = c.y0 + 0.84;
  solid(c, [64, 54, 46], 'flat', 0.7);
  panel(c.mb, s0, s1, c.y0, h - 0.04, -0.3);
  c.mb.use('wood_old', [200, 188, 176]);
  c.mb.box(s0, h - 0.04, -0.52, s1, h, -0.015, ['north']);
  for (const y of [c.y0 + 0.1, c.y0 + 0.44]) c.mb.box(s0, y - 0.025, -0.3, s1, y, -0.03, ['north', 'bottom']);
  const n = Math.max(1, Math.round((s1 - s0) / 0.8));
  solid(c, STEEL);
  for (let k = 0; k <= n; k++) {
    const s = s0 + 0.015 + ((s1 - s0 - 0.03) * k) / n;
    panel(c.mb, s - 0.015, s + 0.015, c.y0, h - 0.04, -0.02);
  }
  for (const y of [c.y0 + 0.1, c.y0 + 0.44]) fill(c, y, s0 + 0.05, s1 - 0.05, -0.07);
}

const sweetTrays = (c, y, s0, s1, w) => along(c, s0, s1, 0.24, 0.36, (s, d) => {
  solid(c, STEEL);
  c.mb.box(s, y, w - 0.2, s + d, y + 0.025, w, ['north', 'bottom']);
  const rgb = c.rng.pick([[208, 128, 44], [232, 190, 84], [240, 230, 206], [150, 82, 40], [220, 150, 70]]);
  solid(c, rgb);
  for (let k = 0; k < 2; k++) lump(c, s + d * (0.3 + 0.4 * k), y + 0.025, w - 0.07 - 0.05 * k, d * 0.18, 0.075);
}, 0.06);

const kettleAndGlasses = (c, y) => {
  const s = c.L * c.rng.range(0.16, 0.3);
  solid(c, STEEL);
  lathe(c, s, -0.28, y, [[0.1, 0], [0.13, 0.09], [0.05, 0.22]], 6);
  c.mb.quad([s + 0.11, y + 0.08, -0.27], [s + 0.24, y + 0.19, -0.27], [s + 0.24, y + 0.21, -0.27], [s + 0.1, y + 0.13, -0.27]);
  solid(c, [200, 150, 96]);
  for (let k = 0; k < 4; k++) if (s + 0.34 + k * 0.08 < c.L - 0.08) round(c, s + 0.34 + k * 0.08, -0.14, 0.026, y, y + 0.09, 5, 0.032);
  if (c.L > 1.7) jars(c, y, c.L * 0.62, c.L - 0.08, -0.14);
};

const degchis = (c, y) => along(c, 0.12, c.L - 0.1, 0.3, 0.4, (s, d) => {
  const r = d / 2;
  if (c.rng.chance(0.3)) {
    solid(c, STEEL);
    for (let k = 0; k < 3; k++) round(c, s + r, -0.24, r * 0.6, y + k * 0.028, y + k * 0.028 + 0.018, 6);
    return;
  }
  const brass = c.rng.chance(0.35);
  solid(c, brass ? [255, 255, 255] : STEEL, brass ? 'brass' : 'flat');
  round(c, s + r, -0.24, r * 0.82, y, y + 0.17, 6, r * 0.92);
  lathe(c, s + r, -0.24, y + 0.17, [[r * 0.96, 0], [0.02, 0.085]], 6);
}, 0.18);

const sewing = (c, y) => {
  const s = c.L * c.rng.range(0.2, 0.55);
  solid(c, [36, 34, 34]);
  crate(c, s, s + 0.34, y, y + 0.035, -0.34, -0.14);
  crate(c, s + 0.24, s + 0.31, y + 0.035, y + 0.22, -0.27, -0.2);
  crate(c, s + 0.02, s + 0.31, y + 0.17, y + 0.23, -0.27, -0.2);
  crate(c, s + 0.02, s + 0.07, y + 0.08, y + 0.17, -0.26, -0.21);
  solid(c, STEEL);
  lump(c, s + 0.33, y + 0.18, -0.21, 0.035, 0.065);
  if (c.L > 1.8) folds(c, y, Math.min(c.L - 0.45, s + 0.55), c.L - 0.06, -0.12);
};

const cutLengths = (c, y) => along(c, 0.1, c.L - 0.08, 0.3, 0.42, (s, d) => {
  const rgb = c.rng.pick(FABRICS);
  solid(c, rgb, 'cloth');
  crate(c, s, s + d, y, y + 0.07, -0.42, -0.02);
  if (c.rng.chance(0.4)) {
    solid(c, dim(rgb, 0.9), 'cloth'); // an end let fall over the edge of the counter
    panel(c.mb, s + 0.04, s + d - 0.04, y - c.rng.range(0.2, 0.34), y + 0.07, -0.012);
  }
}, 0.1);

const flowerTrays = (c, y) => {
  along(c, 0.08, c.L - 0.08, 0.32, 0.4, (s, d) => {
    const r = d / 2;
    solid(c, [176, 140, 92]);
    round(c, s + r, -0.24, r * 0.75, y, y + 0.05, 6, r);
    solid(c, c.rng.pick([...MARIGOLD, ...MARIGOLD, [236, 232, 214], [190, 36, 50], [84, 122, 54]]), 'flower');
    lathe(c, s + r, -0.24, y + 0.05, [[r * 0.92, 0], [r * 0.6, 0.07], [0.02, 0.11]], 6);
  }, 0.08);
  solid(c, [128, 98, 68], 'bark');
  for (let k = 0; k < 3; k++) lump(c, c.L - 0.14 - k * 0.11, y + 0.19, -0.42, 0.058, 0.07);
};

const bookStacks = (c, y) => along(c, 0.1, c.L - 0.08, 0.2, 0.28, (s, d) => {
  const n = c.rng.int(2, 5);
  for (let k = 0; k < n; k++) {
    solid(c, dim(c.rng.pick(PACKS), c.rng.range(0.7, 1)));
    crate(c, s + 0.008 * (k % 2), s + d - 0.008 * ((k + 1) % 2), y + k * 0.035, y + k * 0.035 + 0.032, -0.3, -0.1 - 0.012 * (k % 2));
  }
}, 0.12);

/** Open sacks on the floor beside the counter: rolled rim, a heap of grain, pulses or chillies. */
function sacks(c, s0, s1) {
  along(c, s0 + 0.03, s1 - 0.02, 0.3, 0.38, (s, d) => {
    const r = d / 2;
    const w = -0.06 - r;
    const h = c.rng.range(0.36, 0.52);
    solid(c, dim(JUTE, c.rng.range(0.82, 1.05)), 'cloth');
    c.mb.cylinder(s + r, w, r * 0.88, c.y0, c.y0 + h, 6, { rTop: r, top: false });
    solid(c, c.rng.pick([[232, 224, 200], [208, 164, 72], [184, 104, 52], [152, 40, 30], [150, 132, 84]]));
    lathe(c, s + r, w, c.y0 + h - 0.015, [[r * 0.98, 0], [r * 0.5, 0.075], [0.02, 0.11]], 6);
  }, 0.04);
  // More full sacks stacked behind them.
  for (let k = 0; k < 2; k++) {
    solid(c, dim(JUTE, 0.9 - 0.12 * k), 'cloth');
    c.mb.box(s0 + 0.04 + 0.03 * k, c.y0 + 0.3 * k, -0.78, s1 - 0.06 - 0.02 * k, c.y0 + 0.3 * k + 0.27, -0.52, ['north', 'bottom']);
  }
}

/** Sloping crates of fruit on trestles instead of a counter. */
function fruitStand(c) {
  c.mb.use('wood_old', [210, 196, 180]);
  c.mb.box(0.02, c.y0, -0.55, c.L - 0.02, c.y0 + 0.4, -0.1, ['north', 'bottom']);
  const bays = Math.max(2, Math.round((c.L - 0.08) / 0.46));
  const w = (c.L - 0.08) / bays;
  const first = c.rng.int(0, 4);
  for (let k = 0; k < bays; k++) {
    const [a, b] = [0.04 + w * k + 0.012, 0.04 + w * (k + 1) - 0.012];
    const [rgb, r] = [[[196, 50, 40], 0.052], [[232, 134, 30], 0.052], [[118, 152, 62], 0.06], [[170, 120, 70], 0.045], [[222, 188, 52], 0.047]][(first + k) % 5];
    c.mb.use('wood_old', [190, 176, 160]);
    c.mb.quad([a, c.y0 + 0.4, -0.04], [b, c.y0 + 0.4, -0.04], [b, c.y0 + 0.68, -0.55], [a, c.y0 + 0.68, -0.55]);
    c.mb.box(a, c.y0 + 0.36, -0.06, b, c.y0 + 0.45, -0.03, ['north', 'bottom']);
    const cols = Math.max(2, Math.floor((b - a) / (2.3 * r)));
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < cols - (i % 2); j++) {
        solid(c, dim(rgb, c.rng.range(0.82, 1.08)));
        lump(c, a + r + (j + (i % 2) / 2) * 2.2 * r, c.y0 + 0.47 + i * 0.075, -0.12 - i * 0.14, r * 1.1);
      }
    }
  }
}

// ---- floor fixtures beside or instead of the counter: (c, s0, s1), standing on y0 between s0 and s1, w within -0.75..-0.05 ------------

/** Upright-ended six-sided roll lying along s: bolsters and bolts of cloth. */
function roll(c, s0, s1, y, w, r) {
  const at = (s, k) => [s, y + r * Math.sin((k * Math.PI) / 3), w + r * Math.cos((k * Math.PI) / 3)];
  for (let k = 0; k < 6; k++) c.mb.quad(at(s0, k + 1), at(s1, k + 1), at(s1, k), at(s0, k));
  for (let k = 1; k < 5; k++) {
    c.mb.face(at(s0, 0), at(s0, k), at(s0, k + 1));
    c.mb.face(at(s1, 0), at(s1, k + 1), at(s1, k));
  }
}

/** Table or bench: a board on four thin legs. */
function table(c, s0, s1, h, w0, w1, mat = 'wood_old', rgb = [190, 174, 156]) {
  c.mb.use(mat, rgb);
  c.mb.box(s0, c.y0 + h - 0.04, w0, s1, c.y0 + h, w1);
  for (const s of [s0 + 0.03, s1 - 0.07]) for (const w of [w0 + 0.03, w1 - 0.07]) block(c.mb, s, s + 0.04, c.y0, c.y0 + h - 0.04, w, w + 0.04, ['top', 'bottom']);
}

/** Masonry hearth with a dark fire mouth; returns the height of its top. */
function hearth(c, s0, s1) {
  const y = c.y0 + 0.6;
  c.mb.use('plaster_stained', [172, 116, 90]);
  block(c.mb, s0 + 0.05, s1 - 0.05, c.y0, y, -0.62, -0.2, ['north', 'bottom']);
  solid(c, [34, 26, 22], 'flat', 0.6);
  const m = (s0 + s1) / 2;
  panel(c.mb, m - 0.13, m + 0.13, c.y0 + 0.08, c.y0 + 0.32, -0.196);
  solid(c, [226, 120, 40], 'lamp'); // embers
  panel(c.mb, m - 0.08, m + 0.08, c.y0 + 0.09, c.y0 + 0.13, -0.192);
  return y;
}

/** Big kettle on the hearth and a customers' bench in front of it. */
function teaStove(c, s0, s1) {
  const y = hearth(c, s0, s1);
  const m = (s0 + s1) / 2;
  solid(c, STEEL);
  lathe(c, m, -0.41, y, [[0.11, 0], [0.16, 0.12], [0.06, 0.27], [0.01, 0.31]], 7);
  c.mb.quad([m + 0.12, y + 0.1, -0.4], [m + 0.27, y + 0.24, -0.4], [m + 0.27, y + 0.27, -0.4], [m + 0.11, y + 0.17, -0.4]);
  table(c, s0 + 0.06, s1 - 0.06, 0.34, -0.17, -0.05);
}

/** Wide shallow frying pan full of syrup sweets over the fire. */
function kadai(c, s0, s1) {
  const y = hearth(c, s0, s1);
  const m = (s0 + s1) / 2;
  const r = Math.min(0.27, (s1 - s0) / 2 - 0.06);
  solid(c, [58, 54, 52]);
  c.mb.cylinder(m, -0.41, r * 0.55, y, y + 0.11, 9, { rTop: r, top: false });
  solid(c, [196, 118, 36]);
  c.mb.cylinder(m, -0.41, r * 0.86, y + 0.05, y + 0.08, 9);
  solid(c, [156, 74, 30]);
  for (let k = 0; k < 4; k++) lump(c, m + r * 0.45 * Math.cos(k * 1.7), y + 0.1, -0.41 + r * 0.45 * Math.sin(k * 1.7), 0.04);
  solid(c, STEEL);
  c.mb.quad([m + 0.06, y + 0.1, -0.39], [m + r + 0.04, y + 0.34, -0.39], [m + r + 0.04, y + 0.37, -0.39], [m + 0.06, y + 0.13, -0.39]);
}

/** Buckets of long-stemmed flowers on the floor. */
function buckets(c, s0, s1) {
  along(c, s0 + 0.04, s1 - 0.03, 0.26, 0.32, (s, d) => {
    const r = d / 2;
    const h = c.rng.range(0.28, 0.4);
    const w = -0.08 - r - c.rng.range(0, 0.18);
    solid(c, c.rng.pick([STEEL, ...TUB]), 'plastic');
    c.mb.cylinder(s + r, w, r * 0.7, c.y0, c.y0 + h, 7, { rTop: r * 0.95, top: false });
    const bloom = c.rng.pick([[190, 36, 50], [236, 232, 214], [224, 110, 150], ...MARIGOLD]);
    for (let k = 0; k < 5; k++) {
      const x = s + r + r * 0.65 * Math.cos(k * 1.26);
      const z = w + r * 0.55 * Math.sin(k * 1.26);
      const y = c.y0 + h + c.rng.range(0.1, 0.3);
      solid(c, [74, 112, 50]);
      panel(c.mb, x - 0.008, x + 0.008, c.y0 + h - 0.05, y, z);
      solid(c, bloom, 'flower');
      lump(c, x, y, z, 0.046);
    }
  }, 0.04);
}

/** Vessels stacked mouth to foot on the floor, smaller ones upward. */
function potStacks(c, s0, s1) {
  along(c, s0 + 0.04, s1 - 0.03, 0.34, 0.42, (s, d) => {
    const brass = c.rng.chance(0.45);
    const w = -0.08 - d / 2;
    let y = c.y0;
    for (let k = 0, r = d / 2; k < 4 && y < c.y0 + 0.78; k++, r *= 0.8) {
      solid(c, brass ? [255, 255, 255] : STEEL, brass ? 'brass' : 'flat');
      lathe(c, s + d / 2, w, y, [[r * 0.6, 0], [r, r * 0.55], [r * 0.82, r * 1.05], [r * 0.5, r * 1.15], [r * 0.62, r * 1.3]], 5);
      y += r * 1.28;
    }
  }, 0.02);
}

/** Treadle sewing machine at the door, a stool behind it. */
function treadle(c, s0, s1) {
  const m = (s0 + s1) / 2;
  const y = c.y0 + 0.74;
  table(c, m - 0.33, m + 0.33, 0.74, -0.5, -0.14, 'wood_old', [150, 108, 76]);
  solid(c, [30, 30, 32]);
  crate(c, m + 0.1, m + 0.18, y, y + 0.2, -0.36, -0.28);
  crate(c, m - 0.17, m + 0.18, y + 0.15, y + 0.22, -0.36, -0.28);
  crate(c, m - 0.17, m - 0.11, y + 0.04, y + 0.15, -0.35, -0.29);
  panel(c.mb, m - 0.2, m + 0.2, c.y0 + 0.1, c.y0 + 0.13, -0.17); // treadle bar
  panel(c.mb, m - 0.01, m + 0.01, c.y0 + 0.13, y - 0.04, -0.17);
  solid(c, c.rng.pick(FABRICS), 'cloth');
  c.mb.quad([m - 0.28, y - 0.3, -0.13], [m - 0.04, y - 0.36, -0.13], [m - 0.06, y + 0.012, -0.14], [m - 0.3, y + 0.012, -0.14]);
  table(c, m - 0.15, m + 0.15, 0.46, -0.76, -0.56);
}

/** Eating place behind the counter's end: table with plates and tumblers, a bench on the street side. */
function dining(c, s0, s1) {
  const [a, b] = [s0 + 0.08, s1 - 0.08];
  table(c, a, b, 0.74, -0.74, -0.36, 'stone_marble', [206, 204, 196]);
  table(c, a, b, 0.44, -0.24, -0.08);
  along(c, a + 0.04, b - 0.04, 0.2, 0.24, (s, d) => {
    solid(c, STEEL);
    round(c, s + d / 2, -0.52, d / 2, c.y0 + 0.74, c.y0 + 0.755, 7);
    round(c, s + d / 2 + 0.06, -0.66, 0.028, c.y0 + 0.74, c.y0 + 0.85, 5, 0.034);
  }, 0.08);
}

/** Tilted rack of exercise books, plain covers. */
function rack(c, s0, s1) {
  const [a, b] = [s0 + 0.06, s1 - 0.06];
  solid(c, [96, 76, 60]);
  for (const s of [a, b - 0.03]) block(c.mb, s, s + 0.03, c.y0, c.y0 + 1.08, -0.4, -0.36, ['bottom']);
  for (let k = 0; k < 4; k++) {
    const y = c.y0 + 0.14 + k * 0.23;
    const w = -0.08 - k * 0.085;
    solid(c, [96, 76, 60]);
    block(c.mb, a, b, y - 0.02, y, w - 0.08, w + 0.01);
    along(c, a + 0.04, b - 0.04, 0.12, 0.17, (s, d) => {
      solid(c, dim(c.rng.pick(PACKS), c.rng.range(0.7, 1)));
      c.mb.quad([s, y, w], [s + d, y, w], [s + d, y + 0.19, w - 0.07], [s, y + 0.19, w - 0.07]);
    }, 0.025);
  }
}

/** The cloth merchant's low white mattress with bolsters, lengths spread on it and bolts beside them. */
function gaddi(c) {
  const y = c.y0 + 0.4;
  c.mb.use('wood_old', [170, 140, 112]);
  block(c.mb, 0.02, c.L - 0.02, c.y0, y - 0.09, -0.7, -0.17, ['north', 'bottom', 'top']);
  solid(c, [232, 228, 214], 'cloth');
  block(c.mb, 0.02, c.L - 0.02, y - 0.09, y, -0.72, -0.14, ['north', 'bottom']);
  along(c, 0.08, c.L - 0.06, 0.5, 0.62, (s, d) => {
    solid(c, c.rng.pick([[236, 234, 226], [214, 200, 172]]), 'cloth');
    roll(c, s, s + d, y + 0.11, -0.6, 0.11);
  }, 0.05);
  along(c, 0.06, c.L - 0.06, 0.24, 0.34, (s, d) => {
    const rgb = c.rng.pick(FABRICS);
    solid(c, rgb, 'cloth');
    if (c.rng.chance(0.5)) {
      for (let k = 0; k < 2; k++) roll(c, s, s + d, y + 0.05 + k * 0.095, -0.3 - 0.03 * k, 0.05);
    } else {
      block(c.mb, s, s + d, y, y + 0.02, -0.45, -0.135);
      panel(c.mb, s + 0.02, s + d - 0.02, y - c.rng.range(0.14, 0.34), y + 0.02, -0.132);
    }
  }, 0.07);
}

/** Beam balance with two brass pans on the grocer's counter. */
function balance(c, s, y) {
  solid(c, [70, 66, 62]);
  panel(c.mb, s - 0.01, s + 0.01, y, y + 0.32, -0.2);
  panel(c.mb, s - 0.17, s + 0.17, y + 0.3, y + 0.32, -0.198);
  for (const side of [-1, 1]) {
    solid(c, [70, 66, 62]);
    panel(c.mb, s + side * 0.16 - 0.004, s + side * 0.16 + 0.004, y + 0.08, y + 0.3, -0.197);
    solid(c, [255, 255, 255], 'brass');
    c.mb.cylinder(s + side * 0.16, -0.2, 0.05, y + 0.05, y + 0.08, 7, { rTop: 0.1 });
  }
}

// ---- walls and finish ----------------------------------------------------------------------------------------------------

const along3 = (s, y, w) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, s, y, w, 1];
/** Frame of a side wall: s' runs along the wall (w = -s' on the left, w = s' on the right), w' out of it into the shop. */
const LEFT = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
const right = (L) => [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, L, 0, 0, 1];

/** Shelves along both cheeks, above everything that stands on the floor or counter: they are what shows the depth of the shop. */
function sideWalls(c, shop, top, d) {
  if (c.L < 1.7) return;
  const [from, to] = [0.25, d - 0.28];
  for (const [matrix, a, b] of [[LEFT, from, to], [right(c.L), -to, -from]]) {
    c.mb.at(matrix, () => {
      for (let k = 0; k < 2; k++) {
        const y = c.y0 + 1.25 + k * 0.38;
        if (y > top - 0.34) break;
        c.mb.use('wood_old', [214, 202, 190], 0.75);
        block(c.mb, a, b, y - 0.025, y, 0, 0.26, ['north']);
        shop.shelf[(k + 1) % shop.shelf.length](c, y, a + 0.01, b - 0.01, 0.275);
      }
    });
  }
}

/**
 * shelf     what stands on the boards of the back and side walls, one kind per board in turn
 * hang      what hangs under the shutter box
 * base      'counter' | 'showcase' | 'sacks' (counter and open sacks) | 'fruit'
 * top       what lies on the counter, drawn in a frame that starts at the counter's own end
 * aside     floor fixture that takes over one end of a wide shop, the counter the rest
 * divide    spacing of uprights that split the back shelves into pigeonholes
 */
const SHOPS = {
  grocery: { shelf: [tins, packets, jars], hang: strips, base: 'counter', aside: sacks, top: (c, y) => {
    if (c.L > 1.2) balance(c, 0.29, y);
    jars(c, y, c.L > 1.2 ? 0.55 : 0.08, c.L - 0.08, -0.14);
  } },
  tea: { shelf: [jars, packets], hang: strips, base: 'counter', aside: teaStove, top: kettleAndGlasses },
  sweets: { shelf: [tins, jars], base: 'showcase', aside: kadai, inside: sweetTrays, top: (c, y) => sweetTrays(c, y, 0.1, c.L - 0.1, -0.1) },
  medicine: { shelf: [medicines], divide: 0.34, base: 'showcase', inside: medicines, top: (c, y) => jars(c, y, c.L * 0.6, c.L - 0.08, -0.2) },
  cloth: { shelf: [folds], divide: 0.6, hang: drapes, base: 'gaddi' },
  flowers: { shelf: [baskets], hang: garlands, base: 'counter', aside: buckets, top: flowerTrays },
  utensils: { shelf: [pots], hang: pans, base: 'counter', aside: potStacks, top: (c, y) => pots(c, y, 0.1, c.L - 0.1, -0.1) },
  tailor: { shelf: [folds], hang: shirts, base: 'counter', aside: treadle, top: (c, y) => cutLengths(c, y) },
  eatery: { shelf: [jars, tins], base: 'counter', aside: dining, top: degchis },
  fruit: { shelf: [baskets], hang: bananas, base: 'fruit' },
  books: { shelf: [books], base: 'counter', aside: rack, top: bookStacks },
};

export const SHOP_KINDS = Object.freeze(Object.keys(SHOPS));

/** Fills the niche of core frame `c` (drawPart) under the height `top` of the shutter box, `d` deep. */
export function stock(c, kind, top, d) {
  const shop = SHOPS[kind] ?? SHOPS.grocery;
  const { L, y0, y1, look, rng } = c;
  c.face = rng.pick(COUNTERS[look.old ? 'old' : 'modern']);

  // Shelves on the back wall, between uprights that divide a wide shop.
  const rows = Math.max(1, Math.floor((y1 - y0 - (y1 - top) - 1.0) / 0.38));
  const units = Math.max(1, Math.round(L / 1.5));
  for (let k = 0; k < rows; k++) {
    const y = y0 + 0.95 + k * 0.38;
    c.mb.use('wood_old', [220, 210, 200], 0.7);
    block(c.mb, 0.03, L - 0.03, y - 0.025, y, -d, -d + 0.26, ['north', 'east', 'west', 'bottom']);
    for (let u = 0; k < 2 && u < units; u++) shop.shelf[(k + u) % shop.shelf.length](c, y, 0.06 + (L * u) / units, (L * (u + 1)) / units - 0.04, -d + 0.275);
  }
  c.mb.use('wood_old', [200, 188, 176], 0.6);
  for (let u = 1; u < units; u++) block(c.mb, (L * u) / units - 0.02, (L * u) / units + 0.005, y0 + 0.8, top, -d, -d + 0.27, ['north', 'bottom', 'top']);

  if (shop.divide) {
    c.mb.use('wood_old', [200, 188, 176], 0.65);
    const n = Math.round((L - 0.06) / shop.divide);
    for (let k = 1; k < n; k++) panel(c.mb, 0.02 + ((L - 0.06) * k) / n, 0.045 + ((L - 0.06) * k) / n, y0 + 0.925, y0 + 0.75 + rows * 0.38, -d + 0.262);
  }
  sideWalls(c, shop, top, d);

  // A stone threshold, then the counter set back from it; a tube light under the ceiling.
  c.mb.use(look.old ? 'wood_old' : 'stone_marble', look.old ? [150, 128, 110] : [168, 162, 152]);
  c.mb.box(0, y0, -0.12, L, y0 + 0.045, -0.012, ['north', 'bottom']);
  solid(c, [236, 244, 255], 'lamp');
  block(c.mb, L * 0.3, L * 0.7, top - 0.06, top - 0.025, -0.56, -0.52);

  if (shop.hang) shop.hang(c, top);

  if (shop.base === 'fruit') return fruitStand(c);
  if (shop.base === 'gaddi') return gaddi(c);

  let [s0, s1] = [0, L];
  if (shop.aside && L >= 1.9) {
    const open = Math.min(1.1, Math.max(0.75, L * 0.42));
    const left = rng.chance(0.5);
    [s0, s1] = left ? [open, L] : [0, L - open];
    shop.aside(c, left ? 0 : s1, left ? s0 : L);
  }
  c.mb.at(along3(0, 0, -RECESS), () => (shop.base === 'showcase' ? showcase(c, s0, s1, shop.inside) : counter(c, s0, s1)));
  c.mb.at(along3(s0, 0, -RECESS), () => shop.top({ ...c, L: s1 - s0 }, y0 + 0.84, 0, s1 - s0));
}
