// Vehicle lanes. India drives on the left: a lane lies left of the centre line in its own direction of travel.
// Every lane belongs to one mapped street; the short lanes between them (kind 'turn') carry vehicles across a junction.
import { createPolicy } from '../mobility/index.js';
import { bbox, contains, lineLength } from '../shared/poly.js';
import { blend, dist, endDir, leftOf, lerp, offsetLeft, reversed, roundCorners, segmentGap, slice, startDir, step, turnAngle, unit, DEG } from './line.js';
import { VEHICLES } from './pieces.js';

export const SHARED_BELOW = 4.2; // two-way streets narrower than this have one track that both directions use
/** Half width and half length of the largest vehicle of each mode in the project, widest first. */
export const BODIES = { car: [0.75, 1.9], auto: [0.65, 1.4], rickshaw: [0.55, 1.3], motorbike: [0.36, 1], bicycle: [0.3, 0.94] };
/** Half the width that has to be legal ground under a vehicle: its track, but never less than a hand's breadth beside a wheel. */
export const trackOf = (mode) => Math.max(0.35, BODIES[mode][0] - 0.1);
const LANE_MIN = 2.9; // narrowest lane when a carriageway is divided
const CORNER_ROOM = 0.9; // metres between the middle of a turning vehicle and the corner of the paving
const PRECINCT_ROOM = 1; // no lane centre comes closer than this to a precinct line
const SPARE = 0.05; // metres kept between a vehicle that follows its lane and anything solid
const CLOSED_SPARE = 0.1; // metres kept between its body and zones or streets that are closed to it, and the end of the model
const MOVE_ASIDE = [0.2, 0.4, 0.6]; // metres by which lanes may leave their usual place to pass a railing or the corner of a house
const LEAST = 0.6; // shortest lane; streets too short for it between two junctions give up some of the room for their curves
const STUB = 12; // a dead end shorter than this in which nobody can turn round is not a street for vehicles
const TURN_SEARCH = 8; // metres a lane may end before a dead end to find room for turning round
const PASSING = 1.7; // two turns whose centre lines come closer than this cannot be driven at the same time
const SPEED = { trunk: 13, primary: 11, secondary: 9.5, tertiary: 8, unclassified: 6.5, residential: 5.5, living_street: 4, service: 3.5 };
const SIDE_ACCEL = 1.8; // m/s2 a relaxed driver accepts in a bend

/**
 * -> { lanes, nodes, gaps }
 * lane = { id, kind: 'lane' | 'turn', edge, pts, length, width, speed, modes, next, prev, left, right, shared, opposite, from, to,
 *          turn, angle, node, conflicts }
 * `edge` is the street edge, null for a turn. `modes` is an object of booleans like in the street data. All links are lane ids.
 */
