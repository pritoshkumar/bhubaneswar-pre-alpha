// Cuts the mapped streets into pieces that have one answer to "who may use this": at the edge of the model, at zone borders and
// where a wall, a house or a barricade stands across the street. Lanes and walking edges are both built from these pieces.
import { lineLength, segIntersect } from '../shared/poly.js';
import { dist, lerp, slice } from './line.js';

export const VEHICLES = ['bicycle', 'motorbike', 'auto', 'rickshaw', 'car'];
const EDGE_GAP = 1.2; // metres kept free before the end of the model and before anything that closes a street
const DEAD_END = 0.6; // a street that ends at a house stops this far from it, so that one can stand at its end

/**
 * -> { nodes: [{ id, x, z, street, end }], pieces: [{ id, edge, a, b, s0, s1, pts, length, foot, modes, zone, zones }], closures }
 * `end` says why a street stops at a node: 'model' (edge of the playable area), 'closed' (wall, gate or barricade) or null.
 * `closures` lists every place where the data put something solid across a street.
 */
export function splitStreets(world, obstacles) {
  const { nodes: streetNodes, edges } = world.streets;
  const nodes = [];
  const pieces = [];
  const closures = [];
  const nodeOf = new Map();
  const addNode = (x, z, street, end) => nodes.push({ id: nodes.length, x, z, street, end }) - 1;
  const streetNode = (n) => {
    if (!nodeOf.has(n)) nodeOf.set(n, addNode(streetNodes[n][0], streetNodes[n][1], n, null));
    return nodeOf.get(n);
  };

  const usable = (e) => e.modes.foot || VEHICLES.some((m) => e.modes[m]);
  const degree = new Map();
  for (const e of edges) if (usable(e)) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  /** Metres to stop before the end of a street that leads up to a house. */
  const stopShort = (pts, node) => {
    if (degree.get(node) > 1) return 0;
    for (let s = 0; s < 4; s += 0.25) if (!isHouse(obstacles.closest(...at(pts, s), DEAD_END).solid)) return s;
    return 0;
  };

  const barricades = new Set(world.barriers.filter((b) => b.kind === 'barricade').map((b) => `barrier:${b.id}`));
  for (const e of edges) {
    if (!usable(e)) continue;
    const total = lineLength(e.pts);
    if (total < 0.05) continue;
    const cuts = cutsOf(world, obstacles, barricades, e);
    // A solid thing across the street takes a bite out of it; borders and the model edge only mark a point.
    const [first, last] = [stopShort(e.pts, e.a), total - stopShort([...e.pts].reverse(), e.b)];
    const marks = [{ s: first, kind: 'start' }, ...cuts.filter((c) => c.s > first && c.s < last), { s: last, kind: 'finish' }];
    let open = null; // node where the last piece ended, while the street goes on from there
    for (let i = 0; i + 1 < marks.length; i++) {
      const [m, n] = [marks[i], marks[i + 1]];
      const mid = at(e.pts, (m.s + n.s) / 2);
      const passable = n.s - m.s > 1e-6 && world.inCoverage(...mid) && !obstacles.inside(...mid).some((s) => !s.startsWith('water:'));
      if (!passable) {
        open = null;
        continue;
      }
      let from = m.s;
      let to = n.s;
      const solidStart = m.kind === 'solid' || m.kind === 'model';
      const solidEnd = n.kind === 'solid' || n.kind === 'model';
      if (solidStart) from += EDGE_GAP;
      if (solidEnd) to -= EDGE_GAP;
      if (m.kind === 'solid' || n.kind === 'solid') {
        const c = m.kind === 'solid' ? m : n;
        if (!closures.some((k) => k.edge === e.id && Math.abs(k.s - c.s) < 0.01)) {
          const p = at(e.pts, c.s);
          closures.push({ edge: e.id, way: e.way, s: c.s, at: p, solid: c.solid });
        }
      }
      if (to - from < 0.3) {
        open = null;
        continue;
      }
      const pts = slice(e.pts, from, to);
      const end = (k) => (k === 'model' ? 'model' : k === 'solid' ? 'closed' : null);
      const outer = (node, short, p) => (short ? addNode(...p, node, 'closed') : streetNode(node));
      const a = m.kind === 'start' ? outer(e.a, first > 0, pts[0]) : open && m.kind === 'zone' ? open : addNode(...pts[0], null, end(m.kind));
      const b = n.kind === 'finish' ? outer(e.b, last < total, pts[pts.length - 1]) : addNode(...pts[pts.length - 1], null, end(n.kind));
      const zones = world.zonesAt(mid[0], mid[1]);
      const modes = {};
      for (const v of VEHICLES) modes[v] = Boolean(e.modes[v]) && zones.every((z) => z.vehicles.includes(v));
      pieces.push({
        id: pieces.length, edge: e.id, a, b, s0: from, s1: to, pts, length: lineLength(pts), foot: e.modes.foot, modes,
        zone: (zones.find((z) => z.kind === 'temple_precinct') ?? zones[0])?.id ?? null,
      });
      open = b;
    }
  }
  return { nodes, pieces, closures };
}

const isHouse = (solid) => Boolean(solid?.startsWith('building:'));

function at(pts, s) {
  let left = s;
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i]);
    if (left <= l || i === pts.length - 1) return lerp(pts[i - 1], pts[i], l > 0 ? Math.min(1, left / l) : 0);
    left -= l;
  }
  return pts[0];
}

/** Distances along the edge where something changes: { s, kind: 'zone' | 'model' | 'solid', solid }. */
function cutsOf(world, obstacles, barricades, e) {
  const cuts = [];
  let s = 0;
  for (let i = 1; i < e.pts.length; i++) {
    const [a, b] = [e.pts[i - 1], e.pts[i]];
    const l = dist(a, b);
    const cross = (ring, kind) => {
      for (let k = 0; k < ring.length; k++) {
        const hit = segIntersect(a, b, ring[k], ring[(k + 1) % ring.length]);
        if (hit) cuts.push({ s: s + hit.t * l, kind });
      }
    };
    cross(world.meta.coverage, 'model');
    const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    for (const z of world.query('zones', ...box)) cross(z.ring, 'zone');
    // The barricades that mark the end of the model are expected; anything else across a street is worth a report.
    for (const w of obstacles.bars(a, b)) cuts.push({ s: s + w.t * l, kind: barricades.has(w.solid) ? 'model' : 'solid', solid: w.solid });
    s += l;
  }
  cuts.sort((p, q) => p.s - q.s || RANK[q.kind] - RANK[p.kind]);
  // Several marks at one spot (a wall that stands on a zone border) count once; the strongest wins.
  const out = [];
  for (const c of cuts) {
    if (c.s < 0.02 || c.s > s - 0.02) continue;
    const last = out[out.length - 1];
    const reach = last && (last.kind !== 'zone' || c.kind !== 'zone') ? 0.6 : 0.02;
    if (last && c.s - last.s < reach) {
      if (RANK[c.kind] > RANK[last.kind]) out[out.length - 1] = c;
    } else out.push(c);
  }
  return out;
}

const RANK = { zone: 0, model: 1, solid: 2 };
