// Turns one footprint into deterministic descriptions of the houses on it (see lay.js for the vocabulary). Every level of detail, the
// colliders and the sign slots read these plans, so they cannot disagree. Nothing is drawn here, and everything decided here is modelled.
import { flight } from '../shared/colliders.js';
import { localLanding, localLandingOf } from './details/local_landing.js';
import { localShopLandings, localShopLandingsOf } from './details/local_shop_landings.js';
import { bbox, centroid, contains, closestOnRing, segIntersect, signedArea } from '../shared/poly.js';
import { Rng, hash32 } from '../shared/rng.js';
import { ROAD_CLEAR, drainpipe, edgeFrame, gapAhead, lookFor, neighboursOf, place, streetRoom } from './details/index.js';
import { PROGRAMMES, STYLES, TRIMS, programmeName } from './details/style.js';
import { RUN, back, front, vacant } from './fronts.js';
import { argsOf, facing, hang, ledge, over, put, surface } from './lay.js';
import { coveringOf, planFlat, planSloping } from './roof.js';
import { housesOf } from './rows.js';
import { FLOORS, FLOOR_OF, FRAMES, HABITS, SIDES, WALLS, WINDOWS, coat, strong } from './style.js';

const TOUCH = 0.9; // a neighbour's wall closer than this makes a wall blind
const AHEAD = 12.5; // gapAhead looks 12 m far
const NEXT_DOOR = 12; // houses within this distance do not share a kind of paint; it reaches across a lane
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const boxes = new WeakMap(); // ring -> bounding box
/** Do two rings come within m metres of each other, as far as their boxes tell? */
function close(ring, box, m = 0) {
  let q = boxes.get(ring);
  if (!q) boxes.set(ring, (q = bbox(ring)));
  return q.minX <= box.maxX + m && q.maxX >= box.minX - m && q.minZ <= box.maxZ + m && q.maxZ >= box.minZ - m;
}

const kept = new WeakMap(); // world -> { houses, plans }: Maps by building id
const KEEP = 1500;

function cached(world, what, b, make) {
  let store = kept.get(world);
  if (!store) kept.set(world, (store = { houses: new Map(), plans: new Map() }));
  const map = store[what];
  let v = map.get(b.id);
  if (!v) {
    v = make();
    if (map.size >= KEEP) map.delete(map.keys().next().value);
    map.set(b.id, v);
  }
  return v;
}

/** Plans of all houses on one outline: usually one, several where the outline is a row. */
export const plansOf = (world, b) => cached(world, 'plans', b, () => houses(world, b).map((h, _, row) => makePlan(world, h, row)));

/**
 * The same as one plan whose street-side items lie on the edges of the outline itself. For modules that put things in front of buildings
 * (src/props/layout/houses.js); nothing in here draws from it.
 */
export function planOf(world, b) {
  const plans = plansOf(world, b);
  if (plans.length === 1) return plans[0];
  const items = plans.flatMap((p) => p.items.flatMap((it) => {
    const i = p.b.from[it.e.i] ?? -1; // the walls of a stair head are not on any outline
    if (i < 0 || p.edges[it.e.i] !== it.e) return [];
    const at = Math.hypot(it.e.a[0] - b.ring[i][0], it.e.a[1] - b.ring[i][1]);
    return [{ ...it, e: edgeFrame(b.ring, i), s0: at + it.s0, s1: at + it.s1 }];
  }));
  return { b, items, houses: plans };
}

const houses = (world, b) => cached(world, 'houses', b, () => housesOf(b, oldness(world, ...centroid(b.ring))));

/** 1 in the lanes round Lingaraj, Bindusagar and Ananta Vasudeva, falling to 0 about 550 m away. */
export function oldness(world, x, z) {
  let d = Infinity;
  for (const key of ['lingaraj', 'bindusagar', 'ananta_vasudeva']) {
    const at = world.landmarks[key]?.anchor;
    if (at) d = Math.min(d, Math.hypot(at[0] - x, at[1] - z));
  }
  return clamp((550 - d) / 330, 0, 1);
}

