// Turns nav.lanes (contract section 8) into something a vehicle can follow without stopping to think: lanes trimmed clear of
// junctions, turning curves between them, room to the left and right, and only the parts of the network where a vehicle can
// keep going for ever. Nothing here invents streets: every lane comes from nav, every width and mode from world.streets.
//
// Two kinds of nav are understood. If nav draws its own turns (lanes of kind 'turn', edge null), its lanes and turns are used as
// drawn. If lanes simply end at the junction (the plain form of contract section 8), they are trimmed and turns are added here.
import { closestOnRing, closestOnSegment, contains, segIntersect } from '../shared/poly.js';
import { cut, track, trackAt, turnCurve } from './paths.js';
import { MODES, MODE_LIMITS, NO_VEHICLE_WAYS } from './spec.js';

const RANK = { trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 1, service: 1 };
export const rankOf = (cls) => RANK[(cls ?? '').replace('_link', '')] ?? 0;

const SIDE_ACCEL = 1.6; // m/s2 a relaxed driver accepts in a bend
const STOP_BACK = 2.2; // metres kept between the stop line and the crossing street, so that people can cross in front
const CORNER_ROOM = 0.9; // metres from the middle of a left turn to the corner (same figure as src/nav/lanes.js)
const OWN_LANE = 2.4; // metres to either side of a lane that belong to it; wide streets have several lanes
const FAR_SIDE = 4.5; // metres towards the other side that can be borrowed to pass; both stay inside what lookAlong sees
const HALF_TRACK = 0.35; // metres either side of a turn that have to be road
const NARROW = 5; // metres; below this two vehicles do not take the same sharp corner together
const PRECINCT_GAP = 0.3; // vehicle bodies stay at least this far from a precinct line
const WALL_GAP = 0.05; // metres; vehicles keep 0.12 m more from the edge of their lane

const modeSet = (m) => new Set(Array.isArray(m) || m instanceof Set ? m : Object.keys(m ?? {}).filter((k) => m[k]));

