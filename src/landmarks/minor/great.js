// Towers and halls of the named temples. Plan geometry, mouldings and ornament are the kit's, so these temples belong to the same family
// as Lingaraj; what differs is that every height comes from a record (wall, spire, crown separately) and that rows go through
// PieceBuilder.bands and repeated ornament through stamps, because one site has to build several towers within its time.
import { makeRng, trs } from '../deps.js';
import { ribbed } from '../kit/crown.js';
import { closedDoor, DOOR, lion, medallion, mundi, onFace, stoneWindow, WINDOW } from '../kit/ornament.js';
import { pagas, rathaRing, ringWithChases } from '../kit/plan.js';
import { gandiScale, stoneShade } from '../kit/rekha.js';
import { badaRows, badaSections, lid } from '../kit/skin.js';
import { painter, rooted, wallRows } from './small.js';

/**
 * Crown with separate heights: r radius of the ribbed cushion, then the heights of neck, cushion, cap and pot in metres.
 * capShare: radius of the cap as a share of r. Material and tint are the current ones; stone() restores them.
 */
export function crown(b, detail, { r, neck, cushion, cap, pot, capShare = 0.72, ribs = 32 }) {
  const seg = [24, 10, 6][detail];
  const line = (list) => b.lathe(0, 0, list, seg);
  const y1 = neck + cushion;
  const y2 = y1 + cap;
  if (detail === 2) {
    line([[0.6 * r, 0], [r, neck + 0.4 * cushion], [0.95 * r, y1], [0.2 * r, y2], [0, y2 + pot]]);
    return;
  }
  line([[0.62 * r, 0], [0.56 * r, 0.2 * neck], [0.56 * r, neck + 0.02]]);
  const bulge = [[0.55, -0.04], [0.86, 0.06], [0.98, 0.25], [1, 0.5], [0.97, 0.74], [0.84, 0.93], [0.5, 1]].map(([x, y]) => [x * r, neck + y * cushion]);
  if (detail === 0) ribbed(b, bulge, { ribs, perRib: 3 });
  else line(bulge.filter((_, i) => i % 2 === 0).map(([x, y]) => [0.96 * x, y]));
  line([[0.44 * r, y1 - 0.08 * cushion], [capShare * r, y1 + 0.08 * cap], [0.97 * capShare * r, y1 + 0.32 * cap], [0.55 * capShare * r, y1 + 0.78 * cap], [0.18 * r, y2]]);
  const q = Math.min(0.62 * pot, 0.34 * r);
  b.lathe(0, 0, [[0.6, 0], [0.45, 0.07], [0.85, 0.2], [1, 0.36], [0.8, 0.54], [0.35, 0.64], [0.52, 0.71], [0.18, 0.82], [0, 1]].map(([x, y]) => [x * q, y2 + y * pot]), detail ? 6 : 14);
}

/** Carved courses stay bare stone; under white-wash or paint they have the colour of the wall. */
const bandOf = ({ material }) => (material.startsWith('sandstone') ? 'sandstone_carved' : material);

/** Upright wall: the kit's mouldings, or in a lean temple the shorter profile of the small shrines. */
const wallOf = ({ plan, wall, bada, unit, detail, foot, cornice, look, shade, seed, lean }) => (lean && detail === 0
  ? wallRows(painter(null, look, seed), plan, wall, { kind: bada, e: 1.2 * unit, detail, foot: 3, cornice: 2 })
  : badaRows({ plan, h: wall, kind: bada, unit, detail, foot, cornice, material: look.material, band: bandOf(look), shade }));

/** Upright shadow lines in the inner corners of a plan, for towers without real slots there. */
export const darkCorners = (ring) => ({ ...ring, ao: ring.ao.map((v) => (v < 1 ? 0.42 : v)) });

