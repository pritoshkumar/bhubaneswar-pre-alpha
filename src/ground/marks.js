// What years of use and the road department leave on a street: joints between the panels, patches, holes, stains, paint, speed breakers,
// manhole covers. Planned in street coordinates from seeds of the street, once for its whole length. MODELLED throughout.
// All of it is one thin layer over the slabs of paving.js, and no mark lies on another, where the two would flicker: whatever comes later looks
// for free ground, draws back from what is there, or ends at it.
import { floor } from '../shared/colliders.js';
import { value2 } from '../shared/noise.js';
import { hash32, Rng } from '../shared/rng.js';
import { CHUNK } from '../world/world.js';
import { ringsOf } from './land.js';
import { inSegment, levelOf, mix, nearestSegment, panelOf, RIM, softSide } from './paving.js';
import { MANHOLE } from './scatter.js';
import { FILM, landOf } from './sheet.js';
import { localOf, segAt, smooth } from './streets.js';

const JOINT = 0.007; // half width of the joint between two concrete panels
const APART = 0.03; // metres between two marks
const PUDDLE = 6 / 512; // metres from the paving to the surface of a full puddle
const STREET = new Set(['carriageway', 'lane', 'service']);
const isMain = (e) => e.cls === 'primary' || e.cls === 'secondary' || e.cls === 'tertiary';
const isPainted = (e) => isMain(e) && e.surface !== 'concrete' && e.width >= 5;

/** Street polygons of a chunk with the stretch of the street that each of them covers: [{ g, f, from, to }]. */
function stretchesOf(ctx) {
  const out = [];
  for (const g of ctx.polygons) {
    const f = STREET.has(g.kind) ? ctx.streets.frames[g.edge] : null;
    if (!f) continue;
    let [from, to] = [Infinity, -Infinity];
    for (const p of g.outer) {
      const { s } = f.locate(p[0], p[1]);
      if (s < from) from = s;
      if (s > to) to = s;
    }
    out.push({ g, f, from, to });
  }
  return out;
}

/** A mark belongs to the chunk that its middle lies in, whichever polygons it reaches over. */
function isMine({ cx, cz }, { f, from, to }, s, d = 0) {
  if (s < from || s >= to) return false;
  const { x, z } = f.at(s, d);
  return x >= cx * CHUNK && x < (cx + 1) * CHUNK && z >= cz * CHUNK && z < (cz + 1) * CHUNK;
}

/** Lays marks on one stretch. */
class Marks {
  constructor(ctx, sheet, stretch) {
    Object.assign(this, stretch, { ctx, sheet, stretch });
    this.level = levelOf(this.g);
    this.tops = ctx.tops.get(this.g);
    this.c = [0, 0, 0, 0];
  }

  mine(s, d) {
    return isMine(this.ctx, this.stretch, s, d);
  }

  /** Height of the paving above the soil as it is drawn at a place; its colour goes to this.c. Beyond the polygon the street is even and plain. */
  paving(x, z) {
    const { c, sheet, tops } = this;
    if (sheet.colorAt(tops[0], tops[1], x, z, c)) return sheet.hitY - sheet.land.terrainAt(x, z);
    [c[0], c[1], c[2]] = this.f.style.tint;
    c[3] = 255 * this.ctx.open(x, z);
    return this.level;
  }

  /** Corner for sheet.lay(): a film above the paving and in its colour, changed by tone(c, x, z). */
  corner(s, d, tone, q = segAt(this.f, s)) {
    const { c } = this;
    const [x, z] = inSegment(q, s, d);
    const lift = this.paving(x, z) + FILM;
    tone?.(c, x, z);
    return [x, z, lift, c[0], c[1], c[2], c[3]];
  }

