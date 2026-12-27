// The things and wires of one chunk, worked out from the world data. Slow (it asks houses, plants and signs), so src/props/placed.js keeps the
// answers for the published world on disk.
import { chunkBounds } from '../../world/world.js';
import { archetypes } from '../catalogue.js';
import { fixedPlaces, hang, placesAt, washingIn } from './fronts.js';
import { polesIn, wiresIn } from './power.js';
import { choose, placesNear, SPREAD } from './roadside.js';
import { gapBetween, inHouse, remember, ringOf } from './site.js';

const REACH = 18; // no arrangement reaches further into a chunk than this from a house or street outside it

/** Is any of the chunk inside the covered area? */
export function covered(world, cx, cz) {
  const { minX, minZ, maxX, maxZ } = chunkBounds(cx, cz);
  return [[minX + 1, minZ + 1], [maxX - 1, minZ + 1], [maxX - 1, maxZ - 1], [minX + 1, maxZ - 1], [(minX + maxX) / 2, (minZ + maxZ) / 2]].some(([x, z]) => world.inCoverage(x, z));
}

const ring = (it) => ringOf(it, archetypes[it.archetype].size);
const clear = (w, others) => !others.some((it) => Math.hypot(it.x - w.x, it.z - w.z) < 6 && gapBetween(ring(it), ring(w)) < 0.05);

/**
 * Everything of this module that stands in a chunk: [{ archetype, x, y, z, yaw }], and the washing as it is planned, with `wall`. Animals and people
 * are judged by the plan, so none of them moves when a load hangs a little farther along its wall; hungIn() says where.
 */
export function itemsIn(world, cx, cz) {
  return remember(world, `items:${cx},${cz}`, () => {
    if (!covered(world, cx, cz)) return [];
    const b = chunkBounds(cx, cz);
    // Arrangements next door may reach into this chunk; every part belongs to the chunk that it stands in.
    const wide = [b.minX - SPREAD, b.minZ - SPREAD, b.maxX + SPREAD, b.maxZ + SPREAD];
    const houses = world.query('buildings', wide[0] - REACH, wide[1] - REACH, wide[2] + REACH, wide[3] + REACH);
    const all = [...placesNear(world, ...wide), ...houses.flatMap((h) => placesAt(world, h)), ...fixedPlaces(world)];
    const here = (it) => it.x >= b.minX && it.x < b.maxX && it.z >= b.minZ && it.z < b.maxZ;
    const things = [...polesIn(world, b), ...choose(world, all, ...wide).flatMap((c) => c.parts).filter(here)].map(({ archetype, x, y, z, yaw }) => ({ archetype, x, y, z, yaw }));
    return [...things, ...washingIn(world, cx, cz).filter((w) => clear(w, things))];
  });
}

/** The washing of a chunk where it hangs: [{ archetype, x, y, z, yaw, roll }] */
export function hungIn(world, cx, cz) {
  const all = itemsIn(world, cx, cz);
  const things = all.filter((it) => !it.wall);
  return hang(world, cx, cz, all.filter((it) => it.wall), (w, hung) => !inHouse(world, ring(w)) && clear(w, [...things, ...hung]));
}

/** Wires that start in a chunk: [{ kind, a, b, sag, roof }]; roof = height of the roof edge that a pipe stands on, or null. */
export const wiresOut = (world, cx, cz) => (covered(world, cx, cz) ? wiresIn(world, chunkBounds(cx, cz)).map(({ kind, a, b, sag, pipe }) => ({ kind, a, b, sag, roof: pipe?.y0 ?? null })) : []);