const cushionStamp = (b, w, h) => b.stamp(`bhumi-${(h / w).toFixed(1)}`, w, (q) => {
  const t = Number((h / w).toFixed(1));
  ribbed(q, [[0.8, 0], [1.12, 0.3 * t], [1.12, 0.72 * t], [0.8, t]], { ribs: 9, depth: 0.14 });
});
/** Niche with a small roof (mundi) on a wall, drawn once per proportion. No deity: a figure is a faceless relief. */
export const niche = (b, w, h, d, roof, figure = true) => {
  const [p, q] = [Math.round((w / h) * 20) / 20, Math.round((d / h) * 50) / 50];
  b.stamp(`mundi-${roof}-${p}-${q}-${figure}`, h, (s) => mundi(s, p, 1, q, { roof, figure }));
};
/** Horseshoe gable with a globe. The arch of the kit ends above its sill: small blocks carry it. */
export const boss = (b, r) => b.stamp('medallion', r, (q) => {
  medallion(q, 1, 0.34);
  for (const x of [-0.7, 0.7]) q.box(x - 0.2, 0.2, -0.02, x + 0.2, 0.37, 0.4, ['north', 'down']);
});
/** Seated lion on a bracket; from the middle distance only its mass. */
export const guardian = (b, z, detail) => b.stamp(`lion-${detail}`, z, (q) => {
  q.box(-0.3, -0.16, -0.5, 0.3, 0, 0.42);
  if (detail === 0) {
    lion(q, 1, { quality: 0 });
    return;
  }
  q.ellipsoid(0, 0.36, 0, 0.2, 0.38, 0.26, 6, 4);
  q.ellipsoid(0, 0.8, 0.12, 0.17, 0.18, 0.18, 6, 4);
});

/** Small tower that repeats the great one on its own face (anga-sikhara), base at y = 0. */
function mini(b, w, h, detail, curve, lean) {
  const s = gandiScale(curve);
  const top = 0.78 * h;
  const plan = (k, off = 0) => rathaRing(detail || lean ? { hx: (w / 2) * k, hz: (w / 2) * k, ratha: 1, off } : { hx: (w / 2) * k, hz: (w / 2) * k, ratha: 3, step: 0.06 * w * k, off });
  const row = (k, y, ao = 1, off = 0) => ({ ring: plan(k, off), y, ao, mat: b.mat, rgb: b.rgb });
  const rows = [row(1, 0, 0.7)];
  if (!detail) rows.push(row(1, 0.12 * h), row(1, 0.125 * h, 1, 0.04 * w), row(1, 0.16 * h, 0.8, 0.04 * w));
  const n = [5, 3, 2][detail];
  for (let i = 0; i < n; i++) {
    const y = 0.17 + (0.61 * i) / n;
    rows.push(row(s(i / n), y * h, detail ? 1 : 0.65, detail ? 0 : -0.03 * w));
    if (!detail) rows.push(row(s((i + 0.25) / n), (y + 0.15 / n) * h, 1, 0.02 * w));
  }
  rows.push(row(s(1), top));
  b.bands(rows);
  b.cap(rows[0].ring.pts, [], 0, { up: false }); // seen from the ground when it hangs on a spire
  lid(b, rows.at(-1).ring, top);
  const r = 0.36 * w;
  b.at(trs(0, top, 0), () => b.lathe(0, 0, [[0.56 * r, 0], [r, 0.07 * h], [0.95 * r, 0.12 * h], [0.3 * r, 0.16 * h], [0, h - top]], detail ? 6 : 10));
}

const projections = ({ w, d = w, ratha = 5 }) => pagas({ hx: w / 2, hz: d / 2, ratha, step: (0.085 * Math.min(w, d)) / Math.max(1, (ratha - 1) / 2) });

