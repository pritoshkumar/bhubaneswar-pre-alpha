// What src/arch builds into its fronts and src/ground beside the paving, as far as things in the street have to respect it. The only file that
// knows how those modules plan.
import { plotGates, plotWalls } from '../../arch/index.js';
import { planOf } from '../../arch/plan.js';
import { drawPlots, plotSolids, plotsOf } from '../../arch/plots.js';
import { solidsOf } from '../../arch/solids.js';
import { DRAIN_WIDTH } from '../../ground/edges.js';
import { streetsOf } from '../../ground/streets.js';
import { colliderBounds } from '../../shared/colliders.js';
import { outwardNormal } from '../../shared/poly.js';
import { remember } from './site.js';

const WAYS_IN = new Set(['door', 'shopFront', 'verandah']);
const LOW = 1.3; // parts that begin higher than this above the street belong to upper floors
const APPROACH = 2; // metres in front of a door, shop or yard gate that stay free ...
const BEHIND = 1.6; // ... and inside a yard gate

/**
 * { openings: [{ i, s0, s1 }] stretches of ring segment i with a door, shop or veranda at street level,
 *   approaches: [ring] free ground wanted in front of them, solids: [collider] steps, benches, posts, plinths outside the walls, tulsi,
 *   walls: [collider] the house itself up to the top of its parapet, which is higher than the height of the map }
 */
export function houseFront(world, b) {
  return remember(world, `house:${b.id}`, () => {
    const p = planOf(world, b);
    const openings = [];
    const approaches = [];
    for (const it of p.items) {
      if (!WAYS_IN.has(it.part) || it.y0 > b.baseY + LOW) continue;
      const i = it.e.i;
      const [a, c] = [b.ring[i], b.ring[(i + 1) % b.ring.length]];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const u = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
      const n = outwardNormal(a, c);
      openings.push({ i, s0: it.s0, s1: it.s1 });
      const at = (s, out) => [a[0] + u[0] * s + n[0] * out, a[1] + u[1] * s + n[1] * out];
      const [s0, s1] = [it.s0 - 0.15, it.s1 + 0.15];
      approaches.push([at(s0, 0.02), at(s1, 0.02), at(s1, APPROACH), at(s0, APPROACH)]);
    }
    const tag = `building:${b.id}`;
    const [walls, solids] = [[], []];
    for (const s of solidsOf(p)) (s.tag === tag ? walls : solids).push(s);
    return { openings, approaches, solids, walls, tulsi: solids.some((s) => s.tag.endsWith(':tulsi')) };
  });
}

/**
 * Yards of a chunk: { walls: [{ a, b, r, minX, minZ, maxX, maxZ }] with r = half thickness,
 * gates: [{ a, b, ring }] openings and the free ground wanted on both sides of them, solids: [{ c, box }] what a walker bumps into }.
 * The half thickness covers copings and piers, the solids are a little thinner.
 */
export function yardsOf(world, cx, cz) {
  return remember(world, `yards:${cx},${cz}`, () => ({
    walls: plotWalls(world, cx, cz).map(({ a, b, half: r }) => ({
      a, b, r, minX: Math.min(a[0], b[0]) - r, minZ: Math.min(a[1], b[1]) - r, maxX: Math.max(a[0], b[0]) + r, maxZ: Math.max(a[1], b[1]) + r,
    })),
    gates: plotGates(world, cx, cz).map(({ a, b, out }) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const at = (s, o) => [a[0] + u[0] * s + out[0] * o, a[1] + u[1] * s + out[1] * o];
      return { a, b, ring: [at(-0.2, -BEHIND), at(l + 0.2, -BEHIND), at(l + 0.2, APPROACH), at(-0.2, APPROACH)] };
    }),
    solids: plotSolids(plotsOf(world, cx, cz)).map((c) => ({ c, box: colliderBounds(c) })),
  }));
}

const MASONRY = new Set(['plaster', 'brick', 'jali', 'laterite']);

