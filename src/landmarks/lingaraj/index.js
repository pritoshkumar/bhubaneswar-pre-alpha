import { placement, templeSite } from '../kit/site.js';
import { precinctSite } from '../kit/precinct_lingaraj.js';
import { courtSite } from './court.js';
import { weatherWall } from './stonework.js';
import * as temple from './temple.js';
import * as view from './viewing_platform.js';

// Coarse streaming box around the mapped precinct (way/225868292) with a margin; exact positions come from the world data.
const bounds = { minX: -562, minZ: 188, maxX: -338, maxZ: 396 };

/** The kit's wall and gates with rain stains in the vertex colours; geometry, colliders and sign slots are untouched. */
const weathered = (site) => ({ ...site, lods: site.lods.map((l) => ({ ...l, build: (world) => l.build(world).map(weatherWall) })) });

export const sites = [
  templeSite({ key: 'lingaraj', bounds, where: (w) => placement(w, 'lingaraj', { centre: 'footprint', maxLength: 90 }), draw: temple.draw, solids: temple.solids }),
  templeSite({ key: 'lingaraj:viewing_platform', landmark: 'lingaraj', bounds, where: view.locate, draw: view.draw, solids: view.solids }),
  courtSite(bounds),
  // Thickness 2.3 m and slanted coping: F-LING-004. Height unknown (F-LING-005): 4.2 m is modelled.
  weathered(precinctSite({ landmark: 'lingaraj', bounds, spec: { height: 4.2, thickness: 2.3, coping: 'slanted', material: 'laterite', tint: [169, 185, 198], grandGate: true, portals: true } })),
];

/** Slots for lettering on the gate structures: [{ id, kind, landmark, center, normal, width, height }], empty without a main gate. */
export const gateSignSlots = (world) => sites.flatMap((s) => s.signSlots?.(world) ?? []);
