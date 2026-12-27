// Where paving meets soil. Either dust has crept over a worn edge, or an open drain runs along it, with cement lips and cover slabs.
// Both follow the outline of the paved polygon and use noise of the place, so they go on across a chunk border.
import { value2 } from '../shared/noise.js';
import { hash32 } from '../shared/rng.js';
import { onBorder, ringsOf } from './land.js';
import { isSoil, levelOf, RIM, rimOf, softSide } from './paving.js';
import { boundsOf, thin } from './region.js';
import { FILM, landOf } from './sheet.js';
import { dustTint } from './soil.js';

const PILE = 0.018; // height of the dust against a slab; mesh and world.groundAt may differ by 2 cm at most, rounding included
const NEAR = 0.1; // metres beside a high slab within which the dust has to come down to that
const OVER = 0.0044; // and what it needs at least to lie clear of the worn edge
const STEP = 1.1; // metres between the corners of a dust edge

// Section of a drain, metres outwards from the paved edge and above the soil.
const LIP = [0, 0.07];
const OUTER = [0.33, 0.42];
const LIP_TOP = 0.008;
const SLAB_TOP = 0.02;
export const DRAIN_WIDTH = OUTER[1];

const unit = (a, b) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l];
};

/**
 * Open edges of a paved polygon as lines with the soil on their right: [{ pts, cut: [start, end], ring, first }]; cut = the line goes on in
 * the next chunk; ring, first = number of the ring and of the edge that it starts with. fits(a, b) selects edges; tol = metres by which
 * corners may be left out.
 */
function openLines(ctx, g, fits, tol = 0.03) {
  const lines = [];
  ringsOf(g).forEach((ring, r) => {
    const n = ring.length;
    const open = ring.map((a, i) => {
      const b = ring[(i + 1) % n];
      const next = ctx.outlines.beyond(a, b);
      return isSoil(next) && !ctx.joins.fills.has(next) && !onBorder(a, b) && fits(a, b);
    });
    const first = open.indexOf(false);
    let line = null;
    for (let k = 0; k < n; k++) {
      const i = (first + 1 + k) % n;
      if (!open[i]) line = null;
      else {
        if (!line) {
          line = [ring[i]];
          lines.push({ pts: line, ring: r, first: i });
        }
        line.push(ring[(i + 1) % n]);
      }
    }
  });
  const atBorder = (p) => onBorder(p, p);
  return lines.map(({ pts, ...of }) => ({ pts: tol && pts.length > 3 ? thinLine(pts, tol) : pts, cut: [atBorder(pts[0]), atBorder(pts.at(-1))], ...of }));
}

const thinLine = (pts, tol) => {
  const ends = new Set([pts[0], pts.at(-1)]);
  return thin(pts, tol, (p) => ends.has(p));
};

/** Outward direction where a line turns from direction s to t, longer in a sharp bend so that a parallel line keeps its distance. */
function mitre(s, t) {
  const k = Math.max(0.5, 1 + s[0] * t[0] + s[1] * t[1]);
  return [-(s[1] + t[1]) / k, (s[0] + t[0]) / k];
}

/** The same at every corner of a line. */
function mitres(pts) {
  const ways = pts.slice(1).map((b, i) => unit(pts[i], b));
  return pts.map((_, i) => mitre(ways[Math.max(0, i - 1)], ways[Math.min(ways.length - 1, i)]));
}

// ---------------------------------------------------------------------------------------------------------------
// Dust

/**
 * Corners of the dust along an open line: [{ x, z, mx, mz, w, o, k }], a corner on the outline, the direction outwards, the metres that the
 * dust reaches onto the slab and over the soil, and the edge of the line.
 */
