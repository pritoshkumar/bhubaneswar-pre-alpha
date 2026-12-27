// Plan -> meshes at three levels of detail.
import { material } from '../shared/materials.js';
import { MeshBuilder } from '../shared/mesh.js';
import { Rng, hash32 } from '../shared/rng.js';
import { block, panel, reveal } from './details/core.js';
import { parts } from './details/index.js';
import { tradeOf } from './details/trade.js';
import { argsOf, facing } from './lay.js';
import { own, trimFronts } from './parts.js';
import { plansOf, stepsOf } from './plan.js';
import { drawRoof } from './roof.js';
import { MEAN_TONE, face, soiled } from './wall.js';

/**
 * Facade parts by name, each { role, build(args) -> MeshData } with args = { bay: { a, b, y0, y1 }, style, seed, look, lod, ...opt }.
 * To add one: list it here and place it in a plan with put(), or with cut() if it fills an opening.
 */
export const PARTS = { ...parts };

const FAR_SHADE = 0.95; // reveals, sunshades and balconies throw shadows that a flat colour has to carry

/** Meshes of one house, still separate: a chunk joins those of all its houses in one go. */
export function drawPlan(p, lod) {
  const meshes = lod >= 2 ? [far(p)] : near(p, lod);
  // Without its own offset every house would show the same stain at the same place.
  const r = new Rng(hash32(p.b.seed, 'phase'));
  const [du, dv] = [r.range(0, 24), r.range(0, 24)];
  for (const { uvs } of meshes) {
    for (let i = 0; i < uvs.length; i += 2) {
      uvs[i] += du;
      uvs[i + 1] += dv;
    }
  }
  return meshes;
}

const seen = (q, lod) => (lod ? q.lod >= 1 || q.only === 1 : q.only !== 1);

const shifted = (e, w) => {
  if (!w) return e.matrix;
  const m = [...e.matrix];
  m[12] += e.n[0] * w;
  m[14] += e.n[1] * w;
  return m;
};

function near(p, lod) {
  const mb = new MeshBuilder();
  const meshes = [];
  for (const q of p.surfaces) {
    if (!seen(q, lod)) continue;
    if (lod) face(mb, p, q.e, q.w, q.s0, q.s1, q.y0, q.y1, q.zones.at(-1), { foot: q.foot, head: q.head }); // openings lie on the wall
    else for (const z of q.zones) face(mb, p, q.e, q.w, q.s0, q.s1, z.y0, z.y1, z, zoneOf(q, z));
    if (q.shut) mb.at(q.e.matrix, () => reveal(mb, q, 0, -q.w, { floor: false }));
  }
  for (const l of p.ledges) {
    if (l.lod < lod) continue;
    mb.use(l.mat, l.rgb);
    // Thin bands and frames are a stripe of colour from afar, a canopy keeps its depth.
    if (lod && l.out < 0.1) mb.at(l.e.matrix, () => panel(mb, l.s0, Math.min(l.s1, l.e.len), l.y0, l.y1, l.out));
    else mb.at(l.e.matrix, () => block(mb, l.s0, l.s1, l.y0, l.y1, 0, l.out, ['north', ...(l.cap[0] ? [] : ['west']), ...(l.cap[1] ? [] : ['east'])]));
  }
  for (const it of p.items) {
    if (!seen(it, lod)) continue;
    if (own[it.part]) mb.at(shifted(it.e, it.w), () => own[it.part](mb, p, it, lod));
    else if (lod && it.part === 'door') {
      mb.use('wood_paint', p.look.door);
      mb.at(shifted(it.e, it.w), () => panel(mb, it.s0, it.s1, it.y0, it.y1, 0.02));
    } else if (!lod && it.part === 'shopFront') meshes.push(PARTS.shopFront.build({ ...argsOf(p, it, lod), trade: shopTrade(p, it) }));
    else meshes.push(PARTS[it.part].build(argsOf(p, it, lod)));
  }
  if (!lod) {
    trimFronts(mb, p);
    stepsOf(p, mb);
  }
  if (p.roof) drawRoof(mb, p, lod);
  else court(mb, p);
  return [mb.build(), ...meshes];
}

/** The trade of this shop, matching the board that `signs` may hang over it: shops are counted along the plans of one outline. */
function shopTrade(p, it) {
  const building = p.world.building(p.b.id) ?? p.b;
  const shops = plansOf(p.world, building).flatMap((q) => q.items.filter((v) => v.part === 'shopFront'));
  const k = shops.findIndex((v) => v.seed === it.seed && v.s0 === it.s0 && v.y0 === it.y0 && v.e.i === it.e.i);
  return tradeOf(p.world, building, Math.max(0, k));
}

/** Shade and openings of one height zone of a surface. */
function zoneOf(q, z) {
  const ao = (y) => q.foot + ((q.head - q.foot) * (y - q.y0)) / (q.y1 - q.y0);
  return { fine: true, foot: ao(z.y0), head: ao(z.y1), holes: q.holes.filter((h) => h.y0 < z.y1 - 1e-6 && h.y1 > z.y0 + 1e-6) };
}

