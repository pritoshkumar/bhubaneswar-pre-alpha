// Small repeated things on and around houses, drawn as instances. Local frame: x along the wall, y up, z out of the wall.
import { MeshBuilder } from '../shared/mesh.js';
import { Rng } from '../shared/rng.js';
import { flatBar, panel } from './details/core.js';
import { HEDGE } from './style.js';

const mesh = (draw) => () => {
  const mb = new MeshBuilder();
  draw(mb);
  return mb.build();
};

/** Moulded plastic tank, about 1000 litres, ribbed, with a lid. White in the mesh, coloured by the instance tint. */
const tank = (segments, ribs) => mesh((mb) => {
  mb.use('plastic');
  const wall = ribs ? [[0.5, 0], [0.53, 0.06], [0.53, 0.3], [0.505, 0.33], [0.53, 0.36], [0.53, 0.6], [0.505, 0.63], [0.53, 0.66], [0.53, 0.9]] : [[0.52, 0], [0.53, 0.9]];
  mb.lathe(0, 0, [...wall, [0.44, 1.02], [0.24, 1.08], [0.24, 1.15], [0, 1.16]], segments);
  if (!ribs) return;
  mb.use('plastic', [196, 192, 182]);
  mb.tube([[0.5, 0.08, 0], [0.72, 0.08, 0], [0.72, -0.1, 0]], 0.022, 5);
});

/** The same tank as a dark or pale dot on the skyline. */
const tankFar = mesh((mb) => mb.use('plastic').lathe(0, 0, [[0.52, 0], [0.52, 0.95], [0, 1.1]], 5));

const bars = (fine) => mesh((mb) => {
  mb.use('metal_rust', [226, 214, 206]);
  const lean = [[-0.075, -0.075, -0.02, -0.03], [0.075, -0.075, 0.03, -0.01], [0.075, 0.075, 0.01, 0.03], [-0.075, 0.075, -0.03, 0.015]];
  for (const [x, z, dx, dz] of lean) {
    if (fine) mb.tube([[x, 0.1, z], [x + dx, 1, z + dz]], 0.009, 3, { caps: false });
    else flatBar(mb, [x, z], [0.8, 0.6], 0.02, 0.1, 1);
  }
  // Binding wire: a hoop of four flat strips, to be seen from inside and outside.
  if (fine) for (const y of [0.32, 0.55]) for (const [a, b] of [[[-0.09, 0.09], [0.09, 0.09]], [[0.09, 0.09], [0.09, -0.09]], [[0.09, -0.09], [-0.09, -0.09]], [[-0.09, -0.09], [-0.09, 0.09]]]) {
    const q = [[a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + 0.012, b[1]], [a[0], y + 0.012, a[1]]];
    mb.quad(...q).quad(q[1], q[0], q[3], q[2]);
  }
  mb.use('concrete', [226, 222, 214]).box(-0.12, 0, -0.12, 0.12, 0.16, 0.12, ['bottom']);
});

const airConditioner = mesh((mb) => {
  mb.use('metal_paint', [226, 224, 214]).box(-0.4, 0, 0.07, 0.4, 0.56, 0.35); // hangs overhead: its underside shows
  mb.use('metal_paint', [120, 122, 120]);
  const c = [-0.1, 0.28];
  for (let k = 0; k < 10; k++) {
    const [a, b] = [(k / 10) * 2 * Math.PI, ((k + 1) / 10) * 2 * Math.PI];
    mb.face([c[0], c[1], 0.356], [c[0] + 0.22 * Math.cos(a), c[1] + 0.22 * Math.sin(a), 0.356], [c[0] + 0.22 * Math.cos(b), c[1] + 0.22 * Math.sin(b), 0.356]);
  }
  mb.use('metal_rust').box(-0.34, -0.06, 0, -0.3, 0, 0.35, ['north']).box(0.3, -0.06, 0, 0.34, 0, 0.35, ['north']);
  mb.use('plastic', [206, 202, 190]).tube([[0.42, 0.16, 0.1], [0.47, 0.1, 0.03], [0.47, -0.7, 0.03]], 0.016, 4);
});

