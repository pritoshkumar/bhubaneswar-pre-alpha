// Joints of the four-legged animals at rest, in metres: x right, y up, front is -z. The sculpting tool and the clips share them.
//
// Cattle are the small white and grey zebu of coastal Odisha: Binjharpuri cows stand 107 cm at the withers, bulls 121 cm, with a girth of
// 136 and 144 cm (breed descriptors, see docs/references/props.md). The dog is the lean village dog of 46 to 58 cm, the goat a Black Bengal
// of about 50 cm. Everything the sources do not give is modelled.

/** Bones and their parents, parents first. A leg has four: arm or thigh, forearm or shank, cannon, foot. */
export const BONES = Object.freeze([
  ['body', null], ['belly', 'body'], ['neck', 'body'], ['nape', 'neck'], ['head', 'nape'], ['jaw', 'head'], ['earR', 'head'], ['earL', 'head'],
  ['tail1', 'body'], ['tail2', 'tail1'], ['tail3', 'tail2'],
  ...['fR', 'fL', 'hR', 'hL'].flatMap((l) => [[`${l}1`, 'body'], [`${l}2`, `${l}1`], [`${l}3`, `${l}2`], [`${l}4`, `${l}3`]]),
]);
export const BONE_ID = Object.freeze(Object.fromEntries(BONES.map(([name], i) => [name, i])));

const mirror = ([x, y, z]) => [-x, y, z];

/** front, hind: joints of the right legs [top, elbow or stifle, carpus or hock, fetlock, toe]; tail: three joints and the tip. */
function standing({ body, neck, nape, head, jaw, ear, tail, front, hind, ...walk }) {
  const legs = { fR: front, fL: front.map(mirror), hR: hind, hL: hind.map(mirror) };
  const pivots = { body, belly: body, neck, nape, head, jaw, earR: ear, earL: mirror(ear), tail1: tail[0], tail2: tail[1], tail3: tail[2] };
  for (const [l, joints] of Object.entries(legs)) for (let k = 0; k < 4; k++) pivots[`${l}${k + 1}`] = joints[k];
  return Object.freeze({ pivots: BONES.map(([name]) => pivots[name]), legs, tail, ...walk });
}

/** Lying animals: the legs are part of the trunk. */
function lying({ body, neck, nape, head, jaw, earR, earL, tail }) {
  const pivots = { body, belly: body, neck, nape, head, jaw, earR, earL, tail1: tail[0], tail2: tail[1], tail3: tail[2] };
  return Object.freeze({ pivots: BONES.map(([name]) => pivots[name] ?? body), legs: null, tail });
}

const COW = {
  body: [0, 0.78, 0], neck: [0, 0.87, -0.46], nape: [0, 0.99, -0.68], head: [0, 1.075, -0.84], jaw: [0, 1.0, -0.9], ear: [0.076, 1.082, -0.85],
  tail: [[0, 0.95, 0.57], [0, 0.72, 0.655], [0, 0.46, 0.65], [0, 0.17, 0.635]],
  front: [[0.105, 0.93, -0.36], [0.13, 0.605, -0.34], [0.122, 0.335, -0.375], [0.118, 0.118, -0.365], [0.118, 0.012, -0.41]],
  hind: [[0.1, 0.85, 0.38], [0.148, 0.615, 0.25], [0.115, 0.415, 0.485], [0.112, 0.125, 0.43], [0.112, 0.012, 0.39]],
};

/** The build of another age or sex, taken from the cow point by point. Heads keep their proportions, so they are scaled about the poll. */
function cattle(place, headSize, walk) {
  const joints = Object.fromEntries(Object.entries(COW).map(([k, v]) => [k, Array.isArray(v[0]) ? v.map(place) : place(v)]));
  const onHead = (p) => joints.head.map((c, i) => c + (p[i] - COW.head[i]) * headSize);
  return Object.freeze({ ...standing({ ...joints, jaw: onHead(COW.jaw), ear: onHead(COW.ear), ...walk }), muzzle: onHead([0, 0.86, -1.16]), muzzleLow: 0.05, place, onHead, headSize });
}

