// Where animals live. Every place is judged by the same rules as the things in the street (layout/site.js): off the carriageway and the
// footpath, out of precincts, gateways, doors and water, clear of everything that stands there. All of it is MODELLED.
//
// home = { act, body, x, y, z, yaw, side?, pts?, perches? }
//   act   rest (lies there), stand (stands and grazes), stroll (walks along pts and back), roam (wanders between pts), flock (birds on the
//         ground that fly up to `perches`), perch (birds up there), wade (egrets at the water), swim (ducks on pts)
//   pts   [[x, y, z], ...] on ground that is free all the way from one point to the next; side = +1 / -1: when they are walked in this
//         order the open ground away from the street lies to the left / right
import { buildBuilding } from '../../arch/index.js';
import { bbox, closestOnRing, contains, lineLength, pointAlong, signedArea } from '../../shared/poly.js';
import { hash32, makeRng } from '../../shared/rng.js';
import { chunkBounds, chunkOf } from '../../world/world.js';
import { archetypes } from '../catalogue.js';
import { covered, itemsIn } from '../layout/index.js';
import { drainBeside } from '../layout/houses.js';
import { sideNormal, streetEdge, wiresIn } from '../layout/power.js';
import { pullAt } from '../layout/roadside.js';
import { cutOff, facing, gapBetween, gatesOf, nearLane, perWorld, remember, ringOf, roomBeside, standsFree } from '../layout/site.js';

const CATTLE = [-0.55, -1.2, 0.55, 0.8]; // ground box of an animal: x0, z0, x1, z1
const DOG = [-0.4, -0.5, 0.4, 0.5];
const ROUND = 3.2; // metres along a street between two places that are looked at
const NO_WAY = new Set(['footway', 'path', 'steps', 'cycleway']);
const LANES = new Set(['residential', 'unclassified', 'service', 'living_street']);

/** Is the ring free for an animal: rules of the street, things of this module, and the other animals of the chunk? -> height or null */
function freeFor(world, ring, taken, { behind = 0.5, flat = 0.14, gap = 0.25, apart = 0.5, parking = false } = {}) {
  if (taken.some((r) => gapBetween(ring, r) < apart)) return null;
  const spot = standsFree(world, ring, { cores: [], behind, flat, step: 0.5, parking });
  if (!spot) return null;
  const b = bbox(ring);
  const [cx0, cz0] = chunkOf(b.minX - 3, b.minZ - 3);
  const [cx1, cz1] = chunkOf(b.maxX + 3, b.maxZ + 3);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) for (const it of itemsIn(world, cx, cz)) {
    if (Math.abs(it.x - (b.minX + b.maxX) / 2) > 6 || Math.abs(it.z - (b.minZ + b.maxZ) / 2) > 6) continue;
    if (gapBetween(ring, ringOf(it, archetypes[it.archetype].size)) < gap) return null;
  }
  return spot.y;
}

/** Metres from the middle of a street to the ground beside its paving and drain. */
const verge = (world, e, side) => streetEdge(e, side) + drainBeside(world, e, side);

const square = (x, z, half) => ringOf({ x, z, yaw: 0 }, [-half, -half, half, half]);

/** Points along a street side at a fixed distance from its edge, as long as an animal of this width fits: at most `most` metres. */
function strip(world, e, side, s0, off, half, most, box, taken) {
  const len = lineLength(e.pts);
  const at = (s) => {
    if (s < 0 || s > len) return null;
    const p = pointAlong(e.pts, s);
    const n = sideNormal(side, p.dx, p.dz);
    const d = verge(world, e, side) + off;
    const [x, z] = [p.x + n[0] * d, p.z + n[1] * d];
    if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) return null;
    const y = freeFor(world, square(x, z, half), taken, { flat: 0.2 });
    return y === null ? null : [x, y, z];
  };
  const first = at(s0);
  if (!first) return null;
  const pts = [first];
  for (const way of [1, -1]) {
    for (let k = 1; k * 1.1 < most / 2; k++) {
      const p = at(s0 + way * k * 1.1);
      if (!p) break;
      if (way > 0) pts.push(p);
      else pts.unshift(p);
    }
  }
  return pts;
}

