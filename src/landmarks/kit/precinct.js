// Precinct walls and gate structures. Ring and gates are the owner's data (world.landmarks[key].precinct); nothing here
// knows where a gate is. Heights come from the matching world barrier when there is one, else from the caller (modelled).
import { MeshBuilder, prism, trs } from '../deps.js';
import { lion } from './ornament.js';
import { offsetRing } from './plan.js';
import { addPidha } from './pidha.js';
import { placeColliders, rect } from './site.js';
import { addCompoundWall, addFence } from './walls.js';

const RED = [152, 52, 40];
const OCHRE = [214, 156, 74];
const SILL = 0.3; // floor of the grand gate, two rises of 0.15 m
const TREAD = 0.36;
const EMBLEM = { y0: 3.88, y1: 4.46, width: 1.4 }; // between the red lintel band and the ochre frieze

const extent = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];

/** The world barrier that follows this precinct ring, or null. */
export function barrierOf(world, ring) {
  const e = extent(ring);
  return (world.barriers ?? []).find((k) => k.closed && extent(k.pts).every((v, i) => Math.abs(v - e[i]) < 3)) ?? null;
}

/**
 * Gate structure over an opening. Local frame: the opening is centred on the origin, +z points out of the precinct.
 * grand: tiered gatehouse with lions (the east front of Lingaraj as photographed); otherwise a plain portal.
 * depth: along the passage. The passage is `width` wide and at least 2.6 m high over its whole length. The grand gate has a
 * raised floor reached by two low steps on each side. Its painted emblem is lettering: see signSlots of precinctSite.
 */
export function drawGate(b, { width, depth, grand, detail, seed = 1 }) {
  const pier = grand ? 2.2 : 0.8;
  const clear = grand ? 3.6 : 2.8;
  const eaves = grand ? 5.2 : 3.5;
  const pale = [255, 246, 226];
  const mat = grand ? 'limewash_stone' : 'laterite';
  const tint = grand ? pale : [255, 255, 255];
  const x = width / 2;
  b.use(mat, tint);
  for (const s of [-1, 1]) {
    const [a, c] = s < 0 ? [-x - pier, -x] : [x, x + pier];
    b.box(a, -0.5, -depth / 2, c, eaves, depth / 2, ['bottom', 'top']);
    if (detail < 2 && grand) {
      b.box(a + (s < 0 ? -0.08 : 0.01), 0, -depth / 2 - 0.08, c + (s < 0 ? -0.01 : 0.08), 0.5, depth / 2 + 0.08, ['bottom']);
    }
  }
  b.box(-x, clear, -depth / 2, x, eaves, depth / 2, ['top', 'east', 'west']);
  // Soffit slab: closes the roof from below for people in the passage.
  b.box(-x - pier - 0.3, eaves - 0.12, -depth / 2 - 0.3, x + pier + 0.3, eaves + 0.02, depth / 2 + 0.3);
  const roof = grand ? { height: 5.4, tiers: [3, 2], badaRatio: 0.12 } : { height: 1.3, tiers: [2], badaRatio: 0.15, finial: 'none', top: 0.5 };
  b.at(trs(0, eaves, 0), () => addPidha(b, { width: width + 2 * pier + 0.3, depth: depth + 0.3, ratha: 1, mundis: false, material: mat, tint, seed, band: mat, detail: Math.max(1, detail), ...roof }));
  if (grand) {
    b.use('stone_paving').box(-x, -0.4, -depth / 2, x, SILL, depth / 2, ['bottom', 'east', 'west']);
    for (const s of [-1, 1]) {
      const [z0, z1] = s < 0 ? [-depth / 2 - TREAD, -depth / 2] : [depth / 2, depth / 2 + TREAD];
      b.box(-x, -0.4, z0, x, SILL / 2, z1, ['bottom']);
    }
  }
  if (grand && detail < 2) {
    paintedFront(b, { x, pier, clear, eaves, depth, detail });
    for (const s of [-1, 1]) {
      const lx = s * (x + 0.7);
      const z = depth / 2 + 0.62;
      b.use(mat, tint).box(lx - 0.5, -0.5, z - 0.55, lx + 0.5, 0.9, z + 0.6, ['bottom']);
      if (detail === 0) b.use('plaster_paint', RED).box(lx - 0.54, 0.74, z - 0.59, lx + 0.54, 0.84, z + 0.64);
      const paint = {
        coat: () => b.use('plaster_paint', [224, 170, 62]),
        mane: () => b.use('plaster_paint', [186, 104, 40]),
        white: () => b.use('plaster_paint', [240, 236, 224]),
        dark: () => b.use('plaster_paint', [44, 26, 22]),
      };
      b.at(trs(lx, 0.9, z - 0.02), () => lion(b, 1.4, { quality: detail ? 0 : 2, paint }));
    }
  }
}

/** Painted bands and panels on both fronts of the gatehouse. Photographs show a painted front; this scheme is modelled. */
function paintedFront(b, { x, pier, clear, eaves, depth, detail }) {
  for (const s of [-1, 1]) {
    b.at(trs(0, 0, 0, s > 0 ? 0 : Math.PI), () => {
      const z = depth / 2;
      const strip = (x0, y0, x1, y1, out, rgb) => b.use('plaster_paint', rgb).box(x0, y0, z, x1, y1, z + out, ['north']);
      strip(-x - 0.24, clear, x + 0.24, clear + 0.24, 0.06, RED);
      for (const k of [-1, 1]) strip(k < 0 ? -x - 0.24 : x, 0.5, k < 0 ? -x : x + 0.24, clear, 0.06, RED);
      strip(-x - pier, eaves - 0.62, x + pier, eaves - 0.3, 0.05, OCHRE);
      if (detail) return;
      strip(-x - pier, eaves - 0.3, x + pier, eaves - 0.22, 0.08, RED);
      strip(-x - pier, eaves - 0.7, x + pier, eaves - 0.62, 0.08, RED);
      // A framed blind panel on each pier, and small pilasters at the outer corners.
      for (const k of [-1, 1]) {
        const c = k * (x + 0.24 + (pier - 0.24) / 2);
        strip(c - 0.62, 2.55, c + 0.62, 4.15, 0.05, OCHRE);
        strip(c - 0.5, 2.67, c + 0.5, 4.03, 0.065, [250, 240, 218]);
        strip(k < 0 ? -x - pier : x + pier - 0.16, 0.5, k < 0 ? -x - pier + 0.16 : x + pier, eaves - 0.7, 0.05, [250, 240, 218]);
      }
    });
  }
}

