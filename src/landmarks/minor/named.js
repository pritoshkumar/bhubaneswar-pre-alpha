// The other named temples. Sizes in metres; [doc] = stated by a source in evidence.js, everything else is modelled.
// Frame of every plan: entrance towards -z, x to the right of someone leaving, origin on the mapped point or outline.
import { boundary } from './boundary.js';
import { onFace } from '../kit/ornament.js';
import { vajramastaka } from './khakhara.js';
import { monument } from './monument.js';
import { stairsTo } from './plans.js';
import { WORN, finish, trident } from './small.js';
import { gauri } from './gauri.js';

const RED_STONE = finish('sandstone_red', [246, 232, 220]);
const GREY_STONE = finish('sandstone_dark', [252, 240, 226]);
const LIME = finish('limewash_stone', [252, 248, 238]);
const OCHRE_WASH = finish('plaster_stained', [184, 126, 98], [160, 98, 76]);

/** Closed link between tower and hall, lower and narrower than both. */
const joint = (z0, z1, w, h, look, y = 0) => ({ kind: 'block', at: (z0 + z1) / 2, w, d: z1 - z0 + 0.4, h, look, y });
/** Same spire rows on every kind of paga: small copies of the tower that climb the edges of the great one. */
const climbing = (w, h, t = 0.01, more = {}) => ({ paga: 'anuratha', t, w, h, sink: 0.22, ...more });

// Siddhesvara. Whole length 17.40 m, tower with five projections, five-part wall, small towers on the spire, a lion on each side;
// hall with a stepped roof; both on a platform [doc]. Heights of the tower: Ganguly 1912, foot by foot. Platform = mapped outline.
function siddheswar(ground) {
  const y = 0.6;
  const [tower, front] = [7.4, -8.7];
  return [
    { kind: 'plinth', half: 4.27, z0: -9.57, z1: 9.57, h: y, look: RED_STONE },
    ...stairsTo(ground, { z: -9.6, w: 2.2, top: y, look: RED_STONE }),
    { kind: 'great', at: 8.7 - tower / 2, y, w: tower, wall: 4.88, spire: 7.32, crown: { r: 2.1, neck: 0.9, cushion: 0.72, cap: 0.74, pot: 1.14 }, ratha: 5, bada: 'pancha', storeys: 5, courses: 5,
      curve: [0.1, 0.26, 3.4], spires: [climbing(0.17, 0.46, 0.01, { far: true }), climbing(0.13, 0.24, 0.42), { paga: 'kanika', t: 0.01, w: 0.13, h: 0.3 }], lions: { t: 0.6, size: 1 }, blind: [2], look: RED_STONE, seed: 153, rich: true },
    { kind: 'greathall', at: front + 4.15, y, w: 8.1, d: 8.3, wall: 3.9, roof: 3, groups: [4, 3], ratha: 5, bell: { r: 1.45, h: 1 }, crown: { r: 0.92, neck: 0.22, cushion: 0.36, cap: 0.3, pot: 0.55 },
      blind: [0], look: RED_STONE, seed: 161, rich: true, doors: [{ side: 2, w: 1.15, h: 2.15 }], windows: [{ side: 1, y: 1.15, w: 1.5, h: 1.35, type: 'baluster', n: 5 }, { side: 3, y: 1.15, w: 1.5, h: 1.35, type: 'baluster', n: 5 }] },
    joint(front + 8.3, 8.7 - tower, 4.8, 4.3, RED_STONE, y),
  ];
}

// Parasuramesvara: 15.45 x 6.98 x 12.80 m, faces west, no plinth [doc]. Tower 22 ft 6 in square; 35 ft 8 in to the top of the spire, of
// which the spire is 21 ft 5 in; ribbed cushion 2 ft 3 in; trident 1 ft 8 in. Hall roof in two slopes of 5 ft 7 in and 6 ft slabs, with
// 6 openings between them in front and 12 on each side; doorway 4 ft 1 in high in a frame 7 ft high (Ganguly 1912).
function parasurameswar() {
  const [tower, hall] = [6.86, 8.59];
  const at = 7.725 - tower / 2;
  const look = GREY_STONE;
  return [
    { kind: 'great', at, w: tower, wall: 4.34, spire: 6.53, crown: { r: 1.86, neck: 0.3, cushion: 0.69, cap: 0.42, pot: 0.3, capShare: 0.82 }, ratha: 3, bada: 'tri', storeys: 5, courses: 4,
      curve: [0.12, 0.31, 3.4], medallions: [[0.04, 0.42], [0.24, 0.72], [0.62, 0.45]], foot: 'carved', cornice: 4, blind: [2], look, seed: 141, rich: true },
    { kind: 'terrace', at: -7.725 + hall / 2, w: 6.98, d: hall, wall: 2.5, run: 1.62, clear: 0.42, lights: [0, 12, 6, 12], look, seed: 145,
      windows: [{ side: 2, t: -2.12, y: 0.62, w: 0.95, h: 1.15, holes: [4, 5] }, { side: 2, t: 2.12, y: 0.62, w: 0.95, h: 1.15, holes: [4, 5] }, { side: 1, t: -0.6, y: 0.75, w: 1.05, h: 0.95, holes: [5, 4] }, { side: 3, t: 0.6, y: 0.75, w: 1.05, h: 0.95, holes: [5, 4] }],
      niches: [1, 3].flatMap((side) => [-3.3, -2.05, 0.95, 2.2].map((t) => ({ side, t: side === 1 ? t : -t, y: 0.62, w: 0.62, h: 1.22 }))), figures: { y: 2.02, h: 0.24, sides: [1, 2, 3], every: 0.36 } },
    { kind: 'porch', z: -7.725, depth: 0.41, w: 1.75, h: 2.13, open: 1.24, look },
    ornament(at, 6.86, look),
  ];
}

