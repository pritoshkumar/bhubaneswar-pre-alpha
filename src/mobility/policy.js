// Who may be where. Everything here is a pure function of position: no triggers, no memory, nothing to restore on load.
//
// The precinct OWNS its boundary line: a point on the wall line counts as inside (closed set, see LINE_EPS).
// A temple precinct is always walk-only and vehicle-free, whatever its zone record says, and a landmark that has a
// precinct ring but lost its zone record is still protected. Data errors therefore fail towards the stricter rule.
import { bbox, closestOnRing, contains, segIntersect } from '../shared/poly.js';
import { GROUND } from '../world/world.js';
import { LINE_EPS } from './constants.js';
import { ringsTouch } from './geom.js';

const NONE = Object.freeze(new Set());
const OK = Object.freeze({ ok: true, reason: null });
const no = (reason, zone = null) => ({ ok: false, reason, zone });
const NEAR_STREET = 15; // metres within which an unlabelled drivable surface belongs to a street

export function createPolicy(world) {
  const temple = (z) => z.kind === 'temple_precinct';
  const records = [...(world.zones ?? [])];
  for (const [key, l] of Object.entries(world.landmarks ?? {})) {
    if (l.precinct && !records.some((z) => temple(z) && z.landmark === key)) {
      records.push({ id: `precinct:${key}`, kind: 'temple_precinct', ring: l.precinct.ring, landmark: key, src: l.precinct.src, evidence: 'zone record missing, taken from the landmark' });
    }
  }
  const zones = records.map((z) => ({
    record: z,
    ring: z.ring,
    box: bbox(z.ring),
    temple: temple(z),
    walkOnly: temple(z) || z.maxGait === 'walk',
    vehicles: temple(z) ? NONE : new Set(z.vehicles ?? []),
  }));
  const walkOnly = zones.filter((z) => z.walkOnly);
  const temples = zones.filter((z) => z.temple);

  const inside = (z, x, zz) => {
    const b = z.box;
    if (x < b.minX - LINE_EPS || x > b.maxX + LINE_EPS || zz < b.minZ - LINE_EPS || zz > b.maxZ + LINE_EPS) return false;
    return contains(z.ring, x, zz) || closestOnRing(z.ring, x, zz).d <= LINE_EPS;
  };

  /** { maxGait, vehicles: Set | 'all', zone } where zone is the record that explains the rule (a precinct wins). */
  function at(x, z) {
    let vehicles = 'all';
    let zone = null;
    let walk = false;
    for (const q of zones) {
      if (!inside(q, x, z)) continue;
      walk ||= q.walkOnly;
      vehicles = vehicles === 'all' ? q.vehicles : new Set([...vehicles].filter((k) => q.vehicles.has(k)));
      if (!zone || (q.temple && !zone.temple)) zone = q;
    }
    return { maxGait: walk ? 'walk' : 'run', vehicles, zone: zone?.record ?? null };
  }

  /** Signed distance to the nearest temple precinct line, negative inside; Infinity when there is no precinct. */
  function boundary(x, z) {
    let best = Infinity;
    for (const q of temples) {
      const d = closestOnRing(q.ring, x, z).d;
      best = Math.min(best, contains(q.ring, x, z) ? -d : d);
    }
    return best;
  }

  /** Fraction 0..1 of a straight move at which it first meets a walk-only line; Infinity when it does not. */
  function crossing(ax, az, bx, bz) {
    let best = Infinity;
    for (const q of walkOnly) {
      const b = q.box;
      if (Math.max(ax, bx) < b.minX || Math.min(ax, bx) > b.maxX || Math.max(az, bz) < b.minZ || Math.min(az, bz) > b.maxZ) continue;
      for (let i = 0; i < q.ring.length; i++) {
        const hit = segIntersect([ax, az], [bx, bz], q.ring[i], q.ring[(i + 1) % q.ring.length]);
        if (hit && hit.t < best) best = hit.t;
      }
    }
    return best;
  }

  /** The zone that forbids this vehicle and is touched by any part of its body (plan ring), or null. */
  function bodyZone(kind, ring) {
    const b = bbox(ring);
    for (const q of zones) {
      if (q.vehicles.has(kind)) continue;
      if (b.maxX < q.box.minX - LINE_EPS || b.minX > q.box.maxX + LINE_EPS || b.maxZ < q.box.minZ - LINE_EPS || b.minZ > q.box.maxZ + LINE_EPS) continue;
      if (ringsTouch(q.ring, ring, LINE_EPS)) return q.record;
    }
    return null;
  }

  const street = (x, z, kind) => world.nearestStreet(x, z, { maxDist: NEAR_STREET, filter: kind ? (e) => e.modes[kind] : undefined });

  /** Street rule for one point under a vehicle: { ok, reason }. Zones are not looked at here. */
  function road(kind, x, z) {
    const g = world.groundAt(x, z);
    if (g.item?.parking === true) return OK;
    if (!GROUND[g.kind].drive) return no('not_a_road');
    const edge = g.item?.edge ?? null;
    if (edge !== null) return world.streets.edges[edge].modes[kind] ? OK : no('road_closed');
    // A junction serves every street that meets there. Verges and unlabelled pieces follow the nearest street.
    if (g.kind === 'junction') return street(x, z, kind) ? OK : no('road_closed');
    const near = street(x, z);
    if (!near) return no('not_a_road');
    return near.edge.modes[kind] ? OK : no('road_closed');
  }

  /** 0 on permitted street surface, otherwise metres to the nearest street that permits the vehicle. */
  const roadDistance = (kind, x, z) =>
    road(kind, x, z).ok ? 0 : (world.nearestStreet(x, z, { maxDist: 80, filter: (e) => e.modes[kind] })?.d ?? Infinity);

  /** Walkers: everywhere in the coverage except lanes the data closes to everyone. */
  function footAccess(x, z) {
    if (!world.inCoverage(x, z)) return no('end_of_model');
    const edge = world.groundAt(x, z).item?.edge ?? null;
    if (edge !== null && world.streets.edges[edge].modes.foot === false) return no('closed_lane');
    return OK;
  }

  /** { ok, reason, zone } for one point. kind: 'foot' or a street mode of the contract. */
  function access(kind, x, z) {
    if (kind === 'foot') return footAccess(x, z);
    const rule = at(x, z);
    if (rule.vehicles !== 'all' && !rule.vehicles.has(kind)) return no(temple(rule.zone) ? 'precinct' : 'zone', rule.zone);
    if (!world.inCoverage(x, z)) return no('end_of_model');
    return road(kind, x, z);
  }

  return { at, boundary, crossing, bodyZone, road, roadDistance, access, allows: (kind, x, z) => access(kind, x, z).ok };
}
