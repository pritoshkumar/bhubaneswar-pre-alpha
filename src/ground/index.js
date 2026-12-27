// Streets, lanes, courts and yards: what people walk and ride on. Contract section 5.
import { layYards } from './aprons.js';
import { barrierColliders, layBarriers, noticeSlots, throughGates } from './barriers.js';
import { layEdges, planDrains, planFrays } from './edges.js';
import { drawnGround } from './island_mask.js';
import { Joins } from './joins.js';
import { landIn, Outlines, WHOLE } from './land.js';
import { humpColliders, layMarks, puddlesOf } from './marks.js';
import { openingsNear } from './openings.js';
import { layTracks } from './parking.js';
import { FAR, layPaving } from './paving.js';
import { archetypes, Scatter } from './scatter.js';
import { makeShelter } from './shelter.js';
import { Sheet } from './sheet.js';
import { laySoil } from './soil.js';
import { makeStreetField, streetsOf } from './streets.js';
import { layWater, waterColliders } from './water.js';
import { CHUNK } from '../world/world.js';

const FAR_FROM_STREETS = { out: 99, f: null, s: 0, d: 0 };
const OUT_THERE = { open: () => 0.85, roofed: () => false };
const SHORE = [0.025, 0.1, 0.6]; // metres a shore line may be off at each level; the data have notches of a centimetre or two

const NARROW = new Set(['stream', 'drain', 'canal']);
const watersIn = (world, cx, cz) => world.query('water', cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK);

/** Shape of the land of a chunk and its nearest streets. drawn: for the picture, not for what is solid. */
function siteOf(world, cx, cz, lod, drawn = false) {
  const mapped = world.inChunk('ground', cx, cz);
  const all = drawn ? drawnGround(world, mapped) : mapped;
  const polygons = all.filter((g) => g.kind !== 'bank');
  const banks = all.filter((g) => g.kind === 'bank'); // drawn with their tank
  // From beyond 450 m a ditch is less than a pixel; the soil runs on over it.
  const waters = lod === 2 ? watersIn(world, cx, cz) : [];
  const closed = lod === 2 && !banks.length && waters.every((w) => NARROW.has(w.kind));
  return {
    world, cx, cz, polygons,
    land: closed ? WHOLE : landIn(polygons, banks, SHORE[lod]),
    covered: closed ? waters : [], // ditches that this chunk passes over although its neighbour may show them
    field: lod === 2 ? () => FAR_FROM_STREETS : makeStreetField(world, cx, cz),
  };
}

function contextOf(world, cx, cz, lod) {
  const site = siteOf(world, cx, cz, lod, true);
  if (lod === 0) site.polygons = throughGates(world, site.polygons);
  const outlines = new Outlines(site.polygons);
  return {
    ...site,
    streets: streetsOf(world),
    outlines,
    joins: lod === 0 ? new Joins({ ...site, outlines }) : null,
    ...(lod === 2 ? OUT_THERE : makeShelter(world, cx, cz)),
    openings: lod === 0 ? openingsNear(world, cx, cz) : [],
    slots: [], // what is cut out of the soil
    tops: new Map(), // street polygon -> range of its triangles in the sheet
  };
}

/** Soil, banks and water of a chunk: { sheet, water, wet }, water = its meshes, wet = their triangles. */
function layLand(ctx, lod) {
  const { world, cx, cz } = ctx;
  // Two kinds of soil are enough from far away, and one where the shore of a chunk takes too many triangles.
  for (let soils = lod === 2 ? 2 : undefined; ; soils--) {
    const sheet = new Sheet(world, cx, cz);
    laySoil(ctx, sheet, lod, soils);
    ctx.soil = [0, sheet.t]; // its triangles in the sheet
    const water = layWater(ctx, sheet, lod);
    const wet = water.reduce((n, m) => n + m.indices.length / 3, 0);
    if (lod < 2 || soils === 1 || sheet.t / 3 + wet <= FAR[lod].limit) return { sheet, water, wet };
  }
}

export function chunkMeshes(world, cx, cz, lod = 0) {
  const ctx = contextOf(world, cx, cz, lod);
  if (lod === 0) {
    planDrains(ctx);
    planFrays(ctx);
  }
  const { sheet, water, wet } = layLand(ctx, lod);
  const scatter = new Scatter();
  layBarriers(ctx, sheet, scatter, lod);
  layPaving(ctx, sheet, lod, wet);
  if (lod === 0) {
    layEdges(ctx, sheet, scatter);
    layYards(ctx, sheet, scatter);
    layMarks(ctx, sheet, scatter);
    layTracks(ctx, sheet);
  }
  return { meshes: [...(sheet.n ? [sheet.build()] : []), ...water], instances: scatter.build() };
}

export const chunkColliders = (world, cx, cz) => [
  ...humpColliders(world, streetsOf(world), cx, cz),
  ...(watersIn(world, cx, cz).some((w) => !w.landmark) ? waterColliders(siteOf(world, cx, cz, 0)) : []),
  ...barrierColliders(world, cx, cz),
];

/** Low spots of the paving that rain can fill: [{ x, z, y, depth, ring }]. y = height of the full puddle's surface. */
export const puddles = (world, cx, cz) => puddlesOf(contextOf(world, cx, cz, 1), new Sheet(world, cx, cz));

export { archetypes, noticeSlots };
