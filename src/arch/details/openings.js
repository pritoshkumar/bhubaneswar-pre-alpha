// Windows, doors, shop shutters and open shop fronts. At lod 0 each part FILLS a hole that the caller leaves in the wall:
// the bay is the hole. At lod 1 it is one flat rectangle 2 cm in front of an unbroken wall.
import { block, dim, drawPart, panel, reveal } from './core.js';
import { SHOP_KINDS, stock } from './goods.js';

const IRON = [74, 72, 70];
const hole = (c, arch = 0) => ({ s0: 0, s1: c.L, y0: c.y0, y1: c.y1, arch });
const flat = (c, mat, rgb) => {
  c.mb.use(mat, rgb);
  panel(c.mb, 0, c.L, c.y0, c.y1, 0.02);
};
const cheeks = (c, o, d, opt) => {
  c.mb.use(c.look.wall.mat, c.look.wall.rgb);
  reveal(c.mb, o, 0, d, opt);
};
// An arch only where there is height for it; its rise never eats more than a third of the opening.
const archOf = (c, arched) => (arched ? Math.min(c.L * 0.35, (c.y1 - c.y0) / 3) : 0);

/** Frame of four flat members around a hole, `t` wide, at depth w. */
function frame(mb, L, y0, y1, w, t) {
  panel(mb, 0, t, y0, y1, w);
  panel(mb, L - t, L, y0, y1, w);
  panel(mb, t, L - t, y1 - t, y1, w);
  panel(mb, t, L - t, y0, y0 + t, w);
}

/**
 * Window. kind: casement (timber leaves folded back, iron bars) | grille (painted steel grille before glass) |
 * slider (aluminium) | vent (small, louvred) | hole (unfinished: brick-dark opening). depth = reveal.
 */
export function windowUnit(args) {
  const { depth: d = 0.18, bars } = args;
  return drawPart(args, 'window', (c) => {
    const { mb, L, y0, y1, look, rng } = c;
    const kind = args.kind ?? look.window;
    const dark = kind === 'hole' ? ['flat', [52, 46, 42]] : kind === 'casement' ? ['flat', [58, 50, 44]] : ['glass_dark', [255, 255, 255]];
    if (c.lod) return flat(c, ...dark);
    const arch = archOf(c, (args.arched ?? look.arched) && kind !== 'slider' && kind !== 'vent');
    cheeks(c, hole(c, arch), d);
    mb.use(...dark, 0.75);
    panel(mb, 0, L, y0, y1, -d, { ao: [0.85, 0.6] });
    if (kind === 'hole') return;

    if (kind === 'vent') {
      mb.use('concrete');
      const n = Math.max(2, Math.floor((y1 - y0) / 0.16));
      for (let k = 0; k < n; k++) {
        const y = y0 + ((k + 0.5) * (y1 - y0)) / n;
        mb.quad([0, y - 0.05, -0.02], [L, y - 0.05, -0.02], [L, y + 0.04, -d + 0.02], [0, y + 0.04, -d + 0.02]);
      }
      return;
    }
    const wood = kind === 'casement';
    mb.use(wood ? 'wood_paint' : 'metal_paint', wood ? look.door : kind === 'slider' ? [176, 178, 178] : look.grille);
    frame(mb, L, y0, y1, -d + 0.03, wood ? 0.06 : 0.045);
    panel(mb, L / 2 - 0.025, L / 2 + 0.025, y0, y1, -d + 0.035);

    if (kind !== 'slider') {
      mb.use('metal_paint', wood ? IRON : look.grille);
      const n = bars ?? Math.max(3, Math.round(L / (wood ? 0.13 : 0.16)));
      for (let k = 1; k < n; k++) panel(mb, (L * k) / n - 0.008, (L * k) / n + 0.008, y0, y1 - (arch ? arch * 0.5 : 0), -0.05);
      const rails = wood ? [0.5] : [0.2, 0.5, 0.8];
      for (const t of rails) panel(mb, 0, L, y0 + (y1 - y0) * t - 0.01, y0 + (y1 - y0) * t + 0.01, -0.045);
    }
    if (wood && !arch) {
      // Leaves folded back against the wall; one often stands closed.
      const h = y1 - y0;
      for (const side of [0, 1]) {
        const shut = rng.chance(0.3);
        const lw = L / 2 - 0.03;
        const s0 = shut ? (side ? L / 2 : 0.03) : side ? L + 0.02 : -lw - 0.02;
        const w = shut ? -0.09 : 0.012;
        mb.use('wood_paint', look.door);
        if (shut) panel(mb, s0, s0 + lw, y0 + 0.02, y1 - 0.02, w);
        else block(mb, s0, s0 + lw, y0 + 0.02, y1 - 0.02, w, w + 0.03);
        mb.use('wood_paint', dim(look.door, 0.74));
        const f = (shut ? w : w + 0.03) + 0.006;
        for (const [p, q] of [[0.08, 0.48], [0.54, 0.92]]) panel(mb, s0 + 0.07, s0 + lw - 0.07, y0 + h * p, y0 + h * q, f);
      }
    }
    mb.use(look.trim.mat, look.trim.rgb);
    block(mb, -0.06, L + 0.06, y0 - 0.06, y0, 0, 0.06);
  });
}

