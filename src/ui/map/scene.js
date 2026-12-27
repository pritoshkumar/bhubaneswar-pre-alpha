// What the map shows, as a list of drawing commands. The browser paints the list on a canvas (canvas.js), the evidence tool
// paints the same list on paper, and the tests read it. Nothing here touches a browser.
//
// Commands in world metres (line widths in pixels):
//   { op: 'area', rings, fill?, stroke?, width?, dash? }   non-zero winding; holes run the other way round
//   { op: 'lines', lines, color, width, dash?, cap? }
// Commands in screen pixels:
//   { op: 'poly', pts, fill?, stroke?, width?, alpha? }, { op: 'disc', x, y, r, fill?, stroke?, width?, alpha? }
//   { op: 'text', x, y, angle, text, odia, size, weight, color, halo?, align? }   x, y = middle of the text
// `rings` and `lines` of the unchanging parts keep their identity, so a painter can cache what it makes of them.
import { bbox, closestOnRing, contains, containsWithHoles } from '../../shared/poly.js';
import { streetStyle } from '../places.js';
import { distance } from '../format.js';
import { MAIN_LANDMARKS, T } from '../strings.js';
import { MAP } from '../theme.js';
import { blockSize, Board, chainStreets, makeBox, placeSpot, placeStreets, roomiest, touch } from './labels.js';
import { toScreen, toWorld } from './view.js';

const REPEAT = 620; // pixels between two names of one large tank
const TILE = 256; // metres; buildings are drawn by tile so that a close view skips the rest

/** Pixels per metre from which each kind of thing is shown. */
const FROM = { outline: 1.1, landmark: 0.7, shrine: 1.35, poi: 2.4, gate: 3.2, parkName: 0.85 };
const SIZE = { main: 16, water: 14, park: 13, street: 13, landmark: 13, shrine: 12, poi: 12, gate: 12, fine: 12 };
/** Points of interest worth a word to a walker. Shops, clinics and guest houses in the data are real businesses; they stay off the map. */
const PUBLIC_POIS = { bus_stop: 'Bus stop', viewpoint: 'Viewing platform', information: 'Information board', ticket: 'Tickets' };

/** Draw order and look of the street styles; `least` = narrowest drawing in pixels. */
const STREETS = [
  { style: 'beyond', fill: MAP.beyond, casing: MAP.beyondCasing, least: 1 },
  { style: 'private', fill: MAP.privateStreet, casing: MAP.privateCasing, least: 1 },
  { style: 'footOnly', fill: MAP.footOnly, casing: MAP.footCasing, least: 2.2 },
  { style: 'street', fill: MAP.street, casing: MAP.casing, least: 1.8 },
  { style: 'main', fill: MAP.mainStreet, casing: MAP.mainCasing, least: 3 },
];

/** Tower seen from the street, 1 unit high, standing on y = 0: the sign for a temple. */
const TOWER = [[-0.36, 0], [-0.36, -0.36], [-0.3, -0.62], [-0.14, -0.82], [-0.14, -0.9], [0, -1], [0.14, -0.9], [0.14, -0.82], [0.3, -0.62], [0.36, -0.36], [0.36, 0]];

const area = (rings, fill, stroke = null, width = 0, dash = null) => ({ op: 'area', rings, fill, stroke, width, dash });
const lines = (list, color, width, dash = null, cap = 'round') => ({ op: 'lines', lines: list, color, width, dash, cap });

