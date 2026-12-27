// Small modelling kit shared by all street props: bars, sheets, heaps, garlands, wheels, vessels, and baked occlusion.
// Local frame of every prop: origin on the ground in the middle, y up, the customer / street side is -z, the wall side is +z.
import { matId } from '../shared/materials.js';
import { multiply, rotation, trs } from '../shared/mesh.js';
import { value2 } from '../shared/noise.js';

export const WHITE = [255, 255, 255];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const shade = (c, k) => c.map((v) => clamp(v * k, 0, 255));
export const speckle = (rng, c, by = 0.08) => shade(c, rng.range(1 - by, 1 + by));

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const along = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];

export const move = (x, y, z, yaw = 0, s = 1) => trs(x, y, z, yaw, s);
/** Turn by yaw, then tilt about the local x axis (positive tips the top towards +z), then roll about z. */
export const pose = (x, y, z, yaw = 0, tilt = 0, roll = 0, s = 1) => {
  let m = trs(x, y, z, yaw, s);
  if (tilt) m = multiply(m, rotation(1, 0, 0, tilt));
  if (roll) m = multiply(m, rotation(0, 0, 1, roll));
  return m;
};

/** Square-edged bar between two points. w = width sideways, h = thickness; `up` fixes the roll. Ends are closed unless open. */
export function bar(b, a, c, w, h = w, { up = [0, 1, 0], open = false } = {}) {
  const d = unit(sub(c, a));
  let s = cross(d, up);
  if (Math.hypot(...s) < 1e-3) s = cross(d, [0, 0, 1]);
  s = unit(s);
  const v = cross(s, d);
  const at = (p, i, j) => along(along(p, s, (i * w) / 2), v, (j * h) / 2);
  const [a0, a1, a2, a3] = [at(a, -1, -1), at(a, 1, -1), at(a, 1, 1), at(a, -1, 1)];
  const [c0, c1, c2, c3] = [at(c, -1, -1), at(c, 1, -1), at(c, 1, 1), at(c, -1, 1)];
  b.quad(a1, c1, c2, a2);
  b.quad(c0, a0, a3, c3);
  b.quad(a3, a2, c2, c3);
  b.quad(a0, c0, c1, a1);
  if (!open) {
    b.quad(a0, a1, a2, a3);
    b.quad(c1, c0, c3, c2);
  }
  return b;
}

/** Bamboo or round-timber pole with slightly swollen nodes. */
export function pole(b, a, c, r, detail = 0) {
  if (detail) return b.tube([a, c], r, 4, { caps: false });
  const l = Math.hypot(...sub(c, a));
  const nodes = Math.max(1, Math.round(l / 0.7));
  const pts = [a];
  const radii = [r];
  for (let i = 1; i < nodes; i++) {
    const t = i / nodes;
    pts.push([lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t)]);
    radii.push(r * 1.16);
  }
  pts.push(c);
  radii.push(r * 0.86);
  return b.tube(pts, (t) => radii[Math.round(t * (pts.length - 1))], 5);
}

/** Rope, wire or cable hanging between two points; sag = drop of the middle below the chord. */
export function hang(a, c, sag, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([lerp(a[0], c[0], t), lerp(a[1], c[1], t) - 4 * sag * t * (1 - t), lerp(a[2], c[2], t)]);
  }
  return out;
}

/**
 * Two-sided smooth sheet: f(u, v) -> [x, y, z] for u, v in 0..1. Seen from the side where u runs right and v runs up it is front-facing.
 * uv in metres along the sheet. under = tint of the back. The faces lie `thick` to both sides of f and meet at the rim, or one would look in between.
 */
export function sheet(b, nu, nv, f, { under, thick = 0.004 } = {}) {
  const P = [];
  for (let j = 0; j <= nv; j++) {
    const row = [];
    for (let i = 0; i <= nu; i++) row.push(f(i / nu, j / nv));
    P.push(row);
  }
  const N = P.map((row, j) =>
    row.map((_, i) => {
      const du = sub(P[j][Math.min(nu, i + 1)], P[j][Math.max(0, i - 1)]);
      const dv = sub(P[Math.min(nv, j + 1)][i], P[Math.max(0, j - 1)][i]);
      return unit(cross(du, dv));
    }),
  );
  const width = Math.hypot(...sub(P[0][nu], P[0][0])) || 1;
  const height = Math.hypot(...sub(P[nv][0], P[0][0])) || 1;
  const front = b.rgb;
  const put = (side) => P.map((row, j) => row.map((p, i) => {
    const n = N[j][i];
    const off = i % nu && j % nv ? thick * side : 0;
    return b.vertex(p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off, n[0] * side, n[1] * side, n[2] * side, (i / nu) * width * side, (j / nv) * height);
  }));
  const A = put(1);
  b.rgb = under ?? front;
  const B = put(-1);
  b.rgb = front;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      b.tri(A[j][i], A[j][i + 1], A[j + 1][i + 1]);
      b.tri(A[j][i], A[j + 1][i + 1], A[j + 1][i]);
      b.tri(B[j][i], B[j + 1][i + 1], B[j][i + 1]);
      b.tri(B[j][i], B[j + 1][i], B[j + 1][i + 1]);
    }
  }
  return b;
}

