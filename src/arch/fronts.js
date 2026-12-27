// The walls of a house, storey by storey: street fronts with their verandas, shops, balconies and windows, and the walls behind them.
import { MAX_RISE } from '../shared/colliders.js';
import { contains, segIntersect } from '../shared/poly.js';
import { Rng, hash32 } from '../shared/rng.js';
import { ROAD_CLEAR, leafReach, place, quadInside, shopUnits, splitBays, stepsTo, verandahLayout } from './details/index.js';
import { LAYER, STEP, argsOf, bayOf, facing, hang, ledge, over, put, surface } from './lay.js';
import { BEHIND, CURTAINS, SIDES } from './style.js';

export const RUN = 0.28; // depth of one step
const PAVED = new Set(['footpath', ...Object.keys(ROAD_CLEAR)]);
const OPEN_FRONT = 7; // a building further than this from the paving is not laid out as a shop front
const CONCRETE = { mat: 'concrete', rgb: [232, 230, 224] };
const PIPES = [[196, 192, 182], [142, 140, 134], [160, 112, 90]];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clear = (a, b, gap) => a.s1 + gap <= b.s0 || b.s1 + gap <= a.s0;

/** Is a strip of wall free of parts and of neighbours between two heights? */
export const vacant = (p, e, s0, s1, y0, y1) =>
  e.blind.every((z) => z.top <= y0 || clear(z, { s0, s1 }, 0.05)) &&
  p.items.every((it) => it.e !== e || it.w !== 0 || it.only || it.part === 'lateritePlinth' || it.y1 <= y0 || it.y0 >= y1 || clear(it, { s0, s1 }, it.part === 'window' ? it.keep : 0.02));

/** Cut an opening into a surface and fill it. Null where a neighbour, the ground or another opening is in the way. */
function cut(p, q, part, bay, opt, { gap = 0.12, lod = 1 } = {}) {
  const { e } = q;
  if (bay.s0 < q.s0 + 0.08 || bay.s1 > q.s1 - 0.08 || bay.y0 < q.y0 - 1e-6 || bay.y1 > q.y1 - 0.04) return null;
  if (!q.holes.every((h) => clear(bay, h, Math.max(gap, h.keep ?? 0)))) return null;
  if (q.w === 0) {
    if (e.blind.some((z) => !clear(bay, z, 0.05) && bay.y0 < z.top)) return null;
    const ground = Math.max(...[bay.s0, bay.s1].map((s) => p.world.terrainAt(...place(e, s, 0.2))));
    if (bay.y0 < ground - 0.02 + (part === 'door' ? 0 : 0.35)) return null;
  }
  const it = put(p, part, e, bay, opt, { w: q.w, lod });
  it.keep = gap;
  q.holes.push(it);
  return it;
}

// ---- street fronts ----------------------------------------------------------------------------------------------------

const finishOf = (p, e) => (facing(p, e) ? p.look.wall : p.sideFinish);
const dadoOf = (p, k) => (k === 0 && p.dado ? { ...p.dado, h: p.win.sill - 0.08 } : null);

export function front(p, e) {
  const range = p.old && p.prog.ground === 'door' ? [1.9, 2.6] : p.prog.bay;
  e.bays = splitBays(e.len, range, hash32(p.b.seed, 'bays', e.i), Math.min(0.28, e.len * 0.06));
  plinth(p, e, true);
  for (let k = 0; k < p.n; k++) {
    if (k === 0) atStreet(p, e);
    else above(p, e, k);
    if (k > 0 && p.courses && !(k === 1 && e.canopy)) ledge(p, e, 0, e.len, p.floors[k] - 0.13, p.floors[k], 0.05, p.look.trim, 0, { layer: LAYER.course });
  }
  if (p.b.style === 'rcc_unfinished') frame(p, e);
}

