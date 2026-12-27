// Ordinary ponds, streams, drains and the canal: water, banks, culverts, railings. Tanks of the temples belong to src/landmarks/tank.
// Outline and course are mapped; level, depth, every wall and every railing is MODELLED. The water outline of the data is the top of the
// bank: ponds get an earth slope inside it that people can walk down, the narrow waters stand between vertical walls.
import { floor, wall } from '../shared/colliders.js';
import { value2 } from '../shared/noise.js';
import { hash32 } from '../shared/rng.js';
import { MeshBuilder } from '../shared/mesh.js';
import { triangulate } from '../shared/poly.js';
import { CHUNK } from '../world/world.js';
import { onBorder } from './land.js';
import { isPaved, mix, SUNK, topOf } from './paving.js';
import { carve, region } from './region.js';
import { landOf } from './sheet.js';
import { dustTint, soilAt } from './soil.js';

const FOOT = 0.4; // metres that a wall or slope goes on below the surface
// Seen from afar the top of a wall need not follow every fold of the terrain, but it must not sink below the soil: it stands as much too high.
const LOOSE = 0.02;
const COPING = 8 / 512; // metres that a coping lies above the soil, clear of a yard floor or of the soils' tongues beside it
const BAY = [4, 16, 32]; // metres between the corners of an earth bank at each level
const WALLS = { stream: ['laterite', 'rubble'], drain: ['concrete', 'rubble'], canal: ['rubble', 'concrete'] };
const STREET_SIDE = new Set(['verge', 'footpath', 'carriageway', 'lane', 'junction', 'service', 'path']);
const RAIL = { height: 0.95, back: 0.3, reach: 2.6 }; // reach: metres between a paved edge and the water that call for a railing

const dirOf = (a, b) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l];
};
const seedOf = (w) => hash32(w.id.split('#')[0], 'bank');

/** Water body to the right of a shore edge, or null. Seen from afar the shore is simplified, and its line may lie some way off the water. */
function beside(world, a, b) {
  const [tx, tz] = dirOf(a, b);
  for (const d of [0.06, 0.25, 0.7]) {
    const w = world.waterAt((a[0] + b[0]) / 2 - tz * d, (a[1] + b[1]) / 2 + tx * d);
    if (w) return w.landmark ? null : w;
  }
  return null;
}

/** Shore edges of ordinary water in a chunk: [{ a, b, w, street, covered, l }], land on the left, w = the water beside the middle. */
function shoresOf(ctx) {
  const out = [];
  for (const { a, b, tank } of ctx.land.shore) {
    if (tank) continue;
    const w = beside(ctx.world, a, b);
    if (!w) continue;
    const [tx, tz, l] = dirOf(a, b);
    const { kind, item } = ctx.world.groundAt((a[0] + b[0]) / 2 + tz * 0.06, (a[1] + b[1]) / 2 - tx * 0.06);
    out.push({ a, b, w, l, street: STREET_SIDE.has(kind), covered: Boolean(item) && isPaved(item) && topOf(item) > COPING });
  }
  return out;
}

/** A line cut wherever a corner of any water body lies within `reach` metres of it: [[a, b], ...]. */
function cutAtCorners(world, a, b, reach) {
  const [tx, tz, l] = dirOf(a, b);
  const cuts = [];
  for (const q of world.query('water', Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1)) {
    for (const [x, z] of q.outer) {
      const s = (x - a[0]) * tx + (z - a[1]) * tz;
      if (Math.abs((x - a[0]) * tz - (z - a[1]) * tx) < reach && s > 0.03 && s < l - 0.03) cuts.push(s);
    }
  }
  const kept = cuts.sort((p, q) => p - q).filter((s, i) => !i || s - cuts[i - 1] > 0.03);
  const points = [a, ...kept.map((s) => [a[0] + tx * s, a[1] + tz * s]), b];
  return points.slice(1).map((q, i) => [points[i], q]);
}

