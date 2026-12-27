// Where names go on the map. Works in "map pixels" (world metres times the current scale), so moving the map does not
// move a name; only zooming places them again. The most important names are placed first and nothing ever overlaps.
//
// Odia is always set as whole words on a straight line: cutting it into letters to bend it would break its conjuncts.
import { cutLine, makeLine } from '../turns.js';

/** Oriented box: middle, width, height, angle in radians. */
export function makeBox(x, y, w, h, angle = 0) {
  return { x, y, hw: w / 2, hh: h / 2, ux: Math.cos(angle), uy: Math.sin(angle), r: Math.hypot(w, h) / 2 };
}

/** Separating-axis test for two oriented boxes, with `gap` pixels kept between them. */
export function touch(a, b, gap = 0) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) > a.r + b.r + gap) return false;
  for (const [p, q] of [[a, b], [b, a]]) {
    for (const [nx, ny, half] of [[p.ux, p.uy, p.hw], [-p.uy, p.ux, p.hh]]) {
      const reach = q.hw * Math.abs(q.ux * nx + q.uy * ny) + q.hh * Math.abs(-q.uy * nx + q.ux * ny);
      if (Math.abs(dx * nx + dy * ny) >= half + reach + gap) return false;
    }
  }
  return true;
}

/** The boxes already on the map, in a grid so that a test looks at the neighbours only. */
export class Board {
  constructor(cell = 90) {
    this.cell = cell;
    this.cells = new Map();
    this.boxes = [];
  }

  keys(b, gap = 0) {
    const out = [];
    const r = b.r + gap;
    for (let i = Math.floor((b.x - r) / this.cell); i <= Math.floor((b.x + r) / this.cell); i++) {
      for (let j = Math.floor((b.y - r) / this.cell); j <= Math.floor((b.y + r) / this.cell); j++) out.push(`${i},${j}`);
    }
    return out;
  }

  free(b, gap = 3) {
    return !this.keys(b, gap).some((k) => this.cells.get(k)?.some((o) => touch(o, b, gap)));
  }

  add(b) {
    this.boxes.push(b);
    for (const k of this.keys(b)) {
      if (!this.cells.has(k)) this.cells.set(k, []);
      this.cells.get(k).push(b);
    }
  }
}

const GAP = 0.55; // space between the English and the Odia name on one line, in letter heights

/** Runs of a one-line label with their widths. measure(text, { size, odia }) returns pixels. */
function lineRuns(en, or, size, weight, measure) {
  const runs = [{ text: en, odia: false, width: measure(en, { size, odia: false, weight }) }];
  if (or) runs.push({ text: or, odia: true, width: measure(or, { size, odia: true, weight }) });
  return { runs, width: runs.reduce((w, r) => w + r.width, 0) + (runs.length - 1) * GAP * size };
}

/**
 * Name of a point or area, on up to three rows. spot = { x, y, en, or, size, places } in map pixels, where places is a list
 * of [dx, dy, ax, ay]: an offset, and which part of the block sits there (-1 left/top, 0 middle, 1 right/bottom).
 * Returns a label or null.
 */
export function placeSpot(board, spot, measure) {
  const { size } = spot;
  const { rows, w, h, height } = blockSize(spot, measure);
  for (const [dx, dy, ax, ay] of spot.places) {
    const x = spot.x + dx - (ax * w) / 2;
    const y = spot.y + dy - (ay * h) / 2;
    const box = makeBox(x, y, w, h);
    if (!board.free(box, spot.gap ?? 3)) continue;
    board.add(box);
    return { ...spot, box, rows: rows.map((r, i) => ({ x, y: y - h / 2 + height * (i + 0.5), angle: 0, width: r.width, runs: [r] })) };
  }
  return null;
}

/** Rows of a name and the room they need: { rows, w, h, height } in pixels. */
export function blockSize({ en, or, size, weight, wrapAt = Infinity }, measure) {
  const rows = [...wrap(en, size, weight, wrapAt, measure).map((text) => ({ text, odia: false })), ...(or ? [{ text: or, odia: true }] : [])];
  for (const r of rows) r.width = measure(r.text, { size, odia: r.odia, weight });
  const height = size * 1.22;
  return { rows, height, w: Math.max(...rows.map((r) => r.width)), h: rows.length * height };
}

/** Breaks an English name at a space when it is wider than `most`. */
function wrap(text, size, weight, most, measure) {
  if (measure(text, { size, odia: false, weight }) <= most || !text.includes(' ')) return [text];
  const words = text.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const w = Math.max(...pair.map((t) => measure(t, { size, odia: false, weight })));
    if (!best || w < best.w) best = { w, pair };
  }
  return best.pair;
}

/**
 * Names along streets. chains = [{ en, or, pts }] in world metres, most important first; `every` = pixels between two
 * labels of the same street. A name is set only where the street is straight enough to carry it.
 */
