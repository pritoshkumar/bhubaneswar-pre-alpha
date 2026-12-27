// Vehicle physics: longitudinal forces, a steered three- or two-wheeler on an exact arc, and the legal-pose test.
// A vehicle only ever moves from one legal pose to another legal pose, so no rule needs to push it back out.
import { WALKER_RADIUS } from '../shared/colliders.js';
import { GRAVITY, STOPPED } from './constants.js';
import { approach, boxRing, clamp, forward, local, right, wrapAngle } from './geom.js';
import { KINDS, WIDE_ROAD } from './kinds.js';

const MAX_AXLE_STEP = 0.3; // metres of height difference a wheel accepts under the body before the vehicle refuses
const BRUSH = 0.35; // metres sideways per metre of way along a wall: steeper than about 19 degrees the vehicle stands

export function newRide({ id, kind, x, z, yaw = 0, role, src = 'modelled' }, y = 0) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`ride ${id}: unknown kind ${kind}`);
  const as = role ?? spec.roles[0];
  if (!spec.roles.includes(as)) throw new Error(`ride ${id}: a ${kind} has no role ${as}`);
  return { id, kind, role: as, src, x, y, z, yaw, speed: 0, steer: 0, wheel: 0, lean: 0, pitch: 0, pedal: 0, throttle: 0, brakeFront: 0, brakeRear: 0, engine: 'off', blocked: null, touches: false };
}

export const rideBox = (ride) => {
  const [w, h, l] = KINDS[ride.kind].size;
  return { x: ride.x, y: ride.y, z: ride.z, yaw: ride.yaw, hl: l / 2, hw: w / 2, height: h };
};

export const seatOf = (ride) => local(ride, ...KINDS[ride.kind].seat[ride.role]);

const TYRE = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0.03 * Math.cos((k * Math.PI) / 4), 0.03 * Math.sin((k * Math.PI) / 4)]); // metres around an axle
/** Where a wheel stands on the street: right under its axle, or within the width of the tyre when that is on the very edge. Undefined = beside it. */
const streetUnder = (kind, x, z, policy) => [[0, 0], ...TYRE].map(([dx, dz]) => [x + dx, z + dz]).find((p) => policy.road(kind, ...p).ok);

/** Points along the body axis: front bumper, front axle, centre, rear axle, rear bumper. */
const axis = (pose, spec) => [spec.size[2] / 2, spec.wheelbase - spec.axle, 0, -spec.axle, -spec.size[2] / 2].map((f) => local(pose, 0, f));
/**
 * The axles have to stay on street surface; a bumper may swing over a kerb, but nothing reaches into a closed street. [{ i, reason }]
 * loose = a tyre may stand on the very edge. Whoever plans a way looks at it only every few centimetres: planned without this, driven with it, no plan
 * fails at the tip of a footpath that lay between two looks.
 */
const streetFaults = (kind, points, policy, loose = false) =>
  points
    .map(([x, z], i) => ({ i, x, z, ...policy.road(kind, x, z) }))
    .filter((r) => !r.ok && (r.reason === 'road_closed' || ((r.i === 1 || r.i === 3) && !(loose && streetUnder(kind, r.x, r.z, policy)))));

/** Are both axles on the street? The part of poseLegal() that is cheap enough to ask every few centimetres. */
export const axlesOnStreet = (kind, pose, policy, loose) => !streetFaults(kind, axis(pose, KINDS[kind]), policy, loose).length;

/**
 * Leads this move back towards a permitted street? A vehicle that already stands wrong may go on as long as it gets closer. And a bumper
 * that swung over a yard may come back across the corner of a closed path: every point that is wrong now has to be closer than it was.
 * An axle that stood well, if only on the very edge, is no exception: it never leaves the street.
 */
function leadsBack(kind, before, points, faults, policy, loose) {
  const far = (p) => policy.roadDistance(kind, ...p);
  const stood = streetFaults(kind, before, policy, loose).map((f) => f.i);
  if (stood.length && Math.max(...points.map(far)) < Math.max(...before.map(far))) return true;
  return faults.every(({ i }) => ((i !== 1 && i !== 3) || stood.includes(i)) && far(points[i]) < far(before[i]));
}

