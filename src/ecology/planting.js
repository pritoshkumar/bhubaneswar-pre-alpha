// Decides where plants stand. Every position except world.green.trees is MODELLED. A plant is only placed on open soft ground:
// never in water, on a road, path, plaza or tank step, inside or against a building, in front of a door, across a gate, or
// inside a temple precinct (precinct planting belongs to the landmark author, who knows the court).
//
// Candidates sit on one jittered grid for the whole world and are judged by position alone, so neighbouring chunks agree
// and a chunk can be built in any order.
//
// Judging the whole town takes 20 processor seconds. For the published world the answers lie on disk (planted_baked.js, made by
// tools/ecology/plant.mjs) and are used only if they were made for exactly this world; for any other world they are worked out when asked for.
import { gapInPlan } from '../shared/colliders.js';
import { closestOnRing, closestOnSegment, contains } from '../shared/poly.js';
import { hash32, makeRng } from '../shared/rng.js';
import { value2 } from '../shared/noise.js';
import { chunkBounds, CHUNK, isPavedYard } from '../world/world.js';
import { bankCoverAt, floorAt } from '../landmarks/tank/index.js';
import { nearestTank, tankModel } from '../landmarks/tank/model.js';
import { keyOf } from '../signs/placements.js';
import { PLANTS } from './planted_baked.js';
import { settle, unpack } from './rows.js';
import { closesView, nearTankCorner } from './sightlines.js';
import { MIX, SPECIES } from './species.js';

const BY_THE_HOUSE = 5;
const TREE_CELL = 7;
const SMALL_CELL = 2.4;
const SOFT = new Set(['verge', 'yard', 'garden', 'grass', 'bank']);
const HARD = new Set(['carriageway', 'lane', 'junction', 'service', 'path', 'plaza', 'precinct']);
const DRIVE = new Set(['carriageway', 'lane', 'junction', 'service']);
const HEADROOM = 3.3; // lowest foliage allowed above a carriageway, metres
const REACH = 9;

/** Chance that a 7 m cell holds a tree, by setting, before room, spacing and views are considered. */
const TREE_SHARE = { street: 0.16, house: 0.3, open: 0.06, shrine: 0.6, park: 0.5, medicinal: 0.72, bank: 0.3 };
const MAX_SHARE = Math.max(...Object.values(TREE_SHARE));

const stores = new WeakMap();
function memo(world, key, make) {
  if (!stores.has(world)) stores.set(world, new Map());
  const s = stores.get(world);
  if (!s.has(key)) s.set(key, make());
  return s.get(key);
}

const DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
const kindAt = (world, x, z) => (world.waterAt(x, z) ? 'water' : world.groundAt(x, z).kind);

const TILE = 8;
/** All buildings within REACH of a point, and some beyond; callers measure for themselves. */
function housesNear(world, x, z) {
  const [i, j] = [Math.floor(x / TILE), Math.floor(z / TILE)];
  return memo(world, `b${i},${j}`, () => world.query('buildings', i * TILE - REACH, j * TILE - REACH, (i + 1) * TILE + REACH, (j + 1) * TILE + REACH));
}

/** Distance to the nearest building wall (0 inside one), looking no further than `reach`. */
function buildingRoom(world, x, z, reach) {
  let d = reach;
  for (const b of housesNear(world, x, z)) {
    if (contains(b.ring, x, z)) return 0;
    d = Math.min(d, closestOnRing(b.ring, x, z).d);
  }
  return d;
}

// Garden walls and their gates belong to src/arch, temples to src/landmarks; both may be absent. Everything is in world coordinates.
let plots = { walls: null, gates: null };
let temples = null;
/**
 * plotWalls(world, cx, cz) -> [{ a, b, half }], plotGates(world, cx, cz) -> [{ a, b }], temples(world, minX, minZ, maxX, maxZ) -> Collider[].
 * Has to be set before the first plant is asked for.
 */
export const configurePlanting = ({ plotWalls = null, plotGates = null, temples: solids = null } = {}) => {
  plots = { walls: plotWalls, gates: plotGates };
  temples = solids;
};