/** Up to n points around a centre that an animal can reach from each other in straight lines. */
function patch(world, x, z, r, n, half, rng, taken, parking = false) {
  const y = freeFor(world, square(x, z, r), taken, { flat: 0.4, gap: 0.3, parking });
  if (y === null) return null;
  const inner = r - half;
  return Array.from({ length: n }, () => {
    const [px, pz] = [x + rng.range(-inner, inner), z + rng.range(-inner, inner)];
    return [px, world.groundAt(px, pz).y, pz];
  });
}

/** Places on overhead wires near a box, each { p: [x, y, z], yaw }; none above a lane, where traffic would take the bird for an obstacle. */
const wireSeats = (world, box) => wiresIn(world, box).filter((w) => w.kind === 'ab' || w.kind === 'ht').flatMap((w) => {
  const l = Math.hypot(w.b[0] - w.a[0], w.b[2] - w.a[2]);
  if (l < 12) return [];
  const yaw = facing(-(w.b[2] - w.a[2]) / l, (w.b[0] - w.a[0]) / l);
  return [0.22, 0.3, 0.36, 0.55, 0.63, 0.74]
    .map((t) => ({ p: [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t - 4 * w.sag * t * (1 - t) + 0.015, w.a[2] + (w.b[2] - w.a[2]) * t], yaw }))
    .filter(({ p }) => !nearLane(world, p[0], p[2], 1.4));
});

/** Places on the edge of a flat roof: the top of the drawn parapet over the front. */
function roofSeats(world, b) {
  const f = b.fronts.find((q) => q.main);
  if (!f || f.len < 4) return [];
  const { positions: P } = buildBuilding(world, b, 0);
  const [p, q] = [b.ring[f.i], b.ring[(f.i + 1) % b.ring.length]];
  const [ux, uz] = [(q[0] - p[0]) / f.len, (q[1] - p[1]) / f.len];
  const tops = new Map();
  for (let i = 0; i < P.length; i += 3) {
    const [dx, dz] = [P[i] - p[0], P[i + 2] - p[1]];
    const s = dx * ux + dz * uz;
    if (Math.abs(dx * uz - dz * ux) > 0.16 || s < -0.2 || s > f.len + 0.2) continue;
    const y = Math.round(P[i + 1] * 100) / 100;
    tops.set(y, [...(tops.get(y) ?? []), s]);
  }
  // The highest level that runs along the whole front, not a column end or a stair head.
  const level = [...tops].filter(([, s]) => Math.max(...s) - Math.min(...s) > f.len * 0.8).sort((a, c) => c[0] - a[0])[0];
  if (!level || level[0] < b.baseY + 3) return [];
  const yaw = facing(uz, -ux);
  // Inwards by half the wall: outward is (uz, -ux) for a ring that runs counter-clockwise seen from above.
  const out = contains(b.ring, p[0] + ux * f.len * 0.5 + uz * 0.05, p[1] + uz * f.len * 0.5 - ux * 0.05) ? -1 : 1;
  return [0.18, 0.27, 0.33, 0.52, 0.6, 0.78].map((t) => ({ p: [p[0] + ux * f.len * t - out * uz * 0.06, level[0], p[1] + uz * f.len * t + out * ux * 0.06], yaw: out > 0 ? yaw : yaw + Math.PI }));
}

const flat3 = (seats) => seats.map((s) => [...s.p, s.yaw]);