/** Small towers that climb the projections of a spire: spires as in greatTower. */
export function climb(b, detail, { w, d = w, wall, spire, ratha = 5, curve, lean = false, spires }) {
  const size = Math.min(w, d);
  const s = gandiScale(curve);
  const innermost = size / 2 - (0.085 * size) / Math.max(1, (ratha - 1) / 2) - 1e-6;
  for (const sp of spires) {
    for (const p of projections({ w, d, ratha })) {
      if (p.kind !== sp.paga || (p.kind === 'kanika' && p.t > 0) || (sp.inner && p.d < innermost)) continue; // a corner belongs to two sides: draw it once
      const q = sp.w * size;
      const face = p.kind === 'kanika' ? (Math.abs(p.t) + p.w) * s(sp.t) - q * 0.32 : p.d * s(sp.t + sp.h * 0.25) - q * (sp.sink ?? 0.2);
      onFace(b, p.side, p.kind === 'kanika' ? -face : p.t * s(sp.t), wall + spire * sp.t, face, () => mini(b, q, spire * sp.h, detail, curve, lean));
    }
  }
}

/**
 * Curved tower. w, d: plan, raha face to raha face. wall, spire: heights; crown: see crown().
 * ratha, bada, foot, cornice as in the kit. storeys x courses: courses of the spire, the last of each storey is strong.
 * spires: [{ paga, t, w, h, sink, far, inner }] (inner: only beside the raha); lions: { t, size } on each raha; medallions: [t] or [[t, share of the raha]]; mundis: niches on the wall;
 * blind: sides behind a hall. rich: real slots between the projections, for the few towers that may cost it. lean: half the triangles in
 * courses, small towers and crown, for sites with several temples.
 */
