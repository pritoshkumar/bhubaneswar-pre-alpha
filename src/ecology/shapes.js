// Plant geometry: bark tubes and leaf cards, built from the numbers in species.js. Local frame: foot at the origin, y up.
import { MATERIALS } from '../shared/materials.js';
import { MeshBuilder } from '../shared/mesh.js';
import { makeRng } from '../shared/rng.js';
import { cardKey } from './leafcards.js';
import { SPECIES } from './species.js';

/** Ringed palm stem once the materials worker has added it. */
const PALM_BARK = MATERIALS.some((m) => m.name === 'bark_palm') ? 'bark_palm' : 'bark';
const GOLDEN = 2.399963;
const TAU = Math.PI * 2;
const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((c) => c / l);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

/** Flat four-cornered card. Its shading normal leans towards `outward`, which makes a crown read as one soft volume. */
function card(b, corners, outward, ao) {
  const [p0, p1, , p3] = corners;
  let g = norm(cross(p1.map((c, i) => c - p0[i]), p3.map((c, i) => c - p0[i])));
  const flip = dot(g, outward) < 0;
  if (flip) g = g.map((c) => -c);
  const n = norm(outward.map((c, i) => c + 0.5 * g[i]));
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const ids = corners.map((p, i) => b.vertex(...p, ...n, ...uv[i], Math.round(255 * ao)));
  if (flip) b.tri(ids[0], ids[2], ids[1]).tri(ids[0], ids[3], ids[2]);
  else b.tri(ids[0], ids[1], ids[2]).tri(ids[0], ids[2], ids[3]);
}

/** Bunch of leaf cards around c, crossed at even angles. */
function bunch(b, c, size, outward, ao, planes, rng, { droop = 0, tall = size } = {}) {
  const turn = rng.range(0, Math.PI);
  for (let k = 0; k < planes; k++) {
    const a = turn + (k * Math.PI) / planes;
    const tilt = rng.range(-0.45, 0.45) + droop;
    const r = [Math.cos(a) * (size / 2), 0, Math.sin(a) * (size / 2)];
    const u = [-Math.sin(a) * Math.sin(tilt) * (tall / 2), Math.cos(tilt) * (tall / 2), Math.cos(a) * Math.sin(tilt) * (tall / 2)];
    const at = (s, t) => c.map((v, i) => v + r[i] * s + u[i] * t);
    card(b, [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], outward, ao);
  }
}

const DETAIL = [
  { sides: 9, bunches: 1, grow: 1, planes: 3, limbs: 1 },
  { sides: 5, bunches: 0.34, grow: 1.5, planes: 2, limbs: 0.4 },
  { sides: 3, bunches: 0.14, grow: 2.1, planes: 2, limbs: 0 },
];

