// Precinct walls that stand in world.barriers under the name of a landmark (precinct:<key>). Course, height, thickness and gates are the
// data's; only stone and coping are modelled. Openings are left exactly where the data has a gate.
import { closestOnSegment } from '../../shared/poly.js';
import { MeshBuilder } from '../deps.js';
import { addCompoundWall } from '../kit/walls.js';

const LOOK = {
  chitrakarini: { material: 'laterite', tint: [250, 240, 230], coping: 'slanted' }, // same stone as the Lingaraj wall it leans on
  yameswar: { material: 'laterite', tint: [250, 240, 230], coping: 'slanted' }, // [doc] laterite
  shrine_839662021: { material: 'plaster_stained', tint: [232, 214, 178], coping: 'flat' },
};

export function boundary(key) {
  const find = (world) => (world.barriers ?? []).find((k) => k.id === `precinct:${key}`);
  const enclose = (b, world, detail) => {
    const k = find(world);
    if (!k) return [];
    const ground = (x, z) => world.terrainAt(x, z);
    const solids = addCompoundWall(b, { pts: k.closed ? k.pts : tucked(k.pts), closed: k.closed, height: k.height, thickness: k.thickness, gates: k.gates ?? [], y: ground, detail, tag: `precinct:${key}`, ...LOOK[key] });
    return [...solids, ...(k.gates ?? []).flatMap((g) => posts(b, k, g, ground(...g.at), detail, key))];
  };
  return {
    draw: (b, world, detail) => { enclose(b, world, detail); },
    solids: (world) => enclose(new MeshBuilder(), world, 2),
  };
}

/** An open line ends at the face of a neighbour's wall: both ends go a little into that wall, so that no slit stays. */
function tucked(pts, by = 0.3) {
  const beyond = (end, before) => {
    const l = Math.hypot(end[0] - before[0], end[1] - before[1]);
    return [end[0] + ((end[0] - before[0]) / l) * by, end[1] + ((end[1] - before[1]) / l) * by];
  };
  return [beyond(pts[0], pts[1]), ...pts.slice(1, -1), beyond(pts.at(-1), pts.at(-2))];
}

/** Direction of the wall where a gate lies. */
function along({ pts, closed }, [x, z]) {
  let best = { d: Infinity };
  for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) {
    const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
    const { d } = closestOnSegment(x, z, p, q);
    if (d < best.d) best = { d, p, q };
  }
  const l = Math.hypot(best.q[0] - best.p[0], best.q[1] - best.p[1]);
  return [(best.q[0] - best.p[0]) / l, (best.q[1] - best.p[1]) / l];
}

/** Masonry post on each side of an opening, a hand higher than the wall. They stand beside the clear width, not in it. */
function posts(b, k, { at, width }, y, detail, key) {
  const [dx, dz] = along(k, at);
  const r = k.thickness / 2 + 0.07;
  const { material, tint } = LOOK[key];
  return [-1, 1].map((s) => {
    const [x, z] = [at[0] + s * dx * (width / 2 + r), at[1] + s * dz * (width / 2 + r)];
    const ring = (q) => [[-q, q], [q, q], [q, -q], [-q, -q]].map(([u, v]) => [x + u * dx - v * dz, z + u * dz + v * dx]);
    const h = k.height + 0.12;
    b.use(material, tint).prism(ring(r), y - 0.5, y + h, { top: detail > 0 });
    if (!detail) b.prism(ring(r + 0.06), y + h, y + h + 0.12, { bottom: true });
    return { kind: 'prism', ring: ring(r), y0: y - 0.5, y1: y + h + 0.12, tag: `precinct:${key}`, walk: false };
  });
}
