// Names: what a place is called, where the player is, and which places and walks can be chosen. Runs in Node.
import { bearingDeg } from '../shared/geo.js';
import { closestOnRing, contains } from '../shared/poly.js';
import { ALSO_CALLED, LEDGER_STREETS, MAIN_LANDMARKS, NAMES, STREETS_OR, T, WALKS } from './strings.js';

const VEHICLES = ['bicycle', 'motorbike', 'auto', 'rickshaw', 'car'];
const BANK = 12; // metres from a named tank that still count as its bank
const NEAR_LANDMARK = 170; // metres within which an unnamed lane is described by a landmark
const OFF_THE_WAY = 30; // metres from the nearest public way at which a temple can no longer be called reached
const MAIN_BONUS = 70; // metres of preference for the five main landmarks in such a description

/** 'main' | 'street' | 'footOnly' | 'path' | 'private' | 'beyond' (outside the model): how the map treats a street edge. */
export function streetStyle(e, world) {
  if (!e.modes.foot && !VEHICLES.some((m) => e.modes[m])) {
    const [x, z] = e.pts[e.pts.length >> 1];
    return world.inCoverage(x, z) ? 'private' : 'beyond';
  }
  if (['footway', 'path', 'steps', 'pedestrian'].includes(e.cls)) return 'path';
  if (!VEHICLES.some((m) => e.modes[m])) return 'footOnly';
  return ['primary', 'secondary', 'trunk'].includes(e.cls) ? 'main' : 'street';
}

/** Where a walker or a vehicle of this mode ends its way to a goal. Vehicles stop outside the precincts. */
export const endOf = (goal, mode) => (mode === 'foot' ? goal.foot : (goal.rides[mode] ?? goal.foot));

/** Order of the list: the five main landmarks, viewing places, other temples and parks, small shrines. */
function rankOf(d) {
  const main = MAIN_LANDMARKS.indexOf(d.key);
  if (main >= 0) return main;
  if (d.kind === 'viewpoint') return 10;
  return /^shrine_/.test(d.key ?? '') ? 12 : 11;
}

