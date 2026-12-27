// The mastaka: what sits on top of a Kalinga tower or hall.
const TAU = Math.PI * 2;

/** Total height of crown() for a given radius, without staff and flag. */
export const crownHeight = (radius) => 2.1 * radius;
export const bellCrownHeight = (radius) => 2.2 * radius;

const round = (r, seg, ribs, depth) => {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU;
    const k = ribs ? r * (1 - depth * (0.5 + 0.5 * Math.cos(a * ribs))) : r;
    pts.push([Math.cos(a) * k, -Math.sin(a) * k]);
  }
  return pts;
};

/** Ribbed cushion (amalaka) around the vertical axis. profile: [[r, y], ...]. */
export function ribbed(b, profile, { ribs, perRib = 2, depth = 0.08 }) {
  b.loft(profile.map(([r, y]) => ({ ring: round(r, ribs * perRib, ribs, depth), y })), { crease: 1.3 });
}

const scaled = (r, profile) => profile.map(([x, y]) => [x * r, y * r]);

function pot(b, r, y, seg, detail) {
  const p = detail === 2 ? [[0.2, 0], [0.32, 0.25], [0.1, 0.5], [0, 0.74]]
    : [[0.2, 0], [0.15, 0.06], [0.29, 0.15], [0.34, 0.28], [0.27, 0.42], [0.12, 0.5], [0.18, 0.56], [0.06, 0.64], [0, 0.74]];
  b.lathe(0, 0, scaled(r, p).map(([x, h]) => [x, y + h]), seg);
}

/** Staff and pennant. The cloth is original and plain; no emblem is claimed. */
function pennant(b, y, h, keep) {
  b.use('brass').cylinder(0, 0, 0.035 * h, y, y + h, 6);
  b.use('cloth', [196, 60, 34]);
  const a = [0.03 * h, y + 0.95 * h, 0];
  const c = [0.03 * h, y + 0.55 * h, 0];
  const t = [0.8 * h, y + 0.68 * h, 0.12 * h];
  b.face(c, t, a);
  b.face(a, t, c);
  keep();
}

/** beki (neck), amalaka, khapuri, kalasa and optionally a pennant. Base at y = 0. stone() restores the stone material. */
export function addCrown(b, { radius: r, detail, flag, stone, ribs = 32 }) {
  const seg = [32, 14, 8][detail];
  b.lathe(0, 0, scaled(r, [[0.62, 0], [0.56, 0.08], [0.56, 0.34]]), seg);
  const cushion = detail === 2 ? [[0.56, 0.32], [1, 0.48], [1, 0.76], [0.5, 0.95]]
    : [[0.55, 0.31], [0.86, 0.35], [0.98, 0.47], [1, 0.62], [0.97, 0.77], [0.84, 0.9], [0.5, 0.95]];
  if (detail === 0) ribbed(b, scaled(r, cushion), { ribs, perRib: 4 });
  else b.lathe(0, 0, scaled(r, cushion.map(([x, y]) => [x * 0.96, y])), seg);
  const lidP = detail === 2 ? [[0.5, 0.95], [0.72, 1], [0.2, 1.36]] : [[0.5, 0.95], [0.72, 0.99], [0.7, 1.08], [0.58, 1.2], [0.36, 1.31], [0.2, 1.36]];
  b.lathe(0, 0, scaled(r, lidP), seg);
  pot(b, r, 1.36 * r, detail === 0 ? 16 : 6, detail);
  if (flag) pennant(b, 2.06 * r, flag === true ? 0.9 * r : flag, stone);
}

/** Bell (ghanta) with a smaller crown on it: the usual top of a pidha hall. */
export function addBellCrown(b, { radius: r, detail, flag, stone }) {
  const bell = detail === 2 ? [[1.25, 0], [1.2, 0.2], [0.5, 0.9]] : [[1.2, 0], [1.3, 0.05], [1.28, 0.17], [1.12, 0.38], [0.86, 0.62], [0.6, 0.8], [0.42, 0.9]];
  if (detail === 0) ribbed(b, scaled(r, bell), { ribs: 24, perRib: 4, depth: 0.05 });
  else b.lathe(0, 0, scaled(r, bell), [0, 14, 8][detail]);
  b.at([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.9 * r, 0, 1], () => addCrown(b, { radius: (1.3 / 2.1) * r, detail, flag, stone, ribs: 24 }));
}

/** Pot finial alone (Mukteswar hall, Rajarani hall). */
export function addKalasa(b, { radius: r, detail }) {
  const seg = [20, 10, 6][detail];
  b.lathe(0, 0, scaled(r, [[1.1, 0], [1.1, 0.16], [0.8, 0.3], [0.3, 0.42]]), seg);
  b.at([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.42 * r, 0, 1], () => pot(b, 1.6 * r, 0, seg, detail));
}
export const kalasaHeight = (radius) => (0.42 + 0.74 * 1.6) * radius;
