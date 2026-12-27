// Monasteries (matha): houses round a court, not towers. Bharati Matha is documented as a three-storeyed sandstone block on a moulded
// platform with a central court; windows, stair and wall colours are modelled. Frame as everywhere: entrance towards -z.
import { flight, makeRng, prism, trs } from '../deps.js';
import { closedDoor, onFace } from '../kit/ornament.js';
import { rect } from '../kit/site.js';
import { addPlatform } from '../kit/walls.js';
import { DEEP } from './small.js';

/** Window in a thick wall: dark opening with two wooden leaves, stone lintel and sill. Local frame of onFace. */
function shuttered(b, w, h, { stone, leaf, open }) {
  b.use('flat', [28, 25, 22], 0.6).quad([-w / 2, 0, 0.01], [w / 2, 0, 0.01], [w / 2, h, 0.01], [-w / 2, h, 0.01]);
  stone();
  b.box(-w / 2 - 0.14, h, -0.02, w / 2 + 0.14, h + 0.16, 0.09, ['north']);
  b.box(-w / 2 - 0.1, -0.1, -0.02, w / 2 + 0.1, 0, 0.09, ['north']);
  b.use('wood_paint', leaf);
  const k = open ? 0.36 : 0.94; // half-drawn leaves leave a dark slit in the middle
  for (const s of [-1, 1]) {
    const [a, c] = s < 0 ? [-w / 2, -w / 2 + (k * w) / 2] : [w / 2 - (k * w) / 2, w / 2];
    b.quad([a, 0.03, 0.03], [c, 0.03, 0.03], [c, h - 0.03, 0.03], [a, h - 0.03, 0.03]);
  }
}

/**
 * Storeyed block with a court. x0..z1: outer walls, base: floor height, storey: height of one, court: width of the wings.
 * windows: per side, how many in a row (order of sides as in the kit: 0 rear, 1 right, 2 front, 3 left).
 * fallen: the front wing has lost its floors and roof, its outer wall stands with a broken top.
 */
function block(b, detail, { x0, z0, x1, z1, base, storeys, storey, parapet, court, wall, trim, leaf, windows, fallen = false, door, seed }) {
  const [w, d] = [x1 - x0, z1 - z0];
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const top = base + storeys * storey;
  const paint = () => b.use(...wall);
  const edge = () => b.use(...trim);
  b.at(trs(cx, 0, cz), () => {
    const ring = rect(-w / 2, -d / 2, w / 2, d / 2);
    const inner = rect(-w / 2 + court, -d / 2 + court, w / 2 - court, d / 2 - court);
    const hall = fallen ? rect(-w / 2, -d / 2 + 0.9, w / 2, d / 2) : ring; // roofed part
    paint();
    if (fallen) {
      b.walls(hall, base, top + parapet);
      brokenFront(b, w, d, { base, top: top + parapet, detail, seed });
    } else {
      b.walls(ring, base, top + parapet);
    }
    if (detail === 2) {
      b.use('terrace').cap(hall, [], top + parapet);
      return;
    }
    b.use('terrace', [236, 228, 214]);
    b.cap(hall, [inner], top);
    paint();
    b.walls(hall.map(([x, z]) => [x * (1 - 0.7 / w), z * (1 - 0.7 / d)]), top, top + parapet, { inward: true });
    b.walls(inner, base, top, { inward: true });
    edge();
    b.prism(hall, top + parapet, top + parapet + 0.08, { holes: [hall.map(([x, z]) => [x * (1 - 0.7 / w), z * (1 - 0.7 / d)])] });
    for (let i = 1; i <= storeys; i++) {
      const y = base + i * storey - 0.14;
      for (const side of [0, 1, 3]) onFace(b, side, 0, y, (side % 2 ? w : d) / 2, () => b.box(-(side % 2 ? d : w) / 2 - 0.1, 0, -0.02, (side % 2 ? d : w) / 2 + 0.1, 0.14, 0.1, ['north']));
    }
    if (door) onFace(b, 2, door.t ?? 0, base, d / 2, () => closedDoor(b, door.w, door.h, { d: 0.22, stone: edge, bands: detail ? 1 : 2, leaf: 'wood_old' }));
    const rng = makeRng(seed);
    windows.forEach((n, side) => {
      const l = side % 2 ? d : w;
      for (let s = 0; s < storeys; s++) for (let i = 0; i < n; i++) {
        const t = -l / 2 + ((i + 0.5) * l) / n;
        const open = rng.chance(0.4);
        if (door && side === 2 && s === 0 && Math.abs(t - (door.t ?? 0)) < 1.6) continue;
        if (detail && (i + s) % 2) continue;
        onFace(b, side, t, base + s * storey + 0.95, (side % 2 ? w : d) / 2, () => (detail
          ? b.use('flat', [58, 48, 40], 0.7).quad([-0.42, 0, 0.02], [0.42, 0, 0.02], [0.42, 1.25, 0.02], [-0.42, 1.25, 0.02])
          : shuttered(b, 0.84, 1.25, { stone: edge, leaf, open })));
      }
    });
  });
}