/** Distance to the nearest solid part of a temple (0 inside one), looking no further than `reach` (REACH at most). */
function templeRoom(world, x, z, reach) {
  if (!temples) return reach;
  const [i, j] = [Math.floor(x / TILE), Math.floor(z / TILE)];
  const near = memo(world, `s${i},${j}`, () => temples(world, i * TILE - REACH, j * TILE - REACH, (i + 1) * TILE + REACH, (j + 1) * TILE + REACH));
  return near.reduce((d, c) => Math.min(d, gapInPlan(c, x, z)), reach);
}

const PLOT_PAD = 3; // metres around a tile within which its walls and gates are listed

/** Walls or gates (list) within PLOT_PAD of the tile of a point. Each chunk is asked once and its items are sorted into tiles. */
function plotsNear(world, list, x, z) {
  if (!plots[list]) return [];
  const { tiles, asked } = memo(world, `plot ${list}`, () => ({ tiles: new Map(), asked: new Set() }));
  const [cx, cz] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
  for (let i = cx - 1; i <= cx + 1; i++) { // a wall may leave its chunk
    for (let j = cz - 1; j <= cz + 1; j++) {
      const chunk = `${i},${j}`;
      if (asked.has(chunk)) continue;
      asked.add(chunk);
      for (const w of plots[list](world, i, j)) {
        const [i0, i1] = [Math.min(w.a[0], w.b[0]) - PLOT_PAD, Math.max(w.a[0], w.b[0]) + PLOT_PAD].map((v) => Math.floor(v / TILE));
        const [j0, j1] = [Math.min(w.a[1], w.b[1]) - PLOT_PAD, Math.max(w.a[1], w.b[1]) + PLOT_PAD].map((v) => Math.floor(v / TILE));
        for (let u = i0; u <= i1; u++) {
          for (let v = j0; v <= j1; v++) {
            const tile = `${u},${v}`;
            if (tiles.has(tile)) tiles.get(tile).push(w);
            else tiles.set(tile, [w]);
          }
        }
      }
    }
  }
  return tiles.get(`${Math.floor(x / TILE)},${Math.floor(z / TILE)}`) ?? [];
}

/** Distance to the face of the nearest garden wall, looking no further than `reach` (PLOT_PAD at most). */
function plotWallRoom(world, x, z, reach) {
  let d = reach;
  for (const w of plotsNear(world, 'walls', x, z)) d = Math.min(d, closestOnSegment(x, z, w.a, w.b).d - w.half);
  return d;
}

const GATE_CLEAR = 1.5; // metres before and behind a garden gate

