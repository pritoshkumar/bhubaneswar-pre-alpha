// Finished public boards on disk, so that no worker has to place them again.
// The key covers the world data. Code cannot be checked at run time: tests/signs/placements.test.mjs compares with a fresh run.

const FORMAT = 1;
const cell = new Float64Array(1);
const bits = new Uint32Array(cell.buffer);
const LAYERS = ['terrain', 'streets', 'ground', 'buildings', 'water', 'green', 'barriers', 'pois', 'landmarks', 'zones'];

/**
 * Fingerprint of every value in the world data (64 bits, not cryptographic). World v1 (6.6 MB of JSON) takes 60 to 120 ms in Node.
 * Of the meta data only the frame counts: a new sentence about the accuracy must not make finished places worthless.
 */
export function worldKey(world) {
  let [a, b] = [0x811c9dc5, 0x9e3779b9];
  const add = (v) => {
    a = Math.imul(a ^ v, 0x01000193);
    a ^= a >>> 15;
    b = Math.imul(b ^ v, 0x85ebca6b);
    b ^= b >>> 13;
  };
  const text = (s) => {
    add(s.length);
    for (let i = 0; i < s.length; i++) add(s.charCodeAt(i));
  };
  const walk = (v) => {
    if (typeof v === 'number') {
      cell[0] = v;
      add(1);
      add(bits[0]);
      add(bits[1]);
    } else if (typeof v === 'string') {
      add(2);
      text(v);
    } else if (Array.isArray(v)) {
      add(3);
      add(v.length);
      for (const item of v) walk(item);
    } else if (v && typeof v === 'object') {
      add(4);
      for (const k of Object.keys(v)) {
        text(k);
        walk(v[k]);
      }
      add(5);
    } else add(v === true ? 6 : v === false ? 7 : 8);
  };
  const { origin, bounds, coverage, chunkSize } = world.meta;
  for (const part of [origin, bounds, coverage, chunkSize]) walk(part);
  for (const layer of LAYERS) walk(world[layer]);
  return [a, b].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

const keys = new WeakMap();

/** The same for a world that does not change any more, worked out once per thread. */
export function keyOf(world) {
  if (!keys.has(world)) keys.set(world, worldKey(world));
  return keys.get(world);
}

/** { signs, skipped } of publicSigns -> content of placements.json */
export const packPlacements = (world, { signs, skipped }) => ({ format: FORMAT, world: worldKey(world), version: world.meta.version ?? null, signs, skipped });

/** The baked boards if they were made for exactly this world, else null. */
export const placementsFor = (world, baked) => (baked?.format === FORMAT && baked.world === keyOf(world) ? { signs: baked.signs, skipped: baked.skipped } : null);
