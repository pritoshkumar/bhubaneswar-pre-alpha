// Facade parts that details/ does not have. They are drawn straight into the mesh of the house, in the frame of their wall:
// (mb, p, it, lod) with s along the wall, y up, w out of it. The other kind of part, { role, build(args) } -> MeshData, is listed in draw.js.
import { Rng, hash32 } from '../shared/rng.js';
import { dim, panel, reveal } from './details/core.js';
import { vacant } from './fronts.js';
import { facing } from './lay.js';
import { TRIMWORK } from './style.js';

const SKY = [[78, 90, 100], [134, 150, 160]]; // reflection in old glass, sill to lintel
const ROOM = [[44, 46, 48], [70, 72, 72]];
const LIT = [[36, 27, 15], [48, 36, 20]]; // the material `lamp` glows after dusk with this very colour; by day it is one more dark room

/** Upright rectangle whose colour runs from foot to head. */
function shaded(mb, s0, s1, y0, y1, w, low, high) {
  mb.rgb = low;
  const i = mb.vertex(s0, y0, w, 0, 0, 1, s0, y0);
  mb.vertex(s1, y0, w, 0, 0, 1, s1, y0);
  mb.rgb = high;
  mb.vertex(s1, y1, w, 0, 0, 1, s1, y1);
  mb.vertex(s0, y1, w, 0, 0, 1, s0, y1);
  mb.tri(i, i + 1, i + 2).tri(i, i + 2, i + 3);
}

/** Pane and curtain of one window, w metres behind the wall. */
function behind(mb, { s0, s1, y0, y1, opt: { what, cloth, side } }, w) {
  mb.use('flat');
  if (what === 'curtain') {
    mb.use('cloth');
    shaded(mb, s0, s1, y0, y1, w, dim(cloth, 0.82), dim(cloth, 0.6));
    return;
  }
  if (what === 'lit') {
    mb.use('lamp');
    shaded(mb, s0, s1, y0, y1, w, ...LIT);
    return;
  }
  shaded(mb, s0, s1, y0, y1, w, ...(what === 'dark' ? ROOM : SKY));
  if (what !== 'half') return;
  const mid = s0 + (s1 - s0) * (side ? 0.45 : 0.55);
  mb.use('cloth');
  shaded(mb, side ? s0 : mid, side ? mid : s1, y0, y1, w + 0.006, dim(cloth, 0.82), dim(cloth, 0.6));
}

/** The same window as one colour, for the level that has no reveals. */
function mean({ what, cloth, kind }, frame) {
  if (kind === 'hole') return [66, 58, 52];
  if (kind === 'vent' || kind === 'jali') return [112, 110, 104];
  if (kind === 'leaves') return dim(frame, 0.86);
  if (what === 'lit') return LIT[1];
  const c = { sky: [102, 114, 122], dark: [60, 62, 63], curtain: dim(cloth, 0.7), half: dim(cloth, 0.35).map((v, i) => v + [102, 114, 122][i] / 2) }[what];
  return c.map((v, i) => v * 0.8 + frame[i] * 0.2);
}

const skinOf = ({ what, kind }) => (what === 'lit' && !['hole', 'vent', 'jali', 'leaves'].includes(kind) ? 'lamp' : 'flat');

/** Glass, darkness or curtain behind a street window of details/; at level 1 it stands for the whole window. */
function dress(mb, p, it, lod) {
  if (lod) {
    mb.use(skinOf(it.opt), mean(it.opt, p.look.grille));
    panel(mb, it.s0, it.s1, it.y0, it.y1, 0.02);
  } else behind(mb, it, 0.012 - it.opt.depth);
}