export function buildLanes(world, split, obstacles) {
  const lanes = [];
  const gaps = [];
  const policy = createPolicy(world);
  const { edges } = world.streets;
  const wet = new Set(world.water.map((w) => `water:${w.id}`)); // streets cross water on bridges
  const rings = world.zones.filter((z) => z.kind === 'temple_precinct').map(({ id, ring }) => ({ id, ring, box: bbox(ring), sides: ring.map((a, i) => [a, ring[(i + 1) % ring.length]]).map(([a, b]) => ({ a, b, box: bbox([a, b]) })) }));
  const touchesPrecinct = (pts) => rings.find((r) => roomBeside(pts, r, PRECINCT_ROOM) < PRECINCT_ROOM);

  // ---- what stands in the way ---------------------------------------------------------------------------------------------

  // Where everybody of one mode may go, some narrower modes may always go too: this saves asking again for each of them.
  const widest = Object.keys(BODIES);
  const follows = Object.fromEntries(widest.map((m, i) => [m, widest.slice(i).filter((n) => edges.every((e) => !e.modes[m] || e.modes[n]) && world.zones.every((z) => !z.vehicles.includes(m) || z.vehicles.includes(n)))]));
  /** Those of `modes` for which ok(mode) holds. ok must hold for a narrower vehicle that is allowed on the same streets as well. */
  function those(modes, ok) {
    const out = new Set();
    for (const m of widest) if (modes.includes(m) && !out.has(m) && ok(m)) for (const n of follows[m]) if (modes.includes(n)) out.add(n);
    return out;
  }

  /** Can a body with this half width and half length follow the line without touching anything solid? */
  const clear = (pts, hw, hl) => pts.every((p, i) => i === 0 || !obstacles.sweeps(pts[i - 1], p, hw + SPARE, hl + SPARE, wet));
  /** Vehicles that have room to follow a line. */
  function passes(pts) {
    const first = widest.findIndex((m) => clear(pts, ...BODIES[m]));
    return new Set(first < 0 ? [] : widest.slice(first));
  }

  /** What makes a lane or turn unusable for everybody: { kind, id, at, why }. able = passes(pts). */
  function trouble(pts, able, what) {
    const wall = touchesPrecinct(pts);
    if (wall) return { kind: `${what}_at_precinct`, id: wall.id, at: pts[0], why: `the ${what} would come within ${PRECINCT_ROOM} m of the precinct line` };
    if (able.size) return null;
    const near = along(pts, 0.25).map(({ at }) => ({ at, ...obstacles.closest(...at, 1, wet) }));
    const { at, solid } = near.reduce((a, b) => (b.d < a.d ? b : a));
    return { kind: `${what}_blocked`, id: solid, at, why: `${solid?.startsWith('building:') ? 'a house' : 'a wall, fence or railing'} stands in the ${what}` };
  }

  /** Does the policy let this vehicle's wheels stand here, or go along a line? The spare covers what lies between two places looked at. */
  const onRoad = ({ at, dir }, mode) => [-1, 1].every((k) => policy.allows(mode, ...step(at, leftOf(dir), k * (trackOf(mode) + SPARE))));
  const legal = (pts, mode) => along(pts, 1).every((pose) => onRoad(pose, mode));

  /**
   * Does its whole body stay inside the model and out of zones that are closed to it, for example a precinct whose gate it passes?
   * `never` lists the answers of the policy that no corner may get. The ends of a body swing out much farther than its wheels.
   */
  function keepsOut(pts, mode, never) {
    const [hw, hl] = BODIES[mode].map((v) => v + CLOSED_SPARE);
    return along(pts, 0.5).every(({ at, dir }) => {
      const body = [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(([f, l]) => step(step(at, dir, f), leftOf(dir), l));
      return !policy.bodyZone(mode, body) && body.every((p) => !never.includes(policy.access(mode, ...p).reason));
    });
  }
  /** Wheels and body, for places where something is closed; elsewhere a look at the wheels is enough. */
  const drives = (pts, mode) => legal(pts, mode) && keepsOut(pts, mode, ['end_of_model']);

  /**
   * The vehicles among `modes` that can turn round along this loop. They do so in front of closed streets, so the body has to stay off
   * those as well; in passing, a corner may hang over the mouth of one.
   */
  const turners = (loop, modes) => those(modes, (m) => clear(loop, ...BODIES[m]) && legal(loop, m) && keepsOut(loop, m, ['end_of_model', 'road_closed']));

  // ---- how each street is divided -----------------------------------------------------------------------------------------

  const linesOf = (p) => [edges[p.edge].oneway !== -1 && p.pts, edges[p.edge].oneway !== 1 && reversed(p.pts)].filter(Boolean);

  /**
   * The usual division of the paving. Where a precinct line takes the room of the outer lane, both directions share the middle;
   * where a railing or the corner of a house stands too close to a lane, the lanes move aside a little.
   */
  function layoutFor(p) {
    const e = edges[p.edge];
    const usual = layoutOf(e);
    const lines = linesOf(p);
    if (lines.some((line) => usual.offsets.some((o) => touchesPrecinct(offsetLeft(line, o))))) {
      const room = Math.min(...rings.map((r) => roomBeside(p.pts, r, e.width / 2)));
      return { shared: e.oneway === 0, lane: 2 * room, offsets: [0], kerb: e.width / 2 };
    }
    if (usual.shared) return usual;
    const [hw, hl] = BODIES[widest.find((m) => p.modes[m])];
    const free = (offsets) => lines.every((line) => offsets.every((o) => clear(offsetLeft(line, o), hw, hl)));
    // One look along the centre line settles it for most streets; 1.3 = how far a lane may swing out in a bend, see offsetLeft.
    if (clear(p.pts, 1.3 * usual.offsets[0] + hw, usual.offsets[0] + hl) || free(usual.offsets)) return usual;
    // Two-way traffic can only move towards the middle, as far as the two directions still pass each other.
    for (const by of MOVE_ASIDE) {
      for (const shift of e.oneway === 0 ? [-by] : [-by, by]) {
        const offsets = usual.offsets.map((o) => o + shift);
        if (e.oneway === 0 && offsets.at(-1) < hw + SPARE) continue;
        if (free(offsets)) return { ...usual, offsets, kerb: Math.max(CORNER_ROOM, usual.kerb - Math.abs(shift)) };
      }
    }
    return usual;
  }

  /** Lane lines of a street that end this far from its two nodes, kerb lane first. */
  function draw(p, layout, [backA, backB]) {
    const { oneway } = edges[p.edge];
    const centre = slice(p.pts, backA, p.length - backB);
    const lines = (line) => layout.offsets.map((o) => roundCorners(offsetLeft(line, o), Math.min(0.9, layout.lane * 0.2)));
    return { forward: oneway === -1 ? [] : lines(centre), back: oneway === 1 ? [] : lines(reversed(centre)) };
  }

  /** node -> [{ piece, atA, dir (outward), half, layout, leaves, arrives }] */
  function endsOf(pieces) {
    const ends = split.nodes.map(() => []);
    for (const [p, layout] of pieces) {
      const { width, oneway } = edges[p.edge];
      const shape = { piece: p, half: width / 2, layout };
      ends[p.a].push({ ...shape, atA: true, dir: directionAt(p.pts, true), leaves: oneway !== -1, arrives: oneway !== 1 });
      ends[p.b].push({ ...shape, atA: false, dir: directionAt(p.pts, false), leaves: oneway !== 1, arrives: oneway !== -1 });
    }
    return ends;
  }

  /** Vehicles that come to this end of a two-way street and find no other street to go on. */
  const stuckAt = (list, me) =>
    me.leaves && me.arrives ? VEHICLES.filter((m) => me.piece.modes[m] && !list.some((o) => o !== me && o.leaves && o.piece.modes[m])) : [];
  /** Is there anything at a node that is closed to vehicles which may use the street? Zone borders and the model edge are not street nodes. */
  const closedNear = (node, p) => node.street === null || node.end !== null || world.edgesAt(node.street).some((e) => VEHICLES.some((m) => p.modes[m] && !e.modes[m]));

  /**
   * How far from its nodes the lanes of a street end: { backs: [A, B], turning: [Map, Map], unsure }. Where vehicles have to turn round,
   * and at the edge of the model, the lanes end early enough for that to happen on open, legal ground. turning = mode -> can it turn
   * there? unsure = some vehicle finds no legal ground at an end, for example on a street that runs half outside the model.
   */
  function placeEnds(p, layout, ends) {
    const sides = [[p.a, true], [p.b, false]].map(([n, atA]) => ({ node: split.nodes[n], list: ends[n], me: ends[n].find((k) => k.piece === p && k.atA === atA) }));
    const backs = sides.map(({ node, list, me }) => setback(list, me, node));
    const turning = [new Map(), new Map()];
    const most = p.length - Math.max(LEAST, Math.min(1, p.length * 0.2));
    const room = () => most - backs[0] - backs[1];
    if (room() < 0) return { backs: backs.map((b) => (b * most) / (backs[0] + backs[1])), turning, unsure: sides.some(({ node }) => closedNear(node, p)) };
    let unsure = false;
    sides.forEach(({ node, list, me }, side) => {
      if (!closedNear(node, p) && list.length > 1) return;
      const users = VEHICLES.filter((m) => p.modes[m]);
      const stuck = stuckAt(list, me);
      const usual = backs[side];
      const limit = Math.min(TURN_SEARCH, room());
      let best = null;
      for (let more = 0; more <= limit; more += 0.5) {
        const lines = draw(p, layout, side ? [backs[0], usual + more] : [usual + more, backs[1]]);
        const [come, go] = side ? [lines.forward, lines.back] : [lines.back, lines.forward];
        const tips = [...come.map((l) => ({ at: l[l.length - 1], dir: endDir(l) })), ...go.map((l) => ({ at: l[0], dir: startDir(l) }))];
        const open = those(users, (m) => tips.every((pose) => onRoad(pose, m)));
        const loops = stuck.length ? come.map((l, i) => turners(turnBack(l, go[i], layout), stuck.filter((m) => open.has(m)))) : [];
        const able = new Map(stuck.map((m) => [m, loops.every((s) => s.has(m))]));
        const score = open.size + stuck.filter((m) => able.get(m)).length;
        if (!best || score > best.score) best = { score, more, able, open };
        if (score === users.length + stuck.length) break;
      }
      backs[side] = usual + best.more;
      turning[side] = best.able;
      unsure ||= best.open.size < users.length;
    });
    return { backs, turning, unsure };
  }

  // Short dead ends in which nobody can turn round are left out, which can make a dead end of the street before them.
  const drive = new Map(split.pieces.filter((p) => VEHICLES.some((m) => p.modes[m])).map((p) => [p, layoutFor(p)]));
  const places = new Map();
  let ends;
  for (let check = [...drive.keys()]; check.length; ) {
    ends = endsOf(drive);
    for (const p of check) places.set(p, placeEnds(p, drive.get(p), ends));
    const again = new Set();
    for (const p of check) {
      const dead = [p.a, p.b].findIndex((n) => ends[n].length === 1);
      if (dead < 0 || p.length > STUB || [...places.get(p).turning[dead].values()].includes(true) || edges[p.edge].oneway !== 0) continue;
      drive.delete(p);
      for (const n of [p.a, p.b]) for (const k of ends[n]) again.add(k.piece);
    }
    check = [...again].filter((p) => drive.has(p));
  }

  // ---- lanes --------------------------------------------------------------------------------------------------------------

  const add = (lane) => {
    lane.id = lanes.length;
    lane.length = lineLength(lane.pts);
    lanes.push(lane);
    return lane;
  };

  const oneWay = (lane) => edges[lane.edge].oneway !== 0;
  const byPiece = new Map();
  for (const [p, layout] of drive) {
    const e = edges[p.edge];
    const { backs, unsure } = places.get(p);
    const lines = draw(p, layout, backs);
    const made = {};
    for (const dir of ['forward', 'back']) {
      const [from, to] = dir === 'forward' ? [p.a, p.b] : [p.b, p.a];
      const list = lines[dir].map((pts, i) => {
        const wide = passes(pts);
        const able = those(VEHICLES.filter((m) => p.modes[m] && wide.has(m)), (m) => !unsure || drives(pts, m));
        const bad = trouble(pts, wide, 'lane') ?? (able.size ? null : { kind: 'lane_closed', id: null, at: pts[0], why: 'the lane leaves the ground on which its vehicles may drive' });
        if (bad) {
          gaps.push({ ...bad, street: p.edge });
          return null;
        }
        return add({
          kind: 'lane', edge: p.edge, piece: p.id, pts, width: layout.lane, speed: Math.min(SPEED[e.cls.replace('_link', '')] ?? 3, layout.shared ? 1.5 * e.width : Infinity),
          modes: Object.fromEntries(VEHICLES.map((m) => [m, able.has(m)])), next: [], prev: [], left: null, right: null, shared: null, opposite: null, from, to,
          turn: null, angle: 0, node: null, conflicts: [], index: i,
        });
      });
      list.forEach((l, i) => {
        if (l && list[i - 1]) l.left = list[i - 1].id;
        if (l && list[i + 1]) l.right = list[i + 1].id;
      });
      made[dir] = list.filter(Boolean);
    }
    const [f, b] = [made.forward, made.back];
    for (const [mine, other] of [[f, b], [b, f]]) {
      for (const l of mine) {
        if (!other.length) continue;
        l.opposite = other[other.length - 1].id;
        if (layout.shared) l.shared = l.opposite;
      }
    }
    byPiece.set(p, made);
  }

  // ---- turns --------------------------------------------------------------------------------------------------------------

  split.nodes.forEach((node, n) => {
    if (!ends[n].length) return;
    const incoming = ends[n].flatMap((k) => (k.atA ? byPiece.get(k.piece).back : byPiece.get(k.piece).forward).map((lane) => ({ lane, end: k })));
    const outgoing = ends[n].map((k) => ({ end: k, lanes: k.atA ? byPiece.get(k.piece).forward : byPiece.get(k.piece).back }));
    const turns = [];
    const addTurn = (from, to, pts, able, turn, angle) => {
      const t = add({
        kind: 'turn', edge: null, piece: null, pts, width: Math.min(from.width, to.width), speed: Math.min(from.speed, to.speed, Math.max(1.2, Math.sqrt(SIDE_ACCEL * tightest(pts)))),
        modes: Object.fromEntries(VEHICLES.map((m) => [m, able.has(m)])), next: [to.id], prev: [from.id], left: null, right: null, shared: null, opposite: null, from: n, to: n, turn, angle, node: n, conflicts: [], index: 0,
      });
      from.next.push(t.id);
      to.prev.push(t.id);
      turns.push(t);
      return able;
    };
    const checked = ends[n].some((k) => closedNear(node, k.piece));
    /** Way across the junction for these vehicles -> those that can really use it. */
    const across = (from, to, modes, kerb) => {
      const [d0, d1] = [endDir(from.pts), startDir(to.pts)];
      const angle = turnAngle(d0, d1);
      const turn = Math.abs(angle) < 30 * DEG ? 'straight' : angle > 0 ? 'left' : 'right';
      const pts = blend(from.pts[from.pts.length - 1], d0, to.pts[0], d1, turn === 'left' ? kerb + cornerCurve(kerb, angle) / Math.tan(angle / 2) : Infinity);
      const wide = passes(pts);
      const bad = trouble(pts, wide, 'turn');
      if (bad) {
        gaps.push({ ...bad, street: to.edge });
        return new Set();
      }
      // Only a left turn comes near the corner of the paving; other turns need a look only where something is closed.
      const able = those(modes.filter((m) => wide.has(m)), (m) => (checked ? drives(pts, m) : turn !== 'left' || legal(pts, m)));
      return able.size ? addTurn(from, to, pts, able, turn, angle) : able;
    };
    for (const { lane, end } of incoming) {
      const covered = new Set();
      const count = incoming.filter((k) => k.end === end).length;
      const options = outgoing
        .filter((o) => o.end !== end && o.lanes.length)
        .map((o) => ({ out: o.lanes, kerb: Math.min(end.layout.kerb, o.end.layout.kerb), angle: turnAngle(endDir(lane.pts), startDir(o.lanes[0].pts)) }))
        // From one carriageway of a divided road back into the other one is turning round, not turning right.
        .filter((o) => !(oneWay(lane) && oneWay(o.out[0]) && Math.abs(o.angle) > 150 * DEG))
        .map((o) => ({ ...o, to: targetLane(lane, o.out, o.angle, count), modes: VEHICLES.filter((m) => lane.modes[m] && o.out[0].modes[m]) }))
        .filter((o) => o.modes.length);
      // A lane that is the wrong one for every way on may still take the straightest of them.
      const chosen = options.some((o) => o.to)
        ? options.filter((o) => o.to)
        : options.sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle)).slice(0, 1).map((o) => ({ ...o, to: o.out[Math.min(lane.index, o.out.length - 1)] }));
      for (const o of chosen) for (const m of across(lane, o.to, o.modes, o.kerb)) covered.add(m);
      // Turning round is allowed only where a vehicle has no other way on.
      const back = outgoing.find((o) => o.end === end).lanes;
      const to = back.find((l) => l.index === lane.index) ?? back[back.length - 1];
      const stuck = VEHICLES.filter((m) => lane.modes[m] && !covered.has(m) && to?.modes[m]);
      if (!stuck.length) continue;
      const loop = turnBack(lane.pts, to.pts, end.layout);
      const known = places.get(end.piece).turning[end.atA ? 0 : 1];
      const able = stuck.every((m) => known.has(m)) ? new Set(stuck.filter((m) => known.get(m))) : turners(loop, stuck);
      if (able.size) addTurn(lane, to, loop, able, 'uturn', -Math.PI);
    }
    const boxes = turns.map((t) => bbox(t.pts));
    turns.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = turns[j];
        if (a.prev[0] === b.prev[0] || apart(boxes[i], boxes[j], PASSING) || !meet(a.pts, b.pts, PASSING)) continue;
        a.conflicts.push(b.id);
        b.conflicts.push(a.id);
      }
    });
  });
  for (const l of lanes) l.next.sort((a, b) => lanes[b].angle - lanes[a].angle || a - b);
  return { lanes, nodes: split.nodes, gaps };
}

