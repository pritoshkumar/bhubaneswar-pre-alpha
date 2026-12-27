// How pieces of paving meet. The contract gives every kind of ground a level of its own, up to 4 cm apart. Nobody builds such steps: where
// two kinds touch, both bend to the middle between their levels, so that no dark edge shows in every street mouth and no wheel jolts.
// Neither piece is then more than 2 cm from its level. Thin strips of soil that paving encloses are leftovers of the outlines, not places:
// the paving beside them runs on over them.
import { CHUNK } from '../world/world.js';
import { onBorder, Outlines, ringsOf } from './land.js';
import { isPaved, isSoil, levelOf, RIM, streetTop } from './paving.js';
import { region, regionArea } from './region.js';
import { streetsOf } from './streets.js';

const NEAR = 0.018; // metres a surface may be bent away from its level: with the rounding of the renderer it stays within 2 cm of world.groundAt
const RAMP = 1; // metres within which a worn edge comes down from a corner that it shares with other paving
const THIN = { area: 16, width: 0.9, enclosed: 0.75 }; // strips of soil that get paved: square metres, metres, share of their outline

/** Paving that wheels and feet pass on to without a kerb. */
const isLevel = (g) => isPaved(g) && g.kind !== 'footpath';

const cache = new WeakMap();

/** Strips of soil that are paved like a neighbour: Map piece of soil -> that neighbour. Courts come before streets, whose edge is a line. */
function fillsOf(world) {
  let fills = cache.get(world);
  if (fills) return fills;
  cache.set(world, (fills = new Map()));
  const byChunk = new Map();
  for (const g of world.ground) {
    if (!isSoil(g) || regionArea(region(g.outer, g.holes)) > THIN.area) continue;
    const key = String(g.c);
    if (!byChunk.has(key)) byChunk.set(key, []);
    byChunk.get(key).push(g);
  }
  for (const list of byChunk.values()) {
    let outlines = null;
    for (const g of list) {
      let [all, enclosed] = [0, 0];
      const beside = new Map();
      const area = regionArea(region(g.outer, g.holes));
      const edges = ringsOf(g).flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]])).filter(([a, b]) => !onBorder(a, b));
      for (const [a, b] of edges) all += Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (2 * area > THIN.width * all) continue;
      outlines ??= new Outlines(world.inChunk('ground', ...g.c));
      for (const [a, b] of edges) {
        const next = outlines.beyond(a, b);
        if (!next || !isPaved(next)) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        enclosed += l;
        if (isLevel(next) && next.kind !== 'grass' && next.kind !== 'garden') beside.set(next, (beside.get(next) ?? 0) + l * (next.edge === undefined || next.edge === null ? 2 : 1));
      }
      if (enclosed < THIN.enclosed * all || !beside.size) continue;
      fills.set(g, [...beside].reduce((p, q) => (q[1] > p[1] ? q : p))[0]);
    }
  }
  return fills;
}

export class Joins {
  constructor(ctx) {
    const { world, cx, cz, outlines, polygons } = ctx;
    this.outlines = outlines;
    this.frames = streetsOf(world).frames;
    this.fills = fillsOf(world);
    this.broken = new Map();
    const n = outlines.points.length;
    this.common = new Float64Array(n); // corner -> height at which all pieces meet there; 0 where they do so anyway
    const first = new Array(n).fill(null);
    const low = new Float64Array(n);
    const high = new Float64Array(n);
    const touch = (g, id, p) => {
      const level = levelOf(g);
      if (!first[id]) {
        first[id] = g;
        low[id] = level;
        high[id] = level;
        return;
      }
      low[id] = Math.min(low[id], level);
      high[id] = Math.max(high[id], level);
      if (this.common[id] || Math.abs(this.own(g, p) - this.own(first[id], p)) > 5e-4) this.common[id] = Math.min(low[id] + NEAR, (low[id] + high[id]) / 2);
    };
    for (const g of polygons) {
      if (this.joins(g)) ringsOf(g).forEach((ring, r) => ring.forEach((p, i) => touch(g, outlines.corners.get(g)[r][i], p)));
    }
    // What ends on the border of the chunk has to be there for the neighbour as it is here.
    const [x0, z0, x1, z1] = [cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK];
    const e = 1e-3;
    for (const g of world.query('ground', x0 - e, z0 - e, x1 + e, z1 + e)) {
      if ((g.c[0] === cx && g.c[1] === cz) || !this.joins(g)) continue;
      for (const ring of ringsOf(g)) {
        for (const p of ring) {
          if (Math.abs(p[0] - x0) > e && Math.abs(p[0] - x1) > e && Math.abs(p[1] - z0) > e && Math.abs(p[1] - z1) > e) continue;
          const id = outlines.find(p);
          if (id !== undefined) touch(g, id, p);
        }
      }
    }
  }

