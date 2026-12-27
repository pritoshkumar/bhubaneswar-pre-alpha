// Grid index over the segments of many polylines, for "what is nearest to this point".
import { closestOnSegment } from '../shared/poly.js';
import { dist } from './line.js';

const CELL = 16;
const key = (i, j) => (i + 4096) * 8192 + (j + 4096);

export class LineIndex {
  /** items: objects with `pts`; hits report the item itself. */
  constructor(items) {
    this.segs = [];
    this.cells = new Map();
    this.min = [Infinity, Infinity];
    this.max = [-Infinity, -Infinity];
    for (const item of items) {
      let s = 0;
      for (let i = 1; i < item.pts.length; i++) {
        const [a, b] = [item.pts[i - 1], item.pts[i]];
        const id = this.segs.push({ item, i: i - 1, a, b, s, l: dist(a, b) }) - 1;
        s += this.segs[id].l;
        const [i0, i1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])].map((v) => Math.floor(v / CELL));
        const [j0, j1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])].map((v) => Math.floor(v / CELL));
        for (let u = i0; u <= i1; u++) {
          for (let v = j0; v <= j1; v++) {
            const k = key(u, v);
            if (this.cells.has(k)) this.cells.get(k).push(id);
            else this.cells.set(k, [id]);
          }
        }
        this.min = [Math.min(this.min[0], i0), Math.min(this.min[1], j0)];
        this.max = [Math.max(this.max[0], i1), Math.max(this.max[1], j1)];
      }
    }
    this.stamps = new Uint32Array(this.segs.length);
    this.stamp = 0;
  }

  /** Calls visit({ item, a, b, ... }) once for every segment near a box. */
  segments(box, pad, visit) {
    this.stamp++;
    for (let u = Math.floor((box.minX - pad) / CELL); u <= Math.floor((box.maxX + pad) / CELL); u++) {
      for (let v = Math.floor((box.minZ - pad) / CELL); v <= Math.floor((box.maxZ + pad) / CELL); v++) {
        for (const id of this.cells.get(key(u, v)) ?? []) {
          if (this.stamps[id] === this.stamp) continue;
          this.stamps[id] = this.stamp;
          visit(this.segs[id]);
        }
      }
    }
  }

  /** Best hit of every item within maxDist, nearest first: [{ item, d, s, i, t, x, z }]. */
  within(x, z, maxDist, filter = null) {
    this.stamp++;
    const best = new Map();
    const [i0, i1] = [Math.floor((x - maxDist) / CELL), Math.floor((x + maxDist) / CELL)];
    const [j0, j1] = [Math.floor((z - maxDist) / CELL), Math.floor((z + maxDist) / CELL)];
    for (let u = Math.max(i0, this.min[0]); u <= Math.min(i1, this.max[0]); u++) {
      for (let v = Math.max(j0, this.min[1]); v <= Math.min(j1, this.max[1]); v++) {
        for (const id of this.cells.get(key(u, v)) ?? []) {
          if (this.stamps[id] === this.stamp) continue;
          this.stamps[id] = this.stamp;
          const seg = this.segs[id];
          if (filter && !filter(seg.item)) continue;
          const c = closestOnSegment(x, z, seg.a, seg.b);
          if (c.d > maxDist) continue;
          const old = best.get(seg.item);
          if (!old || c.d < old.d - 1e-12) best.set(seg.item, { item: seg.item, d: c.d, s: seg.s + c.t * seg.l, i: seg.i, t: c.t, x: c.x, z: c.z });
        }
      }
    }
    return [...best.values()].sort((p, q) => p.d - q.d || p.item.id - q.item.id);
  }

  /** Nearest item, however far away; null when nothing passes the filter. */
  nearest(x, z, filter = null, maxDist = Infinity) {
    const reach = Math.max(
      Math.abs(x - this.min[0] * CELL), Math.abs(x - (this.max[0] + 1) * CELL), Math.abs(z - this.min[1] * CELL), Math.abs(z - (this.max[1] + 1) * CELL),
    ) * 1.5;
    if (!this.segs.length) return null;
    for (let r = 12; ; r *= 2.5) {
      const hit = this.within(x, z, Math.min(r, maxDist), filter)[0];
      if (hit) return hit;
      if (r > reach || r > maxDist) return null;
    }
  }
}
