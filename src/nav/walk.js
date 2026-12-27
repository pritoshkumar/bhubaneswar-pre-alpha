// The walking graph: mapped streets and paths, every precinct gate, and the open ground of precinct courts and parks.
// Nothing here adds a street. The only edges without a mapped street are short straight steps over ground that is free in the data:
// through a gate opening, from a gate to the nearest street, and across a court or a lawn.
import { bbox, closestOnRing, contains, lineLength, outwardNormal, signedArea, toCCW } from '../shared/poly.js';
import { dist, lerp, slice, step } from './line.js';
import { LineIndex } from './spatial.js';

export const GATE_STEP = 1.5; // metres between a gate centre and the nodes on either side of it
const GATE_REACH = 25; // a gate farther than this from any street is reported, not linked
const CLEAR = 0.45; // free radius asked for around a walker on open ground
const PARKS = new Set(['park', 'garden', 'playground']);
const EDGE_WALK = 0.5; // a walker without a footway keeps this far from the edge of the paving
const JOIN = 0.75; // stops on a street closer together than this share a node

/**
 * -> { nodes: [{ id, x, z, kind, edges: [ids], end, gate?, area? }],
 *      edges: [{ id, kind, a, b, pts, length, width, streetEdge, zone, offset: { left, right }, area }], gates, areas, gaps }
 * node kinds: street, gate_out, gate, gate_in, ground. edge kinds: street, gate, link (street to gate), ground.
 * offset: how far somebody who keeps left walks from the centre line, going a->b (left) and going b->a (right).
 */
