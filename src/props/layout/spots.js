// Places for people: keepers in and behind their stalls, buyers and talkers in front, neighbours on benches, at the pump and on the platforms
// of old trees. The archetypes say where somebody could be (`spots` in models/define.js); here it is judged whether the ground is free there.
import { chunkColliders as plantColliders } from '../../ecology/index.js';
import { contains } from '../../shared/poly.js';
import { makeRng } from '../../shared/rng.js';
import { chunkOf } from '../../world/world.js';
import { archetypes } from '../catalogue.js';
import { itemsIn } from './index.js';
import { cutOff, drivenPast, facing, gapBetween, ringOf, roomBeside, standsFree, toWorld, walledIn } from './site.js';

const KEEP = 0.35; // metres from the middle of a person to anything solid
const BY = 1.2; // metres that stay free for others to walk past
const BODY = 0.25; // reach of somebody who stands ...
const LEGS = 0.55; // ... and of the legs of somebody who sits
const WALK = new Set(['lane', 'footpath', 'plaza', 'verge', 'yard', 'grass']);
const PAVED = new Set(['lane', 'footpath', 'plaza']);
const TRAFFIC = new Set(['carriageway', 'service']);
const TURNING = { turn: 0.85, lane: 0 }; // drivers go round somebody at the edge of a lane, but not where they turn

const ahead = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];

/** Things of this module within a few metres. */
function around(world, x, z, reach = 4) {
  const [cx0, cz0] = chunkOf(x - reach, z - reach);
  const [cx1, cz1] = chunkOf(x + reach, z + reach);
  const out = [];
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) for (const it of itemsIn(world, cx, cz)) if (Math.hypot(it.x - x, it.z - z) < reach) out.push(it);
  return out;
}

/** Is there free ground for one person? own = somebody who belongs into or onto the thing `it`. */
function free(world, it, p, own) {
  const [fx, fz] = ahead(p.yaw);
  const others = around(world, p.x, p.z).filter((q) => q.x !== it.x || q.z !== it.z || q.archetype !== it.archetype).map((q) => ringOf(q, archetypes[q.archetype].foot));
  const clear = (ring, closed = true) => others.every((r) => gapBetween(r, ring, closed) > 0);
  const kind = (x, z) => world.groundAt(x, z).kind;
  const pass = (x, z, [dx, dz]) => {
    const at = kind(x, z);
    if (TRAFFIC.has(at)) return false;
    return !PAVED.has(at) || (roomBeside(world, x, z, dx, dz, BY + 0.2, WALK) >= BY && clear([[x, z], [x + dx * BY, z + dz * BY]], false));
  };
  const foot = ringOf(it, archetypes[it.archetype].foot);
  if (own) {
    const [x, z] = [p.x + fx * LEGS, p.z + fz * LEGS];
    if (p.clip !== 'sit' || contains(foot, x, z)) return true;
    return pass(x, z, [fx, fz]) && clear([[p.x, p.z], [x, z]], false);
  }
  const ring = ringOf({ x: p.x, z: p.z, yaw: it.yaw }, [-KEEP, -KEEP, KEEP, KEEP]);
  if (gapBetween(ring, foot) === 0 || !clear(ring) || cutOff(world, [it.x, it.z], [p.x, p.z]) || !standsFree(world, ring, { cores: [], flat: 0.3, kinds: WALK, wheels: TURNING })) return false;
  const street = ahead(it.yaw);
  return pass(p.x + street[0] * BODY, p.z + street[1] * BODY, street);
}

/**
 * Somebody at the thing `it`: the first of the tries that is free, in world coordinates. A try that `yields` gives way to one `aside` where vehicles
 * leave the paving and nobody could stand clear of them in front of the thing; it stays where nothing aside is free.
 */
function person(world, it, tries, taken = []) {
  let held = null;
  for (const s of tries) {
    if (s.aside && !held) continue;
    const place = (q) => {
      const [x, z] = toWorld(it, q.x, q.z);
      return { x, z, yaw: it.yaw + q.yaw, clip: s.clip };
    };
    const p = place(s);
    const partner = s.partner && place(s.partner);
    if (!free(world, it, p, s.own) || (partner && !free(world, it, partner, s.own))) continue;
    if (s.y) p.y = it.y + s.y;
    if (s.aside && (taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2 * KEEP) || drivenPast(world, p.x, p.z, BODY))) continue;
    const found = partner ? { ...p, partner: { x: partner.x, z: partner.z, yaw: partner.yaw } } : p;
    if (s.yields && drivenPast(world, ...toWorld(it, s.x, archetypes[it.archetype].solid[0][1] - BODY), BODY)) {
      held = found;
      continue;
    }
    return found;
  }
  return held;
}

/** People squatting in the shade on the stone platforms of old trees. */
function onPlatforms(world, cx, cz) {
  const solids = plantColliders(world, cx, cz);
  return solids.filter((c) => c.tag === 'tree_platform').flatMap((c) => {
    if (world.zonesAt(c.x, c.z).some((q) => q.kind === 'temple_precinct')) return [];
    const trunk = Math.max(0, ...solids.filter((t) => t.tag === 'tree' && Math.hypot(t.x - c.x, t.z - c.z) < 0.3).map((t) => t.r));
    const r = Math.max(1.1, trunk + KEEP + 0.02);
    if (r > c.r - 0.45) return [];
    const rng = makeRng('platform', Math.round(c.x * 10), Math.round(c.z * 10));
    const from = rng.range(0, 6.28);
    return Array.from({ length: rng.int(1, 3) }, (_, i) => {
      const a = from + i * 1.05;
      return { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r, yaw: facing(Math.cos(a), Math.sin(a)), clip: 'squat', y: c.y1 };
    }).filter((p) => !walledIn(world, [c.x, c.z], ringOf(p, [-KEEP, -KEEP, KEEP, KEEP])));
  });
}

/** All places for people in a chunk: [{ x, z, yaw, clip, y?, partner? }]; y = height of a seat or platform above sea level, else the ground. */
export const spotsIn = (world, cx, cz) => [
  ...itemsIn(world, cx, cz).flatMap((it) => archetypes[it.archetype].spots.reduce((all, s) => [...all, person(world, it, [s].flat(), all)].filter(Boolean), [])),
  ...onPlatforms(world, cx, cz),
];