/** Running water falls from reach to reach in the data, each a body of its own: the shore cut where the next one begins. */
function reachesOf(ctx, shore) {
  if (shore.w.kind === 'pond') return [shore];
  return cutAtCorners(ctx.world, shore.a, shore.b, 0.75).map(([a, b]) => ({ ...shore, a, b, l: dirOf(a, b)[2], w: beside(ctx.world, a, b) ?? shore.w }));
}

const inward = new WeakMap();

/** Direction into the water at the corners of a pond, so that two banks meet in one line there: [{ p, n }]. */
function cornersOf(w) {
  let list = inward.get(w);
  if (list) return list;
  inward.set(w, (list = []));
  const ring = region(w.outer).outer;
  const n = ring.length;
  // The data have corners a centimetre apart; which way the shore runs shows only over a longer stretch.
  const along = (i, step) => {
    let k = i + step;
    while (k !== i + step * (n - 1) && dirOf(ring[i], ring[(k + n * n) % n])[2] < 0.3) k += step;
    return ring[(k + n * n) % n];
  };
  ring.forEach((p, i) => {
    const [ax, az] = dirOf(along(i, -1), p);
    const [bx, bz] = dirOf(p, along(i, 1));
    const k = Math.max(0.6, 1 + ax * bx + az * bz);
    list.push({ p, n: [(az + bz) / k, -(ax + bx) / k] });
  });
  return list;
}
const isAt = (p, q, tol) => Math.abs(p[0] - q[0]) < tol && Math.abs(p[1] - q[1]) < tol;

/**
 * Corners along a pond's edge: [{ p: top, q: foot }], at places that do not depend on where a chunk ends, and wherever the terrain bends:
 * there the upper edge would leave the edge of the soil, and unlike a wall a slope cannot simply stand too high.
 */
function slopeStations({ a, b, w }, lod, land) {
  const [tx, tz, l] = dirOf(a, b);
  const from = a[0] * tx + a[1] * tz;
  const bends = land.bends(a, b, 0.004).map((t) => t * l);
  const free = (s) => bends.every((t) => Math.abs(t - s) > 0.6);
  const at = [0, l, ...bends];
  const bay = BAY[lod];
  for (let k = Math.ceil((from + 0.6) / bay); k * bay < from + l - 0.6; k++) if (free(k * bay - from)) at.push(k * bay - from);
  at.sort((p, q) => p - q);
  return at.map((s) => {
    const p = [a[0] + tx * s, a[1] + tz * s];
    const wide = 1.5 + 2.1 * value2(p[0] * 0.09, p[1] * 0.09, 141) + 0.7 * (value2(p[0] * 0.4, p[1] * 0.4, 142) - 0.5);
    // The data round the outlines of land and water each on their own.
    const [nx, nz] = ((s === 0 || s === l) && cornersOf(w).find((c) => isAt(c.p, p, 0.02))?.n) || [-tz, tx];
    return { p, q: [p[0] + nx * wide, p[1] + nz * wide] };
  });
}