/** Gable ornaments over the hall, two above each other, and the iron trident on top (the last 0.5 m of the height). */
function ornament(at, w, look) {
  const stone = (b) => () => b.use(look.material, look.tint);
  return {
    kind: 'custom', at,
    draw: (b, detail) => {
      if (detail === 2) return;
      stone(b)();
      onFace(b, 2, 0, 4.42, 0.47 * w, () => vajramastaka(b, { w: 2.5, h: 2.9, d: 0.3, back: 0.7, detail, stone: stone(b) }));
      onFace(b, 2, 0, 7.4, 0.4 * w, () => vajramastaka(b, { w: 1.5, h: 1.7, d: 0.24, back: 0.6, detail, stone: stone(b) }));
      onFace(b, 2, 0, 12.29, 0, () => trident(b, 0.51));
    },
    solids: () => [],
  };
}

// Kedaresvara: 21.00 x 9.60 m, faces south, lime-washed; tower 9.60 m square with wall 5.40, spire 5.30 and crown 3.00 m, link 0.60 m,
// hall 10.80 m long with a roof of 4.00 and a crown of 3.00 m [doc]. Gauri stands 6.00 m south of it and faces east [doc].
// The mapped point names the pair, so the middle of the pair stands on it. Frame of the site: north = -z, east = +x.
const KEDAR = { x: 0, at: -5.79 };
const GAURI = { x: 0, at: 13.46 };
function kedarGouri(ground) {
  const tower = 9.6;
  const back = 10.5;
  const wall = 4.1;
  const kedar = [
    { kind: 'great', at: back - tower / 2, w: tower, wall: 5.4, spire: 5.3, crown: { r: 2.45, neck: 0.55, cushion: 0.85, cap: 0.7, pot: 0.9 }, ratha: 5, bada: 'pancha', storeys: 5, courses: 4,
      curve: [0.12, 0.3, 3], lions: { t: 0.52, size: 1 }, blind: [2], figures: false, look: LIME, seed: 91 },
    joint(back - tower - 0.6, back - tower, 5.6, 4.6, LIME),
    { kind: 'greathall', at: -back + 5.4, w: 9.6, d: 10.8, wall, roof: 4, groups: [5, 4], ratha: 5, bell: { r: 1.75, h: 1.15 }, crown: { r: 1.1, neck: 0.25, cushion: 0.45, cap: 0.35, pot: 0.8 }, blind: [0], figures: false,
      look: LIME, seed: 92, doors: [{ side: 2, w: 1.3, h: 2.3 }], windows: [{ side: 1, y: 1.3, w: 1.7, h: 1.4, type: 'baluster', n: 5 }, { side: 3, y: 1.3, w: 1.7, h: 1.4, type: 'baluster', n: 5 }] },
  ];
  const under = (p) => (x, z) => ground(p.x + Math.cos(p.yaw) * x + Math.sin(p.yaw) * z, p.at - Math.sin(p.yaw) * x + Math.cos(p.yaw) * z);
  const g = { ...GAURI, yaw: -Math.PI / 2 };
  return [
    { kind: 'group', ...KEDAR, yaw: Math.PI, plan: kedar },
    { kind: 'group', ...g, plan: gauri(under(g), LIME) },
  ];
}

