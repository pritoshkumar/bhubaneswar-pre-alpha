// Parts that are not temple architecture: the concrete hall in front of the Hanuman temple and a hall that has lost its roof.
import { makeRng, prism, signedArea, trs } from '../deps.js';
import { closedDoor, onFace } from '../kit/ornament.js';
import { rathaRing } from '../kit/plan.js';
import { stoneShade } from '../kit/rekha.js';
import { DEEP, rooted } from './small.js';

/** Flat-roofed concrete hall on a given outline: painted dado, closed grilles between posts, slab with a parapet. */
export function hanumanHall(outline) {
  const ring = signedArea(outline) > 0 ? outline : [...outline].reverse();
  const top = 2.75;
  const wall = [238, 206, 138];
  const trim = [176, 66, 44];
  return {
    kind: 'custom',
    draw(b, detail) {
      b.use('concrete').prism(grow(ring, 0.28), top, top + 0.14, { bottom: true });
      b.use('plaster_stained', wall).prism(ring, top + 0.14, top + 0.5);
      if (detail === 2) {
        b.use('plaster_stained', wall).walls(ring, -DEEP, top);
        return;
      }
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const dir = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
        // Local frame: x along the edge from its middle, +z outwards.
        b.at(trs((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2, Math.atan2(-dir[1], dir[0])), () => {
          b.use('plaster_stained', trim).quad([-l / 2, -DEEP, 0], [l / 2, -DEEP, 0], [l / 2, 0.35, 0], [-l / 2, 0.35, 0]);
          b.use('plaster_stained', wall).quad([-l / 2, 0.35, 0], [l / 2, 0.35, 0], [l / 2, 0.85, 0], [-l / 2, 0.85, 0], { v0: 0.35 });
          b.quad([-l / 2, 2.35, 0], [l / 2, 2.35, 0], [l / 2, top, 0], [-l / 2, top, 0], { v0: 2.35 });
          // The room behind the bars: a shaded wall, lighter where the floor throws light on it. Black would look like a hole.
          b.use('flat', [132, 114, 92]).quad([-l / 2, 0.85, -0.02], [l / 2, 0.85, -0.02], [l / 2, 2.35, -0.02], [-l / 2, 2.35, -0.02], { ao: [0.6, 0.6, 0.22, 0.22] });
          const bays = Math.max(1, Math.round(l / 1.7));
          b.use('plaster_stained', wall);
          for (let k = 0; k <= bays; k++) {
            const x = -l / 2 + (l * k) / bays;
            b.box(Math.max(-l / 2, x - 0.13), -DEEP, -0.1, Math.min(l / 2, x + 0.13), top, 0.05, ['bottom', 'top', 'north']);
          }
          if (detail) return;
          b.use('metal_paint', [96, 40, 34]);
          const bars = Math.round(l / 0.2);
          for (let k = 1; k < bays * Math.round(bars / bays); k++) {
            const x = -l / 2 + (l * k) / (bays * Math.round(bars / bays));
            b.quad([x - 0.012, 0.85, 0], [x + 0.012, 0.85, 0], [x + 0.012, 2.35, 0], [x - 0.012, 2.35, 0]);
          }
          b.box(-l / 2, 1.55, -0.02, l / 2, 1.6, 0.015, ['north', 'east', 'west']);
        });
      });
    },
    solids: (tag) => [prism(ring, -DEEP, top + 0.5, `${tag}:hall`)],
  };
}

const grow = (ring, d) => {
  const n = ring.length;
  return ring.map((p, i) => {
    const m = [ring[(i + n - 1) % n], ring[(i + 1) % n]];
    const out = (a, c) => {
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l];
    };
    const [u, v] = [out(m[0], p), out(p, m[1])];
    const k = d / Math.max(0.35, 1 + u[0] * v[0] + u[1] * v[1]);
    return [p[0] + (u[0] + v[0]) * k, p[1] + (u[1] + v[1]) * k];
  });
};

/** Walls of a hall whose stepped roof has fallen in: broken top edge, stones and earth lying inside just below it. */
export function ruin(b, detail, { w, d, h, look, seed = 1 }) {
  const rng = makeRng(seed);
  const shade = stoneShade(rng, look.tint);
  const size = Math.min(w, d);
  const plan = { hx: w / 2, hz: d / 2, ratha: detail === 2 ? 1 : 3, step: detail === 2 ? 0 : 0.055 * size };
  const e = 0.022 * size;
  const row = (off, y, ao = 1) => ({ ring: rathaRing({ ...plan, off: off * e }), y: y * h, ao, mat: look.material, rgb: shade() });
  const rows = detail === 2 ? [row(0.6, 0), row(0.4, 0.93)]
    : detail === 1 ? [row(1, 0, 0.8), row(0.5, 0.24), row(0, 0.25, 0.85), row(0, 0.8), row(0.9, 0.86), row(0.8, 0.94)]
      : [row(1, 0, 0.66), row(1, 0.06), row(0.2, 0.08, 0.6), row(0.9, 0.1), row(0.9, 0.15), row(0.2, 0.17, 0.6), row(0.8, 0.19), row(0.8, 0.23), row(0, 0.24, 0.62), row(0, 0.47),
        row(0.7, 0.49), row(0.7, 0.535), row(0, 0.55, 0.62), row(0, 0.8), row(0.15, 0.81, 0.6), row(0.8, 0.85), row(0.8, 0.94)];
  b.bands(rooted(rows));
  const lidRing = rows.at(-1).ring.pts;
  b.use('rubble', look.tint, 0.85).cap(lidRing, [], 0.94 * h);
  if (detail === 2) return;
  onFace(b, 2, 0, 0, d / 2 + 0.4 * e, () => closedDoor(b, 1, 1.95, { d: 0.2, stone: () => b.use(look.material, look.tint), bands: detail ? 1 : 2 }));
  // Loose blocks of the lost roof along the wall head.
  const blocks = detail ? 8 : 26;
  for (let i = 0; i < blocks; i++) {
    const side = rng.int(0, 3);
    const along = rng.range(-0.44, 0.44);
    const back = rng.range(0.3, 0.9);
    const [x, z] = side % 2 ? [(side === 1 ? 1 : -1) * (w / 2 - back), along * d] : [along * w, (side === 0 ? 1 : -1) * (d / 2 - back)];
    const s = [rng.range(0.4, 0.95), rng.range(0.1, 0.34), rng.range(0.35, 0.6)];
    b.at(trs(x, 0.94 * h, z, rng.range(-0.35, 0.35) + (side * Math.PI) / 2), () => b.use(look.material, shade()).box(-s[0] / 2, -0.05, -s[2] / 2, s[0] / 2, s[1], s[2] / 2, ['bottom']));
  }
}
