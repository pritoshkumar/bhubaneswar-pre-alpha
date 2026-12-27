// Rajarani only: the clustered tower, its crowns, and the masonry around the hall windows.
//
// Composition follows dated exterior photographs looked at for reference (listed in WORKER_RESULT.md); no picture, texture or
// carving is copied. Seen there: wall piers with a stacked foot, a swelling fluted course, two wall storeys and a corbelled
// cornice; every pier carries its own small tower (shaft, neck, ribbed cushion, cap, pot); bigger ones stand behind it on the
// middle of each side. Every size below the published outline and height is modelled. The wall panels stay empty: what the
// real ones hold is figure sculpture, and none is invented here.
import { trs } from '../deps.js';
import { ribbed } from '../kit/crown.js';
import { medallion, onFace } from '../kit/ornament.js';
import { rect } from '../kit/site.js';
import { lid, skin } from '../kit/skin.js';

// One sandstone family. The tints bring the two baked textures to nearly the same mean colour.
export const WARM = { sandstone_red: [255, 226, 197], sandstone_plain: [255, 217, 183] };
const RED = 'sandstone_red';
const PLAIN = 'sandstone_plain';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const hash = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** Tint of one laid course: a few percent lighter or darker, a little redder or more yellow; high courses are duller. */
export function courseTint(mat, i, high = 0) {
  const light = 0.925 + 0.075 * hash(i);
  const hue = (hash(i + 57) - 0.5) * 0.05;
  const [r, g, b] = WARM[mat];
  return [r * light * (1 - 0.07 * high), g * light * (1 + hue) * (1 - 0.03 * high), Math.min(255, b * light * (1 + 1.6 * hue) * (1 + 0.02 * high))];
}
const use = (b, mat, i = 3, ao = 1) => b.use(mat, courseTint(mat, i), ao);

/* ------------------------------------------------------------------ plan rings with a separate offset for every pier */

/**
 * Plan with projections: cuts = [] (square), [a] (three per side) or [a, b] (five). offs[k] moves pier k only (0 = corner,
 * last = middle), so that ribbed corners can stand next to a smooth middle. kind: pier of each segment, 9 = the chase between.
 */
function pierRing({ hx, hz, cuts, step, groove, chase }, offs, [ox, oz] = [0, 0]) {
  const L = cuts.length;
  const per = groove ? 3 : 2; // points at each cut
  const off = (k) => (typeof offs === 'number' ? offs : offs[k]);
  const corner = [hx - L * step, hz - L * step];
  const pts = [];
  const ao = [];
  const kind = [];
  const side = [];
  for (let s = 0; s < 4; s++) {
    const c = corner[s % 2];
    const face = s % 2 ? hx : hz;
    const left = [[-c - off(0), face - L * step + off(0), 1, 0]];
    cuts.forEach((cut, i) => {
      const w = cut * c;
      const d = face - (L - i) * step;
      left.push([-w - groove, d + off(i), 1, 9]);
      if (groove) left.push([-w - 0.4 * groove, d - chase, 0.5, 9]);
      left.push([-w, d + step + off(i + 1), 1, i + 1]);
    });
    const right = left.slice(1).reverse().map(([t, d, a], j) => [-t, d, a, j % per === per - 1 ? L - 1 - (j + 1 - per) / per : 9]);
    for (const [t, d, a, k] of [...left, ...right]) {
      const [x, z] = [[t, d], [d, -t], [-t, -d], [-d, t]][s];
      pts.push([x + ox, z + oz]);
      ao.push(a);
      kind.push(k);
      side.push(s);
    }
  }
  return { pts, ao, kind, side };
}

/** Skin between rows { ring, y, light, mats(kind) -> material, seed, high }. hide(segment side) leaves out whole sides. */
function stack(b, rows, hide) {
  const first = rows[0].ring;
  const n = first.pts.length;
  const u = [0];
  for (let i = 0; i < n; i++) u.push(u[i] + Math.hypot(first.pts[(i + 1) % n][0] - first.pts[i][0], first.pts[(i + 1) % n][1] - first.pts[i][1]));
  for (let r = 0; r + 1 < rows.length; r++) {
    const lo = rows[r];
    const hi = rows[r + 1];
    for (let i = 0; i < n; i++) {
      if (hide?.(first.side[i])) continue;
      const j = (i + 1) % n;
      const [a, c, d, e] = [lo.ring.pts[i], lo.ring.pts[j], hi.ring.pts[j], hi.ring.pts[i]];
      const wide = Math.max(Math.hypot(c[0] - a[0], c[1] - a[1]), Math.hypot(d[0] - e[0], d[1] - e[1]));
      const tall = Math.hypot(hi.y - lo.y, e[0] - a[0], e[1] - a[1]) + Math.hypot(hi.y - lo.y, d[0] - c[0], d[1] - c[1]);
      if (wide < 2e-3 || tall < 2e-3) continue;
      const mat = lo.mats(lo.ring.kind[i]);
      b.use(mat, courseTint(mat, lo.seed, lo.high ?? 0));
      b.quad([a[0], lo.y, a[1]], [c[0], lo.y, c[1]], [d[0], hi.y, d[1]], [e[0], hi.y, e[1]], {
        u0: u[i], v0: lo.y,
        ao: [lo.ring.ao[i] * lo.light, lo.ring.ao[j] * lo.light, hi.ring.ao[j] * hi.light, hi.ring.ao[i] * hi.light],
      });
    }
  }
}

