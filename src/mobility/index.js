// The player: one body that walks, runs, gets on, rides or is driven, and gets off. See docs/CONTRACT.md section 7.
import { BOARD_REACH, DT, EYE_HEIGHT, HELD_UP, HINTS, RUN_SPEED, STOPPED, WALK_SPEED } from './constants.js';
import { chauffeur, planTrip } from './chauffeur.js';
import { boxCollider } from './collision.js';
import { boxRing, circleContact, clamp, wrapAngle } from './geom.js';
import { KINDS } from './kinds.js';
import { modeOf, nextPhase } from './modes.js';
import { decode, encode } from './save.js';
import { startTuck, stepTuck } from './tuck.js';
import { exitSpots, newRide, park, poseLegal, rideBox, seatOf, stepRide } from './vehicles.js';
import { newWalker, stepWalker } from './walker.js';

export { createPolicy } from './policy.js';
export { createCollision, boxCollider } from './collision.js';
export { placeStands, standRequests } from './stands.js';
export { KINDS } from './kinds.js';
export { DT, HINTS, RUN_SPEED, WALK_SPEED } from './constants.js';

const MAX_PITCH = 1.45;
const MAX_HEAD_TURN = 2.4; // radians a seated person can look away from straight ahead
const CLIMB_SPEED = 1.35; // m/s, peak speed while getting on or off
const SEARCH = 12; // metres around a blocked saved position in which a free place is looked for
const STUCK_TIME = 2; // seconds of pushing without moving before recover() may help
const WALK_AWAY = 3.5; // metres somebody who got off has to be able to walk away from the place
const AIR = 0.65; // metres round the eyes that are looked at for state.air
const smooth = (t) => t * t * (3 - 2 * t);
const axis = (v) => (Number.isFinite(v) ? clamp(v, -1, 1) : 0);
const angle = (v) => (Number.isFinite(v) ? clamp(v, -Math.PI, Math.PI) : 0);

const clean = (i = {}) => ({
  forward: axis(i.forward),
  strafe: axis(i.strafe),
  run: i.run === true,
  lookX: angle(i.lookX),
  lookY: angle(i.lookY),
  use: i.use === true,
  leave: i.leave === true,
  brake: Math.max(0, axis(i.brake)),
  destination: Array.isArray(i.destination) && i.destination.length === 2 && i.destination.every(Number.isFinite) ? i.destination : null,
  push: Array.isArray(i.push) && i.push.length === 2 && i.push.every(Number.isFinite) ? i.push : null,
});

/**
 * rides  [{ id, kind, x, z, yaw, role? }], for example from placeStands()
 * start  { x, z, yaw, y? }
 * nav    src/nav, needed only for hired rides
 * ready  (x, z) -> are walls and other fixed things loaded there? Needed only while they stream; without it everything counts as loaded.
 * options.headBob  false switches the head movement off
 */