/**
 * Tarpaulin tied over a frame. corners = [front-left, front-right, back-right, back-left] seen from above with the front at -z.
 * It sags between the frame bars, wrinkles towards the ties and hangs over the front edge by `lip` metres.
 */
export function tarp(b, corners, { sag = 0.12, lip = 0.18, wrinkle = 0.018, seed = 1, detail = 0, under } = {}) {
  const [fl, fr, br, bl] = corners;
  const nu = detail ? 3 : 9;
  const nv = detail ? 2 : 5;
  const lipShare = lip > 0 ? 1 / nv : 0;
  return sheet(b, nu, nv, (u, v) => {
    // u runs from right to left so that the outer side faces up.
    const x = 1 - u;
    const t = lip > 0 ? Math.max(0, (v - lipShare) / (1 - lipShare)) : v;
    const front = [lerp(fl[0], fr[0], x), lerp(fl[1], fr[1], x), lerp(fl[2], fr[2], x)];
    const back = [lerp(bl[0], br[0], x), lerp(bl[1], br[1], x), lerp(bl[2], br[2], x)];
    const p = [lerp(front[0], back[0], t), lerp(front[1], back[1], t), lerp(front[2], back[2], t)];
    const belly = Math.sin(Math.PI * x) * Math.sin(Math.PI * clamp(t, 0, 1));
    p[1] -= sag * (0.35 * belly + 0.65 * belly * belly) + 0.35 * sag * Math.sin(Math.PI * x) * (1 - t);
    if (!detail) p[1] += (value2(x * 7, t * 5, seed) - 0.5) * 2 * wrinkle;
    if (lip > 0 && v < lipShare) {
      const k = 1 - v / lipShare;
      p[1] -= lip * k * (0.75 + 0.5 * value2(x * 6, 0, seed + 3));
      p[2] -= 0.03 * k;
    }
    return p;
  }, { under: under ?? shade(b.rgb, 0.8) });
}

const PHI = (1 + Math.sqrt(5)) / 2;
const ICO = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map(unit);
const ICO_F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

// The same body once subdivided: 80 triangles for goods as big as a melon.
const [ICO2, ICO2_F] = (() => {
  const v = ICO.map((p) => [...p]);
  const f = [];
  const mids = new Map();
  const mid = (a, c) => {
    const k = a < c ? a * 64 + c : c * 64 + a;
    if (!mids.has(k)) mids.set(k, v.push(unit([v[a][0] + v[c][0], v[a][1] + v[c][1], v[a][2] + v[c][2]])) - 1);
    return mids.get(k);
  };
  for (let i = 0; i < ICO_F.length; i += 3) {
    const [a, c, e] = [ICO_F[i], ICO_F[i + 1], ICO_F[i + 2]];
    const [p, q, r] = [mid(a, c), mid(c, e), mid(e, a)];
    f.push(a, p, r, c, q, p, e, r, q, p, q, r);
  }
  return [v, f];
})();

/** Triangles of a unit body that somebody sees when it lies in a heap: not those that look down. */
const upper = (V, F) => F.filter((_, i) => {
  const k = i - (i % 3);
  return (V[F[k]][1] + V[F[k + 1]][1] + V[F[k + 2]][1]) / 3 > -0.42;
});
const ICO_UP = upper(ICO, ICO_F);
const ICO2_UP = upper(ICO2, ICO2_F);

/** Fruit, nuts, balls: a smooth body of 20 triangles (80 when fine), radii rx, ry, rz; heaped = without the underside. */
export function ball(b, x, y, z, rx, ry = rx, rz = rx, yaw = 0, { fine = false, heaped = false } = {}) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // The flat facets sit inside the sphere; grow them so that the silhouette has the intended size.
  const g = fine ? 1.03 : 1.08;
  const V = fine ? ICO2 : ICO;
  const F = fine ? (heaped ? ICO2_UP : ICO2_F) : heaped ? ICO_UP : ICO_F;
  const ids = V.map(([px, py, pz]) => {
    const n = unit([px / rx, py / ry, pz / rz]);
    const q = [px * rx * g, py * ry * g, pz * rz * g];
    return b.vertex(x + q[0] * c + q[2] * s, y + q[1], z - q[0] * s + q[2] * c, n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c, px * rx, py * ry);
  });
  for (let i = 0; i < F.length; i += 3) b.tri(ids[F[i]], ids[F[i + 1]], ids[F[i + 2]]);
  return b;
}

