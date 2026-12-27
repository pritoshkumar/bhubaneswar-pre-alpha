// Hall of the early temples: a plain oblong room under sloping stone slabs, with a clerestory between a lower and an upper roof.
// Proportions from the one that has been measured, Parasuramesvara (Ganguly 1912): slabs of 1.7 and 1.8 m falling at about 18 degrees.
import { onFace } from '../kit/ornament.js';
import { rathaRing } from '../kit/plan.js';
import { lid } from '../kit/skin.js';
import { niche } from './great.js';
import { entrance, grille, painter, rooted, wallRows } from './small.js';

const PITCH = 0.325;

/** Heights of the roof parts above the wall: { eaves, lower, clear, top }. */
export function terraceRoof({ w, d, run, clear = 0, overhang = 0.2, slab = 0.12, pitch = PITCH }) {
  const half = Math.min(w, d) / 2;
  if (!clear) {
    const rise = pitch * (half + overhang - 0.25);
    return { lower: slab, top: slab + rise };
  }
  const lower = slab + pitch * run;
  return { lower, clear: lower + clear, top: lower + clear + slab + pitch * (half - run + overhang - 0.15) };
}

/**
 * wall: height of the walls. run: how far the lower slabs reach inwards; clear: height of the clerestory (0 = one roof without it).
 * lights: number of dark openings in the clerestory on each side (kit order of sides). windows: [{ side, t, y, w, h, bars | holes }].
 * niches: [{ side, t, y, w, h, figure }]; figures: { y, h, sides, skip } a frieze of small figures.
 */
export function terracedHall(b, detail, o) {
  const { w, d, wall, run = 0.23 * Math.min(o.w, o.d), clear = 0, overhang = 0.2, slab = 0.12, pitch = PITCH, look, roofLook = look, seed = 1, door, foot = 3, cornice = 1, windows = [], lights, niches = [], figures } = o;
  const p = painter(b, look, seed);
  const r = painter(b, roofLook, seed + 3);
  const e = 0.016 * Math.min(w, d);
  const plan = { hx: w / 2, hz: d / 2, ratha: 1, step: 0 };
  const ring = (off) => rathaRing({ hx: w / 2 + off, hz: d / 2 + off, ratha: 1 });
  const at = terraceRoof({ w, d, run, clear, overhang, slab, pitch });
  const inner = 0.15 - Math.min(w, d) / 2;
  b.bands(rooted(wallRows(p, plan, wall, { kind: 'tri', e, detail, foot, cornice })));
  const roof = [r.row(ring(0), wall - 0.02, 0.6), r.row(ring(overhang), wall, 0.75), r.row(ring(overhang), wall + slab, 1)];
  if (clear) {
    roof.push(r.row(ring(-run), wall + at.lower, 0.8), r.row(ring(-run - 0.06), wall + at.lower, 0.6), r.row(ring(-run - 0.06), wall + at.clear, 0.6),
      r.row(ring(-run + overhang), wall + at.clear, 0.7), r.row(ring(-run + overhang), wall + at.clear + slab, 1));
  }
  roof.push(r.row(ring(inner - (clear ? 0 : 0.1)), wall + at.top, 0.95));
  b.bands(roof);
  r.stone();
  lid(b, roof.at(-1).ring, wall + at.top);
  if (detail === 2) return;
  if (door) onFace(b, 2, 0, door.y ?? 0, d / 2 + 0.4 * e, () => entrance(b, detail, door, 0.14, p.trim));
  if (detail) return;
  for (const k of windows) onFace(b, k.side, k.t ?? 0, k.y, (k.side % 2 ? w : d) / 2, () => (k.holes ? jali(b, k.w, k.h, k.holes, p.trim) : grille(b, k.w, k.h, { look: p.trim, bars: k.bars })));
  p.stone();
  for (const k of niches) onFace(b, k.side, k.t, k.y, (k.side % 2 ? w : d) / 2, () => niche(b, k.w, k.h, 0.09, 'khakhara', k.figure ?? true));
  if (figures) frieze(b, { hx: w / 2, hz: d / 2, ...figures });
  if (clear) clerestory(b, r.stone, w / 2 - run - 0.06, d / 2 - run - 0.06, wall + at.lower, clear, lights);
}

/** Tiny figure of a frieze: three rounded masses are all that can be seen from the ground. */
const figurine = (b, h) => b.stamp('figurine', h, (q) => {
  q.ellipsoid(0.03, 0.27, 0.02, 0.15, 0.29, 0.12, 5, 4);
  q.ellipsoid(-0.03, 0.62, 0.04, 0.17, 0.2, 0.14, 5, 4);
  q.ellipsoid(0.02, 0.89, 0.05, 0.1, 0.12, 0.11, 5, 3);
});

/** Row of small figures of height h along the given sides of a box of half size hx, hz. Whom they show is left open on purpose. */
export function frieze(b, { hx, hz, y, h, sides = [0, 1, 2, 3], every = 0.42, margin = 0.15, skip = 0 }) {
  for (const side of sides) {
    const l = 2 * ((side % 2 ? hz : hx) - margin);
    const n = Math.floor(l / every);
    for (let i = 0; i < n; i++) {
      const t = -l / 2 + ((i + 0.5) * l) / n;
      if (Math.abs(t) >= skip) onFace(b, side, t, y, side % 2 ? hx : hz, () => figurine(b, h));
    }
  }
}

/** Stone slab with square perforations: [columns, rows]. The holes are dark and closed. */
export function jali(b, w, h, [nx, ny], stone, d = 0.1) {
  stone();
  const f = 0.1 * Math.min(w, h);
  b.box(-w / 2 - f, -f, -0.02, w / 2 + f, h + f, d, ['north']);
  b.box(-w / 2 - 1.8 * f, h + f, -0.02, w / 2 + 1.8 * f, h + 2 * f, d * 1.4, ['north']);
  b.use('flat', [34, 30, 26], 0.6);
  const [cx, cy] = [w / nx, h / ny];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const [x, y] = [-w / 2 + (i + 0.5) * cx, (j + 0.5) * cy];
    const [a, c] = [0.31 * cx, 0.31 * cy];
    b.quad([x - a, y - c, d + 0.004], [x + a, y - c, d + 0.004], [x + a, y + c, d + 0.004], [x - a, y + c, d + 0.004]);
  }
  stone();
}

/** Dark openings between short posts, all round a box of half size hx, hz. */
function clerestory(b, stone, hx, hz, y, h, lights) {
  for (let side = 0; side < 4; side++) {
    const half = side % 2 ? hz : hx;
    const n = lights?.[side] ?? Math.max(2, Math.round((2 * half) / 0.8));
    onFace(b, side, 0, y, side % 2 ? hx : hz, () => {
      b.use('flat', [26, 24, 22], 0.6);
      for (let i = 0; i < n; i++) {
        const x = -half + ((i + 0.5) * 2 * half) / n;
        const s = (0.62 * half) / n;
        b.quad([x - s, 0.1 * h, 0.01], [x + s, 0.1 * h, 0.01], [x + s, 0.92 * h, 0.01], [x - s, 0.92 * h, 0.01]);
      }
    });
  }
  stone();
}
