// The painted om over the main gate of Lingaraj: letter geometry on the plaster itself, without a board.
// Existence observed (ledger F-LING-012); letter form, colour, size and place are modelled.
import { MeshBuilder, trs } from './deps.js';
import { OM } from './catalog.js';
import { glyphTriangles } from './outline.js';
import { shape } from './shape.js';

const PAINT = [184, 44, 22]; // yellowish red, modelled
const FILL = 0.88; // share of the slot height
const PROUD = 0.003; // metres off the slot surface

/** Bake time: triangles of the word, centred on its ink, one unit high, y up. -> { text, aspect, points: [x, y, ...], indices } */
export function emblemShape(font, text = OM.or) {
  const points = [];
  const indices = [];
  for (const { g, x, y, hidden } of shape(font, text).glyphs) {
    if (hidden) continue;
    const t = glyphTriangles(font, g, 2);
    indices.push(...t.indices.map((i) => i + points.length));
    points.push(...t.points.map((p) => [p[0] + x, p[1] + y]));
  }
  const [x0, x1] = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];
  const size = y1 - y0;
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return { text, aspect: round((x1 - x0) / size), points: points.flatMap(([x, y]) => [round((x - (x0 + x1) / 2) / size), round((y - (y0 + y1) / 2) / size)]), indices };
}

/** One emblem per gate slot { id, center, normal, width, height }. */
export function emblemsFor(slots, form) {
  return slots.map((s) => {
    const l = Math.hypot(s.normal[0], s.normal[2]);
    const height = Math.min(s.height * FILL, (s.width * FILL) / form.aspect);
    return {
      id: `emblem:${s.id}`, design: 'emblem/om', kind: 'emblem', center: s.center, normal: [s.normal[0] / l, 0, s.normal[2] / l], width: height * form.aspect, height,
      src: { text: 'cited', place: 'modelled', basis: ['F-LING-012'], evidence: 'existence observed, design modelled' },
    };
  });
}

export function emblemMesh(emblems, form) {
  const mb = new MeshBuilder().use('plaster_paint', PAINT);
  for (const e of emblems) {
    mb.at(trs(...e.center, Math.atan2(e.normal[0], e.normal[2])), () => {
      const ids = [];
      for (let i = 0; i < form.points.length; i += 2) {
        const [x, y] = [form.points[i] * e.height, form.points[i + 1] * e.height];
        ids.push(mb.vertex(x, y, PROUD, 0, 0, 1, x, y));
      }
      for (let i = 0; i < form.indices.length; i += 3) mb.tri(...form.indices.slice(i, i + 3).map((k) => ids[k]));
    });
  }
  return mb.build();
}
