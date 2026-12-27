// Vehicle geometry: generic Indian street vehicles built from primitives. No makes, no logos; plates are left blank.
//
// Rig frame: origin on the ground under the middle of the vehicle, -z forward, +x right. The driver of a closed vehicle sits on
// the RIGHT (India drives on the left). The near level of detail is in near.js. Every part is modelled around its own pivot. partMatrix() is the one place that turns
// entity.wheel / entity.steer into part transforms; `parent` (a part turns with the fork that holds it) and `ratio` (cranks turn
// slower than wheels) extend the contract's part description.
import { MeshBuilder, mergeMeshes, multiply, rotation } from '../shared/mesh.js';
import * as near from './near.js';
import { FIT, VEHICLES } from './spec.js';

const WHITE = [255, 255, 255];
const DARK = [44, 44, 46];
const CHROME = [196, 198, 200];
const FORWARD = [-1, 0, 0]; // positive wheel angle rolls forward
const UP = [0, 1, 0];
export const VEHICLE_LODS = Object.freeze([28, 85, 260]);

const move = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
/** Local y becomes +x: plan rings [-y, z] become side profiles. */
const SIDEWAYS = rotation(0, 0, 1, -Math.PI / 2);

/** Slab with a side profile [[z, y], ...] between x0 and x1. */
function slab(b, profile, x0, x1) {
  b.at(SIDEWAYS, (q) => q.prism(profile.map(([z, y]) => [-y, z]), x0, x1, { bottom: true }));
}

/** Curved sheet over the width of the vehicle, from z0 to z1, two-sided. */
function canopy(b, z0, z1, half, yEdge, yTop, n) {
  const at = (i) => {
    const u = -1 + (2 * i) / n;
    return [u * half, yEdge + (yTop - yEdge) * (1 - Math.abs(u) ** 2.6)];
  };
  for (let i = 0; i < n; i++) {
    const [a, c] = [at(i), at(i + 1)];
    b.quad([a[0], a[1], z1], [c[0], c[1], z1], [c[0], c[1], z0], [a[0], a[1], z0]);
    b.quad([a[0], a[1] - 0.02, z0], [c[0], c[1] - 0.02, z0], [c[0], c[1] - 0.02, z1], [a[0], a[1] - 0.02, z1]);
  }
}

const seg = (lod, a, b, c) => [a, b, c][lod];

/** Wheel about its own axle (local x axis). */
function wheelMesh(r, width, { spokes = 0, rim = 0.62, lod }) {
  const b = new MeshBuilder();
  const n = seg(lod, 24, 12, 8);
  b.at(SIDEWAYS, () => {
    const w = width / 2;
    const inner = spokes ? r - width * 1.15 : r * rim;
    b.use('rubber', WHITE);
    if (lod === 0) {
      // rounded tread and side walls
      const tyre = [[inner, -0.66], [inner + (r - inner) * 0.5, -1], [r - width * 0.13, -0.86], [r - width * 0.02, -0.45], [r, 0], [r - width * 0.02, 0.45], [r - width * 0.13, 0.86], [inner + (r - inner) * 0.5, 1], [inner, 0.66]];
      b.lathe(0, 0, tyre.map(([q, y]) => [q, y * w]), n);
      if (!spokes) {
        b.use('metal_paint', [168, 168, 170]);
        for (const s of [-1, 1]) {
          const dish = [[inner, 0.66], [inner * 0.97, 0.72], [inner * 0.88, 0.7], [inner * 0.8, 0.46], [inner * 0.42, 0.44], [inner * 0.32, 0.7], [0, 0.74]].map(([q, y]) => [q, s * y * w]);
          b.lathe(0, 0, s > 0 ? dish : [...dish].reverse(), n);
        }
        return;
      }
    } else
    b.lathe(0, 0, lod === 2 ? [[inner, -w], [r, -w * 0.6], [r, w * 0.6], [inner, w]] : [[inner, -w * 0.7], [r * 0.95, -w], [r, -w * 0.4], [r, w * 0.4], [r * 0.95, w], [inner, w * 0.7]], n, { smooth: false });
    if (!spokes || lod === 2) {
      // solid disc wheel, or the far stand-in for spokes
      b.use('metal_paint', spokes ? [120, 120, 122] : [150, 150, 152]);
      if (spokes) b.lathe(0, 0, [[r * 0.12, -0.004], [r * 0.12, 0.004]], n);
      else b.lathe(0, 0, [[0, -w * 0.55], [inner, -w * 0.4]].reverse().map(([x, y]) => [x, -y]), n).lathe(0, 0, [[0, -w * 0.55], [inner, -w * 0.4]], n);
      return;
    }
    b.use('metal_paint', CHROME);
    b.lathe(0, 0, [[inner + 0.004, w * 0.72], [inner - 0.012, w * 0.6], [inner - 0.012, -w * 0.6], [inner + 0.004, -w * 0.72]], n, { smooth: false }); // rim with its flanks
    b.cylinder(0, 0, 0.022, -w * 1.3, w * 1.3, 8, { bottom: true });
    const count = lod === 0 ? spokes : Math.ceil(spokes / 3);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const s = i % 2 ? 1 : -1;
      b.tube([[Math.cos(a) * 0.02, s * w, Math.sin(a) * 0.02], [Math.cos(a) * inner, 0, Math.sin(a) * inner]], lod === 0 ? 0.0018 : 0.004, 3, { caps: false });
    }
  });
  return b.build();
}

const wheel = (name, pivot, r, width, opts = {}) => ({
  name, pivot, axis: FORWARD, drive: 'wheel', parent: opts.parent ?? null, ratio: 1, tint: null, build: (lod = 0) => wheelMesh(r, width, { ...opts, lod }),
});
const fixed = (name, tint, draw) => ({
  name, pivot: [0, 0, 0], axis: UP, drive: 'static', parent: null, ratio: 1, tint,
  build: (lod = 0) => {
    const b = new MeshBuilder();
    draw(b, lod);
    return b.build();
  },
});
/** Fork and handlebar: drawn in rig coordinates, turned about the steering axis through `pivot`. */
const steering = (pivot, rake, tint, draw, name = 'fork') => ({
  name, pivot, axis: [0, Math.cos(rake), Math.sin(rake)], drive: 'steer', parent: null, ratio: 1, tint,
  build: (lod = 0) => {
    const b = new MeshBuilder();
    b.at(move(-pivot[0], -pivot[1], -pivot[2]), () => draw(b, lod));
    return b.build();
  },
});

