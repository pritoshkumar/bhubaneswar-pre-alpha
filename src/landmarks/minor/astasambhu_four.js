// Astasambhu no. IV (record OR/KDA/BSR-169), stone by stone, for the mesh of its chunk. Only the drawing: place, size and colliders stay
// those of the plan in catalog.js. Frame: entrance towards -z, tower centre at z = PORCH / 2, ground at y = 0, metres.
//   [doc]   breadth, depth, total height, porch depth, five projections, grey sandstone
//   [photo] divisions of the height and the kind of parts, read by eye from the record's photographs, about +-5 % of the height
//   [model] courses, unevenness, tints; north side and back repeat the south side. Not evidence.
// Known differences: the porch slab stands out 0.085 m to each side, on the photographs about 0.25 m (held back to the colliders); the lion
// is a plain stump; no figures, no interior.

// [doc]
const W = 2.45;
const D = 2.45;
const HEIGHT = 4.42;
const PORCH = 0.45;
const SIZE = Math.min(W, D);
// [photo] and [model]: courses as [y0, y1, projection as a share of the breadth]
const FOOT = [[0, 0.13, 0.018], [0.145, 0.235, 0.026], [0.25, 0.34, 0.02]];
const WALL = [0.355, 0.66, 0.95, 1.15];
const CORNICE = [[1.165, 1.31, 0.02], [1.33, 1.48, 0.026]];
const SPIRE = [1.495, 1.83, 2.17, 2.5, 2.83, 3.14, 3.42, 3.68];
const SPIRE_TOP = 0.69; // breadth of the shoulder as a share of the wall
const CROWN = { neck: 0.52, r: 0.75, y: [3.62, 3.76, 4.06, 4.2], ribs: 22, depth: 0.14, pot: 0.105 };
const DOOR = { sill: 0.14, head: 1.1, half: 0.27, bands: 2, top: 1.33 };
const SLAB = { y0: 1.33, y1: 1.5, over: 0.085 };
const NICHE = [0.36, 0.86, 1.04];
const CRUST = 0.45; // share of blocks under a grey-black crust, more towards the top
const SEED = 1690;

const DEEP = 0.8; // as far into the ground as the other shrines
const EDGE = 0.0288; // widest moulding of the plan in catalog.js as a share of the breadth: nothing goes further out
const RECESS = -0.014 * SIZE; // plain wall behind the mouldings
const TUCK = 0.02; // the parts under the porch slab end inside it, or a slit stays open

/** Deterministic number in [0, 1) from any integers. */
const hash = (...n) => {
  let h = 2166136261;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 16777619);
    h ^= h >>> 13;
    h = Math.imul(h, 1540483477);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Outward normal n and running direction t = up x n of the four sides: +x, front (-z), -x, back (+z), as [x, z]. */
const SIDES = [{ n: [1, 0], t: [0, -1] }, { n: [0, -1], t: [-1, 0] }, { n: [-1, 0], t: [0, 1] }, { n: [0, 1], t: [1, 0] }];
const FRONT = 1;