export function greatTower(b, detail, o) {
  const { w, d = w, wall, spire, ratha = 5, bada = 'tri', foot = 'carved', cornice = 4, storeys = 5, courses = 4, curve = [0.12, 0.26, 3.2], look, seed = 1,
    spires = [], lions, medallions = [], mundis = true, blind = [], figures = true, rich = false, lean = false } = o;
  const shade = stoneShade(makeRng(seed), look.tint);
  const stone = () => b.use(look.material, look.tint);
  const far = detail === 2;
  const size = Math.min(w, d);
  const levels = (ratha - 1) / 2;
  const step = far ? 0.04 * size * Math.min(1, levels / 2) : (0.085 * size) / Math.max(1, levels);
  const slots = rich && detail === 0;
  const plan = { hx: w / 2, hz: d / 2, ratha: far ? Math.min(3, ratha) : ratha, step, groove: slots ? 0.02 * size : 0 };
  const unit = 0.02 * size;
  const s = gandiScale(curve);
  const band = bandOf(look);
  let rows = rooted(wallOf({ plan, wall, bada, unit, detail, foot, cornice, look, shade, seed, lean }));
  const chase = slots ? { groove: 0.026 * size, chase: 0.03 * size, chaseAo: 0.65 } : {}; // deeper or darker looks like a crack from the street
  const push = (t, off, ao, mat = look.material) => {
    const k = s(t);
    const ring = ringWithChases({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: step * k, off, groove: (chase.groove ?? 0) * k, chase: chase.chase && chase.chase * k, chaseAo: chase.chaseAo });
    rows.push({ ring: slots || far ? ring : darkCorners(ring), y: wall + spire * t, ao, mat, rgb: shade() });
  };
  if (detail === 1) {
    b.bands(rows); // no chases in the wall at this distance: wall and spire have different point counts
    lid(b, rows.at(-1).ring, wall);
    rows = [];
  }
  if (detail === 0) {
    const n = storeys * courses;
    for (let i = 0; i < n; i++) {
      const last = i % courses === courses - 1;
      const [e, low, dark] = last ? [0.4 * unit, -0.3 * unit, 0.62] : [0.12 * unit, -0.12 * unit, 0.84];
      push((i + 0.02) / n, low, dark);
      if (last) push((i + 0.3) / n, low, dark);
      if (last || !lean) push((i + (last ? 0.38 : 0.2)) / n, e, 1, last ? band : look.material);
      push((i + 0.97) / n, e, 1);
    }
  } else {
    const n = detail === 1 ? Math.max(6, storeys) : 5;
    for (let i = 0; i < n; i++) push(detail === 1 && !i ? 0 : (i + 0.02) / n, 0, 1, detail === 1 && i % 2 ? band : look.material); // the lid of the wall lies at 0
  }
  push(1, 0, 0.8);
  b.bands(rows);
  stone();
  lid(b, rows.at(-1).ring, wall + spire);
  if (o.crown) b.at(trs(0, wall + spire, 0), () => crown(b, detail, { ribs: lean ? 20 : 32, ...o.crown }));

  const all = projections(o);
  climb(b, detail, { ...o, curve, spires: far ? spires.filter((q) => q.far) : spires });
  if (far) return;
  const depth = (side) => (side % 2 ? plan.hx : plan.hz);
  if (lions) for (let k = 0; k < 4; k++) onFace(b, k, 0, wall + spire * lions.t, depth(k) * s(lions.t), () => guardian(b, lions.size, detail));
  if (detail) return;

  for (const [t, share] of medallions.map((q) => (Array.isArray(q) ? q : [q, 0.7]))) for (let k = 0; k < 4; k++) {
    const p = all.find((q) => q.side === k && q.kind === 'raha');
    onFace(b, k, 0, wall + spire * t, p.d * s(t), () => boss(b, p.w * s(t) * share));
  }
  const kan = all.find((q) => q.kind === 'kanika') ?? { w: 0.2 * size };
  for (let i = 1; i <= storeys; i++) {
    const t = (i - 0.5 / courses) / storeys;
    const k = s(t);
    const c = kan.w * k * 1.02;
    const h = (spire / (storeys * courses)) * 0.95;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      b.at(trs(sx * ((plan.hx - levels * step) * k - c * 0.86), wall + spire * t - h / 2, sz * ((plan.hz - levels * step) * k - c * 0.86)), () => cushionStamp(b, c, h));
    }
  }
  if (!mundis) return;
  const sec = badaSections(bada);
  [sec.tala, sec.upara].filter(Boolean).forEach(([f0, f1], i) => {
    for (const p of all) {
      if (blind.includes(p.side)) continue;
      const h = (f1 - f0) * wall * 0.92;
      onFace(b, p.side, p.t, wall * (f0 + (f1 - f0) * 0.03), p.d, () => niche(b, Math.min(p.w * 1.62, h * 0.62), h, 1.7 * unit, i ? 'pidha' : 'khakhara', figures && p.kind !== 'raha'));
    }
  });
}

/**
 * Hall under a stepped pyramid. wall, roof: heights; groups: slabs of each group, separated by a recessed neck; bell: { r, h } the bell
 * (its height without the crown), crown: see crown(). doors, windows: [{ side, t, y, w, h, type, n }]; blind: sides against a neighbour.
 */
