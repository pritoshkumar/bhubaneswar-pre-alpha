// What the owners of houses put down between their front and the street, and what falls from trees.
import { plantRecords } from '../ecology/index.js';
import { MATERIALS, matId } from '../shared/materials.js';
import { closestOnRing, signedArea } from '../shared/poly.js';
import { hash32, Rng } from '../shared/rng.js';
import { DRAIN_WIDTH } from './edges.js';
import { flat, floorTint, isPavedYard, isSoil, topOf } from './paving.js';
import { carve, isConvex, region, regionArea } from './region.js';
import { FILM } from './sheet.js';
import { soilAt } from './soil.js';
import { smooth } from './streets.js';
import { CHUNK } from '../world/world.js';

// Heights above the soil of what lies on it. Its own tongues are one film thick, a yard floor is a little more.
const BED = 2 * FILM;
const PAD = 3 * FILM;
const FORECOURT = 6; // metres in front of a shop that are paved up to the street
const STEP_OUT = 1.7; // a house nearer to the street than this has cement down to it
const APPROACH = 3.4; // metres between a gate and the street

const MIX = {
  shop: [['concrete', 5], ['paver_block', 3], ['stone_paving', 2]],
  house: [['concrete', 8], ['stone_paving', 2]],
  gate: [['concrete', 7], ['stone_paving', 2], ['paver_block', 1]],
};

const trades = (b) => b.use === 'shop' || b.use === 'mixed' || b.use === 'hotel';

/** Pads of cement, slabs or pavers from a front or a gate to the edge of the street or of its drain. Where one lies already the next ends at it. */
function layPads(ctx, sheet) {
  const { world, cx, cz, streets, field } = ctx;
  const laid = [];
  for (const b of world.inChunk('buildings', cx, cz)) {
    if (b.landmark || b.backdrop) continue;
    const kind = trades(b) ? 'shop' : 'house';
    for (const { i, edge, dist } of b.fronts ?? []) {
      const r = new Rng(hash32(b.id, i, 'apron'));
      if (dist > (kind === 'shop' ? FORECOURT : STEP_OUT) || !r.chance(kind === 'shop' ? 0.85 : 0.6)) continue;
      pad(ctx, sheet, laid, b.ring[i], b.ring[(i + 1) % b.ring.length], streets.frames[edge], MIX[kind], r);
    }
  }
  for (const { kind, a, b } of ctx.openings) {
    if (kind !== 'gate') continue;
    const near = field((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, true);
    const r = new Rng(hash32(Math.round(a[0] * 20), Math.round(a[1] * 20), 'gate-pad'));
    if (near.f && near.out < APPROACH && r.chance(0.7)) pad(ctx, sheet, laid, a, b, near.f, MIX.gate, r);
  }
}

/** p-q: the front, with the street on its right; laid: outlines of the pads that are there already. */
function pad({ open, world }, sheet, laid, p, q, f, mix, r) {
  if (!f) return;
  const outer = (c) => {
    const at = f.locate(c[0], c[1]);
    const side = at.d > 0 ? 1 : -1;
    const o = f.at(at.s, side * (f.hw + (side > 0 ? f.left : f.right) + (f.drains[side] ? DRAIN_WIDTH : 0)));
    return [o.x, o.z];
  };
  const ring = [p, outer(p), outer(q), q];
  const area = signedArea(ring);
  if (area < 0.35 || !isConvex(ring)) return;
  if (isPavedYard(world.groundAt((ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2).item)) return; // it has its floor already
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [tx, tz] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  const mat = flat(r.weighted(mix));
  const light = r.range(196, 234);
  const seed = r.int(1, 60) * 7;
  let rest = [region(ring)];
  for (const other of laid) rest = carve(rest, other).outside;
  laid.push(ring);
  sheet.drape(rest.filter((part) => regionArea(part) > 0.02), {
    mat,
    lift: PAD,
    shade(x, z, c) {
      floorTint(c, x, z, seed, light);
      c[3] = 255 * open(x, z);
    },
    uv(x, z, uv) {
      uv[0] = x * tx + z * tz;
      uv[1] = x * tz - z * tx;
    },
  });
}

/** Whoever paves a yard or a square leaves some earth open round a tree, within a row of bricks. */
function layPits({ world, cx, cz, open }, sheet) {
  const c = [0, 0, 0];
  for (const { x, z, radius, platform } of plantRecords(world, cx, cz, 1)) {
    const { item } = world.groundAt(x, z);
    if (platform || !(isPavedYard(item) || item?.kind === 'plaza')) continue;
    // In line with the longest side of the paving.
    let [tx, tz, least] = [1, 0, 0];
    item.outer.forEach((a, i) => {
      const b = item.outer[(i + 1) % item.outer.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > least) [tx, tz, least] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l];
    });
    const square = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]].map(([s, d]) => [x + tx * s + tz * d, z + tz * s - tx * d]);
    const size = Math.min(0.8, 0.32 + 0.07 * radius);
    if (square(size + BRICK).some((p) => ![item.kind, 'verge'].includes(world.groundAt(...p).kind))) continue;
    const lift = topOf(item) + FILM;
    const at = ([px, pz], r, g, b) => {
      floorTint(c, px, pz, 77, 1);
      return [px, pz, lift, r * c[0], g * c[1], b * c[2], 255 * open(px, pz)];
    };
    const [inner, outer] = [square(size), square(size + BRICK)];
    sheet.lay(inner.map((p) => at(p, 205, 200, 190)), 'earth'); // watered now and then, so darker than the yard
    inner.forEach((p, k) => {
      const n = (k + 1) % 4;
      const [ax, az] = k % 2 ? [tz, -tx] : [tx, tz];
      sheet.lay([at(p, 190, 200, 200), at(inner[n], 190, 200, 200), at(outer[n], 190, 200, 200), at(outer[k], 190, 200, 200)].reverse(), 'brick', (px, pz, uv) => {
        uv[0] = px * ax + pz * az;
        uv[1] = px * az - pz * ax;
      });
    });
  }
}
const BRICK = 0.11; // metres

