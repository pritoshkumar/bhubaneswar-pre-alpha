// Walls and gates on the street side of yards. MODELLED: the map has no plot boundaries here. They stand on the line where the world data
// changes from verge to yard, so they never narrow a street, and they close the gaps between houses the way a lane in the Old Town is closed.
import { prism, wall } from '../shared/colliders.js';
import { MeshBuilder, trs } from '../shared/mesh.js';
import { bearingToDir } from '../shared/geo.js';
import { bbox, closestOnRing, closestOnSegment, contains, inwardNormal, pointAlong, segIntersect, toCCW } from '../shared/poly.js';
import { Rng, hash32 } from '../shared/rng.js';
import { facingAxis } from '../landmarks/minor/orient.js';
import { chunkBounds } from '../world/world.js';
import { finishOf } from './details/compoundWallFinish.js';
import { place } from './details/index.js';
import { TRIMS } from './details/style.js';
import { oldness, plansOf } from './plan.js';
import { ALGAE, BILLS, BRICKS, CROWNS, GATES, HEDGE, HEDGES, LEAVES, MOULD, PLOT_WALLS, RAILINGS, SHARDS, WALLS, WASHES, coat } from './style.js';

const STEP = 0.4; // spacing of the samples along a boundary
const CLOSE = 1.6; // a house nearer to the line than this is the boundary itself: behind the thickest hedge 0.9 m have to remain for a walker
const FORECOURT = 7; // offices and halls keep the ground around them open
const IN_FRONT = 16; // no wall between a shop and the street up to this distance
const FENCED = 4; // no wall in front of a fence, a wall or an open ground of the world data that lies this close behind the line
const DEPTH = 3; // metres kept clear before and behind every gate of the world data
const LOOP = 10; // turning loops of vehicles lie within this distance of the end of a street
const STUB = 0.6; // a loose piece of wall shorter than this is left out
const TEMPLE = 25; // plots this close to a temple get a quiet enclosure that hides nothing; round the many small shrines SHRINE will do
const SHRINE = 8;
const WAY_IN = 1.3; // half the width that stays open where people walk up to a temple
const BESIDE = 1.1; // metres kept clear round the mapped outline of a monument: plinths reach a little farther, and one can walk round them
const ROUND = 4.8; // the same round the small shrines of which only a point is mapped
const COURT = 1.8; // the same beside the line of a temple court: its wall is up to 2.3 m thick
const BLOCK = 14.3; // a monastery stands on the lane like a house: no enclosure in front of it, so far to each side of its point
const TANKS = new Set(['bindusagar', 'papanasini']); // water, not temples: their banks are made by the tank module
const WAYS = new Set(['footpath', 'lane', 'carriageway', 'junction', 'service', 'path']);
const STREETS = new Set([...WAYS, 'verge', 'plaza']);

const kept = new WeakMap();
const KEEP = 400;

/**
 * Plots of a chunk: [{ kind, pts: [{ p, q, y }], h, t, seed, look, gate, ends, piers, gaveWay, meets }], cached. Kind `opening` is a gap people walk
 * through. ends: does the wall show its end face; piers: does it stop in the open; gaveWay: what it had to keep clear of, if anything.
 * meets: only for walls that run back from the wall on the street, { deep, pier, wall, along }: they start inside that one, `deep` metres of
 * them, in its end pier if `pier`; 0 = beside it. wall: that wall, where both are of one height; along: the two run nearly side by side.
 */
export function plotsOf(world, cx, cz) {
  let chunks = kept.get(world);
  if (!chunks) kept.set(world, (chunks = new Map()));
  const key = `${cx},${cz}`;
  let plots = chunks.get(key);
  if (!plots) {
    plots = lay(world, cx, cz);
    if (chunks.size >= KEEP) chunks.delete(chunks.keys().next().value);
    chunks.set(key, plots);
  }
  return plots;
}

// ---- where a wall can stand -------------------------------------------------------------------------------------------

/** Stretches of yard outline that look onto a street, with the yard on the left: [{ line, temple }]. */
function borders(world, cx, cz, temples) {
  const b = chunkBounds(cx, cz);
  const cut = (p, q) => [[0, b.minX], [0, b.maxX], [1, b.minZ], [1, b.maxZ]].some(([a, v]) => Math.abs(p[a] - v) < 1e-3 && Math.abs(q[a] - v) < 1e-3);
  const out = [];
  for (const g of world.inChunk('ground', cx, cz)) {
    if (g.kind !== 'yard') continue;
    const temple = templeOf(g.outer, temples);
    if (temple?.wall && gapTo(g.outer, { anchor: temple.anchor, footprint: temple.wall }) < 1.5) continue; // the real enclosure stands here
    const lines = [];
    for (const ring of [g.outer, ...(g.holes ?? []).map((h) => [...h].reverse())]) {
      const n = ring.length;
      const open = ring.map((p, i) => {
        const q = ring[(i + 1) % n];
        if (cut(p, q)) return false;
        const m = inwardNormal(p, q);
        return STREETS.has(world.groundAt((p[0] + q[0]) / 2 - m[0] * 0.12, (p[1] + q[1]) / 2 - m[1] * 0.12).kind);
      });
      const first = open.indexOf(false);
      let line = null;
      for (let k = 0; k < n; k++) {
        const i = (Math.max(0, first) + k) % n;
        if (!open[i]) line = null;
        else {
          if (!line) lines.push((line = [ring[i]]));
          line.push(ring[(i + 1) % n]);
        }
      }
    }
    out.push(...lines.map(straighten).flatMap(unfold).filter((l) => l.length > 1).map((line) => ({ line, temple })));
  }
  return out;
}

/** Drop points that change the line by less than 5 cm. */
function straighten(line) {
  const out = [line[0]];
  for (let i = 1; i < line.length - 1; i++) {
    const a = out.at(-1);
    if (closestOnSegment(line[i][0], line[i][1], a, line[i + 1]).d > 0.05 || Math.hypot(line[i][0] - a[0], line[i][1] - a[1]) > 25) out.push(line[i]);
  }
  out.push(line.at(-1));
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.02);
}

/** Cut a line where it turns back on itself: the yard there is a sliver without room for a wall on either side. */
function unfold(line) {
  const parts = [[line[0]]];
  for (let i = 1; i < line.length; i++) {
    const [a, b, c] = [line[i - 1], line[i], line[i + 1]];
    const back = c && ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1])) < -0.5;
    if (back) parts.push([]);
    else parts.at(-1).push(b);
  }
  return parts;
}

/** Position on a line by distance from its start; n points into the yard. */
function along(line) {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const normals = line.slice(1).map((q, i) => inwardNormal(line[i], q));
  const point = (s) => {
    let i = 1;
    while (i < line.length - 1 && at[i] < s) i++;
    const t = (s - at[i - 1]) / (at[i] - at[i - 1] || 1);
    return { x: line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, z: line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t, n: normals[i - 1], i };
  };
  return { length: at.at(-1), at, normals, point };
}

/** Ground in front of shop fronts: [{ e, s0, s1 }]. */
const forecourts = (world, b) => plansOf(world, b).flatMap((p) => p.items.filter((it) => it.part === 'shopFront').map(({ e, s0, s1 }) => ({ e, s0: s0 - 0.5, s1: s1 + 0.5 })));

// ---- what has to stay open or visible ----------------------------------------------------------------------------------

const off = (ring, x, z) => (contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d);
/** Distance from an outline to a landmark: to its mapped point, or to its own outline where that is nearer. */
const gapTo = (ring, { anchor, footprint }) => Math.min(off(ring, ...anchor), ...(footprint ? [...footprint.map(([x, z]) => off(ring, x, z)), ...ring.map(([x, z]) => off(footprint, x, z))] : []));

/** Temples whose surroundings reach into a chunk: the landmark with `reach`, `wall` (outline of an enclosure in the data) and `look`. */
function templesNear(world, { minX, minZ, maxX, maxZ }) {
  const out = [];
  for (const [key, l] of Object.entries(world.landmarks)) {
    const at = bbox([l.anchor, ...(l.footprint ?? [])]);
    const reach = key.startsWith('shrine_') ? SHRINE : TEMPLE;
    if (TANKS.has(key) || at.minX - reach > maxX || at.maxX + reach < minX || at.minZ - reach > maxZ || at.maxZ + reach < minZ) continue;
    const [x, z] = l.anchor;
    const wall = world.query('barriers', x, z, x, z).find((b) => b.closed && contains(b.pts, x, z))?.pts;
    const r = new Rng(hash32(key, 'enclosure'));
    const [mat, rgb] = r.weighted([[['laterite', LATERITE], 3], [['plaster_old', [232, 224, 204]], 2]]);
    out.push({ ...l, reach, wall, block: /\bmatha?\b/i.test(l.name), look: { mat, rgb, low: r.range(0.62, 0.86), h: r.range(1.42, 1.54), rail: r.pick(RAILINGS) } });
  }
  return out;
}

/** What a wall leaves room round: [{ ring, r }] for a mapped outline, [{ at, r }] for a mapped point. */
const monumentsNear = (world, { minX, minZ, maxX, maxZ }) => Object.entries(world.landmarks).filter(([key]) => !TANKS.has(key))
  .map(([, l]) => (l.footprint ? { ring: l.footprint, r: BESIDE, box: bbox(l.footprint) } : { at: l.anchor, r: ROUND, box: bbox([l.anchor]) }))
  .filter(({ box, r }) => box.minX - r - 2 < maxX && box.maxX + r + 2 > minX && box.minZ - r - 2 < maxZ && box.maxZ + r + 2 > minZ);

/** The temple that a piece of ground belongs to, if any. */
function templeOf(ring, temples) {
  let best = null;
  for (const t of temples) {
    const d = gapTo(ring, t);
    if (d <= t.reach && !(best?.d <= d)) best = { t, d };
  }
  return best?.t ?? null;
}