/** shut = [start, end]: does the bank end there, beside the mouth of a stream? Then its side is closed. */
function laySlope(ctx, sheet, shore, lod, shut) {
  const { w } = shore;
  const { terrainAt } = sheet.land;
  const list = slopeStations(shore, lod, sheet.land);
  const [hem, wet] = [[], []];
  for (const { p, q } of list) {
    const top = terrainAt(p[0], p[1]);
    const line = (top - w.y - 0.12) / (top - w.y + FOOT); // share of the slope above the splash line
    const at = (t) => [p[0] + (q[0] - p[0]) * t, top + (w.y - FOOT - top) * t, p[1] + (q[1] - p[1]) * t];
    // The hem lies under the soil, and so flat that nobody can look in between: 5 mm deeper after 20 cm.
    const back = 0.2 / Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [x, z] = [p[0] + (p[0] - q[0]) * back, p[1] + (p[1] - q[1]) * back];
    hem.push([[x, terrainAt(x, z) - 0.005, z], at(0), at(line)]);
    wet.push([at(line), at(1)]);
  }
  // In a narrow bend the feet of two stations may cross; then only the half that still faces up is drawn.
  const slab = (k0, k1, k2, k3, mat, rgb, ao) => {
    const up = (p, q, r) => (r[0] - p[0]) * (q[2] - p[2]) - (q[0] - p[0]) * (r[2] - p[2]) > 1e-6;
    if (up(k0, k1, k2) && up(k0, k2, k3)) sheet.quad(k0, k1, k2, k3, mat, rgb, { ao });
    else if (up(k0, k1, k2)) sheet.flat([k0, k1, k2], mat, rgb, 0, 0, ao);
    else if (up(k0, k2, k3)) sheet.flat([k0, k2, k3], mat, rgb, 0, 0, [ao[0], ao[2], ao[3]]);
  };
  for (let i = 0; i + 1 < list.length; i++) {
    const { p } = list[i];
    const { mat, tint } = soilAt(ctx.world, p[0], p[1], ctx.field(p[0], p[1]).out);
    const damp = tint.map((v) => v * 0.86);
    if (lod === 0) slab(hem[i][0], hem[i][1], hem[i + 1][1], hem[i + 1][0], mat, tint, [1, 1, 1, 1]);
    slab(hem[i][1], hem[i][2], hem[i + 1][2], hem[i + 1][1], mat, damp, [0.95, 0.85, 0.85, 0.95]);
    slab(wet[i][0], wet[i][1], wet[i + 1][1], wet[i + 1][0], 'garden_soil', [204, 200, 190], [0.8, 0.6, 0.6, 0.8]);
  }
  for (const k of [0, 1]) {
    if (!shut[k]) continue;
    const [top, foot] = [hem.at(-k)[1], wet.at(-k)[1]];
    const under = [top[0], foot[1], top[2]];
    sheet.flat(k ? [top, foot, under] : [top, under, foot], 'garden_soil', [196, 190, 178], 0, 0, [0.9, 0.6, 0.6]);
  }
}

/** Retaining wall with coping and a slimy band at the water line. covered: paving lies on the coping, up to the edge. */
function layWall(sheet, { a, b, w, street, covered }, lod) {
  const [tx, tz] = dirOf(a, b);
  const seed = seedOf(w);
  const mat = street ? 'concrete' : (WALLS[w.kind] ?? WALLS.stream)[seed & 1];
  const tone = 176 + ((seed >>> 6) % 40);
  sheet.curtain(a, b, 0, lod ? LOOSE : 0, mat, [tone, tone * 0.97, tone * 0.9], { ao: [0.4, 0.92], slack: lod ? LOOSE : 0, foot: w.y - FOOT });
  if (lod) return;
  const shift = (p, d) => [p[0] - tz * d, p[1] + tx * d]; // d metres over the water
  const line = (p, y, d) => {
    const [x, z] = shift(p, d);
    return [x, y, z];
  };
  sheet.quad(line(a, w.y - 0.08, 0.006), line(b, w.y - 0.08, 0.006), line(b, w.y + 0.14, 0.006), line(a, w.y + 0.14, 0.006), 'stone_wet', [210, 214, 196], { ao: [0.5, 0.5, 0.6, 0.6] });
  const cement = [186, 178, 164];
  const corner = (p, d) => {
    const [x, z] = shift(p, d);
    return [x, z, COPING, ...cement, 235];
  };
  const back = covered ? 0 : -0.24;
  sheet.lay([corner(a, back), corner(a, 0.025), corner(b, 0.025), corner(b, back)], 'concrete');
  sheet.curtain(shift(a, 0.025), shift(b, 0.025), -0.07, COPING, 'concrete', cement);
}