function stationsOf({ land, world }, { pts, cut }, step, { age, dust }, concrete) {
  const m = mitres(pts);
  const list = [];
  const station = (x, z, mx, mz, k) => {
    const broad = value2(x * 0.21, z * 0.21, 81);
    const rough = value2(x * 0.9, z * 0.9, 82) - 0.5;
    const w = Math.min(0.55, Math.max(0, concrete ? (broad - 0.5) * 0.8 * dust + rough * 0.3 : (broad - 0.18) * 0.6 * (0.35 + 0.65 * age) + rough * 0.3));
    let o = Math.max(1.1 * w, 0.2 + 0.75 * value2(x * 0.33 + 9, z * 0.33, 83) + 0.35 * (value2(x * 1.3, z * 1.3, 84) - 0.5));
    if (land.regs && world.waterAt(x + mx * o, z + mz * o)) o = 0.12;
    list.push({ x, z, mx, mz, w, o, k });
  };
  pts.forEach((p, i) => {
    station(p[0], p[1], m[i][0], m[i][1], i);
    const q = pts[i + 1];
    if (!q) return;
    const [tx, tz, l] = unit(p, q);
    const n = Math.max(1, Math.round(l / step));
    for (let k = 1; k < n; k++) {
      const s = ((k + 0.55 * (value2(p[0] + k * 7.3, p[1], 85) - 0.5)) * l) / n;
      station(p[0] + tx * s, p[1] + tz * s, -tz, tx, i);
    }
  });
  // At a mouth or a corner the dust begins with nothing; in the next chunk it goes on as wide as it is here.
  if (!cut[0]) list[0].w = 0;
  if (!cut[1]) list.at(-1).w = 0;
  return list;
}

const PLAIN = { age: 0.6, dust: 0.6 }; // of paving that belongs to no street
const inside = ({ x, z, mx, mz, w }) => [x - mx * w, z - mz * w];

/** Does a ring keep clear of itself? */
function isSimple(ring) {
  const n = ring.length;
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    for (let k = i + 2; k < n; k++) {
      if ((k + 1) % n === i) continue;
      const [c, d] = [ring[k], ring[(k + 1) % n]];
      if (side(a, b, c) > 0 !== side(a, b, d) > 0 && side(c, d, a) > 0 !== side(c, d, b) > 0) return false;
    }
  }
  return true;
}

/**
 * Where a junction ends at the soil its asphalt has broken away in places. Tells ctx.joins how the slab ends there and keeps the corners
 * of the dust that lies in front of it in ctx.frays: polygon -> [stations of a line].
 */
export function planFrays(ctx) {
  ctx.frays = new Map();
  for (const g of ctx.polygons) {
    if (g.kind !== 'junction') continue;
    const lines = openLines(ctx, g, () => true, 0).map((line) => {
      const stations = stationsOf(ctx, line, 0.8, PLAIN, g.mat === 'concrete_road');
      // The ends meet other paving or the next chunk; a break of less than that is not worth its triangles.
      stations.forEach((s, i) => {
        if (i === 0 || i === stations.length - 1 || s.w < 0.05) s.w = 0;
      });
      return { ...line, stations };
    });
    if (!lines.length) continue;
    ctx.frays.set(g, lines.map((line) => line.stations));
    const edges = ringsOf(g).map((ring) => new Array(ring.length).fill(null));
    for (const { stations, pts, ring, first } of lines) {
      const corner = (s, i) => (s.w ? inside(s) : s.x === pts[i][0] && s.z === pts[i][1] ? pts[i] : [s.x, s.z]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const of = stations.filter((s) => s.k === k);
        edges[ring][(first + k) % edges[ring].length] = [...of.map((s) => corner(s, k)), corner(stations.find((s) => s.k === k + 1), k + 1)];
      }
    }
    const rings = ringsOf(g).map((ring, r) => ring.flatMap((a, i) => edges[r][i]?.slice(0, -1) ?? [a]));
    if (rings.every(isSimple)) ctx.joins.breaks(g, edges);
    else for (const s of ctx.frays.get(g).flat()) s.w = 0;
  }
}

