// Nobody leaves a bicycle or a motorbike in the middle of a lane, where one of them closes a narrow street for everybody else. Before getting
// off, the rider walks it to the edge, still astride: a short, slow move of the vehicle that goes only where the vehicle may stand.
import { closestOnSegment, lineLength, pointAlong } from '../shared/poly.js';
import { boxRing, forward, ringSegDist, wrapAngle } from './geom.js';
import { KINDS } from './kinds.js';
import { freeWidth, KERB_GAP, passageOf } from './stands.js';
import { poseLegal, rideBox } from './vehicles.js';

const FARTHEST = 5; // metres somebody pushes it
const ALONG = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.2, -3.2, 4, -4]; // metres to a better place along the edge
const ENOUGH = 0.2; // metres from the best line along the edge that count as standing there
const STRAIGHT = 0.3; // radians from the direction of the street that count as standing along it
const GATE_CLEAR = 1.2; // metres kept to the way that leads out of a temple gate
const GATE_WAY = 5; // metres of that way
const PEAK = 1.3; // m/s in the middle of the move
const TURNING = 1; // rad/s
const PATIENCE = 1.5; // seconds to wait for somebody in the way
const smooth = (t) => t * t * (3 - 2 * t);

/** Whether this vehicle is walked to the edge at all: a two-wheeler that the player rides, on the paving of a street. */
function streetUnder(ride, world) {
  if (!KINDS[ride.kind].leans || ride.role !== 'drive') return null;
  const here = world.nearestStreet(ride.x, ride.z, { maxDist: 8, filter: (e) => e.modes[ride.kind] });
  return here && here.d <= here.edge.width / 2 ? here : null;
}

/**
 * Where the ride should stand: { x, z, yaw }, or null when it stands well already, is no two-wheeler, or there is no better place that it can be
 * pushed to in a straight line. rides = all rides, the others count as standing in the street.
 */
export function edgePlace(ride, rides, ctx) {
  const { world } = ctx;
  const here = streetUnder(ride, world);
  if (!here) return null;
  const { edge } = here;
  const spec = KINDS[ride.kind];
  const limit = edge.width / 2 - spec.size[0] / 2 - KERB_GAP;
  if (limit < ENOUGH) return null;
  let at = Math.hypot(here.x - edge.pts[here.i][0], here.z - edge.pts[here.i][1]);
  for (let i = 0; i < here.i; i++) at += Math.hypot(edge.pts[i + 1][0] - edge.pts[i][0], edge.pts[i + 1][1] - edge.pts[i][1]);
  const total = lineLength(edge.pts);
  const others = rides.filter((r) => r !== ride && Math.hypot(r.x - ride.x, r.z - ride.z) < 15).map((r) => boxRing(rideBox(r)));
  const gates = Object.values(world.landmarks ?? {}).flatMap((l) => l.precinct?.gates ?? []).filter((g) => Math.hypot(g.at[0] - ride.x, g.at[1] - ride.z) < 15);
  const crossing = world.streets.edges.filter((e) => e !== edge && (e.a === edge.a || e.a === edge.b || e.b === edge.a || e.b === edge.b));

  /** Metres of pushing that a place without this fault is worth: a street made too narrow, a gate or a side street closed. */
  function faults(pose, s) {
    const ring = boxRing({ ...rideBox(ride), ...pose });
    let lacks = 0;
    for (const d of [-spec.size[2] / 2, 0, spec.size[2] / 2]) lacks = Math.max(lacks, passageOf(edge) - freeWidth(edge, Math.min(total, Math.max(0, s + d)), [...others, ring]));
    let sum = lacks > 0 ? 2 + lacks * 4 : 0;
    for (const g of gates) if (ringSegDist(ring, g.at, [g.at[0] + g.outDir[0] * GATE_WAY, g.at[1] + g.outDir[1] * GATE_WAY]) < GATE_CLEAR) sum += 6;
    const p = pointAlong(edge.pts, s);
    for (const e of crossing) {
      for (let i = 1; i < e.pts.length; i++) {
        const c = closestOnSegment(pose.x, pose.z, e.pts[i - 1], e.pts[i]);
        if (c.d > e.width / 2 + spec.size[0] / 2) continue;
        const l = Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]) || 1;
        // the next piece of the same street goes on in the same direction and is no side street
        if (Math.abs(((e.pts[i][0] - e.pts[i - 1][0]) * p.dx + (e.pts[i][1] - e.pts[i - 1][1]) * p.dz) / l) < 0.85) return sum + 3;
      }
    }
    return sum;
  }

  const now = pointAlong(edge.pts, at);
  const line = Math.atan2(-now.dx, -now.dz);
  const turned = wrapAngle(line - ride.yaw);
  const off = (ride.x - now.x) * -now.dz + (ride.z - now.z) * now.dx; // metres to the right of the line
  const well = Math.abs(off) > limit - ENOUGH && Math.abs(Math.sin(turned)) < STRAIGHT;
  const today = well ? faults(ride, at) : Infinity;
  if (today === 0) return null;

  const places = [];
  for (const along of ALONG) {
    const s = at + along;
    if (s < 0 || s > total) continue;
    const p = pointAlong(edge.pts, s);
    const ahead = Math.atan2(-p.dx, -p.dz);
    const yaw = Math.abs(wrapAngle(ahead - ride.yaw)) > Math.PI / 2 ? wrapAngle(ahead + Math.PI) : ahead;
    for (const side of [-1, 1]) {
      const pose = { x: p.x - p.dz * limit * side, z: p.z + p.dx * limit * side, yaw };
      const way = Math.hypot(pose.x - ride.x, pose.z - ride.z);
      if (way > FARTHEST) continue;
      const bad = faults(pose, s);
      const kerb = side < 0 === Math.abs(wrapAngle(yaw - ahead)) < 1; // on the left as the rider faces, where the traffic keeps
      if (bad < today) places.push({ pose, cost: way + bad + (kerb ? 0 : 0.5) });
    }
  }
  return places.sort((a, b) => a.cost - b.cost).find(({ pose }) => wayIsFree(ride, pose, ctx))?.pose ?? null;
}