/** Flower head, sweet, pebble: eight triangles; four when it lies among others and nobody sees its underside. */
export function bud(b, x, y, z, r, h = r, heaped = false) {
  const n = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const ids = n.map(([p, q, s]) => b.vertex(x + p * r, y + q * h, z + s * r, p, q, s, p * r, s * r));
  const [e, t, w, d, s, u] = ids;
  for (const [i, j, k] of [[e, t, s], [t, w, s], [t, e, u], [w, t, u], ...(heaped ? [] : [[w, d, s], [d, e, s], [d, w, u], [e, d, u]])]) b.tri(i, j, k);
  return b;
}

/** Heap of round goods: only the visible shell is modelled. colours is a list to pick from. */
export function heap(b, rng, x, y, z, R, H, r, colours, { detail = 0, squash = 1, ex = 1, fine = false, small = false } = {}) {
  const one = small ? (bx, by, bz, a, h2) => bud(b, bx, by, bz, a * 1.12, h2 * 1.12) : (bx, by, bz, a, h2, turn2) => ball(b, bx, by, bz, a, h2, a, turn2, { fine, heaped: true });
  if (detail) {
    b.rgb = colours[0];
    return mound(b, x, y, z, R * ex, R, H, { rings: 2, segs: 7, seed: rng.int(1, 999), rough: 0.15 });
  }
  // Dark in the depth of the heap: the goods have no undersides, and one would look out on the other side between them.
  b.rgb = shade(colours[0], 0.4);
  mound(b, x, y, z, R * ex * 0.9, R * 0.9, H, { rings: 1, segs: 6 });
  const layers = Math.max(1, Math.round(H / (r * 1.55)));
  for (let k = 0; k < layers; k++) {
    const t = k / layers;
    const ring = (R - r * 0.6) * Math.sqrt(Math.max(0, 1 - t)) * (1 - 0.35 * t);
    const n = Math.max(1, Math.floor((Math.PI * ring * (1 + ex)) / (2.05 * r)));
    const turn = rng.range(0, 6);
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      b.rgb = speckle(rng, rng.pick(colours), 0.07);
      const j = rng.range(-0.12, 0.12) * r;
      one(x + Math.cos(a) * (n === 1 ? 0 : ring * ex) + j, y + r * 0.85 + k * r * 1.55, z + Math.sin(a) * (n === 1 ? 0 : ring) - j, r, r * squash, rng.range(0, 3));
    }
  }
  b.rgb = speckle(rng, colours[0], 0.05);
  return one(x, y + r * 0.6 + layers * r * 1.5, z, r, r * squash, 0);
}

/** Lumpy dome of loose stuff: sand, petals, leaves, grain. profile(t) gives height share at radius share t. */
export function mound(b, x, y, z, rx, rz, h, { rings = 5, segs = 14, seed = 1, rough = 0.1, lump = 3, profile = (t) => Math.cos((t * Math.PI) / 2) ** 0.8, skirt = 0.02 } = {}) {
  const P = [[[x, y + h * (1 - rough * 0.3), z]]];
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    const row = [];
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const edge = 1 + (value2(Math.cos(a) * 1.7 + 9, Math.sin(a) * 1.7 + 9, seed) - 0.5) * 0.5;
      const px = Math.cos(a) * t * rx * edge;
      const pz = -Math.sin(a) * t * rz * edge;
      const bump = (value2(px * lump * 2 + 31, pz * lump * 2 + 17, seed) - 0.5) * 2 * rough * h * (1 - t * t);
      row.push([x + px, i === rings ? y - skirt : y + h * profile(t) + bump, z + pz]);
    }
    P.push(row);
  }
  const at = (i, k) => (i === 0 ? P[0][0] : P[i][(k + segs) % segs]);
  const normal = (i, k) => {
    if (i === 0) return [0, 1, 0];
    const du = sub(at(i, k + 1), at(i, k - 1));
    const dv = sub(at(i - 1, k), at(Math.min(rings, i + 1), k));
    return unit(cross(du, dv));
  };
  const ids = P.map((row, i) => row.map((p, k) => {
    const n = normal(i, k);
    return b.vertex(p[0], p[1], p[2], n[0], n[1], n[2], p[0], -p[2]);
  }));
  for (let k = 0; k < segs; k++) b.tri(ids[0][0], ids[1][k], ids[1][(k + 1) % segs]);
  for (let i = 1; i < rings; i++) {
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      b.tri(ids[i][k], ids[i + 1][k], ids[i + 1][k1]);
      b.tri(ids[i][k], ids[i + 1][k1], ids[i][k1]);
    }
  }
  return b;
}

/**
 * Flower garland along points: a knobbly rope whose beads change colour. pattern = list of colours, one per segment.
 * A wreath ends where it begins; the ends of any other garland are drawn together.
 */
