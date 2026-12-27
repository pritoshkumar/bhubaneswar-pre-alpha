// Cows, dogs, goats and birds going about their day. Headless, deterministic for a seed and the same input, calm: nobody runs, nobody
// bothers anybody. Animals keep to the free ground found in homes.js, wait for people and vehicles in their way, and birds fly up when
// somebody comes close.
import { hash32, makeRng } from '../../shared/rng.js';
import { chunkOf } from '../../world/world.js';
import { placed } from '../placed.js';
import { BIRD_CLIPS } from './birds.js';
import { lookOf, LOOKS } from './coats.js';
import { CLIPS } from './gaits.js';

const SHOW = 165; // an animal is there when its home comes nearer than this ...
const GONE = 195; // ... until it is farther than this; both far beyond the 60 m inside which nothing may appear or vanish
const JUMP = 45; // the focus moved this far within one step: a new place, everything there is there at once
const LOOK = 4; // chunks searched per step for homes that came into reach; a full round takes about a tenth of a second
const WAITS = 0.9; // vehicles stop about a metre before a bird: it flies up when their outline comes this much nearer than it lets people come
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const smooth = (t) => t * t * (3 - 2 * t);

/** Metres in plan from the outline of a vehicle to a point; 0 inside. */
function toOutline({ x, z, yaw, size = [1, 1.5, 2] }, px, pz) {
  const [s, c, dx, dz] = [Math.sin(yaw), Math.cos(yaw), px - x, pz - z];
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - size[0] / 2), Math.max(0, Math.abs(dx * s + dz * c) - size[2] / 2));
}

/** Speed on foot, tightest turn, how far ahead somebody makes them stop, seconds between two moves [least, most]. */
const WAYS = {
  cow: { clip: 'walk', speed: 0.5, turn: 0.5, look: 2.3, wide: 1, idle: [8, 40], graze: 0.45 },
  bull: { clip: 'walk', speed: 0.48, turn: 0.55, look: 2.5, wide: 1.05, idle: [8, 45], graze: 0.3 },
  calf: { clip: 'walk', speed: 0.5, turn: 0.35, look: 1.7, wide: 0.8, idle: [5, 25], graze: 0.3 },
  goat: { clip: 'walk', speed: 0.42, turn: 0.22, look: 1.1, wide: 0.6, idle: [4, 18], graze: 0.75 },
  dog: { clip: 'trot', speed: 1.35, turn: 0.34, look: 1.9, wide: 0.7, idle: [3, 22], graze: 0 },
};
/** Birds: walking and flying speed, distance at which the player or a passer-by makes them fly up. */
const WINGS = {
  crow: { walk: 0.35, fly: 8, player: 3.8, passer: 1.6, up: [15, 50] },
  pigeon: { walk: 0.28, fly: 10, player: 2.9, passer: 1.1, up: [12, 40] },
  myna: { walk: 0.3, fly: 8.5, player: 3.6, passer: 1.5, up: [15, 50] },
  egret: { walk: 0.22, fly: 7, player: 6.5, passer: 3, up: [40, 120] },
  duck: { walk: 0.24, fly: 9, player: 0, passer: 0, up: [0, 0] },
};

