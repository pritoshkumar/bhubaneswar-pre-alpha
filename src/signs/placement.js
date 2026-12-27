// Decides which board hangs where. Positions are MODELLED; what is mapped is the street name, the landmark and the street line.
//
// placement = { id, design: face key, style, kind, center: [x, y, z], normal: [nx, 0, nz], width, height, twoSided,
//               post: { y: ground } | null, src: { text: 'mapped'|'cited'|'modelled', place: 'modelled', basis: [...] } }
import { closestOnRing, closestOnSegment, contains, makeRng, outwardNormal } from './deps.js';
import { APPROACH, along, blocksView, crowded, inEachOthersWay, streetWedge, touches, viewWedges } from './clearance.js';
import { INFO, LANDMARKS, TRADES, drawableOdia, streetOdia } from './catalog.js';
import { SHOP_ASPECTS, infoDesign, landmarkDesign, noticeDesign, shopDesign, streetDesign, tradeStyles } from './design.js';

const HEAD_ROOM = 2.2; // free height under boards people walk below
const DRIVE_CLEAR = 0.3; // posts and boards stay this far from the edge of the paving
const MAX_FASCIA = 1.1;
const MIN_FASCIA = 0.34; // below this the Odia line cannot be read from 8 m
const NOTICE_APART = 15; // gates of one landmark closer than this share a notice

const place = (design, id, rest, src) => ({ id, design: design.key, style: design.style, kind: design.kind, twoSided: false, post: null, ...rest, src: { place: 'modelled', ...src } });

// ---------------------------------------------------------------- shops

const SHOP_SHARE = { shop: 0.95, mixed: 0.75 };
const trades = Object.entries(TRADES).filter(([, t]) => drawableOdia(t));

function tradeFor(world, building, rng) {
  const box = building.ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  for (const poi of world.query('pois', ...box)) {
    if (poi.building !== building.id) continue;
    const hit = trades.find(([, t]) => t.poi.some((tag) => poi.tags?.[tag.split('=')[0]] === tag.split('=')[1]));
    if (hit) return { id: hit[0], basis: [`poi ${poi.id}`] }; // the trade is mapped; the poi's own name is never shown
  }
  return { id: rng.weighted(trades.map(([id, t]) => [id, t.weight])), basis: [] };
}

/**
 * One board per usable slot. slots = signSlots(world, building) of the architecture module.
 * obstacles (optional) drops a board that something touches. A tree or pole further out in front of a shop is normal and stays.
 */
export function shopSigns(world, building, slots, obstacles = null) {
  if (!(building.use in SHOP_SHARE) || building.landmark || building.backdrop) return [];
  const rng = makeRng('sign', building.id, building.seed);
  const out = [];
  for (const slot of slots) {
    const pick = rng.fork(slot.id);
    if (!pick.chance(SHOP_SHARE[building.use])) continue;
    const [nx, , nz] = slot.normal;
    const l = Math.hypot(nx, nz);
    if (l < 0.99) continue; // only upright faces
    const [x, y, z] = slot.center;
    if (world.zonesAt(x + nx * 0.4, z + nz * 0.4).some((q) => q.kind === 'temple_precinct')) continue;
    const height = Math.min(slot.height, MAX_FASCIA, slot.width / SHOP_ASPECTS[0]);
    if (height < MIN_FASCIA) continue;
    const twoSided = slot.kind === 'projecting';
    if (twoSided && y - height / 2 - world.groundAt(x, z).y < HEAD_ROOM) continue;
    const aspect = SHOP_ASPECTS.findLast((a) => a * height <= slot.width + 1e-9);
    if (obstacles && touches(world, obstacles, [x, z], [nx / l, 0, nz / l], aspect * height, y - height / 2, y + height / 2)) continue;
    const { id: trade, basis } = tradeFor(world, building, pick);
    const looks = tradeStyles(trade).filter((s) => !(twoSided && s === 'wall_painted'));
    const design = shopDesign(trade, pick.pick(looks), aspect);
    out.push(place(design, `shop:${slot.id}`, { center: [x, y, z], normal: [nx / l, 0, nz / l], width: aspect * height, height, twoSided }, { text: 'cited', basis }));
  }
  return out;
}

/** Stand-in until src/arch exports signSlots: one fascia over the main street front. A FIXTURE, not architecture. */
export function fallbackSlots(world, b) {
  return b.fronts.filter((f) => f.main && f.len >= 2.4 && b.height >= 3.4).map((f) => {
    const p = b.ring[f.i];
    const q = b.ring[(f.i + 1) % b.ring.length];
    const [nx, nz] = outwardNormal(p, q);
    return { id: `${b.id}:${f.i}`, kind: 'fascia', center: [(p[0] + q[0]) / 2, b.baseY + 2.8, (p[1] + q[1]) / 2], normal: [nx, 0, nz], width: Math.min(f.len - 0.6, 4), height: 0.8 };
  });
}

// ---------------------------------------------------------------- boards on posts

