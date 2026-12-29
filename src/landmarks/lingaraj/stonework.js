// Stone surfaces of Lingaraj that the shared kit does not have: a spire plan with rounded pagas, a skin that shades them round, carved pieces, and weathering.
// All of it is modelled from the temple type; nothing here is measured. Same frame and side numbers as the kit (0 = +z, 1 = +x, 2 = -z, 3 = -x).
import { trs } from '../deps.js';
import { value2 } from '../../shared/noise.js';
import { MATERIALS } from '../../shared/materials.js';
import { lion, relief } from '../kit/ornament.js';

/** Even tan-grey ashlar for the body and the carved courses: of the baked families the nearest to daylight photographs. No new texture. */
export const STONE = 'sandstone_plain';
export const CARVED = 'sandstone_carved';

const TURN = [(t, d) => [t, d], (t, d) => [d, -t], (t, d) => [-t, -d], (t, d) => [-d, t]];
const out2 = ([ax, az], [bx, bz]) => {
  const l = Math.hypot(bx - ax, bz - az) || 1;
  return [-(bz - az) / l, (bx - ax) / l];
};
const mean = (p, q) => {
  const l = Math.hypot(p[0] + q[0], p[1] + q[1]) || 1;
  return [(p[0] + q[0]) / l, (p[1] + q[1]) / l];
};
const CREASE = Math.cos(0.95);

/**
 * Five-projection plan of the spire, half size `half` at the raha face. The corner pagas turn round their corner, the intermediate pagas are
 * half-round piers and the raha is a flat pilaster with two flutes; deep dark chases part them.
 * Returns ring(k, off): the plan scaled by k with a moulding offset. The bottoms of the chases take no offset, so they run through all courses.
 */
export function spirePlan({ half, step, groove, chase, detail }) {
  const c = half - 2 * step;
  const [w1, w2] = [0.64 * c, 0.3 * c]; // the same divisions as the wall below (kit/plan.js)
  const R = 0.1 * c;
  const left = []; // [t, d, light, fixed]
  const arc = (angles) => angles.forEach((a) => left.push([-(c - R) - R * Math.sin(a), c - R + R * Math.cos(a), 1]));
  const slot = (w, d) => left.push([-(w + groove), d - chase, 0.2, true], [-w, d - chase, 0.2, true]);
  const pier = (xs) => {
    const [m, h] = [(w1 + w2 + groove) / 2, (w1 - w2 - groove) / 2];
    for (const x of xs) left.push([-m + h * x, c + step - 0.2 * h * 2 * x * x, 1 - 0.22 * x * x]);
  };
  if (detail === 0) {
    const e = 0.028 * c;
    arc([Math.PI / 4, Math.PI / 8, 0]);
    left.push([-(w1 + groove) - e, c, 1], [-(w1 + groove), c - e, 0.9]);
    slot(w1, c);
    pier([-1, -0.6, 0, 0.6, 1]);
    slot(w2, c + step);
    left.push([-w2, half - e, 0.9], [-w2 + e, half, 1]);
    const f = 0.62 * w2;
    left.push([-f - 1.6 * e, half, 1], [-f - e, half - 1.1 * e, 0.45], [-f, half - 1.1 * e, 0.45], [-f + 0.6 * e, half, 1]);
  } else if (detail === 1) {
    arc([0]);
    left.push([-(w1 + groove), c, 1]);
    slot(w1, c);
    pier([-1, 0, 1]);
    slot(w2, c + step);
    left.push([-w2, half, 1]);
  } else {
    left.push([-c + 0.3 * R, c - 0.3 * R, 1], [-w1, c, 0.4], [-w1, c + step * 0.8, 0.9], [-w2, c + step * 0.8, 0.4], [-w2, half, 1]);
  }
  const right = left.map(([t, d, a, f]) => [-t, d, a, f]).reverse();
  if (detail !== 1) right.pop(); // the middle of the corner belongs to the next side
  const pts = [];
  const ao = [];
  const fixed = [];
  const side = [];
  for (let s = 0; s < 4; s++) for (const [t, d, a, f] of [...left, ...right]) {
    pts.push(TURN[s](t, d));
    ao.push(a);
    fixed.push(Boolean(f));
    side.push(s);
  }
  const n = pts.length;
  const seg = pts.map((p, i) => out2(p, pts[(i + 1) % n]));
  const push = pts.map((_, i) => (fixed[i] ? [0, 0] : mean(seg[(i + n - 1) % n], seg[i])));
  // Horizontal shading direction at both ends of every segment: round where the plan is round, hard at the arrises.
  const smooth = (i, j) => (seg[i][0] * seg[j][0] + seg[i][1] * seg[j][1] > CREASE ? mean(seg[i], seg[j]) : seg[i]);
  const ends = seg.map((_, i) => [smooth(i, (i + n - 1) % n), smooth(i, (i + 1) % n)]);
  return (k, off = 0) => ({ pts: pts.map((p, i) => [p[0] * k + push[i][0] * off, p[1] * k + push[i][1] * off]), ao, side, ends });
}

