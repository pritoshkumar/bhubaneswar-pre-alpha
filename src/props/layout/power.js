// The low- and medium-tension network along the streets. MODELLED: no pole of the real network is mapped. One pole line per way, mostly on
// one side, at 26-32 m; AB cable between them, telephone and fibre lines below, bare 11 kV wires on the main roads, drops to the houses.
import { closestOnRing, lineLength, pointAlong } from '../../shared/poly.js';
import { hash32, makeRng } from '../../shared/rng.js';
import { power as archetypes, WIRE } from '../models/power.js';
import { drainBeside } from './houses.js';
import { blocksView, cableHits, coresOf, cutOff, facing, perWorld, remember, ringOf, standsFree, toWorld } from './site.js';

const MAIN = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
const WALK_ONLY = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway']);
const LONGEST = 52; // metres; two poles further apart than this are not joined
const POLE_ROOM = [-0.2, -0.16, 0.2, 0.16]; // fits between a drain and the wall of a yard, where the poles of narrow lanes stand
const CLEAR = { ab: 0.35, ht: 1.2, fibre: 0.25, drop: 0.25 }; // metres that wires keep from the corners, parapets and balconies of houses; bare ones most

export const sideNormal = (side, dx, dz) => (side > 0 ? [dz, -dx] : [-dz, dx]); // +1 = left of the direction of travel
export const streetEdge = (e, side) => e.width / 2 + (side > 0 ? e.footpath?.left ?? 0 : e.footpath?.right ?? 0);

/** Consecutive edges of one way joined to lines: [{ key, way, cls, name, edges, parts: [{ edge, from, len, back }], len, ends: [node, node] }]. */
export const chainsOf = perWorld((world) => {
  const byWay = new Map();
  for (const e of world.streets.edges) {
    if (WALK_ONLY.has(e.cls) || e.bridge) continue;
    if (!byWay.has(e.way)) byWay.set(e.way, []);
    byWay.get(e.way).push(e);
  }
  const chains = [];
  const ofEdge = new Map();
  for (const [way, edges] of byWay) {
    let c = null;
    for (const e of edges) {
      if (!c || c.ends[1] !== e.a) {
        c = { key: hash32('line', way, Math.round(e.pts[0][0]), Math.round(e.pts[0][1])), way, cls: e.cls, name: e.name, parts: [], len: 0, ends: [e.a, e.b] };
        chains.push(c);
      }
      c.parts.push({ edge: e, from: c.len, len: lineLength(e.pts) });
      c.len += c.parts.at(-1).len;
      c.ends[1] = e.b;
      ofEdge.set(e.id, c);
    }
  }
  return { chains, ofEdge };
});

function pointOn(chain, s) {
  const part = chain.parts.find((p) => s <= p.from + p.len) ?? chain.parts.at(-1);
  return { ...pointAlong(part.edge.pts, s - part.from), edge: part.edge };
}

const attach = (p, [lx, ly, lz]) => {
  const [x, z] = toWorld(p, lx, lz);
  return [x, p.y + ly, z];
};
const sagOf = (l, k) => Math.min(k * l * l, 1.15);

/** May this wire not hang here, because it would come too near to something or cross a protected view? own = the house that it serves. */
function wireBlocked(world, { kind, a, b, sag }, own = null) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 6);
  for (let i = 0; i <= n; i++) if (blocksView(world, a[0] + ((b[0] - a[0]) * i) / n, a[2] + ((b[2] - a[2]) * i) / n, 0.1)) return true;
  return cableHits(world, a, b, sag, CLEAR[kind], own);
}

const SLACK = 1.2; // a cable hangs through this much more than usual at most

/** What runs from pole to pole: the cable first, then the three bare wires of a high-tension line. [{ kind, a, b, sag }], with the largest sag. */
function spansOf(p, q) {
  const l = Math.hypot(p.x - q.x, p.z - q.z);
  if (l > LONGEST || l < 3) return [];
  const end = (o) => (o.kind === 'dp' ? [0, 5.7, -0.3] : WIRE.ab);
  const pins = (o) => (o.kind === 'dp' ? [[-0.85, 7.78, 0], [0, 7.78, 0], [0.85, 7.78, 0]] : [[0, WIRE.htY + 0.2, -WIRE.htSide], WIRE.htTop, [0, WIRE.htY + 0.2, WIRE.htSide]]);
  const high = p.kind === 'lt' || q.kind === 'lt' ? [] : pins(p).map((pin, i) => ({ kind: 'ht', a: attach(p, pin), b: attach(q, pins(q)[i]), sag: sagOf(l, 0.0004) }));
  return [{ kind: 'ab', a: attach(p, end(p)), b: attach(q, end(q)), sag: sagOf(l, 0.00062) * SLACK }, ...high];
}

