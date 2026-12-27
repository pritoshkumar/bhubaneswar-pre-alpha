// Shape of the Mukteswar tower (rekha deula) and of its hall (pidha deula), drawn for this temple alone.
//
// Ledger: overall length, breadth and height, square tower, rectangular hall, ochre sandstone (F-MUKT-001, 002), hall lower than tower (C-08).
// SEEN in the dated side photograph commons.wikimedia.org/wiki/File:Mukteshwar_Temple_Side_View.jpg (looked at only, nothing copied from it):
// upright shaft with a late round shoulder; broad flat ribbed cushion with a small pot; corners of stacked courses closed by thin ribbed
// cushions; dense vertical bands of net carving between them; on the centre one framed medallion over plain mouldings, fine check
// carving above; hall roof of separate slabs; window bay with lattice, pilasters, sloping eave and stepped gable; red-brown stone.
// MODELLED: every size (read off one perspective picture), all counts, the pattern inside each carved field, and all that the picture does
// not show (other sides, front). The real carving has figures, lions and masks. They are left out on purpose: niches are empty and
// medallions hold a flower, which is NOT what the temple shows there. The staff with a flag above the pot is left out as well.
import { makeRng, rotation, trs } from '../deps.js';
import { closedDoor, DOOR, onFace, stoneWindow, WINDOW } from '../kit/ornament.js';
import { pagas, rathaRing } from '../kit/plan.js';
import { badaRows, badaSections, lid } from '../kit/skin.js';

const TAU = Math.PI * 2;
/**
 * Material of the carved temple: the texture without block joints and with rain streaks, so that the vertex colour carries the whole stone colour.
 * The ashlar textures put grey blocks of 0.4 m across carving that is finer than that.
 */
export const STONE = 'plaster_stained';
const BACK = ['north'];
const SHAFT = ['north', 'top', 'bottom'];
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const mixed = (a, c, k) => a.map((v, i) => v + (c[i] - v) * k);
/** Repeatable number 0..1 for a pair of integers. */
const grain = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Colours around the given tint: pale ochre on tops that the sun bleaches, deep red-brown in some courses. f: height fraction. */
const palette = (tint) => {
  const pale = tint.map((v, i) => Math.min(255, v * [1.14, 1.27, 1.27][i]));
  const deep = tint.map((v, i) => v * [0.86, 0.79, 0.8][i]);
  return {
    pale, deep,
    at: (f, i, j) => {
      const g = grain(i, j);
      const c = g < 0.34 ? mixed(tint, deep, 0.75 * (1 - g / 0.34)) : mixed(tint, pale, 0.5 * ((g - 0.34) / 0.66));
      return mixed(c, deep, 0.25 * smooth((f - 0.5) * 2));
    },
  };
};

/**
 * Skin over stacked plan rings like that of the kit, but every stone of a course has a shade of its own and points may lie higher or lower.
 * rows: [{ ring: { pts, ao }, y, ao, tone(i) }]; ring.dy: optional height change of each point.
 */
