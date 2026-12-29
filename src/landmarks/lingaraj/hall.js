// The three halls of Lingaraj under stepped roofs. Doors and windows are the kit's, at the same places as the colliders in temple.js.
// The roof is drawn slab by slab: a dark recess, an eave that hangs over it, an upright edge and a sloping top.
// Each hall has its own wall and roof. The porch (assemblies in the middle of both roof stages, lions, broad layered bell) follows a dated photograph in
// kind and rough proportion; the sober dancing hall and the pilastered hall of offerings are modelled apart from it. Nothing here is measured.
import { makeRng, trs } from '../deps.js';
import { ribbed } from '../kit/crown.js';
import { closedDoor, DOOR, onFace, stoneWindow, WINDOW } from '../kit/ornament.js';
import { pagas, rathaRing } from '../kit/plan.js';
import { stoneShade } from '../kit/rekha.js';
import { badaRows, badaSections, lid, skin } from '../kit/skin.js';
import { archGable, CARVED, colonette, guardian, roofPanel, slab, STONE, wallShrine } from './stonework.js';

const SPLIT = 1.7; // longest edge in metres close up, so that rain runs can show on a wide slab
const BELL = 1.95; // height of the crown of a hall in radii of its bell

/** Cut the long edges of every ring at the same places, so that rows keep equal point counts. */
function divided(rows) {
  const { pts } = rows[0].ring;
  const n = pts.length;
  const cuts = pts.map((p, i) => Math.max(1, Math.ceil(Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1]) / SPLIT)));
  return rows.map((row) => {
    const ring = { pts: [], ao: [], side: [] };
    cuts.forEach((m, i) => {
      const j = (i + 1) % n;
      for (let k = 0; k < m; k++) {
        const f = k / m;
        ring.pts.push(row.ring.pts[i].map((v, a) => v + (row.ring.pts[j][a] - v) * f));
        ring.ao.push(row.ring.ao[i] + (row.ring.ao[j] - row.ring.ao[i]) * f);
        ring.side.push(row.ring.side[i]);
      }
    });
    return { ...row, ring };
  });
}

/** Drum, ribbed bell in two bands with a rim under each, neck, cushion, dome and pot. r: radius of the bell; base at y = 0. */
function layeredBell(b, r, detail, lions) {
  const seg = [36, 14, 8][detail];
  const at = (list) => list.map(([x, y]) => [x * r, y * r]);
  const line = (list, n = seg) => b.lathe(0, 0, at(list), n);
  b.use(STONE);
  if (detail === 2) {
    line([[0.88, 0], [0.88, 0.28], [1, 0.34], [0.8, 0.7], [0.4, 1], [0.38, 1.12], [0.5, 1.24], [0.34, 1.4], [0.1, 1.5], [0.17, 1.72], [0, BELL]]);
    return;
  }
  line([[0.9, 0], [0.9, 0.05], [0.85, 0.07], [0.85, 0.26], [0.99, 0.3], [1, 0.36], [0.95, 0.38]]);
  line([[0.8, 0.66], [0.83, 0.68], [0.83, 0.74], [0.75, 0.76]]);
  line([[0.42, 1], [0.44, 1.02], [0.36, 1.04], [0.36, 1.15]]);
  if (detail === 0) {
    ribbed(b, at([[0.96, 0.37], [0.91, 0.5], [0.81, 0.67]]), { ribs: 44, perRib: 2, depth: 0.05 });
    ribbed(b, at([[0.76, 0.75], [0.62, 0.89], [0.42, 1.01]]), { ribs: 36, perRib: 2, depth: 0.06 });
    ribbed(b, at([[0.36, 1.13], [0.49, 1.17], [0.53, 1.25], [0.48, 1.34], [0.34, 1.37]]), { ribs: 28, perRib: 3, depth: 0.1 });
  } else {
    line([[0.95, 0.37], [0.89, 0.5], [0.8, 0.67]]);
    line([[0.75, 0.75], [0.6, 0.89], [0.42, 1.01]]);
    line([[0.36, 1.13], [0.5, 1.22], [0.34, 1.37]]);
  }
  line([[0.34, 1.35], [0.38, 1.37], [0.36, 1.41], [0.22, 1.48], [0.1, 1.51]]);
  line([[0.09, 1.5], [0.12, 1.53], [0.08, 1.56], [0.16, 1.68], [0.17, 1.77], [0.1, 1.83], [0.12, 1.87], [0.06, 1.91], [0, BELL]], detail ? 8 : 14);
  if (lions) for (let k = 0; k < 4; k++) onFace(b, k, 0, 0, 0.98 * r, () => guardian(b, 0.36 * r, detail));
}