/** Walled court: the top of the wall; its faces are ordinary surfaces. */
function court(mb, p) {
  mb.use('laterite');
  mb.cap(p.b.ring, p.b.holes, p.top);
}

// ---- far level --------------------------------------------------------------------------------------------------------

const SLAB = { mat: 'concrete', rgb: [232, 228, 220] };
const SKIN = { window: [88, 94, 98], pane: [98, 100, 100], dark: [96, 86, 77], lateritePlinth: [134, 84, 60] };

/** Massing only: one quad per edge in the mean colour of that facade, roof and stair head. */
function far(p) {
  const mb = new MeshBuilder();
  const sums = p.edges.map(() => ({ area: 0, rgb: [0, 0, 0] }));
  const add = (e, area, rgb) => {
    const s = sums[e.i];
    s.area += area;
    for (let k = 0; k < 3; k++) s.rgb[k] += area * rgb[k];
  };
  const mean = ({ mat, rgb }) => material(mat).color.map((c, k) => (c * rgb[k]) / 255);
  for (const q of p.surfaces) {
    if (q.w !== 0 || !seen(q, 1) || p.edges[q.e.i] !== q.e) continue;
    for (const z of q.zones) add(q.e, (q.s1 - q.s0) * (z.y1 - z.y0), mean({ mat: z.mat, rgb: soiled(p, z.rgb, (Math.max(z.y0, p.street) + z.y1) / 2).map((v) => v * MEAN_TONE) }));
    // What an opening covers no longer shows the wall.
    for (const h of q.holes) cover(h, mean(q.zones.at(-1)));
  }
  function cover(h, under) {
    const area = (h.s1 - h.s0) * (h.y1 - h.y0);
    const rgb = h.part === 'door' ? p.look.door : SKIN[h.part];
    for (let k = 0; k < 3; k++) sums[h.e.i].rgb[k] += area * (rgb[k] - under[k]);
  }
  for (const it of p.items) {
    if (it.part === 'dark') cover(it, mean(p.look.wall));
    else if (it.part === 'lateritePlinth') add(it.e, (it.s1 - it.s0) * (it.y1 - it.y0), SKIN.lateritePlinth);
    else if (it.part === 'shopFront') {
      const area = (it.s1 - it.s0) * (it.y1 - it.y0);
      add(it.e, area * 0.4, mean(it.look.wall));
      add(it.e, area * 0.6, it.look.shutter.map((v) => v * 0.75));
    }
  }
  const lid = p.roof?.kind === 'sloping' ? p.eave : p.top;
  p.edges.forEach((e, i) => {
    if (e.len < 0.05) return;
    const base = facing(p, e) ? p.look.wall : p.sideFinish;
    const m = material(base.mat);
    const s = sums[i];
    const rgb = s.area ? s.rgb.map((v, k) => Math.min(255, Math.max(0, ((v / s.area) * 255 * FAR_SHADE) / Math.max(1, m.color[k])))) : base.rgb;
    mb.use(base.mat, rgb);
    mb.at(e.matrix, () => panel(mb, 0, e.len, p.base, lid, 0));
  });
  if (p.roof?.kind === 'sloping') drawRoof(mb, p, 2);
  else {
    mb.use(p.court ? 'laterite' : 'terrace', p.court ? [255, 255, 255] : [226, 222, 216]);
    mb.cap(p.b.ring, p.b.holes, lid);
  }
  // Slabs and balconies belong to the outline. One face in front will do, with its cheeks where the rail is closed.
  const proud = ({ e, s0, s1, y0, y1 }, out, { mat, rgb }, closed) => {
    mb.use(mat, rgb.map((v) => v * FAR_SHADE));
    mb.at(e.matrix, () => {
      panel(mb, s0, s1, y0, y1, out);
      if (closed) mb.quad([s0, y0, 0], [s0, y0, out], [s0, y1, out], [s0, y1, 0]).quad([s1, y0, out], [s1, y0, 0], [s1, y1, 0], [s1, y1, out]);
    });
  };
  for (const l of p.ledges) if (l.lod && l.out > 0.3) proud(l, l.out, l);
  for (const it of p.items) {
    if (it.part === 'chhajja' && it.lod && it.opt.depth > 0.3) proud(it, it.opt.depth, SLAB);
    if (it.part !== 'balcony') continue;
    const closed = ['solid', 'jali'].includes(it.opt.kind);
    proud(closed ? it : { ...it, y1: it.y0 + 0.14 }, it.opt.depth, it.opt.kind === 'solid' ? p.look.wall : SLAB, closed);
  }
  if (p.roof?.stair) {
    const { ring, top } = p.roof.stair;
    mb.use(p.look.wall.mat, p.look.wall.rgb.map((v) => v * FAR_SHADE));
    mb.prism(ring, lid, top);
  }
  return mb.build();
}