const chance = (n, ...parts) => (hash32(...parts) % 1000) / 1000 < n;

/** Poles of one line: [{ id, archetype, kind, x, y, z, yaw, s, light? }]. */
function polesOf(world, chain) {
  return remember(world, `poles:${chain.key}`, () => {
    const rng = makeRng('poles', chain.key);
    const main = MAIN.has(chain.cls);
    const high = main ? !(chain.name === 'Rath Road') : chain.len > 160 && rng.chance(0.14);
    const first = rng.chance(0.5) ? 1 : -1;
    const poles = [];
    let nextTransformer = rng.range(60, 330);
    if (chain.len < 16) return poles;
    for (let s = rng.range(5, 13); s < chain.len - 4; s += rng.range(26, 32)) {
      const wantsDp = high && s > nextTransformer;
      const lamp = main ? true : poles.length % 2 === 0;
      const seedAt = [chain.key, Math.round(s)];
      // Whoever puts up a line stands in the street and looks along it: the first free place counts that no yard wall hides and from which the
      // wires to the last pole pass every corner. Without one the wires stay away, or a single pole stands behind the wall.
      const find = (kind, room, offsets, solid) => {
        let [bare, hidden] = [null, null];
        for (const side of [first, -first]) {
          for (const ds of [0, 2.5, -2.5, 5, -5, 8, -8]) {
            const p = pointOn(chain, Math.min(chain.len - 1, Math.max(1, s + ds)));
            const n = sideNormal(side, p.dx, p.dz);
            for (const off of offsets) {
              // A pole is set into the outer wall of a drain, everything wider stands beyond it.
              const drain = drainBeside(world, p.edge, side);
              const d = streetEdge(p.edge, side) + (drain ? Math.max(off, room === POLE_ROOM ? 0.34 : drain + 0.03) : off) - room[1];
              const at = { x: p.x + n[0] * d, z: p.z + n[1] * d, yaw: facing(-n[0], -n[1]) };
              const ok = standsFree(world, ringOf(at, room), { behind: 0, tall: true, flat: 0.3, step: 1, ...(solid && { cores: coresOf(at, solid) }) });
              if (!ok || poles.some((q) => Math.hypot(q.x - at.x, q.z - at.z) < 9)) continue;
              const spot = { ...at, y: ok.y, s: s + ds, kind };
              if (cutOff(world, [p.x, p.z], [at.x, at.z])) hidden ??= spot;
              else if (poles.length && spansOf(poles.at(-1), spot).some((w) => wireBlocked(world, w))) bare ??= spot;
              else return spot;
            }
          }
        }
        return bare ?? (kind === 'dp' ? null : hidden);
      };
      if (wantsDp) {
        // About half of them are fenced (docs/references/props.md), where the ground is wide enough.
        const kinds = chance(0.6, 'fence', ...seedAt) ? ['transformer_fenced', 'transformer_open'] : ['transformer_open'];
        const [archetype, at] = kinds.map((k) => [k, find('dp', archetypes[k].size, [0.1, 0.4, 0.9, 1.6], archetypes[k].solid)]).find(([, spot]) => spot) ?? [];
        if (at) {
          nextTransformer = s + rng.range(300, 420);
          poles.push({ ...at, archetype });
          continue;
        }
      }
      const at = find(high ? 'ht' : 'lt', POLE_ROOM, [0.18, 0.45, 0.9, 1.5]);
      if (!at) continue;
      const loops = chance(0.45, 'loops', ...seedAt);
      const box = chance(0.2, 'box', ...seedAt);
      const archetype = high ? (lamp ? (loops ? 'pole_ht_lamp_loops' : 'pole_ht_lamp') : 'pole_ht') : lamp ? (loops ? 'pole_lt_lamp_loops' : 'pole_lt_lamp') : box ? 'pole_lt_box' : 'pole_lt';
      poles.push({ ...at, archetype });
    }
    poles.forEach((p, i) => (p.id = `pole:${chain.key}:${i}`));
    return poles;
  });
}

