// Routes for walkers and vehicles between arbitrary points. Both ends are snapped to the nearest place that can really be used:
// never through a wall or a building, and for vehicles never into a precinct.
import { lineLength } from '../shared/poly.js';
import { blend, concat, dist, endDir, offsetLeft, project, reversed, slice, startDir, turnAngle, unit, DEG } from './line.js';
import { VEHICLES } from './pieces.js';
import { groups, makeGraph, shortest, strongGroups } from './search.js';
import { LineIndex } from './spatial.js';
import { createFinder, SLIM } from './finder.js';
import { createFinds, together } from './obstacles.js';
import { chunkKey, chunkOf } from '../world/world.js';

export const CRUISE = { foot: 1.4, bicycle: 4, motorbike: 11, auto: 9, rickshaw: 3, car: 11 }; // m/s, only for the travel time
const BODY = 0.3; // free radius around a walker on the way to the network
const ROUND = 90; // metres around somebody on foot in which it matters what is built there
const DETOUR = 250; // longest way over open ground to the network, once the garden walls on it are known
const GATE = 0.25; // metres; fine enough for garden gates. Twice as coarse, one way in ten made a needless detour of more than 5 m.
const DRIVE_REACH = 25; // a lane this close and in view is used directly; from farther away the shortest walk to a street decides
const SAME_STREET = 9; // metres within which the other direction of the same street counts as the same stop
const TURN = 35 * DEG; // smaller bends are not worth a hint
const CHANGE_MIN = 20; // metres of lane needed to move over to the lane beside it
const FETCH = 100; // extra metres charged for starting somewhere else than where the vehicle stands
const AT_KERB = 15; // metres from its lane at which a hired vehicle can still set off
const FAR_WALK = 60; // metres left on foot after which a hired ride has to be shorter to walk than the whole way