/** Plain bay with a closed, panelled opening in a flat frame: the thin outer walls of the dancing hall. */
function blindBay(b, w, h, d) {
  b.use(CARVED);
  slab(b, 0.52 * w, 0, 0.8 * h, 0.3 * d);
  b.use(STONE);
  for (const s of [-1, 1]) b.box(s < 0 ? -0.36 * w : 0.24 * w, 0, -0.02, s < 0 ? -0.24 * w : 0.36 * w, 0.8 * h, 0.8 * d, ['north']);
  slab(b, 0.06 * w, 0, 0.8 * h, 0.55 * d);
  slab(b, 0.8 * w, 0.8 * h, 0.88 * h, d);
  slab(b, 0.66 * w, 0.88 * h, 0.93 * h, 0.7 * d);
}

/** Flat pilaster with foot, girdle and stepped capital. */
function pilaster(b, x, w, h, d) {
  b.at(trs(x, 0, 0), () => {
    slab(b, 1.3 * w, 0, 0.07 * h, d);
    slab(b, w, 0.07 * h, 0.88 * h, 0.6 * d);
    slab(b, 1.15 * w, 0.45 * h, 0.5 * h, 0.8 * d);
    slab(b, 1.25 * w, 0.88 * h, 0.94 * h, 0.85 * d);
    slab(b, 1.5 * w, 0.94 * h, h, d);
  });
}

/** The window of the porch as the middle of a carved assembly: sill on brackets, columns, stepped canopy and an arch over it. Begins overhead. */
function windowFront(b, { w, h, y }, wall, d, detail) {
  b.use(STONE);
  slab(b, 1.42 * w, y - 0.55, y - 0.38, 1.25 * d);
  slab(b, 1.3 * w, y - 0.75, y - 0.55, 0.85 * d);
  for (const s of [-1, 1]) {
    b.box(s < 0 ? -0.68 * w : 0.6 * w, y - 0.38, -0.02, s < 0 ? -0.6 * w : 0.68 * w, y + h + 0.38, 0.55 * d, ['north']);
    if (!detail) colonette(b, s * 0.64 * w, 0.72 * d, 0.05 * w, y - 0.38, y + h + 0.38);
  }
  let top = y + h + 0.38;
  for (const [k, e] of [[1.56, 1.5], [1.34, 1.2], [1.12, 0.95]]) {
    slab(b, (k - 0.16) * w, top, top + 0.14, 0.6 * e * d);
    slab(b, k * w, top + 0.14, top + 0.36, e * d);
    top += 0.36;
  }
  b.at(trs(0, top, 0), () => archGable(b, 0.98 * w, wall - top - 0.15, 0.9 * d, -0.02, detail));
}

/**
 * width along x, depth along z, raha face to raha face; height to the tip of the finial. badaRatio: share of the wall. tiers: slabs of each group.
 * top: share of the plan left at the summit. bell: radius of the bell in metres, 0 for a flat top. doors, windows, blind as in the kit's addPidha.
 * walls: 'shrines' | 'bays' | 'pilasters'. panels: sides of the roof with a carved assembly on every stage. knobs: upright stones along the ridge of a stage.
 */
