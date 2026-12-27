// Frame, colours and small drawing helpers shared by the facade parts.
//
// A bay is a rectangle on a wall: { a: [x, z], b: [x, z], y0, y1 }. a -> b follows the footprint ring (counter-clockwise from
// above), so the street is on the right-hand side of a -> b. Parts are drawn in local coordinates (s, y, w): s metres from a
// along the wall, y world height, w metres out of the wall towards the street. w < 0 is inside the footprint.
import { MeshBuilder } from '../../shared/mesh.js';
import { Rng, hash32 } from '../../shared/rng.js';
import { edgeFrame } from './site.js';
import { CLOTHS, DOORS, GRILLES, SHUTTERS, STYLES, TRIMS } from './style.js';

/** Bay on ring edge i, from s0 to s1 metres along it. */
export function bayOnEdge(ring, i, s0, s1, y0, y1) {
  const f = edgeFrame(ring, i);
  const at = (s) => [f.a[0] + f.u[0] * s, f.a[1] + f.u[1] * s];
  return { a: at(s0), b: at(s1), y0, y1 };
}

export const bayFrame = (bay) => edgeFrame([bay.a, bay.b], 0);

/** Colours and habits of one building. Derive it once from the BUILDING seed and pass it to every part as `look`. */
export function lookFor(style, seed) {
  const st = STYLES[style] ?? STYLES.plaster_modern;
  const r = new Rng(hash32(seed, 'details:look'));
  const bare = ['laterite_old', 'rcc_unfinished', 'shed'].includes(style);
  return {
    wall: { mat: r.weighted(st.wall), rgb: r.pick(st.palette).rgb },
    plinth: { mat: st.plinth[0], rgb: st.plinth[1] },
    trim: bare ? { mat: style === 'laterite_old' ? 'limewash_stone' : 'concrete', rgb: [255, 255, 255] } : { mat: 'plaster_paint', rgb: r.pick(TRIMS) },
    door: r.pick(DOORS), shutter: r.pick(SHUTTERS), grille: r.pick(GRILLES), cloth: r.pick(CLOTHS),
    window: r.weighted(st.window), doorKind: r.weighted(st.door), arched: r.chance(st.arched), old: style === 'laterite_old' || style === 'plaster_old',
  };
}

/** Run `draw` in the bay's frame and return MeshData. Far level (lod 2) carries no facade parts. */
export function drawPart(args, name, draw) {
  const { bay, style = 'plaster_modern', seed = 0, lod = 0 } = args;
  const f = bayFrame(bay);
  if (!(f.len > 0.05) || !(bay.y1 - bay.y0 > 0.02)) throw new Error(`${name}: empty bay`);
  const mb = new MeshBuilder();
  if (lod < 2) {
    const ctx = { mb, L: f.len, y0: bay.y0, y1: bay.y1, lod, rng: new Rng(hash32(seed, name)), look: { ...lookFor(style, seed), ...args.look } };
    mb.at(f.matrix, () => draw(ctx));
  }
  return mb.build();
}

export const dim = (rgb, k) => rgb.map((v) => Math.min(255, Math.round(v * k)));

/** Upright rectangle at depth w facing the street (or the house, with inward). ao = [foot, head]. */
export function panel(mb, s0, s1, y0, y1, w, { inward = false, ao = [1, 1] } = {}) {
  if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
  const [f, h] = ao;
  if (inward) mb.quad([s1, y0, w], [s0, y0, w], [s0, y1, w], [s1, y1, w], { u0: -s1, v0: y0, ao: [f, f, h, h] });
  else mb.quad([s0, y0, w], [s1, y0, w], [s1, y1, w], [s0, y1, w], { u0: s0, v0: y0, ao: [f, f, h, h] });
}

/** Box standing on the wall face: five sides, no back. */
export const block = (mb, s0, s1, y0, y1, w0, w1, skip = ['north']) => mb.box(s0, y0, w0, s1, y1, w1, skip);

/** The four cheeks of an opening, from depth w back to w - d. An arched head replaces the lintel. */
export function reveal(mb, o, w, d, { floor = true } = {}) {
  const [l, r] = [o.s0, o.s1];
  const spring = o.y1 - (o.arch ?? 0);
  mb.quad([l, o.y0, w], [l, o.y0, w - d], [l, spring, w - d], [l, spring, w], { v0: o.y0, ao: [1, 0.55, 0.55, 1] });
  mb.quad([r, o.y0, w - d], [r, o.y0, w], [r, spring, w], [r, spring, w - d], { v0: o.y0, ao: [0.55, 1, 1, 0.55] });
  if (floor) mb.quad([l, o.y0, w], [r, o.y0, w], [r, o.y0, w - d], [l, o.y0, w - d], { u0: l, ao: [1, 1, 0.6, 0.6] });
  if (o.arch) archHead(mb, o, w, d);
  else mb.quad([l, o.y1, w - d], [r, o.y1, w - d], [r, o.y1, w], [l, o.y1, w], { u0: l, ao: [0.45, 0.45, 0.8, 0.8] });
}

