// Parametric people: one posed skeleton, dressed by simple swept garments. Every frame is rebuilt from the same recipe, so all
// frames of a level of detail share vertex count and indices and a renderer can bake clips as vertex positions.
//
// Local frame: feet on y = 0 for standing clips, seat surface at the origin for seated clips (clips[c].origin), facing -z.
// MeshData carries one extra array, slots: Uint8Array per vertex, 0 = keep the baked colour, i + 1 = multiply by entity.tints[i].
// Segment lengths follow the usual anthropometric fractions of stature (Drillis & Contini 1966, as tabulated in Winter,
// Biomechanics and Motor Control of Human Movement). Faces are deliberately generic: nobody is portrayed.
import { MeshBuilder, multiply, PoseBuilder, rotation } from '../shared/mesh.js';
import { FIT } from '../traffic/spec.js';
import { drawHead } from './face.js';

const TAU = Math.PI * 2;
export const TINTS = Object.freeze(['skin', 'hair', 'upper', 'lower', 'accent']);
export const LOD_DISTANCE = Object.freeze([14, 45, 220]);

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Two-bone chain from `root` towards `target`, bending towards `pole`. Out of reach: the limb is stretched straight and the end falls short. */
export function reach(root, target, l1, l2, pole) {
  const d = sub(target, root);
  const dist = clamp(Math.hypot(...d), 0.05, l1 + l2 - 0.002);
  const dir = unit(d);
  const cos = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const side = unit(sub(pole, mul(dir, dot(pole, dir))));
  const joint = add(root, add(mul(dir, l1 * cos), mul(side, l1 * Math.sqrt(1 - cos * cos))));
  return { joint, end: add(root, mul(dir, dist)) };
}

// ---- body types ------------------------------------------------------------------------------------------------

const HEAD = { hair: 'short' };
const TYPES = {
  man_shirt: { h: 1.65, girth: 1, female: false, moustache: true, top: 'shirt', bottom: 'trousers', ...HEAD },
  man_helmet: { h: 1.65, girth: 1, female: false, top: 'shirt', bottom: 'trousers', hair: 'helmet' },
  man_visitor: { h: 1.67, girth: 1.08, female: false, top: 'shirt', bottom: 'trousers', bag: 'back', ...HEAD },
  man_lungi: { h: 1.63, girth: 0.95, female: false, moustache: true, top: 'shirt', bottom: 'lungi', towel: true, ...HEAD },
  man_dhoti: { h: 1.64, girth: 1, female: false, top: 'kurta', bottom: 'dhoti', towel: true, ...HEAD },
  elder_man: { h: 1.6, girth: 0.92, female: false, moustache: true, top: 'kurta', bottom: 'dhoti', towel: true, stoop: 0.2, gait: 0.72, grey: true, ...HEAD },
  woman_sari: { h: 1.53, girth: 1, female: true, top: 'blouse', bottom: 'sari', gait: 0.88, hair: 'bun' },
  elder_woman: { h: 1.49, girth: 1.02, female: true, top: 'blouse', bottom: 'sari', stoop: 0.22, gait: 0.68, grey: true, hair: 'bun' },
  woman_load: { h: 1.53, girth: 0.98, female: true, top: 'blouse', bottom: 'sari', gait: 0.85, hair: 'bun', load: true },
  woman_salwar: { h: 1.55, girth: 0.97, female: true, top: 'kameez', bottom: 'trousers', scarf: true, gait: 0.95, hair: 'plait' },
  boy_school: { h: 1.32, girth: 0.86, female: false, top: 'shirt', bottom: 'shorts', bag: 'back', child: true, ...HEAD },
  girl_school: { h: 1.31, girth: 0.86, female: true, top: 'shirt', bottom: 'skirt', bag: 'back', child: true, hair: 'plait' },
};

// Original non-identifying age/body-specific face variants. Mesh-only; no anatomy assigned by ethnicity.
const FACE_FORMS = Object.freeze({
  man_shirt:{width:1.045,jaw:-.015,nose:1.02,cheek:.006,eye:.395,hairline:.025,part:.024,chin:.015,volume:1.12},
  man_helmet:{width:1.025,jaw:.01,nose:.96,eye:.41,chin:.006},
  man_visitor:{width:1.075,jaw:-.025,nose:.90,cheek:.015,eye:.39,hairline:-.035,part:-.04,chin:.006,volume:1.28},
  man_lungi:{width:1.025,jaw:.022,nose:1.05,cheek:.004,eye:.415,hairline:.04,part:.03,chin:.02},
  man_dhoti:{width:1.06,jaw:-.006,nose:.95,eye:.39,hairline:.06,part:-.025,chin:.014},
  elder_man:{width:1.015,jaw:.04,nose:1.03,cheek:-.012,eye:.41,hairline:.12,part:.02,chin:.018,volume:.8},
  woman_sari:{width:1.055,jaw:.016,nose:.94,cheek:.012,eye:.397,hairline:-.01,part:.03,chin:.006,volume:1.15,locks:true},
  elder_woman:{width:1.012,jaw:.048,nose:1,cheek:-.013,eye:.41,hairline:.045,part:-.025,chin:.012},
  woman_load:{width:1.065,jaw:.005,nose:.91,cheek:.01,eye:.40,hairline:.018,part:.02,chin:.004},
  woman_salwar:{width:1.028,jaw:.025,nose:.96,cheek:.005,eye:.407,hairline:-.025,part:-.035,chin:.006,volume:1.2,fringe:.05,locks:true},
  boy_school:{width:1.06,jaw:.014,nose:.88,eye:.405,hairline:-.045,part:.04,chin:-.015,volume:1.3,fringe:.09},
  girl_school:{width:1.03,jaw:.023,nose:.9,eye:.409,hairline:-.02,part:-.02,chin:-.014,volume:1.15,fringe:.1},
});
const faceForm=type=>FACE_FORMS[Object.keys(TYPES).find(k=>TYPES[k]===type)]??{};
function frameOf(type) {
  const h = type.h;
  return {
    h, thigh: 0.245 * h, shank: 0.246 * h, ankle: 0.039 * h, hipHalf: 0.052 * h, shoulderHalf: (type.female ? 0.09 : 0.1) * h, shoulder: 0.284 * h,
    upper: 0.172 * h, fore: 0.157 * h, ball: 0.085 * h, neck: 0.325 * h, head: 0.405 * h, headR: (type.child ? 0.066 : 0.062) * h,
    hipY: 0.53 * h, g: type.girth * h,
  };
}

/** Ground covered by one full cycle (two steps), metres at scale 1. */
const strideOf = (type) => 0.72 * type.h * (type.gait ?? 1);

// ---- poses -----------------------------------------------------------------------------------------------------
// A pose: hip, lean, twist, feet: [L, R] = { ankle, pitch }, arms: [L, R] = { hand } (target) or { swing, elbow, out }, knee pole.

const STANCE = 0.6;