// Chitrakarini: 16.85 x 8.00 m, about 12 m high, faces east; tower and hall with seven projections [doc]. Four slender towers
// 3.05 m square and about 9 m high at the corners of the inner court of 32.60 x 23.80 m; the eastern pair looks west, the western pair east [doc].
function chitrakarini(ground) {
  const [side, front] = [8, -8.425];
  const [cx, cz] = [11.9 - 1.525 - 1, 16.3 - 1.525 - 1.5];
  const corners = [[-cx, -cz, 39], [-cx, cz, 38], [cx, cz, 40], [cx, -cz, 41]].map(([x, at, seed]) => ({
    kind: 'group', x, at, y: ground(x, at), yaw: at < 0 ? Math.PI : 0,
    plan: [
      { kind: 'tower', w: 3.05, wall: 2.55, spire: 4.35, crown: 2.1, ratha: 7, bada: 'pancha', storeys: 5, foot: 1, cornice: 1, look: GREY_STONE, seed, niches: [0, 1, 3] },
      { kind: 'porch', z: -1.525, depth: 0.45, w: 1.5, h: 1.95, look: GREY_STONE },
    ],
  }));
  return [
    { kind: 'great', at: -front - side / 2, w: side, wall: 3.75, spire: 5.65, crown: { r: 2.1, neck: 0.6, cushion: 0.72, cap: 0.58, pot: 0.75 }, ratha: 7, bada: 'pancha', storeys: 6, courses: 3,
      curve: [0.11, 0.29, 3.2], spires: [climbing(0.13, 0.36, 0.01, { inner: true })], lions: { t: 0.55, size: 0.95 }, blind: [2], figures: false, look: GREY_STONE, seed: 37, lean: true },
    joint(front + 8, front + 8.85, 4.6, 3.3, GREY_STONE),
    { kind: 'greathall', at: front + 4, w: 8, wall: 3.2, roof: 2.5, groups: [4, 3], ratha: 7, bada: 'pancha', bell: { r: 1.35, h: 0.85 }, crown: { r: 0.85, neck: 0.2, cushion: 0.34, cap: 0.26, pot: 0.5 }, blind: [0, 2], figures: false, look: GREY_STONE, seed: 47, lean: true,
      doors: [{ side: 2, w: 1.1, h: 2 }], windows: [{ side: 1, y: 1.05, w: 1.45, h: 1.2, type: 'baluster', n: 5 }, { side: 3, y: 1.05, w: 1.45, h: 1.2, type: 'baluster', n: 5 }] },
    ...corners,
  ];
}

// Yamesvara: 18.10 x 10.30 m, about 12 m high, faces east; five projections; in front of it a detached hall of pillars that has lost its
// roof [doc]. Size, distance and number of pillars are modelled. Four small shrines and a pavilion of the court have no stated place: left out.
function yameswar() {
  const [tower, hall, front] = [8, 9.5, -9.05];
  return [
    { kind: 'great', at: -front - tower / 2, w: tower, wall: 3.8, spire: 5.5, crown: { r: 2.1, neck: 0.6, cushion: 0.74, cap: 0.6, pot: 0.76 }, ratha: 5, bada: 'pancha', storeys: 5, courses: 4,
      curve: [0.12, 0.28, 3], lions: { t: 0.55, size: 0.95 }, spires: [climbing(0.15, 0.34)], blind: [2], look: GREY_STONE, seed: 71 },
    joint(front + hall, -front - tower, 5, 3.4, GREY_STONE),
    { kind: 'greathall', at: front + hall / 2, w: 10.3, d: hall, wall: 3.4, roof: 3, groups: [4, 3], ratha: 5, bell: { r: 1.6, h: 0.95 }, crown: { r: 1, neck: 0.22, cushion: 0.38, cap: 0.3, pot: 0.55 }, blind: [0], look: GREY_STONE, seed: 76,
      doors: [{ side: 2, w: 1.2, h: 2.1 }], windows: [{ side: 1, y: 1.1, w: 1.6, h: 1.3, type: 'baluster', n: 5 }, { side: 3, y: 1.1, w: 1.6, h: 1.3, type: 'baluster', n: 5 }] },
    pillaredHall({ at: -17.4, side: 7.8, base: 0.4, height: 2.5, look: GREY_STONE }),
  ];
}