/** Lid over a ring; points that coincide are dropped first. */
const cover = (b, ring, y) => b.cap(ring.pts.filter(([x, z], i, all) => { const [p, q] = all[(i + 1) % all.length]; return Math.hypot(p - x, q - z) > 1e-4; }), [], y);

/* ------------------------------------------------------------------ crowns */

/** Crown of a small tower: narrow neck, ribbed cushion, low cap, pot. Height 1.9 r. */
const MINI_CROWN = 1.9;
function miniCrown(b, x, y, z, r, detail, seed) {
  b.at(trs(x, y, z), () => {
    const p = (list) => list.map(([a, h]) => [a * r, h * r]);
    use(b, RED, seed, 0.72);
    if (detail === 2) return void b.lathe(0, 0, p([[0.6, -0.1], [0.98, 0.45], [0.55, 0.9], [0, 1.9]]), 5);
    b.lathe(0, 0, p([[0.62, -0.16], [0.6, 0.3]]), detail ? 5 : 12);
    use(b, RED, seed + 1);
    if (detail) b.lathe(0, 0, p([[0.6, 0.24], [0.97, 0.52], [0.86, 0.86], [0.42, 1.12], [0.2, 1.3], [0, 1.9]]), 7);
    else {
      ribbed(b, p([[0.58, 0.24], [0.86, 0.28], [1, 0.44], [1, 0.64], [0.86, 0.82], [0.56, 0.88]]), { ribs: 16, perRib: 2, depth: 0.14 });
      use(b, RED, seed + 2);
      b.lathe(0, 0, p([[0.56, 0.86], [0.66, 0.92], [0.6, 1.02], [0.34, 1.16], [0.17, 1.22], [0.15, 1.3], [0.28, 1.4], [0.29, 1.52], [0.13, 1.66], [0.16, 1.72], [0, 1.9]]), 8);
    }
  });
}

/** Main crown. y = 0 at the tower top, h = height to the tip. */
function mainCrown(b, detail, h) {
  const R = 2.2;
  const seg = [40, 14, 8][detail];
  use(b, RED, 5, 0.7);
  b.lathe(0, 0, detail === 2 ? [[1.62, -0.02], [1.46, 0.62]] : [[1.62, -0.02], [1.5, 0.08], [1.46, 0.42]], seg);
  const cushion = [[1.44, 0.34], [1.86, 0.36], [2.1, 0.5], [R, 0.74], [R, 0.98], [2.08, 1.22], [1.8, 1.42], [1.3, 1.52]];
  use(b, RED, 9);
  if (detail === 0) ribbed(b, cushion, { ribs: 44, perRib: 3, depth: 0.1 });
  else b.lathe(0, 0, (detail === 1 ? cushion : [cushion[0], cushion[3], cushion[4], cushion[7]]).map(([r, y]) => [r * 0.97, y]), seg);
  use(b, PLAIN, 12);
  const pot = [[1.3, 1.5], [1.42, 1.56], [1.36, 1.68], [1.08, 1.82], [0.6, 1.95], [0.34, 2.0], [0.28, 2.07], [0.42, 2.14], [0.52, 2.27], [0.52, 2.4], [0.4, 2.53], [0.2, 2.6], [0.18, 2.65], [0.29, 2.7], [0.24, 2.77], [0.08, 2.84], [0, h]];
  b.lathe(0, 0, detail === 0 ? pot : detail === 1 ? pot.filter((_, i) => i % 2 === 0) : [[1.3, 1.46], pot[5], pot[8], pot[16]], [24, 14, 8][detail]);
}

/* ------------------------------------------------------------------ one small tower */

/**
 * Small rekha tower. centre(y) -> [x, z] of its axis at height y (it leans with the tower behind). y0..y1: shaft.
 * w, d: half sizes at its foot. storeys: groups of three courses closed by a rounded one.
 */