/** Where people walk up to a temple without a mapped gate: straight ahead of its entrance to the first street or path, else to the nearest one. */
function wayIn(world, key, { anchor: [x, z], axisDeg }) {
  const [dx, dz] = bearingToDir(facingAxis(key, axisDeg));
  for (let d = 3; d <= 45; d += 0.5) {
    const [px, pz] = [x + dx * d, z + dz * d];
    if (world.query('buildings', px, pz, px, pz).some((b) => !b.landmark && contains(b.ring, px, pz))) break;
    if (WAYS.has(world.groundAt(px, pz).kind)) return [px + dx, pz + dz];
  }
  const to = world.nearestStreet(x, z, { maxDist: 70 });
  return to && [to.x, to.z];
}

/** Straight pieces of a fence or wall in the world data: [[p, q]]. */
const sidesOf = ({ pts, closed }) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]).slice(0, closed ? undefined : -1);
/** Gates of all fences and walls in the world data: [{ at, u, half }], u along the opening. */
const gatesOf = (barriers) => barriers.flatMap((f) => (f.gates ?? []).map(({ at, width }) => {
  let best = { d: Infinity };
  for (const [p, q] of sidesOf(f)) {
    const { d } = closestOnSegment(at[0], at[1], p, q);
    if (d < best.d) best = { d, p, q };
  }
  const l = Math.hypot(best.q[0] - best.p[0], best.q[1] - best.p[1]);
  return { at, u: [(best.q[0] - best.p[0]) / l, (best.q[1] - best.p[1]) / l], half: width / 2 + 0.5 };
}));

const deadEnds = new WeakMap();
/** Last points of streets and paths that lead nowhere: [{ at, r }]. Whoever drives in there has to turn round. */
export function streetEnds(world) {
  let list = deadEnds.get(world);
  if (!list) {
    const { edges } = world.streets;
    list = edges.flatMap((e) => [[e.a, e.pts[0]], [e.b, e.pts.at(-1)]].filter(([node]) => world.edgesAt(node).length === 1).map(([, at]) => ({ at, r: e.width / 2 + 1 })));
    deadEnds.set(world, list);
  }
  return list;
}

const loops = new WeakMap();
/**
 * Where vehicles turn round because no other street takes them on: [{ a, b, half }] along the last metres of such a street. The turning loop
 * of src/nav swings out as far as the middle of a lane, a vehicle in it needs 1.5 m more. tests/arch/turning.test.mjs compares with nav.
 */
export function turningPlaces(world) {
  let list = loops.get(world);
  if (!list) {
    list = [];
    for (const e of world.streets.edges) {
      const swing = e.width < 4.2 ? Math.min(1.5, Math.max(0.6, e.width / 2 - 0.7)) : e.width / 4;
      for (const [node, pts] of [[e.a, e.pts], [e.b, [...e.pts].reverse()]]) {
        const others = world.edgesAt(node).filter((o) => o.id !== e.id);
        if (!Object.keys(e.modes).some((m) => m !== 'foot' && e.modes[m] && !others.some((o) => o.modes[m]))) continue;
        const axis = [0.6 + swing, 3, 4.5, LOOP].map((s) => pointAlong(pts, s)).map(({ x, z }) => [x, z]);
        for (let i = 1; i < axis.length; i++) list.push({ a: axis[i - 1], b: axis[i], half: swing + 1.55 });
      }
    }
    loops.set(world, list);
  }
  return list;
}

/** Why a point has to stay open, or null. */
function keptOpen(ctx, x, z) {
  for (const { at, u, half } of ctx.gates) {
    const [dx, dz] = [x - at[0], z - at[1]];
    if (Math.abs(dx * u[0] + dz * u[1]) < half && Math.abs(dx * u[1] - dz * u[0]) < DEPTH) return 'gate';
  }
  for (const { at, r } of ctx.ends) if (Math.hypot(x - at[0], z - at[1]) < r) return 'street end';
  for (const { a, b, half } of ctx.passages) if (closestOnSegment(x, z, a, b).d < half) return 'way in';
  for (const { a, b, half } of ctx.turning) if (closestOnSegment(x, z, a, b).d < half) return 'turning place';
  for (const { a, b, half } of ctx.steps) if (closestOnSegment(x, z, a, b).d < half) return 'steps';
  for (const { ring, at, r } of ctx.monuments) if ((ring ? off(ring, x, z) : Math.hypot(x - at[0], z - at[1])) < r) return 'monument';
  return null;
}
/** Does a straight wall touch such a place with one of its faces? */
const crosses = (ctx, { pts: [a, b] }) => ['p', 'q'].some((side) => {
  const [from, to] = [a[side], b[side]];
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.2));
  return Array.from({ length: n + 1 }, (_, k) => keptOpen(ctx, from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n)).some(Boolean);
});
/** The same for a wall of any thickness, up to that of a hedge, whose street face is at the point; n points to its back. */
const keptClear = (ctx, x, z, n) => keptOpen(ctx, x, z) ?? keptOpen(ctx, x + n[0] * 0.33, z + n[1] * 0.33) ?? keptOpen(ctx, x + n[0] * 0.66, z + n[1] * 0.66);

/** Everything that keeps a wall away, gathered once per chunk. */
function surroundings(world, cx, cz) {
  const { minX, minZ, maxX, maxZ } = chunkBounds(cx, cz);
  const near = (layer, m) => world.query(layer, minX - m, minZ - m, maxX + m, maxZ + m);
  const buildings = near('buildings', 16).map((b) => ({ b, box: bbox(b.ring), reach: b.landmark ? 3 : b.style === 'commercial' ? FORECOURT : CLOSE }));
  const trading = buildings.filter(({ b }) => !b.landmark && !b.backdrop && ['shop', 'mixed'].includes(b.use));
  const passages = [];
  for (const [key, l] of Object.entries(world.landmarks)) {
    if (Math.hypot(l.anchor[0] - (minX + maxX) / 2, l.anchor[1] - (minZ + maxZ) / 2) > 320) continue;
    // Whoever comes from the street has to reach every temple.
    if (l.precinct?.gates.length) {
      for (const { at, width } of l.precinct.gates) {
        const to = world.nearestStreet(at[0], at[1], { maxDist: 70 });
        if (to) passages.push({ a: at, b: [to.x, to.z], half: width / 2 + 1 });
      }
    } else {
      const to = wayIn(world, key, l);
      if (to) passages.push({ a: l.anchor, b: to, half: WAY_IN });
    }
  }
  const barriers = near('barriers', 6);
  const houses = buildings.filter(({ b }) => !b.landmark && !b.backdrop);
  return {
    buildings, passages, barriers,
    homes: houses.filter(({ b }) => b.fronts.length).flatMap(({ b }) => plansOf(world, b)),
    // Steps in front of house doors, with as much ground at their foot as they are wide.
    steps: houses.flatMap(({ b }) => plansOf(world, b)).flatMap((p) => p.flights).map(({ from, dir, n, run, width }) => ({ a: from, b: [from[0] + dir[0] * n * run, from[1] + dir[1] * n * run], half: width / 2 + 0.1 })),
    temples: templesNear(world, { minX, minZ, maxX, maxZ }),
    gates: gatesOf(barriers),
    ends: streetEnds(world).filter(({ at: [x, z], r }) => x > minX - r - 2 && x < maxX + r + 2 && z > minZ - r - 2 && z < maxZ + r + 2),
    turning: turningPlaces(world).filter(({ a: [x, z], half }) => x > minX - half - 4 && x < maxX + half + 4 && z > minZ - half - 4 && z < maxZ + half + 4),
    shops: trading.flatMap(({ b }) => forecourts(world, b)),
    precincts: near('zones', 2).filter((z) => z.kind === 'temple_precinct'),
    monuments: monumentsNear(world, { minX, minZ, maxX, maxZ }),
    open: near('green', FENCED + 1).map((g) => g.outer),
    water: near('water', 2),
  };
}

/** The same surroundings without the buildings and steps that no point of this line comes near. Enclosures also keep clear of monasteries. */
function nearTo(ctx, line, enclosure) {
  const at = bbox(line);
  const touches = (box, reach) => box.minX - reach <= at.maxX && box.maxX + reach >= at.minX && box.minZ - reach <= at.maxZ && box.maxZ + reach >= at.minZ;
  return {
    ...ctx,
    buildings: ctx.buildings.filter(({ box, reach }) => touches(box, reach)),
    steps: ctx.steps.filter(({ a, b, half }) => touches(bbox([a, b]), half + 1)),
    monuments: enclosure ? [...ctx.monuments, ...ctx.temples.filter((t) => t.block).map((t) => ({ at: t.anchor, r: BLOCK }))] : ctx.monuments,
  };
}

/** What stands in the way at a point of the line: { d, b } = a building d metres behind it, { stop: why } = no wall here at all, null = free. */
function inTheWay(ctx, { x, z, n }) {
  const open = keptClear(ctx, x, z, n);
  if (open) return { stop: open };
  for (const q of ctx.precincts) if (off(q.ring, x, z) < COURT) return { stop: 'precinct' };
  for (const w of ctx.water) if (off(w.outer, x, z) < 1.5) return { stop: 'water' };
  for (const { e, s0, s1 } of ctx.shops) {
    const [dx, dz] = [x - e.a[0], z - e.a[1]];
    const [s, w] = [dx * e.u[0] + dz * e.u[1], dx * e.n[0] + dz * e.n[1]];
    if (s > s0 && s < s1 && w > 0 && w < IN_FRONT) return { stop: 'shop' };
  }
  for (const f of ctx.barriers) {
    for (const [p, q] of sidesOf(f)) if (closestOnSegment(x, z, p, q).d < (f.closed ? COURT : 0.8) || (f.kind !== 'barricade' && segIntersect([x, z], [x + n[0] * FENCED, z + n[1] * FENCED], p, q))) return { stop: 'barrier' };
  }
  for (const ring of ctx.open) if ([0, 0.5, 1].some((k) => contains(ring, x + n[0] * FENCED * k, z + n[1] * FENCED * k))) return { stop: 'open ground' };
  let hit = null;
  for (const { b, box, reach } of ctx.buildings) {
    if (x < box.minX - reach || x > box.maxX + reach || z < box.minZ - reach || z > box.maxZ + reach) continue;
    if (contains(b.ring, x, z)) return { d: 0, b };
    const [from, to] = [[x - n[0] * 0.4, z - n[1] * 0.4], [x + n[0] * reach, z + n[1] * reach]];
    for (let i = 0; i < b.ring.length; i++) {
      const c = segIntersect(from, to, b.ring[i], b.ring[(i + 1) % b.ring.length]);
      if (!c) continue;
      const d = Math.max(0, c.t * (reach + 0.4) - 0.4);
      if (!hit || d < hit.d) hit = { d, b };
    }
  }
  return hit;
}

