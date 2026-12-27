// Street coordinates: s = metres along the mapped centre line, d = metres to the LEFT of it. Everything that belongs to a street
// (wear, dust, joints, drains, paint) is planned in (s, d), so it follows bends and does not change where a chunk ends.
import { CHUNK } from '../world/world.js';
import { bbox } from '../shared/poly.js';
import { hash32, Rng } from '../shared/rng.js';

const MAX_SHEAR = 1.6; // tan(turn / 2) of the sharpest mitre
const CELL = 4; // metres, lookup grid of the street field
const FIELD_PAD = 8; // metres around the chunk in which the field is valid

export const smooth = (a, b, x) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

const cache = new WeakMap();

/** Street frames of a world, built once and shared by all chunks. */
export function streetsOf(world) {
  let s = cache.get(world);
  if (!s) cache.set(world, (s = build(world)));
  return s;
}

const isFootWay = (e) => e.cls === 'footway' || e.cls === 'path' || e.cls === 'steps' || e.cls === 'pedestrian';

function build(world) {
  const { edges, nodes } = world.streets;
  const frames = edges.map(makeFrame);
  const byChunk = new Map();
  for (const f of frames) {
    const b = bbox(f.pts);
    const pad = f.hw + Math.max(f.left, f.right) + 4;
    for (let cx = Math.floor((b.minX - pad) / CHUNK); cx <= Math.floor((b.maxX + pad) / CHUNK); cx++) {
      for (let cz = Math.floor((b.minZ - pad) / CHUNK); cz <= Math.floor((b.maxZ + pad) / CHUNK); cz++) {
        const k = `${cx},${cz}`;
        if (!byChunk.has(k)) byChunk.set(k, []);
        byChunk.get(k).push(f);
      }
    }
  }
  const nodeChunk = new Map();
  nodes.forEach((p, i) => {
    const k = `${Math.floor(p[0] / CHUNK)},${Math.floor(p[1] / CHUNK)}`;
    if (!nodeChunk.has(k)) nodeChunk.set(k, []);
    nodeChunk.get(k).push(i);
  });
  const arms = (n) => world.edgesAt(n).filter((e) => !isFootWay(e));
  for (const f of frames) {
    f.style = styleOf(f.edge);
    f.drains = drainsOf(world, f, inOldCore(world, f));
    f.clear = [clearance(arms, f, 0), clearance(arms, f, 1)];
  }
  return {
    frames,
    /** Frames whose street, footpath or verge reaches into the chunk. */
    near: (cx, cz) => byChunk.get(`${cx},${cz}`) ?? [],
    nodesIn: (cx, cz) => nodeChunk.get(`${cx},${cz}`) ?? [],
    arms,
  };
}

const CORE = 460; // metres around the middle between Lingaraj and the tank: the oldest streets

/** Is the middle of the street in the oldest part of the town? */
function inOldCore(world, f) {
  const [a, b] = [world.landmarks.lingaraj?.anchor, world.landmarks.bindusagar?.anchor];
  if (!a || !b) return false;
  const p = f.at(f.length / 2);
  return Math.hypot(p.x - (a[0] + b[0]) / 2, p.z - (a[1] + b[1]) / 2) < CORE;
}

/** On which sides an open drain runs along the street. MODELLED, one draw per OSM way: { 1: left, -1: right }. */
function drainsOf(world, f, core) {
  const e = f.edge;
  const fits = !f.foot && e.width < 6.5 && (e.surface === 'concrete' || e.surface === 'asphalt') && ['residential', 'living_street', 'service', 'unclassified'].includes(e.cls);
  // Beside a tank the rain runs off over the bank.
  const byTank = (side) => [0.2, 0.5, 0.8].some((t) => {
    const p = f.at(f.length * t, side * (f.hw + 1.4));
    return world.groundAt(p.x, p.z).kind === 'bank';
  });
  const draw = (side) => fits && !(side > 0 ? f.left : f.right) && hash32(e.way || e.id, side, 'has-drain') % 100 < (core ? 72 : 44) && !byTank(side);
  return { 1: draw(1), '-1': draw(-1) };
}

/** Metres from an end of the street that belong to a junction (0 where the street simply goes on under another id). */
function clearance(arms, f, end) {
  const others = arms(end ? f.edge.b : f.edge.a).filter((e) => e !== f.edge);
  if (others.length < 2) return 0;
  return Math.min(f.length / 2, Math.max(...others.map((e) => e.width / 2)) + 1);
}

