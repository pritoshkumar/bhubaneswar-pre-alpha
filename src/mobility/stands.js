// Where rides wait. Finds legal places near a wanted point that leave every street open for traffic. The places are
// MODELLED: no source in the project maps vehicle stands, so every ride carries src 'modelled'.
import { bbox, closestOnSegment, lineLength, pointAlong, segIntersect } from '../shared/poly.js';
import { boxCollider } from './collision.js';
import { boxRing, ringSegDist } from './geom.js';
import { KINDS } from './kinds.js';
import { newRide, poseLegal, rideBox } from './vehicles.js';

const REACH = 120; // metres from the wanted point
const ON_ROAD = 25; // a place on the paving counts as this much farther away than one beside it
const IN_BAY = 25; // and one on parking ground as this much nearer
const START_CLEAR = { ahead: 8, beside: 1.2 }; // metres kept free where a visit begins
export const KERB_GAP = 0.15; // metres between a vehicle on the paving and its edge
const GATE_CLEAR = 6; // metres kept free around every precinct gate
const PASSAGE = { car: 2.2, auto: 1.7, rickshaw: 1.4, motorbike: 1, bicycle: 0.9 }; // metres a passing vehicle needs
const WEAVE = 10; // metres of street a passing vehicle needs to change from one side to the other between two stands
const SPACING = 0.6; // metres between waiting vehicles
const LANE_CLEAR = 0.85; // metres kept to the middle of every lane, also where it crosses a square: half a car

/** Free width that a street has to keep: the widest vehicle it allows, or all of it where it is narrower than that. */
export function passageOf(edge) {
  const widest = Object.keys(PASSAGE).find((mode) => edge.modes[mode]);
  return widest ? Math.min(PASSAGE[widest], edge.width) : 0;
}

/** Widest free strip across the paving at distance s along an edge, with these plan rings standing on it. */
export function freeWidth(edge, s, rings) {
  const p = pointAlong(edge.pts, s);
  const half = edge.width / 2;
  const a = [p.x - p.dz * half, p.z + p.dx * half];
  const b = [p.x + p.dz * half, p.z - p.dx * half];
  const taken = [];
  for (const ring of rings) {
    const cuts = [];
    for (let i = 0; i < ring.length; i++) {
      const hit = segIntersect([a[0] - (b[0] - a[0]), a[1] - (b[1] - a[1])], [b[0] + (b[0] - a[0]), b[1] + (b[1] - a[1])], ring[i], ring[(i + 1) % ring.length]);
      if (hit) cuts.push((hit.t * 3 - 1) * edge.width);
    }
    if (cuts.length > 1) taken.push([Math.min(...cuts), Math.max(...cuts)]);
  }
  let best = 0;
  let from = 0;
  for (const [lo, hi] of taken.sort((q, r) => q[0] - r[0])) {
    best = Math.max(best, Math.min(lo, edge.width) - from);
    from = Math.max(from, hi);
  }
  return Math.max(best, edge.width - from);
}

/** Do all streets around the newest ring keep their passage, counting every stand on both sides together? */
function keepsPassage(edges, rings) {
  const b = bbox(rings.at(-1));
  for (const edge of edges) {
    const need = passageOf(edge);
    const e = bbox(edge.pts);
    const pad = edge.width / 2 + 0.5;
    if (!need || e.minX - pad > b.maxX || e.maxX + pad < b.minX || e.minZ - pad > b.maxZ || e.maxZ + pad < b.minZ) continue;
    const total = lineLength(edge.pts);
    const mid = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
    const reach = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + pad;
    for (let s = 0; s <= total; s += 0.25) {
      const p = pointAlong(edge.pts, s);
      if (Math.hypot(p.x - mid[0], p.z - mid[1]) <= reach && freeWidth(edge, s, rings) < need) return false;
    }
  }
  return true;
}

/** Possible poses along the streets, nearest first. off = metres left of the centre line in the direction of travel. */
function kerbPlaces(edges, spec, near) {
  const out = [];
  const [w] = spec.size;
  for (const edge of edges) {
    const total = lineLength(edge.pts);
    for (let s = spec.size[2]; s <= total - spec.size[2]; s += 1.5) {
      const p = pointAlong(edge.pts, s);
      const d = Math.hypot(p.x - near[0], p.z - near[1]);
      if (d > REACH) continue;
      for (const way of edge.oneway ? [edge.oneway] : [1, -1]) {
        const dir = [p.dx * way, p.dz * way];
        // Beside the paving, half on it, or on it along the edge.
        for (const [off, cost] of [[edge.width / 2 + w / 2 + 0.1, 0], [edge.width / 2, ON_ROAD / 2], [edge.width / 2 - w / 2 - KERB_GAP, ON_ROAD]]) {
          out.push({ cost: d + cost, x: p.x + dir[1] * off, z: p.z - dir[0] * off, yaw: Math.atan2(-dir[0], -dir[1]) });
        }
      }
    }
  }
  return out;
}

/** Possible poses on mapped parking ground, nose towards the nearest street that can be reached in a straight line. */
function parkingPlaces(world, policy, kind, near) {
  const out = [];
  for (const g of world.query('ground', near[0] - REACH, near[1] - REACH, near[0] + REACH, near[1] + REACH)) {
    if (g.parking !== true) continue;
    const b = bbox(g.outer);
    for (let x = Math.ceil(b.minX / 2) * 2; x <= b.maxX; x += 2) {
      for (let z = Math.ceil(b.minZ / 2) * 2; z <= b.maxZ; z += 2) {
        const d = Math.hypot(x - near[0], z - near[1]);
        if (d > REACH || world.groundAt(x, z).item !== g) continue;
        const exit = world.nearestStreet(x, z, { maxDist: 60, filter: (e) => e.modes[kind] });
        if (!exit || exit.d < 1) continue;
        const n = Math.ceil(exit.d / 0.5);
        let open = true;
        for (let i = 0; i <= n && open; i++) open = policy.road(kind, x + ((exit.x - x) * i) / n, z + ((exit.z - z) * i) / n).ok;
        if (open) out.push({ cost: d - IN_BAY, x, z, yaw: Math.atan2(-(exit.x - x), -(exit.z - z)) });
      }
    }
  }
  return out;
}

