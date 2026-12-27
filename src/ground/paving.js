// Everything paved: slabs that lie on the soil (soil.js), each at the height the contract gives its kind. Streets are cut along and
// across their own direction, so wear, dust and the joints of cast concrete follow every bend; squares and courts on a plain grid.
import { value2 } from '../shared/noise.js';
import { signedArea } from '../shared/poly.js';
import { hash32 } from '../shared/rng.js';
import { GROUND, isPavedYard } from '../world/world.js';
import { onBorder, ringsOf } from './land.js';
import { boundsOf, carve, gridCells, region, splitAll, thin } from './region.js';
import { FILM } from './sheet.js';
import { localOf, smooth, trackAt } from './streets.js';

export const levelOf = (g) => g.level ?? GROUND[g.kind].level;
const STREET = new Set(['carriageway', 'lane', 'service']);
const PAVED = new Set(['carriageway', 'lane', 'service', 'junction', 'path', 'footpath', 'plaza', 'precinct', 'grass', 'garden']);
export const isPaved = (g) => PAVED.has(g.kind);
export { isPavedYard };
export const isSoil = (g) => g?.kind === 'verge' || (g?.kind === 'yard' && !isPavedYard(g));

export const RIM = 0.6; // width of the outer strip of a street, where dust lies and the edge is worn down
const STONE = 0.5; // length of a kerb stone
const KERB = 0.15; // width of a kerb stone
export const SUNK = 0.02; // side faces reach this far below the soil
const SIDE = { concrete: [240, 226, 204], dust_verge: [196, 184, 170], earth: [220, 210, 200] }; // tints of side faces: splashed with earth
const FLOOR = 4 / 512; // metres that a yard floor lies above the soil, too little to need side faces
/** Height of a paved surface above the terrain, away from its edges. */
export const topOf = (g) => (isPavedYard(g) ? FLOOR : levelOf(g));
/** Texture of a surface when it lies flat: `concrete` shows a cast wall, with streaks that the rain has drawn down it. */
export const flat = (mat) => (mat === 'concrete' ? 'concrete_road' : mat);

const bell = (x, w) => Math.exp(-(x * x) / (w * w));
export const mix = (c, r, g, b, t) => {
  c[0] += (r - c[0]) * t;
  c[1] += (g - c[1]) * t;
  c[2] += (b - c[2]) * t;
};

/**
 * Height of the outermost edge of a street without kerb. It is worn half way down to the soil, so that neither side is further from it
 * than it has to be; the dust that lies on it counts half.
 */
export const rimOf = (level) => level / 2 - 1 / 512;

/** Does an unprotected edge run along this side of a street (1 left, -1 right)? */
export const softSide = (f, side) => !(side > 0 ? f.left : f.right) && !f.drains[side];

/** Height of the surface of a street's polygon g at d metres from the centre line. */
export const streetTop = (f, g, d) => (STREET.has(g.kind) && Math.abs(d) > f.hw - 0.04 && softSide(f, d > 0 ? 1 : -1) ? rimOf(levelOf(g)) : levelOf(g));

// ---------------------------------------------------------------------------------------------------------------
// Colour

// Paving that belongs to no street has no age of its own: 0 leaves out the patches of an old surface (paveTint).
const PLAIN = { tint: [226, 224, 222], dust: 0.6, grime: 0.4, age: 0 };

/**
 * Tint of a street. `out` = distance beyond its paved edge (negative inside), d = offset from the centre line, track 0..1 fades the
 * traces of wheels away inside junctions. open: no kerb or drain keeps earth from being carried onto this side.
 * Colour only: a street has corners at its edges, RIM inside them, half way and in the middle, so that is what can show across it.
 */
