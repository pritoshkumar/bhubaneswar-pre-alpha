// What people lean, stack and hang at their own front walls, and the few fixed things that evidence puts at a known spot.
import { archetypes } from '../catalogue.js';
import { motors } from '../models/motors.js';
import { lonLatToLocal } from '../../shared/geo.js';
import { meshBounds } from '../../shared/mesh.js';
import { outwardNormal } from '../../shared/poly.js';
import { hash32, makeRng } from '../../shared/rng.js';
import { chunkBounds } from '../../world/world.js';
import { STATION, houseFront, readWalls, wallTops, yardsOf } from './houses.js';
import { pullAt, settle } from './roadside.js';
import { facing, remember, toWorld } from './site.js';

const HOUSE = [['bicycle_wall_black', 3], ['bicycle_wall_green', 2], ['drums', 1.2], ['plant_pots_a', 1], ['plant_pots_b', 1.2], ['plant_pots_c', 1], ['clay_pots', 0.6], ['sacks', 0.5], ['crates', 0.4], ['chair_blue', 0.8], ['baskets', 0.5], ...Object.keys(motors).map((m) => [m, 1])];
const SHOP = [['crates', 3], ['sacks', 2.4], ['drums', 1.2], ['chair_stack', 1.2], ['bicycle_wall_black', 1.6], ['baskets', 1.4], ['brooms', 1.4], ['mats', 0.8], ['clay_pots', 0.7], ['chair_red', 1], ...Object.keys(motors).map((m) => [m, 0.4])];
const TRADE = new Set(['shop', 'mixed', 'hotel']);

/** Stretches of a front without door, shop or veranda: [[s0, s1]]. */
function blankWall(f, openings) {
  let free = [[0.08, f.len - 0.08]];
  for (const o of openings) {
    if (o.i !== f.i) continue;
    free = free.flatMap(([a, b]) => [[a, Math.min(b, o.s0 - 0.12)], [Math.max(a, o.s1 + 0.12), b]]);
  }
  return free.filter(([a, b]) => b - a > 0.6);
}

/** Judged places along the blank walls of a building, and a tulsi plinth in deep forecourts that have none yet. */
export function placesAt(world, b) {
  return remember(world, `front:${b.id}`, () => {
    const out = [];
    if (b.landmark || b.backdrop || ['temple', 'shed', 'hospital', 'unknown', 'wall_court'].includes(b.use)) return out;
    const trade = TRADE.has(b.use);
    for (const f of b.fronts) {
      const rng = makeRng('front', b.seed, f.i);
      const wanted = f.dist > 9 || f.len < 2.6 ? 0 : (rng.chance(f.main ? 0.62 : 0.24) ? 1 : 0) + (f.len > 7 && rng.chance(f.main ? 0.4 : 0.12) ? 1 : 0);
      const tulsi = f.main && f.dist > 3 && !trade && rng.chance(0.24);
      if (!wanted && !tulsi) continue;
      const house = houseFront(world, b);
      const [p, q] = [b.ring[f.i], b.ring[(f.i + 1) % b.ring.length]];
      const n = outwardNormal(p, q);
      const u = [(q[0] - p[0]) / f.len, (q[1] - p[1]) / f.len];
      const yaw = facing(n[0], n[1]);
      const add = (s, off, parts, rules) => {
        const at = { x: p[0] + u[0] * s + n[0] * off, z: p[1] + u[1] * s + n[1] * off, yaw };
        const placed = settle(world, at, parts, rules);
        if (!placed) return false;
        out.push({ id: `front:${b.id}:${f.i}:${out.length}`, rank: hash32('front', b.seed, f.i, out.length) * 0.5, x: placed[0].x, z: placed[0].z, parts: placed });
        return true;
      };
      for (let k = 0; k < wanted; k++) {
        const name = rng.weighted(trade ? SHOP : HOUSE);
        const [x0, , x1, z1] = archetypes[name].size;
        const w = x1 - x0;
        const room = blankWall(f, house.openings).filter(([a, c]) => c - a > w + 0.1);
        if (!room.length) continue;
        const [a, c] = rng.pick(room);
        add(rng.range(a + w / 2, c - w / 2), z1 + 0.03, [[name, -(x0 + x1) / 2, 0, 0]]);
      }
      if (tulsi && !house.tulsi) {
        for (let k = 0; k < 3; k++) if (add(f.len * rng.range(0.12, 0.88), rng.range(1.35, Math.min(2.4, f.dist - 0.9)), [[rng.pick(['tulsi_white', 'tulsi_blue']), 0, 0, 0]], { behind: 0.9 })) break;
      }
    }
    return out;
  });
}

