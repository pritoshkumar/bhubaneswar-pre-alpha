// Odia and English signs, static content module (contract section 5).
//
//   configure({ manifest, slots, obstacles, placements, gateSlots })   once, before the first chunkMeshes: atlas manifest, signSlots from src/arch and,
//       optional, obstacles(world, minX, minZ, maxX, maxZ) -> Collider[] for landmarks and plants; also optional,
//       placements: the baked placements.json. Used only if made for exactly this world, otherwise the boards are placed here;
//       gateSlots(world) -> slots for the painted om on temple gates, nothing is painted without it
//   chunkMeshes(world, cx, cz, lod)  -> { meshes, instances }   faces use material 'sign' with texture 'sign:<page>'
//   chunkColliders(world, cx, cz)    -> Collider[]
import { chunkIndex } from './chunks.js';
import { emblemMesh, emblemsFor } from './emblem.js';
import { faceMesh, hardwareMesh, placementColliders } from './mesh.js';
import { fallbackSlots, publicSigns, shopSigns } from './placement.js';
import { placementsFor } from './placements.js';

let manifest = null;
let slots = fallbackSlots;
let obstacles = null;
let placements = null;
let gateSlots = null;
let emblems = new WeakMap();
let cache = new WeakMap();

export function configure(options) {
  if (options.manifest) manifest = options.manifest;
  if (options.slots) slots = options.slots;
  if (options.obstacles) obstacles = options.obstacles;
  if ('placements' in options) placements = options.placements;
  if (options.gateSlots) gateSlots = options.gateSlots;
  emblems = new WeakMap();
  cache = new WeakMap();
}

/** Places the public boards now, whatever is baked. -> { signs, skipped } */
export const computePublic = (world) => publicSigns(world, obstacles);

function publicOf(world) {
  if (!cache.has(world)) {
    const baked = placementsFor(world, placements);
    const { signs, skipped } = baked ?? computePublic(world);
    cache.set(world, { byChunk: chunkIndex(signs), skipped, source: baked ? 'baked' : 'computed' });
  }
  return cache.get(world);
}

/** All boards that belong to a chunk. */
export function chunkSigns(world, cx, cz) {
  const shops = world.inChunk('buildings', cx, cz).flatMap((b) => shopSigns(world, b, slots(world, b), obstacles));
  return [...shops, ...(publicOf(world).byChunk.get(`${cx},${cz}`) ?? [])];
}

/** Painted emblems of a chunk. They are paint: no board, no collider. */
export function chunkEmblems(world, cx, cz) {
  if (!gateSlots) return [];
  if (!emblems.has(world)) {
    const places = gateSlots(world);
    if (places.length && !manifest.emblem) throw new Error('signs: the manifest has no emblem; run bake.mjs of the sign tools for this world');
    emblems.set(world, chunkIndex(places.length ? emblemsFor(places, manifest.emblem) : []));
  }
  return emblems.get(world).get(`${cx},${cz}`) ?? [];
}

/** Boards that found no legal place; for the owner's report. */
export const skippedSigns = (world) => publicOf(world).skipped;

/** 'baked' or 'computed': where this world's public boards come from. */
export const placementSource = (world) => publicOf(world).source;

export function chunkMeshes(world, cx, cz, lod) {
  if (!manifest) throw new Error('signs: call configure({ manifest }) first (assets/signs/manifest.json)');
  if (lod >= 2) return { meshes: [], instances: [] }; // under two pixels high beyond 450 m
  const signs = chunkSigns(world, cx, cz);
  const pages = new Map();
  for (const s of signs) {
    const face = manifest.faces[s.design];
    if (!face) throw new Error(`signs: "${s.design}" is not in the atlas; run bake.mjs of the sign tools for this world`);
    if (!pages.has(face.page)) pages.set(face.page, []);
    pages.get(face.page).push(s);
  }
  const meshes = [...pages].sort((a, b) => a[0] - b[0]).map(([page, list]) => faceMesh(list, manifest, page));
  if (lod === 0 && signs.length) meshes.push(hardwareMesh(signs));
  const painted = lod === 0 ? chunkEmblems(world, cx, cz) : [];
  if (painted.length) meshes.push(emblemMesh(painted, manifest.emblem));
  return { meshes: meshes.filter((m) => m.indices.length), instances: [] };
}

export const chunkColliders = (world, cx, cz) => chunkSigns(world, cx, cz).flatMap(placementColliders);

export const archetypes = {};