export function createRouter({ world, walk, lanes, obstacles }) {
  const streets = world.streets.edges;
  const walkIndex = new LineIndex(walk.edges);
  const laneIndex = new LineIndex(lanes.filter((l) => l.kind === 'lane'));
  const walkGraph = makeGraph(walk.nodes.length, walk.edges.flatMap((e) => [{ from: e.a, to: e.b, cost: e.length, ref: e.id }, { from: e.b, to: e.a, cost: e.length, ref: e.id }]));
  const walkGroup = groups(walkGraph);
  const mainWalk = largest(walk.edges, (e) => walkGroup[e.a]);
  const inMainWalk = (e) => walkGroup[e.a] === mainWalk;
  const net = { index: walkIndex, group: walkGroup, main: mainWalk, inMain: inMainWalk };
  const mapped = createFinder(obstacles, net); // after the map alone, the same all over the town
  const courts = new Set(world.zones.filter((z) => z.kind === 'temple_precinct').map((z) => z.id));

  const corners = new Map(); // piece of a street -> walking nodes at the ends of its edges
  for (const e of walk.edges) if (e.kind === 'street') corners.set(e.piece, [...(corners.get(e.piece) ?? []), e.a, e.b]);
  const starts = Float64Array.from(lanes.flatMap((l) => l.pts[0])); // x, z of the start of every lane, side by side for a quick search
  const branches = new Map(); // drive node -> streets that meet there
  for (const l of lanes) if (l.kind === 'lane') for (const n of [l.from, l.to]) branches.set(n, (branches.get(n) ?? new Set()).add(l.piece));

  const built = new Map(); // the lanes a vehicle may use -> their graph; most vehicles share one
  const nets = Object.fromEntries(VEHICLES.map((mode) => {
    const usable = lanes.filter((l) => l.modes[mode]);
    const which = usable.map((l) => l.id).join();
    if (!built.has(which)) built.set(which, laneNet(usable, mode));
    return [mode, built.get(which)];
  }));

  /**
   * Lane graph of one vehicle. A node is "at the start of this lane"; leaving it costs the length of the lane. Moving over to the
   * lane beside it is a step between two such starts that costs the sideways distance.
   */
  function laneNet(usable, mode) {
    const arcs = usable.flatMap((l) => {
      const beside = l.length < CHANGE_MIN ? [] : [l.left, l.right].filter((n) => n !== null && lanes[n].length >= CHANGE_MIN);
      return [...l.next.map((n) => [n, l.length]), ...beside.map((n) => [n, dist(l.pts[0], lanes[n].pts[0]) + 1])]
        .filter(([n]) => lanes[n].modes[mode])
        .map(([n, cost]) => ({ from: l.id, to: n, cost, ref: n }));
    });
    const graph = makeGraph(lanes.length, arcs);
    const back = makeGraph(lanes.length, arcs.map((a) => ({ ...a, from: a.to, to: a.from })));
    const group = strongGroups(graph);
    const pieces = new Map();
    for (const l of usable) if (l.kind === 'lane') pieces.set(l.piece, [...(pieces.get(l.piece) ?? []), l]);
    const corner = Int32Array.from([...pieces].flatMap(([piece, own]) => own.flatMap((l) => (corners.get(piece) ?? []).flatMap((n) => [l.id, n])))); // lane, walking node beside it, lane, ...
    return { graph, back, group, main: largest(usable, (l) => group[l.id]), pieces, corner };
  }

  // ---- finding the network -----------------------------------------------------------------------------------------------

  /**
   * Where a vehicle can be met: the lanes, both directions, of the nearest street in view. When the point is not beside a street
   * (inside a precinct, behind a building) it is the street at the end of the shortest walk. [] when there is none within `limit` metres.
   */
  function meetLanes(p, mode, allowed = null, limit = Infinity) {
    const { pieces, corner } = nets[mode];
    const filter = (l) => l.modes[mode] && (!allowed || allowed(l.id));
    const stop = (from, way, hits) => hits.map((h) => ({ lane: h.item, s: h.s, at: [h.x, h.z], snap: way + h.d, path: concat([from, [[h.x, h.z]]]) }));
    const ignore = mapped.standsFor(p);
    const direct = laneIndex.within(...p, DRIVE_REACH, filter).slice(0, 12).find((h) => h.d < 0.05 || obstacles.leaves(p, [h.x, h.z], BODY, ignore));
    if (direct) return stop([p], 0, laneIndex.within(...p, direct.d + SAME_STREET, (l) => filter(l) && l.edge === direct.item.edge));

    const foot = mapped.walkOut(p);
    if (!foot) return [];
    let [way, q] = [foot.path, foot.at];
    if (!pieces.get(foot.edge.piece)?.some(filter)) {
      const e = foot.edge;
      const goals = new Uint8Array(walk.nodes.length);
      for (let i = 0; i < corner.length; i += 2) if (!allowed || allowed(corner[i])) goals[corner[i + 1]] = 1;
      const reached = shortest(walkGraph, [{ node: e.a, cost: foot.s, s1: 0 }, { node: e.b, cost: e.length - foot.s, s1: e.length }], null, { onSettle: (n) => goals[n] === 1, limit: limit - foot.snap });
      if (!reached) return [];
      way = concat([way, part(e, foot.s, reached.source.s1), ...reached.path.map(({ node, ref }) => directed(walk.edges[ref], walk.edges[ref].b === node))]);
      q = [walk.nodes[reached.node].x, walk.nodes[reached.node].z];
    }
    const near = laneIndex.within(...q, 40, filter);
    return near.length ? stop(way, lineLength(way), near.filter((h) => h.item.edge === near[0].item.edge && h.d <= near[0].d + SAME_STREET)) : [];
  }

  const directed = (e, forward) => (forward ? e.pts : reversed(e.pts));
  const part = (e, s0, s1) => (s1 > s0 ? slice(e.pts, s0, s1) : reversed(slice(e.pts, s1, s0)));

  // ---- walking ------------------------------------------------------------------------------------------------------------

  let real = null; // after what stands there, as far as that is known: { source, finds, known: chunks whose solids are in `finds`, finder }

  /** source(cx, cz) -> Collider[], or null while a chunk is not known. Whatever an earlier one has told is forgotten. */
  function survey(source) {
    const finds = createFinds(world);
    real = { source, finds, known: new Set(), finder: createFinder(together(obstacles, finds), net, { detour: DETOUR, body: SLIM, cell: GATE, thorough: true }) };
  }

  function lookAround([x, z]) {
    const { source, finds, known, finder } = real;
    const [i0, j0] = chunkOf(x - ROUND, z - ROUND);
    const [i1, j1] = chunkOf(x + ROUND, z + ROUND);
    const before = known.size;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = known.has(chunkKey(i, j)) ? null : source(i, j);
        if (!list) continue;
        finds.add(list);
        known.add(chunkKey(i, j));
      }
    }
    if (known.size > before) finder.forget();
  }

  /** The way one can really go from a place to the network; after the map alone where none is known. */
  const meet = (p, group = null) => real?.finder.meetWalk(p, group) ?? mapped.meetWalk(p, group);

  function routeOnFoot(from, to) {
    if (real) for (const p of [from, to]) lookAround(p);
    // Always solved in one direction and turned round when asked for the other, so that there and back are the same walk.
    const swap = later(from, to);
    const [p, q] = swap ? [to, from] : [from, to];
    let [a, b] = [meet(p), meet(q)];
    if (!a || !b) return null;
    if (walkGroup[a.edge.a] !== walkGroup[b.edge.a]) {
      const pairs = [...new Set([walkGroup[a.edge.a], walkGroup[b.edge.a], mainWalk])]
        .map((g) => [meet(p, g), meet(q, g)])
        .filter(([u, v]) => u && v)
        .sort((u, v) => u[0].snap + u[1].snap - v[0].snap - v[1].snap);
      if (!pairs.length) return null;
      [a, b] = pairs[0];
    }
    const targets = new Map();
    for (const [n, cost, s0] of [[b.edge.a, b.s, 0], [b.edge.b, b.edge.length - b.s, b.edge.length]]) targets.set(n, [...(targets.get(n) ?? []), { cost, s0 }]);
    const sources = [{ node: a.edge.a, cost: a.s, s1: 0 }, { node: a.edge.b, cost: a.edge.length - a.s, s1: a.edge.length }];
    const lower = (n) => Math.hypot(walk.nodes[n].x - b.at[0], walk.nodes[n].z - b.at[1]);
    // A temple court is not a short cut: the way leads through one only when it starts or ends there, or when there is no other.
    const allow = (id) => !courts.has(walk.edges[id].zone) || walk.edges[id].zone === a.edge.zone || walk.edges[id].zone === b.edge.zone;
    const hit = shortest(walkGraph, sources, targets, { lower, allow }) ?? shortest(walkGraph, sources, targets, { lower });
    let legs = [{ edge: a.edge, s0: a.s, s1: b.s }];
    if (a.edge !== b.edge || (hit && hit.cost < Math.abs(a.s - b.s) - 1e-9)) {
      legs = [
        { edge: a.edge, s0: a.s, s1: hit.source.s1 },
        ...hit.path.map(({ node, ref }) => (walk.edges[ref].b === node ? { edge: walk.edges[ref], s0: 0, s1: walk.edges[ref].length } : { edge: walk.edges[ref], s0: walk.edges[ref].length, s1: 0 })),
        { edge: b.edge, s0: hit.target.s0, s1: b.s },
      ];
    }
    legs = legs.filter((l) => Math.abs(l.s1 - l.s0) > 1e-6);
    if (swap) {
      legs = legs.reverse().map((l) => ({ edge: l.edge, s0: l.s1, s1: l.s0 }));
      [a, b] = [b, a];
    }
    return describeWalk(from, to, a, b, legs);
  }

  function describeWalk(from, to, a, b, steps) {
    // Streets are followed as mapped; a run of steps over open ground is straightened.
    const open = (l) => l.edge.kind === 'ground' || l.edge.kind === 'link';
    const parts = [];
    for (let i = 0; i < steps.length; ) {
      let j = i + 1;
      while (open(steps[i]) && j < steps.length && open(steps[j])) j++;
      const run = steps.slice(i, j);
      const pts = concat(run.map((l) => part(l.edge, l.s0, l.s1)));
      if (pts.length > 1) parts.push({ run, edge: run[0].edge, forward: run[0].s1 > run[0].s0, pts: open(run[0]) && pts.length > 2 ? evenly(pts) : pts });
      i = j;
    }
    const pts = parts.length ? concat(parts.map((k) => k.pts)) : [a.at, [...b.at]];
    const [turns, gates, legs] = [[], [], []];
    let s = 0;
    parts.forEach((k, i) => {
      const { edge: e } = k;
      const node = walk.nodes[k.forward ? e.a : e.b];
      if (i > 0 && e.kind !== 'gate') {
        const angle = turnAngle(lookBack(parts[i - 1].pts), lookAhead(k.pts));
        const choice = e.kind !== 'street' || parts[i - 1].edge.kind !== 'street' || node.edges.filter((id) => walk.edges[id].kind === 'street').length > 2;
        if (choice && Math.abs(angle) > TURN) turns.push({ at: k.pts[0], s, dir: nameTurn(angle), street: streets[e.streetEdge]?.name ?? null, edge: e.streetEdge });
      }
      if (e.kind === 'gate' && node.kind === 'gate') {
        const g = walk.gates.find((q) => q.id === e.gate);
        gates.push({ at: k.pts[0], s, id: g.id, landmark: g.landmark, enter: e.b === g.inNode });
      }
      const length = lineLength(k.pts);
      legs.push({ kind: e.kind, edge: e.streetEdge, forward: k.forward, zone: e.zone, area: e.area, s0: s, s1: s + length, walkEdges: k.run.map((l) => l.edge.id) });
      s += length;
    });
    return {
      mode: 'foot', pts, length: s, seconds: s / CRUISE.foot, edges: squeeze(legs.map((l) => l.edge)), turns, gates, legs, lanes: [], keepLeft: parts.length ? keepLeft(parts) : pts,
      from: end(from, a), to: end(to, b),
    };
  }

  /** mapped.straighten() that gives the same line in both directions. */
  function evenly(pts) {
    return later(pts[0], pts[pts.length - 1]) ? mapped.straighten(reversed(pts), 0.4).reverse() : mapped.straighten(pts, 0.4);
  }

  /** The same walk along the left edge of each street, or on its left footway, instead of the centre line. */
  function keepLeft(parts) {
    const free = (p, q) => obstacles.free(p, q, 0.2);
    let out = [];
    for (const { edge: e, forward, pts } of parts) {
      const side = e.kind === 'street' ? offsetLeft(pts, forward ? e.offset.left : e.offset.right) : pts;
      if (!out.length) {
        out = [...side];
        continue;
      }
      const cut = crossing(out, side);
      if (cut) {
        out = concat([out.slice(0, cut.i + 1), [cut.at], side.slice(cut.j + 1)]);
        continue;
      }
      // Leaving the street for a gate or a court: go there directly unless something stands in between.
      const skip = e.kind !== 'street' && side.length > 1 && free(out[out.length - 1], side[1]) ? 1 : 0;
      const direct = free(out[out.length - 1], side[skip]);
      out = concat([out, direct ? [] : [pts[0]], side.slice(skip)]);
    }
    return out;
  }

  // ---- driving ------------------------------------------------------------------------------------------------------------

  function routeByLane(from, to, mode, hired) {
    const n = nets[mode];
    const kerb = (id) => lanes[id].index === 0; // one gets off at the side of the road, not in the middle
    const main = (id) => n.group[id] === n.main;
    const a = meetLanes(from, mode);
    // A hired driver sets off where the vehicle stands and goes nowhere from where one-way streets allow no way back. The passenger walks the rest.
    if (!a.length || (hired && a[0].snap > AT_KERB)) return null;
    const home = hired && a.some((k) => main(k.lane.id));
    const b = meetLanes(to, mode, home ? (id) => kerb(id) && main(id) : kerb);
    if (!b.length || (hired && b[0].snap > Math.max(FAR_WALK, dist(from, to)))) return null;
    let hit = null;
    // Whether there is a way at all is known much sooner than a search that fails would tell.
    const ahead = a.some((k) => main(k.lane.id)) && b.some((k) => main(k.lane.id)) ? null : closure(n.graph, a);
    if (!ahead || b.some((k) => ahead[k.lane.id])) hit = solve(mode, a, b);
    if (!hit) {
      // One end lies where vehicles cannot come from or go to (a one-way street at the model edge): get off earlier, or start
      // somewhere else, or both on the main network, whichever leaves least to walk. least = metres of the best answer so far.
      const [on, behind] = [ahead ?? closure(n.graph, a), closure(n.back, b)];
      const start = (allowed, room) => meetLanes(from, mode, allowed, room);
      const stop = (allowed, room) => meetLanes(to, mode, (id) => kerb(id) && allowed(id), room);
      const options = [
        { extra: 0, starts: () => a, stops: (room) => stop((id) => on[id], room) },
        { extra: FETCH, starts: (room) => start((id) => behind[id], room - b[0].snap), stops: () => b },
        { extra: FETCH, starts: (room) => start(main, room), stops: (room) => stop(main, room) },
      ];
      let least = Infinity;
      for (const { extra, starts, stops } of hired ? options.slice(0, 1) : options) {
        const u = starts(least - extra);
        const v = u.length ? stops(least - extra - u[0].snap) : [];
        if (!v.length) continue;
        const walked = extra + u[0].snap + v[0].snap;
        const found = walked < least && solve(mode, u, v);
        if (found) [hit, least] = [found, walked];
      }
      if (!hit) return null;
    }
    const used = [hit.a.lane, ...hit.path.map((id) => lanes[id])];
    const runs = []; // lanes of one street that follow each other are one move, from the first of them to the last
    for (const l of used) {
      const run = runs[runs.length - 1];
      if (run && l.kind === 'lane' && run.to.piece === l.piece) run.to = l;
      else runs.push({ from: l, to: l });
    }
    const parts = runs.map((r, i) => {
      const s1 = i === runs.length - 1 ? hit.b.s : r.to.length;
      return r.from === r.to ? slice(r.to.pts, i === 0 ? hit.a.s : 0, s1) : moveOver(r.from, r.to, s1);
    });
    const pts = concat(parts);
    if (pts.length < 2) pts.splice(0, pts.length, [...hit.a.at], [...hit.b.at]);
    const turns = [];
    let s = 0;
    let seconds = 0;
    runs.forEach(({ to: l }, i) => {
      const length = parts[i].length ? lineLength(parts[i]) : 0;
      if (l.kind === 'turn' && l.turn !== 'straight' && (l.turn === 'uturn' || branches.get(l.node).size > 2)) {
        const street = streets[lanes[l.next[0]].edge];
        turns.push({ at: l.pts[l.pts.length >> 1], s: s + length / 2, dir: l.turn === 'uturn' ? 'uturn' : nameTurn(l.angle), street: street.name, edge: street.id });
      }
      seconds += length / Math.min(l.speed, CRUISE[mode]);
      s += length;
    });
    const stop = pts[pts.length - 1];
    return {
      mode, pts, length: lineLength(pts), seconds, edges: squeeze(used.map((l) => l.edge)), turns, gates: [], legs: [], lanes: used.map((l) => l.id), keepLeft: pts,
      from: end(from, hit.a), to: end(to, { ...hit.b, at: stop, path: [...hit.b.path.slice(0, -1), stop] }),
    };
  }

  /** Follows one lane and moves over to a lane beside it, as gently as the street allows. s1 = where the second lane is left. */
  function moveOver(from, to, s1) {
    const k = to.length / from.length;
    const room = Math.min(from.length, s1 / k);
    if (room < 0.6 * CHANGE_MIN) return slice(from.pts, 0, room); // too late to change: stop in the lane one is in
    const over = Math.min(6 * project(to.pts, ...from.pts[0]).d, 0.8 * room);
    const before = slice(from.pts, 0, (room - over) / 2);
    const after = slice(to.pts, ((room + over) / 2) * k, s1);
    return concat([before, blend(before[before.length - 1], endDir(before), after[0], startDir(after)), after]);
  }

  /** Best way from any of the stops a to any of the stops b, walking to and from the lanes included in the cost. */
  function solve(mode, a, b) {
    let best = null;
    for (const u of a) {
      for (const v of b) {
        const cost = u.snap + v.s - u.s + v.snap;
        if (u.lane === v.lane && v.s >= u.s && (!best || cost < best.cost)) best = { cost, a: u, b: v, path: [] };
      }
    }
    const sources = a.flatMap((u) => u.lane.next.filter((n) => lanes[n].modes[mode]).map((n) => ({ node: n, cost: u.snap + u.lane.length - u.s, stop: u })));
    const targets = new Map(b.map((v) => [v.lane.id, [{ cost: v.s + v.snap, stop: v }]]));
    const goal = b[0].at;
    const slack = Math.max(...b.map((v) => dist(v.at, goal)));
    const lower = (id) => {
      const [dx, dz] = [starts[2 * id] - goal[0], starts[2 * id + 1] - goal[1]];
      return Math.max(0, Math.sqrt(dx * dx + dz * dz) - slack);
    };
    const hit = shortest(nets[mode].graph, sources, targets, { lower });
    if (hit && (!best || hit.cost < best.cost - 1e-9)) best = { cost: hit.cost, a: hit.source.stop, b: hit.target.stop, path: [hit.source.node, ...hit.path.map((k) => k.node)] };
    return best;
  }

  return {
    /** hired: with a driver, see routeByLane. */
    route(from, to, mode = 'foot', { hired = false } = {}) {
      mapped.begin();
      const [p, q] = [[from[0], from[from.length - 1]], [to[0], to[to.length - 1]]];
      if (mode === 'foot') return routeOnFoot(p, q);
      if (!VEHICLES.includes(mode)) throw new Error(`nav.route: unknown mode "${mode}"`);
      return routeByLane(p, q, mode, hired);
    },
    nets,
    survey,
    seeWalk: mapped.seeWalk,
    meetWalk: mapped.meetWalk,
    meetLanes,
    mainWalk,
    inMainWalk,
    walkIndex,
    laneIndex,
    walkGroup,
  };
}