function plinth(p, e, isFront) {
  const finish = isFront ? p.look.plinth : p.sideFinish;
  const y1 = p.floors[0];
  let y0 = p.base;
  if (e.shore) {
    // The wall of a ditch stands in the plane of this one, up to the soil and from afar as much as 4 cm higher. The wall of the house begins above
    // that, and its foot lies 1 cm further back: hidden where the ditch runs, and closed where it does not.
    y0 = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => p.world.terrainAt(...place(e, (e.len * k) / 8, 0)))) + 0.045;
    surface(p, e, 0, e.len, p.base, y0, finish, { w: -0.01, foot: 0.6, shut: true });
  }
  if (isFront && p.look.plinth.mat === 'laterite' && e.len > 0.3 && !e.blind.length) put(p, 'lateritePlinth', e, { s0: 0, s1: e.len, y0, y1 }, {}, { lod: 1 });
  else surface(p, e, 0, e.len, y0, y1, finish, { foot: 0.6 });
}

const COLUMN = 0.125; // half its width; the inside of a balcony's parapet lies 26 cm from the corner of a house, not in the plane of its side
/** Concrete frame left visible: columns at the bays, beams at the floors. */
function frame(p, e) {
  const from = p.items.some((it) => it.e === e && it.part === 'shopFront') ? 1 : 0; // nothing in front of shop signs
  for (const s of [COLUMN, ...e.bays.slice(1).map((q) => q.s0), e.len - COLUMN]) {
    if (s > 0.1 && s < e.len - 0.1) ledge(p, e, s - COLUMN, s + COLUMN, p.floors[from], p.eave - LAYER.column * STEP, 0.024, CONCRETE, 1);
  }
  for (let k = e.canopy ? 2 : 1; k <= p.n; k++) ledge(p, e, 0, e.len, p.floors[k] - (k <= from ? 0.12 : 0.3), p.floors[k], 0.03, CONCRETE, 1, { layer: LAYER.beam });
}

function atStreet(p, e) {
  const r = p.rng.fork(`street${e.i}`);
  const near = e.face && e.face.dist < OPEN_FRONT;
  if (p.shops && e.street && near && e.len > 2 && (e === p.main || (e.len > 3.2 && r.chance(0.6))) && shops(p, e, r)) return;
  if (e === p.main && p.prog.ground !== 'blind') {
    const always = p.prog.arcade || (p.prog.verandah && r.chance(p.prog.verandah));
    const mode = always ? 'pinda' : r.weighted(p.habit.ground);
    if (mode !== 'flush' && pinda(p, e, 0, mode, r)) return;
  }
  flush(p, e, r);
}

/** Shops side by side, each with its own paint and shutter, and one narrow stair door for the people who live above. */
function shops(p, e, r) {
  const [y0, y1] = [p.floors[0], p.floors[1]];
  if (y0 < e.room.high) return false; // a side street that climbs above the floor of the shop
  const edge = Math.min(0.24, e.len * 0.04);
  const stair = p.prog.ground === 'stair' && p.n > 1 && e === p.main && e.len > 4.6 ? 1.25 : 0;
  const left = r.chance(0.5);
  const from = edge + (stair && left ? stair : 0);
  const bays = splitBays(e.len - 2 * edge - stair, p.prog.bay, hash32(p.b.seed, 'shops', e.i)).map((q) => ({ s0: from + q.s0, s1: from + q.s1 }));
  if (!bays.length || bays.some((q) => q.s1 - q.s0 < 1.3) || y1 - y0 < 2.1 || e.blind.some((z) => z.top > y0 && z.s1 > edge && z.s0 < e.len - edge)) return false;
  const wall = finishOf(p, e);
  surface(p, e, 0, edge, y0, y1, wall, { foot: 0.75 });
  surface(p, e, e.len - edge, e.len, y0, y1, wall, { foot: 0.75 });
  if (stair) {
    const s0 = left ? edge : e.len - edge - stair;
    const q = surface(p, e, s0, s0 + stair, y0, y1, wall, { foot: 0.75 });
    const d = cut(p, q, 'door', { s0: s0 + 0.15, s1: s0 + stair - 0.15, y0, y1: y0 + 2.05 }, { kind: r.chance(0.6) ? 'gate' : 'panel', depth: 0.18 });
    if (d) p.door = { e, s: s0 + stair / 2, top: d.y1 };
  }
  // The slab over the shops comes forward and keeps the rain off the shutters; the band and the beam of that floor lie in it.
  const canopy = p.n > 1 || p.b.style === 'commercial' ? over(e, r.range(0.5, 0.85), y1 - 0.15) : 0;
  e.canopy = canopy > 0.3;
  if (e.canopy) ledge(p, e, 0, e.len, y1 - 0.12, y1, canopy, { mat: 'concrete', rgb: [236, 234, 228] }, 1, { layer: LAYER.canopy });
  for (const u of shopUnits(bays, p.b)) {
    const nicheFits = hollow(p, e, u.s0, u.s1, 0.9, 0.4);
    const own = new Rng(u.seed);
    const wallOf = u.paint ? { mat: own.chance(0.5) ? 'plaster_paint' : 'plaster_stained', rgb: u.paint } : p.look.wall;
    const look = { ...p.look, wall: wallOf, shutter: own.pick([p.look.shutter, p.look.shutter, [70, 96, 150], [168, 168, 164], [58, 108, 84], [150, 84, 60]]) };
    const it = put(p, 'shopFront', e, { s0: u.s0, s1: u.s1, y0, y1 }, { nicheFits, awningRoom: (want, y) => over(e, want, y) }, { lod: 1, look, seed: u.seed });
    // The board ends below whatever comes forward over it: canopy, floor band, roof slab, or eaves with their rafter ends.
    it.signTop = y1 - (p.n === 1 && p.cover ? (p.cover === 'tile' ? 0.42 : 0.32) : 0.2);
    hang(p, 'tube', e, (u.s0 + u.s1) / 2, it.signTop + 0.05, 0.06);
  }
  const rise = y0 - e.room.high;
  if (rise > 0.34 && e.room.floor >= RUN) steps(p, e, e.len / 2, e.len - 2 * edge, y0, 1);
  return true;
}