  /** A flat, stiff thing of `half` metres to each side: it leans with the street, a film above the highest place under it. */
  rest(scatter, archetype, s, d, half, turn, tint) {
    const { terrainAt } = this.sheet.land;
    const q = segAt(this.f, s);
    const [x, z] = inSegment(q, s, d);
    const yaw = Math.atan2(-q.tz, q.tx) + turn;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const places = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]];
    const high = places.map(([a, b]) => {
      const [px, pz] = [x + (cos * a + sin * b) * half, z + (cos * b - sin * a) * half];
      return terrainAt(px, pz) + this.paving(px, pz);
    });
    const rise = [0, 1].map((i) => places.reduce((sum, p, k) => sum + p[i] * high[k], 0) / 4); // from its middle to its sides
    const y = Math.max(...places.map(([a, b], k) => high[k] - a * rise[0] - b * rise[1])) + FILM;
    scatter.add(archetype, [cos, rise[0] / half, -sin, 0, 0, 1, 0, 0, sin, rise[1] / half, cos, 0, x, y, z, 1], tint);
  }

  /** Strip along or across the street, cut where it bends. */
  strip({ s0, s1, d0, d1 }, mat, tone) {
    for (const q of this.f.segs) {
      const [a, b] = [Math.max(s0, q.s0), Math.min(s1, q.s0 + q.len)];
      if (b - a > 0.005) this.sheet.lay([[a, d0], [b, d0], [b, d1], [a, d1]].map(([s, d]) => this.corner(s, d, tone, q)), mat);
    }
  }

  /** Patch with ragged long sides, as a pick or a cutter leaves them. */
  ragged({ s0, s1, d0, d1 }, mat, tone, seed) {
    const across = d1 - d0 > s1 - s0;
    const n = Math.max(1, Math.round((across ? d1 - d0 : s1 - s0) / 0.7));
    const [left, right] = [[], []];
    for (let k = 0; k <= n; k++) {
      const [i, o] = [RAGGED * value2(k * 0.83, 0.2, seed), -RAGGED * value2(k * 0.83, 5.7, seed)];
      const [s, d] = [s0 + ((s1 - s0) * k) / n, d0 + ((d1 - d0) * k) / n];
      left.push(across ? this.corner(s0 + i, d, tone) : this.corner(s, d1 + o, tone));
      right.push(across ? this.corner(s1 + o, d, tone) : this.corner(s, d0 + i, tone));
    }
    this.sheet.band(left, right, mat);
  }

  /**
   * Irregular patch, see Plan.patch(). rings: [share of the way to its rim, tone] from the middle out; without a tone the paving shows its own
   * colour. open: nothing is laid inside the first ring.
   */
  blob({ s, d, spokes }, mat, rings, open = false) {
    const mid = open ? null : this.corner(s, d, rings[0][1]);
    let inner = null;
    for (const [share, tone] of rings) {
      const ring = spokes.map(([x, y]) => this.corner(s + x * share, d + y * share, tone));
      if (mid || inner) {
        ring.forEach((p, k) => {
          const n = (k + 1) % ring.length;
          this.sheet.lay(inner ? [inner[k], p, ring[n], inner[n]] : [mid, p, ring[n]], mat);
        });
      }
      inner = ring;
    }
  }
}
const RAGGED = 0.07; // metres that the sides of a patch wander

const times = (k, b = k) => (c) => {
  c[0] *= k;
  c[1] *= k;
  c[2] *= b;
};
const blend = (rgb, t) => (c) => mix(c, ...rgb, t);
const flat = (rgb) => (c) => {
  [c[0], c[1], c[2]] = rgb;
};

// ---------------------------------------------------------------------------------------------------------------
// What lies where

/** From where to where an outline [[s, d], ...] reaches along coordinate i while the other one is between lo and hi; null if nowhere. */
function reachIn(ring, i, lo, hi) {
  let [from, to] = [Infinity, -Infinity];
  const meet = (v) => {
    if (v < from) from = v;
    if (v > to) to = v;
  };
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length];
    if (a[1 - i] >= lo && a[1 - i] <= hi) meet(a[i]);
    for (const at of [lo, hi]) if (a[1 - i] < at !== b[1 - i] < at) meet(a[i] + ((b[i] - a[i]) * (at - a[1 - i])) / (b[1 - i] - a[1 - i]));
  });
  return from < to ? [from, to] : null;
}

const cornersOf = ({ s0, s1, d0, d1 }) => [[s0, d0], [s1, d0], [s1, d1], [s0, d1]];

const pieces = new WeakMap();

/** Polygons of every street of a world, from all chunks: frame -> [polygon]. */
function piecesOf(world, { frames }) {
  let found = pieces.get(world);
  if (found) return found;
  pieces.set(world, (found = new Map()));
  for (const g of world.ground) {
    const f = STREET.has(g.kind) ? frames[g.edge] : null;
    if (!f) continue;
    if (!found.has(f)) found.set(f, []);
    found.get(f).push(g);
  }
  return found;
}