const seatAt = (id, x, y, z, yaw = 0) => ({ id, pos: [x, y, z], yaw });
const grip = (seat, fit) => [fit.hand[0], seat.pos[1] + fit.hand[1], seat.pos[2] + fit.hand[2]];

const lampOf = (b, x, y, z, r, rgb, back) => b.use('lamp', rgb).ellipsoid(x, y, z, r, r, r * (back ? 0.4 : 0.55), 10, 6);
const plate = (b, y, z, back, yellow) => {
  b.use('metal_paint', yellow ? [236, 196, 60] : [238, 238, 236]);
  if (back) b.quad([-0.13, y, z], [0.13, y, z], [0.13, y + 0.09, z], [-0.13, y + 0.09, z]);
  else b.quad([0.13, y, z], [-0.13, y, z], [-0.13, y + 0.09, z], [0.13, y + 0.09, z]);
};

// ---- three-wheelers with a motor -------------------------------------------------------------------------------

function autoRig() {
  const spec = VEHICLES.auto;
  const front = -spec.size[2] / 2;
  const back = -front;
  const fz = front + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.72, -0.16);
  const g = grip(driver, FIT.handlebar);
  const at = { back, fz, rz, r: spec.wheelR };
  return {
    spec,
    seats: [driver, seatAt('left', -0.29, 0.72, 0.56), seatAt('right', 0.29, 0.72, 0.56)],
    tints: ['paint', 'hood'],
    parts: [
      fixed('body', 'paint', (b, lod) => {
        if (lod === 0) return near.auto.body(b, at);
        b.use('metal_paint', WHITE);
        // rounded apron, narrower at the nose
        b.loft([
          { y: 0.3, ring: [[-0.44, -0.62], [0.44, -0.62], [0.4, -0.9], [0.24, -1.06], [-0.24, -1.06], [-0.4, -0.9]] },
          { y: 0.66, ring: [[-0.5, -0.66], [0.5, -0.66], [0.46, -0.98], [0.26, -1.14], [-0.26, -1.14], [-0.46, -0.98]] },
          { y: 0.98, ring: [[-0.52, -0.78], [0.52, -0.78], [0.48, -0.92], [0.3, -0.98], [-0.3, -0.98], [-0.48, -0.92]] },
        ]);
        b.cap([[-0.52, -0.78], [0.52, -0.78], [0.48, -0.92], [0.3, -0.98], [-0.3, -0.98], [-0.48, -0.92]], [], 0.98);
        for (const s of [-1, 1]) {
          const [a, c] = s < 0 ? [-0.65, -0.6] : [0.6, 0.65];
          slab(b, [[0.3, 0.3], [0.72, 0.3], [0.78, 0.42], [1.18, 0.42], [1.24, 0.3], [back - 0.03, 0.34], [back - 0.03, 0.92], [0.36, 0.92], [0.3, 0.6]], a, c);
        }
        b.box(-0.6, 0.36, back - 0.08, 0.6, 0.92, back - 0.03);
        b.box(-0.14, 0.42, fz - 0.24, 0.14, 0.46, fz + 0.24); // front mudguard
      }),
      fixed('hood', 'hood', (b, lod) => {
        if (lod === 0) return near.auto.hood(b, at);
        b.use('cloth', WHITE);
        canopy(b, -0.82, back - 0.04, 0.63, 1.46, 1.69, seg(lod, 14, 8, 4));
        for (const s of [-1, 1]) b.box(s * 0.63 - 0.008, 0.92, 0.94, s * 0.63 + 0.008, 1.47, back - 0.04);
        b.box(-0.62, 0.92, back - 0.055, 0.62, 1.08, back - 0.04);
        b.box(-0.62, 1.36, back - 0.055, 0.62, 1.52, back - 0.04);
        for (const s of [-1, 1]) b.box(s > 0 ? 0.36 : -0.62, 1.08, back - 0.055, s > 0 ? 0.62 : -0.36, 1.36, back - 0.04);
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) return near.auto.trim(b, at);
        b.use('metal_paint', DARK);
        b.box(-0.6, 0.25, -0.66, 0.6, 0.3, back - 0.08);
        for (const s of [-1, 1]) {
          b.tube([[s * 0.5, 0.98, -0.86], [s * 0.57, 1.46, -0.72]], 0.018, seg(lod, 8, 5, 3));
          b.tube([[s * 0.61, 0.9, 0.36], [s * 0.61, 1.48, 0.36]], 0.016, seg(lod, 8, 5, 3));
        }
        b.box(-0.52, 0.3, -0.03, 0.52, 0.6, 0.0); // partition behind the driver
        b.use('cloth', [52, 50, 54]);
        b.box(-0.42, 0.62, -0.34, 0.42, 0.72, 0.02).box(-0.55, 0.5, 0.36, 0.55, 0.72, 0.8).box(-0.55, 0.74, 0.8, 0.55, 1.22, 0.9);
        b.use('glass_dark', WHITE);
        b.quad([0.47, 1.0, -0.87], [-0.47, 1.0, -0.87], [-0.53, 1.44, -0.735], [0.53, 1.44, -0.735]);
        b.quad([-0.47, 1.0, -0.86], [0.47, 1.0, -0.86], [0.53, 1.44, -0.725], [-0.53, 1.44, -0.725]);
        if (lod === 2) return;
        lampOf(b, 0, 0.8, -1.08, 0.09, [255, 246, 224]);
        for (const s of [-1, 1]) {
          lampOf(b, s * 0.38, 0.84, -0.99, 0.035, [250, 160, 60]);
          lampOf(b, s * 0.52, 0.8, back - 0.03, 0.045, [214, 40, 34], true);
          b.use('metal_paint', DARK).tube([[s * 0.52, 1.18, -0.78], [s * 0.62, 1.2, -0.84]], 0.008, 4).box(s * 0.6 - 0.035, 1.14, -0.86, s * 0.6 + 0.035, 1.26, -0.845);
        }
        plate(b, 0.5, back - 0.028, true, true);
        plate(b, 0.36, -1.125, false, true);
        b.use('rubber', WHITE).box(-0.5, 0.3, 0.06, 0.5, 0.312, 0.4);
      }),
      steering([0, 0.7, fz + 0.12], 0.25, null, (b, lod) => {
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', DARK);
        b.tube([[0, 0.9, g[2] - 0.06], [0, 0.45, fz + 0.06], [0.1, 0.4, fz], [0.1, spec.wheelR, fz]], 0.022, n);
        b.tube([[-g[0], g[1], g[2]], [-0.1, g[1] - 0.04, g[2] - 0.08], [0.1, g[1] - 0.04, g[2] - 0.08], [g[0], g[1], g[2]]], 0.014, n);
        b.use('rubber', WHITE);
        for (const s of [-1, 1]) b.tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.1), g[1] - 0.026, g[2] - 0.05]], 0.02, n);
      }),
      wheel('front', [0, spec.wheelR, fz], spec.wheelR, 0.1, { parent: 'fork' }),
      wheel('rear_left', [-0.54, spec.wheelR, rz], spec.wheelR, 0.1),
      wheel('rear_right', [0.54, spec.wheelR, rz], spec.wheelR, 0.1),
    ],
    paint: (rng) => {
      // Livery is MODELLED. No source for the colour rules in this city was found, so two common Indian schemes are mixed.
      const scheme = rng.weighted([[[[34, 36, 38], [226, 184, 44]], 5], [[[38, 112, 66], [230, 190, 50]], 5], [[[226, 184, 44], [40, 40, 42]], 2]]);
      return scheme.map((c) => [...c]);
    },
  };
}

