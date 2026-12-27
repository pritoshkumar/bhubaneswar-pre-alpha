// Whole numbers in which places are written down: names, kinds and units shared by the bake (layout/pack.js) and its reader (placed.js).
import { archetypes } from './catalogue.js';

/** Order of the archetypes in item rows. */
export const NAMES = Object.keys(archetypes);
export const WIRES = ['ab', 'ht', 'fibre', 'drop'];
export const ACTS = ['rest', 'stand', 'stroll', 'roam', 'flock', 'perch', 'wade', 'swim'];
export const CLIPS = ['stand', 'talk', 'squat', 'sit'];
