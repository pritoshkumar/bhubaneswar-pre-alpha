// Crowd: people who walk along the streets, keep left, step round each other, wait for a gap before they cross, and stand and
// talk at shop fronts and gates. Nobody runs. Headless and deterministic.
import { closestOnRing, contains } from '../shared/poly.js';
import { hash32, makeRng } from '../shared/rng.js';
import { WALKERS_PER_KM, walkerLevel } from '../traffic/demand.js';
import { trackAt, wrapAngle, yawOf } from '../traffic/paths.js';
import { boxDiscs, DiscGrid, lookAlong, makeSamples, outsideDiscs } from '../traffic/space.js';
import { company, person } from './appearance.js';
import { bodies } from './bodies.js';
import { createWalkNet, precinctIds } from './walknet.js';

const NEAR = 65;
const FAR = 130;
const GONE = 155;
const RADIUS = 0.25;
const SKIN = 0.06; // metres kept between a person and the outline of a vehicle
const NARROW = 6; // metres of street width below which walkers make way for vehicles
const TOP = 1.4; // contract walking speed; nobody in the crowd exceeds it
const SEAT = 0.45; // metres; height of a seat whose owner gives no y (the clip 'sit' has its origin on the seat)
const ASKED = 2; // seconds a vehicle stands before somebody who lingers right in front of it walks on
const YIELD = 2; // seconds somebody who walks stands nose to nose with a waiting vehicle before turning round; for anything else 6
const HELD = 1; // seconds of standing after which somebody takes any way there is: over to the far side, or past a vehicle with the shoulder turned
const RESOLVED = 6; // seconds for which it stays so; if the first step ended it, people would creep past a parked vehicle a few centimetres at a time
const IDLE_CLIPS = { stand: 5, talk: 4, squat: 6, sit: 6 }; // seconds per cycle

/**
 * `policy` of the contract is accepted and not needed: walking is legal everywhere, nobody here runs or rides, and courts are
 * opened by name. approvedPrecincts: zone ids or landmark keys whose courts may show visitors on foot (default none; the owner decides per site).
 * spots: extra places to linger, from the modules that own them: [{ x, z, yaw, clip: 'stand'|'talk'|'squat'|'sit', y? }].
 * y is the world height of what the body rests on: the ground or platform under the feet, for 'sit' the top of the seat. Places in
 * a precinct that is not approved and places in the way of vehicles are left out; report.spots says how many and why.
 */