function paveTint(c, st, mat, hw, d, out, x, z, track, open = true) {
  const broad = value2(x * 0.105, z * 0.105, 11) - 0.5;
  const mid = value2(x * 0.31, z * 0.31, 12) - 0.5;
  const concrete = mat === 'concrete_road';
  const lane = hw < 2.75 ? 0 : hw / 2; // centre of the space one stream of traffic uses
  const wheel = track * bell(Math.abs(Math.abs(d) - lane), 0.5);
  const k = (1 + 0.17 * broad + 0.12 * mid) * (1 - 0.13 * wheel * (0.4 + st.grime) * (concrete ? 1.45 : 1.6));
  c[0] = st.tint[0] * k * (1 - 0.035 * wheel); // rubber and polish take the warmth out of a wheel path
  c[1] = st.tint[1] * k;
  c[2] = st.tint[2] * k;
  // An old surface is not one colour: bleached where the fines have worn out of it, darker where it was made good or has soaked.
  const age = value2(x * 0.21 + 17, z * 0.21, 15);
  mix(c, 255, 251, 241, (concrete ? 0.35 : 0.5) * st.age * smooth(0.55, 0.82, age));
  const dark = st.age * smooth(0.55, 0.82, 1 - age);
  c[0] *= 1 - (concrete ? 0.1 : 0.17) * dark;
  c[1] *= 1 - (concrete ? 0.13 : 0.17) * dark;
  c[2] *= 1 - (concrete ? 0.17 : 0.16) * dark;
  const edge = smooth(-0.95, 0.05, out);
  const patchy = value2(x * 0.55 + 7, z * 0.55, 13);
  // Sand collects where wheels do not sweep it away.
  mix(c, 252, 238, 214, 0.6 * Math.min(1, Math.max(0, st.dust * (0.2 + edge * (0.5 + 0.75 * patchy) + 0.35 * (1 - track) * mid))));
  // Brown earth lies in ragged tongues along the edge itself. Well beyond it (paving that belongs to no street) there is no edge.
  const silt = smooth(-0.75, 0, out) * (1 - smooth(0.3, 1, out)) * (open ? 1 : 0.55);
  mix(c, 255, 220, 176, 0.75 * silt * Math.min(1, st.dust * (0.3 + 1.4 * value2(x * 0.23, z * 0.23 + 3, 16))));
  if (concrete) {
    // Damp, shaded reaches of a cement lane turn dark with algae along the walls.
    const damp = edge * st.grime * smooth(0.5, 0.78, value2(x * 0.16 + 31, z * 0.16, 14));
    c[0] *= 1 - 0.42 * damp;
    c[1] *= 1 - 0.36 * damp;
    c[2] *= 1 - 0.44 * damp;
  }
}

function stoneTint(c, x, z, seed, light) {
  const n = 1 + 0.16 * (value2(x * 0.13, z * 0.13, seed) - 0.5) + 0.1 * (value2(x * 0.5, z * 0.5, seed + 1) - 0.5);
  const stain = smooth(0.62, 0.85, value2(x * 0.2 + 5, z * 0.2, seed + 2));
  c[0] = light * n * (1 - 0.16 * stain);
  c[1] = light * n * (1 - 0.17 * stain);
  c[2] = light * n * (1 - 0.2 * stain);
}

/** Floor of a yard: earth is carried onto it all day, and what the family does there leaves stains. */
export function floorTint(c, x, z, seed, light) {
  stoneTint(c, x, z, seed, light);
  c[1] *= 0.97;
  c[2] *= 0.92;
}

function lawnTint(c, x, z) {
  const n = 1 + 0.24 * (value2(x * 0.08, z * 0.08, 51) - 0.5) + 0.16 * (value2(x * 0.3, z * 0.3, 52) - 0.5);
  const dry = smooth(0.4, 0.8, value2(x * 0.12 + 9, z * 0.12, 53));
  // Watered now and then at best: the green of the texture is held back.
  c[0] = (222 + 26 * dry) * n;
  c[1] = (206 + 4 * dry) * n;
  c[2] = (236 - 24 * dry) * n;
}

// ---------------------------------------------------------------------------------------------------------------
// Street coordinates

/** Outline of a segment's corridor from `right` to `left` metres off the centre line, mitred against its neighbours. */
function corridor(q, right, left, back = 0, ahead = 0) {
  const p = (a, d) => [q.ax + q.tx * a + q.nx * d, q.az + q.tz * a + q.nz * d];
  return [p(right * q.shear0 - back, right), p(q.len + right * q.shear1 + ahead, right), p(q.len + left * q.shear1 + ahead, left), p(left * q.shear0 - back, left)];
}

/** Largest offsets for which the corridor of a segment does not fold over itself in a sharp bend. */
function reach(q, right, left) {
  const k = q.shear1 - q.shear0;
  const room = 0.92 * q.len;
  return [k > 0 ? Math.max(right, -room / k) : right, k < 0 ? Math.min(left, -room / k) : left];
}

