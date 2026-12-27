// Platforms and compound walls. Rings, gates and heights are always given by the caller.
import { makeRng, prism, signedArea, spanColliders, wallSpans } from '../deps.js';
import { offsetRing } from './plan.js';
import { lid, skin } from './skin.js';
import { stoneShade } from './rekha.js';

/** Moulded platform on any simple counter-clockwise ring. skirt: depth below y = 0, hides uneven ground. */
export function addPlatform(b, { ring, height, mouldings = 3, detail = 0, material = 'sandstone_dark', tint, seed = 1, skirt = 0.4, paving = 'stone_paving' }) {
  const shade = stoneShade(makeRng(seed), tint);
  const base = signedArea(ring) > 0 ? ring : [...ring].reverse();
  const make = (off) => ({ pts: off ? offsetRing(base, off) : base, ao: base.map(() => 1), side: base.map(() => 0) });
  const e = Math.min(0.14, height * 0.12);
  const rows = [];
  const add = (off, y, ao) => rows.push({ ring: make(off), y, ao, mat: material, rgb: shade() });
  // The ring given is the outer edge of the walking surface, so mouldings recede from it and never overhang the collider.
  add(0, -skirt, 0.8);
  if (detail === 0) {
    for (let i = 0; i < mouldings; i++) {
      const y0 = (i / mouldings) * height;
      const dy = height / mouldings;
      add(0, y0 + dy * 0.62, 1);
      add(-e, y0 + dy * 0.68, 0.55);
      add(-e, y0 + dy * 0.94, 0.55);
    }
    add(0, height - 0.02, 0.9);
  }
  add(0, height, 1);
  skin(b, rows);
  b.use(paving);
  lid(b, make(0), height);
}

/** Garden fence: low laterite kerb, posts and rails. Same arguments and gate rules as addCompoundWall. */
export function addFence(b, { pts, closed = true, height, gates = [], y = 0, detail = 0, tag = 'precinct:fence', kerb = 0.45, tint = [96, 116, 100] }) {
  const ground = typeof y === 'function' ? y : () => y;
  const colliders = addCompoundWall(b, { pts, closed, height: kerb, thickness: 0.3, coping: 'flat', gates, y, detail: 2, tag });
  b.use('metal_paint', tint);
  const rails = detail === 0 ? [0.12, 0.36, 0.6, 0.84, 1] : detail === 1 ? [0.5, 1] : [1];
  for (const c of wallSpans(pts, { closed, r: 0.15, openings: gates })) {
    const l = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    const bays = Math.max(1, Math.round(l / (detail === 2 ? 60 : 2.6)));
    const at = (i, h) => {
      const x = c.a[0] + ((c.b[0] - c.a[0]) * i) / bays;
      const z = c.a[1] + ((c.b[1] - c.a[1]) * i) / bays;
      return [x, ground(x, z) + h, z];
    };
    for (const f of rails) {
      const h = kerb + (height - kerb) * f - 0.03;
      for (let i = 0; i < bays; i += detail ? bays : 1) {
        const [p, q] = [at(i, h), at(detail ? bays : i + 1, h)];
        const [p1, q1] = [p, q].map(([x, yy, z]) => [x, yy + 0.05, z]);
        b.quad(p, q, q1, p1);
        b.quad(q, p, p1, q1);
      }
    }
    if (detail < 2) for (let i = 0; i <= bays; i++) {
      const [x, base, z] = at(i, 0);
      b.box(x - 0.03, base + kerb - 0.05, z - 0.03, x + 0.03, base + height, z + 0.03, ['bottom']);
    }
  }
  return colliders.map((c) => ({ ...c, y1: c.y1 - kerb + height }));
}

/**
 * Compound wall along its centre line. gates: [{ at: [x, z], width }] stay open from the ground up.
 * coping 'slanted' sheds water to both sides, 'flat' is a slab, 'crenel' a slab with merlons.
 * y: ground height or (x, z) => height. Returns { mesh, colliders }; the mesh part is written into b.
 */
