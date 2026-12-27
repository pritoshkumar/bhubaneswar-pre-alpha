// How a hired driver gets from a stand, or out of a corner between walls, onto the line of the trip: searches short arcs at full lock or
// straight, forwards and backwards, for the cheapest chain of legal poses. A little of the search per step, so no frame waits for it.
import { closestOnSegment, lineLength, pointAlong } from '../shared/poly.js';
import { forward, wrapAngle } from './geom.js';
import { KINDS } from './kinds.js';
import { arc, axlesOnStreet, holding, poseLegal, rideBox } from './vehicles.js';

const PIECE = 0.3; // metres of one arc: half a metre of room at both ends is enough to get out of a row
const STEPS = [1, 2, 3, 4, 5, 6].map((k) => (k * PIECE) / 6); // metres along an arc at which the axles are looked at: the tip of a footpath is thin
const CELL = 0.2; // two poses closer than this, with about the same heading, count as the same
const TURN = Math.PI / 24;
const REACH = 12; // metres around the start
const BACKWARDS = 1.7; // a metre backwards costs as much as this many forwards
const SWITCH = 1.2; // metres that changing the direction is worth
const LOCK = 0.9; // share of the full lock, so that small errors can still be corrected
const ON_LINE = 0.35; // metres beside the line, and
const ALONG = 0.3; // radians off its direction, at which the usual steering takes over again
const GREED = 1.4; // above 1: a ninth of the looks for a way that may be a sixth longer
const MOST = 6000; // poses looked at before the driver gives this up; turning an auto round in a street of 7 m takes 2,200
const PACE = 0.2; // m/s: whoever walks or drives faster than this will be gone by then
const ROOM = 0.06; // metres kept to walls and parked vehicles, where the vehicle does not stand closer already
const EDGE = 0.5; // metres around the start in which a tyre may be on the very edge of the street, if it stands there now and no other way leads out
const SIGHT = 2; // metres ahead that have to be free for good where the way joins the line, when something in front was the reason for it, and
const ONWARD = 3; // metres of the line itself from there on: the usual steering follows the line and not its nose
const BESIDE = 0.1; // metres kept to both sides in these two
const MOVES = [[1, 0], [1, -1], [1, 1], [-1, 0], [-1, -1], [-1, 1]]; // direction, lock (positive = to the left)

/** A binary heap of [cost, value]: the cheapest comes out first. */
function heap() {
  const a = [];
  const swap = (i, j) => ([a[i], a[j]] = [a[j], a[i]]);
  return {
    get size() {
      return a.length;
    },
    push(cost, value) {
      let i = a.push([cost, value]) - 1;
      for (let up = (i - 1) >> 1; i > 0 && a[up][0] > a[i][0]; up = (i - 1) >> 1) {
        swap(i, up);
        i = up;
      }
    },
    pop() {
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ; ) {
          const [l, r] = [2 * i + 1, 2 * i + 2];
          let least = l < a.length && a[l][0] < a[i][0] ? l : i;
          if (r < a.length && a[r][0] < a[least][0]) least = r;
          if (least === i) break;
          swap(i, least);
          i = least;
        }
      }
      return top[1];
    },
  };
}

const leaves = (c) => Math.hypot(c.vx ?? 0, c.vz ?? 0) > PACE;

/** May the vehicle stand there, with some room around it, once everybody who is on the move has gone? */
function stands(ride, pose, room, ctx, loose = false) {
  const legal = poseLegal(ride, pose, ctx, null, loose);
  if (!legal.ok) return Boolean(legal.moving) && leaves(legal.collider);
  if (!room) return true;
  const box = rideBox(ride);
  const free = ctx.collision.poseFree({ ...box, x: pose.x, y: legal.y, z: pose.z, yaw: pose.yaw, hl: box.hl + room, hw: box.hw + room }, { ignore: ride.id });
  return free.free || leaves(free.collider);
}

/** Would the usual steering find a free way ahead of this pose? */
function seesOn(ride, { x, z, yaw }, { collision }) {
  const box = rideBox(ride);
  const [fx, fz] = forward(yaw);
  const d = box.hl + SIGHT / 2;
  const free = collision.poseFree({ ...box, x: x + fx * d, z: z + fz * d, yaw, hl: SIGHT / 2, hw: box.hw + BESIDE }, { ignore: ride.id, only: 'dynamic' });
  return free.free || leaves(free.collider);
}

/** Metres along the line, from s on, at which a vehicle has everything that stays there behind its nose; -Infinity when the piece shows no such place. */
function clearFrom(ride, line, s, { collision }) {
  const box = rideBox(ride);
  const [step, total] = [0.5, lineLength(line)];
  let from = null;
  for (let d = s + box.hl; d < total; d += step) {
    const p = pointAlong(line, d);
    const free = collision.poseFree({ ...box, x: p.x, z: p.z, yaw: Math.atan2(-p.dx, -p.dz), hl: step / 2, hw: box.hw + BESIDE }, { ignore: ride.id, only: 'dynamic' });
    if (!free.free && !leaves(free.collider)) from = null;
    else if (from === null) from = d;
    else if (d - from >= ONWARD) break;
  }
  return from === null ? -Infinity : from - box.hl;
}

/**
 * line = the part of the trip line that may be joined: [[x, z], ...]; barred = first moves that have just failed here: [[way, lock], ...]
 * past = something in front of the vehicle does not go away: only a way that ends with free sight ahead helps, and best where the line is free again.
 * Returns { look(n) }: looks at n more poses; undefined = not finished, null = no way, otherwise [{ way: 1 | -1, lock: -1..1, length }].
 */
