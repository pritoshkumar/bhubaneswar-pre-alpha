// Wheel tracks on open ground where vehicles stand and turn (ground polygons with `parking: true`). That vehicles use the places is what the
// data say; where each of them drove is MODELLED: from the way in to a free spot, in one easy curve.
import { value2 } from '../shared/noise.js';
import { bbox, centroid, signedArea } from '../shared/poly.js';
import { hash32, Rng } from '../shared/rng.js';
import { CHUNK } from '../world/world.js';
import { alignedUv, flat, isSoil, isSquare, topOf } from './paving.js';
import { boundsOf, carve, regionArea } from './region.js';
import { FILM } from './sheet.js';
import { smooth } from './streets.js';

const PER_VEHICLE = [130, 260]; // square metres of bare and of paved ground for every pair of tracks
const TYRE = 0.21; // metres, from where the soil begins to be pressed to where it ends
const STRIDE = 2.2; // metres between two corners of a track
const FADE = 3; // metres over which a track begins and ends
const GAUGES = [1.35, 1.35, 1.1, 0]; // metres between the wheels: cars, auto-rickshaws and, with a single track, two-wheelers

/** Parking polygons of the world joined to places: pieces of one kind of surface that touch across the borders of chunks. */
function places(world) {
  const pieces = world.ground.filter((g) => g.parking).map((g) => ({ g, b: bbox(g.outer), bare: isSoil(g), place: null }));
  const out = [];
  const touch = (p, q) => p.minX < q.maxX + 0.3 && p.maxX > q.minX - 0.3 && p.minZ < q.maxZ + 0.3 && p.maxZ > q.minZ - 0.3;
  for (const first of pieces) {
    if (first.place) continue;
    const place = [first];
    first.place = place;
    for (const m of place) {
      for (const q of pieces) {
        if (q.place || q.bare !== first.bare || !touch(m.b, q.b)) continue;
        q.place = place;
        place.push(q);
      }
    }
    out.push(place);
  }
  return out;
}

/** The way in: the modelled drive if the data have one, else the corner of the place that lies nearest to a street. */
function entrance(world, place) {
  const drive = place.find(({ g }) => g.kind === 'service' || g.kind === 'verge');
  if (drive) return centroid(drive.g.outer);
  let best = [Infinity, null];
  for (const { g, b } of place) {
    const lanes = world.query('ground', b.minX - 12, b.minZ - 12, b.maxX + 12, b.maxZ + 12).filter((q) => q.kind === 'lane' || q.kind === 'carriageway' || q.kind === 'junction');
    for (const p of g.outer) {
      for (const lane of lanes) for (const q of lane.outer) {
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best[0]) best = [d, p];
      }
    }
  }
  return best[1] ?? centroid(place[0].g.outer);
}

const cache = new WeakMap();

/**
 * Tracks of a world by chunk: "cx,cz" -> [{ p, q: ends of a stretch, n, m: directions across it, kp, kq: share of light it takes there,
 * ring, box: its outline, age: how many are older }].
 */