/** All homes of one chunk. Nothing of a home lies outside its chunk, so chunks never disagree. */
export function homesIn(world, cx, cz) {
  return remember(world, `homes:${cx},${cz}`, () => {
    const out = [];
    if (!covered(world, cx, cz)) return out;
    const taken = [];
    const b = chunkBounds(cx, cz);
    const box = { minX: b.minX + 1.5, minZ: b.minZ + 1.5, maxX: b.maxX - 1.5, maxZ: b.maxZ - 1.5 };
    const inBox = (x, z) => x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ;
    const add = (home) => out.push(home);
    const lie = (body, act, from, x, z, yaw, size, rules) => {
      if (!inBox(x, z) || cutOff(world, from, [x, z])) return false; // nobody lies in a closed yard
      const ring = ringOf({ x, z, yaw }, size);
      const y = freeFor(world, ring, taken, rules);
      if (y === null) return false;
      taken.push(ring);
      add({ act, body, x, y, z, yaw });
      return true;
    };
    for (const g of flocksNear(world, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, 46)) if (inBox(g.x, g.z)) { taken.push(square(g.x, g.z, FLOCK)); g.homes.forEach(add); }
    const edges = [...new Set(world.query('segments', b.minX, b.minZ, b.maxX, b.maxZ).map((s) => s.edge))].filter((e) => !NO_WAY.has(e.cls) && !e.bridge);
    for (const e of edges) {
      const len = lineLength(e.pts);
      for (const side of [1, -1]) for (let k = 0; k * ROUND < len; k++) {
        const rng = makeRng('animals', e.way, Math.round(e.pts[0][0]), Math.round(e.pts[0][1]), side, k);
        const s = (k + rng.next()) * ROUND;
        if (s > len) continue;
        const p = pointAlong(e.pts, s);
        const n = sideNormal(side, p.dx, p.dz);
        const at = (off, along = 0) => [p.x + n[0] * (verge(world, e, side) + off) + p.dx * along, p.z + n[1] * (verge(world, e, side) + off) + p.dz * along];
        if (!inBox(...at(1))) continue;
        const kerb = at(0.05);
        const room = roomBeside(world, ...kerb, n[0], n[1], 6);
        if (room < 0.85) continue; // drain and yard wall: nothing but a bird fits in between
        const { busy, faith } = pullAt(world, e, p.x, p.z);
        const lane = LANES.has(e.cls);
        const along = Math.atan2(-p.dx, -p.dz) + (rng.chance(0.5) ? Math.PI : 0);
        // Cattle, goats and birds on the ground want a wider strip than a dog; the wide places are few, so they are used more often.
        const wide = (metres, chance) => (room > metres ? chance : 0);
        const act = rng.weighted([
          ['cattle_rest', wide(1.9, 0.02 + 0.065 * busy + 0.1 * faith)], ['cattle_stand', wide(1.9, 0.015 + 0.05 * busy + 0.06 * faith)], ['cattle_stroll', wide(1.8, 0.03 + 0.06 * busy + 0.06 * faith)],
          ['dog_rest', wide(1, 0.018 + 0.034 * busy)], ['dog_stroll', 0.02 + 0.034 * busy], ['goats', wide(3, lane ? 0.03 : 0.005)],
          ['crows', wide(2.2, 0.012 + 0.03 * busy)], ['mynas', wide(2.2, 0.01 + 0.014 * busy)], ['none', 1],
        ]);
        if (act === 'none') continue;
        // Somewhere between the kerb and the wall, `half` metres off both.
        const within = (half, reach = 3) => rng.range(half + 0.05, Math.max(half + 0.06, Math.min(room - half - 0.1, reach)));
        if (act === 'cattle_rest' || act === 'cattle_stand') {
          const rest = act === 'cattle_rest';
          const off = within(0.75);
          const yaw = along + rng.range(-0.35, 0.35) + (off > 2 && rng.chance(0.4) ? rng.range(-1, 1) : 0);
          const body = rest ? 'cow_lying' : rng.weighted([['cow', 5], ['bull', 1.5]]);
          if (!lie(body, rest ? 'rest' : 'stand', kerb, ...at(off), yaw, CATTLE)) continue;
          if (rng.chance(rest ? 0.5 : 0.35)) {
            const [bx, bz] = at(off + rng.range(-0.2, 1.2), rng.pick([-1, 1]) * rng.range(2.3, 3.4));
            const other = rest ? rng.weighted([['cow_lying', 3], ['calf', 2], ['cow', 1]]) : rng.weighted([['calf', 3], ['cow', 2]]);
            lie(other, other === 'cow_lying' ? 'rest' : 'stand', kerb, bx, bz, yaw + rng.range(-0.7, 0.7), CATTLE);
          }
          // Cattle egrets keep close to standing cattle.
          if (!rest && rng.chance(0.4)) {
            const [ex, ez] = at(off + 0.4, rng.pick([-1, 1]) * 2.2);
            const pts = inBox(ex, ez) && patch(world, ex, ez, 0.8, 4, 0.2, rng, taken);
            if (pts) add({ act: 'wade', body: 'egret', x: pts[0][0], y: pts[0][1], z: pts[0][2], yaw: rng.range(0, 6.28), pts, perches: flat3(wireSeats(world, b).slice(0, 4)) });
          }
        } else if (act === 'cattle_stroll') {
          const pts = strip(world, e, side, s, within(0.75, 2.6), 0.7, 34, box, taken);
          if (!pts || pts.length < 7) continue;
          for (const q of pts) taken.push(square(q[0], q[2], 0.8));
          add({ act: 'stroll', body: rng.weighted([['cow', 5], ['bull', 2], ['calf', 1]]), x: pts[0][0], y: pts[0][1], z: pts[0][2], yaw: 0, pts, side });
        } else if (act === 'dog_rest') {
          const [x, z] = at(within(0.45, 3.2));
          lie(rng.weighted([['dog_curled', 3], ['dog_asleep', 2]]), 'rest', kerb, x, z, rng.range(0, 6.28), DOG, { behind: 0.12, gap: 0.12 });
        } else if (act === 'dog_stroll') {
          const pts = strip(world, e, side, s, within(0.38, 1.8), 0.34, 46, box, taken);
          if (!pts || pts.length < 8) continue;
          for (const q of pts) taken.push(square(q[0], q[2], 0.4));
          add({ act: 'stroll', body: 'dog', x: pts[0][0], y: pts[0][1], z: pts[0][2], yaw: 0, pts, side });
        } else if (act === 'goats') {
          const count = rng.int(2, 4);
          for (let i = 0; i < count; i++) {
            const [gx, gz] = at(within(1.25, 5), (i - count / 2) * 2.4);
            const pts = inBox(gx, gz) && !cutOff(world, kerb, [gx, gz]) && patch(world, gx, gz, 1.15, 5, 0.45, rng, taken);
            if (!pts) continue;
            taken.push(square(gx, gz, 1.15));
            add({ act: 'roam', body: 'goat', x: pts[0][0], y: pts[0][1], z: pts[0][2], yaw: rng.range(0, 6.28), pts });
          }
        } else {
          const body = act === 'crows' ? 'crow' : 'myna';
          const [x, z] = at(within(1.05));
          const pts = inBox(x, z) && !cutOff(world, kerb, [x, z]) && patch(world, x, z, 1, 6, 0.15, rng, taken);
          const perches = wireSeats(world, { minX: x - 18, minZ: z - 18, maxX: x + 18, maxZ: z + 18 }).filter((q) => Math.hypot(q.p[0] - x, q.p[2] - z) > 4);
          if (!pts || perches.length < 3) continue;
          taken.push(square(x, z, 1));
          const first = rng.int(0, perches.length - 3);
          for (let i = rng.int(1, 3) - 1; i >= 0; i--) add({ act: 'flock', body, x: pts[i][0], y: pts[i][1], z: pts[i][2], yaw: rng.range(0, 6.28), pts: [...pts.slice(i), ...pts.slice(0, i)], perches: flat3([...perches.slice(first + i), ...perches.slice(0, first + i)].slice(0, 5)) });
        }
      }
    }
    perched(world, b, inBox, add);
    atWater(world, b, inBox, add, taken);
    return out;
  });
}