/** Crown of leaf bunches on an ellipsoid shell, limbs reaching to some of them. */
function crownTree(b, sp, rng, lod) {
  const d = DETAIL[lod];
  const half = (sp.height - sp.base) / 2;
  const mid = [rng.range(-0.3, 0.3), sp.base + half, rng.range(-0.3, 0.3)];
  const fork = [mid[0] * 0.5, sp.base * rng.range(0.8, 0.95), mid[2] * 0.5];
  b.use('bark');
  const flare = sp.trunk * (sp.form === 'banyan' ? 1.35 : 1.2);
  const stem = [[0, -0.25, 0], [fork[0] * 0.3, fork[1] * 0.35, fork[2] * 0.3], fork, mix(fork, mid, 0.8)];
  b.tube(lod < 2 ? stem : [stem[0], stem[3]], (t) => (t < 0.3 ? flare - (flare - sp.trunk) * (t / 0.3) : sp.trunk * (1 - 0.6 * ((t - 0.3) / 0.7))), d.sides, { caps: false });
  const full = Math.round(16 + 34 * (sp.crown / 6.4));
  const count = Math.max(5, Math.round(full * d.bunches));
  const size = sp.crown * 0.74 * d.grow * (sp.form === 'tiered' ? 0.9 : 1);
  const spots = [];
  for (let k = 0; k < count; k++) {
    // Even spread from the underside of the crown (-0.55) to its top (1), so lower levels of detail keep the outline.
    const h = -0.55 + (1.55 * (k + 0.5)) / count;
    const a = k * GOLDEN + rng.range(-0.25, 0.25);
    const shell = Math.sqrt(1 - h * h) * rng.range(0.62, 0.92);
    const level = sp.form === 'tiered' ? Math.round(h * 2.5) / 2.5 : h; // Alstonia carries its foliage in storeys
    const reach = Math.max(0.1, sp.crown - size * 0.42);
    const tall = Math.max(0.1, half - size * 0.42);
    const c = [mid[0] + Math.cos(a) * shell * reach, mid[1] + level * tall, mid[2] + Math.sin(a) * shell * reach];
    spots.push({ c, out: norm([c[0] - mid[0], (c[1] - mid[1]) * 1.2 + half * 0.35, c[2] - mid[2]]), h });
  }
  const limbs = Math.round(Math.min(9, count * 0.3) * d.limbs);
  for (let k = 0; k < limbs; k++) {
    const { c } = spots[Math.floor((k * spots.length * 0.7) / limbs)];
    const knee = mix(fork, c, 0.5);
    knee[1] -= 0.12 * sp.crown;
    b.tube([mix(fork, [0, fork[1] * 0.6, 0], 0.2 * (k % 3)), knee, c], (t) => sp.trunk * (0.42 - 0.34 * t), Math.max(4, d.sides - 4), { caps: false });
  }
  if (sp.form === 'banyan' && lod < 2) {
    // Aerial roots that have joined the trunk. They stay inside the trunk collider's radius (see index.js).
    for (let k = 0; k < (lod ? 4 : 9); k++) {
      const a = k * GOLDEN;
      const r = sp.trunk * rng.range(0.95, 1.2);
      b.tube([[Math.cos(a) * r, -0.25, Math.sin(a) * r], [Math.cos(a + 0.2) * r, sp.base * 0.5, Math.sin(a + 0.2) * r], [Math.cos(a + 0.3) * r * 1.6, sp.base * 1.1, Math.sin(a + 0.3) * r * 1.6]], rng.range(0.05, 0.12), 5, { caps: false });
    }
  }
  b.use('foliage', sp.leaf);
  for (const { c, out, h } of spots) bunch(b, c, size, out, 0.62 + 0.38 * ((h + 0.55) / 1.55), d.planes, rng);
}

/** Narrow weeping column of the false ashoka. */
function columnTree(b, sp, rng, lod) {
  const d = DETAIL[lod];
  b.use('bark').tube([[0, -0.25, 0], [0, sp.height * 0.5, 0], [0, sp.height * 0.95, 0]], (t) => sp.trunk * (1.1 - 0.95 * t), d.sides, { caps: false });
  b.use('foliage', sp.leaf);
  const count = Math.max(4, Math.round(24 * d.bunches));
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count;
    const y = sp.base + (sp.height - sp.base) * t;
    const r = sp.crown * (0.35 + 0.65 * (1 - t) ** 0.6);
    const a = k * GOLDEN;
    const step = (sp.height - sp.base) / count;
    bunch(b, [Math.cos(a) * r * 0.2, y, Math.sin(a) * r * 0.2], r * 1.6, norm([Math.cos(a), 0.35, Math.sin(a)]), 0.6 + 0.4 * t, d.planes, rng, { tall: Math.max(r * 1.6, step * 1.4) });
  }
}