/** Steps up to floorY in front of the wall; most = how many may be used. Returns whether the floor can be entered. */
function steps(p, e, s, width, floorY, most = 3) {
  const { groundAt } = p.world;
  const st = stepsTo({ bay: bayOf({ e, s0: 0, s1: e.len, y0: floorY, y1: floorY + 1 }), s, width, floorY, groundAt, floorRoom: Math.min(e.room.floor, most * RUN + 0.01), run: RUN });
  if (!st.flight) return st.reachable;
  // The edge of a footpath is seldom parallel to the wall: a flight whose foot would stand on it is left out.
  if ([-0.5, 0, 0.5].some((t) => PAVED.has(groundAt(...place(e, s + t * width, st.flight.n * RUN - 0.03)).kind))) return floorY - groundAt(...place(e, s, 0.3)).y <= MAX_RISE;
  p.flights.push({ ...st.flight, ...p.look.plinth });
  return true;
}

/** Deepest recess up to `want` that still leaves a room behind it inside the footprint; 0 when none fits. */
function recess(p, e, s0, s1, want) {
  for (const d of [want, 1.35, 1.1, 0.95]) if (d <= want + 1e-9 && hollow(p, e, s0, s1, d, 1.1)) return d;
  return 0;
}

/**
 * May the ground floor be cut `d` deep into the house between s0 and s1? With `room` behind it the cut has to lie inside the footprint and
 * clear of every cut made from another side: at a corner two of them would open into each other. A cut that fits is remembered.
 */
function hollow(p, e, s0, s1, d, room) {
  const plan = (deep) => [place(e, s0, -0.02), place(e, s1, -0.02), place(e, s1, -deep), place(e, s0, -deep)];
  if (!quadInside(p.b.ring, p.b.holes, plan(d + room))) return false;
  const cut = plan(d + 0.1);
  if (p.hollows.some((o) => o.e !== e && meet(o.cut, cut))) return false;
  p.hollows.push({ e, cut });
  return true;
}

const meet = (a, b) => a.some((q) => contains(b, ...q)) || b.some((q) => contains(a, ...q)) || a.some((q, i) => b.some((v, k) => segIntersect(q, a[(i + 1) % 4], v, b[(k + 1) % 4])));

/**
 * Raised veranda cut into the footprint (pinda), at street level or as the gallery of a floor above.
 * mode: pinda (open) | grille (closed by a steel screen) | gallery (railing, no way in)
 */