export function garland(b, pts, r, pattern, { sides = 5 } = {}) {
  const keep = b.rgb;
  const last = pts.length - 1;
  const wreath = Math.hypot(...sub(pts[last], pts[0])) < 1e-6;
  const dir = (i) => unit(sub(pts[i + 1], pts[i]));
  // Both beads at a joint use the direction half way between theirs, so that no wedge stays open at a bend.
  const bend = pts.map((_, i) => {
    const before = i ? dir(i - 1) : dir(wreath ? last - 1 : 0);
    const after = i < last ? dir(i) : dir(wreath ? 0 : last - 1);
    return unit(along(before, after, 1));
  });
  const neck = pts.map((_, i) => (wreath || (i && i < last) ? 0.72 : 0.12));
  let side = Math.abs(bend[0][2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const row = (p, d, k, rgb) => {
    side = unit(sub(side, d.map((v) => v * (side[0] * d[0] + side[1] * d[1] + side[2] * d[2]))));
    const w = cross(d, side);
    b.rgb = rgb;
    return Array.from({ length: sides + 1 }, (_, j) => {
      const a = (j / sides) * Math.PI * 2;
      const n = [0, 1, 2].map((q) => side[q] * Math.cos(a) + w[q] * Math.sin(a));
      return b.vertex(p[0] + n[0] * r * k, p[1] + n[1] * r * k, p[2] + n[2] * r * k, n[0], n[1], n[2], a * r, 0);
    });
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const rgb = pattern[i % pattern.length];
    const mid = pts[i].map((v, q) => (v + pts[i + 1][q]) / 2);
    const rows = [row(pts[i], bend[i], neck[i], shade(rgb, 0.82)), row(mid, dir(i), 1.12, rgb), row(pts[i + 1], bend[i + 1], neck[i + 1], shade(rgb, 0.82))];
    for (let q = 0; q < 2; q++) {
      for (let j = 0; j < sides; j++) {
        b.tri(rows[q][j], rows[q][j + 1], rows[q + 1][j + 1]);
        b.tri(rows[q][j], rows[q + 1][j + 1], rows[q + 1][j]);
      }
    }
  }
  b.rgb = keep;
  return b;
}

/** Vessel turned on the wheel: profile [[r, y], ...] of the outside, closed at the bottom, dark or filled inside. */
export function vessel(b, x, y, z, profile, { segs = 12, inside = [40, 34, 30], fill } = {}) {
  const at = profile.map(([r, h]) => [r, y + h]);
  b.lathe(x, z, [[0, at[0][1]], ...at], segs);
  const [r, top] = at[at.length - 1];
  const keep = b.rgb;
  const level = fill ? top - r * 0.2 : top - Math.min(0.14, (top - at[0][1]) * 0.6);
  // A profile that runs downwards faces inwards.
  b.lathe(x, z, [[r, top], [r * 0.92, top]], segs);
  b.rgb = inside;
  b.lathe(x, z, [[r * 0.92, top], [r * 0.87, level]], segs);
  b.rgb = fill ?? inside;
  b.lathe(x, z, [[r * 0.87, level], [0, level]], segs);
  b.rgb = keep;
  return b;
}

/** Cane basket or tray, r at the rim. */
export function basket(b, x, y, z, r, h, { segs = 12, rgb = [186, 148, 96], fill } = {}) {
  b.use('wood_paint', rgb);
  vessel(b, x, y, z, [[r * 0.72, 0], [r * 0.95, h * 0.75], [r, h * 0.86], [r * 1.03, h]], { segs, inside: shade(rgb, 0.6), fill });
  return b;
}

/** Sweet or biscuit jar with a screw lid. */
export function jar(b, x, y, z, r, h, content, lid = [196, 40, 36], detail = 0) {
  if (detail) return b.use('plastic', content).cylinder(x, z, r, y, y + h, 5);
  b.use('plastic', content);
  b.lathe(x, z, [[r * 0.92, y], [r, y + h * 0.08], [r, y + h * 0.72], [r * 0.72, y + h * 0.82]], 8);
  b.use('plastic', lid).cylinder(x, z, r * 0.78, y + h * 0.82, y + h, 8);
  return b;
}

/**
 * Spoked cycle wheel in the plane x = 0 of its own frame (axle along x), centre at the origin.
 * Tyre, rim and thin spokes near by; a dark ring with a few spokes further off.
 */
export function wheel(b, R, { width = 0.035, spokes = 14, detail = 0, rim = [150, 152, 154], tyre = [58, 56, 54] } = {}) {
  const at = (r, a) => [0, Math.sin(a) * r, Math.cos(a) * r];
  if (detail) {
    // A flat ring and three crossing spokes, visible from both sides. The spokes end at the ring: in one plane they would flicker over it.
    const seg = 10;
    const reach = (R - width * 1.7) * 0.955;
    b.use('rubber', tyre.map((v) => Math.min(255, v * 4)));
    for (let i = 0; i < seg; i++) {
      const [a0, a1] = [(i / seg) * Math.PI * 2, ((i + 1) / seg) * Math.PI * 2];
      const [p, q, r, s] = [at(R, a0), at(R, a1), at(R - width * 1.7, a1), at(R - width * 1.7, a0)];
      b.quad(p, q, r, s);
      b.quad(s, r, q, p);
    }
    b.use('metal_paint', rim);
    for (let i = 0; i < 3; i++) {
      const a = i * 1.0472;
      const [c, d] = [at(reach, a), at(reach, a + Math.PI)];
      const w = [0, Math.cos(a) * 0.006, -Math.sin(a) * 0.006];
      const [p, q, r, s] = [[0, c[1] - w[1], c[2] - w[2]], [0, c[1] + w[1], c[2] + w[2]], [0, d[1] + w[1], d[2] + w[2]], [0, d[1] - w[1], d[2] - w[2]]];
      b.quad(p, q, r, s);
      b.quad(s, r, q, p);
    }
    return b;
  }
  // One tube: its outer half is the tyre, its inner half the rim.
  const seg = 16;
  const r = width / 2;
  const half = (from) => {
    const rows = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const [, sy, cz] = at(1, a);
      rows.push([0, 1, 2].map((j) => {
        const t = from + (j / 2) * Math.PI;
        const n = [Math.cos(t), sy * Math.sin(t), cz * Math.sin(t)];
        return b.vertex(n[0] * r, sy * (R - r + Math.sin(t) * r), cz * (R - r + Math.sin(t) * r), n[0], n[1], n[2], a * R, t * r);
      }));
    }
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < 2; j++) {
        b.tri(rows[i][j], rows[i + 1][j + 1], rows[i][j + 1]);
        b.tri(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1]);
      }
    }
  };
  b.use('rubber', tyre.map((v) => Math.min(255, v * 4)));
  half(0);
  b.use('metal_paint', rim);
  half(Math.PI);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const s = i % 2 ? 1 : -1;
    const [, fy, fz] = at(0.02, a + s * 0.4);
    const [, ry, rz] = at(R - width, a);
    const w = [Math.cos(a) * 0.0032, -Math.sin(a) * 0.0032];
    const [p, q, u, v] = [[s * 0.025, fy - w[0], fz - w[1]], [s * 0.025, fy + w[0], fz + w[1]], [0, ry + w[0], rz + w[1]], [0, ry - w[0], rz - w[1]]];
    b.quad(p, q, u, v);
    b.quad(v, u, q, p);
  }
  b.at(rotation(0, 0, 1, Math.PI / 2), (q) => q.cylinder(0, 0, 0.022, -0.045, 0.045, 6, { bottom: true }));
  return b;
}

