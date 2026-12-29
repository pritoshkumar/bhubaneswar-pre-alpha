// The neighbourhood temples: one plan per mapped point. Sizes in metres. [doc] = stated by a source in evidence.js, everything else
// is modelled. Frame of every plan: entrance towards -z, origin on the mapped point (or in the middle of the mapped outline).
import { hanumanHall } from './annex.js';
import { fourthShrine } from './astasambhu_four.js';
import { climb } from './great.js';
import { hallRelief } from './maitresvara.js';
import { bharatiMatha, gaudiyaMath } from './matha.js';
import { solidsOf, stairsTo } from './plans.js';
import { finish } from './small.js';

const GREY = finish('sandstone_dark', [255, 248, 236]);
const PALE = finish('sandstone_plain', [250, 240, 226]);
const LATERITE = finish('laterite', [252, 240, 228]);
const CEMENT = finish('plaster_stained', [206, 196, 178]);
const LIME = finish('limewash_stone', [255, 252, 244], [214, 150, 72]);
const YELLOW_RED = finish('plaster_stained', [214, 182, 118], [146, 78, 62]);
const RED_WASH = finish('plaster_stained', [178, 122, 102], [152, 98, 80]);
const OCHRE = finish('plaster_paint', [218, 176, 108], [240, 230, 208]);
const PLINTH = finish('stone_paving', [236, 228, 214]);

const door = (h, y = 0) => ({ w: 0.52 * h, h, y });
/** Heights of wall, spire and crown when only the total is known, in the proportions of the measured shrines (Astasambhu, Gangesvara). */
const split = (h, [a, c] = [0.3, 0.18]) => ({ wall: a * h, spire: (1 - a - c) * h, crown: c * h });

/** Single tower with a shallow porch in front; length along the axis is centred on the origin. */
const single = ({ w, d = w, h, heights = split(h), reachOut, look, seed, ratha = 5, bada = 'tri', storeys = 4, y = 0, ...more }) => {
  const at = reachOut / 2;
  return [
    { kind: 'tower', at, w, d, ...heights, ratha, bada, storeys, look, seed, y, ...more },
    { kind: 'porch', z: at - d / 2, depth: reachOut, w: 0.52 * w, h: 1.02 * heights.wall, look, y },
  ];
};

// Astasambhu: eight shrines. Sizes, facing and order are documented; the distances between them are modelled. [w along the row, d, total h, porch]
const FIVE = [[2.45, 2.47, 5.72, 0.53], [2.8, 2.8, 6.35, 0.3], [2.1, 2.1, 4.61, 0.45], [2.45, 2.45, 4.42, 0.45], [2.25, 2.2, 4.5, 0.35]];
const THREE = [[1.6, 1.6, 3.85, 0.3], [1.9, 2, 4.15, 0.41], [2.1, 2.1, 4.3, 0.33]];

function astasambhu() {
  const units = [];
  // draw: a drawing of its own for one shrine; place and colliders come from the plan all the same.
  const shrine = ([w, d, h, out], x, front, yaw, seed, look, extra = {}, draw = null) => {
    const c = Math.cos(yaw);
    const list = single({ w, d, h, reachOut: out, look, seed, storeys: 4, foot: 3, ...extra });
    const depth = d + out;
    const place = { x, at: front + (c * depth) / 2, yaw };
    units.push(draw ? { kind: 'custom', ...place, draw, solids: (tag) => solidsOf(list, tag) } : { kind: 'group', ...place, plan: list });
  };
  // Frame: -z = east, +x = south. The row of five runs from no. I in the south to no. V in the north and looks east.
  const gap = 0.95;
  let x = 3.95;
  FIVE.forEach((s, i) => {
    x -= s[0] / 2;
    shrine(s, x, 4.35, 0, 410 + i, i === 4 ? LATERITE : GREY, i < 4 ? { medal: 0.3 } : {}, i === 3 ? fourthShrine : null);
    x -= s[0] / 2 + gap;
  });
  // The three opposite look west: no. VI in the north, then VII and VIII. Their backs follow the slanting edge of the Godabari Kunda bank.
  x = -3.3;
  THREE.forEach((s, i) => {
    x += s[0] / 2;
    shrine(s, x, [2, 2.1, 2.95][i], Math.PI, 420 + i, GREY);
    x += s[0] / 2 + gap;
  });
  return units;
}

