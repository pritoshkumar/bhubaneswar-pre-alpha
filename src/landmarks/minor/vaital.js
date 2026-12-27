// Vaital Deula (8th century): the tower with the barrel roof, its flat hall with four little towers built into the corners, and the
// neighbouring Sisiresvara. Frame: east = -z (the way it faces), south = +x. All heights of the tower follow Ganguly's survey of 1912.
import { makeRng, trs } from '../deps.js';
import { onFace } from '../kit/ornament.js';
import { stoneShade } from '../kit/rekha.js';
import { lid } from '../kit/skin.js';
import { frieze } from './early.js';
import { boss, niche } from './great.js';
import { barrel, cornerCushion, pilasterRing, pilasters, vajramastaka, vaultFinial } from './khakhara.js';
import { monument } from './monument.js';
import { stairsTo } from './plans.js';
import { finish, rooted, trident } from './small.js';

const STONE = finish('sandstone_dark', [250, 232, 216]);
const PLASTER = ['plaster_old', [142, 124, 104]]; // the vault is plastered, not carved [doc]

// Plan of the tower: 20 feet north to south, 17 feet 6 inches east to west [doc].
const HX = 3.05;
const HZ = 2.665;
const FULL = { nx: 5, nz: 3, gap: 0.2, depth: 0.16 };

// [height, share of the length, share of the depth, projection, light]. Foot 1.32 m, wall 1.27 m, cornice 0.38 m, two storeys [doc].
const BODY = [
  [0, 1, 1, 0.16, 0.66], [0.3, 1, 1, 0.16, 1], [0.34, 1, 1, 0.03, 0.6], [0.38, 1, 1, 0.03, 0.6], [0.45, 1, 1, 0.13, 1], [0.57, 1, 1, 0.17, 1], [0.68, 1, 1, 0.12, 1], [0.72, 1, 1, 0.02, 0.6],
  [0.77, 1, 1, 0.02, 0.6], [0.8, 1, 1, 0.13, 1], [0.97, 1, 1, 0.13, 1], [1, 1, 1, 0.02, 0.6], [1.05, 1, 1, 0.02, 0.6], [1.1, 1, 1, 0.11, 1], [1.25, 1, 1, 0.13, 1], [1.32, 1, 1, 0.01, 0.65],
  [1.34, 1, 1, 0, 0.7], [1.5, 1, 1, 0, 1], [2.45, 1, 1, 0, 1], [2.59, 1, 1, 0, 0.7],
  [2.61, 1, 1, 0.03, 0.6], [2.66, 1, 1, 0.1, 1], [2.75, 1, 1, 0.1, 1], [2.78, 1, 1, 0.03, 0.6], [2.82, 1, 1, 0.03, 0.6], [2.87, 1, 1, 0.16, 1], [2.95, 1, 1, 0.18, 1], [2.98, 0.98, 0.98, 0, 0.6],
  [3, 0.965, 0.965, -0.06, 0.5], [3.36, 0.965, 0.965, -0.06, 0.6], [3.39, 0.965, 0.965, 0.1, 1], [3.48, 0.965, 0.965, 0.1, 1], [3.51, 0.965, 0.965, 0, 0.6],
  [3.53, 0.962, 0.96, 0, 0.7], [3.9, 0.95, 0.94, 0, 1], [4.12, 0.932, 0.918, 0, 0.9], [4.15, 0.925, 0.91, -0.05, 0.6], [4.2, 0.922, 0.908, 0.07, 1], [4.28, 0.922, 0.908, 0.07, 1], [4.31, 0.91, 0.895, -0.02, 0.6],
  [4.33, 0.9, 0.885, -0.06, 0.5], [4.62, 0.9, 0.885, -0.06, 0.6], [4.65, 0.9, 0.885, 0.08, 1], [4.73, 0.9, 0.885, 0.08, 1], [4.76, 0.895, 0.88, 0, 0.6],
  [4.78, 0.892, 0.875, 0, 0.7], [5.1, 0.877, 0.855, 0, 1], [5.36, 0.857, 0.828, 0, 0.9], [5.39, 0.85, 0.82, -0.05, 0.6], [5.44, 0.848, 0.818, 0.07, 1], [5.53, 0.848, 0.818, 0.07, 1], [5.56, 0.83, 0.8, -0.04, 0.6],
];
const FAR_BODY = [0, 15, 17, 19, 21, 26, 28, 31, 35, 38, 40, 43, 47, 50, 51];
// The swelling lower part of the roof (vaitala pada), 2.6 m high [doc], on a recessed neck.
const PADA = [
  [5.56, 0.8, 0.76, 0, 0.5], [5.75, 0.8, 0.76, 0, 0.55], [5.78, 0.835, 0.82, 0.05, 0.9], [6.1, 0.84, 0.825, 0.05, 1], [6.13, 0.84, 0.825, 0, 0.7], [6.22, 0.846, 0.832, 0, 1], [6.7, 0.852, 0.838, 0, 1],
  [7.2, 0.843, 0.818, 0, 1], [7.6, 0.823, 0.778, 0, 1], [7.95, 0.793, 0.718, 0, 1], [8.15, 0.767, 0.672, 0, 0.9], [8.17, 0.72, 0.6, 0, 0.45], [8.42, 0.72, 0.6, 0, 0.55], [8.44, 0.8, 0.7, 0, 0.8], [8.54, 0.805, 0.705, 0, 1],
];
const FAR_PADA = [0, 2, 6, 8, 10, 11, 12, 13, 14]; // starts where BODY ends, or the sky shows through
const SPRING = 8.54;
const VAULT = 1.42;
const TOP = 11.33; // from the platform to the points of the tridents; 11.58 m from the ground [doc]

