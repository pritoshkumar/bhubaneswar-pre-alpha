// Vehicles, people and animals: from the entities of the session (contract section 8) to instance lists.
//
// Works in every frame on up to a few hundred things, so it allocates nothing once everything has been seen: tracks are kept per
// id and used again. No three.js here; models.js shows the lists.
import { fadeIn, fadeOut, GRID, InstanceList, packRgb, viewOf, WHITE } from './instances.js';
import { makeRng } from '../../shared/rng.js';
import { PHASE, PITCH, ROLL, STEER, Track, WHEEL, X, Y, YAW, Z } from './motion.js';

const BAND = 0.12; // share of a level's distance over which it dissolves into the next one
const APPEAR = 0.4; // seconds in which something new dissolves in and something gone dissolves out
const SLACK = 0.5; // metres a thing may travel between two steps of the simulation
const CLIP_CHANGE = 0.2; // seconds from the last pose of one clip into the next clip
export const MOST_BODIES = 512; // per body, level and pass

/** Instances of people and animals: also the rows of the vertex table and five colours. */
export class BodyList extends InstanceList {
  constructor() {
    super(MOST_BODIES);
    this.pose = new Float32Array(MOST_BODIES * 4); // row a, row b, blend, colour of slot 5
    this.dye = new Float32Array(MOST_BODIES * 4); // colours of slots 1 to 4
  }

  add(m, fade, origin, rowA, rowB, blend, dyes) {
    if (this.count === MOST_BODIES) return;
    const at = this.count * 4;
    this.push(m, 0, WHITE, fade, 0, 1, origin);
    this.pose[at] = rowA;
    this.pose[at + 1] = rowB;
    this.pose[at + 2] = blend;
    this.pose[at + 3] = dyes[4];
    this.dye[at] = dyes[0];
    this.dye[at + 1] = dyes[1];
    this.dye[at + 2] = dyes[2];
    this.dye[at + 3] = dyes[3];
  }
}

/** Column-major matrix of a thing at x, y, z: turned by yaw, then pitch, then roll (contract section 1). */
export function place(out, x, y, z, yaw, pitch, roll, scale) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  const cz = Math.cos(roll);
  const sz = Math.sin(roll);
  out[0] = (cy * cz + sy * sx * sz) * scale;
  out[1] = cx * sz * scale;
  out[2] = (-sy * cz + cy * sx * sz) * scale;
  out[4] = (-cy * sz + sy * sx * cz) * scale;
  out[5] = cx * cz * scale;
  out[6] = (sy * sz + cy * sx * cz) * scale;
  out[8] = sy * cx * scale;
  out[9] = -sx * scale;
  out[10] = cy * cx * scale;
  out[12] = x;
  out[13] = y;
  out[14] = z;
  return out;
}

/** out = m * (turn by angle about an axis through p). All matrices are affine; out may not be m. */
function turnAbout(out, m, p, axis, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const x = axis[0];
  const y = axis[1];
  const z = axis[2];
  const r0 = t * x * x + c;
  const r1 = t * x * y + s * z;
  const r2 = t * x * z - s * y;
  const r4 = t * x * y - s * z;
  const r5 = t * y * y + c;
  const r6 = t * y * z + s * x;
  const r8 = t * x * z + s * y;
  const r9 = t * y * z - s * x;
  const r10 = t * z * z + c;
  for (let i = 0; i < 3; i++) {
    const a = m[i];
    const b = m[4 + i];
    const d = m[8 + i];
    out[i] = a * r0 + b * r1 + d * r2;
    out[4 + i] = a * r4 + b * r5 + d * r6;
    out[8 + i] = a * r8 + b * r9 + d * r10;
    out[12 + i] = m[12 + i] + a * p[0] + b * p[1] + d * p[2];
  }
  return out;
}

/** out = m * translation. */
function shift(out, m, x, y, z) {
  for (let i = 0; i < 3; i++) {
    out[i] = m[i];
    out[4 + i] = m[4 + i];
    out[8 + i] = m[8 + i];
    out[12 + i] = m[12 + i] + m[i] * x + m[4 + i] * y + m[8 + i] * z;
  }
  return out;
}

