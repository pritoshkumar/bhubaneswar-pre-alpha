// How much of the sky the ground sees: a height raster of the buildings and walls around one chunk, and the share of
// sky light that still reaches a point of the ground between them. Baked into vertex alpha.
import { bbox, contains } from '../shared/poly.js';
import { CHUNK } from '../world/world.js';

const CELL = 1; // metres, height raster
const WIDE = 2; // cells between two places where the sky is looked at
const PAD = 16; // metres around the chunk, more than the longest ray
const RINGS = [0.7, 1.5, 2.8, 5, 8.5, 13];
const PER_RAY = RINGS.length;
const DIRS = Array.from({ length: 10 }, (_, k) => [Math.cos(((k + 0.5) / 10) * Math.PI * 2), Math.sin(((k + 0.5) / 10) * Math.PI * 2)]);

/** { open(x, z): share of the sky that is seen, 0..1; roofed(x, z): is there a house? } for one chunk and a little around it. */
export function makeShelter(world, cx, cz) {
  const x0 = cx * CHUNK - PAD;
  const z0 = cz * CHUNK - PAD;
  const n = Math.round((CHUNK + 2 * PAD) / CELL);
  const top = new Float32Array(n * n);
  const house = new Uint8Array(n * n);
  let any = false;
  const raise = (i, j, h) => {
    if (i < 0 || j < 0 || i >= n || j >= n) return;
    any = true;
    if (h > top[j * n + i]) top[j * n + i] = h;
  };
  const size = n * CELL;
  for (const b of world.query('buildings', x0, z0, x0 + size, z0 + size)) {
    const q = bbox(b.ring);
    const h = b.height;
    for (let j = Math.floor((q.minZ - z0) / CELL); j <= Math.floor((q.maxZ - z0) / CELL); j++) {
      if (j < 0 || j >= n) continue;
      const z = z0 + (j + 0.5) * CELL;
      for (let i = Math.max(0, Math.floor((q.minX - x0) / CELL)); i <= Math.min(n - 1, Math.floor((q.maxX - x0) / CELL)); i++) {
        if (!contains(b.ring, x0 + (i + 0.5) * CELL, z)) continue;
        raise(i, j, h);
        house[j * n + i] = 1;
      }
    }
  }
  for (const w of world.query('barriers', x0, z0, x0 + size, z0 + size)) {
    if (w.kind !== 'wall') continue;
    const count = w.closed ? w.pts.length : w.pts.length - 1;
    for (let k = 0; k < count; k++) {
      const a = w.pts[k];
      const b = w.pts[(k + 1) % w.pts.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 0; s <= l; s += 0.5) {
        const x = a[0] + ((b[0] - a[0]) * s) / (l || 1);
        const z = a[1] + ((b[1] - a[1]) * s) / (l || 1);
        if (w.gates.some((g) => Math.hypot(g.at[0] - x, g.at[1] - z) < g.width / 2)) continue;
        raise(Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL), w.height);
      }
    }
  }

  const roofed = (x, z) => house[Math.floor((z - z0) / CELL) * n + Math.floor((x - x0) / CELL)] === 1;
  if (!any) return { open: () => 1, roofed };
  const steps = Int32Array.from(DIRS.flatMap(([dx, dz]) => RINGS.map((r) => Math.round((dz * r) / CELL) * n + Math.round((dx * r) / CELL))));
  const m = n / WIDE;
  const known = new Float32Array(m * m);

  /**
   * 0..1: 1 = open sky. A horizon at elevation e hides sin^2(e) of the light a level floor gets from that direction.
   * Light bounced between walls gives part of it back, so the darkest lane stays above 0.4.
   */
  const openAt = (i, j) => {
    const k = (j * n + i) * WIDE;
    let open = 0;
    for (let ray = 0; ray < steps.length; ray += PER_RAY) {
      let steep = 0;
      for (let r = 0; r < PER_RAY; r++) {
        const h = top[k + steps[ray + r]];
        if (h > steep * RINGS[r]) steep = h / RINGS[r];
      }
      open += 1 / (1 + steep * steep);
    }
    return (known[j * m + i] = 0.36 + (0.64 * open) / DIRS.length);
  };
  // Worked out once per WIDE metres and blended in between.
  const open = (x, z) => {
    const u = (x - x0) / (CELL * WIDE) - 0.5 / WIDE;
    const v = (z - z0) / (CELL * WIDE) - 0.5 / WIDE;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const k = j * m + i;
    const [s, t] = [u - i, v - j];
    const a = known[k] || openAt(i, j);
    const b = known[k + 1] || openAt(i + 1, j);
    const c = known[k + m] || openAt(i, j + 1);
    const d = known[k + m + 1] || openAt(i + 1, j + 1);
    return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
  };
  return { open, roofed };
}
