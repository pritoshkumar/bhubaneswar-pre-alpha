// Ordinary buildings of the Old Town: houses, shops, small institutions and the walls of their plots, from footprint to mesh.
// Outlines come from the map; heights are modelled in the world data; everything else here is modelled too.
import { mergeMeshes } from '../shared/mesh.js';
import { edgeFrame, place, shopFrontLayout } from './details/index.js';
import { drawPlan } from './draw.js';
import { argsOf, bayOf } from './lay.js';
import { plansOf } from './plan.js';
import { drawPlots, hedgeLeaves, plotSolids, plotsOf, postSolids } from './plots.js';
import { solidsOf } from './solids.js';

export { archetypes } from './archetypes.js';
export { plotGates, plotWalls } from './plots.js';

const mine = (world, cx, cz) => world.inChunk('buildings', cx, cz).filter((b) => !b.landmark);

/** Everything on one outline without its instances (tanks, bars, lamps...), for tests and for looking at it alone. */
export const buildBuilding = (world, building, lod) => mergeMeshes(plansOf(world, building).flatMap((p) => drawPlan(p, lod)));

export function chunkMeshes(world, cx, cz, lod) {
  const plans = mine(world, cx, cz).flatMap((b) => plansOf(world, b));
  const meshes = plans.flatMap((p) => drawPlan(p, lod));
  const plots = lod < 2 ? plotsOf(world, cx, cz) : []; // a wall of eye height is a pixel or two beyond 450 m
  if (plots.length) meshes.push(drawPlots(plots, lod));
  if (!meshes.length) return { meshes: [], instances: [] };
  const fittings = plans.flatMap((p) => p.fittings);
  return { meshes: [mergeMeshes(meshes)], instances: [batches([...fittings, ...hedgeLeaves(plots)], null), batches(fittings, FAR_FITTINGS), []][lod] };
}

export function chunkColliders(world, cx, cz) {
  const plots = plotsOf(world, cx, cz);
  return [...mine(world, cx, cz).flatMap((b) => plansOf(world, b)).flatMap(solidsOf), ...plotSolids(plots), ...postSolids(plots)];
}

const FAR_FITTINGS = new Set(['tank']); // tanks make the skyline; the rest is too small to see from 150 m

/** One batch of instances per archetype. */
function batches(fittings, only) {
  const byKind = new Map();
  for (const f of fittings) {
    if (only && !only.has(f.kind)) continue;
    if (!byKind.has(f.kind)) byKind.set(f.kind, []);
    byKind.get(f.kind).push(f);
  }
  return [...byKind].map(([kind, list]) => {
    const batch = { archetype: `arch_${kind}`, count: list.length, matrices: new Float32Array(list.length * 16) };
    list.forEach((f, i) => batch.matrices.set(f.matrix, i * 16));
    if (list.some((f) => f.tint)) {
      batch.tints = new Uint8Array(list.length * 3).fill(255);
      list.forEach((f, i) => f.tint && batch.tints.set(f.tint, i * 3));
    }
    return batch;
  });
}

/**
 * Free places for sign boards (contract section 5): the band over every shop. The centre lies on the wall surface, the normal points
 * to the street. Nothing else of the building stands in the rectangle.
 */
export function signSlots(world, building) {
  const shops = plansOf(world, building).flatMap((p) => p.items.filter((it) => it.part === 'shopFront').map((it) => ({ p, it })));
  return shops.flatMap(({ p, it }, k) => {
    const v = shopFrontLayout(argsOf(p, it));
    const y0 = v.head + (v.awning ? 0.18 : 0.08);
    const blocked = p.balconies.some((q) => q.e === it.e && q.k === 1 && q.s0 < it.s1 && q.s1 > it.s0);
    const y1 = Math.min(y0 + 0.95, it.signTop, blocked ? it.y1 - 0.4 : Infinity);
    const width = v.L - 1.2 * v.jamb;
    if (y1 - y0 < 0.3 || width < 0.8) return [];
    const f = edgeFrame([bayOf(it).a, bayOf(it).b], 0);
    const [x, z] = place(f, v.L / 2, 0);
    return [{ id: `${building.id}:shop${k}`, kind: 'fascia', center: [x, (y0 + y1) / 2, z], normal: [f.n[0], 0, f.n[1]], width, height: y1 - y0 }];
  });
}
