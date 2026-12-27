// The driver of an auto-rickshaw or cycle rickshaw. Turns a route from src/nav into the same controls a player has,
// so a hired ride obeys the same physics, streets and precinct lines as every other vehicle. Nothing is skipped or sped up.
import { closestOnSegment, lineLength, pointAlong } from '../shared/poly.js';
import { clamp, forward, wrapAngle } from './geom.js';
import { aimAhead, leftLine, SHARP, SHARP_PACE } from './keepleft.js';
import { KINDS } from './kinds.js';
import { driveMoves, findWayOut } from './manoeuvre.js';
import { PASSING, sideOf, SLANT, swerve } from './swerve.js';
import { holding, lockTo, poseLegal, rideBox, steerLimit } from './vehicles.js';

const ARRIVE = 0.4; // metres between the nose of the vehicle and the end of the route
const NEAR_ENOUGH = 6; // a driver who cannot get closer than this lets the passenger off there (closed street, gate, crowd)
const COMFORT = 0.55; // share of the full brakes a driver uses by choice
const PATIENCE = 5; // seconds behind something that does not move before the driver looks for a way round
const WITH_PEOPLE = 8; // the same behind a person: walkers who cannot pass turn round after 6 seconds, and those who stand there walk on
const PARKED = 0.3; // the same behind another vehicle of the passenger: nobody can move it while the passenger sits here
const ROOM = 0.1; // metres that have to be free on both sides of the way ahead
const SQUEEZE = 0.03; // the same, at walking pace, once the driver has waited for a moment
const A_MOMENT = 1.5; // seconds
const CREEP = 3; // metres of way for which that holds
const WALK_REST = 20; // metres before the end at which a driver behind something that stays sets the passenger down
const STAYS = 3; // seconds after which something that has not moved counts as staying
const GIVE_UP = 90; // seconds without any movement after which the driver tells the passenger to get off
const RAMP = 5; // metres over which the vehicle swings out and back in
const MAX_SWING = 4; // metres sideways: past something that takes the whole own half
const CLEARANCE = 0.35; // metres kept to the thing that is passed
const CLOSE = 0.12; // the same where there is no more room
const GAP = 1; // metres kept to somebody ahead when standing
const EASY = 1.2; // m/s while passing
const MAX_SHUNTS = 10; // back-and-forth moves without progress before the driver gives up
const ROLL = 2.2; // seconds
const CRAWL = 0.2; // m/s: whoever is slower than this does not get on
const DOUBT = 3; // the shunt after which the driver leaves the left side at this place and takes the middle
const FACE_TO_FACE = 4; // seconds in front of a vehicle on the wrong half of the street after which the driver backs out
const FACING = 10; // the same on the own half, when somebody comes the other way and neither gets past
const BACK_OUT = 6; // metres the driver goes back into the own half then
const MAKE_ROOM = 0.8; // metres back from somebody who was touched
const CALM = 1.5; // seconds the driver stands still after a touch
const KEEP = 10; // seconds the driver stays on the own half afterwards
const AFRESH = 14; // seconds of waiting after which the driver looks for a new way from where the vehicle stands
const NO_PROGRESS = 180; // seconds without getting nearer to the end after which the driver gives up
const LOOK_ON = 8; // metres between two looks whether more of the way can be fitted to the street
const BESIDE = 0.8; // metres from the line, or
const ACROSS = 0.6; // radians off its direction, at which a trip begins with a search for a way onto it
const WEDGED = 2; // the shunt after which the driver stops trying and thinks
const POSES = 60; // looked at per step while thinking
const THOUGHTS = 8; // searches without progress; after that only the simple shunts are left
const FURTHER = 3; // metres by which every search at the same place has to end further on: what just failed led back onto the line before the same corner
const RETHINK = 6; // seconds behind somebody who stays before a way round them is looked for

/** Points about one metre apart along a line. One pass, because routes can be kilometres long. */
function even(line) {
  const total = lineLength(line);
  const n = Math.max(1, Math.round(total));
  const out = [line[0]];
  let i = 1;
  let done = 0;
  for (let k = 1; k < n; k++) {
    const goal = (total * k) / n;
    let l = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    while (done + l < goal && i < line.length - 1) {
      done += l;
      i++;
      l = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    }
    const t = l > 0 ? (goal - done) / l : 0;
    out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
  }
  out.push(line.at(-1));
  return out;
}