export function buildWalkGraph(world, split, obstacles) {
  const nodes = [];
  const edges = [];
  const gaps = [];
  const addNode = (x, z, kind, extra) => nodes.push({ id: nodes.length, x, z, kind, edges: [], end: null, ...extra }) - 1;
  const addEdge = (kind, a, b, pts, extra) => {
    const id = edges.length;
    edges.push({ id, kind, a, b, pts, length: lineLength(pts), width: 0, streetEdge: null, piece: null, zone: null, offset: { left: 0, right: 0 }, area: null, ...extra });
    nodes[a].edges.push(id);
    if (b !== a) nodes[b].edges.push(id);
  };

  const foot = split.pieces.filter((p) => p.foot);
  const index = new LineIndex(foot);
  const stops = new Map(foot.map((p) => [p, []])); // piece -> [{ s, node }], places on a street that need a node of their own
  const replaced = new Map(foot.map((p) => [p, []])); // piece -> [[s0, s1]], stretches that the edges of a gate stand for
  const stopAt = (piece, s) => {
    const list = stops.get(piece);
    let stop = list.find((k) => Math.abs(k.s - s) < JOIN);
    if (!stop) list.push((stop = { s, node: -1 }));
    return stop;
  };
  const links = []; // { kind, a, b, zone, area }; a and b are node ids or stops

  const gates = findGates(world);
  for (const g of gates) {
    g.outNode = addNode(...g.out, 'gate_out', { gate: g.id });
    g.midNode = addNode(...g.at, 'gate', { gate: g.id });
    g.inNode = addNode(...g.in, 'gate_in', { gate: g.id });
    let outside = 0;
    for (const h of index.within(...g.at, 0.4)) {
      // A path that runs through the gate: the gate's own nodes take over between a step before and a step behind it.
      for (const way of [1, -1]) {
        const reach = way > 0 ? h.item.length - h.s : h.s;
        if (reach < 0.5) continue;
        const [q] = slice(h.item.pts, Math.max(0, Math.min(h.item.length - 0.01, h.s + way * Math.min(1, reach))), h.item.length);
        const out = (q[0] - g.at[0]) * g.dir[0] + (q[1] - g.at[1]) * g.dir[1] > 0;
        const s = h.s + way * Math.min(GATE_STEP + 1, reach);
        replaced.get(h.item).push(way > 0 ? [h.s, s] : [s, h.s]);
        links.push({ kind: out ? 'link' : 'ground', a: out ? g.outNode : g.inNode, b: stopAt(h.item, s), zone: out ? null : g.zone, area: out ? null : g.area });
        outside += out ? 1 : 0;
      }
    }
    if (outside) continue;
    const hits = index.within(...g.out, GATE_REACH, (p) => g.zone === null || p.zone !== g.zone).filter((h) => obstacles.free(g.out, [h.x, h.z], CLEAR - 0.1));
    const taken = [];
    for (const h of hits) {
      if (h.d > hits[0].d * 1.5 + 3 || taken.length === 3) break;
      if (taken.some((p) => dist(p, [h.x, h.z]) < 2)) continue;
      taken.push([h.x, h.z]);
      links.push({ kind: 'link', a: g.outNode, b: stopAt(h.item, h.s), zone: null, area: null });
    }
    if (!hits.length) {
      const [near] = index.within(...g.out, 200);
      gaps.push({
        kind: 'gate', id: g.id, street: near?.item.edge ?? null, at: g.out,
        why: !near ? 'no street within 200 m' : near.d > GATE_REACH ? `the nearest street is ${near.d.toFixed(1)} m away at ${near.x.toFixed(1)}, ${near.z.toFixed(1)}` : 'something solid stands between the gate and the street',
      });
    }
  }

  const areas = findAreas(world);
  for (const area of areas) {
    const { points, clear, pairs } = lattice(area, obstacles);
    const ids = points.map((p, i) => addNode(...p, 'ground', { area: area.id, clear: clear[i] }));
    for (const [i, j] of pairs) links.push({ kind: 'ground', a: ids[i], b: ids[j], zone: area.zone, area: area.id });
    const nearest = (p, reach, count) => {
      const list = [];
      points.forEach((q, i) => {
        const d = dist(p, q);
        if (d < reach) list.push({ i, d });
      });
      list.sort((u, v) => u.d - v.d || u.i - v.i);
      return list.slice(0, 12).filter((c) => obstacles.free(p, points[c.i], CLEAR - 0.1)).slice(0, count);
    };
    for (const g of gates) if (g.area === area.id) for (const c of nearest(g.in, area.step * 2.2, 4)) links.push({ kind: 'ground', a: g.inNode, b: ids[c.i], zone: area.zone, area: area.id });
    // Mapped paths inside the area, and streets along an area that has no fence.
    const box = bbox(area.ring);
    for (const p of foot) {
      const b = bbox(p.pts);
      if (b.maxX < box.minX - 8 || b.minX > box.maxX + 8 || b.maxZ < box.minZ - 8 || b.minZ > box.maxZ + 8) continue;
      const n = Math.max(1, Math.round(p.length / 8));
      for (let k = 0; k <= n; k++) {
        const s = Math.min((p.length * k) / n, p.length - 0.01);
        if (replaced.get(p).some(([lo, hi]) => s > lo && s < hi)) continue;
        const [q] = slice(p.pts, s, p.length);
        const within = contains(area.ring, ...q);
        if (!within && (area.zone !== null || closestOnRing(area.ring, ...q).d > 7)) continue;
        for (const c of nearest(q, area.step * 1.6 + (within ? 0 : 4), 2)) links.push({ kind: 'ground', a: stopAt(p, s), b: ids[c.i], zone: area.zone, area: area.id });
      }
    }
  }

  const streetNodes = new Map();
  const nodeAt = (id) => {
    if (!streetNodes.has(id)) streetNodes.set(id, addNode(split.nodes[id].x, split.nodes[id].z, 'street', { street: split.nodes[id].street, end: split.nodes[id].end }));
    return streetNodes.get(id);
  };
  for (const p of foot) {
    const e = world.streets.edges[p.edge];
    const extra = { streetEdge: p.edge, piece: p.id, zone: p.zone, width: e.width + e.footpath.left + e.footpath.right, offset: walkOffsets(e) };
    const cutOut = (s0, s1) => replaced.get(p).some(([lo, hi]) => (s0 + s1) / 2 > lo && (s0 + s1) / 2 < hi);
    // The end nodes are made only when something reaches them, so a path that ends in a gate leaves no loose stub.
    let [node, s0] = [() => nodeAt(p.a), 0];
    const upTo = (next, s) => {
      if (!cutOut(s0, s)) addEdge('street', node(), next(), slice(p.pts, s0, s), extra);
      [node, s0] = [next, s];
    };
    for (const k of stops.get(p).sort((u, v) => u.s - v.s)) {
      if (k.s < JOIN) k.node = nodeAt(p.a);
      else if (k.s > p.length - JOIN) k.node = nodeAt(p.b);
      else {
        const [q] = slice(p.pts, k.s, p.length);
        k.node = addNode(...q, 'street', { street: null });
        upTo(() => k.node, k.s);
      }
    }
    upTo(() => nodeAt(p.b), p.length);
  }

  for (const g of gates) {
    addEdge('gate', g.outNode, g.midNode, [g.out, g.at], { width: g.width, gate: g.id });
    addEdge('gate', g.midNode, g.inNode, [g.at, g.in], { width: g.width, gate: g.id, zone: g.zone });
  }
  const seen = new Set();
  for (const l of links) {
    const [a, b] = [l.a, l.b].map((k) => (typeof k === 'number' ? k : k.node));
    const tag = Math.min(a, b) * 1e6 + Math.max(a, b);
    if (a === b || seen.has(tag)) continue;
    seen.add(tag);
    const [p, q] = [[nodes[a].x, nodes[a].z], [nodes[b].x, nodes[b].z]];
    addEdge(l.kind, a, b, [p, q], { zone: l.zone, area: l.area, width: 2 * Math.max(CLEAR, roomBetween(p, q, nodes[a].clear, nodes[b].clear, obstacles)) });
  }

  const kept = keepReachable(nodes, edges);
  for (const g of gates) for (const k of ['outNode', 'midNode', 'inNode']) g[k] = kept.renumber.get(g[k]);
  return { nodes: kept.nodes, edges: kept.edges, gates, areas, gaps };
}

