// Small and middle-sized temples with few triangles, built from the heights the records give: wall (bada), spire (gandi), crown (mastaka).
// The kit's towers are made for the great monuments; these have the same plan geometry and stone skin at a tenth of the cost.
// Every piece is drawn around the origin with its base at y = 0 and its front towards -z. b is a PieceBuilder (fast.js).
import { makeRng, rotation, trs } from '../deps.js';
import { ribbed } from '../kit/crown.js';
import { closedDoor, lion, medallion, mundi, onFace } from '../kit/ornament.js';
import { rathaRing } from '../kit/plan.js';
import { gandiScale, stoneShade } from '../kit/rekha.js';
import { lid } from '../kit/skin.js';

const WHITE = [255, 255, 255];
const NORTH = ['north'];

/** One look for a whole unit. band: second colour for mouldings and cornices when a temple is painted in two colours. */
export const finish = (material, tint = WHITE, band = null) => ({ material, tint, band });

export const painter = (b, look, seed) => {
  const shade = stoneShade(makeRng(seed), look.tint);
  const bandShade = look.band ? stoneShade(makeRng(seed + 7), look.band) : shade;
  return {
    stone: () => b.use(look.material, look.tint),
    trim: () => b.use(look.material, look.band ?? look.tint),
    row: (ring, y, ao = 1, band = false) => ({ ring, y, ao, mat: look.material, rgb: (band ? bandShade : shade)() }),
  };
};

/** Plan of a wall: extreme faces are the given size at every level of detail, so silhouettes agree. */
function planOf(w, d, ratha, detail, depthRatio) {
  const size = Math.min(w, d);
  const most = [7, 3, 1][detail];
  const r = Math.min(ratha, most);
  return { hx: w / 2, hz: d / 2, ratha: r, step: r === 1 ? 0 : (depthRatio * size) / ((r - 1) / 2) };
}

/** Concave plan corners darker than the kit default: they carry the upright ribs of a tower that has no real chases. */
const ribbedRing = (plan, dark) => {
  const r = rathaRing(plan);
  return dark ? { ...r, ao: r.ao.map((v) => (v < 1 ? dark : v)) } : r;
};

// Foot mouldings by number: [projection, height as a share of the foot, light].
const FOOT = [
  [[0, 0, 0.7]],
  [[1, 0, 0.66], [1, 0.7, 1], [0.1, 1, 0.62]],
  [[1, 0, 0.66], [1, 0.4, 1], [0.2, 0.52, 0.6], [0.85, 0.76, 1], [0.1, 1, 0.62]],
  [[1, 0, 0.66], [1, 0.24, 1], [0.2, 0.33, 0.6], [0.95, 0.5, 1], [0.2, 0.65, 0.6], [0.75, 0.82, 1], [0.1, 1, 0.62]],
];
const CORNICE = [
  [],
  [[0.05, 0, 0.6], [1, 0.3, 1], [0.9, 1, 1]],
  [[0.05, 0, 0.6], [0.75, 0.16, 1], [0.7, 0.45, 1], [0.2, 0.52, 0.6], [1.2, 0.7, 1], [1.1, 1, 1]],
];

/**
 * Rows of the vertical wall. e: projection of the mouldings. kind 'tri' (foot, wall, cornice) or 'pancha' (with a waist band).
 * foot: number of foot mouldings, 0 for a wall that stands buried in the ground.
 */
export function wallRows(p, plan, h, { kind, e, detail, foot = 3, cornice = 2 }) {
  const rows = [];
  const add = (off, f, ao, band) => rows.push(p.row(ribbedRing({ ...plan, off: off * e }, detail === 0 ? 0.6 : 0), f * h, ao, band));
  if (detail === 2) {
    add(0.6, 0);
    add(0.4, 1);
    return rows;
  }
  const f0 = foot ? 0.08 * foot : 0;
  if (detail === 1) {
    if (foot) add(0.9, 0, 0.8, true);
    add(foot ? 0.1 : 0, f0, 0.9);
    add(0, 0.81);
    add(1, 0.86, 1, true);
    add(0.95, 1, 1, true);
    return rows;
  }
  for (const [o, y, ao] of FOOT[foot]) add(o, y * f0, ao, y < 1 && foot > 0);
  if (kind === 'pancha') {
    add(0, 0.47, 0.95, true);
    add(0.75, 0.505, 1, true);
    add(0, 0.545, 0.62);
  }
  for (const [o, y, ao] of CORNICE[cornice]) add(o, 0.8 + 0.2 * y, ao, true);
  return rows;
}

