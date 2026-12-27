// Contract section 5 for the props: instances, cable meshes, colliders and lamps of one chunk, all from the same list of items.
import { cyl, prism } from '../shared/colliders.js';
import { MeshBuilder, multiply, rotation, trs } from '../shared/mesh.js';
import { archetypes } from './catalogue.js';
import { ringOf, toWorld } from './frame.js';
import { hang } from './parts.js';
import { placed } from './placed.js';

/**
 * Everything of this module in a chunk: [{ id, archetype, x, y, z, yaw, src }]; src tells whether the position is 'mapped' or 'modelled'. Washing on a
 * wall also has `roll`, the slope of the wall under it.
 */
export const chunkItems = (world, cx, cz) => placed(world).at(cx, cz).items;

// ---- wires --------------------------------------------------------------------------------------------------------------

// [radius near, radius far, sides, segments near, far, tint]
const WIRES = {
  ab: [0.021, 0.034, 4, 9, 4, [120, 120, 124]],
  ht: [0.0075, 0.02, 3, 6, 3, [150, 152, 156]],
  fibre: [0.0085, 0, 3, 8, 0, [110, 110, 116]],
  drop: [0.0085, 0, 3, 6, 0, [120, 118, 122]],
};

function wireMesh(world, cx, cz, lod) {
  const { wires } = placed(world).at(cx, cz);
  const b = new MeshBuilder();
  for (const w of wires) {
    const [r0, r1, sides, n0, n1, tint] = WIRES[w.kind];
    if (lod && !r1) continue;
    b.use('rubber', tint).tube(hang(w.a, w.b, w.sag, lod ? n1 : n0), lod ? r1 : r0, lod ? 3 : sides, { caps: false });
    const [x, y, z] = w.b;
    if (w.roof && !lod) b.use('metal_paint', [150, 152, 150]).tube([[x, w.roof, z], [x, y + 0.08, z]], 0.02, 5);
  }
  return b.vertexCount ? b.build() : null;
}

// ---- contract -------------------------------------------------------------------------------------------------------------

const FAR_ONLY = 450;

export function chunkMeshes(world, cx, cz, lod = 0) {
  const groups = new Map();
  for (const it of chunkItems(world, cx, cz)) {
    const a = archetypes[it.archetype];
    const reach = a.lods.at(-1).maxDist;
    if ((lod === 1 && reach < 150) || (lod === 2 && reach <= FAR_ONLY + 20)) continue;
    if (!groups.has(it.archetype)) groups.set(it.archetype, []);
    const at = trs(it.x, it.y, it.z, it.yaw);
    groups.get(it.archetype).push(it.roll ? multiply(at, rotation(0, 0, 1, it.roll)) : at);
  }
  const instances = [...groups].map(([archetype, list]) => ({ archetype, count: list.length, matrices: Float32Array.from(list.flatMap((m) => Array.from(m))) }));
  const wires = lod < 2 ? wireMesh(world, cx, cz, lod) : null;
  return { meshes: wires ? [wires] : [], instances };
}

const FOOT = 0.25; // colliders reach a little below the ground so that nothing can be stepped under

export function chunkColliders(world, cx, cz) {
  const out = [];
  for (const it of chunkItems(world, cx, cz)) {
    const { solid, cloth = [] } = archetypes[it.archetype];
    for (const s of [...solid, ...cloth]) {
      const tag = `prop:${it.archetype}`;
      if (Array.isArray(s)) {
        const [x0, z0, x1, z1, y0, y1] = s;
        out.push(prism(ringOf(it, [x0, z0, x1, z1]), it.y + (y0 > 0.3 ? y0 : y0 - FOOT), it.y + y1, tag));
      } else {
        const [x, z] = toWorld(it, s.x, s.z);
        out.push(cyl(x, z, s.r, it.y + (s.y0 > 0.3 ? s.y0 : s.y0 - FOOT), it.y + s.y1, tag, Boolean(s.walk)));
      }
    }
  }
  return out;
}

/**
 * Night lights of a chunk: [{ id, x, y, z, kind: 'street' | 'mast' | 'stall', range, power }]. y is the height of the source; range (m) and
 * power (0..1, 1 = high mast) are MODELLED. Double lamps give two entries.
 */
export function lamps(world, cx, cz) {
  const out = [];
  for (const it of chunkItems(world, cx, cz)) {
    const { light } = archetypes[it.archetype];
    if (!light) continue;
    const kind = it.archetype === 'high_mast' ? 'mast' : light[1] < 3 ? 'stall' : 'street';
    const [range, power] = { mast: [38, 1], street: [19, 0.4], stall: [6, 0.1] }[kind];
    for (const [k, z] of (it.archetype === 'lamp_double' ? [light[2], -light[2]] : [light[2]]).entries()) {
      const [x, zz] = toWorld(it, light[0], z);
      out.push({ id: `${it.id}:l${k}`, x, y: it.y + light[1], z: zz, kind, range, power });
    }
  }
  return out;
}

const SMALL_TOWN = 60; // chunks that can be worked out while somebody waits

/**
 * Places in the whole town where people linger at things of this module: keepers of stalls, buyers, talkers (with `partner`), neighbours on
 * benches, at the pump and on tree platforms, as createCrowd({ spots }) of src/people takes them. New objects at every call. A large world for
 * which nothing has been baked (workers/props/tools/place.mjs) has none, because judging all of them takes minutes.
 */
export function spots(world) {
  const town = placed(world);
  const chunks = world.chunks();
  if (!town.baked && chunks.length > SMALL_TOWN) return [];
  return chunks.flatMap(([cx, cz]) => town.at(cx, cz).spots.map((s) => ({ ...s })));
}
