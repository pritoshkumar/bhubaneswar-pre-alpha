// Everything above the top ceiling: flat roofs with parapets, stair heads, tanks and column bars, or sloping tile, sheet and thatch roofs.
import { closestOnRing, contains, convexHull, insetRing, isSelfIntersecting, signedArea, toCCW } from '../shared/poly.js';
import { edgeFrame, fitRect, gapAhead, place } from './details/index.js';
import { TANKS } from './details/style.js';
import { band, facing, hang, over, put, surface } from './lay.js';
import { COVERINGS, PITCHED } from './style.js';
import { face } from './wall.js';

const WALL = 0.13; // thickness of a parapet
const CONCRETE = { mat: 'concrete', rgb: [234, 231, 224] };

/** Which covering a sloping roof has, or null for a flat roof. Decided before the storeys, because sloping roofs sit lower. */
export function coveringOf(p) {
  const { b, habit, core } = p;
  const r = p.rng.fork('covering');
  const shed = b.style === 'shed';
  if (b.holes.length || b.levels > 2 || p.area > 190 || b.use === 'wall_court' || (p.prog.ground === 'blind' && !shed)) return null;
  // Small houses of one storey kept their tiles longest, in the oldest lanes more than elsewhere.
  if (!shed && !r.chance(habit.pitched * (0.25 + 0.75 * core) * (b.levels > 1 ? 0.45 : 1) * (p.area < 110 ? 1 : 0.6))) return null;
  return r.weighted(PITCHED[shed ? 'shed' : p.old ? 'old' : 'modern']);
}

/** Sets p.roof if this outline can carry a sloping roof, and lifts the eaves where the ridge would stay under the height in the data. */
export function planSloping(p) {
  p.roof = sloping(p);
  const short = p.b.heightSrc === 'mapped' || !p.roof ? 0 : p.b.baseY + p.b.height - 0.2 - p.top;
  if (short > 0) {
    const { floors, n } = p;
    for (let k = 1; k <= n; k++) floors[k] += (short * k) / n;
    p.eave = floors[n];
    p.roof = sloping(p);
  }
  return !!p.roof;
}

export function planFlat(p) {
  p.roof = flat(p);
}

export function drawRoof(mb, p, lod) {
  if (p.roof.kind === 'sloping') drawSloping(mb, p, lod);
  else drawFlat(mb, p, lod);
}

const finishOf = (p, e) => (facing(p, e) ? p.look.wall : p.sideFinish);
const at3 = (e, s, y, w = 0) => {
  const [x, z] = place(e, s, w);
  return [x, y, z];
};

// ---- sloping roofs ----------------------------------------------------------------------------------------------------

/** Move every edge of a convex ring outwards by its own distance. */
function spread(edges, out) {
  return edges.map((e, i) => {
    const f = e.prev;
    const den = f.u[0] * e.u[1] - f.u[1] * e.u[0];
    // Almost in line with its neighbour: the lines have no useful intersection, a plain shift is exact enough.
    if (Math.abs(den) < 0.1) return place(e, 0, out[i]);
    const [p, q] = [place(f, 0, out[f.i]), place(e, 0, out[i])];
    const t = ((q[0] - p[0]) * e.u[1] - (q[1] - p[1]) * e.u[0]) / den;
    return [p[0] + f.u[0] * t, p[1] + f.u[1] * t];
  });
}

