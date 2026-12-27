// Four-wheeled push carts (thela) and what is sold from them, and the sugar-cane press. MODELLED; no names, no writing.
// The seller stands at +z (wall side) or at the handle end, customers at -z.
import { ball, bar, basket, bucket, hang, heap, jar, mound, move, packetStrips, pole, pose, sack, sackDown, shade, sheet, speckle, standIn, tarp, vessel, wheel } from '../parts.js';
import { model } from './define.js';

const FRAME = [96, 104, 112];
const LEAF = [92, 132, 62];

/** Deck on angle-iron legs over four cycle wheels. Returns the deck height. */
function thela(b, d, { L = 1.85, W = 1.05, H = 0.84, rim = 0.09, paint = [58, 104, 150], handle = 1 } = {}) {
  const R = 0.33;
  const wx = L / 2 - 0.36;
  const wz = W / 2 - 0.06;
  for (const x of [-wx, wx]) for (const z of [-wz, wz]) b.at(move(x, R, z, Math.PI / 2), () => wheel(b, R, { detail: d, spokes: 12 }));
  b.use('metal_paint', FRAME);
  for (const x of [-wx, wx]) {
    b.tube([[x, R, -wz], [x, R, wz]], 0.014, d ? 3 : 5, { caps: false });
    for (const z of [-wz + 0.09, wz - 0.09]) {
      bar(b, [x - 0.02, R, z], [x - 0.02, H - 0.06, z], 0.035, 0.035, { up: [0, 0, 1], open: true });
      if (!d) for (const s of [-1, 1]) bar(b, [x, R, z], [x + s * 0.3, H - 0.06, z], 0.025, 0.02, { open: true });
    }
  }
  for (const z of [-wz + 0.09, wz - 0.09]) bar(b, [-L / 2 + 0.04, H - 0.05, z], [L / 2 - 0.04, H - 0.05, z], 0.045, 0.045, { open: Boolean(d) });
  if (!d) for (const x of [-L / 2 + 0.06, 0, L / 2 - 0.06]) bar(b, [x, H - 0.05, -W / 2 + 0.03], [x, H - 0.05, W / 2 - 0.03], 0.04, 0.04);
  // Handle bar at one end.
  const hx = (handle * L) / 2;
  b.tube([[hx - handle * 0.08, H - 0.06, -W / 2 + 0.14], [hx + handle * 0.26, H + 0.08, -W / 2 + 0.16], [hx + handle * 0.3, H + 0.09, 0], [hx + handle * 0.26, H + 0.08, W / 2 - 0.16], [hx - handle * 0.08, H - 0.06, W / 2 - 0.14]], 0.016, d ? 3 : 5, { caps: false });
  b.use('wood_old', [236, 226, 210]);
  const n = d ? 1 : 6;
  const skipped = !d ? ['bottom'] : rim ? ['north', 'south', 'east', 'west'] : []; // from afar the rim and the edge behind it are one plane
  for (let i = 0; i < n; i++) b.box(-L / 2, H - 0.028, -W / 2 + (W * i) / n, L / 2, H, -W / 2 + (W * (i + 1)) / n - (d ? 0 : 0.007), skipped);
  if (rim) {
    b.use('wood_paint', paint);
    for (const s of [-1, 1]) {
      b.box(-L / 2 - 0.02, H - 0.05, s * (W / 2) - 0.011, L / 2 + 0.02, H + rim, s * (W / 2) + 0.011);
      b.box(s * (L / 2) - 0.011, H - 0.05, -W / 2 + 0.011, s * (L / 2) + 0.011, H + rim, W / 2 - 0.011);
    }
  }
  return H;
}

