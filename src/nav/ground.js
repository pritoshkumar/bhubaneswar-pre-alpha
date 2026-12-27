// Free ground as a raster, built tile by tile when it is first needed. It answers one question: starting from a place that has no
// street in view, which walking edge is reached first when going round the corners?
import { closestOnSegment } from '../shared/poly.js';

export const FINE = 0.1; // the same for a second look at places that the coarse cells shut in: a narrow gate, the gap behind a temple
const SIDE = 64; // cells along a tile
const OFFSET = 8192; // makes cell numbers positive
const SOLID = 1;
export const MAIN = 2; // within a metre of a walking edge of the main network
export const OTHER = 4; // the same for the parts that are cut off from it
const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const START = 4;

const id = (i, j) => (i + OFFSET) * 2 * OFFSET + (j + OFFSET);

/** kindOf(edge) -> MAIN or OTHER. cell = size of a cell in metres: every passage wider than the walker plus one cell is found. */
export function createGround(obstacles, walkIndex, body, kindOf, cell) {
  const middle = (i) => (i + 0.5) * cell;
  const tiles = new Map();
  let run = 0;

  function tileOf(i, j) {
    const [u, v] = [Math.floor(i / SIDE), Math.floor(j / SIDE)];
    const key = id(u, v);
    let t = tiles.get(key);
    if (!t) {
      t = { i0: u * SIDE, j0: v * SIDE, flags: new Uint8Array(SIDE * SIDE), seen: new Uint32Array(SIDE * SIDE), came: new Uint8Array(SIDE * SIDE) };
      const box = { minX: t.i0 * cell, minZ: t.j0 * cell, maxX: (t.i0 + SIDE) * cell, maxZ: (t.j0 + SIDE) * cell };
      obstacles.near(box, 3, (s) => mark(t, s.a, s.b, s.r + body, SOLID));
      walkIndex.segments(box, 1, (s) => mark(t, s.a, s.b, 1, kindOf(s.item)));
      tiles.set(key, t);
    }
    return t;
  }

  /** Flags the cells whose middle is closer than r to a segment, row by row. */
  function mark(t, a, b, r, flag) {
    const [lo, hi] = [Math.min(a[1], b[1]) - r, Math.max(a[1], b[1]) + r];
    const slope = b[1] === a[1] ? null : (b[0] - a[0]) / (b[1] - a[1]);
    for (let j = Math.max(t.j0, Math.floor(lo / cell)); j <= Math.min(t.j0 + SIDE - 1, Math.floor(hi / cell)); j++) {
      const z = middle(j);
      const ends = slope === null ? [a[0], b[0]] : [z - r, z + r].map((q) => a[0] + slope * (Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), q)) - a[1]));
      const [from, to] = [Math.min(...ends) - r, Math.max(...ends) + r];
      for (let i = Math.max(t.i0, Math.floor(from / cell)); i <= Math.min(t.i0 + SIDE - 1, Math.floor(to / cell)); i++) {
        if (closestOnSegment(middle(i), z, a, b).d < r) t.flags[(j - t.j0) * SIDE + i - t.i0] |= flag;
      }
    }
    return false;
  }

  const cellIn = (t, i, j) => (j - t.j0) * SIDE + i - t.i0;
  const within = (t, i, j) => i >= t.i0 && i < t.i0 + SIDE && j >= t.j0 && j < t.j0 + SIDE;

  /** Cells within `limit` metres that one can step to from p, or, when p lies inside solids, the free cells round their outlines. -> [{ i, j, cost }] */
  function starts(p, ignore, limit) {
    const out = [];
    const add = (i, j) => {
      const q = [middle(i), middle(j)];
      const cost = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (cost >= limit) return; // most of the outline when p lies in a large pond
      const t = tileOf(i, j);
      const c = cellIn(t, i, j);
      if (t.flags[c] & SOLID || t.seen[c] === run) return;
      if (ignore.size ? obstacles.inside(...q).length : !obstacles.leaves(p, q, body)) return;
      t.seen[c] = run;
      t.came[c] = START;
      out.push({ i, j, cost });
    };
    if (!ignore.size) {
      const [i, j] = p.map((v) => Math.floor(v / cell));
      const reach = Math.max(2, Math.round(0.5 / cell));
      for (let di = -reach; di <= reach; di++) for (let dj = -reach; dj <= reach; dj++) add(i + di, j + dj);
      return out;
    }
    for (const ring of obstacles.outlines(ignore)) {
      ring.forEach((a, k) => {
        const b = ring[(k + 1) % ring.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const off = (body + cell) / (l || 1); // one free cell away from the wall, tried on both sides
        for (let s = 0; s < l; s += cell) {
          const [x, z] = [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l];
          for (const side of [off, -off]) add(Math.floor((x + (b[1] - a[1]) * side) / cell), Math.floor((z - (b[0] - a[0]) * side) / cell));
        }
      });
    }
    return out;
  }

  /**
   * Goes outwards from p over free ground until found(q) returns something for a place q beside a walking edge of these kinds.
   * -> { found, path } with the path from p to q, or null when nothing is found within `limit` metres.
   */
  function search(p, ignore, limit, kinds, found) {
    run++;
    const rings = []; // rings[n] = cells about n cells away from p, as i, j, i, j ...
    for (const s of starts(p, ignore, limit)) (rings[Math.round(s.cost / cell)] ??= []).push(s.i, s.j);
    for (let n = 0; n < rings.length && n * cell <= limit; n++) {
      const ring = rings[n];
      if (!ring) continue;
      const onward = (rings[n + 1] ??= []);
      let t = tileOf(ring[0], ring[1]);
      for (let k = 0; k < ring.length; k += 2) {
        const i = ring[k];
        const j = ring[k + 1];
        if (!within(t, i, j)) t = tileOf(i, j);
        if (t.flags[cellIn(t, i, j)] & kinds) {
          const hit = found([middle(i), middle(j)]);
          if (hit) return { found: hit, path: [p, ...trace(i, j)] };
        }
        for (let d = 0; d < 4; d++) {
          const u = i + STEPS[d][0];
          const v = j + STEPS[d][1];
          const next = within(t, u, v) ? t : tileOf(u, v); // looking a tile up is the slow part, and most steps stay in one
          const c = cellIn(next, u, v);
          if (next.flags[c] & SOLID || next.seen[c] === run) continue;
          next.seen[c] = run;
          next.came[c] = d;
          onward.push(u, v);
        }
      }
      if (!onward.length) rings[n + 1] = undefined;
    }
    return null;
  }

  function trace(i, j) {
    const out = [];
    for (;;) {
      out.push([middle(i), middle(j)]);
      const t = tileOf(i, j);
      const d = t.came[cellIn(t, i, j)];
      if (d === START) return out.reverse();
      i -= STEPS[d][0];
      j -= STEPS[d][1];
    }
  }

  return { search, forget: () => tiles.clear() };
}
