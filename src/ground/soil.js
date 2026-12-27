// The land itself: one closed surface per chunk that also runs on under streets, courts and houses. Whatever lies on it can end
// anywhere without a gap to look through. It is a net of triangles; each corner carries one kind of soil, and where the kinds differ
// the triangle is divided at points that depend on its edges only, so neighbours always share their corners.
import { matId } from '../shared/materials.js';
import { value2 } from '../shared/noise.js';
import { triangulate } from '../shared/poly.js';
import { CHUNK } from '../world/world.js';
import { onBorder, ringsOf } from './land.js';
import { isPavedYard } from './paving.js';
import { boundsOf, carve, gridCells, regionArea } from './region.js';
import { FILM } from './sheet.js';
import { smooth } from './streets.js';

const MESH = [2.3, 8, 16]; // wanted distance between corners at each level; rounded so that it divides the terrain grid
const SKIRT = 0.4; // metres the rim of a chunk reaches down, so that no level shows a gap against another; deeper than any drain
// Share of a mesh width that corners are moved, so that no border of two soils runs north-south. From a quarter on a triangle could fold over.
const WANDER = 0.24;

export function dustTint(c, x, z, out) {
  const k = 238 * (1 + 0.14 * (value2(x * 0.21, z * 0.21, 21) - 0.5) + 0.12 * (value2(x * 0.6, z * 0.6, 22) - 0.5));
  // Traffic throws pale dust on the first metre, unevenly: it lies loose in one place and is swept bare in the next.
  const pale = 0.45 * (1 - smooth(0, 0.9, out)) * (0.3 + 1.4 * value2(x * 0.27, z * 0.27, 23));
  c[0] = k + (255 - k) * pale;
  c[1] = k * 0.99 + (250 - k * 0.99) * pale;
  c[2] = k * 0.975 + (238 - k * 0.975) * pale;
  // Where wheels and feet leave the street the earth is packed hard, browner and darker. Nothing of this from 1.9 m on.
  const packed = (1 - smooth(0.4, 1.9, out)) * smooth(0.5, 0.78, value2(x * 0.38 + 11, z * 0.38, 24));
  c[0] *= 1 - 0.15 * packed;
  c[1] *= 1 - 0.2 * packed;
  c[2] *= 1 - 0.26 * packed;
}

function soilTint(c, x, z, out, r, g, b) {
  const near = 1 - smooth(1, 7, out); // trodden and dusty towards the street
  const k = (0.88 + 0.1 * near) * (1 + 0.2 * (value2(x * 0.09, z * 0.09, 31) - 0.5) + 0.14 * (value2(x * 0.35, z * 0.35, 32) - 0.5));
  c[0] = r * k;
  c[1] = g * k;
  c[2] = b * k;
}

/**
 * Kinds of soil. want() is compared at every corner, the largest wins; trodden earth is what is left at zero.
 * raw = mean sRGB colour of the finished texture (src/materials), usual = the tint it mostly gets here. Two soils have to run into each
 * other through their tints, because a triangle can only carry one texture.
 */
export const SOILS = [
  { mat: 'earth', raw: [120, 104, 90], usual: [234, 237, 235], want: () => 0, tint: (c, x, z, out) => soilTint(c, x, z, out, 252, 255, 253) },
  {
    mat: 'dust_verge',
    raw: [140, 123, 107],
    usual: [240, 238, 234],
    want: (x, z, out) => 0.42 - 0.15 * Math.min(6, Math.max(0, out)) + 1.2 * (0.8 * value2(x * 0.15, z * 0.15, 75) + 0.2 * value2(x * 0.45, z * 0.45, 76) - 0.5),
    tint: dustTint,
  },
  {
    // Weeds and grass that have dried since the rains; nobody waters them. Holding back more of the green would turn bare spots purple.
    mat: 'grass',
    raw: [104, 109, 69],
    usual: [234, 210, 219],
    want: (x, z, out) => 0.75 * value2(x * 0.085, z * 0.085, 71) + 0.25 * value2(x * 0.27, z * 0.27, 72) - 0.59 - 0.4 * (1 - smooth(0.6, 3, out)),
    tint: (c, x, z, out) => soilTint(c, x, z, out, 252, 226, 236),
  },
  {
    mat: 'garden_soil',
    raw: [95, 79, 64],
    usual: [234, 237, 235],
    want: (x, z, out) => 0.85 * value2(x * 0.1 + 40, z * 0.1, 73) + 0.15 * value2(x * 0.33, z * 0.33, 74) - 0.69 - 0.3 * (1 - smooth(1, 5, out)),
    tint: (c, x, z, out) => soilTint(c, x, z, out, 252, 255, 253),
  },
].map((s) => ({ ...s, id: matId(s.mat), mean: s.raw.map((v, k) => (v * s.usual[k]) / 255) }));
const KINDS = SOILS.length;