/** Part of a convex polygon where the linear function g is not positive. */
function clipBy(ring, g) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const [ga, gb] = [g(a), g(b)];
    if (ga <= 0) out.push(a);
    if ((ga < 0 && gb > 0) || (ga > 0 && gb < 0)) {
      const t = ga / (ga - gb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** Edges that carry the roof: the outline itself, or the hull round its small recesses, which then become covered corners. Null when too crooked. */
function carriers(p) {
  const ring = convexHull(p.b.ring);
  if (Math.abs(signedArea(ring)) > p.area * 1.2) return null;
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  const edges = ring.map((a, i) => {
    const wall = p.edges.find((e) => same(e.a, a) && same(e.b, ring[(i + 1) % ring.length]));
    const e = wall ? { ...wall, i } : { ...edgeFrame(ring, i), street: false };
    if (!wall) {
      e.gap = gapAhead(e, p.others);
      e.room = { floor: 0, road: 0.3, sacred: 0.3, high: p.street, lift: 0, clear: 0 };
    }
    e.wall = wall;
    return e;
  });
  if (edges.some((e) => !e.wall && e.gap < 0.3)) return null;
  edges.forEach((e, i) => (e.prev = edges[(i + edges.length - 1) % edges.length]));
  return edges;
}

/** Every eave carries a plane rising inwards; the roof is the lowest of them. Edges without a plane become gables. */
function sloping(p) {
  const { main } = p;
  const edges = carriers(p);
  if (!edges) return null;
  const cov = COVERINGS[p.cover];
  const r = p.rng.fork('slope');
  const k = Math.tan((r.range(...cov.pitch) * Math.PI) / 180);
  const span = (dir) => {
    const v = p.b.ring.map(([x, z]) => x * dir[0] + z * dir[1]);
    return Math.max(...v) - Math.min(...v);
  };
  const [deep, wide] = [span(main.n), span(main.u)];
  if (Math.min(deep, wide) > 11.5) return null;
  // The ridge runs along the street unless that would make the roof far too high.
  const across = deep > 10.5 && wide < deep;
  const faces = (e) => Math.abs(e.n[0] * main.n[0] + e.n[1] * main.n[1]) >= 0.7;
  let eaves = edges.filter((e) => faces(e) !== across);
  const [hipped, lean] = [r.chance(0.35), r.chance(0.5)];
  if (cov.mat === 'roof_tile' && hipped && edges.every((e) => e.gap > 1.2)) eaves = edges;
  if (p.b.style === 'shed' && lean) eaves = edges.filter((e) => e.wall === main);
  if (!eaves.length) return null;
  const isEave = new Set(eaves);
  const overhang = edges.map((e) => {
    if (e.gap < 0.35) return 0;
    if (!isEave.has(e)) return Math.min(0.16, e.gap / 3);
    return over(e, Math.min(cov.eave, e.gap / 3), p.eave - 0.25);
  });
  // Two eaves together reach further at their corner than each of them alone.
  spread(edges, overhang).forEach(([x, z], i) => {
    if (p.others.some((o) => contains(o.ring, x, z))) overhang[i] = overhang[(i + edges.length - 1) % edges.length] = 0;
  });
  const ring = spread(edges, overhang);
  if (isSelfIntersecting(ring)) return null;
  const y = p.eave + cov.t;
  const planes = eaves.map((e) => ({ e, f: ([x, z]) => y - k * ((x - e.a[0]) * e.n[0] + (z - e.a[1]) * e.n[1]) }));
  const parts = planes
    .map((q) => ({ ...q, ring: planes.reduce((poly, o) => (o === q || poly.length < 3 ? poly : clipBy(poly, (v) => q.f(v) - o.f(v))), ring).filter(apart) }))
    .filter((q) => q.ring.length >= 3 && Math.abs(signedArea(q.ring)) > 0.02);
  if (!parts.length) return null;
  const top = Math.max(...parts.flatMap((q) => q.ring.map(q.f)));
  if (top - p.eave > 4) return null;
  p.top = top;
  const underside = (v) => Math.min(...planes.map((q) => q.f(v))) - cov.t;
  const gables = p.edges.filter((e) => e.len > 0.05).map((e) => ({ e, line: gableLine(p, e, planes, underside) })).filter((g) => g.line.length);
  return { kind: 'sloping', cov, k, parts, ring, gables };
}

/** Drops points that lie on the next one; clipping leaves them where three planes meet. */
const apart = ([x, z], i, all) => {
  const [u, v] = all[(i + 1) % all.length];
  return Math.hypot(u - x, v - z) > 0.01;
};

/** Upper edge of a gable wall from the far end of the edge back to its start: [[s, y]], where it rises over the eave. */
function gableLine(p, e, planes, underside) {
  const cuts = [0, e.len];
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const [ga, gb] = [e.a, e.b].map((v) => planes[i].f(v) - planes[j].f(v));
      if (ga * gb < 0) cuts.push((e.len * ga) / (ga - gb));
    }
  }
  return cuts.sort((a, b) => b - a).map((s) => [s, underside(place(e, s, 0))]).filter(([, v]) => v > p.eave + 0.01);
}

