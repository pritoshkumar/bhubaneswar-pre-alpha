// Turns a temple described in its own frame into a contract section 5 `site`.
// Temple frame: origin at the plan centre on the ground, entrance towards -z, x to the right of someone leaving.
import { MeshBuilder, bearingToDir, orientedBox, trs } from '../deps.js';

/**
 * Where a temple stands. Position, axis and base height come only from world.landmarks[key].
 * centre: 'footprint' (middle of the mapped outline), 'precinct' (middle of the precinct ring) or 'anchor'.
 * maxLength guards against a footprint that is really the whole court.
 */
export function placement(world, key, { centre = 'anchor', maxLength = Infinity } = {}) {
  const lm = world.landmarks?.[key];
  if (!lm) return null;
  let at = lm.anchor;
  const ring = centre === 'footprint' ? lm.footprint : centre === 'precinct' ? lm.precinct?.ring : null;
  if (ring?.length >= 3) {
    const box = orientedBox(ring);
    if (2 * Math.max(box.hu, box.hv) <= maxLength) at = [box.cx, box.cz];
  }
  if (!Number.isFinite(lm.axisDeg)) throw new Error(`landmark ${key}: axisDeg missing`);
  const y = lm.baseY ?? world.terrainAt(...at);
  return { x: at[0], y, z: at[1], yaw: (-lm.axisDeg * Math.PI) / 180, axisDeg: lm.axisDeg };
}

/** Side of a temple (kit numbering) whose outer face looks closest to north. */
export function northSide(axisDeg) {
  const bearing = [180, 90, 0, 270]; // side 0 = behind the entrance direction
  let best = 0;
  bearing.forEach((d, i) => {
    if (bearingToDir(axisDeg + d)[1] < bearingToDir(axisDeg + bearing[best])[1]) best = i;
  });
  return best;
}

/** Move colliders from the temple frame into the world. */
export function placeColliders(list, p) {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  const map = ([x, z]) => [p.x + c * x + s * z, p.z - s * x + c * z];
  return list.map((k) => {
    const out = { ...k };
    if (k.ring) out.ring = k.ring.map(map);
    if (k.a) [out.a, out.b] = [map(k.a), map(k.b)];
    if (k.kind === 'cyl') [out.x, out.z] = map([k.x, k.z]);
    if (k.y0 !== undefined) [out.y0, out.y1] = [k.y0 + p.y, k.y1 + p.y];
    return out;
  });
}

const DISTANCE = [150, 450, Infinity];

/** draw(b, detail, p) and solids(p) work in the temple frame. A world without the landmark yields nothing. */
export function templeSite({ key, landmark = key, bounds, where, draw, solids }) {
  const locate = where ?? ((world) => placement(world, landmark));
  return {
    key,
    landmark,
    bounds,
    lods: DISTANCE.map((maxDist, detail) => ({
      maxDist,
      build: (world) => {
        const p = locate(world);
        if (!p) return [];
        const b = new MeshBuilder();
        b.at(trs(p.x, p.y, p.z, p.yaw), () => draw(b, detail, p));
        return b.triangleCount ? [b.build()] : [];
      },
    })),
    colliders: (world) => {
      const p = locate(world);
      return p ? placeColliders(solids(p), p) : [];
    },
  };
}

export const rect = (x0, z0, x1, z1) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

/** Closed link between two units on the axis, lower and narrower than both, so that no slit is left to look or walk into. */
export function link(b, { w, z0, z1, y0, y1, material, tint }) {
  b.use(material, tint, 0.8).box(-w / 2, y0, z0, w / 2, y1, z1, ['bottom']);
}
