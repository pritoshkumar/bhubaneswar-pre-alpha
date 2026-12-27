// Animals of the streets, roofs and tanks: bodies with clips for the renderer (contract section 8) and the simulation that moves them.
import { BIRD_CLIPS, buildBird } from './birds.js';
import { CLIPS } from './gaits.js';
import { restMesh, skinned } from './meshes.js';

export { createAnimals } from './sim.js';

const BIG = [18, 50, 190];
const SMALL = [12, 36, 150];
const BIRD = [9, 28, 120];
const REACH = { cow: BIG, bull: BIG, cow_lying: BIG, calf: BIG };

/** Phase of frame f: clips that lead from one pose to another end on their last frame, the others come round. */
const phaseOf = (clip, f) => (clip.once ? f / (clip.frames - 1) : f / clip.frames);

const plain = ({ positions, normals, uvs, colors, mats, slots, indices }) => ({ positions, normals, uvs, colors, mats, slots, indices, texture: null });

const body = (name, clips, tints, reach, build, sample) => Object.freeze({
  tints,
  lods: reach.map((maxDist, lod) => ({ maxDist, build: () => build(lod) })),
  clips: Object.fromEntries(Object.entries(clips).map(([key, c]) => [key, {
    frames: c.frames, seconds: c.seconds ?? null, stride: c.stride ?? 0, origin: 'ground', sample: (frame, lod) => sample(c, key, phaseOf(c, frame), lod),
  }])),
});

export const bodies = Object.freeze({
  ...Object.fromEntries(Object.entries(CLIPS).map(([name, clips]) => [name, body(name, clips, ['coat', 'patch'], REACH[name] ?? SMALL, (lod) => plain(restMesh(name, lod)), (c, key, phase, lod) => skinned(name, lod, c.pose(phase)))])),
  ...Object.fromEntries(Object.entries(BIRD_CLIPS).map(([name, clips]) => [name, body(name, clips, [], BIRD, (lod) => buildBird(name, 'stand', 0, lod), (c, key, phase, lod) => {
    const { positions, normals } = buildBird(name, key, phase, lod);
    return { positions, normals };
  })])),
});

/** One posed, tinted animal as plain MeshData, for inspection images and tests. */
export function posed(name, clip = 'stand', phase = 0, lod = 0, tints = null) {
  if (name in BIRD_CLIPS) return buildBird(name, clip, phase, lod);
  const rest = restMesh(name, lod);
  const mesh = { ...plain(rest), ...skinned(name, lod, CLIPS[name][clip].pose(phase)), colors: rest.colors.slice() };
  for (let i = 0; i < mesh.slots.length; i++) {
    const c = mesh.slots[i] && tints?.[mesh.slots[i] - 1];
    if (c) for (let k = 0; k < 3; k++) mesh.colors[i * 4 + k] = Math.round((mesh.colors[i * 4 + k] * c[k]) / 255);
  }
  return mesh;
}
