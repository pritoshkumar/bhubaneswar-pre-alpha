// Supplemental facade parts for ordinary buildings. Every part is a pure function
//     part({ bay, depth, style, seed, lod, look?, kind?, ... }) -> MeshData        (world coordinates, contract section 4)
// See core.js for the bay, WORKER_HANDOFF.md for how the building pipeline plugs them in. All of it is modelled detail.
import { awning, balcony, chhajja, drainpipe, railing } from './projections.js';
import { door, shopNiche, shutter, windowUnit } from './openings.js';
import { lateriteFace, lateritePlinth, quoins } from './masonry.js';
import { shopFront } from './shopfront.js';
import { verandah } from './verandah.js';

export { bayFrame, bayOnEdge, lookFor } from './core.js';
export { awning, balcony, bracketDrop, chhajja, drainpipe, railing } from './projections.js';
export { door, leafReach, shopNiche, shutter, windowUnit } from './openings.js';
export { lateriteFace, lateritePlinth, quoins } from './masonry.js';
export { shopFront, shopFrontLayout, shopSignSlot } from './shopfront.js';
export { backBay, notchRing, stepsTo, verandah, verandahColliders, verandahLayout } from './verandah.js';
export { buildingLook, paintFor, paintOrder, shopUnits, splitBays } from './variety.js';
export { edgeFrame, fitRect, gapAhead, neighboursOf, place, quadInside, reach, rectInside, ROAD_CLEAR, streetRoom } from './site.js';

/**
 * role: hole  the caller leaves the bay open in the wall at lod 0 (at lod 1 the wall is unbroken)
 *       wall  the part IS the wall face of the bay, do not draw another one
 *       add   stands on or in front of a finished wall
 */
export const parts = {
  window: { role: 'hole', build: windowUnit },
  door: { role: 'hole', build: door },
  shutter: { role: 'hole', build: shutter },
  shopNiche: { role: 'hole', build: shopNiche },
  shopFront: { role: 'wall', build: shopFront },
  verandah: { role: 'wall', build: verandah },
  lateriteFace: { role: 'wall', build: lateriteFace },
  lateritePlinth: { role: 'wall', build: lateritePlinth },
  quoins: { role: 'add', build: quoins },
  awning: { role: 'add', build: awning },
  chhajja: { role: 'add', build: chhajja },
  railing: { role: 'add', build: railing },
  balcony: { role: 'add', build: balcony },
  drainpipe: { role: 'add', build: drainpipe },
};
