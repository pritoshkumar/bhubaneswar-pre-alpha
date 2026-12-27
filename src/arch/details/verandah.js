// Raised front veranda (pinda) cut INTO the footprint: mapped outlines are roof outlines, so the plinth edge, posts and arches
// stay on the mapped front line and the house wall stands back by `depth`.
// bay.y0 = veranda floor, bay.y1 = underside of its ceiling. The house wall behind is the caller's: see backBay.
import { MAX_RISE, cyl, prism, wall } from '../../shared/colliders.js';
import { Rng, hash32 } from '../../shared/rng.js';
import { bayFrame, block, dim, drawPart, lookFor, panel, reveal, wallFace } from './core.js';
import { place } from './site.js';

const T = 0.26; // thickness of the front wall, piers and lintel

/**
 * Where everything stands; mesh, colliders and the caller's door all read this.
 * -> { posts: [s], gaps: [{ s0, s1, y0, y1, arch }], benches: [{ s0, s1, w0, w1, y1 }], entry: { s, width }, pitch }
 */
export function verandahLayout({ bay, depth = 1.5, style = 'plaster_old', seed = 0, kind }) {
  const L = bayFrame(bay).len;
  const H = bay.y1 - bay.y0;
  if (L < 1.4 || H < 2.05 || depth < 0.9) throw new Error('verandah: needs 1.4 m of front, 2.05 m of height and 0.9 m of depth');
  const r = new Rng(hash32(seed, 'verandah:layout'));
  const type = kind ?? (lookFor(style, seed).arched ? 'arcade' : 'posts');
  const n = Math.max(1, Math.round(L / r.range(1.9, 2.5)));
  const pitch = L / n;
  const head = bay.y0 + Math.min(2.45, H - 0.12);
  const pier = n > 1 ? 0.36 : 0.24;
  const gaps = type === 'arcade'
    ? Array.from({ length: n }, (_, k) => ({ s0: pitch * k + pier / 2, s1: pitch * (k + 1) - pier / 2, y0: bay.y0, y1: head, arch: Math.min(0.55, (pitch - pier) * 0.32, (head - bay.y0) - 1.85) }))
    : [{ s0: 0, s1: L, y0: bay.y0, y1: head, arch: 0 }];
  const posts = type === 'arcade' ? [] : Array.from({ length: n - 1 }, (_, k) => pitch * (k + 1));
  const slot = r.int(0, n - 1);
  const entry = { s: pitch * (slot + 0.5), width: Math.min(1.5, pitch - pier - 0.1) };
  const benches = [];
  // Sitting ledges against the house wall, clear of the door and leaving 0.8 m to walk.
  if (depth >= 1.3 && r.chance(0.6)) {
    for (const [s0, s1] of [[0, entry.s - 0.85], [entry.s + 0.85, L]]) if (s1 - s0 > 0.9) benches.push({ s0, s1, w0: -depth, w1: -depth + Math.min(0.5, depth - 0.8), y1: bay.y0 + 0.4 });
  }
  return { type, L, depth, pitch, gaps, posts, benches, entry, head };
}

export function verandah(args) {
  const v = verandahLayout(args);
  const { depth: D } = v;
  return drawPart({ depth: D, style: 'plaster_old', ...args }, 'verandah', ({ mb, L, y0, y1, lod, look }) => {
    if (lod) {
      mb.use('flat', dim([120, 108, 96], 0.8));
      panel(mb, 0, L, y0, v.head, 0.02);
      return;
    }
    mb.use(look.wall.mat, look.wall.rgb);
    wallFace(mb, 0, L, y0, y1, 0, v.gaps);
    wallFace(mb, 0, L, y0, y1, -T, v.gaps, { inward: true, head: 0.6 });
    for (const g of v.gaps) reveal(mb, g, 0, T, { floor: false });
    // End walls, from the front wall back to the house.
    mb.quad([0, y0, -T], [0, y0, -D], [0, y1, -D], [0, y1, -T], { v0: y0, ao: [0.9, 0.6, 0.5, 0.65] });
    mb.quad([L, y0, -D], [L, y0, -T], [L, y1, -T], [L, y1, -D], { v0: y0, ao: [0.6, 0.9, 0.65, 0.5] });
    mb.use('plaster_stained', [214, 208, 196]);
    mb.quad([0, y1, -D], [L, y1, -D], [L, y1, -T], [0, y1, -T], { ao: [0.45, 0.45, 0.65, 0.65] });
    mb.use(args.floorMat ?? 'red_oxide');
    mb.quad([0, y0, 0], [L, y0, 0], [L, y0, -D], [0, y0, -D], { ao: [1, 1, 0.65, 0.65] });
    for (const q of v.benches) {
      const skip = ['north', 'bottom', ...(q.s0 <= 0 ? ['west'] : []), ...(q.s1 >= L ? ['east'] : [])];
      block(mb, q.s0, q.s1, y0, q.y1, q.w0, q.w1, skip);
    }
    for (const s of v.posts) post(mb, s, -T / 2, y0, v.head, args.post ?? (look.wall.mat === 'laterite' ? 'wood' : look.old ? 'round' : 'square'), look);
  });
}