function erickshawRig() {
  const spec = VEHICLES.erickshaw;
  const front = -spec.size[2] / 2;
  const back = -front;
  const fz = front + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.74, -0.34);
  const g = grip(driver, FIT.handlebar);
  const at = { back, fz, rz, r: spec.wheelR };
  return {
    spec,
    seats: [driver, seatAt('left', -0.21, 0.72, 0.86), seatAt('right', 0.21, 0.72, 0.86), seatAt('facing', -0.2, 0.72, 0.02, Math.PI)],
    tints: ['paint', 'hood'],
    parts: [
      fixed('body', 'paint', (b, lod) => {
        if (lod === 0) return near.erickshaw.body(b, at);
        b.use('metal_paint', WHITE);
        slab(b, [[-0.78, 0.32], [-0.68, 0.32], [-0.82, 1.02], [-0.92, 1.02]], -0.42, 0.42);
        b.box(-0.49, 0.3, 0.76, -0.46, 0.7, back - 0.04).box(0.46, 0.3, 0.76, 0.49, 0.7, back - 0.04).box(-0.49, 0.3, back - 0.07, 0.49, 1.05, back - 0.04);
        b.box(-0.13, 0.5, fz - 0.24, 0.13, 0.53, fz + 0.24);
      }),
      fixed('hood', 'hood', (b, lod) => {
        if (lod === 0) return near.erickshaw.hood(b, at);
        b.use('cloth', WHITE);
        canopy(b, -0.95, back - 0.03, 0.49, 1.68, 1.79, seg(lod, 12, 6, 4));
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) return near.erickshaw.trim(b, at);
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', DARK).box(-0.47, 0.26, -0.72, 0.47, 0.31, back - 0.07);
        b.use('metal_paint', CHROME);
        for (const s of [-1, 1]) {
          b.tube([[s * 0.4, 1.0, -0.88], [s * 0.46, 1.69, -0.88]], 0.013, n);
          for (const z of [-0.12, 0.62, back - 0.08]) b.tube([[s * 0.47, 0.31, z], [s * 0.47, 1.69, z]], 0.013, n);
          if (lod < 2) b.tube([[s * 0.475, 0.98, 0.62], [s * 0.475, 0.98, back - 0.08]], 0.011, n);
        }
        b.use('cloth', [108, 40, 44]);
        b.box(-0.36, 0.64, -0.5, 0.36, 0.74, -0.2).box(-0.45, 0.5, -0.12, 0.45, 0.72, 0.18).box(-0.45, 0.5, 0.68, 0.45, 0.72, 1.06).box(-0.45, 0.74, 1.06, 0.45, 1.14, 1.14);
        b.use('glass_dark', WHITE);
        b.quad([0.39, 1.04, -0.905], [-0.39, 1.04, -0.905], [-0.43, 1.62, -0.9], [0.43, 1.62, -0.9]);
        b.quad([-0.39, 1.04, -0.895], [0.39, 1.04, -0.895], [0.43, 1.62, -0.89], [-0.43, 1.62, -0.89]);
        if (lod === 2) return;
        lampOf(b, 0, 0.86, -0.93, 0.08, [255, 250, 236]);
        for (const s of [-1, 1]) lampOf(b, s * 0.4, 0.86, back - 0.035, 0.035, [214, 40, 34], true);
        plate(b, 0.5, back - 0.036, true, true);
      }),
      steering([0, 0.8, fz + 0.1], 0.2, null, (b, lod) => {
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', DARK);
        b.tube([[0, 0.96, g[2] - 0.05], [0, 0.56, fz + 0.04], [0.08, 0.5, fz], [0.08, spec.wheelR, fz]], 0.018, n);
        b.tube([[0, 0.56, fz + 0.04], [-0.08, 0.5, fz], [-0.08, spec.wheelR, fz]], 0.018, n);
        b.tube([[-g[0], g[1], g[2]], [0, g[1] - 0.03, g[2] - 0.06], [g[0], g[1], g[2]]], 0.014, n);
      }),
      wheel('front', [0, spec.wheelR, fz], spec.wheelR, 0.08, { parent: 'fork' }),
      wheel('rear_left', [-0.43, spec.wheelR, rz], spec.wheelR, 0.08),
      wheel('rear_right', [0.43, spec.wheelR, rz], spec.wheelR, 0.08),
    ],
    paint: (rng) => [rng.pick([[40, 96, 160], [176, 40, 42], [44, 128, 84], [214, 120, 36]]), rng.pick([[40, 96, 160], [70, 70, 76], [176, 40, 42]])],
  };
}

// ---- pedal vehicles --------------------------------------------------------------------------------------------

const CRANK_RATIO = 0.4;