/** policy (optional): turns that leave the surface on which it lets a vehicle drive are not used. */
export function createLaneNet(world, nav, policy = null) {
  const { edges, nodes } = world.streets;
  const drawn = nav.lanes.some((l) => l.kind === 'turn' || l.edge === null);
  const report = { given: nav.lanes.length, turns: drawn ? 'nav' : 'added here', used: 0, dropped: {}, droppedIds: {} };
  let current = null; // the nav lane being looked at
  const drop = (why) => {
    report.dropped[why] = (report.dropped[why] ?? 0) + 1;
    (report.droppedIds[why] ??= []).push(current.id);
    return null;
  };
  const p = {};
  const q = {};

  const setback = (node, own) => {
    const others = world.edgesAt(node).filter((e) => e !== own);
    if (others.length === 0) return 1.5 + own.width / 4;
    if (others.length === 1) return 1.0;
    return Math.max(...others.map((e) => e.width)) / 2 + STOP_BACK;
  };

  const nearPrecinct = (t, reach) => {
    const xs = t.pts.map((a) => a[0]);
    const zs = t.pts.map((a) => a[1]);
    return world
      .query('zones', Math.min(...xs) - reach, Math.min(...zs) - reach, Math.max(...xs) + reach, Math.max(...zs) + reach)
      .filter((zone) => zone.kind === 'temple_precinct');
  };

  function makeLane(lane) {
    current = lane;
    const e = Number.isInteger(lane.edge) && lane.edge >= 0 ? edges[lane.edge] : null;
    const modes = modeSet(lane.modes);
    modes.delete('foot');
    if (!e) {
      // A turn drawn by nav. Its room and rank follow from the lanes it joins, see below.
      const t = track(lane.pts);
      const reversal = lane.turn === 'uturn';
      const [mode] = modes;
      if (policy && mode) {
        for (let s = 0; s <= t.len; s++) {
          trackAt(t, s, p);
          if ([-HALF_TRACK, HALF_TRACK].some((k) => !policy.allows(mode, p.x + p.dz * k, p.z - p.dx * k))) return drop('turn leaves the road');
        }
      }
      return { ...t, id: lane.id, kind: 'turn', edge: null, reversal, rank: 0, modes, speed: lane.speed ?? 3, next: lane.next ?? [], bend: lane.angle ?? 0, node: lane.node, caps: [], controlled: false, precinct: nearPrecinct(t, 2).length > 0 };
    }
    if (NO_VEHICLE_WAYS.has(e.way)) return drop('vehicle-free way');
    for (const m of [...modes]) if (e.modes && e.modes[m] === false) modes.delete(m);
    const whole = track(lane.pts);
    if (!(whole.len > 0.5)) return drop('too short');

    // Direction of travel and lateral position relative to the mapped centre line.
    trackAt(whole, whole.len / 2, p);
    const centre = track(e.pts);
    let best = Infinity;
    let along = 1;
    let offset = 0;
    for (let s = 0; s <= centre.len; s += Math.max(0.5, centre.len / 60)) {
      trackAt(centre, s, q);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < best) {
        best = d;
        along = q.dx * p.dx + q.dz * p.dz >= 0 ? 1 : -1;
        offset = (p.x - q.x) * p.dz - (p.z - q.z) * p.dx;
      }
    }
    const from = along > 0 ? e.a : e.b;
    const to = along > 0 ? e.b : e.a;

    trackAt(whole, 0, p);
    const back = (p.x - nodes[from][0]) * p.dx + (p.z - nodes[from][1]) * p.dz;
    trackAt(whole, whole.len, p);
    const front = (nodes[to][0] - p.x) * p.dx + (nodes[to][1] - p.z) * p.dz;
    const max = drawn ? 0 : whole.len * 0.35;
    const s0 = Math.min(max, Math.max(0, setback(from, e) - back));
    const s1 = whole.len - Math.min(max, Math.max(0, setback(to, e) - front));
    const t = track(cut(lane.pts, s0, s1));

    const twoWay = e.oneway === 0;
    let toLeft = e.width / 2 - offset;
    let toFar = e.width / 2 + offset;
    let toCentre = twoWay ? offset : toFar;

    let precinct = false;
    const walls = { left: Infinity, right: Infinity }; // mapped widths reach into some houses
    const rings = nearPrecinct(t, e.width);
    const zones = new Set();
    for (let s = 0; s <= t.len; s += Math.max(0.5, Math.min(2, t.len / 2))) {
      trackAt(t, s, p);
      if (!world.inCoverage(p.x, p.z) && closestOnRing(world.meta.coverage, p.x, p.z).d > 0.5) return drop('outside coverage');
      if (world.waterAt(p.x, p.z) && !e.bridge) return drop('crosses water');
      if (world.query('buildings', p.x, p.z, p.x, p.z).some((b) => contains(b.ring, p.x, p.z))) return drop('crosses a building');
      for (const zone of world.zonesAt(p.x, p.z)) zones.add(zone);
      const w = e.width / 2 + Math.abs(offset);
      for (const b of world.query('buildings', p.x - w, p.z - w, p.x + w, p.z + w)) {
        const c = closestOnRing(b.ring, p.x, p.z);
        const side = (c.x - p.x) * p.dz - (c.z - p.z) * p.dx >= 0 ? 'left' : 'right';
        walls[side] = Math.min(walls[side], c.d - WALL_GAP);
      }
      for (const zone of rings) {
        const c = closestOnRing(zone.ring, p.x, p.z);
        if (contains(zone.ring, p.x, p.z)) return drop('inside a precinct');
        const left = (c.x - p.x) * p.dz - (c.z - p.z) * p.dx >= 0;
        const room = c.d - PRECINCT_GAP;
        if (room < e.width) precinct = true;
        if (left) toLeft = Math.min(toLeft, room);
        else {
          toFar = Math.min(toFar, room);
          toCentre = Math.min(toCentre, room);
        }
      }
    }
    for (const zone of zones) for (const m of [...modes]) if (!zone.vehicles.includes(m)) modes.delete(m);
    for (const m of [...modes]) {
      const lim = MODE_LIMITS[m];
      const fits = lim && (twoWay ? e.width >= lim.fits : e.width >= lim.width + 0.5);
      // toLeft + toCentre is the width of our own half, wherever nav drew the lane in it.
      if (!fits || toLeft + toCentre < lim.width + 0.15) modes.delete(m);
    }
    if (!modes.size) return drop('no mode fits or is allowed');
    toLeft = Math.min(toLeft, OWN_LANE, walls.left);
    toCentre = Math.min(toCentre, OWN_LANE, walls.right);
    toFar = Math.min(toFar, twoWay ? FAR_SIDE : OWN_LANE, walls.right);

    const caps = [];
    for (let i = 1; i + 1 < t.pts.length; i++) {
      const [a, b, c] = [t.pts[i - 1], t.pts[i], t.pts[i + 1]];
      const l1 = t.cum[i] - t.cum[i - 1];
      const l2 = t.cum[i + 1] - t.cum[i];
      const cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2);
      const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
      if (angle > 0.15) caps.push([t.cum[i], Math.max(1.4, Math.sqrt((SIDE_ACCEL * Math.min(l1, l2, 8)) / 2 / Math.tan(angle / 2)))]);
    }
    return { ...t, id: lane.id, kind: 'lane', edge: e, along, rank: rankOf(e.cls), width: e.width, modes, speed: lane.speed ?? 4, next: lane.next ?? [], toLeft, toCentre, toFar, twoWay, node: drawn ? lane.to : to, caps, controlled: false, precinct };
  }

  const byId = new Map();
  const main = [];
  for (const lane of nav.lanes) {
    const l = makeLane(lane);
    if (!l) continue;
    byId.set(l.id, l);
    main.push(l);
  }
  // Where nav offers no way on at a dead end, turning round is the way on (only for vehicles that can, see MODE_LIMITS.uturn).
  for (const l of main) {
    if (l.kind !== 'lane' || drawn) continue;
    const onward = l.next.filter((id) => byId.has(id));
    l.next = onward.length ? onward : main.filter((o) => o.edge === l.edge && o.along === -l.along).map((o) => o.id);
  }

  const all = [...main];
  const atNode = new Map();
  const file = (turn, from, to) => {
    turn.from = from;
    turn.links = [to];
    turn.rank = from.rank;
    // Both lanes' limits hold on the way across, so the lateral position never has to jump.
    // A left turn is drawn close to the corner of the paving; beyond that is where people stand.
    turn.toLeft = Math.min(from.toLeft, to.toLeft, turn.bend > 0.3 ? CORNER_ROOM : Infinity);
    turn.toCentre = Math.min(from.toCentre, to.toCentre);
    if (turn.reversal) turn.toLeft = turn.toCentre = 0; // nav has checked the drawn loop, not the ground beside it
    turn.toFar = turn.toCentre;
    turn.width = Math.min(from.width, to.width);
    if (turn.reversal) for (const m of [...turn.modes]) if (from.width < MODE_LIMITS[m].uturn) turn.modes.delete(m);
    if (!atNode.has(turn.node)) atNode.set(turn.node, []);
    atNode.get(turn.node).push(turn);
  };
  for (const l of main) {
    if (l.kind === 'turn') continue;
    l.links = [];
    for (const id of l.next) {
      const to = byId.get(id);
      if (!to) continue;
      if (to.kind === 'turn') {
        const target = byId.get(to.next[0]);
        if (!target) continue;
        file(to, l, target);
        l.links.push(to);
        continue;
      }
      trackAt(l, l.len, p);
      trackAt(to, 0, q);
      if (Math.hypot(q.x - p.x, q.z - p.z) < 0.3) {
        l.links.push(to);
        continue;
      }
      const { pts, radius } = turnCurve([p.x, p.z], [p.dx, p.dz], [q.x, q.z], [q.dx, q.dz]);
      const t = track(pts);
      const rings = nearPrecinct(t, 2);
      if (!t.pts.every(([x, z]) => rings.every((r) => !contains(r.ring, x, z) && closestOnRing(r.ring, x, z).d > 0.75 + PRECINCT_GAP))) continue;
      const turn = {
        ...t, id: `t${l.id}>${to.id}`, kind: 'turn', edge: null, reversal: to.edge === l.edge && to.along === -l.along, node: l.node, next: [to.id],
        modes: new Set([...l.modes].filter((m) => to.modes.has(m))),
        bend: Math.atan2(p.dz * q.dx - p.dx * q.dz, p.dx * q.dx + p.dz * q.dz), // positive = left
        speed: Math.min(Math.max(l.speed, to.speed), Math.max(1.3, Math.sqrt(SIDE_ACCEL * radius))), caps: [], controlled: false, precinct: rings.length > 0,
      };
      file(turn, l, to);
      all.push(turn);
      l.links.push(turn);
    }
  }

  // Which turns at one junction bring two vehicles together. The same bend driven the other way is ordinary oncoming traffic.
  const clashes = new Map();
  for (const turns of atNode.values()) {
    for (const t of turns) {
      // A sharp bend between narrow streets is the exception: two vehicles cannot swing round it side by side.
      const tight = Math.abs(t.bend) > 0.5 && t.width < NARROW;
      const list = turns.filter((o) => o !== t && o.from !== t.from && (tight || !(o.from.edge === t.links[0].edge && o.links[0].edge === t.from.edge)) && closer(o.pts, t.pts, 1.6));
      clashes.set(t, list);
      t.sharp = t.reversal || Math.abs(t.bend) > 0.5;
      t.controlled = list.length > 0 || t.sharp;
    }
  }
  const conflicts = (turn) => clashes.get(turn) ?? [];

  // Per mode, keep only strongly connected parts: a vehicle there never runs out of road.
  const alive = {};
  for (const mode of MODES) alive[mode] = strongParts(all, mode);
  report.used = main.length;
  report.lanesPerMode = Object.fromEntries(MODES.map((m) => [m, main.filter((l) => alive[m].has(l)).length]));

  const into = new Map(all.map((l) => [l, []])); // what leads into a lane or turn
  for (const l of all) for (const o of l.links) into.get(o)?.push(l);

  return { lanes: main, all, alive, conflicts, into, report };
}

