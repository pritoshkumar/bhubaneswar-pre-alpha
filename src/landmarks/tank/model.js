// Reads a mapped tank outline and decides, edge by edge, what its bank is built like. The outline is used exactly as
// mapped (ledger C-04: never forced into a rectangle). Everything this file adds to it is MODELLED: OSM maps no steps, wall,
// bank height or water level for any tank here.
//
// Offsets are measured across the shoreline: positive = towards land, negative = towards open water.
import { closestOnRing, contains, dedupeRing, isSelfIntersecting, orientedBox, outwardNormal, toCCW } from '../../shared/poly.js';
import { hash32 } from '../../shared/rng.js';

export const STEP = Object.freeze({ rise: 0.2, run: 0.32, below: 3 });
export const COPING = Object.freeze({ width: 0.45, height: 0.22 }); // walkers step over it, vehicles do not
export const LANDING = 0.4;
/**
 * false: the flight descends inside the mapped outline, so the waterline at stepped banks lies about 3.5 m further in than mapped.
 *        Works with collision as it is, because inside a water body the base floor is the bed, not the terrain.
 * true:  the flight is cut into the bank and the water meets it on the mapped outline. Nearer to the map, but usable only once the
 *        walker's base floor asks floorAt() first: outside the outline groundAt() is terrain, which lies above the treads.
 */
export const CUT_INTO_BANK = false;
export const PARAPET = Object.freeze({ width: 0.4, height: 0.5 }); // above STEP_UP, so nobody walks off a sheer edge
const BANK = 6; // metres of 'bank' ground the geodata pipeline leaves around a landmark tank
const FREEBOARD = 0.06;
const LANDING_ROOM = 2;

const EVIDENCE = {
  road_ghat: 'IMG-BIND-AERIAL (2021): continuous steps clear on the bank along the road; F-BIND-002 dressed laterite',
  garden: 'F-BIND-007 and way/489289443: garden touches this edge; IMG-BIND-AERIAL shows it vegetated, no steps claimed',
  worn: 'IMG-BIND-AERIAL shows a vegetated edge; revetment assumed',
  flight: 'F-BIND-002: record says stepped ghats on all sides; position and width assumed',
  other_tank: 'no source for this tank edge; revetment and flights assumed',
};

const cache = new WeakMap();

export function tankModel(world, water) {
  if (!cache.has(world)) cache.set(world, new Map());
  const store = cache.get(world);
  if (!store.has(water.id)) store.set(water.id, build(world, water));
  return store.get(water.id);
}

/** Free 'bank' ground from the shoreline outward along m, metres. */
function roomAt(world, p, m) {
  const l = Math.hypot(...m);
  let room = 0;
  for (let o = 0.25; o <= BANK; o += 0.25) {
    const [x, z] = [p[0] + (m[0] / l) * o, p[1] + (m[1] / l) * o];
    if (world.groundAt(x, z).kind !== 'bank' || world.waterAt(x, z)) break;
    if (world.query('buildings', x, z, x, z).some((b) => contains(b.ring, x, z))) break;
    room = o;
  }
  return room / l; // in units of m, because offsets are multiplied by m
}

function edgeClass(world, water, a, b, n) {
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const out = [mid[0] + n[0] * 3, mid[1] + n[1] * 3];
  if (world.query('green', ...out, ...out).some((g) => (g.kind === 'park' || g.kind === 'garden') && contains(g.outer, ...out))) return 'garden';
  if (water.landmark !== 'bindusagar') return 'worn';
  const temple = world.landmarks.ananta_vasudeva?.anchor;
  if (!temple) return 'worn';
  const street = world.nearestStreet(...mid, { maxDist: 45 });
  if (!street || (street.x - mid[0]) * n[0] + (street.z - mid[1]) * n[1] <= 0) return 'worn';
  // The stepped bank is the long side towards Ananta Vasudeva (F-AV-002: the temple stands on the eastern embankment).
  const box = orientedBox(water.outer);
  const sign = (temple[0] - box.cx) * box.v[0] + (temple[1] - box.cz) * box.v[1] > 0 ? 1 : -1;
  return sign * (n[0] * box.v[0] + n[1] * box.v[1]) > 0.5 ? 'steps' : 'worn';
}

