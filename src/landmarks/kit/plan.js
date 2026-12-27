// Kalinga plan geometry. A wall is broken into vertical projections (pagas): raha in the middle, kanika at the corner,
// anuratha between them. The number of projections per side is the "ratha" count.

/** Boundaries between pagas, outermost first, as fractions of the corner half width. */
const SPLITS = { 1: [], 3: [0.42], 5: [0.64, 0.3], 7: [0.74, 0.5, 0.24] };

/**
 * Plan ring, counter-clockwise from above, with per-point occlusion and per-segment side index.
 * hx, hz: half sizes measured at the raha face. step: how far each paga stands proud of the next one out.
 * groove: width of the chase between pagas (0 = none). off: moulding offset, applied to every face.
 * Sides: 0 = +z, 1 = +x, 2 = -z, 3 = -x.
 */
export const rathaRing = ({ hx, hz, ratha, step, groove, off }) => ringWithChases({ hx, hz, ratha, step, groove, off });

/**
 * rathaRing for the spire, where the chases between the pagas are deep, dark and unbroken: chase = their depth, chaseAo =
 * light left at the bottom. Mouldings (off) then stop at the chase instead of running through it. Internal to the kit.
 */
export function ringWithChases({ hx, hz, ratha = 5, step = 0, groove = 0, off = 0, chase, chaseAo = 0.5 }) {
  const cuts = SPLITS[ratha];
  if (!cuts) throw new Error(`ratha must be 1, 3, 5 or 7, got ${ratha}`);
  const levels = cuts.length;
  const lat = groove ? Math.max(-0.3 * groove, Math.min(0.3 * groove, off)) : off;
  const corner = [hx - levels * step, hz - levels * step];
  const pts = [];
  const ao = [];
  const side = [];
  for (let s = 0; s < 4; s++) {
    const c = corner[s % 2];
    const face = s % 2 ? hx : hz;
    const left = [];
    cuts.forEach((cut, i) => {
      const w = cut * c;
      const outer = face - (levels - i) * step + off;
      const inner = outer + step;
      const floor = chase === undefined ? outer - groove : outer - off - chase;
      if (groove) {
        left.push([-(w + groove) + lat, outer, 1], [-(w + groove) + lat, floor, chaseAo], [-w - lat, floor, chaseAo], [-w - lat, inner, 1]);
      } else {
        left.push([-w - off, outer, 0.8], [-w - off, inner, 1]);
      }
    });
    const right = left.map(([t, d, a]) => [-t, d, a]).reverse();
    for (const [t, d, a] of [[-c - off, face - levels * step + off, 1], ...left, ...right]) {
      pts.push([[t, d], [d, -t], [-t, -d], [-d, t]][s]);
      ao.push(a);
      side.push(s);
    }
  }
  return { pts, ao, side };
}

/** Every paga of the plan: { side, kind, t: centre along the side, w: half width, d: distance of its face }. */
export function pagas({ hx, hz, ratha = 5, step = 0, groove = 0 }) {
  const cuts = SPLITS[ratha];
  const levels = cuts.length;
  const out = [];
  for (let side = 0; side < 4; side++) {
    const c = (side % 2 ? hz : hx) - levels * step;
    const face = side % 2 ? hx : hz;
    for (let k = 0; k <= levels; k++) {
      const hi = k === 0 ? c : cuts[k - 1] * c;
      const d = face - (levels - k) * step;
      if (k === levels) {
        out.push({ side, kind: 'raha', t: 0, w: levels ? hi : c, d });
        continue;
      }
      const lo = cuts[k] * c + groove;
      const kind = k === 0 ? 'kanika' : 'anuratha';
      for (const sign of [-1, 1]) out.push({ side, kind, t: (sign * (lo + hi)) / 2, w: (hi - lo) / 2, d });
    }
  }
  return out;
}

/** Mitred outward offset of a simple counter-clockwise ring (negative d goes inward). For platforms, not for deep insets. */
export function offsetRing(ring, d) {
  const n = ring.length;
  const normal = (i) => {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  return ring.map((p, i) => {
    const m = normal((i + n - 1) % n);
    const q = normal(i);
    const k = d / Math.max(0.35, 1 + m[0] * q[0] + m[1] * q[1]);
    return [p[0] + (m[0] + q[0]) * k, p[1] + (m[1] + q[1]) * k];
  });
}