/**
 * Closed skin around an axis: f(a, t) -> [x, y, z] for angle a (counter-clockwise seen against the axis) and t in 0..1 along it.
 * Normals come from the surface itself. The ends are pinched shut.
 */
export function skin(b, sides, rows, f) {
  const P = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: sides }, (_, i) => f((i / sides) * Math.PI * 2, j / rows)));
  const at = (j, i) => P[j][(i + sides) % sides];
  const ids = P.map((row, j) => Array.from({ length: sides + 1 }, (_, i) => {
    const du = sub(at(j, i + 1), at(j, i - 1));
    const dv = sub(at(Math.min(rows, j + 1), i), at(Math.max(0, j - 1), i));
    const n = cross(du, dv);
    const l = Math.hypot(...n);
    const out = l > 1e-9 ? n.map((q) => q / l) : unit(j === 0 ? sub(at(0, i), at(1, i)) : sub(at(rows, i), at(rows - 1, i)));
    const p = at(j, i);
    return b.vertex(p[0], p[1], p[2], out[0], out[1], out[2], (i / sides) * 0.9, j / rows);
  }));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < sides; i++) {
      b.tri(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1]);
      b.tri(ids[j][i], ids[j + 1][i + 1], ids[j + 1][i]);
    }
  }
  return b;
}

const profile = (rows, t) => {
  const i = Math.min(rows.length - 2, Math.floor(t * (rows.length - 1)));
  const q = t * (rows.length - 1) - i;
  return [lerp(rows[i][0], rows[i + 1][0], q), lerp(rows[i][1], rows[i + 1][1], q)];
};
const boxy = (a, k) => [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** k, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** k];

const TIED = [[0.55, 0], [0.9, 0.02], [1, 0.2], [0.98, 0.45], [0.9, 0.64], [0.62, 0.79], [0.2, 0.87], [0.3, 0.97], [0.05, 0.99]];
const ROLLED = [[0.55, 0], [0.92, 0.03], [1, 0.25], [0.96, 0.55], [0.97, 0.82], [1.07, 0.87], [1.06, 0.96], [0.93, 0.98], [0.6, 0.84]]; // the last one ends under the goods

