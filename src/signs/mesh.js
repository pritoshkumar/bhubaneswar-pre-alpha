// Boards, posts and faces as MeshData. A placement stands in a local frame: x = reader's right, y = up, z = towards the reader.
import { MeshBuilder, cyl, trs, wall } from './deps.js';
import { STYLES } from './styles.js';
import { glyphTriangles } from './outline.js';
import { typeset } from './typeset.js';

const THICK = 0.04;
const POST_R = 0.035;
const LETTER = 0.004; // vector letters stand this far off the board, metres

const frame = (p, half = 0) => trs(p.center[0], p.center[1], p.center[2], Math.atan2(p.normal[0], p.normal[2]) + half);

/** Front plane of the board. Wall boards stand proud of the wall; painted signs sit almost on it. */
const depth = (p) => (p.post ? THICK / 2 : p.style === 'wall_painted' ? 0.008 : THICK);

/** Textured faces of all placements that share an atlas page. */
export function faceMesh(placements, manifest, page) {
  const mb = new MeshBuilder().use('sign');
  mb.texture = manifest.pages[page].texture;
  for (const p of placements) {
    const [u0, v0, u1, v1] = manifest.faces[p.design].uv;
    const [w, h, z] = [p.width / 2, p.height / 2, depth(p)];
    for (const half of p.twoSided ? [0, Math.PI] : [0]) {
      mb.at(frame(p, half), () => {
        const a = mb.vertex(-w, -h, z, 0, 0, 1, u0, v0);
        const b = mb.vertex(w, -h, z, 0, 0, 1, u1, v0);
        const c = mb.vertex(w, h, z, 0, 0, 1, u1, v1);
        const d = mb.vertex(-w, h, z, 0, 0, 1, u0, v1);
        mb.tri(a, b, c).tri(a, c, d);
      });
    }
  }
  return mb.build();
}

const postOffsets = (p) => (p.post ? [-1, 1].map((s) => s * (p.width / 2 - 0.12)) : []);

/** Board bodies and posts. */
export function hardwareMesh(placements) {
  const mb = new MeshBuilder();
  for (const p of placements) {
    if (p.style === 'wall_painted') continue;
    const stone = p.style === 'stone_carved';
    const [w, h, z] = [p.width / 2, p.height / 2, depth(p)];
    mb.at(frame(p), () => {
      mb.use(stone ? 'sandstone_plain' : 'metal_paint', stone ? [255, 255, 255] : STYLES[p.style].bg.map((v) => v * 0.8), 0.9);
      mb.box(-w, -h, z - THICK, w, h, z, p.twoSided ? ['south', 'north'] : p.post ? ['south'] : ['south', 'north']);
      mb.use(stone ? 'sandstone_plain' : 'metal_paint', stone ? [255, 255, 255] : [118, 122, 124], 0.9);
      for (const x of postOffsets(p)) mb.cylinder(x, z - THICK - POST_R, POST_R, p.post.y - p.center[1] - 0.1, h, 6);
    });
  }
  return mb.build();
}

/** Letters as real geometry on a plain board. Needs no texture; for a close hero board or before the atlas is wired up. */
export function vectorMesh(font, design, p, tolerance = 6) {
  const { fg, fg2, bg } = STYLES[design.style];
  const layout = typeset(font, design);
  const mb = new MeshBuilder();
  const s = p.height;
  for (const half of p.twoSided ? [0, Math.PI] : [0]) {
    mb.at(frame(p, half), () => {
      const z = depth(p);
      mb.use('metal_paint', bg);
      mb.quad([-p.width / 2, -s / 2, z], [p.width / 2, -s / 2, z], [p.width / 2, s / 2, z], [-p.width / 2, s / 2, z]);
      for (const l of layout.lines) {
        mb.use('metal_paint', l.lang === 'or' ? fg : fg2);
        for (const g of l.glyphs) {
          if (g.hidden) continue;
          const t = glyphTriangles(font, g.g, tolerance);
          const at = ([x, y]) => [(l.x + (x + g.x) * l.scale - layout.aspect / 2) * s, (l.y + (y + g.y) * l.scale - 0.5) * s];
          const ids = t.points.map((q) => {
            const [x, y] = at(q);
            return mb.vertex(x, y, z + LETTER, 0, 0, 1, x, y);
          });
          for (let i = 0; i < t.indices.length; i += 3) mb.tri(ids[t.indices[i]], ids[t.indices[i + 1]], ids[t.indices[i + 2]]);
        }
      }
    });
  }
  return mb.build();
}

/** Posts, and boards that hang low enough to walk into. Wall boards are thinner than a hand and stay without collider. */
export function placementColliders(p) {
  if (!p.post) return [];
  const [nx, , nz] = p.normal;
  const back = depth(p) - THICK - POST_R;
  const along = (x, z) => [p.center[0] + nz * x + nx * z, p.center[2] - nx * x + nz * z];
  const tag = `sign:${p.id}`;
  const top = p.center[1] + p.height / 2;
  const out = postOffsets(p).map((x) => cyl(...along(x, back), POST_R, p.post.y - 0.1, top, tag));
  if (p.center[1] - p.height / 2 - p.post.y < 2.1) out.push(wall(along(-p.width / 2, 0), along(p.width / 2, 0), THICK / 2, p.center[1] - p.height / 2, top, tag));
  return out;
}