/**
 * What is not a street's own ground although it lies within its width, because a junction or a second carriageway cuts into it: outlines in
 * street coordinates, one for every stretch between two corners of the street's polygons.
 */
function foreign(world, streets, f) {
  const [edges, stops] = [[], [0, f.length]];
  for (const ring of piecesOf(world, streets).get(f).flatMap(ringsOf)) {
    const line = ring.map(([x, z]) => localOf(nearestSegment(f, x, z), x, z, []));
    line.forEach((a, k) => {
      const b = line[(k + 1) % line.length];
      if (a[0] !== b[0]) edges.push(a[0] < b[0] ? [a, b] : [b, a]);
      if (a[0] > 0 && a[0] < f.length) stops.push(a[0]);
    });
  }
  stops.sort((p, q) => p - q);
  edges.sort(([a], [b]) => a[0] - b[0]);
  let [cut, next] = [[], 0]; // those that a line across the street cuts, and the first that begins further on
  const out = [];
  const wide = f.hw + 1;
  const at = ([a, b], s) => a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0]);
  for (let k = 0; k + 1 < stops.length; k++) {
    const [s0, s1] = [stops[k], stops[k + 1]];
    if (s1 - s0 < 0.005) continue;
    const mid = (s0 + s1) / 2;
    while (next < edges.length && edges[next][0][0] < mid) cut.push(edges[next++]);
    cut = cut.filter(([, b]) => b[0] > mid).sort((p, q) => at(p, mid) - at(q, mid));
    // Its own ground reaches from one of these lines to the next; where a chunk ends two of them fall together.
    let own = null;
    for (let i = 0; i + 1 < cut.length; i += 2) {
      const from = cut[i];
      while (i + 3 < cut.length && at(cut[i + 2], mid) - at(cut[i + 1], mid) < 0.02) i += 2;
      const run = [from, cut[i + 1]];
      if (!own || at(run[1], mid) - at(run[0], mid) > at(own[1], mid) - at(own[0], mid)) own = run;
    }
    const bite = (p, q, to) => {
      const n = Math.abs(p - q) > 0.15 ? Math.ceil((s1 - s0) / 1.5) : 1;
      for (let i = 0; i < n; i++) {
        const [t, u] = [i / n, (i + 1) / n];
        const ring = [[s0 + (s1 - s0) * t, p + (q - p) * t], [s0 + (s1 - s0) * u, p + (q - p) * u], [s0 + (s1 - s0) * u, to], [s0 + (s1 - s0) * t, to]];
        const d = ring.map((c) => c[1]);
        out.push({ s0: ring[0][0], s1: ring[1][0], d0: Math.min(...d), d1: Math.max(...d), ring });
      }
    };
    if (!own) bite(-wide, -wide, wide);
    else {
      if (at(own[0], mid) > 0.04 - f.hw) bite(at(own[0], s0), at(own[0], s1), -wide);
      if (at(own[1], mid) < f.hw - 0.04) bite(at(own[1], s0), at(own[1], s1), wide);
    }
  }
  return out;
}

const SHORT = 0.12; // metres; what is left of a strip between two marks is not worth drawing if it is shorter

/** Shape of an irregular patch: { rim: [along, across] from its middle to each corner, wish: metres it reaches back, ahead, right and left }. */
function shapeOf(along, across, seed, corners) {
  const rim = Array.from({ length: corners }, (_, k) => {
    const a = (k / corners) * Math.PI * 2;
    const r = 0.6 + 0.7 * value2(k * 1.7, 0.4, seed);
    return [Math.cos(a) * r * along, Math.sin(a) * r * across];
  });
  return { rim, wish: [0, 1].flatMap((i) => [-Math.min(...rim.map((p) => p[i])), Math.max(...rim.map((p) => p[i]))]) };
}

/** The marks of one street in its own coordinates: list = [{ s, d: its middle, lay(marks, scatter) }], taken = the ground that is not free. */
class Plan {
  constructor(world, streets, f, mat) {
    Object.assign(this, { streets, f, mat, concrete: mat === 'concrete_road', list: [], taken: foreign(world, streets, f) });
    this.ends = [f.clear[0], f.length - f.clear[1]];
    // Beyond this the edge of the slab is worn and bends down to the soil. A narrow street does so from its middle on.
    const even = (side) => (softSide(f, side) ? (f.hw > 1.2 ? f.hw - RIM : 0) : f.hw - 0.01);
    this.even = [-even(-1), even(1)];
  }

