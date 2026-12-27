// Traffic: vehicles that keep left, follow, squeeze past, give way and turn. Headless; the same seed and inputs give the same run.
//
// Longitudinal: Intelligent Driver Model (SOURCES.carFollowing) against whatever is nearest in the vehicle's own swept strip.
// Lateral: no lane discipline inside one's own half, as in mixed Indian traffic. A driver compares a few lateral positions and
// takes the one that lets it move best; it borrows the other half only when nobody is coming.
// Junctions: a turning curve is reserved before the stop line and only if the vehicle can leave the junction again.
// Parked rides: a line past them is laid beforehand (narrows.js); where the lines of two who meet cross, one waits as at a junction.
import { hash32, makeRng } from '../shared/rng.js';
import { dressOccupants } from '../people/appearance.js';
import { VEHICLES_PER_KM, vehicleLevel, vehicleMix } from './demand.js';
import { createLaneNet } from './lanenet.js';
import { createNarrows } from './narrows.js';
import { chainAt, trackAt, wrapAngle, yawOf } from './paths.js';
import { rigs } from './rigs.js';
import { bodyOverlap, boxDiscs, DiscGrid, lookAlong, makeSamples, outsideDiscs } from './space.js';
import { VEHICLES } from './spec.js';

const HARD_BRAKE = 7;
const NEAR = 65; // nothing appears or vanishes closer than this to the player (contract: 60 m)
const FAR = 175;
const GONE = 200;
const SEEN = 46; // longest look ahead, metres
const STOP_BACK = 1; // metres before the junction at which a waiting vehicle stands
const GRANT_WAIT = 8; // seconds after which a waiting vehicle outranks the main road
const PASSING = 3.2; // m/s beside somebody on foot who is within arm's reach (MODELLED)
const BESIDE = 0.5; // metres of clearance below which that holds
const FACE_WAIT = 3; // seconds nose to nose before somebody gives way
const BACK_WAY = 14; // metres of the way driven that are kept, so that a vehicle can back up along them
const BACK_SPEED = 0.7; // m/s
const BACK_OFF = 1.5; // metres that a vehicle rolls back of itself to get an angle past something
const EASING = 1; // seconds of the same after which it is walked sideways
const WEDGED = 2; // seconds for which the body guard has to refuse every step before a vehicle backs out
const GAP = 1; // metres kept from the vehicle in front when both stand
const BEFORE = 0.7; // metres before a place where two would meet at which the one stands who lets the other through
const CLEAR = 7; // the same before a stretch that is closed to a vehicle: those who come out of it are back on their own half there
const PATIENCE = 8; // seconds before something parked after which a driver makes do with a hand's breadth on either side
const BY_SIZE = Object.entries(VEHICLES).sort(([, a], [, b]) => b.size[0] - a.size[0] || b.size[2] - a.size[2]);