function crankPart(centre) {
  const { crank, crankR } = FIT.bicycle;
  return {
    name: 'crank', pivot: centre, axis: FORWARD, drive: 'wheel', parent: null, ratio: CRANK_RATIO, tint: null,
    build: (lod = 0) => {
      const b = new MeshBuilder().use('metal_paint', CHROME);
      const n = seg(lod, 6, 4, 3);
      // At angle 0 the left pedal is up; the `cycle` clip starts the same way.
      for (const s of [-1, 1]) {
        const y = s < 0 ? crankR : -crankR;
        b.tube([[0, 0, 0], [s * 0.05, 0, 0], [s * 0.06, y, 0]], 0.009, n);
        b.box(s * crank[0] - 0.045, y - 0.012, -0.03, s * crank[0] + 0.045, y + 0.002, 0.03);
      }
      if (lod < 2) b.at(SIDEWAYS, () => b.lathe(0, 0, [[0.03, 0.035], [0.095, 0.035], [0.095, 0.039], [0.03, 0.039]], seg(lod, 20, 10, 6), { smooth: false }));
      return b.build();
    },
  };
}

/** Roadster front end: head tube, straight fork, raised bar with the grips where the rider's hands are. */
function cycleFork(g, fz, r, head) {
  const top = [0, head[1], head[2]];
  return steering(top, Math.atan2(top[2] - fz, top[1] - r), 'paint', (b, lod) => {
    const n = seg(lod, 7, 4, 3);
    b.use('metal_paint', WHITE);
    b.tube([[0, g[1] - 0.05, top[2] + 0.04], [0, r * 2 + 0.05, fz + (top[2] - fz) * 0.62]], 0.016, n);
    for (const s of [-1, 1]) b.tube([[0, r * 2 + 0.05, fz + (top[2] - fz) * 0.62], [s * 0.05, r * 2, fz + (top[2] - fz) * 0.55], [s * 0.05, r, fz]], 0.011, n);
    b.tube([[-g[0], g[1], g[2]], [-0.2, g[1], g[2] - 0.12], [0, g[1] - 0.04, top[2] + 0.02], [0.2, g[1], g[2] - 0.12], [g[0], g[1], g[2]]], 0.011, n);
    if (lod === 0) {
      near.cycleGuard(b, r, fz, 0.3, 2.45);
      near.cycleBar(b, g, top[2]);
    } else if (lod === 1) {
      for (let i = 0; i < 6; i++) {
        const a = (a0) => [0, r + (r + 0.03) * Math.sin(a0), fz - (r + 0.03) * Math.cos(a0)];
        const [p, q] = [a(0.35 + i * 0.36), a(0.35 + (i + 1) * 0.36)];
        b.quad([-0.03, p[1], p[2]], [-0.03, q[1], q[2]], [0.03, q[1], q[2]], [0.03, p[1], p[2]]);
        b.quad([0.03, p[1] - 0.004, p[2]], [0.03, q[1] - 0.004, q[2]], [-0.03, q[1] - 0.004, q[2]], [-0.03, p[1] - 0.004, p[2]]);
      }
    }
  });
}

function bicycleRig() {
  const spec = VEHICLES.bicycle;
  const r = spec.wheelR;
  const fz = -spec.size[2] / 2 + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.87, 0.2);
  const crank = [0, driver.pos[1] + FIT.bicycle.crank[1], driver.pos[2] + FIT.bicycle.crank[2]];
  const head = [0, 0.84, -0.4];
  return {
    spec, crankRatio: CRANK_RATIO,
    seats: [driver],
    tints: ['paint'],
    parts: [
      fixed('frame', 'paint', (b, lod) => {
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', WHITE);
        b.tube([head, [0, 0.8, 0.17]], 0.014, n).tube([[0, 0.72, -0.42], crank], 0.016, n).tube([crank, [0, 0.83, 0.19]], 0.014, n).tube([[0, 0.7, -0.425], [0, 0.87, -0.39]], 0.019, n);
        for (const s of [-1, 1]) b.tube([crank, [s * 0.05, r, rz]], 0.01, n).tube([[0, 0.78, 0.17], [s * 0.05, r, rz]], 0.008, n);
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) near.saddle(b, 0.855, 0.23);
        else b.use('cloth', [58, 44, 36]).ellipsoid(0, 0.855, 0.23, 0.1, 0.035, 0.14, seg(lod, 12, 8, 5), seg(lod, 6, 4, 3));
        if (lod === 2) return;
        b.use('metal_paint', DARK);
        b.box(-0.075, 0.74, 0.36, 0.075, 0.755, 0.8); // carrier
        for (const s of [-1, 1]) b.tube([[s * 0.06, 0.745, 0.72], [s * 0.05, r, rz]], 0.006, 4);
        if (lod === 0) near.cycleGuard(b, r, rz, 0.75, 3.0);
        else for (let i = 0; i < 9; i++) {
          const p = (k) => [r + (r + 0.03) * Math.sin(0.15 + k * 0.3), rz + (r + 0.03) * Math.cos(0.15 + k * 0.3)];
          const [a, c] = [p(i), p(i + 1)];
          b.quad([0.03, a[0], a[1]], [0.03, c[0], c[1]], [-0.03, c[0], c[1]], [-0.03, a[0], a[1]]);
          b.quad([-0.03, a[0] - 0.004, a[1]], [-0.03, c[0] - 0.004, c[1]], [0.03, c[0] - 0.004, c[1]], [0.03, a[0] - 0.004, a[1]]);
        }
        slab(b, [[crank[2] - 0.11, crank[1]], [crank[2], crank[1] - 0.08], [rz, r - 0.05], [rz + 0.05, r], [rz, r + 0.05], [crank[2], crank[1] + 0.1]], 0.055, 0.062); // chain case
        lampOf(b, 0, 0.62, rz + r * 0.8, 0.02, [214, 40, 34], true);
      }),
      cycleFork(grip(driver, FIT.bicycle), fz, r, head),
      crankPart(crank),
      wheel('front', [0, r, fz], r, 0.036, { spokes: 32, parent: 'fork' }),
      wheel('rear', [0, r, rz], r, 0.036, { spokes: 36 }),
    ],
    paint: (rng) => [rng.pick([[36, 38, 42], [30, 74, 52], [120, 34, 36], [44, 60, 110]])],
  };
}