/** Walking line of somebody who keeps left: middle of the footway, else just inside the edge of the paving. */
function walkOffsets(e) {
  const side = (path) => (path >= 0.8 ? e.width / 2 + path / 2 : Math.max(0, e.width / 2 - EDGE_WALK));
  return { left: side(e.footpath.left), right: side(e.footpath.right) };
}

function findGates(world) {
  const out = [];
  const add = (id, area, zone, at, dir, width, extra) =>
    out.push({ id, area, zone, at: [...at], out: step(at, dir, GATE_STEP), in: step(at, dir, -GATE_STEP), dir: [...dir], width, ...extra });
  for (const [name, l] of Object.entries(world.landmarks)) {
    for (const g of l.precinct?.gates ?? []) add(`${name}:${g.id}`, `precinct:${name}`, zoneOf(world, name), g.at, g.outDir, g.width, { landmark: name, name: g.name, src: g.src });
  }
  for (const f of world.barriers) {
    (f.gates ?? []).forEach((g, i) => {
      if (out.some((k) => dist(k.at, g.at) < 1.5)) return; // the gate of a precinct, already in the list
      const park = world.green.areas.find((a) => PARKS.has(a.kind) && (contains(a.outer, ...g.at) || closestOnRing(a.outer, ...g.at).d < 2));
      if (!park) return;
      const ring = toCCW(f.closed ? f.pts : park.outer);
      const c = closestOnRing(ring, ...g.at);
      add(`${f.id}:${i}`, `green:${park.id}`, null, g.at, outwardNormal(ring[c.i], ring[(c.i + 1) % ring.length]), g.width, { landmark: null, name: park.name ?? null, src: f.src });
    });
  }
  return out;
}

const zoneOf = (world, landmark) => world.zones.find((z) => z.landmark === landmark && z.kind === 'temple_precinct')?.id ?? null;