/** Birds that stay up: crows and mynas on wires, pigeons on the parapets of taller houses. */
function perched(world, b, inBox, add) {
  const wires = wiresIn(world, b).filter((w) => w.kind === 'ab' || w.kind === 'ht');
  for (const w of wires) {
    const rng = makeRng('wire', Math.round(w.a[0] * 10), Math.round(w.a[2] * 10), Math.round(w.b[0] * 10), w.kind);
    if (!rng.chance(0.045)) continue;
    const seats = wireSeats(world, b).filter((s) => inBox(s.p[0], s.p[2]) && Math.hypot(s.p[0] - w.a[0], s.p[2] - w.a[2]) < 45);
    if (seats.length < 4) continue;
    const body = rng.weighted([['crow', 3], ['myna', 2], ['pigeon', 1]]);
    const first = rng.int(0, seats.length - 4);
    for (let i = rng.int(1, 4) - 1; i >= 0; i--) {
      const own = [...seats.slice(first + i), ...seats.slice(0, first + i)].slice(0, 5);
      add({ act: 'perch', body, x: own[0].p[0], y: own[0].p[1], z: own[0].p[2], yaw: own[0].yaw, perches: flat3(own) });
    }
  }
  for (const h of world.query('buildings', b.minX, b.minZ, b.maxX, b.maxZ)) {
    if (h.landmark || h.backdrop || h.height < 6.5 || hash32('pigeons', h.seed) % 100 > 4) continue;
    const seats = roofSeats(world, h).filter((s) => inBox(s.p[0], s.p[2]));
    if (seats.length < 6) continue;
    const rng = makeRng('roof', h.seed);
    const body = rng.weighted([['pigeon', 4], ['crow', 1]]);
    for (let i = rng.int(2, 4) - 1; i >= 0; i--) add({ act: 'perch', body, x: seats[i].p[0], y: seats[i].p[1], z: seats[i].p[2], yaw: seats[i].yaw, perches: flat3([...seats.slice(i), ...seats.slice(0, i)].slice(0, 5)) });
  }
}