/** Where a stream goes under a street: headwall with an opening, a few metres of culvert behind it and the dark. */
function layMouth(sheet, water, { a, b, w, l }) {
  const { terrainAt } = sheet.land;
  const [tx, tz] = dirOf(a, b);
  const pier = Math.min(0.3, l * 0.12);
  const deep = 1.6;
  const at = (s, back, y) => [a[0] + tx * s + tz * back, y, a[1] + tz * s - tx * back];
  const top = (s) => terrainAt(a[0] + tx * s, a[1] + tz * s);
  const head = Math.min(top(0), top(l)) - 0.4;
  const base = w.y - FOOT;
  const cement = [184, 178, 166];
  const face = (s0, s1, y0, y1) => sheet.quad(at(s0, 0, y0), at(s1, 0, y0), at(s1, 0, y1), at(s0, 0, y1), 'concrete', cement, { u0: s0, ao: [0.6, 0.6, 0.9, 0.9] });
  // The street above ends in the line of this wall, give or take the centimetre of the data, and its side reaches SUNK below the soil: from
  // there on the wall leans back, so that the two are never in one plane.
  sheet.curtain(a, b, 0, -SUNK, 'concrete', cement, { foot: head, ao: [0.6, 0.9] });
  sheet.curtain(a, b, -SUNK, 0, 'concrete', cement, { ao: [0.9, 0.9], lean: 0.014 });
  face(0, pier, base, head);
  face(l - pier, l, base, head);
  const [s0, s1] = [pier, l - pier];
  const dim = [150, 146, 134];
  sheet.quad(at(s0, 0, base), at(s0, deep, base), at(s0, deep, head), at(s0, 0, head), 'concrete', dim, { ao: [0.4, 0.05, 0.05, 0.4] });
  sheet.quad(at(s1, deep, base), at(s1, 0, base), at(s1, 0, head), at(s1, deep, head), 'concrete', dim, { ao: [0.05, 0.4, 0.4, 0.05] });
  sheet.quad(at(s0, 0, head), at(s0, deep, head), at(s1, deep, head), at(s1, 0, head), 'concrete', dim, { ao: [0.4, 0.05, 0.05, 0.4] });
  sheet.quad(at(s0, deep, base), at(s1, deep, base), at(s1, deep, head), at(s0, deep, head), 'flat', [12, 12, 11], { ao: [0, 0, 0, 0] });
  water(w.kind).push([at(s0, 0, w.y), at(s1, 0, w.y), at(s1, deep, w.y)], [at(s0, 0, w.y), at(s1, deep, w.y), at(s0, deep, w.y)]);
}

const isMouth = ({ street, l, w, a, b }, terrainAt) => street && l > 0.9 && Math.min(terrainAt(a[0], a[1]), terrainAt(b[0], b[1])) - 0.4 - w.y > 0.3;

/** Railings between a street and the water beside it: [{ a, b }], set back from the edge. */
function railingsOf(ctx) {
  const out = [];
  for (const { a, b, l, w, street } of shoresOf(ctx)) {
    if (w.kind === 'pond' || street || l < 1.2) continue;
    const [tx, tz] = dirOf(a, b);
    if (![0.1, 0.5, 0.9].every((t) => ctx.field(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, true).out < RAIL.reach)) continue;
    const set = (p) => [p[0] + tz * RAIL.back, p[1] - tx * RAIL.back];
    out.push({ a: set(a), b: set(b) });
  }
  return out;
}

export function waterColliders(ctx) {
  const { terrainAt } = ctx.world;
  const out = railingsOf(ctx).map(({ a, b }) => {
    const [ya, yb] = [terrainAt(a[0], a[1]), terrainAt(b[0], b[1])];
    return wall(a, b, 0.06, Math.min(ya, yb) - 0.2, Math.max(ya, yb) + RAIL.height, 'ground:railing');
  });
  // The slope of a pond is there to walk on, down to where the water gets deep.
  for (const shore of shoresOf(ctx)) {
    const { w } = shore;
    if (w.kind !== 'pond') continue;
    const list = slopeStations(shore, 0, landOf(ctx.world)).map(({ p, q }) => [[p[0], terrainAt(p[0], p[1]), p[1]], [q[0], w.y - FOOT, q[1]]]);
    for (let i = 0; i + 1 < list.length; i++) {
      const [[p0, q0], [p1, q1]] = [list[i], list[i + 1]];
      out.push(floor([p0, q0, q1], 'ground:pond_bank'), floor([p0, q1, p1], 'ground:pond_bank'));
    }
  }
  return out;
}