export const SKELETONS = Object.freeze({
  cow: cattle((p) => [...p], 1, { stride: 0.86, lift: 0.085, duty: 0.66 }),
  bull: cattle(([x, y, z]) => [x * 1.15, y * 1.125 - Math.max(0, -z - 0.5) * 0.12, z * 1.1], 1.12, { stride: 0.94, lift: 0.085, duty: 0.67 }),
  calf: cattle(([x, y, z]) => [x * 0.62, y < 0.605 ? y * 0.74 : 0.4477 + (y - 0.605) * 0.52, z * 0.57], 0.6, { stride: 0.6, lift: 0.07, duty: 0.63 }),
  dog: standing({
    body: [0, 0.37, 0], neck: [0, 0.415, -0.195], nape: [0, 0.478, -0.27], head: [0, 0.538, -0.33], jaw: [0, 0.518, -0.365], ear: [0.034, 0.576, -0.338],
    tail: [[0, 0.445, 0.225], [0, 0.525, 0.3], [0, 0.6, 0.27], [0.015, 0.565, 0.205]],
    front: [[0.052, 0.43, -0.16], [0.062, 0.268, -0.135], [0.058, 0.118, -0.152], [0.057, 0.034, -0.158], [0.057, 0.01, -0.205]],
    hind: [[0.05, 0.405, 0.165], [0.064, 0.272, 0.09], [0.056, 0.138, 0.215], [0.056, 0.034, 0.192], [0.056, 0.01, 0.148]],
    stride: 0.86, lift: 0.055, duty: 0.46,
  }),
  goat: standing({
    body: [0, 0.36, 0], neck: [0, 0.42, -0.2], nape: [0, 0.52, -0.285], head: [0, 0.605, -0.33], jaw: [0, 0.578, -0.36], ear: [0.034, 0.624, -0.336],
    tail: [[0, 0.436, 0.23], [0, 0.472, 0.272], [0, 0.505, 0.29], [0, 0.54, 0.294]],
    front: [[0.052, 0.435, -0.165], [0.064, 0.262, -0.155], [0.06, 0.145, -0.172], [0.058, 0.055, -0.168], [0.058, 0.008, -0.19]],
    hind: [[0.052, 0.4, 0.185], [0.074, 0.29, 0.12], [0.058, 0.185, 0.225], [0.057, 0.058, 0.205], [0.057, 0.008, 0.183]],
    muzzle: [0, 0.535, -0.47], muzzleLow: 0.03, stride: 0.42, lift: 0.04, duty: 0.62,
  }),
  cow_lying: lying({
    body: [0, 0.25, 0], neck: [0, 0.39, -0.44], nape: [0, 0.55, -0.63], head: [0, 0.685, -0.79], jaw: [0, 0.61, -0.85], earR: [0.076, 0.692, -0.8], earL: [-0.076, 0.692, -0.8],
    tail: [[0.02, 0.41, 0.565], [0.09, 0.17, 0.665], [0.21, 0.04, 0.6], [0.36, 0.03, 0.44]],
  }),
  dog_asleep: lying({
    body: [0, 0.085, 0], neck: [0, 0.08, -0.23], nape: [0, 0.066, -0.305], head: [0, 0.058, -0.36], jaw: [-0.022, 0.054, -0.39], earR: [0.044, 0.026, -0.391], earL: [0.039, 0.091, -0.387],
    tail: [[0.02, 0.07, 0.262], [0.055, 0.032, 0.34], [0.02, 0.022, 0.42], [-0.07, 0.018, 0.455]],
  }),
  dog_curled: lying({
    body: [0, 0.088, 0.05], neck: [0.15, 0.09, 0.0], nape: [0.14, 0.08, -0.075], head: [0.1, 0.068, -0.145], jaw: [0.07, 0.064, -0.134], earR: [0.1, 0.042, -0.194], earL: [0.101, 0.102, -0.186],
    tail: [[-0.185, 0.065, 0.01], [-0.215, 0.035, -0.09], [-0.15, 0.024, -0.185], [-0.05, 0.018, -0.215]],
  }),
});
