// A small temple is a list of units in its own frame (entrance towards -z). The same list gives the mesh and the colliders,
// so everything that is drawn is solid and nothing else is. Unit kinds: tower, hall, terrace, porch, plinth, pit, block and small things.
import { cyl, prism, trs } from '../deps.js';
import { frameSolids } from '../kit/ornament.js';
import { placeColliders, rect } from '../kit/site.js';
import { ruin } from './annex.js';
import { terraceRoof, terracedHall } from './early.js';
import { greatHall, greatTower } from './great.js';
import { DEEP, bell, pennant, plinth, porch, steppedHall, steps, tower, trident, tulsi } from './small.js';

const DRAW = {
  tower,
  hall: steppedHall,
  great: greatTower,
  greathall: greatHall,
  terrace: terracedHall,
  porch,
  plinth,
  steps,
  pit: drawPit,
  ruin,
  /** Plain masonry box: links between units, low kerbs. */
  block: (b, detail, { w, d, h, look }) => b.use(look.material, look.band ?? look.tint).box(-w / 2, -DEEP, -d / 2, w / 2, h, d / 2, ['bottom']),
  bell: (b, detail, { r = 0.09 }) => detail === 0 && bell(b, r),
  trident: (b, detail, { h, tint }) => detail === 0 && trident(b, h, tint),
  flag: (b, detail, { h, rgb = [206, 74, 36] }) => pennant(b, h, rgb, detail),
  tulsi: (b, detail, { tint = [236, 226, 206], seed = 5 }) => detail < 2 && tulsi(b, tint, seed),
  /** A whole plan turned and moved inside another one. */
  group: (b, detail, u) => drawPlan(b, detail, u.plan),
  /** Anything special brings its own draw(b, detail) and solids(tag). */
  custom: (b, detail, u) => u.draw(b, detail),
};

/** Draws the units of a plan at the origin of the current frame. x, at (along the axis), y and yaw place each unit. */
export function drawPlan(b, detail, units) {
  for (const u of units) b.at(trs(u.x ?? 0, u.y ?? 0, u.at ?? 0, u.yaw ?? 0), () => DRAW[u.kind](b, detail, u));
}

/** Low parapet round a sunken place. The ground of the world is level, so the depth is only suggested: dark floor and iron bars. */
function drawPit(b, detail, { w, d, h, look, open }) {
  const t = 0.16;
  const paint = () => b.use(look.material, look.band ?? look.tint);
  paint();
  if (detail === 2) return b.box(-w / 2, -DEEP, -d / 2, w / 2, h * 0.9, d / 2, ['bottom']);
  b.box(-w / 2, -DEEP, -d / 2, -w / 2 + t, h, d / 2, ['bottom']);
  b.box(w / 2 - t, -DEEP, -d / 2, w / 2, h, d / 2, ['bottom']);
  b.box(-w / 2 + t, -DEEP, d / 2 - t, w / 2 - t, h, d / 2, ['bottom', 'east', 'west']);
  const [x, z] = [w / 2 - t, d / 2 - t];
  const gate = open ? Math.min(1, w - 2 * t) : 0;
  if (gate < w - 2 * t - 0.05) {
    b.box(-x, -DEEP, -d / 2, -gate / 2, h, -z, ['bottom', 'west']);
    b.box(gate / 2, -DEEP, -d / 2, x, h, -z, ['bottom', 'east']);
  }
  b.use('flat', [20, 18, 16], 0.5).quad([-x, 0.06, z], [x, 0.06, z], [x, 0.06, -z - (gate ? t * 0.4 : 0)], [-x, 0.06, -z - (gate ? t * 0.4 : 0)]);
  if (detail) return b;
  b.use('metal_paint', [58, 60, 58]);
  const n = Math.round((2 * z) / 0.17);
  for (let i = 1; i < n; i++) {
    const q = -z + (2 * z * i) / n;
    b.box(-x, 0.62 * h, q - 0.011, x, 0.62 * h + 0.022, q + 0.011, ['east', 'west']);
  }
  if (gate) for (let i = 0; i <= 8; i++) b.box(-gate / 2 + (gate * i) / 8 - 0.012, 0.06, -d / 2 + 0.05, -gate / 2 + (gate * i) / 8 + 0.012, h - 0.03, -d / 2 + 0.08, ['bottom']);
  return b;
}