/** Hangs the wires between two poles; false where not even the cable has room. */
function join(world, p, q, out) {
  const [ab, ...high] = spansOf(p, q);
  if (!ab || wireBlocked(world, ab)) return false;
  const rng = makeRng('span', p.id, q.id);
  out.push({ ...ab, at: p, sag: (ab.sag / SLACK) * rng.range(0.85, SLACK) });
  if (!high.some((w) => wireBlocked(world, w))) out.push(...high.map((w) => ({ ...w, at: p })));
  if (p.kind === 'dp' || q.kind === 'dp') return true;
  const l = Math.hypot(p.x - q.x, p.z - q.z);
  const lines = rng.weighted([[0, 0.2], [1, 0.4], [2, 0.3], [3, 0.1]]);
  for (let i = 0; i < lines; i++) {
    const [y, z] = [WIRE.fibre[1] - 0.05 - i * 0.16, WIRE.fibre[2] + i * 0.02];
    const [a, b] = [attach(p, [0, y, z]), attach(q, [0, y + rng.range(-0.1, 0.1), z])];
    const line = { kind: 'fibre', a, b, sag: Math.min(0.72, 0.1 + sagOf(l, 0.0006) * rng.range(0.8, 1.25)) };
    if (!wireBlocked(world, line)) out.push({ ...line, at: p });
  }
  return true;
}

/** All wires that start at the poles of a line, the tie to a crossing line included. */
function wiresOf(world, chain) {
  return remember(world, `wires:${chain.key}`, () => {
    const poles = polesOf(world, chain);
    const out = [];
    for (let i = 0; i + 1 < poles.length; i++) join(world, poles[i], poles[i + 1], out);
    // Both ends are tied to the nearest pole of a line that meets this one; of two lines that both end there the smaller key does it.
    chain.ends.forEach((node, end) => {
      const own = end ? poles.at(-1) : poles[0];
      if (!own) return;
      const near = [];
      for (const e of world.edgesAt(node)) {
        const other = chainsOf(world).ofEdge.get(e.id);
        if (!other || other === chain || (other.ends.includes(node) && other.key < chain.key)) continue;
        for (const q of polesOf(world, other)) {
          const d = Math.hypot(q.x - own.x, q.z - own.z);
          if (d < 46) near.push({ q, d });
        }
      }
      near.sort((m, n) => m.d - n.d).some(({ q }) => join(world, own, q, out));
    });
    for (const p of poles) if (p.kind !== 'dp') drops(world, p, out);
    return out;
  });
}

/** Service cables from a pole to the nearest houses on both sides of the street. */
function drops(world, p, out) {
  const rng = makeRng('drops', p.id);
  const reach = 21;
  const houses = world.query('buildings', p.x - reach, p.z - reach, p.x + reach, p.z + reach)
    .filter((h) => !h.landmark && !h.backdrop && h.use !== 'temple')
    .map((h) => ({ h, c: closestOnRing(h.ring, p.x, p.z) }))
    .filter(({ c }) => c.d > 1.2 && c.d < reach)
    .sort((m, n) => m.c.d - n.c.d);
  let done = 0;
  for (const { h, c } of houses) {
    if (done >= 5) break;
    if (!rng.chance(0.72)) continue;
    const [nx, nz] = [(p.x - c.x) / c.d, (p.z - c.z) / c.d];
    // Low houses carry the cable on a short pipe above the roof edge.
    const pipe = h.height < 4.7 ? 1.5 : 0;
    const y = pipe ? h.baseY + h.height + pipe - 0.1 : h.baseY + Math.min(h.height - 0.5, rng.range(4.3, 5.4));
    const b = [c.x + nx * (pipe ? -0.12 : 0.05), y, c.z + nz * (pipe ? -0.12 : 0.05)];
    const a = attach(p, [rng.range(-0.05, 0.05), WIRE.drop - rng.range(0, 0.25), rng.chance(0.5) ? -0.1 : 0.1]);
    if (wireBlocked(world, { kind: 'drop', a, b, sag: 0.12 + 0.0224 * c.d }, h)) continue;
    out.push({ kind: 'drop', at: p, a, b, sag: 0.12 + 0.016 * c.d * rng.range(0.7, 1.4), pipe: pipe ? { x: b[0], z: b[2], y0: h.baseY + h.height - 0.15, y1: y + 0.08 } : null });
    done++;
  }
}

// ---- lamps on their own columns ------------------------------------------------------------------------------------------

/** Points where main roads meet: [{ id, x, z }]. */
const crossings = perWorld((world) => {
  const degree = new Map();
  for (const e of world.streets.edges) {
    if (!MAIN.has(e.cls)) continue;
    for (const n of [e.a, e.b]) degree.set(n, [...(degree.get(n) ?? []), e]);
  }
  return [...degree].map(([id, edges]) => ({ id, x: world.streets.nodes[id][0], z: world.streets.nodes[id][1], edges }))
    .filter(({ x, z, edges }) => edges.some((e) => e.cls === 'primary') && edges.some((e) => e.cls !== 'primary') && new Set(edges.map((e) => e.name ?? e.way)).size > 1 && world.inCoverage(x, z));
});