/** Arching strip with the stalk at u = 0; the two halves fold down from the midrib. */
function strip(b, root, yaw, { length, rise, droop, half, fold, parts }, ao) {
  const dir = [Math.cos(yaw), 0, Math.sin(yaw)];
  const side = [-dir[2], 0, dir[0]];
  const spine = (t) => [root[0] + dir[0] * length * t, root[1] + rise * t - droop * t * t, root[2] + dir[2] * length * t];
  for (let k = 0; k < parts; k++) {
    const [t0, t1] = [k / parts, (k + 1) / parts];
    const [a, c] = [spine(t0), spine(t1)];
    for (const s of [-1, 1]) {
      const edge = (p) => p.map((v, i) => v + side[i] * half * s - (i === 1 ? fold * half : 0));
      const quad = s > 0 ? [[a, t0, 0.5], [edge(a), t0, 1], [edge(c), t1, 1], [c, t1, 0.5]] : [[a, t0, 0.5], [c, t1, 0.5], [edge(c), t1, 0], [edge(a), t0, 0]];
      let n = norm(cross(quad[1][0].map((v, i) => v - a[i]), quad[3][0].map((v, i) => v - a[i])));
      const down = n[1] < 0;
      if (down) n = n.map((v) => -v);
      const ids = quad.map(([p, u, v]) => b.vertex(...p, ...n, u, v, Math.round(255 * ao)));
      if (down) b.tri(ids[0], ids[2], ids[1]).tri(ids[0], ids[3], ids[2]);
      else b.tri(ids[0], ids[1], ids[2]).tri(ids[0], ids[2], ids[3]);
    }
  }
}

function palm(b, sp, rng, lod) {
  const lean = rng.range(0.3, 1.1);
  const a = rng.range(0, TAU);
  const stem = sp.height - 1.4;
  const line = (lod < 2 ? [0, 0.3, 0.65, 1] : [0, 1]).map((t) => [Math.cos(a) * lean * t * t, stem * t - (t ? 0 : 0.25), Math.sin(a) * lean * t * t]);
  b.use(PALM_BARK, [236, 230, 220]).tube(line, (t) => sp.trunk * (1.25 - 0.55 * Math.min(1, t * 1.6)), [8, 5, 3][lod], { caps: false });
  const top = line.at(-1);
  if (lod === 0) {
    b.use('plastic', [122, 128, 58]);
    for (let k = 0; k < 6; k++) b.ellipsoid(top[0] + Math.cos(k * 1.05) * 0.24, top[1] - 0.22 - 0.08 * (k % 2), top[2] + Math.sin(k * 1.05) * 0.24, 0.11, 0.14, 0.11, 6, 4);
  }
  b.use('foliage', sp.leaf);
  const fronds = [20, 11, 5][lod];
  for (let k = 0; k < fronds; k++) {
    const t = k / fronds; // young upright fronds first, old hanging ones last
    strip(b, top, k * GOLDEN, { length: sp.crown * (0.8 + 0.2 * Math.sin(Math.PI * t)), rise: 2.3 - 2.6 * t, droop: 1.7 + 1.1 * t, half: [0.5, 0.62, 0.95][lod], fold: 0.5, parts: [5, 3, 1][lod] }, 1 - 0.35 * t);
  }
  // Dead fronds hang against the stem until they drop.
  b.use('foliage', sp.dry);
  const dead = [rng.int(3, 5), 2, 1][lod];
  for (let k = 0; k < dead; k++) {
    strip(b, [top[0], top[1] - 0.12, top[2]], a + 1.1 + k * GOLDEN, { length: rng.range(0.7, 1.25), rise: -0.5, droop: rng.range(1.5, 2.1), half: [0.3, 0.4, 0.55][lod], fold: 0.8, parts: [3, 2, 1][lod] }, 0.85);
  }
}

/** Clump of green false stems; young leaves stand almost upright, older ones arch over and hang. */
function banana(b, sp, rng, lod) {
  const stems = lod ? 2 : 4;
  for (let s = 0; s < stems; s++) {
    const a = s * GOLDEN;
    const r = s ? 0.32 : 0;
    const [x, z, h] = [Math.cos(a) * r, Math.sin(a) * r, sp.height * (s ? rng.range(0.28, 0.42) : 0.46)];
    b.use('flat', [150, 156, 98]).tube([[x, -0.1, z], [x, h, z]], (t) => 0.11 - 0.045 * t, lod ? 4 : 7, { caps: false });
    b.use('foliage', sp.leaf);
    const leaves = lod ? 4 : 7;
    for (let k = 0; k < leaves; k++) {
      const age = k / (leaves - 1);
      const size = (s ? 0.78 : 1) * rng.range(0.92, 1.05);
      strip(b, [x, h - 0.06 * k, z], k * GOLDEN + a, { length: sp.crown * (0.42 + 0.5 * age) * size, rise: (2.5 - 1.1 * age) * size, droop: (1.05 + 0.95 * age) * size, half: 0.27 * size, fold: 0.3, parts: lod ? 2 : 5 }, 1 - 0.25 * age);
    }
  }
}