/** Cart at a distance: bed, goods, awning. */
function farCart(b, { L, W, H = 0.84, paint, goods, gh = 0.14, roof, top = 2 }) {
  standIn(b, [['wood_paint', paint, -L / 2, H - 0.1, -W / 2, L / 2, H + 0.06, W / 2], ['metal_paint', [70, 74, 78], -L / 2 + 0.2, 0, -W / 2 + 0.05, L / 2 - 0.2, H - 0.1, -W / 2 + 0.08], ['metal_paint', [70, 74, 78], -L / 2 + 0.2, 0, W / 2 - 0.08, L / 2 - 0.2, H - 0.1, W / 2 - 0.05],
    ...(goods ? [['flat', goods, -L / 2 + 0.1, H + 0.06, -W / 2 + 0.1, L / 2 - 0.1, H + gh, W / 2 - 0.1]] : [])],
  roof ? [[roof, [-L / 2 - 0.1, top + 0.1, -W / 2 - 0.3], [L / 2 + 0.1, top + 0.1, -W / 2 - 0.3], [L / 2 + 0.1, top, W / 2 + 0.05], [-L / 2 - 0.1, top, W / 2 + 0.05]]] : []);
}

/** Four thin posts and a cloth or tarpaulin roof over a cart. */
function canopy(b, d, L, W, H, top, cloth, seed) {
  b.use('metal_paint', FRAME);
  for (const x of [-L / 2 + 0.03, L / 2 - 0.03]) {
    b.tube([[x, H, -W / 2 + 0.03], [x, top + 0.1, -W / 2 + 0.03]], 0.012, d ? 3 : 4, { caps: false });
    b.tube([[x, H, W / 2 - 0.03], [x, top, W / 2 - 0.03]], 0.012, d ? 3 : 4, { caps: false });
  }
  b.use('cloth', cloth);
  tarp(b, [[-L / 2 - 0.1, top + 0.14, -W / 2 - 0.3], [L / 2 + 0.1, top + 0.14, -W / 2 - 0.3], [L / 2 + 0.1, top + 0.02, W / 2 + 0.05], [-L / 2 - 0.1, top + 0.02, W / 2 + 0.05]], { sag: 0.07, lip: 0.1, seed, detail: d });
}

function bananaHand(b, x, y, z, yaw, rgb) {
  b.at(move(x, y, z, yaw), () => {
    b.use('flat', rgb);
    for (let i = 0; i < 4; i++) {
      const t = (i - 1.5) * 0.26;
      b.tube([[Math.sin(t) * 0.03, 0.05, -0.01], [Math.sin(t) * 0.08, 0.034, -0.09], [Math.sin(t) * 0.11, 0.062, -0.165]], (q) => (q < 1 ? 0.022 - 0.016 * Math.abs(q - 0.4) : 0.004), 3, { caps: false });
    }
    b.use('flat', [96, 84, 46]).boxAt(0, 0.03, 0, 0.05, 0.035, 0.05);
  });
}

function scales(b, d, x, y, z) {
  if (d) return;
  b.use('metal_paint', [44, 92, 142]).boxAt(x, y, z, 0.24, 0.07, 0.2);
  b.use('metal_paint', [184, 186, 186]).lathe(x, z, [[0.05, y + 0.07], [0.05, y + 0.1], [0.15, y + 0.12], [0.16, y + 0.135], [0, y + 0.125]], 10);
}