/** Free stretches of a line: [{ s0, s1, before, after }]; before and after say what ends them. */
function freeRuns(ctx, path) {
  const n = Math.max(1, Math.ceil(path.length / STEP));
  const state = Array.from({ length: n + 1 }, (_, k) => inTheWay(ctx, path.point((path.length * k) / n)));
  const edge = (free, busy) => {
    let [f, q] = [free, busy];
    let what = inTheWay(ctx, path.point(q));
    for (let i = 0; i < 4; i++) {
      const m = (f + q) / 2;
      const w = inTheWay(ctx, path.point(m));
      if (w) [q, what] = [m, w];
      else f = m;
    }
    return [f, what];
  };
  /** At a chunk border the line goes on next door. Does it have to stop there before a wall is worth building? */
  const beyond = (s, dir) => {
    const { x, z, n: m } = path.point(s);
    for (const d of [0.3, 0.6, 0.9]) {
      const why = keptClear(ctx, x + dir * m[1] * d, z - dir * m[0] * d, m);
      if (why) return { stop: why };
    }
    return null;
  };
  const runs = [];
  for (let k = 0; k <= n; k++) {
    if (state[k]) continue;
    let j = k;
    while (j < n && !state[j + 1]) j++;
    const pos = (i) => (path.length * i) / n;
    const [s0, before] = k > 0 ? edge(pos(k), pos(k - 1)) : [0, beyond(0, -1)];
    const [s1, after] = j < n ? edge(pos(j), pos(j + 1)) : [path.length, beyond(path.length, 1)];
    if (s1 - s0 > 0.12) runs.push({ s0, s1, before, after });
    k = j;
  }
  return runs;
}

// ---- plots ------------------------------------------------------------------------------------------------------------

function lay(world, cx, cz) {
  const plots = [];
  const { minX, minZ, maxX, maxZ } = chunkBounds(cx, cz);
  if (![[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]].some(([x, z]) => world.inCoverage(x, z))) return plots;
  const ctx = surroundings(world, cx, cz);
  for (const { line, temple } of borders(world, cx, cz, ctx.temples)) {
    const path = along(line);
    const here = nearTo(ctx, line, !!temple);
    const doors = ctx.homes.map((p) => doorOn(p, path)).filter(Boolean).sort((a, b) => a.s - b.s);
    const runs = freeRuns(here, path);
    if (temple) {
      enclose(world, ctx, path, runs, doors, temple.look, plots);
      continue;
    }
    for (const run of runs) {
      const len = run.s1 - run.s0;
      const mid = path.point((run.s0 + run.s1) / 2);
      if (!world.inCoverage(mid.x, mid.z)) continue;
      const seed = hash32(Math.round(mid.x * 4), Math.round(mid.z * 4), 'plots');
      if (len < 1.1) {
        if (run.before?.b && run.after?.b) plots.push(...slot(world, ctx, path, run, seed));
        continue;
      }
      split(world, ctx, path, run, doors, new Rng(seed), plots);
    }
  }
  return plots;
}

/** The place on the line opposite the front door of a house that stands behind it. */
function doorOn(p, path) {
  if (!p.door) return null;
  const [x, z] = place(p.door.e, p.door.s, 0);
  let best = null;
  for (let i = 1; i < path.at.length; i++) {
    const [a, q] = [path.point(path.at[i - 1]), path.point(path.at[i])];
    const c = closestOnSegment(x, z, [a.x, a.z], [q.x, q.z]);
    const n = path.normals[i - 1];
    if (c.d < CLOSE || c.d > 15 || ((x - c.x) * n[0] + (z - c.z) * n[1]) / c.d < 0.8) continue;
    if (!best || c.d < best.d) best = { s: path.at[i - 1] + c.t * (path.at[i] - path.at[i - 1]), d: c.d, look: p.look };
  }
  return best;
}

/** Points of a line between two distances along it. */
const stretch = (path, s0, s1) => [path.point(s0), ...path.at.filter((v) => v > s0 + 0.05 && v < s1 - 0.05).map((v) => path.point(v)), path.point(s1)].map((q) => [q.x, q.z]);

/**
 * Round a temple without an enclosure in the data: one low plain wall with an iron railing, so that the monument is seen from the lane.
 * Such railings are usual round protected monuments, but no source shows this one. Openings are plain gaps, at the way in and at house doors.
 */
function enclose(world, ctx, path, runs, doors, look, plots) {
  const gap = (s0, s1) => {
    const [a, b] = [path.point(s0), path.point(s1)];
    plots.push(finish(world, { kind: 'opening', h: 0, t: 0.3, line: [[a.x, a.z], [b.x, b.z]] }));
  };
  /** Half the length of line to leave out at a house door: round a corner it takes more of it to get 1.1 m of clear width. */
  const halfAt = (s) => {
    let half = 0.6;
    for (; half < 1.2; half += 0.1) {
      const [a, b] = [path.point(s - half), path.point(s + half)];
      if (Math.hypot(b.x - a.x, b.z - a.z) > 1.1) break;
    }
    return half;
  };
  runs.forEach((run, i) => {
    const mid = path.point((run.s0 + run.s1) / 2);
    if (!world.inCoverage(mid.x, mid.z)) return;
    let from = run.s0;
    for (const door of [...doors.map(({ s }) => ({ s, half: halfAt(s) })).filter(({ s, half }) => s - half > run.s0 && s + half < run.s1), null]) {
      if (door && door.s - door.half < from) continue;
      const to = door ? door.s - door.half : run.s1;
      if (to - from > STUB) {
        const own = { kind: 'railing', h: look.h, t: 0.3, seed: hash32(Math.round(from * 8), 'railing'), enclosure: look };
        const [a, b] = [from === run.s0 ? ending(world, ctx, path, from, run.before, own) : INNER, to === run.s1 ? ending(world, ctx, path, to, run.after, own, own.t) : INNER];
        plots.push(...joined(finish(world, {
          ...own, line: stretch(path, from, to), ends: [a.open, b.open], piers: [a === INNER || !!a.why, b === INNER || !!b.why], gaveWay: [a.why, b.why],
        }), a, b));
      }
      if (door) gap(to, (from = door.s + door.half));
    }
    const next = runs[i + 1];
    if (['way in', 'gate', 'steps'].includes(run.after?.stop) && next?.before?.stop && next.s0 - run.s1 < 5) gap(run.s1, next.s0);
  });
}

/** A gap too narrow for a plot, between two houses: closed by a piece of rough wall set back a little. */
function slot(world, ctx, path, run, seed) {
  const r = new Rng(seed);
  const end = (s, what) => {
    const q = path.point(s);
    const d = what.d + 0.12;
    return [q.x + q.n[0] * d, q.z + q.n[1] * d];
  };
  const [a, b] = [end(run.s0 - 0.05, run.before), end(run.s1 + 0.05, run.after)];
  const wall = finish(world, { kind: r.pick(['laterite', 'brick', 'plaster', 'plaster']), h: r.range(1.7, 2.4), t: 0.15, seed, line: [a, b], ends: [false, false], plain: true });
  return crosses(ctx, wall) ? [] : [wall];
}

function split(world, ctx, path, run, doors, r, plots) {
  const at = path.point((run.s0 + run.s1) / 2);
  const core = oldness(world, at.x, at.z);
  const own = doors.filter((d) => d.s > run.s0 + 1 && d.s < run.s1 - 1);
  // Plot limits, kept clear of the gates.
  const marks = [run.s0];
  while (run.s1 - marks.at(-1) > 9) {
    let s = marks.at(-1) + r.range(6, 13);
    const gate = own.find((d) => Math.abs(d.s - s) < 2.2);
    if (gate) s = gate.s + 2.3;
    if (run.s1 - s < 3) break;
    marks.push(s);
  }
  marks.push(run.s1);
  let last = null;
  for (let k = 0; k + 1 < marks.length; k++) {
    const [s0, s1] = [marks[k], marks[k + 1]];
    const door = own.find((d) => d.s > s0 + 0.9 && d.s < s1 - 0.9);
    const names = Object.keys(PLOT_WALLS).filter((q) => (q !== 'open' || (!door && last?.kind !== 'open' && s1 - s0 > 4)) && (q !== 'laterite_low' || !door));
    // The next owner seldom built the same wall.
    const again = (q) => (last && last.kind.slice(0, 5) === q.slice(0, 5) ? 0.15 : 1);
    const kind = r.weighted(names.map((q) => [q, (PLOT_WALLS[q].old * core + PLOT_WALLS[q].new * (1 - core)) * again(q)]));
    const own1 = kind === 'open' ? { kind } : { kind, h: r.range(...r.pick(PLOT_WALLS[kind].h)), t: PLOT_WALLS[kind].t };
    const seed = hash32(r.seed, k);
    if (kind === 'open') {
      if (last) plots.findLast((q) => q.piers).piers[1] = true;
      // The neighbours' yards still end somewhere: their side walls run back from the street.
      for (const [s, on, meets] of [[s0, k > 0, { deep: last?.t, pier: last?.kind !== 'fence' }], [s1, k + 2 < marks.length, { deep: 0 }]]) if (on) plots.push(...sideWall(world, ctx, path, s, r, meets));
    } else {
      const gate = door ? { s: door.s - s0, width: door.d > 3.2 && s1 - s0 > 6 && r.chance(0.6) ? r.range(2.4, 3) : r.range(1, 1.25) } : s1 - s0 > 5 && r.chance(0.22) ? { s: r.range(1.8, s1 - s0 - 1.8), width: 1.1 } : null;
      if (gate) {
        const beside = gate.width / 2 + STUB + 0.05;
        gate.s = Math.min(s1 - s0 - beside, Math.max(beside, gate.s));
        gate.open = r.chance(0.3); // garden gates are often left standing open
      }
      const a = k === 0 ? ending(world, ctx, path, run.s0, run.before, { ...own1, seed }) : INNER;
      const b = k + 2 === marks.length ? ending(world, ctx, path, run.s1, run.after, { ...own1, seed }, own1.t) : INNER;
      plots.push(...joined(finish(world, {
        ...own1, seed, line: stretch(path, s0, s1), gate, look: door?.look, ends: [a.open, b.open], piers: [last?.kind === 'open' || !!a.why, !!b.why], gaveWay: [a.why, b.why],
      }), a, b));
    }
    last = own1;
  }
}

