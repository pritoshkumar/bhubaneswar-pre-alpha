// What stands where: colliders of static content, asked by area. Every chunk and every landmark is built once per world.
import { chunkOf } from '../world/world.js';
import { colliderBounds } from './colliders.js';

const wrap = (list) => list.map((collider) => ({ collider, box: colliderBounds(collider) }));
const meets = (b, minX, minZ, maxX, maxZ) => b.minX <= maxX && b.maxX >= minX && b.minZ <= maxZ && b.maxZ >= minZ;

/**
 * chunkColliders: [(world, cx, cz) => Collider[]]   sites: [{ key, bounds, colliders(world) }]
 * Returns obstacles(world, minX, minZ, maxX, maxZ) -> Collider[] whose bounds meet the box.
 */
export function createObstacles({ chunkColliders = [], sites = [] }) {
  const cache = new WeakMap();
  const once = (map, key, make) => {
    if (!map.has(key)) map.set(key, wrap(make()));
    return map.get(key);
  };
  return (world, ...area) => {
    if (!cache.has(world)) cache.set(world, new Map());
    const built = cache.get(world);
    const found = new Set(); // a thing on a chunk border may be reported by both chunks
    const take = (list) => {
      for (const { collider, box } of list) if (meets(box, ...area)) found.add(collider);
    };
    const [x0, z0] = chunkOf(area[0], area[1]);
    const [x1, z1] = chunkOf(area[2], area[3]);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) take(once(built, `${cx},${cz}`, () => chunkColliders.flatMap((get) => get(world, cx, cz))));
    for (const s of sites) if (meets(s.bounds, ...area)) take(once(built, s.key, () => s.colliders(world)));
    return [...found];
  };
}