function blocksEntrance(world, x, z, clear) {
  if (plotsNear(world, 'gates', x, z).some((g) => closestOnSegment(x, z, g.a, g.b).d < GATE_CLEAR)) return true;
  const pad = clear + 1;
  for (const b of housesNear(world, x, z)) {
    for (const f of b.fronts) {
      const [p, q] = [b.ring[f.i], b.ring[(f.i + 1) % b.ring.length]];
      if (Math.hypot((p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - z) < clear) return true;
    }
  }
  for (const w of world.query('barriers', x - pad, z - pad, x + pad, z + pad)) {
    if (w.gates?.some((g) => Math.hypot(g.at[0] - x, g.at[1] - z) < g.width / 2 + clear)) return true;
    const n = w.closed ? w.pts.length : w.pts.length - 1;
    for (let i = 0; i < n; i++) if (closestOnSegment(x, z, w.pts[i], w.pts[(i + 1) % w.pts.length]).d < 0.5 + (w.thickness ?? 0.2) / 2) return true;
  }
  return Object.values(world.landmarks).some((l) => l.precinct?.gates.some((g) => Math.hypot(g.at[0] - x, g.at[1] - z) < g.width / 2 + clear + 2));
}

/** What the planting should look like here: street, yard, park, medicinal or bank; null where nothing may grow. */
function settingAt(world, x, z, shoreClear) {
  const { minX, minZ, maxX, maxZ } = world.meta.bounds;
  if (x < minX || x >= maxX || z < minZ || z >= maxZ) return null;
  const kind = kindAt(world, x, z);
  if (!SOFT.has(kind) || world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct')) return null;
  const close = world.query('water', x - 9, z - 9, x + 9, z + 9).some((w) => w.landmark);
  const tank = close ? nearestTank(world, x, z) : null;
  let bank = null;
  if (tank && tank.d < 9) {
    if (tank.d < shoreClear || floorAt(world, x, z)) return null;
    bank = bankClass(world, tank.water, x, z);
    if (bank === 'steps') return null; // keep the bathing steps and their approach open
  }
  if (kind === 'bank' && bankCoverAt(world, x, z) === 'steps') return null; // stone paving
  const green = world.query('green', x, z, x, z).find((g) => contains(g.outer, x, z));
  const medicinal = green?.name === 'Ekamra Bana' || (bank === 'garden' && tank.water.landmark === 'bindusagar');
  if (medicinal) return { kind, mix: 'medicinal' };
  if (kind === 'bank') return { kind, mix: 'bank' };
  if (kind === 'garden' || kind === 'grass') return { kind, mix: 'park' };
  return { kind, mix: kind === 'verge' ? 'street' : 'open' };
}

function bankClass(world, water, x, z) {
  const model = tankModel(world, water);
  let best = null;
  for (const q of model.spans) {
    const { d } = closestOnSegment(x, z, model.nodes[q.from].p, model.nodes[q.to].p);
    if (!best || d < best.d) best = { d, cls: q.cls };
  }
  return best.cls;
}

/** Radius at which hard ground (test) starts, or `max`. */
function roomTo(world, x, z, test, max) {
  for (let r = 0.75; r < max; r += 0.75) if (DIRS.some(([dx, dz]) => test.has(kindAt(world, x + dx * r, z + dz * r)))) return r;
  return max;
}

function treeCandidate(world, i, j) {
  return memo(world, `t${i},${j}`, () => {
    const rng = makeRng('tree', i, j);
    const x = (i + rng.range(0.1, 0.9)) * TREE_CELL;
    const z = (j + rng.range(0.1, 0.9)) * TREE_CELL;
    const luck = rng.next();
    if (luck > MAX_SHARE) return null;
    const setting = settingAt(world, x, z, 1.8);
    if (!setting) return null;
    const house = buildingRoom(world, x, z, REACH);
    const walls = Math.min(house, templeRoom(world, x, z, REACH));
    let { mix } = setting;
    if (mix === 'open' && house < REACH) mix = 'house';
    if (mix !== 'medicinal' && mix !== 'park' && (nearShrine(world, x, z) || nearTankCorner(world, x, z, 14))) mix = 'shrine';
    if (luck > TREE_SHARE[mix]) return null;
    if (walls < 0.9 || blocksEntrance(world, x, z, 1.8)) return null;
    if (roomTo(world, x, z, HARD, 1.5) < 1) return null;
    const drive = roomTo(world, x, z, DRIVE, REACH);
    const options = MIX[mix].filter(([name]) => fits(SPECIES[name], 0.75, walls, drive));
    if (!options.length) return null;
    const species = rng.weighted(options);
    let scale = rng.range(0.78, 1.15);
    while (scale > 0.75 && !fits(SPECIES[species], scale, walls, drive)) scale -= 0.05;
    scale = Math.max(0.75, scale);
    const sp = SPECIES[species];
    if (plotWallRoom(world, x, z, 2) < sp.trunk * scale * 1.3 + 0.25) return null;
    const platform = Boolean(sp.platform) && walls > 3.2 && roomTo(world, x, z, HARD, 3) >= 2.25 && setting.kind !== 'bank' && rng.chance(0.6);
    if (closesView(world, x, z, sp.height * scale * 1.08 + 0.4, sp.crown * scale * 1.1)) return null;
    const p = record(world, x, z, species, scale, rng, 'modelled');
    return { ...p, platform, setting: mix, rank: hash32('rank', i, j), radius: sp.crown * p.scale };
  });
}

/** Beside a minor shrine, but not on top of it. */
const nearShrine = (world, x, z) =>
  shrines(world).some(([sx, sz]) => {
    const d = Math.hypot(sx - x, sz - z);
    return d > 4 && d < 13;
  });
const shrines = (world) => memo(world, 'shrines', () => Object.entries(world.landmarks).filter(([key]) => key.startsWith('shrine_')).map(([, l]) => l.anchor));

/** Would a crown of this size clear the walls and leave headroom over the road? Coconut heads may lean over low roofs. */
function fits(sp, scale, walls, drive) {
  const r = sp.crown * scale;
  if (sp.form !== 'palm' && r > walls + 0.6) return false;
  if (sp.form === 'palm' && walls < 1.2) return false;
  return r <= drive || sp.base * scale >= HEADROOM;
}

function record(world, x, z, species, scale, rng, src) {
  const p = { x, z, species, variant: rng.int(0, SPECIES[species].variants - 1), scale, yaw: rng.range(0, Math.PI * 2), tint: rng.range(0.84, 1), src };
  const q = src === 'modelled' ? settle(p) : p; // mapped trees stay exactly where the map has them
  return { ...q, y: world.groundAt(q.x, q.z).y };
}

const known = (text) => Object.keys(SPECIES).find((k) => SPECIES[k].big && (k === text?.toLowerCase() || SPECIES[k].latin.toLowerCase() === text?.toLowerCase()));

/** Mapped trees stay exactly where the map has them; their species is a guess unless the map names one. */
const mappedTree = (world, t) =>
  memo(world, t, () => {
    const rng = makeRng('mapped-tree', Math.round(t.x * 100), Math.round(t.z * 100));
    const named = known(t.species);
    const species = named ?? 'neem';
    return { ...record(world, t.x, t.z, species, 1, rng, t.src), platform: false, setting: 'mapped', speciesSrc: named ? t.src : 'modelled', rank: Infinity, radius: SPECIES[species].crown };
  });

function treesNear(world, minX, minZ, maxX, maxZ) {
  const out = world.query('trees', minX, minZ, maxX, maxZ).map((t) => mappedTree(world, t));
  for (let i = Math.floor(minX / TREE_CELL); i <= Math.floor(maxX / TREE_CELL); i++) {
    for (let j = Math.floor(minZ / TREE_CELL); j <= Math.floor(maxZ / TREE_CELL); j++) {
      const c = treeCandidate(world, i, j);
      if (c) out.push(c);
    }
  }
  return out;
}

const inBox = (b, p) => p.x >= b.minX && p.x < b.maxX && p.z >= b.minZ && p.z < b.maxZ;

const isBaked = (world) => memo(world, 'baked', () => PLANTS.world === keyOf(world));

/** Trees that stand in a chunk. */
export function chunkTrees(world, cx, cz) {
  if (!isBaked(world)) return freshTrees(world, cx, cz);
  return memo(world, `B${cx},${cz}`, () => {
    const b = chunkBounds(cx, cz);
    const mapped = world.query('trees', b.minX, b.minZ, b.maxX, b.maxZ).map((t) => mappedTree(world, t)).filter((p) => inBox(b, p));
    return [...mapped, ...unpack(PLANTS.trees[`${cx},${cz}`], world, cx, cz).map(({ shelter, ...p }) => ({ ...p, radius: SPECIES[p.species].crown * p.scale }))];
  });
}

/** The same, worked out: of two trees that crowd each other the one with the higher rank stays. */
export function freshTrees(world, cx, cz) {
  return memo(world, `T${cx},${cz}`, () => {
    const b = chunkBounds(cx, cz);
    const near = treesNear(world, b.minX - 11, b.minZ - 11, b.maxX + 11, b.maxZ + 11);
    const crowded = (p) => near.some((q) => q !== p && q.rank > p.rank && Math.hypot(q.x - p.x, q.z - p.z) < Math.min(10.5, 0.72 * (p.radius + q.radius)));
    return near.filter((p) => inBox(b, p) && (p.rank === Infinity || !crowded(p)));
  });
}

// Laid-out gardens: [species, share of cells] inside beds and between them. Everywhere else see wildGrowth().
const PLANTED = {
  park: { bed: [['shrub', 0.3], ['herb', 0.2], ['tuft', 0.1]], lawn: [['turf', 0.24], ['tuft', 0.03]] },
  medicinal: { bed: [['herb', 0.4], ['shrub', 0.16], ['aloe', 0.14]], lawn: [['turf', 0.16], ['tuft', 0.03]] },
};
const planted = (mix, x, z) => PLANTED[mix][value2(x / 7, z / 7, 73) > 0.58 ? 'bed' : 'lawn'];
const POND = [['reed', 0.4], ['tuft', 0.3]];

/** Uncared-for ground: shrubs only where nobody walks, low grass in patches, the rest bare trampled earth. */
function wildGrowth(mix, x, z, shelter) {
  const [lush, grassy] = [isLush(x, z), isGrassy(x, z, mix)];
  const banana = mix === 'open' ? [['banana', 0.03]] : [];
  if (shelter) return [['shrub', lush || shelter === 'heap' ? 0.5 : 0.025], ...banana, ['turf', 0.14], ['tuft', 0.1]];
  return [...banana, ...(grassy ? [['turf', 0.62], ['tuft', 0.08]] : [['tuft', 0.004]])];
}

const isLush = (x, z) => value2(x / 6, z / 6, 71) > 0.6;
const isGrassy = (x, z, mix) => value2(x / 11, z / 11, 72) > (mix === 'street' ? 0.74 : 0.7);

/** True where the draw is too high for any wild plant, so that the costly look at the surroundings can be skipped. */
function staysBare(world, x, z, luck) {
  if (luck < 0.295 || isLush(x, z) || isGrassy(x, z) || onHeap(world, x, z)) return false;
  if (world.query('water', x - 9, z - 9, x + 9, z + 9).length || world.query('green', x, z, x, z).length) return false;
  return !world.query('ground', x, z, x, z).some((g) => g.kind === 'garden' || g.kind === 'grass');
}

const BESIDE = 1.5; // metres from the thing that keeps walkers away
const HEAP_CELL = 26;

/** What keeps feet off this spot: 'wall', 'fence', 'parapet', 'tree', 'heap', or null on open ground. */
function shelterAt(world, x, z, trees) {
  if (alongFront(world, x, z)) return null;
  if (buildingRoom(world, x, z, BESIDE) < BESIDE) return 'wall';
  for (const w of world.query('barriers', x - 3, z - 3, x + 3, z + 3)) {
    if (w.kind === 'barricade') continue; // these close a street end
    const n = w.closed ? w.pts.length : w.pts.length - 1;
    for (let i = 0; i < n; i++) if (closestOnSegment(x, z, w.pts[i], w.pts[(i + 1) % w.pts.length]).d < BESIDE + (w.thickness ?? 0.2) / 2) return 'fence';
  }
  if (plotWallRoom(world, x, z, BESIDE) < BESIDE) return 'fence';
  if (world.query('water', x - 3, z - 3, x + 3, z + 3).some((w) => w.landmark && closestOnRing(w.outer, x, z).d < 0.4 + BESIDE)) return 'parapet';
  if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < Math.max(1.5, 0.55 * t.radius))) return 'tree';
  return onHeap(world, x, z) ? 'heap' : null;
}

