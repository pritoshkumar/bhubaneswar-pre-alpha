import { placement, templeSite } from '../kit/site.js';
import { precinctSite } from '../kit/precinct.js';
import * as temple from './temple.js';

// Coarse streaming box around the mapped outline (way/839657004); exact positions come from the world data.
const bounds = { minX: -264, minZ: 15, maxX: -192, maxZ: 83 };

export const sites = [
  // Only a point is mapped for the temple itself, so it is centred in its precinct: modelled position.
  templeSite({ key: 'ananta_vasudeva', bounds, where: (w) => placement(w, 'ananta_vasudeva', { centre: 'precinct', maxLength: 60 }), draw: temple.draw, solids: temple.solids }),
  // Wall layout is unknown (ledger); height and thickness are modelled.
  precinctSite({ landmark: 'ananta_vasudeva', bounds, spec: { height: 2, thickness: 0.5, coping: 'slanted', material: 'laterite' } }),
];