/** Cut across a street at s: [ahead, behind]. */
function cutAcross(regs, q, s) {
  const t = (s - q.s0) / q.len;
  const shear = q.shear0 + (q.shear1 - q.shear0) * t;
  const l = Math.hypot(1, shear);
  return splitAll(regs, q.ax + q.tx * t * q.len, q.az + q.tz * t * q.len, (q.tx - q.nx * shear) / l, (q.tz - q.nz * shear) / l);
}

/** Give every segment of a street its part of the regions: part(segment, regions). What no segment reaches is returned. */
function bySegment(f, regs, wide, part) {
  let rest = regs;
  const last = f.segs.length - 1;
  f.segs.forEach((q, i) => {
    if (!rest.length) return;
    if (!last) {
      part(q, rest);
      rest = [];
      return;
    }
    const [right, left] = reach(q, -wide, wide);
    const cut = carve(rest, corridor(q, right, left, i ? 0 : wide + 4, i === last ? wide + 4 : 0));
    rest = cut.outside;
    if (cut.inside.length) part(q, cut.inside);
  });
  return rest;
}

/** Cross cuts at whole multiples of `every`: cell(k, regions), k counts from the start of the street. */
function acrossEvery(regs, q, every, cell) {
  let rest = regs;
  const first = Math.floor(q.s0 / every + 1e-6);
  let k = first;
  for (; (k + 1) * every < q.s0 + q.len - 0.05; k++) {
    if ((k + 1) * every - q.s0 < 0.05) continue;
    const [ahead, behind] = cutAcross(rest, q, (k + 1) * every);
    if (behind.length) cell(k, behind);
    rest = ahead;
    if (!rest.length) return;
  }
  cell(k, rest);
}

// ---------------------------------------------------------------------------------------------------------------
// Slabs in full detail

function layStreet(ctx, sheet, g, f) {
  const { open } = ctx;
  const { style: st, hw: h } = f;
  const shape = ctx.joins.shape(g);
  const concrete = g.mat === 'concrete_road';
  const every = panelOf(f, concrete);
  const inner = h < 2.75 ? [0] : [-h / 2, 0, h / 2];
  const lines = h > 1.2 ? [RIM - h, ...inner, h - RIM] : [0];
  const at = [0, 0];
  const own = (x, z, q) => streetTop(f, g, localOf(q, x, z, at)[1]);
  const lift = shape ? (x, z, q) => shape.at(x, z) ?? own(x, z, q) : own;
  const from = sheet.t;
  const rest = bySegment(f, [areaOf(g, shape)], h + 1.2, (q, regs) => {
    acrossEvery(regs, q, every, (k, panel) => {
      let above = panel;
      const halves = [[], []];
      for (const line of [...lines, Infinity]) {
        let strip = above;
        if (line < Infinity) [above, strip] = splitAll(above, q.ax + q.nx * line, q.az + q.nz * line, q.nx, q.nz);
        halves[concrete && st.halves && line > 0.01 ? 1 : 0].push(...strip);
      }
      halves.forEach((cells, half) => {
        if (!cells.length) return;
        // Every panel was cast on another day, but the same dirt has run over all of them since.
        const tone = concrete ? 1 + ((hash32(st.seed, k * 2 + half, 'panel') % 1000) / 1000 - 0.5) * 0.09 : 1;
        sheet.drape(cells, {
          mat: g.mat,
          lift: (x, z) => lift(x, z, q),
          shade(x, z, c) {
            const [s, d] = localOf(q, x, z, at);
            paveTint(c, st, g.mat, h, d, Math.abs(d) - h, x, z, trackAt(f, s), softSide(f, d > 0 ? 1 : -1));
            c[0] *= tone;
            c[1] *= tone;
            c[2] *= tone;
            c[3] = 255 * open(x, z);
          },
        });
      });
    });
  });
  if (rest.length) layPlain(ctx, sheet, g, { regs: rest, shape });
  ctx.tops.set(g, [from, sheet.t]);
  faces(ctx, sheet, g, sideOf(g.mat), shape);
}

const areaOf = (g, shape) => shape?.region ?? region(g.outer, g.holes);

/** Length of the panels a street is cast in, or of the stretches its asphalt changes tone over. */
export const panelOf = (f, concrete) => f.length / Math.max(1, Math.round(f.length / (concrete ? f.style.panel : 4)));

export function nearestSegment(f, x, z) {
  let best = f.segs[0];
  let least = Infinity;
  for (const q of f.segs) {
    const a = Math.min(q.len, Math.max(0, (x - q.ax) * q.tx + (z - q.az) * q.tz));
    const d = (x - q.ax - a * q.tx) ** 2 + (z - q.az - a * q.tz) ** 2;
    if (d < least) [best, least] = [q, d];
  }
  return best;
}

