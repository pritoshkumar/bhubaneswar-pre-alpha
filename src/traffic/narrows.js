// Rides that the player has left standing in the street. A driver who comes near one looks for a line past it before getting there: a row of
// poses, each held against the outline of what stands there and against the edge of the paving. Where the lines of two who meet would bring
// their bodies together, only one of them may be at a time; sim.js gives these places out together with the turns of the junctions.
//
// Nothing in here costs anything while no ride stands near a lane.
import { closestOnRing, closestOnSegment } from '../shared/poly.js';
import { chainAt, trackAt } from './paths.js';

const STEP = 0.5; // metres between two poses of a line
const PARTS = [0.2, 0.4, 0.6, 0.8]; // of a step, at which a body close to a ride is looked at as well
const CELL = 0.1; // metres between the lateral positions that are compared
const BEND = 5; // cells that a line may shift per step: a metre to the side per metre
const LOCK = 0.75; // the same against the direction in which the body points: the front wheels turn no further
const REACH = 5; // metres from the path within which a ride concerns those who drive there
const LEAD = [4, 10]; // metres before and behind that stretch in which a line may leave its usual place and find back to it: quick search, thorough search
const STRAIGHT = [3, 16]; // what a radian between body and path counts when two ways to the same place are compared: whoever stands straight already gets further. Quick, thorough
const WIDE = 6; // metres to either side that are looked at
const TOUCH = 0.05; // metres that always stay free beside a ride
const EASY = 0.18; // metres that a driver likes to have there
const USUAL = 0.24; // metres free on either side with which nobody leaves the usual place (what judge() in sim.js asks for, seen as discs)
const EDGE = 0.06; // metres kept from the edge of the paving
const APART = 0.2; // metres between two vehicles that pass each other beside a ride
const SETTLED = 30; // steps for which a ride has to stand before lines are laid round it
const LEANS = [0.03, 0.06, 0.1, 0.16, 0.24, 0.35, 0.5]; // angles of the body against its path that the thorough search tells apart, to either side: finest where it stands almost straight
const NONE = [];

/** Do two rectangles overlap? Each is given by its middle, its forward direction, half its width and half its length. */
function meet(ax, az, adx, adz, aw, al, bx, bz, bdx, bdz, bw, bl) {
  const ox = bx - ax;
  const oz = bz - az;
  const cos = Math.abs(adx * bdx + adz * bdz);
  const sin = Math.abs(adx * bdz - adz * bdx);
  return Math.abs(ox * adx + oz * adz) < al + bl * cos + bw * sin && Math.abs(ox * adz - oz * adx) < aw + bl * sin + bw * cos
    && Math.abs(ox * bdx + oz * bdz) < bl + al * cos + aw * sin && Math.abs(ox * bdz - oz * bdx) < bw + al * sin + aw * cos;
}