/** How far folded casement leaves reach past the bay on either side; keep neighbouring openings, posts and pipes clear of it. */
export const leafReach = (bay) => Math.hypot(bay.b[0] - bay.a[0], bay.b[1] - bay.a[1]) / 2;

/** Closed door. kind: plank (old double leaf with battens) | panel (single, painted) | gate (collapsible steel gate, dark behind). */
export function door(args) {
  const { depth: d = 0.16 } = args;
  return drawPart(args, 'door', (c) => {
    const { mb, L, y0, y1, look } = c;
    const kind = args.kind ?? look.doorKind;
    if (c.lod) return flat(c, kind === 'gate' ? 'metal_paint' : 'wood_paint', kind === 'gate' ? dim(look.grille, 0.7) : look.door);
    cheeks(c, hole(c, archOf(c, args.arched ?? look.arched)), d);
    if (kind === 'gate') {
      mb.use('flat', [44, 40, 38], 0.6);
      panel(mb, 0, L, y0, y1, -d);
      mb.use('metal_paint', look.grille);
      const n = Math.max(4, Math.round(L / 0.12));
      for (let k = 0; k <= n; k++) {
        const s = Math.min(L - 0.012, Math.max(0.012, (L * k) / n));
        panel(mb, s - 0.012, s + 0.012, y0, y1, -d + 0.06);
      }
      // Lattice of the folding gate.
      for (const t of [0.14, 0.42, 0.7]) {
        for (let k = 0; k < n; k++) {
          const [p, q] = [(L * k) / n, (L * (k + 1)) / n];
          const y = y0 + (y1 - y0) * t;
          mb.quad([p, y, -d + 0.05], [q, y + 0.14, -d + 0.05], [q, y + 0.16, -d + 0.05], [p, y + 0.02, -d + 0.05]);
        }
      }
      return;
    }
    // What shows past the frame and between the leaves is dark, not the far side of the house.
    mb.use('flat', [40, 33, 28], 0.6);
    panel(mb, 0, L, y0, y1, -d);
    const t = 0.07;
    const leaf = -d + 0.012;
    mb.use('wood_paint', dim(look.door, 0.8));
    frame(mb, L, y0, y1, -d + 0.05, t);
    const leaves = kind === 'plank' || L > 1.15 ? 2 : 1;
    const lw = (L - 2 * t) / leaves;
    for (let k = 0; k < leaves; k++) {
      const s = t + k * lw;
      mb.use('wood_paint', look.door);
      panel(mb, s + 0.004, s + lw - 0.004, y0 + 0.02, y1 - t, leaf, { ao: [0.8, 0.9] });
      const h = y1 - t - y0;
      if (kind === 'plank') {
        mb.use('wood_old', [235, 225, 215]);
        for (const at of [0.16, 0.5, 0.84]) block(mb, s + 0.03, s + lw - 0.03, y0 + h * at - 0.045, y0 + h * at + 0.045, leaf, leaf + 0.025);
        mb.use('metal_rust');
        for (const at of [0.33, 0.67]) panel(mb, s + lw / 2 - 0.03, s + lw / 2 + 0.03, y0 + h * at - 0.03, y0 + h * at + 0.03, leaf + 0.012);
      } else {
        mb.use('wood_paint', dim(look.door, 0.86));
        for (const [p, q] of [[0.08, 0.4], [0.48, 0.92]]) panel(mb, s + lw * 0.16, s + lw * 0.84, y0 + h * p, y0 + h * q, leaf + 0.01);
      }
      mb.use('brass');
      const hs = leaves === 2 ? (k ? s + 0.06 : s + lw - 0.06) : s + lw - 0.09;
      block(mb, hs - 0.015, hs + 0.015, y0 + 1.0, y0 + 1.14, leaf, -d + 0.044);
    }
    mb.use(look.plinth.mat, look.plinth.rgb);
    panel(mb, 0, L, y0, y0 + 0.02, -d + 0.057);
  });
}