const between = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * k) });

function wayIsFree(ride, to, ctx) {
  const ghost = { ...ride };
  const n = Math.max(1, Math.ceil(Math.max(Math.hypot(to.x - ride.x, to.z - ride.z) / 0.15, Math.abs(wrapAngle(to.yaw - ride.yaw)) / 0.15)));
  for (let i = 1; i <= n; i++) {
    const pose = between(ride, to, i / n);
    const legal = poseLegal(ghost, pose, ctx, ghost, false);
    if (!legal.ok) return false;
    Object.assign(ghost, pose, { y: legal.y });
  }
  return true;
}

/** The move itself, or null when there is nothing to do. */
export function startTuck(ride, rides, ctx) {
  const to = edgePlace(ride, rides, ctx);
  if (!to) return null;
  const from = { x: ride.x, z: ride.z, yaw: ride.yaw };
  const time = 1.5 * Math.max(0.4, Math.hypot(to.x - from.x, to.z - from.z) / PEAK, Math.abs(wrapAngle(to.yaw - from.yaw)) / TURNING);
  return { from, to, t: 0, time, waited: 0 };
}

/** One step. Returns false when the move is over: arrived, or something stands in the way and stays there. */
export function stepTuck(ride, tuck, ctx, dt) {
  const t = Math.min(1, tuck.t + dt / tuck.time);
  const pose = between(tuck.from, tuck.to, smooth(t));
  const legal = poseLegal(ride, pose, ctx, ride);
  if (!legal.ok) {
    tuck.waited += dt;
    return legal.moving && tuck.waited < PATIENCE;
  }
  const [fx, fz] = forward(ride.yaw);
  ride.wheel += ((pose.x - ride.x) * fx + (pose.z - ride.z) * fz) / KINDS[ride.kind].wheelRadius;
  Object.assign(ride, pose, { y: legal.y, pitch: legal.pitch });
  tuck.t = t;
  return t < 1;
}