function tricycleRig(goods) {
  const spec = goods ? VEHICLES.goods_tricycle : VEHICLES.cycle_rickshaw;
  const r = spec.wheelR;
  const back = spec.size[2] / 2;
  const fz = -back + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.9, -0.2);
  const crank = [0, driver.pos[1] + FIT.bicycle.crank[1], driver.pos[2] + FIT.bicycle.crank[2]];
  const head = [0, 0.88, -0.8];
  return {
    spec, crankRatio: CRANK_RATIO,
    seats: goods ? [driver] : [driver, seatAt('left', -0.21, 0.84, 0.72), seatAt('right', 0.21, 0.84, 0.72)],
    tints: ['paint', 'hood'],
    parts: [
      fixed('frame', 'paint', (b, lod) => {
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', WHITE);
        b.tube([head, [0, 0.84, -0.22]], 0.016, n).tube([[0, 0.76, -0.81], crank], 0.018, n).tube([crank, [0, 0.86, -0.21]], 0.016, n);
        for (const s of [-1, 1]) b.tube([[0, 0.5, -0.3], [s * 0.36, 0.5, 0.05], [s * 0.36, 0.5, back - 0.1]], 0.016, n);
        b.tube([[-0.46, r, rz], [0.46, r, rz]], 0.018, n);
        if (goods) {
          for (const s of [-1, 1]) b.tube([[s * 0.5, 0.74, 0.02], [s * 0.5, 0.92, 0.02], [s * 0.5, 0.92, back - 0.05], [s * 0.5, 0.74, back - 0.05]], 0.012, n);
        } else if (lod === 0) near.rickshaw.seat(b, { rz, r });
        else {
          b.box(-0.42, 0.46, 0.46, 0.42, 0.78, 0.5).box(-0.46, 0.5, 0.5, -0.42, 0.98, 1.02).box(0.42, 0.5, 0.5, 0.46, 0.98, 1.02);
          for (const s of [-1, 1]) if (lod < 2) for (let i = 0; i < 5; i++) {
            const p = (k) => [r + (r + 0.05) * Math.sin(0.25 + k * 0.53), rz - (r + 0.05) * Math.cos(0.25 + k * 0.53)];
            const [a, c] = [p(i), p(i + 1)];
            const [x0, x1] = [s * 0.48 - 0.045, s * 0.48 + 0.04];
            b.quad([x0, a[0], a[1]], [x0, c[0], c[1]], [x1, c[0], c[1]], [x1, a[0], a[1]]);
            b.quad([x1, a[0] - 0.004, a[1]], [x1, c[0] - 0.004, c[1]], [x0, c[0] - 0.004, c[1]], [x0, a[0] - 0.004, a[1]]);
          }
        }
      }),
      fixed(goods ? 'load' : 'hood', 'hood', (b, lod) => {
        if (lod === 0) return goods ? near.rickshaw.goods(b, { back }) : near.rickshaw.hood(b);
        b.use('cloth', WHITE);
        if (goods) {
          for (const [x, z, k] of [[-0.24, 0.32, 1], [0.24, 0.36, 0.9], [-0.02, 0.86, 1.1]]) b.ellipsoid(x, 0.75 + 0.15 * k, z, 0.23, 0.17 * k, 0.26, seg(lod, 12, 8, 5), seg(lod, 8, 5, 3));
          return;
        }
        // folding hood: a quarter barrel from the back rest over the heads of the passengers
        const n = seg(lod, 10, 6, 3);
        const p = (i) => {
          const a = (i / n) * 1.75;
          return [1.02 + 0.92 * Math.sin(a) ** 0.8, 1.16 - 0.86 * (1 - Math.cos(a)) * 0.72];
        };
        for (let i = 0; i < n; i++) {
          const [a, c] = [p(i), p(i + 1)];
          b.quad([0.47, a[0], a[1]], [0.47, c[0], c[1]], [-0.47, c[0], c[1]], [-0.47, a[0], a[1]]);
          b.quad([-0.46, a[0] - 0.012, a[1] - 0.012], [-0.46, c[0] - 0.012, c[1] - 0.012], [0.46, c[0] - 0.012, c[1] - 0.012], [0.46, a[0] - 0.012, a[1] - 0.012]);
        }
      }),
      fixed('trim', null, (b, lod) => {
        const n = seg(lod, 12, 8, 5);
        if (lod === 0) near.saddle(b, 0.885, -0.17);
        else b.use('cloth', [58, 44, 36]).ellipsoid(0, 0.885, -0.17, 0.1, 0.035, 0.14, n, seg(lod, 6, 4, 3));
        b.use('wood_old', WHITE);
        if (lod === 0) goods ? near.rickshaw.deck(b, { back }) : near.rickshaw.trim(b);
        else if (goods) b.box(-0.51, 0.7, 0.0, 0.51, 0.74, back - 0.03);
        else {
          b.box(-0.4, 0.4, 0.12, 0.4, 0.43, 0.5);
          b.use('cloth', [150, 44, 48]).box(-0.42, 0.74, 0.5, 0.42, 0.84, 0.94).box(-0.42, 0.86, 0.94, 0.42, 1.26, 1.03);
        }
        if (lod < 2) b.use('metal_paint', DARK).tube([[0.06, crank[1], crank[2]], [0.06, r, rz]], 0.006, 4);
      }),
      cycleFork(grip(driver, FIT.bicycle), fz, r, head),
      crankPart(crank),
      wheel('front', [0, r, fz], r, 0.04, { spokes: 32, parent: 'fork' }),
      wheel('rear_left', [-0.48, r, rz], r, 0.045, { spokes: 36 }),
      wheel('rear_right', [0.48, r, rz], r, 0.045, { spokes: 36 }),
    ],
    paint: (rng) => [
      rng.pick([[36, 92, 150], [156, 38, 40], [40, 110, 72], [70, 60, 56]]),
      goods ? rng.pick([[204, 184, 146], [186, 170, 140], [214, 206, 188]]) : rng.pick([[44, 84, 140], [168, 44, 60], [60, 120, 88], [196, 140, 50]]),
    ],
  };
}

// ---- motor two-wheelers ----------------------------------------------------------------------------------------