function drawSloping(mb, p, lod) {
  const { cov, k, parts, ring, gables } = p.roof;
  const steep = Math.hypot(1, k);
  const tiled = cov.mat === 'roof_tile';
  for (const { e, f, ring: face } of parts) {
    const n = [(k * e.n[0]) / steep, 1 / steep, (k * e.n[1]) / steep];
    const sheet = (drop, sign) => {
      const ids = face.map((v) => {
        const [dx, dz] = [v[0] - e.a[0], v[1] - e.a[1]];
        return mb.vertex(v[0], f(v) - drop, v[1], n[0] * sign, n[1] * sign, n[2] * sign, dx * e.u[0] + dz * e.u[1], -(dx * e.n[0] + dz * e.n[1]) * steep);
      });
      for (let i = 1; i + 1 < ids.length; i++) sign > 0 ? mb.tri(ids[0], ids[i], ids[i + 1]) : mb.tri(ids[0], ids[i + 1], ids[i]);
    };
    mb.use(cov.mat, cov.rgb);
    sheet(0, 1);
    if (lod > 1) continue;
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02) return;
      const rim = closestOnRing(ring, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2).d < 1e-3;
      if (rim) {
        mb.use(cov.mat, cov.rgb.map((v) => v * 0.85), 0.85);
        mb.quad([a[0], f(a) - cov.t, a[1]], [b[0], f(b) - cov.t, b[1]], [b[0], f(b), b[1]], [a[0], f(a), a[1]]);
      } else if (lod === 0 && tiled && (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]))) {
        // Ridge and hips are capped with a row of tiles that ends a little beyond the roof; both faces see this edge, only one draws it.
        const more = 0.02 / Math.hypot(b[0] - a[0], b[1] - a[1]);
        const at = (c, d) => [c[0] + (c[0] - d[0]) * more, f(c) + (f(c) - f(d)) * more + 0.02, c[1] + (c[1] - d[1]) * more];
        mb.use(cov.mat, [240, 232, 226]);
        mb.tube([at(a, b), at(b, a)], 0.1, 5);
      }
    });
    if (lod) continue;
    if (tiled || cov.mat === 'thatch') mb.use('wood_old', [214, 200, 186], 0.5);
    else mb.use(cov.mat, cov.rgb.map((v) => v * 0.7), 0.6);
    sheet(cov.t, -1);
  }
  if (lod === 0 && tiled) rafters(mb, p);
  for (const { e, line } of gables) {
    const { mat, rgb } = finishOf(p, e);
    mb.use(mat, rgb);
    // From the middle of the base every point of the outline is in sight; from a corner the slope itself would be a triangle without area.
    const ids = [[e.len / 2, p.eave], [e.len, p.eave], ...line, [0, p.eave]].map(([s, y]) => mb.vertex(...at3(e, s, y), e.n[0], 0, e.n[1], s, y));
    for (let i = 1; i + 1 < ids.length; i++) mb.tri(ids[0], ids[i], ids[i + 1]);
  }
}

