// Drawing only. The geodata pipeline lays a 'plaza' over the Bindusagar island, at the height of the terrain; the tank module
// builds the island's floor 1.25 m lower, so the paving and the soil under it would hide the floor, its parapet and the foot of the
// shrine. These three pieces are left out of the picture, and nothing else: they stay in the map, in groundAt() and in collision.
// A piece is left out only while it is exactly as listed and still lies on the mapped island ring of the tank.
import { closestOnRing, contains } from '../shared/poly.js';

const TANK = 'relation/3181287';
const NEAR = 0.01; // metres a corner may lie outside the ring: the data round the two outlines each on their own

const PIECES = new Set([
  [[-6, -2], [[-320, -105.48], [-320.19, -105.03], [-320, -104.95]]],
  [[-5, -3], [[-308.12, -128], [-310.08, -128.82], [-310.43, -128]]],
  [[-5, -2], [[-310.43, -128], [-320, -105.48], [-320, -104.95], [-295.63, -94.73], [-285.54, -118.53], [-308.12, -128]]],
].map(([c, outer]) => JSON.stringify([c, outer])));

function onIsland(ring, g) {
  if (g.kind !== 'plaza' || g.mat !== 'stone_paving' || g.holes?.length) return false;
  if (!PIECES.has(JSON.stringify([g.c, g.outer]))) return false;
  return g.outer.every(([x, z]) => contains(ring, x, z) || closestOnRing(ring, x, z).d <= NEAR);
}

/** The ground polygons of a chunk that are drawn. */
export function drawnGround(world, polygons) {
  const holes = world.water.find((w) => w.id === TANK)?.holes;
  return holes?.length === 1 ? polygons.filter((g) => !onIsland(holes[0], g)) : polygons;
}