  joins(g) {
    return isLevel(g) || this.fills.has(g);
  }

  /** From here on a piece ends where its edge has broken off: edges = for each ring and edge null or its new corners, the ends included. */
  breaks(g, edges) {
    this.broken.set(g, edges);
  }

  /** Height of a piece at a plan point p as long as nothing else touches it there. */
  own(g, p) {
    if (this.fills.has(g)) return NEAR;
    const f = g.edge === undefined || g.edge === null ? null : this.frames[g.edge];
    return f ? streetTop(f, g, f.locate(p[0], p[1]).d) : levelOf(g);
  }

  /** Height of a piece at its corner p with the number id. */
  corner(g, id, p) {
    const c = this.common[id];
    if (!c) return this.own(g, p);
    const level = levelOf(g);
    return Math.min(level + NEAR, Math.max(level - NEAR, c));
  }

  /** Heights along edge i of ring r of a piece where it touches another one: [[t, height], ...] with t from 0 to 1, straight in between. */
  profile(g, r, i) {
    const ring = ringsOf(g)[r];
    const ids = this.outlines.corners.get(g)[r];
    const j = (i + 1) % ring.length;
    const [a, b] = [ring[i], ring[j]];
    const out = [[0, this.corner(g, ids[i], a)], [1, this.corner(g, ids[j], b)]];
    const f = g.edge === undefined || g.edge === null ? null : this.frames[g.edge];
    if (!f || this.common[ids[i]] || this.common[ids[j]]) return out;
    // Nothing is bent here: the mouth of a street shows its worn edges.
    const [da, db] = [f.locate(a[0], a[1]).d, f.locate(b[0], b[1]).d];
    const rims = [RIM - f.hw, f.hw - RIM].map((d) => (d - da) / (db - da)).filter((t) => t > 0.01 && t < 0.99).sort((p, q) => p - q);
    out.splice(1, 0, ...rims.map((t) => [t, this.own(g, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])]));
    return out;
  }

  /**
   * A piece that bends to meet others or has lost some of its edge, or null: { region, sides, at }
   *   region  its area, with a further corner where a worn edge has come down again
   *   sides   its edges { a, b, ha, hb, next }: heights at both ends, polygon on the other side
   *   at      (x, z) => height of the surface there if that is not the piece's own, else undefined
   */
  shape(g) {
    const { outlines, common } = this;
    const corners = outlines.corners.get(g);
    const broken = this.broken.get(g);
    if (!broken && !corners.some((ids) => ids.some((id) => common[id]))) return null;
    const sides = [];
    const bent = [];
    const level = this.fills.has(g) ? NEAR : levelOf(g);
    const rings = ringsOf(g).map((ring, r) => {
      const line = [];
      ring.forEach((a, i) => {
        const j = (i + 1) % ring.length;
        const b = ring[j];
        const [ia, ib] = [corners[r][i], corners[r][j]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const next = outlines.owner.get(ib * 65536 + ia);
        const stops = [];
        const way = broken?.[r][i];
        if (way) way.forEach((p, k) => stops.push([k / (way.length - 1), p, p === a ? this.corner(g, ia, a) : p === b ? this.corner(g, ib, b) : level]));
        else stops.push([0, a, this.corner(g, ia, a)]);
        if (!way && l > 2.4 * RAMP && !(next && this.joins(next))) {
          for (const t of [common[ia] && RAMP / l, common[ib] && 1 - RAMP / l]) {
            if (!t) continue;
            const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            const h = this.own(g, p);
            if (h < level - 1e-3) stops.push([t, p, h]);
          }
        }
        if (!way) stops.push([1, b, this.corner(g, ib, b)]);
        for (let k = 0; k + 1 < stops.length; k++) {
          const [[t0, p, ha], [t1, q, hb]] = [stops[k], stops[k + 1]];
          line.push(p);
          sides.push({ a: p, b: q, ha, hb, next });
          if ((t0 === 0 && common[ia]) || (t1 === 1 && common[ib])) bent.push({ x: p[0], z: p[1], dx: q[0] - p[0], dz: q[1] - p[1], l2: (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2, ha, hb });
        }
      });
      return line;
    });
    const at = (x, z) => {
      for (const { x: px, z: pz, dx, dz, l2, ha, hb } of bent) {
        const u = ((x - px) * dx + (z - pz) * dz) / l2;
        if (u < -1e-4 || u > 1.0001) continue;
        const off = (x - px) * dz - (z - pz) * dx;
        if (off * off < 1e-6 * l2) return ha + (hb - ha) * u;
      }
      return undefined;
    };
    return { region: region(rings[0], rings.slice(1)), sides, at };
  }
}
