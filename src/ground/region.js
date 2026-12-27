// Exact plan-view cutting. A region is { outer, holes, convex }: outer counter-clockwise, holes clockwise (seen from above),
// so the inside is always on the left of every edge. Cutting returns simple polygons again, never rings that touch themselves,
// because the cut line is re-linked crossing by crossing instead of being walked twice.
// A corner is [x, z, ...more]; whatever follows the coordinates (height, colour) is blended at new corners.
import { contains, signedArea } from '../shared/poly.js';

const SNAP = 1e-5; // metres; a vertex this close to the cut line counts as lying on it
const TOUCH = 2.5 * SNAP; // a piece that reaches less than this over a grid line is not cut there again
const MIN_AREA = 1e-7; // square metres
const MIN_THICK = 2e-6; // metres, area over perimeter of slivers that are dropped

export const region = (outer, holes = []) => ({
  outer: signedArea(outer) >= 0 ? outer : [...outer].reverse(),
  holes: holes.filter((h) => h.length >= 3).map((h) => (signedArea(h) <= 0 ? h : [...h].reverse())),
  convex: holes.length === 0 && isConvex(outer),
});

export const regionArea = (r) => r.holes.reduce((s, h) => s + signedArea(h), signedArea(r.outer));

export function isConvex(ring) {
  const n = ring.length;
  if (n < 4) return true;
  const flip = signedArea(ring) >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const c = ring[(i + 2) % n];
    if (((c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1])) * flip < -1e-9) return false;
  }
  return true;
}

export function boundsOf(ring) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const x = ring[i][0];
    const z = ring[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

// The same two end points give the same crossing whichever way the edge is walked, so neighbours stay watertight.
function crossing(p, q, dp, dq) {
  if (dp === 0) return p;
  if (dq === 0) return q;
  const swap = p[0] > q[0] || (p[0] === q[0] && p[1] > q[1]);
  if (swap) [p, q, dp, dq] = [q, p, dq, dp];
  const t = dp / (dp - dq);
  const at = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  for (let k = 2; k < p.length; k++) at.push(p[k] + (q[k] - p[k]) * t);
  return at;
}

const usable = (ring) => {
  if (ring.length < 3) return false;
  const a = Math.abs(signedArea(ring));
  if (a < MIN_AREA) return false;
  let l = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) l += Math.abs(ring[i][0] - ring[j][0]) + Math.abs(ring[i][1] - ring[j][1]);
  return a / l > MIN_THICK;
};

const tidy = (ring) => {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = out.length ? out[out.length - 1] : ring[ring.length - 1];
    if (Math.abs(p[0] - q[0]) > 1e-7 || Math.abs(p[1] - q[1]) > 1e-7) out.push(p);
  }
  return out;
};

/**
 * Cut by the line through (ox, oz) with unit normal (nx, nz).
 * Returns [parts on the side the normal points to, parts on the other side], each a list of regions.
 */
export function split(reg, ox, oz, nx, nz) {
  const c = ox * nx + oz * nz;
  const ring = reg.outer;
  const n = ring.length;
  let pos = 0;
  let neg = 0;
  const d = new Array(n);
  for (let i = 0; i < n; i++) {
    let v = ring[i][0] * nx + ring[i][1] * nz - c;
    if (v < SNAP && v > -SNAP) v = 0;
    d[i] = v;
    if (v > 0) pos++;
    else if (v < 0) neg++;
  }
  if (!neg) return [[reg], []];
  if (!pos) return [[], [reg]];
  if (reg.convex) {
    const a = [];
    const b = [];
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      if (d[i] >= 0) a.push(ring[i]);
      if (d[i] <= 0) b.push(ring[i]);
      if ((d[i] > 0 && d[j] < 0) || (d[i] < 0 && d[j] > 0)) {
        const x = crossing(ring[i], ring[j], d[i], d[j]);
        a.push(x);
        b.push(x);
      }
    }
    return [usable(a) ? [{ outer: a, holes: [], convex: true }] : [], usable(b) ? [{ outer: b, holes: [], convex: true }] : []];
  }
  return splitGeneral(reg, d, nx, nz, c);
}

function splitGeneral(reg, outerD, nx, nz, c) {
  const cuts = []; // where rings cross the line: { u: position along it, p, exit: the walk leaves the positive side here, chain: what starts here }
  const chains = [];
  const missed = [[], []]; // holes on either side that the line does not touch
  const walk = (ring, d) => {
    const n = ring.length;
    const mine = [];
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      if (d[i] >= 0 === d[j] >= 0) continue;
      const p = crossing(ring[i], ring[j], d[i], d[j]);
      mine.push({ i, p, u: p[1] * nx - p[0] * nz, exit: d[i] >= 0, chain: null, at: 0 });
    }
    mine.forEach((x, k) => {
      const end = mine[(k + 1) % mine.length];
      const pts = [x.p];
      for (let i = (x.i + 1) % n; ; i = (i + 1) % n) {
        pts.push(ring[i]);
        if (i === end.i) break;
      }
      pts.push(end.p);
      x.chain = { pts, end, positive: !x.exit, used: false };
      chains.push(x.chain);
      cuts.push(x);
    });
    return mine.length > 0;
  };
  walk(reg.outer, outerD);
  for (const h of reg.holes) {
    const d = h.map((p) => {
      const v = p[0] * nx + p[1] * nz - c;
      return v < SNAP && v > -SNAP ? 0 : v;
    });
    if (!walk(h, d)) missed[d[0] >= 0 ? 0 : 1].push(h);
  }
  // With the positive side on its left, the line meets an exit first and then the entry where the walk comes back.
  cuts.sort((a, b) => a.u - b.u);
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    if (!cuts[i].exit && cuts[i + 1].exit) [cuts[i], cuts[i + 1]] = [cuts[i + 1], cuts[i]]; // two crossings at one spot
  }
  cuts.forEach((x, i) => {
    x.at = i;
  });
  const outs = [[], []];
  for (const first of chains) {
    if (first.used) continue;
    const loop = [];
    let cur = first;
    while (!cur.used) {
      cur.used = true;
      for (const p of cur.pts) loop.push(p);
      const next = cuts[cur.end.at ^ 1]?.chain;
      if (!next || next.positive !== first.positive) break;
      cur = next;
    }
    const ring = tidy(loop);
    if (usable(ring)) outs[first.positive ? 0 : 1].push({ outer: ring, holes: [], convex: ring.length <= 12 && isConvex(ring) });
  }
  for (const s of [0, 1]) {
    for (const h of missed[s]) {
      const home = outs[s].length === 1 ? outs[s][0] : outs[s].find((r) => contains(r.outer, h[0][0], h[0][1]));
      if (!home) continue;
      home.holes.push(h);
      home.convex = false;
    }
  }
  return outs;
}