/** Gunny sack standing up: tied at the neck, or rolled down with `open` = colour of what is inside. */
export function sack(b, x, y, z, w, h, d, { rgb = [176, 146, 104], yaw = 0, open, detail = 0, seed = 1 } = {}) {
  const rows = open ? ROLLED : TIED;
  b.at(move(x, y, z, yaw), () => {
    b.use('cloth', rgb);
    skin(b, detail ? 5 : 10, detail ? 4 : rows.length - 1, (a, t) => {
      const [k, q] = profile(rows, t);
      const [c, s] = boxy(a, 0.72);
      const lump = 1 + (value2(c * 1.3 + 5, q * 3 + s * 1.3, seed) - 0.5) * 0.26 * (1 - q * 0.4);
      const fold = q > 0.6 && !open && !detail ? 1 + 0.16 * Math.sin(a * 5) * (q - 0.6) * 2.5 : 1;
      return [c * k * lump * fold * (w / 2), q * h, -s * k * lump * fold * (d / 2)];
    });
    if (open) {
      b.use('flat', open);
      mound(b, 0, h * 0.88, 0, w * 0.45, d * 0.45, h * 0.13, { rings: 2, segs: detail ? 5 : 9, seed, rough: 0.05, skirt: 0.01 });
    }
  });
  return b;
}

const PILLOW = [[0.02, 0.01], [0.74, 0.05], [0.97, 0.2], [1, 0.5], [0.96, 0.8], [0.72, 0.95], [0.02, 0.99]];

/** Full sack lying down along x, flattened by its own weight; l x h x w. */
export function sackDown(b, x, y, z, l, h, w, { rgb = [176, 146, 104], yaw = 0, detail = 0, seed = 1 } = {}) {
  b.use('cloth', rgb);
  b.at(move(x, y, z, yaw), () => skin(b, detail ? 6 : 10, detail ? 4 : 6, (a, t) => {
    const [k, q] = profile(PILLOW, t);
    const [c, s] = boxy(a, 0.7);
    const lump = 1 + (value2(q * 3 + 7, c * 1.4 + s, seed) - 0.5) * 0.24;
    return [(q - 0.5) * l, h / 2 + s * k * lump * (h / 2) - (s < 0 ? 0 : 0.03 * h * Math.sin(q * 9 + seed)), -c * k ** 0.4 * lump * (w / 2)];
  }));
  return b;
}

/** Strips of small foil packets hanging from a bar, the way every betel and tea stall shows them. */
export function packetStrips(b, rng, x0, x1, y, z, n, { length = 0.62, detail = 0, w = 0.075 } = {}) {
  const foil = [[196, 44, 40], [34, 120, 66], [214, 168, 44], [70, 60, 140], [222, 110, 36], [40, 110, 170], [200, 196, 186], [150, 30, 86]];
  for (let i = 0; i < n; i++) {
    const x = lerp(x0, x1, n === 1 ? 0.5 : i / (n - 1)) + rng.range(-0.012, 0.012);
    const c = rng.pick(foil);
    const c2 = rng.pick(foil);
    const len = length * rng.range(0.55, 1.1);
    const k = detail ? 1 : Math.max(3, Math.round(len / 0.1));
    for (let j = 0; j < k; j++) {
      const y1 = y - (len * j) / k;
      const y0 = y - (len * (j + (detail ? 1 : 0.93))) / k;
      const dz = detail ? 0 : rng.range(-0.006, 0.006);
      b.use('plastic', j % 2 && !detail ? mixRgb(c, c2, 0.35) : c);
      b.quad([x + w / 2, y0, z + dz], [x - w / 2, y0, z + dz], [x - w / 2, y1, z], [x + w / 2, y1, z]);
      b.use('plastic', [196, 198, 200]);
      b.quad([x - w / 2, y0, z + dz], [x + w / 2, y0, z + dz], [x + w / 2, y1, z], [x - w / 2, y1, z]);
    }
  }
  return b;
}

/** Monobloc-style low stool or box stool. */
export function stool(b, x, z, h, w, rgb, detail = 0) {
  b.use('plastic', rgb);
  b.boxAt(x, h - 0.03, z, w, 0.03, w);
  const s = w / 2 - 0.02;
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    if (detail) b.boxAt(x + i * s, -0.03, z + j * s, 0.035, h, 0.035, ['top', 'bottom']);
    else bar(b, [x + i * (s + 0.03), -0.03, z + j * (s + 0.03)], [x + i * s, h - 0.03, z + j * s], 0.04, 0.02, { open: true });
  }
  return b;
}

