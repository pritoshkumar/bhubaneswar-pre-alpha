// Read-only view of data/world/*.json with spatial lookups. Same code in the browser, in workers and in Node tests.
import { bbox, centroid, closestOnSegment, contains, containsWithHoles } from '../shared/poly.js';

export const CHUNK = 64; // metres; chunk (cx, cz) covers [cx*64, (cx+1)*64) x [cz*64, (cz+1)*64)

export const LAYERS = ['meta', 'terrain', 'streets', 'ground', 'buildings', 'water', 'green', 'barriers', 'pois', 'landmarks', 'zones'];

/**
 * Height of each ground kind above the bare terrain, metres. Visual ground and physics both use this table,
 * so what you see is what you stand on. Kinds nobody paves are 'yard' and 'verge'.
 */
export const GROUND = Object.freeze({
  carriageway: { level: 0.04, walk: true, drive: true },
  lane: { level: 0.03, walk: true, drive: true },
  junction: { level: 0.04, walk: true, drive: true },
  service: { level: 0.03, walk: true, drive: true },
  path: { level: 0.02, walk: true, drive: false },
  footpath: { level: 0.16, walk: true, drive: false },
  plaza: { level: 0.05, walk: true, drive: false },
  precinct: { level: 0.05, walk: true, drive: false },
  verge: { level: 0, walk: true, drive: true },
  yard: { level: 0, walk: true, drive: false },
  grass: { level: 0.01, walk: true, drive: false },
  garden: { level: 0.01, walk: true, drive: false },
  bank: { level: 0, walk: true, drive: false },
});

const FLOORS = new Set(['concrete', 'stone_paving', 'paver_block']);
/** Is this a yard whose owner has laid a floor? It is at the height of the soil, not a step above it. */
export const isPavedYard = (g) => g?.kind === 'yard' && FLOORS.has(g.mat);

export const chunkOf = (x, z) => [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
export const chunkKey = (cx, cz) => `${cx},${cz}`;
export const chunkBounds = (cx, cz) => ({ minX: cx * CHUNK, minZ: cz * CHUNK, maxX: (cx + 1) * CHUNK, maxZ: (cz + 1) * CHUNK });

const cellKey = (cx, cz) => (cx + 32768) * 65536 + cz + 32768;

/** Items by bounding box in chunk-sized cells. Answers come in the order of the cells and, within a cell, of the items. */
class Grid {
  constructor(items, boundsOf) {
    this.items = items;
    this.cells = new Map();
    this.bounds = items.map(boundsOf);
    this.seen = new Uint32Array(items.length); // number of the last query that met the item
    this.queries = 0;
    this.bounds.forEach((b, i) => {
      const [x0, z0] = chunkOf(b.minX, b.minZ);
      const [x1, z1] = chunkOf(b.maxX, b.maxZ);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = cellKey(cx, cz);
          const cell = this.cells.get(k);
          if (cell) cell.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }

  query(minX, minZ, maxX, maxZ) {
    const x1 = Math.floor(maxX / CHUNK);
    const z0 = Math.floor(minZ / CHUNK);
    const z1 = Math.floor(maxZ / CHUNK);
    const { items, bounds, cells, seen } = this;
    const now = ++this.queries;
    const out = [];
    for (let cx = Math.floor(minX / CHUNK); cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const cell = cells.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const i of cell) {
          if (seen[i] === now) continue;
          seen[i] = now;
          const b = bounds[i];
          if (b.minX <= maxX && b.maxX >= minX && b.minZ <= maxZ && b.maxZ >= minZ) out.push(items[i]);
        }
      }
    }
    return out;
  }
}

const SQUARE = 4; // metres

/** No side of the ring comes near the box: then the whole box is inside or outside. */
function clearOf(ring, x0, z0, x1, z1) {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (az < z0 && bz < z0) || (az > z1 && bz > z1)) continue;
    const side = (x, z) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
    const [p, q, r, s] = [side(x0, z0), side(x1, z0), side(x1, z1), side(x0, z1)];
    if (!((p > 0 && q > 0 && r > 0 && s > 0) || (p < 0 && q < 0 && r < 0 && s < 0))) return false;
  }
  return true;
}