export function createMobility({ world, collision, policy, rides: placed = [], start, nav = null, ready, options = {} }) {
  const ctx = { world, collision, policy, ready };
  const settings = { headBob: options.headBob !== false };
  const rejected = [];
  let rides = [];
  let walker;
  let yaw = 0;
  let pitch = 0;
  let phase = 'foot';
  let ride = null; // the vehicle being boarded, ridden or left
  let trip = null;
  let hold = false; // the passenger asked the driver to stop
  let climb = null; // getting on or off: { from, to, t, time, yaw0 }
  let tuck; // a two-wheeler on its way to the edge of the street; null = nothing to do, undefined = not decided yet
  let eyeY = 0;
  let stride = 0;
  let stuck = 0;
  let tick = 0;
  let note = null; // { code, until } message that outlives the step it came from
  let sprint = { requested: false, allowed: true };
  let events = [];
  const state = {};

  const say = (code, seconds = 2.5) => {
    note = { code, until: tick + Math.round(seconds / DT) };
  };
  const emit = (event, detail) => events.push(detail ? `${event}:${detail}` : event);
  const go = (event) => {
    phase = nextPhase(phase, event);
  };
  const others = (active) => rides.filter((r) => r !== active).map((r) => boxCollider(rideBox(r), `ride:${r.kind}`, r.id));
  const showParked = () => collision.setObstacles('rides', others(phase === 'riding' || phase === 'stopping' ? ride : null));
  const inPrecinct = (x, z) => policy.at(x, z).maxGait === 'walk';

  // ---------------------------------------------------------------------------------------------- places to stand

  function standHere(x, z, y) {
    if (!policy.access('foot', x, z).ok) return null;
    const s = collision.standAt(x, z, y);
    return s.ok ? { x, y: s.y, z } : null;
  }

  /** Nearest free place around a point that `accept` allows, sampled every 0.15 m outwards. Deterministic. */
  function nearestStand(x, z, y, accept, reach = SEARCH) {
    for (let r = 0; r <= reach; r += 0.15) {
      const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 0.3);
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (!accept(px, pz)) continue;
        const here = standHere(px, pz, y);
        if (here) return here;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------- getting on and off

  const flat = (r) => boxRing(rideBox(r));
  /** Gap between the walker's centre and the vehicle body; 0 when touching or overlapping. */
  function gapTo(r) {
    const c = circleContact({ kind: 'prism', ring: flat(r) }, walker.x, walker.z, BOARD_REACH + 1e-6);
    return c ? Math.max(0, BOARD_REACH - c.depth) : Infinity;
  }

  /** null = allowed, otherwise the reason. */
  function boardingBar(r) {
    if (inPrecinct(walker.x, walker.z)) return 'board_precinct';
    if (Math.abs(r.y - walker.y) > 0.6) return 'board_blocked';
    const seat = seatOf(r);
    if (policy.crossing(walker.x, walker.z, seat[0], seat[1]) !== Infinity) return 'board_precinct';
    if (collision.segmentBlocked([walker.x, walker.z], seat, walker.y + 0.3, walker.y + 1.5, { ignore: r.id })) return 'board_blocked';
    return null;
  }

  function closestRide() {
    let best = null;
    for (const r of rides) {
      if (Math.abs(r.x - walker.x) > 4 || Math.abs(r.z - walker.z) > 4) continue;
      const d = gapTo(r);
      if (d <= BOARD_REACH && (!best || d < best.d)) best = { r, d };
    }
    return best?.r ?? null;
  }

  const climbTo = (from, to) => ({ from, to, t: 0, yaw0: yaw, time: Math.max(0.7, (1.5 * Math.hypot(to.x - from.x, to.z - from.z)) / CLIMB_SPEED) });

  function tryBoard() {
    const r = closestRide();
    if (!r) return;
    const bar = boardingBar(r);
    if (bar) {
      say(bar);
      emit('board_refused', bar);
      return;
    }
    ride = r;
    const [x, z] = seatOf(r);
    climb = climbTo({ x: walker.x, y: walker.y, z: walker.z }, { x, y: r.y, z });
    go('board');
    emit('boarding', r.id);
  }

  /**
   * Can somebody who gets off here walk away on level ground? Looks at the farthest place reached so far first, in steps of 0.35 m.
   * Returns null when they can, otherwise all places they can reach.
   */
  function penAround(here) {
    const open = [{ ...here, i: 0, j: 0, d: 0 }];
    const seen = new Set(['0,0']);
    const reached = [];
    while (open.length) {
      const q = open.splice(open.reduce((best, p, k) => (p.d > open[best].d ? k : best), 0), 1)[0];
      if (q.d >= WALK_AWAY) return null;
      reached.push(q);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [i, j] = [q.i + di, q.j + dj];
        if (seen.has(`${i},${j}`)) continue;
        seen.add(`${i},${j}`);
        const to = collision.moveCircle(q, di * 0.35, dj * 0.35);
        if (Math.hypot(to.x - q.x - di * 0.35, to.z - q.z - dj * 0.35) > 0.05 || Math.abs(to.y - here.y) > 0.3 || !policy.access('foot', to.x, to.z).ok) continue;
        open.push({ x: to.x, y: to.y, z: to.z, i, j, d: Math.hypot(to.x - here.x, to.z - here.z) });
      }
    }
    return reached;
  }

  /** Free public ground beside the stopped vehicle, reachable from the seat without passing a wall or a precinct line. */
  function exitPlace() {
    collision.setObstacles('rides', others(null));
    const seat = seatOf(ride);
    let shut = null; // free, but between the vehicle and a wall or a stair: only when there is nothing better
    const pen = [];
    for (const [x, z] of exitSpots(ride)) {
      if (inPrecinct(x, z) || policy.crossing(seat[0], seat[1], x, z) !== Infinity) continue;
      const here = standHere(x, z, ride.y);
      if (!here || Math.abs(here.y - ride.y) > 0.42) continue;
      if (collision.segmentBlocked(seat, [x, z], ride.y + 0.3, ride.y + 1.5, { ignore: ride.id })) continue;
      shut ??= here;
      if (pen.some((p) => Math.hypot(p.x - here.x, p.z - here.z) < 0.35)) continue;
      const reached = penAround(here);
      if (!reached) return here;
      pen.push(...reached);
    }
    if (!shut) showParked();
    return shut;
  }

  function tryLeave() {
    const to = exitPlace();
    if (!to) {
      go('refused');
      say('leave_no_space');
      emit('leave_refused', 'no_space');
      return;
    }
    const [x, z] = seatOf(ride);
    park(ride);
    climb = climbTo({ x, y: ride.y, z }, to);
    go('stopped');
    emit('alighting', ride.id);
  }

  function stepClimb(dt) {
    climb.t = Math.min(1, climb.t + dt / climb.time);
    const k = smooth(climb.t);
    const { from, to } = climb;
    const x = from.x + (to.x - from.x) * k;
    const z = from.z + (to.z - from.z) * k;
    walker.speed = Math.hypot(x - walker.x, z - walker.z) / dt;
    Object.assign(walker, { x, y: from.y + (to.y - from.y) * k, z, vx: 0, vz: 0, gait: 'walk' });
    if (phase === 'boarding') yaw += wrapAngle(ride.yaw - yaw) * Math.min(1, dt * 6);
    if (climb.t < 1) return;
    climb = null;
    Object.assign(walker, { speed: 0, gait: 'idle' });
    if (phase === 'boarding') {
      go('seated');
      trip = null;
      hold = false;
      emit('boarded', ride.id);
      if (ride.role === 'passenger') say('choose_destination', 6);
    } else {
      go('standing');
      emit('left', ride.id);
      ride = null;
      trip = null;
    }
    showParked();
  }

  // ---------------------------------------------------------------------------------------------- riding

  function passengerControls(input, dt) {
    if (input.destination) {
      trip = planTrip(ride, input.destination, nav, ctx);
      hold = false;
      if (trip) {
        note = null; // "arrived" belongs to the trip before and would hide what the driver says from here on
        emit('trip', input.destination.map((v) => v.toFixed(1)).join(','));
      } else say('no_route', 4);
    }
    if (input.brake > 0.5 && !hold) {
      hold = true;
      if (trip) emit('hold');
    } else if (hold && input.forward > 0.5) hold = false;
    if (!trip || hold) return { throttle: 0, brake: 1, steer: 0 };
    const before = trip.status;
    const ctl = chauffeur(ride, trip, ctx, dt);
    if (trip.status !== before) {
      const code = trip.status !== 'arrived' ? 'route_blocked' : trip.short > 0 ? 'arrived_short' : 'arrived';
      say(code, 8);
      emit(trip.status === 'arrived' ? 'arrived' : code, ride.id);
    }
    return ctl;
  }

  function stepRiding(input, dt) {
    if (input.leave && phase === 'riding') {
      emit('leave_requested', ride.id);
      go('leave');
      tuck = undefined;
    }
    let ctl;
    if (phase === 'stopping') ctl = { throttle: 0, brake: 0.8, steer: 0 };
    else if (ride.role === 'passenger') ctl = passengerControls(input, dt);
    else ctl = { throttle: input.forward, brake: input.brake, steer: input.strafe };
    const was = ride.blocked;
    const yaw0 = ride.yaw;
    const r = stepRide(ride, ctl, input.push, ctx, dt);
    const stands = phase === 'stopping' && Math.abs(ride.speed) <= STOPPED;
    if (stands) {
      ride.speed = 0;
      if (tuck === undefined) tuck = startTuck(ride, rides, ctx);
      if (tuck && !stepTuck(ride, tuck, ctx, dt)) tuck = null;
    }
    yaw += wrapAngle(ride.yaw - yaw0);
    yaw = ride.yaw + clamp(wrapAngle(yaw - ride.yaw), -MAX_HEAD_TURN, MAX_HEAD_TURN);
    if (r.reason) {
      if (ride.role === 'drive') say(r.reason);
      if (!was) emit('blocked', r.tag ? `${r.reason}:${r.tag}` : r.reason);
    }
    const [x, z] = seatOf(ride);
    walker.speed = stands ? Math.hypot(x - walker.x, z - walker.z) / dt : Math.abs(ride.speed);
    Object.assign(walker, { x, y: ride.y, z, vx: 0, vz: 0, gait: 'idle' });
    if (stands && !tuck) tryLeave();
  }

  // ---------------------------------------------------------------------------------------------- walking

  function stepFoot(input, dt) {
    if (input.use) {
      tryBoard();
      if (phase !== 'foot') return;
    }
    const x0 = walker.x;
    const z0 = walker.z;
    const zone0 = policy.at(x0, z0).zone;
    const r = stepWalker(walker, yaw, input, ctx, dt);
    sprint.allowed = r.sprintAllowed;
    const gone = Math.hypot(walker.x - x0, walker.z - z0);
    stuck = input.forward || input.strafe ? (gone < 0.002 ? stuck + dt : 0) : stuck;
    stride += (gone / (walker.gait === 'run' ? 2.4 : 1.4)) * Math.PI * 2;
    if (r.reason && !['collision', 'ledge'].includes(r.reason)) say(r.reason);
    const zone1 = policy.at(walker.x, walker.z).zone;
    if (zone0?.id !== zone1?.id) {
      if (zone0) emit('zone_leave', zone0.id);
      if (zone1) emit('zone_enter', zone1.id);
    }
  }

  function footHint() {
    if (inPrecinct(walker.x, walker.z)) return { code: 'walk_only', text: HINTS.walk_only };
    const r = closestRide();
    return r && !boardingBar(r) ? { code: 'board', text: `${HINTS.board}: ${KINDS[r.kind].label}`, ride: r.id } : null;
  }

  /** What a passenger is told while the vehicle stands, or goes to and fro in a turn that takes its time. */
  function tripHint() {
    let code = null;
    if (hold) code = 'waiting';
    else if (trip.status === 'driving' && trip.stood >= HELD_UP) code = 'held_up';
    else if (trip.status === 'driving' && (trip.shunts > 0 || (trip.moves && trip.stale >= HELD_UP))) code = 'shunting';
    return code && { code, text: HINTS[code] };
  }

  // ---------------------------------------------------------------------------------------------- state for others

  const view = (r) => ({ ...r, active: r === ride && phase !== 'foot' });

  function publish(dt) {
    const seated = phase === 'riding' || phase === 'stopping';
    const here = policy.at(walker.x, walker.z);
    const k = climb ? smooth(climb.t) : 1;
    let height = EYE_HEIGHT;
    if (seated) height = KINDS[ride.kind].eye;
    else if (phase === 'boarding') height += (KINDS[ride.kind].eye - EYE_HEIGHT) * k;
    else if (phase === 'alighting') height += (KINDS[ride.kind].eye - EYE_HEIGHT) * (1 - k);
    const goal = walker.y + height;
    // Steps are climbed in an instant by the feet; the eyes follow over about a tenth of a second.
    eyeY = dt === 0 || Math.abs(goal - eyeY) > 1.5 ? goal : eyeY + (goal - eyeY) * (1 - Math.exp(-14 * dt));
    const bob = settings.headBob && phase === 'foot' ? 0.014 * Math.min(2.2, walker.speed / WALK_SPEED) * Math.sin(stride * 2) : 0;
    const mode = modeOf(phase, ride?.role);
    const eye = [walker.x, eyeY + bob, walker.z];
    // Getting on and off, the eyes pass close by posts and handlebars: no promise then.
    const air = climb ? 0 : Math.min(seated ? KINDS[ride.kind].room : AIR, collision.clearance(...eye, AIR));
    const text = note && note.until > tick ? { code: note.code, text: HINTS[note.code] } : null;
    Object.assign(state, {
      mode,
      phase,
      gait: walker.gait,
      x: walker.x,
      y: walker.y,
      z: walker.z,
      yaw: wrapAngle(yaw),
      pitch,
      speed: walker.speed,
      eye,
      air,
      ride: ride ? view(ride) : null,
      rides: rides.map(view),
      zone: here.zone,
      maxGait: here.maxGait,
      hint: text ?? (phase === 'foot' ? footHint() : trip ? tripHint() : null),
      trip: trip ? { dest: trip.dest, pts: trip.pts, done: trip.s, total: trip.total, short: trip.short, status: hold ? 'waiting' : trip.status } : null,
      sprint: { ...sprint },
      canRecover: canRecover(),
      tick,
      events,
    });
  }

  /** One row in the reviewer's format. */
  const telemetry = () => ({
    time_s: tick * DT,
    tick,
    x: state.x,
    y: state.y,
    z: state.z,
    speed_mps: state.speed,
    mode: state.mode,
    vehicle_id: state.mode === 'foot' ? null : state.ride.id,
    zone_id: state.zone?.id ?? null,
    sprint_requested: sprint.requested,
    sprint_allowed: sprint.allowed && state.mode === 'foot' && state.maxGait === 'run',
    event: events.length ? events.join(' ') : null,
  });

  function step(dt, raw) {
    if (!(dt > 0 && dt <= 0.05)) throw new Error(`mobility.step: dt ${dt} is not a fixed step (use ${DT})`);
    const input = clean(raw);
    events = [];
    tick++;
    sprint = { requested: input.run, allowed: false };
    yaw -= input.lookX; // positive lookX = mouse to the right = clockwise
    pitch = clamp(pitch + input.lookY, -MAX_PITCH, MAX_PITCH); // positive lookY = up
    if (phase === 'foot') stepFoot(input, dt);
    if (climb) stepClimb(dt);
    else if (phase === 'riding' || phase === 'stopping') stepRiding(input, dt);
    publish(dt);
    return state;
  }

  // ---------------------------------------------------------------------------------------------- save, load, recovery

  const canRecover = () => phase === 'foot' && (stuck >= STUCK_TIME || !standHere(walker.x, walker.z, walker.y));

  /**
   * "I am stuck". Works only when that is true, moves to the nearest free place on the same side of every precinct line
   * and never through a wall (unless the walker is inside solid matter, where only the zone can tell the side).
   */
  function recover() {
    if (!canRecover()) return { ok: false, moved: 0 };
    const zone = policy.at(walker.x, walker.z).zone?.id ?? null;
    const buried = !standHere(walker.x, walker.z, walker.y);
    const from = [walker.x, walker.z];
    const spot = nearestStand(walker.x, walker.z, walker.y, (x, z) => {
      if ((policy.at(x, z).zone?.id ?? null) !== zone) return false;
      if (policy.crossing(from[0], from[1], x, z) !== Infinity) return false;
      if (buried) return true;
      return Math.hypot(x - from[0], z - from[1]) > 0.3 && !collision.segmentBlocked(from, [x, z], walker.y + 0.45, walker.y + 1.5);
    }, buried ? SEARCH : 1.5);
    if (!spot) return { ok: false, moved: 0 };
    const moved = Math.hypot(spot.x - from[0], spot.z - from[1]);
    walker = newWalker(spot.x, spot.y, spot.z);
    stuck = 0;
    events = [`recovered:${moved.toFixed(2)}`];
    publish(0);
    return { ok: true, moved };
  }

  function save() {
    const seated = phase === 'riding' || phase === 'stopping' || phase === 'alighting';
    const w = phase === 'boarding' ? climb.from : walker; // not on the vehicle yet
    return encode({ tick, world, walker: w, yaw: wrapAngle(yaw), pitch, riding: seated ? ride : null, rides, dest: trip?.status === 'driving' ? trip.dest : null });
  }

  /** Rides at their stands, or where the save left them if that is still legal. */
  function setRides(saved) {
    const notes = [];
    const kept = new Set();
    rides = [];
    rejected.length = 0;
    collision.setObstacles('rides', []);
    for (const q of placed) {
      const make = (at) => {
        const y = collision.supportAt(at.x, at.z, Number.isFinite(at.y) ? at.y : undefined)?.y ?? 0;
        return newRide({ ...q, x: at.x, z: at.z, yaw: at.yaw ?? 0 }, y);
      };
      const was = saved?.find((r) => r.id === q.id);
      let r = was ? make(was) : null;
      let legal = r && poseLegal(r, r, ctx, null, true); // left there by the player: as strict as the ride itself was, not stricter
      if (legal?.ok) kept.add(q.id);
      else {
        if (r) notes.push(`ride_returned:${q.id}:${legal.reason}`);
        r = make(q);
        legal = poseLegal(r, r, ctx);
      }
      if (legal.ok) {
        r.pitch = legal.pitch;
        rides.push(r);
        collision.setObstacles('rides', others(null));
      } else {
        rejected.push({ id: q.id, reason: legal.reason });
        notes.push(`ride_rejected:${q.id}:${legal.reason}`);
      }
    }
    return { notes, kept };
  }

  function restore(data) {
    const { notes, kept } = setRides(data.rides);
    const p = data.player;
    phase = 'foot';
    ride = null;
    trip = null;
    climb = null;
    hold = false;
    note = null;
    stuck = 0;
    stride = 0;
    tick = data.tick;
    yaw = p.yaw;
    pitch = clamp(p.pitch, -MAX_PITCH, MAX_PITCH);
    sprint = { requested: false, allowed: false };
    let moved = 0;
    const again = data.riding && kept.has(data.riding.id) ? rides.find((r) => r.id === data.riding.id) : null;
    if (again) {
      ride = again;
      phase = 'riding';
      const [x, z] = seatOf(again);
      walker = newWalker(x, again.y, z);
      if (again.role === 'passenger' && data.riding.dest) trip = planTrip(again, data.riding.dest, nav, ctx);
    } else {
      // Same side of every line as the saved position. Whoever was riding belongs outside, wherever the vehicle was.
      const side = policy.at(p.x, p.z).zone?.id ?? null;
      const accept = data.riding ? (x, z) => !inPrecinct(x, z) : (x, z) => (policy.at(x, z).zone?.id ?? null) === side;
      const y = Number.isFinite(p.y) ? p.y : (collision.supportAt(p.x, p.z)?.y ?? 0);
      const spot = nearestStand(p.x, p.z, y, accept, data.riding ? 40 : SEARCH);
      if (!spot) return null;
      moved = Math.hypot(spot.x - p.x, spot.z - p.z);
      walker = newWalker(spot.x, spot.y, spot.z);
      if (moved > 0) notes.push(`moved:${moved.toFixed(2)}`);
      if (data.riding) notes.push('ride_became_walk');
    }
    showParked();
    sprint.allowed = phase === 'foot' && !inPrecinct(walker.x, walker.z);
    return { ok: true, moved, notes };
  }

  const startData = (at) => ({ tick: 0, player: { x: at.x, y: at.y ?? null, z: at.z, yaw: at.yaw ?? 0, pitch: 0 }, riding: null, rides: [] });

  /**
   * Start again: tick 0, on foot, every ride back at its stand. `at` = another start place { x, z, yaw, y? }.
   * This is a new visit, not a way to travel: nothing of the running one is kept, and a chosen place must be public
   * ground outside every precinct. A place that does not qualify changes nothing and returns ok: false.
   */
  function reset(at = null) {
    if (at) {
      const refused = { ok: false, moved: 0, notes: ['start_refused'] };
      if (![at.x, at.z].every(Number.isFinite) || inPrecinct(at.x, at.z)) return refused;
      const running = decode(save());
      const done = restore(startData(at));
      if (!done) {
        restore(running);
        publish(0);
        return refused;
      }
      events = ['reset'];
      publish(0);
      return done;
    }
    const done = restore(startData(start));
    if (!done) throw new Error('mobility: no free place to stand near the start position');
    events = ['reset'];
    publish(0);
    return done;
  }

  /** Restores a save. The colliders around the saved position must be loaded first. Unusable saves start afresh. */
  function load(saved) {
    const data = decode(saved);
    const done = data && restore(data);
    if (!done) {
      const fresh = reset();
      events = ['load_failed'];
      publish(0);
      return { ...fresh, ok: false, notes: ['unusable save, started afresh', ...fresh.notes] };
    }
    events = ['loaded', ...done.notes];
    publish(0);
    return done;
  }

  reset();
  return { step, state, save, load, reset, recover, telemetry, rejected, setHeadBob: (on) => { settings.headBob = on === true; } };
}