const FLOCK = 3; // half the side of the square on which a flock feeds
const SEARCH = [4, 0.3, 90]; // a spiral round the place where people feed them: first radius, growth, tries

/** Where people feed pigeons: the forecourt of the Lingaraj temple, the bus stand (F-LING-014), another living temple. */
const feeding = perWorld((world) => [
  ...gatesOf(world).filter((g) => g.key === 'lingaraj' || g.key === 'ananta_vasudeva').map((g) => ({ x: g.at[0] + g.out[0] * 24, z: g.at[1] + g.out[1] * 24, id: `${g.key}:${g.id}`, birds: g.id === 'main' ? 14 : 8 })),
  ...world.pois.filter((p) => p.kind === 'bus_stop' || p.kind === 'bus_station').map((p) => ({ x: p.x, z: p.z, id: p.id ?? 'bus', birds: 12 })),
]);

/** Flock at the i-th of these places: { x, z, homes } on open paving with enough perches, 14 m from the flocks before it, or null. */
const flockOf = (world, i) => remember(world, `flock:${i}`, () => {
  const c = feeding(world)[i];
  const rng = makeRng('flock', c.id);
  const [first, more, tries] = SEARCH;
  const r = FLOCK;
  for (let k = 0; k < tries; k++) {
    const [x, z] = [c.x + Math.cos(k * 2.4) * (first + k * more), c.z + Math.sin(k * 2.4) * (first + k * more)];
    const b = chunkBounds(...chunkOf(x, z));
    if (x - r < b.minX || x + r > b.maxX || z - r < b.minZ || z + r > b.maxZ || flocksNear(world, x, z, 14, i).length) continue;
    const pts = patch(world, x, z, r, 24, 0.25, rng, [], true);
    if (!pts) continue;
    const seats = wireSeats(world, { minX: x - 45, minZ: z - 45, maxX: x + 45, maxZ: z + 45 });
    for (const h of world.query('buildings', x - 45, z - 45, x + 45, z + 45)) if (!h.landmark && h.height > 4 && seats.length < 40) seats.push(...roofSeats(world, h));
    if (seats.length < c.birds) continue;
    seats.sort((p, q) => Math.hypot(p.p[0] - x, p.p[2] - z) - Math.hypot(q.p[0] - x, q.p[2] - z));
    const homes = Array.from({ length: c.birds }, (_, n) => {
      const own = [0, 1, 2, 3, 4, 5].map((q) => pts[(n * 5 + q * 7) % pts.length]);
      return { act: 'flock', body: 'pigeon', x: own[0][0], y: own[0][1], z: own[0][2], yaw: rng.range(0, 6.28), pts: own, perches: flat3([seats[n], seats[(n + 3) % seats.length], seats[(n * 2 + 7) % seats.length]]) };
    });
    return { x, z, homes };
  }
  return null;
});

