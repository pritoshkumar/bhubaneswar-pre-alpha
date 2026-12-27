// Frame statistics. Two clocks that must never be mixed up:
//   cadence  time between the starts of two consecutive frames, i.e. what the viewer sees (limited by the display)
//   cpu      time this renderer spends inside frame() on the main thread
//   gpu      time the graphics card spends on the frame, from timer queries, when the browser offers them
const HITCH = 50; // ms, contract section 10 and the reviewer's definition
const PAUSE = 1000; // ms; longer gaps are a hidden tab or a debugger, not a frame

/** Fixed-size ring of numbers. push() never allocates. */
export function createRing(size) {
  const data = new Float32Array(size);
  let head = 0;
  let count = 0;
  return {
    push(v) {
      data[head] = v;
      head = (head + 1) % size;
      if (count < size) count++;
    },
    clear() {
      head = 0;
      count = 0;
    },
    get count() {
      return count;
    },
    get last() {
      return count ? data[(head + size - 1) % size] : NaN;
    },
    /** Oldest first. Allocates; for exports and reports only. */
    toArray() {
      const out = new Array(count);
      for (let i = 0; i < count; i++) out[i] = data[(head - count + i + size) % size];
      return out;
    },
  };
}

/** Percentile with linear interpolation between ranks (the "inclusive" definition used by NumPy and spreadsheets). */
export function percentile(sorted, p) {
  const n = sorted.length;
  if (!n) return NaN;
  const at = (n - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/**
 * Summary of frame times in milliseconds.
 * low1 is the "1 % low" in frames per second: the mean rate of the slowest one percent of the frames (at least one frame).
 */
export function summarize(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { count: 0, median: NaN, mean: NaN, p95: NaN, p99: NaN, max: NaN, low1: NaN, hitches: 0 };
  const worst = sorted.slice(n - Math.max(1, Math.round(n * 0.01)));
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  return {
    count: n,
    median: percentile(sorted, 0.5),
    mean: mean(sorted),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[n - 1],
    low1: 1000 / mean(worst),
    hitches: sorted.filter((v) => v > HITCH).length,
  };
}

/** now() in milliseconds. size: frames kept (4096 frames are 68 s at 60 Hz). */
export function createStats({ now = () => performance.now(), size = 4096 } = {}) {
  const cadence = createRing(size);
  const cpu = createRing(size);
  const gpu = createRing(size);
  let previous = NaN;
  let began = NaN;
  let frames = 0;
  let hitches = 0; // over the whole recording, not only the ring
  let pauses = 0;
  let skip = true; // the first interval after a pause measures nothing

  return {
    /** Start of a frame. Returns the time since the last start in ms, or NaN after a pause. */
    begin() {
      began = now();
      const gap = began - previous;
      previous = began;
      if (skip || !Number.isFinite(gap)) {
        skip = false;
        return NaN;
      }
      if (gap > PAUSE) {
        pauses++;
        return NaN;
      }
      cadence.push(gap);
      if (gap > HITCH) hitches++;
      return gap;
    },
    end() {
      const spent = now() - began;
      cpu.push(spent);
      frames++;
      return spent;
    },
    gpu(ms) {
      gpu.push(ms);
    },
    /** The next interval is not a frame time (tab was hidden, loading screen, context lost). */
    pause() {
      if (!skip) pauses++;
      skip = true;
    },
    reset() {
      cadence.clear();
      cpu.clear();
      gpu.clear();
      frames = 0;
      hitches = 0;
      pauses = 0;
      skip = true;
    },
    report() {
      return { frames, pauses, hitches, cadence: summarize(cadence.toArray()), cpu: summarize(cpu.toArray()), gpu: summarize(gpu.toArray()) };
    },
    raw: () => ({ cadence: cadence.toArray(), cpu: cpu.toArray(), gpu: gpu.toArray() }),
  };
}