/** Dust over the open edges of a paved polygon. f = its street, whose outer strip slopes down to rimOf(level); without one its edge is broken. */
function layDust(ctx, sheet, scatter, g, f) {
  const { open } = ctx;
  const level = levelOf(g);
  const rim = rimOf(level);
  const least = rim + OVER; // height of the dust right on the outline, where the soil begins
  const cap = Math.max(PILE, least);
  const concrete = g.mat === 'concrete_road';
  const { terrainAt } = sheet.land;
  const c = [0, 0, 0];
  const at = ({ x, z, mx, mz }, d, y) => {
    const [px, pz] = [x + mx * d, z + mz * d];
    dustTint(c, px, pz, Math.max(0, d));
    return [px, pz, y, c[0], c[1], c[2], 255 * open(px, pz)];
  };
  const soft = f && ((a, b) => softSide(f, f.locate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2).d > 0 ? 1 : -1));
  const lines = f ? openLines(ctx, g, soft).map((line) => stationsOf(ctx, line, STEP, f.style, concrete)) : (ctx.frays.get(g) ?? []);
  const slab = (w) => level - (level - rim) * (1 - w / RIM); // height of a worn edge w metres from the outline
  /** Is the slab higher there than an edge that is worn down? It may be narrower than its street, or rise to meet other paving. */
  const isHigh = (s, w) => {
    const [x, z] = inside({ ...s, w });
    return sheet.colorAt(...ctx.tops.get(g), x, z, [0, 0, 0, 0]) && sheet.hitY - terrainAt(x, z) > slab(w) + 0.001;
  };
  for (const stations of lines) {
    // There the dust ends in front of it.
    const high = stations.map((s) => Boolean(f) && (isHigh(s, 0.04) || (s.w > 0.04 && isHigh(s, s.w))));
    stations.forEach((s, i) => {
      if (high[i] || high[i - 1] || high[i + 1]) s.w = 0;
    });
    const [inner, edge, outer] = [[], [], []];
    for (const s of stations) {
      const { w } = s;
      let { o } = s;
      if (f) {
        const top = slab(w) + OVER; // of the dust at its inner end
        if (w > 0) {
          // One ramp from there to the soil: it has to clear the worn edge of the slab, and not by more than it must.
          if (top > cap) o = Math.min(o, (w * (cap - FILM)) / (top - cap));
          o = Math.max(o, (w * (least - FILM)) / (top - least));
        } else if (least > PILE) o = Math.min(o, (NEAR * (least - FILM)) / (least - PILE));
        inner.push(at(s, -w, top));
      } else {
        // Half way between the paving and the soil on the outline, and a little below the broken edge.
        inner.push(at(s, -w, w ? 0.7 * level : level / 2));
        edge.push(at(s, 0, level / 2));
      }
      outer.push(at(s, o, FILM));
      // Wheels break crumbs off the edge of asphalt.
      if (!concrete && value2(s.x * 5.3, s.z * 5.3, 86) > 0.68) {
        const [px, pz] = [s.x + s.mx * (0.15 - w), s.z + s.mz * (0.15 - w)];
        const r = value2(s.x * 3.1, s.z * 3.1, 87);
        scatter.put('ground_crumbs', px, terrainAt(px, pz) + (w > 0.15 ? 0.6 * level : 0.6 * PILE), pz, 6.28 * r, [1, 1, 1], [170 + 70 * r, 170 + 70 * r, 170 + 70 * r]);
      }
    }
    if (f) sheet.band(inner, outer, 'dust_verge');
    else {
      sheet.band(inner, edge, 'dust_verge');
      sheet.band(edge, outer, 'dust_verge');
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Drains

const seedOf = (f, side) => hash32(f.edge.way || f.edge.id, side, 'drain');

const SHORTEST = 3; // metres; less than that between two ends is not worth a drain
const SHORT_OF = 0.4; // metres that a drain stops short of a junction; the mouth of the street bridges the rest
const STUB = 0.15; // metres that are left at least of a drain that comes from the next chunk

/** The part of a line between two distances from its start. */
function stretch(pts, from, to) {
  const out = [];
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [tx, tz, l] = unit(pts[i], pts[i + 1]);
    const at = (d) => (d <= 0 ? pts[i] : d >= l ? pts[i + 1] : [pts[i][0] + tx * d, pts[i][1] + tz * d]);
    if (s + l > from + 1e-3 && s < to - 1e-3) {
      if (!out.length) out.push(at(from - s));
      out.push(at(to - s));
    }
    s += l;
  }
  return out;
}

/**
 * Corners of a drain and the outward directions there: { pts, m }. ends = [first, last] of these directions where it goes on in the next chunk.
 * Corners that lie so close together that the outer side would run backwards between them are left out.
 */
function sectionsOf(pts, ends) {
  for (;;) {
    const m = mitres(pts);
    if (ends[0]) m[0] = ends[0];
    if (ends[1]) m[m.length - 1] = ends[1];
    const fold = pts.findIndex((p, i) => {
      if (i + 1 === pts.length) return false;
      const [tx, tz, l] = unit(p, pts[i + 1]);
      return l + DRAIN_WIDTH * ((m[i + 1][0] - m[i][0]) * tx + (m[i + 1][1] - m[i][1]) * tz) < 0.05;
    });
    if (fold < 0) return { pts, m };
    if (pts.length === 2) {
      const only = ends[0] ? !ends[1] && ends[0] : ends[1]; // a stub: the wall at its end stands parallel to where it comes from
      return { pts, m: only ? [only, only] : m };
    }
    pts.splice(fold || 1, 1);
  }
}

const isAt = (p, q) => Math.abs(p[0] - q[0]) < 1e-3 && Math.abs(p[1] - q[1]) < 1e-3;

/**
 * Direction in which the outline of a polygon leaves p on the border of its chunk, or arrives there, by an edge that passes the test; null if
 * there is none. It is taken over 0.3 m, because the data have edges of a centimetre or two.
 */
function wayAt(g, p, leaves, test) {
  for (const ring of ringsOf(g)) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % n]];
      if (!isAt(leaves ? a : b, p) || onBorder(a, b) || !test(a, b)) continue;
      let k = leaves ? (i + 1) % n : i;
      for (let c = 0; c < n && Math.hypot(ring[k][0] - p[0], ring[k][1] - p[1]) < 0.3 && !onBorder(ring[k], ring[k]); c++) k = (k + (leaves ? 1 : n - 1)) % n;
      return leaves ? unit(p, ring[k]) : unit(ring[k], p);
    }
  }
  return null;
}