const later = (p, q) => p[0] > q[0] || (p[0] === q[0] && p[1] > q[1]);
const end = (asked, k) => ({ asked: [...asked], at: k.at, snap: k.snap, path: k.path });
const squeeze = (ids) => ids.filter((id, i) => id !== null && id !== ids.slice(0, i).findLast((k) => k !== null));

function nameTurn(angle) {
  const size = Math.abs(angle);
  const side = angle > 0 ? 'left' : 'right';
  return size > 150 * DEG ? 'uturn' : size < 55 * DEG ? `slight_${side}` : side;
}

/** Heading over the first / last five metres, so that a kink right at a junction does not hide the turn. */
function lookAhead(pts) {
  let i = 1;
  let s = dist(pts[0], pts[1]);
  while (s < 5 && i + 1 < pts.length) s += dist(pts[i], pts[++i]);
  return unit(pts[0], pts[i]);
}
function lookBack(pts) {
  const d = lookAhead(reversed(pts));
  return [-d[0], -d[1]];
}

/** Where the end of one line and the start of the next one cross (the inside of a left turn): { i, j, at }. */
function crossing(a, b) {
  let back = 0;
  for (let i = a.length - 2; i >= 0 && back < 15; i--) {
    let ahead = 0;
    for (let j = 0; j + 1 < b.length && ahead < 15; j++) {
      const [p, q, r, s] = [a[i], a[i + 1], b[j], b[j + 1]];
      const den = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
      if (Math.abs(den) > 1e-9) {
        const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / den;
        const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { i, j, at: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] };
      }
      ahead += dist(r, s);
    }
    back += dist(a[i], a[i + 1]);
  }
  return null;
}

/** Everything that can be reached from these stops: 1 for each lane id that is. */
function closure(graph, stops) {
  const seen = new Uint8Array(graph.count);
  const stack = stops.map((k) => k.lane.id);
  for (const n of stack) seen[n] = 1;
  while (stack.length) {
    const n = stack.pop();
    for (let k = graph.start[n]; k < graph.start[n + 1]; k++) {
      if (seen[graph.to[k]]) continue;
      seen[graph.to[k]] = 1;
      stack.push(graph.to[k]);
    }
  }
  return seen;
}

function largest(items, groupOf) {
  const sum = new Map();
  for (const it of items) sum.set(groupOf(it), (sum.get(groupOf(it)) ?? 0) + it.length);
  return [...sum].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -1;
}
