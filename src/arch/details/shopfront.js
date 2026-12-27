// One complete shop unit for a ground-floor bay: wall, mouth, shutter or open niche, awning, and the free band for a sign.
// bay.y0 = shop floor, bay.y1 = underside of the storey above.
import { mergeMeshes } from '../../shared/mesh.js';
import { Rng, hash32 } from '../../shared/rng.js';
import { bayFrame, drawPart, lookFor, wallFace, panel } from './core.js';
import { shopNiche, shutter } from './openings.js';
import { awning } from './projections.js';
import { place } from './site.js';
import { SHOP_NICHE_DEPTH, SHOP_OPEN_SHARE } from './style.js';

/**
 * nicheFits: the caller has checked with rectInside() that SHOP_NICHE_DEPTH + 0.4 m behind this bay is inside the footprint.
 * awningRoom(want, y): free reach for something whose lower edge is at height y; normally (w, y) => reach(edge, w, y - street).
 */
export function shopFrontLayout({ bay, style = 'commercial', seed = 0, nicheFits = false, awningRoom = () => 0, open }) {
  const L = bayFrame(bay).len;
  const H = bay.y1 - bay.y0;
  if (L < 1.2 || H < 2.05) throw new Error('shopFront: needs 1.2 m of front and 2.05 m of height');
  const r = new Rng(hash32(seed, 'shop'));
  const jamb = Math.min(0.3, L * 0.09);
  const head = bay.y0 + Math.min(2.4, Math.max(1.9, H - 0.75));
  const mouth = { s0: jamb, s1: L - jamb, y0: bay.y0, y1: head };
  const isOpen = nicheFits && (open ?? r.chance(SHOP_OPEN_SHARE));
  let shade = null;
  if (r.chance(0.6)) {
    const y0 = head - 0.24;
    const out = awningRoom(r.range(0.7, 1.3), y0);
    if (out > 0.35) shade = { s0: jamb * 0.4, s1: L - jamb * 0.4, y0, y1: head + 0.14, out };
  }
  const lo = head + (shade ? 0.18 : 0.08);
  const height = Math.min(0.8, bay.y1 - 0.1 - lo);
  return { L, jamb, head, mouth, open: isOpen, awning: shade, sign: height >= 0.28 ? { s0: jamb * 0.6, s1: L - jamb * 0.6, y0: lo, y1: lo + height } : null };
}

const part = (bay, r) => {
  const f = bayFrame(bay);
  return { a: place(f, r.s0, 0), b: place(f, r.s1, 0), y0: r.y0, y1: r.y1 };
};

export function shopFront(args) {
  const { bay, style = 'commercial', seed = 0, lod = 0 } = args;
  const plan = shopFrontLayout(args);
  const look = { ...lookFor(style, seed), ...args.look };
  const own = { style, seed, lod, look };
  const face = drawPart({ ...args, ...own }, 'shop_wall', ({ mb, L, y0, y1 }) => {
    mb.use(look.wall.mat, look.wall.rgb);
    if (lod) panel(mb, 0, L, y0, y1, 0);
    else wallFace(mb, 0, L, y0, y1, 0, [plan.mouth], { foot: 0.75 });
  });
  const mouth = plan.open ? shopNiche({ ...own, bay: part(bay, plan.mouth), depth: SHOP_NICHE_DEPTH, trade: args.trade }) : shutter({ ...own, bay: part(bay, plan.mouth) });
  const shade = plan.awning && awning({ ...own, bay: part(bay, plan.awning), depth: plan.awning.out });
  return mergeMeshes([face, mouth, shade]);
}

/** The free band over the shop as a contract sign slot (section 5), or null. Nothing is written here; `signs` fills it. */
export function shopSignSlot(args, id) {
  const { sign } = shopFrontLayout(args);
  if (!sign) return null;
  const f = bayFrame(args.bay);
  const [x, z] = place(f, (sign.s0 + sign.s1) / 2, 0.05);
  return { id, kind: 'fascia', center: [x, (sign.y0 + sign.y1) / 2, z], normal: [f.n[0], 0, f.n[1]], width: sign.s1 - sign.s0, height: sign.y1 - sign.y0 };
}
