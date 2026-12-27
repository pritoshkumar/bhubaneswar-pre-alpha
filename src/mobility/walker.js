// Walking and running. The gait rule is evaluated from the position in every step; there is nothing to switch on or off.
import { RUN_SPEED, THRESHOLD, THRESHOLD_DECEL, WALK_SPEED } from './constants.js';
import { clamp, forward, right } from './geom.js';

const START = 4.2; // m/s2 when speeding up
const STOP = 9; // m/s2 when slowing down
const RUNNING = WALK_SPEED * 1.25; // speed from which the legs are shown running

export const newWalker = (x, y, z) => ({ x, y, z, vx: 0, vz: 0, speed: 0, gait: 'idle' });

/** Highest speed allowed here when moving along the unit direction (ux, uz). Continuous at the precinct line. */
export function speedLimit(policy, x, z, ux, uz) {
  if (policy.at(x, z).maxGait === 'walk') return WALK_SPEED;
  const t = policy.crossing(x, z, x + ux * THRESHOLD, z + uz * THRESHOLD);
  return t === Infinity ? RUN_SPEED : Math.sqrt(WALK_SPEED ** 2 + 2 * THRESHOLD_DECEL * THRESHOLD * t);
}

/**
 * One fixed step on foot. Changes w and returns { hit, reason, sprintAllowed }.
 * input.push = [vx, vz] is an outside shove in m/s (a crowd, a door); it obeys the same limits as the player's own steps.
 */
export function stepWalker(w, yaw, input, { policy, collision }, dt) {
  const [fx, fz] = forward(yaw);
  const [rx, rz] = right(yaw);
  const amount = Math.min(1, Math.hypot(input.forward, input.strafe));
  const l = Math.hypot(input.forward, input.strafe) || 1;
  const dirX = (fx * input.forward + rx * input.strafe) / l;
  const dirZ = (fz * input.forward + rz * input.strafe) / l;
  const sprintAllowed = policy.at(w.x, w.z).maxGait === 'run';
  // People run forwards, not sideways or backwards.
  const running = input.run && sprintAllowed && input.forward > 0.3;
  const want = amount * (running ? RUN_SPEED : WALK_SPEED);

  const now = Math.hypot(w.vx, w.vz);
  const rate = (amount === 0 || now > want + 1e-6 ? STOP : START) * dt;
  let vx = dirX * want;
  let vz = dirZ * want;
  const change = Math.hypot(vx - w.vx, vz - w.vz);
  if (change > rate) {
    vx = w.vx + ((vx - w.vx) * rate) / change;
    vz = w.vz + ((vz - w.vz) * rate) / change;
  }
  if (input.push) {
    vx += input.push[0];
    vz += input.push[1];
  }

  let v = Math.hypot(vx, vz);
  if (v > 1e-9) {
    const cap = Math.min(v, RUN_SPEED, speedLimit(policy, w.x, w.z, vx / v, vz / v));
    vx *= cap / v;
    vz *= cap / v;
    v = cap;
  }

  // The step that ends inside, or clips a corner of the precinct, is already a walking step. Checked on the result as
  // well, because sliding along a wall can turn a harmless direction into one that goes through the gate.
  const restricted = (x, z) => policy.at(x, z).maxGait === 'walk' || policy.crossing(w.x, w.z, x, z) !== Infinity;
  const slow = WALK_SPEED * dt * (1 + 1e-10); // rounding of a plain walking step is not speeding
  if (v * dt > slow && restricted(w.x + vx * dt, w.z + vz * dt)) {
    vx *= WALK_SPEED / v;
    vz *= WALK_SPEED / v;
  }
  let to = collision.moveCircle(w, vx * dt, vz * dt);
  let gone = Math.hypot(to.x - w.x, to.z - w.z);
  if (gone > slow && restricted(to.x, to.z)) {
    const k = (slow / gone) * 0.999; // sliding can lengthen a shorter step by a hair
    to = collision.moveCircle(w, vx * dt * k, vz * dt * k);
    gone = Math.hypot(to.x - w.x, to.z - w.z);
    if (gone > slow && restricted(to.x, to.z)) to = { ...to, x: w.x, y: w.y, z: w.z };
  }

  let { reason } = to;
  const next = policy.access('foot', to.x, to.z);
  if (!next.ok && policy.access('foot', w.x, w.z).ok) {
    to = { ...to, x: w.x, y: w.y, z: w.z };
    reason = next.reason;
  }
  w.vx = clamp((to.x - w.x) / dt, -RUN_SPEED, RUN_SPEED);
  w.vz = clamp((to.z - w.z) / dt, -RUN_SPEED, RUN_SPEED);
  w.x = to.x;
  w.y = to.y;
  w.z = to.z;
  w.speed = Math.hypot(w.vx, w.vz);
  w.gait = w.speed < 0.05 ? 'idle' : w.speed > RUNNING ? 'run' : 'walk';
  return { hit: to.hit, reason, sprintAllowed };
}