/** Can a board on two posts stand here without blocking a street, wall, tank or precinct? */
function free(world, x, z, normal, width) {
  const ends = along([x, z], normal, width, width / 2);
  return ends.every(([px, pz]) => {
    if (!world.inCoverage(px, pz) || world.waterAt(px, pz)) return false;
    if (world.zonesAt(px, pz).some((q) => q.kind === 'temple_precinct')) return false;
    if (world.query('segments', px - 14, pz - 14, px + 14, pz + 14).some((s) => closestOnSegment(px, pz, s.a, s.b).d < s.edge.width / 2 + DRIVE_CLEAR)) return false;
    if (world.query('buildings', px - 1, pz - 1, px + 1, pz + 1).some((b) => contains(b.ring, px, pz) || closestOnRing(b.ring, px, pz).d < 0.15)) return false;
    return !world.query('barriers', px - 1, pz - 1, px + 1, pz + 1).some((b) => b.pts.some((p, i) => {
      const q = b.pts[i + 1] ?? (b.closed ? b.pts[0] : null);
      return q && closestOnSegment(px, pz, p, q).d < (b.thickness ?? 0.2) / 2 + 0.1;
    }));
  });
}

/** First spot that passes every rule. site = { world, obstacles, wedges, boards }; spots(width) -> [{ at: [x, z], normal }]. */
function stand(site, design, id, { spots, height, bottom, twoSided = false }, src) {
  const { world, obstacles, wedges, boards } = site;
  const width = design.aspect * height;
  for (const { at, normal } of spots(width)) {
    const [x, z] = at;
    const board = { at, normal, width, twoSided };
    if (!free(world, x, z, normal, width) || blocksView(wedges, along(at, normal, width))) continue;
    if (boards.some((b) => Math.hypot(b.at[0] - x, b.at[1] - z) < 1.6 + (b.width + width) / 4 || inEachOthersWay(b, board))) continue;
    const y = world.groundAt(x, z).y;
    const top = y + bottom + height;
    if (obstacles) {
      if (touches(world, obstacles, at, normal, width, y + 0.05, top)) continue;
      const faces = twoSided ? [normal, normal.map((v) => -v)] : [normal];
      if (faces.some((n) => crowded(world, obstacles, at, n, width, y, top))) continue;
    }
    boards.push(board);
    return place(design, id, { center: [x, y + bottom + height / 2, z], normal, width, height, twoSided, post: { y } }, src);
  }
  return null;
}

/** Name boards at junctions, only for streets whose name is mapped, at most one per name within 80 m. */
function streetSigns(site, skipped) {
  const { world } = site;
  const out = [];
  const done = new Map();
  world.streets.nodes.forEach((node, n) => {
    const meet = world.edgesAt(n);
    if (meet.length < 3 || !world.inCoverage(node[0], node[1])) return;
    const seen = new Set();
    for (const e of meet) {
      if (!e.name || seen.has(e.name)) continue;
      seen.add(e.name);
      const near = done.get(e.name) ?? [];
      if (near.some((p) => Math.hypot(p[0] - node[0], p[1] - node[1]) < 80)) continue;
      const pts = e.a === n ? e.pts : [...e.pts].reverse();
      const l = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
      if (l < 1e-6) continue;
      const dir = [(pts[1][0] - pts[0][0]) / l, (pts[1][1] - pts[0][1]) / l];
      const clear = Math.max(...meet.filter((o) => o !== e).map((o) => o.width)) / 2;
      const { nameOr, basis } = streetOdia(e);
      const design = streetDesign(e.name, nameOr);
      const id = `street:${n}:${e.id}`;
      const spots = (side, normal) => (width) => [0.5, 1.5, 3, 5].flatMap((s) => [0.45, 0.9, 1.5].map((off) => {
        const t = clear + width / 2 + s;
        const d = e.width / 2 + off;
        return { at: [node[0] + dir[0] * t - dir[1] * side * d, node[1] + dir[1] * t + dir[0] * side * d], normal };
      }));
      // Parallel to the street it names, facing it.
      const sign = [1, -1].map((side) => ({ side, normal: [dir[1] * side, 0, -dir[0] * side] })).reduce((got, { side, normal }) =>
        got ?? stand(site, design, id, { spots: spots(side, normal), height: 0.5, bottom: HEAD_ROOM, twoSided: true }, { text: 'mapped', basis }), null);
      if (!sign) {
        skipped.push({ id, reason: 'no free place at the junction' });
        continue;
      }
      out.push(sign);
      done.set(e.name, [...near, node]);
    }
  });
  return out;
}

const SIDEWAYS = [0.5, 1.2, 2, 3, 4.2, 5.6, 7.2, 9, 11, 14];
const FORWARD = [1, 1.8, 2.8, 4, 5.5, 7.5];

/**
 * Places beside a gate or street point, nearest first, on either side. Every board is turned to the visitor who stands
 * APPROACH metres in front of it.
 */