/** How far everything reaches below its base: the ground of the town slopes, and no temple may hang over it. */
export const DEEP = 0.8;
/** The lowest moulding of a body runs down into the ground, darker towards the soil. */
export const rooted = (rows) => [{ ...rows[0], y: -DEEP, ao: 0.1 }, ...rows.slice(1)];

/** Closed door in a stone frame; from the middle distance only frame and leaf. */
export function entrance(b, detail, { w, h, leaf = 'wood_old' }, d, stone) {
  if (detail === 0) return closedDoor(b, w, h, { d, stone, bands: 1, leaf });
  stone();
  b.box(-0.64 * w, 0, -0.3, 0.64 * w, 1.24 * h, d, ['north', 'bottom']);
  return b.use(leaf, WHITE, 0.75).quad([-w / 2, 0, d + 0.02], [w / 2, 0, d + 0.02], [w / 2, h, d + 0.02], [-w / 2, h, d + 0.02]);
}

const CROWN = [
  (b) => {
    b.lathe(0, 0, [[0.62, 0], [0.56, 0.06], [0.56, 0.34]], 12);
    ribbed(b, [[0.55, 0.31], [0.93, 0.42], [1, 0.63], [0.5, 0.95]], { ribs: 18, depth: 0.11 });
    b.lathe(0, 0, [[0.44, 0.88], [0.72, 1], [0.6, 1.18], [0.2, 1.36]], 12); // starts inside the cushion, or the sky shows between the ribs
  },
  (b) => {
    b.lathe(0, 0, [[0.56, 0], [0.56, 0.34]], 8);
    b.lathe(0, 0, [[0.55, 0.31], [0.97, 0.5], [0.94, 0.78], [0.5, 0.95]], 8);
    b.lathe(0, 0, [[0.5, 0.95], [0.7, 1.02], [0.2, 1.36]], 8);
  },
  (b) => b.lathe(0, 0, [[0.62, 0], [1, 0.5], [0.8, 1], [0, 2.1]], 5),
];
const TIP = {
  pot: [(b) => b.lathe(0, 0, [[0.17, 1.34], [0.33, 1.6], [0.26, 1.78], [0.12, 1.86], [0.18, 1.92], [0, 2.1]], 8), (b) => b.lathe(0, 0, [[0.2, 1.36], [0.33, 1.62], [0.1, 1.88], [0, 2.1]], 6)],
  linga: [(b) => b.lathe(0, 0, [[0.24, 1.33], [0.27, 1.5], [0.27, 1.82], [0.18, 2.02], [0, 2.1]], 10), (b) => b.lathe(0, 0, [[0.27, 1.33], [0.27, 1.82], [0, 2.1]], 6)],
};

/** Neck, ribbed cushion, lid and pot; h: height of the whole mastaka. tip 'linga' replaces the pot by a smooth rounded stone. */
export function smallCrown(b, h, detail, tip = 'pot') {
  b.stamp(`crown-${detail}`, h / 2.1, CROWN[detail]);
  if (detail < 2) b.stamp(`tip-${tip}-${detail}`, h / 2.1, TIP[tip][detail]);
}

const BELL = [
  (b) => b.lathe(0, 0, [[0.6, -0.01], [1.2, 0], [1.3, 0.08], [1.24, 0.24], [0.95, 0.56], [0.42, 0.9]], 16),
  (b) => b.lathe(0, 0, [[1.28, 0], [1.1, 0.4], [0.42, 0.9]], 8),
  (b) => b.lathe(0, 0, [[1.25, 0], [0.5, 0.9], [0.6, 1.4], [0, 2.2]], 5),
];