export function createTraffic({ world, nav, policy, seed = 1, maxVehicles = 40, density = 1 }) {
  const net = createLaneNet(world, nav, policy);
  const narrows = createNarrows({ net, world, policy });
  const shut = new Map(); // "type|lane or turn" that is closed to this type of vehicle by parked rides, or only leads there -> where they stand
  const known = new Map(); // ways past parked rides that have been looked at for every type of vehicle: name -> lanes and turns
  const todo = []; // what is left of that: { name, spec, route }
  const rng = makeRng(hash32('traffic', seed));
  const close = [];
  const solid = []; // outlines of the player's vehicle and of parked ones
  const vehicles = [];
  const entities = [];
  const grid = new DiscGrid();
  const samples = makeSamples(80);
  const contacts = [];
  const guest = { riding: false, still: 0, yaw: null, turn: 0, car: null }; // the player's vehicle: seconds it has been standing, last heading, turning speed, what it is beside parked rides
  const guestTurns = new Map(); // turns kept free for it
  const held = new Map(); // turning curve -> vehicles allowed on it
  const onLane = new Map();
  const stats = { spawned: 0, recycled: 0, guardStops: 0, held: 0, gaveWay: 0 };
  const p = {};
  const q = {};
  let flow = 0; // speed the last judged position promises, set by judge()
  let tick = 0;
  let clock = 0; // seconds simulated
  let serial = 0;
  let dirty = false;
  let lastFocus = null;
  let local = { x: Infinity, z: Infinity, lanes: [], want: 0 };

  // ---- route -------------------------------------------------------------------------------------------------

  /** Path point at distance s from the start of the vehicle's route. Returns the lane; p gets the position. */
  function onRoute(v, s, out) {
    let i = 0;
    let at = 0;
    while (i < v.route.length - 1 && s > at + v.route[i].len) at += v.route[i++].len;
    trackAt(v.route[i], s - at, out);
    return v.route[i];
  }

  /** A street this vehicle can only leave by turning round. Those who live there drive in; through traffic does not. */
  const deadEnd = (v, lane) => lane.links.filter((l) => net.alive[v.spec.mode].has(l)).every((l) => l.reversal);

  function chooseNext(v, lane) {
    let ways = lane.links.filter((l) => net.alive[v.spec.mode].has(l));
    if (shut.size && ways.some((w) => !shut.has(`${v.name}|${w.id}`))) ways = ways.filter((w) => !shut.has(`${v.name}|${w.id}`));
    if (ways.length < 2) return ways[0];
    return v.rng.weighted(ways.map((w) => {
      const to = w.kind === 'turn' ? w.links[0] : w;
      const straight = 1 - 0.55 * Math.min(1, Math.abs(w.bend ?? 0) / 1.6);
      return [w, w.reversal ? 0.02 : straight * (1 + 0.35 * (to.rank ?? 0)) * (deadEnd(v, to) ? 0.15 : 1)];
    }));
  }

  function extend(v) {
    let ahead = -v.s;
    for (const l of v.route) ahead += l.len;
    while (ahead < SEEN + 8) {
      const n = chooseNext(v, v.route[v.route.length - 1]);
      if (!n) break;
      v.route.push(n);
      v.stale ||= narrows.marks.has(n);
      ahead += n.len;
    }
    // Hand back junctions the rear has left; forget lanes that are too far behind to back into.
    let end = 0;
    for (let i = 0; i < v.route.length; i++) {
      end += v.route[i].len;
      if (v.s - v.len - 0.5 <= end) break;
      // On a way round the block the same turn comes again; it is kept only if it has already been given for that time too.
      const again = v.route.indexOf(v.route[i], i + 1);
      if (again < 0 || v.route.slice(0, again).reduce((sum, l) => sum + l.len, 0) >= v.clear) held.get(v.route[i])?.delete(v);
    }
    while (v.route.length > 1 && v.s - v.len - BACK_WAY > v.route[0].len) {
      const { len } = v.route.shift();
      for (const k of ['s', 'clear', 'halt', 'closed']) v[k] -= len;
      if (v.line) v.line.s0 -= len;
      for (const t of v.track) t[0] -= len;
    }
  }

  // ---- past parked rides -------------------------------------------------------------------------------------

  /** The line that v is following at the moment, or null where it drives as usual. */
  const onLine = (v) => (v.line && !v.line.free && v.s >= v.line.s0 && v.s < v.line.s0 + v.line.to ? v.line : null);

  const usual = (v) => (lane) => preferred(v, lateralRoom(v, lane, 0));

  /** Does u stand there for good, because parked rides close its way? The others go round it like round something parked. */
  const stranded = (u) => u.closed < Infinity && u.still > 3;

  /** Something that stands there and will not go away of itself. */
  const fixed = (c) => (c.kind === 'player' || c.kind === 'obstacle' || (c.kind === 'vehicle' && stranded(c.disc.owner))) && Math.abs(c.va) < 0.1;

  /** Something that the line of v leads past anyway. */
  const passed = (v, c) => (c.disc.ride || v.line?.round?.has(c.disc.owner)) && v.line && !v.line.free;

  /** Who stands in the way of v and will not move soon, though it is no parked ride: owner -> outline to go round. For the one who has just looked. */
  function postsFor(v) {
    const list = new Map();
    for (const c of contacts) {
      const { owner } = c.disc;
      if (c.a > 8 || Math.hypot(c.va, c.vl) > 0.15 || list.has(owner)) continue;
      if (c.kind === 'person' || (c.kind === 'obstacle' && !c.disc.ride)) list.set(owner, { x: c.disc.x, z: c.disc.z, dx: 1, dz: 0, w: c.disc.r + 0.12, l: c.disc.r + 0.12 });
      else if (c.kind === 'vehicle' && stranded(owner)) {
        const e = owner.entity;
        list.set(owner, { x: e.x, z: e.z, dx: -Math.sin(e.yaw), dz: -Math.cos(e.yaw), w: owner.half, l: owner.len / 2 });
      }
    }
    return list;
  }

  /** Looks for a line past the next parked rides. Where there is none v takes another way, or waits in front with room for those who come out. */
  function lay(v) {
    const old = v.line?.valid ? v.line : null;
    v.stale = false;
    v.laid = tick;
    const round = v.posts;
    v.posts = null;
    let line = narrows.plan(v, usual(v), round ? [...round.values()] : []);
    if (line) askForAll(v, line);
    if (line?.closed && round) line = narrows.plan(v, usual(v));
    else if (line && round) line.round = new Set([...round.keys()].filter((o) => o.closed < Infinity));
    if (line?.closed && old && v.s < old.s0 + old.end && old.s0 + old.end > line.s0 + line.end) return; // the one it has leads further
    v.closed = Infinity;
    v.line = line?.closed ? null : line;
    if (!line?.closed) {
      if (line) line.valid = true;
      return;
    }
    if (!line.fresh) {
      for (const back of [1.5, 3, 5, 8]) {
        if (v.s - v.len - back < 0.3 || narrows.plan({ ...v, s: v.s - back, latRear: v.lat }, usual(v)).closed) continue;
        v.retreat = back;
        v.pinned = true;
        return;
      }
    }
    if (detour(v, line)) return;
    v.closed = line.first - CLEAR;
    if (v.s > v.closed + 0.5) [v.retreat, v.pinned] = [v.s - v.closed, true];
  }

  /** Is one vehicle no larger than another? Where the other one gets through it gets through as well. */
  const smaller = (a, b) => a.size[0] <= b.size[0] && a.size[2] <= b.size[2];

  /**
   * The first one who comes past parked rides on this way looks for the larger types of vehicle as well, one after the other, and for the smaller
   * ones too if it finds no way itself. Who does not fit through has to know it at the last junction where he can still turn off, and that may be
   * further back than anybody looks ahead.
   */
  function askForAll(v, { s0, on, closed }) {
    let from = 0;
    let k = 0;
    while (!on.has(v.route[k])) from += v.route[k++].len;
    if (k && s0 - from < 14) k--; // room for the run-up
    const route = v.route.slice(k, 1 + v.route.findLastIndex((l) => on.has(l)));
    const name = route.map((l) => l.id).join('>');
    if (known.has(name)) return;
    known.set(name, route);
    for (const [type, spec] of BY_SIZE) if (type !== v.name && (closed || !smaller(spec, v.spec)) && route.every((l) => net.alive[spec.mode].has(l))) todo.push({ name: type, spec, route });
  }

  function askNext() {
    const { name, spec, route } = todo.shift();
    const len = spec.size[2];
    const probe = { name, spec, route, len, half: spec.size[0] / 2, s: len + 0.5, side: 0.5, slim: 0, free: 0, lat: 0, latRear: 0 };
    let from = 0;
    for (const l of route) {
      const first = narrows.marks.get(l)?.[0];
      if (first) {
        probe.s = Math.max(probe.s, from + first[0] - 11);
        break;
      }
      from += l.len;
    }
    probe.lat = probe.latRear = usual(probe)(route[0]);
    const line = narrows.plan(probe, usual(probe));
    if (line?.closed) bar(name, spec.mode, narrowest(route, line)[0]);
    else for (let i = todo.length - 1; i >= 0; i--) if (todo[i].route === route && smaller(todo[i].spec, spec)) todo.splice(i, 1);
  }

  /** Notes that vehicles of this type do not get through at a lane or turn, nor by any that only leads there. */
  function bar(name, mode, el, where = el) {
    if (shut.has(`${name}|${el.id}`)) return;
    shut.set(`${name}|${el.id}`, where);
    for (const o of net.into.get(el) ?? []) if (o.links.every((l) => !net.alive[mode].has(l) || shut.has(`${name}|${l.id}`))) bar(name, mode, o, where);
  }

  /** Where on a route a line without a way through ends: [lane or turn, its number, where it begins]. Just behind a junction it is the turn: it may depend on where one comes from. */
  function narrowest(route, line) {
    const end = line.s0 + line.end;
    let from = 0;
    let k = 0;
    while (k < route.length - 1 && from + route[k].len < end) from += route[k++].len;
    if (k && end - from < 10 && route[k - 1].kind === 'turn') from -= route[--k].len;
    return [route[k], k, from];
  }

  /** Another way for a vehicle that does not fit through where its line ends: from the last junction before it at which it can still stop. */
  function detour(v, line) {
    let [el, k, from] = narrowest(v.route, line);
    bar(v.name, v.spec.mode, el);
    for (; k > 0; k--) {
      const braking = held.get(v.route[k])?.has(v) ? (v.speed * v.speed) / (2 * v.spec.b) : 0;
      if (from <= v.s + braking) return false;
      if (v.route[k - 1].links.some((l) => l !== v.route[k] && net.alive[v.spec.mode].has(l) && !shut.has(`${v.name}|${l.id}`))) {
        for (const l of v.route.splice(k)) if (held.get(l)?.delete(v)) v.clear = -Infinity; // turns that it was given already
        extend(v);
        return true;
      }
      from -= v.route[k - 1].len;
    }
    return false;
  }

  /**
   * Beside parked rides the player's vehicle is somebody with a line of its own: on the lane that it drives along, and straight on from there.
   * It asks nobody; those who would meet it wait for it. Once it has stood for a while it is one of the parked rides itself.
   */
  function followGuest(player) {
    const [dx, dz] = [-Math.sin(player?.yaw ?? 0), -Math.cos(player?.yaw ?? 0)];
    const [w, , l] = player?.size ?? [1, 1.7, 2.2];
    const nose = guest.riding && narrows.marks.size && guest.still < GRANT_WAIT ? narrows.under(player.x + (dx * l) / 2, player.z + (dz * l) / 2, dx, dz, player.mode, guest.car?.route) : null;
    if (!nose) {
      guest.car = null;
      return;
    }
    if (!guest.car?.route.includes(nose.lane)) {
      const route = [nose.lane];
      for (let ahead = nose.lane.len - nose.s; ahead < SEEN; ahead += route.at(-1).len) {
        const next = route.at(-1).links.filter((o) => net.alive[player.mode].has(o) && !o.reversal).sort((a, b) => Math.abs(a.bend ?? 0) - Math.abs(b.bend ?? 0))[0];
        if (!next) break;
        route.push(next);
      }
      const spec = { size: [w, 0, l], mode: player.mode, wheelbase: 0.7 * l, frontAxle: 0.15 * l, vmax: w > 1 ? 5 : 8, b: 2 };
      guest.car = { id: 'player', route, spec, half: w / 2, len: l, side: 0.5, slim: 0, free: 0, line: null, stale: true, laid: -Infinity, meets: [], granted: 0 };
    }
    const car = guest.car;
    car.s = nose.s;
    for (const o of car.route) {
      if (o === nose.lane) break;
      car.s += o.len;
    }
    trackAt(nose.lane, nose.s, p);
    const swing = dx * p.dz - dz * p.dx; // how far it points to the left of the lane
    car.lat = nose.lat - swing * car.spec.frontAxle;
    car.latRear = car.lat - swing * car.spec.wheelbase;
    car.speed = Math.abs(player.speed ?? 0);
    car.still = guest.still;
    car.halt = car.closed = Infinity;
    car.clear = car.s + 3 + 6 * car.speed; // what it reaches within some seconds is its own
    if (car.line && (car.s > car.line.s0 + car.line.end || Math.abs(car.lat - narrows.latAt(car.line, car.s - car.line.s0)) > 0.5)) car.stale = true;
    if (!car.stale || tick - car.laid < 60) return;
    car.stale = false;
    car.laid = tick;
    car.line = narrows.plan(car, usual(car));
    if (car.line?.closed) car.line = null;
  }

  // ---- population --------------------------------------------------------------------------------------------

  function survey(focus) {
    const lanes = [];
    let want = 0;
    for (const l of net.lanes) {
      if (l.kind !== 'lane') continue;
      let near = Infinity;
      for (let s = 0; ; s += 20) {
        trackAt(l, Math.min(s, l.len), p);
        near = Math.min(near, Math.hypot(p.x - focus[0], p.z - focus[1]));
        if (s >= l.len) break;
      }
      if (near > FAR) continue;
      const weight = (l.len / 1000) * VEHICLES_PER_KM[l.rank];
      want += weight;
      lanes.push([l, weight]);
    }
    local = { x: focus[0], z: focus[1], lanes, want };
  }

  function trySpawn(env, focus, closest) {
    if (!local.lanes.length) return false;
    const lane = rng.weighted(local.lanes);
    const options = vehicleMix(lane.rank, env).filter(([n]) => net.alive[VEHICLES[n].mode].has(lane));
    if (!options.length) return false;
    const name = rng.weighted(options);
    const spec = VEHICLES[name];
    const len = spec.size[2];
    if (lane.len < len + 2) return false;
    const s = rng.range(len + 0.5, lane.len - 1);
    trackAt(lane, s - len / 2, p);
    if (Math.hypot(p.x - focus[0], p.z - focus[1]) < closest || Math.hypot(p.x - focus[0], p.z - focus[1]) > FAR) return false;
    const pl = env.player;
    if (pl && Math.hypot(p.x - pl.x, p.z - pl.z) < closest) return false;
    if (grid.touches(p.x, p.z, len / 2, 3)) return false;
    const id = `veh${serial++}`;
    const own = makeRng(hash32(seed, id));
    const v = {
      id, name, spec, len, half: spec.size[0] / 2, route: [lane], s, lat: 0, latRear: 0, latGoal: 0, hold: 0, speed: 0, acc: 0, yaw: 0, steer: 0, roll: 0, wheel: own.range(0, 6),
      rng: own, temper: own.range(0.82, 1.08), side: own.range(0, 1), headway: own.range(0.9, 1.5), look: 0, slim: 0, hardGap: Infinity, backing: false, backed: 0, ahead: 0, room: 0, yieldTime: 0, yieldRest: 0, faced: 0, retreat: 0, pause: 0, pinned: false, free: 0, wedged: 0, beside: false, over: false, passing: false, waiting: 0, asked: -1, granted: 0, still: 0, level: null, slot: serial % 16,
      line: null, stale: false, laid: 0, halt: Infinity, clear: -Infinity, closed: Infinity, meets: [], off: 0, track: [], posts: null,
    };
    const room = lateralRoom(v, lane, Infinity);
    v.lat = v.latRear = v.latGoal = preferred(v, room);
    v.speed = Math.min(spec.vmax, lane.speed) * 0.7;
    const rig = rigs[name];
    v.entity = { id, rig: name, mode: spec.mode, size: spec.size, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, vx: 0, vz: 0, steer: 0, wheel: 0, clip: null, phase: 0, scale: 1, tints: rig.paint(own), braking: false };
    v.occupants = dressOccupants(own, name, rig).map((o, i) => ({
      seat: rig.seats.find((x) => x.id === o.seat),
      entity: { id: `${id}:${i}`, body: o.body, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, steer: 0, wheel: 0, clip: o.clip, phase: 0, scale: o.scale, tints: o.tints, riding: id },
    }));
    v.stale = narrows.marks.has(lane);
    if (shut.has(`${name}|${lane.id}`)) return false;
    if (v.stale && narrows.marks.get(lane).some(([a, b]) => s > a - 2 && s - len < b + 2)) return false;
    extend(v);
    place(v, 0);
    if (!legal(v)) return false;
    seat(v);
    vehicles.push(v);
    addDiscs(v);
    dirty = true;
    stats.spawned++;
    return true;
  }

  function remove(v) {
    for (const set of held.values()) set.delete(v);
    vehicles.splice(vehicles.indexOf(v), 1);
    dirty = true;
  }

  function populate(env, focus) {
    if (Math.hypot(focus[0] - local.x, focus[1] - local.z) > 25) survey(focus);
    const want = Math.min(maxVehicles, Math.round(local.want * vehicleLevel(env) * density));
    for (const v of [...vehicles]) {
      const d = Math.min(Math.hypot(v.entity.x - focus[0], v.entity.z - focus[1]), env.player ? Math.hypot(v.entity.x - env.player.x, v.entity.z - env.player.z) : Infinity);
      const surplus = vehicles.length > want + 2 && d > NEAR + 30;
      if (d > GONE || surplus || (v.still > 60 && d > NEAR)) {
        if (d <= GONE && !surplus) stats.recycled++;
        remove(v);
      }
    }
    return want;
  }

  // ---- body --------------------------------------------------------------------------------------------------

  function addDiscs(v) {
    const e = v.entity;
    v.discs ??= [];
    v.discs.length = 0;
    boxDiscs(v.discs, e.x, e.z, e.yaw, v.spec.size[0], v.len, { vx: e.vx, vz: e.vz, kind: 'vehicle', owner: v, wants: null });
    for (const d of v.discs) grid.add(d);
  }

  /** Put the body on its path: front and rear axle each follow it, so the yaw is that of a real two-axle vehicle. */
  function place(v, dt, ds = v.speed * dt) {
    const e = v.entity;
    const { frontAxle, wheelbase, wheelR, lean } = v.spec;
    chainAt(v.route, v.s - frontAxle, p);
    chainAt(v.route, v.s - frontAxle - wheelbase, q);
    const ax = p.x + p.dz * v.lat;
    const az = p.z - p.dx * v.lat;
    const bx = q.x + q.dz * v.latRear;
    const bz = q.z - q.dx * v.latRear;
    const l = Math.hypot(ax - bx, az - bz) || 1;
    const fx = (ax - bx) / l;
    const fz = (az - bz) / l;
    const back = v.len / 2 - frontAxle;
    const yaw = yawOf(fx, fz);
    const turn = dt > 0 ? wrapAngle(yaw - e.yaw) / dt : 0;
    const x = ax - fx * back;
    const z = az - fz * back;
    if (dt > 0) {
      e.vx = (x - e.x) / dt;
      e.vz = (z - e.z) / dt;
    } else {
      e.vx = fx * v.speed;
      e.vz = fz * v.speed;
    }
    e.x = x;
    e.z = z;
    e.yaw = yaw;
    const ease = Math.min(1, dt * 8);
    const wantSteer = v.speed > 0.2 ? Math.atan((wheelbase * turn) / Math.max(v.speed, 0.5)) : v.steer;
    v.steer += (Math.max(-0.6, Math.min(0.6, wantSteer)) - v.steer) * ease;
    v.roll += ((lean ? Math.max(-0.4, Math.min(0.4, Math.atan((v.speed * turn) / 9.81))) : 0) - v.roll) * ease;
    // The paved level (a few centimetres) is looked up now and then; the terrain under both axles every step.
    if (v.level === null || (tick + v.slot) % 16 === 0) v.levelGoal = world.groundAt(x, z).y - world.terrainAt(x, z);
    v.level = v.level === null ? v.levelGoal : v.level + (v.levelGoal - v.level) * ease;
    const ya = world.terrainAt(ax, az);
    const yb = world.terrainAt(bx, bz);
    e.pitch = Math.atan2(ya - yb, wheelbase);
    e.y = ya + ((yb - ya) * back) / wheelbase + v.level;
    v.wheel = (v.wheel + ds / wheelR) % (2 * Math.PI * 100);
    e.steer = v.steer;
    e.roll = v.roll;
    e.wheel = v.wheel;
    e.speed = v.speed;
    e.braking = v.acc < -0.6;
  }

  const seat = (v) => {
    for (const o of v.occupants) seatPose(v.entity, o, rigs[v.name]);
  };

  /** No corner of the body on forbidden ground. The network already keeps clear; this is the last line of defence. */
  function legal(v) {
    const e = v.entity;
    const s = Math.sin(e.yaw);
    const c = Math.cos(e.yaw);
    if (policy.bodyZone) {
      // The whole outline against the zones: the corner of a precinct fits between any few points of a body.
      const [w, l] = [v.spec.size[0] / 2, v.len / 2];
      return !policy.bodyZone(v.spec.mode, [[-w, -l], [w, -l], [w, l], [-w, l]].map(([x, z]) => [e.x + x * c + z * s, e.z - x * s + z * c]));
    }
    if (!v.route.some((l) => l.precinct)) return true;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
      const lx = (a * v.spec.size[0]) / 2;
      const lz = (b * v.len) / 2;
      if (!policy.allows(v.spec.mode, e.x + lx * c + lz * s, e.z - lx * s + lz * c)) return false;
    }
    return true;
  }

  /** Vehicles this one could reach within a step. */
  function around(v) {
    close.length = 0;
    const e = v.entity;
    for (const u of vehicles) {
      if (u === v) continue;
      const reach = (v.len + u.len) / 2 + 1.2;
      if ((u.entity.x - e.x) ** 2 + (u.entity.z - e.z) ** 2 < reach * reach) close.push(u);
    }
  }

  /** Overlap with the vehicles around (the player's and parked ones too), all contacts added up, so that easing one cannot pay for deepening another. */
  function touching(v) {
    let depth = 0;
    for (const u of close) depth += bodyOverlap(v.entity, u.entity);
    for (const o of solid) depth += bodyOverlap(v.entity, o);
    return depth;
  }

  /**
   * Moves a vehicle along and across its path. The look ahead and the network already keep it clear; as a last resort a step that
   * goes deeper into another body (a tail swinging out) or onto ground the policy closes is replaced by a smaller one or by none.
   */
  function move(v, ds, across, dt) {
    const e = v.entity;
    const was = { s: v.s, lat: v.lat, latRear: v.latRear, steer: v.steer, roll: v.roll, wheel: v.wheel, level: v.level, x: e.x, z: e.z, yaw: e.yaw };
    around(v);
    const before = touching(v);
    const back = ds < 0 ? wayBack(v, v.s + ds) : null;
    const attempt = (along, sideways) => {
      ({ s: v.s, lat: v.lat, latRear: v.latRear, steer: v.steer, roll: v.roll, wheel: v.wheel, level: v.level, x: e.x, z: e.z, yaw: e.yaw } = was);
      v.s += along;
      if (back && along < 0) [v.lat, v.latRear] = back;
      else {
        v.lat += sideways;
        v.latRear += (v.lat - v.latRear) * Math.min(1, Math.max(Math.abs(along), Math.abs(sideways)) / v.spec.wheelbase);
      }
      place(v, dt, along);
      // Something that has moved into us (only the player's vehicle can) is not driven through: any way on has to lead out of it.
      return touching(v) <= (before > 0.02 && along > 0 ? before - 1e-4 : before + 1e-9); // any real allowance would add up over the steps
    };
    const free = attempt(ds, across);
    v.wedged = Math.max(0, v.wedged - dt / 4);
    if (free && legal(v)) return;
    if (attempt(ds, 0) && legal(v)) return;
    stats[free ? 'guardStops' : 'held']++;
    v.speed = 0;
    v.wedged += 1.25 * dt;
    if (ds > 0 && v.wedged > WEDGED) {
      // Two abreast on a bend: neither can turn without its corner entering the other. The rear one makes room, or the front one if that fails.
      const fx = -Math.sin(was.yaw);
      const fz = -Math.cos(was.yaw);
      const ahead = close.some((u) => (u.entity.x - was.x) * fx + (u.entity.z - was.z) * fz > 0);
      if (ahead || solid.length || v.wedged > 4 * WEDGED) {
        v.retreat = 1.5;
        v.pinned = true;
        v.wedged = EASING;
      }
    }
    if (v.wedged > EASING && easeAside(v, was, before, dt)) return;
    // Stand, and edge back towards the drawn line of the lane if that is possible.
    if (attempt(0, -Math.sign(was.lat) * Math.min(Math.abs(was.lat), 0.3 * dt)) && legal(v)) return;
    attempt(0, 0);
    ({ lat: v.lat, latRear: v.latRear, x: e.x, z: e.z, yaw: e.yaw } = was);
  }

  /** Notes how v stands on its way past parked rides, every 10 cm. */
  function note(v) {
    const { track } = v;
    while (track.length && track.at(-1)[0] >= v.s) track.pop(); // it has backed up in between
    if (!v.line) track.length = 0;
    else if (!track.length || v.s - track.at(-1)[0] >= 0.1) track.push([v.s, v.lat, v.latRear]);
    if (track.length > 200) track.splice(0, 50);
  }

  /** Backwards the body stands again as it did on the way in; every other way back could lead into what it went round. [lat, latRear], or null. */
  function wayBack(v, s) {
    let k = v.track.length - 1;
    while (k >= 0 && v.track[k][0] > s) k--;
    if (k < 0) return null;
    const a = v.track[k];
    const b = v.track[k + 1] ?? [v.s, v.lat, v.latRear];
    // Little by little, if it has been moved aside since then.
    const t = b[0] > a[0] ? (s - a[0]) / (b[0] - a[0]) : 0;
    const most = v.s - s;
    return [1, 2].map((i, n) => {
      const now = n ? v.latRear : v.lat;
      return now + Math.max(-most, Math.min(most, a[i] + (b[i] - a[i]) * t - now));
    });
  }

  /** How far v can go to either side where it stands: over the whole street as it is drawn, and further where there is road. */
  function roadRoom(v) {
    const { left: drawnLeft, far } = lateralRoom(v, onRoute(v, v.s, p), Infinity, 0);
    const room = { left: Infinity, right: -Infinity };
    for (const back of [v.spec.frontAxle, v.len - 0.2]) {
      let s = Math.max(0, v.s - back);
      let k = 0;
      while (k < v.route.length - 1 && s > v.route[k].len) s -= v.route[k++].len;
      const [left, right] = narrows.roomAt(v.route[k], v.spec.mode, s);
      room.left = Math.min(room.left, left - v.half - 0.06);
      room.right = Math.max(room.right, v.half + 0.06 - right);
    }
    return { left: Math.max(room.left, drawnLeft), right: Math.min(room.right, far) };
  }

  /** Walks a wedged vehicle straight sideways, away from those beside it or else back to the drawn line, as far as the street is wide. Three abreast come free only this way. */
  function easeAside(v, was, before, dt) {
    const e = v.entity;
    const [lx, lz] = [-Math.cos(was.yaw), Math.sin(was.yaw)]; // to the left
    let push = 0;
    const from = (o) => {
      const side = (o.x - was.x) * lx + (o.z - was.z) * lz;
      push -= Math.sign(side) / (0.3 + Math.abs(side));
    };
    for (const u of close) from(u.entity);
    for (const o of solid) if (Math.hypot(o.x - was.x, o.z - was.z) < (v.len + o.size[2]) / 2 + 0.3) from(o);
    if (!push) push = Math.abs(was.lat) > 0.01 ? -was.lat : 0;
    const room = roadRoom(v);
    for (const by of [1, -1].map((k) => k * Math.sign(push) * 0.15 * dt)) {
      Object.assign(v, { s: was.s, lat: was.lat + by, latRear: was.latRear + by });
      Object.assign(e, { x: was.x, z: was.z, yaw: was.yaw });
      if (!by || (by > 0 ? v.lat > room.left : v.lat < room.right)) continue;
      place(v, dt, 0);
      if (touching(v) <= before + 1e-9 && legal(v)) return true;
    }
    return false;
  }

  // ---- deciding ----------------------------------------------------------------------------------------------

  /** Lateral positions open to this vehicle on a lane: own half [right, left], and `far` when it may borrow the other half. */
  function lateralRoom(v, lane, toEnd, clear = v.free > 0 ? 0 : 14) {
    const slim = v.slim > 0;
    let left = lane.toLeft - v.half - (slim ? 0.04 : 0.12);
    let right = -(lane.toCentre - v.half - 0.08);
    if (left < right) left = right = (left + right) / 2;
    const far = lane.kind === 'lane' && lane.twoWay && toEnd > clear ? Math.min(right, -(lane.toFar - v.half - (slim ? 0.04 : 0.15))) : right;
    return { left, right, far };
  }

  /**
   * Close to a junction the other half is left to those turning in. Exception: somebody walks slowly ahead and no vehicle near
   * here is on its way into this street; otherwise a driver would trail that person all the way to the corner.
   */
  function mayPassNearCorner(v, lane) {
    if (!contacts.some((c) => c.kind === 'person' && c.a > -0.2 && c.a < 6 && c.va > -0.2 && Math.abs(c.lat - v.lat) < v.half + 1)) return false;
    const e = v.entity;
    return !vehicles.some((u) => u !== v && Math.abs(u.entity.x - e.x) < 24 && Math.abs(u.entity.z - e.z) < 24 && u.route.some((l) => l !== lane && l.kind === 'lane' && l.edge === lane.edge));
  }

  /** Right behind vehicles that stand in line for the junction ahead? Overtaking them on the other half would end nose to nose with those coming out. */
  function queueAhead(v, lane, toEnd) {
    const nose = lane.len - toEnd;
    const line = (onLane.get(lane) ?? []).filter(([u, rear]) => u !== v && !stranded(u) && u.still > 1.5 && rear > nose - 0.5);
    return line.some(([u]) => u.asked >= 0) && line.some(([, rear]) => rear - nose < 8);
  }

  const preferred = (v, room) => {
    const slow = v.spec.vmax < 6 ? 0.85 : v.half < 0.5 ? 0.2 + 0.6 * v.side : 0.35;
    return Math.max(room.right, Math.min(room.left, room.right + (room.left - room.right) * (0.5 + slow / 2)));
  };

  function follow(v, want, gap, leadSpeed, still) {
    const { a, b } = v.spec;
    const dv = v.speed - leadSpeed;
    const star = still + Math.max(0, v.speed * v.headway * 0.8 + (v.speed * dv) / (2 * Math.sqrt(a * b)));
    return a * (1 - (v.speed / want) ** 4 - (star / Math.max(gap, 0.05)) ** 2);
  }

  /** Will this driver wait for a person standing at the edge? Few do at once, more when the person has waited (modelled). */
  const courteous = (v, d) => (hash32(v.id, d.owner.id) % 1000) / 1000 < Math.min(0.9, 0.3 + 0.05 * d.wants.waited);

  /**
   * Best acceleration at lateral position `lat`; -Infinity when the position is not open.
   * tight = judging the strip we already occupy, with smaller margins.
   */
  function judge(v, lat, want, tight, still) {
    let acc = v.spec.a * (1 - (v.speed / want) ** 4);
    flow = want;
    if (tight) {
      v.hardGap = Infinity;
      v.beside = false;
    }
    for (const c of contacts) {
      if (passed(v, c)) continue;
      const soft = c.kind === 'person' || c.kind === 'player';
      const margin = tight ? (soft ? 0.16 : 0.05) : soft ? 0.3 : v.slim > 0 && c.kind === 'obstacle' ? 0.06 : 0.18;
      const reach = v.half + c.r + margin;
      if (tight && soft && c.a < 5 && c.end > -v.len && Math.abs(c.lat - lat) < v.half + c.r + BESIDE) v.beside = true;
      if (c.a < -0.2) {
        if (tight || c.end < -v.len - 0.2 || lat === v.lat) continue;
        const clear = v.half + c.r + 0.07;
        if (Math.abs(c.lat - lat) < clear || (c.lat - lat) * (c.lat - v.lat) < 0) return -Infinity;
        continue;
      }
      let lo = c.lat;
      let hi = c.lat;
      if (soft && Math.abs(c.vl) > 0.25) {
        const drift = c.vl * Math.min(2.5, Math.max(0, c.a) / Math.max(v.speed, 1) + (c.kind === 'player' && guest.riding ? 1 : 0.3));
        lo = Math.min(lo, c.lat + drift);
        hi = Math.max(hi, c.lat + drift);
      }
      if (lat > lo - reach && lat < hi + reach) {
        const gap = Math.max(0.02, c.a);
        const meeting = c.va < -0.3;
        const room = meeting ? (gap * Math.max(v.speed, 0.5)) / (Math.max(v.speed, 0.5) - c.va) : gap;
        flow = Math.min(flow, (meeting ? 0 : Math.max(0, c.va)) + gap / 5);
        acc = Math.min(acc, follow(v, want, room, meeting ? 0 : Math.max(0, c.va), soft ? still + 0.4 : still));
        if (tight && Math.abs(c.lat - lat) < v.half + c.r + 0.03) v.hardGap = Math.min(v.hardGap, c.a - (meeting ? 0.3 : 0));
      } else if (c.disc.wants && v.yieldRest <= 0 && c.a > 1.2 + (v.speed * v.speed) / (2 * v.spec.b)) {
        const w = c.disc.wants;
        const towards = -(w.dx * v.nx + w.dz * v.nz) * Math.sign(c.lat - lat);
        if (towards > 0.5 && w.len > Math.abs(c.lat - lat) - v.half && courteous(v, c.disc)) {
          acc = Math.min(acc, follow(v, want, Math.max(0.05, c.a - 0.8), 0, 0.6));
          v.yielding = true;
        }
      }
    }
    return acc;
  }

  function decide(v, env, dt) {
    const { spec } = v;
    // Lane under the front end, what is left of it, and the speed that everything ahead allows.
    let at = 0;
    let i = 0;
    while (i < v.route.length - 1 && v.s > at + v.route[i].len) at += v.route[i++].len;
    const lane = v.route[i];
    const toEnd = at + lane.len - v.s;
    const slick = 1 - 0.2 * (env.weather?.wet ?? 0);
    const vmax = Math.min(lane.width > 8 ? spec.vmaxWide ?? spec.vmax : spec.vmax, 14);
    let want = Math.min(vmax, lane.speed * v.temper * slick);
    let stop = Infinity;
    v.ahead = 0;
    let from = at;
    for (let k = i; k < v.route.length && from - v.s < SEEN; k++) {
      const l = v.route[k];
      if (k > i) want = Math.min(want, Math.sqrt(l.speed ** 2 + 2 * spec.b * 0.7 * Math.max(0, from - v.s)));
      for (const [s, cap] of l.caps) if (from + s > v.s - 1) want = Math.min(want, Math.sqrt(cap ** 2 + 2 * spec.b * 0.7 * Math.max(0, from + s - v.s)));
      if (stop === Infinity && l.controlled && k > i && !held.get(l)?.has(v)) {
        if (v.speed === 0) v.ahead = tooFar(v, l, from);
        stop = Math.max(0, from - v.s - STOP_BACK - v.room);
      }
      from += l.len;
    }
    if (v.line && !v.line.free) for (const [d, cap] of v.line.caps) if (v.line.s0 + d > v.s - 1) want = Math.min(want, Math.sqrt(cap ** 2 + 2 * spec.b * 0.7 * Math.max(0, v.line.s0 + d - v.s)));
    stop = Math.min(stop, Math.max(0, Math.min(v.halt, v.closed) - v.s));
    // The end of a route that could not be extended (does not happen on a strongly connected net) is a wall.
    if (from - v.s < SEEN) stop = Math.min(stop, from - v.s);
    want = Math.max(want, 0.5);

    const line = onLine(v);
    // Driven off its line by somebody, or not on it yet: from here there may be a better one.
    if (line && tick - v.laid > 20 && Math.abs(v.lat - narrows.latAt(line, v.s - line.s0)) > 0.1) v.stale = true;
    if (v.look-- <= 0) {
      const ahead = Math.min(SEEN, Math.max(9, 7 + v.speed * 1.5 + (v.speed * v.speed) / spec.b + (v.speed > 2 ? 12 : 0)));
      const step = 0.9;
      let n = 0;
      let k = 0;
      let base = 0;
      for (let s = -v.len - 1.2; s <= ahead && n < 80; s += step) {
        const abs = v.s + s;
        if (line) {
          // Seen from the line: what stands on it is ahead, wherever the line leads.
          const lat = narrows.latAt(line, abs + spec.frontAxle - line.s0);
          chainAt(v.route, abs, p);
          p.x += p.dz * lat;
          p.z -= p.dx * lat;
        } else {
          while (k < v.route.length - 1 && abs > base + v.route[k].len) base += v.route[k++].len;
          trackAt(v.route[k], abs - base, p);
        }
        samples.x[n] = p.x;
        samples.z[n] = p.z;
        samples.dx[n] = p.dx;
        samples.dz[n] = p.dz;
        samples.s[n++] = s;
      }
      samples.n = n;
      if (line) alongLine();
      lookAlong(grid, samples, v, v.half + 2.5, contacts);
      onRoute(v, v.s, p);
      v.nx = p.dz;
      v.nz = -p.dx;
      v.yielding = false;
      v.over = lane.kind === 'lane' && v.lat - v.half < -lane.toCentre - 0.1;
      v.off = line ? v.lat - narrows.latAt(line, v.s - line.s0) : v.lat;

      if (line) {
        v.seen = judge(v, v.off, want, true, 0.9);
        if (v.still > 3 && tick - v.laid > 120 && v.hardGap < 2) {
          v.posts = postsFor(v);
          v.stale ||= v.posts.size > 0;
        }
        giveWay(v, env, dt, lane, toEnd);
        v.backing = false;
        v.look = 1;
      } else chooseSide(v, env, dt, lane, i, toEnd, want);
    }

    let acc = Math.min(v.seen, spec.a * (1 - (v.speed / (v.beside ? Math.min(want, PASSING) : want)) ** 4));
    if (v.pause > 0) v.pause -= dt;
    if (v.retreat > 0 || v.pause > 0) acc = -HARD_BRAKE;
    if (stop < Infinity) acc = Math.min(acc, stop < 0.25 ? -HARD_BRAKE : follow(v, want, stop, 0, 0.2));
    if (v.yielding && v.speed < 0.3) v.yieldTime += dt;
    if (v.yieldTime > 6) {
      v.yieldTime = 0;
      v.yieldRest = 4;
    }
    v.yieldRest -= dt;
    v.free -= dt;
    v.slim -= dt;
    v.acc = Math.max(-HARD_BRAKE, Math.min(spec.a, acc));
  }

  /** The directions of the samples along a line, from one to the next. */
  function alongLine() {
    const { n, x, z, dx, dz } = samples;
    for (let i = 0; i < n; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const l = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
      dx[i] = (x[b] - x[a]) / l;
      dz[i] = (z[b] - z[a]) / l;
    }
  }

  /** Compares lateral positions and sets the one to go for (v.latGoal) and the speed that it allows (v.seen). */
  function chooseSide(v, env, dt, lane, i, toEnd, want) {
    const { spec } = v;
    const next = v.route[i + 1];
    // Something parked in the way is seen in time to line up for the gap beside it, instead of driving up to it and backing out.
    if (contacts.some((c) => fixed(c) && c.a > 0 && c.a < 10 && Math.abs(c.lat - v.lat) < v.half + c.r + 0.4)) v.free = Math.max(v.free, 4);
    if (v.still > PATIENCE && contacts.some((c) => c.kind === 'obstacle' && Math.abs(c.va) < 0.1 && c.end > -v.len && c.a < 4)) v.slim = 15;
    let room = lateralRoom(v, lane, toEnd);
    if (toEnd > 5 && toEnd <= 14 && mayPassNearCorner(v, lane)) room = lateralRoom(v, lane, toEnd, 5);
    // A turn has no width of its own. Whoever has to go round something in the mouth of the next street lines up for it here.
    else if (lane.kind === 'turn' && next && v.free > 0 && (toEnd < 3 || Math.abs(lane.bend) < 0.3)) room = lateralRoom(v, next, Infinity);
    // Whoever still waits for the junction keeps to the edge, so that those coming out of it can pass.
    const mayTurn = next && (!next.controlled || held.get(next)?.has(v));
    if (mayTurn && toEnd < 6) {
      const r2 = lateralRoom(v, next, 0);
      room.left = Math.min(room.left, r2.left);
      room.right = Math.max(room.right, r2.right);
      if (v.free <= 0) room.far = room.right;
      if (room.left < room.right) room.left = room.right = (room.left + room.right) / 2;
    }
    // A turn leads through one place only. Whoever goes round somebody who stands in the mouth of the street keeps its own until it is past.
    if (v.free > 0 && (lane.kind === 'turn' ? lane.len - toEnd < v.len : mayTurn && toEnd < 2)) [room.left, room.right] = [Math.max(room.left, v.lat), Math.min(room.right, v.lat)];
    // The gap beside something parked near a junction is for whoever may drive on. Waiting in it would face those coming out.
    if (next?.controlled && toEnd < 9 && v.free > 0 && !held.get(next)?.has(v)) room.far = room.right;
    if (v.free <= 0 && queueAhead(v, lane, toEnd)) room.far = room.right;
    // Nor does anybody pull up over the middle where the others are about to come out from between parked rides.
    if (Math.min(v.halt, v.closed) - v.s < 14) room.far = room.right;
    const pref = preferred(v, room);
    let bestScore = -Infinity;
    let bestAcc = -HARD_BRAKE;
    let goal = v.lat;
    const tryAt = (lat, cost) => {
      const acc = judge(v, lat, want, false, 1);
      // Acceleration alone would keep a driver behind a walker for ever: at a steady crawl there is none to lose.
      const score = Math.min(acc, spec.a) + 0.6 * Math.min(flow, 5) - 0.3 * Math.abs(lat - pref) - 0.2 * Math.abs(lat - v.latGoal) - cost;
      if (score > bestScore) {
        bestScore = score;
        bestAcc = acc;
        goal = lat;
      }
    };
    tryAt(pref, 0);
    tryAt(Math.max(room.right, Math.min(room.left, v.lat)), 0);
    tryAt(room.left, 0.05);
    tryAt((room.left + room.right) / 2, 0.05);
    tryAt(room.right, 0.1);
    if (room.far < room.right - 0.15) {
      // Over the middle as far as it takes, if no vehicle comes. People on foot in the way are weighed by judge().
      for (let d = 0.35; ; d += 0.35) {
        const lat = Math.max(room.far, room.right - d);
        const oncoming = contacts.some((c) => c.kind !== 'person' && c.va < -0.4 && c.a > -v.len && c.lat < lat + v.half + c.r + 0.3 && c.a / (v.speed - c.va) < 6);
        if (oncoming) break;
        tryAt(lat, 0.12 + 0.25 * (room.right - lat));
        if (lat === room.far) break;
      }
    }
    if (v.pinned) goal = v.lat;
    else if (v.retreat > 0 || v.pause > 0) goal = room.left;
    v.latGoal = goal;
    const shifting = Math.abs(goal - v.lat) > 0.06;
    const direct = judge(v, v.lat, want, true, shifting ? 0.35 : 0.9);
    v.seen = Math.min(direct, bestScore === -Infinity ? direct : Math.max(bestAcc, shifting ? 0.25 : -HARD_BRAKE));
    // Nose to nose with something that does not move: back off a little, if nobody stands behind, to get an angle past it. Only a little:
    // people who follow would push it back down the whole street.
    const behind = contacts.some((c) => c.end < -v.len + 0.3 && c.end > -v.len - 0.7 && Math.abs(c.lat - v.lat) < v.half + c.r + 0.1);
    giveWay(v, env, dt, lane, toEnd);
    v.backing = v.still > 2 && v.backed < BACK_OFF && v.hardGap < (!v.spec.lean && shifting ? 1 : 0.5) && !behind && v.s - v.len > 0.3;
    v.look = v.hardGap < 6 || contacts.length > 3 ? 1 : 2 + (v.slot + tick) % 2; // spread over the steps
  }

  // ---- head-on -----------------------------------------------------------------------------------------------

  /** The vehicle standing or coming the other way right in front of v, as { yaw, other } (other = null: the player's). */
  function opposite(v, env, reach) {
    for (const c of contacts) {
      if (passed(v, c) || c.a < -0.2 || c.a > reach || Math.abs(c.lat - v.off) > v.half + c.r + 0.2) continue;
      const other = c.kind === 'vehicle' ? c.disc.owner : null;
      if (!other && !(c.kind === 'player' && env.player.mode && env.player.mode !== 'foot')) continue;
      const yaw = other ? other.entity.yaw : env.player.yaw ?? 0;
      if (Math.cos(yaw - v.entity.yaw) < -0.3) return { other };
    }
    return null;
  }

  /** The one v stands nose to nose with. Two that both stand for something between them, as a person in a lane mouth, count from further off. */
  function facing(v, env) {
    const near = opposite(v, env, 2.2);
    if (near || v.still < 4) return near;
    const far = opposite(v, env, 9);
    return far?.other?.still > 4 ? far : null;
  }

  const queued = (v) => {
    const e = v.entity;
    return vehicles.filter((u) => {
      const [dx, dz] = [u.entity.x - e.x, u.entity.z - e.z];
      const back = dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw);
      return u !== v && back > 0 && back < 10 && Math.abs(dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) < 1.5 && Math.cos(u.entity.yaw - e.yaw) > 0.5;
    }).length;
  };

  /**
   * Two vehicles nose to nose: after a few seconds one pulls to the left and backs up until the other is past. Against the player
   * it is always the traffic that does; between two of ours the one on the wrong half, else the one
   * with fewer vehicles behind it, and the other one if that fails.
   */
  function giveWay(v, env, dt, lane, toEnd) {
    if (v.pinned) return; // on the way out of a gap that leads nowhere
    const waits = v.route.some((l, k) => k && l.controlled && v.route[k - 1] === lane && !held.get(l)?.has(v));
    if (v.retreat <= 0 && v.still > 5 && v.free <= 4 && !(waits && toEnd < 9)) {
      // Stuck behind something that is parked: out again, and then past it on whichever side is open.
      const block = contacts.some((c) => fixed(c) && !passed(v, c) && c.end > 0 && c.a < 1.6 && Math.abs(c.lat - v.off) < v.half + c.r + 0.25);
      if (block && !facing(v, env)) {
        v.pinned = true;
        v.retreat = 4;
        return;
      }
    }
    if (v.retreat > 0 || v.pause > 0) {
      if (!opposite(v, env, 14)) v.retreat = v.pause = 0;
      return;
    }
    const front = v.speed < 0.3 && facing(v, env);
    if (!front) {
      v.faced = Math.max(0, v.faced - 4 * dt);
      return;
    }
    v.faced += 2 * dt; // looks are two steps apart when something is this close
    if (v.faced < FACE_WAIT) return;
    const u = front.other;
    if (u && (u.retreat > 0 || u.pause > 0 || goesFirst(v, u))) return;
    if (u && v.faced < 3 * FACE_WAIT && !goesFirst(u, v)) {
      // Whoever has its turn does not go back for one that waits outside.
      if (inJunction(v) && !inJunction(u)) {
        u.room = 1;
        return;
      }
      if (u.over !== v.over) {
        if (u.over) return; // whoever is on the wrong half goes back
      } else {
        const [mine, theirs] = [queued(v), queued(u)];
        if (mine > theirs || (mine === theirs && v.id < u.id)) return;
      }
    }
    v.retreat = BACK_WAY;
    v.clear = -Infinity;
    v.faced = 0;
    stats.gaveWay++;
  }

  /** May the rear go back by ds? Junctions behind have to be free, and whoever follows is asked to back up as well. */
  function backUp(v, ds) {
    const rear = v.s - v.len - ds;
    if (rear < 0.2) return false;
    let from = 0;
    for (const l of v.route) {
      if (from + l.len > rear) {
        if (l.controlled && !held.get(l)?.has(v)) {
          if (net.conflicts(l).some((o) => held.get(o)?.size)) return false;
          if (!held.has(l)) held.set(l, new Set());
          held.get(l).add(v);
        }
        break;
      }
      from += l.len;
    }
    const e = v.entity;
    const [s, c] = [Math.sin(e.yaw), Math.cos(e.yaw)];
    const gapOf = (d) => {
      const [dx, dz] = [d.x - e.x, d.z - e.z];
      return Math.abs(dx * c - dz * s) < v.half + d.r + 0.05 && dx * s + dz * c > 0 ? dx * s + dz * c - v.len / 2 - d.r : Infinity;
    };
    const m = v.len + 2;
    for (const d of grid.near(e.x - m, e.z - m, e.x + m, e.z + m)) {
      if (d.owner === v || gapOf(d) > (d.kind === 'vehicle' ? 0.35 : 0.7)) continue;
      const u = d.owner;
      // Alongside, not behind: the body guard in move() decides, for everything it knows the outline of. Asked to back up as well, two vehicles
      // would only pass the request to and fro; and beside something parked nobody would ever get out again.
      if (gapOf(d) < -0.4 && (d.kind === 'vehicle' || u.size || (d.kind === 'player' && guest.riding))) continue;
      if (d.kind === 'vehicle' && Math.cos(u.entity.yaw - e.yaw) > 0.5) u.retreat = Math.max(u.retreat, v.retreat);
      return false;
    }
    return true;
  }

  // ---- junctions ---------------------------------------------------------------------------------------------

  /** Seconds a vehicle has been standing since it got its reservation. */
  const stalled = (v) => Math.min(v.still, clock - v.granted);

  function junctions(dt) {
    onLane.clear();
    for (const v of vehicles) {
      let from = 0;
      for (const l of v.route) {
        if (v.s - v.len < from + l.len && v.s > from) {
          if (!onLane.has(l)) onLane.set(l, []);
          onLane.get(l).push([v, v.s - v.len - from]);
        }
        from += l.len;
        if (from > v.s) break;
      }
    }
    // A reservation is for driving through, not for standing in front of the junction. The time spent waiting for it does not count.
    for (const [turn, set] of held) for (const v of set) if (stalled(v) > 2.5) {
      let start = 0;
      for (const l of v.route) {
        if (l === turn) break;
        start += l.len;
      }
      if (v.s < start) set.delete(v);
    }
    meetings();
    const asking = [];
    for (const v of vehicles) {
      const gate = nextGate(v);
      if (!gate || gate.at - v.s > (gate.turn && v.free > 0 ? 9 : 3) + (v.speed * v.speed) / (1.6 * v.spec.b)) {
        if (!gate) v.asked = -1;
        continue;
      }
      if (v.asked < 0) v.asked = tick;
      v.waiting = (tick - v.asked) * dt;
      if (queuesBehind(v, gate)) continue;
      trackAt(gate.lane, gate.turn ? 0 : gate.lane.len / 2, p);
      asking.push({ v, gate, turn: gate.turn, rank: gate.lane.rank, dx: p.dx, dz: p.dz, late: v.waiting > GRANT_WAIT, slot: Math.floor((v.asked * dt) / 1.5) });
    }
    if (!asking.length) return;
    // Among those who have waited long the main road counts no more, or a side street would starve beside a steady stream.
    const rank = (a) => (a.late ? 0 : a.rank);
    asking.sort((a, b) => b.late - a.late || rank(b) - rank(a) || a.slot - b.slot || (a.v.id < b.v.id ? -1 : 1));
    const same = (a, b) => a.late === b.late && rank(a) === rank(b) && a.slot === b.slot && a.turn && a.turn.node === b.turn?.node;
    // What those who have waited long keep free until it is their turn: turns, and vehicles that others would meet beside parked rides.
    const claims = [{ on: guestTurns, strict: true, blockers: new Set() }];
    const first = Math.min(3 * GRANT_WAIT, Math.max(...asking.map((a) => a.v.waiting)));
    while (asking.length) {
      // Equals: whoever has nobody on the right goes first; if everybody has, the first in the list does.
      let k = 0;
      for (let j = 0; j < asking.length; j++) {
        const me = asking[j];
        if (!same(asking[0], me)) continue;
        if (!asking.some((o) => o !== me && same(o, me) && o.dx * me.dz - o.dz * me.dx > 0.5)) {
          k = j;
          break;
        }
      }
      const [me] = asking.splice(k, 1);
      const way = wayThrough(me.v, me.gate);
      // All of the way counts: whoever only looked at its first turn would drive past those who have waited long for the second.
      const needs = [...way.turns, ...way.meets.map((m) => m.other)];
      // But a claim does not hold against the one who stands in its way, between two junctions for example: they would wait for each other.
      const against = claims.filter((c) => !c.blockers.has(me.v) && needs.some((o) => c.on.has(o)));
      if (against.some((c) => c.strict) || (against.length && (!me.late || me.v.waiting < first - GRANT_WAIT))) continue;
      if (grant(me.v, way) || !me.late) continue;
      // Someone who has waited long keeps the junction free of new cross traffic until it is their turn.
      // While those inside are driving on, that holds for everybody; if they stand, whoever blocks them may have to go first.
      const cross = way.turns.flatMap((l) => net.conflicts(l));
      const blockers = new Set([...cross.flatMap((o) => [...(held.get(o) ?? [])]), ...way.meets.filter(busy).map((m) => m.other)]);
      claims.push({ on: new Set([...cross, ...(way.meets.length ? [me.v] : [])]), strict: me.v.passing, blockers });
    }
  }

  /** Is v in a junction that it has the right to? */
  function inJunction(v) {
    let from = 0;
    for (const l of v.route) {
      if (from >= v.s) return false;
      if (l.controlled && held.get(l)?.has(v)) return true;
      from += l.len;
    }
    return false;
  }

  /**
   * Metres by which v stands too far forward before a turn that starts at `at` on its way, while somebody else drives through the junction:
   * it has lost its turn beyond the line, or the other one does not get round it where it stands.
   */
  function tooFar(v, turn, at) {
    const by = v.s - (at - STOP_BACK - v.room);
    if (by <= 0.1 && !v.room) return 0; // as nearly always
    if (net.conflicts(turn).some((o) => held.get(o)?.size)) return by;
    return (v.room = 0);
  }

  /** For everybody with a line past parked rides: where on it somebody from the other side would be met, in the order of the way. */
  function meetings() {
    const lined = vehicles.filter((v) => v.line);
    if (guest.car?.line) lined.push(guest.car);
    for (const v of lined) v.meets.length = 0;
    const fresh = []; // pairs that have not been looked at yet
    for (let i = 0; i < lined.length; i++) for (let j = i + 1; j < lined.length; j++) {
      const [v, u] = [lined[i], lined[j]];
      for (const c of narrows.clashes(v.line, u.line)) {
        const mine = meetAt(v, c.a, u, c.b);
        const theirs = meetAt(u, c.b, v, c.a);
        if (v.s > mine.exit || u.s > theirs.exit) continue; // one of them is past it
        if (!c.settled || u === guest.car) fresh.push([v, mine, u, theirs]);
        c.settled = true;
        v.meets.push(mine);
        u.meets.push(theirs);
      }
    }
    for (const [v, mine, u, theirs] of fresh) {
      if (u === guest.car) giveUp(v, mine);
      else settle(v, mine, u, theirs);
    }
    for (const v of lined) if (v !== guest.car) {
      v.meets.sort((a, b) => a.stop - b.stop);
      // Whoever stands before the place, held up by something else, gives the right back like a reservation of a junction.
      if (v.meets.length && v.clear > v.s && stalled(v) > 2.5 && !hasGoneIn(v)) v.clear = -Infinity;
      const open = v.meets.find((m) => m.exit > v.clear + 1e-6);
      v.halt = open ? open.stop : Infinity;
      // Caught inside while the other one has the right to come through: out again.
      if (open && v.s > open.stop + 0.3 && v.speed < 0.1 && v.retreat <= 0 && busy(open)) [v.retreat, v.pinned] = [v.s - open.stop, true];
    }
    for (const v of vehicles) if (!v.line) {
      v.meets.length = 0;
      v.halt = Infinity;
    }
  }

  /** A place on the way of v where it would meet u: where v stops before it and is out of it, and between which points of its own way u is in it. */
  const meetAt = (v, [from, to], u, [into, out]) => ({ other: u, stop: v.line.s0 + from - BEFORE, exit: v.line.s0 + to + narrows.STEP, into: u.line.s0 + into, out: u.line.s0 + out });

  /** Is v on a junction already, or where it was let in beside parked rides? */
  const hasGoneIn = (v) => v.meets.some((m) => m.exit <= v.clear + 1e-6 && goesIn(v, m)) || [...held.values()].some((set) => set.has(v));

  /** Has v been let through beside parked rides where it meets u? */
  const goesFirst = (v, u) => v.meets.some((m) => m.other === u && v.clear >= m.exit - 1e-6);

  /** Has the other one the right to be in this place, or is it there? */
  const busy = ({ other, into, out }) => other.s <= out && (other.clear > into || other.s >= into);

  /** Can v no longer stop before this place? Who waits right in front of it is not in it yet, even if a new line puts the stop a little further back. */
  const goesIn = (v, m) => v.s + (v.speed * v.speed) / (2 * v.spec.b) > m.stop + 0.9 * BEFORE;

  /** v may go on through this place, unless somebody else has the right to one that it would come through on the way. */
  function letOn(v, { other, exit }) {
    if (!v.meets.some((m) => m.other !== other && m.stop < exit && m.exit > v.clear + 1e-6 && busy(m))) v.clear = Math.max(v.clear, exit);
  }

  /** The player's vehicle comes: whoever can still stop loses the right to go through, the others hurry out. */
  function giveUp(v, mine) {
    if (goesIn(v, mine)) letOn(v, mine);
    else if (busy(mine) && v.clear > mine.stop) v.clear = -Infinity;
  }

  /** The first look at two who will meet: who can no longer stop before the place, or has been let into it, keeps the right to go through; of two such the one further in. */
  function settle(v, mine, u, theirs) {
    const [a, b] = [[v, mine], [u, theirs]].map(([o, m]) => (o.clear > m.stop || goesIn(o, m) ? o.s - m.stop : -Infinity));
    if (a > b) letOn(v, mine);
    else if (b > -Infinity) letOn(u, theirs);
    if (a > b && u.clear > theirs.stop) u.clear = -Infinity;
    if (b >= a && b > -Infinity && v.clear > mine.stop) v.clear = -Infinity;
  }

  /** The next thing ahead that v may not enter unasked: a turn of a junction, or a place beside parked rides where somebody would be met. */
  function nextGate(v) {
    const meet = v.halt < Infinity ? v.meets.find((m) => m.stop === v.halt) : null;
    let from = 0;
    for (let index = 0; index < v.route.length; index++) {
      const lane = v.route[index];
      if (from - v.s > 25) break;
      if (lane.controlled && from + 0.3 > v.s && !held.get(lane)?.has(v)) return { turn: lane, lane, index, at: from };
      if (meet && meet.stop < from + lane.len - (v.route[index + 1]?.controlled ? STOP_BACK : 0)) return { lane, index, at: meet.stop, meet };
      from += lane.len;
    }
    return null;
  }

  /**
   * The player's vehicle asks for no junction. When it has stood in front of one for some seconds, the traffic that would cross its
   * way is held back for a while; those are the turns that conflict with any it could take.
   */
  function letGuestIn(player, dt) {
    const g = guest.riding ? player : null;
    guest.still = g && Math.abs(g.speed ?? 0) < 0.3 ? guest.still + dt : 0;
    guestTurns.clear();
    if (guest.still < GRANT_WAIT || guest.still % 30 > 20) return; // it may just be parked: the others get their turn in between
    const [dx, dz] = [-Math.sin(g.yaw ?? 0), -Math.cos(g.yaw ?? 0)];
    for (const lane of net.lanes) {
      if (!lane.links?.some((o) => o.controlled)) continue;
      const end = lane.pts.at(-1);
      const [ox, oz] = [end[0] - g.x, end[1] - g.z];
      if (ox * ox + oz * oz > 36) continue;
      trackAt(lane, lane.len, p);
      if (p.dx * dx + p.dz * dz < 0.7 || Math.abs(ox * p.dz - oz * p.dx) > lane.width / 2 || ox * p.dx + oz * p.dz < -1) continue;
      for (const turn of lane.links) for (const o of net.conflicts(turn)) if (o.from !== lane) guestTurns.set(o, 'strict');
    }
  }

  /**
   * Does somebody without a reservation stand between v and the junction? The junction must not go to the second in the queue: it
   * could not use it, and where one vehicle at a time takes the corner the first would be refused because of it, again and again.
   */
  function queuesBehind(v, { turn, index, at, meet }) {
    if (meet) {
      // The same before a place beside parked rides: those in front go in first.
      let from = 0;
      for (let k = 0; k <= index; k++) {
        for (const [u, rear] of onLane.get(v.route[k]) ?? []) if (u !== v && u.halt < Infinity && from + rear + u.len > v.s + 0.4 && from + rear < at + 1 && Math.abs(u.lat - v.lat) < u.half + v.half) return true;
        from += v.route[k].len;
      }
      return false;
    }
    const lane = v.route[index - 1];
    for (const [u, rear] of onLane.get(lane) ?? []) {
      if (u === v || stranded(u) || rear + u.len < lane.len - (at - v.s) + 0.4) continue;
      const own = u.route[u.route.indexOf(lane) + 1];
      if (!own?.controlled || held.get(own)?.has(u)) continue;
      if (turn.sharp || own.sharp || Math.abs(u.lat - v.lat) < u.half + v.half) return true;
    }
    return false;
  }

  /** How far the rear of u is past the start of a turn on its route. */
  function rearBeyond(u, turn) {
    let start = 0;
    for (const l of u.route) {
      if (l === turn) break;
      start += l.len;
    }
    return u.s - u.len - start;
  }

  /**
   * All that v has to be given at once so that it can drive on from `gate` to a place where it stands in nobody's way: turns, and places beside
   * parked rides. room = there is such a place, and nobody else will stand in it. until = where the front has to get for that.
   */
  function wayThrough(v, gate) {
    const way = { turns: [], meets: [], until: gate.meet ? gate.at + 1e-3 : 0, room: true };
    let from = 0;
    for (let k = 0; k < v.route.length; k++) {
      const l = v.route[k];
      const end = from + l.len;
      if (k >= gate.index && l.controlled) {
        way.turns.push(l);
        way.until = end + v.len + 0.8;
      } else if (k >= gate.index && l.kind === 'lane') {
        // Is there room to stand clear of the junction on the far side, and where it has to stop for the next one?
        const stand = end - (v.route[k + 1]?.controlled ? STOP_BACK : 0);
        takeMeets(v, way, 0);
        if (lastRear(v, l, from) < way.until + GAP) way.room = false;
        let others = 0;
        for (const t of way.turns.slice(-1)) for (const [o, set] of held) if (o.links?.[0] === t.links?.[0]) for (const u of set) if (u !== v) others += u.len + 0.8;
        takeMeets(v, way, others);
        if (way.until + others <= stand) break;
        if (way.until <= stand) way.room = false;
      }
      from = end;
    }
    if (way.until > v.closed) way.room = false;
    return way;
  }

  /** How far v may still drive before it has to wait for a junction, or for somebody it would meet beside parked rides. */
  function openWay(v) {
    let from = 0;
    for (const l of v.route) {
      if (l.controlled && from + 0.3 > v.s && !held.get(l)?.has(v)) return Math.min(from - STOP_BACK, v.halt, v.closed) - v.s;
      from += l.len;
      if (from - v.s > 25) break;
    }
    return Math.min(v.halt, v.closed) - v.s;
  }

  /**
   * Where the tail of the last vehicle ahead of v on a lane will be when all of them have driven up as far as they may. Whoever stands stays
   * where it is, often beside another one; whoever drives is taken to end up behind those before it.
   */
  function lastRear(v, lane, from) {
    let last = Infinity;
    const ahead = (onLane.get(lane) ?? []).filter(([u, rear]) => u !== v && from + rear + u.len > v.s).sort((a, b) => b[1] + b[0].len - a[1] - a[0].len);
    for (const [u, rear] of ahead) {
      const tail = from + rear;
      last = Math.min(last, u.speed < 1.5 ? tail : Math.max(tail, Math.min(tail + openWay(u), last - GAP - u.len)));
    }
    return last;
  }

  /** Adds the places in which v would have to stand, or before which there is no room for it once `others` have lined up there. */
  function takeMeets(v, way, others) {
    for (const m of v.meets) if (m.exit > v.clear + 1e-6 && m.stop < way.until + others && !way.meets.includes(m)) {
      way.meets.push(m);
      way.until = Math.max(way.until, m.exit);
    }
  }

  function grant(v, way) {
    v.passing = false;
    if (!way.room) return false;
    for (const l of way.turns) {
      const inside = net.conflicts(l).flatMap((o) => [...(held.get(o) ?? [])]).filter((u) => u !== v);
      if (inside.length) {
        v.passing = inside.every((u) => stalled(u) < 2);
        return false;
      }
      // A turning loop is entered by the next one when the last one is out of it: inside, two would stand nose to nose.
      if (l.reversal && [...(held.get(l) ?? [])].some((u) => u !== v)) return false;
      // Tight turns are taken one behind the other, not abreast.
      for (const o of l.from.links) for (const u of held.get(o) ?? []) if (u !== v && (l.sharp || o.sharp) && rearBeyond(u, o) < 0.5) return false;
    }
    const inside = way.meets.filter(busy);
    if (inside.length) {
      v.passing = inside.every((m) => stalled(m.other) < 2);
      return false;
    }
    for (const l of way.turns) {
      if (!held.has(l)) held.set(l, new Set());
      held.get(l).add(v);
    }
    v.asked = -1;
    v.waiting = 0;
    v.room = 0;
    v.granted = clock;
    v.clear = way.until;
    return true;
  }

  // ---- step --------------------------------------------------------------------------------------------------

  function step(dt, env = {}) {
    const player = env.player ?? null;
    const focus = env.focus ?? (player ? [player.x, player.z] : [0, 0]);
    const jumped = !lastFocus || Math.hypot(focus[0] - lastFocus[0], focus[1] - lastFocus[1]) > 80;
    lastFocus = [focus[0], focus[1]];
    if (jumped) {
      // First step or a load: nobody has seen anything yet, so the street may be filled right up to the player.
      vehicles.length = 0;
      held.clear();
      dirty = true;
    }

    guest.riding = Boolean(player?.mode && player.mode !== 'foot');
    if (dt > 0) {
      const yaw = player?.yaw ?? null;
      const turn = yaw === null || guest.yaw === null || jumped ? 0 : wrapAngle(yaw - guest.yaw) / dt;
      guest.turn += (Math.max(-1.5, Math.min(1.5, turn)) - guest.turn) * Math.min(1, 6 * dt);
      guest.yaw = yaw;
    }

    solid.length = 0;
    if (guest.riding) solid.push({ x: player.x, z: player.z, yaw: player.yaw ?? 0, size: player.size ?? [1, 1.7, 2.2] });
    for (const o of env.obstacles ?? []) if (o.size) solid.push(o.yaw === undefined ? { ...o, yaw: 0 } : o);
    const parked = guest.riding && guest.still >= GRANT_WAIT ? { id: 'player', ...solid[0] } : null; // the player sits in it, but it has stood here for a while
    if (jumped || tick % 6 === 0) {
      const changed = narrows.update(parked ? [...(env.obstacles ?? []), parked] : env.obstacles ?? [], tick, jumped);
      if (changed) {
        for (const [key, where] of shut) if (changed.has(where)) shut.delete(key);
        for (const [key, route] of known) if (route.some((l) => changed.has(l))) known.delete(key);
        for (let i = todo.length - 1; i >= 0; i--) if (todo[i].route.some((l) => changed.has(l))) todo.splice(i, 1);
        for (const v of vehicles) if (v.route.some((l) => changed.has(l))) {
          v.stale = true;
          if (v.line) v.line.valid = false;
        }
        if (guest.car) guest.car.stale = true;
      }
      followGuest(player);
    }
    narrows.lookAhead();
    // What drivers see is at most one step old; the bodies in move() are exact.
    if (jumped || tick % 2 === 0) {
      grid.clear();
      for (const v of vehicles) addDiscs(v);
      for (const h of env.people ?? []) {
        if (h.riding) continue;
        grid.add({ x: h.x, z: h.z, r: h.radius ?? 0.26, vx: h.vx ?? 0, vz: h.vz ?? 0, kind: 'person', owner: h, wants: h.wants ?? null });
      }
      for (const d of outsideDiscs(env)) {
        if (d.kind === 'player' && guest.riding) {
          // The front of a turning vehicle swings sideways, which its speed alone does not tell.
          d.vx += guest.turn * (d.z - player.z);
          d.vz -= guest.turn * (d.x - player.x);
        }
        d.ride = d.kind === 'player' ? Boolean(parked && narrows.known(parked)) : narrows.known(d.owner);
        grid.add(d);
      }
    }

    if (jumped || tick % 20 === 0) {
      const want = populate(env, focus);
      if (jumped) for (let i = 0; i < want * 12 && vehicles.length < want; i++) trySpawn(env, focus, 9);
      else for (let i = 0; i < 4 && vehicles.length < want; i++) trySpawn(env, focus, NEAR);
    }

    for (const v of vehicles) if (v.line && v.s > v.line.s0 + v.line.end) [v.line, v.stale] = [null, true];
    let laid = 0; // lines looked for in this step: it takes some milliseconds
    for (const v of vehicles) if (v.stale && v.retreat <= 0 && (jumped || laid < 1)) {
      lay(v);
      laid++;
    }
    while (todo.length && (jumped || (tick % 5 === 0 && laid++ < 1))) askNext(); // no hurry, those who ask are still far off
    // Nobody sets out on a street that he cannot get through.
    if (jumped) for (const v of [...vehicles]) if (v.closed < Infinity) remove(v);
    if (jumped || tick % 30 === 0) letGuestIn(player, 30 * dt);
    if (jumped || tick % 2 === 0) junctions(dt); // 30 times a second is often enough for right of way
    for (const v of vehicles) decide(v, env, dt);
    for (const v of vehicles) {
      const speed = Math.max(0, v.speed + v.acc * dt);
      let ds = ((v.speed + speed) / 2) * dt;
      if (ds > v.hardGap - 0.06) {
        ds = Math.max(0, v.hardGap - 0.06);
        v.speed = Math.min(speed, ds / dt);
      } else v.speed = speed;
      if (v.speed < 0.03 && v.acc <= 0.05) {
        v.speed = 0;
        ds = 0;
      }
      v.hardGap -= ds;
      v.still = v.speed < 0.1 ? v.still + dt : 0;
      if (v.retreat > 0 && v.speed === 0) {
        if (backUp(v, BACK_SPEED * dt)) ds = -BACK_SPEED * dt;
        v.retreat -= BACK_SPEED * dt;
        if (v.retreat <= 0) {
          if (v.pinned) v.free = 12; // seconds in which the other half may be used right up to the junction
          else v.pause = 6; // time for the other one to come past
          v.pinned = false;
          v.stale = true; // from here there may be a better line
        }
      } else if ((v.backing || v.ahead > 0.1) && v.speed === 0 && backUp(v, 0.35 * dt)) {
        ds = -0.35 * dt;
        v.hardGap += 0.35 * dt;
        v.backed += 0.35 * dt;
      }
      if (v.speed > 0.5) v.backed = 0;
      // A rider who is stuck puts the feet down and walks the machine sideways.
      const line = onLine(v);
      const side = Math.max(Math.min(1, 0.7 * v.speed) * dt, v.spec.lean && v.still > 1 ? 0.25 * dt : 0, v.backing || ds < 0 ? 0.3 * dt : 0, line ? Math.abs(ds) : 0);
      const goal = line ? narrows.latAt(line, v.s + ds - line.s0) : v.latGoal;
      move(v, ds, v.wedged > EASING && !line ? 0 : Math.max(-side, Math.min(side, goal - v.lat)), dt);
      note(v);
      seat(v);
      extend(v);
    }

    if (dirty) {
      entities.length = 0;
      for (const v of vehicles) {
        entities.push(v.entity);
        for (const o of v.occupants) entities.push(o.entity);
      }
      dirty = false;
    }
    tick++;
    clock += dt;
  }

  return { step, entities, vehicles, stats, report: net.report, net, held, get count() { return vehicles.length; } };
}