function walkPose(type, f, t) {
  const h = f.h;
  const gait = type.gait ?? 1;
  const stride = strideOf(type);
  const span = stride * STANCE;
  const front = span * 0.486;
  const roll = 0.95 * gait;
  const feet = [-1, 1].map((side) => {
    const ph = (t + (side < 0 ? 0 : 0.5)) % 1;
    let z;
    let up = 0;
    let pitch;
    if (ph < STANCE) {
      z = front - stride * ph; // on the ground: moves back exactly as fast as the body moves forward
      pitch = ph > 0.32 ? roll * smooth((ph - 0.32) / (STANCE - 0.32)) : 0;
    } else {
      const u = (ph - STANCE) / (1 - STANCE);
      z = front - span + span * smooth(u);
      up = 0.03 * h * Math.sin(Math.PI * u);
      pitch = roll * (1 - smooth(Math.min(1, u * 1.25)));
    }
    const back = f.ball * Math.cos(pitch) - f.ankle * Math.sin(pitch);
    const lift = f.ankle * Math.cos(pitch) + f.ball * Math.sin(pitch);
    return { ankle: [side * 0.042 * h, up + lift, -z + back], pitch, ground: ph < STANCE };
  });
  const c = Math.cos(TAU * t);
  const swing = 0.36 * gait;
  return {
    hip: [-0.011 * h * Math.sin(TAU * t), h * (0.508 - 0.007 * Math.cos(2 * TAU * t)) - (1 - gait) * 0.004 * h, 0],
    lean: 0.035 + (type.stoop ?? 0),
    twist: 0.08 * c * gait,
    feet,
    arms: [{ swing: 0.04 - swing * c, elbow: 0.28 - 0.14 * c, out: 0.09 }, { swing: 0.04 + swing * c, elbow: 0.28 + 0.14 * c, out: 0.09 }],
  };
}

function standPose(type, f, t, talking) {
  const h = f.h;
  const s = Math.sin(TAU * t);
  const arms = [{ swing: 0.03, elbow: 0.18, out: 0.1 }, { swing: 0.05, elbow: 0.22, out: 0.1 }];
  if (talking) arms[1] = { swing: 0.42 + 0.12 * s, elbow: 1.35 + 0.3 * Math.sin(2 * TAU * t), out: 0.16 };
  return {
    hip: [0.012 * h * s, h * 0.524, 0],
    lean: 0.02 + 0.008 * Math.sin(2 * TAU * t) + (type.stoop ?? 0),
    twist: 0.03 * s,
    nod: talking ? 0.06 * Math.sin(3 * TAU * t) : 0,
    feet: [-1, 1].map((side) => ({ ankle: [side * 0.062 * h, f.ankle, side * 0.02 * h + f.ball * 0.4], pitch: 0, ground: true })),
    arms,
  };
}

function squatPose(type, f, t) {
  const h = f.h;
  return {
    hip: [0, 0.15 * h, 0.1 * h], lean: 0.42 + 0.01 * Math.sin(TAU * t), twist: 0, spread: 0.6,
    feet: [-1, 1].map((side) => ({ ankle: [side * 0.085 * h, f.ankle, 0], pitch: 0, ground: true })),
    arms: [-1, 1].map((side) => ({ hand: [side * 0.06 * h, 0.2 * h, -0.27 * h] })),
  };
}

const SEAT = 0.052; // hip joint above the seat surface, as a fraction of stature

function seatedPose(type, f, t, fit, lean) {
  const pedal = (side) => {
    const a = TAU * t + (side < 0 ? 0 : Math.PI);
    return [side * fit.crank[0], fit.crank[1] + fit.crankR * Math.cos(a) + f.ankle, fit.crank[2] - fit.crankR * Math.sin(a) + f.ball];
  };
  return {
    hip: [0, SEAT * f.h, 0], lean: lean + (type.stoop ?? 0) * 0.5, twist: 0, spread: fit.spread * 2,
    feet: [-1, 1].map((side) => ({ ankle: fit.crank ? pedal(side) : [side * fit.foot[0], fit.foot[1] + f.ankle, fit.foot[2] + f.ball], pitch: fit.crank ? 0.12 : 0, ground: false })),
    arms: [-1, 1].map((side) => ({ hand: [side * fit.hand[0], fit.hand[1], fit.hand[2]] })),
  };
}

const CLIPS = {
  walk: { frames: 20, origin: 'ground', pose: walkPose },
  stand: { frames: 8, origin: 'ground', seconds: 5, pose: (y, f, t) => standPose(y, f, t, false) },
  talk: { frames: 12, origin: 'ground', seconds: 4, pose: (y, f, t) => standPose(y, f, t, true) },
  squat: { frames: 4, origin: 'ground', seconds: 6, pose: squatPose },
  sit: { frames: 4, origin: 'seat', seconds: 6, pose: (y, f, t) => seatedPose(y, f, t, FIT.bench, 0.02 + 0.01 * Math.sin(TAU * t)) },
  cycle: { frames: 16, origin: 'seat', pose: (y, f, t) => seatedPose(y, f, t, FIT.bicycle, 0.26) },
  ride_motorbike: { frames: 1, origin: 'seat', pose: (y, f, t) => seatedPose(y, f, t, FIT.motorbike, 0.16) },
  ride_scooter: { frames: 1, origin: 'seat', pose: (y, f, t) => seatedPose(y, f, t, FIT.scooter, 0.08) },
  drive_handlebar: { frames: 1, origin: 'seat', pose: (y, f, t) => seatedPose(y, f, t, FIT.handlebar, 0.1) },
  drive_wheel: { frames: 1, origin: 'seat', pose: (y, f, t) => seatedPose(y, f, t, FIT.wheel, -0.12) },
};

/** Joint positions of a body in a clip at phase t (0..1). Exposed for tests and for anything that wants to attach to a hand. */
export function skeleton(name, clip, t) {
  const type = TYPES[name];
  const f = frameOf(type);
  const pose = CLIPS[clip].pose(type, f, t);
  // Torso axes: yaw by twist, then lean forward (towards -z).
  const m = multiply(rotation(0, 1, 0, pose.twist ?? 0), rotation(1, 0, 0, -pose.lean));
  const torso = [...m];
  [torso[12], torso[13], torso[14]] = pose.hip;
  const on = (x, y, z) => add(pose.hip, [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]);
  const legs = [-1, 1].map((side, i) => {
    const hip = add(pose.hip, [side * f.hipHalf, 0, 0]);
    const { joint: knee, end: ankle } = reach(hip, pose.feet[i].ankle, f.thigh, f.shank, [side * (pose.spread ?? 0.04), 0.25, -1]);
    const p = pose.feet[i].pitch;
    // foot axes: toe direction dips as the heel lifts
    const toe = [0, -Math.sin(p), -Math.cos(p)];
    const up = [0, Math.cos(p), -Math.sin(p)];
    return { hip, knee, ankle, toe, up, ball: add(ankle, add(mul(toe, f.ball), mul(up, -f.ankle))), ground: pose.feet[i].ground };
  });
  const arms = [-1, 1].map((side, i) => {
    const a = pose.arms[i];
    const shoulder = on(side * f.shoulderHalf, f.shoulder - 0.034 * f.h, 0);
    let elbow;
    let wrist;
    if (type.load && side > 0 && CLIPS[clip].origin === 'ground') {
      wrist = on(side * 0.09 * f.h, 0.44 * f.h, 0);
      ({ joint: elbow, end: wrist } = reach(shoulder, wrist, f.upper, f.fore, [1, 0.1, -0.2]));
    } else if (a.hand) {
      ({ joint: elbow, end: wrist } = reach(shoulder, add(a.hand, [0, 0.02, 0.05]), f.upper, f.fore, [side * 0.7, -1, 0.35]));
    } else {
      const dir = (angle) => unit([side * a.out, -Math.cos(angle), -Math.sin(angle)]);
      elbow = add(shoulder, mul(dir(a.swing), f.upper));
      wrist = add(elbow, mul(dir(a.swing + a.elbow), f.fore));
    }
    return { shoulder, elbow, wrist };
  });
  return { type, f, pose, torso, on, legs, arms };
}

