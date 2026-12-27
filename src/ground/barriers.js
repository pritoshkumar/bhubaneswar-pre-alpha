// What closes a way or guards an edge, from world.barriers: barricades where the modelled streets end, gates of private lanes, railings of
// bridges, fences of the public gardens. Walls and fences of temple precincts (precinct:*) are built by src/landmarks and never drawn here.
// Private access, bridges and the outline of the gardens are mapped; place and look of everything is MODELLED.
import { cyl, wall, wallSpans } from '../shared/colliders.js';
import { hash32, Rng } from '../shared/rng.js';
import { CHUNK } from '../world/world.js';
import { boundsOf, carve, region } from './region.js';
import { BARRICADE, FENCE } from './scatter.js';

const TAGS = { end: 'ground:barricade', private: 'ground:gate', bridge: 'ground:railing', park: 'ground:fence' };
const PITCH = { end: BARRICADE, park: FENCE, bridge: 1.9, private: Infinity }; // metres, length of one unit
const SOLID = 8; // metres, longest straight collider: the terrain bends below it

const sortOf = (b) => b.id.slice(0, b.id.indexOf(':'));
export const isOurs = (b) => sortOf(b) in TAGS;

const homeOf = (p, q) => `${Math.floor((p[0] + q[0]) / 2 / CHUNK)},${Math.floor((p[1] + q[1]) / 2 / CHUNK)}`;