/** Which ground polygon lies on top at a point. Every square remembers its few candidates, highest first, once somebody has asked there. */
function makeGroundLookup(items, grid, bounds) {
  const nx = Math.ceil((bounds.maxX - bounds.minX) / SQUARE);
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / SQUARE);
  const squares = new Array(nx * nz).fill(null);
  const levelOf = (g) => g.level ?? GROUND[g.kind].level;
  const order = new Map(items.map((g, i) => [g, i]));
  const highestFirst = (a, b) => b.level - a.level || order.get(a.item) - order.get(b.item);
  const candidates = (x0, z0, x1, z1) => {
    const list = [];
    for (const item of grid.query(x0, z0, x1, z1)) {
      const full = clearOf(item.outer, x0, z0, x1, z1) && (item.holes ?? []).every((h) => clearOf(h, x0, z0, x1, z1));
      if (full && !containsWithHoles(item.outer, item.holes, (x0 + x1) / 2, (z0 + z1) / 2)) continue;
      list.push({ item, level: levelOf(item), full });
    }
    list.sort(highestFirst);
    const covered = list.findIndex((c) => c.full);
    return covered < 0 ? list : list.slice(0, covered + 1);
  };
  return (x, z) => {
    const i = Math.floor((x - bounds.minX) / SQUARE);
    const j = Math.floor((z - bounds.minZ) / SQUARE);
    let list;
    if (i >= 0 && j >= 0 && i < nx && j < nz) {
      const [x0, z0] = [bounds.minX + i * SQUARE, bounds.minZ + j * SQUARE];
      list = squares[j * nx + i] ??= candidates(x0 - 1e-6, z0 - 1e-6, x0 + SQUARE + 1e-6, z0 + SQUARE + 1e-6);
    } else list = candidates(x, z, x, z);
    for (const c of list) if (c.full || containsWithHoles(c.item.outer, c.item.holes, x, z)) return c;
    return null;
  };
}