// ---- dressing --------------------------------------------------------------------------------------------------

/** Builder that remembers which tint slot each vertex belongs to. posing: only positions and normals are wanted. */
class Tailor {
  constructor(lod, posing) {
    this.b = posing ? new PoseBuilder() : new MeshBuilder();
    this.posing = posing;
    this.lod = lod;
    this.slots = [];
    this.slot = 0;
  }

  use(slot, material, rgb = [255, 255, 255], ao = 1) {
    if (this.posing) return this;
    this.flush();
    this.slot = slot ? TINTS.indexOf(slot) + 1 : 0;
    this.b.use(material, rgb, ao);
    return this;
  }

  flush() {
    while (this.slots.length < this.b.vertexCount) this.slots.push(this.slot);
  }

  /** Round limb from a to b. profile: [[position 0..1, radius], ...]. hem: a sleeve ends in a ring down to this radius. The seam never jumps between frames. */
  limb(a, b, profile, flatten = 1, hem = 0) {
    const y = unit(sub(b, a));
    const z = unit(cross([1, 0, 0], y));
    const x = cross(y, z);
    const l = Math.hypot(...sub(b, a));
    const seg = [10, 7, 4][this.lod];
    const rows = this.lod === 2 ? [profile[0], profile.at(-1)] : hem && this.lod === 0 ? [...profile, [1, hem]] : profile;
    const m = [...x, 0, ...y, 0, ...mul(z, flatten), 0, ...a, 1];
    this.b.at(m, (q) => q.lathe(0, 0, rows.map(([t, r]) => [r, t * l]), seg));
  }

  /** Ball that closes a bent joint. */
  joint(p, r) {
    if (this.lod < 2) this.b.ellipsoid(...p, r, r, r, [8, 6][this.lod], [6, 4][this.lod]);
  }

  /** Skin over elliptical sections [{ c: centre, x, z: half axes as vectors }], closed at the ends on request. */
  sweep(sections, seg, { capStart = false, capEnd = false, crease = null } = {}) {
    const b = this.b;
    const n = [14, 9, 6][this.lod] + (seg ?? 0);
    const round = circle(n);
    const grid = sections.map(({ c, x, z }) => round.map(([u, v]) => [c[0] + (x[0] * u + z[0] * v), c[1] + (x[1] * u + z[1] * v), c[2] + (x[2] * u + z[2] * v)]));
    let shade = null;
    if (crease) {
      // Folds only ever go inwards, so that nothing lying on this cloth is swallowed by it.
      const depth = grid.map((row, i) => row.map((_, k) => crease(i, ((k % n) / n) * TAU)));
      grid.forEach((row, i) => row.forEach((p, k) => (row[k] = mix(p, sections[i].c, depth[i][k]))));
      shade = (i, k) => 1 - 3.5 * depth[i][k];
    }
    this.sheet(grid, sections.map((q) => q.c), shade);
    const cap = (i, sign) => {
      const s = sections[i];
      const nn = mul(unit(sub(sections[sign > 0 ? i : 1].c, sections[sign > 0 ? i - 1 : 0].c)), sign);
      const c = b.vertex(...s.c, ...nn, 0, 0);
      const rim = grid[i].map((p) => b.vertex(...p, ...nn, 0, 0));
      for (let k = 0; k < n; k++) b.tri(c, rim[sign > 0 ? k : k + 1], rim[sign > 0 ? k + 1 : k]);
    };
    if (capStart) cap(0, -1);
    if (capEnd) cap(sections.length - 1, 1);
  }

  /** Closed-ring skin through rows of points (first point = last point). centres: a point inside each row. */
  sheet(grid, centres, shade = null) {
    const b = this.b;
    const [rows, cols] = [grid.length, grid[0].length];
    const n = cols - 1;
    const P = new Float64Array(rows * cols * 3);
    grid.forEach((row, i) => row.forEach((p, k) => P.set(p, (i * cols + k) * 3)));
    const N = new Float64Array(P.length);
    for (let i = 0; i < rows; i++) {
      const [up, down] = [Math.min(i + 1, rows - 1) * cols, Math.max(0, i - 1) * cols];
      for (let k = 0; k < cols; k++) {
        const [r, l, u, d, at] = [i * cols + (k === n ? 1 : k + 1), i * cols + (k === 0 ? n - 1 : k - 1), up + k, down + k, i * cols + k].map((v) => v * 3);
        if (!across(N, at, P[r] - P[l], P[r + 1] - P[l + 1], P[r + 2] - P[l + 2], P[u] - P[d], P[u + 1] - P[d + 1], P[u + 2] - P[d + 2])) N.set(unit(sub(grid[i][k], centres[i])), at);
      }
    }
    // Corners of the faces, and the way each of them faces.
    const faces = new Uint32Array((rows - 1) * n * 6);
    for (let i = 0, f = 0; i + 1 < rows; i++) {
      for (let k = 0; k < n; k++, f += 6) {
        const at = i * cols + k;
        faces.set([at, at + 1, at + cols + 1, at, at + cols + 1, at + cols], f);
      }
    }
    const F = new Float64Array(faces.length);
    for (let f = 0; f < faces.length; f += 3) {
      const [p, q, r] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
      across(F, f, P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2], P[r] - P[p], P[r + 1] - P[p + 1], P[r + 2] - P[p + 2]);
    }
    // Where cloth folds back on itself (a bent lap, a raised knee) an averaged normal can point into the face: turn it towards
    // the face. Never by splitting vertices, because every pose of a body has to have the same ones.
    for (let pass = 0, turned = true; pass < 8 && turned; pass++) {
      turned = false;
      for (let f = 0; f < faces.length; f += 3) {
        const [p, q, r] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
        if (F[f] * (N[p] + N[q] + N[r]) + F[f + 1] * (N[p + 1] + N[q + 1] + N[r + 1]) + F[f + 2] * (N[p + 2] + N[q + 2] + N[r + 2]) >= 0.05) continue;
        turned = true;
        for (let c = 0; c < 3; c++) {
          const at = faces[f + c] * 3;
          const [x, y, z] = [N[at] + F[f] * 0.7, N[at + 1] + F[f + 1] * 0.7, N[at + 2] + F[f + 2] * 0.7];
          const k = 1 / (Math.hypot(x, y, z) || 1);
          N[at] = x * k;
          N[at + 1] = y * k;
          N[at + 2] = z * k;
        }
      }
    }
    const first = b.vertexCount;
    const rgb = b.rgb;
    for (let i = 0, at = 0; i < rows; i++) {
      for (let k = 0; k < cols; k++, at += 3) {
        const u = this.posing ? 0 : (k / n) * TAU * Math.hypot(...sub(grid[i][k], centres[i]));
        if (shade && !this.posing) {
          const tone = shade(i, k % n);
          b.rgb = rgb.map((q) => Math.round(q * tone));
        }
        b.vertex(P[at], P[at + 1], P[at + 2], N[at], N[at + 1], N[at + 2], u, i * 0.12);
      }
    }
    b.rgb = rgb;
    if (!this.posing) for (let f = 0; f < faces.length; f += 3) b.tri(first + faces[f], first + faces[f + 1], first + faces[f + 2]);
  }

  /** Two-sided cloth strip through rows of points. */
  strip(rows) {
    const b = this.b;
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let k = 0; k + 1 < rows[i].length; k++) {
        const [p, q, r, s] = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]];
        b.quad(p, q, r, s);
        b.quad(q, p, s, r);
      }
    }
  }

  finish() {
    if (this.posing) return this.b.build();
    this.flush();
    const mesh = this.b.build();
    mesh.slots = Uint8Array.from(this.slots);
    return mesh;
  }
}