/** The street side of a house is walked on along its whole length, not only at the door. */
const alongFront = (world, x, z) =>
  housesNear(world, x, z).some((b) => b.fronts.some((f) => closestOnSegment(x, z, b.ring[f.i], b.ring[(f.i + 1) % b.ring.length]).d < 1.8));

/** Assumed rubble or soil heaps in empty plots, as places for growth; the heap itself is not modelled. */
function onHeap(world, x, z) {
  const [i, j] = [Math.floor(x / HEAP_CELL), Math.floor(z / HEAP_CELL)];
  const heap = memo(world, `h${i},${j}`, () => {
    const rng = makeRng('heap', i, j);
    const h = { x: (i + rng.range(0.15, 0.85)) * HEAP_CELL, z: (j + rng.range(0.15, 0.85)) * HEAP_CELL, r: rng.range(1.2, 2.8) };
    if (!rng.chance(0.4) || world.groundAt(h.x, h.z).kind !== 'yard') return null;
    return buildingRoom(world, h.x, h.z, 8) >= 8 && roomTo(world, h.x, h.z, HARD, 7) >= 7 ? h : null;
  });
  return Boolean(heap) && Math.hypot(heap.x - x, heap.z - z) < heap.r;
}

/** Two walls closer than this leave a passage that people use. */
function inPassage(world, x, z) {
  return housesNear(world, x, z).filter((b) => closestOnRing(b.ring, x, z).d < 2).length > 1;
}