/** Bell and small crown on a stepped roof. */
export function bellCrown(b, h, detail) {
  const r = h / 2.2;
  b.stamp(`bell-${detail}`, r, BELL[detail]);
  if (detail < 2) b.at(trs(0, 0.88 * r, 0), () => smallCrown(b, 1.32 * r, 1));
}

/**
 * Curved tower. wall, spire, crown: heights in metres (crown 0 = broken off). Options:
 * ratha 1|3|5|7, bada, storeys, foot, cornice, curve, door { w, h }, medal (height of a medallion on the front as a share of the spire),
 * guard { t, size } (lion on the front), niches (sides that carry one), look: finish(), tip.
 */
export function tower(b, detail, o) {
  const { w, d = w, wall, spire, crown, ratha = 5, bada = 'tri', storeys = 5, foot = 3, cornice = 2, curve = [0.13, 0.29, 3], look, seed = 1, door, medal, guard, niches = [], tip } = o;
  const p = painter(b, look, seed);
  const size = Math.min(w, d);
  const plan = planOf(w, d, ratha, detail, 0.085);
  const s = gandiScale(curve);
  const e = 0.024 * size;
  const rows = wallRows(p, plan, wall, { kind: bada, e, detail, foot, cornice });
  const push = (t, off, ao) => {
    const k = s(t);
    rows.push(p.row(ribbedRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, off }, [0.42, 0.55, 0][detail]), wall + spire * t, ao));
  };
  if (detail === 0) {
    for (let i = 0; i < storeys; i++) {
      push((i + 0.02) / storeys, -0.35 * e, 0.58);
      push((i + 0.16) / storeys, 0.35 * e, 1);
    }
  } else {
    for (const t of detail === 1 ? [0.01, 0.38, 0.74] : [0.02, 0.62]) push(t, 0, 1);
  }
  push(1, 0, 0.85);
  b.bands(rooted(rows));
  p.stone();
  lid(b, rows.at(-1).ring, wall + spire);
  if (crown) b.at(trs(0, wall + spire, 0), () => smallCrown(b, crown, detail, tip));
  if (detail === 2) return;
  if (door) onFace(b, 2, 0, door.y ?? 0, d / 2 + 0.4 * e, () => entrance(b, detail, door, Math.max(0.1, 1.6 * e), p.trim));
  if (detail) return;
  // The front of the spire leans back, and what is set on it leans with it.
  const lean = (t) => rotation(1, 0, 0, -Math.atan(((s(t) - s(t + 0.15)) * d) / 2 / (0.15 * spire)));
  if (medal) onFace(b, 2, 0, wall + spire * medal, (d / 2) * s(medal), () => b.at(lean(medal), () => medallion(p.stone(), 0.19 * size, 1.8 * e)));
  if (guard) onFace(b, 2, 0, wall + spire * guard.t, (d / 2) * s(guard.t) - 0.1 * guard.size, () => lion(p.stone(), guard.size, { quality: 0 }));
  for (const side of niches) onFace(b, side, 0, 0.29 * wall, (side % 2 ? w : d) / 2, () => mundi(p.stone(), 0.3 * size, 0.47 * wall, 2 * e, { roof: 'khakhara', figure: false }));
}

