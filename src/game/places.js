// Named public places worked out from the world data: where a visit can start, and where the reviewer's viewpoints are.
// Nothing here is a survey: positions follow from mapped outlines, modelled gates and the street graph.
import { bbox, centroid, closestOnRing, contains } from '../shared/poly.js';

/** Yaw (0 = north, counter-clockwise) that looks from one plan point to another. */
export const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

const step = (p, dir, m) => [p[0] + dir[0] * m, p[1] + dir[1] * m];
const mid = (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit = (a, b) => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};
const gate = (world, key, id) => {
  const gates = world.landmarks[key]?.precinct?.gates ?? [];
  return gates.find((g) => g.id === id) ?? gates[0] ?? null;
};
const tank = (world, key = 'bindusagar') => world.water.find((w) => w.landmark === key) ?? null;

/** Public ground on the bank, `inland` metres from the water, nearest to a point. */
function onBank(world, near, inland) {
  const w = tank(world);
  if (!w) return null;
  const c = closestOnRing(w.outer, near[0], near[1]);
  return step([c.x, c.z], unit([c.x, c.z], near), inland);
}

/** Nearest point of a street that walkers may use, moved to its left edge when wanted. */
function onStreet(world, near, { maxDist = 80, name } = {}) {
  const hit = world.nearestStreet(near[0], near[1], { maxDist, filter: (e) => e.modes.foot && (!name || e.name === name) });
  return hit ? { at: [hit.x, hit.z], edge: hit.edge, i: hit.i } : null;
}

/**
 * Start places offered in the menu; the first one is the default and begins the reviewer's first route.
 * [{ id, name, x, z, yaw }]. The exact standing point is settled by the mobility core (nearest free legal spot).
 */
export function startPlaces(world) {
  const out = [];
  const add = (id, name, at, look) => {
    if (at && world.inCoverage(at[0], at[1])) out.push({ id, name, x: at[0], z: at[1], yaw: yawTo(at, look) });
  };
  const lingaraj = world.landmarks.lingaraj;
  const av = gate(world, 'ananta_vasudeva', 'west');
  if (av && tank(world)) add('waterfront', 'Bindusagar waterfront by Ananta Vasudeva', onBank(world, av.at, 7), lingaraj?.anchor ?? tank(world).outer[0]);
  const at = (id, name, key, gateId, out1) => {
    const g = gate(world, key, gateId);
    if (g) add(id, name, step(g.at, g.outDir, out1), g.at);
  };
  at('lingaraj_forecourt', 'Lingaraj, forecourt at the east gate', 'lingaraj', 'main', 14);
  at('mukteswar', 'Mukteswar, lane at the gate', 'mukteswar', 'south', 5);
  at('rajarani', 'Rajarani, visitor gate', 'rajarani', 'main', 6);
  const park = world.green.areas.find((g) => /ekamra/i.test(g.name ?? ''));
  if (park) {
    const c = centroid(park.outer);
    add('ekamra_van', 'Ekamra Van, west bank', onStreet(world, c, { maxDist: 160 })?.at, c);
  }
  const vaital = world.landmarks.vaital;
  if (vaital) add('vaital', 'Vaital Deula, street side', onStreet(world, vaital.anchor)?.at, vaital.anchor);
  if (!out.length) {
    const b = bbox(world.meta.coverage);
    const s = onStreet(world, [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2], { maxDist: 1000 });
    if (s) add('centre', 'Middle of the modelled area', s.at, step(s.at, unit(s.edge.pts[s.i], s.edge.pts[s.i + 1]), 5));
  }
  return out;
}

const EYE = 1.6;

/**
 * The reviewer's ground-level viewpoints (VP-01 to VP-18 of the reference ledger) as cameras. Entries that the data cannot support yet are left out.
 * floorAt(x, z) gives the height a person would stand at; platforms and steps are colliders, which the world data alone does not know.
 */
