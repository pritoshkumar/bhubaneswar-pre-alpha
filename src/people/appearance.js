// Who is on the street and what they wear. Generic, invented people: bodies are parametric, faces carry no identity, and dress
// carries no sect mark, caste mark or office. Shares and colours are MODELLED from general knowledge of an Odia old town.
import { bodies } from './bodies.js';

// Full sRGB colours: the textures of `skin` and `hair` are neutral. The weights are MODELLED, not a survey: mostly middle to deep browns.
const SKIN = [[[184, 139, 110], 0.5], [[169, 122, 93], 1], [[156, 111, 83], 2], [[145, 103, 78], 2.5], [[136, 94, 71], 3], [[124, 85, 64], 3], [[113, 77, 59], 2], [[104, 68, 51], 1.2]];
const HAIR = [[28, 24, 22], [24, 20, 18], [28, 22, 19]];
const GREY = [[155, 151, 146], [132, 129, 125], [188, 184, 178]];

const COTTON = [[236, 232, 220], [226, 214, 190], [240, 238, 232]];
const SHIRT = [[225, 222, 212], [148, 168, 189], [87, 104, 133], [176, 89, 76], [111, 138, 106], [203, 184, 145], [112, 108, 116], [165, 141, 164], [70, 82, 100], [206, 157, 102]];
const TROUSERS = [[58, 60, 68], [84, 76, 66], [44, 52, 74], [112, 104, 92], [70, 70, 72]];
// Handloom reds, maroons, yellows, greens, indigo with contrasting border
const SARI = [[168, 38, 44], [122, 30, 52], [214, 142, 40], [38, 106, 76], [52, 66, 130], [204, 86, 40], [150, 60, 120], [226, 196, 120], [94, 136, 140], [232, 226, 210]];
const BORDER = [[206, 164, 64], [150, 28, 34], [44, 40, 44], [232, 220, 186], [36, 84, 60]];
const LUNGI = [[96, 120, 156], [150, 92, 88], [110, 134, 104], [188, 182, 168], [84, 84, 104]];
const GAMCHA = [[196, 58, 48], [222, 120, 60], [206, 186, 150], [90, 128, 92]];
const BAG = [[70, 74, 90], [120, 70, 56], [52, 92, 96], [146, 122, 86]];

const jitter = (rng, c, by = 10) => c.map((v) => Math.max(0, Math.min(255, Math.round(v + rng.range(-by, by)))));

const WARDROBE = {
  man_shirt: { upper: SHIRT, lower: TROUSERS, accent: BAG },
  man_helmet: { upper: SHIRT, lower: TROUSERS, accent: [[40, 42, 48], [120, 30, 34], [44, 60, 96], [200, 200, 198]] },
  man_visitor: { upper: SHIRT, lower: TROUSERS, accent: BAG },
  man_lungi: { upper: SHIRT, lower: LUNGI, accent: GAMCHA },
  man_dhoti: { upper: COTTON, lower: COTTON, accent: GAMCHA },
  elder_man: { upper: COTTON, lower: COTTON, accent: GAMCHA },
  woman_sari: { upper: SARI, lower: SARI, accent: BORDER, whole: true },
  elder_woman: { upper: [...COTTON, ...SARI.slice(6)], lower: null, accent: BORDER, whole: true },
  woman_load: { upper: SARI, lower: SARI, accent: BAG, whole: true },
  woman_salwar: { upper: SARI, lower: [...TROUSERS, ...COTTON], accent: SARI },
  boy_school: { upper: [[238, 238, 234]], lower: [[48, 58, 92]], accent: BAG },
  girl_school: { upper: [[238, 238, 234]], lower: [[48, 58, 92]], accent: BAG },
};