/** Hall under a stepped pyramid. roof: height of the slabs, crown: bell and pot (0 = none). tiers: number of slabs. */
export function steppedHall(b, detail, o) {
  const { w, d = w, wall, roof, crown, tiers = 5, ratha = 3, bada = 'tri', foot = 3, cornice = 2, top = 0.3, overhang = 0.05, look, roofEdgeBand = false, seed = 1, door, windows = [], niches = [], buried = true } = o;
  const p = painter(b, look, seed);
  const size = Math.min(w, d);
  const e = 0.022 * size;
  const plan = planOf(w, d, detail ? 1 : ratha, detail, 0.055);
  const rows = wallRows(p, plan, wall, { kind: bada, e, detail, foot, cornice });
  const push = (t, off, ao, band = false) => {
    const k = 1 + 2 * overhang + (top - 1 - 2 * overhang) * t;
    rows.push(p.row(ribbedRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, off }, detail === 0 ? 0.6 : 0), wall + roof * t, ao, band));
  };
  const n = [tiers, Math.min(3, tiers), 1][detail];
  for (let i = 0; i < n; i++) {
    if (detail === 2) {
      push(0.02, 0, 1);
      push(0.14, 0, 1);
      continue;
    }
    push((i + 0.02) / n, -1.5 * e, 0.5, roofEdgeBand);
    push((i + 0.28) / n, 0, 0.95);
    push((i + 0.72) / n, 0, 1);
  }
  push(1, 0, 0.8);
  b.bands(buried ? rooted(rows) : rows); // a roof that stands on posts has no root
  p.stone();
  lid(b, rows.at(-1).ring, wall + roof);
  if (crown) b.at(trs(0, wall + roof, 0), () => bellCrown(b, crown, detail));
  if (detail === 2) return;
  if (door) onFace(b, 2, 0, door.y ?? 0, d / 2 + 0.4 * e, () => entrance(b, detail, door, Math.max(0.1, 1.6 * e), p.trim));
  if (detail) return;
  for (const k of windows) onFace(b, k.side, 0, k.y, (k.side % 2 ? w : d) / 2, () => grille(b, k.w, k.h, { look: p.trim }));
  for (const side of niches) onFace(b, side, 0, 0.29 * wall, (side % 2 ? w : d) / 2, () => mundi(p.stone(), 0.2 * size, 0.47 * wall, 2 * e, { figure: false }));
}

/** Window with upright bars over a dark ground: nothing to see behind it. */
export function grille(b, w, h, { look, bars = 5 }) {
  b.use('flat', [30, 27, 24], 0.6).quad([-w / 2, 0, 0.012], [w / 2, 0, 0.012], [w / 2, h, 0.012], [-w / 2, h, 0.012]);
  look();
  const f = 0.12 * Math.min(w, h);
  b.box(-w / 2 - f, -f, -0.02, w / 2 + f, 0, 0.1, NORTH);
  b.box(-w / 2 - f, h, -0.02, w / 2 + f, h + f, 0.1, NORTH);
  for (let i = 0; i < bars; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / bars;
    b.box(x - (0.18 * w) / bars, 0, -0.02, x + (0.18 * w) / bars, h, 0.05, ['north', 'top', 'bottom']);
  }
}

/** Shallow stone porch: two jambs and a lintel under a sloping slab, standing `depth` out of a front at z. The door sits inside; open: its height.
 * Its back lies well inside the wall, which draws in between its mouldings. */
export function porch(b, detail, { w, h, depth, z, look, open = 0.78 * h }) {
  const stone = () => b.use(look.material, look.band ?? look.tint);
  const j = 0.22 * w;
  const back = z + 0.35;
  stone();
  if (detail === 2) return depth > 0.6 ? b.box(-w / 2, -DEEP, z - depth, w / 2, h, back, ['bottom', 'south']) : b;
  const top = open;
  b.box(-w / 2, -DEEP, z - depth, -w / 2 + j, top, back, ['bottom', 'south']);
  b.box(w / 2 - j, -DEEP, z - depth, w / 2, top, back, ['bottom', 'south']);
  b.box(-w / 2 + j, -DEEP, z - depth + 0.03, w / 2 - j, 0.07, back, ['bottom', 'south', 'east', 'west']); // sill, above the 5 cm of a paved court
  b.box(-w / 2, top, z - depth, w / 2, 0.88 * h, back, ['south']);
  const o = 0.08;
  const y = 0.88 * h;
  b.box(-w / 2 - o, y, z - depth - o, w / 2 + o, y + 0.04 * h, back, ['south']);
  b.quad([-w / 2, y + 0.04 * h, z - depth], [-w / 2, y + 0.04 * h, back], [-w / 4, h, back], [-w / 4, h, z - depth * 0.4]);
  b.quad([w / 2, y + 0.04 * h, back], [w / 2, y + 0.04 * h, z - depth], [w / 4, h, z - depth * 0.4], [w / 4, h, back]);
  b.quad([w / 2, y + 0.04 * h, z - depth], [-w / 2, y + 0.04 * h, z - depth], [-w / 4, h, z - depth * 0.4], [w / 4, h, z - depth * 0.4]);
  b.quad([-w / 4, h, back], [w / 4, h, back], [w / 4, h, z - depth * 0.4], [-w / 4, h, z - depth * 0.4]);
  const x = w / 2 - j;
  b.use('wood_old', WHITE, 0.6).quad([x, 0, z - 0.02], [-x, 0, z - 0.02], [-x, top, z - 0.02], [x, top, z - 0.02]);
  stone();
  return b;
}

