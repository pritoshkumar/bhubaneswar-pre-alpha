// Colliders of a building, from the same plan as its walls.
import { cyl, prism } from '../shared/colliders.js';
import { notchRing, verandahColliders } from './details/index.js';
import { argsOf } from './lay.js';
import { stepsOf } from './plan.js';

/** Solids of one house, or of all houses in a plan that covers a whole outline (see planOf). */
export function solidsOf(p) {
  if (p.houses) return p.houses.flatMap(solidsOf);
  const tag = `building:${p.b.id}`;
  // Verandas are cut from the highest edge number down, so that the numbers of the edges still to come stay valid.
  const notches = [...p.notches].sort((a, b) => b.e.i - a.e.i);
  const ring = notches.reduce((r, n) => notchRing(r, n.e.i, n.s0, n.s1, n.depth), p.b.ring);
  const out = [prism(ring, p.base, p.top, tag)];
  for (const n of notches) out.push(...verandahColliders(argsOf(p, n.item), p.base, tag));
  out.push(...stepsOf(p));
  if (p.tulsi) out.push(cyl(p.tulsi[0], p.tulsi[1], 0.33, p.tulsi[2] - 0.2, p.tulsi[2] + 1.38, `${tag}:tulsi`));
  return out;
}
