// Guidance along real streets: follows the line that nav.route() returns, says what comes next and asks for a new line
// when the player leaves it. It reads the player's position and never changes it. Runs in Node.
import { bearingDeg } from '../shared/geo.js';
import { headingOf, wrapDeg } from './format.js';
import { endOf } from './places.js';
import { cutLine, findTurns, locate, makeLine, pointAt } from './turns.js';

const BESIDE = { foot: 14, ride: 20 }; // metres beside the line that still count as following it
const PATIENCE = 1.5; // seconds beside the line before a new one is asked for
const RETRY_TIME = 4; // seconds and metres between two requests, so a dead end does not cause a request per frame
const RETRY_MOVE = 8;
const ARRIVE = { foot: 6, ride: 9 };
const AT_START = 25; // metres from the first stop of a walk within which it counts as reached
const LINGER = 7; // seconds a message about an arrival stays
const LOOK_AHEAD = 12; // metres along the line at which the way is pointed out
const NO_WAY_IN = 25; // metres to the first street from which one-way rules allow the ride: the vehicle is pushed there, so the line shows how

/** Goals come from places.js: { id, en, or, foot, rides }. player is the mobility state of contract section 7. */
export function createGuide({ nav, world }) {
  let goal = null;
  let tour = null; // { id, en, stops: goal[], index }
  let line = null; // makeLine() of the route in use
  let turns = [];
  let s = 0; // metres done
  let mode = 'foot';
  let phase = 'idle'; // idle | follow | lost | dropoff | passenger | arrived | done
  let since = 0; // seconds in this phase
  let time = 0;
  let beside = 0;
  let asked = null; // { time, x, z } of the last request
  let side = null;
  let reached = null; // the goal named in an arrival message
  let requests = 0;

  const enter = (next) => {
    phase = next;
    since = 0;
  };
  const modeOf = (p) => (p.mode === 'foot' || !p.ride ? 'foot' : p.ride.kind);
  const kind = () => (mode === 'foot' ? 'foot' : 'ride');
  const target = () => endOf(goal, mode);

  function plan(p) {
    asked = { time, x: p.x, z: p.z };
    requests++;
    beside = 0;
    s = 0;
    const to = target();
    if (Math.hypot(p.x - to[0], p.z - to[1]) <= ARRIVE[kind()]) {
      line = null;
      arrive();
      return;
    }
    const route = nav.route([p.x, p.z], to, mode);
    if (!route || route.pts.length < 2) {
      line = null;
      turns = [];
      enter('lost');
      return;
    }
    // nav joins the street network at the nearest usable place; `from.path` is the free way from the player to there.
    const lead = mode === 'foot' || route.from?.snap > NO_WAY_IN ? (route.from?.path ?? []) : [];
    line = makeLine([...lead, ...route.pts]);
    turns = findTurns(line, world);
    if (phase !== 'follow') enter('follow');
  }

  function arrive() {
    if (mode !== 'foot') {
      enter('dropoff'); // vehicles stay outside the precincts; the walk goes on once the player has got off
      return;
    }
    enter(nextStop() || !tour ? 'arrived' : 'done');
  }

  /** The next stop of a walk becomes the goal. False when there is none. */
  function nextStop() {
    reached = goal;
    line = null;
    turns = [];
    const more = Boolean(tour) && tour.index + 1 < tour.stops.length;
    goal = more ? tour.stops[++tour.index] : null;
    return more;
  }

  /** A stop was left out, or seen from the street while riding on. */
  function advance(p) {
    if (nextStop()) plan(p);
    else enter('done');
  }

  function stop() {
    goal = null;
    tour = null;
    line = null;
    turns = [];
    side = null;
    enter('idle');
  }

  function follow(p, dt) {
    const near = locate(line, p.x, p.z, s - 25, s + 60);
    if (near.d <= BESIDE[kind()]) {
      s = near.s;
      beside = 0;
    } else {
      beside += dt;
      if (beside > PATIENCE) {
        const any = locate(line, p.x, p.z);
        if (any.d <= BESIDE[kind()] * 0.6) {
          s = any.s; // a short cut led back onto the way
          beside = 0;
        } else if (mayAsk(p)) {
          plan(p);
          return;
        }
      }
    }
    const to = target();
    if (line.length - s <= ARRIVE[kind()] || Math.hypot(p.x - to[0], p.z - to[1]) <= ARRIVE[kind()] * 0.8) arrive();
  }

  const mayAsk = (p) => !asked || (time - asked.time >= RETRY_TIME && Math.hypot(p.x - asked.x, p.z - asked.z) >= RETRY_MOVE);

  /** Which way to turn to see the way. Two thresholds, so the text does not flip while looking about. */
  function lookSide(p) {
    if (!line || phase !== 'follow') return null;
    const least = side ? 45 : 75;
    const off = (from, to) => wrapDeg(bearingDeg(to[0] - from[0], to[1] - from[1]) - headingOf(p.yaw));
    // Close to a turn, "turn right" is all that whoever looks along the street he came by has to hear.
    const turn = turns.find((t) => t.s > s - 1);
    if (turn && turn.s - s < LOOK_AHEAD && Math.abs(off(pointAt(line, turn.s - 6), pointAt(line, turn.s))) < least) return null;
    const ahead = pointAt(line, s + LOOK_AHEAD);
    const angle = off([p.x, p.z], Math.hypot(ahead[0] - p.x, ahead[1] - p.z) > 2 ? ahead : line.pts[line.pts.length - 1]);
    if (Math.abs(angle) < least) return null;
    return Math.abs(angle) > 130 ? 'behind' : angle > 0 ? 'right' : 'left';
  }

  return {
    /** Starts guidance to one place. */
    go(to, player) {
      goal = to;
      tour = null;
      mode = modeOf(player);
      side = null;
      plan(player);
    },

    /** Starts a walk with several stops. Whoever already stands at the first one begins with the second. */
    follow(walk, player, index = null) {
      const [first] = walk.stops;
      const there = walk.stops.length > 1 && Math.hypot(player.x - first.foot[0], player.z - first.foot[1]) < AT_START;
      tour = { ...walk, index: index ?? (there ? 1 : 0) };
      goal = walk.stops[tour.index];
      mode = modeOf(player);
      side = null;
      plan(player);
    },

    /** Leaves out the stop the player is on the way to. */
    skip(player) {
      if (!tour || !goal) return;
      mode = modeOf(player);
      advance(player);
    },

    stop,

    update(p, dt) {
      time += dt;
      since += dt;
      if (phase === 'idle') return;
      if (phase === 'arrived' || phase === 'done') {
        if (since < LINGER) return;
        mode = modeOf(p);
        if (goal) plan(p);
        else stop();
        return;
      }
      if (p.phase === 'boarding' || p.phase === 'alighting') return;
      if (p.mode === 'passenger') {
        if (phase !== 'passenger') {
          line = null;
          turns = [];
          mode = modeOf(p);
          enter('passenger');
        }
        return;
      }
      if (modeOf(p) !== mode || phase === 'passenger') {
        mode = modeOf(p);
        plan(p);
        return;
      }
      if (phase === 'follow') follow(p, dt);
      else if (phase === 'lost' && mayAsk(p)) plan(p);
      else if (phase === 'dropoff' && Math.hypot(p.x - target()[0], p.z - target()[1]) > ARRIVE.ride * 3) {
        // Riding on without getting off: on a walk with several stops the place has been seen from the street.
        if (tour) advance(p);
        else plan(p);
      }
      side = lookSide(p);
    },

    get goal() {
      return goal;
    },
    get tour() {
      return tour;
    },
    get active() {
      return phase !== 'idle';
    },
    get mode() {
      return mode;
    },
    /** How often nav.route() was asked; for tests and the performance panel. */
    get requests() {
      return requests;
    },

    /** The way still ahead and the part already done, for the map: lists of lines. */
    get way() {
      return line ? { ahead: [cutLine(line, s, line.length)], done: [cutLine(line, 0, s)] } : null;
    },

    /** What the HUD shows, or null: see hud_model.js. */
    hint(p) {
      if (phase === 'idle') return null;
      const at = tour ? { index: tour.index + 1, total: tour.stops.length, en: tour.en } : null;
      const base = { phase, since, goal: goal ?? reached, reached, mode, stop: at, remaining: null, next: null, after: null, side: null, ahead: null };
      if (phase === 'passenger') {
        const { trip } = p;
        return { ...base, remaining: trip?.status === 'driving' ? Math.max(0, trip.total - trip.done) : null };
      }
      if (phase !== 'follow') return base;
      const coming = turns.filter((t) => t.s > s - 1);
      const tell = (t) => t && { dir: t.dir, metres: Math.max(0, t.s - s), street: t.street };
      const [x, z] = pointAt(line, s + LOOK_AHEAD);
      return {
        ...base,
        remaining: line.length - s,
        next: tell(coming[0]) ?? null,
        after: coming[1] && coming[1].s - coming[0].s < 35 ? tell(coming[1]) : null,
        side,
        ahead: bearingDeg(x - p.x, z - p.z),
      };
    },

    /** Places on the ground along the way ahead, for the optional faint marks: [[x, z], ...]. */
    marks(first = 5, last = 45, step = 5) {
      const out = [];
      if (phase === 'follow') for (let d = first; d <= last && s + d < line.length; d += step) out.push(pointAt(line, s + d));
      return out;
    },

    /** For the save record: ids only. */
    save: () => (goal ? { goal: goal.id, tour: tour?.id ?? null, index: tour?.index ?? 0 } : null),
  };
}