/** Wall between an arch and the top of its rectangle, plus the curved underside. The crown stays 2 cm below the rectangle. */
function archHead(mb, o, w, d, n = 8) {
  const spring = o.y1 - o.arch;
  const mid = (o.s0 + o.s1) / 2;
  const half = (o.s1 - o.s0) / 2;
  const pt = (k) => {
    const t = -Math.cos((k / n) * Math.PI);
    return [mid + half * t, spring + (o.arch - 0.02) * Math.sqrt(Math.max(0, 1 - t * t))];
  };
  for (let k = 0; k < n; k++) {
    const [p, q] = [pt(k), pt(k + 1)];
    mb.quad([p[0], p[1], w], [q[0], q[1], w], [q[0], o.y1, w], [p[0], o.y1, w], { u0: p[0], v0: p[1] });
    mb.quad([p[0], p[1], w - d], [q[0], q[1], w - d], [q[0], q[1], w], [p[0], p[1], w], { u0: p[0], ao: [0.5, 0.5, 0.85, 0.85] });
  }
}

/**
 * Wall face with rectangular openings [{ s0, s1, y0, y1 }] that do not overlap along s.
 * Same plane, continuous UVs; the caller fills the holes.
 */
export function wallFace(mb, s0, s1, y0, y1, w, openings = [], { inward = false, foot = 1, head = 1 } = {}) {
  const ao = (y) => foot + ((head - foot) * (y - y0)) / (y1 - y0);
  const put = (p, q, lo, hi) => panel(mb, p, q, lo, hi, w, { inward, ao: [ao(lo), ao(hi)] });
  let at = s0;
  for (const o of [...openings].sort((p, q) => p.s0 - q.s0)) {
    if (o.s0 < at - 1e-6 || o.s1 > s1 + 1e-6) throw new Error('wallFace: openings overlap or leave the wall');
    put(at, o.s0, y0, y1);
    put(o.s0, o.s1, y0, Math.max(y0, o.y0));
    put(o.s0, o.s1, Math.min(y1, o.y1), y1);
    at = o.s1;
  }
  put(at, s1, y0, y1);
}

/** Free-standing thin wall between plan points p and q (local [s, w]); both faces, both ends, top; optionally the underside. */
export function thinWall(mb, p, q, t, y0, y1, { under = false } = {}) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  const n = [(-d[1] * t) / 2, (d[0] * t) / 2];
  const c = [[p[0] + n[0], p[1] + n[1]], [q[0] + n[0], q[1] + n[1]], [q[0] - n[0], q[1] - n[1]], [p[0] - n[0], p[1] - n[1]]];
  const side = (i, j) => mb.quad([c[i][0], y0, c[i][1]], [c[j][0], y0, c[j][1]], [c[j][0], y1, c[j][1]], [c[i][0], y1, c[i][1]], { v0: y0 });
  side(0, 1);
  side(1, 2);
  side(2, 3);
  side(3, 0);
  mb.quad(...c.map(([s, w]) => [s, y1, w]));
  if (under) mb.quad(...[3, 2, 1, 0].map((k) => [c[k][0], y0, c[k][1]]));
}

/** Upright flat bar seen from both sides, 4 triangles. */
export function flatBar(mb, p, d, width, y0, y1) {
  const [a, b] = [[p[0] - (d[0] * width) / 2, p[1] - (d[1] * width) / 2], [p[0] + (d[0] * width) / 2, p[1] + (d[1] * width) / 2]];
  mb.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]);
  mb.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]]);
}

/** Sloping slab from the wall (s0..s1 at height y) falling by `drop` over `out` metres; underside, front edge and ends included. */
export function slope(mb, s0, s1, y, out, drop, t, { under } = {}) {
  const yo = y - drop;
  mb.quad([s0, yo, out], [s1, yo, out], [s1, y, 0], [s0, y, 0], { u0: s0 });
  mb.quad([s0, yo - t, out], [s1, yo - t, out], [s1, yo, out], [s0, yo, out], { u0: s0 });
  mb.quad([s0, y - t, 0], [s0, yo - t, out], [s0, yo, out], [s0, y, 0]);
  mb.quad([s1, yo - t, out], [s1, y - t, 0], [s1, y, 0], [s1, yo, out]);
  if (under) mb.use(under.mat, under.rgb, 0.6);
  mb.quad([s0, y - t, 0], [s1, y - t, 0], [s1, yo - t, out], [s0, yo - t, out], { u0: s0 });
}