const light = ([r, g, b]) => 0.3 * r + 0.6 * g + 0.1 * b;

/**
 * MEET[s][k]: factors that bring soil s to where it meets soil k: half way, but not lighter than either texture can be. Mostly brightness;
 * taking on the full colour as well would make dust beside dry grass look mossy.
 */
const MEET = SOILS.map((s) => SOILS.map((k) => {
  const to = s.mean.map((v, n) => Math.min((v + k.mean[n]) / 2, s.raw[n], k.raw[n]));
  return to.map((v, n) => 0.3 * (v / s.mean[n]) + 0.7 * (light(to) / light(s.mean)));
}));

/** What the surface that the data give a yard adds to want(), in the order of SOILS. */
const YARDS = { earth: [0, 0, -0.1, -0.04], grass: [0, -0.25, 0.34, 0] };
const PARKED = [0, 0.12, -0.5, -0.5]; // nothing grows where vehicles stand and turn

/** want() of every soil at a place into w, from index `at`; returns the winner. g = ground polygon there. */
function wantsAt(w, at, x, z, out, g) {
  const more = g?.parking ? PARKED : g?.kind === 'yard' ? YARDS[g.mat] : undefined;
  let best = 0;
  for (let s = 0; s < KINDS; s++) {
    w[at + s] = SOILS[s].want(x, z, out) + (more ? more[s] : 0);
    if (w[at + s] > w[at + best]) best = s;
  }
  return best;
}

const SEAM = 0.34; // difference of want() over which a soil takes on the colour in which it meets its neighbour

/** Tint of soil s at a place, drawn towards the colour of whatever nearly won there, so that no border is a hard line. */
function groundTint(c, s, x, z, out, w, at) {
  SOILS[s].tint(c, x, z, out);
  let [next, gap] = [-1, SEAM];
  for (let k = 0; k < KINDS; k++) {
    if (k === s) continue;
    const d = Math.max(0, w[at + s] - w[at + k]);
    if (d < gap) [next, gap] = [k, d];
  }
  if (next < 0) return;
  const t = (1 - gap / SEAM) ** 2;
  const to = MEET[s][next];
  for (let n = 0; n < 3; n++) c[n] *= 1 + (to[n] - 1) * t;
}

/** The soil that lies at a place, for things that have to go on from it: { mat, tint, colour }, colour = the mean sRGB it shows there. */
export function soilAt(world, x, z, out) {
  const w = new Float64Array(KINDS);
  const s = SOILS[wantsAt(w, 0, x, z, out, world.groundAt(x, z).item)];
  const tint = [0, 0, 0];
  groundTint(tint, SOILS.indexOf(s), x, z, out, w, 0);
  return { mat: s.id, tint, colour: tint.map((v, n) => (Math.min(255, v) * s.raw[n]) / 255) };
}

// Points of the net: the corners of its grid first, then whatever a triangle is divided at. Street distance, sky, wants, height and slope
// are looked up at the corners only and blended everywhere else, which is exact for the height and saves nine tenths of the work.
const X = 0;
const Z = 1;
const Y = 2;
const NX = 3;
const OUT = 6;
const OPEN = 7;
const WANT = 8;
const SIZE = WANT + KINDS;

const FULL = Symbol('nothing is missing in this cell');
const NONE = [];
const edgeOf = (p, q) => (p < q ? p * 65536 + q : q * 65536 + p);