/** Heights of the masonry yard walls of a chunk as they are drawn, coping included, above points [x, z]; null where there is none. */
export function wallTops(world, cx, cz, points) {
  const tops = points.map(() => null);
  const { positions: P, indices: I } = drawPlots(plotsOf(world, cx, cz).filter((w) => MASONRY.has(w.kind)), 0);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const [bx, bz, qx, qz] = [P[b] - P[a], P[b + 2] - P[a + 2], P[c] - P[a], P[c + 2] - P[a + 2]];
    const area = bx * qz - qx * bz;
    if (Math.abs(area) < 1e-7) continue; // an upright face
    points.forEach(([x, z], i) => {
      const [dx, dz] = [x - P[a], z - P[a + 2]];
      const [u, v] = [(dx * qz - qx * dz) / area, (bx * dz - dx * bz) / area];
      if (u < 0 || v < 0 || u + v > 1) return;
      tops[i] = Math.max(tops[i] ?? -Infinity, P[a + 1] + (P[b + 1] - P[a + 1]) * u + (P[c + 1] - P[a + 1]) * v);
    });
  }
  return tops;
}

export const STATION = 0.04; // metres of a yard wall that are read as one
const COPING = 0.04; // what stands farther out of a wall than this is no coping, but a pier, a gate post or another wall ...
const BESIDE = 0.2; // ... up to here

/** The part of a polygon of points [along, up, across] that lies between two values of coordinate k. */
const slice = (poly, k, lo, hi) => [[lo, 1], [hi, -1]].reduce((ring, [v, sign]) => ring.flatMap((a, i) => {
  const b = ring[(i + 1) % ring.length];
  const [da, db] = [(a[k] - v) * sign, (b[k] - v) * sign];
  return [...(da >= 0 ? [a] : []), ...(da * db < 0 ? [a.map((c, j) => c + ((b[j] - c) * da) / (da - db))] : [])];
}), poly);

/**
 * The yard walls of a chunk as they are drawn, with their piers, posts, glass and iron points, read along lines { x, z, u, half }: from the middle of
 * a wall that is 2 * half thick `reach` metres both ways along u. For each line a function (from, to) -> the stations in between, in metres along
 * it: [{ s, top, beside }], top = highest point on the wall, beside = highest point of what stands out of its faces, -Infinity where nothing is.
 */
export function readWalls(world, cx, cz, lines, reach) {
  const { positions: P, indices: I } = drawPlots(plotsOf(world, cx, cz), 0);
  const n = Math.ceil(reach / STATION);
  return lines.map(({ x, z, u, half }) => {
    const row = Array.from({ length: 2 * n + 1 }, (_, i) => ({ s: (i - n) * STATION, top: -Infinity, beside: -Infinity }));
    for (let t = 0; t < I.length; t += 3) {
      const corners = [0, 1, 2].map((k) => {
        const [dx, y, dz] = [P[I[t + k] * 3] - x, P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2] - z];
        return [dx * u[0] + dz * u[1], y, dz * u[0] - dx * u[1]];
      });
      if (corners.every((p) => p[0] > reach) || corners.every((p) => p[0] < -reach)) continue;
      const face = slice(corners, 2, -half - BESIDE, half + BESIDE);
      if (!face.length) continue;
      const ends = face.map((p) => Math.round(p[0] / STATION));
      for (let k = Math.max(-n, Math.min(...ends)); k <= Math.min(n, Math.max(...ends)); k++) {
        const part = slice(face, 0, (k - 0.5) * STATION, (k + 0.5) * STATION);
        const out = part.some((p) => Math.abs(p[2]) > half + COPING);
        const on = slice(part, 2, -half - COPING, half + COPING);
        const at = row[k + n];
        at.top = Math.max(at.top, ...on.map((p) => p[1]));
        if (out) at.beside = Math.max(at.beside, ...part.map((p) => p[1]));
      }
    }
    return (from, to) => row.slice(Math.round(from / STATION) + n, Math.round(to / STATION) + n + 1);
  });
}

/** Width of the open drain between the paving of a street and the verge on one side (+1 = left), 0 where there is none. */
export const drainBeside = (world, e, side) => (streetsOf(world).frames[e.id].drains[side] ? DRAIN_WIDTH : 0);