/**
 * An open edge of a street ends at p on the border of the chunk, or begins there. If the next chunk goes on with one: the section in which the
 * two drains meet, else null. The next chunk asks the same about its own edge and comes to the same answer, so that a drain never ends in
 * nothing on either side.
 */
function sectionAt({ world, joins, cx, cz }, g, fits, p, begins) {
  const near = world.query('ground', p[0] - 1e-3, p[1] - 1e-3, p[0] + 1e-3, p[1] + 1e-3).filter((q) => q.c[0] !== cx || q.c[1] !== cz);
  for (const q of near) {
    if (q.edge !== g.edge || q.kind !== g.kind) continue;
    const soil = near.filter((o) => isSoil(o) && !joins.fills.has(o) && o.c[0] === q.c[0] && o.c[1] === q.c[1]).flatMap(ringsOf);
    const open = (a, b) => fits(a, b) && soil.some((ring) => ring.some((c, i) => isAt(c, b) && isAt(ring[(i + 1) % ring.length], a)));
    const theirs = wayAt(q, p, !begins, open);
    const ours = theirs && wayAt(g, p, begins, fits);
    if (ours) return begins ? mitre(theirs, ours) : mitre(ours, theirs);
  }
  return null;
}

/**
 * Straight pieces of the drains beside a street: [{ a, b, na, nb, ends, on }], a-b on the paved edge, soil on the right.
 * ends: is it closed there? on: does it go on there in the next chunk?
 */