/** Unit cross product of two vectors into out[at..]; false where it is nought. */
function across(out, at, ax, ay, az, bx, by, bz) {
  const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const l = Math.hypot(x, y, z);
  const k = 1 / (l || 1);
  out[at] = x * k;
  out[at + 1] = y * k;
  out[at + 2] = z * k;
  return l > 0;
}

const circles = new Map();
/** Cosine and negative sine of n equal steps round a circle, first = last. */
function circle(n) {
  if (!circles.has(n)) circles.set(n, Array.from({ length: n + 1 }, (_, k) => [Math.cos((k / n) * TAU), -Math.sin((k / n) * TAU)]));
  return circles.get(n);
}

/** Point on one leg at t: 0 = hip, 0.5 = knee, 1 = ankle. */
const legAt = (leg, t) => (t < 0.5 ? mix(leg.hip, leg.knee, t * 2) : mix(leg.knee, leg.ankle, t * 2 - 1));

/**
 * Cloth hung round both legs from t0 to t1: every row is the outline a band would take when it is pulled round the two legs where
 * they are at that height, so the hem widens, narrows and tilts with the step. `trail` legs (where they were a moment ago) hold
 * the lower part back a little. sag: how far the cloth falls in between the legs, as a share of the gap. border: lies on other cloth.
 */
function drape(s, k, trail, t0, t1, steps, { radius, sag = 0.12, folds = 0, pleats = 8, border = false, gather = 0, checks = false }) {
  const n = [30, 12, 6][s.lod];
  const centres = [];
  const tones = [];
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const u = i / steps;
    const t = t0 + (t1 - t0) * u;
    const [a, b] = k.legs.map((leg) => legAt(leg, t));
    const c = mix(a, b, 0.5);
    const e = 0.09;
    const mid = (v) => mix(legAt(k.legs[0], v), legAt(k.legs[1], v), 0.5);
    const down = unit(sub(mid(Math.min(1, t + e)), mid(Math.max(0, t - e))));
    const x = unit(sub([1, 0, 0], mul(down, down[0])));
    const z = cross(x, down);
    const r = radius(u) * k.f.g;
    const disc = (p, size) => ({ x: dot(sub(p, c), x), z: dot(sub(p, c), z), w: dot(sub(p, c), down), r: size });
    const discs = [disc(a, r), disc(b, r)];
    if (trail) k.legs.forEach((leg, j) => discs.push(disc(mix(legAt(leg, t), legAt(trail[j], t), u * 0.8), r * 0.85)));
    centres.push(c);
    const tone = [];
    tones.push(tone);
    return outline(discs, n, (j, qx, qz, w, nx, nz, span) => {
      const wave = Math.cos((j / n) * TAU * pleats);
      // knife pleats gathered at the front, three columns to a pleat; a function of the height t, so a border laid over them follows
      const front = gather * smooth(clamp((-nz - 0.35) / 0.45, 0, 1)) * smooth(clamp(t * 2.5, 0, 1));
      const pleat = front * [0, 0.45, 1][j % 3];
      const woven = checks ? (j % 5 === 0 ? 0.74 : 1) * (i % 3 === 1 ? 0.8 : 1) : 1;
      tone.push((1 - 1.4 * folds * u * (1 - wave) - 2 * pleat) * woven);
      const out = folds * r * u * (0.5 + Math.max(0, -nz)) * wave - pleat * r - sag * span * u;
      const [e, d, l] = [qx + nx * out, qz + nz * out, w * 0.55];
      return [c[0] + (x[0] * e + (z[0] * d + down[0] * l)), c[1] + (x[1] * e + (z[1] * d + down[1] * l)), c[2] + (x[2] * e + (z[2] * d + down[2] * l))];
    });
  });
  if (s.lod === 0) {
    // waist and hem are turned in, so that nobody looks through an open cone
    if (!border) {
      rows.unshift(rows[0].map((p) => mix(p, centres[0], 0.5)));
      centres.unshift(centres[0]);
      tones.unshift(tones[0]);
    }
    const last = rows.at(-1);
    const above = centres.at(-2);
    rows.push(last.map((p) => add(mix(p, centres.at(-1), 0.16), [0, 0.012 * k.f.h, 0])));
    centres.push(centres.at(-1));
    rows.push(last.map((p) => add(mix(p, centres.at(-1), 0.3), mul(sub(above, centres.at(-1)), 0.9))));
    centres.push(above);
    tones.push(tones.at(-1), tones.at(-1));
  }
  s.sheet(rows, centres, s.lod === 0 ? (i, j) => tones[i][j] : null);
}

// Directions in which an outline is asked for its outermost point, and what comes out of it.
const M = 72;
const LOOK = Array.from({ length: M }, (_, j) => -Math.PI / 2 + (j / M) * TAU);
const [LX, LZ] = [LOOK.map((a) => Math.cos(a)), LOOK.map((a) => -Math.sin(a))].map((v) => Float64Array.from(v));
const [RX, RZ, RW, LONG, FROM] = Array.from({ length: 5 }, () => new Float64Array(M));
const DISC = new Uint8Array(M);

/**
 * Convex outline round discs { x, z, w, r }, cut into n equal pieces from a seam at the back (+z): the list of what
 * at(number, x, z, w, nx, nz, span) returns for its points. nx, nz: outward normal; span: how far the point hangs between two discs (0 on a disc).
 */