const dish = mesh((mb) => {
  mb.use('metal_rust').box(-0.015, 0, -0.015, 0.015, 0.45, 0.015, ['bottom']);
  // Shallow bowl turned up to the south; drawn from both sides.
  const rim = Array.from({ length: 11 }, (_, k) => {
    const t = (k / 10) * 2 * Math.PI;
    return [0.33 * Math.cos(t), 0.55 + 0.29 * Math.sin(t), 0.12 - 0.16 * Math.sin(t)];
  });
  const mid = [0, 0.53, 0.02];
  mb.use('metal_paint', [214, 212, 206]);
  for (let k = 0; k < 10; k++) mb.face(mid, rim[k], rim[k + 1]);
  mb.use('metal_paint', [150, 150, 148]);
  for (let k = 0; k < 10; k++) mb.face(mid, rim[k + 1], rim[k]);
  mb.tube([[0, 0.3, 0.12], [0, 0.42, 0.36]], 0.012, 3);
});

const meter = mesh((mb) => {
  mb.use('metal_paint', [176, 178, 172]).box(-0.13, 0, 0, 0.13, 0.4, 0.13, ['north']);
  mb.use('glass_dark');
  panel(mb, -0.07, 0.07, 0.2, 0.33, 0.134);
  mb.use('plastic', [60, 60, 60]).box(-0.05, -0.12, 0, 0.05, 0, 0.05, ['north', 'top']);
});

/** Two iron posts, two lines and the day's washing; saris are long, towels are checked red. */
const washing = mesh((mb) => {
  const r = new Rng(11);
  mb.use('metal_rust');
  for (const x of [-1.45, 1.45]) mb.box(x - 0.02, 0, -0.02, x + 0.02, 1.75, 0.02, ['bottom']);
  for (const z of [-0.12, 0.12]) mb.tube([[-1.45, 1.72, z], [0, 1.64, z], [1.45, 1.72, z]], 0.006, 3);
  const cloths = [[176, 62, 58], [226, 190, 84], [232, 230, 222], [66, 110, 150], [150, 70, 110], [92, 132, 92], [206, 120, 70]];
  for (const z of [-0.12, 0.12]) {
    for (let x = -1.3; x < 1.0; ) {
      const w = r.range(0.35, 0.8);
      const drop = r.range(0.55, 1.15);
      const rgb = r.pick(cloths);
      const sag = 1.7 - 0.05 * (1 - Math.abs(x) / 1.45);
      const p = [[x, sag - drop, z + 0.03], [x + w, sag - drop * 0.96, z - 0.02], [x + w, sag, z], [x, sag, z]];
      mb.use('cloth', rgb).quad(...p);
      mb.use('cloth', rgb.map((v) => v * 0.8)).quad(p[1], p[0], p[3], p[2]);
      x += w + r.range(0.06, 0.4);
    }
  }
});

/** Tulsi plinth: a small limewashed masonry pedestal with the plant in its bowl. */
const tulsi = mesh((mb) => {
  const r = new Rng(5);
  const step = (half, y0, y1, mat, rgb) => mb.use(mat, rgb).box(-half, y0, -half, half, y1, half, ['bottom']);
  step(0.33, -0.15, 0.14, 'red_oxide', [235, 225, 220]);
  step(0.23, 0.14, 0.62, 'limewash_stone', [255, 250, 240]);
  step(0.29, 0.62, 0.69, 'plaster_paint', [198, 92, 60]);
  step(0.26, 0.69, 0.8, 'limewash_stone', [255, 250, 240]);
  // A small arched niche for the evening lamp.
  mb.use('flat', [70, 52, 44]);
  panel(mb, -0.07, 0.07, 0.3, 0.46, 0.235);
  mb.use('garden_soil').quad([-0.2, 0.805, 0.2], [0.2, 0.805, 0.2], [0.2, 0.805, -0.2], [-0.2, 0.805, -0.2]);
  for (let k = 0; k < 30; k++) {
    const [a, d, y] = [r.range(0, 6.28), r.range(0.02, 0.2), r.range(0.86, 1.32)];
    const [x, z] = [d * Math.cos(a), d * Math.sin(a)];
    const t = r.range(0, 6.28);
    const [u, v] = [[0.055 * Math.cos(t), 0.02, 0.055 * Math.sin(t)], [-0.03 * Math.sin(t), 0.05, 0.03 * Math.cos(t)]];
    mb.use('flat', r.pick([[74, 98, 46], [88, 112, 54], [62, 84, 44]]));
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [0, 1, 2].map((c) => [x, y, z][c] + u[c] * i + v[c] * j));
    mb.quad(...q).quad(q[1], q[0], q[3], q[2]);
  }
});

