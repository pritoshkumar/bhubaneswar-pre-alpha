// The people who drive the rides for hire. Mobility knows only the vehicle; traffic and people know how somebody sits in it.
import { dressOccupants } from '../people/index.js';
import { makeRng } from '../shared/rng.js';
import { rigs, seatPose } from '../traffic/index.js';

/** Returns a function: rides of session.state -> person entities (contract section 8), one per hired ride. */
export function createDrivers() {
  const seated = new Map();
  const sitDown = (ride) => {
    const rig = rigs[ride.rig];
    const { seat, ...who } = dressOccupants(makeRng('driver', ride.id), ride.rig, rig).find((o) => o.seat === 'driver');
    return { seat: rig.seats.find((s) => s.id === seat), entity: { ...who, id: `${ride.id}:driver`, steer: 0, wheel: 0, phase: 0, riding: ride.id } };
  };
  return (rides) => rides.filter((r) => r.role === 'passenger').map((r) => {
    if (!seated.has(r.id)) seated.set(r.id, sitDown(r));
    const driver = seated.get(r.id);
    seatPose({ x: r.x, y: r.y, z: r.z, yaw: r.yaw, pitch: r.pitch ?? 0, roll: r.lean ?? 0, speed: r.speed, wheel: r.wheel ?? 0 }, driver, rigs[r.rig]);
    return driver.entity;
  });
}
