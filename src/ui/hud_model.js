// Decides what the HUD says and for how long. No DOM: hud.js only shows what comes out of here.
//
// The street is the point, so the quiet setting shows a thing when it is news and lets it go again. Tab calls everything
// back for a moment. Nothing here changes the player; hints and refusals are the ones the mobility core reports.
import { cardinal, distance, headingOf, speed } from './format.js';
import { RIDES, T } from './strings.js';

const PLACE = 6; // seconds a new street name stays
const RECALL = 8; // seconds after Tab
const GAIT = 3;
const COURTESY = 7; // seconds the note about walking stays after entering a precinct
const REASON = 2.5; // shortest time a refusal can be read
const KEYS = 7; // seconds the keys for a ride are shown
const NEWS = 7; // seconds the way is written out after it was chosen or changed
const NEAR_TURN = { foot: 45, ride: 90 }; // metres before a turn at which it is announced
const AT_SPOT = 6; // metres from a bare spot of the map within which a walker has arrived there

/** Hints of the mobility core that are no refusals; everything else it reports is a reason why something did not work. */
const NOT_REFUSED = new Set(['walk_only', 'board', 'choose_destination', 'arrived', 'arrived_short', 'waiting', 'held_up', 'shunting']);

export function createHudModel() {
  let recall = 0;
  let place = { id: null, age: Infinity };
  let gait = { text: null, age: Infinity };
  let precinct = { id: null, age: Infinity };
  let asked = false; // was running asked for at the last update?
  let refusal = null; // { text, left }
  let ride = { key: null, age: Infinity };
  let way = { key: null, age: Infinity };
  let flash = null; // { text, left }

  const known = (s, id, dt) => (s.id === id || s.key === id || s.text === id ? s.age + dt : 0);

  /** Keys and what they do, at the bottom of the view: { kind, parts: [{ key, text }] } or null. */
  function note(p, keys, goal) {
    if (flash) return { kind: 'said', parts: [{ text: flash.text }] };
    if (refusal) return { kind: 'refusal', parts: [{ text: refusal.text }] };
    const code = p.hint?.code;
    if (precinct.age < COURTESY) return { kind: 'precinct', parts: [{ text: T.hud.precinct }] };
    if (code === 'board') {
      const kind = p.rides?.find((r) => r.id === p.hint.ride)?.kind;
      return { kind: 'prompt', parts: [{ key: keys('use'), text: T.hud.getOn(RIDES[kind]?.the ?? '') }] };
    }
    if (p.mode === 'foot') return recall > 0 && !goal ? { kind: 'prompt', parts: [{ key: keys('map'), text: T.hud.choosePlace }] } : null;
    const off = { key: keys('leave'), text: T.hud.getOff };
    if (p.mode === 'passenger') {
      const prompt = (...parts) => ({ kind: 'prompt', parts: [...parts, off] });
      switch (p.trip?.status) {
        case 'driving':
          if (code === 'held_up') return prompt({ text: T.hud.heldUp });
          if (code === 'shunting') return prompt({ text: T.hud.shunting });
          return ride.age < KEYS ? prompt({ key: keys('brake'), text: T.hud.stopHere }) : null;
        case 'arrived':
          return prompt({ text: p.trip.short > 0 ? T.hud.arrivedShort : T.hud.arrived });
        case 'waiting':
          return prompt({ text: T.hud.waiting }, { key: keys('forward'), text: T.hud.goOn });
        default: // no address yet, or the driver could not get there
          return goal ? prompt({ key: keys('use'), text: T.hud.goTo(goal.en) }) : prompt({ key: keys('map'), text: T.hud.choose });
      }
    }
    return ride.age < KEYS ? { kind: 'prompt', parts: [{ key: keys('brake'), text: T.hud.brake }, off] } : null;
  }

  const standsAway = (away, units) => (away ? T.guide.stands(distance(away.metres, units), cardinal(away.bearing)) : null);

  /** Metres from a walker to the bare spot whose route has ended, when that is not there yet; else null. */
  function shortOfSpot({ reached, stop, mode }, p) {
    if (mode !== 'foot' || p.mode !== 'foot' || stop || !reached.id.startsWith('spot:')) return null;
    const metres = Math.hypot(p.x - reached.foot[0], p.z - reached.foot[1]);
    return metres > AT_SPOT ? metres : null;
  }

  function guidance(hint, units, always, streetName, by, p) {
    if (!hint) return null;
    const name = hint.goal?.en ?? '';
    const stop = hint.stop && hint.phase !== 'done' ? T.guide.stop(hint.stop.index, hint.stop.total) : null;
    const rest = [hint.remaining === null ? name : T.guide.remaining(name, hint.remaining, units), stop].filter(Boolean).join(' · ');
    const line = (icon, title, more = null, moreOr = null, show = true) => ({ icon, title, more, moreOr, rest, shown: show });
    switch (hint.phase) {
      case 'arrived': {
        const short = shortOfSpot(hint, p);
        if (short !== null) return { ...line('goal', T.guide.spotEnded(hint.reached.en), T.guide.spotAway(distance(short, units))), rest: '' };
        return { ...line('goal', T.guide.arrived(hint.reached.en), standsAway(hint.reached.away, units)), rest: hint.goal && hint.goal !== hint.reached ? T.guide.nextStop(hint.goal.en) : '' };
      }
      case 'done':
        return { ...line('goal', T.guide.tourDone(hint.stop.en)), rest: '' };
      case 'lost':
        return line('lost', T.guide.none(by), by === RIDES.foot.by ? null : T.guide.tryOnFoot);
      case 'dropoff':
        return line('goal', T.guide.dropOff(name));
      case 'passenger': // a driver who has no address yet knows no way: then the keys at the bottom are enough
        return hint.remaining === null ? null : line('goal', T.hud.passenger, null, null, always || recall > 0 || way.age < NEWS);
      default:
    }
    if (hint.side) return line(hint.side, { behind: T.guide.behind, left: T.guide.toLeft, right: T.guide.toRight }[hint.side]);
    const show = always || recall > 0 || way.age < NEWS;
    const { next, after } = hint;
    if (!next) return line('straight', T.guide.arriveIn(hint.remaining, units), null, null, show || hint.remaining < NEAR_TURN.foot);
    const street = next.street && streetName(next.street);
    const then = after ? T.guide.then(after.dir) : null;
    const near = next.metres < (hint.mode === 'foot' ? NEAR_TURN.foot : NEAR_TURN.ride);
    return line(next.dir, T.guide.in(next.dir, next.metres, units), street ? street.en : then, street?.or ?? null, show || near);
  }

  return {
    /** Tab: everything comes back for a moment. */
    recall() {
      recall = RECALL;
    },

    /** A short message of the interface itself, for example after saving. */
    say(text, seconds = 3) {
      flash = { text, left: seconds };
    },

    /** After a load or a new start nothing old may linger. */
    reset() {
      recall = 0;
      place = { id: null, age: Infinity };
      gait = { text: null, age: Infinity };
      precinct = { id: null, age: Infinity };
      ride = { key: null, age: Infinity };
      way = { key: null, age: Infinity };
      refusal = null;
      flash = null;
    },

    /**
     * player = mobility state, where = places.at() result, hint = guide.hint(), keys(action) = printed key.
     * -> { place, pace, note, way, compass }, each with `shown`; compass = { shown, heading, way }.
     */
    update({ player: p, where, hint, dt, settings, keys, streetName }) {
      const always = settings.hud === 'always';
      recall = Math.max(0, recall - dt);
      if (flash && (flash.left -= dt) <= 0) flash = null;

      place = { id: where?.id ?? null, age: known(place, where?.id ?? null, dt) };
      const inside = p.maxGait === 'walk' ? (p.zone?.id ?? 'zone') : null;
      precinct = { id: inside, age: inside ? known(precinct, inside, dt) : Infinity };
      // Asking to run in a precinct gets the reason, not silence; holding the key does not repeat it.
      const asks = Boolean(p.sprint?.requested);
      if (inside && p.mode === 'foot' && asks && !asked && precinct.age >= COURTESY) precinct.age = COURTESY - REASON;
      asked = asks;

      const code = p.hint?.code;
      if (code && !NOT_REFUSED.has(code)) refusal = { text: p.hint.text, left: REASON };
      else if (refusal && (refusal.left -= dt) <= 0) refusal = null;

      const seated = p.mode !== 'foot' && p.ride;
      const rideKey = seated ? `${p.ride.id}:${p.trip?.status ?? '-'}` : null;
      ride = { key: rideKey, age: seated ? known(ride, rideKey, dt) : Infinity };

      const text = seated ? null : (T.hud.gait[p.gait] ?? null);
      gait = { text, age: known(gait, text, dt) };
      const pace = seated
        ? { shown: true, text: `${RIDES[p.ride.kind].name}  ${speed(p.speed, settings.units)}` }
        : { shown: always || (gait.age < GAIT && p.gait !== 'idle' && gait.text !== null), text: text ?? '' };

      const wayKey = hint ? `${hint.phase}:${hint.goal?.id}:${hint.mode}:${hint.next?.street?.id ?? ''}` : null;
      way = { key: wayKey, age: hint ? known(way, wayKey, dt) : Infinity };

      const heading = headingOf(p.yaw);
      return {
        place: {
          shown: Boolean(where) && (always || recall > 0 || place.age < PLACE || Boolean(inside)),
          small: Boolean(inside) && !always && !recall && place.age >= PLACE,
          en: where?.en ?? '',
          or: where?.or ?? null,
          tag: inside ? T.hud.precinctTag : null,
        },
        pace,
        note: note(p, keys, hint?.goal ?? null),
        way: guidance(hint, settings.units, always, streetName, RIDES[hint?.mode]?.by ?? RIDES.foot.by, p),
        compass: { shown: always || recall > 0 || Boolean(hint), heading, way: hint?.ahead ?? null, text: T.hud.compass(cardinal(heading)) },
      };
    },
  };
}
