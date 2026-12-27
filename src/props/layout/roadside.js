// What stands along the streets. Places are drawn per street side from seeds, judged against the rules in site.js, and of two that
// crowd each other the one with the higher rank stays; so every chunk can be worked out on its own.
import { archetypes } from '../catalogue.js';
import { lineLength, pointAlong } from '../../shared/poly.js';
import { hash32, makeRng } from '../../shared/rng.js';
import { drainBeside } from './houses.js';
import { polesIn, sideNormal, streetEdge } from './power.js';
import { arrange, fits } from './scenes.js';
import { WHEELS, coresOf, cutOff, facing, gapBetween, gatesOf, inHouse, perWorld, remember, ringOf, standsFree, stripBeside, toWorld } from './site.js';

const WALK_ONLY = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway']);
const STEP = 3.1; // metres between two places that are considered
const DEEP = 6; // metres beside the street that are looked at
const OFF_WAYS = { wheels: { ...WHEELS, walk: 1 } }; // a line of washing stops whoever walks into it, so it stays 1 m off the ways over open ground
const NARROW = 0.6; // between a drain and the wall of a yard only a row of flower pots has room, and mostly nobody has put one there
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Worship today, so flowers and lamps sell; the ticketed monuments of the ledger only draw snacks and coconuts. */
const LIVING = { lingaraj: { main: 1, north: 0.8, south: 0.45 }, ananta_vasudeva: { west: 0.95 }, yameswar: { main: 0.4 }, chitrakarini: { main: 0.3 } };
const TICKET = new Set(['rajarani', 'mukteswar']);
const TRADE_POI = new Set(['restaurant', 'fast_food', 'hotel', 'mall', 'bus_stop', 'hospital', 'parking_space', 'guest_house', 'atm', 'electronics', 'fuel', 'ticket']);
const BUSY = { primary: 0.3, secondary: 0.36, tertiary: 0.42, unclassified: 0.16, residential: 0.09, living_street: 0.2, service: 0.05 };

/** Points where people gather, with the reach of their pull: [{ x, z, r, pull, faith }]. */
const magnets = perWorld((world) => {
  const out = [];
  for (const g of gatesOf(world)) {
    const faith = LIVING[g.key]?.[g.id] ?? 0;
    const [x, z] = [g.at[0] + g.out[0] * 12, g.at[1] + g.out[1] * 12];
    if (faith) out.push({ x, z, r: 60 + 130 * faith, pull: 0.35 + 0.5 * faith, faith });
    else if (TICKET.has(g.key)) out.push({ x, z, r: 70, pull: 0.3, faith: 0 });
  }
  for (const p of world.pois) if (TRADE_POI.has(p.kind)) out.push({ x: p.x, z: p.z, r: 38, pull: 0.22, faith: 0 });
  const seen = new Map();
  for (const e of world.streets.edges) for (const n of [e.a, e.b]) seen.set(n, [...(seen.get(n) ?? []), e]);
  for (const [n, edges] of seen) {
    const main = edges.filter((e) => BUSY[e.cls] > 0.25).length;
    if (edges.length < 3 || !main) continue;
    const [x, z] = world.streets.nodes[n];
    out.push({ x, z, r: 34, pull: main > 2 ? 0.28 : 0.16, faith: 0 });
  }
  return out;
});

/** How busy a place on street edge e is (0..1), and how close to a living temple (0..1). */
export function pullAt(world, e, x, z) {
  let busy = BUSY[e.cls] ?? 0.05;
  let faith = 0;
  if (e.name === 'Rath Road') busy += 0.08;
  for (const m of magnets(world)) {
    const t = 1 - Math.hypot(m.x - x, m.z - z) / m.r;
    if (t <= 0) continue;
    busy += m.pull * Math.sqrt(t);
    faith = Math.max(faith, m.faith * t);
  }
  return { busy: clamp(busy, 0, 1), faith };
}

/** [scene, weight] for a place, given how busy and how close to a temple it is. */
const mixAt = ({ busy, faith }, e) => {
  const lane = !(BUSY[e.cls] > 0.25);
  const trade = Math.max(0, busy - 0.12);
  return [
    ['flowers', faith > 0.3 ? 5.2 * faith : 0],
    ['flower_mats', faith > 0.2 ? 2.6 * faith : 0],
    ['coconut', 0.4 * trade + 0.9 * faith],
    ['pots', 0.25 * trade + 0.7 * faith],
    ['tea', 1.9 * trade],
    ['cabin', 1.9 * trade],
    ['snack', 1.1 * trade],
    ['fruit', 1.25 * trade],
    ['vegetables', 0.95 * trade],
    ['cane', 0.45 * trade],
    ['cycle_repair', 0.4 * trade],
    ['cycle_wall', 0.42 + 0.3 * trade],
    ['cycle_stand', 0.12 + 0.5 * trade],
    ['motor_wall', lane ? 1.1 : 0.5],
    ['motor_row', 0.35 + 0.9 * trade],
    ['plants', lane ? 0.5 : 0.12],
    ['goods', 0.9 * trade + (lane ? 0.14 : 0)],
    ['parked_cart', 0.22 + 0.2 * trade],
    ['bins', 0.1 + 0.42 * trade],
    ['seat', 0.07 + 0.3 * trade],
    ['pillar', lane ? 0.03 : 0.12],
    ['tank', 0.1 + 0.16 * faith],
    ['pump', lane ? 0.2 : 0.06],
    ['tap', lane ? 0.24 : 0.08],
    ['bricks', lane ? 0.34 : 0.1],
    ['building_site', lane ? 0.4 : 0.1],
    ['washing', lane ? 0.3 : 0],
  ];
};

