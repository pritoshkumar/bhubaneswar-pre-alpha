// Building materials waiting at the roadside: bricks, laterite blocks, sand, stone chips, rubble. MODELLED.
import { bar, mound, move, pose, shade, speckle } from '../parts.js';
import { model } from './define.js';

/** Stack of loose units laid in alternating courses with a broken top. */
function stack(b, d, rng, { L, W, H, unit: [ul, uh, uw], mat, rgb, skin, ragged = 0.35 }) {
  const rows = Math.round(H / uh);
  if (d) {
    b.use(mat, rgb).box(-L / 2, -0.02, -W / 2, L / 2, H * 0.94, W / 2, ['bottom']);
    return;
  }
  // The body is one block with the wall texture; only the skin that breaks the outline is laid unit by unit.
  const body = rows - 2;
  if (mat === 'concrete') {
    // Ash bricks have no wall texture of their own: courses drawn as thin steps with a shadow gap.
    for (let k = 0; k < body; k++) {
      const inset = 0.004 + 0.012 * ((k * 7) % 3) * 0.5;
      b.use('flat', speckle(rng, skin, 0.07)).box(-L / 2 + inset, k * uh + 0.008, -W / 2 + inset, L / 2 - inset, (k + 1) * uh, W / 2 - inset, k === body - 1 ? ['bottom'] : ['bottom', 'top']);
      // Joints are dark, and so is what shows of a course's top where the next one stands back.
      b.use('flat', shade(skin, 0.42));
      if (k < body - 1) b.box(-L / 2 + inset, k * uh, -W / 2 + inset, L / 2 - inset, (k + 1) * uh, W / 2 - inset, ['bottom', 'north', 'south', 'east', 'west']);
      for (let i = 1; i < 6; i++) {
        const x = -L / 2 + ((i + (k % 2) * 0.5) * L) / 6;
        for (const s of [-1, 1]) b.box(x - 0.004, k * uh + 0.008, s * (W / 2 - inset + 0.001) - 0.001, x + 0.004, (k + 1) * uh, s * (W / 2 - inset + 0.001) + 0.001, ['top', 'bottom', 'east', 'west', s > 0 ? 'north' : 'south']);
      }
    }
    b.use('flat', shade(skin, 0.35)).box(-L / 2 + 0.03, 0, -W / 2 + 0.03, L / 2 - 0.03, body * uh, W / 2 - 0.03, ['bottom', 'top']);
  } else b.use(mat, shade(rgb, 0.92)).box(-L / 2 + 0.012, -0.02, -W / 2 + 0.012, L / 2 - 0.012, body * uh, W / 2 - 0.012, ['bottom']);
  const nx = Math.floor(L / (ul + 0.006));
  const nz = Math.floor(W / (uw + 0.006));
  for (let k = body; k < rows; k++) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const keep = k === body ? 0.93 : 1 - ragged - 0.45 * (i / nx);
        if (!rng.chance(keep)) continue;
        b.use('flat', speckle(rng, skin, 0.14));
        const [x, z] = [-L / 2 + (i + 0.5) * (L / nx) + rng.range(-0.008, 0.008), -W / 2 + (j + 0.5) * (W / nz) + rng.range(-0.008, 0.008)];
        // Neighbours touch, so every other one sits lower: tops in one plane would flicker.
        b.at(move(x, k * uh - 0.006 * ((i + j) % 2), z, rng.range(-0.05, 0.05)), () => b.box(-ul / 2, 0, -uw / 2, ul / 2, uh - 0.004, uw / 2, ['bottom']));
      }
    }
  }
  // A few that slid off. They lie across each other, so no two tops share one height.
  for (let i = 0; i < 5; i++) {
    b.use('flat', speckle(rng, skin, 0.14));
    b.at(move(L / 2 + rng.range(0.04, 0.3), 0, rng.range(-W / 2 + ul / 2, W / 2 - ul / 2), rng.range(0, 3)), () => b.box(-ul / 2, -0.01, -uw / 2, ul / 2, uh - 0.006 * i, uw / 2, ['bottom']));
  }
}

