// Lines people walk on, laid along the mapped streets of world.streets: on the footpath where there is one, else along both
// edges of the carriageway, round the corners of every junction, and across its mouths. nav.walkGraph has one centre line per
// street, which is right for routes and too coarse for a crowd that has to cross, so only its gates and courts are used here,
// and only for precincts the owner has approved. The streets are mapped; the walking lines and crossing places are MODELLED
// (the project's OSM crop maps no crossing), and no road paint is implied.
import { closestOnRing, contains, offsetLine } from '../shared/poly.js';
import { rankOf } from '../traffic/lanenet.js';
import { cut, track, trackAt } from '../traffic/paths.js';

const VEHICLE_MODES = ['bicycle', 'motorbike', 'auto', 'rickshaw', 'car'];
const hasVehicles = (e) => VEHICLE_MODES.some((m) => e.modes[m]);
const BODY = 0.28;
const WALL_GAP = 0.12; // metres between the middle of a walker and a wall; a shoulder may brush it

/** Offset of the walking line from the centre line and how far one may drift outwards (to the wall) and inwards. */
function sideLine(e, footpath) {
  const w = e.width;
  if (footpath >= 0.8) return { at: w / 2 + footpath / 2, out: Math.max(0, footpath / 2 - BODY), inn: Math.max(0, footpath / 2 - BODY) + 0.5 };
  if (hasVehicles(e) && w >= 2.4) return { at: w / 2 - 0.55, out: 0.22, inn: w <= 5 ? w - 1.1 : 1.4 };
  if (w >= 3) return { at: w / 4, out: w / 4 - BODY, inn: w / 4 };
  return { at: 0, out: Math.max(0, w / 2 - BODY), inn: Math.max(0, w / 2 - BODY) };
}

/** Zone ids of the precincts named by zone id or by landmark. A name that fits none is an error, not a silently closed gate. */
export function precinctIds(world, names) {
  const zones = world.zones.filter((z) => z.kind === 'temple_precinct');
  return new Set([...names].map((name) => {
    const zone = zones.find((z) => z.id === name || z.landmark === name);
    if (!zone) throw new Error(`no temple precinct called ${name}; known: ${zones.map((z) => z.id).join(', ')}`);
    return zone.id;
  }));
}

