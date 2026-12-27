// Parts that stand in front of the wall: awnings, sunshades, balconies, railings, pipes. `depth` is how far they come forward;
// ask reach() in site.js for the room the street leaves. They never go below bay.y0.
import { mergeMeshes } from '../../shared/mesh.js';
import { block, dim, drawPart, flatBar, panel, slope, thinWall } from './core.js';

/**
 * Awning over a shop or door; the bay is the band of wall it hangs in: fixed at y1, outer edge at y0.
 * kind: tin (corrugated sheet on steel struts) | cloth | tarp (sagging sheet on bamboo) | tile (country-tile lean-to on brackets)
 */
export function awning(args) {
  const { depth: out = 0.9 } = args;
  return drawPart(args, 'awning', (c) => {
    const { mb, L, y0, y1, look, rng } = c;
    const kind = args.kind ?? (look.old ? rng.weighted([['tile', 4], ['tin', 3], ['tarp', 2]]) : rng.weighted([['tin', 5], ['cloth', 4], ['tarp', 1]]));
    const [mat, rgb, t] = { tin: ['tin_sheet', [255, 255, 255], 0.012], cloth: ['cloth', look.cloth, 0.01], tarp: ['cloth', dim(look.cloth, 0.9), 0.01], tile: ['roof_tile', [255, 255, 255], 0.09] }[kind];
    const valance = kind === 'cloth' ? Math.min(0.16, (y1 - y0) * 0.4) : 0;
    const drop = y1 - y0 - t - valance;
    if (!(drop > 0.02)) throw new Error('awning: bay too low for this kind');
    mb.use(mat, rgb);
    if (c.lod) {
      mb.quad([0, y1 - drop, out], [L, y1 - drop, out], [L, y1, 0], [0, y1, 0]);
      mb.quad([0, y1, 0], [L, y1, 0], [L, y1 - drop, out], [0, y1 - drop, out]);
      return;
    }
    if (kind === 'tarp') {
      // Sags between its poles: two bays of cloth with a low middle.
      const n = Math.max(2, Math.round(L / 1.2)) * 2;
      const at = (k, w) => [(L * k) / n, y1 - (drop * w) / out - (k % 2 && w > 0 && w < out ? 0.05 : 0), w];
      for (let k = 0; k < n; k++) {
        for (const [w0, w1] of [[0, out / 2], [out / 2, out]]) {
          const [p, q, r, s] = [at(k, w1), at(k + 1, w1), at(k + 1, w0), at(k, w0)];
          mb.use(mat, rgb).face(p, q, r).face(p, r, s);
          mb.use(mat, dim(rgb, 0.8), 0.7).face(q, p, r).face(r, p, s);
        }
      }
    } else slope(mb, 0, L, y1, out, drop, t, { under: { mat: kind === 'tile' ? 'wood_old' : mat, rgb: kind === 'tile' ? [255, 255, 255] : dim(rgb, 0.8) } });
    if (valance) {
      const yo = y1 - drop - t;
      const n = Math.max(3, Math.round(L / 0.3));
      for (let k = 0; k < n; k++) {
        mb.use(mat, k % 2 ? [226, 218, 200] : rgb);
        const [p, q] = [(L * k) / n, (L * (k + 1)) / n];
        panel(mb, p, q, yo - valance, yo, out);
        panel(mb, p, q, yo - valance, yo, out - 0.004, { inward: true });
      }
    }
    // Struts lean back to the wall underneath the sheet, inside the bay.
    const n = Math.max(1, Math.round(L / 1.5));
    if (kind === 'tile') {
      mb.use('wood_old');
      for (let k = 0; k <= n; k++) {
        const s = 0.05 + ((L - 0.1) * k) / n;
        mb.tube([[s, y1 - t - 0.05, 0.01], [s, y1 - drop - t + 0.02, out * 0.96]], 0.03, 4);
      }
    } else {
      mb.use(kind === 'tarp' ? 'wood_old' : 'metal_rust');
      for (let k = 0; k <= n; k++) {
        const s = 0.04 + ((L - 0.08) * k) / n;
        mb.tube([[s, y0 + valance + 0.01, 0.01], [s, y1 - drop - t - 0.005, out - 0.03]], 0.014, 4);
      }
    }
  });
}

