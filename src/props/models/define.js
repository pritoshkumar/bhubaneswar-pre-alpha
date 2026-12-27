// Turns a build function into a contract archetype and keeps what the layout needs to know about it.
import { MeshBuilder } from '../../shared/mesh.js';
import { hash32, makeRng } from '../../shared/rng.js';
import { bakeAO, weather } from '../parts.js';

const once = (make) => {
  let mesh;
  return () => (mesh ??= make());
};

/**
 * build(b, d, rng): d = 0 near, 1 middle, 2 far. The same seed is used at every level so that heights and colours agree.
 *
 * near, mid, far  distances at which the next level takes over; the last one given is where the prop disappears
 * solid           collision shapes in the local frame: [x0, z0, x1, z1, y0, y1] boxes or { x, z, r, y0, y1 } posts. walk: true = may be stepped on
 * cloth           hanging cloth that nobody walks through, in the same form as solid. Only chunkColliders reads it: the placing rules judge gaps by
 *                 `solid`, and with the cloth in there things would move in 122 chunks, away from the places in placed_baked.js
 * worn            how bleached and dusty it is, see weather() in parts.js
 * foot            [x0, z0, x1, z1] ground it stands on; only given where an awning (above 1.9 m) or a handlebar reaches further
 * size            the same with everything that reaches out; of poles and lamps, whose arms are above 4 m, only the shaft
 * spots           places for people in the local frame: [{ x, z, yaw, clip, y?, own?, partner? }] (yaw 0 looks at -z, the street side); own = in
 *                 or on the thing itself; a list of such places means the first one that is free
 */
export function model(name, build, { near = 26, mid = 110, far, shadow = true, ao = true, worn, solid = [], cloth, size, foot = size, spots = [], light, sway } = {}) {
  const level = (d) => once(() => {
    const b = new MeshBuilder();
    build(b, d, makeRng(hash32('prop', name)));
    const mesh = weather(b.build(), worn);
    return ao && d < 2 ? bakeAO(mesh, { cell: d ? 0.09 : undefined }) : mesh;
  });
  const lods = [{ maxDist: near, build: level(0) }, { maxDist: mid, build: level(1) }];
  if (far) lods.push({ maxDist: far, build: level(2) });
  const out = { castShadow: shadow, lods, solid, foot, size, spots };
  if (cloth) out.cloth = cloth;
  if (light) out.light = light;
  if (sway) out.sway = sway;
  return out;
}