function fruitCart(b, d, rng) {
  const [L, W] = [1.95, 1.12];
  if (d > 1) return farCart(b, { L, W, paint: [44, 116, 88], goods: [206, 126, 44], roof: [206, 96, 44], top: 2.12 });
  const H = thela(b, d, { L, W, paint: [44, 116, 88] });
  canopy(b, d, L, W, H, 2.12, [206, 96, 44], 31);
  const lots = [
    [-0.72, -0.26, 0.22, 0.17, 0.043, [[178, 34, 34], [196, 60, 44], [206, 120, 60]]], // apples
    [-0.24, -0.27, 0.21, 0.17, 0.042, [[238, 130, 26], [230, 116, 20], [244, 150, 48]]], // oranges
    [0.24, -0.28, 0.19, 0.13, 0.04, [[232, 196, 60], [214, 186, 70]]], // sweet lime
    [0.7, -0.27, 0.21, 0.16, 0.047, [[168, 44, 50], [186, 70, 56]]], // pomegranates
    [0.72, 0.26, 0.2, 0.14, 0.052, [[138, 160, 74], [156, 172, 84]]], // guavas
  ];
  b.use('flat');
  for (const [x, z, R, h, r, c] of lots) heap(b, rng, x, H, z, R, h, r, c, { detail: d });
  const papaya = [[214, 152, 44], [128, 142, 52], [196, 168, 60]];
  if (d) {
    b.use('flat', [222, 186, 58]).boxAt(-0.5, H, 0.24, 0.8, 0.12, 0.4, ['bottom']);
    b.use('flat', papaya[0]).boxAt(0.2, H, 0.26, 0.5, 0.15, 0.36, ['bottom']);
  } else {
    for (let i = 0; i < 7; i++) bananaHand(b, -0.82 + (i % 4) * 0.2 + Math.floor(i / 4) * 0.1, H + Math.floor(i / 4) * 0.055, 0.34 - Math.floor(i / 4) * 0.06, rng.range(-0.25, 0.25), speckle(rng, [226, 190, 58], 0.08));
    b.use('flat');
    for (let i = 0; i < 6; i++) {
      b.rgb = speckle(rng, rng.pick(papaya), 0.06);
      ball(b, 0.06 + (i % 3) * 0.15, H + 0.065 + Math.floor(i / 3) * 0.1, 0.28 + (i % 2) * 0.04, 0.065, 0.065, 0.115, rng.range(-0.2, 0.2), { fine: true, heaped: true });
    }
    // Hanging bunches on the front bar.
    b.use('metal_paint', FRAME).tube([[-L / 2 + 0.03, 1.84, -W / 2 + 0.03], [L / 2 - 0.03, 1.84, -W / 2 + 0.03]], 0.01, 4, { caps: false });
    for (const x of [-0.7, 0.62]) {
      b.use('cloth', [150, 130, 90]).tube([[x, 1.84, -W / 2 + 0.03], [x, 1.7, -W / 2 + 0.03]], 0.005, 3, { caps: false });
      // Their tips towards the seller: customers stand close.
      for (let k = 0; k < 2; k++) b.at(pose(x, 1.7 - k * 0.11, -W / 2 + 0.03, k * 2.4 + 2 + x * 0.3, -1.05), () => bananaHand(b, 0, -0.05, 0.02, 0, speckle(rng, [222, 188, 60], 0.08)));
    }
  }
  scales(b, d, 0.42, H, 0.02);
  if (!d) {
    for (let i = 0; i < 2; i++) b.use('wood_old', [220, 200, 170]).boxAt(-0.35 + i * 0.55, 0.28, 0, 0.46, 0.24, 0.34);
    b.use('plastic', [40, 90, 150]).box(0.86, 1.2, -0.5, 0.93, 1.42, -0.42);
  }
}

