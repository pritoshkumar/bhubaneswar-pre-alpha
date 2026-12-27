// Laterite and old plaster. Block sizes are modelled: a course of about 0.22 m and blocks of about 0.4 m, in the range of dressed
// laterite building blocks; no Old Town wall was measured.
import { block, drawPart, panel, wallFace } from './core.js';

const COURSE = 0.22;
const BLOCK = 0.4;
const SUNK = 0.015; // plaster thickness

/**
 * Old plastered wall whose plaster has come off along the block courses, laterite showing 15 mm behind.
 * openings: [{ s0, s1, y0, y1 }] in bay coordinates (s from bay.a, y world) are left open. loss 0..1.
 * One wall plane, no floating decals: the patches are real holes in the plaster with a rim.
 */
export function lateriteFace(args) {
  const { openings = [], loss = 0.4, under = 'laterite' } = args;
  return drawPart({ style: 'plaster_old', ...args }, 'laterite_face', ({ mb, L, y0, y1, lod, rng, look }) => {
    const coat = look.wall.mat === under ? ['plaster_old', look.wall.rgb] : [look.wall.mat, look.wall.rgb];
    mb.use(...coat);
    if (lod) return panel(mb, 0, L, y0, y1, 0);
    const rows = Math.min(Math.floor((y1 - y0) / COURSE), Math.round(3 + loss * 6));
    const centres = Array.from({ length: Math.max(1, Math.round((L / 2.6) * (0.5 + loss))) }, () => ({ s: rng.range(0, L), half: rng.range(0.3, 1.2) * (0.5 + loss), tall: rng.range(0.4, 1) }));
    const course = Array.from({ length: rows }, (_, k) => {
      const [lo, hi] = [y0 + k * COURSE, y0 + (k + 1) * COURSE];
      const holes = openings.filter((o) => o.y0 < hi - 1e-6 && o.y1 > lo + 1e-6);
      // Snapped to half blocks, alternate courses shifted, so the edge follows the masonry.
      const shift = k % 2 ? BLOCK / 2 : 0;
      const snap = (v) => Math.round((v - shift) / BLOCK) * BLOCK + shift;
      const bare = centres.map((c) => [c, 1 - k / (rows * c.tall)]).filter(([, keep]) => keep > 0)
        .map(([c, keep]) => [Math.max(0, snap(c.s - c.half * keep)), Math.min(L, snap(c.s + c.half * keep))]);
      const patches = subtract(union(bare), holes.map((o) => [o.s0 - 0.12, o.s1 + 0.12])).filter(([p, q]) => q - p > 0.1);
      return { lo, hi, holes, patches };
    });
    course.forEach(({ lo, hi, holes, patches }, k) => {
      mb.use(...coat);
      wallFace(mb, 0, L, lo, hi, 0, [...holes, ...patches.map(([s0, s1]) => ({ s0, s1, y0: lo, y1: hi }))]);
      for (const [p, q] of patches) {
        mb.use(under, [255, 255, 255], 0.95);
        panel(mb, p, q, lo, hi, -SUNK);
        mb.use(...coat, 0.8);
        if (p > 0) mb.quad([p, lo, 0], [p, lo, -SUNK], [p, hi, -SUNK], [p, hi, 0]);
        if (q < L) mb.quad([q, lo, -SUNK], [q, lo, 0], [q, hi, 0], [q, hi, -SUNK]);
      }
      // Rim above and below, only where the next course still has its plaster.
      mb.use(...coat, 0.7);
      for (const [p, q] of subtract(patches, course[k + 1]?.patches ?? [])) mb.quad([p, hi, -SUNK], [q, hi, -SUNK], [q, hi, 0], [p, hi, 0]);
      if (k > 0) for (const [p, q] of subtract(patches, course[k - 1].patches)) mb.quad([p, lo, 0], [q, lo, 0], [q, lo, -SUNK], [p, lo, -SUNK]);
    });
    mb.use(...coat);
    const top = y0 + rows * COURSE;
    wallFace(mb, 0, L, top, y1, 0, openings.filter((o) => o.y1 > top + 1e-6));
  });
}

export function union(list) {
  const out = [];
  for (const [p, q] of list.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])) {
    if (out.length && p <= out.at(-1)[1] + 1e-6) out.at(-1)[1] = Math.max(out.at(-1)[1], q);
    else out.push([p, q]);
  }
  return out;
}

export function subtract(list, cuts) {
  let out = list;
  for (const [c, d] of cuts) out = out.flatMap(([p, q]) => (d <= p || c >= q ? [[p, q]] : [[p, c], [d, q]].filter(([a, b]) => b - a > 1e-6)));
  return out;
}

/** Alternating long and short dressed blocks up both jambs of an opening, and a flat lintel. The bay is the opening. */
export function quoins(args) {
  const { relief = 0.03, lintel = true } = args;
  return drawPart({ style: 'laterite_old', ...args }, 'quoins', ({ mb, L, y0, y1, lod, rng, look }) => {
    if (lod) return;
    const mat = look.wall.mat === 'laterite' ? 'sandstone_plain' : 'laterite';
    const n = Math.max(2, Math.round((y1 - y0) / (COURSE * 1.3)));
    const h = (y1 - y0) / n;
    for (let k = 0; k < n; k++) {
      const w = k % 2 ? 0.16 : 0.28;
      mb.use(mat, Array(3).fill(Math.round(rng.range(222, 255))));
      block(mb, -w, 0, y0 + k * h + 0.004, y0 + (k + 1) * h - 0.004, 0, relief);
      block(mb, L, L + w, y0 + k * h + 0.004, y0 + (k + 1) * h - 0.004, 0, relief);
    }
    if (lintel) block(mb, -0.3, L + 0.3, y1 + 0.004, y1 + 0.2, 0, relief + 0.01);
  });
}

/** Plinth of laterite courses with a projecting base and cap. The bay runs from the ground to the floor level. */
export function lateritePlinth(args) {
  const { openings = [] } = args;
  return drawPart({ style: 'laterite_old', ...args }, 'plinth', ({ mb, L, y0, y1, lod }) => {
    mb.use('laterite');
    const h = y1 - y0;
    if (lod || h < 0.36) return panel(mb, 0, L, y0, y1, 0, { ao: [0.65, 1] });
    const [base, cap] = [Math.min(0.16, h * 0.3), 0.1];
    wallFace(mb, 0, L, y0, y1, 0, [], { foot: 0.65, head: 0.85 }); // up behind the cap, which is a little shorter
    // Projections stop at steps and gates given as openings.
    for (const [p, q] of subtract([[0, L]], openings.map((o) => [o.s0, o.s1]))) {
      block(mb, p, q, y0, y0 + base, 0, 0.05);
      block(mb, p + 0.006, q - 0.006, y1 - cap, y1, 0, 0.035); // stays inside the lip of a veranda floor that may lie on it
    }
  });
}
