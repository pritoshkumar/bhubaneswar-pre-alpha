// Navigation: who can go where in the mapped street network. See docs/CONTRACT.md section 8.
//
//   const nav = createNav(world);
//   nav.route([x, z], [x, z], 'foot' | 'bicycle' | 'motorbike' | 'auto' | 'rickshaw' | 'car')
//     -> { mode, pts, length, seconds, edges, turns: [{ at, s, dir, street, edge }], gates, legs, lanes, from, to } | null
//   nav.lanes, nav.walkGraph, nav.driveGraph, nav.gaps, nav.destinations, nav.tours
//   nav.nearestLane(x, z, mode), nav.nearestWalk(x, z), nav.components(mode)
//
// The lists are plain data and never change after createNav. Ids are list positions.
import { splitStreets, VEHICLES } from './pieces.js';
import { createObstacles } from './obstacles.js';
import { buildLanes } from './lanes.js';
import { buildWalkGraph } from './walk.js';
import { createRouter } from './route.js';
import { groups } from './search.js';
import { createPlaces } from './destinations.js';
import { resolveTours } from './tours.js';

export const MODES = ['foot', ...VEHICLES];

/** colliders (optional): solid parts that are not in the world data, for example the shrines a landmark module adds to a court. */
export function createNav(world, { colliders = [] } = {}) {
  const obstacles = createObstacles(world, colliders);
  const split = splitStreets(world, obstacles);
  const walkGraph = buildWalkGraph(world, split, obstacles);
  const { lanes, gaps } = buildLanes(world, split, obstacles);
  const router = createRouter({ world, walk: walkGraph, lanes, obstacles });

  const driveGraph = {
    nodes: split.nodes.map((n) => ({ id: n.id, x: n.x, z: n.z, street: n.street, end: n.end, in: [], out: [], turns: [] })),
    edges: lanes.filter((l) => l.kind === 'lane').map((l) => ({ id: l.id, lane: l.id, a: l.from, b: l.to, length: l.length, streetEdge: l.edge, modes: l.modes })),
  };
  for (const e of driveGraph.edges) {
    driveGraph.nodes[e.a].out.push(e.lane);
    driveGraph.nodes[e.b].in.push(e.lane);
  }
  for (const l of lanes) if (l.kind === 'turn') driveGraph.nodes[l.node].turns.push(l.id);

  function pose(pts, hit) {
    const [a, b] = [pts[hit.i], pts[hit.i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { i: hit.i, t: hit.t, s: hit.s, x: hit.x, z: hit.z, d: hit.d, dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], yaw: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) };
  }

  const cache = {};
  const places = createPlaces({ world, walk: walkGraph, lanes, router, obstacles });
  const nav = {
    walkGraph,
    driveGraph,
    lanes,
    gaps: [...walkGraph.gaps, ...gaps, ...split.closures.map((c) => ({ kind: 'street_closed', id: c.solid, street: c.edge, at: c.at, why: `${c.solid.startsWith('building:') ? 'a house' : 'a wall, fence or railing'} stands across the street` }))],

    route: router.route,

    /**
     * Who knows what is built in a chunk apart from the map data (garden walls, small shrines, trees, stalls) says so here:
     * survey((cx, cz) => Collider[], or null where that is not known yet). A walk that begins off the streets then goes round all of it.
     */
    survey: router.survey,

    /** { lane, i, t, s, x, z, d, dir, yaw } of the nearest lane this vehicle may use (turns excluded), or null. */
    nearestLane(x, z, mode = null, maxDist = Infinity) {
      const hit = router.laneIndex.nearest(x, z, mode ? (l) => l.modes[mode] : null, maxDist);
      return hit && { lane: hit.item, ...pose(hit.item.pts, hit) };
    },

    /** { edge, i, t, s, x, z, d, dir, yaw } of the nearest walking edge, or null. */
    nearestWalk(x, z, maxDist = Infinity) {
      const hit = router.walkIndex.nearest(x, z, null, maxDist);
      return hit && { edge: hit.item, ...pose(hit.item.pts, hit) };
    },

    /** Places visitors look for, see destinations.js. Worked out when first asked for. */
    get destinations() {
      cache.destinations ??= places.all();
      return cache.destinations;
    },

    /** The review routes of the ledger and the walks of the route spine, see tours.js. Worked out when first asked for. */
    get tours() {
      cache.tours ??= resolveTours({ world, walk: walkGraph, places, destinations: nav.destinations, route: router.route });
      return cache.tours;
    },

    /**
     * Parts of the network that are not connected with each other for this mode, longest first:
     * [{ length, streets, at, items, roundTrip }]. `length` is metres of mapped street, `streets` the street edges, `items` the walking
     * edges or lanes. `roundTrip` is the metres of street in the largest part where every place can be reached from every other one
     * with one-way streets respected; for walkers that is all of it.
     */
    components(mode) {
      cache[mode] ??= mode === 'foot'
        ? collect(walkGraph.edges, (e) => router.walkGroup[e.a], (own) => own.reduce((sum, e) => sum + (e.kind === 'street' ? e.length : 0), 0))
        : laneParts(lanes, router.nets[mode], mode, split.pieces);
      return cache[mode];
    },
  };
  return nav;
}

/** Groups walking edges or lanes. metres(items) is the length of mapped street among them. A gate that no way leads to is no part. */
function collect(items, groupOf, metres) {
  return [...Map.groupBy(items, groupOf).values()]
    .map((own) => {
      const streets = new Set(own.map((it) => it.streetEdge ?? it.edge ?? null).filter((id) => id !== null));
      const length = metres(own);
      return { length, streets: [...streets], at: own[0].pts[0], items: own.map((it) => it.id), roundTrip: length };
    })
    .filter((p) => p.streets.length)
    .sort((a, b) => b.length - a.length || a.items[0] - b.items[0]);
}

function laneParts(lanes, net, mode, pieces) {
  const weak = groups(net.graph);
  // A street counts once, however many lanes it has.
  const metres = (own) => [...new Set(own.filter((l) => l.kind === 'lane').map((l) => l.piece))].reduce((sum, p) => sum + pieces[p].length, 0);
  return collect(lanes.filter((l) => l.modes[mode]), (l) => weak[l.id], metres).map((p) => {
    const strong = Map.groupBy(p.items, (id) => net.group[id]);
    return { ...p, roundTrip: Math.max(...[...strong.values()].map((ids) => metres(ids.map((id) => lanes[id])))) };
  });
}