function vegetableCart(b, d, rng) {
  const [L, W] = [1.9, 1.1];
  if (d > 1) {
    farCart(b, { L, W, paint: [150, 62, 48], goods: [120, 124, 66] });
    return umbrella(b, d, 0.05, -0.06, 0.84, 2.38, 0.84, [[186, 60, 48], [226, 206, 160]]);
  }
  const H = thela(b, d, { L, W, paint: [150, 62, 48], handle: -1 });
  const lots = [
    [-0.72, -0.28, 0.21, 0.13, 0.039, [[196, 44, 36], [210, 72, 44]]], // tomatoes
    [-0.26, -0.28, 0.22, 0.14, 0.04, [[176, 142, 96], [160, 126, 82]]], // potatoes
    [0.2, -0.28, 0.21, 0.13, 0.039, [[168, 88, 92], [188, 112, 108]]], // onions
    [-0.7, 0.24, 0.2, 0.12, 0.05, [[92, 40, 98], [76, 34, 84], [116, 60, 120]]], // aubergines
  ];
  b.use('flat');
  for (const [x, z, R, h, r, c] of lots) heap(b, rng, x, H, z, R, h, r, c, { detail: d });
  const veg = [[0.66, -0.27, [84, 134, 60], 6, 0.02, 0.2], [-0.2, 0.26, [110, 152, 72], 9, 0.016, 0.15], [0.22, 0.27, [126, 160, 92], 4, 0.034, 0.26]];
  for (const [x, z, c, n, r, l] of veg) {
    b.use('flat', c);
    if (d) {
      b.boxAt(x, H, z, 0.36, 0.1, 0.34, ['bottom']);
      continue;
    }
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < n - k; i++) {
        b.rgb = speckle(rng, c, 0.12);
        const px = x + (i - (n - k - 1) / 2) * r * 2.05;
        const y = H + r + k * r * 1.7;
        b.tube([[px, y, z - l / 2], [px + rng.range(-0.008, 0.008), y + 0.006, z], [px, y, z + l / 2]], (t) => r * (0.15 + 0.88 * Math.sin(Math.PI * t)), 4, { caps: false });
      }
    }
  }
  // Pumpkins and leaf bundles.
  if (d) b.use('flat', LEAF).boxAt(0.7, H, 0.26, 0.36, 0.2, 0.36, ['bottom']);
  else {
    for (const [x, z] of [[0.58, 0.18], [0.82, 0.2], [0.7, 0.4]]) {
      b.use('flat', speckle(rng, [188, 118, 48], 0.08));
      ball(b, x, H + 0.08, z, 0.125, 0.085, 0.125, x, { fine: true, heaped: true });
      b.use('flat', [110, 112, 60]).boxAt(x, H + 0.15, z, 0.025, 0.05, 0.025);
    }
    for (let i = 0; i < 5; i++) {
      const x = -0.42 + i * 0.05;
      b.use('flat', speckle(rng, LEAF, 0.15));
      mound(b, x, H, 0.3 + (i % 2) * 0.12, 0.09, 0.13, 0.13, { rings: 2, segs: 7, seed: i + 40, rough: 0.6, lump: 8 });
    }
  }
  // Wet gunny over the front edge, an umbrella on a bamboo pole.
  b.use('cloth', [150, 128, 92]);
  if (!d) sheet(b, 6, 2, (u, v) => [0.72 - 0.5 * u, H + 0.1 - 0.3 * (1 - v), -W / 2 - 0.024 - 0.01 * Math.sin(u * 14)]);
  umbrella(b, d, 0.05, -0.06, H, 2.38, 0.84, [[186, 60, 48], [226, 206, 160]]);
  scales(b, d, 0.45, H, 0.0);
  if (!d) sackDown(b, -0.35, 0.27, 0, 0.62, 0.24, 0.4, { seed: 5 });
  b.use('wood_old', [210, 196, 180]).box(-0.62, 0.24, -0.4, 0.62, 0.265, 0.4);
}

/** Big striped sunshade on a pole. */
function umbrella(b, d, x, z, y0, y1, r, [c0, c1]) {
  b.use('wood_paint', [198, 168, 114]);
  pole(b, [x, y0 - 0.05, z], [x, y1 + 0.1, z], 0.02, d);
  const n = d > 1 ? 4 : 8;
  b.use('cloth');
  for (let i = 0; i < n; i++) {
    const [a0, a1] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    const at = (a, k, y) => [x + Math.cos(a) * r * k, y, z - Math.sin(a) * r * k];
    const top = [x, y1 + 0.12, z];
    const [p0, p1, q0, q1] = [at(a0, 0.62, y1 + 0.02), at(a1, 0.62, y1 + 0.02), at(a0, 1, y1 - 0.18), at(a1, 1, y1 - 0.18)];
    const [e0, e1] = [at(a0, 1.005, y1 - 0.27), at(a1, 1.005, y1 - 0.27)];
    const c = i % 2 ? c0 : c1;
    b.rgb = c;
    b.face(top, p0, p1);
    b.quad(p0, q0, q1, p1);
    b.quad(q0, e0, e1, q1);
    b.rgb = shade(c, 0.6);
    b.face(top, p1, p0);
    b.quad(p1, q1, q0, p0);
    b.quad(q1, e1, e0, q0);
  }
}