export function gateSolids({ width, depth, grand }) {
  const pier = grand ? 2.2 : 0.8;
  const x = width / 2;
  const tag = 'precinct:gate';
  const out = [];
  for (const s of [-1, 1]) {
    out.push(prism(s < 0 ? rect(-x - pier, -depth / 2, -x, depth / 2) : rect(x, -depth / 2, x + pier, depth / 2), -0.5, grand ? 10.4 : 4.7, tag));
    if (grand) out.push(prism(rect(s * (x + 0.7) - 0.5, depth / 2 + 0.07, s * (x + 0.7) + 0.5, depth / 2 + 1.22), -0.5, 2.3, tag));
  }
  if (grand) {
    out.push(prism(rect(-x, -depth / 2, x, depth / 2), -0.5, SILL, tag, true));
    out.push(prism(rect(-x, -depth / 2 - TREAD, x, depth / 2 + TREAD), -0.5, SILL / 2, tag, true));
  }
  out.push(prism(rect(-x, -depth / 2, x, depth / 2), grand ? 3.6 : 2.8, grand ? 10.4 : 4.7, tag));
  return out;
}

/** The gate the temple faces, if any gate looks that way. */
export function mainGate(gates, axisDeg) {
  const r = (axisDeg * Math.PI) / 180;
  const score = (g) => g.outDir[0] * Math.sin(r) - g.outDir[1] * Math.cos(r);
  const best = [...gates].sort((a, c) => score(c) - score(a))[0];
  return best && score(best) > 0.7 ? best : null;
}

/** Site for the wall of one precinct. spec: { height, thickness, coping, material, tint, grandGate, portals }. */
export function precinctSite({ landmark, bounds, spec }) {
  const plan = (world) => {
    const lm = world.landmarks?.[landmark];
    if (!lm?.precinct) return null;
    const known = barrierOf(world, lm.precinct.ring);
    const fence = known?.kind === 'fence' || known?.kind === 'railing';
    const thickness = known?.thickness || spec.thickness;
    const height = known?.height || spec.height;
    const ground = (x, z) => world.terrainAt(x, z);
    const main = spec.grandGate ? mainGate(lm.precinct.gates, lm.axisDeg) : null;
    const gates = lm.precinct.gates.map((g) => ({
      ...g,
      grand: g === main,
      depth: g === main ? thickness + 3 : thickness + 0.3,
      // The mapped ring is taken as the outer face; the structure is centred on the wall.
      p: { x: g.at[0] - g.outDir[0] * (thickness / 2), z: g.at[1] - g.outDir[1] * (thickness / 2), y: ground(...g.at), yaw: Math.atan2(g.outDir[0], g.outDir[1]) },
    }));
    // A gate structure brings its own piers, so the laterite stops inside them instead of showing in the passage.
    const wallGates = gates.map((g) => ({ at: g.at, width: g.width + (g.grand || spec.portals ? 0.6 : 0) }));
    const wall = { pts: offsetRing(lm.precinct.ring, -thickness / 2), closed: true, height, thickness, coping: spec.coping, material: spec.material, tint: spec.tint, gates: wallGates, y: ground, tag: `${landmark}:wall` };
    return { wall, gates, enclose: fence ? addFence : addCompoundWall };
  };
  return {
    key: `${landmark}:wall`,
    landmark,
    bounds,
    lods: [150, 450, Infinity].map((maxDist, detail) => ({
      maxDist,
      build: (world) => {
        const p = plan(world);
        if (!p) return [];
        const b = new MeshBuilder();
        p.enclose(b, { ...p.wall, detail });
        for (const g of p.gates) if (g.grand || spec.portals) b.at(trs(g.p.x, g.p.y, g.p.z, g.p.yaw), () => drawGate(b, { ...g, detail }));
        return [b.build()];
      },
    })),
    /**
     * Free plain surface over the passage of the grand gate, facing out, for the painted emblem (F-LING-012). Same fields as the
     * building slots of contract section 5. The place is modelled; whoever does lettering decides what goes on it, if anything.
     */
    signSlots: (world) => (plan(world)?.gates ?? []).filter((g) => g.grand).map((g) => {
      const out = g.depth / 2 + 0.015;
      return {
        id: `${landmark}:gate:${g.id}:emblem`, kind: 'board', landmark,
        center: [g.p.x + g.outDir[0] * out, g.p.y + (EMBLEM.y0 + EMBLEM.y1) / 2, g.p.z + g.outDir[1] * out],
        normal: [g.outDir[0], 0, g.outDir[1]], width: EMBLEM.width, height: EMBLEM.y1 - EMBLEM.y0,
      };
    }),
    colliders: (world) => {
      const p = plan(world);
      if (!p) return [];
      return [...p.enclose(new MeshBuilder(), { ...p.wall, detail: 2 }), ...p.gates.flatMap((g) => (g.grand || spec.portals ? placeColliders(gateSolids(g), g.p) : []))];
    },
  };
}