function courses(b, rows) {
  const n = rows[0].ring.pts.length;
  const u = [0];
  for (let i = 0; i < n; i++) {
    const [p, q] = [rows[0].ring.pts[i], rows[0].ring.pts[(i + 1) % n]];
    u.push(u[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  for (let r = 0; r + 1 < rows.length; r++) {
    const [lo, hi] = [rows[r], rows[r + 1]];
    const [la, ha, ao] = [lo.ao ?? 1, hi.ao ?? 1, lo.ring.ao];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, c, d, e] = [lo.ring.pts[i], lo.ring.pts[j], hi.ring.pts[j], hi.ring.pts[i]];
      const at = (row, k) => row.y + (row.ring.dy?.[k] ?? 0);
      if (Math.max(Math.hypot(c[0] - a[0], c[1] - a[1]), Math.hypot(d[0] - e[0], d[1] - e[1])) < 1e-3) continue;
      if (Math.hypot(at(hi, i) - at(lo, i), e[0] - a[0], e[1] - a[1]) + Math.hypot(at(hi, j) - at(lo, j), d[0] - c[0], d[1] - c[1]) < 2e-3) continue;
      b.use(STONE, lo.tone ? lo.tone(i) : lo.rgb);
      b.quad([a[0], at(lo, i), a[1]], [c[0], at(lo, j), c[1]], [d[0], at(hi, j), d[1]], [e[0], at(hi, i), e[1]], {
        u0: u[i], v0: lo.y, ao: [ao[i] * la, ao[j] * la, ao[j] * ha, ao[i] * ha],
      });
    }
  }
}

// ---------------------------------------------------------------- carving: x along the wall, y up, +z out of the wall

const box = (b, x0, x1, y0, y1, z, skip = BACK) => b.box(x0, y0, -0.04, x1, y1, z, skip);

// Outlines of one carved cell, counter-clockwise, in halves of the cell.
const CHECK = [[-0.92, -0.9], [0.92, -0.9], [0.92, 0.9], [-0.92, 0.9]];
const ARCH = [[-0.8, -0.95], [0.8, -0.95], [0.98, 0.1], [0, 1.05], [-0.98, 0.1]];
const LOZENGE = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** One cell of dense carving: a rim that rises from the ground of the wall and falls into a dark eye. 3 triangles for each corner. */
function cell(b, shape, x, y, rx, ry, d, rim = 0.68) {
  const n = shape.length;
  const at = (i, k, z) => [x + shape[i % n][0] * rx * k, y + shape[i % n][1] * ry * k, z];
  for (let i = 0; i < n; i++) b.quad(at(i, 1, 0), at(i + 1, 1, 0), at(i + 1, rim, d), at(i, rim, d), { ao: [0.42, 0.42, 1, 1] });
  // The eye shares its corners: its normals lean towards the middle, as the sides of a drilled hole do.
  const put = ([px, py, pz], ao) => {
    const [u, v] = [(x - px) / rx, (y - py) / ry];
    const l = Math.hypot(u, v, 1);
    return b.vertex(px, py, pz, u / l, v / l, 1 / l, px, py, ao);
  };
  const ids = shape.map((_, i) => put(at(i, rim, d), 200));
  const eye = put([x, y, 0.22 * d], 84);
  for (let i = 0; i < n; i++) b.tri(ids[i], ids[(i + 1) % n], eye);
}

/** Pointed leaf from (x, y) in direction a (0 = up, clockwise), raised to a ridge. 4 triangles. */
function leaf(b, x, y, a, l, w, d) {
  const [s, c] = [Math.sin(a), Math.cos(a)];
  const p = (u, v, z) => [x + c * u + s * v, y - s * u + c * v, z];
  const rim = [p(0, 0, 0), p(w / 2, 0.45 * l, 0), p(0, l, 0), p(-w / 2, 0.45 * l, 0)];
  for (let i = 0; i < 4; i++) b.face(rim[i], rim[(i + 1) % 4], p(0, 0.42 * l, d));
}

/** Creeper in a strip of width w and height h: a stem with long flat leaves that overlap to both sides. */
function creeper(b, w, h, d, n) {
  const s = h / n;
  b.box(-0.06 * w, 0, -0.02, 0.06 * w, h, 0.4 * d, SHAFT);
  for (let i = 0; i < n; i++) {
    const k = i % 2 ? 1 : -1;
    leaf(b, 0, (i - (i ? 0.25 : 0)) * s, k * 0.62, Math.min(1.45 * s, 0.8 * w), 0.8 * s, 0.6 * d);
    leaf(b, 0, (i + 0.1) * s, -k * 1.05, 0.52 * w, 0.62 * s, 0.5 * d);
  }
}

/** Carved field of cells, rows shifted by half a cell when it is a net. */
function field(b, shape, w, h, d, cols, rows, y0 = 0) {
  const [cw, ch] = [w / cols, h / rows];
  for (let r = 0; r < rows; r++) {
    const odd = shape === ARCH && r % 2;
    for (let c = 0; c < cols - (odd ? 1 : 0); c++) cell(b, shape, -w / 2 + (c + (odd ? 1 : 0.5)) * cw, y0 + (r + 0.5) * ch, cw / 2, ch / 2, d);
  }
}

/** Projecting pilaster: moulded foot and head, two bands round the shaft, a creeper between raised edges. */
function pilaster(b, w, h, d, leaves = 8) {
  const m = (k, f0, f1, z) => box(b, -k * w / 2, k * w / 2, f0 * h, f1 * h, z * d);
  m(1, 0, 0.05, 1);
  m(0.84, 0.05, 0.075, 0.74);
  m(0.97, 0.075, 0.12, 0.96);
  m(0.84, 0.12, 0.14, 0.72);
  box(b, -0.4 * w, 0.4 * w, 0.14 * h, 0.84 * h, 0.55 * d, SHAFT);
  for (const s of [-1, 1]) box(b, s * 0.35 * w - 0.06 * w, s * 0.35 * w + 0.06 * w, 0.14 * h, 0.84 * h, 0.78 * d, SHAFT);
  m(0.94, 0.33, 0.36, 0.9);
  m(0.94, 0.62, 0.65, 0.9);
  b.at(trs(0, 0.15 * h, 0.55 * d), () => creeper(b, 0.56 * w, 0.68 * h, 0.4 * d, leaves));
  m(0.92, 0.84, 0.87, 0.82);
  m(0.8, 0.87, 0.895, 0.66);
  m(0.98, 0.895, 0.94, 0.95);
  m(0.86, 0.94, 0.96, 0.7);
  m(1.04, 0.96, 1, 1);
}

/** Round shaft between block foot and block head, with rings. */
function colonette(b, w, h, d) {
  box(b, -w / 2, w / 2, 0, 0.11 * h, d);
  box(b, -w / 2, w / 2, 0.91 * h, h, d);
  const r = 0.38 * w;
  b.lathe(0, 0.35 * d, [[r, 0.11], [r, 0.34], [1.3 * r, 0.36], [1.3 * r, 0.4], [r, 0.42], [r, 0.7], [1.3 * r, 0.72], [1.3 * r, 0.76], [0.9 * r, 0.78], [1.35 * r, 0.91]].map(([q, f]) => [q, f * h]), 7, { smooth: false });
}

/** Empty niche deep between stepped jambs, with sill, lintel and a small stepped gable. Height h over all. */
function niche(b, w, h, d) {
  const [foot, head] = [0.12 * h, 0.66 * h];
  box(b, -w / 2, w / 2, 0, 0.06 * h, d);
  box(b, -0.44 * w, 0.44 * w, 0.06 * h, foot, 0.8 * d);
  for (const s of [-1, 1]) for (const [a, c, z] of [[0.36, 0.48, 0.8], [0.27, 0.36, 0.52], [0.2, 0.27, 0.28]]) {
    box(b, Math.min(s * a, s * c) * w, Math.max(s * a, s * c) * w, foot, head, z * d, SHAFT);
  }
  b.quad([-0.2 * w, foot, 0.012], [0.2 * w, foot, 0.012], [0.2 * w, head, 0.012], [-0.2 * w, head, 0.012], { ao: [0.34, 0.34, 0.2, 0.2] });
  box(b, -0.5 * w, 0.5 * w, head, 0.71 * h, d);
  [[0.4, 0.71, 0.76, 0.66], [0.47, 0.76, 0.79, 0.88], [0.32, 0.79, 0.84, 0.6], [0.38, 0.84, 0.87, 0.8]].forEach(([k, a, c, z]) => box(b, -k * w, k * w, a * h, c * h, z * d));
  cell(b, ARCH, 0, 0.935 * h, 0.24 * w, 0.065 * h, 0.7 * d);
}

/** Tapering shaft of thin courses with checks on them over a small empty niche: the panels in the walls of the hall. */
function shaftPanel(b, w, h, d, tone) {
  const foot = 0.3 * h;
  box(b, -w / 2, w / 2, 0, 0.045 * h, d);
  box(b, -0.44 * w, 0.44 * w, 0.045 * h, 0.075 * h, 0.75 * d);
  for (const s of [-1, 1]) box(b, s * 0.31 * w - 0.13 * w, s * 0.31 * w + 0.13 * w, 0.075 * h, foot, 0.8 * d, SHAFT);
  b.quad([-0.18 * w, 0.075 * h, 0.012], [0.18 * w, 0.075 * h, 0.012], [0.18 * w, foot, 0.012], [-0.18 * w, foot, 0.012], { ao: [0.34, 0.34, 0.2, 0.2] });
  box(b, -w / 2, w / 2, foot, foot + 0.04 * h, d);
  const n = 7;
  const y0 = foot + 0.04 * h;
  const s = (0.97 * h - y0) / n;
  for (let i = 0; i < n; i++) {
    const k = 0.47 * w * (1 - 0.3 * (i / n) ** 1.6);
    const y = y0 + i * s;
    b.use(STONE, tone(i));
    box(b, -k, k, y + 0.16 * s, y + s, 0.55 * d);
    for (let c = 0; c < 3; c++) cell(b, CHECK, (c - 1) * 0.62 * k, y + 0.6 * s, 0.28 * k, 0.33 * s, 0.55 * d + 0.022);
  }
  box(b, -0.24 * w, 0.24 * w, 0.97 * h, h, 0.75 * d);
}

/** Medallion of a gable or of the spire: beaded double ring, flower in the middle, scrolls beside and leaves above it. Height about 2.9 r. */
function medallion(b, r, d, fine) {
  const cy = 1.12 * r;
  const seg = fine ? 18 : 12;
  const ring = (q, z, thick) => b.tube(Array.from({ length: seg + 1 }, (_, i) => [Math.sin((i / seg) * TAU) * q * r, cy + Math.cos((i / seg) * TAU) * q * r, z]), thick * r, 4, { caps: false });
  // Dished ground, so that the flower lies in shadow.
  const keep = b.ao;
  b.ao = 105;
  for (let i = 0; i < seg; i++) {
    const p = (k) => [Math.sin((k / seg) * TAU) * r, cy + Math.cos((k / seg) * TAU) * r, 0.3 * d];
    b.face([0, cy, 0.12 * d], p(i + 1), p(i));
  }
  b.ao = keep;
  ring(0.95, 0.45 * d, 0.1);
  ring(0.6, 0.35 * d, 0.055);
  const beads = fine ? 16 : 10;
  for (let i = 0; i < beads; i++) {
    const a = ((i + 0.5) / beads) * TAU;
    cell(b, LOZENGE, Math.sin(a) * 0.77 * r, cy + Math.cos(a) * 0.77 * r, 0.11 * r, 0.11 * r, 0.62 * d, 0.45);
  }
  const petals = fine ? 10 : 8;
  for (let i = 0; i < petals; i++) leaf(b, 0, cy, (i / petals) * TAU, 0.54 * r, 0.3 * r, 0.6 * d);
  b.ellipsoid(0, cy, 0.4 * d, 0.13 * r, 0.13 * r, 0.4 * d, 7, 4);
  for (const s of [-1, 1]) {
    b.tube(Array.from({ length: 10 }, (_, i) => {
      const a = (i / 9) * 5.2;
      const q = 0.36 * r * (1 - 0.075 * i);
      return [s * (1.28 * r + Math.sin(a) * q), 0.42 * r - Math.cos(a) * q, 0.4 * d];
    }), (t) => 0.075 * r * (1 - 0.4 * t), 4);
    for (const [a, l] of [[0.35, 0.62], [0.85, 0.55], [1.35, 0.46]]) leaf(b, s * 0.98 * r * Math.sin(a + 0.25), cy + 0.98 * r * Math.cos(a + 0.25), s * a, l * r, 0.34 * r, 0.7 * d);
  }
  leaf(b, 0, cy + 0.98 * r, 0, 0.8 * r, 0.5 * r, 0.9 * d);
}

// ---------------------------------------------------------------- tower

/** Plan scale of the spire at height fraction t, read off the photograph: about 0.94 at 0.42, 0.87 at 0.71, 0.79 at 0.86, 0.64 at the top. */
export const spireScale = (t) => 1 - 0.12 * t - 0.24 * t ** 5.1;
/** Foot of storey i as a height fraction: five storeys, each a little lower than the one below. */
const STOREYS = 5;
const storeyFoot = (() => {
  const size = Array.from({ length: STOREYS }, (_, i) => 1 - 0.06 * i);
  const sum = size.reduce((x, y) => x + y, 0);
  return (i) => size.slice(0, i).reduce((x, y) => x + y, 0) / sum;
})();
const CUSHION = 0.2; // share of the corner cushion in a storey

const CROWN = { // radii and heights in units of the cushion radius
  height: 1.36,
  neck: [[0.86, 0], [0.8, 0.04], [0.7, 0.07], [0.7, 0.17]],
  cushion: [[0.62, 0.14], [0.86, 0.15], [0.97, 0.25], [1, 0.38], [0.96, 0.51], [0.82, 0.63], [0.5, 0.7]],
  cushionFar: [[0.62, 0.14], [0.98, 0.26], [0.96, 0.51], [0.5, 0.7]],
  lid: [[0.52, 0.68], [0.5, 0.74], [0.32, 0.8], [0.2, 0.82]],
  pot: [[0.2, 0.81], [0.13, 0.86], [0.17, 0.92], [0.185, 0.98], [0.15, 1.05], [0.08, 1.1], [0.12, 1.14], [0.1, 1.18], [0.045, 1.24], [0, 1.36]],
  potFar: [[0.2, 0.81], [0.18, 0.98], [0.07, 1.12], [0, 1.36]],
};

/** Short neck, broad flat cushion (amalaka) with many deep round ribs, low lid, small pot. */
function addMastaka(b, r, detail, tones) {
  const seg = [32, 16, 8][detail];
  const scaled = (p) => p.map(([x, y]) => [x * r, y * r]);
  b.use(STONE, tones.deep).lathe(0, 0, scaled(CROWN.neck), seg);
  b.use(STONE, tones.at(0.4, 3, 5));
  if (detail === 0) {
    const [ribs, per] = [44, 3];
    const ring = (q) => Array.from({ length: ribs * per }, (_, i) => {
      const k = q * r * (1 - 0.11 * (1 - Math.sqrt(Math.sin(((i % per) / per) * Math.PI))));
      const a = (i / (ribs * per)) * TAU;
      return [Math.cos(a) * k, -Math.sin(a) * k];
    });
    b.loft(CROWN.cushion.map(([q, y]) => ({ ring: ring(q), y: y * r })), { crease: 0.9 });
  } else b.lathe(0, 0, scaled((detail === 1 ? CROWN.cushion : CROWN.cushionFar).map(([q, y]) => [q * 0.97, y])), seg);
  b.lathe(0, 0, scaled(CROWN.lid), [24, 12, 6][detail]);
  b.lathe(0, 0, scaled(detail === 2 ? CROWN.potFar : CROWN.pot), [14, 8, 5][detail]);
}

/** Five-projection plan ring like that of the kit; every kind of projection has its own offset, the chases between them stay deep and dark. */
function spireRing({ hx, step, groove, chase }, k, [corner, middle, centre]) {
  const face = hx * k;
  const st = step * k;
  const [g, c] = [groove * k, face - 2 * st];
  const pts = [];
  const ao = [];
  const side = [];
  const left = [];
  for (const [w, i, lo, hi] of [[0.64 * c, 0, corner, middle], [0.3 * c, 1, middle, centre]]) {
    const outer = face - (2 - i) * st;
    const floor = outer - chase * k;
    left.push([-(w + g), outer + lo, 0.9], [-(w + g), floor, 0.26], [-w, floor, 0.26], [-w, outer + st + hi, 0.9]);
  }
  const all = [[-c - corner, c + corner, 1], ...left, ...left.map(([t, d, a]) => [-t, d, a]).reverse()];
  for (let s = 0; s < 4; s++) for (const [t, d, a] of all) {
    pts.push([[t, d], [d, -t], [-t, -d], [-d, t]][s]);
    ao.push(a);
    side.push(s);
  }
  return { pts, ao, side };
}

/**
 * The tower, base centre at the origin. side: raha to raha; height: base to the tip of the pot; wall: share of the vertical wall.
 * blind: wall that the hall hides.
 */
export function addTower(b, { side, height, wall = 0.3, blind = 2, detail, tint, seed }) {
  const tones = palette(tint);
  const step = 0.0425 * side;
  const unit = 0.02 * side;
  const half = side / 2;
  const hb = wall * height;
  const crownR = 0.92 * spireScale(1) * half;
  const top = height - CROWN.height * crownR;
  const hg = top - hb;
  const plan = { hx: half, hz: half, ratha: 5, step, groove: 0.02 * side };
  const rng = makeRng(seed);
  const paint = (f, i, j) => b.use(STONE, tones.at(f, i, j + seed));
  const shaded = (f, j) => (i) => tones.at(f, i, j + seed);

  // Wall.
  const wallPlan = detail === 0 ? plan : detail === 1 ? { ...plan, groove: 0 } : { hx: half, hz: half, ratha: 3, step: 0.04 * side, groove: 0 };
  let rows = badaRows({ plan: wallPlan, h: hb, kind: 'tri', unit, detail, cornice: 4, material: STONE, band: STONE, shade: () => tones.at(0.3, Math.floor(rng.next() * 97), seed) });
  if (detail === 0) rows.forEach((r, j) => { r.tone = shaded(0.3, j >> 1); });
  if (detail < 2) {
    courses(b, rows);
    b.use(STONE, tint);
    lid(b, rows.at(-1).ring, hb);
    rows = [];
  }

  // Body of the spire. Close up the corners stand back behind their separate courses.
  const spire = { ...plan, groove: 0.024 * side, chase: 0.05 * side };
  const push = (t, off, ao, j) => {
    const k = spireScale(t);
    const ring = detail === 2 ? rathaRing({ ...wallPlan, hx: half * k, hz: half * k, step: wallPlan.step * k }) : spireRing(spire, k, off);
    rows.push({ ring, y: hb + hg * t, ao, tone: detail ? () => mixed(tint, tones.deep, detail === 1 ? 0.45 : 0.55) : shaded(t, 100 + j) });
  };
  const flat = [0, 0, 0];
  if (detail === 0) {
    const n = 13;
    const back = [-0.75 * unit, -0.1 * unit, 0];
    for (let i = 0; i <= n; i++) push(i ? 1 - (1 - i / n) ** 1.25 : 0, back, 0.75, i);
  } else if (detail === 1) {
    for (let s = 0; s < STOREYS; s++) {
      const [t0, t1] = [storeyFoot(s), storeyFoot(s + 1)];
      push(t0 + 0.02 * (t1 - t0), flat, 0.8, s);
      push(t1 - 0.2 * (t1 - t0), flat, 0.95, s);
      push(t1 - 0.17 * (t1 - t0), [0.6 * unit, 0, 0], 1, s);
      push(t1 - 0.02 * (t1 - t0), [0.6 * unit, 0, 0], 0.9, s);
    }
    push(1, flat, 0.85, 9);
  } else {
    for (const t of [0.01, 0.3, 0.55, 0.72, 0.86, 1]) push(t, flat, 1, 0);
  }
  courses(b, rows);
  b.use(STONE, tones.pale);
  lid(b, rows.at(-1).ring, top);
  b.at(trs(0, top, 0), () => addMastaka(b, crownR, detail, tones));
  if (detail === 2) return;

  // A piece on the leaning face of the spire: it stands on the course at t and follows the face over its own height h,
  // moved out by as much as the face swells beyond the straight line.
  const all = pagas(plan);
  const onSpire = (p, t, h, fn) => {
    const y = hb + hg * t;
    const [d0, d1] = [p.d * spireScale(t), p.d * spireScale(Math.min(1, t + h / hg))];
    const swell = Math.max(...[0.25, 0.5, 0.75].map((f) => p.d * spireScale(Math.min(1, t + (f * h) / hg)) - (d0 + (d1 - d0) * f)));
    onFace(b, p.side, p.t * spireScale(t), y, d0 + swell + 0.006, () => b.at(rotation(1, 0, 0, -Math.atan2(d0 - d1, h)), fn));
  };
  const centres = all.filter((p) => p.kind === 'raha');
  const [PANEL, SLAB] = [0.215, 0.445]; // foot of the medallion panel and of the slab over it

  for (const p of centres) {
    const w = p.w;
    if (detail === 1) {
      paint(0.4, p.side, 1);
      onSpire(p, 0.01, (PANEL - 0.01) * hg, () => box(b, -w, w, 0, (PANEL - 0.01) * hg, 1.1 * unit));
      onSpire(p, SLAB, 0.05 * hg, () => box(b, -w, w, 0, 0.05 * hg, unit));
      onSpire(p, PANEL + 0.01, 0.9, () => cell(b, LOZENGE, 0, 0.6, 0.38, 0.38, unit));
      continue;
    }
    // Plain projecting mouldings under the panel.
    const n = 7;
    const h = ((PANEL - 0.006) * hg) / n;
    for (let i = 0; i < n; i++) {
      const [t, wide] = [0.006 + (i * h) / hg, i % 2 === 0];
      paint(0.3, i, p.side);
      onSpire(p, t, h, () => {
        box(b, -(wide ? 1.03 : 0.9) * w, (wide ? 1.03 : 0.9) * w, wide ? 0 : -0.01, h * (wide ? 0.94 : 1.01), (wide ? 1.35 : 0.75) * unit);
        if (!wide) field(b, CHECK, 1.7 * w, 0.8 * h, 0.75 * unit + 0.03, 6, 1, 0.1 * h);
      });
    }
    // Framed medallion.
    const hp = (SLAB - PANEL) * hg;
    paint(0.5, 5, p.side);
    onSpire(p, PANEL, hp, () => {
      for (const s of [-1, 1]) {
        box(b, s * 0.93 * w - 0.07 * w, s * 0.93 * w + 0.07 * w, 0, hp, 1.1 * unit, SHAFT);
        for (let i = 0; i < 7; i++) leaf(b, s * 0.93 * w, ((i + 0.1) / 7) * hp, 0, (0.9 * hp) / 7, 0.11 * w, 1.1 * unit + 0.02);
      }
      medallion(b, 0.575 * w, 1.35 * unit, true);
      // Carved ground in the upper corners and along the sides of the panel.
      const [cw, ch] = [0.17 * w, 0.075 * hp];
      for (const s of [-1, 1]) for (let r = 0; r < 6; r++) for (let c = 0; c < (r < 2 ? 1 : 3); c++) {
        if (r >= 2 || c === 0) cell(b, LOZENGE, s * (0.78 * w - c * cw), 0.95 * hp - (5 - r) * ch, cw / 2, ch / 2, 0.35 * unit);
      }
    });
    paint(0.6, 6, p.side);
    onSpire(p, SLAB, 0.05 * hg, () => {
      box(b, -1.04 * w, 1.04 * w, 0, 0.018 * hg, 1.5 * unit);
      box(b, -0.94 * w, 0.94 * w, 0.018 * hg, 0.032 * hg, 0.8 * unit);
      box(b, -1.02 * w, 1.02 * w, 0.032 * hg, 0.048 * hg, 1.3 * unit);
    });
    // Fine check carving up to the neck, course by course.
    const lines = 16;
    const [t0, dt] = [SLAB + 0.054, (0.994 - SLAB - 0.054) / lines];
    for (let i = 0; i < lines; i++) {
      const t = t0 + i * dt;
      const k = spireScale(t + dt / 2);
      paint(t, i, p.side + 20);
      onSpire(p, t, dt * hg, () => {
        const hc = dt * hg;
        // A small flower breaks the lower rows in the middle.
        const gap = i < 5 ? 1 : 0;
        for (let c = 0; c < 6; c++) if (!gap || Math.abs(c - 2.5) > 1) cell(b, CHECK, ((c - 2.5) * 1.96 * w * k) / 6, 0.5 * hc, (0.95 * w * k) / 6, 0.46 * hc, 0.42 * unit, 0.62);
      });
    }
    paint(0.7, 9, p.side);
    onSpire(p, t0, 5 * dt * hg, () => medallion(b, 0.235 * w, 0.8 * unit, false));
  }

  const corner = all.find((q) => q.kind === 'kanika');
  const square = (c, w, off, round) => { // corner block seen from above, outer arris cut a little
    const [lo, hi] = [c - 2 * w - off, c + off];
    return [[lo, hi], [hi - round, hi], [hi, hi - round], [hi, lo], [lo, lo]];
  };
  const OPEN = [1, 1, 1, 0.6, 0.6];
  for (let s = 0; s < STOREYS; s++) {
    const [t0, t1] = [storeyFoot(s), storeyFoot(s + 1)];
    const seat = t1 - (t1 - t0) * CUSHION; // the ribbed cushion lies from here to the end of the storey
    const n = detail ? 0 : 5;
    for (let q = 0; q < 4 && !detail; q++) b.at(trs(0, 0, 0, (q * Math.PI) / 2), () => {
      // Courses with rounded noses, a dark joint between them.
      const pile = [];
      for (let i = 0; i < n; i++) {
        const at = (f) => t0 + ((seat - t0) * (i + f)) / n;
        const tone = tones.at(t0, 7 * s + i, q + 40);
        for (const [f, off, ao] of [[0.02, -0.55, 0.5], [0.13, -0.1, 0.8], [0.3, 0.1, 1], [0.76, 0.1, 1], [0.96, -0.3, 0.85]]) {
          const k = spireScale(at(f));
          pile.push({ ring: { pts: square(corner.d * k, corner.w * k, off * unit, 0.035), ao: OPEN }, y: hb + hg * at(f), ao, tone: () => tone });
        }
        // An upright carved leaf in the middle of both outer faces.
        const [k, h] = [spireScale(at(0.5)), ((seat - t0) / n) * hg];
        b.use(STONE, tone);
        for (const [turn, mid] of [[0, corner.d - corner.w], [Math.PI / 2, -(corner.d - corner.w)]]) {
          b.at(trs(0, 0, 0, turn), () => b.at(trs(mid * k, hb + hg * at(0.53), corner.d * k + 0.12 * unit), () => leaf(b, 0, -0.36 * h, 0, 0.78 * h, 0.15, 0.04)));
        }
      }
      courses(b, pile);
    });
    if (detail) continue;
    // Thin ribbed cushions.
    const h = (t1 - seat) * hg;
    const k = spireScale(seat);
    const w = corner.w * k;
    const at = corner.d * k - w;
    b.use(STONE, tones.at(t0, s, 77));
    const ribs = 12;
    const ring = (q) => Array.from({ length: 2 * ribs }, (_, i) => {
      const a = (i / (2 * ribs)) * TAU;
      const e = q * w * Math.min(1.2, 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))) * (i % 2 ? 0.88 : 1);
      return [Math.cos(a) * e, -Math.sin(a) * e];
    });
    const open = new Array(2 * ribs).fill(1);
    const tone = tones.at(t0, s, 78);
    for (const [x, z] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) b.at(trs(x * at, hb + hg * seat, z * at), () => {
      courses(b, [[0.86, 0.02, 0.5], [1.24, 0.27, 1], [1.24, 0.7, 1], [0.88, 0.98, 0.7]].map(([q, f, ao]) => ({ ring: { pts: ring(q), ao: open }, y: f * h, ao, tone: () => tone })));
      b.cap(ring(0.9), [], 0.98 * h);
    });
  }
  if (detail === 1) return;

  // Net of small arches on the projections between corner and centre: dense, continuous, rows shifted by half a cell.
  const net = 29;
  for (const p of all.filter((q) => q.kind === 'anuratha')) {
    const dt = 0.985 / net;
    for (let i = 0; i < net; i++) {
      const t = 0.006 + i * dt;
      const w = 1.94 * p.w * spireScale(t + dt / 2);
      const odd = i % 2;
      const n = odd ? 2 : 3;
      paint(t, i >> 1, p.side * 2 + (p.t > 0 ? 1 : 0) + 60);
      onSpire(p, t, dt * hg, () => {
        for (let c = 0; c < n; c++) cell(b, ARCH, (c - (n - 1) / 2) * (w / 3), 0.5 * dt * hg, w / 6.2, 0.53 * dt * hg, 0.5 * unit, 0.62);
        if (odd) for (const s of [-1, 1]) leaf(b, s * 0.43 * w, 0, 0, dt * hg, 0.13 * w, 0.4 * unit);
      });
    }
  }

  // Wall: pilasters on the corners, carved panels beside the centre, a deep empty niche between round shafts in the centre.
  const [f0, f1] = badaSections('tri').tala;
  const [y, h] = [hb * f0 + 0.015 * hb, (f1 - f0) * hb * 0.96];
  const d = 1.55 * unit;
  for (const p of all) {
    if (p.side === blind) continue;
    paint(0.25, Math.round(p.t * 10), p.side);
    onFace(b, p.side, p.t, y, p.d, () => {
      if (p.kind === 'kanika') pilaster(b, 1.66 * p.w, h, d, 9);
      else if (p.kind === 'anuratha') {
        const w = 1.76 * p.w;
        niche(b, 0.8 * w, 0.4 * h, d);
        box(b, -w / 2, w / 2, 0.4 * h, 0.435 * h, 0.9 * d);
        for (const s of [-1, 1]) box(b, s * 0.46 * w - 0.04 * w, s * 0.46 * w + 0.04 * w, 0.435 * h, 0.95 * h, 0.6 * d, SHAFT);
        field(b, ARCH, 0.84 * w, 0.515 * h, 0.5 * d, 4, 6, 0.435 * h);
        box(b, -w / 2, w / 2, 0.95 * h, h, 0.9 * d);
      } else {
        niche(b, 0.95 * p.w, h, d);
        for (const s of [-1, 1]) {
          b.at(trs(s * 0.6 * p.w, 0, 0), () => colonette(b, 0.2 * p.w, h, 0.85 * d));
          b.at(trs(s * 0.85 * p.w, 0, 0), () => pilaster(b, 0.27 * p.w, h, 0.9 * d, 9));
        }
      }
    });
  }
}