/** Low platform with rows of square pillars that carry nothing but their beams. */
function pillaredHall({ at, side, base, height, look }) {
  const n = 4;
  const w = 0.46;
  const spots = Array.from({ length: n }, (_, i) => -side / 2 + 0.55 + (i * (side - 1.1)) / (n - 1));
  const all = spots.flatMap((x) => spots.map((z) => [x, z]));
  const top = base + height;
  return {
    kind: 'custom', at,
    draw: (b, detail) => {
      const stone = () => b.use(look.material, look.tint);
      stone();
      b.box(-side / 2, -0.8, -side / 2, side / 2, base - 0.06, side / 2, ['bottom', 'top']);
      b.use('stone_paving', WORN).box(-side / 2 - 0.03, base - 0.06, -side / 2 - 0.03, side / 2 + 0.03, base, side / 2 + 0.03);
      stone();
      for (const [x, z] of all) {
        const h = w / 2;
        b.box(x - h, base, z - h, x + h, top, z + h, ['bottom', 'top']);
        if (detail) continue;
        b.box(x - 1.28 * h, base, z - 1.28 * h, x + 1.28 * h, base + 0.28, z + 1.28 * h, ['bottom']);
        b.box(x - 1.12 * h, base + 1.15, z - 1.12 * h, x + 1.12 * h, base + 1.36, z + 1.12 * h);
        b.box(x - 1.5 * h, top - 0.3, z - 1.5 * h, x + 1.5 * h, top - 0.02, z + 1.5 * h);
      }
      // Beams along both directions; the slabs they carried are gone.
      const [a, c] = [spots[0] - w / 2, spots.at(-1) + w / 2];
      for (const q of spots) b.box(a, top, q - 0.19, c, top + 0.34, q + 0.19);
      for (const q of [spots[0], spots.at(-1)]) b.box(q - 0.19, top + 0.34, a, q + 0.19, top + 0.62, c);
      // Two steps on the side of the gate and on the side of the temple.
      for (const s of [-1, 1]) b.box(-1.1, -0.6, s < 0 ? -side / 2 - 0.36 : side / 2, 1.1, base / 2, s < 0 ? -side / 2 : side / 2 + 0.36, ['bottom']);
    },
    solids: (tag) => {
      const box = (x0, z0, x1, z1, y0, y1, name, walk = false) => ({ kind: 'prism', ring: [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], y0, y1, tag: `${tag}:${name}`, walk });
      const s = side / 2 + 0.03;
      return [
        box(-s, -s, s, s, -0.8, base, 'plinth', true),
        box(-1.1, -s - 0.33, 1.1, s + 0.33, -0.6, base / 2, 'step', true),
        ...all.map(([x, z]) => box(x - 0.62 * w, z - 0.62 * w, x + 0.62 * w, z + 0.62 * w, base, top + 0.5, 'pillar')),
      ];
    },
  };
}

// Tirthesvara: 8.06 x 4.30 x 7.21 m, faces west; five projections, buried up to the foot mouldings; the hall is a later addition,
// 3.40 m long and 4.15 m broad, its roof 1.30 and its crown 0.98 m high; plaster with an ochre-red wash [doc].
function tirtheswar() {
  return [
    { kind: 'tower', at: 4.03 - 2.15, w: 4.3, wall: 1.95, spire: 3.35, crown: 1.91, ratha: 5, bada: 'pancha', foot: 1, storeys: 6, look: GREY_STONE, seed: 164, medal: 0.24, niches: [0, 1, 3], guard: { t: 0.55, size: 0.42 } },
    { kind: 'block', at: -0.45, w: 2.5, d: 0.6, h: 1.8, look: OCHRE_WASH },
    { kind: 'hall', at: -4.03 + 1.7, w: 4.15, d: 3.4, wall: 1.85, roof: 1.3, crown: 0.98, tiers: 4, ratha: 3, foot: 1, look: finish('plaster_stained', [235, 216, 164], [185, 111, 75]), roofEdgeBand: true, seed: 185, door: { w: 0.8, h: 1.45 }, windows: [{ side: 1, y: 0.7, w: 0.75, h: 0.6 }, { side: 3, y: 0.7, w: 0.75, h: 0.6 }] },
  ];
}

const box = (minX, minZ, maxX, maxZ) => ({ minX, minZ, maxX, maxZ });

export const siddheswarSite = monument({ key: 'siddheswar', bounds: box(224, -221, 252, -202), where: { centre: 'footprint', maxLength: 30 }, plan: siddheswar });
export const parasurameswarSite = monument({ key: 'parasurameswar', bounds: box(105, -243, 124, -233), plan: parasurameswar });
export const kedarGouriSite = monument({ key: 'kedar_gouri', bounds: box(233, -149, 249, -112), where: northUp('kedar_gouri'), plan: kedarGouri });
export const chitrakariniSite = monument({ key: 'chitrakarini', bounds: box(-493, 157, -425, 224), plan: chitrakarini, court: boundary('chitrakarini') });
export const yameswarSite = monument({ key: 'yameswar', bounds: box(-708, 50, -643, 95), plan: yameswar, court: boundary('yameswar') });
export const tirtheswarSite = monument({ key: 'shrine_839662021', bounds: box(-327, 152, -304, 171), plan: tirtheswar, court: boundary('shrine_839662021') });

/** Placement on the mapped point without turning: north = -z. */
function northUp(key) {
  return (world) => {
    const lm = world.landmarks?.[key];
    return lm ? { x: lm.anchor[0], y: lm.baseY ?? world.terrainAt(...lm.anchor), z: lm.anchor[1], yaw: 0, axisDeg: 0 } : null;
  };
}
