// Where people come out onto the street: doors and shop fronts of the houses, gates of the yards. Read from the plans of src/arch, so
// that a slab over the drain or a cement pad lies in front of a real door and not beside it.
import { plansOf } from '../arch/plan.js';
import { plotsOf } from '../arch/plots.js';
import { CHUNK } from '../world/world.js';

const PAD = 6; // metres around the chunk; a door further away has no drain of this chunk before it
const HALF_DOOR = 0.55;

/** [{ kind: 'door' | 'shop' | 'gate', a: [x, z], b: [x, z] }] in and around a chunk, a-b = the opening in plan. */
export function openingsNear(world, cx, cz) {
  const [x0, z0] = [cx * CHUNK - PAD, cz * CHUNK - PAD];
  const out = [];
  for (const b of world.query('buildings', x0, z0, x0 + CHUNK + 2 * PAD, z0 + CHUNK + 2 * PAD)) {
    if (b.landmark || b.backdrop) continue;
    for (const p of plansOf(world, b)) {
      const add = (kind, { a, u }, s0, s1) => out.push({ kind, a: [a[0] + u[0] * s0, a[1] + u[1] * s0], b: [a[0] + u[0] * s1, a[1] + u[1] * s1] });
      for (const it of p.items) if (it.part === 'shopFront') add('shop', it.e, it.s0, it.s1);
      if (p.door) add('door', p.door.e, p.door.s - HALF_DOOR, p.door.s + HALF_DOOR);
    }
  }
  for (const w of plotsOf(world, cx, cz)) {
    const g = w.gate && gateway(w);
    if (g) out.push(g);
  }
  return out;
}

/** The gate of a plot wall: gate.s = metres along the front of the wall. */
function gateway({ pts, gate }) {
  let from = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [p, q] = [pts[i].p, pts[i + 1].p];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (gate.s < from + l || i + 2 === pts.length) {
      const half = Math.min(gate.width / 2, l / 2);
      const mid = Math.min(l - half, Math.max(half, gate.s - from));
      const at = (s) => [p[0] + ((q[0] - p[0]) * s) / l, p[1] + ((q[1] - p[1]) * s) / l];
      return { kind: 'gate', a: at(mid - half), b: at(mid + half) };
    }
    from += l;
  }
  return null;
}