/** Split a list of regions; returns [positive parts, negative parts]. */
export function splitAll(regs, ox, oz, nx, nz) {
  const a = [];
  const b = [];
  for (const r of regs) {
    const [p, q] = split(r, ox, oz, nx, nz);
    for (const x of p) a.push(x);
    for (const x of q) b.push(x);
  }
  return [a, b];
}

/** Cut a convex ring (counter-clockwise) out of the regions: { inside, outside }. */
export function carve(regs, ring) {
  const b = boundsOf(ring);
  const inside = [];
  const outside = [];
  for (const r of regs) {
    const q = boundsOf(r.outer);
    if (q.minX >= b.maxX || q.maxX <= b.minX || q.minZ >= b.maxZ || q.maxZ <= b.minZ) {
      outside.push(r);
      continue;
    }
    let rest = [r];
    const cut = [];
    for (let i = 0; i < ring.length && rest.length; i++) {
      const p = ring[i];
      const s = ring[(i + 1) % ring.length];
      const l = Math.hypot(s[0] - p[0], s[1] - p[1]);
      if (l < 1e-9) continue;
      const [keep, off] = splitAll(rest, p[0], p[1], (s[1] - p[1]) / l, -(s[0] - p[0]) / l);
      rest = keep;
      cut.push(...off);
    }
    if (rest.length) {
      inside.push(...rest);
      outside.push(...cut);
    } else outside.push(r); // the ring only passes nearby: leave the region uncut
  }
  return { inside, outside };
}

/** Halve along world grid lines until every piece fits a cell of `size`; leaf(region) receives the pieces. */
export function gridCells(regs, size, leaf) {
  const stack = [...regs];
  while (stack.length) {
    const r = stack.pop();
    const b = boundsOf(r.outer);
    const x0 = Math.floor((b.minX + TOUCH) / size) + 1;
    const x1 = Math.ceil((b.maxX - TOUCH) / size) - 1;
    const z0 = Math.floor((b.minZ + TOUCH) / size) + 1;
    const z1 = Math.ceil((b.maxZ - TOUCH) / size) - 1;
    const nx = x1 - x0 + 1;
    const nz = z1 - z0 + 1;
    if (nx <= 0 && nz <= 0) {
      leaf(r);
      continue;
    }
    const alongX = nx >= nz;
    const at = alongX ? (x0 + ((nx - 1) >> 1)) * size : (z0 + ((nz - 1) >> 1)) * size;
    const [p, q] = alongX ? split(r, at, 0, 1, 0) : split(r, 0, at, 0, 1);
    for (const x of p) stack.push(x);
    for (const x of q) stack.push(x);
  }
}

/**
 * The ring with fewer corners: those within `tol` of the line between two kept ones are dropped (Douglas and Peucker). Corners for which
 * fixed(p) is true stay, and a ring that has no more than two of them left was too thin to be seen. With fewer than two it starts from the
 * two corners that lie farthest apart along x + z or x - z, so a strip never collapses.
 */
export function thin(ring, tol, fixed = () => false) {
  const n = ring.length;
  const keep = Uint8Array.from(ring, (p) => (fixed(p) ? 1 : 0));
  if (keep.reduce((s, k) => s + k, 0) < 2) {
    if (n < 4) return ring;
    const far = (sign) => {
      let [lo, hi] = [0, 0];
      const v = ring.map((p) => p[0] + sign * p[1]);
      for (let i = 1; i < n; i++) {
        if (v[i] < v[lo]) lo = i;
        if (v[i] > v[hi]) hi = i;
      }
      return [lo, hi, v[hi] - v[lo]];
    };
    const [p, q] = [far(1), far(-1)];
    const [lo, hi] = p[2] >= q[2] ? p : q;
    keep[lo] = keep[hi] = 1;
  }
  const stack = [];
  const first = keep.indexOf(1);
  for (let from = first, k = first + 1; k <= first + n; k++) {
    if (!keep[k % n]) continue;
    stack.push([from, k]);
    from = k;
  }
  while (stack.length) {
    const [from, to] = stack.pop();
    const a = ring[from % n];
    const b = ring[to % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let worst = tol;
    let at = -1;
    for (let k = from + 1; k < to; k++) {
      const c = ring[k % n];
      const d = Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / l;
      if (d > worst) [worst, at] = [d, k];
    }
    if (at < 0) continue;
    keep[at % n] = 1;
    stack.push([from, at], [at, to]);
  }
  return ring.filter((_, i) => keep[i]);
}