/** World pose of a person on a seat: the seat point goes through yaw, pitch and roll of the vehicle (T * Ry * Rx * Rz). */
export function seatPose(vehicle, occupant, rig) {
  const { entity: o, seat } = occupant;
  const [sx, sy, sz] = seat.pos;
  const [cr, sr] = [Math.cos(vehicle.roll), Math.sin(vehicle.roll)];
  const [cp, sp] = [Math.cos(vehicle.pitch), Math.sin(vehicle.pitch)];
  const [cy, sn] = [Math.cos(vehicle.yaw), Math.sin(vehicle.yaw)];
  const x1 = sx * cr - sy * sr;
  const y1 = sx * sr + sy * cr;
  const y2 = y1 * cp - sz * sp;
  const z2 = y1 * sp + sz * cp;
  o.x = vehicle.x + x1 * cy + z2 * sn;
  o.y = vehicle.y + y2;
  o.z = vehicle.z - x1 * sn + z2 * cy;
  o.yaw = wrapAngle(vehicle.yaw + (seat.yaw ?? 0));
  o.pitch = vehicle.pitch;
  o.roll = vehicle.roll;
  o.speed = vehicle.speed;
  // A pedalling rider turns with the crank.
  o.phase = rig.crankRatio && o.clip.startsWith('cycle') ? ((vehicle.wheel * rig.crankRatio) / (2 * Math.PI)) % 1 : 0;
}
