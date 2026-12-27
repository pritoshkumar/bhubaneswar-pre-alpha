// Collision world: static colliders indexed on a grid (they arrive and leave in batches while chunks stream), a few
// named lists of moving obstacles, the floor, and the two bodies that move: a standing circle and an oriented box.
import { bbox, closestOnRing, closestOnSegment, contains } from '../shared/poly.js';
import { colliderBounds, prism, STEP_UP, WADE_DEPTH, WALKER_HEIGHT, WALKER_RADIUS } from '../shared/colliders.js';
import { boxRing, circleContact, depthIn, ringsTouch, shapeTouchesRing, shapeTouchesSegment } from './geom.js';

const CELL = 8; // metres
const KIND_OF = { dynamic: (c) => c.dynamic, driven: (c) => c.dynamic && c.ring && !c.tag?.startsWith('ride:'), static: (c) => !c.dynamic };
const LOW = 1.0; // walkable tops up to this height above the feet are stairs, not walls: only the feet have to clear them
const FOOT = 0.05; // contact radius against such stairs, so narrow treads can be climbed
const CLEAR = 0.12; // height a wheel rolls over
const SLACK = 1e-5;
const BESIDE = 0.25; // metres somebody may reach into a vehicle and still count as standing at its side: a shoulder, not a body under the wheels
const PUSH_OUT = 0.02; // metres per call by which an overlapped walker is eased out, slow enough not to be a jump
/** Metres by which the picture of a thing may reach beyond its collider near somebody's eyes: awnings, arms, mirrors, window bars and sills of houses. */
const DRAWN_BEYOND = { prop: 0.55, person: 0.2, animal: 0.25, traffic: 0.2, ride: 0.2, building: 0.1, plot: 0.1 };
const CARVED = 0.2; // the rest are landmarks: capitals, door posts, bands of ornament
const key = (i, j) => (i + 8192) * 16384 + (j + 8192);

/** A parked or simulated vehicle as a collider. */
export const boxCollider = (box, tag, id = tag) => ({ ...prism(boxRing(box), box.y, box.y + box.height, tag), id, dynamic: true, x: box.x, z: box.z, yaw: box.yaw });