const scratch = [new Float64Array(16), new Float64Array(16), new Float64Array(16)];

/**
 * Matrix of a rig part whose model is centred on its own pivot. A wheel in a fork turns with the fork first (part.holder).
 * base: matrix of the vehicle. Returns a shared array.
 */
export function partMatrix(base, part, wheel, steer) {
  const angle = part.drive === 'wheel' ? wheel * (part.ratio ?? 1) : part.drive === 'steer' ? steer : 0;
  let from = base;
  if (part.holder) {
    const p = part.holder.pivot;
    const held = turnAbout(scratch[0], base, p, part.holder.axis, steer);
    from = shift(scratch[1], held, -p[0], -p[1], -p[2]);
  }
  return angle ? turnAbout(scratch[2], from, part.pivot, part.axis, angle) : shift(scratch[2], from, part.pivot[0], part.pivot[1], part.pivot[2]);
}

/** Largest distance at which each level is used; the last one ends the visibility. */
const farOf = (lods) => lods.map((l) => (typeof l === 'number' ? l : l.maxDist) ?? Infinity);

/** need(type, name, level) is called once for every model that turns out to be needed: type 'rig' or 'body'. */
export function createActors({ rigs = {}, bodies = {}, need = () => {}, reach = 1 }) {
  const kinds = new Map(); // 'rig:auto', 'body:man_shirt'
  const crowds = new Map(); // group name -> Map(id -> actor)
  const origin = [0, 0, 0];
  const base = new Float64Array(16);
  base[15] = 1;
  const pick = { level: 0, fade: 255, next: -1, nextFade: 0 };
  let scale = reach;
  let stamp = 0;
  let drawn = 0;
  let casting = 0;

  function kindOf(type, name) {
    const key = `${type}:${name}`;
    let k = kinds.get(key);
    if (k) return k;
    const spec = (type === 'rig' ? rigs : bodies)[name];
    if (!spec) throw new Error(`unknown ${type} "${name}"`);
    const far = farOf(spec.lods);
    k = { key, type, name, far, ready: far.map(() => false), asked: far.map(() => false), levels: far.map(() => null) };
    if (type === 'rig') {
      const byName = new Map(spec.parts.map((p) => [p.name, p]));
      k.radius = Math.hypot(...spec.size) / 2 + 0.3;
      k.middle = spec.size[1] / 2;
      k.parts = spec.parts.map((p) => ({ pivot: p.pivot, axis: p.axis, drive: p.drive, ratio: p.ratio, holder: p.parent ? byName.get(p.parent) : null, tint: p.tint ? (spec.tints ?? []).indexOf(p.tint) : -1 }));
    } else {
      k.radius = 1.3;
      k.middle = 0.8;
    }
    kinds.set(key, k);
    return k;
  }

  /**
   * The model of a level is on the graphics card.
   * rig: { grids: [scale of each part, 0 for an empty part] }   body: { clips: { name: { start, frames } }, radius }
   */
  function modelReady(type, name, level, { grids, clips, radius }) {
    const k = kindOf(type, name);
    const lists = k.levels[level];
    if (type === 'rig') lists.grids = grids;
    else {
      lists.clips = clips;
      k.radius = Math.max(k.radius, radius);
    }
    k.ready[level] = true;
  }

  /** Lists of a level, made before its model arrives, so that models.js can connect them. */
  function listsOf(type, name, level) {
    const k = kindOf(type, name);
    k.levels[level] ??= type === 'rig' ? { seen: k.parts.map(() => new InstanceList(8)), cast: k.parts.map(() => new InstanceList(8)), grids: null } : { seen: new BodyList(), cast: new BodyList(), clips: null };
    return k.levels[level];
  }

  function available(k, level) {
    if (k.ready[level]) return level;
    if (!k.asked[level]) {
      k.asked[level] = true;
      need(k.type, k.name, level);
    }
    for (let l = level + 1; l < k.ready.length; l++) if (k.ready[l]) return l;
    for (let l = level - 1; l >= 0; l--) if (k.ready[l]) return l;
    return -1;
  }

  /** Level and fade for a distance. Returns false when nothing can be drawn. */
  function choose(k, d) {
    const last = k.far.length - 1;
    if (d >= k.far[last] * scale) return false;
    let level = 0;
    while (level < last && d >= k.far[level] * scale) level++;
    const end = k.far[level] * scale;
    const t = Number.isFinite(end) ? (d - end * (1 - BAND)) / (end * BAND) : 0;
    pick.level = available(k, level);
    pick.next = -1;
    pick.fade = 255;
    if (pick.level < 0) return false;
    if (t > 0) {
      const next = level < last ? available(k, level + 1) : -1;
      if (next !== pick.level) {
        pick.fade = fadeOut(t);
        pick.next = next;
        pick.nextFade = fadeIn(t);
      }
    }
    return true;
  }

  function emitRig(k, level, actor, fade, side) {
    const lists = k.levels[level];
    const { now } = actor.track;
    for (let i = 0; i < k.parts.length; i++) {
      const grid = lists.grids[i];
      if (!grid) continue;
      const part = k.parts[i];
      lists[side][i].push(partMatrix(base, part, now[WHEEL], now[STEER]), 0, part.tint < 0 ? WHITE : (actor.dyes[part.tint] ?? WHITE), fade, 0, grid, origin);
    }
  }

  function emitBody(k, level, actor, fade, side) {
    const lists = k.levels[level];
    const clip = lists.clips[actor.clip] ?? lists.clips.stand ?? Object.values(lists.clips)[0];
    const at = actor.track.now[PHASE] * clip.frames;
    const first = Math.floor(at);
    let rowA = clip.start + (first % clip.frames);
    let rowB = clip.start + ((first + 1) % clip.frames);
    let blend = clip.frames > 1 ? at - first : 0;
    if (actor.change < 1 && lists.clips[actor.before]) {
      const old = lists.clips[actor.before];
      rowB = blend < 0.5 ? rowA : rowB;
      rowA = old.start + (Math.floor(actor.beforePhase * old.frames) % old.frames);
      blend = actor.change;
    }
    lists[side].add(base, fade, origin, rowA, rowB, blend, actor.dyes);
  }

  function dyesOf(actor, tints) {
    actor.tints = tints;
    for (let i = 0; i < 5; i++) {
      const t = tints?.[i];
      actor.dyes[i] = t ? packRgb(Math.round(t[0]), Math.round(t[1]), Math.round(t[2])) : WHITE;
    }
  }

  /** Takes one entity of the session for this frame. */
  function note(actors, type, e, tick) {
    let actor = actors.get(e.id);
    if (!actor) {
      actor = { id: e.id, track: new Track(), kind: null, age: 0, gone: 0, stamp: 0, clip: '', before: '', beforePhase: 0, change: 1, scale: 1, tints: null, dyes: new Float64Array(5).fill(WHITE) };
      actors.set(e.id, actor);
    }
    const name = type === 'rig' ? e.rig : e.body;
    if (actor.kind?.name !== name || actor.kind.type !== type) actor.kind = kindOf(type, name);
    if (type === 'body' && e.clip !== actor.clip) {
      actor.before = actor.clip;
      actor.beforePhase = actor.track.b[PHASE];
      actor.change = actor.before ? 0 : 1;
      actor.clip = e.clip;
    }
    // Rides of the player come without colours; a rig knows how to paint itself, and the id keeps the colour the same.
    if (e.tints ? e.tints !== actor.tints : !actor.tints) dyesOf(actor, e.tints ?? (type === 'rig' && rigs[name].paint?.(makeRng('ride-paint', e.id))) ?? []);
    actor.scale = e.scale ?? 1;
    actor.track.sample(e, tick);
    actor.stamp = stamp;
    actor.gone = 0;
  }

  function draw(actor, state, view, planes, shadow, near) {
    const { kind: k, track } = actor;
    // The newest sample tells well enough whether a thing can be seen; only then the values in between are worked out.
    const { b, now } = track;
    const r = k.radius * actor.scale + SLACK;
    const y = b[Y] + k.middle * actor.scale;
    const dx = b[X] - view.x;
    const dy = y - view.y;
    const dz = b[Z] - view.z;
    const d = near ? 0 : Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= k.far[k.far.length - 1] * scale) return;
    const seen = near || viewOf(planes, b[X], y, b[Z], r) > 0;
    const sx = b[X] - shadow.x;
    const sz = b[Z] - shadow.z;
    const casts = shadow.r > 0 && sx * sx + sz * sz < (shadow.r + r) * (shadow.r + r);
    if ((!seen && !casts) || !choose(k, d)) return;
    track.at(state.tick, state.alpha);
    place(base, now[X], now[Y], now[Z], now[YAW], now[PITCH], now[ROLL], actor.scale);
    const emit = k.type === 'rig' ? emitRig : emitBody;
    if (casts) {
      casting++;
      emit(k, pick.level, actor, 255, 'cast');
    }
    if (!seen) return;
    drawn++;
    const t = actor.gone > 0 ? 1 - actor.gone / APPEAR : actor.age / APPEAR;
    if (t < 1 && !near) {
      emit(k, pick.level, actor, fadeIn(t), 'seen');
      return;
    }
    emit(k, pick.level, actor, pick.fade, 'seen');
    if (pick.next >= 0) emit(k, pick.next, actor, pick.nextFade, 'seen');
  }

  /**
   * Fills all lists for a frame.
   * state    of the session; view { x, y, z }; planes as in instances.js; shadow { x, z, r }, r = 0: nothing casts
   * instant  no dissolving (after a start or a jump of the player)
   */
  function update(state, view, planes, shadow, dt, instant = false) {
    stamp++;
    drawn = 0;
    casting = 0;
    origin[0] = Math.round(view.x / GRID) * GRID;
    origin[2] = Math.round(view.z / GRID) * GRID;
    for (const k of kinds.values()) {
      for (const lists of k.levels) {
        if (!lists) continue;
        if (k.type === 'rig') {
          for (const l of lists.seen) l.count = 0;
          for (const l of lists.cast) l.count = 0;
        } else {
          lists.seen.count = 0;
          lists.cast.count = 0;
        }
      }
    }
    const ride = state.player?.mode !== 'foot' ? state.player?.ride?.id : undefined;
    group('vehicles', 'rig', state.vehicles, state, view, planes, shadow, dt, instant, undefined);
    group('rides', 'rig', state.rides, state, view, planes, shadow, dt, instant, ride);
    group('people', 'body', state.people, state, view, planes, shadow, dt, instant, undefined);
    group('animals', 'body', state.animals, state, view, planes, shadow, dt, instant, undefined);
  }

  function group(name, type, entities, state, view, planes, shadow, dt, instant, mine) {
    if (!entities) return;
    let actors = crowds.get(name);
    if (!actors) crowds.set(name, (actors = new Map()));
    for (let i = 0; i < entities.length; i++) note(actors, type, entities[i], state.tick);
    for (const actor of actors.values()) {
      if (actor.stamp !== stamp) {
        actor.gone += dt;
        if (actor.gone >= APPEAR || instant) {
          actors.delete(actor.id);
          continue;
        }
      }
      actor.age = instant ? APPEAR : Math.min(APPEAR, actor.age + dt);
      actor.change = Math.min(1, actor.change + dt / CLIP_CHANGE);
      if (actor.id === mine) actor.track.at(state.tick, state.alpha);
      draw(actor, state, view, planes, shadow, actor.id === mine);
    }
  }

  return {
    origin,
    update,
    modelReady,
    listsOf,
    kindOf,
    /** Asks for all levels of all rigs and bodies (loading screen). */
    askAll() {
      for (const [type, set] of [['rig', rigs], ['body', bodies]]) {
        for (const name of Object.keys(set)) {
          const k = kindOf(type, name);
          k.far.forEach((_, level) => available(k, level));
        }
      }
    },
    setReach(r) {
      scale = r;
    },
    /** Things that were drawn and that cast shadows in the last update. */
    get drawn() {
      return drawn;
    },
    get casting() {
      return casting;
    },
  };
}