function motorbikeRig() {
  const spec = VEHICLES.motorbike;
  const r = spec.wheelR;
  const fz = -spec.size[2] / 2 + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.78, 0.06);
  const g = grip(driver, FIT.motorbike);
  const head = [0, 0.8, -0.44];
  return {
    spec,
    seats: [driver, seatAt('pillion', 0, 0.82, 0.42)],
    tints: ['paint'],
    parts: [
      fixed('body', 'paint', (b, lod) => {
        if (lod === 0) return near.motorbike.body(b);
        const n = seg(lod, 14, 9, 6);
        const m = seg(lod, 10, 6, 4);
        b.use('metal_paint', WHITE);
        b.ellipsoid(0, 0.81, -0.22, 0.13, 0.12, 0.26, n, m); // tank
        for (const s of [-1, 1]) b.ellipsoid(s * 0.1, 0.62, 0.2, 0.04, 0.1, 0.18, n, m);
        b.ellipsoid(0, 0.74, 0.66, 0.1, 0.07, 0.24, n, m); // tail
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) return near.motorbike.trim(b, { r, rz });
        const n = seg(lod, 8, 5, 3);
        b.use('cloth', [34, 33, 36]).loft([
          { y: 0.7, ring: [[-0.12, 0.66], [0.12, 0.66], [0.13, 0.2], [0.09, -0.06], [-0.09, -0.06], [-0.13, 0.2]] },
          { y: 0.79, ring: [[-0.1, 0.64], [0.1, 0.64], [0.12, 0.2], [0.08, -0.04], [-0.08, -0.04], [-0.12, 0.2]] },
        ]).cap([[-0.1, 0.64], [0.1, 0.64], [0.12, 0.2], [0.08, -0.04], [-0.08, -0.04], [-0.12, 0.2]], [], 0.79);
        b.use('metal_paint', DARK);
        b.box(-0.11, 0.3, -0.2, 0.11, 0.56, 0.12).tube([[0, 0.74, -0.42], [0, 0.4, -0.26], [0, 0.3, 0.1]], 0.02, n);
        for (const s of [-1, 1]) b.tube([[s * 0.09, 0.36, 0.1], [s * 0.1, r, rz]], 0.018, n).tube([[s * 0.11, 0.66, 0.44], [s * 0.11, r, rz]], 0.018, n);
        b.use('metal_paint', CHROME).tube([[0.1, 0.36, -0.24], [0.15, 0.25, -0.12], [0.16, 0.26, 0.3], [0.17, 0.34, 0.82]], (u) => 0.018 + 0.022 * Math.min(1, u * 1.6), n);
        if (lod === 2) return;
        b.at(SIDEWAYS, () => {
          for (let i = 0; i < 5; i++) b.cylinder(-0.6 + i * 0.022, -0.13, 0.085, -0.1, 0.1, 10, { bottom: true });
        });
        b.use('rubber', WHITE);
        for (const s of [-1, 1]) b.tube([[s * 0.1, 0.3, 0], [s * 0.24, 0.3, 0]], 0.014, 5).tube([[s * 0.1, 0.36, 0.34], [s * 0.22, 0.38, 0.34]], 0.012, 5);
        for (const s of [-1, 1]) b.use('metal_paint', CHROME).tube([[s * 0.1, 0.8, 0.5], [s * 0.12, 0.88, 0.66], [0, 0.89, 0.78]], 0.009, 5);
        lampOf(b, 0, 0.76, 0.9, 0.04, [214, 40, 34], true);
        plate(b, 0.52, 0.93, true, false);
        b.use('plastic', DARK).box(-0.08, 0.42, 0.84, 0.08, 0.7, 0.86);
      }),
      steering(head, 0.44, null, (b, lod) => {
        if (lod === 0) return near.motorbike.fork(b, { g, r, fz });
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', CHROME);
        for (const s of [-1, 1]) b.tube([[s * 0.09, 0.86, -0.42], [s * 0.09, r, fz]], 0.017, n);
        b.tube([[-g[0], g[1], g[2]], [-0.14, g[1], g[2] - 0.07], [0, g[1] - 0.05, g[2] - 0.06], [0.14, g[1], g[2] - 0.07], [g[0], g[1], g[2]]], 0.012, n);
        b.use('rubber', WHITE);
        for (const s of [-1, 1]) b.tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.1), g[1], g[2] - 0.047]], 0.017, n);
        b.use('plastic', DARK).box(-0.09, 0.86, -0.5, 0.09, 0.98, -0.44);
        if (lod === 2) return;
        lampOf(b, 0, 0.84, -0.54, 0.095, [255, 248, 230]);
        for (const s of [-1, 1]) b.use('metal_paint', DARK).tube([[s * 0.16, g[1], g[2] - 0.06], [s * 0.24, 1.03, g[2] - 0.05]], 0.006, 4).ellipsoid(s * 0.25, 1.0, g[2] - 0.05, 0.055, 0.04, 0.012, 10, 5);
        b.use('metal_paint', DARK);
        for (let i = 0; i < 6; i++) {
          const p = (k) => [r + (r + 0.035) * Math.sin(0.7 + k * 0.3), fz - (r + 0.035) * Math.cos(0.7 + k * 0.3)];
          const [a, c] = [p(i), p(i + 1)];
          b.quad([-0.06, a[0], a[1]], [-0.06, c[0], c[1]], [0.06, c[0], c[1]], [0.06, a[0], a[1]]);
          b.quad([0.06, a[0] - 0.005, a[1]], [0.06, c[0] - 0.005, c[1]], [-0.06, c[0] - 0.005, c[1]], [-0.06, a[0] - 0.005, a[1]]);
        }
      }),
      wheel('front', [0, r, fz], r, 0.075, { spokes: 24, parent: 'fork' }),
      wheel('rear', [0, r, rz], r, 0.085, { spokes: 24 }),
    ],
    paint: (rng) => [rng.pick([[38, 38, 42], [126, 28, 32], [36, 56, 112], [92, 96, 100], [38, 38, 42]])],
  };
}