export function addCompoundWall(b, { pts, closed = true, height, thickness, coping = 'slanted', gates = [], material = 'laterite', tint, y = 0, detail = 0, tag = 'precinct:wall', skirt = 0.5 }) {
  const ground = typeof y === 'function' ? y : () => y;
  const half = thickness / 2;
  const spans = wallSpans(pts, { closed, r: half, openings: gates });
  const isCorner = (p) => pts.some((q, i) => (closed || (i > 0 && i < pts.length - 1)) && Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-3);
  const colliders = [];
  for (const s of spans) {
    const l = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const d = [(s.b[0] - s.a[0]) / l, (s.b[1] - s.a[1]) / l];
    const n = [-d[1], d[0]];
    // Run past the corner by half the thickness so that neighbouring spans close it.
    const from = isCorner(s.a) ? -half : 0;
    const to = isCorner(s.b) ? l + half : l;
    const count = Math.max(1, Math.ceil((to - from) / (detail === 2 ? 60 : 12)));
    for (let i = 0; i < count; i++) {
      const t0 = from + ((to - from) * i) / count;
      const t1 = from + ((to - from) * (i + 1)) / count;
      const at = (t, o, h) => {
        const x = s.a[0] + d[0] * t;
        const z = s.a[1] + d[1] * t;
        return [x + n[0] * o, ground(x, z) + h, z + n[1] * o];
      };
      const first = i === 0;
      const last = i === count - 1;
      const slab = (o, h0, h1, o1 = o) => {
        b.quad(at(t0, o, h0), at(t1, o, h0), at(t1, o1, h1), at(t0, o1, h1), { u0: t0, v0: h0 });
        b.quad(at(t1, -o, h0), at(t0, -o, h0), at(t0, -o1, h1), at(t1, -o1, h1), { u0: -t1, v0: h0 });
        if (first) b.quad(at(t0, -o, h0), at(t0, o, h0), at(t0, o1, h1), at(t0, -o1, h1));
        if (last) b.quad(at(t1, o, h0), at(t1, -o, h0), at(t1, -o1, h1), at(t1, o1, h1));
      };
      const flat = (o, o1, h, up) => {
        const q = [at(t0, o, h), at(t1, o, h), at(t1, o1, h), at(t0, o1, h)];
        b.quad(...(up ? q : q.reverse()));
      };
      b.use(material, tint);
      const cap = coping === 'slanted' ? Math.min(0.5, 0.28 * thickness + 0.12) : 0.14;
      const body = height - cap;
      slab(half, -skirt, body);
      const lip = Math.min(0.1, 0.12 * thickness + 0.02);
      flat(half + lip, half, body, false);
      flat(-half, -half - lip, body, false);
      if (coping === 'slanted') {
        slab(half + lip, body, body + 0.1);
        slab(half + lip, body + 0.1, height, 0.06);
        flat(0.06, -0.06, height, true);
      } else {
        slab(half + lip, body, height);
        flat(half + lip, -half - lip, height, true);
      }
      if (coping === 'crenel' && detail < 2) {
        const m = Math.max(1, Math.round((t1 - t0) / 1.1));
        for (let k = 0; k < m; k++) {
          const a = t0 + ((k + 0.25) / m) * (t1 - t0);
          const c = t0 + ((k + 0.75) / m) * (t1 - t0);
          const P = [at(a, half * 0.7, height), at(c, half * 0.7, height), at(c, -half * 0.7, height), at(a, -half * 0.7, height)];
          const T = P.map(([x, h, z]) => [x, h + 0.42, z]);
          for (let e = 0; e < 4; e++) b.quad(P[e], P[(e + 1) % 4], T[(e + 1) % 4], T[e]);
          b.quad(...T);
        }
      }
    }
    const lo = Math.min(ground(...s.a), ground(...s.b));
    const hi = Math.max(ground(...s.a), ground(...s.b));
    colliders.push(...spanColliders(s, half, lo - skirt, hi + height, tag));
    // At a corner the wall is drawn with a square end; the round end of the collider would leave its edge standing out by 0.4 of the half thickness.
    const square = (t0, t1) => prism([[t0, half], [t1, half], [t1, -half], [t0, -half]].map(([t, o]) => [s.a[0] + d[0] * t + n[0] * o, s.a[1] + d[1] * t + n[1] * o]), lo - skirt, hi + height, tag);
    if (half > 0.12) colliders.push(...(from < 0 ? [square(from, 0)] : []), ...(to > l ? [square(l, to)] : []));
  }
  return colliders;
}