// ---------------------------------------------------------------- hall

/** Small vase on a round foot that ends the roof: radius and height in metres. */
const POT = [[0.34, 0], [0.34, 0.07], [0.2, 0.11], [0.14, 0.17], [0.22, 0.27], [0.23, 0.36], [0.16, 0.45], [0.09, 0.49], [0.15, 0.53], [0.12, 0.56], [0, 0.62]];

/** Plan ring with its long sides divided into single stones; the same division for every size of the ring. */
function stones(ring, parts) {
  const pts = [];
  const ao = [];
  ring.pts.forEach((p, i) => {
    const q = ring.pts[(i + 1) % ring.pts.length];
    for (let k = 0; k < parts[i]; k++) {
      pts.push([p[0] + ((q[0] - p[0]) * k) / parts[i], p[1] + ((q[1] - p[1]) * k) / parts[i]]);
      ao.push(ring.ao[i] + ((ring.ao[(i + 1) % ring.ao.length] - ring.ao[i]) * k) / parts[i]);
    }
  });
  return { pts, ao };
}

/** Sloping stone eave over a bay with a stepped, carved gable on it. Local frame: wall face at z = 0, wall head at y = 0. */
function gable(b, half, detail, paint) {
  const [out, y0, y1, thick] = [0.5, -0.27, -0.06, 0.07];
  const n = detail ? 1 : 22;
  paint(1);
  for (let i = 0; i < n; i++) { // rounded flutes run down the slope
    const [x0, x1] = [-half + (2 * half * i) / n, -half + (2 * half * (i + 1)) / n];
    const xm = (x0 + x1) / 2;
    const up = detail ? 0 : 0.028;
    for (const [a, c, ya, yc] of detail ? [[x0, x1, 0, 0]] : [[x0, xm, 0, up], [xm, x1, up, 0]]) {
      b.quad([a, y0 + ya, out], [c, y0 + yc, out], [c, y1 + yc, -0.1], [a, y1 + ya, -0.1]);
      b.quad([a, y0 - thick, out - 0.02], [c, y0 - thick, out - 0.02], [c, y0 + yc, out], [a, y0 + ya, out]);
    }
  }
  b.quad([-half, y1 - thick - 0.02, -0.1], [half, y1 - thick - 0.02, -0.1], [half, y0 - thick, out - 0.02], [-half, y0 - thick, out - 0.02], { ao: [0.3, 0.3, 0.55, 0.55] });
  for (const s of [-1, 1]) {
    const e = [[s * half, y0 - thick, out - 0.02], [s * half, y1 - thick - 0.02, -0.1], [s * half, y1, -0.1], [s * half, y0, out]];
    if (s > 0) b.quad(...e);
    else b.quad(e[3], e[2], e[1], e[0]);
  }
  const block = (w, a, c, z) => b.box(-w, a, z - 1.3, w, c, z, ['north', 'bottom']);
  const tiers = [[0.88, -0.1, 0.2, 0.2], [0.68, 0.24, 0.5, 0.06], [0.45, 0.54, 0.8, -0.06]];
  tiers.forEach(([k, a, c, z], i) => {
    const w = k * half;
    paint(2 + i);
    block(w, a, c, z);
    if (detail) return;
    block(w + 0.025, c, c + 0.04, z + 0.05);
    b.at(trs(0, Math.max(a, 0) + 0.015, z), () => {
      const h = c - Math.max(a, 0) - 0.03;
      if (i === 1) {
        const m = 11;
        for (let k2 = 0; k2 < m; k2++) {
          const x = ((k2 - (m - 1) / 2) * 1.9 * w) / m;
          for (const s of [-1, 0, 1]) leaf(b, x, 0.01, s * 0.55, h * (s ? 0.8 : 0.98), 0.07, 0.045);
        }
      } else field(b, i ? LOZENGE : CHECK, 1.92 * w, h, 0.045, i ? 7 : 13, i ? 1 : 1);
    });
  });
  paint(6);
  if (detail) b.box(-0.24, 0.8, -1.2, 0.24, 1.2, -0.14, ['north', 'bottom']);
  else {
    b.box(-0.3, 0.84, -1.35, 0.3, 1.2, -0.16, ['north', 'bottom']);
    b.at(trs(0, 0.83, -0.15), () => medallion(b, 0.19, 0.09, false));
  }
}

