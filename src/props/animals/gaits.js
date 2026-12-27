// How the four-legged animals stand, walk, graze and rest: poses of the bones in skeletons.js as functions of a phase 0..1.
import { boneMatrices } from './meshes.js';
import { BONE_ID, SKELETONS } from './skeletons.js';

const TAU = Math.PI * 2;
const sin = (x) => Math.sin(x * TAU);
const cos = (x) => Math.cos(x * TAU);
const frac = (x) => x - Math.floor(x);
const ease = (t) => t * t * (3 - 2 * t);
const ramp = (a, b, v) => ease(Math.max(0, Math.min(1, (v - a) / (b - a))));
/** Short bump of width w around phase c. */
const pulse = (p, c, w) => {
  const d = Math.abs(frac(p - c + 0.5) - 0.5) / w;
  return d < 1 ? (0.5 + 0.5 * Math.cos(d * Math.PI)) : 0;
};
const turn = ([y, z], a) => [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const wrap = (a) => a - TAU * Math.round(a / TAU);

// Touch-down of each leg as a share of the cycle: walk in lateral sequence, trot in diagonal pairs.
const WALK = { hL: 0, fL: 0.25, hR: 0.5, fR: 0.75 };
const TROT = { hL: 0, fR: 0, hR: 0.5, fL: 0.5 };

/**
 * Puts the toe of a leg at (dz, lift) from its resting place with the foot turned by `heel`, for a trunk moved by dy and pitched.
 * Works in the plane of the leg (y, z): two bones between elbow and fetlock, the knee in front, the hock behind.
 */
function placeLeg(pose, K, leg, dz, lift, heel, trunk) {
  const J = K.legs[leg].map(([, y, z]) => [y, z]);
  const front = leg[0] === 'f';
  const [py, pz] = [K.pivots[0][1], K.pivots[0][2]];
  const local = turn([J[4][0] + lift - trunk.y - py, J[4][1] + dz - pz], -trunk.pitch);
  const toe = [local[0] + py, local[1] + pz];
  const a4 = heel - trunk.pitch;
  const f = turn([J[3][0] - J[4][0], J[3][1] - J[4][1]], a4);
  const F = [toe[0] + f[0], toe[1] + f[1]];
  const reach = Math.hypot(J[1][0] - J[0][0], J[1][1] - J[0][1]);
  const a1 = (-dz * (front ? 0.36 : 0.3)) / reach;
  const e = turn([J[1][0] - J[0][0], J[1][1] - J[0][1]], a1);
  const E = [J[0][0] + e[0], J[0][1] + e[1]];
  const [l1, l2] = [Math.hypot(J[2][0] - J[1][0], J[2][1] - J[1][1]), Math.hypot(J[3][0] - J[2][0], J[3][1] - J[2][1])];
  let d = [F[0] - E[0], F[1] - E[1]];
  let D = Math.hypot(...d);
  // A straight leg that is still too short pulls the shoulder blade along.
  const slack = Math.max(0, D - (l1 + l2) * 0.999);
  const shift = [(d[0] / D) * slack, (d[1] / D) * slack];
  E[0] += shift[0];
  E[1] += shift[1];
  D -= slack;
  d = [(F[0] - E[0]) / D, (F[1] - E[1]) / D];
  const c = Math.max(-1, Math.min(1, (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D)));
  const s = Math.sqrt(1 - c * c) * ((d[0] > 0) === front ? -1 : 1);
  const M = [E[0] + l1 * (d[0] * c - d[1] * s), E[1] + l1 * (d[1] * c + d[0] * s)];
  const a2 = angle(E, M) - angle(J[1], J[2]);
  const a3 = angle(M, F) - angle(J[2], J[3]);
  pose[`${leg}1`] = { r: [a1, 0, 0], t: [0, ...shift] };
  pose[`${leg}2`] = { r: [wrap(a2 - a1), 0, 0] };
  pose[`${leg}3`] = { r: [wrap(a3 - a2), 0, 0] };
  pose[`${leg}4`] = { r: [wrap(a4 - a3), 0, 0] };
}

/** Walking or trotting at phase p; amount 0..1 fades the steps in and out between standing and full stride. */
function stepping(K, p, amount, gait) {
  const size = K.pivots[0][1];
  const { order, stride, duty, lift, bob } = gait;
  const A = (stride * duty) / 2;
  const trunk = { y: amount * size * (-0.014 - bob * cos(2 * p + 0.1)), pitch: amount * 0.012 * sin(2 * p) };
  const pose = {
    body: { r: [trunk.pitch, 0, 0], t: [0, trunk.y, 0] },
    neck: { r: [amount * (gait.head + 0.05 * sin(2 * p + 0.15)), amount * 0.03 * sin(p), 0] },
    head: { r: [amount * (-gait.head * 0.8 - 0.03 * sin(2 * p + 0.15)), 0, 0] },
    tail1: { r: [amount * 0.05 * sin(2 * p), 0, amount * 0.09 * sin(p)] },
    tail2: { r: [0, 0, amount * 0.12 * sin(p - 0.12)] },
    tail3: { r: [0, 0, amount * 0.16 * sin(p - 0.24)] },
  };
  for (const [leg, first] of Object.entries(order)) {
    const u = frac(p - first);
    let [dz, y, heel] = [0, 0, 0];
    if (u < duty) {
      const s = u / duty;
      dz = A * (2 * s - 1);
      heel = -0.5 * ramp(0.72, 1, s);
    } else {
      const w = (u - duty) / (1 - duty);
      dz = A * (1 - 2 * ease(w));
      y = lift * Math.sin(Math.PI * w ** 0.85);
      heel = -(0.5 * (1 - w) + 0.7 * Math.sin(Math.PI * w)) * (1 - ramp(0.7, 1, w));
    }
    placeLeg(pose, K, leg, dz * amount, y * amount, heel * amount, trunk);
  }
  return pose;
}

/** Breath, ears, tail and a look around. Neutral at phase 0, so that other clips can take over there. */
function idle(p, { look = 0.3, tail = 0.5, tailSide = 'z' }) {
  const flickR = pulse(p, 0.27, 0.035) - pulse(p, 0.33, 0.035) * 0.6 + pulse(p, 0.71, 0.03);
  const flickL = pulse(p, 0.3, 0.04) + pulse(p, 0.83, 0.03) * 0.8;
  const see = look * (ramp(0.12, 0.2, p) - ramp(0.4, 0.5, p)) - look * 0.7 * (ramp(0.6, 0.68, p) - ramp(0.86, 0.96, p));
  const swish = tail * (pulse(p, 0.2, 0.09) - 0.8 * pulse(p, 0.33, 0.09) + 0.9 * pulse(p, 0.62, 0.1));
  const side = (v) => (tailSide === 'z' ? [0, 0, v] : [0, v, 0]);
  return {
    belly: { s: [1 + 0.014 * (1 - cos(3 * p)) * 0.5, 1 + 0.008 * (1 - cos(3 * p)) * 0.5, 1] },
    neck: { r: [0, see * 0.35, 0] },
    nape: { r: [0, see * 0.35, 0] },
    head: { r: [0.03 * (pulse(p, 0.15, 0.1) - pulse(p, 0.9, 0.08)), see * 0.3, 0] },
    earR: { r: [0, 0.5 * flickR, 0.3 * flickR] },
    earL: { r: [0, -0.5 * flickL, -0.3 * flickL] },
    tail1: { r: side(swish * 0.45) },
    tail2: { r: side(swish * 0.6) },
    tail3: { r: side(swish * 0.8) },
  };
}

const add = (a, b) => {
  const out = { ...a };
  for (const [bone, q] of Object.entries(b)) {
    const o = out[bone] ?? {};
    out[bone] = { r: (o.r ?? [0, 0, 0]).map((v, k) => v + (q.r?.[k] ?? 0)), t: (o.t ?? [0, 0, 0]).map((v, k) => v + (q.t?.[k] ?? 0)), s: (o.s ?? [1, 1, 1]).map((v, k) => v * (q.s?.[k] ?? 1)) };
  }
  return out;
};

const DOWN = 1.02; // radians the neck bends at its base to bring the head to the ground

/** Head lowered by q (0..1). The neck also grows longer by `stretch` metres, as a grazing neck does. */
function lowered(name, q, stretch) {
  const K = SKELETONS[name];
  const trunk = { y: -0.022 * K.pivots[0][1] * q, pitch: -0.035 * q };
  const [n, h] = [K.pivots[BONE_ID.neck], K.pivots[BONE_ID.head]];
  const l = Math.hypot(h[1] - n[1], h[2] - n[2]);
  const longer = [0, ((h[1] - n[1]) / l) * stretch * q * 0.5, ((h[2] - n[2]) / l) * stretch * q * 0.5];
  const pose = {
    body: { r: [trunk.pitch, 0, 0], t: [0, trunk.y, 0] },
    neck: { r: [-DOWN * q, 0, 0] }, nape: { r: [-0.42 * q, 0, 0], t: longer }, head: { r: [0.46 * q, 0, 0], t: longer },
  };
  for (const leg of Object.keys(K.legs)) placeLeg(pose, K, leg, 0, 0, 0, trunk);
  return pose;
}

/** How much longer the neck has to get for the muzzle to reach the ground; at most a quarter, then the head stops just above it. */
function grazingStretch(name) {
  const K = SKELETONS[name];
  const o = BONE_ID.head * 12;
  const [x, y, z] = K.muzzle;
  const [n, h] = [K.pivots[BONE_ID.neck], K.pivots[BONE_ID.head]];
  let [lo, hi] = [0, 0.25 * Math.hypot(h[1] - n[1], h[2] - n[2])];
  for (let i = 0; i < 12; i++) {
    const s = (lo + hi) / 2;
    const M = boneMatrices(name, lowered(name, 1, s));
    if (M[o + 4] * x + M[o + 5] * y + M[o + 6] * z + M[o + 7] > K.muzzleLow) lo = s;
    else hi = s;
  }
  return hi;
}

const GAITS = {
  cow: { order: WALK, bob: 0.009, head: -0.16 },
  bull: { order: WALK, bob: 0.009, head: -0.12 },
  calf: { order: WALK, bob: 0.01, head: -0.12 },
  goat: { order: WALK, bob: 0.012, head: -0.1 },
  dog: { order: TROT, bob: 0.022, head: -0.14 },
};

/** Clips of a standing animal. `moves` names the clip that covers ground: 'walk' or 'trot'. */
function standingClips(name, moves, { look, tail, tailSide, graze = true, frames = 20 }) {
  const K = SKELETONS[name];
  const gait = { ...GAITS[name], stride: K.stride, duty: K.duty, lift: K.lift };
  const clips = {
    stand: { frames: 32, seconds: 9, pose: (p) => idle(p, { look, tail, tailSide }) },
    [moves]: { frames, stride: K.stride, pose: (p) => stepping(K, p, 1, gait) },
    // Half a cycle between standing and full stride; the ground covered grows and shrinks with the steps.
    start: { frames: frames / 2, once: true, pose: (p) => stepping(K, 0.5 + p / 2, p, gait) },
    stop: { frames: frames / 2, once: true, pose: (p) => stepping(K, p / 2, 1 - p, gait) },
  };
  if (graze) {
    const deep = grazingStretch(name);
    clips.lower = { frames: 12, once: true, seconds: 1.8, pose: (p) => lowered(name, ease(p), deep) };
    clips.graze = { frames: 28, seconds: 7, pose: (p) => {
      const { earR, earL, tail1, tail2, tail3, belly } = idle(p, { look, tail, tailSide });
      const nibble = 0.5 - 0.5 * cos(5 * p);
      return add(lowered(name, 1, deep), {
        earR, earL, tail1, tail2, tail3, belly,
        neck: { r: [0.035 * nibble, 0.16 * sin(p), 0] }, nape: { r: [0, 0.12 * sin(p), 0] }, head: { r: [-0.05 * nibble, 0.05 * sin(2 * p), 0] },
        jaw: { r: [0.1 * nibble, 0, 0] },
      });
    } };
  }
  return clips;
}

const lying = {
  lie: { frames: 32, seconds: 9, pose: (p) => add(idle(p, { look: 0.34, tail: 0.24, tailSide: 'y' }), {
    // Chewing the cud: a slow sideways circle of the jaw.
    jaw: { r: [0.07 * (0.5 - 0.5 * cos(7 * p)), 0.05 * sin(7 * p), 0] },
    head: { r: [0.012 * sin(7 * p), 0, 0] },
  }) },
};
const asleep = {
  sleep: { frames: 24, seconds: 8, pose: (p) => ({
    belly: { s: [1 + 0.028 * (0.5 - 0.5 * cos(3 * p)), 1 + 0.045 * (0.5 - 0.5 * cos(3 * p)), 1] },
    earL: { r: [0.35 * pulse(p, 0.55, 0.05), 0, 0] },
    tail3: { r: [0, 0.12 * pulse(p, 0.7, 0.08), 0] },
  }) },
};

/** body name -> { clip: { frames, pose(phase), stride?, seconds?, once? } }. `once` clips lead from one state to another and do not loop. */
export const CLIPS = Object.freeze({
  cow: standingClips('cow', 'walk', { look: 0.42, tail: 0.75 }),
  bull: standingClips('bull', 'walk', { look: 0.36, tail: 0.7 }),
  calf: standingClips('calf', 'walk', { look: 0.5, tail: 0.6 }),
  goat: standingClips('goat', 'walk', { look: 0.6, tail: 0.5 }),
  dog: standingClips('dog', 'trot', { look: 0.7, tail: 0.5, tailSide: 'y', graze: false, frames: 16 }),
  cow_lying: lying,
  dog_asleep: asleep,
  dog_curled: asleep,
});
