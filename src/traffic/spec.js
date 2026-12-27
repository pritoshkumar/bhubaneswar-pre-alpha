// Vehicle classes: size, axle layout, dynamics. Sizes marked 'published' are manufacturer or regulator figures (see SOURCES);
// everything marked 'modelled' is our own generic shape. No make, logo or real number plate appears on any vehicle.
// size = [width, height, length] in metres. frontAxle = distance from the front end to the front axle.
// fits = narrowest two-way street (paved width) on which two of these can pass each other with a hand's breadth to spare.

export const SOURCES = Object.freeze({
  auto: 'https://bajajauto.com/three-wheelers/re/specifications (2635 x 1300 x 1700 mm, wheelbase 2000 mm)',
  motorbike: 'https://www.autocarindia.com/bikes/hero-motocorp/splendor-!plus/xtec/specifications (2000 x 720 x 1052 mm, wheelbase 1236 mm)',
  scooter: 'https://www.autocarindia.com/compare-bikes/honda-bikes-activa-6g-vs-hero-motocorp-splendor-plus (length 1833, width 677, wheelbase 1260 mm)',
  erickshaw: 'https://icat.in/wp-content/uploads/2026/02/E-cart-E-rickshaw.pdf (2.80 x 1.00 x 1.80 m; 25 km/h). Press reports give 2.6 m; the rule text itself was not read',
  keepLeft: 'Motor Vehicles (Driving) Regulations 2017, https://en.vikaspedia.in/viewcontent/social-welfare/social-awareness/consumer-education/safe-driving/motor-vehicles-driving-regulations-2017?lgn=en',
  giveWay: 'Rules of the Road Regulations 1989 (superseded 2017; main road first, otherwise traffic from the right), https://www.aptransport.org/html/pdf/rules_of_the_road_regulations_1989.pdf',
  modeShare: 'CRUT 2023 as reported by https://www.downtoearth.org.in/air/how-india-moves-planned-bhubaneswaris-growing-in-an-unplanned-fashion-but-there-is-room-for-improvement',
  carFollowing: 'Treiber, Hennecke, Helbing 2000, Intelligent Driver Model, https://arxiv.org/abs/cond-mat/0002177',
});

const def = (o) => Object.freeze({ lean: false, sizeSrc: 'modelled', ...o });

export const VEHICLES = Object.freeze({
  auto: def({ mode: 'auto', size: [1.3, 1.7, 2.635], sizeSrc: 'published', wheelbase: 2.0, frontAxle: 0.3, wheelR: 0.2, vmax: 9, a: 1.1, b: 1.8, fits: 3.4, uturn: 6 }),
  erickshaw: def({ mode: 'auto', size: [1.0, 1.8, 2.8], sizeSrc: 'published', wheelbase: 2.05, frontAxle: 0.32, wheelR: 0.22, vmax: 6.9, a: 0.8, b: 1.6, fits: 3.4, uturn: 6 }),
  cycle_rickshaw: def({ mode: 'rickshaw', size: [1.05, 1.95, 2.55], wheelbase: 1.6, frontAxle: 0.35, wheelR: 0.35, vmax: 3.5, a: 0.5, b: 1.3, fits: 2.9, uturn: 5.5 }),
  goods_tricycle: def({ mode: 'rickshaw', size: [1.05, 1.15, 2.6], wheelbase: 1.65, frontAxle: 0.35, wheelR: 0.35, vmax: 3.0, a: 0.45, b: 1.3, fits: 2.9, uturn: 5.5 }),
  motorbike: def({ mode: 'motorbike', size: [0.72, 1.052, 2.0], sizeSrc: 'published', wheelbase: 1.236, frontAxle: 0.36, wheelR: 0.3, vmax: 11, vmaxWide: 14, a: 1.7, b: 2.2, fits: 2.3, uturn: 3.6, lean: true }),
  scooter: def({ mode: 'motorbike', size: [0.68, 1.15, 1.833], sizeSrc: 'published', wheelbase: 1.26, frontAxle: 0.27, wheelR: 0.22, vmax: 11, vmaxWide: 13, a: 1.5, b: 2.2, fits: 2.3, uturn: 3.4, lean: true }),
  bicycle: def({ mode: 'bicycle', size: [0.6, 1.08, 1.88], wheelbase: 1.14, frontAxle: 0.36, wheelR: 0.35, vmax: 5.5, a: 0.7, b: 1.6, fits: 2.1, uturn: 3, lean: true }),
  hatchback: def({ mode: 'car', size: [1.5, 1.5, 3.55], wheelbase: 2.36, frontAxle: 0.66, wheelR: 0.28, vmax: 11, a: 1.4, b: 2.0, fits: 4.2, uturn: 9.6 }),
  mini_truck: def({ mode: 'car', size: [1.5, 1.85, 3.8], wheelbase: 2.1, frontAxle: 0.72, wheelR: 0.27, vmax: 10, a: 1.0, b: 1.8, fits: 4.2, uturn: 9.6 }),
});

export const MODES = Object.freeze(['bicycle', 'motorbike', 'auto', 'rickshaw', 'car']);

/** Widest vehicle and strictest street width per mode: a mode is admitted to a street only if its largest member fits. */
export const MODE_LIMITS = Object.freeze(Object.fromEntries(MODES.map((mode) => {
  const all = Object.values(VEHICLES).filter((v) => v.mode === mode);
  return [mode, { width: Math.max(...all.map((v) => v.size[0])), length: Math.max(...all.map((v) => v.size[2])), fits: Math.max(...all.map((v) => v.fits)), uturn: Math.max(...all.map((v) => v.uturn)) }];
})));

/** OSM ways that never carry a vehicle, whatever the data says (reference ledger C-10, F-ROAD-004, F-ROAD-007). */
export const NO_VEHICLE_WAYS = new Set([1371632057, 1371632058, 232447077]);

/**
 * Where riders and drivers touch the vehicle, relative to the hip point on the seat, for a 1.65 m adult.
 * Rigs place grips, pedals and floors here and the body clips reach for the same points, so hands meet handlebars.
 * [x, y, z]: x right, y up, -z forward. Left values are mirrored.
 */
export const FIT = Object.freeze({
  motorbike: { hand: [0.29, 0.21, -0.5], foot: [0.16, -0.46, -0.1], spread: 0.13 },
  scooter: { hand: [0.27, 0.19, -0.47], foot: [0.12, -0.47, -0.42], spread: 0.08 },
  bicycle: { hand: [0.25, 0.12, -0.52], crank: [0.1, -0.58, -0.2], crankR: 0.17, spread: 0.06 },
  bench: { hand: [0.11, 0.09, -0.32], foot: [0.1, -0.42, -0.42], spread: 0.06 },
  handlebar: { hand: [0.24, 0.24, -0.45], foot: [0.12, -0.36, -0.48], spread: 0.08 },
  wheel: { hand: [0.16, 0.3, -0.42], foot: [0.12, -0.3, -0.62], spread: 0.08 },
});