function build(world, water) {
  const ring = toCCW(dedupeRing(water.outer));
  const count = ring.length;
  const wide = orientedBox(ring).hv > 7; // half width; a flight reaches about 3.5 m into a tank whose bank has no room
  const normals = ring.map((a, i) => outwardNormal(a, ring[(i + 1) % count]));
  const nodes = [];
  const spans = [];
  let s = 0;
  const add = (p, m) => nodes.push({ p, m, s });
  for (let i = 0; i < count; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % count];
    const n = normals[i];
    const before = normals[(i + count - 1) % count];
    const k = Math.max(0.5, 1 + before[0] * n[0] + before[1] * n[1]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const cls = edgeClass(world, water, a, b, n);
    add(a, [(before[0] + n[0]) / k, (before[1] + n[1]) / k]);
    const cuts = interior(water, i, l, cls, wide);
    const start = s;
    for (let j = 0; j <= cuts.length; j++) {
      const flight = cuts[j - 1]?.opens === true;
      const from = nodes.length - 1;
      const kind = cls === 'steps' || flight ? 'steps' : cls;
      const why = cls === 'garden' ? 'garden' : cls === 'steps' ? 'road_ghat' : water.landmark !== 'bindusagar' ? 'other_tank' : flight ? 'flight' : 'worn';
      spans.push({ from, to: from + 1, cls: kind, edge: i, flight, src: 'modelled', evidence: EVIDENCE[why], tint: 0.9 + (0.1 * (hash32(water.id, i, j) % 1000)) / 1000 });
      if (j < cuts.length) {
        s = start + cuts[j].at;
        const t = cuts[j].at / l;
        add([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n);
      }
    }
    s = start + l;
  }
  spans.at(-1).to = 0;
  const level = water.y;
  let drop = 0;
  for (const node of nodes) {
    node.room = roomAt(world, node.p, node.m);
    node.top = Math.max(world.terrainAt(...node.p), level + 0.5);
    drop = Math.max(drop, node.top - level);
  }
  const above = Math.max(1, Math.ceil((drop - FREEBOARD) / STEP.rise - 1e-9));
  for (const span of spans) {
    // An assumed flight needs ground to arrive on; the documented road ghat stays whatever the room.
    if (span.flight && Math.min(nodes[span.from].room, nodes[span.to].room) < LANDING_ROOM && nodes.some((n) => n.room > 0)) {
      Object.assign(span, { cls: 'worn', flight: false, evidence: water.landmark === 'bindusagar' ? EVIDENCE.worn : EVIDENCE.other_tank });
    }
  }
  const flightWidth = LANDING + above * STEP.run;
  for (const node of nodes) {
    node.steps = Math.min(CUT_INTO_BANK ? flightWidth : LANDING, node.room - COPING.width);
    node.wall = Math.min(0.27, node.room - PARAPET.width);
    node.rise = (node.top - level - FREEBOARD) / above;
  }
  const model = { water, ring, nodes, spans, above, level, length: s };
  model.shore = shoreRing(model);
  return model;
}

/** Extra nodes on one ring edge: about every 9 m for weathering, clear of the corners, and the ends of modelled flights. */
function interior(water, i, l, cls, wide) {
  const CLEAR = 7;
  const out = [];
  if (cls === 'worn' && wide && l >= 26) {
    const flights = Math.max(1, Math.round(l / 60));
    for (let f = 0; f < flights; f++) {
      const jitter = ((hash32(water.id, 'flight', i, f) % 1000) / 1000 - 0.5) * 0.3;
      const c = Math.min(l - CLEAR - 3, Math.max(CLEAR + 3, ((f + 0.5 + jitter) * l) / flights));
      out.push({ at: c - 2.4, opens: true }, { at: c + 2.4 });
    }
  }
  const flights = [...out];
  const n = Math.floor((l - 2 * CLEAR) / 9);
  for (let j = 0; j <= n && l > 2 * CLEAR + 4; j++) {
    const at = CLEAR + ((l - 2 * CLEAR) * j) / Math.max(1, n);
    if (!flights.some((f) => Math.abs(f.at - at) < 5)) out.push({ at });
  }
  return out.sort((a, b) => a.at - b.at);
}

export const place = (node, o) => [node.p[0] + node.m[0] * o, node.p[1] + node.m[1] * o];

/** Offset at which open water starts for a span class. */
export const waterlineOffset = (model, node, cls) => (cls === 'steps' ? node.steps - LANDING - model.above * STEP.run : node.wall - 0.3);

/** The line where water meets stone; it never lies outside the mapped outline. */
function shoreRing(model) {
  const pts = [];
  for (const span of model.spans) {
    for (const node of [model.nodes[span.from], model.nodes[span.to]]) pts.push(place(node, Math.min(0, waterlineOffset(model, node, span.cls))));
  }
  const ring = dedupeRing(pts, 0.01, true);
  return isSelfIntersecting(ring) ? model.ring : ring;
}

/**
 * Treads of a stepped span from land to water, as offsets at both nodes: [{ part, o: [[outer, inner] at from, at to], y }].
 */
export function treads(model, span) {
  const ends = [model.nodes[span.from], model.nodes[span.to]];
  const row = (part, outer, inner, y) => ({ part, o: ends.map((n) => [n.steps + outer, n.steps + inner]), y: ends.map(y) });
  const out = [row('coping', COPING.width, 0, (n) => n.top + COPING.height), row('landing', 0, -LANDING, (n) => n.top)];
  for (let k = 1; k <= model.above + STEP.below; k++) {
    out.push(row(k < model.above ? 'dry' : 'wet', -LANDING - (k - 1) * STEP.run, -LANDING - k * STEP.run, (n) => n.top - k * n.rise));
  }
  return out;
}

/** Every span with where it is, what it is and why. Nothing here may be shown as surveyed. */
export function describe(model) {
  return model.spans.map((q) => {
    const [a, b] = [model.nodes[q.from], model.nodes[q.to]];
    return { from: a.p, to: b.p, length: Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]), cls: q.cls, outline: 'mapped', treatment: q.src, evidence: q.evidence, room: Math.min(a.room, b.room) };
  });
}

/** The landmark tank whose outline is nearest to a point. */
export function nearestTank(world, x, z) {
  let best = null;
  for (const w of world.water) {
    if (!w.landmark) continue;
    const { d } = closestOnRing(w.outer, x, z);
    if (!best || d < best.d) best = { water: w, d };
  }
  return best;
}