function miniature(b, detail, { centre, y0, y1, w, d = w, storeys, seed, hide }) {
  const h = y1 - y0;
  const k = (f) => 1 - 0.05 * f - 0.36 * f ** 5;
  const rows = [];
  const at = (y, sc, offs, light, mats) => {
    const plan = { hx: w * sc, hz: d * sc, cuts: detail === 2 ? [] : [0.46], step: 0.1 * w * sc, groove: 0.07 * w * sc, chase: 0.1 * w * sc };
    rows.push({ ring: pierRing(plan, offs, centre(y)), y, light, seed: seed + rows.length * 3, high: clamp01((y - 5) / 9), mats });
  };
  const body = (kind) => (kind === 1 ? PLAIN : RED);
  const collar = () => RED;
  if (detail === 2) {
    at(y0, 1, 0, 0.9, collar);
    at(y0 + 0.6 * h, k(0.6), 0, 1, collar);
    at(y1, k(1), 0, 1, collar);
  } else {
    // Rounded collar on which the shaft stands.
    const c = 0.1 * w;
    if (detail === 0) {
      at(y0, 1, c * 0.4, 0.75, collar);
      at(y0 + 0.05, 1, c * 1.3, 1, collar);
      at(y0 + 0.13, 1, c * 1.3, 1, collar);
      at(y0 + 0.18, 1, c * 0.3, 0.75, collar);
    } else at(y0, 1, c, 0.9, collar);
    const f0 = detail ? 0.02 : 0.22 / h;
    for (let s = 0; s < storeys; s++) {
      const a = f0 + ((1 - f0) * s) / storeys;
      const span = (1 - f0) / storeys;
      const n = 0.055 * w; // depth of the bed between two courses, corner piers only
      if (detail === 1) {
        at(y0 + h * (a + 0.1 * span), k(a), [-n, 0], 0.8, body);
        at(y0 + h * (a + 0.8 * span), k(a + 0.8 * span), [n, 0], 1, body);
        continue;
      }
      for (let q = 0; q < 4; q++) {
        const f = a + (span * q) / 4;
        const round = q === 3;
        const o = round ? 0.075 * w : 0.02 * w;
        at(y0 + h * f, k(f), [-n, 0], 0.74, body);
        at(y0 + h * (f + 0.07 * span), k(f), [o * (round ? 0.6 : 1), 0], 0.95, body);
        if (round) at(y0 + h * (f + 0.12 * span), k(f + 0.1 * span), [o, 0], 1, body);
        at(y0 + h * (f + 0.2 * span), k(f + 0.2 * span), [o * (round ? 0.5 : 1), 0], 1, body);
      }
    }
    at(y1, k(1), [-0.04 * w, 0], 0.85, collar);
  }
  stack(b, rows, hide);
  if (hide && detail < 2) {
    // Sides towards the tower: plain, but closed, for a look through the gaps from above or from the side.
    const plain = [];
    const spans = detail ? 2 : 6;
    for (let i = 0; i <= spans; i++) {
      const f = i / spans;
      plain.push({ ring: pierRing({ hx: 0.88 * w * k(f), hz: (d - 0.12 * w) * k(f), cuts: [], step: 0, groove: 0, chase: 0 }, 0, centre(y0 + f * h)), y: y0 + f * h, light: 0.7, seed, mats: collar });
    }
    stack(b, plain, (s) => !hide(s));
  }
  if (detail === 0 && w > 0.8) {
    // Winding stem on the smooth middle band.
    const stem = [];
    const steps = storeys * 6;
    for (let j = 0; j <= steps; j++) {
      const f = 0.1 + (0.86 * j) / steps;
      const [x, z] = centre(y0 + f * h);
      stem.push([x + 0.17 * w * k(f) * Math.sin((j * Math.PI) / 3), y0 + f * h, z + d * k(f) + 0.004]);
    }
    use(b, PLAIN, seed + 8);
    b.tube(stem, 0.03 * w + 0.006, 3, { caps: false });
  }
  use(b, RED, seed, 0.85);
  cover(b, rows.at(-1).ring, y1);
  const [cx, cz] = centre(y1);
  miniCrown(b, cx, y1, cz, 0.78 * w, detail, seed + 40);
}

/* ------------------------------------------------------------------ the tower */

