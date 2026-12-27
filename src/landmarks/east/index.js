// Mukteswar with its torana, and Rajarani. The other temples of this group (Siddheswar, Kedar Gouri, Parasurameswar)
// were not part of this assignment; the kit covers their types.
import { placement, templeSite } from '../kit/site.js';
import { precinctSite } from '../kit/precinct.js';
import * as mukteswar from './mukteswar.js';
import * as rajarani from './rajarani.js';
import * as torana from './torana.js';

// Coarse streaming boxes; exact positions come from the world data.
const MUKT = { minX: 190, minZ: -250, maxX: 330, maxZ: -130 };
const RAJA = { minX: 500, minZ: -440, maxX: 680, maxZ: -190 };
const atMukteswar = (w) => placement(w, 'mukteswar', { centre: 'footprint', maxLength: 25 });

export const sites = [
  templeSite({ key: 'mukteswar', bounds: MUKT, where: atMukteswar, draw: mukteswar.draw, solids: mukteswar.solids }),
  templeSite({ key: 'mukteswar:torana', landmark: 'mukteswar', bounds: MUKT, where: atMukteswar, draw: torana.draw, solids: torana.solids }),
  templeSite({ key: 'rajarani', bounds: RAJA, draw: rajarani.draw, solids: rajarani.solids }),
  // Outer boundaries: laterite documented for Rajarani (F-RAJA-003) and for the Siddheswar side (F-MUKT-005); size modelled.
  precinctSite({ landmark: 'mukteswar', bounds: MUKT, spec: { height: 1.2, thickness: 0.45, coping: 'slanted', material: 'laterite' } }),
  precinctSite({ landmark: 'rajarani', bounds: RAJA, spec: { height: 1.5, thickness: 0.5, coping: 'slanted', material: 'laterite' } }),
];

// Site-owned low garden borders, restricted to four mapped Mukteswar garden rings.
export { gardenMeshes as chunkMeshes, gardenArchetypes as archetypes } from './mukteswar_gardens.js';