const INNER = { open: true, returns: [] }; // where a wall meets the next one of the same run
/**
 * How the end of a run looks: { open, why, returns }. At a house that stands further back a return closes the gap; the end is open where
 * something had to stay clear, and `why` says what. The thickness of a return lies on the side of the smaller s: beside the wall at the start
 * of a run, inside it at the end, `deep` metres of it.
 */
function ending(world, ctx, path, s, what, own, deep = 0) {
  if (!what?.b) return { open: true, why: what?.stop, returns: [] };
  if (what.d < 0.2) return { open: false, returns: [] };
  const q = path.point(s);
  const line = [[q.x, q.z], [q.x + q.n[0] * (what.d + 0.08), q.z + q.n[1] * (what.d + 0.08)]];
  const wall = finish(world, { ...own, seed: hash32(own.seed, 'return'), line, ends: [true, false], plain: true, meets: { deep } });
  return crosses(ctx, wall) ? { open: true, why: 'steps', returns: [] } : { open: false, returns: [wall] };
}

/** A wall with the returns at its ends, which learn what they need to know of it. Where a run starts in a corner its return can go the same way. */
function joined(wall, a, b) {
  const way = ({ pts: [p, q] }) => Math.atan2(q.p[1] - p.p[1], q.p[0] - p.p[0]);
  for (const v of a.returns) v.meets.along = Math.cos(way(v) - way(wall)) > 0.7;
  for (const v of b.returns) v.meets.wall = wall;
  return [wall, ...a.returns, ...b.returns];
}

/** Wall between two yards, from the street towards the first thing in its way; `meets` as for a return. */
function sideWall(world, ctx, path, s, r, meets) {
  const q = path.point(s);
  const want = r.range(5, 11);
  const free = (x, z) => world.groundAt(x, z).kind === 'yard'
    && ![-0.35, 0, 0.35].some((v) => keptOpen(ctx, x + q.n[1] * v, z - q.n[0] * v))
    && !ctx.buildings.some(({ b, box }) => x > box.minX - 1 && x < box.maxX + 1 && z > box.minZ - 1 && z < box.maxZ + 1 && off(b.ring, x, z) < 0.95)
    && !ctx.barriers.some((f) => sidesOf(f).some(([a, b]) => closestOnSegment(x, z, a, b).d < COURT))
    && !ctx.open.some((ring) => off(ring, x, z) < STUB);
  let d = 0.4;
  while (d < want && free(q.x + q.n[0] * d, q.z + q.n[1] * d)) d += 0.4;
  if (d < 2) return [];
  const kind = r.pick(['laterite', 'laterite_low', 'brick', 'plaster']);
  const line = [[q.x, q.z], [q.x + q.n[0] * (d - 0.4), q.z + q.n[1] * (d - 0.4)]];
  return [finish(world, { kind, h: r.range(...r.pick(PLOT_WALLS[kind].h)), t: PLOT_WALLS[kind].t, seed: hash32(r.seed, 'side', Math.round(s * 10)), line, ends: [true, true], plain: true, meets })];
}

/** Ground heights and mitred back face: what the mesh and the colliders share. */
function finish(world, w) {
  const { t } = w;
  let { line } = w;
  for (;;) {
    const normals = line.slice(1).map((q, i) => inwardNormal(line[i], q));
    w.pts = line.map((p, i) => {
      const [a, b] = [normals[Math.max(0, i - 1)], normals[Math.min(normals.length - 1, i)]];
      const k = Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
      return { p, q: [p[0] + ((a[0] + b[0]) * t) / k, p[1] + ((a[1] + b[1]) * t) / k], y: world.terrainAt(p[0], p[1]) };
    });
    // On a tight bend a short piece has no back face left; the bend is then cut off.
    const bad = line.length < 3 ? -1 : w.pts.slice(1).findIndex(({ p, q }, i) => (q[0] - w.pts[i].q[0]) * (p[0] - w.pts[i].p[0]) + (q[1] - w.pts[i].q[1]) * (p[1] - w.pts[i].p[1]) < 1e-3);
    if (bad < 0) break;
    line = line.filter((_, i) => i !== (bad > 0 ? bad : 1));
  }
  if (w.gate) w.gate = seat(w.pts, w.gate) ?? seat(w.pts, { ...w.gate, width: 1 });
  w.pts = follow(world, w);
  return w;
}

/** More points where the ground bends under a long piece, but none in a gate: it stands in one straight piece. */
function follow(world, { pts, gate }) {
  const bend = (a, b, from) => {
    const l = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    let worst = { d: 0.05 };
    for (let s = 1; s < l - 0.5; s += 1) {
      if (gate && Math.abs(from + s - gate.s) < gate.width / 2 + 0.3) continue;
      const m = between(a, b, s / l);
      const y = world.terrainAt(...m.p);
      if (Math.abs(y - m.y) > worst.d) worst = { d: Math.abs(y - m.y), m: { ...m, y }, s };
    }
    return worst.m ? [...bend(a, worst.m, from), ...bend(worst.m, b, from + worst.s)] : [b];
  };
  const out = [pts[0]];
  let from = 0;
  for (let i = 1; i < pts.length; i++) {
    out.push(...bend(pts[i - 1], pts[i], from));
    from += Math.hypot(pts[i].p[0] - pts[i - 1].p[0], pts[i].p[1] - pts[i - 1].p[1]);
  }
  return out;
}

/** A gate stands in one straight piece of the line, clear over its whole depth: it moves to the nearest that is long enough for it. */
function seat(pts, gate) {
  const span = (i, side) => Math.hypot(pts[i + 1][side][0] - pts[i][side][0], pts[i + 1][side][1] - pts[i][side][1]);
  let [from, best] = [0, null];
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = span(i, 'p');
    const width = gate.width / Math.min(1, span(i, 'q') / l); // on the inside of a bend the back of the wall is shorter
    const beside = width / 2 + 0.15;
    const s = Math.min(from + l - beside, Math.max(from + beside, gate.s));
    if (l > 2 * beside && (!best || Math.abs(s - gate.s) < Math.abs(best.s - gate.s))) best = { ...gate, s, width };
    from += l;
  }
  return best;
}

// ---- drawing ----------------------------------------------------------------------------------------------------------

const lerp = (a, b, t) => a + (b - a) * t;
const between = (a, b, t) => ({ p: [lerp(a.p[0], b.p[0], t), lerp(a.p[1], b.p[1], t)], q: [lerp(a.q[0], b.q[0], t), lerp(a.q[1], b.q[1], t)], y: lerp(a.y, b.y, t) });

/** Pieces of a plot wall: [{ a, b, gate? }] about `size` metres long, with the gate cut out. */
function pieces(w, size) {
  const out = [];
  let from = 0;
  for (let i = 0; i + 1 < w.pts.length; i++) {
    const [a, b] = [w.pts[i], w.pts[i + 1]];
    const l = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    if (l < 0.02) continue;
    const g = w.gate && w.gate.s >= from && w.gate.s < from + l ? w.gate : null;
    const half = g ? Math.min(g.width / 2, l / 2 - 0.1) : 0;
    const mid = g ? Math.min(l - half - 0.05, Math.max(half + 0.05, g.s - from)) : 0;
    const spans = g && half > 0.35 ? [[0, mid - half], [mid - half, mid + half, true], [mid + half, l]] : [[0, l]];
    for (const [s0, s1, gate] of spans) {
      if (s1 - s0 < 0.02) continue;
      const n = gate ? 1 : Math.max(1, Math.round((s1 - s0) / size));
      for (let k = 0; k < n; k++) out.push({ a: between(a, b, (s0 + ((s1 - s0) * k) / n) / l), b: between(a, b, (s0 + ((s1 - s0) * (k + 1)) / n) / l), gate, length: (s1 - s0) / n });
    }
    from += l;
  }
  return out;
}

const LIMEWASH = WALLS.plaster_old[0][1].map(([{ rgb }, weight]) => [rgb, weight]);
const CEMENT = [226, 220, 208];
const LATERITE = [255, 255, 255];
const mix = (rgb, tint, k) => rgb.map((v, i) => v * (1 - k * (1 - tint[i])));

export function drawPlots(plots, lod) {
  const mb = new MeshBuilder();
  for (const w of plots) draw(mb, w, lod);
  return mb.build();
}