/**
 * Outline of a water body, d metres larger all round. The surface goes on under its banks: the data round the outlines of land and water
 * each on their own, and from afar the shore is simplified (SHORE in index.js), so the two would leave slits between them.
 */
function underBanks(w, d) {
  const grow = (ring, by) => {
    const n = ring.length;
    return ring.map((p, i) => {
      const [ax, az] = dirOf(ring[(i + n - 1) % n], p);
      const [bx, bz] = dirOf(p, ring[(i + 1) % n]);
      const k = Math.max(0.6, 1 + ax * bx + az * bz);
      return [p[0] - ((az + bz) / k) * by, p[1] + ((ax + bx) / k) * by];
    });
  };
  const { outer, holes } = region(w.outer, w.holes ?? []);
  return region(grow(outer, d), holes.map((h) => grow(h, d)));
}
const UNDER = [0.04, 0.16, 0.75]; // metres, a little more than a shore may be off at each level

/** Banks and water of a chunk. Returns the water as one mesh per kind, because the renderer looks a mesh up by its first corner. */
export function layWater(ctx, sheet, lod) {
  const { world, cx, cz } = ctx;
  seamToTanks(ctx, sheet, lod);
  const kinds = new Map(); // kind -> triangles [[x, y, z] x 3]
  const water = (kind) => {
    if (!kinds.has(kind)) kinds.set(kind, []);
    return kinds.get(kind);
  };
  if (!ctx.land.regs) return [];
  const [x0, z0, x1, z1] = [cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK];
  const square = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
  const bodies = world.query('water', x0, z0, x1, z1).filter((w) => !w.landmark);
  for (const w of bodies) {
    for (const r of carve([underBanks(w, UNDER[lod])], square).inside) {
      const { points, indices } = triangulate(r.outer, r.holes);
      const list = water(w.kind);
      for (let k = 0; k < indices.length; k += 3) list.push([0, 1, 2].map((n) => [points[indices[k + n]][0], w.y, points[indices[k + n]][1]]));
    }
  }
  layFalls(ctx, sheet, UNDER[lod]);
  const shores = shoresOf(ctx).flatMap((e) => reachesOf(ctx, e));
  const goesOn = (p, end) => onBorder(p, p) || shores.some((o) => o.w.kind === 'pond' && isAt(o[end], p, 1e-3));
  for (const s of shores) {
    if (s.w.kind === 'pond') laySlope(ctx, sheet, s, lod, [!goesOn(s.a, 'b'), !goesOn(s.b, 'a')]);
    else if (lod === 0 && isMouth(s, sheet.land.terrainAt)) layMouth(sheet, water, s);
    else layWall(sheet, s, lod);
  }
  if (lod === 0) for (const r of railingsOf(ctx)) layRailing(ctx, sheet, r);
  return [...kinds.values()].map(waterMesh).filter(Boolean);
}

function waterMesh(list) {
  const size = ([p, q, r]) => (r[0] - p[0]) * (q[2] - p[2]) - (q[0] - p[0]) * (r[2] - p[2]); // below 0 where a grown outline folds over
  // Thinner than a third of a millimetre: single precision would turn such a triangle over, the renderer rounds it away.
  const real = list.filter((t) => size(t) > 1e-4 && size(t) > 3e-4 * Math.max(...t.map((p, k) => Math.hypot(p[0] - t[(k + 1) % 3][0], p[2] - t[(k + 1) % 3][2]))));
  if (!real.length) return null;
  const b = new MeshBuilder().use('water');
  const put = (p) => b.vertex(p[0], p[1], p[2], 0, 1, 0, p[0], -p[2]);
  // The renderer asks the map what the very first corner lies in, so it has to be well inside the water and not on its edge.
  const big = real.reduce((a, t) => (size(t) > size(a) ? t : a));
  const mid = [0, 1, 2].map((k) => (big[0][k] + big[1][k] + big[2][k]) / 3);
  const triangles = [...[0, 1, 2].map((k) => [mid, big[k], big[(k + 1) % 3]]), ...real.filter((t) => t !== big)];
  for (const t of triangles) b.tri(...t.map(put));
  return b.build();
}