// [body, weight, preferred walking speed m/s]. A field recommendation for Indian mid-block crossings is 1.15 m/s (median),
// https://doi.org/10.1016/j.ssci.2018.11.006; the spread by age around it is modelled. Never above the 1.4 m/s walk of the contract.
const STREET = [
  ['man_shirt', 26, 1.22], ['man_lungi', 9, 1.1], ['man_dhoti', 6, 1.08], ['elder_man', 6, 0.85], ['woman_sari', 22, 1.08],
  ['woman_salwar', 13, 1.15], ['elder_woman', 6, 0.8], ['man_visitor', 6, 1.05], ['woman_load', 2, 1.0], ['boy_school', 2, 1.15], ['girl_school', 2, 1.15],
];

/** One invented person: { body, scale, tints, pace }. tints follow bodies[body].tints. */
export function person(rng, body) {
  const pace = STREET.find(([b]) => b === body)?.[2] ?? 1.1;
  const w = WARDROBE[body];
  const elder = body.startsWith('elder');
  const upper = jitter(rng, rng.pick(w.upper));
  const lower = w.whole ? upper : jitter(rng, rng.pick(w.lower));
  const slots = { skin: jitter(rng, rng.weighted(SKIN), 3), hair: elder ? rng.pick(GREY) : rng.pick(HAIR), upper, lower, accent: jitter(rng, rng.pick(w.accent)) };
  return {
    body,
    scale: Math.max(0.92, Math.min(1.09, rng.gauss(1, 0.035))),
    tints: bodies[body].tints.map((s) => slots[s]),
    pace: Math.max(0.6, Math.min(1.38, rng.gauss(pace, 0.1))),
  };
}

/** People who walk together, for a given hour. */
export function company(rng, hour) {
  const school = (hour > 6.3 && hour < 8.5) || (hour > 12.5 && hour < 16.5);
  if (school && rng.chance(0.16)) {
    const n = rng.int(2, 4);
    return Array.from({ length: n }, () => person(rng, rng.chance(0.5) ? 'boy_school' : 'girl_school'));
  }
  const first = rng.weighted(STREET.map(([b, w]) => [b, b.endsWith('_school') && !school ? 0 : w]));
  const out = [person(rng, first)];
  if (rng.chance(0.38)) out.push(person(rng, rng.chance(0.6) ? first : rng.pick(['woman_sari', 'man_shirt', 'woman_salwar', 'elder_woman'])));
  if (out.length === 2 && rng.chance(0.25)) out.push(person(rng, rng.pick(['woman_salwar', 'man_shirt', 'woman_sari', 'boy_school', 'girl_school'])));
  return out;
}

const DRIVES = { motorbike: 'ride_motorbike', scooter: 'ride_scooter', bicycle: 'cycle', cycle_rickshaw: 'cycle', goods_tricycle: 'cycle', auto: 'drive_handlebar', erickshaw: 'drive_handlebar' };
const FULL = { motorbike: 0.38, scooter: 0.32, bicycle: 0, cycle_rickshaw: 0.45, goods_tricycle: 0, auto: 0.6, erickshaw: 0.55 };

/** Driver and passengers for the seats of a rig: [{ seat, clip, body, scale, tints }]. */
export function dressOccupants(rng, vehicle, rig) {
  if (rig.closed) return []; // dark glass: nobody could be seen
  return rig.seats.flatMap((seat) => {
    const drives = seat.id === 'driver';
    if (!drives && !rng.chance(FULL[vehicle])) return [];
    let body;
    if (drives) {
      if (vehicle === 'motorbike') body = 'man_helmet';
      else if (vehicle === 'scooter') body = rng.chance(0.55) ? 'man_helmet' : 'woman_salwar';
      else if (vehicle === 'bicycle') body = rng.weighted([['man_shirt', 6], ['man_lungi', 3], ['woman_salwar', 2]]);
      else body = rng.weighted([['man_shirt', 6], ['man_lungi', rig.crankRatio ? 6 : 1]]);
    } else body = rng.weighted([['woman_sari', 4], ['woman_salwar', 3], ['man_shirt', 4], ['elder_woman', 1], ['elder_man', 1]]);
    const who = person(rng, body);
    return [{ seat: seat.id, clip: drives ? DRIVES[vehicle] : 'sit', body: who.body, scale: drives ? 1 : who.scale, tints: who.tints }];
  });
}