export function createCrowd({ world, nav, seed = 1, maxPeople = 120, density = 1, approvedPrecincts = [], spots = [] }) {
  const rng = makeRng(hash32('crowd', seed));
  const approved = precinctIds(world, approvedPrecincts);
  const net = createWalkNet(world, nav, approved);
  const open = (arc) => [...arc.precincts].every((k) => approved.has(k));
  const report = { ...net.report, spots: { given: spots.length, used: 0, dropped: {} } };
  const places = [...usable(world, spots, approved, report.spots), ...lingerPlaces(world)];
  const groups = [];
  const entities = [];
  const grid = new DiscGrid();
  const samples = makeSamples(16);
  const contacts = [];
  const stats = { spawned: 0, crossings: 0, madeWay: 0, gaveUp: 0, turnedBack: 0 };
  const p = {};
  const q = {};
  const boxes = [];
  let tick = 0;
  let serial = 0;
  let lastFocus = null;
  let local = { x: Infinity, z: Infinity, arcs: [], places: [], want: 0 };
  let vehicles = [];
  const held = new Map(); // vehicle id -> seconds it has been standing

  const headcount = () => entities.length;

  // ---- walking lines -----------------------------------------------------------------------------------------

  function onPath(g, s, out) {
    let i = 0;
    let at = 0;
    while (i < g.path.length - 1 && s > at + g.path[i].len) at += g.path[i++].len;
    trackAt(g.path[i], s - at, out);
    return g.path[i];
  }

  function nextArc(g) {
    const last = g.path[g.path.length - 1];
    const { pts } = last;
    const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
    const h = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ways = net.leaving[last.b].filter((n) => n !== last.twin && open(n));
    if (!ways.length) return last.twin;
    return g.rng.weighted(ways.map((n) => {
      const [c, d] = [n.pts[0], n.pts[1]];
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
      const ahead = ((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / (h * l);
      const cross = n.kind === 'cross' ? (last.kind === 'cross' ? 0.02 : 0.3) : 1;
      return [n, cross * (0.35 + Math.max(0, 1 + ahead)) * (1 + 0.15 * n.rank)];
    }));
  }

  function extend(g) {
    let ahead = -g.s;
    for (const a of g.path) ahead += a.len;
    while (ahead < 8) {
      const n = nextArc(g);
      g.path.push(n);
      ahead += n.len;
    }
    while (g.path.length > 1 && g.s - 4 > g.path[0].len) g.s -= g.path.shift().len;
  }

  // ---- population --------------------------------------------------------------------------------------------

  function survey(focus) {
    const arcs = [];
    let want = 0;
    for (const a of net.arcs) {
      if (a.kind !== 'side' && a.kind !== 'path') continue;
      if (!open(a)) continue;
      trackAt(a, a.len / 2, p);
      if (Math.hypot(p.x - focus[0], p.z - focus[1]) - a.len / 2 > FAR) continue;
      const w = (a.len / 1000) * WALKERS_PER_KM[a.rank];
      want += w;
      arcs.push([a, w]);
    }
    local = { x: focus[0], z: focus[1], arcs, want, places: places.filter((q) => Math.hypot(q.x - focus[0], q.z - focus[1]) < FAR) };
  }

  const tooClose = (x, z, focus, env, limit) =>
    Math.hypot(x - focus[0], z - focus[1]) < limit || (env.player && Math.hypot(x - env.player.x, z - env.player.z) < limit);

  function makeMember(who, id) {
    const b = bodies[who.body];
    return {
      who,
      stride: b.clips.walk.stride * who.scale,
      level: null,
      slot: hash32(id) % 16,
      side: 0,
      entity: {
        id, body: who.body, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, vx: 0, vz: 0, steer: 0, wheel: 0, clip: 'stand', phase: (hash32(id, 'phase') % 1000) / 1000,
        scale: who.scale, tints: who.tints, radius: RADIUS, wants: null, gait: 'idle',
      },
    };
  }

  const walking = (arc, s, members) => ({
    path: [arc], s, lat: keepLeft(arc), latGoal: keepLeft(arc), speed: 0, seen: 0, pace: Math.min(...members.map((m) => m.who.pace)), look: 0, wait: 0, cleared: null, still: 0, slot: serial,
  });

  function spawnWalkers(env, focus, closest) {
    if (!local.arcs.length) return false;
    const arc = rng.weighted(local.arcs);
    const s = rng.range(0, arc.len);
    trackAt(arc, s, p);
    if (tooClose(p.x, p.z, focus, env, closest) || Math.hypot(p.x - focus[0], p.z - focus[1]) > FAR || grid.touches(p.x, p.z, 0.9, 0.3)) return false;
    const id = `ped${serial++}`;
    const own = makeRng(hash32(seed, id));
    const members = company(own, env.hour ?? 10).map((w, i) => makeMember(w, `${id}:${i}`));
    const g = { id, kind: 'walk', rng: own, members, ...walking(arc, s, members) };
    g.speed = g.pace;
    extend(g);
    settle(g, 0);
    enter(g);
    return true;
  }

  function spawnIdle(env, focus, closest) {
    const free = local.places.filter((q) => !q.taken);
    if (!free.length) return false;
    const place = rng.pick(free);
    if (tooClose(place.x, place.z, focus, env, closest) || grid.touches(place.x, place.z, 0.3, 0.1)) return false;
    const id = `ped${serial++}`;
    const own = makeRng(hash32(seed, id));
    const who = place.clip === 'squat' || place.clip === 'sit' ? person(own, own.pick(['man_shirt', 'man_lungi', 'elder_man'])) : company(own, env.hour ?? 10)[0];
    // A talker always comes with the person they talk to.
    const members = [place, ...(place.partner ? [place.partner] : [])].map((at, i) => {
      const m = makeMember(i ? person(own, own.pick(['man_shirt', 'woman_sari', 'man_lungi', 'woman_salwar'])) : who, `${id}:${i}`);
      const e = m.entity;
      e.x = at.x;
      e.z = at.z;
      e.y = at.y ?? world.groundAt(at.x, at.z).y + (place.clip === 'sit' ? SEAT : 0);
      e.yaw = at.yaw ?? 0;
      e.clip = place.clip ?? 'stand';
      return m;
    });
    place.taken = true;
    enter({ id, kind: 'idle', place, members });
    return true;
  }

  function enter(g) {
    groups.push(g);
    for (const m of g.members) {
      entities.push(m.entity);
      grid.add(discOf(m.entity, g));
    }
    stats.spawned += g.members.length;
  }

  const discOf = (e, g) => ({ x: e.x, z: e.z, r: RADIUS, vx: e.vx, vz: e.vz, kind: 'person', owner: g, wants: null });

  function populate(env, focus, closest, tries) {
    if (Math.hypot(focus[0] - local.x, focus[1] - local.z) > 20) survey(focus);
    const want = Math.min(maxPeople, Math.round(local.want * walkerLevel(env) * density));
    for (const g of [...groups]) {
      const e = g.members[0].entity;
      const d = Math.min(Math.hypot(e.x - focus[0], e.z - focus[1]), env.player ? Math.hypot(e.x - env.player.x, e.z - env.player.z) : Infinity);
      if (d > GONE || (d > NEAR + 25 && (headcount() > want + 6 || g.still > 90))) {
        if (g.place) g.place.taken = false;
        groups.splice(groups.indexOf(g), 1);
        for (const m of g.members) entities.splice(entities.indexOf(m.entity), 1);
      }
    }
    const idle = () => groups.reduce((n, g) => n + (g.kind === 'idle' ? 1 : 0), 0);
    const idleWant = Math.round(want * 0.25);
    for (let i = 0; i < tries && headcount() < want - 3; i++) {
      if (idle() < idleWant && spawnIdle(env, focus, closest)) continue;
      spawnWalkers(env, focus, closest);
    }
  }

  /** Whoever stands, talks or sits right in front of a waiting vehicle leaves and walks on. The place then stays empty. */
  function makeWay(dt) {
    const seen = new Set();
    for (const v of vehicles) {
      const id = v.id ?? 'player';
      seen.add(id);
      const time = v.speed < 0.1 ? (held.get(id) ?? 0) + dt : 0;
      held.set(id, time);
      if (time < ASKED) continue;
      const [s, c] = [Math.sin(v.yaw), Math.cos(v.yaw)];
      for (const g of groups) {
        if (g.kind !== 'idle' || !g.members.some(({ entity: e }) => {
          const [dx, dz] = [e.x - v.x, e.z - v.z];
          const ahead = -(dx * s + dz * c) - v.size[2] / 2;
          return ahead > -0.5 && ahead < 2.5 && Math.abs(dx * c - dz * s) < v.size[0] / 2 + RADIUS + 0.2;
        })) continue;
        walkOff(g);
      }
    }
    for (const id of held.keys()) if (!seen.has(id)) held.delete(id);
  }

  function walkOff(g) {
    const { x, z } = g.members[0].entity;
    let best = null;
    for (const [arc] of local.arcs) {
      let at = 0;
      for (let i = 1; i < arc.pts.length; i++) {
        const [a, b] = [arc.pts[i - 1], arc.pts[i]];
        const [ux, uz] = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(ux, uz) || 1e-6;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / (len * len)));
        const d = Math.hypot(a[0] + ux * t - x, a[1] + uz * t - z);
        if (d < (best?.d ?? 6)) best = { arc, d, s: at + len * t };
        at += len;
      }
    }
    if (!best) return;
    delete g.place;
    Object.assign(g, walking(best.arc, best.s, g.members), { kind: 'walk', rng: makeRng(hash32(seed, g.id, 'walk')) });
    for (const m of g.members) m.side = 0;
    extend(g);
    stats.madeWay++;
  }

  // ---- crossing ----------------------------------------------------------------------------------------------

  /**
   * Would walking from (x, z) along (dx, dz) at `pace` for `len` metres bring this person in front of a moving vehicle?
   * Vehicles are extrapolated straight on. Returns null or { inside } (already in the vehicle's strip).
   */
  function threat(x, z, dx, dz, len, pace, buffer) {
    for (const e of vehicles) {
      if (e.speed < 0.3) continue;
      const hx = -Math.sin(e.yaw);
      const hz = -Math.cos(e.yaw);
      const cross = hx * dz - hz * dx;
      const rx = x - e.x;
      const rz = z - e.z;
      if (Math.abs(cross) < 0.2 || rx * rx + rz * rz > 2500) continue;
      const u = (rx * hz - rz * hx) / cross; // walking distance to the middle of the vehicle's strip
      const d = (rx * dz - rz * dx) / cross; // driving distance to the walking line
      const half = e.size[0] / 2 / Math.abs(cross) + RADIUS + 0.1;
      const l = e.size[2] / 2;
      if (d + l < 0 || u + half < 0 || u - half > len) continue;
      const vIn = Math.max(0, (d - l) / e.speed) - buffer;
      const vOut = (d + l) / e.speed + 0.2;
      const wIn = Math.max(0, u - half) / pace;
      const wOut = (u + half) / pace;
      if (vIn < wOut && vOut > wIn) return { inside: u - half <= 0.05 };
    }
    return null;
  }

  // ---- moving ------------------------------------------------------------------------------------------------

  const keepLeft = (arc) => Math.min(arc.left, 0.25);

  /** Is a vehicle close, or coming towards this group? */
  function vehicleNear(g) {
    const e = g.members[0].entity;
    for (const v of vehicles) {
      const [dx, dz] = [e.x - v.x, e.z - v.z];
      const d2 = dx * dx + dz * dz;
      if (d2 > 144) continue;
      const ahead = -(dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw));
      if (ahead > -2) return true;
    }
    return false;
  }

  /** Does this group walk towards a vehicle that stands and waits for it? Whoever walks away from one is stopped by something else and must not be sent back to it. */
  function faced(g, arc, at) {
    const e = g.members[0].entity;
    trackAt(arc, at, p);
    return vehicles.some((v) => {
      if (v.speed > 0.3) return false;
      const [dx, dz] = [e.x - v.x, e.z - v.z];
      if (dx * p.dx + dz * p.dz > 0) return false;
      const [s, c] = [Math.sin(v.yaw), Math.cos(v.yaw)];
      const ahead = -(dx * s + dz * c) - v.size[2] / 2;
      return ahead > -0.5 && ahead < 2.5 && Math.abs(dx * c - dz * s) < v.size[0] / 2 + RADIUS + 0.2;
    });
  }

  function decide(g, dt) {
    let i = 0;
    let at = 0;
    while (i < g.path.length - 1 && g.s > at + g.path[i].len) at += g.path[i++].len;
    const arc = g.path[i];
    const toEnd = at + arc.len - g.s;
    let want = arc.precincts.size ? Math.min(g.pace, 1.1) : g.pace;
    let wants = null;
    if (g.still > YIELD && (!g.shuffle || g.still > 12) && g.still > (faced(g, arc, g.s - at) ? YIELD : 6)) {
      // No way past: turn round and go back the way we came.
      g.path = [arc.twin];
      g.s = Math.max(0, arc.len - (g.s - at));
      g.lat = Math.max(-arc.left, Math.min(arc.right, -g.lat));
      g.latGoal = g.lat;
      g.still = 0;
      g.look = 0;
      g.want = 0;
      g.wants = null;
      g.cleared = null;
      extend(g);
      stats.turnedBack++;
      return;
    }

    const next = g.path[i + 1];
    if (arc.kind === 'cross' && arc.traffic) {
      // On the carriageway: hurry out of a vehicle's strip, never step into one.
      trackAt(arc, g.s - at, p);
      want = Math.min(TOP, g.pace * 1.15);
      const t = threat(p.x, p.z, p.dx, p.dz, toEnd, want, 0.35);
      if (t) want = t.inside ? TOP : 0;
    } else if (next?.kind === 'cross' && next.traffic && g.cleared !== next && toEnd < 0.55) {
      trackAt(next, 0, p);
      const tail = Math.min(1.8, 0.9 * (g.members.length - 1));
      const buffer = Math.max(0.6, 1.8 - 0.06 * g.wait); // people settle for smaller gaps the longer they wait
      if (threat(p.x, p.z, p.dx, p.dz, next.len + tail, Math.min(TOP, g.pace * 1.15), buffer)) {
        want = 0;
        g.wait += dt;
        wants = { dx: p.dx, dz: p.dz, len: next.len, waited: g.wait };
        if (g.wait > 40) {
          // Give up and walk on along this side.
          g.path.length = i + 1;
          g.path.push(net.leaving[arc.b].find((n) => n.kind !== 'cross' && n !== arc.twin && open(n)) ?? arc.twin);
          g.wait = 0;
          stats.gaveUp++;
        }
      } else {
        g.cleared = next;
        g.wait = 0;
        stats.crossings++;
      }
    }
    g.wants = wants;
    g.resolved = g.still > HELD ? RESOLVED : Math.max(0, (g.resolved ?? 0) - dt);

    if (g.look-- <= 0) {
      const step = 0.5;
      let n = 0;
      let k = 0;
      let base = 0;
      for (let s = -0.5; s <= 3.5; s += step) {
        const abs = g.s + s;
        while (k < g.path.length - 1 && abs > base + g.path[k].len) base += g.path[k++].len;
        trackAt(g.path[k], abs - base, p);
        samples.x[n] = p.x;
        samples.z[n] = p.z;
        samples.dx[n] = p.dx;
        samples.dz[n] = p.dz;
        samples.s[n++] = s;
      }
      samples.n = n;
      lookAlong(grid, samples, g, RADIUS + 1, contacts);
      const left = arc.left;
      const right = -arc.right;
      // A vehicle that wants to pass in a lane: to the edge of the street, one behind the other.
      // Not while somebody comes the other way on the same edge: both would hold the same line and stand.
      const meeting = contacts.some((c) => c.kind === 'person' && c.a > -0.3 && c.va < 0.1);
      const pressed = !meeting && arc.kind === 'side' && arc.link.street.width < NARROW && vehicleNear(g);
      const pref = pressed ? (arc.left <= arc.right ? left : right) : keepLeft(arc);
      const pull = pressed ? 0.8 : 0.25;
      const care = g.resolved > 0 ? 0.2 : 1; // what a way to the side counts
      const squeeze = g.still > 2.5; // after a moment two people edge past each other
      // The way sideways has to be free as well: nobody gets to the other edge through the vehicle that stands beside them.
      // (c.a is its near edge, c.a + c.r its middle: what stands in front of somebody does not close the way to the side.)
      const shut = (lat) => contacts.some((c) => c.kind !== 'person' && Math.abs(c.a + c.r) < c.r + RADIUS && (c.lat - g.lat) * (c.lat - lat) < 0);
      const speedAt = (lat, spare) => {
        let v = TOP;
        for (const c of contacts) {
          const body = c.kind === 'person' || c.kind === 'player';
          if (squeeze && c.kind === 'person') continue;
          const reach = RADIUS + c.r + (body ? 0.05 : g.resolved > 0 ? -0.05 : 0.12) - spare; // held up: turn the shoulder and slip past
          if (c.a + c.r < 0 || Math.abs(c.lat - lat) > reach) continue; // its middle is already behind us, or it is beside the way
          v = Math.min(v, Math.max(0, (c.a - RADIUS - 0.12) / 0.9 + Math.max(0, c.va)));
        }
        return v;
      };
      let best = -Infinity;
      let free = 0;
      for (const lat of [pref, Math.max(right, Math.min(left, g.lat)), left, right, (left + right) / 2, Math.min(left, g.lat + 0.3), Math.max(right, g.lat - 0.3)]) {
        if (shut(lat)) continue;
        const v = speedAt(lat, 0);
        const score = Math.min(v, g.pace) - care * (pull * Math.abs(lat - pref) + 0.3 * Math.abs(lat - g.latGoal));
        if (score > best + 1e-9) {
          best = score;
          g.latGoal = lat;
          free = v;
        }
      }
      // On the way to the free strip the body still fills the old one.
      g.seen = Math.min(free, speedAt(g.lat, 0.08));
      // A companion walks at our right hand only while nothing is there or coming.
      g.beside = !pressed && !contacts.some((c) => c.a < 3 && c.end > -0.6 && Math.abs(c.lat - (g.lat - 0.62)) < RADIUS + c.r + 0.12);
      g.look = g.looked ? 3 : g.slot % 4; // the first glance of everybody falls on one step; spread the next ones
      g.looked = true;
    }
    // Close to a body one can always shuffle sideways past it.
    if (g.seen < 0.15 && Math.abs(g.latGoal - g.lat) > 0.05) g.shuffle = true;
    else g.shuffle = false;
    g.want = Math.min(want, g.seen);
  }

  function settle(g, dt) {
    const room = onPath(g, g.s, p);
    g.members.forEach((m, i) => {
      // Companions walk beside the first person where there is room and fall in behind where there is not.
      const beside = g.beside !== false && room.kind !== 'corner' && room.kind !== 'cross' && room.left + room.right > 0.55 + 0.45 * (i % 2 ? 0 : 1) && i < 2 ? 1 : 0;
      m.side += ((i ? beside : 0) - m.side) * Math.min(1, dt ? dt * 2.5 : 1);
      const back = i ? 0.95 * i * (1 - m.side) + 0.12 * m.side : 0;
      const arc = onPath(g, g.s - back, p);
      const wantLat = g.lat - (i ? 0.62 * m.side : 0);
      const lat = Math.max(-arc.right, Math.min(arc.left, wantLat));
      m.lat = m.lat === undefined || !dt ? lat : m.lat + Math.max(-0.7 * dt, Math.min(0.7 * dt, lat - m.lat));
      const x = p.x + p.dz * m.lat;
      const z = p.z - p.dx * m.lat;
      pose(m, x, z, p.dx, p.dz, dt);
    });
    g.members[0].entity.wants = g.wants ?? null;
  }

  /** Last resort: nobody steps into a vehicle. A target inside one slides to its nearest face. Result in q. */
  function outsideVehicles(x, z) {
    q.x = x;
    q.z = z;
    for (const b of boxes) {
      const ox = q.x - b.x;
      const oz = q.z - b.z;
      if (ox * ox + oz * oz > b.reach) continue;
      const side = ox * b.cos - oz * b.sin;
      const fore = ox * b.sin + oz * b.cos;
      const outSide = b.w - Math.abs(side);
      const outFore = b.l - Math.abs(fore);
      if (outSide <= 0 || outFore <= 0) continue;
      const move = Math.min(outSide, outFore);
      const [ax, az, sign] = outSide < outFore ? [b.cos, -b.sin, Math.sign(side) || 1] : [b.sin, b.cos, Math.sign(fore) || 1];
      q.x += ax * move * sign;
      q.z += az * move * sign;
    }
    return q;
  }

  /** A wall stops everybody: a point inside a building outline moves to just outside its nearest wall. Null when that fails. */
  function outsideWalls(x, z) {
    let moved = false;
    for (let round = 0; round < 3; round++) {
      const b = world.query('buildings', x, z, x, z).find((o) => contains(o.ring, x, z));
      if (!b) return { x, z, moved };
      const c = closestOnRing(b.ring, x, z);
      const k = c.d > 1e-6 ? (c.d + 0.04) / c.d : 0;
      x += (c.x - x) * k;
      z += (c.z - z) * k;
      moved = true;
    }
    return null;
  }

  function pose(m, x, z, dx, dz, dt) {
    const e = m.entity;
    const onLine = { x, z };
    ({ x, z } = outsideVehicles(x, z));
    if (dt > 0) {
      // Positions are continuous except at sharp corners of the walking line; ease those out.
      const reach = 1.8 * dt;
      const jx = x - e.x;
      const jz = z - e.z;
      const j = Math.hypot(jx, jz);
      const k = j > reach ? reach / j : 1;
      // Checked again after easing: otherwise the way from one face to the opposite one leads through the vehicle.
      let { x: nx, z: nz } = outsideVehicles(e.x + jx * k, e.z + jz * k);
      // The walking lines are clear of buildings; only a step beside them can meet a wall.
      if (Math.abs(nx - onLine.x) + Math.abs(nz - onLine.z) > 0.005) {
        const free = outsideWalls(nx, nz);
        const caught = free?.moved && outsideVehicles(free.x, free.z);
        if (!free || (caught && Math.hypot(caught.x - free.x, caught.z - free.z) > 0.01)) [nx, nz] = [e.x, e.z]; // between a wall and a vehicle: stand
        else [nx, nz] = [free.x, free.z];
      }
      m.lag = Math.hypot(x - nx, z - nz);
      e.vx = (nx - e.x) / dt;
      e.vz = (nz - e.z) / dt;
      e.x = nx;
      e.z = nz;
    } else {
      e.x = x;
      e.z = z;
      e.yaw = yawOf(dx, dz);
    }
    e.speed = Math.hypot(e.vx, e.vz);
    const heading = e.speed > 0.25 ? yawOf(e.vx, e.vz) : e.wants ? yawOf(e.wants.dx, e.wants.dz) : e.yaw;
    e.yaw = wrapAngle(e.yaw + Math.max(-4 * dt, Math.min(4 * dt, wrapAngle(heading - e.yaw))));
    if (m.level === null || (tick + m.slot) % 16 === 0) m.goal = world.groundAt(e.x, e.z).y - world.terrainAt(e.x, e.z);
    m.level = m.level === null ? m.goal : m.level + (m.goal - m.level) * Math.min(1, dt * 10);
    e.y = world.terrainAt(e.x, e.z) + m.level;
    if (e.speed > 0.12) {
      if (e.clip !== 'walk') e.phase = 0;
      e.clip = 'walk';
      e.gait = 'walk';
      e.phase = (e.phase + (e.speed * dt) / m.stride) % 1; // the stride fits the ground covered, so feet do not slide
    } else {
      if (e.clip === 'walk') e.phase = 0;
      e.clip = 'stand';
      e.gait = 'idle';
      e.phase = (e.phase + dt / IDLE_CLIPS.stand) % 1;
    }
  }

  // ---- step --------------------------------------------------------------------------------------------------

  function step(dt, env = {}) {
    boxes.length = 0;
    for (const list of [env.vehicles ?? [], env.obstacles ?? []]) for (const v of list) {
      if (!v.size) continue;
      const w = v.size[0] / 2 + SKIN;
      const l = v.size[2] / 2 + SKIN;
      boxes.push({ x: v.x, z: v.z, sin: Math.sin(v.yaw ?? 0), cos: Math.cos(v.yaw ?? 0), w, l, reach: w * w + l * l });
    }
    const player = env.player ?? null;
    const focus = env.focus ?? (player ? [player.x, player.z] : [0, 0]);
    const jumped = !lastFocus || Math.hypot(focus[0] - lastFocus[0], focus[1] - lastFocus[1]) > 80;
    lastFocus = [focus[0], focus[1]];
    if (jumped) {
      for (const q of places) q.taken = false;
      groups.length = 0;
      entities.length = 0;
    }
    vehicles = (env.vehicles ?? []).filter((v) => v.rig);
    if (player && player.mode && player.mode !== 'foot') vehicles.push({ x: player.x, z: player.z, yaw: player.yaw ?? 0, speed: Math.abs(player.speed ?? 0), size: player.size ?? [1, 1.7, 2.2] });

    // What people see is at most one step old; what they may not touch (boxes) is exact.
    if (jumped || tick % 2 === 0) {
      grid.clear();
      for (const g of groups) for (const m of g.members) grid.add(discOf(m.entity, g));
      const discs = outsideDiscs(env);
      for (const v of vehicles) if (v.rig) boxDiscs(discs, v.x, v.z, v.yaw, v.size[0], v.size[2], { vx: v.vx, vz: v.vz, kind: 'vehicle', owner: v, wants: null });
      for (const d of discs) grid.add(d);
    }

    if (jumped) populate(env, focus, 6, 1500);
    else if (tick % 20 === 10) populate(env, focus, NEAR, 4);

    if (tick % 30 === 15) makeWay(30 * dt);
    for (const g of groups) {
      if (g.kind === 'idle') {
        for (const { entity: e } of g.members) e.phase = (e.phase + dt / (IDLE_CLIPS[e.clip] ?? 5)) % 1;
        continue;
      }
      decide(g, dt);
    }
    for (const g of groups) {
      if (g.kind === 'idle') continue;
      g.speed += Math.max(-3 * dt, Math.min(1.2 * dt, g.want - g.speed));
      // Held up by a vehicle's side: the point on the path waits for the body.
      if (g.speed < 0.02 || g.members[0].lag > 0.5) g.speed = 0;
      g.still = g.speed < 0.1 && !g.wants ? g.still + dt : Math.max(0, g.still - 2 * dt);
      const side = (g.shuffle ? 0.4 : Math.min(0.6, 0.7 * g.speed)) * dt;
      g.lat += Math.max(-side, Math.min(side, g.latGoal - g.lat));
      g.s += g.speed * dt;
      extend(g);
      settle(g, dt);
    }
    tick++;
  }

  return { step, entities, groups, stats, report, net, get count() { return entities.length; } };
}

