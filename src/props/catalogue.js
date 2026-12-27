// Every static prop by name. The layout reads size, foot, solid, spots and light from here; the renderer reads castShadow and lods.
import { carts } from './models/carts.js';
import { motors } from './models/motors.js';
import { piles } from './models/piles.js';
import { power } from './models/power.js';
import { stalls } from './models/stalls.js';
import { street } from './models/street.js';

export const archetypes = { ...stalls, ...power, ...carts, ...street, ...piles, ...motors };