/**
 * The hall, base centre at the origin: moulded wall and a pyramid of separate slabs with a pot on it. width along x, depth along z,
 * raha to raha. doors and windows as in the kit, so that frameSolids() describes them. blind: wall towards the tower.
 */
export function addHall(b, { width, depth, height, doors, windows, wall = 0.5, slabs = 9, blind = 0, detail, tint, seed }) {
  const tones = palette(tint);
  const paint = (i, j = 0) => b.use(STONE, tones.at(0.2, i, j + seed));
  const stone = () => paint(3);
  const size = Math.min(width, depth);
  const unit = 0.02 * size;
  const step = 0.06 * size;
  const plan = detail === 2 ? { hx: width / 2 - 0.3 * step, hz: depth / 2 - 0.3 * step, ratha: 1, step: 0 } : { hx: width / 2, hz: depth / 2, ratha: 3, step };
  const hb = height * wall;
  const summit = height - POT.at(-1)[1];
  const hr = summit - hb;
  const [eaves, last] = [1.09, 0.17];
  const rng = makeRng(seed);
  const rows = badaRows({ plan, h: hb, kind: 'tri', unit, detail, cornice: 3, material: STONE, band: STONE, shade: () => tones.at(0.2, Math.floor(rng.next() * 97), seed) });
  const ringAt = (k, off) => rathaRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, off });
  const scale = (t) => eaves + (last - eaves) * t + 0.04 * t * (1 - t);
  if (detail === 2) {
    rows.push(...[0.01, 0.07, 0.5, 1].map((t) => ({ ring: ringAt(scale(t), 0), y: hb + hr * t, ao: 1, rgb: tint })));
    courses(b, rows);
  } else {
    rows.forEach((r, j) => { r.tone = (i) => tones.at(0.2, i, (j >> 1) + seed); });
    courses(b, rows);
    const n = detail ? 7 : slabs;
    // Each slab: dark gap, underside, thick rounded edge; its top slopes back, pale, to the gap under the next one.
    const profile = detail
      ? [[0, -1.9, 0.5], [0.26, -1.9, 0.5], [0.34, 0, 0.85], [0.8, 0, 1]]
      : [[0, -2, 0.5], [0.24, -2, 0.5], [0.27, -0.45, 0.7], [0.37, -0.05, 0.95], [0.58, 0.08, 1], [0.76, -0.12, 1], [0.84, -0.75, 1]];
    const base = ringAt(eaves, 0);
    const parts = base.pts.map((p, i) => {
      const q = base.pts[(i + 1) % base.pts.length];
      return detail ? 1 : Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.8));
    });
    const roof = [];
    for (let s = 0; s < n; s++) {
      const k = scale(s / n);
      profile.forEach(([f, off, ao], j) => {
        const ring = stones(ringAt(k, off * unit), parts);
        if (!detail && j > 1) { // worn stones: none of the edges is dead straight
          ring.dy = ring.pts.map((_, i) => 0.026 * (grain(i, s * 5 + 1) - 0.5));
          ring.pts = ring.pts.map(([x, z], i) => { const g = 1 - 0.008 * grain(i, s * 5 + 2); return [x * g, z * g]; });
        }
        const top = j === profile.length - 1;
        roof.push({ ring, y: hb + hr * ((s + f) / n), ao, tone: (i) => (top ? mixed(tones.at(0, i, s + 200), tones.pale, 0.65) : tones.at(0.1, i, s + 220)) });
      });
      if (detail) continue;
      // Small pointed leaves stand on the edge at intervals.
      paint(s, 9);
      for (let q = 0; q < 4; q++) {
        const [reach, along] = q % 2 ? [plan.hx, plan.hz] : [plan.hz, plan.hx];
        const m = Math.max(2, Math.round((2 * along * k) / 0.95));
        for (let i = 0; i < m; i++) {
          const t = ((i + 0.5) / m - 0.5) * 2 * (along * k - step * k);
          if (q !== blind && s < 5 && Math.abs(t) < 1.45) continue; // the gable stands here
          const inner = Math.abs(t) < 0.42 * (along - step) * k;
          onFace(b, q, t, hb + hr * ((s + 0.42) / n), (reach - (inner ? 0 : step)) * k + 0.05 * unit, () => leaf(b, 0, 0, 0, 0.105, 0.11, 0.03));
        }
      }
    }
    roof.push({ ring: stones(ringAt(last, -0.5 * unit), parts), y: summit, ao: 0.9, tone: () => tint });
    courses(b, roof);
    b.use(STONE, tones.pale);
    lid(b, roof.at(-1).ring, summit);
  }
  if (detail === 2) lid(b, rows.at(-1).ring, summit);
  paint(8);
  b.lathe(0, 0, (detail === 2 ? [POT[0], POT[4], POT.at(-1)] : POT).map(([x, y]) => [x, summit + y]), [16, 8, 5][detail]);
  if (detail === 2) return;

  const faceAt = (s) => (s % 2 ? plan.hx : plan.hz);
  const door = DOOR(unit);
  for (const d of doors) onFace(b, d.side, 0, 0, faceAt(d.side) + door.off, () => closedDoor(b, d.w, d.h, { d: door.d, stone, bands: detail ? 1 : 3 }));
  for (const { side } of [...doors, ...windows]) onFace(b, side, 0, hb, faceAt(side), () => gable(b, 1.42, detail, (i) => paint(i, side)));
  // Creepers on the two recessed bands of the door frame, checks over the opening: nothing passes the front of the frame, which has a collider.
  if (!detail) for (const k of doors) onFace(b, k.side, 0, 0, faceAt(k.side) + door.off, () => {
    const bw = 0.14 * k.w; // width of one band of closedDoor()
    paint(9, k.side);
    for (const s of [-1, 1]) for (const [i, z] of [[0, 0.7], [1, 0.85]]) b.at(trs(s * (k.w / 2 + (i + 0.5) * bw), 0.12, z * door.d), () => creeper(b, 0.95 * bw, k.h - 0.14, 0.03, 12));
    b.at(trs(0, k.h + bw, 0.85 * door.d), () => field(b, CHECK, k.w + 3 * bw, bw, 0.03, 12, 1));
    b.at(trs(0, k.h, 0.7 * door.d), () => field(b, LOZENGE, k.w, bw, 0.03, 9, 1));
  });

  const frame = WINDOW(unit);
  if (detail === 1) { // the dark opening alone, or it would vanish where the levels change
    b.use('flat', mixed([30, 26, 23], tint, 0.3));
    for (const w of windows) onFace(b, w.side, 0, w.y, faceAt(w.side) + 0.03, () => b.quad([-w.w / 2, 0, 0], [w.w / 2, 0, 0], [w.w / 2, w.h, 0], [-w.w / 2, w.h, 0]));
    return;
  }
  const [f0, f1] = badaSections('tri').tala;
  const [y, h] = [(f0 + 0.01) * hb, (f1 - f0) * hb * 0.98];
  for (const w of windows) {
    onFace(b, w.side, 0, w.y, faceAt(w.side) + frame.off, () => stoneWindow(b, w.w, w.h, { d: frame.d, stone, type: w.type, n: w.n }));
    paint(4, w.side);
    for (const s of [-1, 1]) onFace(b, w.side, s * 1.125, y, faceAt(w.side), () => pilaster(b, 0.25, h, 1.45 * unit, 8));
  }
  for (const p of pagas(plan)) {
    if (p.kind === 'raha') continue;
    const s = Math.sign(p.t);
    const put = (t, fn) => onFace(b, p.side, s * (Math.abs(p.t) + t * p.w), y, p.d, fn);
    const tone = (i) => tones.at(0.2, i, p.side * 3 + s + 300);
    paint(5, p.side + s);
    put(0.77, () => pilaster(b, 0.4 * p.w, h, 1.5 * unit, 8));
    if (p.side === blind) continue; // the passage and the tower hide the rest
    put(0.44, () => colonette(b, 0.13, h, 1.1 * unit));
    put(0.07, () => shaftPanel(b, 0.52 * p.w, h, 1.3 * unit, tone));
    paint(7, p.side + s);
    put(-0.29, () => colonette(b, 0.13, h, 1.1 * unit));
    put(-0.66, () => shaftPanel(b, 0.52 * p.w, h, 1.3 * unit, (i) => tone(i + 11)));
  }
}

