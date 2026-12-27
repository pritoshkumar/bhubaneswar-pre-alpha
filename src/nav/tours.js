// The review routes R-01 to R-09 of workers/independent_landmark_review/reference_ledger.json and the three walks of
// REVIEW_ROUTE_SPINE.md, resolved on the mapped network: ordered stops, the legs between them, and why a stop cannot be reached.
// Nothing is drawn by hand. A stop is a place in the world data; when the data do not have it, the tour says so and goes on without it.
import { centroid, closestOnRing } from '../shared/poly.js';
import { SHORE } from './destinations.js';
import { concat, dist, project, slice } from './line.js';

const TALABAZAR = 'Talabazar road'; // name used in the records for a street without a name in the map data, see its note

/**
 * Stops: { place } a destination; { shore, side, near } the public way at the bank of a tank; { view } the viewing platform of a
 * landmark; { along } a street the leg has to follow; { on, near, metres } a point of a street that far up (north) or down from a
 * landmark; { everyGate } each precinct gate; { search } something the records name, looked up by name; { beyond } a known place
 * outside the model. enter = go in through the gate to the temple and out again. by = how to get there, else the tour's own mode.
 */
const PLANS = [
  { id: 'S-1', name: 'Waterfront to Lingaraj', source: 'REVIEW_ROUTE_SPINE.md 1, first slice', by: 'foot', stops: [
    { shore: 'bindusagar', near: 'ananta_vasudeva', name: 'Waterfront by Ananta Vasudeva' }, { along: TALABAZAR }, { along: 'Rath Road' }, { place: 'lingaraj' }, { view: 'lingaraj' }] },
  { id: 'S-2', name: 'Mukteswar to Ekamra Van', source: 'REVIEW_ROUTE_SPINE.md 1, Lingaraj circuit; published length about 2 km', by: 'foot', stops: [
    { place: 'mukteswar' }, { place: 'parasurameswar' }, { place: 'ananta_vasudeva' }, { place: 'lingaraj' }, { place: 'way/489289443' }] },
  { id: 'S-3', name: 'Old town cycle trail', source: 'REVIEW_ROUTE_SPINE.md 3 and F-ROAD-002; published length 7 km', by: 'bicycle', stops: [
    { beyond: [-211, -1382], name: 'Rameshwar temple', src: 'OpenStreetMap way/1328984349' }, { search: /emar/i, name: 'Emar Matha' }, { shore: 'bindusagar', side: 'north' }, { place: 'vaital' },
    { place: 'way/489289443' }, { search: /badhei/i, name: 'Badheibanka Chhaka' }, { along: 'Rath Road' }, { view: 'lingaraj' }, { search: /sari ?deu/i, name: 'Sari Deula' }, { place: 'ananta_vasudeva' },
    { place: 'parasurameswar' }, { place: 'mukteswar' }, { beyond: [1547, -399], name: 'Bhaskareswar temple', src: 'OpenStreetMap way/459233997' }, { place: 'rajarani' }] },
  { id: 'R-01', name: 'Core walk with four thresholds', source: 'reference_ledger.json', by: 'foot', stops: [
    { place: 'lingaraj', enter: true }, { along: TALABAZAR }, { shore: 'bindusagar', side: 'east', near: 'ananta_vasudeva', name: 'Bindusagar, east steps' }, { place: 'ananta_vasudeva', enter: true }, { place: 'mukteswar', enter: true }] },
  { id: 'R-02', name: 'Official heritage walk', source: 'reference_ledger.json; published length nearly 2 km', by: 'foot', stops: [
    { place: 'mukteswar', enter: true }, { place: 'parasurameswar' }, { place: 'ananta_vasudeva' }, { place: 'lingaraj' }, { shore: 'bindusagar', side: 'south' }, { place: 'way/489289443', enter: true }] },
  { id: 'R-03', name: 'Five-landmark cycle trail', source: 'reference_ledger.json', by: 'bicycle', stops: [
    { shore: 'bindusagar', side: 'east' }, { search: /badhei/i, name: 'Badheibanka' }, { along: 'Rath Road' }, { view: 'lingaraj' }, { search: /sari ?deu/i, name: 'Sari Deula street' }, { place: 'ananta_vasudeva', enter: true }, { place: 'mukteswar', enter: true }, { place: 'rajarani', enter: true }] },
  { id: 'R-04', name: 'Auto to Lingaraj with restart inside', source: 'reference_ledger.json', by: 'auto', stops: [
    { on: TALABAZAR, near: 'ananta_vasudeva', metres: 0, name: 'Public road by Ananta Vasudeva' }, { place: 'lingaraj', enter: true }, { on: TALABAZAR, near: 'ananta_vasudeva', metres: 0, name: 'Public road by Ananta Vasudeva' }] },
  { id: 'R-05', name: 'Motorbike to Rajarani', source: 'reference_ledger.json', by: 'motorbike', stops: [
    { place: 'mukteswar' }, { along: 'Lewis Road' }, { along: 'Tankapani Road' }, { place: 'rajarani', enter: true }, { place: 'mukteswar' }] },
  { id: 'R-06', name: 'Ananta Vasudeva tight frontage', source: 'reference_ledger.json', by: 'bicycle', stops: [
    ...['bicycle', 'motorbike', 'auto', 'rickshaw'].flatMap((by) => [
      { on: TALABAZAR, near: 'ananta_vasudeva', metres: 80, by, name: 'Talabazar road north of the temple' }, { on: TALABAZAR, near: 'ananta_vasudeva', metres: -80, by, name: 'Talabazar road south of the temple' }]),
    { place: 'ananta_vasudeva', enter: true, by: 'rickshaw' }] },
  { id: 'R-07', name: 'Bindusagar edge circuit', source: 'reference_ledger.json', by: 'foot', stops: [
    { shore: 'bindusagar', side: 'east' }, { shore: 'bindusagar', side: 'south' }, { shore: 'bindusagar', side: 'west' }, { place: 'way/489289443' }, { shore: 'bindusagar', side: 'north' }, { along: TALABAZAR }, { shore: 'bindusagar', side: 'east' }] },
  { id: 'R-08', name: 'Every gate, in and out', source: 'reference_ledger.json', by: 'foot', stops: [{ everyGate: true }, { view: 'lingaraj' }] },
  { id: 'R-09', name: 'First slice: waterfront to Lingaraj viewpoint', source: 'reference_ledger.json', by: 'foot', stops: [
    { shore: 'bindusagar', near: 'ananta_vasudeva', name: 'Waterfront by Ananta Vasudeva' }, { along: TALABAZAR }, { along: 'Rath Road' }, { view: 'lingaraj' }, { shore: 'bindusagar', near: 'ananta_vasudeva', name: 'Waterfront by Ananta Vasudeva' }] },
];