/** A trip to [x, z], or null when nav knows no route for this vehicle. */
export function planTrip(ride, dest, nav, ctx) {
  const route = nav?.route([ride.x, ride.z], dest, ride.kind, { hired: true });
  if (!route || route.pts.length < 2) return null;
  const lane = leftLine(ride, even(route.pts.map((p) => [p[0], p[1]])), ctx);
  lane.grow();
  const pts = even(lane.line());
  const again = () => planTrip(ride, dest, nav, ctx);
  const trip = { dest: [...dest], again, creep: 0, beside: 0, least: Infinity, stale: 0, stood: 0, lane, looked: 0, pts, total: lineLength(pts), s: 0, best: 0, reverse: 0, shunts: 0, waited: 0, ahead: null, short: 0, plans: null, pass: null, back: 0, yields: false, keep: 0, off: 0, goal: 0, glance: 0, calm: 0, search: null, moves: null, past: false, barred: null, thoughts: 0, status: 'driving' };
  const p = pointAlong(pts, 0);
  if (Math.hypot(p.x - ride.x, p.z - ride.z) > BESIDE || Math.abs(wrapAngle(Math.atan2(-p.dx, -p.dz) - ride.yaw)) > ACROSS) think(ride, trip, ctx);
  return trip;
}

/** Begins to look for a way from where the vehicle stands onto the next metres of the line; past = round something that stays in front of it. */
function think(ride, trip, ctx, past = false) {
  const on = past ? 0 : FURTHER * Math.min(trip.thoughts, 4);
  const i = clamp(Math.floor((trip.s * (trip.pts.length - 1)) / trip.total) - 3 + on, 0, Math.max(0, trip.pts.length - 5));
  const here = trip.barred && Math.hypot(trip.barred.x - ride.x, trip.barred.z - ride.z) < 0.05 && Math.abs(trip.barred.yaw - ride.yaw) < 0.02;
  Object.assign(trip, { search: findWayOut(ride, trip.pts.slice(i, i + 14), ctx, here ? trip.barred.moves : [], past), past, moves: null, pass: null, plans: null, back: 0, reverse: 0, goal: 0, off: 0 });
  trip.thoughts++;
}

/** Thinking, and then driving what was found. Controls, or null when the usual steering has the vehicle again. */
function wayOut(ride, trip, ctx, dt) {
  if (trip.search) {
    const moves = trip.search.look(POSES);
    if (moves === undefined) return halt;
    Object.assign(trip, { search: null, moves, rethink: trip.waited + RETHINK });
    if (!moves && trip.shunts > 0 && !trip.past && !trip.waited) trip.reverse = ROLL; // wedged, no way from here: the next search begins somewhere else
  }
  if (!trip.moves) return null;
  if (ride.blocked && ride.touches) trip.calm = CALM;
  if (trip.calm > 0) {
    trip.calm -= dt;
    return halt;
  }
  if (trip.waited === 0) trip.rethink = RETHINK;
  const stays = trip.waited >= trip.rethink;
  if (ride.blocked && !ride.touches && trip.moves.length) {
    // The street ends a finger's breadth earlier than the plan thought: not the same move again from here.
    const { x, z, yaw } = ride;
    const old = trip.barred && Math.hypot(trip.barred.x - x, trip.barred.z - z) < 0.05 ? trip.barred.moves : [];
    trip.barred = { x, z, yaw, moves: [...old, [trip.moves[0].way, trip.moves[0].lock]] };
  }
  if ((ride.blocked && !ride.touches) || stays) {
    if (trip.thoughts < THOUGHTS || stays) think(ride, trip, ctx, trip.past);
    else trip.moves = null;
    return halt;
  }
  const ctl = driveMoves(ride, trip.moves, ctx, dt);
  if (ctl) return ctl;
  trip.moves = null;
  trip.s = project(trip, ride.x, ride.z, 4, 14);
  trip.best = Math.min(trip.best, trip.s);
  return null;
}

const halt = { throttle: 0, brake: 1, steer: 0 };

/** The vehicle gets no further: close to the destination that is an arrival with a few steps to walk, otherwise a failure. */
function stopFor(trip) {
  const left = trip.total - trip.s;
  trip.status = left < WALK_REST ? 'arrived' : 'blocked';
  trip.short = left < WALK_REST ? left : 0;
  return halt;
}

