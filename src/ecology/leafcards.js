// Original leaf-card pictures, drawn from formulas: no photograph, scan or downloaded texture is involved.
// rgb is a neutral light grey pattern (species colour comes from the vertex tint), alpha is coverage. u runs right, v runs up.
import { makeRng } from '../shared/rng.js';

const TAU = Math.PI * 2;

/** Half width of a leaf at t in [0, 1] from stalk to tip, relative to its greatest half width. */
const OUTLINE = {
  ovate: (t) => Math.sin(Math.PI * t ** 0.75),
  lance: (t) => Math.sin(Math.PI * t ** 0.9) ** 0.8,
  heart: (t) => (t < 0.72 ? Math.sin(Math.PI * Math.min(1, t / 0.72) ** 0.6) ** 0.7 : 0) + 0.1 * Math.max(0, 1 - Math.abs(t - 0.75) / 0.25),
  blade: (t) => (1 - t) ** 0.6,
  banana: (t) => Math.sin(Math.PI * t ** 0.8) ** 0.45,
};

class Card {
  constructor(size) {
    this.size = size;
    this.rgb = new Float32Array(size * size);
    this.a = new Float32Array(size * size);
  }

  /** One leaf: stalk point, direction, length and greatest half width in card units. */
  leaf(shape, x, y, angle, length, half, tone, notch = 0) {
    const { size } = this;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const reach = length + half;
    const lo = (v) => Math.max(0, Math.floor((v - reach) * size));
    const hi = (v) => Math.min(size - 1, Math.ceil((v + reach) * size));
    const soft = 0.75 / size;
    for (let j = lo(y); j <= hi(y); j++) {
      for (let i = lo(x); i <= hi(x); i++) {
        const [px, py] = [(i + 0.5) / size - x, (j + 0.5) / size - y];
        const t = (px * c + py * s) / length;
        if (t < 0 || t > 1) continue;
        const across = -px * s + py * c;
        let w = half * OUTLINE[shape](t);
        if (notch) w *= 1 - notch * (Math.sin(t * 60 + Math.sign(across) * 2) > 0.86 ? 0.8 : 0); // wind-torn banana blade
        const cover = Math.min(1, Math.max(0, (w - Math.abs(across)) / soft + 0.5));
        const k = j * size + i;
        if (cover <= this.a[k] * 0.5) continue;
        const rib = Math.abs(across) < 0.6 / size + half * 0.05 ? 0.1 : 0;
        this.rgb[k] = Math.min(1, tone * (0.86 + 0.14 * (Math.abs(across) / (w || 1))) + rib);
        this.a[k] = Math.max(this.a[k], cover);
      }
    }
  }
}

const DRAW = {
  broad: (c, r) => rosette(c, r, 'ovate', 30, [0.17, 0.25], 0.36),
  lance: (c, r) => rosette(c, r, 'lance', 34, [0.24, 0.34], 0.17),
  heart: (c, r) => rosette(c, r, 'heart', 26, [0.18, 0.25], 0.46),
  herb: (c, r) => rosette(c, r, 'ovate', 46, [0.09, 0.15], 0.42),
  trifoliate: (c, r) => {
    for (let k = 0; k < 16; k++) {
      const [x, y, a] = [r.range(0.2, 0.8), r.range(0.2, 0.8), r.range(0, TAU)];
      for (const d of [-0.9, 0, 0.9]) c.leaf('ovate', x, y, a + d, d ? 0.12 : 0.16, 0.04, r.range(0.72, 0.95));
    }
  },
  pinnate: (c, r) => {
    for (let k = 0; k < 9; k++) {
      const [x, y, a] = [0.5 + r.range(-0.12, 0.12), 0.5 + r.range(-0.12, 0.12), (k / 9) * TAU + r.range(-0.2, 0.2)];
      const tone = r.range(0.72, 0.95);
      for (let p = 1; p <= 8; p++) {
        const t = p * 0.045;
        for (const side of [-1, 1]) c.leaf('lance', x + Math.cos(a) * t, y + Math.sin(a) * t, a + side * 1.05, 0.12, 0.02, tone * r.range(0.9, 1.05));
      }
    }
  },
  // One palm frond, stalk at u = 0, tip at u = 1.
  frond: (c, r) => {
    c.leaf('blade', 0, 0.5, 0, 1, 0.022, 0.95);
    for (let k = 0; k < 44; k++) {
      const t = 0.06 + (0.92 * k) / 44;
      const reach = 0.62 * Math.sin(Math.PI * (0.12 + 0.84 * t)) ** 0.7;
      for (const side of [-1, 1]) c.leaf('blade', t, 0.5, side * (1.15 - 0.55 * t), Math.min(reach, 0.5), 0.0125, r.range(0.7, 0.95));
    }
  },
  banana: (c) => c.leaf('banana', 0, 0.5, 0, 1, 0.42, 0.88, 1),
  // Blades rising from v = 0.
  grass: (c, r) => {
    for (let k = 0; k < 34; k++) c.leaf('blade', r.range(0.3, 0.7), 0, Math.PI / 2 + r.gauss(0, 0.32), r.range(0.45, 0.98), 0.016, r.range(0.68, 0.98));
  },
};

function rosette(c, r, shape, count, [lo, hi], slim) {
  for (let k = 0; k < count; k++) {
    const a = k * 2.399963 + r.range(-0.3, 0.3); // golden angle keeps the card evenly filled
    const d = 0.3 * Math.sqrt((count - k) / count); // outer leaves first, so that inner ones lie on top
    const l = r.range(lo, hi);
    c.leaf(shape, 0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d, a + r.range(-0.5, 0.5), Math.min(l, 0.48 - d + 0.02), (l * slim) / 2 + 0.004, r.range(0.7, 0.96));
  }
}

export const CARDS = Object.freeze(Object.keys(DRAW));

/** MeshData.texture value of a card. */
export const cardKey = (name) => `leaf:${name}`;

/** { size, rgba } with straight alpha; empty texels carry the mean leaf tone so that mipmaps show no dark rim. */
export function buildLeafCard(name, size = 256) {
  if (!DRAW[name]) throw new Error(`unknown leaf card "${name}"`);
  const card = new Card(size);
  DRAW[name](card, makeRng('leaf-card', name));
  let [sum, n] = [0, 0];
  card.a.forEach((a, k) => {
    if (a > 0.5) {
      sum += card.rgb[k];
      n++;
    }
  });
  const mean = sum / Math.max(1, n);
  const rgba = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    const tone = Math.round(255 * (card.a[k] > 0 ? card.rgb[k] : mean));
    rgba.set([tone, tone, tone, Math.round(255 * card.a[k])], k * 4);
  }
  return { size, rgba };
}
