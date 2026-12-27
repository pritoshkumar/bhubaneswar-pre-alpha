// Stepped flights, laterite revetments and wing walls along a tank outline, with colliders of the same shape.
import { MeshBuilder } from '../../shared/mesh.js';
import { prism, wall, water as waterCollider } from '../../shared/colliders.js';
import { dedupeRing, isSelfIntersecting, signedArea } from '../../shared/poly.js';
import { FINISH, shade } from './finishes.js';
import { COPING, LANDING, PARAPET, STEP, place, treads, waterlineOffset } from './model.js';

const FOOT = 0.9; // metres the masonry continues below the water surface
const at3 = ([x, z], y) => [x, y, z];

function sweep(b, nodes, tint, profile) {
  const [p, q] = nodes;
  let v = 0;
  for (let k = 0; k + 1 < profile.length; k++) {
    const [u, w] = [profile[k], profile[k + 1]];
    const [mat, rgb] = FINISH[w.finish];
    b.use(mat, shade(rgb, tint));
    const c = [at3(place(p, u.o[0]), u.y[0]), at3(place(q, u.o[1]), u.y[1]), at3(place(q, w.o[1]), w.y[1]), at3(place(p, w.o[0]), w.y[0])];
    b.quad(...c, { u0: p.s, v0: -v, ao: w.ao });
    v += Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2]);
  }
}

function stepProfile(model, span, ends, coarse) {
  const rows = treads(model, span);
  const [coping, landing] = rows;
  const pt = (o, y, finish, ao) => ({ o, y, finish, ao });
  const outer = (r) => r.o.map((e) => e[0]);
  const inner = (r) => r.o.map((e) => e[1]);
  const out = [pt(outer(coping), ends.map((n) => n.top - 0.08)), pt(outer(coping), coping.y, 'coping', [0.8, 0.8, 1, 1]), pt(inner(coping), coping.y, 'coping'), pt(inner(coping), landing.y, 'coping', [1, 1, 0.75, 0.75]), pt(inner(landing), landing.y, 'landing', [0.75, 0.75, 1, 1])];
  const steps = rows.slice(2);
  if (coarse) {
    const lip = steps[model.above - 1];
    out.push(pt(inner(lip), lip.y, 'dry'));
  } else {
    for (const r of steps) out.push(pt(outer(r), r.y, r.part, [1, 1, 0.72, 0.72]), pt(inner(r), r.y, r.part, [0.72, 0.72, 1, 1]));
  }
  const last = out.at(-1);
  out.push(pt(last.o, ends.map(() => model.level - FOOT), 'wet'));
  return out;
}

function wallProfile(model, span, ends) {
  const face = span.cls === 'garden' ? 'wall_garden' : 'wall';
  const pt = (d, y, finish, ao) => ({ o: ends.map((n) => n.wall + d), y: ends.map(y), finish, ao });
  return [
    pt(PARAPET.width, (n) => n.top - 0.08),
    pt(PARAPET.width, (n) => n.top + PARAPET.height, face, [0.75, 0.75, 1, 1]),
    pt(0, (n) => n.top + PARAPET.height, face),
    pt(0, (n) => n.top, face),
    pt(-0.27, () => model.level + 0.14, face), // battered, as a gravity wall would be
    pt(-0.42, () => model.level - FOOT, 'wall_wet', [0.9, 0.9, 0.6, 0.6]),
  ];
}

const endsOf = (model, span) => [model.nodes[span.from], model.nodes[span.to]];
const isSteps = (span) => span.cls === 'steps';

/** Nodes where a stepped span meets a wall: the cut ends of the steps are closed by a wing wall. */
export function wings(model) {
  const { spans } = model;
  return spans.flatMap((q, i) => {
    const prev = spans[(i + spans.length - 1) % spans.length];
    return isSteps(q) !== isSteps(prev) ? [model.nodes[q.from]] : [];
  });
}

const WING = 0.25; // half thickness
const PROUD = 0.04; // the ends of a wing wall stand out from the parapet and the riser there: two faces in one plane would flicker

function wingShape(model, node) {
  const l = Math.hypot(...node.m);
  const dir = [node.m[0] / l, node.m[1] / l];
  const o = (k) => k * l; // offsets are in units of m; the wall is laid out in metres along dir
  const land = o(Math.max(node.steps + COPING.width, node.wall + PARAPET.width)) + PROUD;
  const knee = o(node.steps - LANDING);
  const end = o(waterlineOffset(model, node, 'steps')) - STEP.run - PROUD;
  const hi = node.top + PARAPET.height;
  return { dir, side: [-dir[1], dir[0]], profile: [[land, model.level - FOOT], [land, hi], [knee, hi], [end, model.level + 0.4], [end, model.level - FOOT]] };
}