function drainPieces(ctx, g, f) {
  const { folds } = landOf(ctx.world);
  const at = (p) => f.locate(p[0], p[1]).d;
  const beside = (a, b) => {
    const d = at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    return Math.abs(d) > f.hw - 0.12 && f.drains[d > 0 ? 1 : -1];
  };
  const pieces = [];
  for (const { pts: line, cut } of openLines(ctx, g, beside)) {
    const goes = [cut[0] ? sectionAt(ctx, g, beside, line[0], true) : null, cut[1] ? sectionAt(ctx, g, beside, line.at(-1), false) : null];
    let length = 0;
    for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (length < SHORTEST && !goes[0] && !goes[1]) continue;
    const least = Math.min(length, STUB);
    const part = stretch(line, cut[0] ? 0 : Math.min(SHORT_OF, length - least), cut[1] ? length : Math.max(length - SHORT_OF, least));
    if (part.length < 2) continue;
    const { pts, m } = sectionsOf(part, goes);
    const side = at(line[0]) > 0 ? 1 : -1;
    const last = pts.length - 2;
    for (let i = 0; i <= last; i++) {
      const [tx, tz, l] = unit(pts[i], pts[i + 1]);
      const n = [-tz, tx];
      const on = (s) => [pts[i][0] + tx * s, pts[i][1] + tz * s];
      // It follows the folds of the land, but not where a sharp corner makes the outer side begin later than that, or end sooner.
      const lean = (q) => DRAIN_WIDTH * (q[0] * tx + q[1] * tz);
      const [from, to] = [0.1 + Math.max(0, lean(m[i])), l - 0.1 + Math.min(0, lean(m[i + 1]))];
      const cuts = [0, ...folds(pts[i], pts[i + 1]).map((t) => t * l).filter((s) => s > from && s < to), l];
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [s0, s1] = [cuts[k], cuts[k + 1]];
        const [first, final] = [!i && !k, i === last && k + 2 === cuts.length];
        pieces.push({ f, side, a: on(s0), b: on(s1), na: k ? n : m[i], nb: k + 2 < cuts.length ? n : m[i + 1], ends: [first && !goes[0], final && !goes[1]], on: [first && !!goes[0], final && !!goes[1]], n, l: s1 - s0 });
      }
    }
  }
  return pieces;
}

const off = (p, n, d) => [p[0] + n[0] * d, p[1] + n[1] * d];

/** Do two convex rings lie on each other? */
const overlap = (r, q) => [[r, q], [q, r]].every(([one, other]) => one.every((a, i) => {
  const b = one[(i + 1) % one.length];
  return other.some((p) => (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]) > 1e-6);
}));

/**
 * Where two streets run so close together that both would have their drain in the same strip of soil there is one: that of the street with the
 * smaller number. The other ends before it, but never at the border of the chunk, where the next one counts on it.
 */
function apart(pieces) {
  const plans = pieces.map((p) => {
    const ring = outlineOf(p);
    return { id: p.f.edge.id, ring, box: boundsOf(ring) };
  });
  const meet = (p, q) => p.minX < q.maxX && p.maxX > q.minX && p.minZ < q.maxZ && p.maxZ > q.minZ;
  const gone = plans.map(({ id, ring, box }, i) => !pieces[i].on[0] && !pieces[i].on[1] && plans.some((q) => q.id < id && meet(q.box, box) && overlap(q.ring, ring)));
  pieces.forEach((p, i) => {
    if (!gone[i]) return;
    if (!p.ends[0] && pieces[i - 1]) pieces[i - 1].ends[1] = true;
    if (!p.ends[1] && pieces[i + 1]) pieces[i + 1].ends[0] = true;
  });
  return pieces.filter((_, i) => !gone[i]);
}

/** A point moved d metres along a piece of drain. */
function moved({ a, b }, p, d) {
  const [tx, tz] = unit(a, b);
  return [p[0] + tx * d, p[1] + tz * d];
}

const outlineOf = ({ a, b, na, nb }) => [off(a, na, 0), off(a, na, DRAIN_WIDTH), off(b, nb, DRAIN_WIDTH), off(b, nb, 0)];

