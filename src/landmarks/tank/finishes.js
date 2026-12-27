// Materials and tints of the tank edge. Laterite is documented for the embankment and steps (F-BIND-002); the shades are
// MODELLED. The renderer's water look comes from src/render/atmos through the material name.
import { MATERIALS } from '../../shared/materials.js';

const has = (name) => MATERIALS.some((m) => m.name === name);

/** 'water_tank' once the owner has added it, plain 'water' until then. */
export const WATER_MATERIAL = has('water_tank') ? 'water_tank' : 'water';

export const FINISH = Object.freeze({
  coping: ['laterite', [232, 222, 212]],
  landing: ['laterite', [250, 240, 230]],
  dry: ['laterite', [214, 204, 194]],
  wet: ['stone_wet', [236, 224, 208]],
  wall: ['laterite', [196, 188, 178]],
  wall_garden: ['laterite', [172, 172, 156]],
  wall_wet: ['stone_wet', [220, 214, 196]],
  island_wall: ['plaster_stained', [238, 232, 220]], // F-BIND-004: red and white parapet, paint state of 2015
  island_band: ['plaster_stained', [176, 62, 48]],
  island_floor: ['stone_paving', [236, 228, 216]],
});

/** Ground cover of the 'bank' strip behind each kind of edge. */
export const BANK_COVER = Object.freeze({
  steps: ['stone_paving', [226, 216, 202]],
  garden: ['garden_soil', [240, 246, 226]],
  worn: ['earth', [246, 240, 230]],
});

export const shade = (rgb, k) => rgb.map((c) => Math.min(255, c * k));
