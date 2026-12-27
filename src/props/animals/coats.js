// Colours, sizes and solid radii of the animals. Coats follow the breed descriptors in docs/references/props.md: cattle mostly white, some grey,
// brown or black; village dogs fawn, pied, seldom black; goats mostly black.
const WHITE = [255, 255, 255];
const plain = (rgb, weight) => [{ coat: rgb, patch: rgb }, weight];
const pied = (coat, patch, weight) => [{ coat, patch }, weight];

const CATTLE = [
  plain(WHITE, 5), plain([204, 203, 204], 2.2), plain([228, 208, 184], 1.2), plain([186, 152, 124], 1.6), plain([142, 104, 80], 1.2), plain([84, 78, 74], 0.9),
  pied(WHITE, [150, 112, 88], 1), pied(WHITE, [80, 74, 72], 0.8),
];
const DOG = [
  pied([206, 176, 142], [246, 240, 232], 4), pied([178, 142, 108], [214, 188, 158], 2), pied([232, 214, 190], [250, 246, 240], 1.6), pied([98, 88, 82], [232, 224, 214], 1.2),
  pied([246, 242, 234], [188, 152, 116], 1.2), plain([76, 70, 68], 0.6),
];
const GOAT = [plain([70, 66, 64], 5), plain([132, 98, 76], 1.6), plain([240, 234, 224], 1), pied([72, 68, 66], [236, 230, 220], 1.4)];

/** scale: [smallest, largest]; r: solid radius; coats: [[{ coat, patch }, weight], ...] */
export const LOOKS = Object.freeze({
  cow: { scale: [0.93, 1.07], r: 0.55, coats: CATTLE },
  bull: { scale: [0.95, 1.06], r: 0.6, coats: [plain(WHITE, 5), plain([206, 205, 206], 3), plain([186, 152, 124], 1), plain([96, 90, 88], 0.7)] },
  calf: { scale: [0.88, 1.12], r: 0.36, coats: [plain([232, 214, 190], 2), plain(WHITE, 2), plain([178, 140, 110], 2), plain([110, 92, 82], 0.8)] },
  cow_lying: { scale: [0.93, 1.07], r: 0.62, coats: CATTLE },
  dog: { scale: [0.9, 1.06], r: 0.26, coats: DOG },
  dog_asleep: { scale: [0.9, 1.06], r: 0.32, coats: DOG },
  dog_curled: { scale: [0.9, 1.06], r: 0.28, coats: DOG },
  goat: { scale: [0.86, 1.08], r: 0.28, coats: GOAT },
  crow: { scale: [0.94, 1.05], r: 0.05 },
  pigeon: { scale: [0.95, 1.05], r: 0.05 },
  myna: { scale: [0.95, 1.05], r: 0.05 },
  egret: { scale: [0.94, 1.06], r: 0.1 },
  duck: { scale: [0.95, 1.05], r: 0.1 },
});

/** { scale, tints } of one animal, the same for the same dice. */
export function lookOf(body, rng) {
  const { scale, coats } = LOOKS[body];
  const size = rng.range(...scale);
  if (!coats) return { scale: size, tints: [] };
  const { coat, patch } = rng.weighted(coats);
  const tone = rng.range(0.93, 1.03);
  const shade = (rgb) => rgb.map((v) => Math.min(255, Math.round(v * tone)));
  return { scale: size, tints: [shade(coat), shade(patch)] };
}