function makePlan(world, b, row) {
  const p = {
    world, b,
    rng: new Rng(hash32(b.seed, 'arch')),
    habit: HABITS[b.style] ?? HABITS.plaster_modern,
    style: STYLES[b.style] ?? STYLES.plaster_modern,
    prog: PROGRAMMES[programmeName(b.use, b.style)],
    surfaces: [], items: [], ledges: [], notches: [], hollows: [], flights: [], fittings: [], balconies: [],
  };
  p.others = [...neighboursOf(world, b, AHEAD), ...row.filter((h) => h !== b)];
  p.look = lookOf(p);
  p.old = p.look.old;
  p.shops = p.prog.ground === 'shops' || p.prog.ground === 'stair';
  survey(p);
  p.cover = coveringOf(p);
  heights(p);
  if (p.cover && !planSloping(p)) {
    p.cover = null;
    heights(p);
  }
  habits(p);
  if (b.use === 'wall_court') {
    court(p);
    return p;
  }
  for (const e of p.edges) {
    if (e.len < 0.05) continue;
    if (facing(p, e)) front(p, e);
    else back(p, e);
  }
  if (!p.roof) planFlat(p);
  fit(p);
  p.localLanding = localLanding(p);
  p.shopLandings = localShopLandings(p);
  return p;
}

// ---- colours ----------------------------------------------------------------------------------------------------------

const wishes = new WeakMap(); // house record -> { mat, order }

/** Wall finish of a house and its paints in its own order of preference, likelier ones first more often. */
function wishOf(b) {
  let w = wishes.get(b);
  if (!w) {
    const r = new Rng(hash32(b.seed, 'paint'));
    const [mat, paints] = r.weighted((WALLS[b.style] ?? WALLS.plaster_modern).map((v) => [v, v[2]]));
    const order = paints.map(([q, weight]) => ({ q, key: r.next() ** (1 / weight) })).sort((a, c) => c.key - a.key).map(({ q }) => q);
    wishes.set(b, (w = { mat, order }));
  }
  return w;
}

/** The wish that fewest houses next door and across the lane start with. */
function wallOf({ world, b, others }) {
  const { mat, order } = wishOf(b);
  const at = bbox(b.ring);
  const taken = new Map();
  for (const o of others) {
    if (o.landmark) continue;
    for (const h of o.id === b.id ? [o] : houses(world, o)) {
      if (!close(h.ring, at, NEXT_DOOR)) continue;
      const { kin } = wishOf(h).order[0];
      taken.set(kin, (taken.get(kin) ?? 0) + 1);
    }
  }
  const { rgb } = order.reduce((m, q) => ((taken.get(q.kin) ?? 0) < (taken.get(m.kin) ?? 0) ? q : m));
  return { mat: coat(mat, rgb), rgb };
}

function lookOf(p) {
  const { b, habit } = p;
  const look = lookFor(b.style, b.seed);
  const r = p.rng.fork('look');
  const floor = FLOORS[r.weighted(FLOOR_OF[look.old ? 'old' : 'modern'])];
  [p.dust, p.mould] = habit.soil.map((v) => Math.min(0.95, v * r.range(0.55, 1.35)));
  p.floor = floor;
  p.frame = r.pick(FRAMES);
  const [mat, rgb] = b.style === 'laterite_old' && r.chance(0.6) ? ['laterite', [240, 234, 228]] : b.style === 'shed' || p.prog.ground !== 'door' ? look.plinth.mat === 'laterite' ? ['laterite', [240, 234, 228]] : ['concrete', [230, 226, 218]] : floor.plinth;
  return { ...look, wall: wallOf(p), plinth: { mat, rgb } };
}

// ---- site -------------------------------------------------------------------------------------------------------------