function pinda(p, e, k, mode, r) {
  const [y0, y1] = [p.floors[k], p.floors[k + 1] - 0.12];
  if (e.len < 3 || y1 - y0 < 2.1) return false;
  if (e.blind.some((z) => z.top > y0 && z.s1 > 0.3 && z.s0 < e.len - 0.3)) return false;
  let { recess: cutout } = p;
  if (!cutout) {
    // Often a corner room (khanja) closes one end and the veranda takes the rest of the front.
    let [s0, s1] = [0.27, e.len - 0.27];
    if (e.len > 5.4 && r.chance(0.45)) {
      const room = e.len * r.range(0.28, 0.42);
      if (r.chance(0.5)) s0 = room;
      else s1 = e.len - room;
    }
    const depth = recess(p, e, s0, s1, r.range(1.2, p.old ? 1.9 : 1.6));
    if (!depth || s1 - s0 < 2.2) return false;
    cutout = p.recess = { s0, s1, depth };
  }
  const { s0, s1, depth } = cutout;
  const wall = finishOf(p, e);
  const kind = p.prog.arcade || (p.old && p.look.arched) ? 'arcade' : 'posts';
  const it = put(p, 'verandah', e, { s0, s1, y0, y1 }, { depth, kind, floorMat: k === 0 || p.old ? p.floor.mat : 'terrace' }, { seed: hash32(p.b.seed, 'verandah') });
  const v = verandahLayout(argsOf(p, it));
  for (const [a, c] of [[0, s0], [s1, e.len]]) {
    const q = surface(p, e, a, c, y0, p.floors[k + 1], wall, { foot: k ? 1 : 0.75, dado: dadoOf(p, k) });
    if (q && c - a > 1.6) window(p, q, (a + c) / 2, k);
  }
  surface(p, e, s0, s1, y1, p.floors[k + 1], wall);
  // From a distance the opening is one dark rectangle between its posts.
  surface(p, e, s0, s1, y0, y1, wall, { only: 1 });
  put(p, 'dark', e, { s0, s1, y0: y0 + (mode === 'gallery' ? 0.85 : 0), y1: v.head }, { posts: v.type === 'posts' ? v.posts : v.gaps.slice(1).map((g) => g.s0 - 0.18) }, { lod: 1, only: 1 });

  const behind = surface(p, e, s0, s1, y0, y1, wall, { w: -depth, lod: 0, foot: 0.7, head: 0.55, dado: dadoOf(p, 0) });
  const half = clamp(p.old ? 1.05 : 0.98, 0.8, Math.max(0.8, v.pitch - 0.2)) / 2;
  const mid = s0 + v.entry.s;
  const door = cut(p, behind, 'door', { s0: mid - half, s1: mid + half, y0, y1: y0 + Math.min(2.05, y1 - y0 - 0.12) }, { depth: 0.12 }, { lod: 0 });
  for (const [a, c] of door ? [[s0, door.s0], [door.s1, s1]] : [[s0, s1]]) if (c - a > 1.5) window(p, behind, (a + c) / 2, k);

  if (mode === 'gallery') {
    put(p, 'railing', e, { s0, s1, y0, y1: y0 + 0.88 }, { kind: p.rail, offset: -0.05 });
    return true;
  }
  put(p, 'floor', e, { s0, s1, y0, y1: y0 + 0.1 }, { depth, ...p.floor, path: mid - s0 });
  // Lip of the floor over the plinth, level with its finish; on old red plinths a border drawn in white rice paste.
  ledge(p, e, 0, e.len, y0 - 0.07, y0 + 0.008, 0.045, p.floor);
  if (p.old && p.look.plinth.mat !== 'laterite' && y0 - p.street > 0.3 && r.chance(0.35)) put(p, 'jhoti', e, { s0: 0, s1: e.len, y0: y0 - 0.21, y1: y0 - 0.09 });
  p.door ??= { e, s: mid, top: y0 + 2.05 };
  const reachable = steps(p, e, mid, Math.min(1.5, v.entry.width), y0);
  if (mode === 'grille') put(p, 'screen', e, { s0, s1, y0, y1: v.head }, { entry: v.entry }, { w: -0.13 });
  else p.notches.push({ e, s0, s1, depth, item: it, reachable });
  return true;
}