/** Units of about pitchOf[sort] metres between the corners and gates of every barrier, by the chunk their middle lies in. */
function cutUp(world, pitchOf) {
  const byChunk = new Map();
  for (const b of world.barriers) {
    if (!isOurs(b)) continue;
    const sort = sortOf(b);
    for (const { a: p, b: q, openA, openB } of wallSpans(b.pts, { closed: b.closed, openings: b.gates })) {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.max(1, Math.round(l / pitchOf[sort]));
      const at = (k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
      for (let k = 0; k < n; k++) {
        const [first, last] = [k === 0, k === n - 1];
        // gateP, gateQ: an opening of the barrier begins at this end
        const unit = { b, sort, p: at(k), q: at(k + 1), l: l / n, first, last, gateP: first && openA, gateQ: last && openB };
        const home = homeOf(unit.p, unit.q);
        if (!byChunk.has(home)) byChunk.set(home, []);
        byChunk.get(home).push(unit);
      }
    }
  }
  return byChunk;
}

const jambs = new WeakMap();

/** The first metres of a precinct wall on both sides of its gates, with a hand's breadth of soil at its foot: [{ ring, box }]. */
function besideGates(world) {
  if (jambs.has(world)) return jambs.get(world);
  const out = [];
  for (const b of world.barriers) {
    if (isOurs(b)) continue;
    const deep = b.thickness / 2 + 0.25;
    for (const { a, b: q, openA, openB } of wallSpans(b.pts, { closed: b.closed, openings: b.gates })) {
      const l = Math.hypot(q[0] - a[0], q[1] - a[1]);
      const [tx, tz] = [(q[0] - a[0]) / l, (q[1] - a[1]) / l];
      const at = (s, d) => [a[0] + tx * s + tz * d, a[1] + tz * s - tx * d];
      const ends = [...(openA ? [[0, Math.min(l, 3)]] : []), ...(openB ? [[Math.max(0, l - 3), l]] : [])];
      for (const [s0, s1] of ends) {
        const { outer: ring } = region([at(s0, -deep), at(s1, -deep), at(s1, deep), at(s0, deep)]);
        out.push({ ring, box: boundsOf(ring) });
      }
    }
  }
  jambs.set(world, out);
  return out;
}

/** The map has footways as lines, and all of one width: where one passes a gate, its paving is no wider than the gate. */
export function throughGates(world, polygons) {
  return polygons.flatMap((g) => {
    if (g.kind !== 'path') return [g];
    const box = boundsOf(g.outer);
    let regs = null;
    for (const w of besideGates(world)) {
      if (w.box.minX > box.maxX || w.box.maxX < box.minX || w.box.minZ > box.maxZ || w.box.maxZ < box.minZ) continue;
      regs = carve(regs ?? [region(g.outer, g.holes)], w.ring).outside;
    }
    return regs ? regs.map(({ outer, holes }) => ({ ...g, outer, holes })) : [g];
  });
}

const units = new WeakMap();
const unitsIn = (world, cx, cz) => {
  if (!units.has(world)) units.set(world, cutUp(world, PITCH));
  return units.get(world).get(`${cx},${cz}`) ?? [];
};

/** Barricades stand on whatever paving there is; everything else has its foot in the soil. */
const footOf = (world, sort, p) => (sort === 'end' || sort === 'private' ? world.groundAt(p[0], p[1]).y : world.terrainAt(p[0], p[1]));

export function layBarriers({ world, cx, cz, open }, sheet, scatter, lod) {
  if (lod === 2) return;
  for (const u of unitsIn(world, cx, cz)) {
    const [yp, yq] = [footOf(world, u.sort, u.p), footOf(world, u.sort, u.q)];
    const line = { a: u.p, t: [(u.q[0] - u.p[0]) / u.l, (u.q[1] - u.p[1]) / u.l], y: (s) => yp + ((yq - yp) * s) / u.l };
    const light = 0.6 + 0.4 * open((u.p[0] + u.q[0]) / 2, (u.p[1] + u.q[1]) / 2);
    if (u.sort === 'end') scatter.between('ground_barricade', u.p, u.q, yp, yq, BARRICADE, paintOf(u, light));
    else if (u.sort === 'park') {
      scatter.between('ground_fence', u.p, u.q, yp, yq, FENCE, [255 * light, 255 * light, 255 * light]);
      if (lod === 0 && u.gateP) gatePost(sheet, line, 0);
      if (lod === 0 && u.gateQ) gatePost(sheet, line, u.l);
    } else if (u.sort === 'bridge') layParapet(sheet, line, u, lod, light);
    else layGate(sheet, line, u, lod, light);
  }
}

/** No two barricades have faded alike. */
function paintOf(u, light) {
  const r = hash32(u.b.id, Math.round(u.p[0] * 10));
  const k = (205 + (r % 50)) * light;
  return [k, k * (0.93 + ((r >>> 8) % 8) / 100), k * 0.95];
}

function gatePost(sheet, line, s) {
  sheet.box(line, s - 0.11, s + 0.11, -0.11, 0.11, -0.3, 1.6, 'plaster_old', [236, 232, 222]);
  sheet.box(line, s - 0.14, s + 0.14, -0.14, 0.14, 1.6, 1.67, 'concrete', [220, 214, 204], { under: true });
}

const CEMENT = [206, 199, 186];

/** Railing of a small road bridge: cement posts, two rails, a kerb below and a striped post at each end. */
function layParapet(sheet, line, { l, first, last }, lod, light) {
  const grey = CEMENT.map((v) => v * light);
  if (lod > 0) {
    sheet.box(line, 0, l, -0.05, 0.05, 0.45, 1.1, 'concrete', grey, { ends: false });
    return;
  }
  sheet.box(line, 0, l, -0.09, 0.09, -0.6, 0.28, 'concrete', grey, { ends: first || last });
  for (const h of [0.55, 0.95]) sheet.box(line, 0, l, -0.045, 0.045, h, h + 0.11, 'concrete', grey, { ends: false, under: true });
  const striped = (s) => {
    for (let k = 0; k < 4; k++) sheet.box(line, s - 0.1, s + 0.1, -0.1, 0.1, 0.28 + k * 0.24, 0.52 + k * 0.24, 'road_paint', k & 1 ? [52, 50, 48] : [226, 178, 62], { top: k === 3 });
  };
  if (first) striped(0.1);
  else sheet.box(line, -0.075, 0.075, -0.075, 0.075, 0.28, 1.1, 'concrete', grey);
  if (last) striped(l - 0.1);
}

const LEAF = [[56, 82, 72], [56, 68, 84], [110, 44, 36], [66, 66, 64]];
const PIER = 0.36;

/** Closed iron gate of a private lane between two plastered piers. */
function layGate(sheet, line, { b, l }, lod, light) {
  const r = new Rng(hash32(b.id, 'gate'));
  const faded = r.range(1, 1.3) * light;
  const paint = r.pick(LEAF).map((v) => v * faded);
  const wash = [240, r.range(222, 234), r.range(196, 220)].map((v) => v * light);
  const top = b.height;
  for (const s of [PIER / 2, l - PIER / 2]) {
    sheet.box(line, s - PIER / 2, s + PIER / 2, -PIER / 2, PIER / 2, -0.4, top + 0.1, 'plaster_stained', wash);
    sheet.box(line, s - PIER / 2 - 0.05, s + PIER / 2 + 0.05, -PIER / 2 - 0.05, PIER / 2 + 0.05, top + 0.1, top + 0.19, 'concrete', CEMENT, { under: true });
  }
  const mid = l / 2;
  for (const [s0, s1] of [[PIER + 0.03, mid - 0.012], [mid + 0.012, l - PIER - 0.03]]) {
    const bar = (a, e, y0, y1, d = 0.02) => sheet.box(line, a, e, -d, d, y0, y1, 'metal_paint', paint, { under: true });
    sheet.box(line, s0, s1, -0.006, 0.006, 0.12, lod ? top - 0.35 : 1.02, 'metal_paint', paint.map((v) => v * 0.94));
    if (lod) continue;
    bar(s0, s0 + 0.045, 0.08, top - 0.05, 0.022);
    bar(s1 - 0.045, s1, 0.08, top - 0.05, 0.022);
    for (const y of [0.08, 1.02, top - 0.24]) bar(s0 + 0.045, s1 - 0.045, y, y + 0.04);
    const n = Math.round((s1 - s0) / 0.15);
    for (let k = 1; k < n; k++) bar(s0 + ((s1 - s0) * k) / n - 0.007, s0 + ((s1 - s0) * k) / n + 0.007, 1.06, top - (k & 1 ? 0.1 : 0.02), 0.007);
  }
}

const walls = new WeakMap();

export function barrierColliders(world, cx, cz) {
  if (!walls.has(world)) walls.set(world, cutUp(world, { end: SOLID, private: SOLID, bridge: SOLID, park: SOLID }));
  const out = [];
  for (const u of walls.get(world).get(`${cx},${cz}`) ?? []) {
    const [yp, yq] = [footOf(world, u.sort, u.p), footOf(world, u.sort, u.q)];
    const [lo, hi] = [Math.min(yp, yq) - 0.4, Math.max(yp, yq)];
    out.push(wall(u.p, u.q, Math.max(0.05, u.b.thickness / 2), lo, hi + u.b.height, TAGS[u.sort]));
    if (u.sort === 'private') for (const [x, z] of [u.p, u.q]) out.push(cyl(x, z, PIER / 2, lo, hi + u.b.height + 0.19, TAGS.private));
    if (u.gateP) out.push(cyl(...u.p, 0.13, lo, hi + 1.67, TAGS.park));
    if (u.gateQ) out.push(cyl(...u.q, 0.13, lo, hi + 1.67, TAGS.park));
  }
  return out;
}

/** Room for the notice on every barricade at the end of the modelled streets, on the side that faces the town. src/signs fills it. */
export function noticeSlots(world) {
  const ring = world.meta.coverage;
  const mid = [0, 1].map((k) => ring.reduce((s, p) => s + p[k] / ring.length, 0));
  return world.barriers.filter((b) => sortOf(b) === 'end').map((b) => {
    const [p, q] = [b.pts[0], b.pts.at(-1)];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    const side = n[0] * (mid[0] - c[0]) + n[1] * (mid[1] - c[1]) < 0 ? -1 : 1;
    const off = side * (b.thickness / 2);
    return { id: b.id, kind: 'board', center: [c[0] + n[0] * off, world.groundAt(...c).y + 0.72, c[1] + n[1] * off], normal: [n[0] * side, 0, n[1] * side], width: Math.min(2.6, l * 0.8), height: 0.77 };
  });
}