/**
 * May this vehicle be at this pose? { ok, reason, y, pitch, tag }
 * from = the pose it comes from. A vehicle that already stands off the street may move only closer to a permitted street.
 * loose = as above: for every step that is really made, and for a vehicle that stands there already.
 */
export function poseLegal(ride, pose, { policy, collision, world }, from = null, loose = from !== null) {
  const spec = KINDS[ride.kind];
  const box = { ...rideBox(ride), x: pose.x, z: pose.z, yaw: pose.yaw };
  const ring = boxRing(box);
  const zone = policy.bodyZone(ride.kind, ring);
  if (zone) return { ok: false, reason: zone.kind === 'temple_precinct' ? 'precinct' : 'zone', tag: zone.id };
  if (!ring.every(([x, z]) => world.inCoverage(x, z))) return { ok: false, reason: 'end_of_model', tag: null };

  const points = axis(pose, spec);
  const faults = streetFaults(ride.kind, points, policy, loose);
  if (faults.length && !(from && leadsBack(ride.kind, axis(from, spec), points, faults, policy, loose))) return { ok: false, reason: faults[0].reason, tag: null };

  const under = collision.supportAt(pose.x, pose.z, ride.y);
  if (!under) return { ok: false, reason: 'water', tag: null };
  const [front, rear] = [points[1], points[3]].map((p) => collision.supportAt(...((loose && streetUnder(ride.kind, ...p, policy)) || p), under.y));
  if (!front || !rear || ring.some(([x, z]) => !collision.supportAt(x, z, under.y))) return { ok: false, reason: 'water', tag: null };
  if (Math.abs(front.y - under.y) > MAX_AXLE_STEP || Math.abs(rear.y - under.y) > MAX_AXLE_STEP || (from && Math.abs(under.y - ride.y) > MAX_AXLE_STEP)) {
    return { ok: false, reason: 'ledge', tag: null };
  }
  const free = collision.poseFree({ ...box, y: under.y }, { from: from ?? undefined, ignore: ride.id });
  if (!free.free) return { ok: false, reason: 'collision', tag: free.tag, collider: free.collider, moving: Boolean(free.collider.dynamic) && !free.tag?.startsWith('ride:') };
  // It stands on its wheels: the corner of a footpath that passes between them does not lift it.
  const y = rear.y + ((front.y - rear.y) * spec.axle) / spec.wheelbase;
  return { ok: true, reason: null, y, pitch: Math.atan2(front.y - rear.y, spec.wheelbase), tag: null };
}

/** Pose after the rear axle has travelled ds metres along its arc. Exact, so driving back on the same lock retraces it. */
export function arc(pose, spec, ds, steer) {
  const turn = (ds * Math.tan(steer)) / spec.wheelbase;
  const [bx, bz] = local(pose, 0, -spec.axle);
  const [fx, fz] = forward(pose.yaw + turn / 2);
  const chord = Math.abs(turn) < 1e-9 ? ds : (ds * Math.sin(turn / 2)) / (turn / 2);
  const yaw = pose.yaw + turn;
  const [nx, nz] = forward(yaw);
  return { x: bx + fx * chord + nx * spec.axle, z: bz + fz * chord + nz * spec.axle, yaw };
}

/** Steering angle that brings a vehicle over a point ahead of it, positive to the left. */
export function lockTo(pose, spec, { x, z }) {
  const angle = wrapAngle(Math.atan2(pose.x - x, pose.z - z) - pose.yaw);
  if (Math.abs(angle) > 1.2) return Math.sign(angle) * spec.maxSteer;
  return Math.atan((2 * spec.wheelbase * Math.sin(angle)) / Math.max(1, Math.hypot(x - pose.x, z - pose.z)));
}

/** Largest steering angle at a speed: full lock when slow, limited by sideways grip or tipping when fast. */
export const steerLimit = (spec, v) => Math.min(spec.maxSteer, Math.atan((spec.wheelbase * spec.maxLat) / Math.max(v * v, 1e-6)));