/** Whether two lines come closer to each other than d anywhere. Their corners alone do not tell: a straight turn has only its two ends. */
function closer(p, q, d) {
  for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) {
    const [a, b, c, e] = [p[i - 1], p[i], q[j - 1], q[j]];
    // Two sections that do not cross are closest at an end of one of them.
    if (segIntersect(a, b, c, e) || closestOnSegment(a[0], a[1], c, e).d < d || closestOnSegment(b[0], b[1], c, e).d < d || closestOnSegment(c[0], c[1], a, b).d < d || closestOnSegment(e[0], e[1], a, b).d < d) return true;
  }
  return false;
}

/** Members of cycles in the graph restricted to one mode (Tarjan, without recursion). */
function strongParts(lanes, mode) {
  const usable = lanes.filter((l) => l.modes.has(mode));
  const info = new Map();
  const keep = new Set();
  const stack = [];
  let counter = 0;
  for (const root of usable) {
    if (info.has(root)) continue;
    const work = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1];
      const [l] = top;
      if (top[1] === 0) {
        info.set(l, { index: counter, low: counter, on: true });
        counter++;
        stack.push(l);
      }
      const me = info.get(l);
      const nexts = l.links ?? [];
      if (top[1] < nexts.length) {
        const n = nexts[top[1]++];
        if (!n.modes.has(mode)) continue;
        const other = info.get(n);
        if (!other) work.push([n, 0]);
        else if (other.on) me.low = Math.min(me.low, other.index);
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = info.get(work[work.length - 1][0]);
        parent.low = Math.min(parent.low, me.low);
      }
      if (me.low === me.index) {
        const part = [];
        let o;
        do {
          o = stack.pop();
          info.get(o).on = false;
          part.push(o);
        } while (o !== l);
        if (part.length > 1) for (const x of part) keep.add(x);
      }
    }
  }
  return keep;
}