function outline(discs, n, at) {
  for (let j = 0; j < M; j++) {
    const [dx, dz] = [LX[j], LZ[j]];
    let [best, most] = [0, -Infinity];
    for (let i = 0; i < discs.length; i++) {
      const v = discs[i].x * dx + discs[i].z * dz + discs[i].r;
      if (i === 0 || v > most + 1e-9) [best, most] = [i, v];
    }
    const d = discs[best];
    RX[j] = d.x + dx * d.r;
    RZ[j] = d.z + dz * d.r;
    RW[j] = d.w;
    DISC[j] = best;
  }
  // The seam is where the outline crosses the line straight back from the middle; a disc's own hindmost point would jump
  // from leg to leg.
  let first = 0;
  let cut = 0;
  for (let p = 0; p < M; p++) {
    const q = (p + 1) % M;
    if (RZ[p] > 0 && RX[p] <= 0 && RX[q] > 0) {
      first = p;
      cut = -RX[p] / (RX[q] - RX[p]);
    }
  }
  let total = 0;
  for (let j = 0; j < M; j++) {
    const [p, q] = [(first + j) % M, (first + j + 1) % M];
    LONG[j] = Math.hypot(RX[q] - RX[p], RZ[q] - RZ[p]);
    FROM[j] = total;
    total += LONG[j];
  }
  const start = cut * LONG[0];
  const out = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    let s = start + ((i % n) / n) * total;
    if (i === n) j = 0;
    if (s >= total) {
      s -= total;
      if (j > 1) j = 0;
    }
    while (j < M - 1 && s > FROM[j] + LONG[j]) j++;
    const [p, q, l] = [(first + j) % M, (first + j + 1) % M, LONG[j]];
    const f = l > 1e-9 ? (s - FROM[j]) / l : 0;
    const nx = LX[p] + (LX[q] - LX[p]) * f;
    const nz = LZ[p] + (LZ[q] - LZ[p]) * f;
    const k = 1 / (Math.hypot(nx, nz) || 1);
    out.push(at(i, RX[p] + (RX[q] - RX[p]) * f, RZ[p] + (RZ[q] - RZ[p]) * f, RW[p] + (RW[q] - RW[p]) * f, nx * k, nz * k, DISC[p] === DISC[q] ? 0 : l * 4 * f * (1 - f)));
  }
  return out;
}

function dress(name, clip, t, lod, posing = false) {
  const k = skeleton(name, clip, t);
  const { type, f, on, legs, arms } = k;
  const { g, h } = f;
  const s = new Tailor(lod, posing);
  const fine = lod === 0;
  const x = (v) => mul([k.torso[0], k.torso[1], k.torso[2]], v);
  const z = (v) => mul([k.torso[8], k.torso[9], k.torso[10]], v);
  const ring = (y, rx, rz, dz = 0) => ({ c: on(0, y * h, dz * h), x: x(rx * g), z: z(rz * g) });

  // legs: only what the garment leaves visible, so nothing can poke through the cloth in mid-stride
  const hem = { sari: 0.9, lungi: 0.8, dhoti: 0.66, skirt: 0.44, shorts: 0.38 }[type.bottom];
  for (const leg of legs) {
    if (type.bottom === 'trousers') {
      const tunic = type.top === 'kameez';
      const loose = tunic ? 1.12 : 1;
      s.use('lower', 'cloth', undefined, 0.95);
      s.limb(tunic ? mix(leg.hip, leg.knee, 0.6) : leg.hip, leg.knee, tunic ? [[0, 0.044 * g], [0.35, 0.042 * g], [1, 0.037 * g * loose]] : [[0, 0.036 * g], [0.3, 0.045 * g], [0.45, 0.05 * g], [1, 0.037 * g]]);
      s.joint(leg.knee, 0.0375 * g * loose);
      s.limb(leg.knee, mix(leg.knee, leg.ankle, 0.97), fine
        ? [[0, 0.037 * g * loose], [0.3, 0.038 * g * loose], [0.84, 0.0312 * g], [0.92, 0.0345 * g], [1, 0.03 * g]]
        : [[0, 0.037 * g * loose], [0.3, 0.038 * g * loose], [1, 0.03 * g]]);
    } else {
      s.use('skin', 'skin');
      if (hem < 0.5) {
        s.limb(legAt(leg, hem), leg.knee, [[0, 0.036 * g], [1, 0.031 * g]]);
        s.joint(leg.knee, 0.0315 * g);
      }
      s.limb(legAt(leg, Math.max(0.5, hem)), leg.ankle, hem < 0.7 ? [[0, 0.031 * g], [0.3, 0.033 * g], [0.8, 0.021 * g], [1, 0.02 * g]] : [[0, 0.024 * g], [1, 0.02 * g]]);
      if (type.bottom === 'shorts') {
        s.use('lower', 'cloth');
        s.limb(leg.hip, legAt(leg, 0.43), [[0, 0.04 * g], [0.35, 0.045 * g], [0.6, 0.051 * g], [1, 0.053 * g]]);
      }
    }
    foot(s, leg, f, type);
  }

  // skirts and wraps
  const wrapSteps = [11, 6, 4][lod];
  const trail = fine && clip === 'walk' ? skeleton(name, clip, (t + 0.955) % 1).legs : null;
  const hang = (t0, t1, options, steps = wrapSteps) => drape(s, k, trail, t0, t1, steps, options);
  if (type.bottom === 'sari') {
    s.use('lower', 'cloth', undefined, 0.94);
    hang(0.0, 0.93, { radius: (u) => 0.064 - 0.01 * u, sag: 0.07, folds: fine ? 0.11 : 0, gather: fine ? 0.11 : 0 });
    s.use('accent', 'cloth');
    hang(0.925, 0.965, { radius: () => 0.0555, sag: 0.07, folds: fine ? 0.11 : 0, gather: fine ? 0.11 : 0, border: true }, 1);
  } else if (type.bottom === 'lungi') {
    s.use('lower', 'cloth', undefined, 0.94);
    hang(0.0, 0.88, { radius: (u) => 0.06 - 0.012 * u, sag: 0.12, folds: fine ? 0.08 : 0, pleats: 5, checks: fine });
  } else if (type.bottom === 'dhoti') {
    // drawn up between the legs: below the knee it falls to each leg
    s.use('lower', 'cloth', undefined, 0.95);
    hang(0.0, 0.76, { radius: (u) => 0.062 - 0.012 * u, sag: 0.16, folds: fine ? 0.12 : 0, gather: fine ? 0.09 : 0 });
  } else if (type.bottom === 'skirt') {
    s.use('lower', 'cloth', undefined, 0.94);
    hang(0.0, 0.52, { radius: (u) => 0.066 + 0.014 * u, sag: 0.08, folds: fine ? 0.16 : 0 });
    s.sweep([ring(-0.03, 0.113, 0.08), ring(0.036, 0.099, 0.071)], 0); // waistband
  }

  // upper body: one skin from the hem to the neck
  const bust = type.female && !type.child ? 0.012 : 0;
  const waist = type.female ? 0.083 : 0.088;
  const long = type.top === 'kameez' || type.top === 'kurta';
  const loose = type.top === 'shirt' && type.bottom !== 'skirt';
  const chest = [
    ring(0.15, waist + 0.006, 0.062 + bust * 0.4, -bust * 0.4), ring(0.205, 0.099, 0.066 + bust, -bust * 0.7), ring(0.245, 0.109, 0.062, -bust * 0.3), ring(0.27, 0.111, 0.052),
    ring(0.29, 0.091, 0.046), ring(0.307, 0.058, 0.041), ring(0.316, 0.04, 0.036),
  ];
  const hips = f.hipHalf / g + 0.057; // narrow bodies and children have wide-set legs for their girth
  const low = loose
    ? [ring(0.02, 0.09, 0.066), ring(-0.05, hips - 0.006, 0.092, -0.006), ring(-0.054, hips, 0.098, -0.006), ring(0.01, 0.103, 0.082, -0.002), ring(0.08, 0.096, 0.067)]
    : long ? [ring(-0.02, 0.112, 0.07), ring(0.03, 0.102, 0.069), ring(0.085, waist + 0.006, 0.062)]
    : [ring(-0.035, type.female ? 0.098 : 0.09, 0.066), ring(0.02, type.female ? 0.1 : 0.092, 0.068), ring(0.085, waist, 0.058)];
  const torso = [...low, ...chest];
  const n = low.length;
  const rows = lod === 2 ? [loose ? torso[2] : torso[0], torso[n - 1], torso[n + 2], torso[n + 6]] : lod === 1 ? torso.filter((_, i) => i !== n && i !== n + 5) : torso;
  if (type.bottom === 'trousers' || type.bottom === 'shorts') {
    s.use('lower', 'cloth', undefined, 0.9);
    s.sweep([ring(-0.075, 0.06, 0.05), ring(-0.05, 0.088, 0.064), ring(0.0, 0.093, 0.068), ring(0.04, 0.09, 0.062)], 0, { capStart: true });
  }
  s.use(type.bottom === 'sari' ? 'accent' : 'upper', 'cloth');
  // creases gather above the hem and waist and die out towards the shoulders; the neck rings stay smooth
  const wrinkle = (i, a) => (i >= rows.length - 3 || i < (loose ? 3 : 1) ? 0 : (i <= n + 1 ? 0.028 : 0.012) * (0.5 + 0.5 * Math.cos(6 * a + 2.3 * i)));
  s.sweep(rows, fine ? 6 : 0, { capStart: !loose || lod === 2, capEnd: true, crease: fine ? wrinkle : null });
  if (long) {
    s.use('upper', 'cloth', undefined, 0.96);
    hang(0.0, type.top === 'kameez' ? 0.5 : 0.36, { radius: (u) => 0.063 + 0.017 * u, sag: 0.06, folds: fine ? 0.05 : 0, pleats: 5 }, Math.max(2, wrapSteps - 4));
  }
  if (fine && type.top !== 'blouse') collar(s, k, long);

  // arms
  const sleeve = type.top === 'kurta' || type.top === 'kameez' ? 1.55 : 0.62; // in upper-arm lengths
  arms.forEach((arm, i) => {
    s.use('skin', 'skin');
    if (sleeve < 1) {
      s.limb(mix(arm.shoulder, arm.elbow, sleeve - 0.12), arm.elbow, [[0, 0.027 * g], [1, 0.022 * g]]);
      s.joint(arm.elbow, 0.0222 * g);
    }
    s.limb(arm.elbow, arm.wrist, [[0, 0.022 * g], [0.3, 0.023 * g], [1, 0.0155 * g]]);
    hand(s, arm, f, i ? 1 : -1, GRIPS.has(clip));
    s.use(type.bottom === 'sari' ? 'accent' : 'upper', 'cloth');
    if (lod < 2) s.b.ellipsoid(...arm.shoulder, 0.0345 * g, 0.032 * g, 0.035 * g, [12, 8][lod], [8, 5][lod]);
    s.limb(arm.shoulder, mix(arm.shoulder, arm.elbow, Math.min(1, sleeve)), [[0, 0.0345 * g], [0.3, 0.035 * g], [1, 0.034 * g]], 1, sleeve < 1 ? 0.024 * g : 0);
    if (sleeve > 1) s.joint(arm.elbow, 0.033 * g);
    if (sleeve > 1) s.limb(arm.elbow, mix(arm.elbow, arm.wrist, sleeve - 1), [[0, 0.032 * g], [1, 0.03 * g]], 1, 0.019 * g);
  });

  drapes(s, k, ring);
  if (fine) nearHead(s, k);
  else head(s, k);
  return s.finish();
}