function makeFrame(edge) {
  const pts = [edge.pts[0]];
  for (let i = 1; i < edge.pts.length; i++) {
    const p = edge.pts[i];
    const q = pts[pts.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.08) pts.push(p);
  }
  if (pts.length < 2) pts.push([edge.pts.at(-1)[0] + 0.05, edge.pts.at(-1)[1]]);
  const segs = [];
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const dx = pts[i + 1][0] - ax;
    const dz = pts[i + 1][1] - az;
    const len = Math.hypot(dx, dz);
    const tx = dx / len;
    const tz = dz / len;
    segs.push({ i, ax, az, tx, tz, nx: tz, nz: -tx, len, s0: s, shear0: 0, shear1: 0 });
    s += len;
  }
  for (let i = 0; i + 1 < segs.length; i++) {
    const a = segs[i];
    const b = segs[i + 1];
    const cos = a.tx * b.tx + a.tz * b.tz;
    const sin = a.nx * b.tx + a.nz * b.tz; // > 0: the street turns left
    const shear = Math.max(-MAX_SHEAR, Math.min(MAX_SHEAR, sin / Math.max(0.02, 1 + cos)));
    a.shear1 = -shear;
    b.shear0 = shear;
  }
  const f = { edge, pts, segs, length: s, hw: edge.width / 2, left: edge.footpath?.left ?? 0, right: edge.footpath?.right ?? 0, foot: isFootWay(edge) };
  f.at = (at, d = 0) => pointAt(f, at, d);
  f.locate = (x, z) => locate(f, x, z);
  return f;
}

export function segAt(f, s) {
  let lo = 0;
  let hi = f.segs.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (f.segs[m].s0 <= s) lo = m;
    else hi = m - 1;
  }
  return f.segs[lo];
}

/** Plan point and direction at (s, d); beyond the ends the street is continued straight. */
function pointAt(f, s, d) {
  const g = segAt(f, s);
  const t = Math.min(1, Math.max(0, (s - g.s0) / g.len));
  const shear = g.shear0 + (g.shear1 - g.shear0) * t;
  const a = s - g.s0 + d * shear;
  return { x: g.ax + g.tx * a + g.nx * d, z: g.az + g.tz * a + g.nz * d, tx: g.tx, tz: g.tz, nx: g.nx, nz: g.nz };
}

/** (s, d) of a point by its nearest segment, and its distance from the centre line. */
function locate(f, x, z) {
  let best = null;
  for (const g of f.segs) {
    const px = x - g.ax;
    const pz = z - g.az;
    const a = Math.min(g.len, Math.max(0, px * g.tx + pz * g.tz));
    const ex = px - a * g.tx;
    const ez = pz - a * g.tz;
    const dist = Math.hypot(ex, ez);
    if (!best || dist < best.dist) best = { s: g.s0 + a, d: px * g.nx + pz * g.nz, dist };
  }
  return best;
}

/** (s, d) inside the corridor of one segment, where cross lines are sheared towards the mitres. out = [s, d] */
export function localOf(g, x, z, out) {
  const px = x - g.ax;
  const pz = z - g.az;
  const d = px * g.nx + pz * g.nz;
  const a = px * g.tx + pz * g.tz;
  const t = Math.min(1.5, Math.max(-0.5, (a - d * g.shear0) / Math.max(0.05, g.len + d * (g.shear1 - g.shear0))));
  out[0] = g.s0 + (t >= 0 && t <= 1 ? t * g.len : t < 0 ? a - d * g.shear0 : a - d * g.shear1);
  out[1] = d;
  return out;
}

/**
 * Look of a street, one draw per OSM way so that it does not change at every corner. Tints multiply the material (255 = unchanged).
 * dust 0..1: how much sand lies on it; grime: dark film; age 0..1: patches, cracks, potholes, broken edges.
 */
function styleOf(edge) {
  const r = new Rng(hash32(edge.way || edge.id, 'street-look'));
  const major = edge.cls === 'primary' || edge.cls === 'secondary';
  const mid = edge.cls === 'tertiary' || edge.cls === 'unclassified';
  const light = r.range(0.84, 0.95);
  const warm = r.range(-0.02, 0.025);
  return {
    seed: r.int(1, 1 << 30),
    tint: [255 * Math.min(1, light + warm), 255 * light, 255 * Math.min(1, light - warm)],
    dust: major ? r.range(0.2, 0.4) : mid ? r.range(0.35, 0.6) : r.range(0.4, 0.85),
    grime: r.range(0.2, 0.9),
    age: major ? r.range(0.15, 0.4) : r.range(0.35, 1),
    panel: r.range(3, 4.6), // length of a cast concrete panel
    halves: edge.width > 3.3 && r.chance(0.55), // cast in two halves: a joint along the middle
    kerb: r.weighted([['yellow', 5], ['white', 2], ['bare', 3]]),
    major,
    mid,
  };
}