function beside(at, out, half) {
  const visitor = [at[0] + out[0] * APPROACH, at[1] + out[1] * APPROACH];
  return (width) => SIDEWAYS.flatMap((s) => FORWARD.map((d) => ({ s, d }))).sort((p, q) => p.s + 0.8 * p.d - q.s - 0.8 * q.d)
    .flatMap(({ s, d }) => [1, -1].map((side) => {
      const t = side * (half + width / 2 + s);
      const spot = [at[0] + out[0] * d - out[1] * t, at[1] + out[1] * d + out[0] * t];
      const [dx, dz] = [visitor[0] - spot[0], visitor[1] - spot[1]];
      const l = Math.hypot(dx, dz);
      return { at: spot, normal: [dx / l, 0, dz / l] };
    }));
}

/** Name, information and notice boards outside the precinct gates. Landmarks without a gate get theirs at the nearest street. */
function landmarkSigns(site, skipped) {
  const { world } = site;
  const out = [];
  const put = (sign, id) => {
    if (sign) out.push(sign);
    else skipped.push({ id, reason: 'no free place near the gate' });
    return Boolean(sign);
  };
  const announce = (key, spots, id, where = site) => {
    const named = LANDMARKS[key];
    if (!named) return;
    put(stand(where, landmarkDesign(key), `name:${id}`, { spots, height: 0.75, bottom: 1.5 }, { text: 'cited', basis: [named.fact ?? named.src[0]] }), `name:${id}`);
    if (INFO[key]) put(stand(where, infoDesign(key), `info:${id}`, { spots, height: 0.95, bottom: 0.85 }, { text: 'cited', basis: INFO[key].basis }), `info:${id}`);
  };
  for (const [key, l] of Object.entries(world.landmarks)) {
    const gates = l.precinct?.gates ?? [];
    const noticed = [];
    gates.forEach((g, i) => {
      const spots = beside(g.at, g.outDir, g.width / 2);
      const id = `${key}:${g.id}`;
      if (!noticed.some((q) => Math.hypot(q.at[0] - g.at[0], q.at[1] - g.at[1]) < NOTICE_APART)) {
        const src = { text: 'modelled', basis: ['F-LAW-001', 'F-LAW-003'] };
        if (put(stand(site, noticeDesign('gate'), `notice:${id}`, { spots, height: 0.55, bottom: 1.25 }, src), `notice:${id}`)) noticed.push(g);
      }
      if (i === 0) announce(key, spots, id);
    });
    if (gates.length || !LANDMARKS[key]) continue;
    const s = world.nearestStreet(...l.anchor, { maxDist: 300 });
    if (!s || s.d < 1e-6) {
      skipped.push({ id: `name:${key}`, reason: 'no gate and no street within 300 m' });
      continue;
    }
    const towards = [(s.x - l.anchor[0]) / s.d, (s.z - l.anchor[1]) / s.d]; // from the landmark to the street
    const edge = [s.x - towards[0] * (s.edge.width / 2 + 2), s.z - towards[1] * (s.edge.width / 2 + 2)];
    const wedge = streetWedge(world, key, edge, towards);
    announce(key, beside(edge, towards, 0), key, wedge ? { ...site, wedges: [...site.wedges, wedge] } : site);
  }
  return out;
}

/** "End of the modelled area" on the barricades that close streets, facing the player. */
function edgeSigns(world) {
  const design = noticeDesign('edge');
  // The player comes from inside the modelled area. A street may cross its border at a sharp angle: then one metre does not tell the sides apart.
  const outward = (c, n) => [1, 2, 4, 8, 16].some((d) => !world.inCoverage(c[0] + n[0] * d, c[1] + n[1] * d) && world.inCoverage(c[0] - n[0] * d, c[1] - n[1] * d));
  return world.barriers.filter((b) => b.kind === 'barricade' && b.pts.length > 1).map((b) => {
    const [p, q] = [b.pts[0], b.pts.at(-1)];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let n = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
    if (outward(c, n)) n = [-n[0], -n[1]];
    const width = Math.min(2.6, len * 0.8);
    const height = width / design.aspect;
    const off = (b.thickness ?? 0.1) / 2 + 0.005;
    const y = world.groundAt(...c).y + Math.max(b.height * 0.65, height / 2 + 0.1);
    return place(design, `edge:${b.id}`, { center: [c[0] + n[0] * off, y, c[1] + n[1] * off], normal: [n[0], 0, n[1]], width, height }, { text: 'modelled', basis: [] });
  });
}

/**
 * Everything that is not a shop board. -> { signs, skipped: [{ id, reason }] }
 * obstacles(world, minX, minZ, maxX, maxZ) -> Collider[] names solid things the world data does not hold; optional.
 * Boards on barricades ignore it: the barricade that carries them is an obstacle itself.
 */
export function publicSigns(world, obstacles = null) {
  const site = { world, obstacles, wedges: viewWedges(world), boards: [] };
  const skipped = [];
  const signs = [...landmarkSigns(site, skipped), ...streetSigns(site, skipped), ...edgeSigns(world)];
  return { signs, skipped };
}

/** Street faces the atlas needs for this world, on top of fixedDesigns(). */
export function streetDesigns(world) {
  const named = world.streets.edges.filter((e) => e.name).map((e) => streetDesign(e.name, streetOdia(e).nameOr));
  return [...new Map(named.map((d) => [d.key, d])).values()];
}

