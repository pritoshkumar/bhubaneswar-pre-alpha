// The ground around the feet of the player as a plane, for the splashes of the rain. Pure, no three.js.

const EYE_HEIGHT = 1.6; // of somebody who walks; on the vehicles of src/mobility the eye is up to 0.25 m lower
const ARM = 4; // metres to each side over which the slope is measured

/**
 * const footing = createFooting(world);     world: null if nothing is known about the ground
 * footing(x, y, z)                          of the eye -> [height of the ground below it, slope along x, slope along z], always the same array
 */
export function createFooting(world) {
  const plane = [0, 0, 0];
  const at = { x: Infinity, z: Infinity, y: 0, slopeX: 0, slopeZ: 0 };
  return (x, eye, z) => {
    const feet = eye - EYE_HEIGHT;
    if (world && Math.abs(x - at.x) + Math.abs(z - at.z) > 0.3) {
      at.x = x;
      at.z = z;
      at.y = world.groundAt(x, z).y;
      at.slopeX = (world.terrainAt(x + ARM, z) - world.terrainAt(x - ARM, z)) / (2 * ARM);
      at.slopeZ = (world.terrainAt(x, z + ARM) - world.terrainAt(x, z - ARM)) / (2 * ARM);
    }
    // On steps, platforms and roofs the feet know better than the map of the ground.
    const street = world && feet - at.y < 0.12 && feet - at.y > -0.35;
    plane[0] = street ? at.y : feet;
    plane[1] = street ? at.slopeX : 0;
    plane[2] = street ? at.slopeZ : 0;
    return plane;
  };
}