export function placeStreets(board, chains, { scale, size, weight, measure, every = 420, bow = 0.24 }) {
  const out = [];
  const same = new Map(); // name -> middles of its labels
  for (const c of chains) {
    const line = makeLine(c.pts.map(([x, z]) => [x * scale, z * scale]));
    const both = lineRuns(c.en, c.or, size, weight, measure);
    const options = c.or ? [both, lineRuns(c.en, null, size, weight, measure)] : [both];
    const taken = same.get(c.en) ?? [];
    same.set(c.en, taken);
    for (const s of middles(line.length, options[0].width)) {
      for (const o of options) {
        const label = tryStreet(board, line, s, o, size, bow, taken, every);
        if (!label) continue;
        taken.push([label.x, label.y]);
        out.push({ kind: 'street', en: c.en, or: o.runs[1]?.text ?? null, size, weight, box: label.box, rows: [label] });
        break;
      }
    }
  }
  return out;
}

/** Distances to try along a line of this length: the middle first, then outwards. */
function middles(length, width) {
  const step = Math.max(12, width / 3);
  const out = [length / 2];
  for (let d = step; d < length / 2; d += step) out.push(length / 2 - d, length / 2 + d);
  return out;
}

function tryStreet(board, line, s, option, size, bow, taken, every) {
  const half = option.width / 2 + size * 0.4;
  if (s - half < 0 || s + half > line.length) return null;
  const part = cutLine(line, s - half, s + half);
  const [a, b] = [part[0], part[part.length - 1]];
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (chord < half * 1.94) return null;
  const nx = -(b[1] - a[1]) / chord;
  const ny = (b[0] - a[0]) / chord;
  const off = part.map((p) => (p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
  const [lo, hi] = [Math.min(...off), Math.max(...off)];
  if (hi - lo > size * bow * 2) return null;
  // The middle of the street's bow, not of the chord, so that the letters stay on the street.
  const x = (a[0] + b[0]) / 2 + (nx * (lo + hi)) / 2;
  const y = (a[1] + b[1]) / 2 + (ny * (lo + hi)) / 2;
  if (taken.some((t) => Math.hypot(t[0] - x, t[1] - y) < every)) return null;
  let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (angle > Math.PI / 2 || angle <= -Math.PI / 2) angle += angle > 0 ? -Math.PI : Math.PI;
  const box = makeBox(x, y, option.width, size * 1.25, angle);
  if (!board.free(box, 4)) return null;
  board.add(box);
  return { x, y, angle, width: option.width, gap: GAP * size, runs: option.runs, box };
}

/** Joins edges of the same name into long lines: at every node the straightest continuation wins. */
export function chainStreets(edges, nameOf) {
  const groups = new Map();
  for (const e of edges) {
    const n = nameOf(e);
    if (!n) continue;
    if (!groups.has(n.en)) groups.set(n.en, { ...n, edges: [] });
    const g = groups.get(n.en);
    g.or ??= n.or;
    g.edges.push(e);
  }
  const out = [];
  for (const g of groups.values()) {
    const left = new Set(g.edges);
    for (const first of g.edges) {
      if (!left.delete(first)) continue;
      let pts = [...first.pts];
      for (const atEnd of [true, false]) {
        let node = atEnd ? first.b : first.a;
        for (;;) {
          const [p, q] = atEnd ? [pts[pts.length - 2], pts[pts.length - 1]] : [pts[1], pts[0]];
          let best = null;
          for (const e of left) {
            if (e.a !== node && e.b !== node) continue;
            const line = e.a === node ? e.pts : [...e.pts].reverse();
            const straight = cosine(p, q, line[0], line[1]);
            if (straight > 0.7 && (!best || straight > best.straight)) best = { e, line, straight };
          }
          if (!best) break;
          left.delete(best.e);
          node = best.e.a === node ? best.e.b : best.e.a;
          pts = atEnd ? [...pts, ...best.line.slice(1)] : [...best.line.slice(1).reverse(), ...pts];
        }
      }
      out.push({ en: g.en, or: g.or ?? null, cls: first.cls, pts });
    }
  }
  return out;
}

function cosine(p, q, r, s) {
  const [ax, az, bx, bz] = [q[0] - p[0], q[1] - p[1], s[0] - r[0], s[1] - r[1]];
  return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
}

/** Middle of the largest circle that fits into an area with holes: the calmest place for its name. */
export function roomiest(outer, holes, contains, edgeDistance, box, rounds = 4) {
  let best = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2, d: -Infinity };
  let step = Math.max(box.maxX - box.minX, box.maxZ - box.minZ) / 14;
  let area = box;
  for (let k = 0; k < rounds; k++) {
    for (let x = area.minX + step / 2; x < area.maxX; x += step) {
      for (let z = area.minZ + step / 2; z < area.maxZ; z += step) {
        if (!contains(x, z)) continue;
        const d = Math.min(...[outer, ...holes].map((r) => edgeDistance(r, x, z)));
        if (d > best.d) best = { x, z, d };
      }
    }
    area = { minX: best.x - step, maxX: best.x + step, minZ: best.z - step, maxZ: best.z + step };
    step /= 4;
  }
  return best;
}