function tower(b, detail) {
  const shade = stoneShade(makeRng(175), STONE.tint);
  const stone = () => b.use(STONE.material, STONE.tint);
  const skinOf = (profile, plan) => profile.map(([y, kx, kz, off, ao]) => ({
    ring: pilasterRing({ ...plan, hx: HX * kx, hz: HZ * kz, off }), y, ao, mat: STONE.material, rgb: shade(),
  }));
  const plain = { nx: 1, nz: 1, gap: 0, depth: 0 };
  const pick = (rows, ids) => (detail === 2 ? ids.filter((_, i) => i % 3 === 0 || i === ids.length - 1) : ids).map((i) => rows[i]);
  b.bands(rooted(skinOf(detail ? pick(BODY, FAR_BODY) : BODY, detail ? plain : FULL)));
  b.bands(skinOf(detail ? pick(PADA, FAR_PADA) : PADA, detail ? plain : { nx: 3, nz: 3, gap: 0.12, depth: 0.05 }));
  stone();
  lid(b, { pts: pilasterRing({ ...plain, hx: HX * 0.805, hz: HZ * 0.705 }).pts }, SPRING);
  b.use(...PLASTER);
  barrel(b, { lx: 0.79 * HX, lxTop: 0.7 * HX, lz: 0.69 * HZ, y0: SPRING, h: VAULT, sag: 0.05, detail });

  // Three cushions with pots and iron tridents in a row on the ridge [doc]: the "three heads" the temple is named after.
  for (const x of [-1.36, 0, 1.36]) {
    const y = SPRING + VAULT + (x ? 0.01 : -0.03);
    const point = TOP - y;
    b.at(trs(x, y, 0), () => {
      stone();
      vaultFinial(b, detail === 2 ? point : 0.77 * point, detail);
      if (detail < 2) b.at(trs(0, 0.7 * point, 0), () => trident(b, 0.3 * point));
    });
  }
  if (detail === 2) return;
  stone();
  // Horseshoe gables on both ends, and the largest one over the hall [doc].
  for (const side of [1, 3]) onFace(b, side, 0, 5.84, 0.86 * HX, () => vajramastaka(b, { w: 2.75, h: 3.35, d: 0.26, back: 0.75, detail, stone }));
  onFace(b, 2, 0, 3.95, 0.93 * HZ, () => vajramastaka(b, { w: 2.5, h: 4.3, d: 0.3, back: 0.95, detail, stone }));
  if (detail) return;

  // Pilasters with niches: five on the long back, three on each end [doc]. The front is hidden by the hall.
  const plan = { ...FULL, hx: HX, hz: HZ };
  for (const [side, t, w] of pilasters(plan)) {
    if (side === 2) continue;
    onFace(b, side, t, 1.36, side % 2 ? HX : HZ, () => niche(b, Math.min(0.78, 0.8 * w), 1.18, 0.13, 'khakhara', Math.abs(t) > 0.1));
  }
  for (const [y, k, kz, sides] of [[3.6, 0.955, 0.95, [0, 1, 3]], [4.84, 0.885, 0.867, [0, 1, 2, 3]]]) {
    const at = { ...FULL, hx: HX * k, hz: HZ * kz };
    for (const [side, t] of pilasters(at)) {
      if (!sides.includes(side) || (side === 2 && Math.abs(t) < 1.3)) continue;
      onFace(b, side, t, y, side % 2 ? at.hx : at.hz, () => boss(b, 0.24));
    }
  }
  // Recesses above the wall with a row of small figures, posture left open.
  for (const [y, h, k] of [[3.03, 0.3, 0.945], [4.35, 0.25, 0.88]]) frieze(b, { hx: HX * k - 0.02, hz: HZ * k - 0.02, y, h, sides: [0, 1, 3] });
  for (const [y, k, kz] of [[4.02, 0.94, 0.925], [5.26, 0.866, 0.842]]) {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.at(trs(sx * (HX * k - 0.24), y, sz * (HZ * kz - 0.24)), () => cornerCushion(b, 0.32));
  }
}