function tracksOf(world) {
  let byChunk = cache.get(world);
  if (byChunk) return byChunk;
  cache.set(world, (byChunk = new Map()));
  let age = 0;
  for (const place of places(world)) {
    const area = place.reduce((s, { g }) => s + Math.abs(signedArea(g.outer)), 0);
    const box = bbox(place.flatMap(({ g }) => g.outer));
    const from = entrance(world, place);
    const r = new Rng(hash32(Math.round(box.minX), Math.round(box.minZ), 'tracks'));
    const inside = (p) => Boolean(world.groundAt(p[0], p[1]).item?.parking);
    const { bare } = place[0];
    for (let k = Math.round(area / PER_VEHICLE[bare ? 0 : 1]); k > 0; k--) {
      let to = null;
      for (let t = 0; t < 12 && !to; t++) {
        const p = [r.range(box.minX, box.maxX), r.range(box.minZ, box.maxZ)];
        if (inside(p)) to = p;
      }
      if (!to) continue;
      const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
      const bow = r.range(-0.35, 0.35);
      const bend = [from[0] + dx * 0.5 - dz * bow, from[1] + dz * 0.5 + dx * bow];
      const gauge = r.pick(GAUGES);
      const dark = (bare ? 0.13 : 0.07) * r.range(0.6, 1.25);
      const length = Math.hypot(dx, dz) * (1 + bow * bow);
      const n = Math.max(3, Math.round(length / STRIDE));
      const seen = (k) => dark * Math.min(1, (k * length) / n / FADE, ((n - k) * length) / n / FADE);
      const at = (k) => {
        const [t, u] = [k / n, 1 - k / n];
        const [tx, tz] = [u * (bend[0] - from[0]) + t * (to[0] - bend[0]), u * (bend[1] - from[1]) + t * (to[1] - bend[1])];
        const l = Math.hypot(tx, tz) || 1;
        return { p: [u * u * from[0] + 2 * u * t * bend[0] + t * t * to[0], u * u * from[1] + 2 * u * t * bend[1] + t * t * to[1]], n: [tz / l, -tx / l] };
      };
      for (let i = 0; i < n; i++) {
        const [a, b] = [at(i), at(i + 1)];
        for (const side of gauge ? [-gauge / 2, gauge / 2] : [0]) {
          const [p, q] = [a, b].map((c) => [c.p[0] + c.n[0] * side, c.p[1] + c.n[1] * side]);
          const middle = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          if (!inside(middle) || !inside(p) || !inside(q)) continue;
          const home = `${Math.floor(middle[0] / CHUNK)},${Math.floor(middle[1] / CHUNK)}`;
          if (!byChunk.has(home)) byChunk.set(home, []);
          const ring = [[p, a.n, -1], [q, b.n, -1], [q, b.n, 1], [p, a.n, 1]].map(([e, d, w]) => [e[0] + (d[0] * w * TYRE) / 2, e[1] + (d[1] * w * TYRE) / 2]);
          byChunk.get(home).push({ p, q, n: a.n, m: b.n, kp: seen(i), kq: seen(i + 1), bare, ring, box: boundsOf(ring), age: age++ });
        }
      }
    }
  }
  return byChunk;
}

const LEFT_OVER = 0.01; // square metres; smaller pieces of a track between others are not worth drawing

/**
 * Draws the tracks of a chunk above the soil or the paving, in the colour of what they lie on and darkest along their middle. Many follow the
 * same way; where an older one lies already the next is left out.
 */
export function layTracks(ctx, sheet) {
  const { world, cx, cz, soil, tops } = ctx;
  const { terrainAt } = world;
  const tracks = tracksOf(world);
  const mine = tracks.get(`${cx},${cz}`);
  if (!mine) return;
  const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((k) => tracks.get(`${cx + i},${cz + k}`) ?? []));
  const c = [0, 0, 0, 0];
  for (const { p, q, n, m, kp, kq, bare, box, age } of mine) {
    const halfway = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const { item } = world.groundAt(...halfway);
    const below = bare ? soil : tops.get(item);
    const corner = (e, d, w, dark) => {
      const [x, z] = [e[0] + d[0] * w, e[1] + d[1] * w];
      const found = sheet.colorAt(...below, x, z, c);
      const lift = (bare ? FILM : found ? sheet.hitY - terrainAt(x, z) : topOf(item)) + FILM; // the soils have tongues that lie a film above it
      if (!found) c.fill(220);
      const k = 1 - dark * smooth(0.15, 0.6, value2(x * 0.17, z * 0.17, 91)); // dust has blown over it in places
      return [x, z, lift, c[0] * k, c[1] * k, c[2] * k, c[3]];
    };
    const h = TYRE / 2;
    const soilAt = ([x, z]) => (sheet.colorAt(...below, x, z, c) ? sheet.matHit : -1);
    const mat = bare ? soilAt(halfway) : flat(item.mat);
    // Lost where one soil gives way to another.
    if (bare && (mat < 0 || [[p, n], [q, m]].some(([e, d]) => [-h, h].some((w) => soilAt([e[0] + d[0] * w, e[1] + d[1] * w]) !== mat)))) continue;
    const uv = !bare && isSquare(item) ? alignedUv(ctx, item) : null;
    const [left, middle, right] = [[corner(p, n, h, 0), corner(q, m, h, 0)], [corner(p, n, 0, kp), corner(q, m, 0, kq)], [corner(p, n, -h, 0), corner(q, m, -h, 0)]];
    const older = around.filter((o) => o.age < age && o.box.minX < box.maxX && o.box.maxX > box.minX && o.box.minZ < box.maxZ && o.box.maxZ > box.minZ);
    for (const [a, b] of [[left, middle], [middle, right]]) {
      let rest = [{ outer: [b[0], b[1], a[1], a[0]], holes: [], convex: true }];
      for (const { ring } of older) rest = carve(rest, ring).outside;
      for (const r of rest) if (regionArea(r) > LEFT_OVER) sheet.lay(r.outer, mat, uv);
    }
  }
}