/** Plank bench: two trestles and one or two boards. */
export function plankBench(b, x, z, len, h, d, yaw, rgb = WHITE, detail = 0) {
  b.at(move(x, 0, z, yaw), () => {
    b.use('wood_old', rgb);
    if (detail) {
      b.box(-len / 2, h - 0.04, -d / 2, len / 2, h, d / 2);
      for (const s of [-1, 1]) b.boxAt(s * (len / 2 - 0.14), -0.05, 0, 0.06, h + 0.01, d * 0.8, ['top', 'bottom']);
      return;
    }
    b.box(-len / 2, h - 0.035, -d / 2, len / 2, h, -0.005);
    b.box(-len / 2 + 0.012, h - 0.035, 0.005, len / 2 - 0.02, h - 0.002, d / 2);
    for (const s of [-1, 1]) {
      const e = s * (len / 2 - 0.16);
      for (const t of [-1, 1]) bar(b, [e + s * 0.03, -0.06, t * (d / 2 + 0.01)], [e, h - 0.035, t * (d / 2 - 0.05)], 0.045, 0.045, { up: [1, 0, 0], open: true });
      bar(b, [e, h * 0.45, -d / 2 + 0.02], [e, h * 0.45, d / 2 - 0.02], 0.03, 0.04, { open: true });
    }
    bar(b, [-len / 2 + 0.16, h * 0.45, 0], [len / 2 - 0.16, h * 0.45, 0], 0.035, 0.035, { open: true });
  });
  return b;
}

/** Aluminium kettle with spout and hoop handle. */
export function kettle(b, x, y, z, r, yaw = 0, detail = 0) {
  b.at(move(x, y, z, yaw), () => {
    b.use('metal_paint', [176, 174, 168]);
    b.lathe(0, 0, [[r * 0.86, 0], [r, r * 0.25], [r * 0.94, r * 0.8], [r * 0.5, r * 1.15], [0, r * 1.2]], detail ? 6 : 10);
    if (detail) return;
    b.lathe(0, 0, [[r * 0.16, r * 1.18], [r * 0.16, r * 1.36], [0, r * 1.4]], 6);
    b.tube([[r * 0.8, r * 0.35, 0], [r * 1.35, r * 0.7, 0], [r * 1.6, r * 1.15, 0]], (t) => r * (0.2 - 0.09 * t), 6, { caps: false });
    b.tube([[-r * 0.55, r * 1.05, 0], [-r * 0.5, r * 1.75, 0], [0, r * 2.0, 0], [r * 0.5, r * 1.75, 0], [r * 0.55, r * 1.05, 0]], r * 0.055, 4, { caps: false });
  });
  return b;
}

/** Plastic drum, jerry can sized to order. */
export function drum(b, x, z, r, h, rgb, detail = 0) {
  b.use('plastic', rgb);
  if (detail) return b.cylinder(x, z, r, -0.02, h, 7);
  b.lathe(x, z, [[r * 0.94, -0.02], [r, 0.05], [r, h * 0.31], [r * 1.03, h * 0.35], [r, h * 0.39], [r, h * 0.63], [r * 1.03, h * 0.67], [r, h * 0.71], [r * 0.97, h * 0.96], [r * 0.9, h]], 12);
  return b.use('plastic', shade(rgb, 0.7)).lathe(x, z, [[r * 0.9, h], [r * 0.88, h - 0.02], [0, h - 0.02]], 12);
}