const POINTS = 12; // corners of the outline of a bed

/**
 * Radii of an uneven round outline, stretched towards the plan direction [dx, dz]: slow waves only, and no radius more than 15 % longer
 * than the ones beside it, so that it reads as something swept together and not as a shape.
 */
function outline(r, size, [dx, dz], stretch) {
  const [p, q] = [r.range(0, 6.28), r.range(0, 6.28)];
  return Array.from({ length: POINTS }, (_, k) => {
    const a = (k / POINTS) * Math.PI * 2;
    return size * (1 + stretch * (Math.cos(a) * dx - Math.sin(a) * dz) + 0.1 * Math.sin(2 * a + p) + 0.08 * Math.sin(3 * a + q));
  });
}

/**
 * Bed of leaves or of swept dust on the soil around (x, z), as far as bare() allows. Towards its rim it takes on the colour of the soil
 * it lies on. raw = mean sRGB of its texture, colour = the mean sRGB wanted in the middle. Returns its radii, or null if there is no room.
 */
function bed({ world, open, field }, sheet, x, z, reach, { mat, raw, colour }, bare) {
  const step = (Math.PI * 2) / POINTS;
  const at = (k, d) => [x + Math.cos(k * step) * d, z - Math.sin(k * step) * d];
  if (!bare(x, z)) return null;
  reach = reach.map((d, k) => {
    while (d > 0.3 && !bare(...at(k, d))) d -= 0.25;
    return d;
  });
  for (let k = 0; k < 2 * POINTS; k++) reach[k % POINTS] = Math.min(reach[k % POINTS], 1.15 * reach[(k + 1) % POINTS], 1.15 * reach[(k + POINTS - 1) % POINTS]);
  for (let k = 2 * POINTS; k > 0; k--) reach[k % POINTS] = Math.min(reach[k % POINTS], 1.15 * reach[(k + 1) % POINTS]);
  if (Math.min(...reach) < 0.35) return null;
  const middle = colour.map((v, n) => (255 * v) / raw[n]);
  const below = soilAt(world, x, z, field(x, z).out).colour.map((v, n) => (255 * v) / raw[n]);
  const ring = (share) => reach.map((d, k) => at(k, d * share));
  const [inner, outer] = [ring(0.55), ring(1)];
  const band = inner.map((p, k) => region([p, outer[k], outer[(k + 1) % POINTS], inner[(k + 1) % POINTS]]));
  sheet.drape([region(inner), ...band], {
    mat,
    lift: BED,
    shade(px, pz, c) {
      const [dx, dz] = [px - x, pz - z];
      const a = (Math.atan2(-dz, dx) / step + POINTS) % POINTS;
      const k = Math.floor(a);
      const t = smooth(0.5, 0.97, Math.hypot(dx, dz) / (reach[k] + (reach[(k + 1) % POINTS] - reach[k]) * (a - k)));
      for (let n = 0; n < 3; n++) c[n] = middle[n] + (below[n] - middle[n]) * t;
      c[2] = Math.min(c[2], c[0] + 36); // a yellow texture cannot be made grey without turning its brown leaves violet
      c[3] = 250 * open(px, pz);
    },
  });
  return reach;
}

const LEAVES = { mat: 'leaf_ground', raw: MATERIALS[matId('leaf_ground')].color, colour: [88, 73, 52] }; // dry brown, a little darker than the earth
const DUST = { mat: 'dust_verge', raw: [140, 123, 107], colour: [131, 116, 100] };

