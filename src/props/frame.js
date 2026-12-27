// From the frame of a thing at p = { x, z, yaw } to the world.
export const toWorld = (p, lx, lz) => {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
};
/** Counter-clockwise ring of a local rectangle [x0, z0, x1, z1] at p = { x, z, yaw }. */
export const ringOf = (p, [x0, z0, x1, z1]) => [toWorld(p, x0, z1), toWorld(p, x1, z1), toWorld(p, x1, z0), toWorld(p, x0, z0)];
/** Yaw at which a prop turns its street side (-z) towards direction (dx, dz). */
export const facing = (dx, dz) => Math.atan2(-dx, -dz);