/** Paver footpaths and paths, laid along their street. */
function layAlong(ctx, sheet, g, f) {
  const { open } = ctx;
  const h = f.hw;
  const at = [0, 0];
  const kerb = g.kind === 'footpath';
  const shape = kerb ? null : ctx.joins.shape(g);
  const every = f.length / Math.max(1, Math.round(f.length / 3.2));
  const rest = bySegment(f, [areaOf(g, shape)], h + Math.max(f.left, f.right) + 0.6, (q, regs) => {
    const cells = [];
    acrossEvery(regs, q, every, (_, part) => cells.push(...part));
    sheet.drape(cells, {
      mat: g.mat,
      lift: liftOf(levelOf(g), shape),
      shade(x, z, c) {
        stoneTint(c, x, z, 41, 230);
        const out = Math.abs(localOf(q, x, z, at)[1]) - h;
        mix(c, 226, 212, 192, 0.5 * (kerb ? smooth(0.7, 0.1, out) : smooth(-0.4, 0, out)));
        c[3] = 255 * open(x, z);
      },
      uv(x, z, uv) {
        const [s, d] = localOf(q, x, z, at);
        uv[0] = -d; // to the right of travel, so that u, v turn the same way as east, north
        uv[1] = s;
      },
    });
  });
  if (rest.length) layPlain(ctx, sheet, g, { regs: rest, shape });
  faces(ctx, sheet, g, 'concrete', shape);
  if (!kerb) return;
  layKerb(ctx, sheet, g, f);
  layEdging(ctx, sheet, g);
}

const liftOf = (own, shape) => (shape ? (x, z) => shape.at(x, z) ?? own : own);

const KERB_PAINT = { yellow: [[232, 178, 38], [44, 43, 42]], white: [[222, 220, 212], [44, 43, 42]] };

/** Kerb stones between a footpath and its carriageway: painted in turn by the traffic police, worn to the concrete in between. */
function layKerb(ctx, sheet, g, f) {
  const { open, outlines } = ctx;
  const { terrainAt } = sheet.land;
  const top = levelOf(g) + 0.01;
  const front = f.hw - 0.004; // hides the side of the footpath behind the stones
  const back = f.hw + KERB;
  const every = f.length / Math.max(1, Math.round(f.length / STONE));
  const at = [0, 0];
  for (const ring of ringsOf(g)) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const next = outlines.beyond(a, b);
      if (next?.edge !== g.edge || !STREET.has(next.kind)) return;
      const q = nearestSegment(f, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const [sa, da] = localOf(q, a[0], a[1], at);
      const [sb] = localOf(q, b[0], b[1], at);
      const side = da > 0 ? 1 : -1;
      const [from, to] = [Math.min(sa, sb), Math.max(sa, sb)];
      if (to - from < 0.02) return;
      const spot = (s, d, y) => {
        const p = inSegment(q, s, side * d);
        return [p[0], terrainAt(p[0], p[1]) + y, p[1]];
      };
      for (let s = from; s < to - 0.02; ) {
        const k = Math.floor(s / every + 1e-6);
        const run = Math.floor(k / 3);
        const worn = value2(run * 0.27, side * 9.1, f.style.seed + 5); // stretches where the paint has gone
        const paint = worn > 0.72 ? null : KERB_PAINT[f.style.kerb]?.[k & 1];
        const end = Math.min(to, paint ? (k + 1) * every : (run + 1) * 3 * every);
        const r = hash32(f.style.seed, k, side, 'stone');
        const y = top - ((r % 100) / 100 > 0.93 ? 0.014 : (((r >>> 8) % 100) / 100) * 0.005);
        const fade = 0.18 + 0.6 * worn;
        const grey = 196 + ((r >>> 16) % 44);
        const tint = paint ? paint.map((v, n) => v + ([168, 164, 156][n] - v) * fade) : [grey, grey * 0.985, grey * 0.955];
        const mat = paint ? 'road_paint' : 'concrete';
        const mid = inSegment(q, (s + end) / 2, side * f.hw);
        const ao = open(mid[0], mid[1]);
        const [s0, s1] = side > 0 ? [s, end] : [end, s];
        const [p0, p1, p2, p3] = [spot(s0, front, y), spot(s1, front, y), spot(s1, back, y), spot(s0, back, y)];
        const [b0, b1] = [spot(s0, front, 0.01), spot(s1, front, 0.01)];
        sheet.quad(b0, b1, p1, p0, mat, tint.map((v) => v * 0.93), { u0: s, ao: [0.55 * ao, 0.55 * ao, ao, ao] });
        sheet.quad(p0, p1, p2, p3, mat, tint, { u0: s, ao: [ao, ao, ao, ao] });
        s = end;
      }
    });
  }
}

