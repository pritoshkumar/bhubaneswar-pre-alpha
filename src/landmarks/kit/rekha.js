// Rekha deula: the curvilinear tower.
import { makeRng, trs } from '../deps.js';
import { addCrown, crownHeight, ribbed } from './crown.js';
import { closedDoor, lion, medallion, mundi, onFace } from './ornament.js';
import { pagas, rathaRing, ringWithChases } from './plan.js';
import { badaRows, badaSections, lid, skin } from './skin.js';

/** Small seeded variation between courses around one tint, so that every level of detail averages to the same colour. */
export function stoneShade(rng, tint = [255, 255, 255], spread = 0.06) {
  return () => {
    const k = 1 - spread * rng.next();
    return tint.map((v) => v * k);
  };
}

/** Plan scale of the spire at height fraction t (0 = shoulder, 1 = neck): nearly straight, then bending in. */
export const gandiScale = ([lean, bend, power]) => (t) => 1 - lean * t - bend * t ** power;

/** Miniature tower (rekhamundi / anga-sikhara) of base width w and height h, base at y = 0. */
export function addMini(b, w, h, detail, { curve, stone }) {
  const s = gandiScale(curve);
  const r = 0.36 * w;
  const foot = 0.16 * h;
  const body = h - crownHeight(r) - foot;
  const plan = (k, off = 0) => (detail === 2
    ? rathaRing({ hx: (w / 2) * k, hz: (w / 2) * k, ratha: 1 })
    : rathaRing({ hx: (w / 2) * k, hz: (w / 2) * k, ratha: 3, step: 0.05 * w * k, off }));
  const rows = [{ ring: plan(1), y: 0, ao: 0.7 }];
  if (detail === 0) rows.push({ ring: plan(1), y: foot * 0.7 }, { ring: plan(1, 0.035 * w), y: foot * 0.75 }, { ring: plan(1, 0.035 * w), y: foot, ao: 0.8 });
  const n = [8, 3, 2][detail];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    rows.push({ ring: plan(s(t), detail ? 0 : -0.02 * w), y: foot + body * t + (detail ? 0 : 0.002 * h), ao: detail ? 1 : 0.65 });
    if (detail === 0) rows.push({ ring: plan(s(t + 0.3 / n)), y: foot + body * (t + 0.3 / n) });
  }
  rows.push({ ring: plan(s(1)), y: foot + body });
  stone();
  skin(b, rows);
  b.cap(rows[0].ring.pts, [], 0, { up: false }); // seen from the ground when it hangs on a spire
  lid(b, rows.at(-1).ring, foot + body);
  // The crown of a miniature is a bead with a point as soon as the viewer is far off.
  if (detail === 0) b.at(trs(0, foot + body, 0), () => addCrown(b, { radius: r, detail: 1, stone }));
  else b.lathe(0, 0, [[0.56, 0], [1, 0.45], [0.95, 0.85], [0.3, 1.3], [0, 2.1]].map(([x, y]) => [x * r, foot + body + y * r]), detail === 1 ? 8 : 6);
}

/**
 * Tower into an existing builder, base centre at the origin of the current frame.
 *
 * side (or width along x, depth along z): raha face to raha face. height: base to tip of the pot, without staff.
 * bada: 'tri' | 'pancha'; badaRatio: share of the height; curve: see gandiScale; storeys: bhumis; courses per bhumi.
 * spires: [{ paga, t, w, h, sink?, far? }]: miniature towers on every paga of that kind; t = start as a fraction of the
 *   spire height, w = width as a fraction of the side, h = height as a fraction of the spire height, far: kept at lod 2.
 * lions: { t, size }: a lion standing out of each raha. medallions: t[] on each raha. mundis: niches on the wall.
 * doors: [{ side, w, h }]. blind: sides hidden by a neighbouring hall, left without ornament. soot: { side, k }.
 */