/** One net per chunk. A class and not a nest of closures: those are made anew for every chunk, and the engine then never settles on fast code. */
class Net {
  constructor(sheet, corners, room) {
    this.sheet = sheet;
    this.n = 0;
    this.v = new Float64Array(room * SIZE);
    this.ids = new Int32Array(room * KINDS).fill(-1); // vertex of a point for each soil, made on demand
    this.c = [0, 0, 0];
    this.kind = new Uint8Array(corners); // soil of every corner
    this.hidden = new Uint8Array(corners); // is it under paving or a house? No need to work out patches there.
    this.borders = new Map();
    this.shown = new Set(); // edges between two hidden corners at which a triangle is divided that itself lies partly in the open
    this.dry = FULL; // what the cell that is being laid has of dry land
    this.cuts = NONE; // and the drains in it
    this.beside = false; // does a cell next to it have one?
    this.stops = new Map(); // edge between two points -> places [x, z] on it where the line of a drain ends that only one side is cut along
    this.pieces = []; // what is left of the cells with drains
  }

  add() {
    if ((this.n + 1) * SIZE > this.v.length) {
      const { v, ids } = this;
      this.v = new Float64Array(v.length * 2);
      this.v.set(v);
      this.ids = new Int32Array(ids.length * 2).fill(-1);
      this.ids.set(ids);
    }
    return this.n++;
  }

  /** Point that is the weighted mean of two or three others. */
  blend(p, q, t, r = -1, u = 0) {
    const i = this.add();
    const { v } = this;
    const a = 1 - t - u;
    for (let k = 0; k < SIZE; k++) v[i * SIZE + k] = v[p * SIZE + k] * a + v[q * SIZE + k] * t + (r < 0 ? 0 : v[r * SIZE + k] * u);
    return i;
  }

  /** Point at (x, z) in the plane of the triangle p, q, r. */
  inside(p, q, r, x, z) {
    const { v } = this;
    const px = v[p * SIZE];
    const pz = v[p * SIZE + 1];
    const ax = v[q * SIZE] - px;
    const az = v[q * SIZE + 1] - pz;
    const bx = v[r * SIZE] - px;
    const bz = v[r * SIZE + 1] - pz;
    const d = ax * bz - bx * az;
    const i = this.blend(p, q, ((x - px) * bz - bx * (z - pz)) / d, r, (ax * (z - pz) - (x - px) * az) / d);
    this.v[i * SIZE] = x;
    this.v[i * SIZE + 1] = z;
    return i;
  }

  vertex(i, s, lift) {
    const { v, c } = this;
    const o = i * SIZE;
    const x = v[o + X];
    const z = v[o + Z];
    groundTint(c, s, x, z, v[o + OUT], v, o + WANT);
    const nx = v[o + NX];
    const ny = v[o + NX + 1];
    const nz = v[o + NX + 2];
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    return this.sheet.vertex(x, v[o + Y] + lift, z, nx * l, ny * l, nz * l, x, -z, c[0], c[1], c[2], 255 * v[o + OPEN], SOILS[s].id);
  }

  shared(i, s) {
    const k = i * KINDS + s;
    const id = this.ids[k];
    return id < 0 ? (this.ids[k] = this.vertex(i, s, 0)) : id;
  }

  /** Point on the edge between two corners where one soil gives way to the other. */
  border(p, q) {
    const key = edgeOf(p, q);
    let b = this.borders.get(key);
    if (b === undefined) {
      const { v, kind } = this;
      const lo = Math.min(p, q);
      const hi = Math.max(p, q);
      const from = v[lo * SIZE + WANT + kind[lo]] - v[lo * SIZE + WANT + kind[hi]];
      const to = v[hi * SIZE + WANT + kind[lo]] - v[hi * SIZE + WANT + kind[hi]];
      this.borders.set(key, (b = this.blend(lo, hi, Math.min(0.85, Math.max(0.15, from / (from - to))))));
    }
    return b;
  }