/** Door and windows straight in the street wall. */
function flush(p, e, r) {
  const [y0, y1] = [p.floors[0], p.floors[1]];
  const q = surface(p, e, 0, e.len, y0, y1, finishOf(p, e), { foot: 0.72, dado: dadoOf(p, 0) });
  const { bays } = e;
  if (!q || !bays.length) return;
  const doors = new Set();
  if (e === p.main || (e.len > 5 && e.street && r.chance(0.3))) {
    const wide = ['apartment', 'hospital', 'school', 'hotel', 'office'].includes(p.b.use);
    const half = Math.min((wide ? 1.7 : p.old ? r.range(0.95, 1.2) : r.range(0.9, 1.05)) / 2, e.len / 2 - 0.12);
    const h = Math.min(y1 - y0 - 0.25, wide ? 2.3 : 2.08);
    // A long front has more than one way in.
    const want = e.len > 16 ? Math.round(e.len / 9) : 1;
    const wish = Array.from({ length: want }, (_, i) => Math.floor((bays.length * (i + r.range(0.2, 0.8))) / want));
    for (const j of [...wish, ...bays.keys()]) {
      if (doors.size >= want) break;
      if (doors.has(j)) continue;
      const mid = clamp((bays[j].s0 + bays[j].s1) / 2, half + 0.1, e.len - half - 0.1);
      const d = half > 0.3 && cut(p, q, 'door', { s0: mid - half, s1: mid + half, y0, y1: y0 + h }, wide ? { kind: 'gate', depth: 0.2 } : { depth: 0.18 });
      if (!d) continue;
      doors.add(j);
      if (e === p.main) p.door ??= { e, s: mid, top: y0 + h };
      steps(p, e, mid, 2 * half + 0.5, y0);
      shade(p, e, d, 0);
    }
  }
  if (p.prog.ground === 'blind') {
    if (bays.length > 1) window(p, q, (bays.at(-1).s0 + bays.at(-1).s1) / 2, 0, { kind: 'vent' });
    return;
  }
  bays.forEach((bay, j) => {
    if (!doors.has(j)) window(p, q, (bay.s0 + bay.s1) / 2, 0, { most: bay.s1 - bay.s0 - 0.5 });
  });
  if (p.shade === 'band' && !p.shops) sunband(p, e, 0);
}

/** What stands behind a window, decided once for both near levels. */
function seen(r, timber) {
  const what = r.weighted(timber ? BEHIND.filter(([q]) => q !== 'sky') : BEHIND); // old casements have no glass
  return { what, cloth: r.pick(CURTAINS), side: r.chance(0.5) };
}

/** A window centred on s in storey k. Off the street it is a simple one of a few faces: dense chunks cannot afford bars on every wall. */
function window(p, q, s, k, { street = q.e.street || q.e === p.main, kind, most = Infinity } = {}) {
  const y = p.floors[k];
  const vent = kind === 'vent' || kind === 'jali';
  const w = kind === 'vent' ? 0.5 : kind === 'jali' ? 0.7 : Math.min(p.win.w * (street ? 1 : 0.88), most, q.s1 - q.s0 - 0.5);
  if (w < 0.45) return null;
  const sill = y + (kind === 'vent' ? 1.7 : kind === 'jali' ? 1.2 : p.win.sill);
  const top = Math.min(sill + (kind === 'vent' ? 0.5 : kind === 'jali' ? 1 : p.win.h), q.y1 - 0.16);
  if (top - sill < 0.35) return null;
  const r = new Rng(hash32(p.b.seed, 'window', q.e.i, k, Math.round(s * 10)));
  const own = kind ?? (p.b.style === 'rcc_unfinished' && k > 0 && r.chance(0.7) ? 'hole' : p.look.window);
  const bay = { s0: s - w / 2, s1: s + w / 2, y0: sill, y1: top };
  let it;
  if (street && !vent && own !== 'hole') {
    const depth = p.old ? 0.2 : 0.13;
    // Open casement leaves lie on the wall beside the window, if there is wall enough.
    const reach = leafReach(bayOf({ e: q.e, ...bay })) + 0.06;
    const leaves = own === 'casement' && !p.look.arched ? reach : 0;
    it = (leaves && bay.s0 - reach > q.s0 && bay.s1 + reach < q.s1 && cut(p, q, 'window', bay, { kind: own, depth }, { gap: leaves, lod: 0 })) || cut(p, q, 'window', bay, { kind: leaves ? 'grille' : own, depth }, { lod: 0 });
    if (it) put(p, 'dress', q.e, bay, { depth, ...seen(r, it.opt.kind === 'casement') }, { w: q.w, lod: q.lod });
  } else {
    const plain = vent || own === 'hole' ? own : p.old ? r.weighted([['leaves', 6], ['bars', 3], ['glass', 1]]) : r.weighted([['glass', 7], ['bars', 3]]);
    it = cut(p, q, 'pane', bay, { depth: 0.12, kind: plain, ...seen(r, plain === 'leaves') }, { lod: q.lod });
  }
  if (it && q.w === 0 && !vent) shade(p, q.e, it, k, street);
  return it;
}

