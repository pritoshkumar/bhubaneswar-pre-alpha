// The whole simulation without any drawing: player, rides, traffic, people, animals, time and weather.
// Runs the same way in the browser and in Node. Renderer and UI only read session.state.
import { createEnv } from '../env/index.js';
import { KINDS, boxCollider, createCollision, createMobility, createPolicy, placeStands, standRequests } from '../mobility/index.js';
import { createNav } from '../nav/index.js';
import { createColliderStream } from './colliders.js';
import { createDrivers } from './drivers.js';
import { createLoop, DT } from './loop.js';
import { startPlaces, yawTo } from './places.js';
import { locate as locatePlatform } from '../landmarks/lingaraj/viewing_platform.js';
import { EYE_HEIGHT } from '../mobility/constants.js';
import { WALKER_HEIGHT, WALKER_RADIUS } from '../shared/colliders.js';
import { contains } from '../shared/poly.js';

export { DT } from './loop.js';

export const SAVE_SCHEMA = 1;
const APP = 'bhubaneswar-old-town';
const NEARBY = 14; // metres around the player in which moving things are solid for the player
const AHEAD = 36; // the same in a vehicle, whose driver looks farther ahead
const PERSON_RADIUS = 0.2;

/** Rig drawn for each kind of ride. Rides are ordinary traffic rigs. */
export const RIDE_RIG = Object.freeze({ bicycle: 'bicycle', motorbike: 'motorbike', auto: 'auto', rickshaw: 'cycle_rickshaw' });

/** Routes and lanes of the town. The map does not know platforms, stairs and inner walls of the temples, so their colliders go along. */
export const createTownNav = (world, content) => createNav(world, { colliders: content.sites.flatMap((s) => s.colliders?.(world) ?? []) });

/**
 * start          id of a public start place, or { x, z, yaw }
 * saved          result of session.save()
 * density        0..1 share of the usual traffic and crowd
 * colliderSource see src/game/colliders.js; computed directly when absent
 */