/** Seconds for which the same thing has been standing at the same place in front of us. */
function staying(trip, c, dt) {
  const [x, z] = c.ring?.[0] ?? [c.x, c.z];
  const same = trip.ahead && trip.ahead.id === c.id && Math.hypot(trip.ahead.x - x, trip.ahead.z - z) < 0.05;
  trip.ahead = same ? { ...trip.ahead, time: trip.ahead.time + dt } : { id: c.id, tag: c.tag, x, z, time: 0 };
  return trip.ahead.time;
}

const isParked = (tag) => Boolean(tag?.startsWith('ride:'));

/** Will it stay there? A parked vehicle for certain, an animal that lies down soon seems so, a person only after a long while. Traffic is waited for. */
const staysThere = ({ tag, time }) => isParked(tag) || (tag === 'animal' && time >= STAYS) || (tag === 'person' && time >= AFRESH);

/** Seconds of standing after which a way round it is looked for. */
const patienceWith = (tag) => (isParked(tag) ? PARKED : tag === 'person' ? WITH_PEOPLE : PATIENCE);

/** Is there half a car length of room behind the vehicle? */
function roomBehind(ride, collision) {
  const [fx, fz] = forward(ride.yaw);
  const own = rideBox(ride);
  return collision.poseFree({ ...own, x: ride.x - fx * (own.hl + 0.4), z: ride.z - fz * (own.hl + 0.4), hl: 0.4 }, { ignore: ride.id, only: 'dynamic' }).free;
}

/** A new way to the same place, from where the vehicle stands now. What is known about waiting stays. */
function startAfresh(trip) {
  const { waited, stale, stood, least, keep, thoughts } = trip;
  const next = trip.again();
  Object.assign(trip, { nextLook: 0 }, next, { waited, stale, stood, least, keep, thoughts: thoughts + next.thoughts, nextAfresh: waited + AFRESH });
}

/** Steering while rolling back so that the vehicle comes back to its line some metres behind. */
function steerBack(ride, trip) {
  const spec = KINDS[ride.kind];
  const goal = pointAlong(trip.pts, Math.max(0, trip.s - 4));
  const angle = wrapAngle(Math.atan2(-(goal.x - ride.x), -(goal.z - ride.z)) - ride.yaw - Math.PI);
  if (Math.abs(angle) > 1.2) return 0;
  const wheels = Math.atan((-2 * spec.wheelbase * Math.sin(angle)) / Math.max(1, Math.hypot(goal.x - ride.x, goal.z - ride.z)));
  return -clamp(wheels / steerLimit(spec, Math.abs(ride.speed)), -1, 1);
}

/** Progress along the line, searched only a little ahead so crossing streets cannot shorten the trip. */
function project(trip, x, z, back = 2, on = 8) {
  const step = trip.total / (trip.pts.length - 1);
  const first = Math.max(0, Math.floor(trip.s / step) - back);
  const last = Math.min(trip.pts.length - 1, Math.ceil(trip.s / step) + on);
  let best = { d: Infinity, s: trip.s };
  for (let i = first; i < last; i++) {
    const c = closestOnSegment(x, z, trip.pts[i], trip.pts[i + 1]);
    if (c.d < best.d) best = { d: c.d, s: (i + c.t) * step };
  }
  return best.s;
}

/** Takes over a line that has changed ahead. Swings round obstacles are no longer in it, so the way driven so far can be a little shorter. */
function refit(ride, trip) {
  trip.pts = even(trip.lane.line());
  trip.total = lineLength(trip.pts);
  trip.s = project(trip, ride.x, ride.z, 8);
  trip.best = Math.min(trip.best, trip.s);
}

/** Fits the next part of the way to the street as soon as walls, poles and carts are loaded there. */
export function lookOn(ride, trip) {
  if (trip.lane.grow()) refit(ride, trip);
  trip.looked = trip.s;
}

const pathPose = (pts, s) => {
  const p = pointAlong(pts, s);
  return { x: p.x, z: p.z, yaw: Math.atan2(-p.dx, -p.dz) };
};

