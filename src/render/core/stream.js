// Decides which level of detail every cell (64 m chunk or landmark site) should show, what to load next and what to throw away.
// Pure logic: it never touches three.js, workers or time sources, so the tests can drive it like a film.
//
// Every cell has levels 0 (finest) .. base (coarsest). The base level of everything is loaded at the start and never evicted,
// so there is always something to draw. Finer levels come and go. Changing level is a dithered cross-fade that needs a slot.

export const NONE = 0; // not in memory, not asked for
export const ASKED = 1; // with a worker, or received and waiting for its upload slice
export const READY = 2; // on the graphics card
export const FAILED = 3; // the builder threw; not asked for again

const LOOK_AHEAD = 2.5; // seconds of straight movement that count as "already there" when ordering requests
const AGAIN = 1.08; // a level is given up 8 % (and STEP metres) later than it was taken, so standing on a border never flickers
const STEP = 8;

/** Horizontal distance from a point to an axis-aligned rectangle; 0 inside. */
export function gap(cell, x, z) {
  const dx = Math.max(cell.minX - x, 0, x - cell.maxX);
  const dz = Math.max(cell.minZ - z, 0, z - cell.maxZ);
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * cells   [{ key, minX, minZ, maxX, maxZ, near: [metres...] }]; near[i] is the distance below which level i is wanted, the base level has none
 * reach   multiplies all distances (quality setting)
 * cap     bytes of non-base geometry kept before the farthest unused level is evicted
 * slots   number of cross-fades that may run at the same time
 */
export function createStream({ cells: source, reach = 1, cap = 512e6, fade = 0.35, slots = 24, spare = 25 }) {
  const cells = source.map((c, index) => ({
    ...c,
    index,
    base: c.near.length,
    cx: (c.minX + c.maxX) / 2,
    cz: (c.minZ + c.maxZ) / 2,
    dist: Infinity,
    ahead: Infinity, // distance from the predicted position
    want: c.near.length,
    shown: -1,
    from: -1, // level fading out, or -1
    t: 1, // progress of the cross-fade
    slot: -1,
    state: new Uint8Array(c.near.length + 1),
    bytes: new Float64Array(c.near.length + 1),
    stamp: new Float64Array(c.near.length + 1), // last time the level was of any use
    dirty: false,
  }));
  const changed = [];
  const free = Array.from({ length: slots }, (_, i) => slots - 1 - i);
  const request = { cell: null, level: 0 };
  const victim = { cell: null, level: 0 };
  let clock = 0;
  let used = 0;
  let baseBytes = 0;
  let scale = reach;
  let margin = 24;

  function mark(cell) {
    if (cell.dirty) return;
    cell.dirty = true;
    changed.push(cell);
  }

  function levelAt(cell, d) {
    for (let l = 0; l < cell.base; l++) if (d < cell.near[l] * scale) return l;
    return cell.base;
  }

  /**
   * The wanted level with hysteresis: finer at the border, coarser only a good step behind it. Only a level that is there is held; after a
   * jump of the player the old one says nothing about the new place.
   */
  function chooseWant(cell) {
    const plain = levelAt(cell, cell.dist);
    if (plain <= cell.want) return plain;
    let l = cell.want;
    while (l < plain && (cell.state[l] !== READY || cell.dist > cell.near[l] * scale * AGAIN + STEP)) l++;
    return l;
  }

  /** Best level that can be shown right now. A finer level than wanted stays until the wanted one has arrived. */
  function chooseShown(cell) {
    const { want, shown, state } = cell;
    if (state[want] === READY) return want;
    if (shown >= 0 && shown < want && state[shown] === READY) return shown;
    for (let l = want + 1; l <= cell.base; l++) if (state[l] === READY) return l;
    for (let l = want - 1; l >= 0; l--) if (state[l] === READY) return l;
    return -1;
  }

  function finish(cell) {
    cell.from = -1;
    cell.t = 1;
    if (cell.slot >= 0) free.push(cell.slot);
    cell.slot = -1;
    mark(cell);
  }

  /**
   * view = { x, z, vx, vz, dx, dz }: position, velocity in m/s, view direction (unit). instant skips fades (loading screen, teleport).
   */
  function update(view, dt, instant = false) {
    clock += dt;
    for (const c of changed) c.dirty = false;
    changed.length = 0;
    const px = view.x + view.vx * LOOK_AHEAD;
    const pz = view.z + view.vz * LOOK_AHEAD;
    margin = 24 + Math.min(60, 3 * Math.sqrt(view.vx * view.vx + view.vz * view.vz));
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      c.dist = gap(c, view.x, view.z);
      c.ahead = gap(c, px, pz);
      c.want = chooseWant(c);
      if (c.from >= 0 || c.t < 1) {
        c.t = instant ? 1 : c.t + dt / fade;
        if (c.t >= 1) finish(c);
        else mark(c);
      }
      if (c.t >= 1) {
        const next = chooseShown(c);
        if (next !== c.shown) {
          if (instant || c.shown < 0 || next < 0) {
            c.shown = next;
            mark(c);
          } else if (free.length) {
            c.from = c.shown;
            c.shown = next;
            c.t = 0;
            c.slot = free.pop();
            mark(c);
          }
        }
      }
      const soon = levelAt(c, Math.min(c.dist, c.ahead) - margin);
      for (let l = 0; l < c.base; l++) if (l === c.shown || l === c.from || (l >= soon && l <= c.want)) c.stamp[l] = clock;
    }
  }

  /** Urgency of a missing level: its distance as a share of the distance at which it matters. Smaller is more urgent. */
  function urgency(cell, level, view) {
    const d = Math.min(cell.dist, cell.ahead) + 12;
    const tx = cell.cx - view.x;
    const tz = cell.cz - view.z;
    const len = Math.sqrt(tx * tx + tz * tz) || 1;
    const facing = cell.dist < 24 ? 1 : (tx * view.dx + tz * view.dz) / len;
    return (d * (1.3 - 0.3 * facing)) / (cell.near[level] * scale);
  }

  /** Most urgent level that is wanted or will be soon, marked as asked for; null when nothing is missing. The object is reused. */
  function next(view) {
    let best = Infinity;
    request.cell = null;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const soon = levelAt(c, Math.min(c.dist, c.ahead) - margin);
      for (let l = soon; l <= c.want; l++) {
        if (l === c.base || c.state[l] !== NONE) continue;
        // The wanted level goes before the one that is only close to being wanted.
        const u = urgency(c, l, view) + (l < c.want ? 0.25 : 0);
        if (u < best) {
          best = u;
          request.cell = c;
          request.level = l;
        }
      }
    }
    if (!request.cell) return null;
    request.cell.state[request.level] = ASKED;
    return request;
  }

  function ready(cell, level, bytes) {
    if (cell.state[level] === READY) drop(cell, level);
    cell.state[level] = READY;
    cell.bytes[level] = bytes;
    cell.stamp[level] = clock;
    if (level === cell.base) baseBytes += bytes;
    else used += bytes;
  }

  /** Forget a level (evicted, cancelled, or lost with the graphics context). */
  function drop(cell, level) {
    if (cell.state[level] === READY) {
      if (level === cell.base) baseBytes -= cell.bytes[level];
      else used -= cell.bytes[level];
    }
    cell.state[level] = NONE;
    cell.bytes[level] = 0;
  }

  function fail(cell, level) {
    cell.state[level] = FAILED;
  }

  /** Is a level still worth its upload? Between request and arrival the player may have left. */
  function wanted(cell, level) {
    if (level === cell.base) return true;
    return level >= levelAt(cell, Math.min(cell.dist, cell.ahead) - margin * 1.5) && level <= cell.want;
  }

  /** Level to free now, or null. Never the base, never anything visible or needed soon. The object is reused. */
  function evict() {
    let worst = 0;
    victim.cell = null;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      for (let l = 0; l < c.base; l++) {
        if (c.state[l] !== READY || c.stamp[l] === clock) continue;
        const idle = clock - c.stamp[l];
        if (used <= cap && idle < spare) continue;
        const score = idle + c.dist / (c.near[l] * scale);
        if (score > worst) {
          worst = score;
          victim.cell = c;
          victim.level = l;
        }
      }
    }
    return victim.cell ? victim : null;
  }

  /** What the loading screen counts: levels wanted at the current position and how many of them are there. */
  function progress(radius = Infinity) {
    let need = 0;
    let have = 0;
    for (const c of cells) {
      if (c.dist > radius) continue;
      for (const l of c.want === c.base ? [c.base] : [c.want, c.base]) {
        need++;
        if (c.state[l] === READY || c.state[l] === FAILED) have++;
      }
    }
    return { need, have };
  }

  /** Cells nearer than radius that show nothing at all. Must stay 0 after the start. */
  function missing(radius) {
    let n = 0;
    for (const c of cells) if (c.dist < radius && c.shown < 0 && c.state[c.base] !== FAILED) n++;
    return n;
  }

  return {
    cells,
    changed,
    update,
    next,
    ready,
    drop,
    fail,
    wanted,
    evict,
    progress,
    missing,
    setReach(r) {
      scale = r;
    },
    setCap(bytes) {
      cap = bytes;
    },
    get used() {
      return used;
    },
    get baseBytes() {
      return baseBytes;
    },
    get fades() {
      return slots - free.length;
    },
  };
}
