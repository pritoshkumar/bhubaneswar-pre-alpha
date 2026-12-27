// Small arrangements that belong together. Local frame: x along the street (the prop's own +x), z = metres away from the street edge.
// Every scene has one main thing, which must fit, and company that is left out where there is no room for it.
import { archetypes } from '../catalogue.js';
import { motors } from '../models/motors.js';
import { PASS, SHUT, upright } from './site.js';

const Q = Math.PI / 2;
const EDGE = 0.05; // everything stays this far off the paving, or off the drain beside it ...
const OVER = 0.22; // ... but an awning, above 1.9 m, may hang this far over it
const WALL = 0.05; // gap to a wall that something is pushed back to

/** Reach of a prop towards the street and away from it, turned by a multiple of a quarter: [front, back] of its ground, front of
 * what reaches out above it, back of its upright solid parts]. */
function extent(name, turn = 0) {
  const { foot, size, solid } = archetypes[name];
  const side = Math.round(turn / Q) & 3;
  const of = ([x0, z0, x1, z1]) => [[z0, z1], [-x1, -x0], [-z1, -z0], [x0, x1]][side];
  return [...of(foot), of(size)[0], Math.max(-Infinity, ...solid.filter(upright).map((s) => of(s)[1]))];
}

/** z of a prop that stands at the street edge, and the depth it needs there. */
const atEdge = (name, turn, edge = EDGE) => {
  const [front, , far] = extent(name, turn);
  return Math.max(edge - front, -OVER - far);
};
const depth = (name, turn, edge) => atEdge(name, turn, edge) + extent(name, turn)[1] + WALL;
const atWall = (name, turn, room) => room - WALL - extent(name, turn)[1];

/** z of the main thing: at the street edge or `back` metres behind it, or at the wall where the gap behind it would be one that somebody gets stuck in. */
function seat(name, turn, room, back = 0) {
  const z = atEdge(name, turn) + back;
  const gap = room - z - extent(name, turn)[3];
  return gap < PASS + 0.02 && (back || gap > SHUT - 0.02) ? atWall(name, turn, room) : z;
}

const cycle = (rng) => rng.pick(['bicycle_wall_black', 'bicycle_wall_green']);
const standing = (rng, x, n) => Array.from({ length: n }, (_, i) => [rng.pick(['bicycle_stand_black', 'bicycle_stand_red']), x + i * 0.64, 1.06 + rng.range(-0.06, 0.06), Math.PI + rng.range(-0.08, 0.08)]);
/** Bicycles beside something: on their stands where there is room, otherwise leaning on the wall. */
const cycles = (rng, x, n, room) => (room > 2.15 ? standing(rng, x, n) : [[cycle(rng), x, atWall('bicycle_wall_black', 0, Math.min(room, 2)), 0]]);
/** Scooters and motorcycles; at two houses of three somebody has one. */
const MOTORS = Object.keys(motors);
/** A thing that may stand anywhere across the strip, but not in the wall. */
const loose = (name, x, z, turn, room) => [name, x, Math.min(z, atWall(name, 0, room)), turn];
const bench = (rng, x, room) => (room > 2 ? ['bench_wood', x, 1.15, Q + rng.range(-0.08, 0.08)] : ['bench_wood', x, atWall('bench_wood', 0, room), rng.range(-0.04, 0.04)]);

/** main: names or [name, turn], one is drawn; company(rng, room, main, z) -> parts; lean: what it stands against;
 * back: metres kept to the street. */