/** measure(text, { size, odia, weight }) -> width in pixels. */
export function createScene({ world, places, measure }) {
  const { coverage, bounds } = world.meta;
  const box = bbox(coverage);
  const mapped = [[[bounds.minX, bounds.minZ], [bounds.minX, bounds.maxZ], [bounds.maxX, bounds.maxZ], [bounds.maxX, bounds.minZ]]];
  const model = [coverage];

  // ---- unchanging geometry ------------------------------------------------------------------------------------------
  // Not even-odd: where two outlines of a layer overlap, that rule would cut a hole.
  const ringsOf = (list) => list.flatMap((o) => [o.outer, ...(o.holes ?? []).map((h) => [...h].reverse())]);
  const greens = ringsOf(world.green.areas);
  const waters = ringsOf(world.water);
  const plazas = ringsOf(world.ground.filter((g) => g.kind === 'plaza'));
  const planted = ringsOf(world.ground.filter((g) => g.kind === 'garden' || g.kind === 'grass')); // also the beds left open in a plaza
  const precincts = Object.values(world.landmarks).filter((l) => l.precinct).map((l) => l.precinct.ring);

  const tiles = new Map();
  const monuments = [];
  for (const b of world.buildings) {
    if (b.landmark) {
      monuments.push(b.ring);
      continue;
    }
    const m = bbox(b.ring);
    const key = `${Math.floor((m.minX + m.maxX) / 2 / TILE)},${Math.floor((m.minZ + m.maxZ) / 2 / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, { box: { ...m }, near: [], far: [] });
    const t = tiles.get(key);
    Object.assign(t.box, { minX: Math.min(t.box.minX, m.minX), minZ: Math.min(t.box.minZ, m.minZ), maxX: Math.max(t.box.maxX, m.maxX), maxZ: Math.max(t.box.maxZ, m.maxZ) });
    (b.backdrop ? t.far : t.near).push(b.ring);
  }
  // Landmarks whose outline is known only as a footprint, not as a building of the building layer.
  for (const [key, l] of Object.entries(world.landmarks)) {
    if (l.footprint && !l.precinct?.ring && !world.buildings.some((b) => b.landmark === key) && !world.water.some((w) => w.landmark === key)) monuments.push(l.footprint);
  }

  const streets = new Map(STREETS.map((s) => [s.style, new Map()]));
  const paths = [];
  for (const e of world.streets.edges) {
    const style = streetStyle(e, world);
    if (style === 'path') paths.push(e.pts);
    else {
      const w = Math.round(e.width * 2) / 2;
      const group = streets.get(style);
      if (!group.has(w)) group.set(w, []);
      group.get(w).push(e.pts);
    }
  }

  const gates = Object.values(world.landmarks).flatMap((l) => (l.precinct?.gates ?? []).map((g) => {
    const along = [-g.outDir[1], g.outDir[0]];
    const h = g.width / 2;
    return { name: g.name, at: g.at, out: g.outDir, line: [[g.at[0] - along[0] * h, g.at[1] - along[1] * h], [g.at[0] + along[0] * h, g.at[1] + along[1] * h]] };
  }));
  const gateLines = gates.map((g) => g.line);

  // ---- names --------------------------------------------------------------------------------------------------------
  const rankOf = (style) => ['main', 'street', 'footOnly', 'path', 'private', 'beyond'].indexOf(style);
  const chains = chainStreets(world.streets.edges, (e) => places.streetName(e))
    .map((c) => ({ ...c, length: c.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c.pts[i - 1][0], p[1] - c.pts[i - 1][1]) : 0), 0) }))
    .sort((a, b) => rankOf(a.cls === 'primary' || a.cls === 'secondary' ? 'main' : 'street') - rankOf(b.cls === 'primary' || b.cls === 'secondary' ? 'main' : 'street') || b.length - a.length);

  const spots = Object.entries(world.landmarks).flatMap(([key, l]) => {
    if (world.water.some((w) => w.landmark === key && places.isTank(w))) return []; // the water carries the name
    const main = MAIN_LANDMARKS.includes(key);
    const minor = /^shrine_/.test(key);
    const name = places.landmarkName(key);
    return [{ key, at: l.anchor, ...name, main, minor, named: name.en !== 'Shrine', ring: l.precinct?.ring ?? l.footprint ?? null }];
  });
  spots.sort((a, b) => MAIN_LANDMARKS.indexOf(b.key) - MAIN_LANDMARKS.indexOf(a.key) || a.minor - b.minor || a.en.localeCompare(b.en, 'en'));

  const rooms = (list, inside) => list.map((o) => {
    const b = bbox(o.outer);
    const best = roomiest(o.outer, o.holes ?? [], (x, z) => inside(o, x, z), (r, x, z) => closestOnRing(r, x, z).d, b);
    return { ...best, box: b, item: o };
  });
  const tanks = rooms(world.water.filter((w) => w.name && w.kind !== 'stream' && w.kind !== 'drain' && w.kind !== 'canal'), (o, x, z) => containsWithHoles(o.outer, o.holes, x, z));
  const parks = rooms(world.green.areas.filter((g) => g.name), (o, x, z) => contains(o.outer, x, z));
  const pois = world.pois.filter((p) => PUBLIC_POIS[p.kind]);

  /** Further places for a name in a large area: about `gap` metres apart and `clear` metres from every bank. */
  function repeats(room, gap, clear) {
    const out = [];
    const { box: b, item: o } = room;
    for (let i = Math.floor((b.minX - room.x) / gap); i <= (b.maxX - room.x) / gap; i++) {
      for (let j = Math.floor((b.minZ - room.z) / gap); j <= (b.maxZ - room.z) / gap; j++) {
        const p = [room.x + i * gap, room.z + j * gap];
        if ((i || j) && containsWithHoles(o.outer, o.holes, ...p) && [o.outer, ...(o.holes ?? [])].every((r) => closestOnRing(r, ...p).d > clear)) out.push(p);
      }
    }
    return out;
  }

  const shown = (s, scale) => s.main || scale >= (s.minor ? FROM.shrine : FROM.landmark);
  const tower = (s) => (s.main ? 17 : s.minor ? 9 : 12);

  /** Sideways places first: names read best beside a sign, then below and above it. */
  const around = (h, w = h * 0.36) => {
    const g = 4;
    const mid = -h / 2;
    return [[w + g, mid, -1, 0], [-w - g, mid, 1, 0], [0, g, 0, -1], [0, -h - g, 0, 1], [w + g, g, -1, -1], [-w - g, g, 1, -1], [w + g, -h, -1, 1], [-w - g, -h, 1, 1]];
  };

  function placeNames(scale, k, signs) {
    const board = new Board();
    for (const s of signs) board.add(makeBox(s.x * scale, s.z * scale - s.up, s.w, s.h)); // a sign must not hide a name
    const names = [];
    const put = (label, style) => label && names.push({ ...label, ...style });
    const px = (p) => [p[0] * scale, p[1] * scale];

    // Places around a sign, near ones first. With large text or beside a pin the nearest can all be taken.
    const about = (h, ...steps) => steps.flatMap((more) => around(h + more));

    for (const s of spots) {
      if (!shown(s, scale)) continue;
      const [x, y] = px(s.at);
      const h = tower(s);
      board.add(makeBox(x, y - h / 2 + h * 0.2, h * 0.9, h * 1.1));
    }
    for (const s of spots.filter((q) => q.main)) {
      const [x, y] = px(s.at);
      const h = tower(s);
      put(placeSpot(board, { kind: 'main', x, y: y + h * 0.2, en: s.en, or: s.or, size: SIZE.main * k, weight: 700, places: about(h, 0, 12, 26, 44, 66), wrapAt: 150 * k, id: s.key }, measure), { color: MAP.text });
    }
    for (const r of tanks) {
      const { item } = r;
      const { en, or } = places.waterName(item);
      const main = MAIN_LANDMARKS.includes(item.landmark);
      const size = (main ? SIZE.main : SIZE.water) * k;
      const block = { kind: 'water', en, or, size, weight: 600, wrapAt: 130 * k, id: item.id };
      const need = blockSize(block, measure);
      const inside = Math.hypot(need.w, need.h) / 2 < r.d * scale * 1.12;
      const [x, y] = px([r.x, r.z]);
      if (inside) put(placeSpot(board, { ...block, x, y, places: [[0, 0, 0, 0]] }, measure), { color: MAP.waterText, plain: true });
      else if (main || scale >= FROM.landmark) {
        const [w, h] = [((r.box.maxX - r.box.minX) * scale) / 2 + 4, ((r.box.maxZ - r.box.minZ) * scale) / 2 + 4];
        const [mx, my] = [((r.box.minX + r.box.maxX) / 2) * scale, ((r.box.minZ + r.box.maxZ) / 2) * scale];
        const beside = [[w, 0, -1, 0], [-w, 0, 1, 0], [0, h, 0, -1], [0, -h, 0, 1]];
        // The great tank keeps its name on the water even where the letters reach over the bank.
        put(placeSpot(board, { ...block, x: mx, y: my, places: main ? [[x - mx, y - my, 0, 0], ...beside] : beside }, measure), { color: MAP.waterText });
      }
      // A tank wider than the window would lose its name: repeat it where the water is broad enough.
      if (inside) {
        for (const p of repeats(r, REPEAT / scale, (Math.hypot(need.w, need.h) / 2 + 12) / scale)) {
          put(placeSpot(board, { ...block, x: p[0] * scale, y: p[1] * scale, places: [[0, 0, 0, 0]] }, measure), { color: MAP.waterText, plain: true });
        }
      }
    }
    names.push(...placeStreets(board, chains, { scale, size: SIZE.street * k, weight: 600, measure }).map((l) => ({ ...l, color: MAP.text })));
    for (const s of spots.filter((q) => !q.main && q.named && shown(q, scale))) {
      const [x, y] = px(s.at);
      const h = tower(s);
      put(placeSpot(board, { kind: s.minor ? 'shrine' : 'landmark', x, y: y + h * 0.2, en: s.en, or: s.or, size: (s.minor ? SIZE.shrine : SIZE.landmark) * k, weight: s.minor ? 400 : 600, places: s.minor ? around(h) : about(h, 0, 14, 28), wrapAt: 120 * k, id: s.key }, measure), { color: s.minor ? MAP.text2 : MAP.text });
    }
    if (scale >= FROM.parkName) {
      for (const r of parks) {
        const [x, y] = px([r.x, r.z]);
        put(placeSpot(board, { kind: 'park', x, y, en: r.item.name, or: r.item.nameOr ?? null, size: SIZE.park * k, weight: 600, places: [[0, 0, 0, 0], [0, 14, 0, 0], [0, -14, 0, 0]], wrapAt: 100 * k, id: r.item.id }, measure), { color: MAP.parkText });
      }
    }
    if (scale >= FROM.gate) {
      for (const g of gates) {
        const [x, y] = px([g.at[0] + g.out[0] * 2.5, g.at[1] + g.out[1] * 2.5]);
        put(placeSpot(board, { kind: 'gate', x, y, en: g.name, or: null, size: SIZE.gate * k, weight: 400, places: [[g.out[0] * 6, g.out[1] * 6, -Math.sign(Math.round(g.out[0])), -Math.sign(Math.round(g.out[1]))], [0, 8, 0, -1], [0, -8, 0, 1]], id: g.name }, measure), { color: MAP.text2 });
      }
    }
    if (scale >= FROM.poi) {
      for (const p of pois) {
        const [x, y] = px([p.x, p.z]);
        board.add(makeBox(x, y, 7, 7));
        const label = placeSpot(board, { kind: 'poi', x, y, en: PUBLIC_POIS[p.kind], or: null, size: SIZE.poi * k, weight: 400, places: [[8, 0, -1, 0], [-8, 0, 1, 0], [0, 8, 0, -1], [0, -8, 0, 1]], wrapAt: 130 * k, id: p.id }, measure);
        put(label, { color: MAP.text2, dot: [x, y] });
      }
    }
    return { names, boxes: board.boxes };
  }

  let kept = null;
  /** Room taken by the player's sign and the pins, in pixels around a place of the world. */
  function signsOf({ me, stops = [], goal, chosen }) {
    const pin = ([x, z], big) => ({ x, z, up: big ? 16 : 13, w: big ? 24 : 21, h: big ? 34 : 28 });
    return [me && { x: me.x, z: me.z, up: 0, w: 32, h: 32 }, ...stops.map((s) => pin(s.at)), goal && pin(goal), chosen && pin(chosen, true)].filter(Boolean);
  }

  /**
   * Names for a zoom level, placed once per level and set of signs. Positions are world metres times the scale.
   * extras: { me, stops, goal, chosen } as for draw().
   */
  function names(scale, textScale = 1, extras = {}) {
    const signs = signsOf(extras);
    const key = [scale, textScale, ...signs.flatMap((s) => [s.x, s.z, s.h])].join();
    if (kept?.key !== key) kept = { key, scale, ...placeNames(scale, textScale, signs) };
    return kept;
  }

  // ---- drawing ------------------------------------------------------------------------------------------------------
  const visible = (b, v) => {
    const [x0, z0] = toWorld(v, 0, 0);
    const [x1, z1] = toWorld(v, v.width, v.height);
    return b.minX < x1 && b.maxX > x0 && b.minZ < z1 && b.maxZ > z0;
  };

  function drawLand(v) {
    const out = [{ op: 'clear', fill: MAP.outside }, area(mapped, MAP.beyond), area(model, MAP.land)];
    out.push(area(planted, MAP.park), area(greens, MAP.park, MAP.parkLine, 1), area(plazas, MAP.plaza), area(precincts, MAP.precinct));
    // Streams and canals come in pieces, one for each water level. The bank line goes under the water, or every joint would show.
    out.push(area(waters, null, MAP.waterLine, 2), area(waters, MAP.water));
    const seen = [...tiles.values()].filter((t) => visible(t.box, v));
    const line = v.scale >= FROM.outline ? MAP.buildingLine : null;
    for (const t of seen) if (t.far.length) out.push(area(t.far, MAP.backdrop));
    for (const t of seen) if (t.near.length) out.push(area(t.near, MAP.building, line, 0.8));
    const width = (w, s) => Math.max(s.least, w * v.scale);
    for (const s of STREETS) for (const [w, list] of streets.get(s.style)) out.push(lines(list, s.casing, width(w, s) + 1.6));
    for (const s of STREETS) for (const [w, list] of streets.get(s.style)) out.push(lines(list, s.fill, width(w, s)));
    out.push(lines(paths, MAP.path, Math.max(1.4, Math.min(2.4, v.scale * 1.2)), [5, 3.5], 'butt'));
    out.push(area(precincts, null, MAP.precinctLine, Math.max(1.6, Math.min(4, v.scale * 1.1))));
    out.push(lines(gateLines, MAP.land, Math.max(3.2, Math.min(7, v.scale * 2)), null, 'butt'));
    out.push(area(monuments, MAP.monument, MAP.monumentLine, 0.8));
    out.push(area(model, null, MAP.edge, 2, [10, 6]));
    return out;
  }

  /** covered = boxes of the map's frame in screen pixels: a name that would lie half under one is left out. */
  function drawNames(v, k, extras, covered) {
    const out = [];
    const { names: list } = names(v.scale, k, extras);
    const dx = v.width / 2 - v.cx * v.scale;
    const dy = v.height / 2 - v.cz * v.scale;
    const near = (x, y, r) => x + dx > -r && x + dx < v.width + r && y + dy > -r && y + dy < v.height + r;
    for (const s of spots) {
      const [x, y] = [s.at[0] * v.scale, s.at[1] * v.scale];
      if (!shown(s, v.scale) || !near(x, y, 30)) continue;
      const h = tower(s);
      out.push({ op: 'poly', pts: TOWER.map(([u, w]) => [x + dx + u * h, y + dy + h * 0.2 + w * h]), fill: s.minor ? MAP.monument : MAP.monumentLine, stroke: MAP.halo, width: 1.2 });
    }
    for (const l of list) {
      if (!near(l.box.x, l.box.y, l.box.r)) continue;
      const on = { ...l.box, x: l.box.x + dx, y: l.box.y + dy };
      if (covered.some((b) => touch(b, on, 2))) continue;
      if (l.dot) out.push({ op: 'disc', x: l.dot[0] + dx, y: l.dot[1] + dy, r: 3, fill: MAP.text2, stroke: MAP.halo, width: 1 });
      for (const row of l.rows) {
        const [ux, uy] = [Math.cos(row.angle), Math.sin(row.angle)];
        let at = -row.width / 2;
        for (const run of row.runs) {
          const m = at + run.width / 2;
          out.push({ op: 'text', x: row.x + dx + ux * m, y: row.y + dy + uy * m, angle: row.angle, text: run.text, odia: run.odia, size: l.size, weight: l.weight ?? 400, color: l.color, halo: l.plain ? null : MAP.halo });
          at += run.width + (row.gap ?? 0);
        }
      }
    }
    return out;
  }

  /** The way, { done, ahead } as lists of lines: the part behind the player pale, the part ahead strong. */
  function drawWay(way) {
    const out = [];
    const [done, ahead] = [way.done, way.ahead].map((l) => (l ?? []).filter((pts) => pts.length > 1));
    if (done.length) out.push(lines(done, MAP.routeCasing, 6), lines(done, MAP.routeDone, 3.5));
    if (ahead.length) out.push(lines(ahead, MAP.routeCasing, 8), lines(ahead, MAP.route, 4.6));
    return out;
  }

  function drawPin(v, at, text, chosen) {
    const [x, y] = toScreen(v, at[0], at[1]);
    const h = chosen ? 26 : 22;
    const out = [{ op: 'poly', pts: [[x, y], [x - 7, y - h + 9], [x + 7, y - h + 9]], fill: MAP.pin }, { op: 'disc', x, y: y - h + 4, r: chosen ? 10 : 8.5, fill: MAP.pin, stroke: MAP.halo, width: 1.6 }];
    if (text) out.push({ op: 'text', x, y: y - h + 4, angle: 0, text, odia: false, size: 12, weight: 700, color: MAP.halo, halo: null });
    else out.push({ op: 'disc', x, y: y - h + 4, r: 3, fill: MAP.halo });
    return out;
  }

  function drawMe(v, me) {
    const [x, y] = toScreen(v, me.x, me.z);
    const [fx, fy] = [-Math.sin(me.yaw), -Math.cos(me.yaw)];
    const at = (f, s) => [x + fx * f - fy * s, y + fy * f + fx * s];
    return [
      { op: 'disc', x, y, r: 17, fill: MAP.meGlow, alpha: 0.72 },
      { op: 'poly', pts: [at(16, 0), at(-10, 10.5), at(-5, 0), at(-10, -10.5)], fill: MAP.me, stroke: MAP.meLine, width: 2.4 },
    ];
  }

  /** The credit in as many rows as the free width asks for. It has to be readable as a whole, on every window. */
  function creditRows(credit, size, most) {
    const fits = (text) => measure(text, { size, odia: false, weight: 400 }) <= most;
    const rows = [];
    const add = (piece) => {
      const longer = rows.length ? `${rows[rows.length - 1]} ${piece}` : null;
      if (longer && fits(longer)) rows[rows.length - 1] = longer;
      else rows.push(piece);
    };
    // A name stays on one row where it can. Some licences ask for a whole sentence: that breaks between words.
    for (const part of credit.split(/(?<=;) /)) (fits(part) ? [part] : part.split(' ')).forEach(add);
    return rows;
  }

  /**
   * Scale bar, north sign and the credit the map licences ask for: { commands, boxes }, boxes = what they cover.
   * inset = pixels covered by panels.
   */
  function drawFrame(v, { units, credit, inset, k }) {
    const size = SIZE.fine * k;
    const right = v.width - (inset.right ?? 0) - 14;
    const low = v.height - (inset.bottom ?? 0) - 12;
    const commands = [];
    const boxes = [];
    const plate = (x0, y0, x1, y1) => {
      commands.push({ op: 'poly', pts: [[x0, y0], [x0, y1], [x1, y1], [x1, y0]], fill: MAP.halo });
      boxes.push(makeBox((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0));
    };
    const word = (text, x, y, weight, color) => commands.push({ op: 'text', x, y, angle: 0, text, odia: false, size, weight, color, halo: null });

    const rows = credit ? creditRows(credit, size, right - (inset.left ?? 0) - 24) : [];
    const lead = size * 1.25;
    const top = low - rows.length * lead;
    if (rows.length) {
      const widths = rows.map((text) => measure(text, { size, odia: false, weight: 400 }));
      plate(right - Math.max(...widths) - 10, top, right + 6, low + 5);
      rows.forEach((text, i) => word(text, right - widths[i] / 2, top + lead * (i + 0.64), 400, MAP.text2));
    }

    const metres = units === 'imperial' ? [30.48, 60.96, 152.4, 304.8] : [20, 50, 100, 200, 500];
    const long = metres.filter((m) => m * v.scale <= 150).pop() ?? metres[0];
    const w = long * v.scale;
    const y = top - size * 0.65;
    plate(right - w - 10, y - size * 1.9, right + 6, y + 8);
    word(units === 'imperial' ? `${Math.round(long * 3.28084)} ft` : distance(long, units), right - w / 2, y - size * 0.75, 600, MAP.text);
    commands.push({ op: 'poly', pts: [[right - w, y], [right, y], [right, y + 3], [right - w, y + 3]], fill: MAP.text });

    const nx = right - 10;
    const ny = (inset.top ?? 0) + 30;
    commands.push({ op: 'disc', x: nx, y: ny, r: 18, fill: MAP.halo });
    commands.push({ op: 'poly', pts: [[nx, ny - 14], [nx - 5, ny - 2], [nx + 5, ny - 2]], fill: MAP.text });
    commands.push({ op: 'text', x: nx, y: ny + 7, angle: 0, text: 'N', odia: false, size: 13, weight: 700, color: MAP.text, halo: null });
    boxes.push(makeBox(nx, ny, 36, 36));
    return { commands, boxes };
  }

  return {
    box,
    names,
    /** Text widths have changed (a font arrived): place the names again. */
    forget() {
      kept = null;
    },

    /**
     * Everything for one drawing. extras: { me: { x, z, yaw }, way: { ahead, done }, stops: [{ at, text }], goal: [x, z],
     * chosen: [x, z], units, credit, inset: { left, right, top, bottom }, textScale }
     */
    draw(v, extras = {}) {
      const { me, way, stops = [], goal, chosen, units = 'metric', credit = '', inset = {}, textScale = 1 } = extras;
      const frame = drawFrame(v, { units, credit, inset, k: textScale });
      const out = [...drawLand(v)];
      if (way) out.push(...drawWay(way));
      out.push(...drawNames(v, textScale, extras, frame.boxes));
      for (const s of stops) out.push(...drawPin(v, s.at, s.text, false));
      if (goal) out.push(...drawPin(v, goal, null, false));
      if (chosen) out.push(...drawPin(v, chosen, null, true));
      if (me) out.push(...drawMe(v, me));
      out.push(...frame.commands);
      return out;
    },

    /** The landmark, tank or park whose sign or name lies under a point of the screen: { key, at } or null. */
    pick(v, px, py) {
      const x = px - v.width / 2 + v.cx * v.scale;
      const y = py - v.height / 2 + v.cz * v.scale;
      let best = null;
      for (const s of spots) {
        if (!shown(s, v.scale)) continue;
        const d = Math.hypot(s.at[0] * v.scale - x, s.at[1] * v.scale - y);
        if (d < 18 && (!best || d < best.d)) best = { d, key: s.key, at: s.at };
      }
      if (best) return { key: best.key, at: best.at };
      for (const l of kept?.scale === v.scale ? kept.names : []) {
        const b = l.box;
        const [dx, dy] = [x - b.x, y - b.y];
        if (Math.abs(dx * b.ux + dy * b.uy) > b.hw + 3 || Math.abs(-dx * b.uy + dy * b.ux) > b.hh + 3) continue;
        const spot = spots.find((s) => s.key === l.id);
        if (spot) return { key: spot.key, at: spot.at };
        const place = [...tanks, ...parks].find((r) => r.item.id === l.id);
        if (place) return { key: place.item.landmark ?? null, at: [place.x, place.z] };
      }
      return null;
    },
  };
}

/** Legend rows: [label, commands for a swatch of w by h pixels]. The colours are the map's own. */
export function legend(w = 34, h = 18) {
  const mid = h / 2;
  const box = [[2, 2], [2, h - 2], [w - 2, h - 2], [w - 2, 2]];
  const street = (style) => {
    const s = STREETS.find((q) => q.style === style);
    const t = style === 'main' ? 5 : 3.5;
    const bar = (r) => [[2, mid - r], [2, mid + r], [w - 2, mid + r], [w - 2, mid - r]];
    return [{ op: 'poly', pts: bar(t + 1), fill: s.casing }, { op: 'poly', pts: bar(t), fill: s.fill }];
  };
  const dashes = (color, n, r) => Array.from({ length: n }, (_, i) => {
    const step = (w - 4) / n;
    return { op: 'poly', pts: [[2 + i * step, mid - r], [2 + i * step, mid + r], [2 + (i + 0.62) * step, mid + r], [2 + (i + 0.62) * step, mid - r]], fill: color };
  });
  const patch = (fill, stroke) => [{ op: 'poly', pts: box, fill, stroke, width: 1.2 }];
  return [
    [T.legend.mainStreet, street('main')],
    [T.legend.street, street('street')],
    [T.legend.footOnly, street('footOnly')],
    [T.legend.path, dashes(MAP.path, 5, 1)],
    [T.legend.privateStreet, street('private')],
    [T.legend.water, patch(MAP.water, MAP.waterLine)],
    [T.legend.park, patch(MAP.park, MAP.parkLine)],
    [T.legend.precinct, patch(MAP.precinct, MAP.precinctLine)],
    [T.legend.monument, [{ op: 'poly', pts: TOWER.map(([x, y]) => [w / 2 + x * 15, h - 2 + y * 15]), fill: MAP.monumentLine }]],
    [T.legend.building, patch(MAP.building, MAP.buildingLine)],
    [T.legend.route, [{ op: 'poly', pts: [[2, mid - 2.4], [2, mid + 2.4], [w - 2, mid + 2.4], [w - 2, mid - 2.4]], fill: MAP.route }]],
    [T.legend.edge, dashes(MAP.edge, 3, 1.2)],
  ];
}