function foot(s, leg, f, type) {
  const w = 0.026 * f.h;
  const side = [1, 0, 0];
  const at = (fwd, up) => add(leg.ankle, add(mul(leg.toe, fwd), mul(leg.up, up - f.ankle)));
  const shod = type.bottom === 'trousers' || type.child;
  if (shod) s.use(null, 'rubber', [150, 130, 116]);
  else s.use('skin', 'skin');
  const sec = (fwd, up, rx, ry) => ({ c: at(fwd, up), x: mul(side, rx), z: mul(leg.up, -ry) });
  const heel = -0.034 * f.h;
  const toe = f.ball + 0.05 * f.h;
  const secs = [sec(heel, 0.021 * f.h, w * 0.7, 0.02 * f.h), sec(0, 0.03 * f.h, w * 0.9, 0.029 * f.h), sec(f.ball * 0.6, 0.02 * f.h, w, 0.019 * f.h), sec(f.ball, 0.0125 * f.h, w * 1.12, 0.012 * f.h), sec(toe, 0.009 * f.h, w * 0.75, 0.0075 * f.h)];
  // listed heel to toe, swept toe to heel: that is the direction in which these ring axes face out
  s.sweep((s.lod === 2 ? [secs[0], secs[1], secs[4]] : secs).reverse(), -3 + s.lod, { capStart: true, capEnd: true });
}

const GRIPS = new Set(['cycle', 'ride_motorbike', 'ride_scooter', 'drive_handlebar', 'drive_wheel']);

/** Collar and button strip of a shirt, or the short neck slit of a kurta. */
function collar(s, k, long) {
  const { h } = k.f;
  const p = (x, y, z) => k.on(x * h, y * h, z * h);
  s.use('upper', 'cloth', [232, 232, 232]);
  const ring = (y, r) => Array.from({ length: 11 }, (_, i) => {
    const a = 0.32 + (i / 10) * (TAU - 0.64); // open in front
    return p(Math.sin(a) * r * 1.05, y - 0.012 * Math.cos(a), -Math.cos(a) * r);
  });
  s.strip([ring(0.305, 0.047), ring(long ? 0.323 : 0.327, 0.039)]);
  if (!long) s.strip([ring(0.327, 0.04), ring(0.305, 0.053)]);
  s.use('upper', 'cloth', [206, 206, 206]);
  const strip = [[0.292, -0.046], [0.26, -0.059], [0.21, -0.0675], [0.15, -0.0635], [0.08, -0.0685]].slice(0, long ? 3 : 5);
  if (!k.type.female) s.strip(strip.map(([y, z]) => [p(-0.007, y, z * k.type.girth), p(0.007, y, z * k.type.girth)]));
  if (long || k.type.female) return;
  const q = (x, y, z) => p(x * k.type.girth, y, z * k.type.girth);
  s.use('upper', 'cloth', [190, 190, 190]);
  s.strip([[q(0.028, 0.229, -0.0645), q(0.062, 0.229, -0.0555)], [q(0.028, 0.237, -0.064), q(0.062, 0.237, -0.055)]]);
  s.use(null, 'plastic', [214, 208, 196]);
  for (const [y, z] of [[0.262, -0.0602], [0.21, -0.0685], [0.155, -0.0648]]) s.b.quad(q(0.0028, y - 0.0028, z - 0.0012), q(-0.0028, y - 0.0028, z - 0.0012), q(-0.0028, y + 0.0028, z - 0.0012), q(0.0028, y + 0.0028, z - 0.0012));
}