function findAreas(world) {
  const out = [];
  for (const [name, l] of Object.entries(world.landmarks)) if (l.precinct) out.push({ id: `precinct:${name}`, ring: l.precinct.ring, zone: zoneOf(world, name) });
  for (const a of world.green.areas) if (PARKS.has(a.kind)) out.push({ id: `green:${a.id}`, ring: a.outer, zone: null });
  // Big lawns get by with a wider grid; courts are full of corners.
  return out.filter((a) => a.ring.some((p) => world.inCoverage(...p))).map((a) => ({ ...a, step: a.zone === null && Math.abs(signedArea(a.ring)) > 8000 ? 6 : 4 }));
}

/** Points on a regular grid over the free ground of an area, and the pairs of neighbours that can be walked in a straight line. */
function lattice(area, obstacles) {
  const b = bbox(area.ring);
  const points = [];
  const clear = [];
  const at = new Map();
  const [i0, i1] = [Math.ceil(b.minX / area.step), Math.floor(b.maxX / area.step)];
  const [j0, j1] = [Math.ceil(b.minZ / area.step), Math.floor(b.maxZ / area.step)];
  const width = i1 - i0 + 3;
  const key = (i, j) => (j - j0 + 1) * width + (i - i0 + 1);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const p = [i * area.step, j * area.step];
      if (!contains(area.ring, ...p)) continue;
      const room = obstacles.clearance(...p, 6);
      if (room < CLEAR) continue;
      at.set(key(i, j), points.length);
      points.push(p);
      clear.push(room);
    }
  }
  const pairs = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const a = at.get(key(i, j));
      if (a === undefined) continue;
      for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const c = at.get(key(i + di, j + dj));
        if (c === undefined) continue;
        // Clearance changes by at most a metre per metre, so two roomy ends prove the step between them.
        const sure = clear[a] + clear[c] - dist(points[a], points[c]) >= 2 * CLEAR;
        if (sure || obstacles.free(points[a], points[c], CLEAR)) pairs.push([a, c]);
      }
    }
  }
  return { points, clear, pairs };
}

/** Free half width along a straight step: from the clearance at both ends where that is enough, else measured. */
function roomBetween(p, q, clearP, clearQ, obstacles) {
  if (clearP !== undefined && clearQ !== undefined) {
    const sure = (clearP + clearQ - dist(p, q)) / 2;
    if (sure >= 1) return Math.min(2, sure);
  }
  return Math.min(...[0.25, 0.5, 0.75].map((t) => obstacles.clearance(...lerp(p, q, t), 2)));
}

/** Open ground that no gate or street leads to is dropped; mapped streets stay even when they are islands. */
function keepReachable(nodes, edges) {
  const reached = new Uint8Array(nodes.length);
  const stack = nodes.filter((n) => n.kind === 'street').map((n) => n.id);
  for (const id of stack) reached[id] = 1;
  while (stack.length) {
    for (const id of nodes[stack.pop()].edges) {
      for (const n of [edges[id].a, edges[id].b]) {
        if (reached[n]) continue;
        reached[n] = 1;
        stack.push(n);
      }
    }
  }
  const renumber = new Map();
  const outNodes = [];
  for (const { clear, ...n } of nodes) if (reached[n.id] || n.kind.startsWith('gate')) renumber.set(n.id, outNodes.push({ ...n, id: outNodes.length, edges: [] }) - 1);
  const outEdges = [];
  for (const e of edges) {
    if (!renumber.has(e.a) || !renumber.has(e.b)) continue;
    const id = outEdges.length;
    outEdges.push({ ...e, id, a: renumber.get(e.a), b: renumber.get(e.b) });
    outNodes[renumber.get(e.a)].edges.push(id);
    if (e.a !== e.b) outNodes[renumber.get(e.b)].edges.push(id);
  }
  return { nodes: outNodes, edges: outEdges, renumber };
}