/** Stretches of an edge that a neighbour's wall stands against, and how high that wall goes: no openings there. */
function blindSpans(e, others) {
  const wall = bbox([e.a, e.b]);
  const spans = [];
  const n = Math.max(2, Math.ceil(e.len / 0.35));
  for (const o of others) {
    if (!close(o.ring, wall, 1)) continue;
    const top = o.baseY + o.height + 0.7;
    let open = null;
    for (let k = 0; k <= n; k++) {
      const s = clamp((e.len * k) / n, 0.02, Math.max(0.02, e.len - 0.02));
      const [from, to] = [place(e, s, -0.02), place(e, s, TOUCH)];
      const hit = contains(o.ring, ...place(e, s, 0.1)) || o.ring.some((c, i) => segIntersect(from, to, c, o.ring[(i + 1) % o.ring.length]));
      if (!hit) open = null;
      else {
        if (!open) spans.push((open = { s0: s - e.len / n, s1: s, top }));
        open.s1 = s + e.len / n;
      }
    }
  }
  return spans;
}

/** Total length of spans that may overlap. */
function covered(spans) {
  let [sum, at] = [0, -Infinity];
  for (const { s0, s1 } of [...spans].sort((a, b) => a.s0 - b.s0)) {
    sum += Math.max(0, s1 - Math.max(s0, at));
    at = Math.max(at, s1);
  }
  return sum;
}

/** Does water begin in the very plane of a wall? The data end many outlines at the edge of a ditch. */
const atShore = (world, e) => [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => world.waterAt(...place(e, e.len * t, 0.004)) && !world.waterAt(...place(e, e.len * t, -0.004)));

function survey(p) {
  const { world, b, others } = p;
  const box = bbox(b.ring);
  const wet = world.query('water', box.minX, box.minZ, box.maxX, box.maxZ).length > 0;
  p.edges = b.ring.map((_, i) => {
    const e = edgeFrame(b.ring, i);
    e.party = b.party.includes(i);
    e.shore = wet && atShore(world, e);
    e.face = b.fronts.find((f) => f.i === i) ?? null;
    const strip = bbox([e.a, e.b, place(e, 0, AHEAD), place(e, e.len, AHEAD)]);
    const opposite = others.filter((o) => close(o.ring, strip, 1));
    e.blind = blindSpans(e, opposite);
    // A wall is closed when a neighbour covers most of it; one that only touches a corner takes its own stretch and leaves the rest open.
    e.closed = e.party || covered(e.blind) > e.len * 0.7;
    e.gap = e.closed ? 0 : gapAhead(e, opposite);
    e.street = !!e.face && e.face.dist < 14 && e.gap > 1.2 && e.len > 1.8;
    return e;
  });
  const n = p.edges.length;
  p.edges.forEach((e, i) => {
    e.next = p.edges[(i + 1) % n];
    e.prev = p.edges[(i + n - 1) % n];
    e.convex = e.u[0] * e.next.u[1] - e.u[1] * e.next.u[0] < -0.2; // z points south, so a left turn is negative
  });
  const chosen = b.fronts.find((f) => f.main);
  // Without a street the widest open side is the front: the house looks into its yard.
  const openness = (e) => Math.min(e.len, 9) * Math.min(e.gap, 5);
  p.main = chosen ? p.edges[chosen.i] : p.edges.reduce((m, e) => (openness(e) > openness(m) ? e : m));
  for (const e of p.edges) {
    const foot = [0.1, 0.5, 0.9].map((t) => world.groundAt(...place(e, e.len * t, 0.35)));
    if ((e.street && e.face.dist < 4) || foot.some((g) => g.kind in ROAD_CLEAR)) {
      e.room = streetRoom(world, e);
      continue;
    }
    const [x, z] = place(e, e.len / 2, 0.7);
    const free = e.gap > 1.5 && !world.waterAt(x, z) && !world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct') ? 2 : 0;
    e.room = { floor: Math.min(free, e.gap / 3), road: free, sacred: free, high: Math.max(...foot.map((g) => g.y)), lift: 0, clear: 0 };
  }
  p.area = Math.abs(signedArea(b.ring));
  p.core = oldness(world, ...centroid(b.ring));
}