const EDGING = 0.11; // metres

/** Metres from a place to the outline of a polygon in the direction (nx, nz); Infinity if it does not lie there. */
function distanceTo(g, x, z, nx, nz) {
  let least = Infinity;
  for (const ring of ringsOf(g)) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const [ua, ub] = [a, b].map((p) => (p[0] - x) * nz - (p[1] - z) * nx); // metres beside the way
      if (ua > 0 === ub > 0) return;
      const [da, db] = [a, b].map((p) => (p[0] - x) * nx + (p[1] - z) * nz); // and along it
      const d = da + ((db - da) * ua) / (ua - ub);
      if (d > 0 && d < least) least = d;
    });
  }
  return least;
}

/** The footpath on the far side of a strip of soil that is only a gap between two outlines: { d: metres to it, item }, or null. */
function footpathAcross(world, x, z, nx, nz) {
  for (const d of [0.04, 0.08, 0.12, 0.16, 0.2]) {
    const { kind, item } = world.groundAt(x + nx * d, z + nz * d);
    if (kind === 'footpath') return { d: Math.min(d, distanceTo(item, x, z, nx, nz)), item };
  }
  return null;
}

/** Plain edge stones round the other sides of a footpath: at the corners of junctions and towards yards and soil. They begin where the kerb ends. */
function layEdging({ world, outlines, open }, sheet, g) {
  const y = levelOf(g) + FILM;
  const c = [0, 0, 0];
  for (const ring of ringsOf(g)) {
    const n = ring.length;
    const kerbs = new Array(n).fill(null); // inward directions of the edges that have a kerb
    const inward = ring.map((a, i) => {
      const b = ring[(i + 1) % n];
      const next = outlines.beyond(a, b);
      if (next?.edge === g.edge && STREET.has(next.kind)) {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        kerbs[i] = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
        return null;
      }
      if (next ? next.kind === 'footpath' : onBorder(a, b)) return null;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-3) return null;
      const [nx, nz] = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
      if (l > 0.25 && isSoil(next)) {
        const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const [p, q] = [0.12, 0.88].map((t) => footpathAcross(world, ...at(t), -nx, -nz));
        if (p && q) {
          // The gap is paved over, by one of the two; the paving goes on a little below that of the other.
          const corner = ([x, z], d) => {
            stoneTint(c, x, z, 41, 230);
            return [x - nx * d, z - nz * d, levelOf(g) - (d ? FILM : 0), c[0], c[1], c[2], 255 * open(x, z)];
          };
          if (g.edge < p.item.edge) sheet.lay([corner(a, 0), corner(a, p.d + 0.02), corner(b, q.d + 0.02), corner(b, 0)], g.mat);
          return null;
        }
      }
      return [nx, nz];
    });
    ring.forEach((a, i) => {
      const here = inward[i];
      if (!here) return;
      const corner = (p, beside, d) => {
        const m = beside ?? here;
        const k = Math.max(0.5, 1 + here[0] * m[0] + here[1] * m[1]);
        const [x, z] = [p[0] + ((here[0] + m[0]) * d) / k, p[1] + ((here[1] + m[1]) * d) / k];
        stoneTint(c, x, z, 44, 214);
        return [x, z, y, c[0], c[1], c[2], 255 * open(x, z)];
      };
      const [last, next, b] = [(i + n - 1) % n, (i + 1) % n, ring[(i + 1) % n]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      /** Metres from the corner p of this edge along it, in the direction (tx, tz), to where the stones of a kerb end that comes in there. */
      const past = (p, step, tx, tz) => {
        let k = (i + step + n) % n;
        for (let way = 0; !kerbs[k]; k = (k + step + n) % n) {
          // The outlines have edges of a centimetre or two between this one and that of the kerb.
          const c = ring[(k + 1) % n];
          way += Math.hypot(c[0] - ring[k][0], c[1] - ring[k][1]);
          if (way > KERB || k === i) return 0;
        }
        const [kx, kz] = kerbs[k];
        const away = tx * kx + tz * kz;
        const off = (p[0] - ring[k][0]) * kx + (p[1] - ring[k][1]) * kz;
        return away > 0.05 ? Math.max(0, (KERB - Math.min(0, EDGING * (here[0] * kx + here[1] * kz)) - off) / away) : 0;
      };
      const [tx, tz] = [-here[1], here[0]]; // from a to b
      const [from, to] = [past(a, -1, tx, tz), l - past(b, 1, -tx, -tz)];
      if (to - from < 0.02) return;
      const [p, q] = [from ? [a[0] + tx * from, a[1] + tz * from] : a, to < l ? [a[0] + tx * to, a[1] + tz * to] : b];
      sheet.band([corner(p, inward[last], EDGING), corner(q, inward[next], EDGING)], [corner(p, inward[last], 0), corner(q, inward[next], 0)], 'concrete_road');
    });
  }
}