function scooterRig() {
  const spec = VEHICLES.scooter;
  const r = spec.wheelR;
  const fz = -spec.size[2] / 2 + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const driver = seatAt('driver', 0, 0.76, 0.12);
  const g = grip(driver, FIT.scooter);
  return {
    spec,
    seats: [driver, seatAt('pillion', 0, 0.79, 0.46)],
    tints: ['paint'],
    parts: [
      fixed('body', 'paint', (b, lod) => {
        if (lod === 0) return near.scooter.body(b);
        b.use('metal_paint', WHITE);
        b.loft([
          { y: 0.32, ring: [[-0.15, 0.74], [0.15, 0.74], [0.17, 0.3], [0.13, 0.02], [-0.13, 0.02], [-0.17, 0.3]] },
          { y: 0.55, ring: [[-0.19, 0.84], [0.19, 0.84], [0.2, 0.32], [0.14, 0.0], [-0.14, 0.0], [-0.2, 0.32]] },
          { y: 0.69, ring: [[-0.1, 0.86], [0.1, 0.86], [0.14, 0.32], [0.11, 0.0], [-0.11, 0.0], [-0.14, 0.32]] },
        ]).cap([[-0.1, 0.86], [0.1, 0.86], [0.14, 0.32], [0.11, 0.0], [-0.11, 0.0], [-0.14, 0.32]], [], 0.69);
        slab(b, [[-0.5, 0.3], [-0.42, 0.3], [-0.38, 0.92], [-0.46, 0.92]], -0.19, 0.19); // leg shield
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) return near.scooter.trim(b, { rz });
        b.use('cloth', [36, 35, 38]).loft([
          { y: 0.69, ring: [[-0.11, 0.8], [0.11, 0.8], [0.14, 0.34], [0.1, -0.02], [-0.1, -0.02], [-0.14, 0.34]] },
          { y: 0.77, ring: [[-0.09, 0.78], [0.09, 0.78], [0.12, 0.34], [0.08, 0], [-0.08, 0], [-0.12, 0.34]] },
        ]).cap([[-0.09, 0.78], [0.09, 0.78], [0.12, 0.34], [0.08, 0], [-0.08, 0], [-0.12, 0.34]], [], 0.77);
        b.use('plastic', DARK).box(-0.17, 0.25, -0.44, 0.17, 0.29, 0.06).box(-0.07, 0.18, 0.1, 0.1, 0.32, rz + 0.04);
        if (lod === 2) return;
        b.use('metal_paint', CHROME).tube([[0.13, 0.2, 0.3], [0.15, 0.24, 0.86]], 0.035, 8);
        lampOf(b, 0, 0.6, 0.85, 0.05, [214, 40, 34], true);
        plate(b, 0.4, 0.88, true, false);
        b.use('plastic', DARK).box(-0.08, 0.36, 0.855, 0.08, 0.52, 0.87);
      }),
      steering([0, 0.8, -0.46], 0.4, 'paint', (b, lod) => {
        if (lod === 0) return near.scooter.front(b, { g, r, fz });
        const n = seg(lod, 8, 5, 3);
        b.use('metal_paint', WHITE);
        b.ellipsoid(0, g[1] + 0.02, g[2] - 0.07, 0.17, 0.08, 0.08, seg(lod, 12, 8, 5), seg(lod, 7, 5, 3));
        b.tube([[-g[0], g[1], g[2]], [0, g[1], g[2] - 0.06], [g[0], g[1], g[2]]], 0.014, n);
        b.tube([[0, 0.9, -0.42], [0, 0.44, -0.6], [0.06, 0.4, fz], [0.06, r, fz]], 0.02, n);
        b.ellipsoid(0, r * 1.75, fz, 0.075, 0.09, 0.2, seg(lod, 12, 8, 5), seg(lod, 7, 5, 3));
      }),
      steering([0, 0.8, -0.46], 0.4, null, (b, lod) => {
        if (lod === 0) return near.scooter.grips(b, { g });
        b.use('rubber', WHITE);
        for (const s of [-1, 1]) b.tube([[s * g[0], g[1], g[2]], [s * (g[0] - 0.09), g[1], g[2] - 0.02]], 0.019, seg(lod, 8, 5, 3));
        if (lod === 2) return;
        lampOf(b, 0, g[1] + 0.02, g[2] - 0.135, 0.06, [255, 248, 230]);
        for (const s of [-1, 1]) b.use('metal_paint', DARK).tube([[s * 0.13, g[1] + 0.05, g[2] - 0.05], [s * 0.2, 1.08, g[2] - 0.04]], 0.006, 4).ellipsoid(s * 0.21, 1.09, g[2] - 0.04, 0.05, 0.045, 0.012, 10, 5);
      }, 'grips'),
      wheel('front', [0, r, fz], r, 0.09, { parent: 'fork' }),
      wheel('rear', [0, r, rz], r, 0.09),
    ],
    paint: (rng) => [rng.pick([[224, 224, 222], [150, 32, 38], [52, 74, 120], [96, 98, 102], [40, 40, 44], [190, 176, 150]])],
  };
}

// ---- four wheels -----------------------------------------------------------------------------------------------