const PIECE = { plaster: 2.9, jali: 2.9, brick: 2.6, laterite: 2.6, laterite_low: 1.7, railing: 2.4, hedge: 0.42, fence: 2.4 }; // drawn in pieces so long
const LIP = 0.035; // how far the widest coping stands out
const HIGH = { coping: 0.06, glass: 0.06, spikes: 0.06, edge: 0.11, blocks: 0.13 }; // what finishes a wall stands so far above it
const ASIDE = 0.008; // what keeps two walls that meet out of one plane
const SUNK = 0.06; // an end that a post or a pier hides stops so far behind the end face of that: in one plane the two would flicker

const POST = 0.34; // width of a gate post
const CAP = 0.08; // thickness of the slab on it
const gateHeight = (w) => Math.max(1.35, Math.min(1.9, w.h + 0.05));
/** Where gate posts end, under their caps: a little higher where the top of a tall wall would lie level with a face of the cap. */
function postTop(w) {
  const top = gateHeight(w) + 0.18;
  return [0, -CAP, ...Object.values(HIGH).map((v) => v - CAP)].some((v) => Math.abs(w.h + v - top) < 0.004) ? top + 0.01 : top;
}

/**
 * A pier is { a, b, lo, hi, top }: from a to b along its wall, from lo to hi across it. This one stands where a wall stops in the open, inside its
 * length; null where the last piece is too short for it.
 */
function endPier(w, list, end) {
  const { a, b, length } = list.at(-end);
  if (!w.piers?.[end] || w.kind === 'fence' || length < 0.3) return null;
  const wide = Math.min(0.36, length * 0.6) / length;
  const [from, to] = end ? [between(a, b, 1 - wide), b] : [a, between(a, b, wide)];
  return { a: from, b: to, lo: -0.06, hi: w.t + 0.06, top: w.h + (w.enclosure ? 0.05 : 0.12) };
}

const PIER = { plaster: 0.24, jali: 0.24, brick: 0.34 }; // width of the piers along a wall
/** The pier at the start of piece k, or null. Beside an opening the gate post takes its place, also round a bend, at a loose end the end pier. */
function pierAt(w, list, k) {
  const { a, b, length } = list[k];
  if (!PIER[w.kind] || length < 1.2 || (k === 0 && w.piers?.[0])) return null;
  if (list[k - 1]?.gate || (list[k - 2]?.gate && list[k - 1].length < POST + 0.05)) return null;
  const wide = PIER[w.kind];
  const pier = { a, b: between(a, b, wide / length), lo: -0.05, hi: w.t + 0.05, top: w.h + (w.kind === 'jali' ? 0.02 : 0.1) };
  if (k || !w.meets) return pier;
  // The first pier of a wall that meets another one stands round the corner, but not out of the end of that one. Side walls of two yards may
  // stand so close that their piers touch: those at the start and at the end of a run are not in one plane.
  const { deep } = w.meets;
  const [s0, s1] = deep ? [-0.046, wide] : [-0.04, wide - 0.006];
  return { ...pier, a: between(a, b, s0 / length), b: between(a, b, s1 / length), lo: deep && !w.meets.pier ? -0.05 : 0.006, hi: w.t + 0.08 };
}

const drawPier = (mb, w, { a, b, lo, hi, top }) => slab(mb, a, b, lo, hi, -0.3, top, top, { t: w.t, foot: 0.62, start: true, end: true });

/** Height of the gate post or end pier that hides an end of piece k near the eye, 0 without one. */
function hiding(w, list, k, end) {
  const next = list[end ? k + 1 : k - 1];
  if (next) return next.gate ? postTop(w) + CAP : 0;
  return endPier(w, list, end)?.top ?? 0;
}

/** A piece without its first `from` and last `to` metres, with the heights of its top there; null when nothing is left of it. */
function without({ a, b, length }, ya, yb, from, to) {
  if (from + to > length - 0.02) return null;
  const [s, e] = [from / length, 1 - to / length];
  return { a: from ? between(a, b, s) : a, b: to ? between(a, b, e) : b, ya: lerp(ya, yb, s), yb: lerp(ya, yb, e) };
}

/** Length of wall between two points of the line, from offset lo to hi behind its front face. */
function slab(mb, a, b, lo, hi, y0, y1a, y1b, { t, foot = 1, start = false, end = false, under = false } = {}) {
  const at = (v, d) => [lerp(v.p[0], v.q[0], d / t), lerp(v.p[1], v.q[1], d / t)];
  const [fa, fb, ra, rb] = [at(a, lo), at(b, lo), at(a, hi), at(b, hi)];
  const v = (p, y) => [p[0], y, p[1]];
  const [la, lb] = [a.y + y0, b.y + y0];
  const [ta, tb] = [a.y + y1a, b.y + y1b];
  const ao = [foot, foot, 1, 1];
  mb.quad(v(fa, la), v(fb, lb), v(fb, tb), v(fa, ta), { v0: y0, ao });
  mb.quad(v(rb, lb), v(ra, la), v(ra, ta), v(rb, tb), { v0: y0, ao });
  mb.quad(v(fa, ta), v(fb, tb), v(rb, tb), v(ra, ta));
  if (start) mb.quad(v(ra, la), v(fa, la), v(fa, ta), v(ra, ta), { v0: y0, ao });
  if (end) mb.quad(v(fb, lb), v(rb, lb), v(rb, tb), v(fb, tb), { v0: y0, ao });
  if (under) mb.quad(v(ra, la), v(rb, lb), v(fb, lb), v(fa, la), { ao: [0.6, 0.6, 0.6, 0.6] });
}

/** Both faces of a masonry wall with what the weather does to them: green film at the foot, black streaks under the top. */
function weathered(mb, a, b, ya, yb, rgb, { algae, mould, u, finish }) {
  const DAMP = 0.42;
  const [ha, hb] = [Math.min(DAMP, ya * 0.6), Math.min(DAMP, yb * 0.6)];
  const l = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
  for (const side of ['p', 'q']) {
    const [c, d] = side === 'p' ? [a, b] : [b, a];
    const [e, f] = [c[side], d[side]];
    const [nx, nz] = [(f[1] - e[1]) / Math.hypot(f[0] - e[0], f[1] - e[1]), (e[0] - f[0]) / Math.hypot(f[0] - e[0], f[1] - e[1])];
    const [hc, hd, tc, td] = side === 'p' ? [ha, hb, ya, yb] : [hb, ha, yb, ya];
    const row = (yc, yd, tint, ao, wear) => {
      mb.rgb = wear ? wear(tint, ...e) : tint;
      const i = mb.vertex(e[0], c.y + yc, e[1], -nx, 0, -nz, u, yc, ao);
      mb.rgb = wear ? wear(tint, ...f) : tint;
      mb.vertex(f[0], d.y + yd, f[1], -nx, 0, -nz, u + l, yd, ao);
      return i;
    };
    const [i, j, k] = [row(-0.3, -0.3, mix(rgb, ALGAE, algae), 200, finish?.foot), row(hc, hd, rgb, 245, finish?.body), row(tc, td, mix(rgb, MOULD, mould), 255, finish?.body)];
    for (const [g, h] of [[i, j], [j, k]]) mb.tri(g, g + 1, h + 1).tri(g, h + 1, h);
  }
}

/** Points on the street face of a piece: s metres along it, y above the ground, out in front of the wall. Repairs, paper and print lie 6 mm apart. */
function faceOf(a, b, length) {
  const n = inwardNormal(a.p, b.p);
  return (s, y, out = 0.012) => [lerp(a.p[0], b.p[0], s / length) - n[0] * out, lerp(a.y, b.y, s / length) + y, lerp(a.p[1], b.p[1], s / length) - n[1] * out];
}

const sheet = (mb, on, s0, s1, y0, y1, out) => mb.quad(on(s0, y0, out), on(s1, y0, out), on(s1, y1, out), on(s0, y1, out));

/** Ragged patch: plaster that is left on brick, or a repair. */
function blot(mb, on, length, top, r) {
  const [w, h] = [r.range(0.3, Math.min(0.9, length * 0.4)), r.range(0.16, top * 0.3)];
  const [s, y] = [r.range(w + 0.05, length - w - 0.05), r.range(h + 0.05, Math.max(h + 0.06, top - h - 0.12))];
  const n = 16;
  const reach = Array.from({ length: n }, () => r.range(0.35, 1.1));
  const rim = Array.from({ length: n }, (_, k) => {
    // Each point follows its neighbours: a trowel leaves lobes, not spikes.
    const [t, q] = [(k / n) * 2 * Math.PI, (reach[(k + n - 1) % n] + 1.4 * reach[k] + reach[(k + 1) % n]) / 3.4];
    return on(s + w * q * Math.cos(t), Math.min(top - 0.04, Math.max(0.02, y + h * q * Math.sin(t))), 0.006);
  });
  const mid = on(s, y, 0.006);
  for (let k = 0; k < n; k++) mb.face(mid, rim[k], rim[(k + 1) % n]);
}

/** An old wall advertisement under a coat of thin limewash: the field shows, brushed out unevenly along its edges. */
function whitewash(mb, on, length, top, r) {
  const wide = r.range(0.45, 0.75) * (length - 0.5);
  const s0 = r.range(0.35, length - wide - 0.15);
  const [y0, y1] = [r.range(0.42, 0.6), top - r.range(0.16, 0.3)];
  if (y1 - y0 < 0.4) return;
  mb.use('plaster_stained', r.pick(WASHES));
  const n = Math.max(3, Math.round(wide / 0.22));
  const rim = Array.from({ length: n + 1 }, (_, k) => [s0 + (wide * k) / n, y0 + r.range(-0.035, 0.035), y1 + r.range(-0.03, 0.03)]);
  for (let k = 0; k < n; k++) {
    const [[sa, la, ta], [sb, lb, tb]] = [rim[k], rim[k + 1]];
    mb.quad(on(sa, la), on(sb, lb), on(sb, tb), on(sa, ta));
  }
}