/** Point (s, d) in the coordinates of one segment. */
export function inSegment(q, s, d) {
  const t = Math.min(1, Math.max(0, (s - q.s0) / q.len));
  const a = s - q.s0 + d * (q.shear0 + (q.shear1 - q.shear0) * t);
  return [q.ax + q.tx * a + q.nx * d, q.az + q.tz * a + q.nz * d];
}

const GRID = { junction: 4, plaza: 6.4, precinct: 6.4, grass: 8, garden: 8, yard: 8 };

/** Paving on a plain grid. shape: from Joins.shape(); like: the piece whose paving this one continues, if it is not laid in its own right. */
function layPlain(ctx, sheet, g, { shape = null, regs = [areaOf(g, shape)], like = g, own = topOf(g) } = {}) {
  const { field, open } = ctx;
  const cells = [];
  gridCells(regs, GRID[like.kind] ?? 4, (r) => cells.push(r));
  const finish = { mat: flat(like.mat), lift: liftOf(own, shape) };
  const tint = tintOf(like);
  if (tint) finish.shade = (x, z, c) => tint(c, x, z);
  else {
    finish.shade = (x, z, c) => {
      const q = field(x, z, true);
      paveTint(c, q.f?.style ?? PLAIN, like.mat, q.f?.hw ?? 2, q.d, q.out, x, z, 0);
    };
  }
  const { shade } = finish;
  finish.shade = (x, z, c) => {
    shade(x, z, c);
    c[3] = 255 * open(x, z);
  };
  if (isSquare(like)) finish.uv = alignedUv(ctx, like);
  const from = sheet.t;
  sheet.drape(cells, finish);
  if (g.parking) ctx.tops.set(g, [from, sheet.t]);
}

/** Tint of paving that is not a street, or null. */
function tintOf(g) {
  if (g.kind === 'grass' || g.kind === 'garden') return lawnTint;
  if (isSquare(g)) return (c, x, z) => stoneTint(c, x, z, 61, 238);
  if (g.kind === 'path' || g.kind === 'footpath') return (c, x, z) => stoneTint(c, x, z, 41, 228);
  if (g.kind === 'yard') {
    const h = hash32(Math.round(g.outer[0][0]), Math.round(g.outer[0][1]), 'floor');
    return (c, x, z) => floorTint(c, x, z, 80 + (h % 8) * 3, 212 + ((h >>> 8) % 34));
  }
  return null;
}

/** Side faces where a slab stands higher than what is next to it. */
function faces(ctx, sheet, g, mat, shape) {
  const { outlines, open, joins, world } = ctx;
  const raised = g.kind === 'footpath';
  // At the border of the chunk the paving goes on in the next one, as a rule. Where it does not, it ends in a step like anywhere else.
  const goesOn = (a, b, ha, hb) => [0.1, 0.5, 0.9].every((t) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return world.terrainAt(x, z) + ha + (hb - ha) * t - world.groundAt(x + ((a[1] - b[1]) / l) * 0.03, z + ((b[0] - a[0]) / l) * 0.03).y < 0.03;
  });
  const side = (a, b, ha, hb, next) => {
    if (!next ? onBorder(a, b) && goesOn(a, b, ha, hb) : raised ? next.kind === 'footpath' || (next.edge === g.edge && STREET.has(next.kind)) : next.kind === 'footpath') return; // a kerb has its own stones
    const at = (p) => joins.corner(next, outlines.id(p), p);
    if (next && !raised && joins.joins(next) && !(joins.fills.has(next) && (ha > at(a) + 0.002 || hb > at(b) + 0.002))) return;
    const ao = open((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    // The wall of a temple stands on the rim of its court with its outer face in line with it, give or take the centimetre of the data. There
    // the side of the paving leans back into the wall, from so far down that it is inside it wherever there is something to see.
    const [low, lean] = g.kind === 'precinct' ? [-0.1, 0.022] : [-SUNK, 0];
    sheet.curtain(a, b, low, [ha, hb], mat, SIDE[mat], { ao: [0.8 * ao, ao], lean, round: mat === 'concrete' ? 0 : 1 });
  };
  if (shape) for (const s of shape.sides) side(s.a, s.b, s.ha, s.hb, s.next);
  else {
    for (const ring of ringsOf(g)) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        side(a, b, joins.own(g, a), joins.own(g, b), outlines.beyond(a, b));
      });
    }
  }
}