const box = (u, w, d, y0, y1, tag, walk) => {
  const c = Math.cos(u.yaw ?? 0);
  const s = Math.sin(u.yaw ?? 0);
  const ring = rect(-w / 2, -d / 2, w / 2, d / 2).map(([x, z]) => [(u.x ?? 0) + c * x + s * z, (u.at ?? 0) - s * x + c * z]);
  return prism(ring, (u.y ?? 0) + y0, (u.y ?? 0) + y1, tag, walk);
};

/** Colliders of a plan in the temple frame. */
export function solidsOf(units, tag) {
  const out = [];
  const name = `${tag}:temple`;
  for (const u of units) {
    const d = u.d ?? u.w;
    if (u.kind === 'greathall') out.push(...frameSolids({ ...u, width: u.w, depth: d }, { x: u.x, y: u.y, z: u.at }, name));
    if (u.kind === 'tower' || u.kind === 'great') out.push(box(u, 1.02 * u.w, 1.02 * d, -DEEP, u.wall + u.spire, name));
    else if (u.kind === 'hall' || u.kind === 'greathall') out.push(box(u, 1.02 * u.w, 1.02 * d, -DEEP, u.wall + 0.7 * u.roof, name));
    else if (u.kind === 'terrace') out.push(box(u, u.w + 0.06, d + 0.06, -DEEP, u.wall + 0.7 * terraceRoof({ run: 0.23 * Math.min(u.w, d), ...u, d }).top, name));
    else if (u.kind === 'porch') out.push(prism(rect((u.x ?? 0) - u.w / 2, u.z - u.depth, (u.x ?? 0) + u.w / 2, u.z + 0.05), -DEEP, (u.y ?? 0) + u.h, name));
    else if (u.kind === 'block') out.push(box(u, u.w, d, -DEEP, u.h, name));
    else if (u.kind === 'pit') out.push(box(u, u.w, d, -DEEP, Math.max(0.8, u.h), name)); // nobody climbs over the parapet
    else if (u.kind === 'plinth') {
      const x0 = u.x ?? 0;
      out.push(prism(rect(x0 - u.half - 0.03, u.z0 - 0.03, x0 + u.half + 0.03, u.z1 + 0.03), -DEEP, u.h, `${tag}:plinth`, true));
    } else if (u.kind === 'steps') {
      u.levels.forEach((y, i) => out.push(prism(rect((u.x ?? 0) - u.w / 2, u.z - (i + 1) * u.run, (u.x ?? 0) + u.w / 2, u.z - i * u.run), -DEEP, y, `${tag}:step`, true)));
    } else if (u.kind === 'tulsi') out.push(box(u, 0.72, 0.72, -DEEP, 1, `${tag}:altar`));
    else if (u.kind === 'trident' || u.kind === 'flag') out.push(cyl(u.x ?? 0, u.at ?? 0, 0.05, (u.y ?? 0) - 0.3, (u.y ?? 0) + u.h, `${tag}:post`));
    else if (u.kind === 'ruin') out.push(box(u, u.w + 0.06, d + 0.06, -DEEP, u.h, name));
    else if (u.kind === 'group') out.push(...placeColliders(solidsOf(u.plan, tag), { x: u.x ?? 0, y: u.y ?? 0, z: u.at ?? 0, yaw: u.yaw ?? 0 }));
    else if (u.kind === 'custom') out.push(...placeColliders(u.solids(tag), { x: u.x ?? 0, y: u.y ?? 0, z: u.at ?? 0, yaw: u.yaw ?? 0 }));
  }
  return out;
}

/**
 * Steps from the ground up to a platform of height top whose front edge lies at z. ground(x, z) is the height of the terrain in the
 * temple frame. Every rise is small enough to walk up; on a slope there are more or fewer steps.
 */
export function stairsTo(ground, { x = 0, z, w, top, look, run = 0.32, rise = 0.3 }) {
  const n = Math.ceil((top - ground(x, z - run)) / rise) - 1;
  if (n < 1) return [];
  const drop = (top - ground(x, z - (n + 1) * run)) / (n + 1);
  return [{ kind: 'steps', x, z, w, run, look, levels: Array.from({ length: n }, (_, i) => top - (i + 1) * drop) }];
}
