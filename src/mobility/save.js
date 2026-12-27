// Saved games. Only places are stored, never permissions: gait, zone and access are worked out again from the position,
// so an old, edited or half-broken save cannot carry running speed or a vehicle into a precinct.
import { SAVE_SCHEMA } from './constants.js';

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function encode({ tick, world, walker, yaw, pitch, riding, rides, dest }) {
  return {
    schema: SAVE_SCHEMA,
    world: world.meta?.snapshot ?? null, // which data the position belongs to
    tick,
    player: { x: walker.x, y: walker.y, z: walker.z, yaw, pitch },
    riding: riding ? { id: riding.id, dest: dest ?? null } : null,
    rides: rides.map(({ id, x, y, z, yaw: heading }) => ({ id, x, y, z, yaw: heading })),
  };
}

/** A usable plain object, or null when there is no position in it. Unknown fields and newer schemas are tolerated. */
export function decode(saved) {
  const p = saved?.player;
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  const rides = Array.isArray(saved.rides) ? saved.rides : [];
  const dest = saved.riding?.dest;
  return {
    tick: Math.max(0, Math.floor(num(saved.tick))),
    player: { x: p.x, y: num(p.y, null), z: p.z, yaw: num(p.yaw), pitch: num(p.pitch) },
    riding: typeof saved.riding?.id === 'string' ? { id: saved.riding.id, dest: Array.isArray(dest) && dest.length === 2 && dest.every(Number.isFinite) ? dest : null } : null,
    rides: rides.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.x) && Number.isFinite(r.z)).map((r) => ({ id: r.id, x: r.x, y: num(r.y, null), z: r.z, yaw: num(r.yaw) })),
  };
}
