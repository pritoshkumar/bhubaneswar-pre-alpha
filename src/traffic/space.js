// What a moving thing sees along its own path: other bodies as discs, placed in path coordinates.

const CELL = 8;
const key = (i, j) => (i + 4096) * 8192 + (j + 4096);

/** Hash grid of discs { x, z, r, vx, vz, kind, owner, wants }. Rebuilt every step; arrays are reused. */
export class DiscGrid {
  constructor() {
    this.cells = new Map();
    this.used = [];
    this.found = [];
  }

  clear() {
    for (const c of this.used) c.length = 0;
    this.used.length = 0;
  }

  add(disc) {
    const k = key(Math.floor(disc.x / CELL), Math.floor(disc.z / CELL));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    if (!c.length) this.used.push(c);
    c.push(disc);
  }

  /** Discs whose centres lie in the rectangle (grown to whole cells). The returned array is reused by the next call. */
  near(minX, minZ, maxX, maxZ) {
    const out = this.found;
    out.length = 0;
    for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
      for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
        const c = this.cells.get(key(i, j));
        if (c) for (const d of c) out.push(d);
      }
    }
    return out;
  }

  /** Is there any disc closer than `gap` (edge to edge) to a disc of radius r at x, z? */
  touches(x, z, r, gap = 0, except = null) {
    const m = r + gap + 1.2;
    for (const d of this.near(x - m, z - m, x + m, z + m)) {
      if (d.owner !== except && Math.hypot(d.x - x, d.z - z) < d.r + r + gap) return true;
    }
    return false;
  }
}

/** Discs that cover a w x l box facing yaw, appended to `out`. */
export function boxDiscs(out, x, z, yaw, w, l, rest) {
  const r = w / 2 + 0.04;
  const n = Math.max(1, Math.ceil((l - w * 0.6) / (w * 1.1)));
  const reach = Math.max(0, l / 2 - r);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  for (let i = 0; i < n; i++) {
    const d = n === 1 ? 0 : -reach + (2 * reach * i) / (n - 1);
    out.push({ x: x + fx * d, z: z + fz * d, r, vx: rest.vx, vz: rest.vz, kind: rest.kind, owner: rest.owner, wants: rest.wants });
  }
  return out;
}

/**
 * Discs seen from a path. samples = { n, x, z, dx, dz, s } arrays: path points with s relative to the front end (0 = bumper).
 * Each contact: a = clear distance ahead of the front end (negative = alongside), lat = offset to the left of the path,
 * va / vl = speed along / to the left.
 */
export function lookAlong(grid, samples, owner, halfWidth, out) {
  out.length = 0;
  const { n, x, z, dx, dz, s } = samples;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    if (x[i] < minX) minX = x[i];
    if (x[i] > maxX) maxX = x[i];
    if (z[i] < minZ) minZ = z[i];
    if (z[i] > maxZ) maxZ = z[i];
  }
  const m = halfWidth + 1.5;
  for (const d of grid.near(minX - m, minZ - m, maxX + m, maxZ + m)) {
    if (d.owner === owner) continue;
    // Nearest sample: every fourth one first, then the neighbours of the best.
    let best = Infinity;
    let k = 0;
    for (let i = 0; i < n; i += 4) {
      const q = (d.x - x[i]) ** 2 + (d.z - z[i]) ** 2;
      if (q < best) {
        best = q;
        k = i;
      }
    }
    for (let i = Math.max(0, k - 3), to = Math.min(n - 1, k + 3); i <= to; i++) {
      const q = (d.x - x[i]) ** 2 + (d.z - z[i]) ** 2;
      if (q < best) {
        best = q;
        k = i;
      }
    }
    if (best > 36) continue;
    const ox = d.x - x[k];
    const oz = d.z - z[k];
    const along = ox * dx[k] + oz * dz[k];
    if (k === n - 1 && along > 0.8) continue;
    if (k === 0 && along < -1.5) continue;
    out.push({
      a: s[k] + along - d.r, end: s[k] + along + d.r, lat: ox * dz[k] - oz * dx[k], r: d.r,
      va: d.vx * dx[k] + d.vz * dz[k], vl: d.vx * dz[k] - d.vz * dx[k], kind: d.kind, disc: d,
    });
  }
  return out;
}

/** How deep two vehicle outlines ({x, z, yaw, size}) are in each other, in metres; 0 when apart. */
export function bodyOverlap(a, b) {
  const [ox, oz] = [b.x - a.x, b.z - a.z];
  const [aw, al, bw, bl] = [a.size[0] / 2, a.size[2] / 2, b.size[0] / 2, b.size[2] / 2];
  if (ox * ox + oz * oz > (aw + al + bw + bl) ** 2) return 0;
  const [as, ac, bs, bc] = [Math.sin(a.yaw), Math.cos(a.yaw), Math.sin(b.yaw), Math.cos(b.yaw)];
  let depth = Infinity;
  // Axes across and along each body: (cos, -sin) and (sin, cos).
  for (const [ux, uz] of [[ac, -as], [as, ac], [bc, -bs], [bs, bc]]) {
    const ra = aw * Math.abs(ux * ac - uz * as) + al * Math.abs(ux * as + uz * ac);
    const rb = bw * Math.abs(ux * bc - uz * bs) + bl * Math.abs(ux * bs + uz * bc);
    depth = Math.min(depth, ra + rb - Math.abs(ox * ux + oz * uz));
    if (depth <= 0) return 0;
  }
  return depth;
}

export const makeSamples = (cap) => ({ n: 0, x: new Float64Array(cap), z: new Float64Array(cap), dx: new Float64Array(cap), dz: new Float64Array(cap), s: new Float64Array(cap) });

/** Bodies of `src/props/animals` that hop or fly out of the way by themselves. */
const BIRDS = new Set(['crow', 'pigeon', 'myna', 'egret', 'duck']);

/** Player, animals and extra obstacles (parked rides, carts) as discs; both simulations see the same ones. */
export function outsideDiscs(env) {
  const out = [];
  const p = env.player;
  if (p) {
    const fx = -Math.sin(p.yaw ?? 0) * (p.speed ?? 0);
    const fz = -Math.cos(p.yaw ?? 0) * (p.speed ?? 0);
    const rest = { vx: fx, vz: fz, kind: 'player', owner: 'player', wants: null };
    if (!p.mode || p.mode === 'foot') out.push({ x: p.x, z: p.z, r: 0.3, ...rest });
    else boxDiscs(out, p.x, p.z, p.yaw ?? 0, p.size?.[0] ?? 1.0, p.size?.[2] ?? 2.2, rest);
  }
  for (const o of env.obstacles ?? []) {
    const rest = { vx: o.vx ?? 0, vz: o.vz ?? 0, kind: 'obstacle', owner: o, wants: null };
    if (o.size) boxDiscs(out, o.x, o.z, o.yaw ?? 0, o.size[0], o.size[2], rest);
    else out.push({ x: o.x, z: o.z, r: o.r ?? 0.4, ...rest });
  }
  for (const a of env.animals ?? []) if (!BIRDS.has(a.body)) out.push({ x: a.x, z: a.z, r: a.radius ?? 0.45, vx: a.vx ?? 0, vz: a.vz ?? 0, kind: 'obstacle', owner: a, wants: null });
  return out;
}