/** Worn paving of the temple floors: as warm and as dull as the stone above it. */
export const WORN = [196, 176, 150];

/** Low platform with a paved top. half: half width. */
export function plinth(b, detail, { half, z0, z1, h, look, paving = 'stone_paving' }) {
  b.use(look.material, look.band ?? look.tint);
  if (detail === 2) return b.box(-half, -DEEP, z0, half, h, z1, ['bottom']);
  b.box(-half, -DEEP, z0, half, h - 0.06, z1, ['bottom', 'top']);
  return b.use(paving, WORN).box(-half - 0.03, h - 0.06, z0 - 0.03, half + 0.03, h, z1 + 0.03);
}

/** Free steps in front of an edge at z, going down towards -z. levels: heights of the treads from the top one down. */
export function steps(b, detail, { w, z, levels, run, look }) {
  b.use(look.material, look.tint);
  if (detail === 2) return;
  levels.forEach((y, i) => b.box(-w / 2, -DEEP, z - (i + 1) * run, w / 2, y, z - i * run, ['bottom', 'south']));
}

/** Bell on a short chain, hung at the origin. */
export function bell(b, r) {
  b.use('metal_rust').box(-0.012, 0, -0.012, 0.012, 0.16, 0.012, ['top', 'bottom']);
  b.use('brass').lathe(0, 0, [[r, -1.7 * r], [0.82 * r, -1.35 * r], [0.6 * r, -0.5 * r], [0.28 * r, -0.06 * r], [0, 0]], 8);
}

/** Trident of iron bars on a round foot, h metres high. */
export function trident(b, h, tint = [70, 66, 62]) {
  const r = 0.013 * h + 0.006;
  b.use('metal_paint', tint);
  b.tube([[0, 0, 0], [0, h, 0]], r, 5);
  for (const s of [-1, 1]) b.tube([[0, 0.72 * h, 0], [s * 0.09 * h, 0.74 * h, 0], [s * 0.12 * h, 0.82 * h, 0], [s * 0.085 * h, 0.96 * h, 0]], r, 5);
}

/** Pennant on a staff, planted at the origin. Plain cloth, no emblem. */
export function pennant(b, h, rgb, detail) {
  if (detail < 2) b.use('metal_paint', [150, 140, 120]).box(-0.018, 0, -0.018, 0.018, h, 0.018, ['bottom']);
  b.use('cloth', rgb);
  const [a, c, t] = [[0.02, 0.97 * h, 0], [0.02, 0.62 * h, 0], [0.42 * h, 0.74 * h, 0.06 * h]];
  b.face(c, t, a);
  b.face(a, t, c);
}

/** Masonry pedestal with a tulsi plant: a small square altar, open to the sky. */
export function tulsi(b, tint, seed) {
  const s = 0.29;
  b.use('plaster_paint', tint);
  b.box(-s - 0.07, -0.1, -s - 0.07, s + 0.07, 0.14, s + 0.07, ['bottom']);
  b.box(-s, 0.14, -s, s, 0.72, s, ['bottom', 'top']);
  b.box(-s - 0.05, 0.72, -s - 0.05, s + 0.05, 0.82, s + 0.05);
  const rng = makeRng(seed);
  b.use('flat', [66, 88, 44]);
  for (let i = 0; i < 5; i++) {
    const a = rng.range(0, 6.28);
    const k = i ? 0.13 : 0;
    b.ellipsoid(Math.cos(a) * k, 1 + rng.range(-0.05, 0.12), Math.sin(a) * k, 0.12, 0.17, 0.12, 5, 3);
  }
}