/** How the paving is divided: lane width, offsets of the lanes of one direction from the centre line (kerb lane first). */
function layoutOf(e) {
  if (e.oneway === 0) {
    if (e.width < SHARED_BELOW) return { shared: true, lane: e.width, offsets: [0], kerb: e.width / 2 };
    const n = Math.max(1, Math.min(3, Math.floor(e.width / 2 / LANE_MIN)));
    const lane = e.width / 2 / n;
    return { shared: false, lane, offsets: Array.from({ length: n }, (_, i) => e.width / 2 - (i + 0.5) * lane), kerb: lane / 2 };
  }
  const n = Math.max(1, Math.min(3, Math.floor(e.width / LANE_MIN)));
  const lane = e.width / n;
  // A single one-way lane keeps to the left as well, as far as a car's width allows.
  const offsets = n === 1 ? [Math.max(0, Math.min(e.width / 4, e.width / 2 - 1.4))] : Array.from({ length: n }, (_, i) => e.width / 2 - (i + 0.5) * lane);
  return { shared: false, lane, offsets, kerb: e.width / 2 - offsets[0] };
}

/** Heading of a piece away from its node, measured a few metres in so that a tiny first segment does not decide. */
function directionAt(pts, atA) {
  const line = atA ? pts : reversed(pts);
  let i = 1;
  let s = dist(line[0], line[1]);
  while (s < 3 && i + 1 < line.length) s += dist(line[i], line[++i]);
  return unit(line[0], line[i]);
}