/** Toran over a door: mango leaves and marigolds on a string, hung for a festival and left until it withers. */
const toran = mesh((mb) => {
  const r = new Rng(3);
  const sag = (x) => 0.02 - 0.07 * Math.cos((x / 0.52) * (Math.PI / 2));
  for (let k = 0; k < 13; k++) {
    const x = -0.5 + k / 12;
    const y = sag(x);
    if (k % 2) {
      mb.use('flat', r.pick([[92, 104, 52], [112, 108, 58], [78, 92, 48]]));
      const [w, l] = [0.022, r.range(0.1, 0.14)];
      mb.quad([x - w * 0.4, y - l * 0.5, 0.012], [x, y - l, 0.016], [x + w, y - l * 0.45, 0.012], [x, y, 0.008]);
    } else {
      mb.use('flower', r.pick([[226, 142, 40], [214, 118, 34], [232, 176, 62]]));
      mb.box(x - 0.024, y - 0.045, 0, x + 0.024, y + 0.003, 0.03, ['north', 'top']);
    }
  }
});

const LEAF = [92, 118, 52];
/**
 * Leaves for 0.3 m of a hedge: cards over both faces and the top of the body that plots.js draws. x along the hedge, z across it, the
 * middle of its foot at the origin. All cards of a side are lit as one soft volume.
 */
const hedge = (sides, tops, size) => mesh((mb) => {
  const r = new Rng(23);
  const unit = (v) => v.map((c) => c / Math.hypot(...v));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const card = (at, out, loose) => {
    const n = unit(out.map((c) => c + r.range(-loose, loose)));
    const roll = unit([r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)]);
    const e = unit(cross(roll, n));
    const f = cross(n, e);
    const half = (size * r.range(0.88, 1.1)) / 2;
    const lit = unit(out.map((c, i) => c + 0.5 * n[i]));
    const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) =>
      mb.vertex(...at.map((c, i) => c + (e[i] * s + f[i] * t) * half), ...lit, (s + 1) / 2, (t + 1) / 2));
    mb.tri(ids[0], ids[1], ids[2]).tri(ids[0], ids[2], ids[3]);
  };
  mb.texture = 'leaf:herb';
  for (const side of [-1, 1]) {
    for (let k = 0; k < sides; k++) {
      const y = (k + 0.55) / sides;
      mb.use('foliage', LEAF, 0.5 + 0.5 * y);
      card([r.range(-0.17, 0.17), HEDGE.h * y * 0.93, side * (HEDGE.t / 2 - 0.02 - 0.1 * y ** 4)], [0, 0.25 + 0.5 * y, side], 0.42);
    }
  }
  mb.use('foliage', LEAF);
  for (let k = 0; k < tops; k++) card([r.range(-0.15, 0.15), HEDGE.h * r.range(0.96, 1.05), HEDGE.t * ((k + 0.5) / tops - 0.5) * 0.85], [0, 1, 0], 0.55);
});

const bulb = mesh((mb) => {
  mb.use('plastic', [226, 222, 210]).box(-0.05, -0.05, 0, 0.05, 0.05, 0.05, ['north']);
  mb.use('lamp', [255, 244, 220]).ellipsoid(0, -0.02, 0.1, 0.04, 0.05, 0.04, 6, 4);
});

const tube = mesh((mb) => {
  mb.use('metal_paint', [214, 212, 204]).box(-0.62, 0.02, 0, 0.62, 0.06, 0.05, ['north']);
  mb.use('lamp', [236, 244, 255]).box(-0.58, -0.015, 0.01, 0.58, 0.018, 0.045, ['north', 'top']);
});

const near = (build, maxDist = 90, castShadow = true) => ({ castShadow, lods: [{ maxDist, build }] });

export const archetypes = {
  arch_tank: { castShadow: true, lods: [{ maxDist: 45, build: tank(12, true) }, { maxDist: 110, build: tank(7, false) }, { maxDist: Infinity, build: tankFar }] },
  arch_bars: { castShadow: true, lods: [{ maxDist: 40, build: bars(true) }, { maxDist: 130, build: bars(false) }] },
  arch_ac: near(airConditioner),
  arch_dish: near(dish, 110),
  arch_meter: near(meter, 40, false),
  arch_washing: near(washing, 120),
  arch_hedge: { castShadow: false, sway: 0.012, lods: [{ maxDist: 40, build: hedge(7, 6, 0.32) }, { maxDist: Infinity, build: hedge(3, 2, 0.6) }] }, // the body throws the shadow
  arch_tulsi: near(tulsi, 90),
  arch_toran: near(toran, 40, false),
  arch_bulb: near(bulb, 60, false),
  arch_tube: near(tube, 70, false),
};