function post(mb, s, w, y0, y1, kind, look) {
  if (kind === 'wood') {
    mb.use('stone_paving').boxAt(s, y0, w, 0.24, 0.12, 0.24, ['bottom']);
    mb.use('wood_old').boxAt(s, y0 + 0.12, w, 0.14, y1 - y0 - 0.22, 0.14, ['bottom', 'top']);
    mb.boxAt(s, y1 - 0.1, w, 0.5, 0.1, 0.16, ['top']);
    return;
  }
  mb.use(look.trim.mat, look.trim.rgb);
  mb.boxAt(s, y0, w, 0.3, 0.16, 0.24, ['bottom']);
  mb.boxAt(s, y1 - 0.12, w, 0.3, 0.12, 0.24, ['top']);
  mb.use(look.wall.mat, look.wall.rgb);
  if (kind === 'round') mb.cylinder(s, w, 0.115, y0 + 0.16, y1 - 0.12, 10, { rTop: 0.1, top: false });
  else mb.boxAt(s, y0 + 0.16, w, 0.2, y1 - y0 - 0.28, 0.2, ['bottom', 'top']);
}

/** The house wall behind the veranda as a bay in its own right: put doors and windows there. */
export function backBay({ bay, depth = 1.5 }) {
  const f = bayFrame(bay);
  return { a: place(f, 0, -depth), b: place(f, f.len, -depth), y0: bay.y0, y1: bay.y1 };
}

/** Footprint ring with the veranda taken out of edge i, for the solid body collider. s0, s1 = veranda ends along that edge. */
export function notchRing(ring, i, s0, s1, depth) {
  const f = bayFrame({ a: ring[i], b: ring[(i + 1) % ring.length] });
  return [...ring.slice(0, i + 1), place(f, s0, 0), place(f, s0, -depth), place(f, s1, -depth), place(f, s1, 0), ...ring.slice(i + 1)];
}

/** Platform, posts, piers and benches. `base` = foundation height. The body itself is the caller's prism over notchRing(). */
export function verandahColliders(args, base, tag) {
  const v = verandahLayout(args);
  const { bay } = args;
  const f = bayFrame(bay);
  const rect = (s0, s1, w0, w1) => [place(f, s0, w1), place(f, s1, w1), place(f, s1, w0), place(f, s0, w0)];
  const out = [prism(rect(0, v.L, -v.depth, 0), base, bay.y0, `${tag}:verandah`, true)];
  for (const q of v.benches) out.push(prism(rect(q.s0, q.s1, q.w0, q.w1), bay.y0 - 0.05, q.y1, `${tag}:bench`, true));
  for (const s of v.posts) out.push(cyl(...place(f, s, -T / 2), 0.13, bay.y0 - 0.05, v.head, `${tag}:post`));
  let at = 0;
  for (const g of [...v.gaps, { s0: v.L, s1: v.L }]) {
    if (g.s0 - at > 0.02) out.push(wall(place(f, at, -T / 2), place(f, g.s0, -T / 2), T / 2, bay.y0 - 0.05, bay.y1, `${tag}:pier`));
    at = g.s1;
  }
  return out;
}

/**
 * Steps in front of a plinth as arguments for flight() (mesh and colliders in one), or null when no outside step is needed or fits.
 * floorRoom = streetRoom().floor: free depth before the first ground that people or vehicles use.
 * reachable = the floor can be entered from the street at all.
 */
export function stepsTo({ bay, s, width, floorY, groundAt, floorRoom, run = 0.28 }) {
  const f = bayFrame(bay);
  const rise0 = floorY - groundAt(...place(f, s, 0.3)).y;
  const most = Math.floor((floorRoom + 1e-9) / run);
  for (let n = Math.max(0, Math.ceil(rise0 / 0.2) - 1); n > 0; n--) {
    if (n > most) continue;
    const from = place(f, s, n * run);
    const y0 = groundAt(...from).y;
    const rise = (floorY - y0) / (n + 1);
    if (rise >= 0.05 && rise <= MAX_RISE) return { reachable: true, flight: { from, dir: [-f.n[0], -f.n[1]], width, y0, rise, run, n } };
  }
  return { reachable: rise0 <= MAX_RISE, flight: null };
}