/** Metres a lane ends before its node, so that the turn into every other street has room for its curve. */
function setback(list, me, node) {
  const { layout } = me;
  const others = list.filter((k) => k !== me);
  if (!others.length) return layout.shared ? 3 * loopRadius(layout.lane) + 0.6 : Math.max(1.5, layout.offsets.at(-1) + 0.8) + (node.end ? 0.8 : 0);
  let back = 0.5;
  for (const o of others) {
    const cos = me.dir[0] * o.dir[0] + me.dir[1] * o.dir[1];
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const corner = sin < 0.09 ? (cos > 0 ? 12 : 0) : Math.max(0, (o.half + me.half * cos) / sin);
    const curve = sin < 0.2 && cos < 0 ? 0 : Math.min(3.5, Math.max(0.6, cornerCurve(Math.min(layout.kerb, o.layout.kerb), Math.acos(Math.max(-1, Math.min(1, -cos))))));
    // Lanes that do not line up, because the street gets wider or narrower, need some length to drift across.
    const drift = cos < -0.87 ? Math.min(8, 3 * misfit(layout.offsets, o.layout.offsets)) : 0;
    back = Math.max(back, Math.min(12, corner + curve), drift);
  }
  return back;
}

/**
 * How far behind the corner of the paving a left turn may begin. A lane runs `kerb` metres beside the paving's edge; an arc that starts
 * c metres before the corner and turns by `angle` comes as close to it as kerb - c * tan(angle / 4).
 */