/**
 * -> [{ id, name, source, by, stops, legs, length, lengths, seconds, streets, complete, missing }]
 * stop: { id, key, name, nameOr, kind, walk, ride, reached, reason, note }, walk and ride as in destinations; kind 'street' is a street the
 * way has to follow, not a place to stop. leg: { from, to, purpose, mode, length, seconds, streets, edges, pts }, from and to are positions in stops.
 */
export function resolveTours({ world, walk, places, destinations, route }) {
  const byId = new Map(destinations.map((d) => [d.id, d]));
  const label = (id) => {
    const e = world.streets.edges[id];
    return e.name ?? /records call (.+?) \(/.exec(e.note ?? '')?.[1] ?? null;
  };

  const missing = (spec, reason, at = null) => ({ id: spec.name, key: null, name: spec.name, nameOr: null, kind: 'missing', at, walk: null, ride: null, rides: {}, reached: false, reason, note: null });
  const spot = (id, name, kind, found, extra) => {
    if (!found.at) return missing({ name }, found.reason, found.near ?? null);
    const rides = places.rides(found.at);
    return { id, key: null, name, nameOr: null, kind, at: found.at, walk: found.at, rides: Object.fromEntries(Object.entries(rides).map(([m, r]) => [m, r?.at ?? null])), ride: rides.auto?.at ?? null, reached: true, reason: null, note: null, ...extra };
  };
  const fromDestination = (d) => (d.reached ? { ...d, reason: null } : { ...d, kind: 'missing', reason: d.note });

  function locate(spec) {
    if (spec.place) {
      const d = byId.get(spec.place);
      return [d ? fromDestination(d) : missing({ name: spec.place }, 'not in the world data')];
    }
    if (spec.view) {
      const d = destinations.find((k) => k.kind === 'viewpoint' && world.landmarks[spec.view]?.osm?.includes(k.id));
      return [d ? fromDestination(d) : missing({ name: `${spec.view} viewing platform` }, 'no viewpoint is mapped here')];
    }
    if (spec.shore) {
      const tank = world.landmarks[spec.shore] && places.tankOf(spec.shore);
      if (!tank) return [missing({ name: spec.name ?? spec.shore }, 'not in the world data')];
      const near = spec.near && byId.get(spec.near)?.walk;
      const name = spec.name ?? `${tank.name}, ${spec.side} bank`;
      const found = places.beside(tank.outer, { side: spec.side, ...(near && { near }) });
      const tens = (metres) => Math.max(1, Math.round(metres / 10)) * 10;
      const note = spec.side && found.served < found.length / 2 ? `Only about ${tens(found.served)} of the ${tens(found.length)} m of this bank have a public way in view within ${SHORE} m.` : null;
      return [spot(`${spec.shore}:${spec.side ?? spec.near}`, name, 'shore', found, { key: spec.shore, note })];
    }
    if (spec.on) return [onStreet(spec)];
    if (spec.along) return [{ ...missing({ name: spec.along }, null), kind: 'street' }];
    if (spec.beyond) {
      const d = closestOnRing(world.meta.coverage, ...spec.beyond).d;
      return [missing(spec, world.inCoverage(...spec.beyond) ? 'not in the world data' : `lies ${Math.round(d / 10) * 10} m outside the walkable model (${spec.src})`, spec.beyond)];
    }
    if (spec.search) {
      const p = world.pois.find((k) => spec.search.test(k.name ?? '')) ?? null;
      const l = Object.entries(world.landmarks).find(([, k]) => spec.search.test(k.name ?? ''));
      if (l) return locate({ place: l[0] });
      return [p ? spot(p.id, p.name, 'place', places.facing([p.x, p.z])) : missing(spec, `nothing with this name is in the map data (${world.meta.snapshot})`)];
    }
    return walk.gates.filter((g) => g.landmark).map((g) => spot(g.id, `${world.landmarks[g.landmark].name}, ${g.name ?? g.id.split(':')[1]}`, 'gate', { at: g.out }, { key: g.landmark, gate: g.id, enter: true }));
  }

  /** A point of a named street, some metres north (+) or south (-) of where it passes a landmark. */
  function onStreet(spec) {
    const own = world.streets.edges.filter((e) => label(e.id) === spec.on);
    const near = byId.get(spec.near)?.walk;
    if (!own.length || !near) return missing(spec, `${spec.on} is not in the world data`);
    const way = own.map((e) => ({ e, d: project(e.pts, ...near).d })).sort((a, b) => a.d - b.d)[0].e.way;
    const line = concat(own.filter((e) => e.way === way).map((e) => e.pts));
    const up = line[0][1] < line[line.length - 1][1] ? -1 : 1; // north is towards smaller z
    const s = project(line, ...near).s + up * spec.metres;
    return spot(`${spec.near}:road:${spec.metres}`, spec.name, 'road', { at: slice(line, Math.max(0, s - 0.01), s + 0.01)[0] });
  }

  function resolve(plan) {
    const stops = [];
    const legs = [];
    let here = null; // { index, at } where the walker stands
    let parked = null; // { by, at } vehicle waiting outside
    let watch = []; // streets the next leg has to follow
    const go = (from, to, a, b, mode, purpose) => {
      const r = route(a, b, mode);
      if (!r) return null;
      const streets = [...new Set(r.edges.map(label).filter(Boolean))];
      const leg = { from, to, purpose, mode, length: r.length, seconds: r.seconds, streets, edges: r.edges, gates: r.gates.map((g) => g.id), pts: r.pts };
      legs.push(leg);
      return leg;
    };
    const specs = plan.stops.flatMap((spec) => locate(spec).map((stop) => ({ spec, stop })));
    for (const { spec, stop } of specs) {
      const index = stops.push(stop) - 1;
      if (stop.kind === 'street') {
        watch.push(stop);
        continue;
      }
      if (!stop.reached) continue;
      const by = spec.by ?? plan.by;
      const fail = (reason) => Object.assign(stop, { reached: false, reason });
      const last = here?.index ?? index;
      const passed = [];
      if (by === 'foot') {
        if (here) passed.push(go(last, index, here.at, stop.walk, 'foot', 'go'));
      } else {
        const drop = stop.rides[by];
        if (!drop) {
          fail(`no street here is open to a ${by}`);
          continue;
        }
        if (here && parked?.by === by) {
          if (dist(here.at, parked.at) > 3) passed.push(go(last, last, here.at, parked.at, 'foot', 'back to the vehicle'));
          passed.push(go(last, index, parked.at, drop, by, 'go'));
        }
        parked = { by, at: drop };
        if (stop.kind !== 'road' && dist(drop, stop.walk) > 3) passed.push(go(index, index, drop, stop.walk, 'foot', 'dismount'));
      }
      if (passed.includes(null)) {
        fail('no public way leads here from the stop before');
        continue;
      }
      for (const s of watch) {
        const used = passed.some((l) => l.streets.includes(s.name));
        Object.assign(s, { reached: used, reason: used ? null : 'the shortest public way between the stops does not follow it' });
      }
      watch = [];
      here = { index, at: stop.kind === 'road' && by !== 'foot' ? parked.at : stop.walk };
      if (spec.enter || stop.enter) {
        const inside = visit(stop);
        const both = inside && go(index, index, stop.walk, inside, 'foot', 'in') && go(index, index, inside, stop.walk, 'foot', 'out');
        stop.visited = Boolean(both);
        if (!both) stop.note = 'The way from the gate into the grounds is not open in the data.';
      }
    }
    for (const s of stops) {
      if (s.kind !== 'street' || s.reached || !legs.some((l) => l.streets.includes(s.name))) continue;
      Object.assign(s, { reached: true, reason: null, note: 'Followed on another part of this tour.' });
    }
    const lengths = {};
    for (const l of legs) lengths[l.mode] = (lengths[l.mode] ?? 0) + l.length;
    return {
      id: plan.id, name: plan.name, source: plan.source, by: plan.by, stops, legs, length: legs.reduce((s, l) => s + l.length, 0), lengths, seconds: legs.reduce((s, l) => s + l.seconds, 0),
      streets: [...new Set(legs.flatMap((l) => l.streets))], complete: stops.every((s) => s.reached), missing: stops.filter((s) => !s.reached).map((s) => ({ name: s.name, at: s.at, reason: s.reason })),
    };
  }

  /** Where a visit through the gate leads: just inside for a gate of its own, to the temple, or into the middle of a park. */
  function visit(stop) {
    if (stop.kind === 'gate') return walk.gates.find((g) => g.id === stop.gate).in;
    if (stop.key && world.landmarks[stop.key]?.precinct) return places.court(stop.key)?.at ?? null;
    const park = world.green.areas.find((a) => a.id === stop.id);
    return park ? centroid(park.outer) : null;
  }

  return PLANS.map(resolve).filter((t) => t.stops.some((s) => s.reached));
}