/** Rafter ends under the street eave: they give the deep shadow line of an old roof its rhythm. */
function rafters(mb, p) {
  const e = p.main;
  if (!p.roof.parts.some((q) => q.e.wall === e)) return;
  const out = closestOnRing(p.roof.ring, ...place(e, e.len / 2, 0)).d - 0.05;
  if (out < 0.15) return;
  const n = Math.max(2, Math.round(e.len / 0.62));
  mb.use('wood_old', [220, 206, 190], 0.7);
  for (let i = 0; i <= n; i++) {
    const s = 0.06 + ((e.len - 0.12) * i) / n;
    const y = p.eave - 0.01;
    const fall = out * p.roof.k;
    const [l, q] = [-0.035, 0.035].map((d) => ({ wallTop: at3(e, s + d, y), wallLow: at3(e, s + d, y - 0.1), endTop: at3(e, s + d, y - fall, out), endLow: at3(e, s + d, y - fall - 0.08, out) }));
    mb.quad(l.endLow, q.endLow, q.endTop, l.endTop);
    mb.quad(l.wallLow, l.endLow, l.endTop, l.wallTop);
    mb.quad(q.endLow, q.wallLow, q.wallTop, q.endTop);
    mb.quad(l.wallLow, q.wallLow, q.endLow, l.endLow);
  }
}

// ---- flat roofs -------------------------------------------------------------------------------------------------------

function flat(p) {
  const { b, style, edges } = p;
  const r = p.rng.fork('roof');
  const inner = insetRing(b.ring, WALL);
  const height = p.top - p.eave;
  const fronts = edges.filter((e) => facing(p, e));
  const roof = { kind: 'flat', inner: inner?.length === edges.length ? inner : null, heights: edges.map(() => height), tanks: [], stair: null };
  if (!roof.inner) return roof;
  // Often only the street side got its full parapet and the rest a low kerb.
  if (height > 0.5 && r.chance(0.35)) for (const e of edges) if (!fronts.includes(e)) roof.heights[e.i] = 0.32;
  const open = r.weighted(style.parapet);
  if (open !== 'solid' && height > 0.55) {
    const rails = fronts.filter((e) => e.len >= 1.5 && e.len <= (open === 'jali' ? 7 : 12)).map((e) => ({ e, kind: open === 'jali' ? 'jali' : r.chance(0.7) ? 'bars' : 'pipe' }));
    for (const { e } of rails) roof.heights[e.i] = 0.14;
    for (const { e, kind } of rails) put(p, 'railing', e, { ...between(p, roof, e, kind === 'jali' ? 0.065 : 0.04), y0: p.eave + 0.14, y1: p.top }, { kind, offset: -0.015 }, { lod: 1 });
  }
  if (height > 0.3) band(p, fronts.filter((e) => roof.heights[e.i] === height), p.top - 0.07, p.top + 0.004, 0.035, p.look.trim);
  if (r.chance(p.habit.cornice)) {
    const round = edges.filter((e) => fronts.includes(e) || (e.gap > 1.5 && e.len > 1));
    const want = r.range(0.28, 0.5);
    const out = Math.min(...round.map((e) => over(e, want, p.eave - 0.12)));
    if (out > 0.15) band(p, round, p.eave - 0.12, p.eave, out, CONCRETE, 1);
  }
  furnish(p, r, roof);
  return roof;
}

/**
 * Stretch of an edge on which a railing stands, `back` metres behind the wall face. A parapet as high as the railing takes its end in, barely, so
 * that their tops do not cover each other; otherwise it stops just before the corner, not in the face of the wall round it.
 */
function between(p, roof, e, back) {
  const stop = (other, corner, convex) => {
    if (!convex) return 0;
    if (roof.heights[other.i] < p.top - p.eave - 0.01) return 0.02;
    // Where the inner face of the other parapet meets the line of the railing.
    const [dx, dz] = [corner[0] - e.a[0], corner[1] - e.a[1]];
    const [along, out] = [other.u[0] * e.u[0] + other.u[1] * e.u[1], other.u[0] * e.n[0] + other.u[1] * e.n[1]];
    const s = dx * e.u[0] + dz * e.u[1] + ((WALL - back) * along) / out;
    return other === e.prev ? s - 0.003 : e.len - s - 0.003;
  };
  const [first, last] = [stop(e.prev, roof.inner[e.i], e.prev.convex), stop(e.next, roof.inner[e.next.i], e.convex)].map((v) => Math.min(0.4, Math.max(0, v)));
  return { s0: first, s1: e.len - last };
}