  add(s, d, lay) {
    this.list.push({ s, d, lay });
  }

  /** From now on this ground belongs to a mark: a box { s0, s1, d0, d1 }, ring = its outline if it is not the box itself. */
  take(box, ring = cornersOf(box)) {
    this.taken.push({ ...box, ring });
  }

  isFree({ s0, s1, d0, d1 }) {
    return s0 >= this.ends[0] && s1 <= this.ends[1] && !this.taken.some((q) => s0 < q.s1 + APART && s1 > q.s0 - APART && d0 < q.d1 + APART && d1 > q.d0 - APART);
  }

  /**
   * A patch of this shape round (s, d), drawn in where the ground is taken: { s, d, spokes: [s, d] from its middle to each corner of its rim }.
   * Null if on some side less than `least` of what it wants would be left of it.
   */
  patch(s, d, { rim, wish }, least) {
    const room = [s - this.ends[0], this.ends[1] - s, d - this.even[0], this.even[1] - d].map((v, i) => Math.min(v, wish[i]));
    if (room.some((v, i) => v < least * wish[i])) return null;
    for (const q of this.taken) {
      if (s - room[0] >= q.s1 || s + room[1] <= q.s0 || d - room[2] >= q.d1 || d + room[3] <= q.d0) continue;
      const left = [s - q.s1, q.s0 - s, d - q.d1, q.d0 - d].map((v) => v - APART);
      const side = left.reduce((best, v, i) => (v / wish[i] > left[best] / wish[best] ? i : best), 0); // where drawing back costs least
      if (left[side] < Math.max(0.05, least * wish[side])) return null;
      room[side] = Math.min(room[side], left[side]);
    }
    const spokes = rim.map(([x, y]) => {
      const fit = Math.min(1, room[x > 0 ? 1 : 0] / Math.abs(x), room[y > 0 ? 3 : 2] / Math.abs(y));
      return [x * fit, y * fit];
    });
    this.take({ s0: s - room[0], s1: s + room[1], d0: d - room[2], d1: d + room[3] }, spokes.map(([x, y]) => [s + x, d + y]));
    return { s, d, spokes };
  }

  /** Strip along or across the street wherever nothing lies yet. */
  strip(box, mat, tone) {
    const i = box.s1 - box.s0 > box.d1 - box.d0 ? 0 : 1; // the coordinate that runs along it
    const [[from, to], [lo, hi]] = i ? [[box.d0, box.d1], [box.s0, box.s1]] : [[box.s0, box.s1], [box.d0, box.d1]];
    let parts = [[from, to]];
    for (const q of this.taken) {
      if (box.s0 >= q.s1 + APART || box.s1 <= q.s0 - APART || box.d0 >= q.d1 + APART || box.d1 <= q.d0 - APART) continue;
      const hit = reachIn(q.ring, i, lo - APART, hi + APART);
      if (!hit) continue;
      const [a, b] = [hit[0] - APART, hit[1] + APART];
      parts = parts.flatMap(([p, r]) => (b <= p || a >= r ? [[p, r]] : [[p, a], [b, r]])).filter(([p, r]) => r - p > SHORT);
    }
    return parts.map(([p, r]) => {
      const part = i ? { ...box, d0: p, d1: r } : { ...box, s0: p, s1: r };
      this.add((part.s0 + part.s1) / 2, (part.d0 + part.d1) / 2, (m) => m.strip(part, mat, tone));
      return part;
    });
  }
}

/** Things at random places along a street, about one per `every` metres: call(s, rng, again), again() = another place for the same thing. */
function sprinkle(f, every, what, call) {
  for (let k = 0; k * every < f.length; k++) {
    const r = new Rng(hash32(f.style.seed, f.edge.id, k, what));
    const place = () => (k + r.range(0.1, 0.9)) * every;
    const s = place();
    if (s > f.clear[0] + 0.5 && s < f.length - f.clear[1] - 0.5) call(s, r, place);
  }
}
const TRIES = 4; // places that a mark looks at before it is left out

// ---------------------------------------------------------------------------------------------------------------
// Concrete and asphalt

