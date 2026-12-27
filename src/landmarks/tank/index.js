// Every water body that data/world marks with a landmark: Bindusagar, Papanasini, Sahasralinga (Devi Padahara), Godabari Kunda,
// the tank beside Mukteswar and one unnamed shrine tank. Contract sections 5 and 6.
// Outline and island are mapped; steps, walls, heights and water level are modelled. See describeTank().
import { MeshBuilder } from '../../shared/mesh.js';
import { bbox, contains } from '../../shared/poly.js';
import { GROUND } from '../../world/world.js';
import { Sheet, trianglesOf } from './drape.js';
import { edgeColliders, edgeMesh, landCuts, treadPlan } from './edge.js';
import { BANK_COVER, WATER_MATERIAL } from './finishes.js';
import { islandColliders, islandMesh, islandSlot } from './island.js';
import { describe, nearestTank, tankModel } from './model.js';

const NEAR_BANK = 14;

/** Water body of a site. Ids, not landmark keys: a temple and its tank can share one key (mukteswar). */
export const tankOf = (world, key) => world.water.find((w) => w.id === SITES[key]?.water) ?? null;

export function waterMesh(water) {
  const b = new MeshBuilder().use(WATER_MATERIAL);
  const ids = new Map();
  const vertex = ([x, z]) => {
    const key = `${x},${z}`;
    if (!ids.has(key)) ids.set(key, b.vertex(x, water.y, z, 0, 1, 0, x, -z));
    return ids.get(key);
  };
  for (const tri of trianglesOf(water.outer, water.holes ?? [])) b.tri(...tri.map(vertex));
  return b.build();
}

/** The 'bank' strip that src/ground leaves out: exactly terrain + level, minus what the built edge covers. */
export function bankMesh(world, water, { exact = true } = {}) {
  const model = tankModel(world, water);
  const b = new MeshBuilder();
  const cuts = landCuts(model);
  const box = bbox(water.outer);
  const sheets = new Map();
  for (const g of world.query('ground', box.minX - NEAR_BANK, box.minZ - NEAR_BANK, box.maxX + NEAR_BANK, box.maxZ + NEAR_BANK)) {
    if (g.kind !== 'bank' || !belongs(world, water, g)) continue;
    const cover = coverOf(model, g);
    const level = g.level ?? GROUND.bank.level;
    const key = `${cover}|${level}`;
    if (!sheets.has(key)) sheets.set(key, new Sheet(b, world, { mat: BANK_COVER[cover][0], rgb: BANK_COVER[cover][1], level }));
    sheets.get(key).polygon(g.outer, g.holes, { cuts, exact });
  }
  return b.build();
}

/** What the drawn bank is covered with at a point: 'steps' (stone paving), 'garden', 'worn', or null away from bank ground. */
export function bankCoverAt(world, x, z) {
  const { kind, item } = world.groundAt(x, z);
  if (kind !== 'bank') return null;
  if (!covers.has(item)) {
    const near = nearestTank(world, ...middle(item.outer));
    covers.set(item, near ? coverOf(tankModel(world, near.water), item) : null);
  }
  return covers.get(item);
}
const covers = new WeakMap();

const middle = (ring) => ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
const belongs = (world, water, g) => nearestTank(world, ...middle(g.outer))?.water === water;

function coverOf(model, g) {
  const [x, z] = middle(g.outer);
  let best = null;
  for (const q of model.spans) {
    if (q.flight) continue;
    const [a, b] = [model.nodes[q.from].p, model.nodes[q.to].p];
    const d = Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z);
    if (!best || d < best.d) best = { d, cls: q.cls };
  }
  return best.cls;
}

function build(key, coarse) {
  return (world) => {
    const water = tankOf(world, key);
    if (!water) return [];
    const model = tankModel(world, water);
    const islands = (water.holes ?? []).map((h) => islandMesh(h, water.y, { coarse }));
    return [edgeMesh(model, { coarse }), bankMesh(world, water, { exact: !coarse }), waterMesh(water), ...islands].filter((m) => m.indices.length);
  };
}

export function tankColliders(world, key) {
  const water = tankOf(world, key);
  if (!water) return [];
  return [...edgeColliders(tankModel(world, water), key), ...(water.holes ?? []).flatMap((h) => islandColliders(h, water.y, key))];
}

/**
 * Height of the steps under a point, or null. Planting keeps off it. Collision needs it only if CUT_INTO_BANK is switched on:
 * base floor = `floorAt(world, x, z)?.y ?? world.groundAt(x, z).y`.
 */
export function floorAt(world, x, z) {
  for (const w of world.query('water', x - NEAR_BANK, z - NEAR_BANK, x + NEAR_BANK, z + NEAR_BANK)) {
    if (!w.landmark) continue;
    const hit = planOf(world, w).find((t) => x >= t.box.minX && x <= t.box.maxX && z >= t.box.minZ && z <= t.box.maxZ && contains(t.ring, x, z));
    if (hit) return { y: hit.y, tag: `${w.landmark}:${hit.part}` };
  }
  return null;
}

const plans = new WeakMap();
function planOf(world, water) {
  const model = tankModel(world, water);
  if (!plans.has(model)) plans.set(model, treadPlan(model).map((t) => ({ ...t, box: bbox(t.ring) })));
  return plans.get(model);
}

/** Section list for the accuracy page and for reviewers. */
export const describeTank = (world, key) => {
  const water = tankOf(world, key);
  return water ? describe(tankModel(world, water)) : [];
};

/** Free floor of the island for the shrine author, or null. */
export const shrineSlot = (world, key) => {
  const water = tankOf(world, key);
  return water?.holes?.length ? islandSlot(water.holes[0], water.y) : null;
};

// Mapped outlines grown by 10 m: a mitred 6 m bank reaches 8.5 m at a right angle (fixtures/bindusagar_osm.json has the rings and their ODbL notice).
const SITES = {
  bindusagar: { water: 'relation/3181287', minX: -454, minZ: -352, maxX: -131, maxZ: 120 },
  papanasini: { water: 'way/230927117', minX: -561, minZ: 136, maxX: -485, maxZ: 206 },
  sahasralinga: { water: 'way/236816399', minX: -337, minZ: 228, maxX: -230, maxZ: 327 },
  mukteswar_tank: { water: 'way/1337725740', minX: 257, minZ: -220, maxX: 297, maxZ: -157 },
  tank_1329024733: { water: 'way/1329024733', minX: -193, minZ: 194, maxX: -159, maxZ: 228 },
  godabari_kunda: { water: 'way/839662023', minX: -200, minZ: -304, maxX: -162, maxZ: -268 },
};

export const sites = Object.entries(SITES).map(([key, { water: _, ...bounds }]) => ({
  key,
  bounds,
  lods: [
    { maxDist: 150, build: build(key, false) },
    { maxDist: Infinity, build: build(key, true) },
  ],
  colliders: (world) => tankColliders(world, key),
}));