export function findWayOut(ride, line, ctx, barred = [], past = false) {
  const spec = KINDS[ride.kind];
  const round = spec.wheelbase / Math.tan(spec.maxSteer * LOCK); // metres, the tightest circle
  const long = line.map((p, i) => (i ? Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0));
  for (let i = 1; i < long.length; i++) long[i] += long[i - 1];
  const near = ({ x, z, yaw }) => {
    let best = { d: Infinity, turn: Math.PI, s: 0 };
    for (let i = 0; i + 1 < line.length; i++) {
      const c = closestOnSegment(x, z, line[i], line[i + 1]);
      if (c.d < best.d) best = { d: c.d, s: long[i] + c.t * (long[i + 1] - long[i]), turn: Math.abs(wrapAngle(Math.atan2(-(line[i + 1][0] - line[i][0]), -(line[i + 1][1] - line[i][1])) - yaw)) };
    }
    return best;
  };
  const keyOf = (p, way) => `${Math.round(p.x / CELL)},${Math.round(p.z / CELL)},${Math.round(wrapAngle(p.yaw) / TURN)},${way}`;
  const first = { x: ride.x, z: ride.z, yaw: ride.yaw, way: 0, lock: 0, cost: 0, from: null };
  const goal = past ? clearFrom(ride, line, near(first).s, ctx) : -Infinity;
  const guess = ({ d, turn, s }) => Math.max(0, d - ON_LINE, goal - s) + round * Math.max(0, turn - ALONG);
  const room = stands(ride, first, ROOM, ctx, true) ? ROOM : 0;
  const open = heap();
  const seen = new Map([[keyOf(first, 0), 0]]);
  let looked = 0;
  let edge = 0;
  let second = null; // ends with free sight, but the line still leads through what stands there: better than nothing
  open.push(guess(near(first)), first);
  const loose = (pose) => Math.hypot(pose.x - ride.x, pose.z - ride.z) < edge;
  const free = (pose) => stands(ride, pose, room, ctx, loose(pose));
  const onStreet = (pose) => axlesOnStreet(ride.kind, pose, ctx.policy, loose(pose));

  const moves = (end) => {
    const out = [];
    for (let n = end; n.from; n = n.from) {
      const last = out[0];
      if (last && last.way === n.way && last.lock === n.lock) last.length += PIECE;
      else out.unshift({ way: n.way, lock: n.lock, length: PIECE });
    }
    return out;
  };

  return {
    look(n) {
      for (const until = looked + n; looked < until; ) {
        if (!open.size && !edge && !second) {
          edge = EDGE;
          open.push(0, first);
        }
        if (!open.size || looked > MOST) return second;
        const at = open.pop();
        const here = near(at);
        if (at.from && here.d < ON_LINE && here.turn < ALONG && (!past || seesOn(ride, at, ctx))) {
          if (here.s >= goal) return moves(at);
          second ??= moves(at);
        }
        for (const [way, lock] of MOVES) {
          if (!at.from && barred.some((b) => b[0] === way && b[1] === lock)) continue;
          const steer = lock * spec.maxSteer * LOCK;
          const to = arc(at, spec, way * PIECE, steer);
          if (Math.hypot(to.x - ride.x, to.z - ride.z) > REACH) continue;
          const cost = at.cost + PIECE * (way < 0 ? BACKWARDS : 1) + (at.way && at.way !== way ? SWITCH : 0) + (at.from && at.lock !== lock ? 0.1 : 0);
          const key = keyOf(to, way);
          if (cost >= (seen.get(key) ?? Infinity)) continue;
          looked += 2;
          if (!STEPS.every((d) => onStreet(arc(at, spec, way * d, steer))) || !free(to) || !free(arc(at, spec, (way * PIECE) / 2, steer))) continue;
          seen.set(key, cost);
          open.push(cost + GREED * guess(near(to)), { ...to, way, lock, cost, from: at });
        }
      }
      return undefined;
    },
  };
}

/** Controls for driving the moves one after the other, to within two centimetres; null when they are done. Waits while somebody is in the way. */
export function driveMoves(ride, moves, { collision }, dt) {
  const spec = KINDS[ride.kind];
  const at = moves[0];
  if (!at) return null;
  at.length -= ride.speed * dt * at.way;
  const v = ride.speed * at.way;
  const steer = -at.lock * LOCK;
  const wait = { throttle: 0, brake: 1, steer };
  if (at.length < 0.02) {
    if (v === 0) moves.shift();
    return wait;
  }
  const ahead = (d) => arc(ride, spec, at.way * d, at.lock * spec.maxSteer * LOCK);
  const free = () => [0.35, 0.7].every((d) => collision.poseFree({ ...rideBox(ride), ...ahead(Math.min(d, at.length)) }, { ignore: ride.id, only: 'dynamic' }).free);
  if (Math.abs(ride.steer + steer * spec.maxSteer) > 0.005 || v < 0 || !free()) return wait;
  const pace = Math.min(at.way < 0 ? 0.8 : at.lock ? 1.1 : 1.6, Math.sqrt(0.8 * at.length));
  return { throttle: v < pace ? at.way * Math.min(1, 0.8 + holding(ride)) : 0, brake: v > pace + 0.05 ? 0.4 : 0, steer };
}