/** Joints of cast concrete; returns what can be seen of them as boxes. Along a worn edge dust has filled them. */
function joints(plan) {
  const { f } = plan;
  const every = panelOf(f, true);
  const reach = (side) => f.hw - (softSide(f, side) ? RIM : 0.01);
  // Fine dust fills a joint sooner or later; only here and there it is still a dark line.
  const groove = (c, x, z) => {
    const k = 0.97 - 0.3 * smooth(0.35, 0.8, value2(x * 0.45, z * 0.45, 92));
    c[0] *= k;
    c[1] *= k;
    c[2] *= k * 0.98;
  };
  const seen = [];
  const line = (s0, s1, d0, d1) => {
    if (s1 > s0 && d1 > d0) seen.push(...plan.strip({ s0, s1, d0, d1 }, 'concrete_road', groove));
  };
  for (let k = 1; k * every < f.length - 0.5; k++) {
    line(k * every - JOINT, k * every + JOINT, -reach(-1), 0);
    line(k * every - JOINT, k * every + JOINT, 0, reach(1));
  }
  if (f.style.halves) for (let k = 0; k * every < f.length - 0.1; k++) line(k * every + JOINT, Math.min(f.length, (k + 1) * every) - JOINT, -JOINT, JOINT);
  return seen;
}

/** Dug up for a pipe or a cable and filled again. */
function trenches(plan) {
  const { f, concrete } = plan;
  const h = f.hw;
  const [right, left] = [Math.max(plan.even[0], 0.5 - h), Math.min(plan.even[1], h - 0.5)];
  if (h < 1.3 || left - right < 1) return;
  sprinkle(f, 38, 'trench', (s, r, again) => {
    if (!r.chance(0.2 + 0.4 * f.style.age)) return;
    const w = r.range(0.4, 0.75);
    const seed = r.int(1, 1e6);
    // New concrete is a shade greyer than the old; bitumen is dark until the dust has settled on it.
    const [mat, tone] = concrete ? ['concrete_road', times(r.pick([0.84, 0.88, 0.92]), r.pick([0.86, 0.9]))] : r.chance(0.65) ? ['asphalt', blend([236, 232, 226], 0.6)] : ['concrete_road', times(r.range(0.7, 0.82))];
    const across = r.chance(0.6);
    const d0 = !across ? r.range(right, left - w) : r.chance(0.6) ? right : r.range(-0.4, 0.4);
    const d1 = across ? left : d0 + w;
    const long = across ? w : r.range(2, 8);
    for (let n = 0; n < TRIES; n++, s = again()) {
      const s0 = across ? s - w / 2 : s;
      const box = { s0, s1: across ? s0 + w : Math.min(plan.ends[1], s0 + long), d0, d1 };
      if (box.s1 - box.s0 < Math.min(1, w) || !plan.isFree(box)) continue;
      plan.take(box);
      plan.add((box.s0 + box.s1) / 2, (d0 + d1) / 2, (m) => m.ragged(box, mat, tone, seed));
      return;
    }
  });
}

/** Holes in asphalt: dust fills them, and round them the edge has crumbled. */
function holes(plan) {
  const { f, mat } = plan;
  const { age, major } = f.style;
  const free = f.hw - 0.65;
  const [first, last] = betweenCrossings(plan);
  sprinkle(f, major ? 60 : 24, 'hole', (s, r, again) => {
    if (!r.chance(0.2 + 0.6 * age)) return;
    const size = r.range(0.2, 0.55);
    let d = r.range(-free, free);
    const shape = shapeOf(1.5 * size * r.range(1, 1.7), 1.5 * size, r.int(1, 1e6), 13);
    for (let n = 0; n < TRIES; n++, s = again(), d = r.range(-free, free)) {
      const p = s > first + 1 && s < last - 1 && plan.patch(s, d, shape, 0.6);
      if (!p) continue;
      plan.add(s, d, (m) => {
        m.blob(p, 'dust_verge', [[0.4, flat([168, 164, 160])], [0.63, flat([132, 130, 128])]]);
        m.blob(p, mat, [[0.63, times(0.68, 0.66)], [1, null]], true);
      });
      return;
    }
  });
}