/** Gupchup and chaat cart: glazed box of puffed shells, steel pots wrapped in red cloth. */
function snackCart(b, d, rng) {
  const [L, W] = [1.7, 0.95];
  if (d > 1) return farCart(b, { L, W, paint: [186, 54, 48], goods: [196, 160, 110], gh: 0.45, roof: [178, 44, 46], top: 2.12 });
  const H = thela(b, d, { L, W, paint: [196, 152, 44], rim: 0.04 });
  canopy(b, d, L, W, H, 2.12, [178, 44, 46], 33);
  // Painted skirt boards.
  b.use('wood_paint', [186, 54, 48]).box(-L / 2, H - 0.3, -W / 2 - 0.014, L / 2, H - 0.05, -W / 2);
  if (!d) {
    b.use('wood_paint', [236, 200, 90]);
    for (let i = 0; i < 7; i++) b.at(pose(-0.72 + i * 0.24, H - 0.175, -W / 2 - 0.016, 0, 0, Math.PI / 4), () => b.box(-0.045, -0.045, -0.002, 0.045, 0.045, 0, ['south', 'top', 'bottom', 'east', 'west']));
  }
  // Glass box with the shells.
  const [x0, x1, z0, z1, h] = [-0.78, 0.12, -0.4, 0.06, 0.5];
  b.use('flat');
  heap(b, rng, (x0 + x1) / 2, H + 0.01, (z0 + z1) / 2, 0.2, 0.34, 0.036, [[214, 164, 88], [198, 144, 70], [226, 182, 108]], { detail: d, ex: 1.8, small: true });
  b.use('metal_paint', [184, 186, 188]);
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) bar(b, [x, H, z], [x, H + h, z], 0.02, 0.02, { up: [0, 0, 1], open: true });
    bar(b, [x, H + h, z0], [x, H + h, z1], 0.02);
  }
  for (const z of [z0, z1]) bar(b, [x0, H + h, z], [x1, H + h, z], 0.02);
  // Pots.
  const pots = [[0.34, -0.18, 0.15, 0.26, [120, 128, 84]], [0.64, -0.2, 0.13, 0.22, [150, 90, 60]], [0.5, 0.16, 0.16, 0.24, [206, 190, 150]]];
  for (const [x, z, r, ph, fill] of pots) {
    b.use('cloth', [186, 34, 40]).cylinder(x, z, r * 1.1, H, H + ph * 0.85, d ? 6 : 12, { rTop: r * 0.9, top: false }); // drawn tight: its end is in the pot
    b.use('metal_paint', [190, 192, 194]);
    if (d) b.cylinder(x, z, r, H + ph * 0.8, H + ph, 6);
    else vessel(b, x, H + ph * 0.6, z, [[r * 0.9, 0], [r, ph * 0.3], [r * 1.05, ph * 0.4]], { segs: 12, fill });
  }
  if (!d) {
    for (let i = 0; i < 4; i++) jar(b, -0.66 + i * 0.13, H, 0.3, 0.05, 0.16, [[150, 70, 44], [214, 190, 120], [96, 120, 60], [190, 60, 40]][i]);
    b.use('flat', [150, 164, 92]);
    for (let i = 0; i < 6; i++) b.lathe(0.02 + (i % 2) * 0.004, 0.3, [[0.06, H + i * 0.012], [0.072, H + 0.014 + i * 0.012], [0, H + 0.006 + i * 0.012]], 8);
    bucket(b, 0.1, 0, 0.2, 0.15, 0.27, [44, 96, 150]);
  }
  b.use('lamp', [255, 240, 210]);
  if (d) b.boxAt(-0.3, 1.82, 0, 0.05, 0.12, 0.05);
  else {
    b.cylinder(-0.3, 0, 0.018, 1.82, 1.94, 6);
    b.use('rubber').tube([[-0.3, 1.94, 0], [-0.3, 2.14, 0]], 0.005, 3, { caps: false });
  }
}

