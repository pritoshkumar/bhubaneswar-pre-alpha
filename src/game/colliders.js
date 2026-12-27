// Keeps the colliders around the player loaded while chunks stream in and out.
//
// source.chunk(cx, cz) and source.site(key) return Collider[] or a promise of one. In Node they are computed on the
// spot; in the browser the renderer's worker pool computes them, so this never costs time on the main thread.
import { chunkBounds, chunkKey, chunkOf } from '../world/world.js';

const NEAR = 2; // chunks around the player that must be present before anybody moves (at least 128 m)
const FAR = 3; // chunks requested in advance
const KEEP = 5; // chunks kept before they are dropped
const SITE_REACH = 160; // metres from a landmark's bounds at which its colliders are needed

export function directSource(world, content) {
  return {
    chunk: (cx, cz) => content.chunkModules.flatMap((m) => m.chunkColliders(world, cx, cz)),
    site: (key) => content.sites.find((s) => s.key === key).colliders(world),
  };
}

const gap = (b, x, z) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));

export function createColliderStream({ world, content, collision, source = directSource(world, content) }) {
  const { minX, minZ, maxX, maxZ } = world.meta.bounds;
  const [loX, loZ] = chunkOf(minX, minZ);
  const [hiX, hiZ] = chunkOf(maxX - 1e-6, maxZ - 1e-6);
  const have = new Map(); // batch name -> its colliders, which are in the collision world
  const wanted = new Map(); // batch name -> promise
  let failure = null;
  let centre = null;

  const ring = (x, z, r) => {
    const [cx, cz] = chunkOf(x, z);
    const out = [];
    for (let j = Math.max(loZ, cz - r); j <= Math.min(hiZ, cz + r); j++) for (let i = Math.max(loX, cx - r); i <= Math.min(hiX, cx + r); i++) out.push({ name: `chunk:${chunkKey(i, j)}`, get: () => source.chunk(i, j) });
    return out;
  };
  const sites = (x, z, reach) => content.sites.filter((s) => gap(s.bounds, x, z) <= reach).map((s) => ({ name: `site:${s.key}`, get: () => source.site(s.key) }));

  function fetch(batch) {
    if (have.has(batch.name)) return null;
    if (wanted.has(batch.name)) return wanted.get(batch.name);
    const accept = (colliders) => {
      collision.add(batch.name, colliders);
      have.set(batch.name, colliders);
      wanted.delete(batch.name);
    };
    const result = batch.get();
    if (!(result instanceof Promise)) {
      accept(result);
      return null;
    }
    const pending = result.then(accept, (error) => {
      failure = new Error(`colliders of ${batch.name} failed: ${error.message}`, { cause: error });
      throw failure;
    });
    pending.catch(() => {}); // reported by update() or prepare()
    wanted.set(batch.name, pending);
    return pending;
  }

  /** Is everything solid at (x, z) and in the chunks around it loaded? */
  function has(x, z) {
    const [cx, cz] = chunkOf(x, z);
    for (let j = Math.max(loZ, cz - 1); j <= Math.min(hiZ, cz + 1); j++) for (let i = Math.max(loX, cx - 1); i <= Math.min(hiX, cx + 1); i++) if (!have.has(`chunk:${chunkKey(i, j)}`)) return false;
    return content.sites.every((s) => gap(s.bounds, x, z) > 8 || have.has(`site:${s.key}`));
  }

  /** What stands in a chunk: Collider[], or null while it is not loaded. */
  const solids = (cx, cz) => have.get(`chunk:${chunkKey(cx, cz)}`) ?? null;

  /** Resolves when everything around these points is loaded. */
  async function prepare(points) {
    await Promise.all(points.flatMap(([x, z]) => [...ring(x, z, NEAR), ...sites(x, z, SITE_REACH)]).map(fetch));
  }

  /** Called every step. Returns true when it is safe to move around (x, z). */
  function update(x, z) {
    if (failure) throw failure;
    const [cx, cz] = chunkOf(x, z);
    if (centre && centre[0] === cx && centre[1] === cz && !wanted.size) return true;
    if (!centre || centre[0] !== cx || centre[1] !== cz) {
      centre = [cx, cz];
      for (const b of [...ring(x, z, FAR), ...sites(x, z, SITE_REACH)]) fetch(b);
      for (const name of have.keys()) {
        if (name.startsWith('chunk:')) {
          const [i, j] = name.slice(6).split(',').map(Number);
          if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) <= KEEP) continue;
        } else if (gap(content.sites.find((s) => s.key === name.slice(5)).bounds, x, z) <= SITE_REACH * 2) continue;
        collision.remove(name);
        have.delete(name);
      }
    }
    return [...ring(x, z, NEAR), ...sites(x, z, SITE_REACH / 2)].every((b) => have.has(b.name));
  }

  return { prepare, update, has, loaded: () => [...have.keys()], solids, bounds: chunkBounds };
}