/** Oil under parked motorbikes, dishwater, betel, tea: dark places that fade out into the paving. */
function stains(plan) {
  const { f, mat } = plan;
  const free = f.hw - 0.65;
  sprinkle(f, 9, 'stain', (s, r, again) => {
    if (!r.chance(0.3 + 0.5 * f.style.grime)) return;
    const size = r.range(0.25, 0.95);
    let d = r.range(-free, free);
    const shape = shapeOf(1.25 * size * r.range(1, 2.2), 1.25 * size, r.int(1, 1e6), 8);
    const tone = times(r.range(0.74, 0.9));
    for (let n = 0; n < TRIES; n++, s = again(), d = r.range(-free, free)) {
      const p = plan.patch(s, d, shape, 0.35);
      if (!p) continue;
      plan.add(s, d, (m) => m.blob(p, mat, [[0.2, tone], [1, null]]));
      return;
    }
  });
}

const LID = MANHOLE + 0.03; // half the room that its frame needs, however it is turned

function manholes(plan) {
  const { f } = plan;
  const h = f.hw;
  const way = f.edge.way || f.edge.id;
  if (h < 1.5 || hash32(way, 'sewer') % 100 > 58) return;
  const d = Math.max(plan.even[0] + LID, Math.min(plan.even[1] - LID, ((hash32(way, 'line') % 3) - 1) * h * 0.4));
  sprinkle(f, 31, 'manhole', (s, r, again) => {
    const [tone, turn] = [r.range(200, 250), r.range(-0.04, 0.04)];
    for (let n = 0; n < TRIES; n++, s = again()) {
      const q = segAt(f, s);
      const along = LID + MANHOLE * Math.abs(q.shear0 + ((q.shear1 - q.shear0) * (s - q.s0)) / q.len); // the lines across a street lean where it bends
      const box = { s0: s - along, s1: s + along, d0: d - LID, d1: d + LID };
      if (!plan.isFree(box)) continue;
      plan.take(box);
      plan.add(s, d, (m, scatter) => {
        m.rest(scatter, 'ground_manhole', s, d, MANHOLE, turn, [tone, tone, tone * 0.98]);
      });
      return;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Low spots

/** Hollows of a street where rain stands. */
function hollowsOf(f) {
  const out = [];
  sprinkle(f, 15, 'hollow', (s, r) => {
    if (!r.chance(0.3 + 0.4 * f.style.age)) return;
    const across = r.range(0.3, 0.75);
    const d = (r.chance(0.5) ? 1 : -1) * Math.max(0.2, f.hw - 0.4 - across * r.range(1, 1.5));
    out.push({ s, d, across, along: across * r.range(1.6, 3.4), depth: r.range(0.012, 0.035), seed: r.int(1, 1e6) });
  });
  return out;
}

/**
 * Low spots of the paving in a chunk that rain can fill: [{ x, z, y, depth, ring }]. ring = outline of the full puddle, y = height of its
 * surface, depth = metres of water in the middle. Dry, a silt stain marks the place.
 */
export function puddlesOf(ctx) {
  const out = [];
  for (const stretch of stretchesOf(ctx)) {
    const { g, f } = stretch;
    for (const { s, d, along, across, depth, seed } of hollowsOf(f)) {
      if (!isMine(ctx, stretch, s)) continue;
      const q = segAt(f, s);
      const [x, z] = inSegment(q, s, d);
      const ring = Array.from({ length: 12 }, (_, k) => {
        const a = (k / 12) * Math.PI * 2;
        const r = 0.65 + 0.4 * value2(k * 1.3, 0.4, seed);
        return inSegment(q, s + Math.cos(a) * r * along, d + Math.sin(a) * r * across);
      });
      out.push({ x, z, y: ctx.world.terrainAt(x, z) + levelOf(g) + PUDDLE, depth, ring });
    }
  }
  return out;
}

/** The silt that stays in them. */
function silt(plan) {
  for (const { s, d, along, across, seed } of hollowsOf(plan.f)) {
    const p = plan.patch(s, d, shapeOf(1.15 * along, 1.15 * across, seed, 9), 0);
    if (p) plan.add(s, d, (m) => m.blob(p, plan.mat, [[0.52, blend([250, 230, 200], 0.4)], [1, null]]));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Paint. Sizes after IRC 35 as quoted in docs/references/ground.md; hardly anything is as white as on the first day.

const WHITE = [232, 230, 222];
const WORN = [128, 122, 114];
const faded = (t) => WHITE.map((v, i) => v + (WORN[i] - v) * t);

/** Lines of the main streets; returns what can be seen of them as boxes. */
function paint(plan) {
  const { f, streets, even: [right, left] } = plan;
  const e = f.edge;
  const h = f.hw;
  const { seed, major } = f.style;
  const [first, last] = betweenCrossings(plan);
  const seen = [];
  // Not on the worn edge, where dust lies.
  const strip = (s0, s1, d0, d1, fade) => {
    const box = { s0, s1, d0: Math.max(right, d0), d1: Math.min(left, d1) };
    if (box.d1 - box.d0 > 0.05) seen.push(...plan.strip(box, 'road_paint', flat(faded(fade))));
  };
  const line = (s0, s1, d, half, lost) => {
    const [a, b] = [Math.max(s0, first), Math.min(s1, last)];
    if (b - a < 0.15) return;
    const worn = value2(s0 * 0.11, d * 3.1, seed + 9) * 0.75 + value2(s0 * 1.7, d, seed + 10) * 0.25;
    if (worn < lost) strip(a, b, d - half, d + half, 0.15 + 0.75 * worn);
  };
  const lines = (mark, period, d, half, lost) => {
    for (let k = 0; k * period < f.length; k++) line(k * period, k * period + mark, d, half, lost);
  };
  if (!e.oneway) lines(3, 7.5, 0, 0.075, 0.74);
  else if (e.width > 6.5) lines(1.5, 4.5, 0, 0.05, 0.7);
  if (major) for (const side of [1, -1]) lines(4, 4, side * Math.min(h - 0.32, (side > 0 ? left : -right) - 0.08), 0.075, 0.6);
  for (const end of [0, 1]) {
    if (!hasCrossing(streets, f, end)) continue;
    const at = (v) => (end ? f.length - f.clear[1] - v : f.clear[0] + v);
    const [z0, z1] = [at(0.7), at(3.2)].sort((a, b) => a - b);
    const n = Math.floor(2 * h - 0.5);
    for (let k = 0; k < n; k++) {
      const d = k - (n - 1) / 2;
      strip(z0, z1, d - 0.25, d + 0.25, 0.25 + 0.6 * value2(k * 0.9, end, seed + 11));
    }
    // Traffic keeps left: whoever drives towards the junction has the stop line on his half.
    if (e.oneway === (end ? -1 : 1)) continue;
    const s = at(5.3);
    const [d0, d1] = e.oneway ? [-h + 0.3, h - 0.3] : end ? [0.1, h - 0.3] : [-h + 0.3, -0.1];
    strip(s - 0.1, s + 0.1, d0, d1, 0.4);
  }
  return seen;
}

/** Stretch of a street that zebras and stop lines leave free: [from, to]. */
function betweenCrossings({ streets, f }) {
  const free = (end) => f.clear[end] + (hasCrossing(streets, f, end) ? 5.5 : 0.5);
  return [free(0), f.length - free(1)];
}

/** Zebra and stop line only where main streets meet, and only on an arm long enough for them. */
function hasCrossing(streets, f, end) {
  if (!isPainted(f.edge)) return false;
  const arms = streets.arms(end ? f.edge.b : f.edge.a);
  return f.clear[end] > 0 && f.length > f.clear[0] + f.clear[1] + 14 && arms.length >= 3 && arms.filter(isMain).length >= 2;
}

// ---------------------------------------------------------------------------------------------------------------
// Speed breakers

const PROFILE = [[-1, 0], [-0.5, 0.68], [0, 1], [0.5, 0.68], [1, 0]]; // share of half the length, share of the height

/** Speed breaker of a street or null: { s, half, height, painted }. Small ones are built by the neighbours themselves. */
export function humpOf(f) {
  if (f.hump === undefined) {
    const e = f.edge;
    const r = new Rng(hash32(e.way || e.id, e.id, 'hump'));
    const free = f.length - f.clear[0] - f.clear[1];
    const wide = e.width > 5;
    const fits = !f.foot && !f.style.major && !e.bridge && free > 40 && e.width > 2.6 && e.modes.motorbike;
    f.hump = fits && r.chance(wide ? 0.3 : 0.2) ? { s: f.clear[0] + free * r.range(0.25, 0.75), half: wide ? 0.75 : 0.35, height: wide ? 0.08 : 0.06, painted: wide && r.chance(0.7) } : null;
  }
  return f.hump;
}

/** Across a speed breaker: where its painted stripes end, or where the terrain below it bends. Eye and foot get the same surface. */
function acrossHump(land, f, hump) {
  const h = f.hw - 0.12;
  if (hump.painted) {
    const n = Math.max(4, Math.round((2 * h) / 0.6));
    return Array.from({ length: n + 1 }, (_, i) => -h + (2 * h * i) / n);
  }
  const q = segAt(f, hump.s);
  return [0, ...land.bends(inSegment(q, hump.s, -h), inSegment(q, hump.s, h), 0.004), 1].map((t) => -h + 2 * h * t);
}

function layHump(m, hump) {
  const { f, sheet } = m;
  const q = segAt(f, hump.s);
  const across = acrossHump(sheet.land, f, hump);
  const ao = m.ctx.open(...inSegment(q, hump.s, 0));
  for (let i = 0; i + 1 < across.length; i++) {
    const [d0, d1] = [across[i], across[i + 1]];
    const [mat, rgb] = hump.painted ? ['road_paint', i & 1 ? [206, 168, 74] : [92, 88, 84]] : ['concrete_road', f.style.tint.map((v) => v * 0.93)];
    for (let k = 0; k + 1 < PROFILE.length; k++) {
      const [[a, ya], [b, yb]] = [PROFILE[k], PROFILE[k + 1]];
      const row = (t, y, d) => {
        const [x, z] = inSegment(q, hump.s + t * hump.half, d);
        return [x, sheet.land.terrainAt(x, z) + m.level + y * hump.height + 0.002, z];
      };
      sheet.quad(row(a, ya, d0), row(b, yb, d0), row(b, yb, d1), row(a, ya, d1), mat, rgb, { ao: [ao, ao, ao, ao] });
    }
  }
}

/** The slopes of every speed breaker whose middle lies in the chunk, as surfaces to walk and ride on. */
export function humpColliders(world, streets, cx, cz) {
  const out = [];
  for (const f of streets.near(cx, cz)) {
    const hump = humpOf(f);
    if (!hump) continue;
    const { x, z } = f.at(hump.s);
    if (Math.floor(x / CHUNK) !== cx || Math.floor(z / CHUNK) !== cz) continue;
    const { item } = world.groundAt(x, z);
    if (item?.edge !== f.edge.id || !STREET.has(item.kind)) continue;
    const q = segAt(f, hump.s);
    const across = acrossHump(landOf(world), f, hump);
    const at = ([t, y], d) => {
      const [px, pz] = inSegment(q, hump.s + t * hump.half, d);
      return [px, world.terrainAt(px, pz) + levelOf(item) + y * hump.height, pz];
    };
    for (let k = 0; k + 1 < PROFILE.length; k++) {
      for (let i = 0; i + 1 < across.length; i++) {
        const [p0, p1, p2, p3] = [at(PROFILE[k], across[i]), at(PROFILE[k + 1], across[i]), at(PROFILE[k + 1], across[i + 1]), at(PROFILE[k], across[i + 1])];
        out.push(floor([p0, p1, p2], 'ground:speed_breaker'), floor([p0, p2, p3], 'ground:speed_breaker'));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------

/** Everything on a street from end to end. What cannot move comes first; dirt settles where room is left. */
function marksOf(world, streets, f, mat) {
  if (f.marks) return f.marks;
  const plan = new Plan(world, streets, f, mat);
  const hump = humpOf(f);
  if (hump) {
    plan.add(hump.s, 0, (m) => layHump(m, hump));
    plan.take({ s0: hump.s - hump.half, s1: hump.s + hump.half, d0: -f.hw, d1: f.hw });
  }
  silt(plan);
  trenches(plan);
  if (!plan.concrete) holes(plan);
  manholes(plan);
  const lines = [...(plan.concrete ? joints(plan) : []), ...(isPainted(f.edge) ? paint(plan) : [])];
  for (const box of lines) plan.take(box);
  stains(plan);
  plan.taken = null; // the marks refer to the plan and would keep it in memory
  f.marks = plan.list;
  return f.marks;
}

export function layMarks(ctx, sheet, scatter) {
  const streets = new Map();
  for (const stretch of stretchesOf(ctx)) {
    if (!streets.has(stretch.f)) streets.set(stretch.f, []);
    streets.get(stretch.f).push(new Marks(ctx, sheet, stretch));
  }
  for (const [f, stretches] of streets) {
    for (const { s, d, lay } of marksOf(ctx.world, ctx.streets, f, stretches[0].g.mat)) {
      const m = stretches.find((q) => q.mine(s, d));
      if (m) lay(m, scatter);
    }
  }
}