/** Stair head, tank, column bars and washing, each on its own free piece of roof. */
function furnish(p, r, roof) {
  const { b, main, eave } = p;
  const taken = [];
  const spot = (w, d, margin) => {
    for (let k = 0; k < 6; k++) {
      const q = fitRect(b.ring, b.holes, main.u, w, d, margin, r, 6);
      if (!q || taken.some((t) => Math.hypot(t.cx - q.cx, t.cz - q.cz) < (Math.max(t.w, t.d) + Math.max(w, d)) * 0.62)) continue;
      taken.push(q);
      return q;
    }
    return null;
  };
  const strict = b.heightSrc === 'mapped'; // a mapped height is the top of the building, stair head included
  // A house of a row that got a storey more than the data say is high enough without one.
  if (!strict && !b.raised && p.area > 34 && p.n < 6 && r.chance(p.old ? 0.45 : 0.75)) {
    const q = spot(r.range(2.1, 2.6), r.range(2.6, 3.4), 0.45);
    if (q) roof.stair = stairHead(p, r, q);
  }
  const share = { shed: 0, laterite_old: 0.35, plaster_old: 0.55, rcc_unfinished: 0.35 }[b.style] ?? 0.88;
  const tanks = strict || !r.chance(share) ? 0 : b.style === 'apartment' || p.area > 260 ? r.int(2, 4) : r.chance(0.25) ? 2 : 1;
  for (let k = 0; k < tanks; k++) {
    const size = r.range(0.86, 1.12);
    const onTop = roof.stair && k < 2;
    const side = tanks > 1 ? (k - 0.5) * 1.15 : 0;
    const q = onTop ? { cx: roof.stair.cx + main.u[0] * side, cz: roof.stair.cz + main.u[1] * side } : spot(1.3, 1.3, 0.35);
    if (!q) continue;
    const stand = onTop ? 0 : Math.min(r.range(0.2, 0.9), Math.max(...roof.heights) + 0.25); // the base stays hidden behind the parapet from afar
    const y = (onTop ? roof.stair.top : eave) + stand;
    const tint = r.weighted(TANKS);
    roof.tanks.push({ x: q.cx, y, z: q.cz, stand, size, tint });
    p.fittings.push({ kind: 'tank', tint, matrix: [size, 0, 0, 0, 0, size, 0, 0, 0, 0, size, 0, q.cx, y, q.cz, 1] });
  }
  if (r.chance(p.habit.bars) && p.n < 5) bars(p, r, roof);
  const upright = (q, kind) => p.fittings.push({ kind, matrix: [main.u[0], 0, main.u[1], 0, 0, 1, 0, 0, main.n[0], 0, main.n[1], 0, q.cx, eave, q.cz, 1] });
  if (p.area > 45 && r.chance(0.3)) {
    const q = spot(3, 0.7, 0.5);
    if (q) upright(q, 'washing');
  }
  const rims = p.edges.filter((e) => e.len > 1.5 && !e.street && e !== main);
  if (rims.length && r.chance(p.old ? 0.2 : 0.4)) {
    const e = r.pick(rims);
    hang(p, 'dish', e, e.len * r.range(0.2, 0.8), eave + roof.heights[e.i], -WALL / 2);
  }
}

/** The small room over the stairs: four walls, a door, a vent and a slab roof. */
function stairHead(p, r, q) {
  const { eave } = p;
  const ring = toCCW(q.ring);
  const top = eave + r.range(2.15, 2.4);
  const finish = r.chance(0.6) ? p.look.wall : p.sideFinish;
  const way = r.int(0, 3);
  ring.forEach((_, i) => {
    const e = edgeFrame(ring, i);
    const wall = surface(p, e, 0, e.len, eave, top, finish, { foot: 0.8 });
    const mid = e.len / 2;
    if (i === way) wall.holes.push(put(p, 'door', e, { s0: mid - 0.4, s1: mid + 0.4, y0: eave + 0.05, y1: eave + 1.95 }, { kind: 'panel', depth: 0.1 }, { lod: 1 }));
    else if (i === (way + 2) % 4) wall.holes.push(put(p, 'window', e, { s0: mid - 0.3, s1: mid + 0.3, y0: eave + 1.2, y1: eave + 1.75 }, { kind: 'vent', depth: 0.1 }, { lod: 1 }));
  });
  return { cx: q.cx, cz: q.cz, ring, top: top + 0.11 };
}