  /**
   * Soil s reaches over its border a-d in one or two ragged tongues, towards the corner `to` of the same triangle, so that the border does
   * not show as a straight line. A tongue stays inside the triangle and with it on one plane of the terrain.
   */
  tongues(a, d, s, to) {
    const { v, sheet } = this;
    const ax = v[a * SIZE];
    const az = v[a * SIZE + 1];
    const dx = v[d * SIZE];
    const dz = v[d * SIZE + 1];
    const tx = v[to * SIZE] - ax;
    const tz = v[to * SIZE + 1] - az;
    const count = Math.hypot(dx - ax, dz - az) > 1.1 ? 2 : 1;
    const room = Math.max(1, Math.hypot(tx, tz));
    const left = (dx - ax) * tz - tx * (dz - az) < 0; // is `to` on the left of a-d?
    for (let k = 0; k < count; k++) {
      const u = value2(ax * 3.1 + k * 7, dz * 2.7, 103);
      const w = value2(dx * 2.3, az * 3.7 + k * 5, 104);
      const t0 = (k + 0.4 * u) / count;
      const t1 = (k + 1 - 0.4 * w) / count;
      const long = Math.min(0.7, (0.25 + 0.6 * u) / room);
      const mid = t0 + (t1 - t0) * (0.2 + 0.6 * w);
      const [p, q, r] = [this.blend(a, d, t0), this.blend(a, d, t1), this.blend(a, d, mid * (1 - long), to, long)];
      const [b0, b1, tip] = [this.vertex(p, s, FILM), this.vertex(q, s, FILM), this.vertex(r, s, FILM)];
      if (left) sheet.tri(b0, b1, tip);
      else sheet.tri(b0, tip, b1);
    }
  }

  covered(p, q, r) {
    const { hidden } = this;
    return hidden[p] === 1 && hidden[q] === 1 && hidden[r] === 1;
  }

  /** First pass over all triangles: fills this.shown. */
  look(p, q, r) {
    const { kind, hidden, shown } = this;
    if ((kind[p] === kind[q] && kind[q] === kind[r]) || this.covered(p, q, r)) return;
    if (hidden[p] && hidden[q]) shown.add(edgeOf(p, q));
    if (hidden[q] && hidden[r]) shown.add(edgeOf(q, r));
    if (hidden[r] && hidden[p]) shown.add(edgeOf(r, p));
  }

  /** Lay a triangle p, q, r (counter-clockwise from above) in parts of one soil each. rough: with patches along their borders. */
  divide(p, q, r, rough) {
    const { kind, sheet } = this;
    const whole = this.dry === FULL && !this.cuts.length;
    if (kind[p] === kind[q] && kind[q] === kind[r]) {
      const s = kind[p];
      if (whole && !this.beside) sheet.tri(this.shared(p, s), this.shared(q, s), this.shared(r, s));
      else this.part(s, [p, q, r], p, q, r);
      return;
    }
    if (this.covered(p, q, r)) {
      this.part(kind[p], this.plain(p, q, r), p, q, r);
      return;
    }
    if (kind[p] !== kind[q] && kind[q] !== kind[r] && kind[p] !== kind[r]) {
      const [a, b, d] = [this.border(p, q), this.border(q, r), this.border(r, p)];
      const mid = this.blend(a, b, 1 / 3, d, 1 / 3);
      this.part(kind[p], [p, a, mid, d], p, q, r);
      this.part(kind[q], [q, b, mid, a], p, q, r);
      this.part(kind[r], [r, d, mid, b], p, q, r);
      return;
    }
    while (kind[q] !== kind[r]) [p, q, r] = [q, r, p]; // p is the odd one
    const [a, d] = [this.border(p, q), this.border(r, p)];
    this.part(kind[p], [p, a, d], p, q, r);
    this.part(kind[q], [a, q, r, d], p, q, r);
    if (!rough || !whole) return;
    const u = this.v[a * SIZE];
    const w = this.v[d * SIZE + 1];
    if (value2(u * 1.9, w * 1.9, 105) > 0.5) this.tongues(a, d, kind[q], p);
    else this.tongues(a, d, kind[p], value2(u, w, 106) > 0.5 ? q : r);
  }

  /**
   * A hidden triangle as one piece, but with the corners that a neighbour in the open has on a common edge. It begins at one of those, so
   * that no triangle of a fan is empty.
   */
  plain(p, q, r) {
    const ring = [];
    let first = 0;
    for (const [a, b] of [[p, q], [q, r], [r, p]]) {
      ring.push(a);
      if (this.kind[a] === this.kind[b] || !this.shown.has(edgeOf(a, b))) continue;
      first ||= ring.length;
      ring.push(this.border(a, b));
    }
    return first ? [...ring.slice(first), ...ring.slice(0, first)] : ring;
  }

