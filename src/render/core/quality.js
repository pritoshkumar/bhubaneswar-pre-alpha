// Quality presets and the governor behind `auto`. No three.js, no DOM: everything here is tested in Node.

/**
 * scale       share of the canvas resolution that the 3D picture is drawn at
 * msaa        samples per pixel of the scene target
 * shadow*     edge of the square shadow maps in texels; taps: samples of the near map per pixel
 * patches     shift the pictures of plaster, concrete, asphalt and soil from place to place, so that no stain comes back in step
 * ao          ambient occlusion at half resolution
 * reach       multiplies every level-of-detail distance
 * air         quality of the atmosphere: mirror picture of the water, number of rain drops
 * cache       megabytes of streamed geometry kept before eviction starts
 */
const PRESETS = {
  low: { scale: 0.75, msaa: 2, shadowNear: 1024, shadowFar: 1024, shadowMoving: 512, taps: 1, patches: false, ao: false, bloom: true, anisotropy: 4, reach: 0.7, cache: 260, air: 'low' },
  medium: { scale: 0.9, msaa: 4, shadowNear: 1536, shadowFar: 1536, shadowMoving: 1024, taps: 4, patches: true, ao: true, bloom: true, anisotropy: 8, reach: 0.85, cache: 420, air: 'medium' },
  high: { scale: 1, msaa: 4, shadowNear: 2048, shadowFar: 2048, shadowMoving: 1024, taps: 6, patches: true, ao: true, bloom: true, anisotropy: 8, reach: 1, cache: 560, air: 'high' },
};

export const QUALITY_NAMES = Object.freeze(['low', 'medium', 'high', 'auto']);

/** `auto` walks along this ladder: resolution first, then distance. Everything else stays as in `high`. */
export const LADDER = Object.freeze([
  { scale: 1, reach: 1 },
  { scale: 0.9, reach: 1 },
  { scale: 0.8, reach: 1 },
  { scale: 0.7, reach: 1, air: 'medium' },
  { scale: 0.7, reach: 0.85, air: 'medium' },
  { scale: 0.7, reach: 0.7, air: 'medium' },
  { scale: 0.6, reach: 0.6, air: 'low' },
].map(Object.freeze));

/** First rung on which only the distance is shorter; used when the processor, not the graphics card, is the limit. */
const FIRST_DISTANCE_RUNG = LADDER.findIndex((r) => r.reach < 1);

export function preset(name, rung = 0) {
  if (!QUALITY_NAMES.includes(name)) throw new Error(`unknown quality "${name}"; use ${QUALITY_NAMES.join(', ')}`);
  return name === 'auto' ? { ...PRESETS.high, ...LADDER[rung] } : { ...PRESETS[name] };
}

const quantile = (sorted, n, q) => sorted[Math.min(n - 1, Math.floor(q * n))];

/** How much more a frame costs one rung further up, at most: work per pixel, and geometry that grows a little slower than the area. */
const growth = (rung) => (LADDER[rung - 1].scale / LADDER[rung].scale) ** 2 * (LADDER[rung - 1].reach / LADDER[rung].reach) ** 1.5;
const PATIENCE = 8000; // milliseconds of reserve before a step up
const MOST_PATIENCE = 900000;

/**
 * Watches the frame cost and moves along the ladder.
 *
 * sample({ cadence, cpu, gpu }) takes milliseconds of one frame (gpu may be NaN) and returns the rung to use.
 * One slow frame never changes anything: a decision needs a whole window. Going up again needs a reserve that is large enough for
 * the next rung, and a step up that has to be taken back triples the waiting time before the next attempt, so the picture does
 * not pump.
 */
export function createGovernor({ target = 1000 / 60, window = 60 } = {}) {
  const cost = new Float64Array(window);
  const busy = new Float64Array(window);
  const sorted = new Float64Array(window);
  const late = target * 1.08;
  let rung = 0;
  let n = 0;
  let calm = 0; // milliseconds of comfortable windows in a row
  let hold = 0; // milliseconds until the next decision may be taken
  let patience = PATIENCE;
  let sinceUp = Infinity;

  function sample({ cadence, cpu, gpu }) {
    hold -= cadence;
    sinceUp += cadence;
    // Without a timer query the cadence is the only sign of a busy graphics card; at a steady 60 Hz it says nothing about the reserve.
    cost[n] = Number.isFinite(gpu) ? Math.max(gpu, cpu) : cadence;
    busy[n] = cpu;
    n++;
    if (n < window) return rung;
    n = 0;
    sorted.set(cost);
    sorted.sort();
    const high = quantile(sorted, window, 0.75);
    sorted.set(busy);
    sorted.sort();
    const processor = quantile(sorted, window, 0.75);
    const timed = Number.isFinite(gpu);
    const limit = timed ? target * 0.93 : late;
    if (high > limit && hold <= 0 && rung < LADDER.length - 1) {
      const processorBound = processor > target * 0.75 && processor > high * 0.9;
      rung = processorBound ? Math.max(rung + 1, FIRST_DISTANCE_RUNG) : rung + 1;
      if (sinceUp < 12000) patience = Math.min(MOST_PATIENCE, patience * 3);
      calm = 0;
      hold = 2500;
      return rung;
    }
    if (rung === 0) return rung;
    // Without a timer the reserve is unknown, so a step up is only a careful try.
    calm = (timed ? high * growth(rung) < target * 0.88 : high < late) ? calm + window * target : 0;
    if (calm > (timed ? patience : patience * 2.5) && hold <= 0) {
      rung--;
      calm = 0;
      sinceUp = 0;
      hold = 1500;
    }
    return rung;
  }

  return {
    sample,
    get rung() {
      return rung;
    },
    reset() {
      rung = 0;
      n = 0;
      calm = 0;
      hold = 0;
      patience = PATIENCE;
      sinceUp = Infinity;
    },
  };
}
