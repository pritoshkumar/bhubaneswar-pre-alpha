// Temple kit, contract section 5. Functions return MeshData centred on (0, 0) with the base at y = 0.
// add* variants write into an existing MeshBuilder and accept the full option set documented at each function.
import { MeshBuilder } from '../deps.js';
import { addCrown } from './crown.js';
import { addKhakhara, addPidha } from './pidha.js';
import { rathaRing } from './plan.js';
import { addRekha } from './rekha.js';
import { lid, skin } from './skin.js';
import { addCompoundWall, addPlatform } from './walls.js';

export { addCrown, crownHeight } from './crown.js';
export { addPidha, addKhakhara } from './pidha.js';
export { addRekha } from './rekha.js';
export { addPlatform, addCompoundWall, addFence } from './walls.js';
export { closedDoor, frameSolids, lion, medallion, mundi, onFace, relief, stoneWindow } from './ornament.js';
export { offsetRing, rathaRing } from './plan.js';

const into = (fn) => (opts) => {
  const b = new MeshBuilder();
  fn(b, opts);
  return b.build();
};

export const rekhaDeula = into(addRekha);
export const pidhaDeula = into(addPidha);
export const khakharaDeula = into(addKhakhara);
export const platform = into(addPlatform);
export const crown = into((b, { material = 'sandstone_dark', ...o }) => {
  const stone = () => b.use(material);
  stone();
  addCrown(b, { detail: 0, ...o, stone });
});

export function compoundWall(opts) {
  const b = new MeshBuilder();
  const colliders = addCompoundWall(b, opts);
  return { mesh: b.build(), colliders };
}

/**
 * Free-standing small shrine, about 2-6 m: full kit shapes with fewer storeys and one closed door on the -z (yaw 0 front) side.
 * side, or width along x and depth along z. mass: true gives only a tapering block, for many shrines seen from far away.
 */
export function addSmallShrine(b, { side, width = side, depth = side, height, type = 'rekha', detail = 0, material = 'sandstone_dark', tint, seed = 1, mass = false }) {
  const size = Math.min(width, depth);
  if (mass) {
    const ring = (k) => rathaRing({ hx: (width / 2) * k, hz: (depth / 2) * k, ratha: 1 });
    const profile = type === 'pidha' ? [[1, 0], [1, 0.5], [0.3, 0.84]] : [[1, 0], [0.96, 0.45], [0.85, 0.65], [0.56, 0.8]];
    b.use(material, tint);
    skin(b, profile.map(([k, f]) => ({ ring: ring(k), y: f * height })));
    const [k, f] = profile.at(-1);
    lid(b, ring(k), f * height);
    b.lathe(0, 0, [[k * size * 0.42, f * height], [k * size * 0.42, (f + 0.08) * height], [0, height]], 5);
    return;
  }
  const doors = [{ side: 2, w: size * 0.28, h: height * 0.17 }];
  // Small shrines are many: draw them one level coarser than the great towers, with the door as the only ornament.
  const common = { ratha: 3, width, depth, height, detail: Math.min(2, detail + 1), material, tint, seed, doors, mundis: false };
  if (type === 'pidha') addPidha(b, { ...common, tiers: [3, 2], badaRatio: 0.5 });
  else addRekha(b, { ...common, side: size, storeys: 4, badaRatio: 0.32 });
}
export const smallShrine = into(addSmallShrine);