/** Concrete sunshade over one opening, where the building has them one by one and the lane leaves room. */
function shade(p, e, o, k, street = true) {
  if (p.shade !== 'each' || o.y1 + 0.2 > p.floors[k + 1]) return;
  const out = over(e, street ? 0.42 : 0.3, o.y1 + 0.04);
  if (out < 0.18) return;
  const [s0, s1] = [Math.max(0, o.s0 - 0.14), Math.min(e.len, o.s1 + 0.14)];
  if (street) {
    const bay = { s0, s1, y0: o.y1 + 0.04, y1: o.y1 + 0.15 };
    put(p, 'chhajja', e, bay, { depth: out });
    if (out > 0.3) put(p, 'edge', e, bay, { depth: out }, { only: 1 }); // from afar its front edge keeps the outline
  }
  else ledge(p, e, s0, s1, o.y1 + 0.05, o.y1 + 0.11, out, CONCRETE);
}

function sunband(p, e, k) {
  const y = p.floors[k] + p.win.sill + p.win.h + 0.05;
  if (y + 0.2 > p.floors[k + 1]) return;
  const out = over(e, 0.45, y);
  if (out > 0.2) put(p, 'chhajja', e, { s0: 0, s1: e.len, y0: y, y1: y + 0.12 }, { depth: out }, { lod: 1 });
}

function above(p, e, k) {
  const r = p.rng.fork(`upper${e.i}`); // the same stream on every floor keeps the floors alike
  const isMain = e === p.main;
  if (isMain && p.upper === 'gallery' && pinda(p, e, k, 'gallery', r)) return;
  const [y0, y1] = [p.floors[k], p.floors[k + 1]];
  const q = surface(p, e, 0, e.len, y0, y1, finishOf(p, e), { head: 0.88 });
  const { bays } = e;
  if (!q || !bays.length) return;
  const doors = new Set();
  if (p.upper !== 'plain' && (isMain || (e.street && e.len > 5 && r.chance(0.5)))) {
    const out = over(e, r.range(0.75, 1.05), y0 - 0.12);
    // The whole front on small houses, one or two bays on wide ones.
    const all = r.chance(e.len < 6.5 ? 0.6 : 0.2);
    const n = all ? bays.length : Math.min(bays.length, r.int(1, 2));
    const groups = all ? [0] : bays.length >= 5 ? [0, bays.length - n] : [r.int(0, bays.length - n)];
    for (const g of out >= 0.45 ? groups : []) {
      const [s0, s1] = [Math.max(0.05, bays[g].s0 - 0.05), Math.min(e.len - 0.05, bays[g + n - 1].s1 + 0.05)];
      if (e.blind.some((z) => z.top > y0 - 0.3 && !clear(z, { s0, s1 }, 0.3))) continue;
      put(p, 'balcony', e, { s0, s1, y0: y0 - 0.12, y1: y0 + 0.92 }, { depth: out, kind: p.rail }, { lod: 1 });
      p.balconies.push({ e, k, s0, s1 });
      const j = g + r.int(0, n - 1);
      const mid = (bays[j].s0 + bays[j].s1) / 2;
      const half = p.b.style === 'apartment' ? 0.7 : 0.43;
      if (cut(p, q, 'door', { s0: mid - half, s1: mid + half, y0, y1: y0 + Math.min(2.05, y1 - y0 - 0.3) }, { kind: 'panel', depth: 0.13 })) doors.add(j);
    }
  }
  bays.forEach((bay, j) => {
    if (!doors.has(j)) window(p, q, (bay.s0 + bay.s1) / 2, k, { most: bay.s1 - bay.s0 - 0.45 });
  });
  if (p.shade === 'band') sunband(p, e, k);
}

