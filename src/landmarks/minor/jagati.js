// Jagati, the shrine on the island in the Bindusagar tank. Documented: a shrine with a stepped roof on an island that is reached by boat
// only; a photograph shows a pale main shrine in tiers and small pavilions at the corners. All sizes and the side of the door are modelled.
// The island itself (floor, red and white parapet) belongs to the tank module, which also says where the free floor lies.
import { shrineSlot } from '../tank/index.js';
import { monument } from './monument.js';
import { finish, steppedHall } from './small.js';

const PALE = finish('limewash_stone', [252, 242, 222]);
const FLOOR = finish('limewash_stone', [236, 222, 200]);
const SIDE = 7.2;
const BASE = 0.7;

/** Middle of the island, turned so that the door looks to the side that faces east most. */
function onIsland(world) {
  const slot = shrineSlot(world, 'bindusagar');
  if (!slot) return null;
  const n = slot.ring.length;
  let yaw = 0;
  let best = -Infinity;
  for (let i = 0; i < n; i++) {
    const [a, b] = [slot.ring[i], slot.ring[(i + 1) % n]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mid = [(a[0] + b[0]) / 2 - slot.center[0], (a[1] + b[1]) / 2 - slot.center[1]];
    let out = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    if (out[0] * mid[0] + out[1] * mid[1] < 0) out = [-out[0], -out[1]];
    if (out[0] > best) [best, yaw] = [out[0], Math.atan2(-out[0], -out[1])];
  }
  return { x: slot.center[0], y: slot.y, z: slot.center[1], yaw };
}

/** Open pavilion: four posts under a small stepped roof. */
function pavilion(x, at, seed) {
  const [w, h, t] = [2.3, 2.15, 0.34];
  const spots = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [i * (w - t) / 2, k * (w - t) / 2]);
  return {
    kind: 'custom', x, at,
    draw: (b, detail) => {
      b.use(PALE.material, PALE.tint);
      b.box(-w / 2 - 0.2, 0, -w / 2 - 0.2, w / 2 + 0.2, 0.22, w / 2 + 0.2, ['bottom']);
      for (const [px, pz] of spots) b.box(px - t / 2, 0.22, pz - t / 2, px + t / 2, h, pz + t / 2, ['bottom', 'top']);
      b.box(-w / 2, h - 0.02, -w / 2, w / 2, h + 0.02, w / 2, ['top']); // ceiling
      b.at([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, h, 0, 1], () => steppedHall(b, detail, { w, wall: 0.3, roof: 0.95, crown: 0.75, tiers: 3, ratha: 1, foot: 0, cornice: 1, look: PALE, seed, buried: false }));
    },
    solids: (tag) => {
      const box = (x0, z0, x1, z1, y0, y1) => ({ kind: 'prism', ring: [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], y0, y1, tag: `${tag}:pavilion`, walk: false });
      return [...spots.map(([px, pz]) => box(px - t / 2, pz - t / 2, px + t / 2, pz + t / 2, 0, h)), box(-w / 2, -w / 2, w / 2, w / 2, h, h + 1.1)];
    },
  };
}

function jagati() {
  const c = 8.6;
  return [
    { kind: 'plinth', half: 5.1, z0: -5.1, z1: 5.1, h: BASE, look: FLOOR },
    { kind: 'steps', z: -5.13, w: 2, run: 0.34, look: FLOOR, levels: [BASE - 0.24, BASE - 0.48] },
    { kind: 'greathall', y: BASE, w: SIDE, wall: 2.9, roof: 2.9, groups: [3, 3], ratha: 3, foot: 'plain', cornice: 2, bell: { r: 1.25, h: 0.8 }, crown: { r: 0.82, neck: 0.2, cushion: 0.34, cap: 0.28, pot: 0.6 }, mundis: false, look: PALE, seed: 26,
      doors: [{ side: 2, w: 1.05, h: 1.95 }], windows: [0, 1, 3].map((side) => ({ side, y: 0.95, w: 1.2, h: 1.1, type: 'baluster', n: 5 })) },
    ...[[-c, -c], [c, -c], [c, c], [-c, c]].map(([x, at], i) => pavilion(x, at, 260 + i)),
  ];
}

export const jagatiSite = monument({
  key: 'bindusagar:jagati',
  landmark: 'bindusagar',
  bounds: { minX: -321, minZ: -130, maxX: -285, maxZ: -94 },
  where: onIsland,
  reachable: false, // no bridge or causeway is documented, and none is built
  plan: jagati,
});
