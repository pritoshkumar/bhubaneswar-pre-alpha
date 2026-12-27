// From any place to the walking network: in a straight line when the way is in view, else round the corners over free ground.
import { lineLength } from '../shared/poly.js';
import { concat } from './line.js';
import { createGround, FINE, MAIN, OTHER } from './ground.js';

const BODY = 0.3; // free radius around a walker on the way to the network
export const SLIM = 0.285; // the same in a narrow gap: the walker itself is 0.28
const VIEW = 25; // metres; a walking edge farther away is looked for around the corners, not only in a straight line
const REACH = 90; // metres to the nearest walking edge, as the crow flies, beyond which nothing is looked for
const SQUEEZE = 40; // longest way through gaps hardly wider than the walker
const NEARER = 1; // metres that make a street behind a corner worth more than one in view

/**
 * net = { index, group, main, inMain }: the walking edges and which of them hang together.
 * detour = longest way over open ground to the network; body, cell = free radius and size of the raster on which it is looked for. thorough: a street
 * in view is taken only if none is nearer round the corner, which matters once the trees and stalls beside a street count.
 */
export function createFinder(obstacles, net, { detour = REACH, body = BODY, cell = 0.5, thorough = false } = {}) {
  const kindOf = (e) => (net.inMain(e) ? MAIN : OTHER);
  const rasters = [createGround(obstacles, net.index, body, kindOf, cell), createGround(obstacles, net.index, SLIM, kindOf, FINE)];
  const [ground, gaps] = rasters;
  const standsFor = (p) => new Set(obstacles.hosts(...p)); // a place inside a building stands for the building

  /** Nearest walking edge that can be reached in a straight line. filter(edge) may restrict the search. */
  function seeWalk(p, filter = null, reach = VIEW, ignore = standsFor(p)) {
    for (const r of [reach / 3, reach]) {
      for (const h of net.index.within(...p, r, filter)) {
        if (h.d < 0.05 || obstacles.leaves(p, [h.x, h.z], Math.min(BODY, h.d / 2), ignore)) return { edge: h.item, s: h.s, at: [h.x, h.z], snap: h.d, path: [p, [h.x, h.z]] };
      }
    }
    return null;
  }

  /**
   * The same, and around the corners over free ground when no street is in view close by. group = only this connected part of the
   * network, null for any.
   */
  function meetWalk(p, group = null, filter = null) {
    const ignore = standsFor(p);
    const wanted = (e) => (group === null || net.group[e.a] === group) && (!filter || filter(e));
    const seen = seeWalk(p, wanted, VIEW, ignore);
    if (seen && !thorough) return seen;
    const nearest = net.index.nearest(...p, wanted, seen ? seen.snap : REACH);
    if (!nearest) return seen; // spares a search over open ground that cannot succeed
    if (seen && seen.snap < nearest.d + NEARER) return seen;
    const kinds = group === null ? MAIN | OTHER : group === net.main ? MAIN : OTHER;
    const ends = (q) => net.index.within(...q, 1.5, wanted).find((h) => obstacles.leaves(q, [h.x, h.z], BODY));
    const way = ground.search(p, ignore, seen ? seen.snap : detour, kinds, ends) ?? (ignore.size || seen ? null : gaps.search(p, ignore, SQUEEZE, kinds, ends));
    if (!way) return seen;
    const { item: edge, s, x, z } = way.found;
    const path = straighten(concat([way.path, [[x, z]]]), BODY - 0.05, ignore);
    return { edge, s, at: [x, z], snap: lineLength(path), path };
  }

  // A ride asks for the walk from the same two places up to six times, and a search over open ground is the dearest part of a route.
  const walks = new Map(); // emptied with every new route
  function walkOut(p) {
    const key = p.join();
    if (!walks.has(key)) walks.set(key, meetWalk(p, net.main) ?? meetWalk(p));
    return walks.get(key);
  }

  /** Cuts corners of a walked line where the ground is free. */
  function straighten(pts, r, ignore = null) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; ) {
      // Look twice as far each time, then settle on the farthest point in view between the last success and the first failure.
      let [seen, hidden] = [i + 1, pts.length];
      for (let step = 2; i + step < hidden; step *= 2) {
        if (obstacles.free(pts[i], pts[i + step], r, ignore)) seen = i + step;
        else hidden = i + step;
      }
      while (hidden - seen > 1) {
        const j = (seen + hidden) >> 1;
        if (obstacles.free(pts[i], pts[j], r, ignore)) seen = j;
        else hidden = j;
      }
      out.push(pts[seen]);
      i = seen;
    }
    return out;
  }

  return {
    standsFor,
    seeWalk,
    meetWalk,
    walkOut,
    straighten,
    /** A new route begins. */
    begin: () => walks.clear(),
    /** The obstacles are no longer the same. */
    forget: () => rasters.forEach((g) => g.forget()),
  };
}