/** What a tree drops in the dry months, 1 = most. From MOULD upwards a bed of leaves gathers under it; the others keep theirs. */
const SHEDS = { mango: 1, jackfruit: 1, peepal: 1, banyan: 1, neem: 0.8, karanja: 0.25, jamun: 0.25, bel: 0.2, chhatiana: 0.2, amla: 0.1, false_ashoka: 0.15, coconut: 0.04 };
const MOULD = 0.7;
const WINTER_WIND = [-0.6, 0.8]; // from the north-east

/** Where leaves gather: against a wall close by, otherwise where the wind of the season carries them. */
function drift(world, x, z, room) {
  let [least, to] = [room, WINTER_WIND];
  for (const { ring } of world.query('buildings', x - room, z - room, x + room, z + room)) {
    const c = closestOnRing(ring, x, z);
    if (c.d < least && c.d > 0.05) [least, to] = [c.d, [(c.x - x) / c.d, (c.z - z) / c.d]];
  }
  return to;
}

/** Leaf mould and fallen leaves under the crowns that src/ecology has planted in this chunk, on bare soil only. */
function layLitter(ctx, sheet, scatter, swept) {
  const { world, cx, cz, open, field } = ctx;
  /** Bare soil that nobody sweeps or drives on, clear of open drains. */
  const bare = (x, z) => {
    const { item } = world.groundAt(x, z);
    return isSoil(item) && !item.parking && field(x, z).out > DRAIN_WIDTH + 0.1 && !swept.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2]);
  };
  const gust = (x, z, r) => {
    if (!bare(x, z)) return;
    const tone = r.range(180, 250) * (0.6 + 0.4 * open(x, z));
    scatter.put('ground_leaves', x, world.groundAt(x, z).y + BED, z, r.range(0, Math.PI * 2), [1, 1, 1], [tone, tone * r.range(0.93, 1), tone * r.range(0.9, 1)]);
  };
  for (const { x, z, species, radius, platform, setting } of plantRecords(world, cx, cz, 1)) {
    const sheds = SHEDS[species] ?? 0.1;
    const r = new Rng(hash32(Math.round(x * 10), Math.round(z * 10), 'litter'));
    // Families and priests sweep around their trees; under others the leaves lie until somebody burns them.
    if (sheds >= MOULD && !platform && r.chance(setting === 'house' ? 0.6 : 0.95)) {
      const reach = bed(ctx, sheet, x, z, outline(r, Math.min(3, radius * 0.6), drift(world, x, z, radius), 0.17), LEAVES, bare);
      // Single leaves lie across the rim, so that it has no line.
      reach?.forEach((d, k) => {
        const [a, e] = [((k + r.next()) / POINTS) * Math.PI * 2, d * r.range(0.9, 1.25)];
        gust(x + Math.cos(a) * e, z - Math.sin(a) * e, r);
      });
    }
    const loose = sheds * Math.min(9, radius * radius * 0.5);
    for (let k = Math.floor(loose) + (r.chance(loose % 1) ? 1 : 0); k > 0; k--) {
      const [a, d] = [r.range(0, Math.PI * 2), (platform ? PLATFORM_RIM : 0) + radius * 1.1 * Math.sqrt(r.next())];
      gust(x + Math.cos(a) * d, z - Math.sin(a) * d, r);
    }
  }
}
const PLATFORM_RIM = 1.8; // the masonry seat round a large tree, see src/ecology/shapes.js

/** Earth before a door that is swept every morning: smooth and pale, no weeds, no leaves. Returns the places as [x, z, largest radius]. */
function laySwept(ctx, sheet) {
  const { world, openings, cx, cz, field } = ctx;
  const out = [];
  const bare = (x, z) => {
    const { item } = world.groundAt(x, z);
    return isSoil(item) && !item.parking && field(x, z).out > DRAIN_WIDTH + 0.1 && !out.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2]);
  };
  for (const { kind, a, b } of openings) {
    if (kind !== 'door') continue;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; // out of the house, which lies left of a-b
    const r = new Rng(hash32(Math.round(a[0] * 20), Math.round(a[1] * 20), 'swept'));
    const size = r.range(1.1, 1.7);
    const [x, z] = [(a[0] + b[0]) / 2 + n[0] * size * 1.1, (a[1] + b[1]) / 2 + n[1] * size * 1.1];
    if (Math.floor(x / CHUNK) !== cx || Math.floor(z / CHUNK) !== cz || !r.chance(0.7)) continue;
    const reach = bed(ctx, sheet, x, z, outline(r, size, n, 0.1), DUST, bare);
    if (reach) out.push([x, z, Math.max(...reach)]);
  }
  return out;
}

export function layYards(ctx, sheet, scatter) {
  layPads(ctx, sheet);
  layPits(ctx, sheet);
  layLitter(ctx, sheet, scatter, laySwept(ctx, sheet));
}
