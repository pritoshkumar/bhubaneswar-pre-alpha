// Plain wall faces. They are the most frequent thing in the town, so they are written straight in world coordinates.
import { value2 } from '../shared/noise.js';
import { place } from './details/index.js';
import { DUST, MOULD } from './style.js';

/** Colour of a finish at height y: red dust from the lane at the foot, black mould under the roof edge. */
export function soiled(p, [r, g, b], y) {
  const d = p.dust * Math.min(1, Math.max(0, 1 - (y - p.street) / 1.2));
  const m = p.mould * Math.min(1, Math.max(0, 1 - (p.top - y) / 1.3));
  const k = (i) => (1 - d * (1 - DUST[i])) * (1 - m * (1 - MOULD[i]));
  return [r * k(0), g * k(1), b * k(2)];
}

const LONG = 3.4; // blank stretches longer than this are divided

/** Damp and old paint are darker in some places than in others. */
const tone = (p, e, s, y) => 0.86 + 0.14 * value2(s / 2.6 + e.i * 5.3, y / 1.9, p.b.seed & 0xffff);
export const MEAN_TONE = 0.93;

/** Every storey of every wall starts elsewhere in the texture, so that its stains do not line up with those next to it. */
const phase = (p, e, y) => ((e.i * 3 + p.floors.findLastIndex((f) => f <= y + 0.01) + 1) * 2.63) % 12;

/**
 * Wall rectangle w metres out of edge e with openings [{ s0, s1, y0, y1 }] left out; shade runs from foot to head.
 * fine: long blank stretches get points in between, for dirt that stays near the ground and tones that change along the wall.
 */
export function face(mb, p, e, w, s0, s1, y0, y1, { mat, rgb }, { holes = [], foot = 1, head = 1, fine = false } = {}) {
  mb.use(mat, rgb);
  const [nx, nz] = e.n;
  const du = phase(p, e, y0);
  const point = (s, y) => {
    const [x, z] = place(e, s, w);
    const k = tone(p, e, s, y);
    mb.rgb = soiled(p, rgb, y).map((c) => c * k);
    return mb.vertex(x, y, z, nx, 0, nz, s + du, y, Math.round(255 * (foot + ((head - foot) * (y - y0)) / (y1 - y0))));
  };
  const strip = (a, b, lo, hi) => {
    if (b - a < 1e-3 || hi - lo < 1e-3) return;
    const n = fine && b - a > LONG ? Math.round((b - a) / 2.2) : 1;
    const rows = n > 1 && lo < p.street + 0.7 && hi > p.street + 2 ? [lo, p.street + 1.1, hi] : [lo, hi];
    let below;
    for (const y of rows) {
      const row = Array.from({ length: n + 1 }, (_, k) => point(a + ((b - a) * k) / n, y));
      if (below) for (let k = 0; k < n; k++) mb.tri(below[k], below[k + 1], row[k + 1]).tri(below[k], row[k + 1], row[k]);
      below = row;
    }
  };
  let at = s0;
  for (const o of holes.length > 1 ? [...holes].sort((a, b) => a.s0 - b.s0) : holes) {
    strip(at, o.s0, y0, y1);
    strip(o.s0, o.s1, y0, Math.min(y1, o.y0));
    strip(o.s0, o.s1, Math.max(y0, o.y1), y1);
    at = o.s1;
  }
  strip(at, s1, y0, y1);
}
