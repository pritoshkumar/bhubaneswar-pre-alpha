// Bookkeeping for everything that is drawn many times: lamp posts, trees, benches, stalls...
//
// Content modules deliver instance batches per chunk. This file joins them across chunks: each frame it walks over the batches
// that can be seen, picks a level of detail per instance and writes matrices, tints and fades into flat arrays, one per
// archetype and level. models.js hands those arrays to three.js. No three.js here, so the logic is tested in Node.
//
// Fade code: 128 + t * 127 keeps the pixels whose dither value is below t (coming in, 255 = solid), 127 - t * 127 keeps the others
// (going out). Two neighbouring levels with the same t therefore cover every pixel exactly once.

export const GRID = 64; // metres between two positions of the moving origin
const BAND = 0.12; // share of a level's distance over which it dissolves into the next one
const STAYS = 60 / (1 - BAND); // metres: nothing begins to vanish nearer than 60 m, whatever its author or the quality setting say
const LITTER = 35; // metres: except what its author lets end before this, because it lies flat on the ground

export const fadeIn = (t) => 128 + Math.round(Math.max(0, Math.min(1, t)) * 127);
export const fadeOut = (t) => 255 - fadeIn(t);

/** Largest scale factor of a column-major matrix at offset o. */
function scaleOf(m, o) {
  const x = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2];
  const y = m[o + 4] * m[o + 4] + m[o + 5] * m[o + 5] + m[o + 6] * m[o + 6];
  const z = m[o + 8] * m[o + 8] + m[o + 9] * m[o + 9] + m[o + 10] * m[o + 10];
  return Math.sqrt(Math.max(x, y, z));
}

/**
 * Where is a sphere? 0 outside of all views, 1 partly inside one, 2 wholly inside one.
 * planes: 24 numbers per view, six normals that point inwards, each with its distance.
 */
export function viewOf(planes, x, y, z, r) {
  let found = 0;
  for (let v = 0; v < planes.length; v += 24) {
    let least = Infinity;
    for (let p = v; p < v + 24; p += 4) {
      const d = planes[p] * x + planes[p + 1] * y + planes[p + 2] * z + planes[p + 3];
      if (d < least) least = d;
      if (d < -r) break;
    }
    if (least >= r) return 2;
    if (least >= -r) found = 1;
  }
  return found;
}

/** sRGB bytes as one whole number below 2^24, which a 32-bit float holds exactly. */
export const packRgb = (r, g, b) => r + g * 256 + b * 65536;
export const WHITE = packRgb(255, 255, 255);

/**
 * A growing list of instances: one Float32Array of 4 x 4 matrices, the only buffer that has to be sent each frame.
 * The bottom row of such a matrix is always 0 0 0 1, so its places carry the paint, the fade code and the sway (see glsl.js).
 */
export class InstanceList {
  constructor(capacity = 32) {
    this.count = 0;
    this.capacity = capacity;
    this.matrices = new Float32Array(capacity * 16);
  }

  /**
   * m, o     matrix and its offset
   * paint    packRgb()
   * fade     fade code, see above
   * sway     sway / height, 0 for stiff things
   * scale    size of the model's coordinate grid, see pack.js
   * origin   [x, y, z] that positions are written relative to; near the camera, so that 32-bit numbers do not make things tremble
   */
  push(m, o, paint, fade, sway, scale, origin) {
    if (this.count === this.capacity) this.grow();
    const out = this.matrices;
    const a = this.count++ * 16;
    out[a] = m[o] * scale;
    out[a + 1] = m[o + 1] * scale;
    out[a + 2] = m[o + 2] * scale;
    out[a + 3] = paint;
    out[a + 4] = m[o + 4] * scale;
    out[a + 5] = m[o + 5] * scale;
    out[a + 6] = m[o + 6] * scale;
    out[a + 7] = fade;
    out[a + 8] = m[o + 8] * scale;
    out[a + 9] = m[o + 9] * scale;
    out[a + 10] = m[o + 10] * scale;
    out[a + 11] = sway;
    out[a + 12] = m[o + 12] - origin[0];
    out[a + 13] = m[o + 13] - origin[1];
    out[a + 14] = m[o + 14] - origin[2];
    out[a + 15] = 1;
  }

  grow() {
    const old = this.matrices;
    this.capacity *= 2;
    this.matrices = new Float32Array(this.capacity * 16);
    this.matrices.set(old);
  }
}

/**
 * archetypes  { name: { castShadow, sway?, lods: [{ maxDist }] } }
 * need(name, level) is called once for every model that turns out to be needed
 */
