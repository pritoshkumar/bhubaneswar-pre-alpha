// The four player vehicles. Sizes and masses describe a generic vehicle of the class; no brand is shown in the game.
//
// Sources (facts only, read 2026-12-24 as search summaries of the pages, no media copied; no open licence seen):
//   [1] https://bajajauto.com/three-wheelers/re/specifications  three-wheeler: length 2635, width 1300, height 1700,
//       wheelbase 2000 mm, turning circle radius 2.88 m, kerb 362 kg (petrol)
//   [2] https://www.heromotocorp.com/en-in/splendorplus and https://www.bikedekho.com/hero/splendor-plus/specifications
//       commuter motorcycle: length 2000, width 720, height 1052, wheelbase 1236 mm, kerb 112 kg
// Everything else (bicycle and cycle rickshaw sizes, forces, brakes, steering, seats, eye heights) is modelled.
// Top speeds are fixed by docs/CONTRACT.md section 7.
//
// size [width, height, length]; axle = metres from the body centre back to the rear axle; seat [right, forward], metres
// from the body centre; eye = height above the ground; room = metres round the eyes that the vehicle and its driver leave free (measured on
// the drawn vehicle by tests/integration/eyes.test.mjs). Forces in N, power in W, brakes and maxLat in m/s2.
// push = N more against a slope: the driver of a cycle rickshaw gets off there and pushes (starts on 10 % instead of 5 %).
export const KINDS = Object.freeze({
  bicycle: {
    label: 'Bicycle', roles: ['drive'], size: [0.6, 1.1, 1.85], sizeSrc: 'modelled', wheelbase: 1.08, axle: 0.58, wheelRadius: 0.35,
    mass: 88, power: 170, force: 110, drag: 0.35, roll: 0.009, top: 5.5, topWide: 5.5, reverse: 0.7,
    brakeFront: 2.2, brakeRear: 1.4, maxSteer: 0.75, steerRate: 2.2, maxLat: 2.4, leans: true, engine: false, metresPerPedalTurn: 4.6,
    seat: { drive: [0, -0.2] }, eye: 1.55, room: 0.65,
  },
  motorbike: {
    label: 'Motorbike', roles: ['drive'], size: [0.72, 1.052, 2.0], sizeSrc: 'cited [2]', wheelbase: 1.236, axle: 0.63, wheelRadius: 0.3,
    mass: 182, power: 5500, force: 520, drag: 0.38, roll: 0.015, top: 11, topWide: 14, reverse: 0.6,
    brakeFront: 3.8, brakeRear: 2.2, maxSteer: 0.62, steerRate: 2.0, maxLat: 3.8, leans: true, engine: true, metresPerPedalTurn: 0,
    seat: { drive: [0, -0.15] }, eye: 1.45, room: 0.62,
  },
  auto: {
    label: 'Auto-rickshaw', roles: ['passenger', 'drive'], size: [1.3, 1.7, 2.635], sizeSrc: 'cited [1]', wheelbase: 2.0, axle: 0.9, wheelRadius: 0.2,
    mass: 500, power: 5000, force: 800, drag: 0.9, roll: 0.015, top: 9, topWide: 9, reverse: 1.8,
    brakeFront: 1.4, brakeRear: 2.8, maxSteer: 0.76, steerRate: 1.5, maxLat: 2.0, leans: false, engine: true, metresPerPedalTurn: 0,
    seat: { drive: [0, 0.25], passenger: [-0.25, -0.5] }, eye: 1.35, room: 0.27,
  },
  rickshaw: {
    label: 'Cycle rickshaw', roles: ['passenger', 'drive'], size: [1.1, 1.8, 2.45], sizeSrc: 'modelled', wheelbase: 1.65, axle: 0.75, wheelRadius: 0.35,
    mass: 235, power: 210, force: 150, push: 110, drag: 0.65, roll: 0.012, top: 3.5, topWide: 3.5, reverse: 0.5,
    brakeFront: 1.3, brakeRear: 0.8, maxSteer: 0.8, steerRate: 1.6, maxLat: 1.3, leans: false, engine: false, metresPerPedalTurn: 3.6,
    seat: { drive: [0, 0.35], passenger: [-0.2, -0.45] }, eye: 1.6, room: 0.24,
  },
});

/** Streets at least this wide count as wide roads for the motorbike's higher limit (modelled threshold). */
export const WIDE_ROAD = 7;