/** Palm, four fingers and a thumb near the camera, a mitten at middle distance. grip: closed round a handlebar. */
function hand(s, arm, f, side, grip) {
  const { h } = f;
  const dir = unit(sub(arm.wrist, arm.elbow));
  if (s.lod === 2) return;
  if (s.lod === 1) {
    s.limb(arm.wrist, add(arm.wrist, mul(dir, 0.095 * h)), [[0, 0.0145 * h], [0.35, 0.021 * h], [0.75, 0.017 * h], [1, 0.006 * h]], 0.55);
    return;
  }
  // palm faces the thigh with the thumb in front, or down on a bar with the thumb inwards
  const face = grip ? [0, -1, 0] : [-side, 0, 0.25];
  const palm = unit(sub(face, mul(dir, dot(face, dir))));
  const wish = grip ? [-side, 0, 0] : [0, 0, -1];
  const flat = sub(wish, mul(dir, dot(wish, dir)));
  const thumb = unit(sub(flat, mul(palm, dot(flat, palm))));
  const at = (along, across, deep = 0) => add(arm.wrist, add(mul(dir, along * h), add(mul(thumb, across * h), mul(palm, deep * h))));
  // Ring axes have to form the same handedness on both hands, or one of them would be inside out.
  const mirror = dot(cross(thumb, dir), palm) > 0 ? 1 : -1;
  const sec = (c, wide, deep, across = thumb, thick = palm) => ({ c, x: mul(across, wide * h), z: mul(thick, deep * h * mirror) });
  s.sweep([sec(at(-0.004, 0), 0.0155, 0.0125), sec(at(0.012, 0.001), 0.019, 0.0115), sec(at(0.034, 0.001), 0.0245, 0.0115, thumb), sec(at(0.054, 0), 0.0235, 0.009), sec(at(0.061, 0), 0.019, 0.006)], -4, { capEnd: true });
  const curl = grip ? [1.1, 1.5] : [0.3, 0.55];
  const finger = (root, heading, axis, lengths, r, bends) => {
    let p = root;
    let turn = 0;
    const secs = [];
    const deepOf = (a) => add(mul(axis, Math.cos(a)), mul(heading, -Math.sin(a)));
    const across = unit(cross(heading, axis));
    const wise = dot(cross(across, heading), axis) > 0 ? 1 : -1;
    const put = (a, k) => secs.push({ c: p, x: mul(across, r * k * h), z: mul(deepOf(a), r * k * h * wise) });
    lengths.forEach((l, i) => {
      put(turn + bends[i] * 0.5, i ? 0.95 : 1);
      turn += bends[i];
      p = add(p, mul(add(mul(heading, Math.cos(turn)), mul(axis, Math.sin(turn))), l * h));
    });
    put(turn, 0.72);
    s.sweep(secs, -8, { capEnd: true });
  };
  [[0.0172, 0.026, 0.021], [0.0058, 0.029, 0.023], [-0.0058, 0.027, 0.0215], [-0.0168, 0.021, 0.017]].forEach(([across, l1, l2], i) => {
    finger(at(0.055 - (i === 3 ? 0.005 : 0), across), dir, palm, [l1, l2], 0.0056 - (i === 3 ? 0.0008 : 0), curl.map((c) => c * (1 + 0.08 * i)));
  });
  const out = unit(add(mul(dir, grip ? 0.55 : 0.8), add(mul(thumb, 0.62), mul(palm, 0.25))));
  const inward = unit(sub(sub(palm, mul(thumb, 0.4)), mul(out, dot(sub(palm, mul(thumb, 0.4)), out))));
  finger(at(0.016, 0.0135, 0.002), out, inward, [0.026, 0.021], 0.0066, grip ? [0.4, 0.8] : [0.1, 0.25]);
}

function drapes(s, k, ring) {
  const { type, f, on } = k;
  const { h } = f;
  const fine = s.lod < 2;
  const p = (x, y, z) => on(x * h, y * h, z * h);
  if (type.bottom === 'sari') {
    // The end of the cloth crosses the chest from the right hip to the left shoulder and hangs down the back.
    s.use('upper', 'cloth');
    const up = [ring(-0.06, 0.119, 0.086), ring(0.0, 0.112, 0.08), ring(0.06, 0.099, 0.071), ring(0.12, 0.092, 0.069)];
    s.sweep(s.lod === 2 ? [up[0], up[3]] : up, 0, { crease: s.lod === 0 ? (i, a) => 0.02 * (0.5 + 0.5 * Math.cos(4 * a - 1.9 * i)) : null });
    if (fine) {
      s.strip([
        [p(0.1, 0.07, -0.040), p(0.1, 0.16, -0.049)], [p(0.045, 0.1, -0.085), p(0.05, 0.19, -0.09)], [p(-0.03, 0.17, -0.092), p(-0.01, 0.25, -0.08)],
        [p(-0.085, 0.27, -0.061), p(-0.045, 0.320, -0.047)], [p(-0.098, 0.302, 0.01), p(-0.05, 0.329, 0.01)],
      ]);
      // the hanging end, gathered into folds on the shoulder
      const cols = s.lod === 0 ? 8 : 2;
      const end = (y, x0, x1, z, deep) => Array.from({ length: cols + 1 }, (_, i) => p(x0 + ((x1 - x0) * i) / cols, y, z + (s.lod === 0 ? deep * Math.cos(i * 2.4) : 0)));
      s.strip([end(0.309, -0.1, -0.045, 0.01, 0.001), end(0.285, -0.102, -0.034, 0.052, 0.002), end(0.22, -0.103, -0.02, 0.071, 0.003), end(0.1, -0.104, 0.0, 0.074, 0.004), end(-0.03, -0.105, 0.005, 0.088, 0.005), end(-0.14, -0.106, 0.008, 0.096, 0.006)]);
      s.use('accent', 'cloth');
      s.strip([end(-0.139, -0.107, 0.009, 0.0965, 0.006), end(-0.17, -0.107, 0.009, 0.098, 0.006)]);
    }
  }
  if (type.towel && fine) {
    s.use('accent', 'cloth');
    const at = 0.075;
    s.strip([[p(at - 0.026, 0.13, -0.074), p(at + 0.026, 0.13, -0.066)], [p(at - 0.026, 0.25, -0.069), p(at + 0.026, 0.245, -0.058)], [p(at - 0.024, 0.309, 0), p(at + 0.028, 0.297, 0)], [p(at - 0.026, 0.25, 0.07), p(at + 0.026, 0.245, 0.06)], [p(at - 0.026, 0.09, 0.076), p(at + 0.026, 0.09, 0.07)]]);
  }
  if (type.scarf && fine) {
    s.use('accent', 'cloth');
    for (const side of [-1, 1]) s.strip([[p(side * 0.02, 0.24, -0.082), p(side * 0.07, 0.262, -0.066)], [p(side * 0.045, 0.306, -0.03), p(side * 0.085, 0.297, -0.015)], [p(side * 0.05, 0.302, 0.045), p(side * 0.088, 0.286, 0.04)], [p(side * 0.05, 0.05, 0.076), p(side * 0.1, 0.05, 0.066)]]);
  }
  if (type.bag === 'back') {
    s.use('accent', 'cloth', undefined, 0.95);
    const m = [...k.torso];
    s.b.at(m, (b) => {
      const w = 0.075 * h;
      b.box(-w, 0.05 * h, 0.058 * h, w, 0.265 * h, 0.125 * h);
      if (s.lod === 0) {
        b.box(-w * 0.75, 0.07 * h, 0.125 * h, w * 0.75, 0.16 * h, 0.14 * h);
        for (const side of [-1, 1]) b.tube([[side * 0.055 * h, 0.09 * h, 0.06 * h], [side * 0.082 * h, 0.14 * h, -0.045 * h], [side * 0.07 * h, 0.27 * h, -0.052 * h], [side * 0.062 * h, 0.302 * h, 0.01 * h], [side * 0.055 * h, 0.255 * h, 0.06 * h]], 0.009 * h, 5);
      }
    });
  }
}