  /** A convex piece of soil s inside the triangle p, q, r of the net. */
  part(s, ring, p, q, r) {
    if (this.dry !== FULL || this.cuts.length || (this.beside && this.isStopped(ring))) {
      this.pared(s, ring, p, q, r);
      return;
    }
    const first = this.shared(ring[0], s);
    let last = this.shared(ring[1], s);
    for (let k = 2; k < ring.length; k++) {
      const next = this.shared(ring[k], s);
      this.sheet.tri(first, last, next);
      last = next;
    }
  }

  /** Does the line of a cut in the cell beside this one end on an edge of the ring? */
  isStopped(ring) {
    return ring.some((a, i) => this.stops.has(edgeOf(a, ring[(i + 1) % ring.length])));
  }

  /** The same for a cell that is not all dry land, or has a drain in it or such a line beside it. */
  pared(s, ring, p, q, r) {
    const { v, dry, cuts, stops } = this;
    const plan = ring.map((i) => [v[i * SIZE], v[i * SIZE + 1], i]);
    let regs = dry === FULL ? [{ outer: plan, holes: [], convex: true }] : carve(dry, plan).inside;
    for (const slot of cuts) regs = carve(regs, slot.ring).outside;
    const piece = { s, plan, regs, p, q, r };
    if (!cuts.length) {
      this.lay(piece);
      return;
    }
    // Where the line of a cut leaves the piece, what lies next to it needs a corner too, or the two would round apart.
    plan.forEach((a, i) => {
      const b = plan[(i + 1) % plan.length];
      if (onBorder(a, b)) return;
      const key = edgeOf(a[2], b[2]);
      for (const { outer } of regs) {
        for (const c of outer) {
          if (!isWithin(c, a, b)) continue;
          if (!stops.has(key)) stops.set(key, []);
          stops.get(key).push(c);
        }
      }
    });
    this.pieces.push(piece);
  }

  /** Lay what is left of a piece, with every corner that something beside it has on its outline. */
  lay({ s, plan, regs, p, q, r }) {
    const { v, sheet, stops } = this;
    const more = stops.size ? plan.flatMap((a, i) => stops.get(edgeOf(a[2], plan[(i + 1) % plan.length][2])) ?? []) : NONE;
    if (!more.length && regs.length === 1 && regs[0].outer === plan) {
      for (let k = 1; k + 1 < plan.length; k++) sheet.tri(this.shared(plan[0][2], s), this.shared(plan[k][2], s), this.shared(plan[k + 1][2], s));
      return;
    }
    for (const g of regs) {
      const { outer, holes, convex } = g;
      const corners = regs.length > 1 ? [...regs.flatMap((o) => (o === g ? NONE : o.outer)), ...more] : more;
      const ring = corners.length ? joined(outer, corners) : outer;
      const { points, indices } = convex ? { points: ring, indices: facets(ring) } : triangulate(ring, holes);
      const ids = points.map((c) => (plan.includes(c) ? this.shared(c[2], s) : this.vertex(this.inside(p, q, r, c[0], c[1]), s, 0)));
      for (let k = 0; k < indices.length; k += 3) {
        const [a, b, c] = [indices[k], indices[k + 1], indices[k + 2]];
        sheet.solidTri(points[a], points[b], points[c], ids[a], ids[b], ids[c]);
      }
    }
  }
}

/** Does a place lie on the edge a-b, away from its ends? Asked for every corner and every edge of what is cut, so without a root if it can be. */
function isWithin(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const ll = dx * dx + dz * dz;
  const off = (p[0] - a[0]) * dz - (p[1] - a[1]) * dx;
  if (off * off > 9e-10 * ll) return false; // 0.03 mm beside the line
  const l = Math.sqrt(ll);
  const s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l;
  return s > 1e-4 && s < l - 1e-4;
}

/** The ring with those of the corners in it that lie on its edges. */
function joined(ring, corners) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    out.push(a);
    const on = corners.filter((p) => isWithin(p, a, b));
    if (!on.length) continue;
    const way = (p) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
    on.sort((p, q) => way(p) - way(q));
    for (const p of on) if (Math.abs(p[0] - out.at(-1)[0]) + Math.abs(p[1] - out.at(-1)[1]) > 1e-4) out.push(p);
  }
  return out;
}

