// Pidha deula: a hall under a stepped pyramid of horizontal slabs. Khakhara deula: a shrine under a barrel vault.
import { makeRng, trs } from '../deps.js';
import { addBellCrown, addKalasa, bellCrownHeight, kalasaHeight } from './crown.js';
import { closedDoor, DOOR, mundi, onFace, stoneWindow, WINDOW } from './ornament.js';
import { pagas, rathaRing } from './plan.js';
import { stoneShade } from './rekha.js';
import { badaRows, badaSections, lid, skin } from './skin.js';

/**
 * Hall into an existing builder. width along x, depth along z, raha face to raha face; height to the tip of the finial.
 * tiers: number of slabs, or an array with the slabs of each group (potala); groups are separated by a recessed neck.
 * finial: 'bell' | 'kalasa' | 'none'. top: share of the plan left at the summit. crownRadius in metres.
 * band: material of the carved zones, for halls that are painted instead of carved.
 * doors: [{ side, w, h }]; windows: [{ side, w, h, y, type, n }]; blind: sides against a neighbour.
 */
export function addPidha(b, opts) {
  const {
    width, depth, height, ratha = 3, tiers = [5, 4], bada = 'tri', badaRatio = 0.45, finial = 'bell', top = 0.24,
    detail = 0, material = 'sandstone_dark', tint, seed = 1, foot = 'carved', cornice = 4, mundis = true,
    doors = [], windows = [], blind = [], soot, flag, overhang = 0.045, band = 'sandstone_carved',
  } = opts;
  const shade = stoneShade(makeRng(seed), tint);
  const stone = () => b.use(material, tint ?? [255, 255, 255]);
  const size = Math.min(width, depth);
  const groups = Array.isArray(tiers) ? tiers : [tiers];
  const r = opts.crownRadius ?? (top * size) / 2 / 1.25;
  const crownH = { bell: bellCrownHeight, kalasa: kalasaHeight, none: () => 0 }[finial](r);
  const levels = (ratha - 1) / 2;
  const step = (0.06 * size) / Math.max(1, levels);
  const plan = detail === 2
    ? { hx: width / 2 - levels * step * 0.3, hz: depth / 2 - levels * step * 0.3, ratha: 1, step: 0 }
    : { hx: width / 2, hz: depth / 2, ratha, step, groove: detail === 0 && ratha > 3 ? 0.015 * size : 0 };
  const unit = 0.02 * size;
  const hb = height * badaRatio;
  const summit = height - crownH;
  const hr = summit - hb;

  const rows = badaRows({ plan, h: hb, kind: bada, unit, detail, foot, cornice, material, band, shade });
  // Roof plan: straight pyramid between the eaves and the summit; each group starts a little inside the one below.
  const eaves = 1 + (2 * overhang);
  const at = (t, off = 0) => {
    const k = eaves + (top - eaves) * t;
    return rathaRing({ ...plan, hx: plan.hx * k, hz: plan.hz * k, step: plan.step * k, groove: (plan.groove ?? 0) * k, off });
  };
  const push = (t, off, ao, mat = material) => rows.push({ ring: at(t, off), y: hb + hr * t, ao, mat, rgb: shade() });
  const neck = groups.length > 1 ? 0.09 : 0; // share of the roof height taken by each neck between groups
  const slabs = groups.reduce((x, y) => x + y, 0);
  const each = (1 - neck * (groups.length - 1)) / slabs;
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
        push(t + dt * 0.24, -1.6 * unit, 0.5);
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
  skin(b, rows, { soot: soot && { ...soot, top: hb } }); // smoke stains the walls, not the roof
  stone();
  lid(b, rows.at(-1).ring, summit);
  b.at(trs(0, summit, 0), () => {
    if (finial === 'bell') addBellCrown(b, { radius: r, detail, flag, stone });
    else if (finial === 'kalasa') addKalasa(b, { radius: r, detail });
  });
  stone();
  if (detail === 2) return;

  const faceAt = (side) => (side % 2 ? plan.hx : plan.hz);
  const [door, window] = [DOOR(unit), WINDOW(unit)];
  for (const d of doors) {
    onFace(b, d.side, d.t ?? 0, d.y ?? 0, faceAt(d.side) + door.off, () => closedDoor(b, d.w, d.h, { d: door.d, stone, bands: detail ? 1 : 3, leaf: d.leaf }));
  }
  if (detail === 1) return;
  for (const w of windows) onFace(b, w.side, w.t ?? 0, w.y, faceAt(w.side) + window.off, () => stoneWindow(b, w.w, w.h, { d: window.d, stone, type: w.type, n: w.n }));
  stone();
  if (!mundis) return;
  const sec = badaSections(bada);
  for (const p of pagas(plan)) {
    if (blind.includes(p.side)) continue;
    if (p.kind === 'raha' && [...doors, ...windows].some((d) => d.side === p.side)) continue;
    for (const [f0, f1] of [sec.tala, sec.upara].filter(Boolean)) {
      const h = (f1 - f0) * hb * 0.92;
      const w = Math.min(p.w * 1.6, h * 0.6);
      const n = Math.max(1, Math.min(4, Math.floor((p.w * 2) / (w * 1.25))));
      for (let i = 0; i < n; i++) {
        const x = p.t + ((i + 0.5) / n - 0.5) * p.w * 2;
        onFace(b, p.side, x, hb * f0 + (f1 - f0) * hb * 0.03, p.d, () => mundi(stone(), w, h, 1.5 * unit, { roof: 'pidha' }));
      }
    }
  }
}

