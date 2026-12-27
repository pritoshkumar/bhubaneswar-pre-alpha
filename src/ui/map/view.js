// Pan and zoom of the map. A view is a plain object { cx, cz, scale, width, height }: the world point in the middle of the
// drawing and the pixels per metre. North is always up (z grows to the south, like y on a screen).

export const MAX_SCALE = 9; // pixels per metre

export const toScreen = (v, x, z) => [(x - v.cx) * v.scale + v.width / 2, (z - v.cz) * v.scale + v.height / 2];
export const toWorld = (v, px, py) => [(px - v.width / 2) / v.scale + v.cx, (py - v.height / 2) / v.scale + v.cz];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Scale at which the whole box fits; inset = pixels covered by panels on each side. */
export function fitScale(v, box, inset = {}) {
  const w = Math.max(80, v.width - (inset.left ?? 0) - (inset.right ?? 0));
  const h = Math.max(80, v.height - (inset.top ?? 0) - (inset.bottom ?? 0));
  return Math.min(w / (box.maxX - box.minX), h / (box.maxZ - box.minZ));
}

/** Keeps the zoom between "everything" and MAX_SCALE and the middle of the drawing inside the box. */
export function limit(v, box, inset = {}) {
  const least = Math.min(fitScale(v, box, inset) * 0.96, MAX_SCALE);
  return { ...v, scale: clamp(v.scale, least, MAX_SCALE), cx: clamp(v.cx, box.minX, box.maxX), cz: clamp(v.cz, box.minZ, box.maxZ) };
}

export const pan = (v, dx, dy) => ({ ...v, cx: v.cx - dx / v.scale, cz: v.cz - dy / v.scale });

/** Zooms so that the world point under (px, py) stays there, as far as the zoom limits allow. */
export function zoomAt(v, factor, px, py, box, inset) {
  const [x, z] = toWorld(v, px, py);
  const { scale } = limit({ ...v, scale: v.scale * factor }, box, inset);
  const next = { ...v, scale, cx: x - (px - v.width / 2) / scale, cz: z - (py - v.height / 2) / scale };
  return limit(next, box, inset);
}

/** Puts a world point into the middle of the part that panels leave free. */
export function centre(v, x, z, scale = v.scale, inset = {}) {
  const dx = ((inset.left ?? 0) - (inset.right ?? 0)) / 2;
  const dy = ((inset.top ?? 0) - (inset.bottom ?? 0)) / 2;
  return { ...v, scale, cx: x - dx / scale, cz: z - dy / scale };
}

/** Shows a whole box, for example a route. */
export function show(v, box, inset = {}, most = 3) {
  const scale = Math.min(most, fitScale(v, box, inset) * 0.86);
  return centre(v, (box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2, scale, inset);
}