const HOME = ['house', 'yard']; // where somebody lives behind the wall
const ANY = [...HOME, 'fence'];
const SCENES = {
  tea: {
    main: ['tea_stall_a', 'tea_stall_b'],
    company: (rng, room) => {
      const s = rng.chance(0.5) ? 1 : -1;
      return [
        bench(rng, s * 2.3, room),
        ...(rng.chance(0.6) ? [loose(rng.pick(['chair_red', 'chair_blue']), s * 3.4, 0.55, s * -Q + rng.range(-0.4, 0.4), room)] : []),
        loose(rng.pick(['crates', 'drums', 'sacks']), -s * 2.2, 1.9, rng.range(-0.06, 0.06), room),
        ...(rng.chance(0.4) ? cycles(rng, -s * 3.9, 1, room) : []),
      ];
    },
  },
  cabin: {
    main: ['cabin_green', 'cabin_blue'],
    company: (rng, room) => {
      const s = rng.chance(0.5) ? 1 : -1;
      return [loose(rng.pick(['crates', 'chair_red', 'drums']), s * 1.6, 1.35, rng.range(-0.1, 0.1), room), ...(rng.chance(0.45) ? [bench(rng, -s * 1.75, room)] : [])];
    },
  },
  snack: { main: ['snack_cart'], company: (rng, room) => (rng.chance(0.6) ? [loose('chair_red', rng.pick([-1.65, 1.75]), 0.9, rng.range(-0.8, 0.8), room)] : []) },
  fruit: { main: ['fruit_cart'], company: (rng, room) => (rng.chance(0.55) ? [loose('crates', rng.pick([-1.85, 2.1]), 1.0, rng.range(-0.08, 0.08), room)] : []) },
  vegetables: {
    main: ['vegetable_cart'],
    company: (rng, room) => [...(rng.chance(0.6) ? [loose('sacks', rng.pick([-2.15, 1.95]), 1.0, 0, room)] : []), ...(rng.chance(0.3) ? [loose('baskets', rng.pick([-2.0, 1.6]), 0.4, 0, room)] : [])],
  },
  cane: { main: ['cane_press'], company: (rng, room) => (rng.chance(0.7) ? [bench(rng, 2.1, room)] : []) },
  coconut: { main: ['coconut_heap'] },
  cycle_repair: { main: ['cycle_repair'], company: (rng, room) => cycles(rng, rng.pick([-1.8, 2.3]), 1, room) },
  flowers: {
    main: ['flower_stall_a', 'flower_stall_b'],
    company: (rng, room, main, z) => [
      ...(rng.chance(0.62) ? [[main === 'flower_stall_a' ? 'flower_stall_b' : 'flower_stall_a', 2.56, z, rng.range(-0.03, 0.03)]] : []),
      ...(rng.chance(0.6) ? [['flower_mat', -2.3, atEdge('flower_mat'), rng.range(-0.05, 0.05)]] : [['coconut_heap', -2.35, atEdge('coconut_heap'), 0]]),
    ],
  },
  flower_mats: {
    main: ['flower_mat'],
    company: (rng, room, main, z) => [...(rng.chance(0.55) ? [['flower_mat', 2.0, z, rng.range(-0.06, 0.06)]] : []), ...(rng.chance(0.4) ? [loose('clay_pots', -1.85, 0.7, 0, room)] : [])],
  },
  pots: { main: ['clay_pots'], company: (rng, room, main, z) => [['clay_pots', 1.72, z, 0], ...(rng.chance(0.5) ? [loose('baskets', -1.7, z, 0, room)] : [])] },
  building_site: {
    main: ['sand_heap'],
    company: (rng, room) => {
      const s = rng.chance(0.5) ? 1 : -1;
      return [loose(rng.pick(['chips_heap', 'chips_heap', 'laterite_stack']), s * 2.75, 1.0, rng.range(-0.04, 0.04), room), loose(rng.pick(['brick_stack', 'ash_brick_stack']), -s * 2.6, 0.8, rng.range(-0.04, 0.04), room)];
    },
  },
  bricks: { main: ['brick_stack', 'ash_brick_stack', 'laterite_stack', 'laterite_stack'] },
  pump: { main: [['hand_pump', Q], ['hand_pump', -Q]] },
  tap: { main: ['tap_post'] },
  tank: { main: ['water_tank_black', 'water_tank_blue'] },
  seat: { back: 0.4, main: ['bench_concrete'], company: (rng, room, main, z) => (rng.chance(0.4) ? [['bench_concrete', 2.1, z, 0]] : []) },
  bins: { main: ['twin_bins'] },
  pillar: { main: ['feeder_pillar'] },
  parked_cart: { main: ['empty_cart', 'goods_cart'] },
  cycle_wall: { lean: ANY, main: ['bicycle_wall_black', 'bicycle_wall_green'], company: (rng, room, main, z) => (rng.chance(0.3) ? [[cycle(rng), 1.95, z, 0]] : []) },
  cycle_stand: { main: [['bicycle_stand_black', Math.PI], ['bicycle_stand_red', Math.PI]], company: (rng) => standing(rng, 0.64, rng.int(0, 2)) },
  motor_wall: { lean: ANY, main: MOTORS.flatMap((m) => [[m, 0], [m, 2 * Q]]), company: (rng, room, main, z) => (rng.chance(0.3) ? [[rng.pick(MOTORS), 2.2, z, 0]] : []) },
  motor_row: { main: MOTORS.flatMap((m) => [[m, Q], [m, -Q]]), company: (rng, room, main, z) => Array.from({ length: rng.int(0, 2) }, (_, i) => [rng.pick(MOTORS), 0.95 * (i + 1), z + 0.03, rng.pick([Q, -Q]) + rng.range(-0.1, 0.1)]) },
  plants: { lean: HOME, main: ['plant_pots_a', 'plant_pots_b', 'plant_pots_c'], company: (rng, room, main, z) => (rng.chance(0.3) ? [[rng.pick(['plant_pots_b', 'plant_pots_c']), 1.6, z, Math.PI]] : []) },
  goods: { lean: HOME, main: ['drums', 'sacks', 'brooms', 'mats', 'crates', 'baskets'] },
  washing: { main: ['cloth_line'] },
};

/** The main things of each scene and the metres they need between the street edge and a wall; what leans on the wall may touch the edge. */
const MAINS = Object.fromEntries(Object.entries(SCENES).map(([k, { main, lean }]) => [k, main.map((m) => [m].flat()).map(([name, turn = 0]) => ({ name, turn, deep: depth(name, turn, lean ? 0 : EDGE) }))]));
const roomy = (scene, room) => MAINS[scene].filter((m) => m.deep <= room);

/** Can the scene stand in a strip this wide that ends at `by`, see stripBeside? */
export const fits = (scene, room, by) => roomy(scene, room).length > 0 && (SCENES[scene].lean?.includes(by) ?? true);

/** Parts of a scene for a strip of `room` metres: [[archetype, x, z, turn], ...], the main thing first. */
export function arrange(scene, rng, room) {
  const { company, lean, back } = SCENES[scene];
  const { name, turn } = rng.pick(roomy(scene, room));
  const z = lean ? atWall(name, turn, room) : seat(name, turn, room, back);
  return [[name, 0, z, turn], ...(company?.(rng, room, name, z) ?? [])];
}