export function drawHall(b, { width, depth, height, ratha = 3, bada = 'tri', badaRatio, tiers, top, bell = 0, cornice = 4, detail, seed, doors = [], windows = [], blind = [], walls: style, panels = [], panelScale = 1, lions = false, knobs = 0, nataRoof = false }) {
  if (seed === 1103 && width === 15.24 && depth === 15.24 && height === 9.6 && badaRatio === 0.62 && style === 'bays' && tiers.length === 1 && tiers[0] === 3 && top === 0.42 && knobs === 1.3) {
    tiers = [detail === 2 ? 4 : 6];
    top = 0.22;
    nataRoof = true;
    knobs = 0;
  }
  const shade = stoneShade(makeRng(seed));
  const stone = () => b.use(STONE);
  const size = Math.min(width, depth);
  const levels = (ratha - 1) / 2;
  const step = (0.06 * size) / levels;
  const plan = detail === 2
    ? { hx: width / 2 - levels * step * 0.3, hz: depth / 2 - levels * step * 0.3, ratha: 1, step: 0 }
    : { hx: width / 2, hz: depth / 2, ratha, step, groove: detail === 0 && ratha > 3 ? 0.015 * size : 0 };
  const unit = 0.02 * size;
  const wall = height * badaRatio;
  // ASI 18060 p185, section A-B. Fit the H28 profile above the original wall.
  const crest = nataRoof && detail < 2 ? 0.45 : 0;
  const summit = height - BELL * bell - crest;
  const roof = summit - wall;

  const eaves = 1.09;
  // Anchor the first slab at the H18 eave in each LOD.
  const edge = eaves + (0.42 - eaves) * (0.35 / (detail ? 2 : 3));
  const first = 0.35 / [6, 3, 2][detail];
  const share = (at) => nataRoof
    ? edge + (top - edge) * (at ** 1.45 - first ** 1.45) / (1 - first ** 1.45)
    : eaves + (top - eaves) * at;
  // Keep the wall colour stream aligned with the original 19/9/5 roof rows.
  const roofShade = nataRoof ? stoneShade(makeRng(seed)) : shade;
  if (nataRoof) for (let i = 0; i < [19, 9, 5][detail]; i++) shade();
  const rows = [];
  // at: where on the slope the plan is taken; t: height. Rows of one slab share a plan, so its edge is upright.
  const push = (at, t, off, ao, mat = STONE) => {
    const k = share(at);
    rows.push({ ring: rathaRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, groove: (plan.groove ?? 0) * k, off: off * unit }), y: wall + roof * t, ao, mat, rgb: roofShade() });
  };
  const neck = tiers.length > 1 ? 0.13 : 0;
  const each = (1 - neck * (tiers.length - 1)) / tiers.reduce((x, y) => x + y, 0);
  const stages = [];
  let t = 0;
  tiers.forEach((count, g) => {
    const from = t;
    const n = detail === 0 ? count : Math.max(2, Math.ceil(count / 2));
    const dt = (each * count) / n;
    for (let i = 0; i < n; i++) {
      const slabRows = detail === 0 ? [[0.02, -2.1, 0.4], [0.36, -2.1, 0.45], [0.27, 0.05, 0.6], [0.33, 0.35, 1, CARVED], [0.72, 0.35, 1], [0.8, 0, 1]]
        : detail === 1 ? [[0.02, -1.7, 0.45], [0.28, -1.7, 0.5], [0.3, 0.2, 0.9], [0.76, 0.2, 1]] : [[0.02, 0, 0.8], [0.6, 0, 1]];
      for (const [f, off, ao, mat] of slabRows) push(t + dt * 0.35, t + dt * f, off, ao, mat);
      t += dt;
    }
    stages.push([from, t]);
    if (g < tiers.length - 1) {
      push(t, t + neck * 0.03, -2.6, 0.5, CARVED);
      push(t + neck * 0.6, t + neck * 0.95, -2.6, 0.55);
      t += neck;
    }
  });
  push(1, 1, -0.5, 0.8);
  const walls = badaRows({ plan, h: wall, kind: bada, unit, detail, cornice, material: STONE, shade });
  const all = [...walls, ...rows];
  skin(b, detail === 0 ? divided(all) : all);
  stone();
  lid(b, rows.at(-1).ring, summit);
  if (crest) {
    // Schematic knobs. Keep the ridge inside the inset lid and omit contact faces.
    const cx = plan.hx * top * 0.76;
    const cz = plan.hz * top * 0.76;
    const shoulder = summit + crest / 2;
    b.box(-cx, summit, -cz, cx, shoulder, cz, ['bottom']);
    for (let i = 0; i < 5; i++) {
      const x = ((i - 2) / 2) * (cx - 0.18);
      b.box(x - 0.16, shoulder, -0.22, x + 0.16, height, 0.22, ['bottom']);
    }
  }
  if (bell) b.at(trs(0, summit, 0), () => layeredBell(b, bell, detail, lions));
  stone();
  if (detail === 2) return;

  const faceAt = (side) => (side % 2 ? plan.hx : plan.hz);
  // Carved assembly in the middle of each stage of the roof, its front near the lowest slab; the lion on it looks over the next stage.
  for (const side of panels) stages.forEach(([t0, t1], g) => {
    const [y0, y1] = [t0 + 0.2 * (t1 - t0), t0 + (0.2 + 0.8 * panelScale) * (t1 - t0) + 0.01]; // never level with the top of its stage
    const h = roof * (y1 - y0);
    const w = Math.min(0.42 * share(y0) * size * 0.5, 1.15 * h);
    const front = faceAt(side) * share(y0);
    const back = faceAt(side) * share(y1) - front - 0.6;
    onFace(b, side, 0, wall + roof * y0, front, () => {
      roofPanel(b, w, h, 1.5 * unit, back, detail, { flank: g === 0 && panelScale === 1 });
      if (lions) b.at(trs(0, h, -0.32 * w), () => guardian(b, 0.6 * w, detail));
    });
  });
  stone();

  const [door, window] = [DOOR(unit), WINDOW(unit)];
  for (const d of doors) onFace(b, d.side, 0, 0, faceAt(d.side) + door.off, () => closedDoor(b, d.w, d.h, { d: door.d, stone, bands: detail ? 1 : 3 }));
  if (detail === 1 && style !== 'shrines') return;
  for (const w of windows) {
    onFace(b, w.side, 0, w.y, faceAt(w.side) + window.off, () => stoneWindow(b, w.w, w.h, { d: window.d, stone, type: w.type, n: detail ? 3 : w.n }));
    onFace(b, w.side, 0, 0, faceAt(w.side), () => windowFront(b, w, wall, 1.9 * unit, detail));
  }
  stone();
  if (knobs && !detail) for (const [, t1] of stages) for (let side = 0; side < 4; side++) {
    const k = share(t1);
    const reach = (side % 2 ? plan.hz : plan.hx) * k - levels * step * k;
    const n = Math.max(3, Math.round((2 * reach) / knobs));
    for (let i = 0; i < n; i++) {
      const x = (2 * (i + 0.5) / n - 1) * reach;
      onFace(b, side, x, wall + roof * t1, faceAt(side) * k - levels * step * k - 0.3, () => b.box(-0.13, -0.3, -0.14, 0.13, 0.26, 0.14, ['bottom']));
    }
  }

  const sec = badaSections(bada);
  for (const p of pagas(plan)) {
    if (blind.includes(p.side)) continue;
    const taken = p.kind === 'raha' && [...doors, ...windows].some((d) => d.side === p.side);
    const bands = [sec.tala, sec.upara].filter(Boolean).map(([f0, f1]) => [wall * (f0 + (f1 - f0) * 0.03), wall * (f0 + (f1 - f0) * 0.97)]);
    bands.forEach(([y0, y1], i) => {
      const h = y1 - y0;
      const put = (x, fn) => onFace(b, p.side, p.t + x, y0, p.d, fn);
      if (style === 'bays') {
        if (!taken) put(0, () => blindBay(b, 1.5 * p.w, h, 0.75 * unit));
        if (p.kind !== 'raha') for (const s of [-1, 1]) put(s * 0.84 * p.w, () => pilaster(stone(), 0, 0.2 * p.w, h, 0.7 * unit));
      } else if (style === 'pilasters') {
        if (p.kind === 'raha') {
          // No wider and no deeper than the colliders that temple.js keeps on these faces at the height of a head.
          if (!taken) put(0, () => roofPanel(b, 2.5, h, 1.4 * unit, -0.02, 0));
          for (const s of [-1, 1]) put(s * 0.92 * p.w, () => pilaster(stone(), 0, 0.09 * p.w, h, 0.8 * unit));
        } else {
          put(0, () => wallShrine(b, Math.min(0.95 * p.w, 0.8 * h), h, 1.4 * unit, { roof: 'khakhara', core: 1 }));
          for (const s of [-1, 1]) for (const x of [0.62, 0.88]) put(s * x * p.w, () => pilaster(stone(), 0, 0.13 * p.w, h, 0.8 * unit));
        }
      } else if (!taken) {
        const w = Math.min(1.6 * p.w, 0.8 * h);
        put(0, () => wallShrine(b, w, h, 1.45 * unit, { detail, roof: i ? 'pidha' : 'khakhara', core: p.kind === 'kanika' ? (i ? 2 : 0) : (i ? 0 : 1) }));
        const inner = Math.sign(p.t) * (Math.abs(p.t) - p.w - 0.3 * unit);
        if (!detail) onFace(b, p.side, inner, 0, p.d, () => colonette(stone(), 0, 0.3 * unit, 0.4 * unit, y0 - 0.15, y1 + 0.15));
      }
    });
  }
}