/** Skin of spirePlan rings: rows [{ ring, y, ao, mat, rgb }] from bottom to top; mat and rgb of a row belong to the band above it. */
export function roundSkin(b, rows) {
  return studySkin(b,rows,()=>{});
}

function stockRoundSkin(b, rows) {
  const base = rows[0].ring.pts;
  const n = base.length;
  const u = [0];
  for (let i = 0; i < n; i++) u.push(u[i] + Math.hypot(base[(i + 1) % n][0] - base[i][0], base[(i + 1) % n][1] - base[i][1]));
  for (let r = 0; r + 1 < rows.length; r++) {
    const [lo, hi] = [rows[r], rows[r + 1]];
    b.use(lo.mat, lo.rgb);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, c, d, e] = [lo.ring.pts[i], lo.ring.pts[j], hi.ring.pts[j], hi.ring.pts[i]];
      // Normal of the face from its diagonals; its slope is kept, its direction in plan is the smoothed one.
      const [p, q, h] = [[d[0] - a[0], d[1] - a[1]], [e[0] - c[0], e[1] - c[1]], hi.y - lo.y];
      const [nx, ny, nz] = [h * (q[1] - p[1]), p[1] * q[0] - p[0] * q[1], h * (p[0] - q[0])];
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) continue;
      const flat = Math.hypot(nx, nz) / l;
      const [s, t] = lo.ring.ends[i];
      const put = (v, y, m, k, uu, light) => b.vertex(v[0], y, v[1], m[0] * flat, ny / l, m[1] * flat, uu, y, Math.round(255 * lo.ring.ao[k] * light));
      const ids = [put(a, lo.y, s, i, u[i], lo.ao), put(c, lo.y, t, j, u[i + 1], lo.ao), put(d, hi.y, t, j, u[i + 1], hi.ao), put(e, hi.y, s, i, u[i], hi.ao)];
      b.tri(ids[0], ids[1], ids[2]).tri(ids[0], ids[2], ids[3]);
    }
  }
}

// ---- Carved pieces. Local frame as in kit/ornament.js: x along the wall, y up, +z out of it. All are abstract: no figure, emblem or
// inscription of the real temple is copied or named. z0 < 0 is how far a piece runs back into a wall or roof that leans away from it.

/** Block centred on the wall axis; its back is never seen. */
export const slab = (b, w, y0, y1, z1, z0 = -0.02) => b.box(-w / 2, y0, z0, w / 2, y1, z1, ['north']);

/** Upright plate with a star-shaped outline (counter-clockwise from the front, seen from `heart`). */
function plate(b, outline, heart, z0, z1) {
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    b.face([...heart, z1], [...p, z1], [...q, z1]);
    b.quad([...p, z1], [...p, z0], [...q, z0], [...q, z1]);
  });
}

/** Ring moulding in the plane of the wall. open: angle left out at the foot, which makes it a horseshoe. */
function ringMould(b, x, y, z, r, thick, open = 0, n = 14) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + open / 2 + (i / n) * (2 * Math.PI - open);
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]);
  }
  b.tube(pts, thick, 5, { caps: open > 0 });
}

/** Engaged column with foot and capital. */
export function colonette(b, x, z, r, y0, y1) {
  const h = y1 - y0;
  b.lathe(x, z, [[1.45, 0], [1.4, 0.06], [1, 0.1], [0.95, 0.88], [1.5, 0.94], [1.5, 1]].map(([k, f]) => [k * r, y0 + f * h]), 6);
}

const GABLE = [[0.5, 0.02], [0.5, 0.26], [0.43, 0.31], [0.46, 0.46], [0.39, 0.62], [0.25, 0.74], [0.12, 0.84], [0, 1]];