/** width, depth, height: published outline, and height above the platform. */
export function clusteredTower(b, detail, { width, depth, height }) {
  const crownH = 2.93;
  const roofY = height - crownH;
  const baseH = height * 0.3;
  const hx = width / 2;
  const hz = depth / 2;
  const STEP = 0.3;
  // Same curve as before: nearly upright, then turning in at a high shoulder.
  const scale = (t) => 0.985 - 0.055 * t - 0.438 * t ** 3.05;
  const envelope = (y) => 0.985 * scale(clamp01((y - baseH) / (roofY - baseH)));
  // The shaft proper is slimmer and more upright; the small towers around it make up the outline until it reaches the shoulder.
  const shaftK = (y) => { const t = clamp01((y - baseH) / (roofY - baseH)); return detail === 2 ? 0.9 * envelope(y) : 0.985 * (0.8 - 0.17 * t - 0.138 * t ** 9); };

  const wall = { hx: hx * 0.985 - 0.12, hz: hz * 0.985 - 0.12, cuts: detail === 2 ? [0.5] : [0.64, 0.3], step: STEP, groove: detail === 2 ? 0 : 0.1, chase: detail === 2 ? 0 : 0.2 };
  const rows = [];
  const flat = (kind) => (kind === 9 ? RED : PLAIN);
  const slab = () => RED;
  const put = (y, off, light = 1, mats = slab) => rows.push({ ring: pierRing(wall, off, undefined), y, light, seed: rows.length * 5 + 2, mats });
  const NICHE = [0, 0, -0.24];
  if (detail === 0) {
    // Foot: broad slab, swelling course, three plates.
    for (const [y, o, l] of [[0, 0.17, 0.85], [0.15, 0.17, 1], [0.2, 0.1, 0.95], [0.25, 0.03, 0.75], [0.33, 0.03, 0.8], [0.4, 0.08, 0.95], [0.52, 0.12, 1], [0.7, 0.12, 1], [0.82, 0.07, 0.95], [0.88, 0.01, 0.75],
      [0.92, 0.01, 0.75], [0.95, 0.1, 0.95], [1.05, 0.11, 1], [1.08, 0.02, 0.78], [1.12, 0.02, 0.78], [1.15, 0.12, 0.95], [1.25, 0.12, 1], [1.28, 0.02, 0.78], [1.32, 0.02, 0.78], [1.35, 0.08, 0.95], [1.46, 0.08, 1]]) put(y, o, l);
    put(1.5, NICHE, 0.9, flat);
    put(2.88, NICHE, 0.88, slab);
    for (const [y, o, l] of [[2.92, 0.08, 0.92], [3.03, 0.09, 1], [3.06, 0.02, 0.78], [3.1, 0.02, 0.78], [3.13, 0.11, 0.95], [3.24, 0.1, 1]]) put(y, o, l);
    put(3.28, NICHE, 0.9, flat);
    put(4.1, NICHE, 0.86, slab);
    for (let i = 0; i < 5; i++) {
      const y = 4.12 + 0.2 * i;
      const o = 0.075 + 0.015 * i;
      put(y, 0.015, 0.76);
      put(y + 0.045, 0.015, 0.78);
      put(y + 0.065, o, 0.95);
      put(y + 0.12, o + 0.015, 1);
      put(y + 0.18, o, 1);
    }
  } else if (detail === 1) {
    for (const [y, o, l] of [[0, 0.16, 0.9], [0.3, 0.04, 0.85], [0.6, 0.12, 1], [0.9, 0.02, 0.82], [1.15, 0.12, 1], [1.5, 0, 0.9], [2.88, 0, 0.9], [3.03, 0.1, 1], [3.28, 0, 0.9], [4.1, 0, 0.86], [4.6, 0.09, 0.95], [5.0, 0.14, 1]]) put(y, o, l, flat);
  } else for (const [y, o] of [[0, 0.12], [1.5, 0], [4.6, 0.04], [5.0, 0.14]]) put(y, o, 1, flat);

  // Shaft: ribbed corner piers with a rounded course closing every storey, finer ribs beside them, a plain middle.
  const upper = (y, offs, light) => {
    const s = shaftK(y);
    const plan = { hx: hx * s, hz: hz * s, cuts: wall.cuts, step: STEP * s, groove: wall.groove * s, chase: 0.8 * wall.chase };
    rows.push({ ring: pierRing(plan, offs), y, light, seed: rows.length * 5 + 2, high: clamp01((y - baseH) / (roofY - baseH)), mats: (kind) => (kind === 2 ? PLAIN : RED) });
  };
  const storeys = [7, 5, 4][detail];
  const g = roofY - baseH;
  for (let s = 0; s < storeys; s++) {
    const y = baseH + (g * s) / storeys;
    const dy = g / storeys;
    if (detail === 2) { upper(y, 0, 1); continue; }
    if (detail === 1) {
      upper(y + 0.05 * dy, [-0.05, -0.03, 0], 0.8);
      upper(y + 0.8 * dy, [0.05, 0.02, 0], 1);
      continue;
    }
    if (s < 2) { // hardly seen between the small towers
      upper(y, [-0.03, -0.02, 0], 0.74);
      upper(y + 0.1 * dy, 0, 0.9);
      continue;
    }
    for (let q = 0; q < 4; q++) {
      const y0 = y + (dy * q) / 4;
      const e = dy / 4;
      const round = q === 3;
      const o = round ? [0.09, 0.03, 0.005] : [0.025, 0.02, 0.005];
      upper(y0, [-0.055, -0.035, 0], 0.74);
      upper(y0 + 0.2 * e, o.map((v) => v * (round ? 0.6 : 1)), 0.95);
      if (round) upper(y0 + 0.62 * e, o, 1);
      upper(y0 + 0.94 * e, o.map((v) => v * (round ? 0.6 : 1)), 1);
    }
  }
  upper(roofY, 0, 0.9);
  stack(b, rows);
  use(b, PLAIN, 4, 0.85);
  cover(b, rows.at(-1).ring, roofY);
  b.at(trs(0, roofY, 0), () => mainCrown(b, detail, crownH));

  // Cluster. All sizes are modelled; the tiers and their order are the ones visible in the photographs.
  // Every axis leans from its foot to its crown; the crowns stand clear of what is behind them.
  const foot = baseH - 0.04;
  const line = (y0, a, y1, c) => (y) => a + (c - a) * clamp01((y - y0) / (y1 - y0));
  const [px, pz] = [wall.hx - 4.214, wall.hz - 4.214]; // the plan is a little longer than wide
  for (const [sx, sz, i] of [[1, 1, 0], [1, -1, 1], [-1, -1, 2], [-1, 1, 3]]) {
    const buried = (s) => s === (sz > 0 ? 2 : 0) || s === (sx > 0 ? 3 : 1); // the two faces towards the shaft
    const lower = line(foot, 2.97, 7.5, 2.9);
    miniature(b, detail, { centre: (y) => [sx * (lower(y) + px), sz * (lower(y) + pz)], y0: foot, y1: 7.5, w: 0.66, storeys: detail ? 2 : 3, seed: 100 + 31 * i, hide: buried });
    const upperAxis = line(7.4, 2.56, 10.5, 2.52);
    if (detail < 2) miniature(b, detail, { centre: (y) => [sx * (upperAxis(y) + 0.8 * px), sz * (upperAxis(y) + 0.8 * pz)], y0: 7.4, y1: 10.5, w: 0.62, storeys: detail ? 2 : 3, seed: 300 + 31 * i, hide: buried });
  }
  for (let side = 0; side < 4; side++) {
    const more = side % 2 ? px : pz;
    const along = side % 2 ? wall.hz - 2 * STEP : wall.hx - 2 * STEP;
    const back = (s) => s === 2;
    onFace(b, side, 0, 0, 0, () => {
      if (detail < 2) for (const sign of [-1, 1]) {
        const [x, z] = [line(foot, 0.48 * along, 8.25, 0.45 * along), line(foot, 3.36, 8.25, 3.28)];
        miniature(b, detail, { centre: (y) => [sign * x(y), z(y) + more], y0: foot, y1: 8.25, w: 0.56, d: 0.58, storeys: detail ? 2 : 3, seed: 500 + 17 * side + 7 * sign, hide: back });
      }
      const out = detail === 2 ? 0.2 : 0;
      const zBig = line(foot, 2.8 + out, 10.9, 2.82 + out);
      miniature(b, detail, { centre: (y) => [0, zBig(y) + 0.8 * more], y0: foot, y1: 10.9, w: 1.12, d: 0.9, storeys: detail ? 2 : 5, seed: 700 + 17 * side, hide: back });
      if (detail < 2) {
        const zSmall = line(foot, 3.62, 8.95, 3.44);
        miniature(b, detail, { centre: (y) => [0, zSmall(y) + more], y0: foot + 0.02, y1: 8.95, w: 0.84, d: 0.7, storeys: detail ? 2 : 4, seed: 900 + 17 * side, hide: back });
      }
      if (detail === 0 && side !== 2) {
        use(b, PLAIN, 21 + side);
        b.at(trs(0, foot + 0.26, 4.27 + more), () => medallion(b, 0.36, 0.09));
      }
    });
  }
  const cX = wall.hx - 2 * STEP;
  const cZ = wall.hz - 2 * STEP;
  if (detail === 0) for (const side of [0, 1, 3]) wallCraft(b, side, side % 2 ? wall.hx : wall.hz, side % 2 ? cZ : cX, STEP);
}