/** Concrete sunshade (chhajja) over an opening. The bay is its front edge: y0 underside, y1 top at the wall. Slight fall outwards. */
export function chhajja(args) {
  const { depth: out = 0.4 } = args;
  return drawPart(args, 'chhajja', (c) => {
    const { mb, L, y0, y1, look } = c;
    const t = Math.min(0.075, (y1 - y0) * 0.8);
    mb.use(look.trim.mat, look.trim.rgb);
    if (c.lod) return void slope(mb, 0, L, y1, out, y1 - y0 - t, t);
    slope(mb, 0, L, y1, out, y1 - y0 - t, t, { under: { mat: 'concrete', rgb: [226, 224, 218] } });
  });
}

/**
 * Railing along the bay (top rail at y1), standing at w = `offset`. With `returns` metres it also runs back to the wall at both ends.
 * kind: bars (square steel) | wood (turned posts, simplified) | jali (pierced concrete blocks) | solid (plastered) | pipe (two or three rails)
 */
export function railing(args) {
  const { offset = 0, returns = 0 } = args;
  return drawPart(args, 'railing', (c) => {
    const { L, rng } = c;
    const kind = args.kind ?? rng.weighted(c.look.old ? [['wood', 4], ['jali', 3], ['solid', 2]] : [['bars', 6], ['jali', 2], ['solid', 2], ['pipe', 1]]);
    // Runs stop half a thickness short so that corners do not overlap.
    const t = kind === 'jali' ? 0.1 : kind === 'solid' ? 0.11 : 0.05;
    const w = offset - t / 2;
    const runs = [[[0, w], [L, w]]];
    if (returns > t) runs.push([[t / 2, offset - returns], [t / 2, offset - t]], [[L - t / 2, offset - t], [L - t / 2, offset - returns]]);
    for (const [p, q] of runs) run(c, kind, p, q, t);
  });
}

function run({ mb, y0, y1, look, lod }, kind, p, q, t) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  const at = (s) => [p[0] + d[0] * s, p[1] + d[1] * s];
  const metal = kind === 'bars' || kind === 'pipe';
  const skin = metal ? ['metal_paint', look.grille] : kind === 'wood' ? ['wood_paint', look.door] : kind === 'jali' ? ['concrete', [236, 232, 224]] : [look.wall.mat, look.wall.rgb];
  mb.use(...skin);
  if (kind === 'solid' || lod) {
    // Far away an open railing reads as a low wall of its own colour, darkened by the gaps.
    if (kind !== 'solid') mb.use(skin[0], dim(skin[1], 0.8));
    if (lod) return void flatBar(mb, at(l / 2), d, l, y0, y1);
    thinWall(mb, p, q, t, y0, y1 - 0.05);
    mb.use(look.trim.mat, look.trim.rgb);
    thinWall(mb, p, q, t + 0.03, y1 - 0.05, y1, { under: true });
    return;
  }
  const h = y1 - y0;
  if (kind === 'pipe') {
    for (const y of h > 0.7 ? [0.3, 0.62, 1] : [0.5, 1]) mb.tube([at(0), at(l)].map(([s, w]) => [s, y0 + h * y - 0.022, w]), 0.02, 5);
    const n = Math.max(1, Math.round(l / 1.6));
    for (let k = 0; k <= n; k++) {
      const s = 0.022 + ((l - 0.044) * k) / n;
      flatBar(mb, at(s), d, 0.04, y0, y1 - 0.02);
      flatBar(mb, at(s), [-d[1], d[0]], 0.04, y0, y1 - 0.02);
    }
    return;
  }
  const rail = kind === 'jali' ? 0.08 : 0.05;
  thinWall(mb, p, q, t, y1 - rail, y1, { under: true });
  thinWall(mb, p, q, t, y0, y0 + rail, { under: true });
  const [lo, hi] = [y0 + rail, y1 - rail];
  if (kind === 'bars') {
    const n = Math.max(2, Math.round(l / 0.13));
    for (let k = 0; k <= n; k++) flatBar(mb, at(0.01 + ((l - 0.02) * k) / n), d, 0.016, lo, hi);
  } else if (kind === 'wood') {
    const n = Math.max(2, Math.round(l / 0.22));
    for (let k = 0; k <= n; k++) {
      const s = 0.025 + ((l - 0.05) * k) / n;
      flatBar(mb, at(s), d, 0.045, lo, hi);
      flatBar(mb, at(s), [-d[1], d[0]], 0.045, lo, hi);
    }
  } else {
    // Pierced blocks: piers and crossing diagonals, open between.
    const n = Math.max(1, Math.round(l / 0.4));
    const pitch = l / n;
    for (let k = 0; k <= n; k++) {
      const s = Math.min(l - 0.03, Math.max(0.03, k * pitch));
      thinWall(mb, at(s - 0.03), at(s + 0.03), t, lo, hi);
    }
    for (let k = 0; k < n; k++) {
      for (const [u, v] of [[0, 1], [1, 0]]) {
        const [a, b] = [at(k * pitch + pitch * u), at(k * pitch + pitch * v)];
        const bar = (m, o) => mb.quad([m[0], lo, m[1]], [o[0], hi - 0.05, o[1]], [o[0], hi, o[1]], [m[0], lo + 0.05, m[1]]);
        bar(a, b);
        // Same bar from behind.
        mb.quad([b[0], hi - 0.05, b[1]], [a[0], lo, a[1]], [a[0], lo + 0.05, a[1]], [b[0], hi, b[1]]);
      }
    }
  }
}

