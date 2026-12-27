// The Bindusagar island: mapped outline (way/236407512), documented as an island with a shrine reached only by boat
// (F-BIND-003). Edge, floor and parapet are built here; the shrine is not, and there is no causeway, jetty or walkable collider.
import { MeshBuilder, trs } from '../../shared/mesh.js';
import { wallsAlong } from '../../shared/colliders.js';
import { centroid, dedupeRing, insetRing, toCCW } from '../../shared/poly.js';
import { FINISH } from './finishes.js';

const FLOOR = 0.95; // modelled height of the island floor above the water
const WALL = Object.freeze({ thick: 0.25, height: 0.7, merlon: 0.45, gap: 0.35, crest: 0.32 });

export function islandMesh(outline, level, { coarse = false } = {}) {
  const ring = toCCW(dedupeRing(outline));
  const b = new MeshBuilder();
  const floor = level + FLOOR;
  b.use(...FINISH.wall).walls(ring, level - 0.9, floor);
  b.use(...FINISH.island_floor).cap(ring, [], floor);
  const inner = insetRing(ring, WALL.thick);
  if (!inner) return b.build();
  const top = floor + WALL.height;
  b.use(...FINISH.island_wall).walls(ring, floor, top).walls(inner, floor, top, { inward: true });
  b.use(...FINISH.island_band).cap(ring, [inner], top);
  if (coarse) return b.build();
  ring.forEach((a, i) => {
    const c = ring[(i + 1) % ring.length];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const [dx, dz] = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
    const n = Math.floor((l - WALL.gap) / (WALL.merlon + WALL.gap));
    const pitch = l / n;
    // Local x runs along the edge, local z points out of the island.
    b.at(trs(a[0], top, a[1], Math.atan2(-dz, dx)), () => {
      for (let k = 0; k < n; k++) {
        const x = (k + 0.5) * pitch;
        b.use(...FINISH[k % 2 ? 'island_wall' : 'island_band']);
        b.box(x - WALL.merlon / 2, 0, -WALL.thick, x + WALL.merlon / 2, WALL.crest, 0, ['bottom']);
      }
    });
  });
  return b.build();
}

export function islandColliders(outline, level, tag) {
  return wallsAlong(toCCW(dedupeRing(outline)), { r: WALL.thick / 2, y0: level - 0.9, y1: level + FLOOR + WALL.height, tag: `${tag}:island` });
}

/** Where the temple author may stand the island shrine: { center, y, ring }. */
export function islandSlot(outline, level) {
  const ring = toCCW(dedupeRing(outline));
  return { center: centroid(ring), y: level + FLOOR, ring: insetRing(ring, 1.5) ?? ring };
}