/** Flame-shaped gable with nested horseshoe mouldings round a rosette: the great arch on a raha. d: relief, z0: back. */
export function archGable(b, w, h, d, z0, detail) {
  const outline = [...GABLE, ...GABLE.slice(0, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => [x * w, y * h]);
  b.use(CARVED);
  plate(b, outline, [0, 0.42 * h], z0, 0.45 * d);
  b.use(STONE);
  slab(b, 1.06 * w, 0, 0.07 * h, d, z0);
  slab(b, 0.98 * w, 0.07 * h, 0.12 * h, 0.75 * d, z0);
  const r = Math.min(0.34 * w, 0.27 * h);
  const y = 0.44 * h;
  if (detail) {
    b.ellipsoid(0, y, 0.3 * d, r, r, 0.6 * d, 8, 4);
    return;
  }
  ringMould(b, 0, y, 0.5 * d, r, 0.13 * r, 0.9, 16);
  if (w > 1.7) ringMould(b, 0, y, 0.62 * d, 0.68 * r, 0.1 * r, 0.9, 14);
  b.ellipsoid(0, y, 0.45 * d, 0.4 * r, 0.4 * r, 0.5 * d, 10, 4);
  for (let i = 0; i < 8 && w > 1.7; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.ellipsoid(Math.cos(a) * 0.44 * r, y + Math.sin(a) * 0.44 * r, 0.45 * d, 0.13 * r, 0.13 * r, 0.3 * d, 5, 3);
  }
  for (const s of [-1, 1]) {
    ringMould(b, s * 0.37 * w, 0.2 * h, 0.48 * d, 0.075 * w, 0.022 * w, 0, 8);
    b.ellipsoid(s * 0.3 * w, 0.68 * h, 0.4 * d, 0.05 * w, 0.06 * h, 0.4 * d, 6, 4);
  }
  b.ellipsoid(0, 0.8 * h, 0.4 * d, 0.075 * w, 0.075 * h, 0.55 * d, 8, 4);
}

/** Small roof of three eaves, a ribbed bead and a point, from y0 to y1. */
function pidhaTop(b, w, y0, y1, d, z0) {
  const h = y1 - y0;
  for (let i = 0; i < 3; i++) {
    const [k, y] = [1.1 - 0.24 * i, y0 + 0.2 * i * h];
    slab(b, 0.8 * k * w, y, y + 0.08 * h, 0.8 * d * k, z0);
    slab(b, k * w, y + 0.08 * h, y + 0.2 * h, 1.12 * d * k, z0);
  }
  b.ellipsoid(0, y0 + 0.72 * h, 0.1 * d, 0.27 * w, 0.13 * h, 0.5 * d, 8, 4);
  b.ellipsoid(0, y0 + 0.88 * h, 0.1 * d, 0.09 * w, 0.12 * h, 0.2 * d, 5, 4);
}

/**
 * Shrine front carved on a wall: moulded foot, solid carved body between round columns, and a real roof above it. Nothing in it is a dark hole,
 * so a row of them does not read as windows. roof: 'pidha' | 'khakhara' (barrel); core: 0 standing figure, 1 rosette, 2 stacked bosses.
 */
export function wallShrine(b, w, h, d, { roof = 'pidha', core = 0, detail = 0 } = {}) {
  b.use(STONE);
  if (detail) {
    slab(b, w, 0, 0.13 * h, 0.9 * d);
    slab(b, 0.84 * w, 0.13 * h, 0.6 * h, 0.55 * d);
    slab(b, 1.1 * w, 0.6 * h, 0.7 * h, 1.15 * d);
    slab(b, (roof === 'pidha' ? 0.7 : 0.95) * w, 0.7 * h, 0.9 * h, 0.75 * d);
    return;
  }
  slab(b, w, 0, 0.06 * h, d);
  slab(b, 0.86 * w, 0.06 * h, 0.1 * h, 0.7 * d);
  slab(b, 0.96 * w, 0.1 * h, 0.15 * h, 0.92 * d);
  b.use(CARVED);
  slab(b, 0.8 * w, 0.15 * h, 0.6 * h, 0.42 * d);
  b.use(STONE);
  for (const s of [-1, 1]) colonette(b, s * 0.37 * w, 0.5 * d, 0.07 * w, 0.15 * h, 0.6 * h);
  if (core === 0) b.at(trs(0, 0, 0.4 * d), () => relief(b, 0.32 * w, 0.42 * h, 0.55 * d, 0.16 * h));
  else if (core === 1) {
    const r = 0.21 * w;
    ringMould(b, 0, 0.39 * h, 0.46 * d, r, 0.2 * r, 0, 10);
    b.ellipsoid(0, 0.39 * h, 0.4 * d, 0.6 * r, 0.6 * r, 0.35 * d, 8, 4);
  } else for (let i = 0; i < 3; i++) b.ellipsoid(0, (0.24 + 0.14 * i) * h, 0.4 * d, 0.19 * w, 0.06 * h, 0.35 * d, 6, 4);
  if (roof === 'khakhara') {
    slab(b, 1.1 * w, 0.6 * h, 0.65 * h, 1.15 * d);
    slab(b, 0.84 * w, 0.65 * h, 0.7 * h, 0.8 * d);
    b.ellipsoid(0, 0.79 * h, 0.05 * d, 0.52 * w, 0.115 * h, 0.95 * d, 10, 5);
    slab(b, 0.16 * w, 0.68 * h, 0.93 * h, 0.95 * d);
    b.ellipsoid(0, 0.95 * h, 0.2 * d, 0.1 * w, 0.05 * h, 0.4 * d, 6, 4);
  } else pidhaTop(b, w, 0.6 * h, h, d, -0.02);
}

/** Panel in a frame between two small shrines with stepped roofs: the assembly in the middle of a stepped roof. */
export function roofPanel(b, w, h, d, z0, detail, { flank = true } = {}) {
  b.use(STONE);
  slab(b, w * (flank ? 1.9 : 1.1), 0, 0.09 * h, d, z0);
  b.use(CARVED);
  slab(b, 0.9 * w, 0.09 * h, 0.86 * h, 0.35 * d, z0); // its sides lie inside the frame, never in the plane of the frame
  b.use(STONE);
  for (const s of [-1, 1]) b.box(s < 0 ? -0.5 * w : 0.37 * w, 0.09 * h, z0, s < 0 ? -0.37 * w : 0.5 * w, 0.86 * h, 0.7 * d, ['north']);
  slab(b, 1.1 * w, 0.86 * h, 0.93 * h, d, z0);
  slab(b, 0.9 * w, 0.93 * h, h, 0.7 * d, z0);
  b.at(trs(0, 0.12 * h, 0.34 * d), () => archGable(b, 0.7 * w, 0.72 * h, 0.6 * d, -0.02, detail));
  b.use(STONE);
  if (flank) for (const s of [-1, 1]) b.at(trs(s * 0.76 * w, 0.09 * h, 0), () => {
    b.use(CARVED);
    slab(b, 0.32 * w, 0, 0.4 * h, 0.6 * d, z0);
    b.use(STONE);
    if (detail) slab(b, 0.3 * w, 0.4 * h, 0.72 * h, 0.6 * d, z0);
    else pidhaTop(b, 0.38 * w, 0.4 * h, 0.85 * h, 0.75 * d, z0);
  });
}

/** Seated lion high on a roof, height s, looking along +z: rounded, with a thick mane that keeps its outline from below. Stylised, not a copy. */
export function guardian(b, s, detail) {
  if (detail === 0) {
    lion(b, s, { quality: 0 });
    for (let i = 0; i < 9; i++) {
      const a = ((i - 4) / 9) * Math.PI * 2;
      b.ellipsoid(Math.sin(a) * 0.17 * s, (0.77 + Math.cos(a) * 0.17) * s, 0.07 * s, 0.075 * s, 0.085 * s, 0.09 * s, 5, 3);
    }
    b.ellipsoid(0, 0.56 * s, 0.13 * s, 0.13 * s, 0.13 * s, 0.09 * s, 6, 4);
    return;
  }
  const e = (y, z, rx, ry, rz) => b.ellipsoid(0, y * s, z * s, rx * s, ry * s, rz * s, detail === 1 ? 6 : 5, 3);
  e(0.36, -0.06, 0.18, 0.38, 0.27);
  e(0.78, 0.1, 0.18, 0.2, 0.18);
  if (detail === 1) e(0.24, 0.16, 0.15, 0.27, 0.1);
}

/** Bracket that widens upwards, with a seated lion looking out. size: height of the lion; reach: how far the bracket stands out. */
export function lionBracket(b, size, reach, z0, detail) {
  b.use(STONE);
  const w = 0.74 * size;
  slab(b, w, -0.12 * size, 0, reach, z0);
  if (detail < 2) {
    slab(b, 0.8 * w, -0.24 * size, -0.12 * size, 0.78 * reach, z0);
    slab(b, 0.55 * w, -0.38 * size, -0.24 * size, 0.5 * reach, z0);
  }
  b.at(trs(0, 0, reach - 0.36 * size), () => guardian(b, size, detail));
}

const clamp = (x) => Math.max(0, Math.min(1, x));
const ramp = (a, c, x) => {
  const t = clamp((x - a) / (c - a));
  return t * t * (3 - 2 * t);
};
const WEATHERED = new Set(['sandstone_dark', STONE, CARVED].map((name) => MATERIALS.findIndex((m) => m.name === name)));

/**
 * Weathering of the vertices of a builder from number `from` on. Dated daylight photographs show tan-brown stone, neutral grey growth on ledges and
 * red-brown stone in sheltered recesses, with dark runs between: so the runs are dark, but the stone as a whole is not. The strengths below are
 * modelled; no photograph was colour-calibrated. It works on vertex colours only, on top of the baked texture whose stains are a hand wide. The field
 * depends on the place on the temple alone (the frame in force, which turns and shifts but does not scale), so levels of detail agree; only the
 * narrow runs, too fine for the coarse meshes, are replaced there by their mean.
 */
export function weather(b, detail, from = 0) {
  const [c, , s, , , , , , , , , , tx, ty, tz] = b.matrix ?? trs(0, 0, 0);
  for (let i = from; i < b.m.length; i++) {
    if (!WEATHERED.has(b.m[i])) continue;
    const [px, y, pz] = [b.p[i * 3] - tx, b.p[i * 3 + 1] - ty, b.p[i * 3 + 2] - tz];
    const [mx, ny, mz] = [b.n[i * 3], b.n[i * 3 + 1], b.n[i * 3 + 2]];
    const [x, z, nx, nz] = [c * px + s * pz, c * pz - s * px, c * mx + s * mz, c * mz - s * mx];
    const across = Math.abs(nx) > Math.abs(nz) + 1e-3 ? z + 40 : x; // the margin decides for faces at 45 degrees, wherever the temple stands
    const patch = value2(across * 0.2 + 9, y * 0.13 + z * 0.05, 41);
    const run = detail === 0 ? ramp(0.45, 0.85, value2(across * 1.1 + 3, y * 0.07, 43)) : 0.33;
    const grey = ramp(0.35, 0.85, ny);
    const crust = clamp(0.5 * run + 0.26 * ramp(0.45, 0.9, patch));
    const shelter = detail === 0 ? ramp(0.3, 0.6, 1 - b.c[i * 4 + 3] / 255) : 0.15;
    const warm = clamp(0.45 * (1 - ramp(0.2, 0.6, patch)) + 0.7 * shelter) * (1 - grey);
    const k = [255 - 105 * crust - 34 * grey, 251 - 100 * crust - 24 * grey - 15 * warm, 246 - 92 * crust - 14 * grey - 36 * warm];
    for (let q = 0; q < 3; q++) b.c[i * 4 + q] = (b.c[i * 4 + q] * k[q]) / 255;
  }
}

/** The same idea for the mapped precinct wall: rain-blackened coping, dark upper edge, lighter foot. Finished MeshData in, same object out. */
export function weatherWall(mesh) {
  const laterite = MATERIALS.findIndex((m) => m.name === 'laterite');
  for (let i = 0; i < mesh.mats.length; i++) {
    if (mesh.mats[i] !== laterite) continue;
    const [x, z] = [mesh.positions[i * 3], mesh.positions[i * 3 + 2]];
    const patch = value2(x * 0.06, z * 0.06, 47);
    const k = 1 - 0.3 * ramp(0.2, 0.7, mesh.normals[i * 3 + 1]) - 0.22 * ramp(0.3, 0.8, patch);
    for (let q = 0; q < 3; q++) mesh.colors[i * 4 + q] = Math.round(mesh.colors[i * 4 + q] * k);
  }
  return mesh;
}

// Maintain the wall and crown interface rings and the authored course elevations.
// Offset the faces of the relief separately from their recessed beds.
function studySkin(b,rows,record){
  const n=rows[0].ring.pts.length,detail=[156,80,36].indexOf(n),last=rows.length-1;
  if(detail<0||last!==[190,60,20][detail])throw Error('unexpected shaft');
  const profile=spirePlan({half:9.4,step:.799,groove:.4888,chase:.94,detail})(1);
  const bottom=12.1797,height=rows[last].y-bottom;
  if(detail===2){
    stockRoundSkin(b,rows.slice(0,2));
  }
  const start=b.triangleCount;
  const bands=rows.map(({ring,y},row)=>{
    if(row===0||row===last||y<=bottom)return ring.pts;
    const t=(y-bottom)/height;
    const k=1-.07*t-.27*t**8;
    // Full lower spring, then a more pronounced continuous draw towards the neck.
    const spring=.30*Math.exp(-((t-.096)**2)/.009);
    const shoulder=.29*Math.sin(Math.PI*t)**2*(1-.5*t);
    const fade=Math.min(1,t*35,(1-t)*12);
    const course=Math.floor(row/19)*6+Math.min(5,Math.floor((row%19)/3));
    const lip=detail===0 ? (row%19>=15 ? [-.12,-.12,.235,.235][row%19-15] :
        (row%19)%3===0 ? -.092 : (course<5?.23:course%2?.094:.15)) :
        detail===1 ? [.09,.09,-.04,.09,-.105,.21][row%6] : row%2?.12:-.04;
    return profile.pts.map(([x,z],j)=>{
      const side=profile.side[j], [u,v]=TURN[(4-side)%4](x,z);
      const index=j%(n/4),half=Math.min(index,n/4-index-(detail===1?1:0));
      // Keep the buried porch-side central projection at its existing setback.
      if(side===2 && half>=[13,8,4][detail] && y<=27)return ring.pts[j];
      let dx=0,dz=0;
      if(detail===0){
        // Paired deep chases, cambered intermediate piers and a fluted central face.
        dx=[0,0,0,.03,.04,.04,-.105,-.105,-.045,0,.045,.105,.105,-.04,-.04,-.04,.05,.045,-.07,-.11][half];
        dz=[0,.035,.105,.105,.06,-.27,-.27,-.07,.025,.11,.025,-.07,-.28,-.28,.02,.14,.14,-.21,-.21,.19][half];
      }else if(detail===1){
        dx=[0,.04,.04,-.1,-.1,0,.1,.1,-.04,-.04][half];
        dz=[.08,.08,-.22,-.22,-.065,.11,-.065,-.22,-.22,.14][half];
      }
      const root=detail===0?[5,6,12,13].includes(half):detail===1?[2,3,7,8].includes(half):false;
      const expansion=fade*(spring+shoulder+lip*(root?.12:1));
      const corner=half===0&&detail!==1;
      const shift=corner?expansion*.84:expansion;
      return TURN[side](u*k+Math.sign(u)*(fade*dx*k+(corner?shift:0)),v*k+shift+dz*k*fade);
    })
  });
  const point=(r,i)=>{const [x,z]=bands[r][i%n];return [x,rows[r].y,z]};
  const uv=[0];
  for(let i=0;i<n;i++)uv.push(uv[i]+Math.hypot(...bands[0][i].map((x,j)=>x-bands[0][(i+1)%n][j])));
  for(let r=detail===2?1:0;r<last;r++){
    const row=rows[r];b.use(row.mat,row.rgb);
    const faces=Array.from({length:n},(_,i)=>{
      const coords=[[r,i],[r,i+1],[r+1,i+1],[r+1,i]];
      const [a,c,d,e]=coords.map(pair=>point(...pair));
      const normalOf=(q,w)=>{
        const u=q.map((x,k)=>x-a[k]),v=w.map((x,k)=>x-a[k]);
        const face=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        return face.map(x=>x/Math.hypot(...face));
      };
      const one=normalOf(c,d),two=normalOf(d,e);
      const normal=one.map((x,j)=>x+two[j]);
      const len=Math.hypot(...normal);
      if(!(len>1e-9))throw Error('shaft face');
      return normal.map(x=>x/len);
    });
    // Only join ends that the authored spire plan marks round. Never cross a course.
    const at=i=>{
      const prev=(i+n-1)%n;
      const a=row.ring.ends[prev][1],b=row.ring.ends[i][0];
      if(a[0]!==b[0]||a[1]!==b[1])return null;
      const shared=faces[prev].map((x,k)=>x+faces[i][k]);
      return shared.map(x=>x/Math.hypot(...shared));
    };
    for(let i=0;i<n;i++){
      const coords=[[r,i],[r,i+1],[r+1,i+1],[r+1,i]];
      const left=at(i)||faces[i],right=at((i+1)%n)||faces[i];
      const ids=coords.map(([j,k])=>b.vertex(...point(j,k),...(k===i?left:right),uv[k],rows[j].y,Math.round(255*row.ring.ao[k%n]*rows[j].ao)));
      b.tri(ids[0],ids[1],ids[2]).tri(ids[0],ids[2],ids[3]);
    }
  }
  record({start,end:b.triangleCount,n,rows,bands});
}