function sandHeap(b, d) {
  b.use('dust_verge', [232, 218, 192]);
  mound(b, 0, 0, 0, 1.22, 0.7, 0.7, { rings: d ? 3 : 9, segs: d ? 9 : 24, seed: 61, rough: 0.1, lump: 1.4, profile: (t) => (1 - t) ** 1.5 * (0.75 + 0.25 * t) + 0.25 * (1 - t) ** 0.9 * (1 - t), skirt: 0.03 });
  if (d) return;
  // Shovel left standing in it.
  b.use('wood_old', [240, 220, 190]);
  b.tube([[0.3, 0.38, -0.2], [0.58, 1.18, -0.4]], 0.017, 6);
  b.use('metal_rust');
  bar(b, [0.31, 0.42, -0.21], [0.22, 0.14, -0.14], 0.22, 0.008, { up: [0, 0, 1] });
}

function chipsHeap(b, d, rng) {
  const grey = [146, 144, 142];
  b.use('flat', [126, 124, 122]);
  mound(b, 0, 0, 0, 1.05, 0.68, 0.48, { rings: d ? 3 : 7, segs: d ? 9 : 20, seed: 71, rough: 0.16, lump: 5, profile: (t) => (1 - t) ** 1.25, skirt: 0.03 });
  if (d) return;
  for (let i = 0; i < 130; i++) {
    const a = rng.range(0, 6.283);
    const q = Math.sqrt(rng.next()) * 1.08;
    const s = rng.range(0.014, 0.034);
    const y = 0.5 * Math.max(0, 1 - q) ** 1.25;
    b.use('flat', speckle(rng, grey, 0.28));
    b.at(pose(Math.cos(a) * q * 1.02, y, Math.sin(a) * q * 0.66, rng.range(0, 3), rng.range(-0.5, 0.5)), () => b.box(-s, -s * 0.6, -s * 0.7, s, s * 0.8, s * 0.7, ['bottom']));
  }
}

const PILE = { near: 22, mid: 90 };
const s4 = (L, W, h) => [[-L / 2, -W / 2, L / 2, W / 2, 0, h]];

export const piles = {
  brick_stack: model('brick_stack', (b, d, rng) => stack(b, d, rng, { L: 1.5, W: 0.62, H: 0.98, unit: [0.24, 0.078, 0.115], mat: 'brick', rgb: [232, 214, 200], skin: [148, 78, 58] }), { ...PILE, solid: s4(1.5, 0.62, 0.92), size: [-0.8, -0.35, 1.2, 0.35] }),
  ash_brick_stack: model('ash_brick_stack', (b, d, rng) => stack(b, d, rng, { L: 1.5, W: 0.62, H: 0.92, unit: [0.24, 0.092, 0.115], mat: 'concrete', rgb: [208, 204, 196], skin: [150, 146, 138], ragged: 0.2 }), { ...PILE, solid: s4(1.5, 0.62, 0.86), size: [-0.8, -0.35, 1.2, 0.35] }),
  laterite_stack: model('laterite_stack', (b, d, rng) => stack(b, d, rng, { L: 1.6, W: 0.63, H: 0.92, unit: [0.39, 0.185, 0.2], mat: 'laterite', rgb: [236, 222, 210], skin: [112, 68, 52], ragged: 0.25 }), { ...PILE, solid: s4(1.6, 0.63, 0.9), size: [-0.85, -0.36, 1.3, 0.36] }),
  sand_heap: model('sand_heap', sandHeap, { ...PILE, solid: [[-0.75, -0.42, 0.75, 0.42, 0, 0.55]], size: [-1.3, -0.78, 1.45, 0.76] }),
  chips_heap: model('chips_heap', chipsHeap, { ...PILE, solid: [[-0.6, -0.38, 0.6, 0.38, 0, 0.42]], size: [-1.2, -0.75, 1.15, 0.75] }),
};
