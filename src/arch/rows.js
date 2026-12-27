// A traced outline shows one roof where several houses stand wall to wall. This cuts such outlines into plots of a believable width and depth,
// each of them a building record of its own: seed, storeys, style. MODELLED, like the heights it varies.
import { Rng, hash32 } from '../shared/rng.js';
import { edgeFrame } from './details/index.js';
import { PLOTS } from './style.js';

// One owner, one design: these stay whole however long they are.
const WHOLE = new Set(['apartment', 'hotel', 'school', 'hospital', 'office', 'temple', 'matha', 'shed', 'wall_court']);

/** What the house next door may be instead of the style the data gives the whole outline. */
const MIX = {
  plaster_modern: [['plaster_modern', 8], ['plaster_old', 2], ['rcc_unfinished', 1]],
  plaster_old: [['plaster_old', 7], ['plaster_modern', 3], ['laterite_old', 1]],
  laterite_old: [['laterite_old', 5], ['plaster_old', 5]],
  rcc_unfinished: [['rcc_unfinished', 3], ['plaster_modern', 6], ['plaster_old', 1]],
};

/** Houses of one outline; core = 1 in the oldest lanes, 0 far from them. */
export function housesOf(b, core) {
  if (WHOLE.has(b.use) || b.style === 'apartment' || b.style === 'shed' || b.holes.length || b.heightSrc === 'mapped') return [b];
  const r = new Rng(hash32(b.seed, 'row'));
  const size = PLOTS[r.chance(core) ? 'old' : 'modern'];
  const long = b.ring.map((_, i) => edgeFrame(b.ring, i)).reduce((m, e) => (e.len > m.len ? e : m));
  const front = b.fronts.find((f) => f.main);
  const { u, n } = front ? edgeFrame(b.ring, front.i) : long;
  const rows = slice({ ring: b.ring, from: b.ring.map((_, i) => i) }, u, size.wide, r, 0.9);
  const parts = rows.flatMap((q) => slice(q, n, size.deep, r, 0.6));
  return parts.length > 1 ? record(b, parts) : [b];
}

/** Cut a part across `axis` into pieces of [lo, hi] metres, where it is long enough for two. */
function slice(part, axis, [lo, hi], r, chance) {
  const v = part.ring.map((p) => p[0] * axis[0] + p[1] * axis[1]);
  const min = Math.min(...v);
  const span = Math.max(...v) - min;
  if (span < lo + hi || !r.chance(chance)) return [part];
  const share = Array.from({ length: Math.max(2, Math.round(span / r.range(lo, hi))) }, () => r.range(0.78, 1.22));
  const unit = span / share.reduce((a, w) => a + w, 0);
  const out = [];
  let rest = part;
  let at = min;
  for (const w of share.slice(0, -1)) {
    at += w * unit;
    // Where the outline is too crooked for a clean cut, two plots stay together.
    const cut = divide(rest, axis, at) ?? divide(rest, axis, at + 0.7) ?? divide(rest, axis, at - 0.7);
    if (cut) [out[out.length], rest] = cut;
  }
  return [...out, rest];
}

/** Both sides of the line axis * p = t: [below, above]; null unless it crosses the outline exactly twice, away from its corners. */
function divide({ ring, from }, axis, t) {
  const n = ring.length;
  const g = ring.map((p) => p[0] * axis[0] + p[1] * axis[1] - t);
  if (g.some((v) => Math.abs(v) < 0.3)) return null;
  const cross = g.flatMap((v, i) => (v < 0 !== g[(i + 1) % n] < 0 ? [i] : []));
  if (cross.length !== 2) return null;
  const point = (i) => {
    const [a, b, k] = [ring[i], ring[(i + 1) % n], g[i] / (g[i] - g[(i + 1) % n])];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const walk = (i, j) => {
    const side = { ring: [point(i)], from: [from[i]] };
    for (let k = (i + 1) % n; ; k = (k + 1) % n) {
      side.ring.push(ring[k]);
      side.from.push(from[k]);
      if (k === j) break;
    }
    side.ring.push(point(j));
    side.from.push(-1); // the wall between the two houses
    return side;
  };
  const [i, j] = cross;
  const sides = [walk(i, j), walk(j, i)];
  return g[(i + 1) % n] < 0 ? sides : sides.reverse();
}

function record(b, parts) {
  const area = parts.map(({ ring }) => Math.abs(ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)) / 2);
  const widest = area.indexOf(Math.max(...area));
  return parts.map(({ ring, from }, k) => {
    const seed = hash32(b.seed, 'plot', k);
    const r = new Rng(seed);
    const fronts = from.flatMap((i, j) => {
      const f = b.fronts.find((v) => v.i === i);
      return f ? [{ ...f, i: j, len: edgeFrame(ring, j).len }] : [];
    });
    if (fronts.length && !fronts.some((f) => f.main)) fronts.reduce((m, f) => (f.len > m.len ? f : m)).main = true;
    // The largest keeps what the data says, so the outline as a whole keeps its height.
    const step = k === widest ? 0 : r.weighted([[0, 6], [-1, 3], [1, b.levels < 3 ? 1.5 : 0]]);
    const levels = Math.max(1, b.levels + step);
    return {
      ...b, ring, fronts, seed, levels, part: k, from, // from: number of the edge of the traced outline that each edge lies on, -1 for cuts
      height: b.height + (levels - b.levels) * 3.05,
      raised: step > 0,
      party: from.flatMap((i, j) => (i < 0 || b.party.includes(i) ? [j] : [])),
      style: k === widest ? b.style : MIX[b.style] ? r.weighted(MIX[b.style]) : b.style,
      use: fronts.some((f) => f.main) ? b.use : 'house',
    };
  });
}