/** How strongly wheels have marked a street at s: 0 inside junctions, 1 a few metres away from them. */
export const trackAt = (f, s) => (f.clear[0] ? smooth(0, 3.5, s - f.clear[0]) : 1) * (f.clear[1] ? smooth(0, 3.5, f.length - s - f.clear[1]) : 1);

/**
 * Nearest street around one chunk. field(x, z) -> { out, f, s, d } where `out` is the distance beyond the paved edge
 * (negative on the paving); out = 99 when no street is within `reach`. The returned object is reused.
 */
export function makeStreetField(world, cx, cz, reach = 14) {
  const x0 = cx * CHUNK - FIELD_PAD;
  const z0 = cz * CHUNK - FIELD_PAD;
  const n = (CHUNK + 2 * FIELD_PAD) / CELL;
  const cells = Array.from({ length: n * n }, () => []);
  const near = new Set();
  const streets = streetsOf(world);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const f of streets.near(cx + i, cz + j)) near.add(f);
  for (const f of near) {
    for (const g of f.segs) {
      const pad = f.hw + reach;
      const bx = g.ax + g.tx * g.len;
      const bz = g.az + g.tz * g.len;
      const i0 = Math.max(0, Math.floor((Math.min(g.ax, bx) - pad - x0) / CELL));
      const i1 = Math.min(n - 1, Math.floor((Math.max(g.ax, bx) + pad - x0) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(g.az, bz) - pad - z0) / CELL));
      const j1 = Math.min(n - 1, Math.floor((Math.max(g.az, bz) + pad - z0) / CELL));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          // Keep the segment only where it can matter for this cell.
          const px = x0 + (i + 0.5) * CELL - g.ax;
          const pz = z0 + (j + 0.5) * CELL - g.az;
          const a = Math.min(g.len, Math.max(0, px * g.tx + pz * g.tz));
          if (Math.hypot(px - a * g.tx, pz - a * g.tz) < pad + CELL * 0.71) cells[j * n + i].push(f, g);
        }
      }
    }
  }
  // Of the segments in reach of a cell only those can be nearest somewhere in it that are at most a cell's width further than the best.
  cells.forEach((list, k) => {
    if (list.length < 4) return;
    const x = x0 + ((k % n) + 0.5) * CELL;
    const z = z0 + (Math.floor(k / n) + 0.5) * CELL;
    const far = [];
    let best = Infinity;
    for (let i = 0; i < list.length; i += 2) {
      const g = list[i + 1];
      const px = x - g.ax;
      const pz = z - g.az;
      const a = Math.min(g.len, Math.max(0, px * g.tx + pz * g.tz));
      far.push(Math.hypot(px - a * g.tx, pz - a * g.tz) - list[i].hw);
      if (!list[i].foot) best = Math.min(best, far[i / 2]);
    }
    if (best < Infinity) cells[k] = list.filter((_, i) => far[i >> 1] <= best + CELL * 1.45);
  });
  const out = { out: 99, f: null, s: 0, d: 0 };
  let lastX = NaN;
  let lastZ = NaN;
  let lastSkip = false;
  return (x, z, skipFootways = false) => {
    if (x === lastX && z === lastZ && skipFootways === lastSkip) return out;
    lastX = x;
    lastZ = z;
    lastSkip = skipFootways;
    out.out = 99;
    out.f = null;
    const i = Math.min(n - 1, Math.max(0, Math.floor((x - x0) / CELL)));
    const j = Math.min(n - 1, Math.max(0, Math.floor((z - z0) / CELL)));
    const list = cells[j * n + i];
    for (let k = 0; k < list.length; k += 2) {
      const f = list[k];
      if (skipFootways && f.foot) continue;
      const g = list[k + 1];
      const px = x - g.ax;
      const pz = z - g.az;
      const a = Math.min(g.len, Math.max(0, px * g.tx + pz * g.tz));
      const qx = px - a * g.tx;
      const qz = pz - a * g.tz;
      const e = Math.sqrt(qx * qx + qz * qz) - f.hw;
      if (e < out.out) {
        out.out = e;
        out.f = f;
        out.s = g.s0 + a;
        out.d = px * g.nx + pz * g.nz;
      }
    }
    return out;
  };
}