export async function createSession({ world, content, nav = createTownNav(world, content), seed = 1, start, saved = null, density = 1, colliderSource, envOptions = {}, options = {} }) {
  const policy = createPolicy(world);
  const collision = createCollision(world, []);
  const stream = createColliderStream({ world, content, collision, ...(colliderSource && { source: colliderSource }) });
  nav.survey(stream.solids);
  const env = createEnv({ seed, ...envOptions });
  const starts = startPlaces(world, nav);
  const placeOf = (id) => (typeof id === 'object' && id ? id : (starts.find((s) => s.id === id) ?? starts[0]));
  let home = placeOf(start);

  // Rides stand near the landmarks. Their surroundings have to be solid before anyone can judge whether a place is free.
  const requests = standRequests(world);
  await stream.prepare([[home.x, home.z], ...requests.map((r) => r.near), ...(saved ? savedPoints(saved) : [])]);
  const stands = placeStands({ world, policy, collision, starts, lanes: nav.lanes }, requests);
  const mobility = createMobility({ world, collision, policy, rides: stands.rides, start: home, nav, ready: stream.has, options });

  const systems = {};
  const driversOf = createDrivers();
  const state = { tick: 0, time: 0, alpha: 0, ready: true, player: mobility.state, vehicles: [], people: [], animals: [], rides: [], env: env.state, events: [] };
  const log = { on: false, rows: [], limit: 60 * 60 * 30 };
  /** A row of the route recording: after every fixed step, and after everything that puts the player somewhere else. */
  const note = () => {
    if (log.on && log.rows.length < log.limit) log.rows.push(mobility.telemetry());
  };

  function populate() {
    const args = { world, nav, policy, seed, density, spots: content.spots?.(world) ?? [] };
    systems.traffic = content.systems.createTraffic?.(args) ?? null;
    systems.crowd = content.systems.createCrowd?.(args) ?? null;
    systems.animals = content.systems.createAnimals?.(args) ?? null;
  }

  /** What traffic, crowd and animals know about their surroundings. */
  function surroundings() {
    const p = mobility.state;
    const riding = p.ride && p.mode !== 'foot' ? p.ride : null;
    return {
      ...env.state,
      focus: [p.x, p.z],
      player: { x: riding?.x ?? p.x, z: riding?.z ?? p.z, speed: riding?.speed ?? p.speed, mode: p.mode, yaw: riding?.yaw ?? p.yaw, size: riding ? KINDS[riding.kind].size : null },
      people: state.crowd ?? [],
      vehicles: state.vehicles,
      animals: state.animals,
      // While the player gets on (still on foot, the ride already active) it stands there for everybody else like any parked one.
      obstacles: state.rides.filter((r) => r.id !== riding?.id).map((r) => ({ id: r.id, x: r.x, z: r.z, yaw: r.yaw, size: KINDS[r.kind].size })),
    };
  }

  /** Vehicles, people and animals near the player are solid for the player. */
  function solidNeighbours() {
    const { x, z, ride } = mobility.state;
    const reach = ride ? AHEAD : NEARBY;
    const near = (e) => Math.abs(e.x - x) < reach && Math.abs(e.z - z) < reach;
    const pace = (e) => ({ vx: -Math.sin(e.yaw) * e.speed, vz: -Math.cos(e.yaw) * e.speed });
    const list = [];
    for (const v of state.vehicles) if (near(v)) list.push({ ...boxCollider({ x: v.x, z: v.z, yaw: v.yaw, hw: v.size[0] / 2, hl: v.size[2] / 2, y: v.y, height: v.size[1] }, `traffic:${v.rig}`, v.id), vx: v.vx, vz: v.vz });
    for (const h of state.people) if (!h.riding && near(h)) list.push({ kind: 'cyl', x: h.x, z: h.z, r: h.radius ?? PERSON_RADIUS, y0: h.y, y1: h.y + 1.6, tag: 'person', id: h.id, ...pace(h) });
    for (const a of state.animals) if (near(a)) list.push({ kind: 'cyl', x: a.x, z: a.z, r: a.radius ?? 0.45, y0: a.y, y1: a.y + 1.2, tag: 'animal', id: a.id, ...pace(a) });
    collision.setObstacles('moving', list);
  }

  function collect() {
    state.vehicles.length = 0;
    state.people.length = 0;
    for (const e of systems.traffic?.entities ?? []) (e.rig ? state.vehicles : state.people).push(e);
    state.crowd = systems.crowd?.entities ?? [];
    for (const e of state.crowd) state.people.push(e);
    state.animals = systems.animals?.entities ?? [];
    state.rides = mobility.state.rides.map((r) => ({ ...r, rig: RIDE_RIG[r.kind] }));
    for (const e of driversOf(state.rides)) state.people.push(e);
  }

  /** The vehicle the player sits on is as solid for walkers as a parked one. */
  const withRide = (around) => {
    const { size, x, z, yaw } = around.player;
    return size ? { ...around, obstacles: [...around.obstacles, { id: 'player', x, z, yaw, size }] } : around;
  };

  /** One fixed step. Returns false while the ground ahead is still loading; nothing moves then. */
  function step(input) {
    state.ready = stream.update(mobility.state.x, mobility.state.z);
    if (!state.ready) return false;
    env.step(DT);
    solidNeighbours();
    mobility.step(DT, input);
    const around = surroundings();
    systems.traffic?.step(DT, around);
    systems.crowd?.step(DT, withRide(around));
    systems.animals?.step(DT, around);
    collect();
    state.tick++;
    state.time = state.tick * DT;
    state.events = mobility.state.events;
    note();
    return true;
  }

  const loop = createLoop(step);

  /** Browser frame: runs as many fixed steps as the elapsed time asks for. */
  function advance(seconds, nextInput) {
    const r = loop(seconds, nextInput);
    state.alpha = r.alpha;
    return r;
  }

  function save() {
    return { app: APP, schema: SAVE_SCHEMA, world: world.meta.snapshot ?? null, seed, start: home.id ?? null, env: env.save(), mobility: mobility.save() };
  }

  /** The colliders around every place a save mentions are loaded before the save is judged. */
  async function load(data) {
    if (data?.app !== APP || !data.mobility) return { ok: false, notes: ['not a save of this application'] };
    if (data.schema > SAVE_SCHEMA) return { ok: false, notes: [`save schema ${data.schema} is newer than this version`] };
    await stream.prepare([...savedPoints(data), [home.x, home.z]]);
    collision.setObstacles('moving', []); // settle() makes new people and vehicles; nobody has to step aside for the old ones
    const result = mobility.load(data.mobility);
    if (data.env) env.load(data.env);
    note();
    settle();
    return result;
  }

  // Initial start sheet offers the existing mapped/modelled exterior deck. Keep original
  // starts used for ride placement, boot and ordinary restarts untouched.
  const platformId = 'lingaraj_exterior_viewing_platform';
  let freshMenu = !saved && start == null;
  const refused = () => ({ ok: false, moved: 0, notes: ['start_refused'] });
  function platformStart() {
    if (!freshMenu || state.tick !== 0) return null;
    const lm = world.landmarks.lingaraj;
    const points = world.pois.filter(p => String(p.id).includes('11612622070'));
    if (points.length !== 1 || points[0].id !== 'node/11612622070' || points[0].kind !== 'viewpoint' ||
        !lm?.osm?.includes(points[0].id) || points[0].x !== -433.637 || points[0].z !== 218.653 ||
        !content.sites.some(s => s.key === 'lingaraj:viewing_platform')) return null;
    const deck = locatePlatform(world);
    if (!deck || deck.height !== 4 || deck.steps !== 16 || deck.y !== 27.127) return null;
    // P743 local slab station (0, 1.1). Face the mapped landmark like a stock gate start.
    const x = deck.x + 1.1 * Math.sin(deck.yaw), z = deck.z + 1.1 * Math.cos(deck.yaw);
    if (!world.inCoverage(x,z) || contains(lm.precinct.ring,x,z)) return null;
    const yaw = yawTo([x,z],lm.anchor);
    if (![x,z,yaw].every(Number.isFinite)) return null;
    return Object.freeze({ id: platformId, name: 'Lingaraj exterior viewing platform (modelled)', x, z, y: deck.y + deck.height, yaw });
  }

  function deckReady({x,y,z}) {
    if (!stream.has(x,z) || policy.at(x,z).zone || !policy.access('foot',x,z).ok) return false;
    const floor = collision.supportAt(x,z,y);
    const stand = collision.standAt(x,z,y);
    return floor?.tag === 'lingaraj:viewing_platform' && floor.y === y &&
      floor.ceiling >= y + WALKER_HEIGHT && stand.ok && stand.y === y &&
      collision.clearance(x,y+EYE_HEIGHT,z,0.65) >= 0.65 &&
      collision.near(x,z,x,z).some(c => c.kind === 'prism' && c.walk && c.tag === floor.tag &&
        c.y1 === y && c.y0 === y - 4.5 && contains(c.ring,x,z)) &&
      [...state.vehicles,...state.people,...state.animals].every(e =>
        Math.hypot(e.x-x,e.z-z) > WALKER_RADIUS + (e.size ? Math.hypot(e.size[0],e.size[2])/2 : e.radius ?? 0.45));
  }

  /** A new visit from a public start place: on foot, rides at their stands. A place that does not qualify changes nothing. */
  async function restart(place = home) {
    const deck = place === platformId;
    if (place?.id === platformId) return refused();

    const next = deck ? platformStart() : placeOf(place);
    if (!next) return refused();
    await stream.prepare([[next.x, next.z], ...requests.map((r) => r.near)]);
    if (deck && !deckReady(next)) return refused();
    const previous = deck ? mobility.save() : null;
    collision.setObstacles('moving', []);
    const result = mobility.reset(next);
    if (deck) {
      const p = mobility.state;
      if (!result.ok || result.moved !== 0 || p.mode !== 'foot' || p.phase !== 'foot' ||
          p.x !== next.x || p.z !== next.z || p.y !== next.y || p.speed !== 0 ||
          p.pitch !== 0 || p.eye[1] !== next.y + EYE_HEIGHT || p.air !== 0.65 || !deckReady(next)) {
        if (result.ok) mobility.load(previous);
        solidNeighbours();
        return refused();
      }
    }
    if (result.ok) {
      freshMenu = false;
      home = next;
      note();
      settle();
    }
    return result;
  }

  function settle() {
    state.ready = stream.update(mobility.state.x, mobility.state.z);
    populate();
    collect();
    state.events = mobility.state.events;
  }

  settle();
  if (saved) await load(saved);

  return {
    state,
    step,
    advance,
    save,
    load,
    restart,
    recover() {
      const result = mobility.recover();
      note();
      return result;
    },
    setHeadBob: mobility.setHeadBob,
    env,
    nav,
    policy,
    collision,
    get starts() {
      const deck = platformStart();
      return deck ? [...starts, deck] : starts;
    },
    stands,
    systems,
    telemetry: {
      start: () => Object.assign(log, { on: true, rows: [] }),
      stop() {
        log.on = false;
        return log.rows;
      },
      get on() { return log.on; },
      get full() { return log.rows.length >= log.limit; },
      get rows() { return log.rows; },
    },
  };
}

function savedPoints(data) {
  const m = data?.mobility ?? {};
  return [m.player, ...(Array.isArray(m.rides) ? m.rides : [])].filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)).map((p) => [p.x, p.z]);
}