/** Slab balcony: bay.y0 = underside of the slab, floor at y0 + 0.12, rail top at y1. No collider needed above 2.1 m. */
export function balcony(args) {
  const { depth: out = 0.9, bay } = args;
  const slab = 0.12;
  const base = drawPart(args, 'balcony', ({ mb, L, y0, look, lod }) => {
    mb.use('concrete', [240, 238, 232]);
    block(mb, 0, L, y0, y0 + slab, 0, out);
    if (lod) return;
    mb.use(look.trim.mat, look.trim.rgb);
    block(mb, 0, L, y0 + 0.01, y0 + slab - 0.01, out, out + 0.008);
    const n = Math.max(1, Math.round(L / 2.2));
    mb.use('concrete');
    for (let k = 0; k <= n; k++) {
      const s = ((L - 0.14) * k) / n;
      const [r, d] = [0.22, out * 0.7];
      // Tapered bracket under the slab, inside the bay's plan but below y0; see bracketDrop.
      mb.face([s, y0 - r, 0], [s, y0, d], [s, y0, 0]).face([s + 0.14, y0 - r, 0], [s + 0.14, y0, 0], [s + 0.14, y0, d]);
      mb.quad([s, y0 - r, 0], [s + 0.14, y0 - r, 0], [s + 0.14, y0, d], [s, y0, d]);
    }
  });
  const rail = railing({ ...args, bay: { ...bay, y0: bay.y0 + slab }, offset: out, returns: out });
  return mergeMeshes([base, rail]);
}

/** Balcony brackets hang this far below bay.y0. */
export const bracketDrop = 0.22;

/** Rainwater pipe with clips, the full height of the bay, at the middle of the bay. */
export function drainpipe(args) {
  return drawPart(args, 'pipe', ({ mb, L, y0, y1, lod, rng }) => {
    if (lod) return;
    const s = L / 2;
    const r = 0.045;
    mb.use('plastic', rng.pick([[196, 192, 182], [142, 140, 134], [170, 110, 84]]));
    mb.cylinder(s, r + 0.01, r, y0 + 0.12, y1, 7, { top: false });
    mb.tube([[s, y0 + 0.14, r + 0.01], [s, y0 + 0.05, r + 0.06]], r, 6);
    mb.use('metal_rust');
    for (let y = y0 + 0.9; y < y1 - 0.2; y += 1.7) block(mb, s - r - 0.03, s + r + 0.03, y, y + 0.03, 0, 2 * r + 0.015);
  });
}
