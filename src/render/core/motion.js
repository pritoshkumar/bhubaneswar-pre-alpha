// Smooth motion between the fixed steps of the simulation, for any display rate.
//
// The session reports only the newest state of every moving thing and alpha, how far the display is between the last two steps.
// A Track keeps the two latest samples with their step numbers. When a slow frame skips steps, the samples lie further apart and
// the picture still moves evenly.
export const FIELDS = Object.freeze(['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'steer', 'wheel', 'phase']);
const N = FIELDS.length;
const [X, Y, Z, YAW, PITCH, ROLL, STEER, WHEEL, PHASE] = FIELDS.map((_, i) => i);
const TAU = Math.PI * 2;
const JUMP = 4; // metres in one step that nothing travels: it was put somewhere else

export { X, Y, Z, YAW, PITCH, ROLL, STEER, WHEEL, PHASE };

/** a + the short way to b. period 0: an ordinary number. */
const blend = (a, b, f, period) => {
  let d = b - a;
  if (period) d -= Math.round(d / period) * period;
  return a + d * f;
};

export class Track {
  constructor() {
    this.a = new Float64Array(N);
    this.b = new Float64Array(N);
    this.now = new Float64Array(N); // interpolated values
    this.ta = -1;
    this.tb = -1;
  }

  /** Takes a sample of step `tick`. The same step may be offered again. */
  sample(e, tick) {
    if (tick === this.tb) return;
    const fresh = this.tb < 0 || tick < this.tb;
    const { a, b } = this;
    a.set(b);
    this.ta = this.tb;
    b[X] = e.x;
    b[Y] = e.y;
    b[Z] = e.z;
    b[YAW] = e.yaw;
    b[PITCH] = e.pitch ?? 0;
    b[ROLL] = e.roll ?? e.lean ?? 0; // rides lean, traffic rolls; both are positive to the left
    b[STEER] = e.steer ?? 0;
    b[WHEEL] = e.wheel ?? 0;
    b[PHASE] = e.phase ?? 0;
    const steps = tick - this.tb;
    this.tb = tick;
    if (fresh || Math.abs(b[X] - a[X]) + Math.abs(b[Z] - a[Z]) + Math.abs(b[Y] - a[Y]) > JUMP * Math.max(1, steps)) {
      a.set(b);
      this.ta = tick - 1;
    }
  }

  /** tick, alpha: of the session. Shows the state one step behind the newest one, plus alpha. */
  at(tick, alpha) {
    const { a, b, now } = this;
    const f = Math.max(0, Math.min(1, (tick - 1 + alpha - this.ta) / (this.tb - this.ta)));
    now[X] = blend(a[X], b[X], f, 0);
    now[Y] = blend(a[Y], b[Y], f, 0);
    now[Z] = blend(a[Z], b[Z], f, 0);
    now[YAW] = blend(a[YAW], b[YAW], f, TAU);
    now[PITCH] = blend(a[PITCH], b[PITCH], f, 0);
    now[ROLL] = blend(a[ROLL], b[ROLL], f, 0);
    now[STEER] = blend(a[STEER], b[STEER], f, 0);
    now[WHEEL] = blend(a[WHEEL], b[WHEEL], f, TAU * 100); // starts again after 100 turns, so that cranks with their own ratio do not jump
    now[PHASE] = blend(a[PHASE], b[PHASE], f, 1);
    return now;
  }
}