/**
 * Triangles of a convex ring as indices. Corners may lie in line with the ones beside them; none of the triangles is empty for that, because
 * the next real corner is cut off together with them.
 */
function facets(ring) {
  const left = ring.map((_, i) => i);
  /** Metres by which corner k of what is left stands out between its neighbours. */
  const bend = (k) => {
    const n = left.length;
    const a = ring[left[(k + n - 1) % n]];
    const b = ring[left[k]];
    const c = ring[left[(k + 1) % n]];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    return (dx * (b[1] - a[1]) - (b[0] - a[0]) * dz) / (Math.sqrt(dx * dx + dz * dz) || 1);
  };
  const bends = left.map((_, k) => bend(k));
  const out = [];
  while (left.length > 3) {
    const n = left.length;
    let best = -1;
    for (let k = 0; k < n; k++) if (bends[k] > 1e-4 && (bends[(k + n - 1) % n] < 1e-4 || bends[(k + 1) % n] < 1e-4) && (best < 0 || bends[k] > bends[best])) best = k;
    if (best < 0) break; // none in line any more
    const [last, next] = [(best + n - 1) % n, (best + 1) % n];
    out.push(left[last], left[best], left[next]);
    left.splice(best, 1);
    bends.splice(best, 1);
    for (const k of [last, next]) bends[k > best ? k - 1 : k] = bend(k > best ? k - 1 : k);
  }
  for (let k = 1; k + 1 < left.length; k++) out.push(left[0], left[k], left[k + 1]);
  return out;
}

const halvings = new Map();

/** Corners of the two triangles of every cell, six numbers each. A cell that a fold of the terrain runs through is halved along it. */
function halved(n, per) {
  const key = n * 1024 + per;
  let out = halvings.get(key);
  if (out) return out;
  halvings.set(key, (out = new Uint16Array(n * n * 6)));
  for (let j = 0, k = 0; j < n; j++) {
    for (let i = 0; i < n; i++, k += 6) {
      const [a, b, d, e] = [j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1];
      out.set(i % per === j % per || (i + j) & 1 ? [a, d, e, a, e, b] : [a, d, b, b, d, e], k);
    }
  }
  return out;
}

/**
 * ctx.land   from landIn()
 * ctx.slots  convex rings that are cut out of the soil (drains)
 * soils      how many kinds may lie in the chunk
 */
export function laySoil(ctx, sheet, lod, soils = KINDS) {
  const { cx, cz, land } = ctx;
  const { step } = sheet.land;
  const per = Math.max(1, Math.round(step / MESH[lod]));
  const size = step / per;
  const n = Math.round(CHUNK / size);
  const [x0, z0] = [cx * CHUNK, cz * CHUNK];
  const net = new Net(sheet, (n + 1) * (n + 1), (n + 1) * (n + 1) * (lod ? 3 : 5));
  spread(net, ctx, { n, per, size, wander: lod === 0 && !land.regs ? 2 * WANDER * size : 0, near: lod === 0 });
  if (soils < KINDS) keep(soils, net.kind, net.v);

  const corners = halved(n, per);
  if (lod === 0) for (let t = 0; t < corners.length; t += 3) net.look(corners[t], corners[t + 1], corners[t + 2]);
  const cells = land.regs && landByCell(land.regs, size, n, x0, z0);
  const near = slotsByCell(ctx.slots, size, n, x0, z0);
  const lay = (cell) => {
    net.dry = cells ? cells[cell] : FULL;
    if (!net.dry) return;
    for (let t = cell * 6; t < cell * 6 + 6; t += 3) {
      const [p, q, r] = [corners[t], corners[t + 1], corners[t + 2]];
      // Seen from far away a shore needs no borders between soils.
      if (lod === 2 && net.dry !== FULL) net.part(net.kind[corners[cell * 6]], [p, q, r], p, q, r);
      else net.divide(p, q, r, lod === 0);
    }
  };
  // The cells with drains come first: only when all of them are cut up is it known which corners the others need.
  near.forEach((slots, cell) => {
    net.cuts = slots;
    lay(cell);
  });
  net.cuts = NONE;
  for (const piece of net.pieces) net.lay(piece);
  for (let cell = 0; cell < n * n; cell++) {
    if (near[cell]) continue;
    net.beside = Boolean(near[cell - 1] || near[cell + 1] || near[cell - n] || near[cell + n]);
    lay(cell);
  }
  rim(ctx, sheet, lod);
}