export function createInstances({ archetypes, need = () => {}, reach = 1 }) {
  const kinds = new Map();
  const byOwner = new Map();
  const plots = []; // the same in a flat list for the loop of every frame
  const origin = [0, 0, 0];
  let scale = reach;
  let total = 0;

  function kindOf(name) {
    let k = kinds.get(name);
    if (k) return k;
    const spec = archetypes[name];
    if (!spec) throw new Error(`unknown archetype "${name}"`);
    k = {
      name,
      castShadow: spec.castShadow !== false,
      sway: spec.sway ?? 0, // displacement of the top in a fresh wind as a share of the height
      bend: 0, // sway / height of the model; known with its first level
      far: spec.lods.map((l) => l.maxDist ?? Infinity),
      soft: spec.lods.map(() => 0), // squared distance at which a level begins to dissolve
      end: spec.lods.map(() => 0), // and at which it is gone
      radius: 0.5, // of the model around its origin
      scale: spec.lods.map(() => 1),
      ready: spec.lods.map(() => false),
      asked: spec.lods.map(() => false),
      seen: spec.lods.map(() => new InstanceList()), // for the camera
      cast: spec.lods.map(() => new InstanceList()), // for the shadow maps
      by: [], // the kind with whose model, and in whose lists, a level is drawn; see share()
    };
    k.by = spec.lods.map(() => k);
    stretch(k);
    kinds.set(name, k);
    return k;
  }

  function stretch(kind) {
    const last = kind.far.length - 1;
    kind.far.forEach((far, l) => {
      const end = l === last && far >= LITTER ? Math.max(STAYS, far * scale) : far * scale;
      kind.end[l] = end ** 2;
      kind.soft[l] = (end * (1 - BAND)) ** 2;
    });
  }

  function ask(kind, level) {
    if (kind.asked[level]) return;
    kind.asked[level] = true;
    need(kind.name, level);
  }

  /** owner: any key, for example "c3,-2|0" for a chunk and its level. */
  function add(owner, batches) {
    let n = 0;
    for (const b of batches) n += b.count;
    const plot = {
      owner, n, fade: 255,
      balls: new Float32Array(n * 4), // place and largest scale factor
      matrices: new Float32Array(n * 16),
      paint: new Uint32Array(n).fill(WHITE),
      runs: [], // { kind, from, to }
      x: 0, y: 0, z: 0, r: 0, big: 0, far: 0,
    };
    let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    let at = 0;
    for (const b of batches) {
      const kind = kindOf(b.archetype);
      plot.runs.push({ kind, from: at, to: at + b.count });
      plot.far = Math.max(plot.far, kind.far.at(-1));
      plot.matrices.set(b.matrices.subarray(0, b.count * 16), at * 16);
      for (let i = 0; i < b.count; i++, at++) {
        const o = at * 16;
        const m = plot.matrices;
        const size = scaleOf(m, o);
        plot.balls[at * 4] = m[o + 12];
        plot.balls[at * 4 + 1] = m[o + 13];
        plot.balls[at * 4 + 2] = m[o + 14];
        plot.balls[at * 4 + 3] = size;
        plot.big = Math.max(plot.big, size);
        x0 = Math.min(x0, m[o + 12]);
        x1 = Math.max(x1, m[o + 12]);
        y0 = Math.min(y0, m[o + 13]);
        y1 = Math.max(y1, m[o + 13]);
        z0 = Math.min(z0, m[o + 14]);
        z1 = Math.max(z1, m[o + 14]);
        if (b.tints) plot.paint[at] = packRgb(b.tints[i * 3], b.tints[i * 3 + 1], b.tints[i * 3 + 2]);
      }
    }
    remove(owner);
    if (!n) return;
    plot.x = (x0 + x1) / 2;
    plot.y = (y0 + y1) / 2;
    plot.z = (z0 + z1) / 2;
    plot.r = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
    total += n;
    byOwner.set(owner, plot);
    plots.push(plot);
  }

  function remove(owner) {
    const plot = byOwner.get(owner);
    if (!plot) return;
    byOwner.delete(owner);
    total -= plot.n;
    const last = plots.pop();
    if (last !== plot) plots[plots.indexOf(plot)] = last;
  }

  /** 255 = plain, 0 = hidden; see the fade code above. */
  function setFade(owner, fade) {
    const plot = byOwner.get(owner);
    if (plot) plot.fade = fade;
  }

  /**
   * The model of a level has arrived.
   * radius: of the sphere around the model's origin that holds it; height: above the origin; grid: scale of its pieces, see pack.js
   */
  function modelReady(name, level, { radius, height, grid }) {
    const kind = kindOf(name);
    measure(kind, radius, height);
    kind.ready[level] = true;
    kind.scale[level] = grid;
  }

  function measure(kind, radius, height) {
    if (!kind.bend) kind.bend = kind.sway / Math.max(0.1, height);
    kind.radius = Math.max(kind.radius, radius);
  }

  /** A level that looks like the same level of another kind joins its draw call. radius, height: as in modelReady(). */
  function share(name, level, other, { radius, height }) {
    const kind = kindOf(name);
    measure(kind, radius, height);
    kind.by[level] = kindOf(other);
    ask(kind.by[level], level);
  }

  /** The nearest available level to `level`, coarser ones first; -1 when there is none yet. */
  function available(kind, level) {
    const { by } = kind;
    if (by[level].ready[level]) return level;
    ask(kind, level);
    for (let l = level + 1; l < by.length; l++) if (by[l].ready[l]) return l;
    for (let l = level - 1; l >= 0; l--) if (by[l].ready[l]) return l;
    return -1;
  }

  /**
   * Fills the lists for one frame.
   * eye     [x, y, z];  planes: of one or two views, see viewOf()
   * shadow  { x, z, r, min }: circle on the ground inside which things cast shadows, and the smallest radius worth drawing; null
   *         leaves the shadow lists untouched
   * Matrices are relative to `origin`, which moves in steps with the eye.
   */
  function collect(eyeX, eyeY, eyeZ, planes, shadow) {
    origin[0] = Math.round(eyeX / GRID) * GRID;
    origin[2] = Math.round(eyeZ / GRID) * GRID;
    let widest = 0;
    for (const kind of kinds.values()) {
      for (let l = 0; l < kind.seen.length; l++) kind.seen[l].count = 0;
      if (shadow) for (let l = 0; l < kind.cast.length; l++) kind.cast[l].count = 0;
      if (kind.radius > widest) widest = kind.radius;
    }
    for (let i = 0; i < plots.length; i++) {
      const plot = plots[i];
      if (plot.fade === 0) continue;
      const r = plot.r + plot.big * widest;
      const dx = plot.x - eyeX;
      const dy = plot.y - eyeY;
      const dz = plot.z - eyeZ;
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) - plot.r > Math.max(STAYS, plot.far * scale)) continue;
      const seen = viewOf(planes, plot.x, plot.y, plot.z, r);
      const casts = shadow !== null && Math.hypot(plot.x - shadow.x, plot.z - shadow.z) < shadow.r + r;
      if (seen || casts) gather(plot, eyeX, eyeY, eyeZ, planes, seen, casts ? shadow : null);
    }
  }

  /** seen: answer of viewOf() for the whole plot. */
  function gather(plot, eyeX, eyeY, eyeZ, planes, seen, shadow) {
    const { balls, matrices, paint, runs, fade } = plot;
    for (let k = 0; k < runs.length; k++) {
      const { kind, from, to } = runs[k];
      const { soft, end, bend, by } = kind;
      const last = end.length - 1;
      const caster = kind.castShadow ? shadow : null;
      if (!seen && !caster) continue;
      for (let i = from; i < to; i++) {
        const x = balls[i * 4];
        const y = balls[i * 4 + 1];
        const z = balls[i * 4 + 2];
        const size = balls[i * 4 + 3];
        const d = (x - eyeX) * (x - eyeX) + (y - eyeY) * (y - eyeY) + (z - eyeZ) * (z - eyeZ);
        if (d >= end[last]) continue;
        let level = 0;
        while (d >= end[level]) level++;
        const r = kind.radius * size;
        if (caster) {
          const sx = x - caster.x;
          const sz = z - caster.z;
          if (r >= caster.min && sx * sx + sz * sz < (caster.r + r) * (caster.r + r)) {
            const l = available(kind, level);
            if (l >= 0) by[l].cast[l].push(matrices, i * 16, WHITE, 255, bend / size, by[l].scale[l], origin);
          }
        }
        if (seen === 0 || (seen === 1 && viewOf(planes, x, y, z, r) === 0)) continue;
        const here = available(kind, level);
        if (here < 0) continue;
        let code = fade; // a plot that dissolves with its chunk does so as a whole; one fade at a time is enough
        if (fade === 255 && d > soft[level]) {
          const next = level < last ? available(kind, level + 1) : -1;
          if (next !== here) {
            const far = Math.sqrt(end[level]);
            const t = (Math.sqrt(d) - far * (1 - BAND)) / (far * BAND);
            code = fadeOut(t);
            if (next >= 0) by[next].seen[next].push(matrices, i * 16, paint[i], fadeIn(t), bend / size, by[next].scale[next], origin);
          }
        }
        by[here].seen[here].push(matrices, i * 16, paint[i], code, bend / size, by[here].scale[here], origin);
      }
    }
  }

  return {
    kinds,
    origin,
    kindOf,
    add,
    remove,
    setFade,
    modelReady,
    share,
    collect,
    /** Asks for every level of every archetype (loading screen), because any of them may stand around the next corner. */
    askAll() {
      for (const name of Object.keys(archetypes)) kindOf(name).far.forEach((_, l) => ask(kindOf(name), l));
    },
    setReach(r) {
      scale = r;
      for (const kind of kinds.values()) stretch(kind);
    },
    get total() {
      return total;
    },
  };
}