/** Dark side windows hide the cabin, so nobody is seated inside (rig.closed). */
function carRig(truck) {
  const spec = truck ? VEHICLES.mini_truck : VEHICLES.hatchback;
  const r = spec.wheelR;
  const half = spec.size[2] / 2;
  const w = spec.size[0] / 2;
  const fz = -half + spec.frontAxle;
  const rz = fz + spec.wheelbase;
  const arch = (z) => [[z - r - 0.05, 0.24], [z - r * 0.8, 0.24 + r * 0.85], [z, r * 2 + 0.06], [z + r * 0.8, 0.24 + r * 0.85], [z + r + 0.05, 0.24]];
  const lower = truck
    ? [[-half + 0.03, 0.3], ...arch(fz), [-0.42, 0.24], [-0.42, 0.95], [-half + 0.16, 0.95], [-half + 0.03, 0.8]]
    : [[-half + 0.03, 0.3], ...arch(fz), ...arch(rz), [half - 0.03, 0.32], [half - 0.03, 0.86], [half - 0.12, 0.94], [-0.62, 0.92], [-half + 0.16, 0.76], [-half + 0.03, 0.6]];
  const glassLow = truck ? [-half + 0.14, -0.44] : [-0.72, half - 0.1];
  const glassHigh = truck ? [-half + 0.42, -0.46] : [-0.16, half - 0.42];
  const yTop = truck ? 1.62 : 1.42;
  const y0 = truck ? 0.95 : 0.9;
  const at = { half, w, fz, rz, r };
  const fine = truck ? near.miniTruck : near.car;
  const box = (zs, x, y) => ({ y, ring: [[-x, zs[1]], [x, zs[1]], [x, zs[0]], [-x, zs[0]]] });
  return {
    spec, closed: true,
    seats: [seatAt('driver', 0.34, truck ? 0.72 : 0.5, truck ? -0.85 : -0.02), seatAt('left', -0.34, truck ? 0.72 : 0.5, truck ? -0.85 : -0.02)],
    tints: ['paint'],
    parts: [
      fixed('body', 'paint', (b, lod) => {
        if (lod === 0) return fine.body(b, at);
        b.use('metal_paint', WHITE);
        slab(b, lod === 2 ? [[-half + 0.03, 0.3], [truck ? -0.42 : half - 0.03, 0.3], ...lower.slice(truck ? -3 : -6)] : lower, -w + 0.02, w - 0.02);
        const roof = box([glassHigh[0] - 0.03, glassHigh[1] + 0.03], w - 0.14, yTop);
        b.prism(roof.ring, yTop, yTop + 0.06);
        const n = seg(lod, 6, 4, 3);
        for (const s of [-1, 1]) {
          const [xa, xb] = [s * (w - 0.04), s * (w - 0.15)];
          b.tube([[xa, y0, glassLow[0]], [xb, yTop, glassHigh[0]]], 0.028, n).tube([[xa, y0, glassLow[1]], [xb, yTop, glassHigh[1]]], 0.035, n);
          if (!truck) b.tube([[xa, y0, 0.42], [xb, yTop, 0.4]], 0.028, n);
        }
      }),
      fixed('trim', null, (b, lod) => {
        if (lod === 0) return fine.trim(b, at);
        b.use('glass_dark', WHITE).loft([box(glassLow, w - 0.05, y0), box(glassHigh, w - 0.16, yTop)]);
        b.use('plastic', DARK);
        b.box(-w + 0.03, 0.26, -half, w - 0.03, 0.4, -half + 0.08);
        if (truck) {
          b.use('metal_paint', DARK).box(-0.36, 0.36, -0.42, 0.36, 0.5, half - 0.02);
          b.use('metal_paint', [206, 206, 200]);
          b.box(-w, 0.66, -0.36, w, 0.72, half).box(-w, 0.72, -0.36, -w + 0.03, 1.08, half).box(w - 0.03, 0.72, -0.36, w, 1.08, half).box(-w, 0.72, half - 0.03, w, 1.08, half).box(-w, 0.72, -0.36, w, 1.3, -0.33);
        } else b.box(-w + 0.03, 0.28, half - 0.08, w - 0.03, 0.44, half);
        if (lod === 2) return;
        for (const s of [-1, 1]) {
          lampOf(b, s * (w - 0.18), truck ? 0.66 : 0.6, -half + 0.05, 0.09, [255, 250, 236]);
          lampOf(b, s * (w - 0.12), truck ? 0.58 : 0.74, half - 0.02, 0.06, [214, 40, 34], true);
          b.use('plastic', DARK).box(s * w - 0.02, y0 + 0.04, glassLow[0] + 0.16, s * w + 0.02, y0 + 0.16, glassLow[0] + 0.28);
        }
        plate(b, 0.46, half + 0.001, true, truck);
        plate(b, 0.42, -half + 0.024, false, truck);
      }),
      ...[-1, 1].flatMap((s) => {
        const side = s < 0 ? 'left' : 'right';
        const x = s * (w - 0.1);
        return [
          { name: `hub_${side}`, pivot: [x, r, fz], axis: UP, drive: 'steer', parent: null, ratio: 1, tint: null, build: () => new MeshBuilder().use('metal_paint', DARK).boxAt(0, -0.04, 0, 0.05, 0.08, 0.08).build() },
          wheel(`front_${side}`, [x, r, fz], r, 0.15, { parent: `hub_${side}` }),
          wheel(`rear_${side}`, [x, r, rz], r, 0.15),
        ];
      }),
    ],
    paint: (rng) => [truck ? rng.pick([[230, 230, 226], [226, 196, 70], [60, 96, 150]]) : rng.pick([[232, 232, 230], [180, 182, 184], [150, 30, 34], [70, 74, 80], [54, 78, 120]])],
  };
}

const make = ({ spec, ...rig }) => Object.freeze({ size: spec.size, lods: VEHICLE_LODS, closed: false, crankRatio: 0, ...rig });

export const rigs = Object.freeze({
  auto: make(autoRig()),
  erickshaw: make(erickshawRig()),
  cycle_rickshaw: make(tricycleRig(false)),
  goods_tricycle: make(tricycleRig(true)),
  motorbike: make(motorbikeRig()),
  scooter: make(scooterRig()),
  bicycle: make(bicycleRig()),
  hatchback: make(carRig(false)),
  mini_truck: make(carRig(true)),
});

/** Transform of one part in the rig frame for a wheel angle and a steering angle (positive = left). Column-major 4x4. */
export function partMatrix(rig, part, { wheel: roll = 0, steer = 0 } = {}) {
  const angle = part.drive === 'wheel' ? roll * part.ratio : part.drive === 'steer' ? steer : 0;
  const own = multiply(move(...part.pivot), rotation(...part.axis, angle));
  if (!part.parent) return own;
  const holder = rig.parts.find((q) => q.name === part.parent);
  const [x, y, z] = holder.pivot;
  return multiply(multiply(multiply(move(x, y, z), rotation(...holder.axis, steer)), move(-x, -y, -z)), own);
}

/** Whole vehicle as one mesh in the rig frame: inspection images, far stand-ins, tests. */
export function vehicleMesh(name, { lod = 0, wheel: roll = 0, steer = 0, tints = null } = {}) {
  const rig = rigs[name];
  return mergeMeshes(rig.parts.map((part) => {
    const slot = part.tint ? rig.tints.indexOf(part.tint) : -1;
    const b = new MeshBuilder();
    b.at(partMatrix(rig, part, { wheel: roll, steer }), () => b.append(part.build(lod), slot >= 0 ? tints?.[slot] : undefined));
    return b.build();
  }));
}