const LINE = 3; // metres of wall for one load of washing
const EVEN = 0.012; // a top with steps or piers higher than this would leave the cloth in the air
const REACH = [1.05, 2.2]; // heights of a wall over which somebody throws washing
const HANGS = { residential: 0.14, living_street: 0.14, service: 0.1, unclassified: 0.08, footway: 0.1, path: 0.1, tertiary: 0.02 };
const ALONG = [-0.92, -0.46, 0, 0.46, 0.92]; // metres from the middle of a load at which the top of the wall is looked at first
const ALIKE = 14; // metres between two loads of the same cloths: neighbours do not own the same
const EDGE = 1.2; // metres between the middle of a load and the edge of its chunk
const MOVE = 1.5; // metres that a load moves along its wall at most ...
const AIR = 0.06; // ... to hang so far from the next pier, gate post or end of the wall; when the place is rounded to centimetres, 5 cm are left
const MOVES = Array.from({ length: 2 * Math.floor(MOVE / STATION) + 1 }, (_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * STATION); // the nearest first

/** The loads for a wall of this half thickness that nobody near x, z has thrown over his yet. */
const cloths = (half, others, x, z) => ['a', 'b', 'c'].map((q) => `washing_${half < 0.125 ? 'thin' : 'thick'}_${q}`)
  .filter((q) => !others.some((w) => w.archetype === q && Math.hypot(w.x - x, w.z - z) < ALIKE));
const within = (b, x, z) => x >= b.minX + EDGE && x <= b.maxX - EDGE && z >= b.minZ + EDGE && z <= b.maxZ - EDGE;
/** Is the top of the wall at a height over which somebody throws washing? w = { x, y, z, yaw }; the street lies on its -z side. */
const inReach = (world, w) => {
  const rise = w.y - world.groundAt(...toWorld(w, 0, -0.6)).y;
  return rise >= REACH[0] && rise <= REACH[1];
};

/** The straight line on which cloth lies over a wall with the heights [s, y]; walls follow the slope of the street. Null where they are uneven. */
function lieOn(heights) {
  const [s0, y0] = [0, 1].map((k) => heights.reduce((sum, h) => sum + h[k], 0) / heights.length);
  const slope = heights.reduce((sum, [s, y]) => sum + (s - s0) * (y - y0), 0) / heights.reduce((sum, [s]) => sum + (s - s0) ** 2, 0);
  const off = heights.map(([s, y]) => y - y0 - slope * (s - s0));
  return Math.max(...off.map(Math.abs)) <= EVEN ? { slope, at: (s) => y0 + slope * (s - s0) + Math.max(...off) } : null;
}

/**
 * Where washing is thrown over the yard walls of a chunk: [{ archetype, x, y, z, yaw, wall }], y = top of the wall, wall = half its thickness. A first
 * look at five points of the wall; hang() finds the place between the piers. It takes no ground.
 */
export function washingIn(world, cx, cz) {
  const b = chunkBounds(cx, cz);
  const tries = [];
  for (const { a, b: c, r } of yardsOf(world, cx, cz).walls) {
    if (![0.1, 0.15].some((v) => Math.abs(r - v) < 0.01)) continue;
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const u = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
    for (let k = 0; (k + 1) * LINE <= l; k++) {
      const rng = makeRng('washing', Math.round(a[0] * 10), Math.round(a[1] * 10), k);
      const s = (k + rng.range(0.36, 0.64)) * LINE;
      const [x, z] = [a[0] + u[0] * s, a[1] + u[1] * s];
      if (!within(b, x, z) || !world.inCoverage(x, z)) continue;
      const street = world.nearestStreet(x, z, { maxDist: 9 });
      if (!street || !rng.chance(HANGS[street.edge.cls] ?? 0) || pullAt(world, street.edge, x, z).faith > 0.25) continue;
      if (world.query('zones', x - 12, z - 12, x + 12, z + 12).some((q) => q.kind === 'temple_precinct')) continue;
      const kinds = cloths(r, tries, x, z);
      if (!kinds.length) continue; // three loads side by side are enough
      const out = (street.x - x) * -u[1] + (street.z - z) * u[0] > 0 ? 1 : -1;
      tries.push({ archetype: rng.pick(kinds), x, z, yaw: facing(-u[1] * out, u[0] * out), wall: r });
    }
  }
  if (!tries.length) return [];
  const points = tries.flatMap((w) => ALONG.map((s) => toWorld(w, s, 0)));
  const tops = wallTops(world, cx, cz, points);
  return tries.flatMap((w, i) => {
    const row = ALONG.map((s, k) => [s, tops[i * ALONG.length + k]]);
    const line = row.some(([, y]) => y === null) ? null : lieOn(row);
    const load = line && { ...w, y: line.at(0) };
    return load && inReach(world, load) ? [load] : [];
  });
}

/**
 * The washing of a chunk as it hangs: [{ archetype, x, y, z, yaw, roll }], roll = the slope of the wall. Every load of washingIn() lies flat on its wall
 * between two piers, at the nearest place that is free(load, those that hang already); where its own cloths are too wide, others are taken. Without
 * such a place it is left out, so also on a wall with glass or iron points.
 */
export function hang(world, cx, cz, loads, free) {
  if (!loads.length) return [];
  const b = chunkBounds(cx, cz);
  const walls = readWalls(world, cx, cz, loads.map(({ x, z, yaw, wall }) => ({ x, z, u: [Math.cos(yaw), -Math.sin(yaw)], half: wall })), MOVE + 1.2);
  const hung = [];
  /** The load with these cloths, moved by s metres along its wall, or null where it cannot hang. */
  const at = (i, archetype, s) => {
    const { min, max } = remember(world, `cloths:${archetype}`, () => meshBounds(archetypes[archetype].lods[0].build()));
    const line = lieOn(walls[i](s + min[0] - AIR, s + max[0] + AIR).map((q) => [q.s, q.top]));
    if (!line) return null;
    const lean = Math.abs(line.slope * min[1]); // cloth stands square to its wall, so on a slope the hem comes nearer to one end
    if (walls[i](s + min[0] - AIR - lean, s + max[0] + AIR + lean).some((q) => q.beside > line.at(q.s) + min[1])) return null;
    const [x, z] = toWorld(loads[i], s, 0);
    const load = { archetype, x, y: line.at(s), z, yaw: loads[i].yaw, roll: Math.atan(line.slope) };
    return within(b, x, z) && inReach(world, load) && free(load, hung) ? load : null;
  };
  loads.forEach(({ archetype, x, z, wall }, i) => {
    for (const kind of [archetype, ...cloths(wall, [...loads, ...hung], x, z)]) for (const s of MOVES) {
      const load = at(i, kind, s);
      if (!load) continue;
      hung.push(load);
      return;
    }
  });
  return hung;
}

// Photo positions from public metadata, see docs/references/props.md. The wheels are drawn from general knowledge of such wheels.
const WHEELS = { lat: 20.238906, lon: 85.834405 };

/** Mapped benches and the stored chariot wheels beside the north wall of Lingaraj. */
export function fixedPlaces(world) {
  return remember(world, 'fixed', () => {
    const out = [];
    const put = (id, x, z, tries) => {
      for (const at of tries) {
        const placed = settle(world, at.at, at.parts);
        if (!placed) continue;
        out.push({ id, rank: Infinity, x: placed[0].x, z: placed[0].z, parts: placed, src: at.src });
        return;
      }
    };
    for (const p of world.pois.filter((q) => q.kind === 'bench')) {
      const s = world.nearestStreet(p.x, p.z, { maxDist: 60 });
      const yaw = s && s.d > 0.5 ? facing(s.x - p.x, s.z - p.z) : 0;
      const tries = [];
      for (const r of [0, 0.7, 1.4, 2.2, 3]) for (let k = 0; k < (r ? 8 : 1); k++) tries.push({ at: { x: p.x + Math.cos(k * 0.7854) * r, z: p.z + Math.sin(k * 0.7854) * r, yaw }, parts: [['bench_concrete', 0, 0, 0]], src: 'mapped position' });
      put(`bench:${p.id}`, p.x, p.z, tries);
    }
    if (world.landmarks.lingaraj) {
      const [x, z] = lonLatToLocal(WHEELS.lon, WHEELS.lat);
      const s = world.nearestStreet(x, z, { maxDist: 60 });
      if (s) {
        const yaw = facing(s.x - x, s.z - z);
        const parts = [['chariot_store', 0, 0, 0]];
        const tries = [];
        for (const r of [0, 1, 2, 3.5, 5]) for (let k = 0; k < (r ? 8 : 1); k++) tries.push({ at: { x: x + Math.cos(k * 0.7854) * r, z: z + Math.sin(k * 0.7854) * r, yaw }, parts, src: 'photo position' });
        put('wheels:lingaraj', x, z, tries);
      }
    }
    return out;
  });
}
