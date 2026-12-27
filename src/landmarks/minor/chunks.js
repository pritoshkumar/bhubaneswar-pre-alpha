// Neighbourhood temples as part of the ordinary chunks: one merged mesh per chunk, no draw call of their own.
import { trs } from '../deps.js';
import { placeColliders } from '../kit/site.js';
import { CATALOG } from './catalog.js';
import { PieceBuilder } from './fast.js';
import { standing } from './orient.js';
import { drawPlan, solidsOf } from './plans.js';

const CHUNK = 64;

/** Height of the ground in the frame of a placement: ground(x, z) above or below its base. */
export const groundUnder = (world, p) => {
  const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
  return (x, z) => world.terrainAt(p.x + c * x + s * z, p.z - s * x + c * z) - p.y;
};

/** Placed plan of one catalogue entry: { key, p, units } or null when this world does not have the point. */
export function placed(world, key) {
  const entry = CATALOG[key];
  const p = entry && standing(world, key, { centre: entry.centre ?? 'anchor', maxLength: 30 });
  return p ? { key, p, units: entry.units(groundUnder(world, p)) } : null;
}

// Which shrines stand in a chunk depends on the world only, so it is worked out once per world.
const homes = new WeakMap();
function inChunk(world, cx, cz) {
  if (!homes.has(world)) {
    const map = new Map();
    for (const key of Object.keys(CATALOG)) {
      const lm = world.landmarks?.[key];
      if (!lm) continue;
      const id = `${Math.floor(lm.anchor[0] / CHUNK)},${Math.floor(lm.anchor[1] / CHUNK)}`;
      map.set(id, [...(map.get(id) ?? []), key]);
    }
    homes.set(world, map);
  }
  return homes.get(world).get(`${cx},${cz}`) ?? [];
}

export function chunkMeshes(world, cx, cz, lod) {
  const keys = inChunk(world, cx, cz);
  if (!keys.length) return { meshes: [], instances: [] };
  const b = new PieceBuilder();
  for (const key of keys) {
    const { p, units } = placed(world, key);
    b.at(trs(p.x, p.y, p.z, p.yaw), () => drawPlan(b, lod, units));
  }
  return { meshes: [b.build()], instances: [] };
}

export const chunkColliders = (world, cx, cz) => inChunk(world, cx, cz).flatMap((key) => shrineSolids(world, key));

/** Colliders of one shrine in world coordinates. */
export function shrineSolids(world, key) {
  const s = placed(world, key);
  return s ? placeColliders(solidsOf(s.units, key), s.p) : [];
}
