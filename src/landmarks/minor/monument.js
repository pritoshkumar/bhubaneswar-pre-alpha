// A named monument as a contract section 5 site. Mesh and colliders both come from one plan (plans.js), so they cannot disagree.
import { trs } from '../deps.js';
import { placeColliders } from '../kit/site.js';
import { groundUnder } from './chunks.js';
import { PieceBuilder } from './fast.js';
import { standing } from './orient.js';
import { drawPlan, solidsOf } from './plans.js';

const DISTANCE = [150, 450, Infinity];

/**
 * plan(ground, world, p) returns the units; ground(x, z) is the height of the terrain in the temple frame, p the placement.
 * where: options of placement() in the kit, or a function world -> placement for monuments without a landmark of their own.
 * reachable: false for a monument nobody may get to: then no surface of it can be walked on.
 * court: { draw(b, world, detail), solids(world) } in world coordinates, for the wall of the precinct (boundary.js).
 */
export function monument({ key, landmark = key, bounds, where, plan, court, reachable = true }) {
  const locate = typeof where === 'function' ? where : (world) => standing(world, landmark, where);
  const units = (world, p) => plan(groundUnder(world, p), world, p);
  return {
    key,
    landmark,
    bounds,
    lods: DISTANCE.map((maxDist, detail) => ({
      maxDist,
      build(world) {
        const p = locate(world);
        if (!p) return [];
        const b = new PieceBuilder();
        b.at(trs(p.x, p.y, p.z, p.yaw), () => drawPlan(b, detail, units(world, p)));
        court?.draw(b, world, detail);
        return b.triangleCount ? [b.build()] : [];
      },
    })),
    /** Units of the plan in the temple frame and the placement, for tests and measurements. */
    debug(world) {
      const p = locate(world);
      return { p, plan: p ? units(world, p) : [] };
    },
    colliders(world) {
      const p = locate(world);
      if (!p) return [];
      const solids = placeColliders(solidsOf(units(world, p), key), p);
      return [...(reachable ? solids : solids.map((k) => ({ ...k, walk: false }))), ...(court?.solids(world) ?? [])];
    },
  };
}