/** Where the head sits: upright while the back bends. Returns its frame and centre. */
function headFrame(k) {
  const { type, f, on, pose } = k;
  const centre = add(on(0, f.neck, 0), [0, f.head - f.neck, -0.012 * f.h - (type.stoop ?? 0) * 0.05 * f.h]);
  return { centre, frame: multiply([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...centre, 1], rotation(1, 0, 0, pose.nod ?? 0)) };
}

function nearHead(s, k) {
  const { type, f, on } = k;
  const { h, headR: r } = f;
  const { centre, frame } = headFrame(k);
  s.use('skin', 'skin');
  const slim = type.female || type.child ? 0.9 : 1;
  s.limb(on(0, 0.282 * h, 0.006 * h), add(centre, [0, -r * 0.56, r * 0.16]), [[0, 0.045 * h * slim], [0.3, 0.036 * h * slim], [0.7, 0.031 * h * slim], [1, 0.030 * h * slim]]);
  const draw = (b) => drawHead(b, (...paint) => s.use(...paint), { r, soft: type.child ? 1 : type.female ? 0.55 : 0, hair: type.hair, moustache: type.moustache, grey: type.grey, form:faceForm(type) });
  s.b.at(frame, s.posing ? (b) => copyOf(type, draw, b) : draw);
  load(s, k, centre);
}

const copies = new Map();
/** A head does not change its shape: drawn once, it is only moved from frame to frame. */
function copyOf(type, draw, b) {
  if (!copies.has(type)) {
    const alone = new PoseBuilder();
    draw(alone);
    copies.set(type, [new Float64Array(alone.p), new Float64Array(alone.n)]);
  }
  const [p, n] = copies.get(type);
  for (let i = 0; i < p.length; i += 3) b.place(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2]);
}

function head(s, k) {
  const { type, f, on } = k;
  const { h, headR: r } = f;
  const { centre, frame } = headFrame(k);
  s.use('skin', 'skin');
  s.limb(on(0, 0.285 * h, 0), add(centre, [0, -r * 0.67, 0.012 * h]), [[0, 0.041 * h], [1, 0.030 * h]]);
  const seg = [0, 10, 6][s.lod];
  const rows = [0, 7, 4][s.lod];
  s.b.at(frame, (b) => {
    const form=faceForm(type);
    b.ellipsoid(0, -r*.040, 0, r * 0.83*(form.width??1), r * 1.22, r * 0.98, seg, rows);
    if (s.lod < 2) {
      b.ellipsoid(0, -r * 0.66, -r * 0.19, r * (0.53-(form.jaw??0)), r * 0.49, r * 0.55, 8, 6); // jaw
      b.ellipsoid(0, -r * 0.18, -r * 0.94, r * 0.115, r * 0.20, r * 0.16*(form.nose??1), 6, 4); // nose
    }
    if (type.hair === 'helmet') {
      s.use('accent', 'plastic');
      b.ellipsoid(0, r * 0.22, r * 0.08, r * 1.16, r * 1.24, r * 1.24, seg, rows);
      if (s.lod < 2) {
        s.use(null, 'glass_dark');
        b.ellipsoid(0, r * 0.2, -r * 0.42, r * 0.95, r * 0.42, r * 0.86, seg, 6);
      }
      return;
    }
    s.use('hair', type.grey ? 'cloth' : 'hair');
    const full = 1 + ((form.volume ?? 1) - 1) * 0.2;
    b.ellipsoid(0, r * 0.3, r * 0.14, r * 0.92 * full, r * 1.0 * full, r * 0.99 * full, seg, rows);
    if (type.hair === 'bun') b.ellipsoid(0, -r * 0.12, r * 1.06, r * 0.42, r * 0.42, r * 0.34, s.lod === 2 ? 5 : 7, s.lod === 2 ? 3 : 5);
    if (type.hair === 'plait' && s.lod < 2) b.tube([[0, 0, r * 0.95], [0, -r * 1.1, r * 1.15], [0, -r * 2.2, r * 1.3], [0, -r * 3.2, r * 1.25]], (u) => r * (0.24 - 0.12 * u), 6);
  });
  load(s, k, centre);
}

function load(s, k, centre) {
  if (!k.type.load) return;
  s.use('accent', 'cloth');
  const top = add(centre, [0, k.f.headR * 1.2, 0]);
  s.b.at([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...top, 1], (b) => {
    b.lathe(0, 0, [[0, 0], [0.09, 0.0], [0.17, 0.05], [0.2, 0.12], [0.15, 0.2], [0, 0.24]], [16, 6, 6][s.lod]);
  });
}

// ---- export ----------------------------------------------------------------------------------------------------

export const bodies = Object.freeze(Object.fromEntries(Object.entries(TYPES).map(([name, type]) => [name, Object.freeze({
  tints: TINTS,
  height: type.h,
  lods: LOD_DISTANCE.map((maxDist, lod) => ({ maxDist, build: () => dress(name, 'stand', 0, lod) })),
  clips: Object.fromEntries(Object.entries(CLIPS).map(([clip, c]) => [clip, {
    frames: c.frames,
    origin: c.origin,
    seconds: c.seconds ?? null,
    stride: clip === 'walk' ? strideOf(type) : 0,
    sample: (frame, lod) => dress(name, clip, (((frame % c.frames) + c.frames) % c.frames) / c.frames, lod, true),
  }])),
})])));

/** One posed, tinted person as plain MeshData, for inspection images and tests. */
export function posed(name, clip = 'stand', t = 0, lod = 0, tints = null) {
  const mesh = dress(name, clip, t, lod);
  if (tints) {
    for (let i = 0; i < mesh.slots.length; i++) {
      const c = mesh.slots[i] && tints[mesh.slots[i] - 1];
      if (c) for (let j = 0; j < 3; j++) mesh.colors[i * 4 + j] = Math.round((mesh.colors[i * 4 + j] * c[j]) / 255);
    }
  }
  return mesh;
}