/** Leaf bunches down to the ground on a few thin stems. */
function shrub(b, sp, rng, lod) {
  if (lod === 0 && sp.solid) {
    b.use('bark');
    for (let k = 0; k < 4; k++) b.tube([[0, -0.08, 0], [Math.cos(k * 1.7) * sp.crown * 0.45, sp.height * 0.6, Math.sin(k * 1.7) * sp.crown * 0.45]], 0.018, 3, { caps: false });
  }
  b.use('foliage', sp.leaf);
  const count = [9, 4, 2][lod];
  for (let k = 0; k < count; k++) {
    const a = k * GOLDEN;
    const r = k ? sp.crown * 0.42 : 0;
    const size = sp.crown * [1.15, 1.4, 1.7][lod];
    // The first bunch crowns the plant, the others fill down to the soil; card pictures are thin near their rim.
    const t = k / Math.max(1, count - 1);
    const y = sp.height - size * 0.5 - t * (sp.height - size * 0.86);
    bunch(b, [Math.cos(a) * r, Math.max(size * 0.36, y), Math.sin(a) * r], size, norm([Math.cos(a) * (k ? 1 : 0), 0.8, Math.sin(a) * (k ? 1 : 0)]), 0.68 + 0.32 * (1 - t), lod ? 2 : 3, rng);
  }
}

/** Habits of the mixed shrubs. lobes: [x, z, height, radius] as shares of the species' crown and height; none is round. */
const HABITS = [
  { card: 'herb', leaf: [1, 1, 1], lobes: [[-0.15, 0, 1, 0.6], [0.7, 0.2, 0.55, 0.5]], sprigs: 4 },
  { card: 'lance', leaf: [0.9, 0.98, 0.92], lobes: [[0, 0, 1.12, 0.42], [0.35, -0.4, 0.75, 0.36]], sprigs: 6 },
  { card: 'trifoliate', leaf: [1.12, 1.06, 0.98], lobes: [[-0.6, 0.1, 0.66, 0.5], [0.15, -0.15, 0.82, 0.5], [0.8, 0.25, 0.46, 0.44]], sprigs: 3 },
  { card: 'herb', leaf: [0.92, 0.94, 0.9], lobes: [[-0.45, -0.35, 0.7, 0.5], [0.1, 0.35, 1.05, 0.46], [0.65, -0.3, 0.5, 0.4]], sprigs: 5 },
  { card: 'pinnate', leaf: [1.08, 1.08, 1.06], lobes: [[0.1, 0, 1.1, 0.55], [-0.6, 0.35, 0.6, 0.42]], sprigs: 6 },
];