const HEM = 0.014; // metres that a hem reaches under the paving on both sides of a joint
const SEEN = 0.3; // metres; on shorter edges a slit is no more than a speck

/**
 * Hems below the joints. Where two pieces of paving meet, each has corners of its own on the common line. The renderer rounds them, which
 * parts the two by up to 2 mm; what shows in such a slit is then paving and not the dark soil 4 cm further down.
 */
function layHems({ polygons, outlines, joins, open }, sheet) {
  for (const g of polygons) {
    if (!joins.joins(g)) continue;
    const mat = (joins.fills.get(g) ?? g).mat;
    ringsOf(g).forEach((ring, r) => {
      const ids = outlines.corners.get(g)[r];
      ring.forEach((a, i) => {
        const j = (i + 1) % ring.length;
        const b = ring[j];
        const next = outlines.owner.get(ids[j] * 65536 + ids[i]);
        // One of the two lays it; kerbs leave it to the street.
        if (!next || Math.hypot(b[0] - a[0], b[1] - a[1]) < SEEN || (joins.joins(next) ? ids[i] > ids[j] : next.kind !== 'footpath')) return;
        const line = joins.profile(g, r, i);
        if (joins.joins(next)) for (const [end, id, p] of [[line[0], ids[i], a], [line.at(-1), ids[j], b]]) end[1] = Math.min(end[1], joins.corner(next, id, p));
        sheet.hem(a, b, line, HEM, FILM, mat, PLAIN.tint, open((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
      });
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Slabs from far away

export const FAR = [null, { tol: 0.08, limit: 900 }, { tol: 0.5, limit: 150 }]; // limit: triangles of the whole chunk, contract section 10
const WORTH = { carriageway: 4, junction: 3, plaza: 2, precinct: 2, lane: 2, yard: 0.3 }; // what is missed first from far away, per square metre

/** Largest areas first; whatever would break the limit is left to the colour of the soil. spent = triangles in other meshes of the chunk. */
function layFar(ctx, sheet, list, lod, spent) {
  const { open, outlines } = ctx;
  const { tol } = FAR[lod];
  const limit = FAR[lod].limit - spent;
  const seen = new Set(list.filter((g) => lod === 1 || (g.kind !== 'footpath' && g.kind !== 'path')));
  // A border between two slabs keeps the corners at which either of them ends. Both then thin it alike, and neither lies on the other.
  const thinned = (ring) => {
    const beyond = ring.map((a, i) => {
      const next = outlines.beyond(a, ring[(i + 1) % ring.length]);
      return seen.has(next) ? next : null;
    });
    const ends = new Set(ring.filter((_, i) => beyond[i] !== beyond.at(i - 1)));
    return thin(ring, tol, (p) => ends.has(p));
  };
  const slabs = [...seen]
    .map((g) => ({ g, rings: ringsOf(g).map(thinned), worth: signedArea(g.outer) * (WORTH[g.kind] ?? 1) }))
    .filter((s) => s.rings[0].length > 2)
    .sort((a, b) => b.worth - a.worth);
  let misses = 0;
  for (const { g, rings } of slabs) {
    const f = ctx.streets.frames[g.edge];
    const tint = tintOf(g);
    const stayed = sheet.within(limit, () => sheet.drape([region(rings[0], rings.slice(1).filter((r) => r.length > 2))], {
      mat: flat(g.mat),
      lift: topOf(g),
      shade(x, z, c) {
        if (tint) tint(c, x, z);
        else {
          // A place half way between the wheels and the edge has the average colour of a street.
          const hw = f?.hw ?? 2;
          paveTint(c, f?.style ?? PLAIN, g.mat, hw, hw * 0.55, -0.45, x, z, 1);
        }
        c[3] = 255 * open(x, z);
      },
    }));
    if (!stayed && ++misses > 5) return;
  }
}

export function layPaving(ctx, sheet, lod, spent = 0) {
  const list = ctx.polygons.filter((g) => isPaved(g) || isPavedYard(g));
  if (lod > 0) {
    layFar(ctx, sheet, list, lod, spent);
    return;
  }
  for (const g of list) {
    const f = g.edge === undefined || g.edge === null ? null : ctx.streets.frames[g.edge];
    const court = g.kind === 'path' ? courtAround(ctx, g) : null;
    if (f && STREET.has(g.kind)) layStreet(ctx, sheet, g, f);
    else if (f && !court && (g.kind === 'footpath' || g.kind === 'path')) layAlong(ctx, sheet, g, f);
    else {
      const shape = isPaved(g) ? ctx.joins.shape(g) : null;
      layPlain(ctx, sheet, g, { shape, like: court ?? g });
      if (g.kind !== 'yard' && (shape || (g.kind !== 'grass' && g.kind !== 'garden'))) faces(ctx, sheet, g, sideOf(g.mat), shape);
    }
  }
  for (const g of ctx.polygons) {
    const like = ctx.joins.fills.get(g);
    if (like) layPlain(ctx, sheet, g, { shape: ctx.joins.shape(g), like, own: ctx.joins.own(g) });
  }
  layHems(ctx, sheet);
}

/** What the edge of a slab looks like. The broken edge of asphalt is never seen clean: dust fills it. */
const sideOf = (mat) => (mat === 'asphalt' || mat === 'asphalt_worn' ? 'dust_verge' : mat === 'grass' ? 'earth' : 'concrete');

/** The square that a mapped footway crosses if both have the same paving: there is no path to be seen then, only the square. */
function courtAround({ outlines }, g) {
  let [all, shared, court] = [0, 0, null];
  for (const ring of ringsOf(g)) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (onBorder(a, b)) return;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const next = outlines.beyond(a, b);
      all += l;
      if (!next || !isSquare(next) || next.mat !== g.mat) return;
      shared += l;
      court = next;
    });
  }
  return shared > 0.35 * all ? court : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Direction of the slabs in courts and squares

export const isSquare = (g) => g.kind === 'plaza' || g.kind === 'precinct';

const axes = new WeakMap();

/** Paved squares cross chunk borders: every connected square gets one direction, that of its longest side. */
function squareAxes(world) {
  let found = axes.get(world);
  if (found) return found;
  axes.set(world, (found = new Map()));
  const list = world.ground.filter((g) => g.kind === 'plaza').map((g) => ({ g, b: boundsOf(g.outer), group: -1 }));
  list.forEach((first, i) => {
    if (first.group >= 0) return;
    first.group = i;
    const members = [first];
    for (let k = 0; k < members.length; k++) {
      const m = members[k].b;
      for (const o of list) {
        if (o.group < 0 && o.g.mat === first.g.mat && o.b.minX < m.maxX + 0.05 && o.b.maxX > m.minX - 0.05 && o.b.minZ < m.maxZ + 0.05 && o.b.maxZ > m.minZ - 0.05) {
          o.group = i;
          members.push(o);
        }
      }
    }
    let best = [1, 0, 0];
    for (const m of members) {
      m.g.outer.forEach((a, k) => {
        const b = m.g.outer[(k + 1) % m.g.outer.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > best[2] && !onBorder(a, b)) best = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l];
      });
    }
    for (const m of members) found.set(m.g, best);
  });
  return found;
}

/** Slabs run with the temple axis or the longest side of the square, not with the compass. */
export function alignedUv({ world }, g) {
  let [tx, tz] = squareAxes(world).get(g) ?? [1, 0];
  if (g.kind === 'precinct') {
    const b = boundsOf(g.outer);
    const zone = world.zonesAt((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2).find((q) => q.landmark && world.landmarks[q.landmark]);
    if (zone) {
      const a = (world.landmarks[zone.landmark].axisDeg * Math.PI) / 180;
      [tx, tz] = [Math.sin(a), -Math.cos(a)];
    }
  }
  return (x, z, uv) => {
    uv[0] = x * tx + z * tz;
    uv[1] = x * tz - z * tx;
  };
}