export function createNarrows({ net, world, policy }) {
  const seen = new Map(); // what stands there: name -> { x, z, yaw, since, box }
  const marks = new Map(); // lane or turn -> stretches [from, to] of it that lead past rides
  const rooms = new Map(); // paved room beside lanes and turns, looked up once
  let boxes = []; // the rides that stand for good
  let pending = null; // room that has not been looked up yet though somebody will ask for it soon
  let bounds = null; // of all lanes and turns
  const p = {};

  // ---- what stands there -------------------------------------------------------------------------------------

  const nameOf = (o) => o.id ?? `${o.x},${o.z}`;

  /** Takes over the list of things in the street. Returns the lanes and turns beside which a ride has come to stand or gone, or null. */
  function update(list, tick, atOnce) {
    const moved = [];
    const here = new Set();
    for (const o of list) {
      if (!o.size) continue;
      const name = nameOf(o);
      here.add(name);
      const old = seen.get(name);
      const yaw = o.yaw ?? 0;
      if (!old || Math.abs(old.x - o.x) + Math.abs(old.z - o.z) + Math.abs(old.yaw - yaw) > 0.01) {
        if (old?.box) moved.push(old.box);
        seen.set(name, { x: o.x, z: o.z, yaw, size: o.size, since: atOnce ? -Infinity : tick, box: null });
      }
      const now = seen.get(name);
      if (now.box || tick - now.since < SETTLED) continue;
      const [w, l] = [o.size[0] / 2, o.size[2] / 2];
      now.box = { x: o.x, z: o.z, dx: -Math.sin(yaw), dz: -Math.cos(yaw), w, l, r: Math.hypot(w, l) };
      now.box.beside = beside(now.box);
      moved.push(now.box);
    }
    for (const [name, old] of seen) {
      if (here.has(name)) continue;
      seen.delete(name);
      if (old.box) moved.push(old.box);
    }
    if (!moved.length) return null;
    boxes = [...seen.values()].flatMap((s) => s.box ?? []);
    marks.clear();
    for (const b of boxes) for (const [el, part] of b.beside) marks.set(el, [...(marks.get(el) ?? []), part].sort((u, w) => u[0] - w[0]));
    pending = unknownRoom();
    return new Set(moved.flatMap((b) => [...b.beside.keys()]));
  }

  /** Is this one of the rides that lines are laid round? */
  const known = (o) => Boolean(o.size && seen.get(nameOf(o))?.box);

  /** The lanes and turns that lead past a ride, each with the stretch [from, to] of it that is concerned. */
  function beside(b) {
    bounds ??= net.all.map((el) => [Math.min(...el.pts.map((a) => a[0])), Math.min(...el.pts.map((a) => a[1])), Math.max(...el.pts.map((a) => a[0])), Math.max(...el.pts.map((a) => a[1]))]);
    const list = new Map();
    const reach = REACH + b.r;
    net.all.forEach((el, i) => {
      const [minX, minZ, maxX, maxZ] = bounds[i];
      if (b.x < minX - reach || b.x > maxX + reach || b.z < minZ - reach || b.z > maxZ + reach) return;
      let part = null;
      for (let s = 0; ; s += STEP) {
        const at = Math.min(s, el.len);
        trackAt(el, at, p);
        if (Math.hypot(p.x - b.x, p.z - b.z) < reach) part = part ? [part[0], at] : [at, at];
        if (s >= el.len) break;
      }
      if (part) list.set(el, part);
    });
    return list;
  }

  /** The lane or turn along which somebody drives who is at x, z and looks along dx, dz: { lane, s, lat }, or null far from any. One of `liked` is kept while it fits. */
  function under(x, z, dx, dz, mode, liked = NONE) {
    let best = null;
    let least = 4;
    net.all.forEach((el, i) => {
      const [minX, minZ, maxX, maxZ] = bounds[i];
      if (x < minX - 4 || x > maxX + 4 || z < minZ - 4 || z > maxZ + 4 || !net.alive[mode]?.has(el)) return;
      const extra = liked.includes(el) ? -1.5 : 0;
      for (let k = 1; k < el.pts.length; k++) {
        const c = closestOnSegment(x, z, el.pts[k - 1], el.pts[k]);
        if (c.d + extra >= least) continue;
        const l = el.cum[k] - el.cum[k - 1] || 1;
        const [ex, ez] = [(el.pts[k][0] - el.pts[k - 1][0]) / l, (el.pts[k][1] - el.pts[k - 1][1]) / l];
        if (ex * dx + ez * dz < 0.5) continue;
        least = c.d + extra;
        best = { lane: el, s: el.cum[k - 1] + Math.hypot(c.x - el.pts[k - 1][0], c.z - el.pts[k - 1][1]), lat: (x - c.x) * ez - (z - c.z) * ex };
      }
    });
    return best;
  }

  // ---- room --------------------------------------------------------------------------------------------------

  /**
   * Metres of street to the left and right of a point of a lane or turn, up to its edge, houses, walls and ground closed to this mode.
   * The verge does not count, though the player may drive there: trees, poles and plinths stand on it that the traffic does not know of.
   */
  function sample(el, mode, s) {
    trackAt(el, s, p);
    const { x, z, dx, dz } = p;
    const out = [1, -1].map((side) => {
      const open = (d) => {
        const [gx, gz] = [x + dz * side * d, z - dx * side * d];
        return policy.allows(mode, gx, gz) && world.groundAt(gx, gz).kind !== 'verge';
      };
      let d = 0;
      while (d < WIDE && open(d + 0.5)) d += 0.5;
      for (const by of [0.25, 0.125, 0.0625, 0.03125]) if (d < WIDE && open(d + by)) d += by;
      return el.precinct ? d - 0.25 : d;
    });
    const wall = (c, gap) => {
      const side = (c.x - x) * dz - (c.z - z) * dx >= 0 ? 0 : 1;
      out[side] = Math.min(out[side], c.d - gap);
    };
    for (const b of world.query('buildings', x - WIDE, z - WIDE, x + WIDE, z + WIDE)) wall(closestOnRing(b.ring, x, z), 0.05);
    for (const b of world.query('barriers', x - WIDE, z - WIDE, x + WIDE, z + WIDE)) {
      for (let i = b.closed ? 0 : 1; i < b.pts.length; i++) wall(closestOnSegment(x, z, b.pts.at(i - 1), b.pts[i]), (b.thickness ?? 0.1) / 2 + 0.1);
    }
    return out;
  }

  /** The same at any distance along it, from samples a metre apart. */
  function roomAt(el, mode, s) {
    const name = `${el.id}|${mode}`;
    if (!rooms.has(name)) rooms.set(name, []);
    const list = rooms.get(name);
    const n = Math.max(1, Math.round(el.len));
    const at = Math.max(0, Math.min(n, (s / el.len) * n));
    const [i, j] = [Math.floor(at), Math.ceil(at)];
    list[i] ??= sample(el, mode, (i * el.len) / n);
    list[j] ??= sample(el, mode, (j * el.len) / n);
    return [Math.min(list[i][0], list[j][0]), Math.min(list[i][1], list[j][1])];
  }

  /** One sample after the other of the room beside the lanes that lead past rides. */
  function* unknownRoom() {
    for (const [el, parts] of marks) for (const mode of Object.keys(net.alive)) {
      if (!net.alive[mode].has(el)) continue;
      const name = `${el.id}|${mode}`;
      if (!rooms.has(name)) rooms.set(name, []);
      const list = rooms.get(name);
      const n = Math.max(1, Math.round(el.len));
      for (const [from, to] of parts) for (let i = Math.floor((from / el.len) * n); i <= Math.ceil((to / el.len) * n); i++) {
        if (list[i]) continue;
        list[i] = sample(el, mode, (i * el.len) / n);
        yield;
      }
    }
  }

  /** Called in every step: looks up a little of the room that will be asked for. All of a street at once would be felt as a jerk. */
  function lookAhead() {
    if (pending?.next().done) pending = null;
  }

  // ---- lines -------------------------------------------------------------------------------------------------

  /** The next part of the way of v that leads past rides, as distances on its route, or null. */
  function stretch(v) {
    let at = 0;
    let range = null;
    for (const el of v.route) {
      for (const [a, b] of marks.get(el) ?? NONE) {
        if (at + b < v.s - v.len) continue;
        if (range && at + a > range[1] + 2 * LEAD[0]) return range;
        range = range ? [range[0], Math.max(range[1], at + b)] : [at + a, at + b];
      }
      at += el.len;
    }
    return range;
  }

  /**
   * A line past the next rides for v, or null when there are none ahead. `usual(lane)` is the lateral position v would have without them.
   * `posts` are outlines { x, z, dx, dz, w, l } to go round as well. free: the usual position leads past. closed: there is no way through; the line then ends where v can get to.
   */
  function plan(v, usual, posts = NONE) {
    const range = stretch(v);
    if (!range) return null;
    const list = posts.length ? [...boxes, ...posts.map((b) => ({ ...b, r: Math.hypot(b.w, b.l) }))] : boxes;
    const quick = draw(v, usual, range, list, 0);
    // What the quick search calls closed is looked at again with every angle at which the body can stand in a place, and with a longer run-up.
    return quick.closed ? draw(v, usual, range, list, 1) : quick;
  }

  function draw(v, usual, range, list, thorough) {
    const lead = LEAD[thorough];
    const fresh = range[0] - lead > v.s;
    const s0 = fresh ? range[0] - lead : v.s;
    const total = v.route.reduce((sum, el) => sum + el.len, 0);
    const n = Math.max(2, Math.ceil((Math.min(total, range[1] + v.len + lead) - s0) / STEP) + 1);
    const way = wayOf(v, s0, n, usual);
    const start = fresh ? { lat: way.want[0], rear: way.want[0] } : { lat: v.lat, rear: v.latRear };
    const near = list.filter((b) => way.x.some((x, i) => Math.hypot(x - b.x, way.z[i] - b.z) < REACH + b.r + v.len));
    const plain = plainLine(v, way, start, near);
    return finish(v, way, plain ?? search(v, way, start, near, thorough), near, { s0, fresh, first: range[0], free: Boolean(plain) });
  }

  /** Points and directions of the route under both axles for every step, and the usual lateral position there. */
  function wayOf(v, s0, n, usual) {
    const { frontAxle, wheelbase } = v.spec;
    const rows = () => Object.fromEntries(['x', 'z', 'dx', 'dz', 'rx', 'rz', 'rdx', 'rdz'].map((k) => [k, new Float64Array(n)]));
    const way = { n, s0, el: [], want: new Float64Array(n), ...rows() };
    const axlesAt = (at, i, s) => {
      chainAt(v.route, s - frontAxle, p);
      [at.x[i], at.z[i], at.dx[i], at.dz[i]] = [p.x, p.z, p.dx, p.dz];
      chainAt(v.route, s - frontAxle - wheelbase, p);
      [at.rx[i], at.rz[i], at.rdx[i], at.rdz[i]] = [p.x, p.z, p.dx, p.dz];
    };
    const own = new Map();
    for (let i = 0; i < n; i++) {
      const s = s0 + i * STEP;
      axlesAt(way, i, s);
      const el = v.route[chainAt(v.route, s, p)];
      if (!own.has(el)) own.set(el, usual(el));
      way.want[i] = own.get(el);
      way.el.push(el);
    }
    // The same at each of PARTS on the way to step i, looked up only where a body comes close to a ride there.
    let between = null;
    const known = new Uint8Array(n);
    way.between = (i) => {
      between ??= PARTS.map(rows);
      if (!known[i]) between.forEach((at, k) => axlesAt(at, i, s0 + i * STEP - STEP * (1 - PARTS[k])));
      known[i] = 1;
      return between;
    };
    return way;
  }

  /** Middle and direction of the body of v at step i of the way, front axle at `lat` and rear axle at `rear`: the same as place() in sim.js. */
  function pose(v, way, i, lat, rear, out) {
    const ax = way.x[i] + way.dz[i] * lat;
    const az = way.z[i] - way.dx[i] * lat;
    const bx = way.rx[i] + way.rdz[i] * rear;
    const bz = way.rz[i] - way.rdx[i] * rear;
    const l = Math.hypot(ax - bx, az - bz) || 1;
    out.dx = (ax - bx) / l;
    out.dz = (az - bz) / l;
    const back = v.len / 2 - v.spec.frontAxle;
    out.x = ax - out.dx * back;
    out.z = az - out.dz * back;
    return out;
  }

  const hits = (v, o, b, gap) => {
    const reach = v.len / 2 + v.half + b.r + gap;
    return (o.x - b.x) ** 2 + (o.z - b.z) ** 2 < reach * reach && meet(o.x, o.z, o.dx, o.dz, v.half + gap, v.len / 2 + gap, b.x, b.z, b.dx, b.dz, b.w, b.l);
  };

  const anyHit = (v, o, list, gap) => {
    for (const b of list) if (hits(v, o, b, gap)) return true;
    return false;
  };

  /** Where the rear axle is after a step over which the front axle goes from l0 to l1: it follows as in move() of sim.js. */
  const trail = (l0, l1, rear, wheelbase) => {
    const lag = ((l1 - l0) / STEP) * wheelbase;
    return l1 - lag + (rear - l0 + lag) * Math.exp(-STEP / wheelbase);
  };

  /** Lateral positions of the usual way of driving, if nothing stands in it. */
  function plainLine(v, way, start, near) {
    const lat = [start.lat];
    const rear = [start.rear];
    const o = {};
    for (let i = 0; i < way.n; i++) {
      if (i) {
        const by = Math.max(-0.5 * STEP, Math.min(0.5 * STEP, way.want[i] - lat[i - 1]));
        lat.push(lat[i - 1] + by);
        rear.push(trail(lat[i - 1], lat[i], rear[i - 1], v.spec.wheelbase));
      }
      pose(v, way, i, lat[i], rear[i], o);
      if (near.some((b) => hits(v, o, b, USUAL))) return null;
    }
    return { lat, rear };
  }

  /**
   * Room for the middle of the body at its front end, its front and rear axle and its tail, for every step: [left, right] as lateral positions.
   * The usual place is always open, and so is the present one of v, whatever the map says; off the road it finds back little by little.
   */
  function limits(v, way, start) {
    const { frontAxle, wheelbase, mode } = v.spec;
    const lean = (start.lat - start.rear) / wheelbase;
    const points = [[0, start.lat + lean * frontAxle], [frontAxle, start.lat], [frontAxle + wheelbase, start.rear], [v.len, start.rear - lean * (v.len - frontAxle - wheelbase)]];
    return points.map(([back, now]) => {
      const [left, right] = [new Float64Array(way.n), new Float64Array(way.n)];
      let k = 0;
      let at = 0;
      for (let i = 0; i < way.n; i++) {
        const s = Math.max(0, way.s0 + i * STEP - back);
        while (k < v.route.length - 1 && s > at + v.route[k].len) at += v.route[k++].len;
        const room = roomAt(v.route[k], mode, s - at);
        const want = way.want[Math.max(0, i - Math.round(back / STEP))];
        const slack = 0.2 * Math.max(0, i * STEP - 2);
        left[i] = Math.max(room[0] - v.half - EDGE + 1e-6, want + CELL / 2, now - slack + CELL / 2);
        right[i] = Math.min(v.half + EDGE - room[1] - 1e-6, want - CELL / 2, now + slack - CELL / 2);
      }
      return [left, right];
    });
  }

  /** The place where the widest strip left between the rides is narrowest: { free: its width, middle: its lateral position, at: the step }, or null. */
  function tightest(v, way, near) {
    const { mode } = v.spec;
    let least = null;
    let k = 0;
    let at = 0;
    for (let i = 0; i < way.n; i++) {
      const [x, z, dx, dz] = [way.x[i], way.z[i], way.dx[i], way.dz[i]];
      const cuts = [];
      for (const b of near) {
        if ((x - b.x) ** 2 + (z - b.z) ** 2 > (WIDE + b.r) ** 2) continue;
        // the ride cut by the line across the way: x, z plus lat times (dz, -dx)
        const [ox, oz] = [x - b.x, z - b.z];
        let [lo, hi] = [-Infinity, Infinity];
        for (const [ax, az, half] of [[b.dx, b.dz, b.l], [b.dz, -b.dx, b.w]]) {
          const [from, slope] = [ox * ax + oz * az, dz * ax - dx * az];
          if (Math.abs(slope) < 1e-6) {
            if (Math.abs(from) >= half) lo = Infinity;
            continue;
          }
          const [p0, p1] = [(-half - from) / slope, (half - from) / slope];
          [lo, hi] = [Math.max(lo, Math.min(p0, p1)), Math.min(hi, Math.max(p0, p1))];
        }
        if (lo < hi) cuts.push([lo - TOUCH, hi + TOUCH]);
      }
      if (!cuts.length) continue;
      const s = Math.max(0, way.s0 + i * STEP - v.spec.frontAxle);
      while (k < v.route.length - 1 && s > at + v.route[k].len) at += v.route[k++].len;
      const room = roomAt(v.route[k], mode, s - at);
      const usual = v.half + CELL / 2; // that place is always open, see limits()
      cuts.push([Math.max(room[0] - EDGE, way.want[i] + usual), Infinity]);
      cuts.sort((a, b) => a[0] - b[0]);
      const strip = { free: 0, middle: 0, at: i };
      let edge = Math.min(EDGE - room[1], way.want[i] - usual);
      for (const [lo, hi] of cuts) {
        if (lo - edge > strip.free) [strip.free, strip.middle] = [lo - edge, (lo + edge) / 2];
        edge = Math.max(edge, hi);
      }
      if (!least || strip.free < least.free) least = strip;
    }
    return least;
  }

  /**
   * The best row of lateral positions past the rides: forwards over the steps, for every position (in the thorough search for every angle of the
   * body there) the best way to it. The rear axle is carried along, so that a long body is held against the rides as it will really stand there.
   */
  function search(v, way, start, near, thorough) {
    const { n, want } = way;
    const leans = thorough ? 2 * LEANS.length + 2 : 1;
    const { frontAxle, wheelbase } = v.spec;
    const tail = v.len - frontAxle - wheelbase;
    const fade = Math.exp(-STEP / wheelbase);
    const fades = PARTS.map((part) => Math.exp((-STEP * part) / wheelbase));
    const [[noseL, noseR], [frontL, frontR], [rearL, rearR], [tailL, tailR]] = limits(v, way, start);
    const down = Math.ceil(Math.max(0, start.lat - Math.min(...frontR)) / CELL);
    const m = down + Math.ceil(Math.max(0, Math.max(...frontL) - start.lat) / CELL) + 1;
    // Whoever stands closer to a ride than that already may drive on along it.
    const o = {};
    pose(v, way, 0, start.lat, start.rear, o);
    const beside = near.filter((b) => hits(v, o, b, TOUCH));
    const touches = (list, i) => list.some((b) => hits(v, o, b, i * STEP < 3 && beside.includes(b) ? 0 : TOUCH));
    /** On the way from l0 to step i a corner may swing out further than at either end of it. */
    const cuts = (list, i, l0, r0, slope) => way.between(i).some((at, k) => {
      const l = l0 + slope * STEP * PARTS[k];
      const lag = slope * wheelbase;
      pose(v, at, i, l, l - lag + (r0 - l0 + lag) * fades[k], o);
      return touches(list, i);
    });
    const strip = beside.length ? null : tightest(v, way, near);
    // No body gets through a strip that is narrower than itself: there is nothing to search for.
    if (thorough && strip && strip.free < 2 * v.half) return { lat: way.want.slice(0, strip.at), rear: way.want.slice(0, strip.at) };
    // In a tight one a hand's breadth decides: one of the positions is right in its middle.
    const off = strip && strip.free < 2 * v.half + 3 * CELL ? strip.middle - start.lat : 0;
    const shift = off - CELL * Math.round(off / CELL);
    const low = start.lat - down * CELL + shift;
    const width = m * leans;
    const cost = new Float64Array(n * width);
    const rated = new Float64Array(n * width).fill(Infinity); // the cost and what the angle of the body counts
    const rear = new Float64Array(n * width);
    const came = new Int32Array(n * width);
    const angle = (lean) => {
      if (leans === 1) return 0;
      let k = 0;
      while (k < LEANS.length && Math.abs(lean) >= LEANS[k]) k++;
      return lean < 0 ? LEANS.length - k : LEANS.length + 1 + k;
    };
    const first = down * leans + angle((start.lat - start.rear) / wheelbase);
    rated[first] = 0;
    rear[first] = start.rear;
    let far = 0; // the last step that can be reached
    for (let i = 1; i < n; i++) {
      const { toLeft, toCentre } = way.el[i];
      const at = near.filter((b) => (way.x[i] - b.x) ** 2 + (way.z[i] - b.z) ** 2 < (WIDE + v.len + b.r) ** 2);
      for (let q = (i - 1) * width; q < i * width; q++) {
        if (rated[q] === Infinity) continue;
        const j = Math.floor((q - (i - 1) * width) / leans);
        const l0 = low + j * CELL;
        const r0 = rear[q];
        const lean = (l0 - r0) / wheelbase;
        const most = Math.min(BEND, m - 1 - j, Math.floor(((lean + LOCK) * STEP) / CELL));
        for (let d = Math.max(-BEND, -j, Math.ceil(((lean - LOCK) * STEP) / CELL)); d <= most; d++) {
          const slope = (d * CELL) / STEP;
          const l1 = l0 + d * CELL;
          if (l1 > frontL[i] || l1 < frontR[i]) continue;
          // Away from the usual place, out of the own strip, and swerving: all of it costs, per metre.
          let c = cost[q] + STEP * (0.5 * Math.abs(l1 - want[i]) + Math.max(0, l1 + v.half - toLeft, v.half - toCentre - l1) + 3 * slope * slope);
          const lag = slope * wheelbase; // as in trail()
          const r1 = l1 - lag + (r0 - l0 + lag) * fade;
          const turned = (l1 - r1) / wheelbase;
          const k = i * width + (j + d) * leans + angle(turned);
          const extra = STRAIGHT[thorough] * Math.abs(turned);
          if (c + extra >= rated[k]) continue;
          const nose = l1 + turned * frontAxle;
          const rump = r1 - turned * tail;
          if (nose > noseL[i] || nose < noseR[i] || r1 > rearL[i] || r1 < rearR[i] || rump > tailL[i] || rump < tailR[i]) continue;
          if (at.length) {
            pose(v, way, i, l1, r1, o);
            if (anyHit(v, o, at, EASY)) {
              c += STEP;
              if (c + extra >= rated[k] || touches(at, i) || cuts(at, i, l0, r0, slope)) continue;
            }
          }
          cost[k] = c;
          rated[k] = c + extra;
          rear[k] = r1;
          came[k] = q;
          far = i;
        }
      }
    }
    let best = 0;
    let least = Infinity;
    for (let k = far * width; k < (far + 1) * width; k++) {
      if (rated[k] === Infinity) continue;
      const c = cost[k] + 2 * Math.abs(low + Math.floor((k - far * width) / leans) * CELL - want[far]);
      if (c < least) [best, least] = [k, c];
    }
    const lat = [];
    const behind = [];
    for (let i = far, k = best; i >= 0; k = came[k], i--) {
      lat.unshift(low + Math.floor((k - i * width) / leans) * CELL);
      behind.unshift(rear[k]);
    }
    return { lat, rear: behind };
  }

  function finish(v, way, { lat, rear }, near, { s0, fresh, first, free }) {
    const line = { s0, fresh, first, free, el: way.el, on: new Set(way.el), closed: lat.length < way.n, n: lat.length, end: (lat.length - 1) * STEP, lat, rear, x: [], z: [], dx: [], dz: [], w: v.half, l: v.len / 2, caps: [], from: 0, to: 0, clash: new WeakMap() };
    const o = {};
    const off = [];
    for (let i = 0; i < line.n; i++) {
      pose(v, way, i, lat[i], rear[i], o);
      for (const k of ['x', 'z', 'dx', 'dz']) line[k].push(o[k]);
      if (Math.abs(lat[i] - way.want[i]) > 0.02 || (!fresh && i === 0)) off.push(i);
      if (free) continue;
      // Slowly where it swerves and where a ride is within arm's reach.
      const slope = i ? Math.abs(lat[i] - lat[i - 1]) / STEP : 0;
      const cap = Math.min(slope > 0.05 ? 0.95 / slope : Infinity, near.some((b) => hits(v, o, b, 0.35)) ? 2.6 : Infinity);
      if (cap < 8) line.caps.push([i * STEP, cap]);
    }
    if (!free && off.length) [line.from, line.to] = [Math.max(0, off[0] - 1) * STEP, Math.min(line.n - 1, off.at(-1) + 1) * STEP];
    return line;
  }

  /** Lateral position (or that of the rear axle) at distance d from the start of a line. */
  function latAt(line, d, of = line.lat) {
    const at = Math.max(0, Math.min(line.n - 1, d / STEP));
    const i = Math.min(line.n - 2, Math.floor(at));
    return i < 0 ? of[0] : of[i] + (of[i + 1] - of[i]) * (at - i);
  }

  // ---- two lines ---------------------------------------------------------------------------------------------

  /** The places where the bodies of two who do not go the same way would meet: [{ a: [from, to], b: [from, to] }], as distances from the start of either line. */
  function clashes(a, b) {
    if (a.free && b.free) return NONE;
    if (!a.clash.has(b)) {
      const list = cross(a, b);
      a.clash.set(b, list);
      b.clash.set(a, list.map((c) => ({ a: c.b, b: c.a })).sort((u, w) => u.a[0] - w.a[0]));
    }
    return a.clash.get(b);
  }

  function cross(a, b) {
    const list = [];
    const [w, l, reach] = [b.w + APART, b.l + APART, (Math.hypot(a.w, a.l) + Math.hypot(b.w, b.l) + 2 * APART) ** 2];
    let last = null;
    for (let i = 0; i < a.n; i++) {
      let [from, to] = [Infinity, -1];
      for (let j = 0; j < b.n; j++) {
        if ((a.x[i] - b.x[j]) ** 2 + (a.z[i] - b.z[j]) ** 2 > reach || a.dx[i] * b.dx[j] + a.dz[i] * b.dz[j] > 0.5) continue;
        if (a.on.has(b.el[j]) && b.on.has(a.el[i])) continue; // one behind the other, however they swerve
        if (!meet(a.x[i], a.z[i], a.dx[i], a.dz[i], a.w, a.l, b.x[j], b.z[j], b.dx[j], b.dz[j], w, l)) continue;
        from = Math.min(from, j);
        to = j;
      }
      if (to < 0) continue;
      if (last && i - last.i <= 2) {
        last.i = i;
        last.a[1] = i * STEP;
        last.b = [Math.min(last.b[0], from * STEP), Math.max(last.b[1], to * STEP)];
      } else list.push((last = { i, a: [i * STEP, i * STEP], b: [from * STEP, to * STEP] }));
    }
    return list;
  }

  return { update, known, marks, under, roomAt, lookAhead, plan, latAt, clashes, STEP };
}