/** Shrub of several unequal lobes on thin stems, with shoots standing out of the outline. */
function thicket(b, sp, rng, lod, variant) {
  const habit = HABITS[variant % HABITS.length];
  b.texture = cardKey(habit.card);
  const lobes = habit.lobes.map(([x, z, h, r]) => ({ x: x * sp.crown, z: z * sp.crown, h: h * sp.height, r: r * sp.crown }));
  if (lod === 0) {
    b.use('bark');
    for (const l of lobes) for (const s of [-1, 1]) b.tube([[l.x * 0.3, -0.08, l.z * 0.3], [l.x + s * l.r * 0.4, l.h * 0.7, l.z + s * l.r * 0.3]], 0.016, 3, { caps: false });
  }
  b.use('foliage', sp.leaf.map((c, i) => c * habit.leaf[i]));
  for (const l of lobes) {
    const count = [4, 2, 1][lod];
    for (let k = 0; k < count; k++) {
      const t = count > 1 ? k / (count - 1) : 0.4; // from the top of the lobe down to the soil
      const size = l.r * [1.35, 1.7, 2.1][lod] * rng.range(0.85, 1.15);
      const a = k * GOLDEN + rng.range(-0.5, 0.5);
      const off = k ? l.r * rng.range(0.3, 0.6) : 0;
      const tall = Math.max(size, (l.h / count) * 1.3);
      const y = Math.max(tall * 0.4, l.h - tall * 0.5 - t * (l.h - tall * 0.9));
      bunch(b, [l.x + Math.cos(a) * off, y, l.z + Math.sin(a) * off], size, norm([l.x + Math.cos(a) * off, 0.5, l.z + Math.sin(a) * off]), 0.95 - 0.3 * t, 2, rng, { tall });
    }
  }
  for (let k = 0; k < (lod ? 0 : habit.sprigs); k++) {
    const l = lobes[k % lobes.length];
    const a = k * GOLDEN + 1;
    bunch(b, [l.x + Math.cos(a) * l.r * 0.6, l.h * rng.range(0.85, 1.02), l.z + Math.sin(a) * l.r * 0.6], 0.2, norm([Math.cos(a), 0.8, Math.sin(a)]), 1, 1, rng, { tall: rng.range(0.3, 0.5) });
  }
}

/** Patch of short grass: many low blades scattered over the ground, thinner towards the rim. */
function turf(b, sp, rng, lod) {
  b.use('foliage', sp.leaf);
  for (let k = 0; k < [9, 5, 2][lod]; k++) {
    const r = sp.crown * 0.8 * Math.sqrt((k + 0.5) / [9, 5, 2][lod]) * rng.range(0.8, 1.05);
    const [x, z, yaw] = [Math.cos(k * GOLDEN) * r, Math.sin(k * GOLDEN) * r, rng.range(0, Math.PI)];
    const w = [0.3, 0.42, 0.6][lod];
    const [dx, dz, h] = [Math.cos(yaw) * w, Math.sin(yaw) * w, sp.height * rng.range(0.6, 1.05)];
    card(b, [[x - dx, -0.03, z - dz], [x + dx, -0.03, z + dz], [x + dx, h, z + dz], [x - dx, h, z - dz]], [0, 1, 0], 0.9);
  }
}

function tuft(b, sp, rng, lod) {
  b.use('foliage', sp.leaf);
  const planes = lod ? 2 : 3;
  const turn = rng.range(0, Math.PI);
  for (let k = 0; k < planes; k++) {
    const a = turn + (k * Math.PI) / planes;
    const [x, z] = [Math.cos(a) * sp.crown, Math.sin(a) * sp.crown];
    card(b, [[-x, -0.03, -z], [x, -0.03, z], [x, sp.height, z], [-x, sp.height, -z]], [0, 1, 0], 0.9);
  }
}

const FORMS = { broad: crownTree, banyan: crownTree, tiered: crownTree, column: columnTree, palm, banana, shrub, thicket, turf, tuft };

export function plantMesh(name, variant, lod) {
  const sp = SPECIES[name];
  const b = new MeshBuilder();
  b.texture = cardKey(sp.card);
  FORMS[sp.form](b, sp, makeRng('plant', name, variant), lod, variant);
  return b.build();
}

export const PLATFORM = Object.freeze({ radius: 1.7, height: 0.32, foot: 0.35 });

/** Low masonry seat round a large tree: laterite drum, cement coping, earth inside. */
export function platformMesh(lod) {
  const { radius: r, height: h, foot } = PLATFORM;
  const n = lod ? 10 : 20;
  const b = new MeshBuilder();
  b.use('laterite', [222, 212, 202]).lathe(0, 0, [[r - 0.05, -foot], [r - 0.05, h - 0.07]], n);
  b.use('concrete', [226, 220, 208]).lathe(0, 0, [[r - 0.05, h - 0.07], [r, h - 0.07], [r, h], [r - 0.32, h]], n, { smooth: false });
  b.use('earth', [236, 228, 216]).lathe(0, 0, [[r - 0.32, h], [0, h]], n);
  return b.build();
}