export function greatHall(b, detail, o) {
  const { w, d = w, wall, roof, rich = false, lean = false, groups = [5, 4], ratha = 5, bada = 'tri', foot = 'carved', cornice = 4, top = 0.26, overhang = 0.045, look, seed = 1, bell, doors = [], windows = [], blind = [], mundis = true, figures = true } = o;
  const shade = stoneShade(makeRng(seed), look.tint);
  const stone = () => b.use(look.material, look.tint);
  const size = Math.min(w, d);
  const levels = (ratha - 1) / 2;
  const step = (0.06 * size) / Math.max(1, levels);
  const plan = detail === 2 ? { hx: w / 2 - levels * step * 0.3, hz: d / 2 - levels * step * 0.3, ratha: 1, step: 0 }
    : { hx: w / 2, hz: d / 2, ratha: detail ? 3 : ratha, step: detail ? 0.03 * size : step, groove: rich && detail === 0 ? 0.015 * size : 0 };
  const unit = 0.02 * size;
  const band = bandOf(look);
  const rows = rooted(wallOf({ plan, wall, bada, unit, detail, foot, cornice, look, shade, seed, lean }));
  const eaves = 1 + 2 * overhang;
  const push = (t, off, ao, mat = look.material) => {
    const k = eaves + (top - eaves) * t;
    const ring = rathaRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, groove: (plan.groove ?? 0) * k, off });
    rows.push({ ring: rich || detail ? ring : darkCorners(ring), y: wall + roof * t, ao, mat, rgb: shade() });
  };
  const neck = groups.length > 1 ? 0.09 : 0;
  const each = (1 - neck * (groups.length - 1)) / groups.reduce((x, y) => x + y, 0);
  let t = 0;
  groups.forEach((count, g) => {
    const n = detail === 0 ? count : detail === 1 ? Math.max(2, Math.ceil(count / 2)) : 1;
    const dt = (each * count) / n;
    for (let i = 0; i < n; i++) {
      if (detail === 2) {
        push(t + 0.01, 0, 1);
        push(t + dt * 0.12, 0, 1);
      } else {
        push(t + dt * 0.02, -1.6 * unit, 0.5);
        push(t + dt * 0.26, 0, 0.9);
        push(t + dt * 0.74, 0, 1);
      }
      t += dt;
    }
    if (g < groups.length - 1) {
      push(t + neck * 0.03, -2.4 * unit, 0.55, band);
      push(t + neck * 0.95, -2.4 * unit, 0.55);
      t += neck;
    }
  });
  push(1, -0.5 * unit, 0.8);
  b.bands(rows);
  stone();
  const summit = wall + roof;
  lid(b, rows.at(-1).ring, summit);
  if (bell) {
    const line = detail === 2 ? [[1, 0], [0.96, 0.22], [0.4, 1]] : [[0.5, -0.01], [0.94, 0], [1, 0.06], [0.98, 0.19], [0.86, 0.42], [0.66, 0.69], [0.46, 0.89], [0.33, 1]];
    const profile = line.map(([x, y]) => [x * bell.r, y * bell.h]);
    b.at(trs(0, summit, 0), () => (detail === 0 ? ribbed(b, profile, { ribs: lean ? 16 : 24, perRib: 3, depth: 0.05 }) : b.lathe(0, 0, profile, detail === 1 ? 12 : 7)));
  }
  if (o.crown) b.at(trs(0, summit + (bell ? 0.99 * bell.h : 0), 0), () => crown(b, detail, { ribs: lean ? 16 : 24, ...o.crown }));
  if (detail === 2) return;

  const face = (side) => (side % 2 ? plan.hx : plan.hz);
  const [door, window] = [DOOR(unit), WINDOW(unit)];
  for (const k of doors) onFace(b, k.side, k.t ?? 0, k.y ?? 0, face(k.side) + door.off, () => closedDoor(b, k.w, k.h, { d: door.d, stone, bands: detail ? 1 : 3, leaf: k.leaf }));
  if (detail === 1) return;
  for (const k of windows) onFace(b, k.side, k.t ?? 0, k.y, face(k.side) + window.off, () => stoneWindow(b, k.w, k.h, { d: window.d, stone, type: k.type, n: k.n }));
  stone();
  if (!mundis) return;
  const sec = badaSections(bada);
  for (const p of pagas(plan)) {
    if (blind.includes(p.side) || (p.kind === 'raha' && [...doors, ...windows].some((k) => k.side === p.side))) continue;
    for (const [f0, f1] of [sec.tala, sec.upara].filter(Boolean)) {
      const h = (f1 - f0) * wall * 0.92;
      onFace(b, p.side, p.t, wall * (f0 + (f1 - f0) * 0.03), p.d, () => niche(b, Math.min(p.w * 1.6, h * 0.6), h, 1.5 * unit, 'pidha', figures && p.kind !== 'raha'));
    }
  }
}