export function bucket(b, x, y, z, r, h, rgb, { detail = 0, water = true } = {}) {
  b.use('plastic', rgb);
  if (detail) return b.lathe(x, z, [[r * 0.75, y], [r, y + h], [0, y + h]], 6);
  vessel(b, x, y, z, [[r * 0.74, 0], [r * 0.97, h * 0.94], [r * 1.05, h * 0.95], [r * 1.05, h]], { segs: 12, inside: shade(rgb, 0.55), fill: water ? [96, 112, 116] : undefined });
  b.use('metal_paint', [150, 150, 150]);
  return b.tube([[x - r, y + h * 0.9, z], [x - r * 0.75, y + h * 0.55, z - r * 0.9], [x, y + h * 0.42, z - r * 1.08], [x + r * 0.75, y + h * 0.55, z - r * 0.9], [x + r, y + h * 0.9, z]], 0.004, 3, { caps: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Sun and road dust

const DUST = [168, 138, 106];
const CLEAN = new Set(['lamp', 'flower', 'glass_dark', 'glass_clear'].map(matId));

/** Bleaches paint, cloth and plastic a little and lets road dust settle on the lowest half metre. */
export function weather(mesh, { fade = 0.17, dust = 0.34, height = 0.55 } = {}) {
  const { colors: C, positions: P, mats } = mesh;
  for (let i = 0; i < mats.length; i++) {
    if (CLEAN.has(mats[i])) continue;
    const grey = 0.3 * C[i * 4] + 0.59 * C[i * 4 + 1] + 0.11 * C[i * 4 + 2];
    const d = dust * clamp(1 - P[i * 3 + 1] / height, 0, 1) * (0.55 + 0.9 * value2(P[i * 3] * 3, P[i * 3 + 2] * 3 + P[i * 3 + 1] * 5, 11));
    for (let k = 0; k < 3; k++) {
      const c = lerp(C[i * 4 + k], grey, fade);
      C[i * 4 + k] = Math.round(lerp(c, DUST[k] * (0.45 + grey / 420), clamp(d, 0, 0.6)));
    }
  }
  return mesh;
}

// ---------------------------------------------------------------------------------------------------------------
// Ambient occlusion

const RAYS = 12;
const DIRS = Array.from({ length: RAYS }, (_, i) => {
  const y = (i + 0.5) / RAYS;
  const a = i * 2.399963;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

/**
 * Multiplies baked occlusion into vertex alpha. The prop is turned into a coarse voxel set and every vertex looks through it
 * in a dozen directions; the ground plane counts as solid. Cheap enough to run once per archetype while loading.
 */
export function bakeAO(mesh, { cell, reach = 0.85, strength = 0.85, ground = true } = {}) {
  const P = mesh.positions;
  const n = mesh.mats.length;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) {
    const k = i % 3;
    if (P[i] < lo[k]) lo[k] = P[i];
    if (P[i] > hi[k]) hi[k] = P[i];
  }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const h = cell ?? clamp(size / 52, 0.012, 0.07);
  const span = Math.min(reach, size * 0.6);
  const dim = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / h) + 3);
  const grid = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const at = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / h) + 1;
    const j = Math.floor((y - lo[1]) / h) + 1;
    const k = Math.floor((z - lo[2]) / h) + 1;
    return i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2] ? -1 : (k * dim[1] + j) * dim[0] + i;
  };
  const I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const e = Math.max(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]), Math.hypot(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]), Math.hypot(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]));
    const m = Math.min(80, Math.ceil(e / (h * 0.8)));
    for (let u = 0; u <= m; u++) {
      for (let v = 0; v <= m - u; v++) {
        const [p, q] = m ? [u / m, v / m] : [0, 0];
        const r = 1 - p - q;
        const g = at(P[a] * r + P[b] * p + P[c] * q, P[a + 1] * r + P[b + 1] * p + P[c + 1] * q, P[a + 2] * r + P[b + 2] * p + P[c + 2] * q);
        if (g >= 0) grid[g] = 1;
      }
    }
  }
  const N = mesh.normals;
  const cache = new Map();
  for (let i = 0; i < n; i++) {
    const [x, y, z, nx, ny, nz] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    // Position to 5 mm and direction to a quarter, packed into one exact integer.
    const id = (((Math.round((x - lo[0]) * 200) * 8192 + Math.round((y - lo[1]) * 200)) * 8192 + Math.round((z - lo[2]) * 200)) * 9 + Math.round(nx * 4) + 4) * 81 + (Math.round(ny * 4) + 4) * 9 + Math.round(nz * 4) + 4;
    let open = cache.get(id);
    if (open === undefined) {
      // Basis around the normal.
      const s = Math.abs(ny) < 0.9 ? unit([nz, 0, -nx]) : [1, 0, 0];
      const w = cross([nx, ny, nz], s);
      let blocked = 0;
      let total = 0;
      for (const [dx, dy, dz] of DIRS) {
        const d = [s[0] * dx + nx * dy + w[0] * dz, s[1] * dx + ny * dy + w[1] * dz, s[2] * dx + nz * dy + w[2] * dz];
        total += dy;
        for (let q = 1.9 * h; q < span; q += h * 1.2) {
          const py = y + d[1] * q;
          const g = ground && py < -0.01 ? 0 : at(x + d[0] * q, py, z + d[2] * q);
          if (ground && py < -0.01) {
            blocked += dy * 0.55 * (1 - q / span);
            break;
          }
          if (g >= 0 && grid[g]) {
            blocked += dy * (1 - 0.75 * (q / span));
            break;
          }
        }
      }
      open = 1 - strength * (blocked / total);
      cache.set(id, open);
    }
    mesh.colors[i * 4 + 3] = Math.round(mesh.colors[i * 4 + 3] * clamp(open, 0.12, 1));
  }
  return mesh;
}

/**
 * Stand-in for a stall more than a hundred metres away: boxes [material, rgb, x0, y0, z0, x1, y1, z1] and awnings
 * [rgb, front-left, front-right, back-right, back-left], shaded below.
 */
export function standIn(b, boxes, awnings = []) {
  for (const [mat, rgb, ...q] of boxes) b.use(mat, rgb).box(...q, ['bottom']);
  for (const [rgb, fl, fr, br, bl] of awnings) {
    b.use('cloth', rgb).quad(fl, bl, br, fr);
    b.use('cloth', shade(rgb, 0.6)).quad(fl, fr, br, bl);
  }
}