/** The same printed bill pasted several times in a row, some of them torn: fields of colour and lines, no letters. */
function bills(mb, on, length, top, r) {
  const [paper, print, picture] = r.pick(BILLS);
  const [w, h] = [r.range(0.36, 0.5), r.range(0.5, 0.7)];
  const n = Math.min(r.int(2, 4), Math.floor((length - 0.3) / (w + 0.02)));
  const y = Math.min(top - h - 0.1, r.range(0.7, 1));
  if (y < 0.4) return;
  const [cut, left] = [r.range(0.44, 0.6), r.chance(0.5)];
  const lines = Array.from({ length: 4 }, (_, k) => [0.08 + 0.095 * k, r.range(0.25, 0.44)]); // height and half length
  let s = r.range(0.1, Math.max(0.11, length - n * (w + 0.02) - 0.1));
  for (let k = 0; k < n; k++, s += w + 0.02) {
    const v = y + r.range(-0.05, 0.05);
    const fade = r.range(0.75, 1);
    const ink = (rgb) => mb.use('flat', rgb.map((q) => q * fade));
    const field = (x0, x1, y0, y1) => sheet(mb, on, s + w * x0, s + w * x1, v + h * y0, v + h * y1, 0.018);
    ink(paper);
    if (r.chance(0.3)) {
      const torn = r.range(0.3, 0.7);
      mb.face(on(s, v + h * torn), on(s + w, v + h * 0.9), on(s, v + h)).face(on(s + w, v + h * 0.9), on(s + w, v + h), on(s, v + h));
      continue;
    }
    sheet(mb, on, s, s + w, v, v + h);
    ink(print);
    field(0, 1, 0.84, 0.97);
    for (const [q, half] of lines) field(0.5 - half, 0.5 + half, q, q + 0.045);
    for (const q of [0.55, 0.68]) field(left ? cut + 0.06 : 0.06, left ? 0.94 : 1 - cut - 0.06, q, q + 0.06);
    ink(picture);
    field(left ? 0.05 : 1 - cut, left ? cut : 0.95, 0.48, 0.8);
  }
}

/** Shards set in the mortar of the top, or a row of iron points. */
function defence(mb, a, b, length, top, t, spikes, r) {
  const at = (s, y, d) => {
    const v = between(a, b, s / length);
    return [lerp(v.p[0], v.q[0], d), v.y + top + y, lerp(v.p[1], v.q[1], d)];
  };
  for (let s = 0.08; s < length - 0.08; s += spikes ? 0.16 : r.range(0.1, 0.2)) {
    const [h, w, d] = spikes ? [0.17, 0.012, 0.5] : [r.range(0.03, 0.075), r.range(0.014, 0.035), r.range(0.3, 0.7)];
    if (spikes) mb.use('metal_rust', [200, 188, 178]);
    else mb.use('flat', r.pick(SHARDS));
    const [p, q, o] = [at(s - w, 0, d), at(s + w, 0, d), at(s + (spikes ? 0 : r.range(-w, w)), h, d)];
    mb.face(p, q, o).face(q, p, o);
  }
}

/** Low wall of one colour with an iron railing on it, between masonry piers where it stops in the open. */
function railing(mb, w, r, lod) {
  const { h, t, enclosure: { mat, rgb, low, rail } } = w;
  const list = pieces(w, lod ? 60 : PIECE.railing);
  const phase = r.range(0, 9);
  list.forEach((piece, k) => {
    const { a, b, length } = piece;
    const hides = [0, 1].map((end) => !lod && hiding(w, list, k, end) > 0);
    const back = k === 0 ? w.meets?.deep ?? 0 : 0;
    const [from, to] = [hides[0] ? SUNK : back, hides[1] ? SUNK : 0];
    const open = { t, foot: 0.7, start: k === 0 && !hides[0], end: k === list.length - 1 && !hides[1] };
    const [wall, cap] = [without(piece, low, low, from, to), without(piece, low, low, back ? back + LIP : from, to)];
    mb.use(mat, rgb);
    if (lod) {
      if (wall) slab(mb, wall.a, wall.b, 0, t, -0.3, low + 0.07, low + 0.07, open);
      return;
    }
    if (wall) {
      weathered(mb, wall.a, wall.b, low, low, rgb, { algae: 0.45, mould: 0.2, u: phase + from });
      mb.use(mat, rgb);
      lid(mb, wall.a, wall.b, low, low, t, open);
    }
    if (cap) slab(mb, cap.a, cap.b, w.meets ? 0 : -0.03, t + 0.03, low, low + 0.07, low + 0.07, { t, start: open.start, end: open.end, under: true });
    const at = (s, y) => {
      const v = between(a, b, s / length);
      return [lerp(v.p[0], v.q[0], 0.5), v.y + y, lerp(v.p[1], v.q[1], 0.5)];
    };
    const bar = (s0, s1, y0, y1) => {
      const q = [at(s0, y0), at(s1, y0), at(s1, y1), at(s0, y1)];
      mb.quad(...q).quad(q[1], q[0], q[3], q[2]);
    };
    // The railing stands on the middle of the wall, so it starts on the middle of the wall that this one meets.
    const [s0, s1] = [hides[0] ? SUNK : k === 0 ? back / 2 || 0.02 : 0, length - to];
    if (s1 - s0 < 0.1) return;
    mb.use('metal_paint', rail);
    if (!hides[0]) slab(mb, between(a, b, s0 / length), between(a, b, (s0 + 0.045) / length), t / 2 - 0.022, t / 2 + 0.022, low, h, h, { t, start: true, end: true });
    for (const y of [low + 0.16, h - 0.07]) bar(s0, s1, y, y + 0.035);
    const n = Math.max(1, Math.round(length / 0.14));
    for (let i = 1; i < n; i++) if ((length * i) / n > s0 && (length * i) / n < s1) bar((length * i) / n - 0.008, (length * i) / n + 0.008, low + 0.07, h - 0.03);
  });
  if (!lod) endPiers(mb, w, list, [mat, rgb]);
}

function endPiers(mb, w, list, [mat, rgb]) {
  mb.use(mat, rgb.map((v) => v * 0.95));
  for (const end of [0, 1]) {
    const pier = endPier(w, list, end);
    if (pier) drawPier(mb, w, pier);
  }
}

/**
 * A wall that runs back from the one on the street, as it is drawn: a hair thinner on the side where the end face of that one shows, or a little
 * lower where both run nearly side by side.
 */
function aside(w) {
  if (w.meets.along) return { ...w, h: w.h - 0.05, enclosure: w.enclosure && { ...w.enclosure, low: w.enclosure.low - 0.05 } }; // they slope a little differently
  return w.meets.deep ? { ...w, pts: w.pts.map((v) => ({ ...v, p: [0, 1].map((i) => lerp(v.p[i], v.q[i], ASIDE / w.t)) })) } : w;
}

/** Paint and finish of a masonry wall: the first numbers of its own row. */
function dress(w, r) {
  const laterite = w.kind.startsWith('laterite');
  const painted = !laterite && w.kind !== 'brick';
  const paint = w.look && r.chance(0.6) && w.look.wall.mat.startsWith('plaster') ? w.look.wall.rgb : r.weighted(LIMEWASH);
  const [mat, rgb] = laterite ? ['laterite', LATERITE] : painted ? [r.chance(0.6) ? coat('plaster_stained', paint) : 'plaster_old', paint] : ['brick', r.weighted(BRICKS).rgb];
  const trim = r.pick(TRIMS);
  const broken = w.kind === 'laterite_low';
  const crown = broken ? 'rough' : r.weighted(CROWNS[laterite ? 'laterite' : painted ? 'plaster' : 'brick']);
  const rough = broken ? 0.42 : crown === 'rough' ? 0.08 : crown === 'bare' && !painted ? 0.05 : 0;
  return { laterite, painted, mat, rgb, trim, broken, crown, rough };
}

/** Do this wall and the one it starts in both carry a finish, or neither? One is as high as the other, so undersides or tops would lie in one plane. */
function level(w, { crown, rough }) {
  if (!w.meets.wall) return false;
  const other = dress(w.meets.wall, new Rng(hash32(w.meets.wall.seed, 'draw')));
  return !rough && !other.rough && !HIGH[crown] === !HIGH[other.crown];
}