export function topSpeed(ride, world) {
  const spec = KINDS[ride.kind];
  if (spec.top === spec.topWide) return spec.top;
  const near = world.nearestStreet(ride.x, ride.z, { maxDist: 12 });
  return near && near.edge.width >= WIDE_ROAD ? spec.topWide : spec.top;
}

/** Force at the wheels at full throttle. */
function pull(spec, v, pitch) {
  const against = Math.min(spec.push ?? 0, Math.max(0, spec.mass * GRAVITY * Math.sin(pitch)));
  return Math.min(spec.force + against, spec.power / Math.max(v, 0.3));
}

/** Share of the full throttle that only holds the vehicle on the slope it stands on, 0 on level ground and downhill. */
export const holding = (ride) => clamp((KINDS[ride.kind].mass * GRAVITY * Math.sin(ride.pitch)) / pull(KINDS[ride.kind], 0, ride.pitch), 0, 1);

/** New speed after dt. ctl = { throttle: -1..1, brake: 0..1 }: throttle < 0 brakes gently, then rolls backwards. */
function drive(ride, spec, ctl, limit, dt) {
  let v = ride.speed;
  const back = ctl.throttle < 0 && v > STOPPED ? -ctl.throttle : 0;
  ride.brakeFront = ctl.brake;
  ride.brakeRear = Math.max(ctl.brake, back);
  ride.throttle = Math.max(0, ctl.throttle);
  let brake = ride.brakeFront * spec.brakeFront + ride.brakeRear * spec.brakeRear;
  let a = 0;
  if (ctl.throttle > 0 && v < -1e-6) brake += spec.brakeRear;
  else if (ctl.throttle > 0) a += pull(spec, v, ride.pitch) * ctl.throttle / spec.mass;
  else if (ctl.throttle < 0 && v <= STOPPED && v > spec.reverse * ctl.throttle) {
    // Backwards the feet push, uphill as much harder as the grade asks for, up to 15 %: a front wheel below the edge of the paving is no trap.
    a += -0.9 + Math.max(-1.5, Math.min(0, GRAVITY * Math.sin(ride.pitch)));
  }
  const rolling = Math.abs(v) > 1e-6;
  // On a slope a standing vehicle is held by a foot or the hand brake; a rolling one feels the grade.
  if (rolling || a !== 0) a -= GRAVITY * Math.sin(ride.pitch);
  v += a * dt;
  const resist = (brake + (rolling ? spec.roll * GRAVITY + (spec.drag * v * v) / spec.mass : 0)) * dt;
  v = approach(v, 0, resist);
  if (v > limit) v = Math.max(limit, Math.min(v, ride.speed - 1.5 * dt));
  v = Math.max(v, ctl.throttle > 0 && ride.speed >= 0 ? 0 : -spec.reverse); // too steep: it stands, and does not roll back
  return Math.abs(v) < STOPPED / 2 && ctl.throttle === 0 ? 0 : v;
}

/** Largest legal part of a move, found by halving. make(t) gives the pose for the fraction t of the move. */
function furthest(ride, make, ctx) {
  const from = { x: ride.x, z: ride.z, yaw: ride.yaw };
  const full = poseLegal(ride, make(1), ctx, from);
  if (full.ok) return { t: 1, pose: make(1), legal: full, stop: null };
  let lo = 0;
  let hi = 1;
  let best = null;
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    const legal = poseLegal(ride, make(mid), ctx, from);
    if (legal.ok) {
      lo = mid;
      best = { pose: make(mid), legal };
    } else hi = mid;
  }
  return { t: lo, pose: best?.pose ?? from, legal: best?.legal ?? null, stop: full };
}

const place = (ride, pose, legal) => {
  Object.assign(ride, pose);
  if (legal) {
    ride.y = legal.y;
    ride.pitch = legal.pitch;
  }
};

/**
 * One fixed step of a vehicle. ctl = { throttle, brake, steer: -1 (left) .. 1 (right) }, push = [vx, vz] m/s or undefined.
 * Returns { reason, tag }: why it could not go on, or null.
 */