/** Triangulated height grid: each cell is split along the diagonal (i, j) - (i+1, j+1), so heights are piecewise linear. */
function makeTerrain(t) {
  const { x0, z0, step, nx, nz, h } = t;
  return (x, z) => {
    const fx = Math.min(nx - 1.000001, Math.max(0, (x - x0) / step));
    const fz = Math.min(nz - 1.000001, Math.max(0, (z - z0) / step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const a = h[j * nx + i];
    const b = h[j * nx + i + 1];
    const c = h[(j + 1) * nx + i];
    const d = h[(j + 1) * nx + i + 1];
    return u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  };
}

export function createWorld(raw) {
  const terrainAt = makeTerrain(raw.terrain);
  const { nodes, edges } = raw.streets;
  const segments = edges.flatMap((e) => e.pts.slice(1).map((b, i) => ({ edge: e, i, a: e.pts[i], b })));
  const grids = {
    segments: new Grid(segments, ({ a, b }) => bbox([a, b])),
    ground: new Grid(raw.ground, (g) => bbox(g.outer)),
    buildings: new Grid(raw.buildings, (b) => bbox(b.ring)),
    water: new Grid(raw.water, (w) => bbox(w.outer)),
    green: new Grid(raw.green.areas, (g) => bbox(g.outer)),
    trees: new Grid(raw.green.trees, (t) => ({ minX: t.x, maxX: t.x, minZ: t.z, maxZ: t.z })),
    barriers: new Grid(raw.barriers, (b) => bbox(b.pts)),
    pois: new Grid(raw.pois, (p) => ({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z })),
    zones: new Grid(raw.zones, (z) => bbox(z.ring)),
  };
  const anchors = {
    buildings: (b) => centroid(b.ring),
    trees: (t) => [t.x, t.z],
    pois: (p) => [p.x, p.z],
    ground: (g) => {
      const b = bbox(g.outer);
      return [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
    },
  };
  const home = {};
  for (const [layer, anchor] of Object.entries(anchors)) {
    home[layer] = new Map();
    for (const item of grids[layer].items) {
      const k = chunkKey(...chunkOf(...anchor(item)));
      if (!home[layer].has(k)) home[layer].set(k, []);
      home[layer].get(k).push(item);
    }
  }
  const incident = nodes.map(() => []);
  for (const e of edges) {
    incident[e.a].push(e);
    if (e.b !== e.a) incident[e.b].push(e);
  }
  const buildingById = new Map(raw.buildings.map((b) => [b.id, b]));

  const topGround = makeGroundLookup(raw.ground, grids.ground, raw.meta.bounds);

  const world = {
    meta: raw.meta,
    streets: raw.streets,
    buildings: raw.buildings,
    ground: raw.ground,
    water: raw.water,
    green: raw.green,
    barriers: raw.barriers,
    pois: raw.pois,
    landmarks: raw.landmarks,
    zones: raw.zones,
    terrain: raw.terrain,

    /** Bare terrain height. */
    terrainAt,

    building: (id) => buildingById.get(id),

    /** Street edges that meet at node index n. */
    edgesAt: (n) => incident[n],

    /** Items of 'buildings' | 'trees' | 'pois' | 'ground' that belong to this chunk (each belongs to exactly one). */
    inChunk: (layer, cx, cz) => home[layer].get(chunkKey(cx, cz)) ?? [],

    /** Items of any layer whose bounding box touches the rectangle. */
    query: (layer, minX, minZ, maxX, maxZ) => grids[layer].query(minX, minZ, maxX, maxZ),

    /** All chunk coordinates inside the world bounds. */
    chunks() {
      const { minX, minZ, maxX, maxZ } = raw.meta.bounds;
      const [x0, z0] = chunkOf(minX, minZ);
      const [x1, z1] = chunkOf(maxX - 1e-6, maxZ - 1e-6);
      const out = [];
      for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) out.push([cx, cz]);
      return out;
    },

    /** Ground polygon under a point: { kind, mat, y, item }. Outside every polygon it is bare earth ('yard'). */
    groundAt(x, z) {
      const base = terrainAt(x, z);
      const top = topGround(x, z);
      if (!top) return { kind: 'yard', mat: 'earth', y: base, item: null };
      return { kind: top.item.kind, mat: top.item.mat, y: base + top.level, item: top.item };
    },

    /** Water body at a point, or null. */
    waterAt(x, z) {
      return grids.water.query(x, z, x, z).find((w) => containsWithHoles(w.outer, w.holes, x, z)) ?? null;
    },

    /** Access zones that contain the point (temple precincts, no-motor areas...). */
    zonesAt(x, z) {
      return grids.zones.query(x, z, x, z).filter((q) => contains(q.ring, x, z));
    },

    /** Inside the playable coverage polygon? */
    inCoverage: (x, z) => contains(raw.meta.coverage, x, z),

    /** Nearest street centre line: { edge, i, t, x, z, d } or null. filter(edge) can restrict classes or modes. */
    nearestStreet(x, z, { maxDist = 60, filter } = {}) {
      // Usually there is one close by: look near first, farther only when nothing turned up.
      for (let reach = Math.min(12, maxDist); ; reach = Math.min(maxDist, reach * 3)) {
        let best = null;
        for (const s of grids.segments.query(x - reach, z - reach, x + reach, z + reach)) {
          if (filter && !filter(s.edge)) continue;
          const c = closestOnSegment(x, z, s.a, s.b);
          if (c.d <= reach && (!best || c.d < best.d)) best = { edge: s.edge, i: s.i, ...c };
        }
        if (best || reach >= maxDist) return best;
      }
    },
  };
  return world;
}

/** Browser and worker loader. */
export async function fetchWorld(base = new URL('../../data/world/', import.meta.url).href) {
  const parts = await Promise.all(
    LAYERS.map(async (name) => {
      const res = await fetch(`${base}${name}.json`);
      if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`);
      return [name, await res.json()];
    }),
  );
  return createWorld(Object.fromEntries(parts));
}
