// Subsidiary shrines in the court of Lingaraj. Their existence is documented (F-LING-015), their positions are not, so this
// module invents none: it builds only entries of landmarks.lingaraj.precinct.structures that the reviewer has released.
// Without such entries the court stays empty. Shape, type and height of each shrine are modelled from its outline alone.
import { MeshBuilder, contains, makeRng, orientedBox, prism, trs } from '../deps.js';
import { addSmallShrine } from '../kit/index.js';
import { rect, placeColliders } from '../kit/site.js';

const MIN_SIDE = 0.8;

/** Released outlines as { p: placement, width, depth, height, type, seed }, doors on the side nearest to the temple's own axis. */
export function shrines(world) {
  const lm = world.landmarks?.lingaraj;
  const out = [];
  for (const [i, s] of (lm?.precinct?.structures ?? []).entries()) {
    if (s.status !== 'released') continue;
    const box = orientedBox(s.ring);
    if (2 * Math.min(box.hu, box.hv) < MIN_SIDE) continue;
    if (lm.footprint && contains(lm.footprint, box.cx, box.cz)) continue; // the main row is drawn by temple.js
    const bearing = (Math.atan2(box.u[0], -box.u[1]) * 180) / Math.PI;
    const quarter = Math.round((lm.axisDeg - bearing) / 90);
    const axisDeg = bearing + 90 * quarter;
    // Facing along u (even number of quarter turns) the depth is the u extent. Slightly smaller, for the mouldings.
    const [along, across] = quarter % 2 ? [box.hv, box.hu] : [box.hu, box.hv];
    const [width, depth] = [2 * across * 0.94, 2 * along * 0.94];
    const size = Math.min(width, depth);
    const rng = makeRng('lingaraj-court', Math.round(box.cx * 10), Math.round(box.cz * 10));
    const type = Math.max(width, depth) > 1.4 * size || rng.chance(0.3) ? 'pidha' : 'rekha';
    const height = Math.min(13, size * (type === 'rekha' ? rng.range(2, 2.4) : rng.range(1.15, 1.35)));
    out.push({ p: { x: box.cx, y: lm.baseY, z: box.cz, yaw: (-axisDeg * Math.PI) / 180 }, width, depth, height, type, seed: i + 1, id: i });
  }
  return out;
}

export const courtSite = (bounds) => ({
  key: 'lingaraj:court',
  landmark: 'lingaraj',
  bounds,
  lods: [150, 450, Infinity].map((maxDist, detail) => ({
    maxDist,
    build: (world) => {
      const list = shrines(world);
      if (!list.length) return [];
      const b = new MeshBuilder();
      for (const { p, id: _, ...shape } of list) b.at(trs(p.x, p.y, p.z, p.yaw), () => addSmallShrine(b, { ...shape, detail, mass: detail === 2 }));
      return [b.build()];
    },
  })),
  colliders: (world) => shrines(world).flatMap(({ p, width, depth, height }) => placeColliders([prism(rect(-width / 2, -depth / 2, width / 2, depth / 2), -0.5, height * 0.8, 'lingaraj:court_shrine')], p)),
});