/** Piers and middle niche of one side of the lower wall. */
function wallCraft(b, side, face, c, step) {
  const BACK = ['north'];
  const box = (mat, seed, x0, y0, z0, x1, y1, z1) => use(b, mat, seed).box(x0, y0, z0, x1, y1, z1, BACK);
  const piers = [];
  for (const sign of [-1, 1]) {
    piers.push([sign * (0.82 * c + 0.05), 0.18 * c - 0.05, face - 2 * step, 0]);
    piers.push([sign * (0.47 * c + 0.05), 0.17 * c - 0.05, face - step, 1]);
  }
  piers.forEach(([x, w, d, kind], n) => onFace(b, side, x, 0, d, () => {
    // Fluted swelling course of the foot.
    for (let i = 0; i < 5; i++) {
      use(b, PLAIN, n * 9 + i);
      b.ellipsoid((i - 2) * 0.4 * w, 0.61, 0.07, 0.215 * w, 0.24, 0.09, 7, 5);
    }
    // Upright strap over the plates, with a small gable.
    box(PLAIN, n, -0.055, 0.9, 0, 0.055, 1.46, 0.145);
    use(b, PLAIN, n + 2);
    b.ellipsoid(0, 0.3, 0.05, 0.11, 0.13, 0.07, 7, 4);
    for (const [y0, y1, tier] of [[1.5, 2.88, 0], [3.28, 4.1, 1]]) {
      const h = y1 - y0;
      for (const s of [-1, 1]) {
        box(PLAIN, n + tier, s * 0.79 * w - 0.13 * w, y0, -0.02, s * 0.79 * w + 0.13 * w, y1, 0.035);
        // Winding stem with leaves along the border.
        const stem = [];
        const leaves = tier ? 4 : 6;
        const bends = tier ? 12 : 18;
        for (let j = 0; j <= bends; j++) stem.push([s * 0.79 * w + 0.06 * w * Math.sin((j * Math.PI) / 3), y0 + 0.04 + ((h - 0.08) * j) / bends, 0.038]);
        use(b, PLAIN, n + 4 + tier);
        b.tube(stem, 0.014, 4, { caps: false });
        for (let j = 0; j < leaves; j++) b.ellipsoid(s * 0.79 * w + (j % 2 ? 0.05 : -0.05) * w, y0 + 0.04 + ((h - 0.08) * (j + 0.5)) / leaves, 0.036, 0.045 * w, 0.045, 0.018, 5, 3);
      }
      // Bracketed pedestal, plain field, and a gabled hood. The field is left empty on purpose.
      const p = 0.42 * w;
      box(RED, n, -0.55 * p, y0 + 0.02, -0.02, 0.55 * p, y0 + 0.12 * h, 0.05);
      box(RED, n + 1, -0.8 * p, y0 + 0.12 * h, -0.02, 0.8 * p, y0 + 0.17 * h, 0.085);
      box(RED, n + 2, -p, y0 + 0.17 * h, -0.02, p, y0 + 0.22 * h, 0.11);
      for (const s of [-1, 1]) box(RED, n + 3, s * 0.86 * p - 0.1 * p, y0 + 0.22 * h, -0.02, s * 0.86 * p + 0.1 * p, y0 + 0.76 * h, 0.055);
      box(RED, n + 4, -1.08 * p, y0 + 0.76 * h, -0.02, 1.08 * p, y0 + 0.81 * h, 0.1);
      use(b, PLAIN, n + 5);
      const arch = [];
      for (let j = 0; j <= 8; j++) { const a = (j * Math.PI) / 8; arch.push([Math.cos(a) * 0.72 * p, y0 + 0.81 * h + Math.sin(a) * 0.13 * h, 0.035]); }
      b.tube(arch, 0.022, 5);
      if (kind) b.ellipsoid(0, y0 + 0.85 * h, 0.02, 0.36 * p, 0.045 * h, 0.035, 7, 4);
    }
  }));
  // Middle: empty niche between engaged eight-sided pillars under an eave, a lower one above it.
  onFace(b, side, 0, 0, face, () => {
    const eave = (half, y, h, out) => {
      const row = (k, yy, z, ao) => ({ ring: { pts: rect(-half * k, -0.25, half * k, z), ao: [1, 1, 1, 1], side: [0, 1, 2, 3] }, y: yy, ao, mat: RED, rgb: courseTint(RED, 60 + side) });
      const e = [row(0.94, y, out * 0.5, 0.8), row(1, y + 0.25 * h, out, 0.95), row(1, y + 0.55 * h, out, 1), row(0.94, y + h, out * 0.35, 0.95)];
      skin(b, e);
      lid(b, e.at(-1).ring, y + h);
    };
    const niche = (y0, y1, x, r) => {
      const h = y1 - y0;
      for (const s of [-1, 1]) {
        box(RED, 71, s * x - 1.25 * r, y0, -0.24, s * x + 1.25 * r, y0 + 0.1 * h, 0.1);
        use(b, PLAIN, 72 + s);
        b.lathe(s * x, -0.05, [[1.2 * r, y0 + 0.1 * h], [1.25 * r, y0 + 0.15 * h], [0.9 * r, y0 + 0.21 * h], [r, y0 + 0.24 * h], [r, y0 + 0.52 * h], [1.14 * r, y0 + 0.54 * h], [1.14 * r, y0 + 0.59 * h], [r, y0 + 0.61 * h], [0.94 * r, y0 + 0.83 * h], [1.2 * r, y0 + 0.88 * h], [1.2 * r, y0 + 0.92 * h]], 8, { smooth: false });
        box(RED, 74, s * x - 1.35 * r, y0 + 0.92 * h, -0.24, s * x + 1.35 * r, y1, 0.11);
        // Stepped inner jamb.
        const j = x - 1.7 * r;
        box(PLAIN, 75, s * j - 0.4 * r, y0, -0.25, s * j + 0.4 * r, y1, -0.11);
      }
      box(PLAIN, 76, -x + r, y0, -0.25, x - r, y0 + 0.07 * h, 0.02);
      box(PLAIN, 77, -x + r, y1 - 0.1 * h, -0.25, x - r, y1, -0.08);
    };
    niche(1.5, 2.74, 0.74, 0.13);
    eave(1.1, 2.72, 0.18, 0.17);
    niche(3.28, 4.0, 0.62, 0.1);
    eave(1.0, 3.98, 0.15, 0.17);
  });
}