/** Window of a side or rear wall in a few faces. kind: glass (two panes) | bars | leaves (closed timber leaves) | vent | jali | hole */
function pane(mb, p, it, lod) {
  const { s0, s1, y0, y1, opt } = it;
  const { depth: d, kind } = opt;
  const frame = kind === 'leaves' ? p.look.door : p.frame;
  if (lod) {
    mb.use(skinOf(opt), mean(opt, frame));
    panel(mb, s0, s1, y0, y1, 0.02);
    return;
  }
  mb.use(p.look.wall.mat, p.look.wall.rgb);
  reveal(mb, it, 0, d);
  if (kind === 'hole') {
    mb.use('flat');
    shaded(mb, s0, s1, y0, y1, -d, [54, 48, 44], [74, 66, 60]);
    return;
  }
  const [mid, h] = [(s0 + s1) / 2, y1 - y0];
  if (kind === 'vent' || kind === 'jali') {
    mb.use('flat', [58, 56, 52]);
    panel(mb, s0, s1, y0, y1, -d);
    mb.use('concrete', [226, 222, 212]);
    const n = Math.max(2, Math.round(h / 0.2));
    for (let k = 0; k < n; k++) panel(mb, s0, s1, y0 + (h * (k + 0.25)) / n, y0 + (h * (k + 0.72)) / n, 0.04 - d);
    if (kind === 'jali') for (const t of [0.33, 0.67]) panel(mb, s0 + (s1 - s0) * t - 0.03, s0 + (s1 - s0) * t + 0.03, y0, y1, 0.045 - d);
    return;
  }
  if (kind === 'leaves') {
    mb.use('flat', [50, 44, 40]);
    panel(mb, s0, s1, y0, y1, -d);
    for (const [a, b] of [[s0 + 0.03, mid - 0.012], [mid + 0.012, s1 - 0.03]]) {
      mb.use('wood_paint', frame);
      panel(mb, a, b, y0 + 0.03, y1 - 0.03, 0.02 - d, { ao: [0.85, 0.7] });
      mb.use('wood_paint', dim(frame, 0.76));
      for (const t of [0.12, 0.56]) panel(mb, a + 0.06, b - 0.06, y0 + h * t, y0 + h * (t + 0.34), 0.026 - d);
    }
  } else {
    mb.use('metal_paint', frame, 0.85);
    panel(mb, s0, s1, y0, y1, -d);
    for (const [a, b] of [[s0 + 0.05, mid - 0.02], [mid + 0.02, s1 - 0.05]]) behind(mb, { s0: a, s1: b, y0: y0 + 0.05, y1: y1 - 0.05, opt }, 0.008 - d);
    if (kind === 'bars') {
      mb.use('metal_paint', dim(frame, 0.7));
      for (const t of [0.2, 0.4, 0.6, 0.8]) panel(mb, s0, s1, y0 + h * t - 0.01, y0 + h * t + 0.01, 0.05 - d);
    }
  }
  // Sill: its front, and its top or its underside, whichever is in sight from the street.
  mb.use('concrete', [232, 228, 218]);
  panel(mb, s0 - 0.05, s1 + 0.05, y0 - 0.06, y0, 0.05);
  if (y0 > p.street + 1.8) mb.quad([s0 - 0.05, y0 - 0.06, 0], [s1 + 0.05, y0 - 0.06, 0], [s1 + 0.05, y0 - 0.06, 0.05], [s0 - 0.05, y0 - 0.06, 0.05], { ao: [0.6, 0.6, 0.8, 0.8] });
  else mb.quad([s0 - 0.05, y0, 0.05], [s1 + 0.05, y0, 0.05], [s1 + 0.05, y0, 0], [s0 - 0.05, y0, 0]);
}

/** Stand-in for a veranda at level 1: the shade inside, and the posts in front of it. */
function dark(mb, p, { s0, s1, y0, y1, opt }) {
  mb.use('flat', [96, 86, 77]);
  panel(mb, s0, s1, y0, y1, 0.02);
  mb.use(p.look.wall.mat, p.look.wall.rgb);
  for (const s of opt.posts) panel(mb, s0 + s - 0.11, s0 + s + 0.11, y0, y1, 0.05);
}

/** Finish of a veranda floor, worn pale and dusty where people walk from the steps to the door. path = where, from the start of the bay. */
function floor(mb, p, { s0, s1, y0, opt: { depth, mat, rgb, path } }) {
  const y = y0 + 0.008;
  const worn = rgb.map((v, i) => (mat === 'terrace' ? Math.min(255, v * [1.06, 1.24, 1.26][i]) : v * [0.92, 0.88, 0.82][i]));
  const L = s1 - s0;
  const marks = [[0, rgb], [path - 0.9, rgb], [path, worn], [path + 0.9, rgb], [L, rgb]].filter(([s], i) => i % 4 === 0 || (s > 0.05 && s < L - 0.05));
  mb.use(mat);
  for (let k = 0; k + 1 < marks.length; k++) {
    const [[a, ca], [b, cb]] = [marks[k], marks[k + 1]];
    const put = (s, w, rgb, ao) => {
      mb.rgb = rgb;
      return mb.vertex(s0 + s, y, w, 0, 1, 0, s0 + s, -w, ao);
    };
    const i = put(a, 0, ca, 255);
    put(b, 0, cb, 255);
    put(b, -depth, cb, 165);
    put(a, -depth, ca, 165);
    mb.tri(i, i + 1, i + 2).tri(i, i + 2, i + 3);
  }
}

/** Border of rice paste on an old plinth: a line and a row of small leaves, as painted for festivals and left to fade. */
function jhoti(mb, p, { s0, s1, y0, y1 }) {
  mb.use('flat', [222, 214, 200]);
  panel(mb, s0, s1, y1 - 0.012, y1, 0.006);
  const n = Math.max(2, Math.round((s1 - s0) / 0.2));
  const step = (s1 - s0) / n;
  const mid = (y0 + y1) / 2 - 0.008;
  for (let k = 0; k < n; k++) {
    const s = s0 + step * (k + 0.5);
    const [w, h] = k % 2 ? [0.05, 0.045] : [0.022, 0.03];
    mb.quad([s - w, mid, 0.006], [s, mid - h, 0.006], [s + w, mid, 0.006], [s, mid + h, 0.006]);
  }
}

/**
 * Steel screen that closes a front veranda from floor to beam, as on most concrete houses of the last forty years, with a gate in it.
 * entry = { s, width } from verandahLayout.
 */