// Paint: linear multipliers of the mean colour of the stone in the atlas. fit turns the tints of the study model, which were made for
// a lighter stone map, into tints of the materials here: the hues stay, the brightness comes down to that of the seven shrines beside it.
const BARE = { material: 'sandstone_plain', fit: [1, 0.922, 0.785], tints: [[1, 0.86, 0.68], [0.98, 0.9, 0.78], [0.94, 0.78, 0.6], [0.9, 0.86, 0.78]] };
const CRUSTED = { material: 'sandstone_dark', fit: [1.667, 1.613, 1.378], tints: [[0.5, 0.49, 0.46], [0.6, 0.57, 0.52], [0.43, 0.41, 0.38]] };
const WASH = { material: 'limewash_stone', fit: [0.901, 0.937, 1.015] };
const srgb = (v) => Math.round(255 * Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const paint = ({ material, fit }, tint, k = 1) => ({ material, rgb: tint.map((v, i) => srgb(v * fit[i] * k)) });
const OPENING = { material: 'flat', rgb: [28, 27, 25] }; // dark ground of the doorway instead of an interior
const wash = (k) => paint(WASH, [1, 1, 0.985], k);

/** One block: which stone it is and how light, from its height and any integers. */
function pick(y, ...key) {
  const k = hash(SEED, ...key);
  const stone = hash(SEED, 77, ...key) < CRUST * (0.35 + (1.3 * y) / HEIGHT) ? CRUSTED : BARE;
  return { stone, tint: stone.tints[Math.floor(k * stone.tints.length)], light: 0.88 + 0.12 * hash(SEED, 78, ...key) };
}
const block = (y, ...key) => {
  const { stone, tint, light } = pick(y, ...key);
  return paint(stone, tint, light);
};

/** Flat polygon with 3 or 4 corners, counter-clockwise from outside. ao: one number or one per corner. The courses of the stone follow the height. */
function face(b, { material, rgb }, pts, ao) {
  const at = pts.map((_, i) => i).filter((i) => Math.hypot(...sub(pts[i], pts[(i + 1) % pts.length])) > 1e-6);
  if (at.length < 3) return;
  const [p, q, r, s] = at.map((i) => pts[i]);
  const raw = s ? cross(sub(r, p), sub(s, q)) : cross(sub(q, p), sub(r, p));
  if (Math.hypot(...raw) < 2e-7) return;
  const n = unit(raw);
  const level = Math.abs(n[1]) > 0.98;
  const t = level ? null : unit(cross([0, 1, 0], n));
  const up = level ? null : cross(n, t);
  b.use(material, rgb);
  const ids = at.map((i) => {
    const c = pts[i];
    const [u, v] = level ? [c[0], n[1] > 0 ? -c[2] : c[2]] : [dot(c, t), p[1] + dot(sub(c, p), up)];
    return b.vertex(c[0], c[1], c[2], n[0], n[1], n[2], u, v, Math.round(255 * (typeof ao === 'number' ? ao : ao[i])));
  });
  b.tri(ids[0], ids[1], ids[2]);
  if (s) b.tri(ids[0], ids[2], ids[3]);
}

/**
 * Turned form around (x, z) with smooth normals. profile: [radius, y, flute depth] from below to above; a point written twice makes a
 * sharp edge. ribs: that many flutes of the given depth, two segments each. aoAt(row, valley) gives the light of a corner.
 */
function turned(b, { material, rgb }, x, z, profile, seg, aoAt, ribs = null) {
  const n = ribs ? ribs.count * 2 : seg;
  const at = (i, j) => {
    const a = -(2 * Math.PI * (j % n)) / n;
    const r = profile[i][0] * (ribs && j % 2 ? 1 - ribs.depth * (profile[i][2] ?? 1) : 1);
    return [x + Math.cos(a) * r, profile[i][1], z + Math.sin(a) * r];
  };
  const rows = profile.map((_, i) => Array.from({ length: n + 1 }, (_, j) => ({ i, j, p: at(i, j), n: [0, 0, 0], id: -1 })));
  const cells = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j < n; j++) {
      const [p, q, r, s] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
      for (const tri of [[p, q, r], [p, r, s]]) {
        const f = cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p));
        if (Math.hypot(...f) < 2e-7) continue;
        for (const v of tri) v.n = v.n.map((w, k) => w + f[k]);
        cells.push(tri);
      }
    }
  }
  for (const row of rows) row[0].n = row[n].n = row[0].n.map((v, k) => v + row[n].n[k]);
  const round = 2 * Math.PI * Math.max(...profile.map((p) => p[0]));
  const run = [profile[0][1]];
  for (let i = 1; i < profile.length; i++) run.push(run[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  b.use(material, rgb);
  const put = (v) => {
    if (v.id >= 0) return v.id;
    const pole = profile[v.i][0] < 1e-6;
    const m = pole ? [0, Math.sign(rows[v.i].slice(0, n).reduce((s, w) => s + w.n[1], 0)) || 1, 0] : unit(v.n);
    v.id = b.vertex(v.p[0], v.p[1], v.p[2], m[0], m[1], m[2], ((v.j + (pole ? 0.5 : 0)) / n) * round, run[v.i], Math.round(255 * aoAt(v.i, ribs !== null && v.j % 2 === 1)));
    return v.id;
  };
  for (const [p, q, r] of cells) b.tri(put(p), put(q), put(r));
}

/** Breadth of the spire at height y as a share of the wall: nearly upright below, bending in above. */
function scale(y) {
  const t = Math.min(1, Math.max(0, (y - SPIRE[0]) / (SPIRE.at(-1) - SPIRE[0])));
  return 1 - (1 - SPIRE_TOP) * (0.38 * t + 0.62 * t ** 2.6);
}

/** Draws no. IV at the origin of its plan. detail 0 near, 1 middle, 2 far. */
export function fourthShrine(b, detail) {
  const near = detail === 0;
  const far = detail === 2;
  const zc = PORCH / 2;
  const reach = (side) => (side % 2 ? D : W) / 2;

  // --- plan ring of the tower: five projections on every side
  const rough = near ? 0.0045 * SIZE : 0;
  const ring = (y, off, course) => {
    const s = scale(y);
    const step = 0.0425 * SIZE * s;
    if (far) {
      return SIDES.map(({ n, t }, k) => {
        const [e, u] = [reach(k) * s + off - 0.3 * step, reach(k + 1) * s + off - 0.3 * step];
        return [n[0] * e - t[0] * u, y, zc + n[1] * e - t[1] * u];
      });
    }
    const [rw, aw] = [0.29 * SIZE * 0.5 * s + off, 0.64 * SIZE * 0.5 * s + off];
    const depth = (k, facet) => reach(k) * s + off - [2, 1, 0, 1, 2][facet] * step + rough * (2 * hash(SEED, course, k, facet) - 1);
    return SIDES.flatMap(({ n, t }, k) => {
      const f = [0, 1, 2, 3, 4].map((i) => depth(k, i));
      return [[-depth((k + 3) % 4, 4), f[0]], [-aw, f[0]], [-aw, f[1]], [-rw, f[1]], [-rw, f[2]], [rw, f[2]], [rw, f[3]], [aw, f[3]], [aw, f[4]]]
        .map(([u, e]) => [t[0] * u + n[0] * e, y, zc + t[1] * u + n[1] * e]);
    });
  };
  const per = far ? 1 : 9; // edges on one side
  const corner = (i) => !far && ![0, 4, 5].includes(i % 9);
  const band = (lo, hi, key, ao0, ao1, y) => lo.forEach((p, i) => {
    const j = (i + 1) % lo.length;
    const e = i % per;
    const dim = (q, ao) => ao * (corner(q) && e % 2 ? 0.72 : 1);
    // A return belongs to the stone before it.
    face(b, block(y, key, Math.floor(i / per), far ? 0 : e - (e % 2)), [p, lo[j], hi[j], hi[i]], [dim(i, ao0), dim(j, ao0), dim(j, ao1), dim(i, ao1)]);
  });
  /** Stacked courses [y0, y1, off0, off1] with sloping joints in between. Returns the last ring. */
  const courses = (list, first) => {
    let last = null;
    list.forEach(([y0, y1, off0, off1], i) => {
      const [lo, hi] = [ring(y0, off0, first + i), ring(y1, off1, first + i)];
      if (last) band(last, lo, first + i + 500, 0.42, 0.5, y0);
      band(lo, hi, first + i, 0.86, 1, y0);
      last = hi;
    });
    return last;
  };
  const lid = (r) => {
    const stone = block(HEIGHT, 990);
    if (far) face(b, stone, r, 0.7);
    else r.forEach((p, i) => face(b, stone, [p, r[(i + 1) % r.length], [0, p[1], zc]], [0.8, 0.8, 0.4]));
  };
  const out = (share) => share * SIZE - rough;
  if (near) {
    const wall = courses([
      ...FOOT.map(([y0, y1, e], i) => [i ? y0 : -DEEP, y1, out(e), out(e) - (y1 - y0 < 0.2 ? 0.006 : 0)]),
      ...WALL.slice(0, -1).map((y, i) => [y, WALL[i + 1] - 0.014, RECESS, RECESS]),
      ...CORNICE.map(([y0, y1, e]) => [y0, y1, out(e), out(e) - 0.008]),
    ], 0);
    band(wall, ring(SPIRE[0], RECESS + 0.004, 100), 99, 0.6, 0.5, CORNICE.at(-1)[1]);
    lid(courses(SPIRE.slice(0, -1).map((y, i) => [y, SPIRE[i + 1] - 0.014, RECESS + 0.004, RECESS]), 100));
  } else {
    const top = SPIRE.at(-1) - 0.014;
    const rows = far
      ? [[-DEEP, 0, 0.8], [SPIRE[0], 0, 0.85], [SPIRE[4], RECESS, 0.8], [top, RECESS, 0.8]]
      : [[-DEEP, out(0.02), 0.8], [FOOT.at(-1)[1], out(0.018), 0.95], [CORNICE[0][0], RECESS, 0.6], [CORNICE[0][0] + 0.03, out(0.02), 0.95],
        [CORNICE.at(-1)[1], out(0.024), 0.95], [SPIRE[0] + 0.02, RECESS, 0.7], [SPIRE[4], RECESS, 0.95], [top, RECESS, 0.95]];
    const rings = rows.map(([y, off]) => ring(y, off, 0));
    for (let i = 0; i + 1 < rows.length; i++) band(rings[i], rings[i + 1], 40 + i, rows[i][2], rows[i + 1][2], Math.max(0, rows[i][0]));
    lid(rings.at(-1));
  }

  // --- blocks set against a side: sections { y, u: half breadth or [u0, u1], d0, d1 } from below to above, no back
  const loft = (side, sections, key, { look = block(sections[0].y, 3000 + key, side), top = true, bottom = true, ao = 1 } = {}) => {
    const { n, t } = SIDES[side];
    const loops = sections.map(({ y, u, d0, d1 }) => {
      const [u0, u1] = Array.isArray(u) ? u : [-u, u];
      return [[u0, d1], [u1, d1], [u1, d0], [u0, d0]].map(([v, e]) => [t[0] * v + n[0] * e, y, zc + t[1] * v + n[1] * e]);
    });
    for (let i = 0; i + 1 < loops.length; i++) {
      for (const [p, q] of [[0, 1], [1, 2], [3, 0]]) face(b, look, [loops[i][p], loops[i][q], loops[i + 1][q], loops[i + 1][p]], [0.88 * ao, 0.88 * ao, ao, ao]);
    }
    if (bottom) face(b, look, [...loops[0]].reverse(), 0.5 * ao);
    if (top) face(b, look, loops.at(-1), ao);
  };
  const open = { top: false, bottom: false };
  /** Distance of the middle projection of a side from the axis at height y. */
  const wallAt = (side, y) => reach(side) * scale(y) + RECESS;
  const mirrored = (s, a, c) => (s < 0 ? [-c, -a] : [a, c]);

  // --- niches of the two sides and the back: plain pilasters under a rounded hood
  if (!far) {
    const [y0, y1, y2] = NICHE;
    const r = 0.29 * SIZE * 0.5;
    for (const side of [0, 2, 3]) {
      const f = wallAt(side, 0.5);
      const most = reach(side) + EDGE * SIZE - 0.002;
      if (near) {
        for (const s of [-1, 1]) loft(side, [{ y: y0 - 0.03, u: mirrored(s, 0.5 * r, 0.86 * r), d0: f - 0.03, d1: f + 0.034 }, { y: y1 + 0.01, u: mirrored(s, 0.52 * r, 0.84 * r), d0: f - 0.03, d1: f + 0.03 }], 10 + s, open);
        loft(side, [y0 - 0.02, y1 + 0.005].map((y) => ({ y, u: 0.49 * r, d0: f - 0.03, d1: f + 0.017 })), 13, { ...open, ao: 0.6 });
        const hood = [[0, 0.93, 0.8], [0.3, 1, 1], [0.66, 0.92, 0.9], [1, 0.6, 0.35]];
        loft(side, hood.map(([k, u, e]) => ({ y: y1 + k * (y2 - y1), u: 1.35 * r * u, d0: f - 0.04, d1: f + (most - f) * e })), 20);
      } else loft(side, [{ y: y1, u: 1.3 * r, d0: f - 0.02, d1: most }, { y: y2, u: 0.95 * r, d0: f - 0.02, d1: f + 0.6 * (most - f) }], 20);
    }
  }

  // --- porch: stone cheeks, limewashed frame, dark ground instead of an interior
  const pw = 0.26 * W; // half breadth of the porch in the plan
  const pf = D / 2 + PORCH; // its front
  const back = D / 2 - 0.12;
  const { sill, head, half, bands, top: frameTop } = DOOR;
  const upright = (y0, y1, u, d0, d1) => [{ y: y0, u, d0, d1 }, { y: y1, u, d0, d1 }];
  if (far) {
    loft(FRONT, upright(-DEEP, frameTop, pw, back, pf - 0.03), 50, open);
    loft(FRONT, [{ y: frameTop, u: pw + SLAB.over, d0: back, d1: pf + 0.07 }, { y: SLAB.y1, u: pw + 0.6 * SLAB.over, d0: back, d1: pf }], 51);
    const flat = (look, u, y0, y1, e) => face(b, look, [[u, y0, zc - e], [-u, y0, zc - e], [-u, y1, zc - e], [u, y1, zc - e]], 1);
    flat(wash(0.95), pw - 0.005, 0.02, frameTop - 0.01, pf - 0.015);
    flat(OPENING, half, sill, head, pf - 0.002);
  } else {
    const skin = pf - 0.05; // the frame is a skin of 5 cm in front of the stone cheeks
    const under = frameTop + TUCK;
    for (const s of [-1, 1]) loft(FRONT, upright(-DEEP, under, mirrored(s, half + 0.02, pw), back, skin), 50 + s, open);
    const slab = [[0, 1, 0.05], [0.42, 1, 0.072], [1, 0.8, -0.1]];
    loft(FRONT, slab.map(([k, u, e]) => ({ y: SLAB.y0 + k * (SLAB.y1 - SLAB.y0), u: (pw + SLAB.over) * u, d0: back, d1: pf + e })), 55);
    const inside = D / 2 + 0.085; // in front of every moulding of the tower
    const n = near ? bands : 1;
    const bw = (pw - 0.004 - half) / (n + (n > 1 ? 0.6 : 0)); // the outermost jamb is the widest
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const outer = i === n - 1;
        const a = half + i * bw;
        loft(FRONT, upright(-0.12, outer ? under : head + 0.05 * (i + 1), mirrored(s, a, outer ? pw - 0.004 : a + bw), i ? skin - 0.012 : inside, pf - 0.03 * (n - 1 - i) - 0.003), 70 + i, { ...open, look: wash(0.97 - 0.05 * (n - 1 - i)) });
      }
    }
    // Lintel: a board behind the jambs, in front of it a flat boss without a figure.
    const lu = n > 1 ? half + (n - 1) * bw : half;
    loft(FRONT, upright(head, under, lu - 0.007, inside, pf - 0.045), 75, { look: wash(0.86), top: false });
    if (near) {
      loft(FRONT, upright(head + 0.62 * (frameTop - head), under, lu - 0.002, skin - 0.01, pf - 0.006), 76, { look: wash(0.97), top: false });
      loft(FRONT, upright(head - 0.012, head + 0.66 * (frameTop - head), 0.085, skin - 0.02, pf - 0.012), 77, { look: wash(0.92), top: false });
    }
    loft(FRONT, [{ y: -0.12, u: half + 0.004, d0: inside, d1: pf - 0.016 }, { y: sill, u: half + 0.004, d0: inside, d1: pf - 0.024 }], 78, { look: wash(0.9), bottom: false });
    const [u, z] = [half + 0.004, zc - inside - 0.004];
    face(b, OPENING, [[u, sill - 0.01, z], [-u, sill - 0.01, z], [-u, head + 0.01, z], [u, head + 0.01, z]], 1);
  }

  // --- projecting tiers on the front of the spire, with a miniature tower on either side
  const s1 = SLAB.y1;
  const lead = (y, extra) => wallAt(FRONT, y) + extra;
  const tier = (y0, y1, u, e, key) => {
    const d0 = lead(y1, -0.1);
    const lower = near ? [{ y: y0, u: 0.95 * u, d0, d1: lead(y0, e - 0.03) }, { y: y0 + 0.24 * (y1 - y0), u, d0, d1: lead(y0, e) }] : [{ y: y0, u, d0, d1: lead(y0, e) }];
    loft(FRONT, [...lower, { y: y1, u: 0.97 * u, d0, d1: lead(y1, e) - (near ? 0.012 : 0) }], key);
  };
  const miniature = (u, y0, y1, r, e, key) => { // square shaft drawn in at the top, disc and knob
    const dm = lead(y0, e - r);
    const look = block(y0, 3300 + key);
    const y = (k) => y0 + k * (y1 - y0);
    const shaft = near ? [[0, 0.92], [0.16, 1], [0.5, 0.95], [0.76, 0.68]] : [[0, 1], [0.76, 0.8], [1, 0.25]];
    loft(FRONT, shaft.map(([k, q]) => ({ y: y(k), u: [u - r * q, u + r * q], d0: lead(y1, -0.1), d1: dm + r * q })), key, { look });
    if (near) turned(b, look, -u, zc - Math.max(dm, lead(y(0.76), 0.02)), [[0.5 * r, y(0.755)], [0.92 * r, y(0.8)], [0.95 * r, y(0.88)], [0.42 * r, y(0.95)], [0, y(1)]], 10, () => 0.8);
  };
  if (far) tier(s1 - 0.02, 2.93, 0.45, 0.24, 80);
  else {
    tier(s1 - 0.02, s1 + 0.22, 0.6, 0.34, 80);
    for (const s of [-1, 1]) miniature(s * 0.42, s1 + 0.2, 2.42, 0.16, 0.31, 82 + s);
    if (near) {
      tier(s1 + 0.2, s1 + 0.42, 0.22, 0.32, 85);
      tier(s1 + 0.41, s1 + 0.52, 0.27, 0.36, 86);
    }
    tier(s1 + (near ? 0.51 : 0.2), 2.32, 0.21, 0.3, 87);
    tier(2.31, 2.66, 0.5, 0.29, 88);
    tier(2.65, 2.93, 0.42, 0.26, 89);
    if (near) {
      tier(2.92, 3.14, 0.3, 0.27, 90);
      tier(3.13, 3.36, 0.17, 0.2, 91); // stump where a lion is said to sit
    }
  }

  // --- crown: neck, ribbed cushion, domed cap, pot
  const { neck, r, y: [ya, yb, yc, yd], ribs, depth, pot } = CROWN;
  const own = pick(HEIGHT, 991);
  const look = paint(own.stone, own.tint.map((v, i) => 0.5 * (v * own.light + CRUSTED.tints[1][i])));
  const span = yc - yb;
  const lathe = (profile, seg, ao, flutes) => turned(b, look, 0, zc, profile, seg, (i, valley) => (ao[i] ?? ao.at(-1)) * (valley ? 0.55 : 1), flutes);
  if (near) {
    lathe([[neck, ya], [neck, yb + 0.12 * span]], 14, [0.75, 0.45]);
    lathe([[0.72 * r, yb, 0.5], [0.95 * r, yb + 0.2 * span], [r, yb + 0.5 * span], [0.9 * r, yb + 0.8 * span], [0.68 * r, yc, 0.4]], 0, [0.5, 0.8, 1, 1, 0.85], { count: ribs, depth });
    lathe([[0.72 * r, yc - 0.1 * span], [0.7 * r, yc + 0.02], [0.46 * r, yc + 0.62 * (yd - yc)], [0.8 * pot, yd]], 16, [0.6, 0.9, 1, 0.8]);
    const p = (t) => yd - 0.01 + t * (HEIGHT - yd + 0.01);
    const lip = 0.6 * pot + ((0.045 * HEIGHT) / 5) * 0.2;
    lathe([[0.62 * pot, p(0)], [0.98 * pot, p(0.25)], [pot, p(0.5)], [0.62 * pot, p(0.74)], [lip, p(0.8)], [lip, p(0.8)], [0.86 * pot, p(0.88)], [0.86 * pot, p(0.88)], [0, p(1)]], 10, [1]);
  } else if (far) {
    lathe([[neck, ya], [0.98 * r, yb + 0.45 * span], [0.6 * r, yc + 0.02], [pot, yd], [0, HEIGHT]], 8, [0.5, 0.85, 0.9, 0.9, 1]);
  } else {
    lathe([[neck, ya], [0.8 * r, yb], [0.985 * r, yb + 0.3 * span], [0.95 * r, yb + 0.7 * span], [0.68 * r, yc], [0.45 * r, yc + 0.62 * (yd - yc)], [0.7 * pot, yd]], 12, [0.5, 0.55, 0.9, 0.9, 0.9, 1, 0.8]);
    lathe([[0.7 * pot, yd - 0.01], [pot, yd + 0.45 * (HEIGHT - yd)], [0, HEIGHT]], 6, [1]);
  }
}
