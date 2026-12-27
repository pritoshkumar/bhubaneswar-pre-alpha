// Faint marks on the ground along the chosen way. Off unless the player asks for them. They are drawn over the picture, not
// in it, so this file works out what the houses and walls would hide.
import { segIntersect } from '../shared/poly.js';
import { HUD, rgba } from './theme.js';

const NEAR = 1.2; // metres in front of the eye
const SIZE = 0.22; // radius of a mark on the ground, metres
const JUMP = 4; // metres between two looks that nobody walks: the player was put somewhere else

/**
 * Where the eye is between two fixed steps. The renderer draws the state one step behind the newest one, plus alpha; marks
 * that followed the steps instead would swim over the ground. Call the result once per frame with session.state.
 */
export function createEye() {
  let a = null;
  let b = null;
  return ({ player, tick, alpha }) => {
    if (tick !== b?.tick) {
      a = b;
      b = { tick, eye: player.eye, yaw: player.yaw, pitch: player.pitch };
      if (!a || tick < a.tick || Math.hypot(...b.eye.map((v, i) => v - a.eye[i])) > JUMP * (tick - a.tick)) a = { ...b, tick: tick - 1 };
    }
    const f = Math.max(0, Math.min(1, (tick - 1 + alpha - a.tick) / (tick - a.tick)));
    const turn = b.yaw - a.yaw;
    return {
      eye: b.eye.map((v, i) => a.eye[i] + (v - a.eye[i]) * f),
      yaw: a.yaw + (turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI) * f,
      pitch: a.pitch + (b.pitch - a.pitch) * f,
    };
  };
}

/**
 * camera = { eye: [x, y, z], yaw, pitch, fov (vertical degrees), width, height }.
 * -> { x, y, rx, ry } in pixels, or null when the point is behind the viewer. Matches a three.js perspective camera.
 */
export function project(camera, [px, py, pz], size = SIZE) {
  const { eye, yaw, pitch, fov, width, height } = camera;
  const [dx, dy, dz] = [px - eye[0], py - eye[1], pz - eye[2]];
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const right = dx * cy - dz * sy;
  const ahead = -dx * sy - dz * cy; // along the ground, before the head is tilted
  const depth = ahead * cp + dy * sp;
  const up = dy * cp - ahead * sp;
  if (depth < NEAR) return null;
  const f = height / 2 / Math.tan((fov * Math.PI) / 360);
  const slant = Math.max(0.12, Math.abs(dy) / Math.hypot(dx, dy, dz)); // a circle on the ground looks flat from afar
  return { x: width / 2 + (right / depth) * f, y: height / 2 - (up / depth) * f, rx: (size / depth) * f, ry: (size / depth) * f * slant };
}

/** Is there a house or a wall between two plan points? Gates are open, and one looks through fences, railings and barricades. */
export function hidden(world, from, to) {
  const box = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1])];
  const between = (pts, closed, gates = []) => pts.some((p, i) => {
    const hit = (i || closed) && segIntersect(from, to, pts.at(i - 1), p);
    return hit && !gates.some((g) => Math.hypot(g.at[0] - hit.x, g.at[1] - hit.z) <= g.width / 2);
  });
  return world.query('buildings', ...box).some((b) => between(b.ring, true))
    || world.query('barriers', ...box).some((b) => b.kind === 'wall' && between(b.pts, b.closed, b.gates));
}

/** points = guide.marks(). Paints on a 2D context of the size given in the camera. */
export function paintMarks(ctx, camera, world, points) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  const eye = [camera.eye[0], camera.eye[2]];
  points.forEach((p, i) => {
    const at = project(camera, [p[0], world.groundAt(p[0], p[1]).y + 0.03, p[1]]);
    if (!at || at.x < -40 || at.x > camera.width + 40 || at.y > camera.height + 40 || hidden(world, eye, p)) return;
    ctx.beginPath();
    ctx.ellipse(at.x, at.y, Math.max(1.5, at.rx), Math.max(1, at.ry), 0, 0, Math.PI * 2);
    ctx.fillStyle = rgba(HUD.accent, 0.62 * (1 - i / (points.length + 2)));
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(HUD.scrim, 0.35);
    ctx.stroke();
  });
}