/** Does a plan ring come too close to the line of a lane? */
function onLane(pts, ring) {
  const b = bbox(ring);
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]];
    if (Math.max(p[0], q[0]) < b.minX - 1 || Math.min(p[0], q[0]) > b.maxX + 1 || Math.max(p[1], q[1]) < b.minZ - 1 || Math.min(p[1], q[1]) > b.maxZ + 1) continue;
    if (ringSegDist(ring, p, q) < LANE_CLEAR) return true;
  }
  return false;
}

/**
 * requests = [{ id, kind, near: [x, z], role? }]. Returns { rides, failed: [{ id, reason }] }; rides go to createMobility().
 * Deterministic: cheapest place first, each new place respects the ones before it. starts = [{ x, z, yaw }]: nobody parks in front of them.
 * lanes = nav.lanes: nobody parks on the line that others drive along.
 */
export function placeStands({ world, policy, collision, starts = [], lanes = [] }, requests) {
  const rides = [];
  const failed = [];
  const gates = Object.values(world.landmarks ?? {}).flatMap((l) => l.precinct?.gates ?? []);
  for (const q of requests) {
    const spec = KINDS[q.kind];
    if (!spec) {
      failed.push({ id: q.id, reason: `unknown kind ${q.kind}` });
      continue;
    }
    const pad = REACH + 10;
    const around = world.streets.edges.filter((e) => {
      const b = bbox(e.pts);
      return b.maxX > q.near[0] - pad && b.minX < q.near[0] + pad && b.maxZ > q.near[1] - pad && b.minZ < q.near[1] + pad;
    });
    const usable = around.filter((e) => e.modes[q.kind] && e.pts.some((p, i) => i && closestOnSegment(q.near[0], q.near[1], e.pts[i - 1], p).d <= REACH));
    const driven = lanes.filter((l) => (l.modes.auto || l.modes.car) && l.pts.some((p) => Math.hypot(p[0] - q.near[0], p[1] - q.near[1]) < pad));
    const places = [...kerbPlaces(usable, spec, q.near), ...parkingPlaces(world, policy, q.kind, q.near)].sort((a, b) => a.cost - b.cost);
    // For the passage every stand counts as longer than it is, so two of them on opposite sides cannot form a chicane.
    const stretched = (r) => boxRing({ ...rideBox(r), hl: rideBox(r).hl + WEAVE / 2 });
    const rings = rides.map(stretched);
    collision.setObstacles('stands', rides.map((r) => boxCollider(rideBox(r), `ride:${r.kind}`, r.id)));
    const half = spec.size[2] / 2;
    const found = places.find((p) => {
      if (gates.some((g) => Math.hypot(g.at[0] - p.x, g.at[1] - p.z) < GATE_CLEAR)) return false;
      const dir = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
      if ([-half - 1, 0, half + 1].some((f) => world.groundAt(p.x + dir[0] * f, p.z + dir[1] * f).kind === 'junction')) return false;
      const ride = newRide({ id: q.id, kind: q.kind, role: q.role, x: p.x, z: p.z, yaw: p.yaw }, world.groundAt(p.x, p.z).y);
      if (!poseLegal(ride, p, { world, policy, collision }).ok) return false;
      const box = rideBox(ride);
      const ring = boxRing(box);
      if (starts.some((s) => ringSegDist(ring, [s.x, s.z], [s.x - Math.sin(s.yaw) * START_CLEAR.ahead, s.z - Math.cos(s.yaw) * START_CLEAR.ahead]) < START_CLEAR.beside)) return false;
      if (driven.some((l) => onLane(l.pts, ring))) return false;
      if (!collision.poseFree({ ...box, hl: box.hl + SPACING, hw: box.hw + SPACING / 2 }, { only: 'dynamic' }).free) return false;
      return keepsPassage(around, [...rings, stretched(ride)]);
    });
    if (found) rides.push(newRide({ id: q.id, kind: q.kind, role: q.role, x: found.x, z: found.z, yaw: found.yaw }, world.groundAt(found.x, found.z).y));
    else failed.push({ id: q.id, reason: places.length ? `no place within ${REACH} m that keeps the street open` : 'no permitted street nearby' });
  }
  collision.setObstacles('stands', []);
  return { rides: rides.map(({ id, kind, role, x, z, yaw, src }) => ({ id, kind, role, x, z, yaw, src })), failed };
}

/** One of each vehicle within walking distance of the first gate of the given landmarks (those that exist). */
export function standRequests(world, keys = ['lingaraj', 'ananta_vasudeva', 'mukteswar', 'rajarani']) {
  const out = [];
  for (const key of keys) {
    const gate = world.landmarks?.[key]?.precinct?.gates?.[0];
    if (!gate) continue;
    const near = [gate.at[0] + gate.outDir[0] * 20, gate.at[1] + gate.outDir[1] * 20];
    for (const kind of Object.keys(KINDS)) out.push({ id: `${key}:${kind}`, kind, near });
  }
  return out;
}