export function createAnimals({ world, seed = 1, density = 1 }) {
  const homes = placed(world);
  const entities = [];
  const actors = new Map();
  const alarms = []; // where birds flew up in this step
  let last = null;
  let tick = 0;
  let env = null;

  // ---- who is there -----------------------------------------------------------------------------------------------

  function admit(home) {
    const rng = makeRng('animal', home.id, seed);
    const look = lookOf(home.body, rng);
    const e = {
      id: home.id, body: home.body, x: home.x, y: home.y, z: home.z, yaw: home.yaw, pitch: 0, roll: 0, speed: 0, vx: 0, vz: 0, steer: 0, wheel: 0,
      clip: 'stand', phase: rng.next(), ...look, radius: LOOKS[home.body].r * look.scale, aloft: false,
    };
    const a = { home, e, rng, state: '', wait: rng.range(0, 20), blocked: 0, pace: rng.range(0.9, 1.1), goal: 0, way: 1, flight: null, seat: null };
    BEGIN[home.act](a);
    actors.set(home.id, a);
    entities.push(e);
  }

  /** Homes of one chunk that came into reach. */
  function visit(cx, cz, x, z) {
    for (const h of homes.at(cx, cz).homes) {
      if ((h.x - x) ** 2 + (h.z - z) ** 2 > SHOW * SHOW || actors.has(h.id)) continue;
      if (density < 1 && (hash32('present', h.id, seed) % 1000) / 1000 >= density) continue;
      admit(h);
    }
  }

  let cursor = 0;
  function census(x, z, all) {
    const [cx0, cz0] = chunkOf(x - SHOW, z - SHOW);
    const [cx1, cz1] = chunkOf(x + SHOW, z + SHOW);
    const [w, n] = [cx1 - cx0 + 1, (cx1 - cx0 + 1) * (cz1 - cz0 + 1)];
    let work = 1; // without baked homes at most one chunk is worked out per step, unless the place is new
    for (let i = 0; i < (all ? n : LOOK); i++) {
      cursor = (cursor + 1) % n;
      const [cx, cz] = [cx0 + (cursor % w), cz0 + Math.floor(cursor / w)];
      if (all || homes.ready(cx, cz) || work-- > 0) visit(cx, cz, x, z);
    }
    // One of the animals is asked per step whether it is still in reach.
    for (let i = all ? entities.length - 1 : Math.min(entities.length - 1, tick % Math.max(1, entities.length)); i >= 0; i--) {
      const e = entities[i];
      if ((e.x - x) ** 2 + (e.z - z) ** 2 > GONE * GONE) {
        actors.delete(e.id);
        entities.splice(i, 1);
      }
      if (!all) break;
    }
  }

  // ---- surroundings -----------------------------------------------------------------------------------------------

  /** Is somebody within `look` metres ahead and `wide` metres to the side? */
  function somebodyAhead(e, look, wide) {
    const [fx, fz] = [-Math.sin(e.yaw), -Math.cos(e.yaw)];
    const hit = (x, z, r) => {
      const [dx, dz] = [x - e.x, z - e.z];
      const ahead = dx * fx + dz * fz;
      return ahead > -0.2 && ahead < look + r && Math.abs(dx * fz - dz * fx) < wide + r;
    };
    const p = env.player;
    if (p && hit(p.x, p.z, p.size ? 1 : 0.3)) return true;
    for (const h of env.people ?? []) if (!h.riding && hit(h.x, h.z, 0.25)) return true;
    for (const v of env.vehicles ?? []) if (hit(v.x, v.z, Math.max(v.size?.[0] ?? 1, (v.size?.[2] ?? 2) * 0.55))) return true;
    for (const o of env.obstacles ?? []) if (hit(o.x, o.z, o.r ?? Math.max(...(o.size ?? [1])) / 2)) return true;
    for (const o of entities) if (o !== e && o.radius > 0.15 && hit(o.x, o.z, o.radius)) return true;
    return false;
  }

  /** Does somebody come so close that a bird at x, z flies up? */
  function scared(x, y, z, w) {
    const p = env.player;
    if (p) {
      const r = w.player * (p.speed > 2.5 ? 1.7 : 1);
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
    }
    const level = (o) => Math.abs((o.y ?? y) - y) < 2;
    return env.people?.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < w.passer ** 2 && level(o))
      || env.vehicles?.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 100 && level(o) && toOutline(o, x, z) < w.passer + WAITS);
  }

  // ---- clips ------------------------------------------------------------------------------------------------------

  /** Plays a clip that repeats; true when it has just come round to its neutral start. */
  function loop(a, clip, dt) {
    const { e } = a;
    const c = (CLIPS[e.body] ?? BIRD_CLIPS[e.body])[clip];
    if (e.clip !== clip) {
      e.clip = clip;
      e.phase = 0;
    }
    e.phase += (dt * a.pace) / c.seconds;
    if (e.phase < 1) return false;
    e.phase -= Math.floor(e.phase);
    return true;
  }

  /** Plays a clip once, forwards or backwards; `t` runs 0..1. True at the end. */
  function once(a, clip, rate) {
    const { e } = a;
    const { frames } = CLIPS[e.body][clip];
    if (a.playing !== clip + a.state) {
      a.playing = clip + a.state;
      a.t = 0;
    }
    a.t = Math.min(1, a.t + rate);
    e.clip = clip;
    const q = a.state === 'raise' ? 1 - a.t : a.t;
    e.phase = (q * (frames - 1)) / frames; // the last frame is the end pose, nothing blends back to the first
    if (a.t < 1) return false;
    a.playing = '';
    return true;
  }

  // ---- four legs --------------------------------------------------------------------------------------------------

  const enter = (a, state) => {
    a.state = state;
    a.e.aloft = state === 'fly' || state === 'perched'; // over the heads of everybody: no reason to stop for it
  };

  /** Heading for the next point: along the strip for strollers, any other point for roamers. */
  function choose(a) {
    const { home, rng } = a;
    const n = home.pts.length;
    if (home.act === 'roam') {
      a.goal = (a.goal + rng.int(1, n - 1)) % n;
      return;
    }
    if (a.goal <= 0) a.way = 1;
    else if (a.goal >= n - 1) a.way = -1;
    else if (rng.chance(0.25)) a.way = -a.way;
    const steps = rng.int(4, Math.max(5, n));
    a.end = Math.max(0, Math.min(n - 1, a.goal + a.way * steps));
    a.goal += a.way;
  }

  /** One step towards the goal with a limited turn. Returns true when the walk is over. */
  function advance(a, dt, speed) {
    const { e, home } = a;
    const w = WAYS[e.body];
    const scale = e.scale;
    const [gx, , gz] = home.pts[a.goal];
    const d = Math.hypot(gx - e.x, gz - e.z);
    const want = Math.atan2(e.x - gx, e.z - gz);
    let diff = wrap(want - e.yaw);
    // About to turn round: swing over the open side, not into the street.
    if (home.side && Math.abs(diff) > 2) diff = Math.abs(diff) * home.side * a.way * -1;
    const most = (speed / (w.turn * scale)) * dt;
    e.yaw = wrap(e.yaw + Math.max(-most, Math.min(most, diff)));
    e.vx = -Math.sin(e.yaw) * speed;
    e.vz = -Math.cos(e.yaw) * speed;
    e.x += e.vx * dt;
    e.z += e.vz * dt;
    e.speed = speed;
    e.y += (world.groundAt(e.x, e.z).y - e.y) * Math.min(1, dt * 6);
    if (d < (home.act === 'roam' ? 0.18 : 0.75) + (Math.abs(diff) > 1.2 ? 0.45 : 0)) {
      if (home.act === 'roam' || a.goal === a.end) return true;
      a.goal += a.way;
    }
    return false;
  }

  function still(e) {
    e.speed = 0;
    e.vx = 0;
    e.vz = 0;
  }

  /** Standing, grazing and walking about. */
  function onFoot(a, dt) {
    const { e, rng, home } = a;
    const w = WAYS[e.body];
    const speed = w.speed * a.pace * e.scale;
    const stride = CLIPS[e.body][w.clip].stride * e.scale;
    a.wait -= dt;
    switch (a.state) {
      case 'stand': {
        const round = loop(a, 'stand', dt);
        if (a.wait > 0) break;
        if (home.act !== 'stand' && !a.eat) {
          if ((tick + a.beat) % 20) break;
          if (a.fresh) choose(a);
          a.fresh = false;
          if (!somebodyAhead(e, w.look, w.wide)) {
            enter(a, 'start');
            a.blocked = 0;
          } else if (++a.blocked > 12) {
            // Somebody stays in the way: try the other direction.
            a.blocked = 0;
            if (home.act === 'roam') choose(a);
            else {
              a.way = -a.way;
              a.goal = Math.max(0, Math.min(home.pts.length - 1, a.goal + a.way));
              a.end = a.way > 0 ? home.pts.length - 1 : 0;
            }
          }
        } else if (round) {
          a.eat = false;
          enter(a, CLIPS[e.body].graze && rng.chance(Math.max(w.graze, home.act === 'stand' ? 0.6 : 0)) ? 'lower' : 'stand');
          a.wait = rng.range(...w.idle);
        }
        break;
      }
      case 'lower':
        if (once(a, 'lower', dt / 1.8)) enter(a, 'graze');
        break;
      case 'graze':
        if (loop(a, 'graze', dt) && a.wait <= 0) enter(a, 'raise');
        break;
      case 'raise':
        if (once(a, 'lower', dt / 1.8)) {
          enter(a, 'stand');
          a.wait = rng.range(...w.idle);
        }
        break;
      case 'start': {
        const done = once(a, 'start', (dt * speed) / stride / 0.5);
        advance(a, dt, speed * a.t);
        if (done) {
          enter(a, 'walk');
          e.clip = w.clip;
          e.phase = 0;
          a.halt = false;
        }
        break;
      }
      case 'walk': {
        if (advance(a, dt, speed)) a.halt = true;
        else if ((tick + a.beat) % 6 === 0 && somebodyAhead(e, w.look, w.wide)) a.halt = true;
        e.phase += (dt * speed) / stride;
        if (e.phase >= 1) {
          e.phase -= 1;
          // Stopping begins with the step in which the stop clip begins.
          if (a.halt) enter(a, 'stop');
        }
        break;
      }
      case 'stop': {
        const done = once(a, 'stop', (dt * speed) / stride / 0.5);
        advance(a, dt, speed * (1 - a.t));
        if (done) {
          still(e);
          enter(a, 'stand');
          a.fresh = true;
          a.eat = CLIPS[e.body].graze !== undefined && rng.chance(w.graze);
          a.wait = a.eat ? 0 : rng.range(...w.idle);
        }
        break;
      }
    }
  }

  // ---- wings ------------------------------------------------------------------------------------------------------

  function takeOff(a, to, seat) {
    const { e } = a;
    const d = Math.hypot(to[0] - e.x, to[2] - e.z);
    a.flight = { from: [e.x, e.y, e.z, e.yaw], to, d, t: 0, time: d / WINGS[e.body].fly + 0.9, top: 0.5 + Math.min(4, d * 0.09) };
    a.seat = seat;
    enter(a, 'fly');
    e.clip = 'fly';
    e.phase = a.rng.next();
  }

  function fly(a, dt) {
    const { e, flight: f } = a;
    f.t = Math.min(1, f.t + dt / f.time);
    const u = smooth(f.t) * 0.6 + f.t * 0.4;
    const [px, py, pz] = [e.x, e.y, e.z];
    e.x = f.from[0] + (f.to[0] - f.from[0]) * u;
    e.z = f.from[2] + (f.to[2] - f.from[2]) * u;
    // Up first when the goal is high, down last when it is low.
    const rise = f.to[1] > f.from[1] ? smooth(Math.min(1, f.t * 1.5)) : smooth(Math.max(0, f.t * 1.5 - 0.5));
    e.y = f.from[1] + (f.to[1] - f.from[1]) * rise + f.top * Math.sin(Math.PI * f.t);
    const course = f.d > 0.3 ? Math.atan2(f.from[0] - f.to[0], f.from[2] - f.to[2]) : f.from[3];
    const settle = Math.max(0, (f.t - 0.88) / 0.12);
    e.yaw = wrap(f.from[3] + wrap(course - f.from[3]) * Math.min(1, f.t * 6) + wrap(f.to[3] - course) * settle);
    [e.vx, e.vz] = [(e.x - px) / dt, (e.z - pz) / dt];
    e.speed = Math.hypot(e.vx, e.vz);
    e.pitch = Math.max(-0.5, Math.min(0.7, Math.atan2((e.y - py) / dt, e.speed + 1))) * (1 - settle);
    e.phase = (e.phase + dt / BIRD_CLIPS[e.body][e.clip].seconds) % 1;
    const sail = f.t > 0.72 && f.t < 0.93 && f.to[1] < f.from[1] + 1;
    if (sail !== (e.clip === 'glide')) e.clip = sail ? 'glide' : 'fly';
    if (f.t < 1) return;
    [e.x, e.y, e.z, e.yaw] = f.to;
    e.pitch = 0;
    still(e);
    a.flight = null;
    enter(a, a.seat === null ? 'ground' : 'perched');
    a.wait = a.rng.range(...WINGS[e.body].up);
  }

  /** Up on a wire or a roof edge; flock birds come down again when the place below is quiet. */
  function perched(a, dt) {
    const { e, home, rng } = a;
    loop(a, 'stand', dt);
    a.wait -= dt;
    if (a.wait > 0) return;
    a.wait = rng.range(...WINGS[e.body].up);
    if (home.act === 'perch') {
      if (home.perches.length > 1 && rng.chance(0.6)) {
        const next = (a.seat + rng.int(1, home.perches.length - 1)) % home.perches.length;
        takeOff(a, home.perches[next], next);
      }
      return;
    }
    const p = home.pts[a.goal];
    if (scared(...p, { player: WINGS[e.body].player * 2.6, passer: 2.5 })) a.wait = rng.range(3, 9);
    else takeOff(a, [...p, rng.range(-3, 3)], null);
  }

  /** On the ground or at the water: looking, pecking, a few steps. */
  function ground(a, dt) {
    const { e, home, rng } = a;
    const w = WINGS[e.body];
    if ((tick + a.beat) % 5 === 0 && a.alarm === undefined && home.perches.length) {
      if (scared(e.x, e.y, e.z, w)) a.alarm = rng.range(0, 0.12);
      else if (alarms.some((q) => (q[0] - e.x) ** 2 + (q[1] - e.z) ** 2 < 16)) a.alarm = rng.range(0.05, 0.45);
    }
    if (a.alarm !== undefined && (a.alarm -= dt) <= 0) {
      a.alarm = undefined;
      const seat = rng.int(0, home.perches.length - 1);
      const [x, y, z, yaw] = home.perches[seat];
      alarms.push([e.x, e.z, tick]);
      takeOff(a, [x + (home.act === 'wade' ? rng.range(-0.5, 0.5) : 0), y, z, yaw], seat);
      return;
    }
    if (a.state === 'ground') {
      const round = loop(a, a.act, dt);
      a.wait -= dt;
      if (a.wait > 0 || !round) return;
      a.wait = rng.range(1, 9);
      const next = rng.next();
      if (next < 0.45) a.act = 'peck';
      else if (next < 0.65) a.act = 'stand';
      else {
        a.goal = rng.int(0, home.pts.length - 1);
        if (Math.hypot(home.pts[a.goal][0] - e.x, home.pts[a.goal][2] - e.z) > 0.15) enter(a, 'step');
      }
      return;
    }
    const [gx, gy, gz] = home.pts[a.goal];
    const d = Math.hypot(gx - e.x, gz - e.z);
    const turn = wrap(Math.atan2(e.x - gx, e.z - gz) - e.yaw);
    e.yaw = wrap(e.yaw + Math.max(-4 * dt, Math.min(4 * dt, turn)));
    const v = Math.abs(turn) > 0.7 ? 0 : w.walk * a.pace;
    e.speed = v;
    const go = Math.min(d, v * dt);
    e.x += ((gx - e.x) / (d || 1)) * go;
    e.z += ((gz - e.z) / (d || 1)) * go;
    e.y += (gy - e.y) * Math.min(1, dt * 4);
    e.clip = 'walk';
    e.phase = (e.phase + (Math.max(v, 0.1) * dt) / (BIRD_CLIPS[e.body].walk.stride * e.scale)) % 1;
    if (d < 0.02) {
      still(e);
      enter(a, 'ground');
      a.act = rng.chance(0.6) ? 'peck' : 'stand';
    }
  }

  /** Round and round on the water. */
  function swim(a, dt) {
    const { e, home } = a;
    loop(a, 'swim', dt);
    const n = home.pts.length;
    const [gx, , gz] = home.pts[a.goal];
    const v = WINGS.duck.walk * a.pace * (0.75 + 0.25 * Math.sin(e.phase * TAU));
    const turn = wrap(Math.atan2(e.x - gx, e.z - gz) - e.yaw);
    e.yaw = wrap(e.yaw + Math.max(-0.5 * dt, Math.min(0.5 * dt, turn)));
    e.vx = -Math.sin(e.yaw) * v;
    e.vz = -Math.cos(e.yaw) * v;
    e.x += e.vx * dt;
    e.z += e.vz * dt;
    e.speed = v;
    if (Math.hypot(gx - e.x, gz - e.z) < 1.4) a.goal = (a.goal + 1) % n;
  }

  const BEGIN = {
    rest: (a) => enter(a, 'rest'),
    stand: (a) => {
      a.beat = hash32(a.home.id) % 60;
      enter(a, 'stand');
    },
    stroll: (a) => {
      const { e, home, rng } = a;
      a.beat = hash32(home.id) % 60;
      a.goal = rng.int(0, home.pts.length - 1);
      a.way = rng.chance(0.5) ? 1 : -1;
      [e.x, e.y, e.z] = home.pts[a.goal];
      const next = home.pts[a.goal + a.way] ?? home.pts[a.goal - a.way];
      e.yaw = Math.atan2(e.x - next[0], e.z - next[2]);
      a.fresh = true;
      enter(a, 'stand');
    },
    roam: (a) => {
      a.beat = hash32(a.home.id) % 60;
      a.fresh = true;
      enter(a, 'stand');
    },
    flock: (a) => {
      a.beat = hash32(a.home.id) % 5;
      a.act = 'peck';
      enter(a, 'ground');
    },
    wade: (a) => {
      a.beat = hash32(a.home.id) % 5;
      a.act = 'stand';
      enter(a, 'ground');
    },
    perch: (a) => {
      a.seat = 0;
      enter(a, 'perched');
    },
    swim: (a) => {
      const { e, home } = a;
      a.goal = 1 + (hash32(home.id) % (home.pts.length - 1));
      [e.x, , e.z] = home.pts[a.goal - 1];
      e.yaw = Math.atan2(e.x - home.pts[a.goal][0], e.z - home.pts[a.goal][2]);
      enter(a, 'swim');
    },
  };
  const LIVE = { ground, step: ground, perched, fly, swim };

  return {
    entities,

    /** env as in contract section 8; people, vehicles and obstacles are optional. */
    step(dt, around) {
      env = around;
      const [x, z] = around.focus ?? [around.player.x, around.player.z];
      const jump = !last || Math.hypot(x - last[0], z - last[1]) > JUMP;
      last = [x, z];
      census(x, z, jump);
      while (alarms.length && tick - alarms[0][2] > 20) alarms.shift();
      for (const a of actors.values()) {
        if (a.state === 'rest') loop(a, a.e.body === 'cow_lying' ? 'lie' : 'sleep', dt);
        else (LIVE[a.state] ?? onFoot)(a, dt);
      }
      tick++;
    },
  };
}