function draw(mb, plot, lod) {
  const w = plot.meets ? aside(plot) : plot;
  const r = new Rng(hash32(w.seed, 'draw'));
  const { kind, h, t } = w;
  if (kind === 'opening') return;
  if (kind === 'railing') {
    railing(mb, w, r, lod);
    return;
  }
  if (kind === 'hedge' || kind === 'fence') {
    (kind === 'hedge' ? hedge : fence)(mb, w, r, lod);
    return;
  }
  const look = dress(w, r);
  const { laterite, painted, mat, rgb, trim, broken, crown, rough } = look;
  const finish = finishOf(w.seed, laterite ? 'laterite' : painted ? 'plaster' : 'brick');
  const soil = { algae: r.range(0.1, laterite ? 0.5 : 0.95), mould: r.range(0, laterite ? 0.25 : 0.7), u: r.range(0, 9), finish };
  /** A colour as this wall has aged, at a point of its line: for what weathered() does not draw. */
  const worn = (tint, v) => finish.body(tint, ...v.p);
  const show = w.plain || h < 1.3 || kind === 'jali' ? 0 : r.next(); // bills and paint only on the street side of full walls
  const list = pieces(w, lod ? 60 : PIECE[kind]);
  const low = kind === 'jali' ? h * 0.5 : h;
  let before = low + (rough ? r.range(-rough, 0) : 0);
  list.forEach((piece, k) => {
    const { a, b, gate, length } = piece;
    const first = k === 0 || list[k - 1].gate;
    const last = k === list.length - 1 || list[k + 1].gate;
    if (gate) {
      drawGate(mb, w, a, b, length, r, lod);
      return;
    }
    const top = low + (rough ? r.range(-rough, rough * 0.4) : 0);
    // Rough masonry steps where a block is missing; its end face shows at each step.
    const [ya, yb] = broken ? [top, top] : [before, top];
    before = top;
    const pier = lod ? null : pierAt(w, list, k);
    const hides = lod ? [0, 0] : [k === 0 && pier ? pier.top : hiding(w, list, k, 0), hiding(w, list, k, 1)];
    // Inside another wall this one starts a little behind the face of that one, or behind all of it where the two tops would be one plane.
    const deep = k === 0 ? w.meets?.deep ?? 0 : 0;
    const behind = deep && (lod || level(w, look));
    /** The part of the piece that shows when its top lies `high` above the masonry; `more` = metres more to leave out behind another wall. */
    const shown = (high, more) => {
      const from = behind ? deep + more : hides[0] ? SUNK : Math.min(deep, 0.1);
      const q = without(piece, ya, yb, from, hides[1] ? SUNK : 0);
      // An end shows where it is higher than what hides it. Also where a wall stops against a house: beside a veranda, or above a lower wall.
      return q && { ...q, from, open: { t, foot: 0.8, start: (first || broken) && q.ya + high > hides[0], end: (last || broken) && q.yb + high > hides[1] } };
    };
    const wall = shown(0, 0);
    if (lod) {
      mb.use(mat, worn(mix(rgb, ALGAE, soil.algae * 0.2), between(a, b, 0.5)));
      if (wall) slab(mb, wall.a, wall.b, 0, t, -0.3, wall.ya, wall.yb, wall.open);
      return;
    }
    if (wall) {
      mb.use(mat, rgb);
      weathered(mb, wall.a, wall.b, wall.ya, wall.yb, rgb, { ...soil, u: soil.u + wall.from });
      mb.use(mat, worn(rgb, between(a, b, 0.5)));
      lid(mb, wall.a, wall.b, wall.ya, wall.yb, t, wall.open);
    }
    const cap = (mat2, tint, over, high) => {
      const q = shown(high, LIP);
      if (!q) return;
      mb.use(mat2, tint);
      slab(mb, q.a, q.b, w.meets ? 0 : -over, t + over, q.ya, q.ya + high, q.yb + high, { ...q.open, foot: 1, under: true });
    };
    if (crown === 'coping' || crown === 'glass' || crown === 'spikes') cap('concrete', trimmed(trim, painted), LIP, HIGH.coping);
    else if (crown === 'edge') cap('brick', worn(rgb, between(a, b, 0.5)).map((v) => v * 0.86), 0.025, HIGH.edge);
    else if (crown === 'blocks') cap('laterite', worn(LATERITE, between(a, b, 0.5)), 0.03, HIGH.blocks);
    if (crown === 'glass' || crown === 'spikes') defence(mb, a, b, length, (ya + yb) / 2 + HIGH.coping, t, crown === 'spikes', r);
    if (pier) {
      mb.use(mat, worn(rgb, pier.a).map((v) => v * 0.94));
      drawPier(mb, w, pier);
    }
    if (kind === 'jali' && wall) rails(mb, wall.a, wall.b, low + 0.06, h, { ...wall.open, foot: 1 }, w.seed);
    if (length < 1.4) return;
    const on = faceOf(a, b, length);
    // Paper holds on smooth plaster only, and seldom along the whole wall.
    if (painted && k % 3 === w.seed % 3) {
      if (show > 0.76) bills(mb, on, length, top, r);
      else if (show > 0.64) whitewash(mb, on, length, top, r);
    }
    if (kind === 'brick' ? r.chance(0.45) : painted && k % 3 === w.seed % 3 && r.chance(0.4)) {
      mb.use(kind === 'brick' && r.chance(0.5) ? 'plaster_old' : 'concrete', CEMENT);
      blot(mb, on, length, top, r);
    }
  });
  if (!lod) endPiers(mb, w, list, [mat, worn(rgb, w.pts[0])]);
}

const trimmed = (trim, painted) => (painted ? trim.map((v) => (v + 235) / 2) : CEMENT);

/** Top and open ends of a wall whose faces are drawn by weathered(). */
function lid(mb, a, b, ya, yb, t, { start, end }) {
  const v = (p, y) => [p[0], y, p[1]];
  const ao = [0.8, 0.8, 1, 1];
  mb.quad(v(a.p, a.y + ya), v(b.p, b.y + yb), v(b.q, b.y + yb), v(a.q, a.y + ya));
  if (start) mb.quad(v(a.q, a.y - 0.3), v(a.p, a.y - 0.3), v(a.p, a.y + ya), v(a.q, a.y + ya), { v0: -0.3, ao });
  if (end) mb.quad(v(b.p, b.y - 0.3), v(b.q, b.y - 0.3), v(b.q, b.y + yb), v(b.p, b.y + yb), { v0: -0.3, ao });
}

/** Shrubs along the plot line, cut now and then: one closed body whose outline wavers from station to station. Near the eye it is the
 * dark inside of the hedge, behind the leaves of hedgeLeaves(). */
function hedge(mb, w, r, lod) {
  const list = pieces(w, lod ? 60 : PIECE.hedge);
  // Foot, belly and shoulder of both sides: [across the line, share of the height, shade]. The shoulders lean in.
  const PROFILE = [[0.1, -0.05, 0.4], [-0.02, 0.38, 0.75], [0.03, 0.74, 0.95], [0.26, 0.97, 1], [0.74, 0.97, 1], [0.97, 0.74, 0.95], [1.02, 0.38, 0.75], [0.9, -0.05, 0.4]];
  const ring = (v) => {
    const h = w.h * (lod ? 1 : r.range(0.93, 1.07));
    return PROFILE.map(([d, y]) => {
      const q = () => (lod ? 0 : r.range(-0.07, 0.07));
      const e = d + q();
      return [lerp(v.p[0], v.q[0], e), v.y + h * (y + (y > 0 ? q() * 0.8 : 0)), lerp(v.p[1], v.q[1], e)];
    });
  };
  const green = () => r.pick(LEAVES).map((v) => v * (lod ? 1 : 0.68));
  const skin = (a, b) => {
    for (let i = 0; i + 1 < a.length; i++) {
      mb.use('grass', green());
      const [lo, hi] = [PROFILE[i][2], PROFILE[i + 1][2]];
      mb.quad(a[i], b[i], b[i + 1], a[i + 1], { v0: i * 0.4, ao: [lo, lo, hi, hi] });
    }
  };
  /** Rounds an open end off; `from` is the last station, `away` points out of the hedge along the line. */
  const close = (from, away, first) => {
    const mid = [0, 1, 2].map((k) => from.reduce((m, v) => m + v[k], 0) / from.length);
    const tip = from.map((v, i) => [lerp(v[0], mid[0], 0.35) + away[0] * 0.16, i % 7 ? lerp(v[1], mid[1], 0.22) : v[1], lerp(v[2], mid[2], 0.35) + away[1] * 0.16]);
    if (first) skin(tip, from);
    else skin(from, tip);
    const lid = first ? tip : [...tip].reverse();
    mb.use('grass', green(), 0.85);
    for (let i = 1; i + 1 < lid.length; i++) mb.face(lid[0], lid[i], lid[i + 1]);
  };
  /** The round end stays inside the post, the pier or the hedge it stops at. */
  const inside = (k, end) => Math.min(list[k].length / 2, !lod && hiding(w, list, k, end) ? 0.2 : k === 0 && !end && w.meets ? w.meets.deep / 2 : 0) / list[k].length;
  let from = null;
  list.forEach(({ a, b, gate, length }, k) => {
    if (gate) {
      drawGate(mb, w, a, b, length, r, lod);
      from = null;
      return;
    }
    const u = [(b.p[0] - a.p[0]) / length, (b.p[1] - a.p[1]) / length];
    if (!from) {
      from = ring(between(a, b, inside(k, 0)));
      close(from, [-u[0], -u[1]], true);
    }
    const to = ring(between(a, b, 1 - inside(k, 1)));
    skin(from, to);
    if (k === list.length - 1 || list[k + 1].gate) close(to, u, false);
    from = to;
  });
  if (!lod) endPiers(mb, w, list, ['plaster_old', CEMENT]);
}

/** The leaves over the hedges of a chunk: [{ kind, matrix, tint }], one bunch of cards (archetype arch_hedge) every 0.3 m. */
export function hedgeLeaves(plots) {
  return plots.filter((w) => w.kind === 'hedge').flatMap((w) => {
    const r = new Rng(hash32(w.seed, 'leaves'));
    const rgb = r.pick(HEDGES);
    return pieces(w, 0.3).filter((it) => !it.gate).map(({ a, b, length }) => {
      const mid = (i) => (a.p[i] + b.p[i] + a.q[i] + b.q[i]) / 4;
      const along = Math.atan2(-(b.p[1] - a.p[1]) / length, (b.p[0] - a.p[0]) / length);
      const light = r.range(0.82, 1);
      return {
        kind: 'hedge',
        matrix: trs(mid(0), (a.y + b.y) / 2, mid(1), along + (r.chance(0.5) ? Math.PI : 0), 1, (w.h / HEDGE.h) * r.range(0.95, 1.06), w.t / HEDGE.t),
        tint: rgb.map((v) => Math.round(v * light)),
      };
    });
  });
}