/** Barrel-vaulted shrine; the ridge runs along x. */
export function addKhakhara(b, opts) {
  const { width, depth, height, detail = 0, material = 'sandstone_dark', tint, seed = 1, badaRatio = 0.46 } = opts;
  const shade = stoneShade(makeRng(seed), tint);
  const stone = () => b.use(material, tint ?? [255, 255, 255]);
  const size = Math.min(width, depth);
  const plan = { hx: width / 2, hz: depth / 2, ratha: detail === 2 ? 1 : 3, step: detail === 2 ? 0 : 0.05 * size };
  const unit = 0.02 * size;
  const hb = height * badaRatio;
  const vault0 = height * 0.76;
  const kalasaR = 0.075 * size;
  const ridge = height - kalasaHeight(kalasaR);
  const rows = badaRows({ plan, h: hb, kind: 'tri', unit, detail, material, shade });
  const k = (f) => 1 - 0.24 * f ** 1.6;
  const n = [10, 4, 2][detail];
  const ring = (f, off) => rathaRing({ ...plan, hx: plan.hx * (1 - 0.13 * f ** 1.6), hz: plan.hz * k(f), step: plan.step * k(f), off });
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const y = hb + (vault0 - hb) * f;
    rows.push({ ring: ring(f, -0.4 * unit), y: y + 0.01, ao: 0.7, mat: material, rgb: shade() });
    if (detail === 0 && i < n) rows.push({ ring: ring(f, 0.5 * unit), y: y + ((vault0 - hb) / n) * 0.35, ao: 1, mat: material, rgb: shade() });
  }
  skin(b, rows);
  stone();
  lid(b, rows.at(-1).ring, vault0 + 0.01);
  // The vault proper: half an ellipse in section, swelling slightly over the neck.
  const hx = plan.hx * 0.86;
  const hz = plan.hz * k(1) * 1.04;
  const seg = [18, 8, 5][detail];
  const arc = [];
  for (let i = 0; i <= seg; i++) arc.push([Math.cos((i / seg) * Math.PI) * hz, vault0 + Math.sin((i / seg) * Math.PI) * (ridge - vault0)]);
  b.quad([-hx, vault0, -hz], [hx, vault0, -hz], [hx, vault0, hz], [-hx, vault0, hz]); // underside of the swelling
  for (let i = 0; i < seg; i++) {
    const [z0, y0] = arc[i];
    const [z1, y1] = arc[i + 1];
    b.quad([-hx, y0, z0], [hx, y0, z0], [hx, y1, z1], [-hx, y1, z1]);
    b.face([hx, y0, z0], [hx, vault0, 0], [hx, y1, z1]);
    b.face([-hx, y1, z1], [-hx, vault0, 0], [-hx, y0, z0]);
  }
  for (const x of detail === 2 ? [0] : [-0.55 * hx, 0, 0.55 * hx]) {
    b.cylinder(x, 0, 1.1 * kalasaR, ridge - 0.12 * (ridge - vault0), ridge, 8, { top: false }); // foot sunk into the curved vault
    b.at(trs(x, ridge - 0.02, 0), () => addKalasa(b, { radius: kalasaR, detail }));
  }
}
