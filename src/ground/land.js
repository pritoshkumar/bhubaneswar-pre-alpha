// The dry land of one chunk. Every chunk is a full square of ground unless the data leave something out: ordinary water, the banks that
// the tank module draws. Then the ground polygons are joined into one area by striking out the edges they share.
import { bbox, contains, signedArea } from '../shared/poly.js';
import { CHUNK } from '../world/world.js';
import { region, thin } from './region.js';

const SQUARE = CHUNK * CHUNK;
const SPARE = 0.05; // square metres that rounding may take from a full square
/** What landIn() returns for a chunk without any water. */
export const WHOLE = Object.freeze({ regs: null, shore: [], rim: null });

const keyOf = (p) => Math.round(p[0] * 1000) * 4194304 + Math.round(p[1] * 1000);

/** Numbers the corner points of a chunk's polygons (millimetres) and says which polygon lies left of an edge. */
export class Outlines {
  constructor(polygons) {
    this.ids = new Map();
    this.points = [];
    this.owner = new Map();
    this.corners = new Map(); // polygon -> numbers of the corners of each of its rings
    for (const g of polygons) {
      const rings = ringsOf(g).map((ring) => ring.map((p) => this.id(p)));
      this.corners.set(g, rings);
      for (const ids of rings) {
        ids.forEach((a, i) => {
          const b = ids[(i + 1) % ids.length];
          if (a !== b) this.owner.set(a * 65536 + b, g);
        });
      }
    }
  }

  /** Number of a corner point, undefined if no polygon has one there. */
  find(p) {
    return this.ids.get(keyOf(p));
  }

  id(p) {
    const key = keyOf(p);
    let i = this.ids.get(key);
    if (i === undefined) {
      this.ids.set(key, (i = this.points.length));
      this.points.push(p);
    }
    return i;
  }

  /** Polygon on the right-hand side of an outline edge a -> b, which is outside the polygon it belongs to. */
  beyond(a, b) {
    return this.owner.get(this.id(b) * 65536 + this.id(a));
  }
}

const wound = new WeakMap();

/** Rings of a ground polygon with the polygon always on the left: outer counter-clockwise, holes clockwise. */
export function ringsOf(g) {
  let rings = wound.get(g);
  if (!rings) {
    const r = region(g.outer, g.holes);
    wound.set(g, (rings = [r.outer, ...r.holes]));
  }
  return rings;
}

/** Is the plan segment a-b part of the border of a chunk? */
export function onBorder(a, b) {
  for (const k of [0, 1]) {
    if (Math.abs(a[k] - b[k]) < 1e-4 && Math.abs(a[k] / CHUNK - Math.round(a[k] / CHUNK)) < 2e-6) return true;
  }
  return false;
}

const onLine = (v) => Math.abs(v / CHUNK - Math.round(v / CHUNK)) < 2e-6;
const perimeter = (ring) => ring.reduce((sum, p, i) => sum + Math.hypot(p[0] - ring.at(i - 1)[0], p[1] - ring.at(i - 1)[1]), 0);

/**
 * { regs, shore, rim }
 *   regs   null where the whole square is land, else regions
 *   shore  edges { a, b, tank } with land on the left and on the right water, or a bank that is drawn with its tank
 *   rim    edges [a, b] on the border of the chunk
 * banks: polygons of kind 'bank'; tol: how far a shore line may be from the mapped one (never where it meets a bank or another chunk)
 */
export function landIn(polygons, banks, tol) {
  let area = 0;
  for (const g of polygons) for (const ring of ringsOf(g)) area += signedArea(ring);
  if (area > SQUARE - SPARE) return WHOLE;
  const outlines = new Outlines(polygons);
  const next = new Map(); // corner -> corners that follow it on an edge nobody shares
  for (const key of outlines.owner.keys()) {
    const b = key % 65536;
    const a = (key - b) / 65536;
    if (outlines.owner.has(b * 65536 + a)) continue;
    if (!next.has(a)) next.set(a, []);
    next.get(a).push(b);
  }
  const loops = [];
  for (const [start, ways] of next) {
    while (ways.length) {
      const path = [start];
      const at = new Map([[start, 0]]);
      for (let v = ways.pop(); ; ) {
        if (at.has(v)) {
          const loop = path.splice(at.get(v));
          for (const w of loop) at.delete(w);
          loops.push(loop.map((w) => outlines.points[w]));
          if (!path.length) break;
        }
        at.set(v, path.length);
        path.push(v);
        const more = next.get(v);
        if (!more?.length) break;
        v = more.pop();
      }
    }
  }
  const theirs = new Outlines(banks);
  const besideBank = (a, b) => theirs.beyond(a, b) !== undefined;
  const real = [];
  for (const ring of loops) {
    // Where the data have a corner of one polygon in the middle of a neighbour's edge, a loop without any width is left over. A small corner of
    // land that the border of the chunk cuts off is real: the wall of the water runs along it.
    const area = signedArea(ring);
    if (Math.abs(area) < 0.02 && area < 0.01 * perimeter(ring)) continue;
    const fixed = new Set();
    ring.forEach((p, i) => {
      const next = ring[(i + 1) % ring.length];
      if (onLine(p[0]) || onLine(p[1])) fixed.add(p);
      if (besideBank(p, next)) fixed.add(p).add(next);
    });
    // The border of the chunk is a straight line; the corners of the polygons that end on it say nothing about the land.
    const bare = ring.filter((p, i) => !(onLine(p[0]) || onLine(p[1])) || !onBorder(ring[(i + ring.length - 1) % ring.length], p) || !onBorder(p, ring[(i + 1) % ring.length]) || !onBorder(ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]));
    const line = bare.length > 3 ? thin(bare, tol, (p) => fixed.has(p)) : bare;
    if (line.length > 2) real.push(line);
  }
  const outers = real.filter((ring) => signedArea(ring) > 0).map((ring) => ({ ring, box: bbox(ring), holes: [] }));
  for (const hole of real) {
    if (signedArea(hole) > 0) continue;
    const [x, z] = hole[0];
    const home = outers.find((o) => x >= o.box.minX && x <= o.box.maxX && z >= o.box.minZ && z <= o.box.maxZ && contains(o.ring, x, z)) ?? outers[0];
    home?.holes.push(hole);
  }
  const [shore, rim] = [[], []];
  for (const ring of real) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (onBorder(a, b)) rim.push([a, b]);
      else shore.push({ a, b, tank: besideBank(a, b) });
    });
  }
  return { regs: outers.map((o) => region(o.ring, o.holes)), shore, rim };
}