/** Cement posts with three or four lines of wire. */
function fence(mb, w, r, lod) {
  const list = pieces(w, lod ? 6 : PIECE.fence);
  const lines = r.pick([[0.35, 0.65, 0.95], [0.28, 0.5, 0.72, 0.95]]);
  list.forEach(({ a, b, gate, length }, k) => {
    if (gate) {
      drawGate(mb, w, a, b, length, r, lod);
      return;
    }
    mb.use('concrete', [226, 220, 208]);
    const wide = Math.min(1, 0.11 / length);
    const post = (p, q) => slab(mb, p, q, 0, w.t, -0.3, w.h, w.h, { t: w.t, foot: 0.7, start: true, end: true });
    // At a gate its post takes the wires, at the end of another fence the last post of that one.
    const gates = [k - 1, k + 1].map((i) => !lod && list[i]?.gate);
    const deep = k === 0 ? w.meets?.deep ?? 0 : 0;
    if (!gates[0] && !deep) post(a, between(a, b, wide));
    if ((k === list.length - 1 || list[k + 1].gate) && !gates[1] && wide < 1) post(between(a, b, 1 - wide), b);
    if (lod) return;
    mb.use('metal_rust', [200, 190, 180]);
    const at = (v, y) => [lerp(v.p[0], v.q[0], 0.5), v.y + y, lerp(v.p[1], v.q[1], 0.5)];
    const [c, d] = [between(a, b, Math.min(length / 2, gates[0] ? POST / 2 : deep / 2) / length), between(a, b, 1 - Math.min(length / 2, gates[1] ? POST / 2 : 0) / length)];
    for (const f of lines) {
      const y = w.h * f;
      mb.quad(at(c, y), at(d, y), at(d, y + 0.012), at(c, y + 0.012)).quad(at(d, y), at(c, y), at(c, y + 0.012), at(d, y + 0.012));
    }
  });
}

/** Two square rails on the low wall, carried by the piers. */
function rails(mb, a, b, y0, y1, open, seed) {
  mb.use('metal_paint', new Rng(seed).pick(GATES));
  for (const f of [0.38, 0.72, 1]) slab(mb, a, b, open.t / 2 - 0.02, open.t / 2 + 0.02, y0 + (y1 - y0) * f - 0.04, y0 + (y1 - y0) * f, y0 + (y1 - y0) * f, { ...open, under: true });
}

/** Gate leaves in plan, hinge first: across the opening, or swung back into the yard. */
function leavesOf(a, b, width, open) {
  const [p, q] = [middle(a), middle(b)];
  const u = [(q[0] - p[0]) / width, (q[1] - p[1]) / width];
  const n = inwardNormal(p, q); // into the yard
  const pair = width > 1.6;
  const lw = pair ? width / 2 : width;
  const leaf = (at, side) => ({ from: at, to: open ? [at[0] + n[0] * lw * 0.98 + side * u[0] * lw * 0.17, at[1] + n[1] * lw * 0.98 + side * u[1] * lw * 0.17] : [at[0] + side * u[0] * lw, at[1] + side * u[1] * lw] });
  return pair ? [leaf(p, 1), leaf(q, -1)] : [leaf(p, 1)];
}

function drawGate(mb, w, a, b, width, r, lod) {
  const { t } = w;
  const [h, top] = [gateHeight(w), postTop(w)];
  const rgb = r.pick(GATES);
  const y = Math.max(a.y, b.y);
  const at = (s, v) => {
    const m = between(a, b, s / width);
    return [lerp(m.p[0], m.q[0], 0.5), v, lerp(m.p[1], m.q[1], 0.5)];
  };
  const bar = (s0, s1, y0, y1) => {
    const q = [at(s0, y + y0), at(s1, y + y0), at(s1, y + y1), at(s0, y + y1)];
    mb.quad(...q).quad(q[1], q[0], q[3], q[2]);
  };
  if (lod) {
    mb.use('metal_paint', rgb.map((v) => v * 0.8));
    if (!w.gate.open) bar(0, width, 0.05, h);
    return;
  }
  // Posts with a cap, on both sides of the opening.
  const paint = w.look?.wall.mat.startsWith('plaster') ? w.look.wall.rgb : r.weighted(LIMEWASH);
  for (const [from, to] of [[-POST, 0], [width, width + POST]]) {
    const [p, q] = [between(a, b, from / width), between(a, b, to / width)];
    mb.use(coat('plaster_stained', paint), paint);
    slab(mb, p, q, -0.04, t + 0.04, -0.3, top, top, { t, foot: 0.62, start: true, end: true });
    mb.use('concrete', [232, 228, 220]);
    const [p1, q1] = [between(a, b, (from - 0.05) / width), between(a, b, (to + 0.05) / width)];
    slab(mb, p1, q1, -0.09, t + 0.09, top, top + CAP, top + CAP, { t, start: true, end: true, under: true });
  }
  mb.use('metal_paint', rgb);
  for (const { from, to } of leavesOf(a, b, width, w.gate.open)) {
    const lw = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const on = (s, v) => [lerp(from[0], to[0], s / lw), y + v, lerp(from[1], to[1], s / lw)];
    const strip = (s0, s1, y0, y1) => {
      const q = [on(s0, y0), on(s1, y0), on(s1, y1), on(s0, y1)];
      mb.quad(...q).quad(q[1], q[0], q[3], q[2]);
    };
    const [s, e] = [0.015, lw - 0.015];
    strip(s, e, 0.07, 0.62); // sheet below, bars above
    for (const v of [0.62, h - 0.05]) strip(s, e, v, v + 0.04);
    const n = Math.max(3, Math.round((e - s) / 0.13));
    for (let i = 0; i <= n; i++) strip(Math.min(e - 0.016, s + ((e - s) * i) / n), Math.min(e, s + ((e - s) * i) / n + 0.016), 0.62, h - 0.02);
  }
}

// ---- what others need to know ---------------------------------------------------------------------------------------

const middle = (v) => [(v.p[0] + v.q[0]) / 2, (v.p[1] + v.q[1]) / 2];
const plans = new WeakMap(); // plots of a chunk -> { walls, gates }

function inPlan(world, cx, cz) {
  const plots = plotsOf(world, cx, cz);
  let v = plans.get(plots);
  if (!v) {
    plans.set(plots, (v = { walls: [], gates: [] }));
    for (const w of plots) {
      if (w.kind === 'opening') {
        const [a, b] = [w.pts[0], w.pts.at(-1)];
        const n = inwardNormal(a.p, b.p);
        v.gates.push({ a: middle(a), b: middle(b), out: [-n[0], -n[1]] });
        continue;
      }
      for (const { a, b, gate, length } of pieces(w, 60)) {
        const at = (s) => middle(between(a, b, s / length));
        if (!gate) v.walls.push({ a: at(0), b: at(length), half: w.t / 2 });
        else {
          const n = inwardNormal(a.p, b.p);
          v.gates.push({ a: at(0), b: at(length), out: [-n[0], -n[1]] });
          v.walls.push(...[[-POST, 0], [length, length + POST]].map(([s0, s1]) => ({ a: at(s0), b: at(s1), half: w.t / 2 + 0.09 })));
        }
      }
    }
  }
  return v;
}

/** Centre lines of all plot walls of a chunk with half their thickness: [{ a, b, half }]. Gates are left out, gate posts are short pieces. */
export const plotWalls = (world, cx, cz) => inPlan(world, cx, cz).walls;

/** Gate openings and the plain gaps in temple enclosures: [{ a, b, out }], a and b on the centre line of the wall, out = unit vector to the street. */
export const plotGates = (world, cx, cz) => inPlan(world, cx, cz).gates;

// ---- colliders --------------------------------------------------------------------------------------------------------

export function plotSolids(plots) {
  const out = [];
  for (const w of plots) {
    if (w.kind === 'opening') continue;
    for (const { a, b, gate, length } of pieces(w, 60)) {
      const [y0, y1] = [Math.min(a.y, b.y) - 0.3, Math.max(a.y, b.y) + w.h + 0.06];
      // The drawn outline and not a line with a radius: the round end of a hedge would close half of the gate beside it.
      if (!gate) {
        out.push(prism(toCCW([a.p, b.p, b.q, a.q]), y0, y1, 'plot:wall'));
        continue;
      }
      const top = Math.max(y1, Math.max(a.y, b.y) + gateHeight(w));
      for (const { from, to } of leavesOf(a, b, length, w.gate.open)) out.push(wall(from, to, 0.04, y0, top, 'plot:gate'));
    }
  }
  return out;
}

/**
 * What stands more than 5 cm out of a wall at the height of a walker's eyes: gate posts with their caps, and piers at its ends and bends. A post ends
 * where the opening begins, and a pier is 5 cm slimmer than drawn, so that people get past as before. Apart from plotSolids(), because src/props
 * works its places out with that one.
 */
export function postSolids(plots) {
  const NEAR = 0.05;
  const out = [];
  const add = (w, { a, b, lo, hi, top }) => {
    const at = (v, s) => [lerp(v.p[0], v.q[0], s / w.t), lerp(v.p[1], v.q[1], s / w.t)];
    out.push(prism(toCCW([at(a, lo), at(b, lo), at(b, hi), at(a, hi)]), Math.min(a.y, b.y) - 0.3, Math.max(a.y, b.y) + top, 'plot:post'));
  };
  for (const w of plots) {
    if (w.kind === 'opening') continue;
    const list = pieces(w, PIECE[w.kind]);
    for (const { a, b, gate, length } of list) {
      if (gate) for (const [s0, s1] of [[-POST - 0.05, 0], [length, length + POST + 0.05]]) add(w, { a: between(a, b, s0 / length), b: between(a, b, s1 / length), lo: -0.09, hi: w.t + 0.09, top: postTop(w) + CAP });
    }
    for (const pier of [endPier(w, list, 0), endPier(w, list, 1), ...list.map((_, k) => pierAt(w, list, k))]) {
      if (!pier) continue;
      const { a, lo, hi } = pier;
      const less = (NEAR * w.t) / Math.hypot(a.q[0] - a.p[0], a.q[1] - a.p[1]); // across a bend a pier stands out farther than from a straight wall
      if (Math.max(-lo, hi - w.t) > less * 1.1) add(w, { ...pier, lo: lo + less, hi: hi - less });
    }
  }
  return out;
}