export function stepRide(ride, ctl, push, ctx, dt) {
  const spec = KINDS[ride.kind];
  ride.speed = drive(ride, spec, ctl, topSpeed(ride, ctx.world), dt);
  ride.engine = spec.engine ? (Math.abs(ride.speed) > STOPPED || ride.throttle > 0 ? 'running' : 'idle') : 'off';
  const lock = steerLimit(spec, ride.speed);
  ride.steer = clamp(approach(ride.steer, -ctl.steer * lock, spec.steerRate * dt), -lock, lock);

  let blocked = null;
  const ds = ride.speed * dt;
  if (ds !== 0) {
    const start = { x: ride.x, z: ride.z, yaw: ride.yaw };
    let move = furthest(ride, (t) => arc(start, spec, ds * t, ride.steer), ctx);
    if (move.stop?.reason === 'collision' && !move.stop.moving) {
      // Brushing along a wall or kerb slows the vehicle instead of nailing it down. Rule lines and people are never brushed along.
      const [rx, rz] = right(start.yaw);
      const give = Math.min(0.02, BRUSH * Math.abs(ds));
      for (const side of [give, -give]) {
        const pose = arc(start, spec, ds, ride.steer);
        const beside = { x: pose.x + rx * side, z: pose.z + rz * side, yaw: pose.yaw };
        const legal = poseLegal(ride, beside, ctx, start);
        if (!legal.ok) continue;
        move = { t: 1, pose: beside, legal, stop: null };
        ride.speed *= 1 - 2.5 * dt;
        break;
      }
    }
    place(ride, move.pose, move.legal);
    ride.wheel += (ds * move.t) / spec.wheelRadius;
    if (spec.metresPerPedalTurn && ride.throttle > 0) ride.pedal += (Math.PI * 2 * ds * move.t) / spec.metresPerPedalTurn;
    if (move.stop) {
      blocked = move.stop;
      ride.speed = 0;
    }
  }
  if (push && (push[0] || push[1])) {
    const start = { x: ride.x, z: ride.z, yaw: ride.yaw };
    const move = furthest(ride, (t) => ({ x: start.x + push[0] * dt * t, z: start.z + push[1] * dt * t, yaw: start.yaw }), ctx);
    place(ride, move.pose, move.legal);
    blocked ??= move.stop;
  }
  const lateral = (ride.speed * ride.speed * Math.tan(ride.steer)) / spec.wheelbase;
  // Positive lean = to the left, like positive yaw. Three-wheelers roll a little outwards instead.
  const lean = spec.leans ? Math.atan(lateral / GRAVITY) : -0.02 * lateral;
  ride.lean = approach(ride.lean, lean, 1.8 * dt);
  ride.blocked = blocked?.reason ?? null;
  ride.touches = blocked?.moving ?? false; // it was somebody, not a wall or a parked vehicle
  return { reason: blocked?.reason ?? null, tag: blocked?.tag ?? null };
}

/** Nothing moves any more: parked, exactly where it stands. */
export function park(ride) {
  Object.assign(ride, { speed: 0, steer: 0, lean: 0, throttle: 0, brakeFront: 0, brakeRear: 0, engine: 'off', blocked: null, touches: false });
}

/** Places to get off, best first: kerb side (left, India drives on the left), other side, behind, in front. */
export function exitSpots(ride) {
  const spec = KINDS[ride.kind];
  const [, seat] = spec.seat[ride.role];
  const side = spec.size[0] / 2 + WALKER_RADIUS + 0.08;
  const end = spec.size[2] / 2 + WALKER_RADIUS + 0.08;
  const alongs = [0, 0.4, -0.4, 0.8, -0.8].map((d) => clamp(seat + d, -spec.size[2] / 2, spec.size[2] / 2));
  return [...alongs.map((f) => local(ride, -side, f)), ...alongs.map((f) => local(ride, side, f)), local(ride, 0, -end), local(ride, 0, end)];
}