const cornerCurve = (kerb, angle) => Math.max(0, kerb - CORNER_ROOM) / Math.tan(angle / 4);

/** Largest sideways step between lanes that follow each other. */
function misfit(a, b) {
  const steps = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => Math.abs(a[Math.min(i, a.length - 1)] - b[Math.min(i, b.length - 1)]));
  return Math.max(...steps);
}

/** Which lane of the next street a vehicle ends up in; null when this lane is not the one for that turn. */
function targetLane(lane, out, angle, count) {
  if (Math.abs(angle) < 30 * DEG) return out[Math.min(lane.index, out.length - 1)];
  if (count === 1) return angle > 0 ? out[0] : out[out.length - 1];
  if (angle > 0) return lane.index === 0 ? out[0] : null;
  return lane.right === null ? out[out.length - 1] : null;
}

const loopRadius = (width) => Math.min(1.5, Math.max(0.6, width / 2 - 0.7));

/** Turning round at the end of a lane into the opposite one: a half circle, or a small loop where both directions share one track. */
function turnBack(from, to, layout) {
  const [p0, d0, p1, d1] = [from[from.length - 1], endDir(from), to[0], startDir(to)];
  if (dist(p0, p1) > 0.8) return blend(p0, d0, p1, d1);
  const r = loopRadius(layout.lane);
  const side = leftOf(d0);
  const left = step(step(p0, d0, 2 * r), side, r);
  const right = step(step(p0, d0, 2 * r), side, -r);
  const back = [-d0[0], -d0[1]];
  return [...blend(p0, d0, left, d0), ...blend(left, d0, right, back).slice(1), ...blend(right, back, p1, d1).slice(1)];
}