function heights(p) {
  const { b, style, main, world } = p;
  const r = p.rng.fork('heights');
  p.street = main.room.high;
  p.base = Math.min(...b.ring.map(([x, z]) => world.terrainAt(x, z))) - 0.4;
  const want = p.shops ? r.range(0.15, p.old ? 0.45 : 0.32) : r.range(...style.plinthH);
  // The floor goes as high as steps in front of it can reach; without room for steps one threshold has to do.
  const floor = p.street + Math.min(want, 0.33 * (1 + Math.min(3, Math.floor(main.room.floor / RUN + 1e-9))));
  const free = b.heightSrc !== 'mapped';
  // Modelled heights count storeys and parapet from the ground, so the plinth comes on top of them.
  let total = b.baseY + b.height + (free ? Math.max(0, floor - b.baseY) : 0) - floor;
  const lift = p.shops ? 0.35 : 0; // shops are taller than the rooms above, with a readable sign band over the shutter
  let n = Math.max(1, b.levels);
  while (n > 1 && (total - lift - 0.3) / n < 2.45) n--;
  const parapet = b.style === 'shed' ? 0.12 : r.range(...style.parapetH);
  let h = (total - lift - parapet) / n;
  if (h < 2.75) h = Math.min(2.75, (total - lift - 0.3) / n);
  else if (h > 3.5) h = Math.max(3.5, (total - lift - 1.15) / n);
  h = Math.max(2.2, h);
  if (p.cover) h = clamp(h, 2.3, 2.75);
  if (free && p.shops) h = Math.max(h, 2.9 - (n > 1 ? 0.1 : 0));
  p.n = n;
  p.floors = Array.from({ length: n + 1 }, (_, k) => floor + k * h + (k ? lift : 0));
  p.eave = p.floors[n];
  total = Math.max(total, p.eave - floor + 0.25);
  p.top = floor + total;
}

function habits(p) {
  const { b, habit, style, look } = p;
  const r = p.rng.fork('habits');
  p.upper = b.use === 'matha' || b.use === 'hotel' ? r.weighted([['gallery', 6], ['balcony', 4]]) : r.weighted(habit.upper);
  p.shade = r.weighted(style.chhajja);
  p.courses = r.chance(style.courses);
  p.rail = r.weighted(p.old ? [['wood', 3], ['jali', 3], ['solid', 3], ['bars', 2]] : [['bars', 6], ['jali', 2], ['solid', 3], ['pipe', 1]]);
  const { wall } = look;
  const painted = wall.mat.startsWith('plaster');
  // Party and rear walls are often left in cement, laterite or old limewash while the street front is painted; a strong paint is for the street.
  const side = painted ? r.weighted(habit.sides.map(([q, weight]) => [q, q === 'same' && strong(wall.rgb) ? weight / 4 : weight])) : 'same';
  p.sideFinish = side === 'same' ? wall : { mat: SIDES[side][0], rgb: SIDES[side][1] };
  const dado = r.weighted([[wall.rgb.map((v) => v * 0.7), 4], [[156, 84, 66], 3], [r.pick(TRIMS), 2]]);
  p.dado = painted && r.chance(p.old ? 0.35 : 0.3) ? { mat: coat('plaster_stained', dado), rgb: dado } : null;
  const size = WINDOWS[p.old ? 'old' : ['apartment', 'commercial'].includes(b.style) ? b.style : 'modern'];
  p.win = { w: r.range(...size.w), h: r.range(...size.h), sill: r.range(...size.sill) };
}

/** An outline that is a walled court, not a roof. */
function court(p) {
  p.eave = p.top = p.b.baseY + Math.min(p.b.height, 2.6);
  p.court = true;
  for (const e of p.edges) surface(p, e, 0, e.len, p.base, p.top, { mat: 'laterite', rgb: [255, 255, 255] }, { foot: 0.65 });
}

// ---- small things on the walls ----------------------------------------------------------------------------------------