/* ------------------------------------------------------------------ hall */

/**
 * Closed baluster window of the hall between engaged columns. Frame of the wall face, opening w x h at height y.
 * Stays inside the frame collider in the middle and inside the wall collider beside it.
 */
export function hallWindow(b, { w, h, y }) {
  const BACK = ['north'];
  const box = (mat, seed, x0, y0, z0, x1, y1, z1, ao = 1) => use(b, mat, seed, ao).box(x0, y0, z0, x1, y1, z1, BACK);
  // Dark closed backing, a little in front of the wall as in every window of the kit.
  b.use('flat', [38, 30, 25], 0.6).quad([-w / 2, y, 0.02], [w / 2, y, 0.02], [w / 2, y + h, 0.02], [-w / 2, y + h, 0.02]);
  // Two rebates: the outer one in front, the inner one deeper; jambs in separate blocks with visible beds.
  const jamb = (x0, x1, z, seed, cuts) => {
    for (const s of [-1, 1]) for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, c] = s < 0 ? [-x1, -x0] : [x0, x1];
      box(PLAIN, seed + i * 3 + (s > 0 ? 40 : 0), a, cuts[i] + 0.006, -0.02, c, cuts[i + 1] - 0.006, z);
    }
  };
  const [y1, half] = [y + h, w / 2];
  jamb(half - 0.07, half + 0.05, 0.2, 201, [y, y + 0.62, y + 1.16, y1]);
  jamb(half + 0.05, half + 0.17, 0.29, 211, [y - 0.02, y + 0.46, y + 1.02, y1 + 0.02]);
  // Sill in three members, lintel in one long block with a plain bead.
  box(PLAIN, 221, -half - 0.19, y - 0.2, -0.02, half + 0.19, y - 0.11, 0.25);
  box(RED, 222, -half - 0.19, y - 0.11, -0.02, half + 0.19, y - 0.02, 0.33);
  box(PLAIN, 223, -half + 0.07, y - 0.02, -0.02, half - 0.07, y + 0.05, 0.24);
  box(PLAIN, 224, -half + 0.07, y1 - 0.08, -0.02, half - 0.07, y1 + 0.02, 0.22);
  box(PLAIN, 225, -half - 0.19, y1 + 0.02, -0.02, half + 0.19, y1 + 0.15, 0.31);
  box(RED, 226, -half - 0.19, y1 + 0.15, -0.02, half + 0.19, y1 + 0.2, 0.34);
  // Turned stone bars: square foot and head, swelling, waist bands. Small differences as between hand-cut pieces.
  const n = 5;
  const [lo, hi] = [y + 0.05, y1 - 0.08];
  const H = hi - lo;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * ((w - 0.2) / n);
    const r = 0.088 + 0.006 * (hash(i + 5) - 0.5);
    const m = 0.5 + 0.012 * (hash(i + 9) - 0.5);
    const z = 0.115;
    use(b, PLAIN, 230 + i * 2);
    b.box(x - 0.115, lo, 0.02, x + 0.115, lo + 0.13, z + 0.105, BACK);
    b.box(x - 0.115, hi - 0.12, 0.02, x + 0.115, hi, z + 0.105, BACK);
    const p = [[0.105, 0.13 / H], [0.108, 0.1], [0.075, 0.125], [0.07, 0.14], [r + 0.012, 0.19], [r + 0.014, 0.25], [r - 0.012, 0.36], [r - 0.016, m - 0.055], [r + 0.012, m - 0.04], [r + 0.014, m - 0.012], [r - 0.004, m], [r + 0.014, m + 0.012],
      [r + 0.012, m + 0.04], [r - 0.016, m + 0.055], [r - 0.012, 0.66], [r + 0.012, 0.77], [r + 0.012, 0.82], [0.07, 0.865], [0.075, 0.88], [0.108, 0.9], [0.105, 1 - 0.12 / H]];
    b.lathe(x, z, p.map(([a, f]) => [a, lo + f * H]), 10);
  }
  // Engaged columns: stepped base, drums with open beds, cushion capital, bracket under the cornice. No figure on them.
  const X = half + 0.47;
  for (const s of [-1, 1]) {
    const x = s * X;
    for (const [hw, a, c, z, seed] of [[0.29, 1.27, 1.4, 0.19, 241], [0.25, 1.4, 1.47, 0.15, 242], [0.28, 1.47, 1.58, 0.185, 243]]) box(PLAIN, seed, x - hw, a, -0.02, x + hw, c, z);
    use(b, PLAIN, 250 + s);
    b.lathe(x, -0.06, [[0.2, 1.58], [0.245, 1.64], [0.245, 1.72], [0.2, 1.79]], 18);
    const beds = [1.79, 2.24, 2.61, 3.12];
    for (let i = 0; i < 3; i++) {
      use(b, PLAIN, 255 + i * 4 + s);
      const [a, c, r] = [beds[i], beds[i + 1], 0.222 - 0.005 * i];
      b.lathe(x, -0.06, [[r - 0.018, a], [r, a + 0.012], [r, c - 0.012], [r - 0.018, c]], 18, { smooth: false });
    }
    use(b, PLAIN, 260 + s);
    b.lathe(x, -0.06, [[0.2, 3.12], [0.235, 3.15], [0.235, 3.2], [0.2, 3.23], [0.2, 3.26], [0.247, 3.34], [0.247, 3.41], [0.21, 3.47]], 18);
    box(PLAIN, 262, x - 0.27, 3.47, -0.02, x + 0.27, 3.55, 0.17);
    box(PLAIN, 263, x - 0.31, 3.55, -0.02, x + 0.31, 3.76, 0.19);
  }
}