// ---- walls off the street ---------------------------------------------------------------------------------------------

/**
 * Side and rear walls: blank towards a neighbour, otherwise simple windows, and on longer ones what such walls collect over the years:
 * floor bands, a stair with pierced openings, pipes, stretches of other plaster, a back door.
 */
export function back(p, e) {
  plinth(p, e, false);
  const r = p.rng.fork(`back${e.i}`);
  const [y0, blank, long] = [p.floors[0], e.closed || e.len < 1.6 || p.prog.ground === 'blind', e.len > 8];
  const bays = splitBays(e.len, [2.7, 3.7], hash32(p.b.seed, 'back', e.i), Math.min(0.3, e.len * 0.1));
  const parts = stretches(p, e, bays, long && r.chance(0.7), r);
  if (blank) {
    for (const q of parts) surface(p, e, q.s0, q.s1, y0, p.eave, q.finish, { head: 0.95 });
    return;
  }
  const stair = p.n > 1 && bays.length > 2 && r.chance(0.6) ? r.int(0, bays.length - 1) : -1;
  const door = e.gap > 2.2 && bays.length > 1 && r.chance(long ? 0.7 : 0.25) ? r.int(0, bays.length - 1) : -1;
  const plan = bays.map((bay, j) => ({ mid: (bay.s0 + bay.s1) / 2, kind: j === stair ? 'jali' : r.chance(0.22) ? 'vent' : undefined, skip: j !== stair && r.chance(long ? 0.2 : 0.34) }));
  for (let k = 0; k < p.n; k++) {
    for (const part of parts) {
      const q = surface(p, e, part.s0, part.s1, p.floors[k], p.floors[k + 1], part.finish, { foot: k ? 1 : 0.75 });
      plan.forEach(({ mid, kind, skip }, j) => {
        if (mid < part.s0 || mid > part.s1 || !q) return;
        if (k === 0 && j === door && cut(p, q, 'door', { s0: mid - 0.42, s1: mid + 0.42, y0, y1: y0 + 1.98 }, { kind: p.old ? 'plank' : 'panel', depth: 0.12 })) steps(p, e, mid, 1.2, y0);
        else if (!skip) window(p, q, mid, k, { street: false, kind });
      });
    }
    if (k > 0 && (long || p.courses)) ledge(p, e, 0, e.len, p.floors[k] - 0.1, p.floors[k], 0.035, long ? CONCRETE : p.look.trim, long ? 1 : 0, { layer: LAYER.band });
  }
  if (p.b.style === 'rcc_unfinished') frame(p, Object.assign(e, { bays }));
  // Waste pipes beside the bathroom vents.
  const colour = r.pick(PIPES);
  for (const { mid, kind } of plan) {
    const s = mid + 0.42;
    if (kind === 'vent' && s < e.len - 0.1 && vacant(p, e, s - 0.06, s + 0.06, p.street + 0.3, p.eave)) ledge(p, e, s - 0.045, s + 0.045, p.street - 0.1, p.eave - 0.3, 0.085, { mat: 'plastic', rgb: colour });
  }
}

/** A long wall is seldom of one piece: whole bays were replastered, left in cement or never painted. */
function stretches(p, e, bays, split, r) {
  const own = p.sideFinish;
  if (!split || bays.length < 3) return [{ s0: 0, s1: e.len, finish: own }];
  const marks = [0, ...Array.from({ length: Math.min(3, Math.floor(bays.length / 2.5)) }, () => bays[r.int(1, bays.length - 1)].s0), e.len].sort((a, c) => a - c).filter((v, i, all) => i === 0 || v - all[i - 1] > 0.5);
  const shades = [0.93, 1.03, 0.98];
  return marks.slice(1).map((s1, i) => {
    const other = r.weighted([['same', 5], ['cement', 2], ['lime', p.old ? 2 : 1], ['stone', p.old ? 2 : 0]]);
    const finish = other === 'same' || !own.mat.startsWith('plaster') ? { mat: own.mat, rgb: own.rgb.map((v) => Math.min(255, v * r.pick(shades))) } : { mat: SIDES[other][0], rgb: SIDES[other][1] };
    return { s0: marks[i], s1, finish };
  });
}