/** The given places people may use, as own copies: `taken` must not leak into another session. */
function usable(world, spots, approved, report) {
  const closed = (x, z) => world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct' && !approved.has(q.id));
  const inTheWay = (x, z) => {
    const street = world.nearestStreet(x, z, { maxDist: 12 });
    return street?.edge.modes && Object.entries(street.edge.modes).some(([m, on]) => on && m !== 'foot') && street.d < street.edge.width / 2 - 0.6;
  };
  return spots.flatMap((s) => {
    const bodies = s.partner ? [s, s.partner] : [s];
    const why = !bodies.every((b) => [b.x, b.z, b.yaw ?? 0, b.y ?? 0].every(Number.isFinite)) || !(s.clip === undefined || s.clip in IDLE_CLIPS) ? 'not a place'
      : bodies.some((b) => closed(b.x, b.z)) ? 'closed precinct'
      : bodies.some((b) => inTheWay(b.x, b.z)) ? 'in the way of vehicles'
      : null;
    if (why) {
      report.dropped[why] = (report.dropped[why] ?? 0) + 1;
      return [];
    }
    report.used++;
    return [{ ...s, clip: s.clip ?? 'stand', taken: false }];
  });
}

/** Shop fronts and the outside of gates, as places to stand; off the traffic strip and never inside a building or precinct. */
function lingerPlaces(world) {
  const out = [];
  const bad = (x, z) =>
    !world.inCoverage(x, z) || world.waterAt(x, z) || world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct') ||
    world.query('buildings', x - 0.3, z - 0.3, x + 0.3, z + 0.3).some((b) => contains(b.ring, x, z) || closestOnRing(b.ring, x, z).d < 0.3);
  const onWay = (x, z) => {
    const s = world.nearestStreet(x, z, { maxDist: 12 });
    return s && s.d < s.edge.width / 2 - 0.35;
  };
  const push = (x, z, yaw, clip, partner) => {
    if ([[x, z], ...(partner ? [[partner.x, partner.z]] : [])].some(([a, b]) => bad(a, b) || onWay(a, b))) return;
    out.push({ x, z, yaw, clip, ...(partner && { partner }) });
  };
  for (const b of world.buildings) {
    if (b.backdrop || b.landmark || (b.use !== 'shop' && b.use !== 'mixed')) continue;
    const front = b.fronts.find((f) => f.main);
    if (!front || front.len < 2) continue;
    const r = makeRng(hash32(b.seed, 'linger'));
    if (!r.chance(0.6)) continue;
    const a = b.ring[front.i];
    const c = b.ring[(front.i + 1) % b.ring.length];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const u = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
    const n = [-u[1], u[0]]; // outwards from a counter-clockwise ring
    const at = r.range(0.8, Math.max(0.9, l - 0.8));
    const [x, z] = [a[0] + u[0] * at + n[0] * 0.75, a[1] + u[1] * at + n[1] * 0.75];
    if (r.chance(0.45) && l > 3) {
      // two people talking, facing each other along the front
      push(x - u[0] * 0.42, z - u[1] * 0.42, yawOf(u[0], u[1]), 'talk', { x: x + u[0] * 0.42, z: z + u[1] * 0.42, yaw: yawOf(-u[0], -u[1]) });
    } else if (r.chance(0.25)) push(x, z, yawOf(n[0], n[1]), 'squat');
    else push(x, z, r.chance(0.5) ? yawOf(-n[0], -n[1]) : yawOf(n[0], n[1]), 'stand');
  }
  for (const [key, l] of Object.entries(world.landmarks ?? {})) {
    for (const g of l.precinct?.gates ?? []) {
      const r = makeRng(hash32(key, g.id, 'linger'));
      const [dx, dz] = g.outDir;
      for (const side of [-1, 1]) {
        const w = g.width / 2 + 1.5 + r.range(0, 1.2);
        push(g.at[0] + dx * 2 - dz * side * w, g.at[1] + dz * 2 + dx * side * w, yawOf(dz * side, -dx * side), 'stand');
      }
    }
  }
  return out;
}
