// Maitresvara: relief on the standing walls of the hall that has lost its roof. Drawn over the stock ruin, which stays as it is.
// [doc] IGNCA record OR/KDA/BSR-111: khakhara mundis in the lower wall storey, pidha mundis in the upper one, on tower and hall alike.
// [photo] borkhr1160001 of the same record, west end of the south wall: one mundi in each storey about 1 m from the corner, 0.4 m wide,
// plain pilasters between it and the corner. Modelled: the same bay on the other outer panels, and every depth.
// Left out: the west wall, 0.3 m from the tower. Nothing here says where the fallen roof ends: the photograph does not show it.
import { mundi, onFace } from '../kit/ornament.js';

const STEP = 0.055; // of the shorter side: how far the outer panels of ruin() (annex.js) stand back from its middle panel
const FACES = [1, 2, 3]; // south, east (entrance), north
/** Storeys as shares of the wall height, inside the two plain bands of ruin(). */
const STOREYS = [{ y0: 0.25, y1: 0.464, roof: 'khakhara' }, { y0: 0.555, y1: 0.79, roof: 'pidha' }];
const MUNDI = { in: 1, w: 0.4, d: 0.09 }; // metres; in: from the corner to the middle
const PILASTERS = { in: [0.24, 0.52], w: 0.15, d: 0.05 };

/** hall: the 'ruin' unit of the plan. It brings no colliders: all of it lies inside the solid box of that unit. */
export function hallRelief(hall) {
  const { at, w, d, h, look } = hall;
  const back = STEP * Math.min(w, d);
  const draw = (b, detail) => {
    if (detail) return; // like the niches of the towers, for the near view only
    b.use(look.material, look.tint);
    for (const side of FACES) {
      const corner = (side % 2 ? d : w) / 2 - back;
      const face = (side % 2 ? w : d) / 2 - back;
      for (const sign of [-1, 1]) for (const { y0, y1, roof } of STOREYS) {
        const tall = (y1 - y0) * h;
        onFace(b, side, sign * (corner - MUNDI.in), y0 * h, face, () => mundi(b, MUNDI.w, tall, MUNDI.d, { roof, figure: false }));
        for (const q of PILASTERS.in) onFace(b, side, sign * (corner - q), y0 * h, face, () => b.box(-PILASTERS.w / 2, 0, -0.02, PILASTERS.w / 2, tall, PILASTERS.d, ['north']));
      }
    }
  };
  return { kind: 'custom', at, draw, solids: () => [] };
}