/** Flocks within r metres of a point; of the first places only, when one of them asks for those before it. */
function flocksNear(world, x, z, r, before = Infinity) {
  const reach = r + SEARCH[0] + SEARCH[1] * SEARCH[2];
  return feeding(world).map((c, i) => (i < before && Math.hypot(c.x - x, c.z - z) < reach ? flockOf(world, i) : null)).filter((f) => f && Math.hypot(f.x - x, f.z - z) < r);
}

/** Egrets along the banks and whistling ducks on the open water of the larger tanks. */
function atWater(world, b, inBox, add, taken) {
  for (const w of world.query('water', b.minX, b.minZ, b.maxX, b.maxZ)) {
    if (w.kind !== 'tank' && w.kind !== 'pond') continue;
    const area = Math.abs(signedArea(w.outer));
    const rng = makeRng('water', w.id, b.minX, b.minZ);
    const ring = [...w.outer, w.outer[0]];
    const len = lineLength(ring);
    let before = null;
    for (let s = rng.range(4, 30); s < len; s += rng.range(26, 70)) {
      const p = pointAlong(ring, s);
      for (const way of [1, -1]) {
        const [x, z] = [p.x + p.dz * way * 1.3, p.z - p.dx * way * 1.3];
        if (!inBox(x, z) || contains(w.outer, x, z) || !['bank', 'grass', 'yard'].includes(world.groundAt(x, z).kind)) continue;
        const pts = [-1.1, -0.4, 0.4, 1.1].map((k) => [x + p.dx * k, z + p.dz * k]).filter(([px, pz]) => !world.waterAt(px, pz)).map(([px, pz]) => [px, world.groundAt(px, pz).y, pz]);
        if (pts.length < 3 || Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1])) > 0.1 || taken.some((r) => gapBetween(r, square(x, z, 1)) < 0.4)) continue;
        if (world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct') || world.query('buildings', x - 1.5, z - 1.5, x + 1.5, z + 1.5).length) continue;
        add({ act: 'wade', body: 'egret', x, y: pts[1][1], z, yaw: facing(-p.dz * way, p.dx * way), pts, perches: before ? [before] : [] });
        before = [x, pts[1][1], z, 0];
      }
    }
    if (area < 1500 || !rng.chance(area > 20000 ? 0.4 : 0.8)) continue;
    // One flock on a slow round that keeps five metres off every bank and island.
    const deep = (x, z) => inBox(x, z) && contains(w.outer, x, z) && closestOnRing(w.outer, x, z).d > 5 && !(w.holes ?? []).some((h) => contains(h, x, z) || closestOnRing(h, x, z).d < 5);
    for (let t = 0; t < 12; t++) {
      const [x, z] = [rng.range(b.minX + 10, b.maxX - 10), rng.range(b.minZ + 10, b.maxZ - 10)];
      const round = Array.from({ length: 10 }, (_, i) => [x + Math.cos(i * 0.628) * (6 + 1.6 * Math.sin(i * 1.9)), w.y, z + Math.sin(i * 0.628) * (4.4 + Math.cos(i * 1.3))]);
      if (!round.every((q) => deep(q[0], q[2]))) continue;
      for (let i = rng.int(4, 8) - 1; i >= 0; i--) {
        const [ox, oz] = [rng.range(-1.6, 1.6), rng.range(-1.6, 1.6)];
        const pts = round.map((q) => [q[0] + ox, q[1], q[2] + oz]);
        add({ act: 'swim', body: 'duck', x: pts[0][0], y: w.y, z: pts[0][2], yaw: 0, pts });
      }
      break;
    }
  }
}