const HALL = finish('sandstone_dark', [244, 228, 212]);
const LENGTH = 12.07; // over all, with the hall [doc]
const WIDE = 5.86; // breadth [doc]
const TOWER_AT = LENGTH / 2 - HZ;
const HALL_END = TOWER_AT - HZ;
const BASE = 0.25; // height of the platform [doc]

function vaital(ground) {
  const [front, back] = [-LENGTH / 2 + 0.3, HALL_END];
  const s = 1.46; // corner towers, size modelled
  const corners = [-1, 1].flatMap((i) => [-LENGTH / 2 + s / 2, HALL_END - s / 2].map((at) => ({
    kind: 'tower', x: i * (WIDE / 2 - s / 2), at, y: BASE, w: s, wall: 1.95, spire: 1.85, crown: 0.95, ratha: 3, storeys: 4, foot: 2, cornice: 1, look: HALL, seed: 60 + 3 * i + at,
  })));
  return [
    { kind: 'plinth', half: 3.36, z0: -6.45, z1: 6.45, h: BASE, look: STONE },
    ...stairsTo(ground, { z: -6.48, w: 1.6, top: BASE, look: STONE }),
    { kind: 'custom', at: TOWER_AT, y: BASE, draw: tower, solids: (tag) => towerSolids(tag) },
    { kind: 'terrace', at: (front + back) / 2, y: BASE, w: WIDE - 0.62, d: back - front, wall: 2.45, run: 1.25, clear: 0.34, lights: [0, 7, 4, 7], look: HALL, seed: 236, door: { w: 0.82, h: 1.75 },
      windows: [{ side: 1, t: -0.1, y: 0.95, w: 0.95, h: 0.8, holes: [5, 4] }, { side: 3, t: 0.1, y: 0.95, w: 0.95, h: 0.8, holes: [5, 4] }] },
    ...corners,
    { kind: 'block', at: -8.7, w: 0.3, d: 0.3, h: 1.3, look: STONE }, // the stone post in front of the hall [doc], distance modelled
  ];
}

const towerSolids = (tag) => {
  const at = (hx, hz, y0, y1) => ({ kind: 'prism', ring: [[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]], y0, y1, tag: `${tag}:temple`, walk: false });
  return [at(HX + 0.14, HZ + 0.14, -0.8, 3), at(0.95 * HX, 0.95 * HZ, 3, 8.2)];
};

// Sisiresvara: 10.60 x 5.50 x 8.00 m, faces east, five projections, two-tiered flat hall, low platform [doc]. It stands beside Vaital in
// the same compound, on its north side [doc]; the distance between the two is modelled.
const GAP = 4;
function sisiresvara(ground) {
  const [side, hall] = [4.3, 6.3];
  const x = -(WIDE / 2 + GAP + 2.75);
  const stone = finish('sandstone_dark', [252, 240, 224]);
  return [
    { kind: 'plinth', x, half: 3.1, z0: -5.7, z1: 5.7, h: 0.22, look: stone },
    ...stairsTo(ground, { x, z: -5.73, w: 1.4, top: 0.22, look: stone }),
    { kind: 'great', x, at: 5.3 - side / 2, y: 0.22, w: side, wall: 2.65, spire: 3.75, crown: { r: 1.15, neck: 0.28, cushion: 0.5, cap: 0.3, pot: 0.3 }, ratha: 5, bada: 'tri', storeys: 5, courses: 3,
      curve: [0.09, 0.3, 3.2], medallions: [0.26], cornice: 3, foot: 'plain', blind: [2], look: stone, seed: 154 },
    { kind: 'terrace', x, at: 5.3 - side - hall / 2, y: 0.22, w: 5.5, d: hall, wall: 2.3, run: 1.3, clear: 0.34, lights: [0, 6, 4, 6], look: stone, seed: 163, door: { w: 0.85, h: 1.7 },
      windows: [{ side: 1, y: 0.9, w: 0.95, h: 0.85, holes: [5, 4] }, { side: 3, y: 0.9, w: 0.95, h: 0.85, holes: [5, 4] }] },
  ];
}

export const vaitalSite = monument({
  key: 'vaital',
  bounds: { minX: -596, minZ: -173, maxX: -575, maxZ: -152 },
  plan: (ground) => [...vaital(ground), ...sisiresvara(ground)],
});