/** Closed shop. kind: roller (steel slats in guides, hood) | planks (numbered timber boards behind an iron bar, older shops). */
export function shutter(args) {
  const { depth: d = 0.1 } = args;
  return drawPart(args, 'shutter', (c) => {
    const { mb, L, y0, y1, look, rng } = c;
    const kind = args.kind ?? (look.old ? 'planks' : 'roller');
    const wood = kind === 'planks';
    if (c.lod) return flat(c, wood ? 'wood_paint' : 'shutter', wood ? look.door : look.shutter);
    cheeks(c, hole(c), d);
    if (wood) {
      const n = Math.max(3, Math.round(L / 0.24));
      for (let k = 0; k < n; k++) {
        mb.use('wood_paint', dim(look.door, rng.range(0.82, 1.1)));
        panel(mb, (L * k) / n + 0.004, (L * (k + 1)) / n - 0.004, y0 + 0.05, y1 - 0.05, -d + (k % 2 ? 0.014 : 0.006), { ao: [0.8, 0.9] });
      }
      mb.use('flat', [48, 40, 34]);
      panel(mb, 0, L, y0, y1, -d); // the dark joints between boards
      mb.use('metal_rust');
      block(mb, 0.02, L - 0.02, y0 + (y1 - y0) * 0.45, y0 + (y1 - y0) * 0.45 + 0.05, -d + 0.02, -d + 0.045);
      return;
    }
    const hood = Math.min(0.26, (y1 - y0) * 0.12);
    mb.use('shutter', look.shutter);
    panel(mb, 0.05, L - 0.05, y0 + 0.07, y1 - hood, -d, { ao: [0.75, 0.9] });
    mb.use('metal_paint', dim(look.shutter, 0.78));
    block(mb, 0, L, y1 - hood, y1, -d, -0.005);
    block(mb, 0.05, L - 0.05, y0, y0 + 0.07, -d, -d + 0.03);
    for (const s of [0, L - 0.05]) block(mb, s, s + 0.05, y0, y1 - hood, -d, -d + 0.05);
    mb.use('metal_rust');
    for (const t of [0.12, 0.88]) block(mb, L * t - 0.05, L * t + 0.05, y0 + 0.02, y0 + 0.09, -d + 0.03, -d + 0.05);
    // Hasp and padlock on the bottom rail.
    block(mb, L / 2 - 0.045, L / 2 + 0.045, y0 + 0.07, y0 + 0.1, -d, -d + 0.045, ['north', 'bottom']);
    mb.use('brass');
    block(mb, L / 2 - 0.028, L / 2 + 0.028, y0 + 0.012, y0 + 0.066, -d + 0.034, -d + 0.055, ['north']);
  });
}

/**
 * Open shop: set-back counter, unbranded goods on three walls and the floor. A small room of at most `depth`
 * metres that nobody can enter: the building's solid collider stays on the front line.
 * trade: one of SHOP_KINDS (goods.js); without it the seed chooses.
 * The caller must know that the niche lies inside the footprint (rectInside in site.js).
 */
export function shopNiche(args) {
  const { depth: d = 1.0 } = args;
  return drawPart(args, 'niche', (c) => {
    const { mb, L, y0, y1, look, rng } = c;
    if (c.lod) {
      const counterTop = Math.min(y1, y0 + 0.84);
      mb.use('flat', [78, 66, 56]);
      panel(mb, 0, L, counterTop, y1, 0.02);
      mb.use('flat', look.old ? [126, 100, 76] : [160, 144, 130]);
      panel(mb, 0, L, y0, counterTop, 0.02);
      return;
    }
    const h = y1 - y0;
    mb.use('plaster_stained', [190, 184, 172]);
    reveal(mb, hole(c), 0, d);
    mb.use('flat', rng.pick([[84, 74, 64], [70, 82, 86], [104, 92, 72], [72, 78, 66]]), 0.6); // back walls are limewashed in many colours
    panel(mb, 0, L, y0, y1, -d, { ao: [0.5, 0.6] });
    const hood = Math.min(0.24, h * 0.1);
    mb.use('shutter', look.shutter);
    block(mb, 0, L, y1 - hood, y1, -0.22, -0.01, ['north', 'top']);
    // Some shutters are only partly pushed up.
    const drop = rng.chance(0.25) ? rng.range(0.1, 0.28) : 0;
    if (drop) {
      panel(mb, 0.01, L - 0.01, y1 - hood - drop, y1 - hood, -0.03, { ao: [0.9, 0.75] });
      mb.use('metal_rust');
      block(mb, 0.01, L - 0.01, y1 - hood - drop - 0.035, y1 - hood - drop, -0.045, -0.02, ['north', 'top']);
    }
    stock(c, args.trade ?? rng.pick(SHOP_KINDS), y1 - hood, d);
  });
}