/** Up to four ways round an obstacle, the shorter one first: that is the right side of a parked vehicle and the left side of an oncoming one. */
function plansAround(ride, trip, c) {
  const { hl, hw } = rideBox(ride);
  const p = pointAlong(trip.pts, trip.s);
  // Extent of the obstacle along the line of travel and across it, positive = right of the line.
  const corners = c.ring ?? [[c.x - c.r, c.z - c.r], [c.x + c.r, c.z - c.r], [c.x + c.r, c.z + c.r], [c.x - c.r, c.z + c.r]];
  const along = corners.map(([x, z]) => (x - p.x) * p.dx + (z - p.z) * p.dz);
  const across = corners.map(([x, z]) => (x - p.x) * -p.dz + (z - p.z) * p.dx);
  const from = trip.s + Math.min(...along) - hl - 0.3;
  const to = trip.s + Math.max(...along) + hl + 0.3;
  const start = Math.max(0, Math.min(trip.s, from - RAMP));
  return [CLEARANCE, CLOSE].flatMap((gap) =>
    [Math.max(...across) + hw + gap, Math.min(...across) - hw - gap]
      .filter((off) => Math.abs(off) > 0.05 && Math.abs(off) <= MAX_SWING && to + RAMP < trip.total)
      .sort((a, b) => Math.abs(a) - Math.abs(b))
      .map((off) => ({ off, start, from, to, end: to + RAMP })));
}

/** The trip line with a smooth bulge, or null when any place on it would be illegal or occupied right now. */
function tryPlan(ride, trip, plan, ctx) {
  const ease = (t) => t * t * (3 - 2 * t);
  const share = (s) => ease(clamp((s - plan.start) / Math.max(0.5, plan.from - plan.start), 0, 1)) * ease(clamp((plan.end - s) / RAMP, 0, 1));
  const bulge = [];
  for (let s = plan.start; s <= plan.end; s += 0.5) {
    const p = pointAlong(trip.pts, s);
    const off = plan.off * share(s);
    bulge.push([p.x - p.dz * off, p.z + p.dx * off]);
  }
  for (let i = 0; i + 1 < bulge.length; i++) {
    const [a, b] = [bulge[i], bulge[i + 1]];
    if (!poseLegal(ride, { x: a[0], z: a[1], yaw: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) }, ctx).ok) return null;
  }
  const step = trip.total / (trip.pts.length - 1);
  const pts = [...trip.pts.slice(0, Math.ceil(plan.start / step)), ...bulge, ...trip.pts.slice(Math.floor(plan.end / step) + 1)];
  // Resampling changes the length a little; everything before `start` keeps its distance along the line.
  return { pts: even(pts), end: plan.end + 1 };
}

/**
 * Controls for this step. trip.status becomes 'arrived' or 'blocked' when the trip is over.
 * reason = why the last step was stopped (ride.blocked), so the driver can shunt around a tight corner.
 */