export function createCollision(world, initial = []) {
  const cells = new Map();
  const batches = new Map();
  const moving = new Map();
  let stamp = 0;

  const span = (b) => [Math.floor(b.minX / CELL), Math.floor(b.minZ / CELL), Math.floor(b.maxX / CELL), Math.floor(b.maxZ / CELL)];

  function remove(name) {
    for (const e of batches.get(name) ?? []) {
      const [x0, z0, x1, z1] = span(e.b);
      for (let i = x0; i <= x1; i++) {
        for (let j = z0; j <= z1; j++) {
          const left = cells.get(key(i, j)).filter((o) => o !== e);
          if (left.length) cells.set(key(i, j), left);
          else cells.delete(key(i, j));
        }
      }
    }
    batches.delete(name);
  }

  function add(name, colliders) {
    remove(name);
    const list = colliders.filter((c) => c.kind !== 'gate').map((c) => ({ c, b: colliderBounds(c), seen: 0 }));
    batches.set(name, list);
    for (const e of list) {
      const [x0, z0, x1, z1] = span(e.b);
      for (let i = x0; i <= x1; i++) {
        for (let j = z0; j <= z1; j++) {
          const k = key(i, j);
          if (cells.has(k)) cells.get(k).push(e);
          else cells.set(k, [e]);
        }
      }
    }
  }

  /** Replace one named list of moving obstacles (parked rides, traffic, people): prisms or cylinders with an `id`. */
  function setObstacles(name, colliders) {
    moving.set(name, colliders.map((c) => ({ c: c.dynamic ? c : { ...c, dynamic: true }, b: colliderBounds(c) })));
  }

  function near(minX, minZ, maxX, maxZ) {
    stamp++;
    const out = [];
    const hit = (b) => b.minX <= maxX && b.maxX >= minX && b.minZ <= maxZ && b.maxZ >= minZ;
    const [x0, z0, x1, z1] = span({ minX, minZ, maxX, maxZ });
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        for (const e of cells.get(key(i, j)) ?? []) {
          if (e.seen === stamp) continue;
          e.seen = stamp;
          if (hit(e.b)) out.push(e.c);
        }
      }
    }
    for (const list of moving.values()) for (const e of list) if (hit(e.b)) out.push(e.c);
    return out;
  }

  /** Only what came in through setObstacles(), within r metres. vx, vz (m/s) are there when the caller knows them. */
  function movers(x, z, r) {
    const out = [];
    for (const list of moving.values()) for (const e of list) if (e.b.minX <= x + r && e.b.maxX >= x - r && e.b.minZ <= z + r && e.b.maxZ >= z - r) out.push(e.c);
    return out;
  }

  const plan = (ring) => ring.map((p) => [p[0], p[2]]);

  /** Height of a sloped floor at a point; the ring is convex and planar, so its normal gives the plane. */
  function floorY(c, x, z) {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < c.ring.length; i++) {
      const p = c.ring[i];
      const q = c.ring[(i + 1) % c.ring.length];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
    }
    const o = c.ring[0];
    return o[1] - (nx * (x - o[0]) + nz * (z - o[2])) / ny;
  }

  /**
   * What carries somebody whose feet are at height y: the highest surface not more than a step above.
   * { y, tag, ceiling } or null where the water is deeper than WADE_DEPTH. ceiling = underside of the next floor above.
   */
  function supportAt(x, z, y = Infinity) {
    const ground = world.groundAt(x, z);
    let best = ground.y;
    let tag = ground.kind;
    let ceiling = Infinity;
    let surface = -Infinity;
    const pool = world.waterAt(x, z);
    if (pool) {
      best = pool.y - pool.depth;
      surface = pool.y;
      tag = 'bed';
    }
    const list = near(x, z, x, z);
    for (const c of list) {
      if (c.kind !== 'water' || !contains(c.ring, x, z)) continue;
      surface = Math.max(surface, c.y);
      if (!pool) best = -Infinity; // depth unknown: only something built above the bed can carry a person
    }
    for (const c of list) {
      let top;
      if (c.kind === 'floor') {
        if (!contains(plan(c.ring), x, z)) continue;
        top = floorY(c, x, z);
        if (top > y + STEP_UP) ceiling = Math.min(ceiling, top);
      } else if (c.walk && (c.kind === 'prism' ? contains(c.ring, x, z) : Math.hypot(x - c.x, z - c.z) < c.r)) {
        top = c.y1;
      } else continue;
      if (top <= y + STEP_UP + 1e-9 && top > best) {
        best = top;
        tag = c.tag;
      }
    }
    return best < surface - WADE_DEPTH ? null : { y: best, tag, ceiling };
  }

  const solid = (c) => c.kind === 'prism' || c.kind === 'wall' || c.kind === 'cyl';

  /** Contact radius of a walker with feet at y against a collider, or 0 when it is out of the way vertically. */
  function contactRadius(c, y, r, height) {
    if (!solid(c) || c.y0 >= y + height || c.y1 <= y + 0.02) return 0;
    if (!c.walk) return r;
    if (c.y1 <= y + STEP_UP + 1e-9) return 0;
    return c.y1 <= y + LOW ? FOOT : r;
  }

  function deepest(list, x, z, y, r, height) {
    let worst = null;
    for (const c of list) {
      const reach = contactRadius(c, y, r, height);
      const hit = reach > 0 ? circleContact(c, x, z, reach) : null;
      if (hit && (!worst || hit.depth > worst.depth)) worst = { ...hit, c };
    }
    return worst;
  }

  /** First solid thing on the straight line p-q between two heights, or null. */
  function segmentBlocked(p, q, y0, y1, { ignore } = {}) {
    const b = bbox([p, q]);
    return near(b.minX, b.minZ, b.maxX, b.maxZ).find((c) => solid(c) && c.y1 > y0 && c.y0 < y1 && !(ignore && c.id === ignore) && shapeTouchesSegment(c, p, q)) ?? null;
  }

  /**
   * Radius of the air round a point that is surely empty, at most `most` metres: how far away the camera may begin to draw. What a picture may
   * show beyond its collider is taken off. Things in the street count in plan, whatever their height: an awning hangs higher than its table.
   */
  function clearance(x, y, z, most) {
    const r = most + DRAWN_BEYOND.prop;
    let best = most;
    for (const c of near(x - r, z - r, x + r, z + r)) {
      const what = c.tag?.split(':')[0];
      let [flat, lo, hi] = [0, c.y0, c.y1];
      if (c.kind === 'cyl') flat = Math.hypot(c.x - x, c.z - z) - c.r;
      else if (c.kind === 'wall') flat = closestOnSegment(x, z, c.a, c.b).d - c.r;
      else if (c.kind === 'prism' || c.kind === 'floor') {
        const ring = c.kind === 'floor' ? plan(c.ring) : c.ring;
        if (c.kind === 'floor') [lo, hi] = [Math.min(...c.ring.map((p) => p[1])), Math.max(...c.ring.map((p) => p[1]))];
        flat = contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d;
      } else continue;
      const up = what === 'prop' ? 0 : Math.max(0, lo - y, y - hi);
      best = Math.min(best, Math.hypot(Math.max(0, flat), up) - (DRAWN_BEYOND[what] ?? CARVED));
    }
    return Math.max(0, best);
  }

  /** Can somebody stand here? { ok, y, reason, collider } */
  function standAt(x, z, y, { radius = WALKER_RADIUS, height = WALKER_HEIGHT, ignore } = {}) {
    const s = supportAt(x, z, y);
    if (!s) return { ok: false, reason: 'water', y };
    if (s.ceiling < s.y + height) return { ok: false, reason: 'collision', y: s.y };
    const list = near(x - radius, z - radius, x + radius, z + radius).filter((c) => !(ignore && c.id === ignore));
    const hit = deepest(list, x, z, s.y, radius, height);
    return hit && hit.depth > SLACK ? { ok: false, reason: 'collision', y: s.y, collider: hit.c } : { ok: true, y: s.y, reason: null };
  }

  /** One short move. Returns the new place or { reason } when this direction is impossible. */
  function tryMove(cur, dx, dz, o) {
    const { radius: r, height } = o;
    const pad = r + Math.hypot(dx, dz) + 0.1;
    const list = near(cur.x - pad, cur.z - pad, cur.x + pad, cur.z + pad).filter((c) => !(o.ignore && c.id === o.ignore));
    const before = deepest(list, cur.x, cur.z, cur.y, r, height)?.depth ?? 0;
    let x = cur.x + dx;
    let z = cur.z + dz;
    let touched = null;
    for (let i = 0; i < 8; i++) {
      const hit = deepest(list, x, z, cur.y, r, height);
      if (!hit || hit.depth <= SLACK / 2) break;
      touched ??= hit.c;
      x += hit.nx * hit.depth;
      z += hit.nz * hit.depth;
    }
    const limit = Math.hypot(dx, dz) + PUSH_OUT;
    const gone = Math.hypot(x - cur.x, z - cur.z);
    if (gone > limit) {
      x = cur.x + ((x - cur.x) * limit) / gone;
      z = cur.z + ((z - cur.z) * limit) / gone;
    }
    const s = supportAt(x, z, cur.y);
    if (!s) return { reason: 'water' };
    // Steps down are limited like steps up: no one-way drop, so nobody can fall into a place without a way back.
    if (Math.abs(s.y - cur.y) > STEP_UP + 1e-6) return { reason: 'ledge' };
    if (s.ceiling < s.y + height) return { reason: 'collision', c: touched };
    const after = deepest(list, x, z, s.y, r, height);
    if (after && after.depth > Math.max(SLACK, before - 1e-7)) return { reason: 'collision', c: after.c };
    // The centre never passes through anything solid, however thin.
    if (before <= SLACK && list.some((c) => contactRadius(c, cur.y, r, height) > 0 && contactRadius(c, s.y, r, height) > 0 && shapeTouchesSegment(c, [cur.x, cur.z], [x, z]))) {
      return { reason: 'collision', c: touched };
    }
    return { x, z, y: s.y, c: touched };
  }

  /**
   * Move a standing circle by (dx, dz) with sliding, steps and ledges. Short sub-steps make the result independent of
   * speed. Returns { x, y, z, hit: tag | null, reason }. The input is not changed.
   */
  function moveCircle(state, dx, dz, { radius = WALKER_RADIUS, height = WALKER_HEIGHT, ignore } = {}) {
    const o = { radius, height, ignore };
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.35)));
    let cur = { x: state.x, y: state.y, z: state.z };
    let hit = null;
    let reason = null;
    for (let i = 0; i < n; i++) {
      const sx = dx / n;
      const sz = dz / n;
      let r = tryMove(cur, sx, sz, o);
      if (r.reason) {
        reason = r.reason;
        hit = r.c?.tag ?? hit;
        // At a ledge, a bank or a tight corner keep whatever part of the move is still possible.
        for (const [ax, az] of Math.abs(sx) >= Math.abs(sz) ? [[sx, 0], [0, sz]] : [[0, sz], [sx, 0]]) {
          if (ax === 0 && az === 0) continue;
          r = tryMove(cur, ax, az, o);
          if (!r.reason) break;
        }
        if (r.reason) break;
      }
      if (r.c) hit = r.c.tag;
      cur = { x: r.x, y: r.y, z: r.z };
    }
    return { ...cur, hit, reason: reason ?? (hit ? 'collision' : null) };
  }

  /**
   * Is an oriented box { x, z, yaw, hl, hw, y, height } free? hl along the yaw, hw across. { free, tag, collider }
   *   from    earlier pose: poses in between are tested too, and a moving obstacle that already overlaps the earlier
   *           pose does not block a move that leads away from it (somebody drove into us; we may still leave), nor one
   *           along somebody who stands against the side, as long as it goes no deeper
   *   ignore  id of the vehicle's own obstacle
   *   only    'dynamic': moving things and parked rides, 'driven': only vehicles with a driver among them, 'static': everything else
   */
  function poseFree(box, { from, ignore, only } = {}) {
    const n = from ? Math.max(1, Math.ceil(Math.hypot(box.x - from.x, box.z - from.z) / 0.25)) : 1;
    const start = from ? boxRing({ ...box, x: from.x, z: from.z, yaw: from.yaw }) : null;
    for (let i = n; i >= 1; i--) {
      const t = i / n;
      const pose = i === n ? box : { ...box, x: from.x + (box.x - from.x) * t, z: from.z + (box.z - from.z) * t, yaw: from.yaw + (box.yaw - from.yaw) * t };
      const ring = boxRing(pose);
      const b = bbox(ring);
      for (const c of near(b.minX, b.minZ, b.maxX, b.maxZ)) {
        if ((ignore && c.id === ignore) || (only && !KIND_OF[only](c))) continue;
        if (c.kind === 'floor') {
          const flat = plan(c.ring);
          if (!ringsTouch(flat, ring)) continue;
          const [px, pz] = contains(flat, pose.x, pose.z) ? [pose.x, pose.z] : [closestOnRing(flat, pose.x, pose.z).x, closestOnRing(flat, pose.x, pose.z).z];
          const h = floorY(c, px, pz);
          if (h > box.y + STEP_UP && h < box.y + box.height) return { free: false, tag: c.tag, collider: c };
          continue;
        }
        if (!solid(c) || c.y1 <= box.y + CLEAR || c.y0 >= box.y + box.height || !shapeTouchesRing(c, ring)) continue;
        if (c.dynamic && start && shapeTouchesRing(c, start)) {
          const before = depthIn(c, start);
          if (before <= BESIDE && depthIn(c, ring) <= before + 1e-9) continue;
          const m = bbox(c.ring ?? [[c.x, c.z]]);
          const cx = (m.minX + m.maxX) / 2;
          const cz = (m.minZ + m.maxZ) / 2;
          if (Math.hypot(pose.x - cx, pose.z - cz) >= Math.hypot(from.x - cx, from.z - cz) - 1e-9) continue;
        }
        return { free: false, tag: c.tag, collider: c };
      }
    }
    return { free: true, tag: null, collider: null };
  }

  if (initial.length) add('initial', initial);
  return { add, remove, setObstacles, movers, near, supportAt, clearance, standAt, moveCircle, segmentBlocked, poseFree };
}
