// The coarsest level of the whole town is always in memory, merged into tiles of 4 x 4 chunks. A tile is one draw call as long as
// all of its chunks show that level; chunks that show something finer are cut out of its index buffer with draw groups.
export const TILE = 4;
export const PER_TILE = TILE * TILE;

/** Contract section 5: a chunk has full detail under 150 m, is simplified to 450 m and shows the coarsest level beyond. */
export const CHUNK_NEAR = Object.freeze([150, 450]);

export const tileOf = (cx, cz) => [Math.floor(cx / TILE), Math.floor(cz / TILE)];
export const tileKey = (tx, tz) => `${tx},${tz}`;

/** Position of a chunk inside its tile, 0..15, row by row. */
export const slotInTile = (cx, cz) => (cz - Math.floor(cz / TILE) * TILE) * TILE + (cx - Math.floor(cx / TILE) * TILE);

/** The 16 chunks of a tile in slot order. */
export function chunksOfTile(tx, tz) {
  const out = [];
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) out.push([tx * TILE + i, tz * TILE + j]);
  return out;
}

/** Index of a fading material in the arrays built by materials.js: 0 is the plain one. */
export const fadeIndex = (slot, incoming) => 1 + slot * 2 + (incoming ? 0 : 1);

/**
 * Rewrites `groups` (three.js draw groups, objects are reused through `pool`) for one mesh of a tile.
 * ranges  Uint32Array(32): first index and index count per chunk slot
 * cells   the 16 stream cells of the tile (undefined outside the world)
 */
export function writeGroups(groups, pool, ranges, cells) {
  groups.length = 0;
  let run = null;
  for (let i = 0; i < PER_TILE; i++) {
    const count = ranges[i * 2 + 1];
    const cell = cells[i];
    if (!count || !cell) continue;
    let material = -1;
    if (cell.shown === cell.base) material = cell.t < 1 && cell.slot >= 0 ? fadeIndex(cell.slot, true) : 0;
    else if (cell.from === cell.base && cell.slot >= 0) material = fadeIndex(cell.slot, false);
    if (material < 0) {
      run = null;
      continue;
    }
    const start = ranges[i * 2];
    if (run && run.materialIndex === material && run.start + run.count === start) {
      run.count += count;
      continue;
    }
    run = pool[groups.length] ??= { start: 0, count: 0, materialIndex: 0 };
    run.start = start;
    run.count = count;
    run.materialIndex = material;
    groups.push(run);
  }
  return groups;
}