/** The corners of the grid: place, height, slope, light, and what soil wants to lie there. near: is it worth to see what is hidden? */
function spread(net, { cx, cz, polygons, field, open, roofed }, { n, per, size, wander, near }) {
  const { terrainAt, slopeAt } = net.sheet.land;
  const { v, kind, hidden } = net;
  const [x0, z0] = [cx * CHUNK, cz * CHUNK];
  const yards = yardsAt(polygons, size, n, x0, z0);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = net.add();
      const o = k * SIZE;
      let x = x0 + i * size;
      let z = z0 + j * size;
      if (wander) {
        // Corners on a fold of the terrain may only slide along it: the grid lines and the diagonal of every cell.
        const [a, b] = [i % per, j % per];
        const p = wander * (value2(cx * n + i, cz * n + j, 101) - 0.5);
        if (a) x += p;
        if (b) z += a === b ? p : wander * (value2(cx * n + i, cz * n + j, 102) - 0.5);
      }
      const { out } = field(x, z);
      const g = slopeAt(x, z);
      v[o + X] = x;
      v[o + Z] = z;
      v[o + Y] = terrainAt(x, z);
      v[o + NX] = -g[0];
      v[o + NX + 1] = 1;
      v[o + NX + 2] = -g[1];
      v[o + OUT] = out;
      v[o + OPEN] = open(x, z);
      kind[k] = wantsAt(v, o + WANT, x, z, out, yards[k]);
      hidden[k] = near && (out < -0.3 || isPavedYard(yards[k]) || roofed(x, z)) ? 1 : 0;
    }
  }
}

/** The yard at every corner of the net, if any. Filling the polygons row by row is far quicker than looking up each corner. */
function yardsAt(polygons, size, n, x0, z0) {
  const out = new Array((n + 1) * (n + 1));
  for (const g of polygons) {
    if (g.kind !== 'yard') continue;
    const rings = ringsOf(g);
    const { minZ, maxZ } = boundsOf(rings[0]);
    for (let j = Math.max(0, Math.ceil((minZ - z0) / size - 1e-6)); j <= n && z0 + j * size <= maxZ + 1e-6; j++) {
      const z = z0 + j * size + (j < n ? 1e-4 : -1e-4); // inside the chunk, and not along the border of a polygon
      const cuts = [];
      for (const ring of rings) {
        for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) {
          const [a, b] = [ring[l], ring[k]];
          if (a[1] > z !== b[1] > z) cuts.push(a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
      }
      cuts.sort((p, q) => p - q);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        for (let i = Math.max(0, Math.ceil((cuts[c] - x0) / size - 1e-6)); i <= n && x0 + i * size <= cuts[c + 1] + 1e-6; i++) out[j * (n + 1) + i] = g;
      }
    }
  }
  return out;
}

/** Keep the most frequent soils of a chunk only; every other corner takes the one of them that suits it better. */
function keep(soils, kind, v) {
  const count = SOILS.map((_, s) => kind.filter((k) => k === s).length);
  const left = SOILS.map((_, s) => s).sort((p, q) => count[q] - count[p]).slice(0, soils);
  kind.forEach((s, k) => {
    if (!left.includes(s)) kind[k] = left.reduce((a, b) => (v[k * SIZE + WANT + a] >= v[k * SIZE + WANT + b] ? a : b));
  });
}

function landByCell(regs, size, n, x0, z0) {
  const cells = new Array(n * n).fill(null);
  gridCells(regs, size, (r) => {
    const b = boundsOf(r.outer);
    const k = Math.floor(((b.minZ + b.maxZ) / 2 - z0) / size) * n + Math.floor(((b.minX + b.maxX) / 2 - x0) / size);
    if (!cells[k] && regionArea(r) > size * size - 1e-3) cells[k] = FULL;
    else (cells[k] ??= []).push(r);
  });
  return cells;
}