export function viewpoints(world, { floorAt = (x, z) => world.groundAt(x, z).y } = {}) {
  const L = world.landmarks;
  const out = [];
  const add = (id, at, look, { lookUp = 6, fov = 60, inside = false, up = 0 } = {}) => {
    if (!at || !look) return;
    const y = floorAt(at[0], at[1]) + EYE + up;
    const d = Math.hypot(look[0] - at[0], look[1] - at[1]);
    out.push({ id, eye: [at[0], y, at[1]], target: [look[0], world.terrainAt(look[0], look[1]) + lookUp, look[1]], yaw: yawTo(at, look), distance: Math.round(d), fov, inside });
  };
  const main = gate(world, 'lingaraj', 'main');
  const north = gate(world, 'lingaraj', 'north');
  const tower = L.lingaraj && step(L.lingaraj.anchor, axis(L.lingaraj.axisDeg), -26); // the vimana is the western end of the temple row
  if (main) {
    const aside = [-main.outDir[1], main.outDir[0]];
    add('VP-01', step(main.at, main.outDir, 32), main.at, { lookUp: 9 }); // nearer, the gatehouse roof covers the tower
    add('VP-02', step(step(main.at, main.outDir, 45), aside, 14), tower, { lookUp: 16, fov: 65 }); // from one side, so that gatehouse and tower stand apart
  }
  const deck = world.pois.find((p) => p.kind === 'viewpoint' && north && Math.hypot(p.x - north.at[0], p.z - north.at[1]) < 25);
  if (deck && tower) {
    const spot = [deck.x, deck.z];
    const back = unit(tower, spot);
    add('VP-03', step(step(spot, back, 15), [-back[1], back[0]], 5), mid(spot, tower, 0.35), { lookUp: 11, fov: 65 }); // stair, platform, wall and tower in one picture
    add('VP-04', spot, tower, { lookUp: 14, fov: 65, up: 4 }); // the deck is modelled 4 m above the lane
  }
  const lot = onStreet(world, main ? step(main.at, main.outDir, 60) : [0, 0], { name: 'Rath Road' });
  if (lot && tower) add('VP-05', lot.at, tower, { lookUp: 22 });
  const ring = L.lingaraj?.precinct?.ring;
  if (ring) {
    const a = ring.reduce((p, q) => (q[1] > p[1] ? q : p)); // southern corner of the wall
    const s = onStreet(world, mid(a, gate(world, 'lingaraj', 'south').at, 0.3));
    if (s) add('VP-06', s.at, step(s.at, unit(a, gate(world, 'lingaraj', 'south').at), 30), { lookUp: 2.5 });
  }
  const w = tank(world);
  if (w) {
    const b = bbox(w.outer);
    const c = L.bindusagar.anchor;
    const av = gate(world, 'ananta_vasudeva', 'west');
    add('VP-07', onBank(world, [b.maxX + 20, c[1] - 40], 6), step(c, [1, 0], -40), { lookUp: 1 });
    add('VP-08', onBank(world, [b.minX + 60, b.minZ + 40], 6), av?.at ?? c, { lookUp: 2 });
    const southTip = w.outer.reduce((p, q) => (q[1] > p[1] ? q : p));
    add('VP-09', onBank(world, step(southTip, [0, 1], 20), 6), step(c, [0, -1], 60), { lookUp: 1 });
    const northTip = w.outer.reduce((p, q) => (q[1] < p[1] ? q : p));
    if (tower) add('VP-17', onBank(world, step(northTip, [0, -1], 20), 6), tower, { lookUp: 20, fov: 50 });
    if (av) {
      add('VP-10', step(av.at, av.outDir, 9), L.ananta_vasudeva.anchor, { lookUp: 7 });
      const { precinct, axisDeg } = L.ananta_vasudeva;
      const middle = centroid(precinct.ring);
      const front = axis(axisDeg);
      const beside = [front[1], -front[0]]; // the south-western side of the court, sunlit in the afternoon
      add('VP-11', step(step(middle, front, 16.5), beside, 10.5), step(step(middle, front, -9), beside, 3), { lookUp: 7, inside: true, fov: 70 });
    }
  }
  if (L.mukteswar) {
    const g = gate(world, 'mukteswar', 'south');
    const m = L.mukteswar;
    add('VP-12', step(g.at, g.outDir, 14), m.anchor, { lookUp: 4 });
    add('VP-13', step(m.anchor, axis(m.axisDeg), 21), m.anchor, { lookUp: 4, inside: true });
    const lane = onStreet(world, mid(L.ananta_vasudeva?.anchor ?? m.anchor, m.anchor, 0.55), { maxDist: 150 });
    if (lane) add('VP-16', lane.at, lane.edge.pts[lane.i + 1], { lookUp: 2.5 });
  }
  if (L.rajarani) {
    const g = gate(world, 'rajarani', 'main');
    add('VP-14', step(g.at, g.outDir, 9), L.rajarani.anchor, { lookUp: 9 });
    add('VP-15', step(L.rajarani.anchor, [0.72, -0.69], 17), L.rajarani.anchor, { lookUp: 9, inside: true, fov: 70 });
  }
  if (tower && main) {
    const road = onStreet(world, step(main.at, main.outDir, 170), { name: 'Rath Road', maxDist: 120 });
    if (road) add('VP-18', road.at, tower, { lookUp: 18, fov: 50 });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

function axis(deg) {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a), -Math.cos(a)];
}

/** Problems with the cameras: standing in water, inside a building, or inside a precinct although the viewpoint is public. */
export function checkViewpoints(world, list = viewpoints(world)) {
  return list.flatMap((v) => {
    const [x, , z] = v.eye;
    const found = [];
    if (world.waterAt(x, z)) found.push(`${v.id}: stands in water`);
    if (world.query('buildings', x, z, x, z).some((b) => contains(b.ring, x, z))) found.push(`${v.id}: stands inside a building`);
    const inPrecinct = world.zonesAt(x, z).some((q) => q.kind === 'temple_precinct');
    if (inPrecinct !== v.inside) found.push(`${v.id}: ${inPrecinct ? 'inside' : 'outside'} a precinct, expected the opposite`);
    return found;
  });
}
