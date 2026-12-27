// Places visitors look for. Each has a public point where a walker arrives and, for vehicles, a place to stop on the nearest open
// street; both lie outside the precincts. Everything comes from the world data, and a place nobody can reach says why.
import { bearingDeg } from '../shared/geo.js';
import { centroid, outwardNormal } from '../shared/poly.js';
import { dist, lerp, step, unit } from './line.js';
import { VEHICLES } from './pieces.js';

export const SHORE = 25; // a public way this close to the water still counts as its bank
const FAR = 60; // metres from the vehicle stop to the arrival point that are worth a remark
const SAMPLE = 8; // metres between the points of a shore that are looked at
const STAND = 0.6; // free metres around somebody who stands at an edge: twice a body, so that one can also walk off along it
const BRINK = [1, 1.5, 2, 2.5]; // metres from the edge that are tried for it; a parapet or steps may line the water

export function createPlaces({ world, walk, lanes, router, obstacles }) {
  const street = (e) => e.kind === 'street' && router.inMainWalk(e);
  const parkGround = (e) => Boolean(e.area?.startsWith('green:')) && router.inMainWalk(e);

  /** Arrival by gate: the main one if it is named so, else the widest that a street leads to. */
  function gateOf(key) {
    const own = walk.gates.filter((g) => g.landmark === key && router.inMainWalk(walk.edges[walk.nodes[g.outNode].edges[0]]));
    return own.find((g) => g.id === `${key}:main`) ?? own.sort((a, b) => b.width - a.width)[0] ?? null;
  }

  /** From the middle of a street to the edge of its paving, on the side where something lies; elsewhere the point itself. */
  function roadside({ edge, at }, towards) {
    if (edge.kind !== 'street') return at;
    const d = Math.min(world.streets.edges[edge.streetEdge].width / 2, dist(at, towards));
    return d > 0.1 ? step(at, unit(at, towards), d) : at;
  }

  /** The place on a public way from which a point is seen or first reached. */
  function facing(p) {
    if (!world.inCoverage(...p)) return { reason: 'lies outside the walkable model' };
    const hit = router.meetWalk(p, router.mainWalk);
    return hit ? { at: roadside(hit, hit.path[hit.path.length - 2]), gap: hit.snap } : { reason: 'no public way leads close to it in the map data' };
  }

  /**
   * The street closest to the edge of a water body or park, preferably near a given point; else the ground of a public park.
   * side: 'north' | 'east' | 'south' | 'west' looks at that bank only. `served` of the `length` metres looked at have such a way in view, to within a sample.
   */
  function beside(ring, { near = centroid(ring), side = null } = {}) {
    const onStreet = alongEdge(ring, near, side, street);
    if (onStreet.at) return onStreet;
    const inPark = alongEdge(ring, near, side, parkGround);
    return inPark.at ? inPark : onStreet;
  }

  function alongEdge(ring, near, side, filter) {
    let best = null;
    let nearest = null;
    let [length, served] = [0, 0];
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
      const l = dist(a, b);
      if (l < 0.01) continue;
      const out = outwardNormal(a, b);
      if (side && compass(out) !== side) continue;
      // Both ends count too: a street often meets a bank just at its corner.
      const n = Math.max(1, Math.round(l / SAMPLE));
      for (let k = 0; k <= n; k++) {
        const p = BRINK.map((d) => step(lerp(a, b, k / n), out, d)).find((q) => world.inCoverage(...q) && obstacles.clearance(...q, STAND) >= STAND);
        if (!p) continue;
        const hit = router.seeWalk(p, filter, SHORE);
        const metres = (l / n) * (k === 0 || k === n ? 0.5 : 1);
        length += metres;
        if (hit) served += metres;
        const score = hit && hit.snap + 0.1 * dist(p, near);
        if (hit && (!best || score < best.score)) best = { score, at: roadside(hit, p), gap: hit.snap, shore: p };
        if (best) continue;
        const any = router.walkIndex.nearest(...p, filter, 200);
        if (any && (!nearest || any.d < nearest.d)) nearest = any;
      }
    }
    if (best) return { ...best, length, served };
    const where = !nearest ? '' : `; the nearest, ${nearest.d.toFixed(0)} m away at ${nearest.x.toFixed(0)}, ${nearest.z.toFixed(0)}, is ${nearest.d < SHORE ? 'cut off by houses, walls or water' : 'too far away'}`;
    return { reason: `no public way leads along ${side ? `the ${side} bank` : 'its edge'}${where}`, near: nearest && [nearest.x, nearest.z] };
  }

  /** The point of a park where open ground meets a street, or its gate. */
  function parkEntry(area) {
    const id = `green:${area.id}`;
    const middle = centroid(area.outer);
    const gate = walk.gates.find((g) => g.area === id && router.inMainWalk(walk.edges[walk.nodes[g.outNode].edges[0]]));
    if (gate) return { at: gate.out, gate: gate.id, gap: 0 };
    let best = null;
    for (const e of walk.edges) {
      if (e.area !== id || !router.inMainWalk(e)) continue;
      const n = [walk.nodes[e.a], walk.nodes[e.b]].find((k) => k.kind === 'street');
      if (!n) continue;
      const score = e.length + 0.1 * dist([n.x, n.z], middle);
      if (!best || score < best.score) best = { score, at: [n.x, n.z], gap: e.length };
    }
    return best ?? beside(area.outer);
  }

  /** Where vehicles let somebody off for a walking point: { mode: { at, walk, path } | null }, always where one can also drive on. */
  function rides(at) {
    const out = {};
    const perNet = new Map(); // vehicles that use the same streets stop at the same places
    for (const mode of VEHICLES) {
      const net = router.nets[mode];
      if (!perNet.has(net)) {
        const [stop] = router.meetLanes(at, mode, (id) => lanes[id].index === 0 && net.group[id] === net.main);
        perNet.set(net, stop ? { at: stop.at, walk: stop.snap, path: stop.path } : null);
      }
      out[mode] = perNet.get(net);
    }
    return out;
  }

  /** Point of a court nearest to the temple in it, for a visit through the gate. */
  function court(key) {
    const hit = router.meetWalk(world.landmarks[key].anchor, router.mainWalk, (e) => e.area === `precinct:${key}`);
    return hit && { at: hit.at, gap: hit.snap };
  }

  const tankOf = (key) => world.water.find((w) => w.landmark === key && w.name === world.landmarks[key].name) ?? null;

  function describe(base, found) {
    const reached = Boolean(found.at);
    const by = reached ? rides(found.at) : {};
    const ride = by.auto ?? Object.values(by).find(Boolean) ?? null;
    const note = !reached ? `${base.name}: ${found.reason}.` : !ride ? 'No street for vehicles leads here.' : ride.walk > FAR ? `Vehicles stop ${Math.round(ride.walk / 10) * 10} m before; the rest is on foot.` : null;
    return {
      ...base, walk: found.at ?? null, ride: ride?.at ?? null, rides: Object.fromEntries(Object.entries(by).map(([m, r]) => [m, r?.at ?? null])),
      walkFromRide: ride?.walk ?? null, gate: found.gate ?? null, gap: found.gap ?? null, reached, note,
    };
  }

  function landmark(key) {
    const l = world.landmarks[key];
    const base = { id: key, key, kind: tankOf(key) ? 'tank' : 'temple', name: l.name, nameOr: l.nameOr ?? null, at: [...l.anchor] };
    if (tankOf(key)) return describe(base, beside(tankOf(key).outer));
    const gate = gateOf(key);
    return describe(base, gate ? { at: gate.out, gate: gate.id, gap: 0 } : facing(l.anchor));
  }

  /** A viewpoint without a name in the data is called after the landmark it belongs to. */
  function viewpoint(p) {
    const owner = Object.values(world.landmarks).find((l) => l.osm?.includes(p.id));
    const name = p.name ?? (owner ? `${owner.name.replace(/ Temple$/, '')} viewing platform` : 'Viewpoint');
    return describe({ id: p.id, key: null, kind: 'viewpoint', name, nameOr: p.nameOr ?? null, at: [p.x, p.z] }, facing([p.x, p.z]));
  }

  function all() {
    const named = (l) => l.name && l.name !== 'Shrine';
    const seen = new Set(Object.values(world.landmarks).map((l) => l.name));
    const list = Object.entries(world.landmarks).filter(([, l]) => named(l)).map(([key]) => landmark(key));
    for (const p of world.pois) if (p.kind === 'viewpoint') list.push(viewpoint(p));
    for (const a of world.green.areas) {
      if (a.name) list.push(describe({ id: a.id, key: null, kind: a.kind, name: a.name, nameOr: a.nameOr ?? null, at: centroid(a.outer) }, parkEntry(a)));
    }
    for (const w of world.water) {
      if (w.name && w.kind === 'tank' && !seen.has(w.name)) list.push(describe({ id: w.id, key: null, kind: 'tank', name: w.name, nameOr: w.nameOr ?? null, at: centroid(w.outer) }, beside(w.outer)));
    }
    return list;
  }

  return { all, beside, facing, rides, court, tankOf };
}

function compass([dx, dz]) {
  return ['north', 'east', 'south', 'west'][Math.round(bearingDeg(dx, dz) / 90) % 4];
}
