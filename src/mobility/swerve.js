// How a hired driver gets past people and slow vehicles: moves over while the other half of the street stays free, and back again.
// Everybody is assumed to go on as now for the next few seconds. MODELLED behaviour. The own line is known to be free of walls, poles and
// carts; a place beside it is looked at first.
import { pointAlong } from '../shared/poly.js';
import { clamp } from './geom.js';
import { leftOf, MARGIN } from './keepleft.js';
import { poseLegal, rideBox } from './vehicles.js';

const REACH = 16; // metres looked ahead
const SIDE = 0.25; // metres to the side of somebody who is passed
const ENDS = 0.4; // metres in front of and behind the vehicle
const GAIN = 3; // metres of free way that must be won before the driver leaves the own line
const CHOICES = [-0.4, -0.8, 0.4, 0.8, 1.2, 1.6, 2, 2.4]; // metres to the right of the own line; to the left when somebody comes too far over
const SEEN = 34; // metres around the vehicle in which others are taken into account

export const SLANT = 0.3; // metres sideways per metre of way, at most
export const PASSING = 3.2; // m/s beside people

/** Metres by which the vehicle really is to the right of the trip line now. trip.off is only what the driver steers for. */
export function sideOf(ride, trip) {
  const p = pointAlong(trip.pts, trip.s);
  return (ride.z - p.z) * p.dx - (ride.x - p.x) * p.dz;
}

/** Offset to the right of the trip line that promises the longest free way. trip.goal = last answer. */
export function swerve(ride, trip, ctx) {
  const { world, collision } = ctx;
  const now = clamp(sideOf(ride, trip), -1, 3);
  const box = rideBox(ride);
  const { hl, hw } = box;
  const pace = Math.max(0.8, Math.abs(ride.speed)); // while moving over: somebody slow ahead is followed until the way beside them is reached
  const speed = Math.max(2.4, pace);
  const line = [];
  let room = Infinity;
  for (let d = 1; d <= REACH && trip.s + d <= trip.total; d++) {
    const p = pointAlong(trip.pts, trip.s + d);
    line.push(p);
    if (d % 4 !== 2) continue;
    const edge = world.streets.edges[world.groundAt(p.x, p.z).item?.edge];
    room = Math.min(room, edge ? edge.width / 2 - hw - MARGIN + leftOf(edge, p.x, p.z, p.dx, p.dz) : 0.8);
  }
  const movers = collision.movers(ride.x, ride.z, SEEN).filter((c) => c.id !== ride.id);
  if (!line.length || !movers.length) return 0;

  const freeWay = (choice) => {
    let t = 0;
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      const d = i + 1;
      const off = now + clamp(choice - now, -SLANT * d, SLANT * d);
      t += 1 / (Math.abs(off - choice) > 0.05 ? pace : speed);
      const x = p.x - p.dz * off;
      const z = p.z + p.dx * off;
      for (const c of movers) {
        // Extent of the other one along and across our way, where it will be when we are there.
        const sx = (c.vx ?? 0) * t - x;
        const sz = (c.vz ?? 0) * t - z;
        let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
        const grow = c.ring ? 0 : c.r;
        for (const q of c.ring ?? [[c.x, c.z]]) {
          const along = (q[0] + sx) * p.dx + (q[1] + sz) * p.dz;
          const across = (q[1] + sz) * p.dx - (q[0] + sx) * p.dz;
          a0 = Math.min(a0, along - grow);
          a1 = Math.max(a1, along + grow);
          b0 = Math.min(b0, across - grow);
          b1 = Math.max(b1, across + grow);
        }
        if (a0 < hl + ENDS && a1 > -hl - ENDS && b0 < hw + SIDE && b1 > -hw - SIDE) return d - 1;
      }
    }
    return line.length;
  };

  /** Nothing fixed stands on the way beside the own line. To the left it also has to be street; to the right `room` sees to that. */
  const open = (choice, way) => {
    for (let i = 0; i < Math.min(line.length, way + 2); i += 2) {
      const p = line[i];
      const off = now + clamp(choice - now, -SLANT * (i + 1), SLANT * (i + 1));
      const [x, z] = [p.x - p.dz * off, p.z + p.dx * off];
      const pose = { ...box, x, z, y: world.groundAt(x, z).y, yaw: Math.atan2(-p.dx, -p.dz), hw: hw + (choice < 0 ? 0.05 : 0.15) };
      if (!collision.poseFree(pose, { ignore: ride.id, only: 'static' }).free) return false;
      if (choice >= 0) continue;
      const legal = poseLegal(ride, pose, ctx);
      if (!legal.ok && !legal.moving) return false;
    }
    return true;
  };

  const own = freeWay(0);
  // With somebody right beside or before us there is no way back to the line yet: hold the place instead of steering into them.
  const base = own === 0 && Math.abs(now) > 0.2 ? now : 0;
  let best = { choice: base, score: own - 0.5 * trip.goal };
  if (own < line.length) {
    for (const choice of CHOICES) {
      if (choice > room) break;
      if (Math.abs(choice) <= Math.abs(base) && choice * base >= 0) continue; // the same side, and no further out than now
      // Past them, back again, and the nose at the end: where the way is too short for that, the vehicle would arrive, and be left standing, out in
      // the street. Better stop before them.
      if (trip.total - trip.s - own < 3 * hl + 2 + Math.abs(choice) / SLANT) continue;
      const way = freeWay(choice);
      const score = way - 0.9 * Math.abs(choice) - 0.5 * Math.abs(choice - trip.goal);
      if (way >= own + GAIN && score > best.score && open(choice, way)) best = { choice, score };
    }
  }
  return best.choice;
}
