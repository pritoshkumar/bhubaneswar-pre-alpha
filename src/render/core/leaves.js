// Mip levels of leaf cards. Runs in the workers.
//
// Averaging alpha makes small levels thinner than the picture they stand for, and distant crowns would dissolve. In every level the
// alpha values are therefore bent so that the share of texels above one half stays the same as in the full picture.

/** cards: [{ size, rgba }], all of one size. Returns [{ size, data }] from the full size down to 1; data holds all cards one after another. */
export function leafLevels(cards) {
  const full = cards[0].size;
  if (cards.some((c) => c.size !== full)) throw new Error('leaf cards must have the same size');
  const out = [];
  for (let size = full; size >= 1; size >>= 1) out.push({ size, data: new Uint8Array(size * size * 4 * cards.length) });
  cards.forEach(({ rgba }, layer) => {
    out[0].data.set(rgba, layer * full * full * 4);
    const covered = share(rgba);
    let from = Float32Array.from(rgba);
    for (let k = 1; k < out.length; k++) {
      const { size, data } = out[k];
      const to = halve(from, size);
      const edge = edgeOf(to, covered);
      const at = layer * size * size * 4;
      for (let i = 0; i < to.length; i += 4) {
        for (let c = 0; c < 3; c++) data[at + i + c] = Math.round(to[i + c]);
        const a = to[i + 3];
        data[at + i + 3] = Math.round(a > edge ? 128.5 + ((a - edge) * 126.5) / (255 - edge) : (a * 128.5) / edge); // 0 and 255 stay what they are
      }
      from = to;
    }
  });
  return out;
}

/** Share of texels with an alpha above one half. */
export function share(rgba) {
  let n = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 127.5) n++;
  return (n * 4) / rgba.length;
}

/** Colours count by their alpha, so that the filling between the leaves does not bleed in. */
function halve(from, size) {
  const wide = size * 2;
  const to = new Float32Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const o = (j * size + i) * 4;
      let weight = 0;
      for (const s of [0, 4, wide * 4, wide * 4 + 4]) {
        const p = (j * 2 * wide + i * 2) * 4 + s;
        const w = from[p + 3] + 0.5;
        weight += w;
        for (let c = 0; c < 3; c++) to[o + c] += from[p + c] * w;
        to[o + 3] += from[p + 3] / 4;
      }
      for (let c = 0; c < 3; c++) to[o + c] /= weight;
    }
  }
  return to;
}

/** The alpha value that has to become one half, so that the wanted share of texels lies at or above it. */
function edgeOf(rgba, covered) {
  const alpha = [];
  for (let i = 3; i < rgba.length; i += 4) alpha.push(rgba[i]);
  alpha.sort((a, b) => b - a);
  const wanted = covered * alpha.length;
  let last = alpha[Math.max(1, Math.round(wanted)) - 1];
  // Equal values are lifted together or not at all, whichever comes closer.
  const above = alpha.indexOf(last);
  if (above > 0 && wanted - above < alpha.lastIndexOf(last) + 1 - wanted) last = alpha[above - 1];
  return Math.max(16, Math.min(254, last)); // a level in which hardly anything is left is not blown up to a full one
}
