// Fits the lines of a design onto its board and measures the result. Units: board heights (board = aspect x 1, origin
// bottom left, y up), so one layout serves every size of the same board.
import { flatten, windingArea } from './outline.js';
import { shape, textProblems } from './shape.js';

const MARGIN = 0.1; // clear edge, share of board height
const GAP = 0.07; // between lines
const ODIA_SHARE = 2.4; // height of an Odia line relative to an English line

/** Reported state directive for shops, 6 Aug 2025: Odia on at least 60 % of the signboard. See WORKER_HANDOFF.md. */
export const MIN_ODIA_SHARE = 0.6;

const BODY = { or: 'କ', en: 'x' }; // letters whose height counts as "letter body": ka, and the Latin x-height

function inkBox(font, glyphs) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { g, x, y, hidden } of glyphs) {
    if (hidden) continue;
    for (const r of flatten(font.contours(g), 4)) {
      for (const p of r) {
        box[0] = Math.min(box[0], p[0] + x);
        box[1] = Math.min(box[1], p[1] + y);
        box[2] = Math.max(box[2], p[0] + x);
        box[3] = Math.max(box[3], p[1] + y);
      }
    }
  }
  return box;
}

/** -> { aspect, lines: [{ text, lang, scale, x, y, glyphs, ink, body }], odiaShare } ; scale = board heights per font unit. */
export function typeset(font, design) {
  const { aspect } = design;
  const lines = design.lines.map((l) => {
    const bad = textProblems(font, l.text);
    if (bad.length) throw new Error(`"${l.text}" cannot go on a sign: ${bad.join(', ')}`);
    const { glyphs } = shape(font, l.text);
    if (glyphs.some((g) => g.g === 0)) throw new Error(`"${l.text}": missing glyph`);
    const [, y0, , y1] = inkBox(font, shape(font, BODY[l.lang]).glyphs);
    return { ...l, glyphs, box: inkBox(font, glyphs), bodyUnits: y1 - y0, weight: l.lang === 'or' ? ODIA_SHARE : 1 };
  });
  const room = 1 - 2 * MARGIN - GAP * (lines.length - 1);
  const total = lines.reduce((s, l) => s + l.weight, 0);
  for (const l of lines) {
    l.scale = Math.min((room * l.weight) / total / (l.box[3] - l.box[1]), (aspect - 2 * MARGIN) / (l.box[2] - l.box[0]));
    l.height = l.scale * (l.box[3] - l.box[1]);
  }
  if (design.kind === 'fascia') {
    // Shrink the English line until Odia has its share; 0.02 spare so that rounding cannot undo it.
    const area = (lang) => lines.filter((l) => l.lang === lang).reduce((s, l) => s + l.scale ** 2 * (l.box[2] - l.box[0]) * (l.box[3] - l.box[1]), 0);
    const most = area('or') * (1 / (MIN_ODIA_SHARE + 0.02) - 1);
    const k = Math.min(1, Math.sqrt(most / area('en')));
    for (const l of lines) if (l.lang === 'en') [l.scale, l.height] = [l.scale * k, l.height * k];
  }
  let top = 1 - (1 - lines.reduce((s, l) => s + l.height, 0) - GAP * (lines.length - 1)) / 2;
  const out = lines.map((l) => {
    const y = top - l.box[3] * l.scale;
    top -= l.height + GAP;
    const x = aspect / 2 - ((l.box[0] + l.box[2]) / 2) * l.scale;
    const ink = [x + l.box[0] * l.scale, y + l.box[1] * l.scale, x + l.box[2] * l.scale, y + l.box[3] * l.scale];
    return { text: l.text, lang: l.lang, scale: l.scale, x, y, glyphs: l.glyphs, ink, body: l.bodyUnits * l.scale };
  });
  const area = (lang) => out.filter((l) => l.lang === lang).reduce((s, l) => s + (l.ink[2] - l.ink[0]) * (l.ink[3] - l.ink[1]), 0);
  const all = area('or') + area('en');
  return { aspect, lines: out, odiaShare: all ? area('or') / all : 0 };
}

/** Closed outlines of a typeset line in board units, for the rasteriser. */
export function lineRings(font, line, tolerance) {
  return line.glyphs.filter((g) => !g.hidden).flatMap(({ g, x, y }) =>
    flatten(font.contours(g), tolerance).filter((r) => windingArea(r) !== 0).map((r) => r.map((p) => [line.x + (p[0] + x) * line.scale, line.y + (p[1] + y) * line.scale])));
}