export function createPlaces(world, nav) {
  // A street keeps its Odia name on every piece, although the map data may carry it on some pieces only.
  const odia = new Map(world.streets.edges.filter((e) => e.name && e.nameOr).map((e) => [e.name, e.nameOr]));

  function streetName(e) {
    const known = LEDGER_STREETS[e.way];
    const en = e.name ?? (known && e.pts.every((p) => p[1] <= known.south) ? known.en : null);
    return en && { en, or: e.nameOr ?? odia.get(en) ?? STREETS_OR[en]?.or ?? null };
  }

  function landmarkName(key) {
    const l = world.landmarks[key];
    const known = NAMES[key];
    if (!l && !known) return null;
    return { en: known?.en ?? l.name, or: known?.or ?? l.nameOr ?? null };
  }

  /** Name of a tank or pond. `landmark` on a water body can also mean "belongs to that temple"; then only its own name counts. */
  function waterName(w) {
    if (!w.name) return null;
    return isTank(w) ? landmarkName(w.landmark) : { en: w.name, or: w.nameOr ?? null };
  }

  /** The water body is itself the landmark (Bindusagar), not just part of one. */
  const isTank = (w) => Boolean(w.landmark) && world.landmarks[w.landmark]?.name === w.name;

  /** How far a point is from a landmark's outline or, without one, from its anchor. */
  function reach(l, x, z) {
    const ring = l.precinct?.ring ?? l.footprint;
    return ring ? (contains(ring, x, z) ? 0 : closestOnRing(ring, x, z).d) : Math.hypot(l.anchor[0] - x, l.anchor[1] - z);
  }

  const known = Object.entries(world.landmarks).filter(([key, l]) => landmarkName(key).en !== 'Shrine' && l.name);

  function nearestLandmark(x, z) {
    let best = null;
    for (const [key, l] of known) {
      const d = reach(l, x, z);
      const rank = d - (MAIN_LANDMARKS.includes(key) ? MAIN_BONUS : 0);
      if (d <= NEAR_LANDMARK && (!best || rank < best.rank)) best = { key, rank };
    }
    return best?.key ?? null;
  }

  /** Where a point is, in words: { id, kind, en, or }. zone = the zone record that rules there, if any. */
  function at(x, z, zone = null) {
    if (zone?.kind === 'temple_precinct' && world.landmarks[zone.landmark]) {
      return { id: `landmark:${zone.landmark}`, kind: 'precinct', ...landmarkName(zone.landmark) };
    }
    const park = world.query('green', x, z, x, z).find((g) => g.name && contains(g.outer, x, z));
    if (park) return { id: park.id, kind: 'park', en: park.name, or: park.nameOr ?? null };

    const street = world.nearestStreet(x, z, { maxDist: 30 });
    const name = street && streetName(street.edge);
    const named = (kind) => ({ id: `street:${name.en}`, kind, ...name });
    if (name && street.d <= street.edge.width / 2 + 3) return named('street');

    let bank = null;
    for (const w of world.query('water', x - BANK, z - BANK, x + BANK, z + BANK)) {
      const label = waterName(w);
      const d = closestOnRing(w.outer, x, z).d;
      if (label && w.kind === 'tank' && d <= BANK && (!bank || d < bank.d)) bank = { d, id: w.id, ...label };
    }
    if (bank) return { id: bank.id, kind: 'bank', en: bank.en, or: bank.or };
    if (name && street.d <= street.edge.width / 2 + 8) return named('street');

    const key = nearestLandmark(x, z);
    if (key) {
      const wide = street && street.edge.width >= 6;
      const { en } = landmarkName(key);
      return { id: `near:${key}`, kind: 'lane', en: wide ? T.hud.streetNear(en) : T.hud.laneNear(en), or: null };
    }
    return { id: 'area', kind: 'area', en: T.hud.area, or: null };
  }

  /** From the end of the way to a temple that no public way leads up to: { metres, bearing }, else null. */
  const stillAway = ({ kind, gap, at: [x, z], walk }) =>
    (kind === 'temple' && gap > OFF_THE_WAY ? { metres: Math.hypot(x - walk[0], z - walk[1]), bearing: bearingDeg(x - walk[0], z - walk[1]) } : null);

  /** nav.destinations in the interface's own words. Places nobody can reach on public ground stay on the map but off the list. */
  const goals = (nav.destinations ?? []).filter((d) => d.walk).map((d) => {
    const { en, or } = (d.key && landmarkName(d.key)) || { en: ALSO_CALLED[d.id] ? `${d.name} (${ALSO_CALLED[d.id].en})` : d.name, or: d.nameOr ?? null };
    return { id: d.id, key: d.key ?? null, en, or, foot: d.walk, rides: d.rides ?? {}, note: d.note ?? null, away: stillAway(d), rank: rankOf(d) };
  });
  goals.sort((a, b) => a.rank - b.rank || a.en.localeCompare(b.en, 'en'));
  const goalById = new Map(goals.map((g) => [g.id, g]));

  /** Any point of the map as a goal, named after what is there. */
  function spot(x, z) {
    const { en, or } = at(x, z, world.zonesAt(x, z)[0] ?? null);
    return { id: `spot:${x.toFixed(1)},${z.toFixed(1)}`, key: null, en, or, foot: [x, z], rides: {}, note: null, away: null };
  }

  /** A goal by its id, also one that was chosen as a bare spot; null when there is no such place any more. */
  function goal(id) {
    const m = /^spot:(-?[\d.]+),(-?[\d.]+)$/.exec(id);
    if (!m) return goalById.get(id) ?? null;
    const [x, z] = [Number(m[1]), Number(m[2])];
    return world.inCoverage(x, z) ? spot(x, z) : null;
  }

  /**
   * nav.tours for the list: { id, en, note, check, by, stops: goal[], length, seconds, lines, missing: name[] }.
   * check = a test route of the reviewer. A stop of kind "street" is not a place to arrive at but a street that is followed.
   */
  function tourOf(t) {
    const own = WALKS[t.id];
    const stops = t.stops.filter((s) => s.kind !== 'street');
    return {
      id: t.id, en: own?.en ?? t.name, note: own?.note ?? null, check: !own, by: t.by, length: t.length, seconds: t.seconds,
      stops: stops.filter((s) => s.reached).map((s) => goalById.get(s.id) ?? { id: s.id, key: s.key ?? null, en: s.name, or: s.nameOr ?? null, foot: s.walk, rides: s.rides ?? {}, note: s.note ?? null }),
      lines: t.legs.map((l) => l.pts),
      missing: [...new Set(stops.filter((s) => !s.reached).map((s) => s.name))],
    };
  }
  let tours = null;

  return {
    at, streetName, landmarkName, waterName, isTank, nearestLandmark, goals, goal, spot,
    /** Worked out when first asked for: nav needs a moment to join all the stops. */
    get tours() {
      if (!tours) {
        const order = (t) => (t.check ? Infinity : Object.keys(WALKS).indexOf(t.id));
        tours = (nav.tours ?? []).map(tourOf).filter((t) => t.stops.length).sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id, 'en'));
      }
      return tours;
    },
  };
}

const LOOK = 0.25; // seconds between two looks at the map data
const STAY = 1.2; // seconds a new name must hold before it replaces the old one

/** Where the player is, without flicker at corners. Entering a precinct counts at once: the note about it must not be late. */
export function createTracker(places) {
  let shown = null;
  let next = null;
  let held = 0;
  let wait = 0;
  return {
    update(p, dt) {
      wait -= dt;
      held += dt;
      if (wait > 0) return shown;
      wait = LOOK;
      const here = places.at(p.x, p.z, p.zone);
      if (here.id !== next?.id) held = 0;
      next = here;
      if (!shown || here.kind === 'precinct' || held >= STAY) shown = here;
      return shown;
    },
    reset() {
      shown = null;
      next = null;
      held = 0;
      wait = 0;
    },
  };
}