/** Closed passage between hall and tower. The outer faces are those of a plain block; mouldings are cut into it. */
export function addPassage(b, { w, z0, z1, h, detail, tint, seed }) {
  if (detail) {
    b.use(STONE, tint, 0.8).box(-w / 2, 0, z0, w / 2, h, z1, ['bottom']);
    return;
  }
  const tones = palette(tint);
  const cut = 0.09;
  const profile = [[0, 0], [0, 0.07], [cut, 0.09], [cut, 0.12], [0, 0.14], [0, 0.21], [cut, 0.23], [cut, 0.8], [0.02, 0.82], [0.02, 0.87], [cut, 0.89], [cut, 0.92], [0, 0.94], [0, 1]];
  const rows = profile.map(([o, f], j) => ({
    ring: { pts: [[-w / 2 + o, z1], [w / 2 - o, z1], [w / 2 - o, z0], [-w / 2 + o, z0]], ao: [1, 1, 1, 1] },
    y: f * h, ao: o === cut ? 0.55 : 0.8, tone: () => tones.at(0.2, j, seed),
  }));
  courses(b, rows);
  b.use(STONE, tones.at(0.2, 5, seed));
  for (const s of [1, 3]) for (const t of [-0.12, 0.2]) onFace(b, s, (s === 1 ? -1 : 1) * ((z0 + z1) / 2 + t), 0.24 * h, w / 2 - cut, () => pilaster(b, 0.26, 0.55 * h, 0.085, 7));
  b.use(STONE, tint, 0.8);
  lid(b, rows.at(-1).ring, h);
}

/** Small shrine front for the outside of the low wall: foot, two posts, empty niche, lintel, pointed arch. */
export function wallNiche(b, w, h, d) {
  box(b, -w / 2, w / 2, 0, 0.12 * h, d);
  for (const s of [-1, 1]) box(b, s * 0.32 * w - 0.1 * w, s * 0.32 * w + 0.1 * w, 0.12 * h, 0.46 * h, 0.8 * d, SHAFT);
  b.quad([-0.22 * w, 0.12 * h, 0.012], [0.22 * w, 0.12 * h, 0.012], [0.22 * w, 0.46 * h, 0.012], [-0.22 * w, 0.46 * h, 0.012], { ao: [0.36, 0.36, 0.22, 0.22] });
  box(b, -w / 2, w / 2, 0.46 * h, 0.55 * h, d);
  cell(b, ARCH, 0, 0.75 * h, 0.36 * w, 0.2 * h, d, 0.6);
  for (const s of [-1, 1]) leaf(b, s * 0.34 * w, 0.55 * h, s * 0.35, 0.2 * h, 0.2 * w, 0.7 * d);
}