export function wingMesh(b, model, node) {
  const { dir, side, profile } = wingShape(model, node);
  const at = ([o, y], s) => [node.p[0] + dir[0] * o + side[0] * s, y, node.p[1] + dir[1] * o + side[1] * s];
  const [mat, rgb] = FINISH.wall;
  b.use(mat, rgb, 0.95);
  // side = dir turned towards +z when dir is +x, so the profile (land, up, water) runs counter-clockwise seen from +side.
  for (let k = 1; k + 1 < profile.length; k++) {
    b.face(at(profile[0], WING), at(profile[k], WING), at(profile[k + 1], WING));
    b.face(at(profile[0], -WING), at(profile[k + 1], -WING), at(profile[k], -WING));
  }
  for (let k = 0; k + 1 < profile.length; k++) {
    b.quad(at(profile[k], -WING), at(profile[k + 1], -WING), at(profile[k + 1], WING), at(profile[k], WING));
  }
}

export function edgeMesh(model, { coarse = false } = {}) {
  const b = new MeshBuilder();
  for (const span of model.spans) {
    const ends = endsOf(model, span);
    // The run-around distance of the closing node is the full length, not zero.
    const nodes = span.to === 0 ? [ends[0], { ...ends[1], s: model.length }] : ends;
    sweep(b, nodes, span.tint, isSteps(span) ? stepProfile(model, span, ends, coarse) : wallProfile(model, span, ends));
  }
  if (!coarse) for (const node of wings(model)) wingMesh(b, model, node);
  return b.build();
}

const ccw = (ring) => (signedArea(ring) > 0 ? ring : [...ring].reverse());

/** Tread polygons in plan with their heights: [{ ring, y, part }]. */
export function treadPlan(model) {
  return model.spans.filter(isSteps).flatMap((span) => {
    const [p, q] = endsOf(model, span);
    return treads(model, span).map((r) => ({
      part: r.part,
      y: (r.y[0] + r.y[1]) / 2,
      ring: ccw([place(p, r.o[0][0]), place(q, r.o[1][0]), place(q, r.o[1][1]), place(p, r.o[0][1])]),
    }));
  });
}

export function edgeColliders(model, tag) {
  const low = model.level - FOOT;
  const out = treadPlan(model).map((t) => prism(t.ring, low, t.y, `${tag}:${t.part}`, true));
  for (const span of model.spans) {
    if (isSteps(span)) continue;
    const [p, q] = endsOf(model, span);
    const r = PARAPET.width / 2;
    out.push(wall(place(p, p.wall + r), place(q, q.wall + r), r, low, Math.max(p.top, q.top) + PARAPET.height, `${tag}:parapet`));
  }
  for (const node of wings(model)) {
    const { dir, profile } = wingShape(model, node);
    const at = (o) => [node.p[0] + dir[0] * o, node.p[1] + dir[1] * o];
    const [land, knee, end] = [profile[0][0], profile[2][0], profile[3][0]];
    out.push(wall(at(land - WING), at(knee), WING, low, profile[1][1], `${tag}:wing`));
    const mid = (knee + end) / 2;
    out.push(wall(at(knee), at(mid), WING, low, (profile[1][1] + profile[3][1]) / 2, `${tag}:wing`));
    out.push(wall(at(mid), at(end + WING), WING, low, profile[3][1], `${tag}:wing`));
  }
  const shore = dedupeRing(model.shore, 0.01);
  out.push(waterCollider(isSelfIntersecting(shore) ? model.ring : shore, model.level, `${tag}:water`));
  return out;
}

/** Plan quads that the built edge covers on the land side, to be left out of the bank surface. */
export function landCuts(model) {
  return model.spans.flatMap((span) => {
    const ends = endsOf(model, span);
    const o = ends.map((n) => (isSteps(span) ? n.steps + COPING.width : n.wall + PARAPET.width));
    if (o[0] <= 0.01 && o[1] <= 0.01) return [];
    const [p, q] = ends;
    return [ccw([place(p, Math.max(0.01, o[0])), place(q, Math.max(0.01, o[1])), q.p, p.p])];
  });
}