/** Places along a line, at most `every` metres apart, with the heading there: [{ at, dir }]. */
function along(pts, every) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const n = Math.max(1, Math.ceil(dist(a, b) / every));
    const dir = unit(a, b);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push({ at: lerp(a, b, k / n), dir });
  }
  return out;
}

function tightest(pts) {
  let r = Infinity;
  for (let i = 2; i < pts.length; i++) {
    const a = Math.abs(turnAngle(unit(pts[i - 2], pts[i - 1]), unit(pts[i - 1], pts[i])));
    if (a > 1e-3) r = Math.min(r, (dist(pts[i - 2], pts[i - 1]) + dist(pts[i - 1], pts[i])) / 2 / a);
  }
  return r;
}

/** Smallest distance between a line and a precinct, 0 when it enters it; distances above `max` are reported as `max`. */
function roomBeside(pts, { ring, box, sides }, max) {
  if (apart(bbox(pts), box, max)) return max;
  if (contains(ring, ...pts[0])) return 0;
  let room = max;
  for (let i = 1; i < pts.length; i++) {
    const own = bbox([pts[i - 1], pts[i]]);
    if (apart(own, box, max)) continue;
    for (const s of sides) if (!apart(own, s.box, room)) room = Math.min(room, segmentGap(pts[i - 1], pts[i], s.a, s.b));
  }
  return room;
}

const apart = (p, q, gap) => p.maxX < q.minX - gap || p.minX > q.maxX + gap || p.maxZ < q.minZ - gap || p.minZ > q.maxZ + gap;

/** Do two turning paths come within `gap` metres of each other? */
function meet(a, b, gap) {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) if (segmentGap(a[i - 1], a[i], b[j - 1], b[j]) < gap) return true;
  }
  return false;
}