const MAST = 19; // metres from the crossing at most

/** High mast of the i-th crossing, unless an earlier one stands within 150 m or there is no room; worked out only where somebody looks. */
const mastOf = (world, i) => remember(world, `mast:${i}`, () => {
  const { id, x, z } = crossings(world)[i];
  if (mastsNear(world, x, z, 150, i).length) return null;
  for (let r = 7; r < MAST; r += 1.5) {
    for (let k = 0; k < 16; k++) {
      const at = { x: x + Math.cos((k * Math.PI) / 8) * r, z: z + Math.sin((k * Math.PI) / 8) * r, yaw: 0 };
      const ok = standsFree(world, ringOf(at, [-0.8, -0.8, 0.8, 0.8]), { behind: 0.9, tall: true, flat: 0.3 });
      if (ok) return { ...at, y: ok.y, archetype: 'high_mast', kind: 'mast', id: `mast:${id}` };
    }
  }
  return null;
});
const mastsNear = (world, x, z, r, before = Infinity) => crossings(world).map((c, i) => (i < before && Math.hypot(c.x - x, c.z - z) < r + MAST ? mastOf(world, i) : null)).filter((p) => p && Math.hypot(p.x - x, p.z - z) < r);

/** Double-armed lamps on the median of divided roads. */
const medianLamps = perWorld((world) => {
  const out = [];
  for (const e of world.streets.edges) {
    if (e.cls !== 'primary' || !e.oneway) continue;
    const len = lineLength(e.pts);
    const travel = e.oneway < 0 ? -1 : 1;
    for (let s = 12; s < len - 8; s += 29) {
      const p = pointAlong(e.pts, s);
      // Traffic keeps left, so the median of a divided road lies on the right of each carriageway.
      const n = sideNormal(-travel, p.dx, p.dz);
      const d0 = streetEdge(e, -travel);
      let wide = 0;
      while (wide < 9 && ['verge', 'grass', 'yard'].includes(world.groundAt(p.x + n[0] * (d0 + wide + 0.1), p.z + n[1] * (d0 + wide + 0.1)).kind)) wide += 0.2;
      const beyond = world.groundAt(p.x + n[0] * (d0 + wide + 0.4), p.z + n[1] * (d0 + wide + 0.4)).kind;
      if (wide < 0.7 || wide >= 9 || beyond !== 'carriageway') continue;
      const at = { x: p.x + n[0] * (d0 + wide / 2), z: p.z + n[1] * (d0 + wide / 2), yaw: facing(n[0], n[1]) };
      if (out.some((q) => Math.hypot(q.x - at.x, q.z - at.z) < 24) || mastsNear(world, at.x, at.z, 24).length) continue;
      const ok = standsFree(world, ringOf(at, [-0.24, -0.24, 0.24, 0.24]), { tall: true, flat: 0.3 });
      if (ok) out.push({ ...at, y: ok.y, archetype: 'lamp_double', kind: 'lamp', id: `lamp:${e.way}:${Math.round(at.x)}:${Math.round(at.z)}` });
    }
  }
  return out;
});

// ---- queries --------------------------------------------------------------------------------------------------------------

const REACH = 12; // poles stand at most this far from the street line they belong to

function chainsNear(world, minX, minZ, maxX, maxZ) {
  const found = new Set();
  for (const s of world.query('segments', minX - REACH, minZ - REACH, maxX + REACH, maxZ + REACH)) {
    const c = chainsOf(world).ofEdge.get(s.edge.id);
    if (c) found.add(c);
  }
  return [...found].sort((a, b) => a.key - b.key);
}

const inside = (p, b) => p.x >= b.minX && p.x < b.maxX && p.z >= b.minZ && p.z < b.maxZ;

/** Poles, transformers and lamp columns whose foot lies in the box. */
export function polesIn(world, b) {
  const [x, z] = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
  const lamps = [...mastsNear(world, x, z, Math.hypot(b.maxX - x, b.maxZ - z)), ...medianLamps(world)];
  return [...chainsNear(world, b.minX, b.minZ, b.maxX, b.maxZ).flatMap((c) => polesOf(world, c)), ...lamps].filter((p) => inside(p, b));
}

/** Wires that start at a pole in the box: [{ kind, a, b, sag, pipe? }]. */
export function wiresIn(world, b) {
  return chainsNear(world, b.minX, b.minZ, b.maxX, b.maxZ).flatMap((c) => wiresOf(world, c)).filter((w) => inside(w.at, b));
}