/** Slots by the cells they may touch; a corner is at most WANDER of a cell away from its place in the grid. */
function slotsByCell(slots, size, n, x0, z0) {
  const cells = [];
  const at = (v) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  for (const s of slots) {
    const { minX, minZ, maxX, maxZ } = s.box;
    for (let j = at((minZ - z0) / size - WANDER); j <= at((maxZ - z0) / size + WANDER); j++) {
      for (let i = at((minX - x0) / size - WANDER); i <= at((maxX - x0) / size + WANDER); i++) {
        if (reaches(s.ring, x0 + (i + 0.5) * size, z0 + (j + 0.5) * size, (0.5 + WANDER) * size)) (cells[j * n + i] ??= []).push(s);
      }
    }
  }
  return cells;
}

/** Does a square around (x, z), h from its middle to its sides, touch a convex ring? Asked only where the box of the ring does. */
function reaches(ring, x, z, h) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    if ((z - a[1]) * dx - (x - a[0]) * dz > h * (Math.abs(dx) + Math.abs(dz))) return false;
  }
  return true;
}

/** Skirt below the border of the chunk, facing outwards. */
function rim({ cx, cz, land, covered }, sheet, lod) {
  const [x0, z0, x1, z1] = [cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK];
  const sides = land.regs ? land.rim : [[[x0, z0], [x0, z1]], [[x0, z1], [x1, z1]], [[x1, z1], [x1, z0]], [[x1, z0], [x0, z0]]];
  const count = sheet.n;
  // Down to the bed of a ditch where this chunk covers it: its neighbour shows the ditch up to their common border.
  const deep = covered.reduce((d, w) => Math.max(d, 0.4 + Math.max(...w.outer.map(([x, z]) => sheet.land.terrainAt(x, z))) - w.y), SKIRT);
  for (const [a, b] of sides) {
    if (lod > 0) sheet.curtain(a, b, -deep, SLACK[lod], 'earth', DARK, { ao: [0.5, 0.8], slack: SLACK[lod] });
    else hang(sheet, a, b, count);
  }
}
const DARK = [150, 150, 150];
const SLACK = [0, 0, 0.005]; // metres by which the skirt may miss a fold of the terrain; it stands as much too high, never too low

/**
 * Skirt of one side in full detail. Its upper edge has exactly the corners that the soil has there (vertices 0 .. count of the sheet):
 * the renderer rounds positions to 2 mm, and two lines with different corners would round apart.
 */
function hang(sheet, a, b, count) {
  const { pos, land } = sheet;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tx = (b[0] - a[0]) / l;
  const tz = (b[1] - a[1]) / l;
  const along = (i) => (pos[i * 3] - a[0]) * tx + (pos[i * 3 + 2] - a[1]) * tz;
  const tops = new Map(); // millimetres along the side -> vertex
  for (let i = 0; i < count; i++) {
    if (Math.abs((pos[i * 3] - a[0]) * tz - (pos[i * 3 + 2] - a[1]) * tx) > 1e-4) continue;
    const s = along(i);
    if (s < -1e-3 || s > l + 1e-3 || Math.abs(pos[i * 3 + 1] - land.terrainAt(pos[i * 3], pos[i * 3 + 2])) > 1e-3) continue;
    tops.set(Math.round(s * 1000), i);
  }
  if (tops.size < 2) return;
  const upper = [...tops.keys()].sort((p, q) => p - q).map((k) => tops.get(k));
  const ends = upper.map(along);
  const feet = [0, ...land.folds(a, b).map((t) => t * l), l];
  const id = matId('earth');
  const put = (x, y, z, s, light) => sheet.vertex(x, y, z, -tz, 0, tx, s, y, DARK[0], DARK[1], DARK[2], light, id);
  const up = upper.map((i, k) => put(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], ends[k], 204));
  const low = feet.map((s) => {
    const x = a[0] + tx * s;
    const z = a[1] + tz * s;
    return put(x, land.terrainAt(x, z) - SKIRT, z, s, 128);
  });
  for (let i = 0, j = 0; i + 1 < up.length || j + 1 < low.length; ) {
    if (j + 1 === low.length || (i + 1 < up.length && ends[i + 1] < feet[j + 1])) sheet.tri(low[j], up[i + 1], up[i++]);
    else sheet.tri(low[j], low[++j], up[i]);
  }
}