export function chauffeur(ride, trip, ctx, dt) {
  const { collision } = ctx;
  const spec = KINDS[ride.kind];
  if (trip.status !== 'driving') return halt;
  trip.waited = Math.abs(ride.speed) < 0.05 ? trip.waited + dt : 0;
  if (!trip.waited) Object.assign(trip, { nextLook: 0, nextAfresh: 0 }); // both are seconds of the present wait
  trip.stale += dt; // both since the last three metres that were won
  const crawls = Math.abs(ride.speed) < CRAWL;
  if (crawls) trip.stood += dt;
  if (trip.waited > GIVE_UP || trip.stale > NO_PROGRESS) return stopFor(trip);
  if (trip.waited >= AFRESH && trip.waited >= (trip.nextAfresh ?? 0)) startAfresh(trip);
  if (trip.search || trip.moves) {
    const ctl = wayOut(ride, trip, ctx, dt);
    if (ctl) return ctl;
  }
  if (trip.back > 0) {
    // Room for a swing, or out of somebody's way: straight back, slowly, and only while nobody is close behind.
    trip.back -= Math.abs(ride.speed) * dt;
    trip.s = Math.max(0, trip.s - Math.abs(ride.speed) * dt);
    if (trip.back > 0 && !ride.blocked && roomBehind(ride, collision)) return { throttle: -1, brake: 0, steer: trip.yields ? steerBack(ride, trip) : 0 };
    trip.back = 0;
    trip.yields = false;
    trip.s = trip.pass ? trip.pass.start : project(trip, ride.x, ride.z, 4);
    trip.best = trip.s;
  }
  trip.s = Math.max(trip.s, project(trip, ride.x, ride.z));
  if (trip.pass && trip.s > trip.pass.end) trip.pass = null;
  if (!trip.pass && trip.s > trip.looked + LOOK_ON) lookOn(ride, trip);
  const left = trip.total - trip.s;
  if (left < trip.least - 3) {
    // A shorter line drawn while standing brings nobody nearer: the passenger goes on being told why nothing moves.
    Object.assign(trip, { least: left, stale: 0, stood: crawls ? trip.stood : 0, nextAfresh: 0, cornered: false });
  }
  const stopAt = spec.size[2] / 2 + ARRIVE;
  if (left < stopAt || (ride.blocked && left < NEAR_ENOUGH)) {
    trip.status = 'arrived';
    return halt;
  }
  if (trip.s > trip.best + 3) {
    trip.best = trip.s;
    trip.shunts = 0;
    trip.thoughts = 0;
  }

  const v = Math.abs(ride.speed);
  // Six looks a second are enough to decide about moving over. A planned way round (trip.pass) already is the decision.
  trip.keep = Math.max(0, trip.keep - dt);
  if (trip.pass || trip.keep > 0) trip.goal = 0;
  else if (--trip.glance <= 0) {
    trip.goal = swerve(ride, trip, ctx);
    trip.glance = 10;
    const side = sideOf(ride, trip);
    if ((side - trip.off) * (trip.goal - side) > 0) trip.off = side; // already part of the way over
  }
  trip.off += clamp(trip.goal - trip.off, -SLANT * v * dt, SLANT * v * dt);
  const [near, far] = [pointAlong(trip.pts, trip.s + 0.5), pointAlong(trip.pts, trip.s + 4.5)];
  const sharp = !trip.pass && Math.abs(wrapAngle(Math.atan2(far.dx, far.dz) - Math.atan2(near.dx, near.dz))) > SHARP;
  const aim = pointAlong(trip.pts, trip.s + (sharp ? aimAhead(v) : 1.6 + 0.6 * v));
  aim.x -= aim.dz * trip.off;
  aim.z += aim.dx * trip.off;
  const lock = steerLimit(spec, v);
  const wanted = lockTo(ride, spec, aim);

  // Three-point turn: when the nose is stuck, roll back on opposite lock, then try forward again.
  if (ride.blocked) {
    if (ride.touches) {
      // Somebody came too close: a little room for them where there is any, a moment of patience, and then the look ahead decides when to go on.
      Object.assign(trip, { back: roomBehind(ride, collision) ? MAKE_ROOM : 0, yields: false, reverse: 0, calm: CALM });
      return halt;
    }
    trip.shunts++;
    if (trip.shunts >= WEDGED && trip.thoughts < THOUGHTS) {
      think(ride, trip, ctx);
      return halt;
    }
    trip.reverse = trip.reverse > 0 ? 0 : ROLL;
    if (trip.shunts > MAX_SHUNTS) return stopFor(trip);
    if (trip.shunts === DOUBT && !trip.pass && trip.lane.centre(ride.x, ride.z)) refit(ride, trip);
  }
  if (trip.calm > 0) {
    trip.calm -= dt;
    return halt;
  }
  if (trip.reverse > 0) {
    trip.reverse -= dt;
    return { throttle: ride.speed > 0.05 ? 0 : -1, brake: ride.speed > 0.05 ? 1 : 0, steer: clamp(Math.sign(wanted) || 1, -1, 1) };
  }

  const brakes = COMFORT * (spec.brakeFront + spec.brakeRear);
  let limit = Math.sqrt(2 * brakes * Math.max(0, left - stopAt)) + 0.2;
  if (Math.abs(wanted) > 0.02) limit = Math.min(limit, Math.sqrt((spec.maxLat * spec.wheelbase * 0.7) / Math.tan(Math.min(1.2, Math.abs(wanted)))));
  // Slow down in time for bends ahead: compare the direction of the line here and a braking distance on.
  const here = pointAlong(trip.pts, trip.s + 0.5);
  for (let d = 3; d <= 4 + (v * v) / (2 * brakes); d += 2) {
    const there = pointAlong(trip.pts, trip.s + d);
    const bend = Math.abs(wrapAngle(Math.atan2(there.dx, there.dz) - Math.atan2(here.dx, here.dz)));
    if (bend > 0.4) limit = Math.min(limit, Math.sqrt((bend > SHARP ? SHARP_PACE : 2.2) ** 2 + 2 * brakes * Math.max(0, d - 3)));
  }
  if (Math.max(Math.abs(trip.goal), Math.abs(trip.off)) > 0.2) limit = Math.min(limit, PASSING);
  // Somebody in the way: wait behind them. People and traffic come in through collision.setObstacles().
  const box = rideBox(ride);
  if (trip.pass) {
    // While passing, look along the planned line: straight ahead is still the thing that is being passed.
    limit = Math.min(limit, EASY);
    if ([0.6, 1.2].some((d) => !collision.poseFree({ ...box, ...pathPose(trip.pts, trip.s + d) }, { ignore: ride.id, only: 'dynamic' }).free)) limit = 0;
  } else {
    const [fx, fz] = forward(ride.yaw);
    const ahead = (d, spare) => ({ ...box, x: ride.x + fx * (box.hl + d / 2), z: ride.z + fz * (box.hl + d / 2), hl: d / 2, hw: box.hw + spare });
    if (trip.waited > A_MOMENT) trip.creep = trip.s + CREEP;
    const spare = trip.s < trip.creep ? SQUEEZE : ROOM;
    const lookAhead = (d, side = spare) => collision.poseFree(ahead(d, side), { ignore: ride.id, only: 'dynamic' });
    let near = GAP + 1 + v * 0.5 + (v * v) / (2 * brakes);
    const found = lookAhead(near);
    if (!found.free) {
      // Free distance by halving, then the speed from which a comfortable stop at GAP is still possible.
      let clear = 0;
      for (let i = 0; i < 6; i++) {
        const mid = (clear + near) / 2;
        if (lookAhead(mid).free) clear = mid;
        else near = mid;
      }
      const stop = Math.sqrt(1.6 * brakes * Math.max(0, clear - GAP));
      limit = Math.min(limit, stop < 0.25 ? 0 : stop);
      if (staying(trip, found.collider, dt) >= STAYS && trip.waited > 0 && left < WALK_REST) return stopFor(trip);
      const other = trip.waited >= FACE_TO_FACE ? collision.poseFree(ahead(GAP + 1, ROOM), { ignore: ride.id, only: 'driven' }).collider : null;
      const same = other ? Math.cos(other.yaw - ride.yaw) : 1; // 1 = goes our way: nothing is won by making room
      const yields = !trip.cornered && (same < -0.3 ? sideOf(ride, trip) > 0.3 || trip.waited >= FACING : same < 0.5 && sideOf(ride, trip) > 0.3);
      if (yields && !roomBehind(ride, collision)) {
        startAfresh(trip); // no way back either: perhaps there is one from exactly here
        trip.cornered = true;
      } else if (yields) {
        Object.assign(trip, { back: BACK_OUT, yields: true, keep: KEEP, goal: 0, plans: null, waited: 0, nextLook: 0 });
        return halt;
      }
      if (trip.waited >= patienceWith(found.collider.tag) && !trip.plans?.length && trip.waited >= (trip.nextLook ?? 0)) {
        trip.plans = plansAround(ride, trip, found.collider);
        trip.nextLook = trip.waited + PATIENCE;
      }
    } else {
      trip.plans = null;
      trip.ahead = null;
      if (spare < ROOM && !lookAhead(near, ROOM).free) trip.beside = trip.s + GAP + 1 + 2 * box.hl;
    }
    if (trip.s < trip.beside) limit = Math.min(limit, EASY); // until the whole vehicle is past them
  }
  // One plan per step keeps the step time even.
  if (trip.plans?.length) {
    const plan = trip.plans.shift();
    const line = tryPlan(ride, trip, plan, ctx);
    if (line) {
      Object.assign(trip, { pts: line.pts, total: lineLength(line.pts), plans: null, waited: 0, nextLook: 0, shunts: 0 });
      trip.pass = { start: plan.start, end: line.end };
      Object.assign(trip, { back: trip.s - plan.start, yields: false });
    }
  }
  // No swing round it is possible: to and fro then, like out of a stand.
  if (trip.plans && !trip.plans.length && trip.thoughts < THOUGHTS && staysThere(trip.ahead)) think(ride, trip, ctx, true);

  const steer = -clamp(wanted / Math.max(lock, 1e-3), -1, 1);
  if (ride.speed > limit + 0.15 || limit === 0) return { throttle: 0, brake: clamp((ride.speed - limit) / 1.5 + 0.15, 0, limit === 0 ? 1 : COMFORT), steer };
  return { throttle: clamp((limit - ride.speed) * 1.5 + holding(ride), 0, 1), brake: 0, steer };
}