function treesAround(world, x, z) {
  const reach = 5;
  const out = [];
  for (let i = Math.floor((x - reach) / CHUNK); i <= Math.floor((x + reach) / CHUNK); i++) {
    for (let j = Math.floor((z - reach) / CHUNK); j <= Math.floor((z + reach) / CHUNK); j++) out.push(...freshTrees(world, i, j).filter((t) => Math.hypot(t.x - x, t.z - z) < reach));
  }
  return out;
}

/** Room for a small plant of this size, whatever the reason to put it here. */
function hasRoom(world, x, z, species, scale, trees, wet) {
  if (isPavedYard(world.groundAt(x, z).item)) return false; // a floor, not soil; trees stand in a pit there
  const sp = SPECIES[species];
  const r = sp.crown * scale;
  const walls = buildingRoom(world, x, z, BY_THE_HOUSE);
  if (species === 'banana' && walls >= BY_THE_HOUSE) return false; // planted where the washing water runs
  if (walls < Math.min(r, 0.5) + 0.1 || plotWallRoom(world, x, z, 1) < Math.min(r, 0.4) + 0.05) return false;
  if (templeRoom(world, x, z, 2) < Math.min(r, 0.5) + (sp.solid ? 0.65 : 0.1)) return false; // people walk round a temple
  const rim = Math.max(0.3, r * 0.8);
  if (DIRS.some(([dx, dz]) => !SOFT.has(kindAt(world, x + dx * rim, z + dz * rim))) && !(wet && !sp.solid)) return false;
  if (sp.solid && (blocksEntrance(world, x, z, 1.3) || inPassage(world, x, z))) return false;
  return !trees.some((t) => Math.hypot(t.x - x, t.z - z) < (t.platform ? 2.4 : 0.6 + (sp.solid ? Math.min(r, 0.5) : 0)));
}