/** Plan the drains of a chunk before the soil is laid: fills ctx.drains and ctx.slots, the openings they need. */
export function planDrains(ctx) {
  const all = [];
  for (const g of ctx.polygons) {
    const f = streetOf(ctx, g);
    if (f && (f.drains[1] || f.drains[-1])) all.push(...drainPieces(ctx, g, f));
  }
  ctx.drains = apart(all);
  for (const p of ctx.drains) {
    // The soil reaches a hair over the walls: whatever gets below a lip then still ends up in the drain and not under the town.
    const hem = 0.005;
    const [i, o] = [LIP[1] + hem, OUTER[0] - hem];
    const a = p.ends[0] ? moved(p, p.a, hem) : p.a;
    const b = p.ends[1] ? moved(p, p.b, -hem) : p.b;
    const ring = [off(a, p.na, i), off(a, p.na, o), off(b, p.nb, o), off(b, p.nb, i)];
    ctx.slots.push({ ring, box: boundsOf(ring) });
  }
}

const streetOf = (ctx, g) => ((g.kind === 'lane' || g.kind === 'carriageway' || g.kind === 'service') && g.edge !== undefined && g.edge !== null ? ctx.streets.frames[g.edge] : null);

function layDrain(ctx, sheet, p) {
  const { terrainAt, bends } = sheet.land;
  const r = seedOf(p.f, p.side);
  const deep = -(0.27 + ((r >>> 4) % 100) / 900);
  const old = (r >>> 12) % 3 === 0; // lined with rubble instead of cement
  const ao = ctx.open((p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2);
  const spot = (q, n, d, y) => {
    const [x, z] = off(q, n, d);
    return [x, terrainAt(x, z) + y, z];
  };
  // Seldom does a street cross the border of a chunk at a right angle; there the drain runs on a little below the soil of the next.
  const sections = [[p.on[0] ? moved(p, p.a, -0.02) : p.a, p.na], [p.on[1] ? moved(p, p.b, 0.02) : p.b, p.nb]];
  // The piece follows the land along the paving. Its outer side crosses a fold elsewhere; if that makes 2 mm it is cut there as well.
  const [, u, v] = outlineOf(p);
  const [tx, tz] = unit(p.a, p.b);
  const stray = bends(u, v, 0.002).map((t) => (u[0] + (v[0] - u[0]) * t - p.a[0]) * tx + (u[1] + (v[1] - u[1]) * t - p.a[1]) * tz);
  sections.splice(1, 0, ...stray.filter((s) => s > 0.02 && s < p.l - 0.02).map((s) => [moved(p, p.a, s), p.n]));
  const tone = 178 + ((r >>> 18) % 34);
  const cement = [tone, tone * 0.955, tone * 0.88];
  const dark = [tone * 0.74, tone * 0.73, tone * 0.64];
  const lining = old ? 'rubble' : 'concrete';
  const shade = { ao: [0.3 * ao, 0.3 * ao, 0.75 * ao, 0.75 * ao] };
  for (let k = 0; k + 1 < sections.length; k++) {
    const A = (d, y) => spot(...sections[k], d, y);
    const B = (d, y) => spot(...sections[k + 1], d, y);
    const flat = (d0, d1, y, mat, rgb, light) => sheet.quad(A(d0, y), A(d1, y), B(d1, y), B(d0, y), mat, rgb, { ao: [light, light, light, light] });
    flat(LIP[0] - 0.01, LIP[1], LIP_TOP, 'concrete', cement, ao);
    flat(OUTER[0], OUTER[1], LIP_TOP, 'concrete', cement, ao);
    flat(LIP[1], OUTER[0], deep, 'drain', [255, 255, 255], 0.4 * ao);
    sheet.quad(A(LIP[1], deep), B(LIP[1], deep), B(LIP[1], LIP_TOP), A(LIP[1], LIP_TOP), lining, dark, shade);
    sheet.quad(B(OUTER[0], deep), A(OUTER[0], deep), A(OUTER[0], LIP_TOP), B(OUTER[0], LIP_TOP), lining, dark, shade);
    sheet.quad(A(OUTER[1], -0.02), B(OUTER[1], -0.02), B(OUTER[1], LIP_TOP), A(OUTER[1], LIP_TOP), 'concrete', cement);
    if (!k && p.ends[0]) sheet.quad(A(OUTER[0], deep), A(LIP[1], deep), A(LIP[1], LIP_TOP), A(OUTER[0], LIP_TOP), lining, dark, shade);
    if (k + 2 === sections.length && p.ends[1]) sheet.quad(B(LIP[1], deep), B(OUTER[0], deep), B(OUTER[0], LIP_TOP), B(LIP[1], LIP_TOP), lining, dark, shade);
  }
}

const REACH = { door: 2.2, gate: 3.6, shop: 9 }; // metres from the paved edge within which an opening needs its way over the drain
const SPARE = { door: 0.3, gate: 0.25, shop: 0 }; // metres that the slabs are wider than the opening
const SLAB = 0.58; // metres of drain under one cover slab, as a rule

/** Cover slabs: before doors, gates and shops, along odd stretches and at both ends of a run. */
function layCovers(ctx, sheet, scatter, p) {
  const [tx, tz] = unit(p.a, p.b);
  const along = (q) => (q[0] - p.a[0]) * tx + (q[1] - p.a[1]) * tz;
  const seed = seedOf(p.f, p.side);
  const spans = [];
  for (const { kind, a, b } of ctx.openings) {
    const beside = ((a[0] + b[0]) / 2 - p.a[0]) * p.n[0] + ((a[1] + b[1]) / 2 - p.a[1]) * p.n[1];
    if (beside < 0 || beside > REACH[kind]) continue;
    const [lo, hi] = [along(a), along(b)].sort((u, v) => u - v);
    if (hi > 0 && lo < p.l) spans.push([lo - SPARE[kind], hi + SPARE[kind]]);
  }
  if (p.ends[0]) spans.push([-0.1, 0.55]);
  if (p.ends[1]) spans.push([p.l - 0.55, p.l + 0.1]);
  const { terrainAt } = sheet.land;
  const yaw = Math.atan2(-p.n[1], p.n[0]);
  // As many as fit between the walls at both ends, which lean in a bend; none lies on the first one round the corner.
  const lean = (q) => DRAIN_WIDTH * (q[0] * tx + q[1] * tz);
  const [from, to] = [Math.max(0, lean(p.na)), p.l + Math.min(0, lean(p.nb))];
  const count = Math.round((to - from) / SLAB);
  const pitch = (to - from) / count;
  for (let k = 0; k < count; k++) {
    const s = from + (k + 0.5) * pitch;
    const [x, z] = off([p.a[0] + tx * s, p.a[1] + tz * s], p.n, (LIP[0] + OUTER[1]) / 2);
    const wanted = spans.some(([lo, hi]) => s + pitch / 2 > lo && s - pitch / 2 < hi);
    if (!wanted && value2(x * 0.16, z * 0.16, 91) < 0.66) continue;
    const r = hash32(seed, Math.round(x * 10), Math.round(z * 10));
    if (!wanted && r % 7 === 0) continue; // one has broken and never been replaced
    const jolt = ((r >>> 5) % 100) / 100 - 0.5;
    const tone = (186 + ((r >>> 12) % 52)) * (0.55 + 0.45 * ctx.open(x, z));
    scatter.put('ground_slab', x, terrainAt(x, z) + SLAB_TOP - 0.003 * Math.abs(jolt), z, yaw + 0.05 * jolt, [1 + 0.06 * jolt, 1, pitch - 0.025], [tone, tone * 0.96, tone * 0.9]);
  }
}

export function layEdges(ctx, sheet, scatter) {
  for (const p of ctx.drains) {
    layDrain(ctx, sheet, p);
    layCovers(ctx, sheet, scatter, p);
  }
  for (const g of ctx.polygons) {
    const f = streetOf(ctx, g);
    if (f || g.kind === 'junction') layDust(ctx, sheet, scatter, g, f);
  }
}