/** Reinforcement left standing on the columns for the floor that is meant to come one day. */
function bars(p, r, roof) {
  const at = insetRing(p.b.ring, 0.2) ?? [];
  const spots = at.flatMap((a, i) => {
    const b = at[(i + 1) % at.length];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3.6));
    return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const all = p.b.style === 'rcc_unfinished' || r.chance(0.5);
  const { u, n } = p.main;
  for (const [x, z] of spots.filter(() => all || r.chance(0.5)).slice(0, 14)) {
    const h = r.range(0.75, 1.2);
    p.fittings.push({ kind: 'bars', matrix: [u[0], 0, u[1], 0, 0, h, 0, 0, n[0], 0, n[1], 0, x, p.eave + Math.min(...roof.heights) - 0.05, z, 1] });
  }
}

function drawFlat(mb, p, lod) {
  const { b, edges, eave, roof } = p;
  mb.use('terrace', [236, 232, 226], 0.9);
  mb.cap(b.ring, b.holes, roof.inner ? eave : p.top);
  const n = edges.length;
  edges.forEach((e, i) => {
    const h = roof.heights[i];
    if (e.len > 0.02) face(mb, p, e, 0, 0, e.len, eave, eave + h, finishOf(p, e));
    if (!roof.inner) return;
    const [a, c] = [roof.inner[i], roof.inner[(i + 1) % n]];
    mb.use('plaster_stained', [186, 182, 170]);
    mb.quad([c[0], eave, c[1]], [a[0], eave, a[1]], [a[0], eave + h, a[1]], [c[0], eave + h, c[1]], { ao: [0.6, 0.6, 1, 1] });
    mb.quad(at3(e, 0, eave + h), at3(e, e.len, eave + h), [c[0], eave + h, c[1]], [a[0], eave + h, a[1]]);
    // Where a lower stretch begins, the end of the higher one shows its thickness.
    const last = edges[(i + n - 1) % n];
    const before = roof.heights[last.i];
    if (Math.abs(before - h) < 0.02) return;
    const [lo, hi] = [eave + Math.min(before, h), eave + Math.max(before, h)];
    const look = before > h ? e.u : [-last.u[0], -last.u[1]]; // it is seen from above the lower stretch
    const [dx, dz] = [e.a[0] - a[0], e.a[1] - a[1]];
    const [p0, p1] = dx * look[1] - dz * look[0] > 0 ? [a, e.a] : [e.a, a];
    mb.quad([p0[0], lo, p0[1]], [p1[0], lo, p1[1]], [p1[0], hi, p1[1]], [p0[0], hi, p0[1]]);
  });
  if (roof.stair) {
    const { ring, top } = roof.stair;
    mb.use(CONCRETE.mat, CONCRETE.rgb);
    mb.prism(insetRing(ring, lod ? -0.02 : -0.2) ?? ring, top - 0.11, top, { bottom: lod === 0 });
  }
  if (b.holes.length) {
    mb.use(p.sideFinish.mat, p.sideFinish.rgb, 0.7);
    for (const h of b.holes) mb.walls(h, p.base, eave, { inward: true });
  }
  if (lod === 0) {
    mb.use('concrete', [226, 222, 214]);
    for (const t of roof.tanks) if (t.stand > 0.1) mb.boxAt(t.x, t.y - t.stand, t.z, 1.1 * t.size, t.stand, 1.1 * t.size, ['bottom']);
  }
}