/** Tower and hall on one axis, the hall in front, the whole length centred on the origin. */
const pair = ({ tower, hall, gap = 0, look, seed, y = 0, hallKind = 'hall' }) => {
  const [td, hd] = [tower.d ?? tower.w, hall.d ?? hall.w];
  const half = (td + hd + gap) / 2;
  const units = [
    { kind: 'tower', at: half - td / 2, look, seed, y, ...tower },
    { kind: hallKind, at: -half + hd / 2, look, seed: seed + 1, y, ...hall },
  ];
  // Closed neck between the two, lower and narrower than both.
  if (gap) units.push({ kind: 'block', at: half - td - gap / 2, w: 0.55 * tower.w, d: gap + 0.4, h: 0.85 * Math.min(tower.wall, hall.wall), look, y });
  return units;
};

export const CATALOG = Object.freeze({
  // Mohini: rekha tower and flat-roofed early hall [doc]; plan from the mapped outline 12.2 x 6.1 m; height 9.45 m [doc].
  shrine_1329014325: {
    centre: 'footprint',
    units: () => pair({ tower: { w: 5.5, d: 5.4, wall: 2.95, spire: 4.45, crown: 2.05, ratha: 3, storeys: 5, medal: 0.22, niches: [0, 1, 3] },
      hall: { w: 5.8, d: 6.7, wall: 2.55, run: 1.4, clear: 0.34, door: door(1.75) }, look: GREY, seed: 122, hallKind: 'terrace' }),
  },
  // Mahakala and Mahakali: a shrine without superstructure whose top is level with the road [doc].
  shrine_1329016623: {
    centre: 'footprint',
    units: () => [{ kind: 'pit', w: 3.7, d: 5.95, h: 0.95, look: GREY, open: true }],
  },
  // Hanuman, Talabazar: pidha tower of three slabs 3.15 x 3.15 x 4.30 m, laterite, flat-roofed concrete hall in front [doc].
  shrine_1329016624: {
    centre: 'footprint',
    units: () => [
      { kind: 'hall', at: 2.95, w: 3.15, wall: 1.75, roof: 1.35, crown: 1.2, tiers: 3, ratha: 5, look: LATERITE, seed: 66, niches: [0, 1, 3] },
      hanumanHall([[-4.2, 1.42], [4.2, 1.42], [4.2, -1.6], [2.65, -4.55], [-4.2, -4.6]]),
    ],
  },
  // Gauri Shankar: buried up to the cornice, so only the spire shows; a smooth stone instead of the pot [doc]. Outline 3.6 x 3.0 m mapped.
  shrine_839662022: {
    centre: 'footprint',
    units: () => [
      { kind: 'tower', at: 0.25, w: 2.95, d: 2.45, wall: 0.42, spire: 3.35, crown: 1.45, foot: 0, storeys: 5, look: finish('sandstone_dark', [255, 152, 132]), seed: 65, tip: 'linga', medal: 0.2 },
      { kind: 'pit', at: -1.2, w: 1.5, d: 0.5, h: 0.5, look: GREY },
    ],
  },
  // No record found for this point: plain painted street shrine between two lanes, kept small.
  shrine_2408001954: {
    units: () => [
      { kind: 'plinth', half: 0.98, z0: -1.1, z1: 0.95, h: 0.3, look: PLINTH, paving: 'red_oxide' },
      { kind: 'hall', at: 0.08, y: 0.3, w: 1.5, wall: 1.45, roof: 0.75, crown: 0.62, tiers: 3, foot: 1, ratha: 1, look: LIME, seed: 301, door: door(1.05) },
      { kind: 'flag', x: 0.84, at: 0.8, y: 0.3, h: 3.1 },
      { kind: 'trident', x: -0.82, at: -0.92, y: 0.3, h: 1.1 },
    ],
  },
  // Nageshwar beside Tankapani Road is not the recorded Nagesvara of Kotitirtha Lane; shape and paint are modelled.
  shrine_3287240665: {
    units: (ground) => [
      { kind: 'plinth', half: 2.1, z0: -3.1, z1: 2.1, h: 0.3, look: PLINTH },
      ...stairsTo(ground, { z: -3.13, w: 1.2, top: 0.3, look: PLINTH }),
      ...single({ w: 3, h: 6.6, reachOut: 0.9, look: OCHRE, seed: 335, y: 0.3, storeys: 5, medal: 0.24 }),
      { kind: 'bell', at: -1.72, y: 1.72 },
      { kind: 'tulsi', x: 1.6, at: -2.55, y: 0.3 },
      { kind: 'trident', x: -1.75, at: -2.75, y: 0.3, h: 1.5 },
      { kind: 'flag', x: 1.8, at: 1.8, y: 0.3, h: 5.2 },
    ],
  },
  // Bakresvara: saptaratha tower, stepped hall, about 12 m high, 6 m broad [doc]. The record's length of 4.26 m can only be the tower.
  shrine_6429763985: {
    units: () => pair({ tower: { w: 4.6, wall: 3.5, spire: 5.7, crown: 2.8, ratha: 7, bada: 'pancha', storeys: 6, foot: 2, cornice: 1 },
      hall: { w: 6, d: 5.4, wall: 3, roof: 2.1, crown: 2.1, tiers: 4, foot: 1, cornice: 1, door: door(1.9) }, gap: 0.3, look: GREY, seed: 81 }),
  },
  // Bharati Matha: three-storeyed monastery round a court on a moulded platform [doc].
  shrine_6429775085: { units: bharatiMatha },
  // Makaresvara: plain sandstone tower and stepped hall on a low plinth [doc]; no sizes published, kept clear of the lane and the gardens.
  shrine_6429781885: {
    units: (ground) => [
      { kind: 'plinth', half: 2, z0: -3.5, z1: 3.5, h: 0.25, look: GREY },
      ...stairsTo(ground, { z: -3.53, w: 1.2, top: 0.25, look: GREY }),
      ...pair({ tower: { w: 3.1, ...split(7.4, [0.31, 0.24]), bada: 'pancha', storeys: 5 },
        hall: { w: 3.5, wall: 2, roof: 1.4, crown: 1.5, tiers: 4, door: door(1.45) }, look: PALE, seed: 113, y: 0.25 }),
    ],
  },
  // Maitresvara: 12.5 x 7.1 m, about 13 m high; the roof of the hall has collapsed [doc].
  shrine_6429788385: {
    units: () => {
      const list = pair({ tower: { w: 5.9, wall: 4, spire: 6, crown: 3, bada: 'pancha', storeys: 6, medal: 0.2, niches: [0, 3] },
        hall: { w: 7.1, d: 6.3, wall: 3.3, h: 3.3 }, gap: 0.3, look: GREY, seed: 111, hallKind: 'ruin' });
      return [...list, hallRelief(list[1])];
    },
  },
  // Bhimesvara in the Uttaresvara precinct faces east [doc]; size after its neighbours.
  shrine_7835276902: { units: () => single({ w: 2.7, h: 5.4, reachOut: 0.45, look: LIME, seed: 172, medal: 0.24 }) },
  // Uttaresvara: 9.00 x 4.40 x 5.74 m, triratha tower and flat-roofed hall, painted red and yellow [doc].
  shrine_7835276903: {
    units: () => pair({ tower: { w: 4, wall: 1.75, spire: 2.6, crown: 1.39, ratha: 3, storeys: 4, medal: 0.24 },
      hall: { w: 4.4, d: 5, wall: 1.95, door: door(1.45) }, look: YELLOW_RED, seed: 165, hallKind: 'terrace' }),
  },
  shrine_7835276904: { units: astasambhu },
  // Suresvara (Byamokesvara): buried up to the cornice, 7 m of it visible (spire 5, crown 2), red wash, stair down to the door [doc].
  shrine_7835276909: {
    units: () => [
      { kind: 'tower', at: 0.05, w: 3.6, wall: 0.45, spire: 4.6, crown: 1.95, foot: 0, storeys: 6, look: RED_WASH, seed: 159 },
      { kind: 'pit', at: -2.45, w: 1.7, d: 1.4, h: 0.5, look: GREY },
    ],
  },
  // Kartikesvara: laterite, 4.20 x 4.20 m, 6.40 m visible, small towers on the spire, crown lost [doc].
  shrine_7835276910: {
    units: () => {
      const tower = { w: 4.2, wall: 1.7, spire: 4.7, curve: [0.13, 0.29, 3] };
      const list = pair({ tower: { ...tower, crown: 0, foot: 0, storeys: 6 },
        hall: { w: 4.4, d: 4.2, wall: 1.6, roof: 1.7, crown: 0.8, tiers: 4, foot: 0, door: door(1.25) }, look: LATERITE, seed: 49 });
      const draw = (b, detail) => detail === 0 && climb(b.use(LATERITE.material, LATERITE.tint), 1, { ...tower, spires: [{ paga: 'anuratha', t: 0.02, w: 0.17, h: 0.44, sink: 0.25 }] });
      return [...list, { kind: 'custom', at: list[0].at, draw, solids: () => [] }];
    },
  },
  // Gangesvara (on the mapped point) and Yamunesvara to its south, both facing east [doc]; the distance between them is modelled.
  shrine_7835276911: {
    units: () => [
      ...single({ w: 3.35, heights: { wall: 2.6, spire: 3.15, crown: 2.25 }, reachOut: 0.25, look: GREY, seed: 50, bada: 'pancha', storeys: 5, medal: 0.26, niches: [0, 1, 3] }),
      ...single({ w: 2.9, h: 5.67, reachOut: 0.4, look: GREY, seed: 51 }).map((u) => ({ ...u, x: 4.75 })),
    ],
  },
  // Lakhesvara: tower 5.40 m square and 13.05 m high on a platform 11.8 x 5.7 x 0.43 m, porch 0.9 m [doc].
  shrine_7835276913: {
    units: (ground) => [
      { kind: 'plinth', half: 2.85, z0: -5.9, z1: 5.9, h: 0.43, look: GREY },
      ...stairsTo(ground, { z: -5.93, w: 1.6, top: 0.43, look: GREY }),
      { kind: 'tower', at: 3.1, y: 0.43, w: 5.4, wall: 3.45, spire: 5.85, crown: 3.32, ratha: 7, bada: 'pancha', storeys: 10, foot: 2, cornice: 1, look: PALE, seed: 105 },
      { kind: 'porch', y: 0.43, z: 0.4, depth: 0.9, w: 2.7, h: 3, look: PALE },
    ],
  },
  // Mangalesvara: 8.20 x 4.50 x 8.14 m, laterite, plain; heights of every part published [doc].
  shrine_12296076046: {
    units: () => pair({ tower: { w: 3.3, wall: 2.44, spire: 3.7, crown: 2, bada: 'pancha', storeys: 5 },
      hall: { w: 4.5, wall: 2.2, roof: 1.6, crown: 1.85, tiers: 4, door: door(1.5) }, gap: 0.4, look: LATERITE, seed: 114 }),
  },
  // Bhabani Shankar: 7.90 x 5.45 m, about 8 m high, laterite under cement plaster, tower and hall joined, partly buried, facing north [doc].
  shrine_12296103542: {
    units: () => pair({ tower: { w: 4, wall: 2.1, spire: 3.8, crown: 2.1, foot: 0, storeys: 5 },
      hall: { w: 5.45, d: 3.9, wall: 1.9, roof: 1.5, crown: 1.5, tiers: 3, foot: 0, door: door(1.45) }, look: CEMENT, seed: 12 }),
  },
  // Tridandi Gaudiya math: outside the playable area, seen only from afar; a house-like monastery front, all modelled.
  shrine_13518642210: { units: gaudiyaMath },
});

/** Mapped points without a monument, and why. Reported to geodata. */
export const NOT_BUILT = Object.freeze({
  shrine_3287238474: 'the point lies in the carriageway of Tankapani Road, 2.1 m from the centre line of a road 8.45 m wide, in the middle of one lane: nothing says how far to the side it really stands',
  shrine_12296103537: 'the point lies 0.7 m from the centre line of a lane 4.3 m wide: even a shrine one metre broad would close the lane to every vehicle, and nothing says on which side of the lane it stands',
});