export function addRekha(b, opts) {
  const {
    side, width = side, depth = side, height, ratha = 5, bada = 'tri', badaRatio = 0.3, storeys = 5, courses = 5,
    curve = [0.12, 0.26, 3.2], spires = [], lions, medallions = [], mundis = true, foot = 'carved', cornice = 5,
    doors = [], blind = [], soot, flag, detail = 0, material = 'sandstone_dark', tint, seed = 1, crownScale = 0.84,
  } = opts;
  const rng = makeRng(seed);
  const shade = stoneShade(rng, tint);
  const stone = () => b.use(material, tint ?? [255, 255, 255]);
  const size = Math.min(width, depth);
  // At lod 2 a triratha outline with the same extreme faces keeps the silhouette at half the triangles.
  const far = detail === 2;
  const levels = (ratha - 1) / 2;
  const step = far ? 0.04 * size * Math.min(1, levels / 2) : (0.085 * size) / Math.max(1, levels);
  const plan = { hx: width / 2, hz: depth / 2, ratha: far ? Math.min(3, ratha) : ratha, step, groove: detail === 0 ? 0.02 * size : 0 };
  const unit = 0.02 * size;
  const s = gandiScale(curve);
  const neck = s(1) * (size / 2);
  const r = neck * crownScale * 1.12;
  const hb = height * badaRatio;
  const top = height - crownHeight(r);
  const hg = top - hb;

  let rows = badaRows({ plan, h: hb, kind: bada, unit, detail, foot, cornice, material, shade });
  // The spire must read as upright ribs with fine lines across them, near and at middle distance: deep dark chases, shallow courses.
  const chase = far ? {} : { groove: 0.026 * size, chase: 0.05 * size, chaseAo: 0.2 };
  const at = (t, off = 0) => {
    const k = s(t);
    return ringWithChases({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: step * k, off, groove: (chase.groove ?? 0) * k, chase: chase.chase && chase.chase * k, chaseAo: chase.chaseAo });
  };
  const push = (t, off, ao, mat = material) => rows.push({ ring: at(t, off), y: hb + hg * t, ao, mat, rgb: shade() });
  if (detail === 1) {
    // The wall is drawn without chases at this distance, so wall and spire are separate skins.
    skin(b, rows, { soot: soot && { ...soot, top: hb } });
    stone();
    lid(b, rows.at(-1).ring, hb);
    rows = [];
  }
  if (detail === 0) {
    const n = storeys * courses;
    for (let i = 0; i < n; i++) {
      const last = i % courses === courses - 1;
      // Only the course that closes a storey is strong; the others are a hand deep.
      const [e, low, dark] = last ? [0.4 * unit, -0.3 * unit, 0.62] : [0.12 * unit, -0.12 * unit, 0.84];
      push((i + 0.02) / n, low, dark);
      push((i + (last ? 0.3 : 0.14)) / n, low, dark);
      push((i + (last ? 0.38 : 0.2)) / n, e, 1, last ? 'sandstone_carved' : material);
      push((i + 0.97) / n, e, 1);
    }
  } else {
    const n = detail === 1 ? Math.max(8, storeys) : 6;
    for (let i = 0; i < n; i++) push((i + 0.02) / n, 0, 1, detail === 1 && i % 2 ? 'sandstone_carved' : material);
  }
  push(1, 0, 0.8);
  skin(b, rows, { soot: soot && { ...soot, top: hb } }); // smoke stains the walls, not the roof
  stone();
  lid(b, rows.at(-1).ring, top);
  b.at(trs(0, top, 0), () => addCrown(b, { radius: r, detail, flag, stone }));
  stone();

  const all = pagas(plan);
  const slope = (d, t) => d * s(t);
  for (const sp of spires) {
    if (far && !sp.far) continue;
    // At lod 2 the plan has fewer pagas, so positions always come from the full plan.
    const src = far ? pagas({ hx: width / 2, hz: depth / 2, ratha, step: (0.085 * size) / Math.max(1, levels) }) : all;
    for (const p of src) {
      if (p.kind !== sp.paga || (p.kind === 'kanika' && p.t > 0)) continue; // a corner belongs to two sides: draw it once
      const w = sp.w * size;
      const mid = sp.t + sp.h * 0.25;
      const d = p.kind === 'kanika' ? slope(Math.abs(p.t) + p.w, sp.t) - w * 0.32 : slope(p.d, mid) - w * (sp.sink ?? 0.2);
      const t = p.kind === 'kanika' ? -d : slope(p.t, sp.t);
      onFace(b, p.side, t, hb + hg * sp.t, d, () => addMini(b, w, hg * sp.h, detail, { curve, stone }));
    }
  }
  if (detail === 2) return;

  if (lions) {
    for (let k = 0; k < 4; k++) {
      const d = slope(k % 2 ? plan.hx : plan.hz, lions.t);
      onFace(b, k, 0, hb + hg * lions.t, d, () => {
        const z = lions.size;
        stone();
        b.box(-0.3 * z, -0.16 * z, -0.3 * z, 0.3 * z, 0, 0.42 * z);
        lion(b, z, { quality: detail === 0 ? 1 : 0 });
      });
    }
  }
  if (detail === 1) {
    for (const d of doors) onFace(b, d.side, 0, d.y ?? 0, (d.side % 2 ? plan.hx : plan.hz) + 0.3 * unit, () => closedDoor(b, d.w, d.h, { d: 1.6 * unit, stone, bands: 1 }));
    return;
  }

  for (const t of medallions) {
    for (let k = 0; k < 4; k++) {
      const p = all.find((q) => q.side === k && q.kind === 'raha');
      onFace(b, k, 0, hb + hg * t, slope(p.d, t), () => medallion(stone(), p.w * s(t) * 0.7, 1.6 * unit));
    }
  }
  // Bhumi amalakas: ribbed corner cushions that mark every storey of the spire.
  for (let i = 1; i <= storeys; i++) {
    const t = (i - 0.5 / courses) / storeys;
    const k = s(t);
    const kan = all.find((q) => q.kind === 'kanika');
    const w = kan.w * k * 1.02;
    const h = (hg / (storeys * courses)) * 0.95;
    for (let c = 0; c < 4; c++) {
      const x = (c === 0 || c === 3 ? -1 : 1) * ((plan.hx - levels * step) * k - w * 0.86);
      const z = (c < 2 ? 1 : -1) * ((plan.hz - levels * step) * k - w * 0.86);
      b.at(trs(x, hb + hg * t - h / 2, z), () => ribbed(b, [[w * 0.8, 0], [w * 1.12, h * 0.25], [w * 1.12, h * 0.75], [w * 0.8, h]], { ribs: 12, depth: 0.12 }));
    }
  }
  if (mundis) {
    const sec = badaSections(bada);
    const bands = [sec.tala, sec.upara].filter(Boolean);
    for (const p of all) {
      if (blind.includes(p.side)) continue;
      const door = doors.some((d) => d.side === p.side);
      if (p.kind === 'raha' && (door || opts.niches === false)) continue;
      bands.forEach(([f0, f1], i) => {
        const h = (f1 - f0) * hb * 0.92;
        const w = Math.min(p.w * 1.62, h * 0.62);
        const roof = i === 0 ? 'khakhara' : 'pidha';
        onFace(b, p.side, p.t, hb * f0 + (f1 - f0) * hb * 0.03, p.d, () => mundi(stone(), w, h, 1.7 * unit, { roof }));
      });
    }
  }
  for (const d of doors) onFace(b, d.side, 0, d.y ?? 0, (d.side % 2 ? plan.hx : plan.hz) + 0.3 * unit, () => closedDoor(b, d.w, d.h, { d: 1.6 * unit, stone }));
}
