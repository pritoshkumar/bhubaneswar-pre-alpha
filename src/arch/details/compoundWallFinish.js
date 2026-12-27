// REPRESENTATIVE finish of the modelled masonry yard walls: how much one wall has aged differently from the next. No wall of the town
// was surveyed, and no tone here is the colour of a real wall or house. Colour only: nothing here makes, moves or removes a vertex. The paint or
// stone of a wall stays what plots.js chose; a tone darkens it or shifts it a little. Own random stream, so gates, bills and shards stay put.
import { Rng, hash32 } from '../../shared/rng.js';
import { DUST } from '../style.js';

/** [multiplier of the wall colour, weight], never above 1. */
export const TONES = {
  // as cut, greyed, long exposed, ochre, mossy
  laterite: [[[1, 1, 1], 3], [[0.88, 0.89, 0.9], 3], [[0.78, 0.76, 0.75], 2], [[1, 0.91, 0.82], 2], [[0.85, 0.9, 0.8], 1]],
  // fresh coat, grimy, dusty, damp grey: close to white, so that a paint stays the same paint
  plaster: [[[1, 1, 1], 3], [[0.91, 0.91, 0.89], 2], [[0.98, 0.93, 0.86], 2], [[0.89, 0.92, 0.93], 2]],
  brick: [[[1, 1, 1], 3], [[0.86, 0.84, 0.84], 2], [[1, 0.92, 0.86], 2], [[0.89, 0.93, 0.95], 1]],
};
const CELL = 3; // metres between the points of the damp pattern

const corner = (i, k) => hash32(i, k, 'wall damp') / 4294967296;
const ease = (t) => t * t * (3 - 2 * t);
/** Smooth value 0..1 over the ground, the same whichever wall, chunk or level of detail asks. */
export function damp(x, z) {
  const [i, k] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  const [s, t] = [ease(x / CELL - i), ease(z / CELL - k)];
  const row = (j) => corner(i, j) + (corner(i + 1, j) - corner(i, j)) * s;
  return row(k) + (row(k + 1) - row(k)) * t;
}

/** The finish of one wall: body(rgb, x, z) for its faces above the foot, foot(rgb, x, z) where rain throws red earth at it. */
export function finishOf(seed, family) {
  const r = new Rng(hash32(seed, 'finish'));
  const tone = r.weighted(TONES[family]);
  const value = r.range(0.94, 1);
  const patch = r.range(0.08, 0.18); // how strongly damp shows along this wall
  const dust = r.range(0.05, 0.55);
  const body = (rgb, x, z) => {
    const k = value * (1 - patch * damp(x, z));
    return rgb.map((v, i) => v * tone[i] * k);
  };
  const foot = (rgb, x, z) => body(rgb, x, z).map((v, i) => v * (1 - dust * (1 - DUST[i])));
  return { body, foot };
}
