// How a plan is written down: walls, facade parts, bands and instances. plan.js, fronts.js and roof.js decide, draw.js and solids.js read.
//
// surface { e, w, s0, s1, y0, y1, zones: [{ y0, y1, mat, rgb }], holes: [item], foot, head, lod, only, shut }  wall rectangle, w metres out of
//         edge e; shut: one that lies further back than the wall is closed at its sides and above
// item    { part, e, w, s0, s1, y0, y1, seed, opt, look?, lod, only }                                    a facade part on a bay
// ledge   { e, s0, s1, y0, y1, out, mat, rgb, lod, cap }                                                 slab edge, band, beam or pilaster
// fitting { kind, matrix, tint? }                                                                        instance of an archetype
// lod     the coarsest level that still draws it (0 or 1); only: 1 marks stand-ins that replace fine parts at level 1
import { contains } from '../shared/poly.js';
import { hash32 } from '../shared/rng.js';
import { place, reach } from './details/index.js';

/** Does this wall get the treatment of a front? The main side of a house that neighbours shut in on all sides does not. */
export const facing = (p, e) => e.street || (e === p.main && !e.closed);

/** The bay of an item as details/ wants it. */
export const bayOf = ({ e, w = 0, s0, s1, y0, y1 }) => ({ a: place(e, s0, w), b: place(e, s1, w), y0, y1 });

/** Arguments of a facade part for an item. */
export const argsOf = (p, it, lod = 0) => ({ bay: bayOf(it), style: p.b.style, seed: it.seed, look: it.look ?? p.look, lod, ...it.opt });

/** How far a part whose underside is at height y may come forward over the street; 5 cm of headroom are kept for uneven ground. */
export const over = (e, want, y) => reach(e, want, y - e.room.high - 0.05);

export function surface(p, e, s0, s1, y0, y1, finish, { w = 0, foot = 1, head = 1, lod = 1, only, dado, shut = false } = {}) {
  if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return null;
  const line = dado && y0 + dado.h < y1 - 0.1 ? y0 + dado.h : 0;
  const zones = line ? [{ y0, y1: line, mat: dado.mat, rgb: dado.rgb }, { y0: line, y1, mat: finish.mat, rgb: finish.rgb }] : [{ y0, y1, mat: finish.mat, rgb: finish.rgb }];
  const q = { e, w, s0, s1, y0, y1, zones, holes: [], foot, head, lod, only, shut };
  p.surfaces.push(q);
  return q;
}

/** The one hook for facade parts: anything in the part tables of draw.js can be placed on a bay with it. */
export function put(p, part, e, bay, opt = {}, { w = 0, lod = 0, look, seed, only } = {}) {
  const it = { part, e, w, s0: bay.s0, s1: bay.s1, y0: bay.y0, y1: bay.y1, seed: seed ?? hash32(p.b.seed, part, p.items.length), opt, look, lod, only };
  p.items.push(it);
  return it;
}

/** Stretches of [s0, s1] at height y that no neighbour's wall stands against. */
export function bare(e, s0, s1, y) {
  const out = [];
  let at = s0;
  for (const z of e.blind.filter((q) => q.top > y).sort((a, b) => a.s0 - b.s0)) {
    if (z.s0 - at > 0.05) out.push([at, Math.min(z.s0, s1)]);
    at = Math.max(at, z.s1);
  }
  if (s1 - at > 0.05) out.push([at, s1]);
  return out.filter(([a, b]) => b - a > 0.05);
}

/**
 * Slabs, canopies, bands and beams meet at every floor of a wall. In one plane they would flicker, so each kind has a layer of its own: it lies
 * so many times STEP lower than the slab of the floor and stops so much earlier at both ends. Balconies and cornices are layer 0.
 */
export const LAYER = { canopy: 1, course: 2, band: 3, beam: 4, column: 5 };
export const STEP = 0.006;

/** Slab edge, band, beam or pilaster that stands `out` metres proud of the wall. */
export function ledge(p, e, s0, s1, y0, y1, out, { mat, rgb }, lod = 0, { layer = 0, cap = [true, true] } = {}) {
  if (y1 - y0 < 0.01) return;
  const d = layer * STEP;
  for (const [a, b] of bare(e, s0, s1, y1)) if (b - a > 2 * d + 0.02) p.ledges.push({ e, s0: a + d, s1: b - d, y0: y0 - d, y1: y1 - d, out, mat, rgb, lod, cap: [a > s0 || cap[0], b < s1 || cap[1]] });
}

/** One band along several edges; it runs round convex corners where the next edge carries it too and no neighbour stands in the corner. */
export function band(p, edges, y0, y1, out, finish, lod = 0) {
  const has = new Set(edges);
  const turns = (e) => has.has(e) && has.has(e.next) && e.convex && !p.others.some((o) => contains(o.ring, ...place(e, e.len + out, out)));
  // The band before this one closes the corner only if nothing cut it short.
  const closes = (e) => turns(e) && bare(e, 0, e.len + out, y1).at(-1)?.[1] === e.len + out;
  for (const e of edges) ledge(p, e, 0, e.len + (turns(e) ? out : 0), y0, y1, out, finish, lod, { cap: [!closes(e.prev), true] });
}

/** Instance on a wall: its x runs along the wall, y up, z out of it. */
export function hang(p, kind, e, s, y, w = 0, { tint, size = 1 } = {}) {
  const [x, z] = place(e, s, w);
  p.fittings.push({ kind, tint, matrix: [e.u[0] * size, 0, e.u[1] * size, 0, 0, size, 0, 0, e.n[0] * size, 0, e.n[1] * size, 0, x, y, z, 1] });
}