/** Projection of the hall roof over the door and the windows: eave, gabled block, narrower block, seat. Runs back into the roof. */
export function roofProjection(b, detail, { half: W, roofAt }) {
  if (detail === 2) return;
  let n = 0;
  const row = (half, y, front, back, ao = 1, mat = PLAIN) => ({ ring: { pts: rect(-half, back, half, front), ao: [1, 1, 1, 1], side: [0, 1, 2, 3] }, y, ao, mat, rgb: courseTint(mat, 270 + (n += 3)) });
  const block = (list) => {
    skin(b, list);
    b.use(PLAIN, courseTint(PLAIN, 290 + n), 0.95);
    lid(b, list.at(-1).ring, list.at(-1).y);
  };
  // Each block ends well inside the slabs behind it, at the height of its own top.
  const into = (y) => roofAt(y) - 0.45;
  const e = into(4.95);
  block([row(W * 0.98, 4.38, 0.1, e, 0.8, RED), row(W, 4.44, 0.17, e, 0.95, RED), row(W, 4.56, 0.17, e, 1, RED), row(W * 0.95, 4.66, 0.05, e, 0.9), row(W * 0.93, 4.7, 0.02, e, 0.8), row(W * 0.93, 4.76, 0.08, e, 1, RED), row(W * 0.92, 4.88, 0.07, e, 1), row(W * 0.88, 4.95, 0, e, 0.95)]);
  const m = into(5.75);
  block([row(1.16, 4.93, -0.06, m, 0.8), row(1.16, 5.28, -0.06, m, 1), row(1.1, 5.3, -0.1, m, 0.85), row(1.08, 5.64, -0.14, m, 1), row(1.17, 5.66, -0.06, m, 0.95, RED), row(1.16, 5.75, -0.08, m, 1, RED)]);
  const t = into(6.5);
  block([row(0.74, 5.73, -0.3, t, 0.8), row(0.73, 6.06, -0.3, t, 1), row(0.7, 6.08, -0.33, t, 0.85), row(0.68, 6.36, -0.36, t, 1), row(0.76, 6.38, -0.29, t, 0.95, RED), row(0.74, 6.5, -0.31, t, 1, RED)]);
  if (detail) return;
  // Gable of the lower block: one large plain horseshoe arch; beads under the eave.
  use(b, PLAIN, 301);
  b.at(trs(0, 4.95, -0.08), () => {
    const arc = (r, z, th) => {
      const pts = [];
      for (let i = 0; i <= 16; i++) { const a = -0.35 + (i / 16) * (Math.PI + 0.7); pts.push([Math.cos(a) * r, 0.33 + Math.sin(a) * r * 0.85, z]); }
      b.tube(pts, th, 6);
    };
    arc(0.38, 0.05, 0.045);
    arc(0.24, 0.04, 0.03);
    for (const s of [-1, 1]) {
      const curl = [];
      for (let i = 0; i <= 14; i++) { const a = (i / 14) * 4.6; const r = 0.2 - 0.034 * a; curl.push([s * (0.74 + Math.cos(a) * r), 0.2 + Math.sin(a) * r * 0.8, 0.05]); }
      b.tube(curl, 0.026, 5);
    }
  });
}
