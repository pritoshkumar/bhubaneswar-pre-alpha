// Where everything stands: things, wires, homes of the animals and places for people, chunk by chunk. MODELLED, but for the few things that
// say `src: 'mapped'`: their position is published, their shape is not.
//
// For the published world the answers lie on disk (placed_baked.js); they are used only if they were made for exactly this world. For any other
// world they are worked out when a chunk is asked for the first time. Both ways give the same numbers: they pass through the same rows.
import { keyOf } from '../signs/placements.js';
import { PLACED } from './placed_baked.js';
import { ACTS, CLIPS, NAMES, WIRES } from './rows.js';

// Working places out needs half of the modules of the town: houses, trees, signs, shrines, lanes. The published world must have its places
// also while one of them does not load, so this part comes in on its own.
const planner = await import('./layout/pack.js').catch((error) => ({ error }));

function fresh(world, cx, cz) {
  if (planner.error) throw new Error(`no places are baked for this world, and src/props/layout does not load: ${planner.error.message}`, { cause: planner.error });
  return planner.pack(world, cx, cz);
}

const groups = (list, n) => Array.from({ length: list.length / n }, (_, i) => list.slice(i * n, i * n + n));

/** Things whose position comes from a published point (a bench of the map, a photograph of the stored chariot wheels), a few metres apart from it. */
const MAPPED = { bench_concrete: (world, x, z) => world.pois.some((p) => p.kind === 'bench' && Math.hypot(p.x - x, p.z - z) < 3.1), chariot_store: () => true };

function unpack(world, cx, cz, [items, wires, homes, spots, hung = []], names) {
  const at = `${cx}:${cz}`;
  const m = (v) => v / 100;
  return {
    items: [...groups(items, 5), ...groups(hung, 6)].map(([name, x, y, z, yaw, roll], i) => ({
      id: `prop:${at}:${i}`, archetype: names[name], x: m(x), y: m(y), z: m(z), yaw: yaw / 1000, ...(roll !== undefined && { roll: roll / 1000 }),
      src: MAPPED[names[name]]?.(world, m(x), m(z)) ? 'mapped' : 'modelled',
    })),
    wires: groups(wires, 9).map(([kind, ax, ay, az, bx, by, bz, sag, roof]) => ({ kind: WIRES[kind], a: [ax, ay, az].map(m), b: [bx, by, bz].map(m), sag: sag / 1000, roof: roof ? m(roof) : null })),
    homes: homes.map(([act, body, x, y, z, yaw, side, pts, perches], i) => ({
      id: `animal:${at}:${i}`, act: ACTS[act], body, x: m(x), y: m(y), z: m(z), yaw: m(yaw), side, pts: groups(pts.map(m), 3), perches: groups(perches.map(m), 4),
    })),
    spots: spots.map(([clip, x, z, yaw, y, ...p]) => ({
      x: m(x), z: m(z), yaw: yaw / 1000, clip: CLIPS[clip], ...(y && { y: m(y) }), ...(p.length && { partner: { x: m(p[0]), z: m(p[1]), yaw: p[2] / 1000 } }),
    })),
  };
}

const known = new WeakMap();
const EMPTY = [[], [], [], [], []];

/** What a world holds: { baked: boolean, ready(cx, cz): nothing has to be worked out, at(cx, cz) -> { items, wires, homes, spots } } */
export function placed(world) {
  if (known.has(world)) return known.get(world);
  const baked = PLACED.world === keyOf(world);
  const chunks = new Map();
  const store = {
    baked,
    ready: (cx, cz) => baked || chunks.has(`${cx},${cz}`),
    at(cx, cz) {
      const key = `${cx},${cz}`;
      if (!chunks.has(key)) chunks.set(key, baked ? unpack(world, cx, cz, PLACED.chunks[key] ?? EMPTY, PLACED.names) : unpack(world, cx, cz, fresh(world, cx, cz), NAMES));
      return chunks.get(key);
    },
  };
  known.set(world, store);
  return store;
}
