const CHUNK = 64; // contract section 2

/** Placements by the chunk their centre lies in. */
export function chunkIndex(signs) {
  const map = new Map();
  for (const s of signs) {
    const key = `${Math.floor(s.center[0] / CHUNK)},${Math.floor(s.center[2] / CHUNK)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  }
  return map;
}
