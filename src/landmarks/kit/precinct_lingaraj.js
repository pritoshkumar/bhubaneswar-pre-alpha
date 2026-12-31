// Precinct walls and gate structures. Ring and gates are the owner's data (world.landmarks[key].precinct); nothing here
// knows where a gate is. Heights come from the matching world barrier when there is one, else from the caller (modelled).
import { MeshBuilder, prism, trs } from '../deps.js';
import { leftGuardian, rightGuardian } from './guardian.mjs';
import { offsetRing } from './plan.js';
import { addPidha } from './pidha.js';
import { placeColliders, rect } from './site.js';
import { addCompoundWall, addFence } from './walls.js';

const RED = [152, 52, 40];
const OCHRE = [214, 156, 74];
const BRICK = [167, 99, 73];
const RIB = [192, 127, 92];
const GREEN = [67, 133, 100];
const BLUE = [57, 102, 149];
const TURQUOISE = [54, 153, 159];
const YELLOW = [230, 181, 87];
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
  b.use(grand ? 'laterite' : mat, grand ? BRICK : tint);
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
  const roof = grand ? { height: 5.4, tiers: [4, 3], badaRatio: 0.10 } : { height: 1.3, tiers: [2], badaRatio: 0.15, finial: 'none', top: 0.5 };
  b.at(trs(0, eaves, 0), () => addPidha(b, { width: width + 2 * pier + (grand ? 0.28 : 0.3), depth: depth + 0.3, ratha: 1, mundis: false, material: mat, tint, seed, band: mat, detail: Math.max(1, detail), ...roof }));
  if (grand && detail < 2) gateBodyRelief(b, { x, pier, depth, eaves, detail });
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
      b.at(trs(lx, 0.9, z - 0.02), () => (s < 0 ? leftGuardian : rightGuardian)(b, 1.4, { quality: detail ? 0 : 2, paint }));
    }
  }
}

/**
 * Surface relief within the original pier/roof envelope. The dark horizontal courses
 * and short eave brackets follow the photographed gate's visual language; spacing
 * and ornament are modelled, not a measured survey.
 */
function gateBodyRelief(b, { x, pier, depth, eaves, detail }) {
  const courses = detail === 0 ? 10 : 5;
  for (const side of [-1, 1]) b.at(trs(0, 0, 0, side > 0 ? 0 : Math.PI), () => {
    const z = depth / 2;
    for (const k of [-1, 1]) {
      const a = k < 0 ? -x - pier + 0.08 : x + 0.44;
      const c = k < 0 ? -x - 0.44 : x + pier - 0.08;
      for (let i = 0; i < courses; i++) {
        const y = 0.68 + i * (3.96 / courses);
        b.use('laterite', i % 2 ? BRICK : RIB).box(a, y, z, c, y + 0.065, z + 0.045, ['north']);
      }
    }
    const brackets = detail === 0 ? 12 : 8;
    const half = x + pier - 0.36;
    for (let i = 0; i < brackets; i++) {
      const cx = -half + (2 * half * (i + 0.5)) / brackets;
      b.use('limewash_stone', [245, 232, 212]).box(cx - 0.13, eaves + 0.18, z + 0.03, cx + 0.13, eaves + 0.48, z + 0.28);
    }
  });
}

/** Abstract layered painted molding on the two faces; no deity art or lettering is copied. */
function paintedFront(b, { x, pier, clear, eaves, depth, detail }) {
  for (const side of [-1, 1]) b.at(trs(0, 0, 0, side > 0 ? 0 : Math.PI), () => {
    const z = depth / 2;
    const strip = (x0, y0, x1, y1, out, rgb) => b.use('plaster_paint', rgb).box(x0, y0, z, x1, y1, z + out, ['north']);
    const face = [246, 229, 204];
    // A light inset remains around the rectangular opening; the outer shoulders show their dark courses.
    for (const k of [-1, 1]) {
      const a = k < 0 ? -x - 0.42 : x;
      const c = k < 0 ? -x : x + 0.42;
      strip(a, 0.5, c, eaves - 0.72, 0.045, face);
      strip(a, 0.5, c, clear, 0.065, TURQUOISE);
      strip(k < 0 ? -x - 0.32 : x + 0.22, 0.5, k < 0 ? -x - 0.22 : x + 0.32, clear, 0.078, RED);
      strip(k < 0 ? -x - 0.12 : x, 0.5, k < 0 ? -x : x + 0.12, clear, 0.087, YELLOW);
    }
    strip(-x - 0.42, clear, x + 0.42, EMBLEM.y0, 0.045, face);
    strip(-x - 0.42, EMBLEM.y0, -EMBLEM.width / 2, EMBLEM.y1, 0.045, face);
    strip(EMBLEM.width / 2, EMBLEM.y0, x + 0.42, EMBLEM.y1, 0.045, face);
    strip(-x - 0.42, EMBLEM.y1, x + 0.42, eaves - 0.72, 0.045, face);
    strip(-x - 0.42, clear, x + 0.42, clear + 0.10, 0.07, RED);
    strip(-x - 0.42, clear + 0.12, x + 0.42, clear + 0.18, 0.075, TURQUOISE);
    // Keep the existing central sign-slot rectangle free of ornament.
    strip(-x - pier, eaves - 0.72, x + pier, eaves - 0.62, 0.055, RED);
    strip(-x - pier, eaves - 0.55, x + pier, eaves - 0.45, 0.055, OCHRE);
    strip(-x - pier, eaves - 0.31, x + pier, eaves - 0.24, 0.055, [113, 66, 53]);
    for (const k of [-1, 1]) {
      const c = k * (x + 0.42 + (pier - 0.42) / 2);
      strip(c - 0.67, 2.42, c + 0.67, 4.22, 0.055, OCHRE);
      strip(c - 0.57, 2.52, c + 0.57, 4.12, 0.069, TURQUOISE);
      strip(c - 0.48, 2.61, c + 0.48, 4.03, 0.079, face);
      strip(c - 0.48, 3.78, c + 0.48, 3.88, 0.09, GREEN);
      strip(c - 0.48, 2.71, c + 0.48, 2.81, 0.09, RED);
      for (let i = 0; i < (detail === 0 ? 5 : 3); i++) {
        const y = 2.95 + i * (detail === 0 ? 0.15 : 0.27);
        const color = [BLUE, GREEN, RED, YELLOW, TURQUOISE][i];
        strip(c - 0.33, y, c + 0.33, y + 0.065, 0.092, color);
      }
      strip(k < 0 ? -x - pier : x + pier - 0.13, 0.5, k < 0 ? -x - pier + 0.13 : x + pier, eaves - 0.72, 0.055, OCHRE);
    }
  });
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
