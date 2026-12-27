// Vegetation. Contract section 5: chunkMeshes, chunkColliders, archetypes.
import { cyl } from '../shared/colliders.js';
import { trs } from '../shared/mesh.js';
import { chunkTrees, chunkUndergrowth, configurePlanting } from './planting.js';
import { PLATFORM, plantMesh, platformMesh } from './shapes.js';
import { SPECIES } from './species.js';

export { buildLeafCard, CARDS, cardKey } from './leafcards.js';
export { SOURCES, SPECIES } from './species.js';
export { lingarajViews } from './sightlines.js';

/** What plants keep clear of: { plotWalls, plotGates } of src/arch and the solid parts of temples. Call it before the first chunk. */
export const configure = configurePlanting;

const SWAY = { palm: 0.05, banana: 0.06, tuft: 0.05, turf: 0.02, shrub: 0.025, thicket: 0.025 };
const MIN_SOLID = 0.09;

const once = (make) => {
  let mesh;
  return () => (mesh ??= make());
};

export const archetypes = { tree_platform: { castShadow: true, lods: [{ maxDist: 70, build: once(() => platformMesh(0)) }, { maxDist: Infinity, build: once(() => platformMesh(1)) }] } };
for (const [name, sp] of Object.entries(SPECIES)) {
  const far = sp.big ? [55, 190, Infinity] : [22, 70, Infinity];
  for (let v = 0; v < sp.variants; v++) {
    archetypes[`${name}_${v}`] = {
      castShadow: sp.big || Boolean(sp.solid),
      sway: SWAY[sp.form] ?? 0.018,
      lods: far.map((maxDist, lod) => ({ maxDist, build: once(() => plantMesh(name, v, lod)) })),
    };
  }
}

const FAR_TREES = 16; // per chunk beyond 450 m, where all modules together may use 1200 triangles

/** Plants of a chunk as plain records with provenance; lod 1 keeps the trees, lod 2 the widest of them. */
export function plantRecords(world, cx, cz, lod = 0) {
  const trees = chunkTrees(world, cx, cz);
  if (lod === 0) return [...trees, ...chunkUndergrowth(world, cx, cz)];
  if (lod === 1 || trees.length <= FAR_TREES) return trees;
  return [...trees].sort((a, b) => b.radius - a.radius || a.x - b.x || a.z - b.z).slice(0, FAR_TREES);
}

export function chunkMeshes(world, cx, cz, lod) {
  const groups = new Map();
  const put = (name, matrix, tint) => {
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ matrix, tint });
  };
  for (const p of plantRecords(world, cx, cz, lod)) {
    const lift = p.platform ? PLATFORM.height : 0;
    const t = Math.round(255 * p.tint);
    put(`${p.species}_${p.variant}`, trs(p.x, p.y + lift, p.z, p.yaw, p.scale), [t, Math.min(255, t + 6), Math.round(t * 0.95)]);
    if (p.platform && lod < 2) put('tree_platform', trs(p.x, p.y, p.z, p.yaw), [255, 255, 255]);
  }
  const instances = [...groups].map(([archetype, list]) => ({
    archetype,
    count: list.length,
    matrices: Float32Array.from(list.flatMap((e) => e.matrix)),
    tints: Uint8Array.from(list.flatMap((e) => e.tint)),
  }));
  return { meshes: [], instances };
}

export function chunkColliders(world, cx, cz) {
  const out = [];
  for (const p of plantRecords(world, cx, cz, 0)) {
    const sp = SPECIES[p.species];
    if (!sp.big && !sp.solid) continue; // grass and low herbs give way
    const lift = p.platform ? PLATFORM.height : 0;
    // Trunk radius with the root flare; the aerial roots of a banyan hug the trunk inside it.
    const r = sp.big ? sp.trunk * (sp.form === 'banyan' ? 1.4 : 1.2) : sp.solid;
    out.push(cyl(p.x, p.z, Math.max(MIN_SOLID, r * p.scale), p.y - 0.25, p.y + lift + (sp.big ? sp.base : sp.height * 0.8) * p.scale, sp.big ? 'tree' : 'shrub'));
    if (p.platform) out.push(cyl(p.x, p.z, PLATFORM.radius, p.y - PLATFORM.foot, p.y + PLATFORM.height, 'tree_platform', true));
  }
  return out;
}

/** Discs under tree crowns where src/ground may scatter leaf litter: [{ x, z, r }]. */
export const litterSpots = (world, cx, cz) => chunkTrees(world, cx, cz).filter((p) => !p.platform).map((p) => ({ x: p.x, z: p.z, r: p.radius * 0.8 }));