/** Sugar-cane press with fly wheel, cane bundle, ice box, glasses. */
function canePress(b, d, rng) {
  const [L, W] = [1.7, 0.95];
  if (d > 1) {
    farCart(b, { L, W, H: 0.72, paint: [36, 108, 70] });
    return standIn(b, [['metal_paint', [172, 44, 40], -0.32, 0.72, -0.3, 0.32, 1.38, 0.25], ['flat', [134, 150, 72], -0.9, 0.1, -0.12, -0.6, 1.9, 0.12]]);
  }
  const H = thela(b, d, { L, W, H: 0.72, paint: [36, 108, 70], rim: 0.02 });
  const red = [172, 44, 40];
  // Cast frame with three rollers.
  b.use('metal_paint', red);
  for (const z of [-0.2, 0.2]) {
    b.box(-0.3, H, z - 0.03, 0.3, H + 0.62, z + 0.03);
    if (!d) b.box(-0.36, H, z - 0.05, 0.36, H + 0.05, z + 0.05);
  }
  b.box(-0.32, H + 0.6, -0.25, 0.32, H + 0.68, 0.25);
  b.use('metal_paint', [176, 178, 180]);
  for (const [x, y] of [[-0.13, 0.24], [0.13, 0.24], [0, 0.44]]) b.tube([[x, H + y, -0.19], [x, H + y, 0.19]], 0.11, d ? 6 : 12);
  b.use('metal_paint', [206, 170, 60]);
  if (!d) for (const s of [-1, 1]) b.box(-0.32, H + 0.1, s * 0.235 - 0.005, 0.32, H + 0.13, s * 0.235 + 0.005);
  // Fly wheel in front of the frame.
  b.at(move(0.02, H + 0.44, -0.36, Math.PI / 2), () => {
    b.use('metal_paint', red);
    const [R, seg] = [0.42, d ? 10 : 20];
    const pts = Array.from({ length: seg + 1 }, (_, i) => [0, Math.sin((i / seg) * Math.PI * 2) * R, Math.cos((i / seg) * Math.PI * 2) * R]);
    b.tube(pts, 0.024, d ? 3 : 6, { caps: false });
    for (let i = 0; i < 3; i++) bar(b, [0, Math.sin(i * 1.047) * R, Math.cos(i * 1.047) * R], [0, -Math.sin(i * 1.047) * R, -Math.cos(i * 1.047) * R], 0.05, 0.02, { up: [1, 0, 0], open: true });
    b.tube([[-0.16, 0, 0], [0.05, 0, 0]], 0.035, d ? 4 : 8);
    if (!d) b.use('wood_old').tube([[0.02, R * 0.72, R * 0.62], [0.16, R * 0.72, R * 0.62]], 0.016, 6);
  });
  b.use('metal_paint', [188, 190, 190]);
  b.box(-0.42, H + 0.02, -0.15, 0.42, H + 0.05, 0.15, ['bottom']);
  if (!d) bucket(b, 0.56, H, -0.1, 0.12, 0.2, [190, 192, 194], { water: false });
  // Canes: a bundle leaning on the frame end and trash below.
  const cane = [[134, 150, 72], [150, 158, 84], [116, 92, 80]];
  if (d) b.use('flat', cane[0]).at(pose(-0.72, 0.1, 0.05, 0, 0, -0.16), () => b.box(-0.14, 0, -0.16, 0.12, 2, 0.16));
  else {
    b.use('flat');
    for (let i = 0; i < 16; i++) {
      const [x, z] = [-0.95 + (i % 4) * 0.05 + rng.range(-0.01, 0.01), -0.14 + Math.floor(i / 4) * 0.075];
      b.rgb = speckle(rng, rng.pick(cane), 0.08);
      b.tube([[x, 0.02, z], [x + 0.36, 1.95 + rng.range(-0.15, 0.2), z + rng.range(-0.06, 0.06)]], 0.017, 4);
    }
    b.use('flat', [196, 186, 132]);
    mound(b, 0.5, 0, 0.26, 0.34, 0.26, 0.16, { rings: 3, segs: 9, seed: 9, rough: 0.9, lump: 9 });
    b.use('plastic', [228, 230, 230]).box(0.42, H, 0.12, 0.8, H + 0.3, 0.42);
    b.use('plastic', [200, 60, 50]).box(0.41, H + 0.3, 0.11, 0.81, H + 0.34, 0.43);
    for (let i = 0; i < 6; i++) b.use('plastic', [214, 222, 220]).cylinder(-0.62 + (i % 3) * 0.085, 0.24 + Math.floor(i / 3) * 0.09, 0.03, H, H + 0.13, 7, { rTop: 0.036 });
    b.use('flat', [170, 190, 80]);
    for (let i = 0; i < 6; i++) ball(b, 0.46 + (i % 3) * 0.07, H + 0.03, -0.33 + Math.floor(i / 3) * 0.06, 0.028);
    b.use('metal_paint', [206, 170, 60]);
    for (let i = 0; i < 4; i++) b.lathe(-0.3 + i * 0.2, -0.27, [[0.032, H + 0.7], [0.024, H + 0.74], [0, H + 0.76]], 7);
  }
}

