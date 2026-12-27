// Which way each monument faces. world.landmarks[key].axisDeg is only modelled for most of these points (from the nearest street or
// from an outline). The IGNCA records state the facing as a compass word, so the axis of the data is turned by quarters until it looks
// that way: the temple keeps the mapped direction of its neighbourhood, and nothing changes once the data itself is corrected.
import { placement } from '../kit/site.js';

const BEARING = { north: 0, east: 90, south: 180, west: 270 };

/** Facing stated by a source (see evidence.js). Keys that are missing keep the axis of the data. */
export const FACING = Object.freeze({
  vaital: 'east',
  siddheswar: 'east',
  parasurameswar: 'west',
  chitrakarini: 'east',
  yameswar: 'east',
  shrine_839662021: 'west',
  shrine_1329014325: 'east',
  shrine_1329016623: 'south', // no door: the side with the steps
  shrine_1329016624: 'west',
  shrine_839662022: 'west',
  shrine_6429763985: 'east',
  shrine_6429775085: 'west',
  shrine_6429781885: 'east',
  shrine_6429788385: 'east',
  shrine_7835276902: 'east',
  shrine_7835276903: 'east',
  shrine_7835276904: 'east', // five of the eight; the other three face them
  shrine_7835276909: 'west',
  shrine_7835276910: 'west',
  shrine_7835276911: 'east',
  shrine_7835276913: 'east',
  shrine_12296076046: 'east',
  shrine_12296103542: 'north',
});

const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** axisDeg turned by quarters until it is closest to the stated side. */
export function facingAxis(key, axisDeg) {
  const want = BEARING[FACING[key]];
  if (want === undefined) return axisDeg;
  const turns = [0, 90, 180, 270].map((q) => (axisDeg + q) % 360);
  return turns.reduce((best, a) => (apart(a, want) < apart(best, want) - 1e-9 ? a : best));
}

/** Placement in the temple frame (kit/site.js) with the documented facing. */
export function standing(world, key, options) {
  const p = placement(world, key, options);
  if (!p) return null;
  const axisDeg = facingAxis(key, p.axisDeg);
  return { ...p, axisDeg, yaw: (-axisDeg * Math.PI) / 180 };
}