function screen(mb, p, it) {
  const { s0, s1, y0, y1, opt: { entry } } = it;
  const L = s1 - s0;
  const [g0, g1] = [s0 + Math.max(0.05, entry.s - entry.width / 2), s0 + Math.min(L - 0.05, entry.s + entry.width / 2)];
  const head = Math.min(y1, y0 + 2.1);
  mb.use('metal_paint', p.look.grille);
  const n = Math.max(4, Math.round(L / 0.125));
  for (let k = 0; k <= n; k++) {
    const s = s0 + 0.01 + ((L - 0.02) * k) / n;
    panel(mb, s - 0.007, s + 0.007, y0, y1, 0);
  }
  for (const y of [y0 + 0.04, y0 + 0.75, y0 + 1.45, head, y1 - 0.03]) panel(mb, s0, s1, y - 0.016, y + 0.016, 0.008);
  for (const s of [g0, (g0 + g1) / 2, g1]) panel(mb, s - 0.022, s + 0.022, y0, head, 0.014);
  // A pattern of short diagonals at eye level that nearly every welder adds.
  const lattice = new Rng(it.seed).pick([0, 1, 2]);
  for (let k = 0; lattice && k < n; k++) {
    const [a, b] = [s0 + (L * k) / n, s0 + (L * (k + 1)) / n];
    const [lo, hi] = lattice === 1 && k % 2 ? [y0 + 1.45, y0 + 1.1] : [y0 + 1.1, y0 + 1.45];
    mb.quad([a, lo, 0.004], [b, hi, 0.004], [b, hi + 0.018, 0.004], [a, lo + 0.018, 0.004]);
  }
}

/** Front edge of a slab, for the level that does not draw the slab itself. */
function edge(mb, p, { s0, s1, y0, y1, opt }) {
  mb.use('concrete', [226, 222, 214]);
  panel(mb, s0, s1, y0, y1, opt.depth);
}

const TRIM_W = 0.017; // proud of the wall, behind every band, sill and slab

/** Is this a piece of finished street wall of the house with nothing on it? */
const clear = (p, e, s0, s1, y0, y1) =>
  p.surfaces.some((q) => q.e === e && q.w === 0 && !q.only && q.s0 <= s0 + 1e-6 && q.s1 >= s1 - 1e-6 && q.y0 <= y0 + 1e-6 && q.y1 >= y1 - 1e-6 &&
    q.holes.every((h) => h.s1 <= s0 || h.s0 >= s1 || h.y1 <= y0 || h.y0 >= y1)) && vacant(p, e, s0, s1, y0, y1);

/**
 * Frames round street windows and doors, strips at the ends of a front and a line under the roof. All flat on the wall (TRIM_W), so no
 * collider changes. Level 0 only: at the distance of level 1 they are thinner than a pixel.
 */
export function trimFronts(mb, p) {
  const habit = TRIMWORK[p.b.style];
  if (!habit || !p.edges) return;
  const r = new Rng(hash32(p.b.seed, 'trimwork'));
  const around = r.weighted(habit.around);
  const rendered = p.look.wall.mat.startsWith('plaster') || p.look.wall.mat === 'limewash_stone';
  const corners = r.chance(habit.corners) && rendered;
  const frieze = r.chance(habit.frieze) && rendered;
  const front = (e) => p.edges[e.i] === e && facing(p, e);
  const strip = (e, s0, s1, y0, y1) => mb.at(e.matrix, () => panel(mb, s0, s1, y0, y1, TRIM_W));
  mb.use(p.look.trim.mat, p.look.trim.rgb);

  for (const it of around === 'none' ? [] : p.items) {
    if ((it.part !== 'window' && it.part !== 'door') || it.w !== 0 || it.only || !front(it.e)) continue;
    const ceiling = p.floors.find((y) => y > it.y1) ?? p.top;
    const high = Math.min(0.075, ceiling - it.y1 - 0.02);
    if (high > 0.02) strip(it.e, Math.max(0, it.s0 - 0.09), Math.min(it.e.len, it.s1 + 0.09), it.y1, it.y1 + high);
    // Folded casement leaves lie on the wall beside their window.
    if (around !== 'band' || it.opt.kind === 'casement') continue;
    for (const [a, b] of [[it.s0 - 0.065, it.s0], [it.s1, it.s1 + 0.065]]) if (a >= 0 && b <= it.e.len) strip(it.e, a, b, it.y0, it.y1);
  }

  for (const e of corners || frieze ? p.edges : []) {
    if (!front(e) || e.len < 2) continue;
    for (let k = 0; corners && k < p.n; k++) {
      const [y0, y1] = [p.floors[k], p.floors[k + 1] - 0.15];
      for (const [a, b] of [[0, 0.14], [e.len - 0.14, e.len]]) if (clear(p, e, a, b, y0, y1)) strip(e, a, b, y0, y1);
    }
    // Between the corner strips, so that the two never cover each other.
    const [a, b, y] = [corners ? 0.14 : 0, corners ? e.len - 0.14 : e.len, p.floors[p.n] - 0.24];
    if (frieze && clear(p, e, a, b, y, y + 0.06)) strip(e, a, b, y, y + 0.06);
  }
}

export const own = { dress, pane, dark, edge, floor, jhoti, screen };