/** Flat, empty or loaded goods cart parked at the kerb. */
function plainCart(b, d, rng, load) {
  if (d > 1) return farCart(b, { L: 1.95, W: 1.1, paint: [170, 150, 126], goods: load && [186, 164, 128], gh: 0.44 });
  const H = thela(b, d, { L: 1.95, W: 1.1, rim: 0, paint: [120, 100, 80], handle: load ? 1 : -1 });
  if (!load) return;
  const jute = [[186, 158, 116], [208, 202, 186]];
  for (let i = 0; i < 5; i++) sackDown(b, (i > 2 ? -0.3 : -0.6) + (i % 3) * 0.6, H + (i > 2 ? 0.2 : 0), (i % 2) * 0.05, 0.84, 0.22, 0.54, { yaw: Math.PI / 2 + (i % 3) * 0.05, rgb: jute[i % 2], seed: i + 3, detail: d });
}

const CART = { near: 18, mid: 95, far: 260 };
/** The seller stands behind the cart or, where a wall is close, at the end of it. */
const seller = (end) => [{ x: 0, z: 1.0, yaw: 0, clip: 'stand' }, { x: end, z: 0.05, yaw: end > 0 ? Math.PI / 2 : -Math.PI / 2, clip: 'stand' }];
const buyer = (x) => ({ x, z: -1.05, yaw: Math.PI, clip: 'stand' });
const box = (L, W, h) => [[-L / 2 - 0.02, -W / 2 - 0.02, L / 2 + 0.02, W / 2 + 0.02, 0, h]];

export const carts = {
  fruit_cart: model('fruit_cart', fruitCart, { ...CART, solid: box(1.95, 1.12, 1.0), foot: [-1.02, -0.64, 1.3, 0.62], size: [-1.2, -0.92, 1.3, 0.64], spots: [seller(-1.4), [{ ...buyer(-0.3), yields: true }, { x: -1.4, z: 0.05, yaw: -Math.PI / 2, clip: 'stand', aside: true }]] }),
  vegetable_cart: model('vegetable_cart', vegetableCart, { ...CART, solid: box(1.9, 1.1, 0.98), foot: [-1.3, -0.6, 1.0, 0.6], size: [-1.3, -0.92, 1.05, 0.82], spots: [seller(1.4), buyer(0.3)] }),
  snack_cart: model('snack_cart', snackCart, { ...CART, solid: box(1.7, 0.95, 1.35), foot: [-0.9, -0.54, 1.2, 0.52], size: [-1.06, -0.84, 1.2, 0.56], light: [-0.3, 1.86, 0], spots: [seller(-1.3), buyer(-0.4), buyer(0.45)] }),
  cane_press: model('cane_press', canePress, { ...CART, solid: [[-1.0, -0.62, 0.9, 0.5, 0, 1.4]], size: [-1.05, -0.62, 1.2, 0.56], spots: [seller(-1.45), buyer(0.3)] }),
  goods_cart: model('goods_cart', (b, d, rng) => plainCart(b, d, rng, true), { ...CART, solid: box(1.95, 1.1, 1.1), size: [-1.05, -0.6, 1.35, 0.6] }),
  empty_cart: model('empty_cart', (b, d, rng) => plainCart(b, d, rng, false), { ...CART, solid: box(1.95, 1.1, 0.86), size: [-1.35, -0.6, 1.05, 0.6] }),
};