// A modeled rainwater fitting must not protrude low into actual mapped pedestrian/vehicle ground.
// Keep the existing seed/candidate order; only reject a visibly invalid exterior fitting.
function drainageClear(p, e, s) {
  const it = { part: 'drainpipe', e, w: 0, s0: s - 0.12, s1: s + 0.12, y0: p.street, y1: p.eave,
    seed: hash32(p.b.seed, 'drainpipe', p.items.length), opt: {} };
  const mesh = drainpipe(argsOf(p, it));
  const P = mesh.positions;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    if (contains(p.b.ring, x, z) || closestOnRing(p.b.ring, x, z).d < 0.08) continue;
    const g = p.world.groundAt(x, z), clear = y - g.y;
    if ((clear > 0.05 && clear < (ROAD_CLEAR[g.kind] ?? 0) - 0.01) ||
        (g.kind === 'footpath' && clear > 0.05 && clear < 1.95)) return false;
  }
  return true;
}
function fit(p) {
  const { b, main: e } = p;
  const r = p.rng.fork('fit');
  let pipe = -1;
  if (r.chance(p.style.pipes) && e.len > 2.4 && facing(p, e)) {
    const s = [0.16, e.len - 0.16].find((v) => vacant(p, e, v - 0.12, v + 0.12, p.street + 0.2, p.eave) && drainageClear(p, e, v));
    if (s) put(p, 'drainpipe', e, { s0: (pipe = s) - 0.12, s1: s + 0.12, y0: p.street, y1: p.eave });
  }
  if (p.door && b.use !== 'shed') {
    // Electricity meter beside the door with its cable going up the wall.
    const y = p.floors[0] + 1.35;
    const s = [p.door.s - 0.95, p.door.s + 0.95].find((v) => v > 0.25 && v < e.len - 0.25 && vacant(p, e, v - 0.17, v + 0.17, y - 0.1, y + 1.4));
    if (s) {
      hang(p, 'meter', e, s, y);
      ledge(p, e, s - 0.012, s + 0.012, y + 0.4, Math.min(p.floors[1], y + 1.4), 0.024, { mat: 'plastic', rgb: [206, 204, 196] });
    }
    if (!p.recess) {
      const sides = [p.door.s + 0.72, p.door.s - 0.72].map((v) => clamp(v, 0.15, e.len - 0.15));
      hang(p, 'bulb', e, sides.find((v) => Math.abs(v - pipe) > 0.15) ?? sides[0], p.floors[0] + 2.2);
    }
    if (r.chance(b.use === 'matha' ? 0.9 : p.old ? 0.35 : 0.2)) hang(p, 'toran', e, p.door.s, p.door.top, p.recess ? 0.03 - p.recess.depth : 0.03);
  }
  const share = b.style === 'shed' ? 0 : { apartment: 0.35, commercial: 0.25, plaster_modern: 0.05 }[b.style] ?? 0.01;
  for (const it of share ? p.items : []) {
    if (!['window', 'pane'].includes(it.part) || it.w !== 0 || p.edges[it.e.i] !== it.e || !r.chance(share) || it.y0 - 0.75 < p.street + 2.3) continue;
    const s = it.s1 + 0.55 < it.e.len - 0.45 ? it.s1 + 0.55 : it.s0 - 0.55;
    if (s > 0.45 && vacant(p, it.e, s - 0.42, s + 0.42, it.y0 - 0.2, it.y0 + 0.7) && over(it.e, 0.34, it.y0) > 0.3) hang(p, 'ac', it.e, s, it.y0);
  }
  tulsi(p, r);
}

/** Tulsi plinth in the forecourt, where the house stands back far enough that nobody has to squeeze round it. */
function tulsi(p, r) {
  const { main: e, b } = p;
  if (!p.door || !['house', 'mixed', 'matha'].includes(b.use) || e.room.floor < 1.9 || !r.chance(b.use === 'matha' ? 0.8 : 0.4)) return;
  const s = p.door.s + (r.chance(0.5) ? 1.45 : -1.45);
  if (s < 0.4 || s > e.len - 0.4) return;
  const [x, z] = place(e, s, 1.3);
  const g = p.world.groundAt(x, z);
  if (!['yard', 'verge', 'grass', 'garden'].includes(g.kind)) return;
  hang(p, 'tulsi', e, s, g.y - 0.02, 1.3);
  p.tulsi = [x, z, g.y];
}

/** Steps as meshes and colliders in one go, for draw.js and solids.js. */
export const stepsOf = (p, mesh) => [...p.flights.flatMap((f) => flight({ ...f, tag: `building:${p.b.id}:steps`, mesh: mesh?.use(f.mat, f.rgb) })), ...localLandingOf(p, mesh), ...localShopLandingsOf(p, mesh)];
