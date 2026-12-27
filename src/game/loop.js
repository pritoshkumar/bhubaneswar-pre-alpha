// Turns uneven display frames into fixed simulation steps.
export const DT = 1 / 60;
const MAX_STEPS = 6; // after a long pause (window hidden, debugger) the rest of the time is dropped, not simulated

/** step(input) runs one fixed step. Returns advance(seconds, nextInput) -> { steps, alpha, dropped }. */
export function createLoop(step) {
  let rest = 0;
  return function advance(seconds, nextInput) {
    rest += Math.max(0, Math.min(1, seconds));
    let steps = 0;
    while (rest >= DT - 1e-9 && steps < MAX_STEPS) {
      step(nextInput());
      rest = Math.max(0, rest - DT);
      steps++;
    }
    let dropped = 0;
    if (rest >= DT) {
      dropped = Math.floor(rest / DT) * DT;
      rest -= dropped;
    }
    return { steps, alpha: rest / DT, dropped };
  };
}