/** approved: precincts (zone id or landmark) whose gates and courts are opened. */
export function createWalkNet(world, nav, names = []) {
  const approved = precinctIds(world, names);
  const raw = fromStreets(world);
  if (approved.size) addCourts(nav?.walkGraph, approved, raw);
  const report = { source: raw.source, links: raw.links.length, dropped: {} };
  const p = {};

  const usable = [];
  for (const l of raw.links) {
    const t = track(l.pts);
    if (!(t.len > 0.02)) continue;
    const precincts = new Set();
    let why = null;
    let { left, right } = l;
    for (let s = 0; !why; s += 0.8) {
      trackAt(t, Math.min(s, t.len), p);
      if (!world.inCoverage(p.x, p.z) && closestOnRing(world.meta.coverage, p.x, p.z).d > 0.5) why = 'outside coverage';
      else if (world.waterAt(p.x, p.z) && !l.street?.bridge) why = 'crosses water';
      else {
        const reach = Math.max(left, right) + 0.8;
        for (const b of world.query('buildings', p.x - reach, p.z - reach, p.x + reach, p.z + reach)) {
          if (contains(b.ring, p.x, p.z)) why = 'crosses a building';
          // Nobody can drift sideways further than the wall.
          const c = closestOnRing(b.ring, p.x, p.z);
          const room = Math.max(0, c.d - WALL_GAP);
          if ((c.x - p.x) * p.dz - (c.z - p.z) * p.dx >= 0) left = Math.min(left, room);
          else right = Math.min(right, room);
        }
      }
      if (!why) for (const z of world.zonesAt(p.x, p.z)) if (z.kind === 'temple_precinct') precincts.add(z.id);
      if (s >= t.len) break;
    }
    if (why) {
      report.dropped[why] = (report.dropped[why] ?? 0) + 1;
      continue;
    }
    usable.push({ ...l, ...t, left, right, precincts });
  }

  // Forget scraps: a walker needs somewhere to go.
  const root = raw.nodes.map((_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (const l of usable) root[find(l.a)] = find(l.b);
  const size = new Map();
  for (const l of usable) size.set(find(l.a), (size.get(find(l.a)) ?? 0) + l.len);
  const links = usable.filter((l) => size.get(find(l.a)) >= 60);

  // Two directed arcs per link; `lat` is always positive to the left of travel.
  const leaving = raw.nodes.map(() => []);
  const arcs = [];
  links.forEach((l, id) => {
    const common = { link: l, kind: l.kind, rank: l.rank ?? 1, precincts: l.precincts, traffic: l.traffic ?? false };
    const back = track([...l.pts].reverse());
    const f = { ...common, id: `${id}+`, pts: l.pts, cum: l.cum, len: l.len, a: l.a, b: l.b, left: l.left, right: l.right };
    const r = { ...common, id: `${id}-`, ...back, a: l.b, b: l.a, left: l.right, right: l.left };
    f.twin = r;
    r.twin = f;
    leaving[l.a].push(f);
    leaving[l.b].push(r);
    arcs.push(f, r);
  });
  report.used = links.length;
  return { links, arcs, leaving, report };
}

/** Gates and courts of approved precincts from nav.walkGraph, tied to the nearest walking line outside. */
function addCourts(graph, approved, raw) {
  if (!graph?.edges) return;
  const wanted = (e) => (e.kind === 'ground' || e.kind === 'gate') && approved.has(e.zone);
  const inner = graph.edges.filter(wanted);
  const seen = new Set(inner.flatMap((e) => [e.a, e.b]));
  // The step from a gate's outer node to the street belongs to no zone; take it when its gate is taken.
  const outer = graph.edges.filter((e) => (e.kind === 'link' || (e.kind === 'gate' && !inner.includes(e))) && (seen.has(e.a) || seen.has(e.b)));
  for (const e of [...outer]) for (const n of [e.a, e.b]) seen.add(n);
  for (const e of graph.edges) if (e.kind === 'link' && !outer.includes(e) && (seen.has(e.a) || seen.has(e.b))) outer.push(e);
  const lines = raw.nodes.length;
  const index = new Map();
  const nodeOf = (i) => {
    if (index.has(i)) return index.get(i);
    const n = graph.nodes[i];
    index.set(i, raw.nodes.push([n.x, n.z]) - 1);
    if (n.kind === 'street') {
      let best = null;
      for (let k = 0; k < lines; k++) {
        const d = Math.hypot(raw.nodes[k][0] - n.x, raw.nodes[k][1] - n.z);
        if (!best || d < best.d) best = { d, k };
      }
      if (best && best.d < 25 && best.d > 0.05) raw.links.push({ a: index.get(i), b: best.k, pts: [[n.x, n.z], raw.nodes[best.k]], kind: 'cross', traffic: true, rank: 1, left: 0.3, right: 0.3 });
    }
    return index.get(i);
  };
  for (const e of [...inner, ...outer]) {
    const room = Math.min(0.6, Math.max(0, (e.width || 1.6) / 2 - BODY));
    raw.links.push({ a: nodeOf(e.a), b: nodeOf(e.b), pts: e.pts, kind: 'path', rank: 1, left: room, right: room });
  }
}

function fromStreets(world) {
  const { nodes: junctions, edges } = world.streets;
  const nodes = [];
  const links = [];
  const add = (x, z) => nodes.push([x, z]) - 1;
  const p = {};
  const lines = edges.map((e) => (e.modes.foot && e.pts.length > 1 ? { e, t: track(e.pts), left: sideLine(e, e.footpath?.left ?? 0), right: sideLine(e, e.footpath?.right ?? 0), ends: {} } : null));

  // How far from each junction the side lines meet, seen outwards from the junction.
  const mouths = junctions.map(() => []);
  for (const l of lines) {
    if (!l || l.t.len < 0.4) continue;
    for (const end of ['a', 'b']) {
      const near = Math.min(3, l.t.len / 2);
      const n = junctions[l.e[end]];
      trackAt(l.t, end === 'a' ? near : l.t.len - near, p);
      const d = Math.hypot(p.x - n[0], p.z - n[1]) || 1;
      const u = [(p.x - n[0]) / d, (p.z - n[1]) / d];
      // outward left = the edge's own left at its start, its right at its end
      const m = { l, end, node: l.e[end], u, bearing: Math.atan2(-u[1], u[0]), L: end === 'a' ? l.left : l.right, R: end === 'a' ? l.right : l.left, t: 0.3 };
      mouths[l.e[end]].push(m);
      l.ends[end] = m;
    }
  }
  for (const list of mouths) {
    list.sort((a, b) => a.bearing - b.bearing || a.l.e.id - b.l.e.id);
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const b = list[(i + 1) % list.length];
      let angle = b.bearing - a.bearing;
      if (angle <= 0) angle += 2 * Math.PI;
      a.corner = null;
      if (angle < 0.35 || angle > 2.8) continue;
      const ta = (b.R.at + a.L.at * Math.cos(angle)) / Math.sin(angle);
      const tb = (a.L.at + b.R.at * Math.cos(angle)) / Math.sin(angle);
      if (ta < 0 || tb < 0 || ta > a.l.t.len * 0.4 || tb > b.l.t.len * 0.4) continue;
      a.t = Math.max(a.t, ta + 0.4);
      b.t = Math.max(b.t, tb + 0.4);
      const n = junctions[a.node];
      a.corner = [n[0] + a.u[0] * ta + a.u[1] * a.L.at, n[1] + a.u[1] * ta - a.u[0] * a.L.at];
    }
    for (const m of list) m.t = Math.min(m.t, m.l.t.len * 0.42);
  }

  for (const l of lines) {
    if (!l?.ends.a) continue;
    const { e, t } = l;
    const s0 = l.ends.a.t;
    const s1 = t.len - l.ends.b.t;
    const parts = Math.max(1, Math.floor((s1 - s0) / 45));
    const stations = Array.from({ length: parts + 1 }, (_, i) => s0 + ((s1 - s0) * i) / parts);
    const single = l.left.at === 0 && l.right.at === 0;
    const rank = rankOf(e.cls);
    const kind = hasVehicles(e) ? 'side' : 'path';
    const rows = { left: [], right: [] };
    for (const side of single ? ['left'] : ['left', 'right']) {
      const line = l[side];
      const sign = side === 'left' ? 1 : -1;
      const pieces = [];
      for (let i = 0; i < parts; i++) pieces.push(offsetLine(cut(e.pts, stations[i], stations[i + 1]), sign * line.at));
      // Neighbouring pieces must share their end point, also where the street bends.
      for (let i = 0; i <= parts; i++) {
        const pt = i < parts ? pieces[i][0] : pieces[parts - 1].at(-1);
        rows[side].push(add(...pt));
        if (i > 0 && i < parts) pieces[i - 1][pieces[i - 1].length - 1] = pt;
      }
      for (let i = 0; i < parts; i++) {
        links.push({
          a: rows[side][i], b: rows[side][i + 1], pts: pieces[i], kind, street: e, rank,
          left: side === 'left' ? line.out : line.inn, right: side === 'left' ? line.inn : line.out,
        });
      }
    }
    if (single) rows.right = rows.left;
    l.ends.a.nodes = { L: rows.left[0], R: rows.right[0] };
    l.ends.b.nodes = { L: rows.right.at(-1), R: rows.left.at(-1) };
    if (single) continue;
    for (let i = 0; i <= parts; i++) {
      const end = i === 0 ? l.ends.a : i === parts ? l.ends.b : null;
      if (end && mouths[end.node].length === 2) continue; // a bend, not a junction
      const [a, b] = [rows.left[i], rows.right[i]];
      links.push({ a, b, pts: [nodes[a], nodes[b]], kind: kind === 'side' ? 'cross' : 'path', traffic: kind === 'side', street: e, rank, left: 1, right: 1 });
    }
  }
  for (const list of mouths) {
    for (let i = 0; list.length > 1 && i < list.length; i++) {
      const a = list[i];
      const b = list[(i + 1) % list.length];
      const [from, to] = [a.nodes.L, b.nodes.R];
      if (from === to) continue;
      const pts = a.corner ? [nodes[from], a.corner, nodes[to]] : [nodes[from], nodes[to]];
      links.push({ a: from, b: to, pts, kind: 'corner', rank: Math.max(rankOf(a.l.e.cls), rankOf(b.l.e.cls)), left: 0.9, right: 0.15 }); // the junction is on the left
    }
  }
  return { source: 'world.streets (walking lines modelled)', nodes, links };
}
