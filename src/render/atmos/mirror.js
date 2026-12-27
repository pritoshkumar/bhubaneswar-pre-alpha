// The view into still water: a second camera as far below the surface as the eye is above it. Matrices as in three.js, column by column.
// Pure arithmetic, no three.js.

/**
 * Pose of the mirrored camera for a water surface at height y. A true mirror image would turn the winding of all triangles round, so
 * the camera's right-hand side is reversed as well: the picture comes out flipped, and lookups through mirrorLookup() undo that.
 */
export function mirrorPose(world, y, out) {
  out[0] = -world[0];
  out[1] = world[1];
  out[2] = -world[2];
  out[3] = 0;
  out[4] = world[4];
  out[5] = -world[5];
  out[6] = world[6];
  out[7] = 0;
  out[8] = world[8];
  out[9] = -world[9];
  out[10] = world[10];
  out[11] = 0;
  out[12] = world[12];
  out[13] = 2 * y - world[13];
  out[14] = world[14];
  out[15] = 1;
  return out;
}

/** out = projection * view of a camera with the given pose (rotation and position only). */
export function clipFromWorld(projection, pose, out) {
  const p = projection;
  for (let c = 0; c < 4; c++) {
    // Column c of the inverse pose.
    let x;
    let y;
    let z;
    if (c < 3) {
      x = pose[c];
      y = pose[4 + c];
      z = pose[8 + c];
    } else {
      x = -(pose[0] * pose[12] + pose[1] * pose[13] + pose[2] * pose[14]);
      y = -(pose[4] * pose[12] + pose[5] * pose[13] + pose[6] * pose[14]);
      z = -(pose[8] * pose[12] + pose[9] * pose[13] + pose[10] * pose[14]);
    }
    const w = c < 3 ? 0 : 1;
    for (let r = 0; r < 4; r++) out[c * 4 + r] = p[r] * x + p[4 + r] * y + p[8 + r] * z + p[12 + r] * w;
  }
  return out;
}

/** From a point in the world to its place in the mirror picture (0..1 after the division by w). */
export function mirrorLookup(clip, out) {
  for (let c = 0; c < 4; c++) {
    const w = clip[c * 4 + 3];
    out[c * 4] = 0.5 * (clip[c * 4] + w);
    out[c * 4 + 1] = 0.5 * (clip[c * 4 + 1] + w);
    out[c * 4 + 2] = 0.5 * (clip[c * 4 + 2] + w);
    out[c * 4 + 3] = w;
  }
  return out;
}

/** Limits a projection to a part of the picture: box = [x0, y0, x1, y1] in clip units. */
export function cropProjection(projection, box, out) {
  for (let i = 0; i < 16; i++) out[i] = projection[i];
  for (let axis = 0; axis < 2; axis++) {
    const scale = 2 / (box[axis + 2] - box[axis]);
    const shift = -(box[axis + 2] + box[axis]) / (box[axis + 2] - box[axis]);
    for (let c = 0; c < 4; c++) out[c * 4 + axis] = scale * projection[c * 4 + axis] + shift * projection[c * 4 + 3];
  }
  return out;
}

/**
 * Tilts the near plane of a projection onto the water, so that nothing below the surface is drawn (E. Lengyel, "Oblique View Frustum
 * Depth Projection and Clipping", 2005). pose: of the mirrored camera; y: height of the cut. Changes the projection.
 */
export function cutAtWater(projection, pose, y) {
  const e = projection;
  let a = pose[1];
  let b = pose[5];
  let c = pose[9];
  let d = pose[13] - y;
  const qx = (Math.sign(a) + e[8]) / e[0];
  const qy = (Math.sign(b) + e[9]) / e[5];
  const qw = (1 + e[10]) / e[14];
  const s = 2 / (a * qx + b * qy - c + d * qw);
  a *= s;
  b *= s;
  c *= s;
  d *= s;
  e[2] = a;
  e[6] = b;
  e[10] = c + 1;
  e[14] = d;
  return e;
}

const CORNERS = 8;
const OUTER = 1 / Math.cos(Math.PI / CORNERS);
const px = new Float64Array(CORNERS);
const py = new Float64Array(CORNERS);
const pw = new Float64Array(CORNERS);

/** Widens box [x0, y0, x1, y1] so that it covers a horizontal disc as seen through `clip`. Parts behind the eye are cut off. */
export function coverDisc(clip, x, y, z, radius, box) {
  const least = 0.05;
  for (let i = 0; i < CORNERS; i++) {
    const a = (i * 2 * Math.PI) / CORNERS;
    const X = x + Math.cos(a) * radius * OUTER;
    const Z = z + Math.sin(a) * radius * OUTER;
    px[i] = clip[0] * X + clip[4] * y + clip[8] * Z + clip[12];
    py[i] = clip[1] * X + clip[5] * y + clip[9] * Z + clip[13];
    pw[i] = clip[3] * X + clip[7] * y + clip[11] * Z + clip[15];
  }
  for (let i = 0; i < CORNERS; i++) {
    const j = (i + 1) % CORNERS;
    if (pw[i] >= least) grow(box, px[i] / pw[i], py[i] / pw[i]);
    if (pw[i] >= least !== pw[j] >= least) {
      const t = (least - pw[i]) / (pw[j] - pw[i]);
      grow(box, (px[i] + (px[j] - px[i]) * t) / least, (py[i] + (py[j] - py[i]) * t) / least);
    }
  }
  return box;
}

function grow(box, x, y) {
  if (x < box[0]) box[0] = x;
  if (y < box[1]) box[1] = y;
  if (x > box[2]) box[2] = x;
  if (y > box[3]) box[3] = y;
}