/** Free-standing outer wall of the fallen wing, thickness 0.9 m, with a ragged top. */
function brokenFront(b, w, d, { base, top, detail, seed }) {
  const rng = makeRng(seed + 5);
  const n = detail === 2 ? 4 : detail === 1 ? 6 : 14;
  const heights = Array.from({ length: 15 }, (_, i) => top - (i < 2 || i > 12 ? 0.1 : 0.5 + 2.1 * rng.next()));
  for (let i = 0; i < n; i++) {
    const [a, c] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n];
    const y = heights[Math.round((i * 14) / n)];
    const next = heights[Math.round(((i + 1) * 14) / n)] ?? base;
    const prev = i ? heights[Math.round(((i - 1) * 14) / n)] : base;
    b.quad([c, base, -d / 2], [a, base, -d / 2], [a, y, -d / 2], [c, y, -d / 2], { u0: -c });
    b.quad([a, y, -d / 2], [a, y, -d / 2 + 0.9], [c, y, -d / 2 + 0.9], [c, y, -d / 2]);
    b.quad([a, base, -d / 2 + 0.9], [c, base, -d / 2 + 0.9], [c, y, -d / 2 + 0.9], [a, y, -d / 2 + 0.9]);
    if (y > next) b.quad([c, i < n - 1 ? next : base, -d / 2 + 0.9], [c, i < n - 1 ? next : base, -d / 2], [c, y, -d / 2], [c, y, -d / 2 + 0.9]);
    if (y > prev) b.quad([a, i ? prev : base, -d / 2], [a, i ? prev : base, -d / 2 + 0.9], [a, y, -d / 2 + 0.9], [a, y, -d / 2]);
  }
}

// [doc] 26 x 26 m, 11.5 m high, three storeys, platform 1.5 m, court in the middle, door 0.84 x 1.70 m, faces west, west wing fallen in.
// Between the lane and the houses behind only 21.8 m are free across the axis, so the block is that much narrower than recorded.
const B = { x0: -4.2, x1: 17.6, z0: -13, z1: 13, platform: 1.5, height: 11.5, ledge: 0.45 };
export const bharatiMatha = (ground) => [{
  kind: 'custom',
  draw(b, detail) {
    const stone = ['sandstone_plain', [232, 224, 212]];
    addPlatform(b, { ring: rect(B.x0, B.z0, B.x1, B.z1), height: B.platform, mouldings: 5, detail, material: 'sandstone_dark', tint: [252, 244, 232], seed: 16 });
    block(b, detail, {
      x0: B.x0 + B.ledge, z0: B.z0 + B.ledge, x1: B.x1 - B.ledge, z1: B.z1 - B.ledge, base: B.platform, storeys: 3, storey: 3.05, parapet: B.height - B.platform - 9.15 - 0.08,
      court: 5.6, wall: stone, trim: ['sandstone_dark', [255, 246, 232]], leaf: [92, 74, 58], windows: [5, 7, 5, 7], fallen: true, door: { w: 0.84, h: 1.7 }, seed: 1016,
    });
    b.use('sandstone_dark', [252, 244, 232]);
    if (detail < 2) stair(ground, b);
  },
  solids: (tag) => [
    prism(rect(B.x0, B.z0, B.x1, B.z1), -DEEP, B.platform, `${tag}:platform`, true),
    prism(rect(B.x0 + B.ledge, B.z0 + B.ledge, B.x1 - B.ledge, B.z1 - B.ledge), -DEEP, B.height, `${tag}:house`),
    ...stair(ground, undefined, tag),
  ],
}];
function stair(ground, mesh, tag = 'matha') {
  const x = (B.x0 + B.x1) / 2;
  const y0 = ground(x, B.z0 - 1.5);
  const n = Math.ceil((B.platform - y0) / 0.3);
  return flight({ from: [x, B.z0 - 0.3 * n], dir: [0, 1], width: 2.2, y0, rise: (B.platform - y0) / n, run: 0.3, n, tag: `${tag}:step`, mesh });
}

/** Outside the playable area and without any source: a two-storeyed painted front, kept anonymous. */
export const gaudiyaMath = () => [{
  kind: 'custom',
  draw(b, detail) {
    const wall = ['plaster_paint', [236, 206, 170]];
    const trim = ['plaster_paint', [168, 78, 58]];
    b.use(...trim).box(-6, -DEEP, -4.6, 6, 0.45, 4.6, ['bottom']);
    block(b, detail, { x0: -5.8, z0: -4.4, x1: 5.8, z1: 4.4, base: 0.45, storeys: 2, storey: 3.1, parapet: 0.85, court: 3, wall, trim, leaf: [112, 66, 48], windows: [4, 3, 5, 3], door: { w: 1.3, h: 2.1 }, seed: 1351 });
  },
  solids: (tag) => [prism(rect(-6, -4.6, 6, 4.6), -DEEP, 7.5, `${tag}:house`)],
}];