const falls = new WeakMap();

/** Where water falls into the next reach or into a pond: { a, b, top, foot } with the higher water on the left, by the chunk of the middle. */
function fallsOf(world) {
  let byChunk = falls.get(world);
  if (byChunk) return byChunk;
  falls.set(world, (byChunk = new Map()));
  const { minX, minZ, maxX, maxZ } = world.meta.bounds;
  for (const w of world.query('water', minX, minZ, maxX, maxZ)) {
    if (w.landmark) continue;
    const ring = region(w.outer).outer;
    ring.forEach((p, i) => {
      for (const [a, b] of cutAtCorners(world, p, ring[(i + 1) % ring.length], 0.02)) {
        const [tx, tz] = dirOf(a, b);
        const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const next = world.waterAt(x - tz * 0.03, z + tx * 0.03);
        if (!next || next === w || next.y > w.y - 0.002) continue;
        const home = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
        if (!byChunk.has(home)) byChunk.set(home, []);
        byChunk.get(home).push({ a, b, top: w.y, foot: next.y });
      }
    });
  }
  return byChunk;
}

/**
 * The data let running water fall in small steps from one reach to the next; each step gets a sill of stone, just awash. It reaches `into`
 * metres into the banks, because their line may lie that far off.
 */
function layFalls({ world, cx, cz }, sheet, into) {
  const lip = 0.003; // enough for the rounding of the renderer; more would draw a dark line across the water
  for (const { a, b, top, foot } of fallsOf(world).get(`${cx},${cz}`) ?? []) {
    const [tx, tz] = dirOf(a, b);
    const line = (p, d, y) => [p[0] + tx * d, y, p[1] + tz * d];
    sheet.quad(line(a, -into, foot - 0.1), line(b, into, foot - 0.1), line(b, into, top + lip), line(a, -into, top + lip), 'stone_wet', [236, 236, 226], { ao: [0.6, 0.6, 1, 1] });
  }
}

/** Cement posts with two pipes. */
function layRailing({ open }, sheet, { a, b }) {
  const [tx, tz, l] = dirOf(a, b);
  const line = { a, t: [tx, tz], y: (s) => sheet.land.terrainAt(a[0] + tx * s, a[1] + tz * s) };
  const light = open(a[0] + (tx * l) / 2, a[1] + (tz * l) / 2);
  const post = [204, 196, 182].map((v) => v * light);
  const n = Math.max(1, Math.round(l / 1.9));
  for (let k = 0; k <= n; k++) {
    const s = Math.min(l - 0.06, Math.max(0.06, (l * k) / n));
    sheet.box(line, s - 0.06, s + 0.06, -0.06, 0.06, -0.15, RAIL.height, 'concrete', post);
  }
  for (const h of [0.45, 0.83]) sheet.box(line, 0, l, -0.02, 0.02, h - 0.02, h + 0.02, 'metal_paint', [146, 150, 148], { ends: false, under: true });
}

/** Where the soil meets the bank that the tank module draws, a hand's breadth of dust lies over the joint of the two meshes. */
function seamToTanks(ctx, sheet, lod) {
  if (lod === 2) return;
  const c = [0, 0, 0];
  for (const { a, b, tank } of ctx.land.shore) {
    if (!tank) continue;
    const [tx, tz] = dirOf(a, b);
    const corner = (p, d) => {
      const [x, z] = [p[0] - tz * d, p[1] + tx * d];
      dustTint(c, x, z, 2);
      mix(c, 220, 216, 210, 0.3);
      return [x, z, COPING, c[0], c[1], c[2], 255 * ctx.open(x, z)];
    };
    sheet.lay([corner(a, -0.07), corner(a, 0.03), corner(b, 0.03), corner(b, -0.07)], 'dust_verge');
  }
}