/** Turns an arrangement at { x, z, yaw } (origin on the edge of the paving or of its drain) into judged parts, or null when its first part does not fit. */
export function settle(world, at, parts, rules) {
  const placed = [];
  for (const [i, [name, lx, lz, turn]] of parts.entries()) {
    const { foot, size, solid } = archetypes[name];
    // z grows away from the street, which is the prop's own +z.
    const [x, z] = toWorld(at, lx, lz);
    const p = { archetype: name, x, z, yaw: at.yaw + (turn ?? 0) };
    const spot = standsFree(world, ringOf(p, foot), { ...rules, cores: coresOf(p, solid) });
    const ring = ringOf(p, size);
    // A part that ends up on the other side of a wall does not belong to the arrangement.
    if (!spot || inHouse(world, ring) || placed.some((q) => gapBetween(ring, q.ring) < 0.02) || (i && cutOff(world, [placed[0].x, placed[0].z], [x, z]))) {
      if (!i) return null;
      continue;
    }
    placed.push({ ...p, y: spot.y, ring });
  }
  return placed;
}

/** Judged places along both sides of one street edge, before neighbours are compared. */
function placesOf(world, e) {
  return remember(world, `places:${e.id}`, () => {
    const out = [];
    if (WALK_ONLY.has(e.cls) || e.bridge) return out;
    const len = lineLength(e.pts);
    for (const side of [1, -1]) {
      const n0 = Math.floor(len / STEP);
      for (let k = 0; k <= n0; k++) {
        const seat = pointAlong(e.pts, Math.min(len, (k + 0.5) * STEP));
        const rng = makeRng('place', Math.round(seat.x * 10), Math.round(seat.z * 10), side);
        const p = pointAlong(e.pts, clamp((k + rng.range(0.15, 0.85)) * STEP, 0, len));
        const pull = pullAt(world, e, p.x, p.z);
        if (!rng.chance((BUSY[e.cls] > 0.25 ? 0.1 : 0.29) + 0.6 * pull.busy ** 1.35)) continue;
        const n = sideNormal(side, p.dx, p.dz);
        const d = streetEdge(e, side) + drainBeside(world, e, side);
        const [x, z] = [p.x + n[0] * d, p.z + n[1] * d];
        const strip = stripBeside(world, x + n[0] * 0.02, z + n[1] * 0.02, n[0], n[1], DEEP);
        const room = strip.room + 0.02;
        const mix = mixAt(pull, e).filter(([scene, w]) => w > 0 && fits(scene, room, strip.by));
        if (!mix.length) continue;
        const at = { x, z, yaw: facing(-n[0], -n[1]) };
        const scene = rng.weighted(room < NARROW ? [...mix, [null, 1.2]] : mix);
        if (!scene) continue;
        const placed = settle(world, at, arrange(scene, rng, room), scene === 'washing' ? OFF_WAYS : {});
        if (!placed) continue;
        out.push({ scene, id: `side:${e.way}:${Math.round(x * 10)}:${Math.round(z * 10)}`, rank: hash32('rank', Math.round(x * 100), Math.round(z * 100)), x: placed[0].x, z: placed[0].z, parts: placed });
      }
    }
    return out;
  });
}

const APART = 1.0; // walkable gap between two arrangements
export const SPREAD = 8; // no arrangement reaches further than this from its first part
const LIKE = 26; // metres between two arrangements of one kind ...
const CLUSTER = new Set(['flowers', 'flower_mats', 'cycle_wall', 'cycle_stand', 'motor_wall', 'motor_row', 'plants', 'goods']); // ... but these come in numbers

/** Of all places that crowd each other keep the one with the highest rank. Poles were there first. */
export function choose(world, candidates, minX, minZ, maxX, maxZ) {
  const poles = polesIn(world, { minX: minX - 3, minZ: minZ - 3, maxX: maxX + 3, maxZ: maxZ + 3 }).map((p) => ringOf(p, archetypes[p.archetype].size));
  const free = candidates.map((c) => {
    const parts = c.parts.filter((q) => !poles.some((r) => gapBetween(r, q.ring) < 0.12));
    return parts.length && parts[0] === c.parts[0] ? { ...c, parts } : null;
  }).filter(Boolean);
  const crowd = (a, b) => {
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    return (d < LIKE && a.scene && a.scene === b.scene && !CLUSTER.has(a.scene)) || (d < SPREAD * 2 && a.parts.some((p) => b.parts.some((q) => gapBetween(p.ring, q.ring) < APART)));
  };
  return free.filter((c) => c.x >= minX && c.x < maxX && c.z >= minZ && c.z < maxZ && !free.some((o) => o !== c && (o.rank > c.rank || (o.rank === c.rank && o.id > c.id)) && crowd(c, o)));
}

/** Everything that considers standing near a box. */
export function placesNear(world, minX, minZ, maxX, maxZ) {
  const edges = new Set();
  const m = LIKE + 8;
  for (const s of world.query('segments', minX - m, minZ - m, maxX + m, maxZ + m)) edges.add(s.edge);
  return [...edges].sort((a, b) => a.id - b.id).flatMap((e) => placesOf(world, e)).filter((c) => c.x > minX - LIKE && c.x < maxX + LIKE && c.z > minZ - LIKE && c.z < maxZ + LIKE);
}