/** Everything that grows from one cell of the world grid: nothing, one plant, or a clump of shrubs. */
function undergrowthAt(world, i, j) {
  return memo(world, `u${i},${j}`, () => {
    const rng = makeRng('under', i, j);
    const [x, z] = [(i + rng.next()) * SMALL_CELL, (j + rng.next()) * SMALL_CELL];
    let luck = rng.next();
    if (luck > 0.78 || staysBare(world, x, z, luck)) return [];
    const setting = settingAt(world, x, z, 0.75);
    if (!setting) return [];
    const { mix } = setting;
    const trees = treesAround(world, x, z);
    const wet = nearPond(world, x, z);
    const wild = !wet && !PLANTED[mix];
    const shelter = wild ? shelterAt(world, x, z, trees) : null;
    const hit = (wet ? POND : (wild ? wildGrowth(mix, x, z, shelter) : planted(mix, x, z))).find(([, share]) => (luck -= share) < 0);
    if (!hit) return [];
    const [species] = hit;
    const out = [];
    const add = (px, pz, scale, why) => {
      if (hasRoom(world, px, pz, species, scale, trees, wet)) out.push({ ...record(world, px, pz, species, scale, rng, 'modelled'), setting: mix, shelter: why });
    };
    add(x, z, species === 'shrub' ? rng.range(0.6, 1.35) : rng.range(0.75, 1.2), shelter);
    if (species !== 'shrub') return out;
    for (let k = rng.int(0, 3); k > 0; k--) {
      const [a, d] = [rng.range(0, Math.PI * 2), rng.range(0.5, 1.2)];
      const [px, pz, scale] = [x + Math.cos(a) * d, z + Math.sin(a) * d, rng.range(0.4, 0.95)];
      const why = wild ? shelterAt(world, px, pz, trees) : null;
      if (settingAt(world, px, pz, 0.75)?.mix === mix && (why || !wild)) add(px, pz, scale, why);
    }
    return out;
  });
}

/** Shrubs, herbs and grass of a chunk. */
export const chunkUndergrowth = (world, cx, cz) =>
  isBaked(world) ? memo(world, `b${cx}:${cz}`, () => unpack(PLANTS.small[`${cx},${cz}`], world, cx, cz).map(({ platform, ...p }) => p)) : freshUndergrowth(world, cx, cz);

/** The same, worked out. */
export function freshUndergrowth(world, cx, cz) {
  return memo(world, `U${cx},${cz}`, () => {
    const b = chunkBounds(cx, cz);
    const out = [];
    for (let i = Math.floor(b.minX / SMALL_CELL) - 1; i <= Math.floor(b.maxX / SMALL_CELL) + 1; i++) {
      for (let j = Math.floor(b.minZ / SMALL_CELL) - 1; j <= Math.floor(b.maxZ / SMALL_CELL) + 1; j++) out.push(...undergrowthAt(world, i, j).filter((p) => inBox(b, p)));
    }
    return out;
  });
}

/** Close to an ordinary pond or stream (landmark tanks have built edges). */
const nearPond = (world, x, z) => world.query('water', x - 1.6, z - 1.6, x + 1.6, z + 1.6).some((w) => !w.landmark && w.kind !== 'drain' && w.kind !== 'canal' && closestOnRing(w.outer, x, z).d < 1.6);
