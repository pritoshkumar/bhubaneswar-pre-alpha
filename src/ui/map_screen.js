// Selection previews a route. Guidance, driver instructions and on-foot quick travel are separate actions.
import { bbox } from '../shared/poly.js';
import { eligibleDestination } from './direct.js';
import { mapCredit } from './about.js';
import { focusables, trapTab } from './dom.js';
import { distance, minutes } from './format.js';
import { createMeasure, createPainter, fitCanvas } from './map/canvas.js';
import { createScene, legend } from './map/scene.js';
import { centre, limit, pan, show, zoomAt } from './map/view.js';
import { endOf } from './places.js';
import { T, by } from './strings.js';
import { MAP } from './theme.js';
import { cutLine, makeLine } from './turns.js';

const FIRST_SCALE = 1.5; // pixels per metre when the map is opened for the first time
const STEP = 90; // pixels per press of an arrow key
const ZOOM = 1.35;
const FAR = 12; // metres between a chosen spot and the end of the way that are worth a remark
const FAR_RIDE = 40; // the same for a ride, which always ends at the side of a street
const FAR_SPOT = 6; // the same for a walk to a bare spot of the map, in a straight line
const SLIP = 5; // pixels the mouse may move between press and release and still mean a click

/** What the card says about the end of a walk to a bare spot: '' when it is close, null for every other goal, mode or missing route. */
export function spotNote(goal, route, mode, units) {
  if (mode !== 'foot' || !route || !goal.id.startsWith('spot:')) return null;
  const [x, z] = route.to.at;
  const metres = Math.hypot(x - goal.foot[0], z - goal.foot[1]);
  return metres > FAR_SPOT ? T.map.spotEnds(distance(metres, units)) : '';
}

/** act: { close(), guideTo(goal), follow(tour), skip(), stop() } */
export function createMapScreen({ dom, root, win, world, nav, places, guide, settings, act }) {
  const { el, button, name } = dom;
  const town = el('canvas.town', { tabindex: '0', role: 'application', 'aria-label': T.map.canvas });
  const ctx = town.getContext?.('2d') ?? null;
  const measure = ctx ? createMeasure(ctx) : (text, { size }) => text.length * size * 0.55;
  const paint = ctx && createPainter(ctx, () => new win.Path2D());
  const scene = createScene({ world, places, measure });
  const credit = mapCredit(world);

  let view = { cx: 0, cz: 0, scale: FIRST_SCALE, width: 0, height: 0 };
  let inset = {};
  let player = null;
  let chosen = null; // { goal, route, mode } or { tour }
  let tab = 'places';
  let wanted = '';
  let dirty = false;
  let grab = null; // a drag: { x, y, far }

  // ---- side panel ---------------------------------------------------------------------------------------------------
  const search = el('input', { type: 'search', placeholder: T.map.filter, 'aria-label': T.map.filter, on: { input: () => {
    wanted = search.value.trim().toLowerCase();
    fillList();
  } } });
  const tabs = { places: tabButton('places', T.map.places), walks: tabButton('walks', T.map.walks) };
  const list = el('ul.list', { id: 'otb-list', style: { 'min-height': '4em' } });
  const card = el('div.card', { 'aria-live': 'polite', style: { 'overflow-y': 'auto', 'max-height': '55%', 'flex-shrink': '0' } });
  const side = el('div.side', { style: { 'overflow-y': 'auto' } },
    el('header', {}, el('h2', { id: 'otb-map' }, T.map.title), el('div.bar', { role: 'tablist' }, tabs.places, tabs.walks), search),
    list, card);
  const zoom = el('div.zoom', {},
    button('+', () => zoomBy(ZOOM), { 'aria-label': T.map.zoomIn, title: T.map.zoomIn }),
    button('−', () => zoomBy(1 / ZOOM), { 'aria-label': T.map.zoomOut, title: T.map.zoomOut }),
    button('◎', goHome, { 'aria-label': T.map.centre, title: T.map.centre }));
  const key = el('details.legend', {}, el('summary', {}, T.map.legend), el('ul', {}, legend().map(([label, commands]) => {
    const swatch = el('canvas', { 'aria-hidden': 'true' });
    const c = swatch.getContext?.('2d');
    if (c) {
      const { ratio } = fitCanvas(swatch, 34, 18, 2);
      createPainter(c, () => new win.Path2D())({ width: 34, height: 18, scale: 1, cx: 17, cz: 9 }, commands, ratio);
    }
    return el('li', {}, swatch, label);
  })));
  const box = el('div.map', { hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'otb-map' }, town, key, zoom, side);
  root.append(box);

  function tabButton(id, text) {
    return button(text, () => {
      tab = id;
      fillList();
    }, { role: 'tab', 'aria-controls': 'otb-list' });
  }

  const crow = (at) => Math.hypot(at[0] - player.x, at[1] - player.z);

  function fillList() {
    for (const [id, node] of Object.entries(tabs)) node.setAttribute('aria-selected', String(id === tab));
    search.hidden = tab !== 'places';
    const units = settings.get('units');
    const entry = (on, content, click) => el('li', {}, button(content, click, { 'aria-pressed': String(on) }));
    const placeRow = (g) => entry(chosen?.goal?.id === g.id, [el('span', {}, g.en), g.or ? el('span.or', { lang: 'or' }, g.or) : null, el('small', {}, T.map.away(distance(crow(g.foot), units)))], () => choose(g));
    const walkRow = (t) => entry(chosen?.tour?.id === t.id, [el('span', {}, t.en), el('small', {}, T.map.walk(t.stops.length, distance(t.length, units), by(t.by)))], () => chooseTour(t));
    const rows = tab === 'places'
      ? places.goals.filter((g) => `${g.en} ${g.or ?? ''}`.toLowerCase().includes(wanted)).map(placeRow)
      : places.tours.filter((t) => !t.check).map(walkRow);
    const checks = tab === 'walks' ? places.tours.filter((t) => t.check).map(walkRow) : [];
    if (checks.length) rows.push(el('li', {}, el('h3', {}, T.map.checks)), ...checks);
    list.replaceChildren(...(rows.length ? rows : [el('li', {}, T.map.nothing)]));
  }

  /** Mode of travel for a route chosen now. */
  const modeNow = () => (player.mode === 'foot' || !player.ride ? 'foot' : player.ride.kind);

  function choose(goal) {
    const mode = modeNow();
    chosen = { goal, mode, route: nav.route([player.x, player.z], endOf(goal, mode), mode, { hired: player.mode === 'passenger' }) };
    const line = chosen.route?.pts?.length > 1 ? chosen.route.pts : [[player.x, player.z], goal.foot];
    view = limit(show(view, padded(bbox(line), 30), inset, 3), scene.box, inset);
    refresh();
  }

  function chooseTour(tour) {
    chosen = { tour };
    view = limit(show(view, padded(bbox([...tour.lines.flat(), ...tour.stops.map((s) => s.foot)]), 60), inset, 3), scene.box, inset);
    refresh();
  }

  function refresh() {
    fillList();
    fillCard();
    dirty = true;
  }

  function fillCard() {
    const units = settings.get('units');
    const out = [];
    if (chosen?.goal) {
      const { goal, route, mode } = chosen;
      out.push(el('h3', {}, name(goal.en, goal.or)));
      out.push(el('p', {}, route ? T.map.route(distance(route.length, units), minutes(route.seconds), by(mode)) : T.map.noRoute(by(mode))));
      const gap = Math.max(route?.to?.snap ?? 0, (mode === 'foot' && goal.away?.metres) || 0);
      const spot = spotNote(goal, route, mode, units);
      if (mode !== 'foot' && route) out.push(el('p.foot', {}, gap > FAR_RIDE ? T.map.rideEnds(distance(gap, units)) : (goal.note ?? T.map.dropOff)));
      else if (spot !== null) out.push(spot ? el('p.foot', {}, spot) : null);
      else if (gap > FAR) out.push(el('p.foot', {}, T.map.endsBefore(distance(gap, units))));
      out.push(el('div.bar', {}, button(player.mode === 'passenger' ? T.map.tellDriver : T.map.guideMe, () => act.guideTo(goal), { main: true, disabled: !route }), stopButton()));
      const id = goal.id;
      if (places.goals.includes(goal) && eligibleDestination(world, nav, id)) {
        const walking = player.phase === 'foot';
        const status = el('p.foot', { role: 'status' }, walking
          ? 'Quick travel ends guidance and puts you on a nearby street or path.'
          : 'Get off your ride to use quick travel.');
        out.push(el('div.bar', {}, button('Go straight there', async () => {
          if (!eligibleDestination(world, nav, id) || !await act.travel(id)) status.textContent = 'No safe arrival available. Try another place or use directions.';
        }, { disabled: !walking })), status);
      }
    } else if (chosen?.tour) {
      const { tour } = chosen;
      const [first] = tour.stops;
      const far = crow(first.foot);
      out.push(el('h3', {}, tour.en), el('p', {}, T.map.route(distance(tour.length, units), minutes(tour.seconds), by(tour.by))));
      if (tour.note) out.push(el('p', {}, tour.note));
      out.push(el('ol.facts', {}, tour.stops.map((s) => el('li', {}, name(s.en, s.or)))));
      if (far > FAR * 2) out.push(el('p.foot', {}, T.map.beginsAt(first.en, distance(far, units))));
      if (tour.missing.length) out.push(el('p.foot', {}, T.map.leftOut(tour.missing.join(', '))));
      out.push(el('div.bar', {}, button(T.map.follow, () => act.follow(tour), { main: true, disabled: player.mode === 'passenger' }), stopButton()));
      if (player.mode === 'passenger') out.push(el('p.foot', {}, T.map.walkFirst));
    } else if (guide.active && guide.goal) {
      out.push(el('h3', {}, name(guide.goal.en, guide.goal.or)));
      if (guide.tour) out.push(el('p', {}, `${guide.tour.en}. ${T.guide.stop(guide.tour.index + 1, guide.tour.stops.length)}`));
      out.push(el('div.bar', {}, guide.tour ? button(T.map.skip, () => {
        act.skip();
        refresh();
      }) : null, stopButton()));
    } else out.push(el('p', {}, T.map.pick));
    if (!chosen?.goal) out.push(el('p.foot', {}, 'Select a place to preview directions or travel there on foot.'));
    out.push(el('div.bar', {}, button(T.map.back, act.close)));
    card.replaceChildren(...out.filter(Boolean));
    card.scrollTop = 0;
  }

  const stopButton = () => (guide.active ? button(T.map.stopGuidance, () => {
    act.stop();
    chosen = null;
    refresh();
  }) : null);

  // ---- the town -----------------------------------------------------------------------------------------------------
  const padded = (b, m) => ({ minX: b.minX - m, minZ: b.minZ - m, maxX: b.maxX + m, maxZ: b.maxZ + m });
  const middle = () => [((inset.left ?? 0) + view.width - (inset.right ?? 0)) / 2, ((inset.top ?? 0) + view.height - (inset.bottom ?? 0)) / 2];

  function zoomBy(factor, at = middle()) {
    view = zoomAt(view, factor, ...at, scene.box, inset);
    dirty = true;
  }

  function goHome() {
    view = limit(centre(view, player.x, player.z, Math.max(view.scale, FIRST_SCALE), inset), scene.box, inset);
    dirty = true;
  }

  function move(dx, dy) {
    view = limit(pan(view, dx, dy), scene.box, inset);
    dirty = true;
  }

  /** A place under a point of the screen: a landmark with its public arrival point, or the bare spot. */
  function pickAt(x, y) {
    const hit = scene.pick(view, x, y);
    const goal = hit?.key ? places.goals.find((g) => g.key === hit.key) : null;
    if (goal) choose(goal);
    else {
      const [wx, wz] = hit?.at ?? [view.cx + (x - view.width / 2) / view.scale, view.cz + (y - view.height / 2) / view.scale];
      if (world.inCoverage(wx, wz)) choose(places.spot(wx, wz));
    }
  }

  const at = (e) => {
    const r = town.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  town.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const [x, y] = at(e);
    grab = { x, y, far: 0 };
    town.setPointerCapture?.(e.pointerId);
    town.classList.add('drag');
  });
  town.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const [x, y] = at(e);
    grab.far += Math.hypot(x - grab.x, y - grab.y);
    if (grab.far > SLIP) move(x - grab.x, y - grab.y);
    Object.assign(grab, { x, y });
  });
  const drop = (e) => {
    town.classList.remove('drag');
    const was = grab;
    grab = null;
    if (was && e.type === 'pointerup' && was.far <= SLIP) pickAt(...at(e));
  };
  town.addEventListener('pointerup', drop);
  town.addEventListener('pointercancel', drop);
  town.addEventListener('wheel', (e) => {
    e.preventDefault();
    const lines = e.deltaMode === 1 ? 33 : 1; // some mice count in lines, not in pixels
    zoomBy(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * lines)) * 0.0016), at(e));
  }, { passive: false });
  town.addEventListener('focus', () => (dirty = true));
  town.addEventListener('blur', () => (dirty = true));

  const KEYS = {
    ArrowLeft: () => move(STEP, 0), ArrowRight: () => move(-STEP, 0), ArrowUp: () => move(0, STEP), ArrowDown: () => move(0, -STEP),
    '+': () => zoomBy(ZOOM), '=': () => zoomBy(ZOOM), '-': () => zoomBy(1 / ZOOM), Home: goHome, 0: goHome, Enter: () => pickAt(...middle()),
  };

  function measureBox() {
    const r = town.getBoundingClientRect();
    const s = side.getBoundingClientRect();
    const beside = s.height > r.height * 0.8; // on narrow windows the panel lies below the map
    const next = beside ? { left: s.width, top: 0, right: 0, bottom: 0 } : { left: 0, top: 0, right: 0, bottom: s.height };
    if (r.width !== view.width || r.height !== view.height || next.left !== inset.left || next.bottom !== inset.bottom) {
      view = { ...view, width: r.width, height: r.height };
      inset = next;
      dirty = true;
    }
  }

  function wayShown() {
    if (chosen?.goal) return chosen.route ? { ahead: [chosen.route.pts] } : null;
    if (chosen?.tour) return { ahead: chosen.tour.lines };
    if (player.trip) {
      const line = makeLine(player.trip.pts);
      return { ahead: [cutLine(line, player.trip.done, line.length)], done: [cutLine(line, 0, player.trip.done)] };
    }
    return guide.way;
  }

  function draw() {
    dirty = false;
    if (!paint || !view.width) return;
    const { ratio } = fitCanvas(town, view.width, view.height, Math.min(2, win.devicePixelRatio || 1));
    const commands = scene.draw(view, {
      me: player,
      way: wayShown(),
      stops: (chosen?.tour ?? (chosen ? null : guide.tour))?.stops.map((s, i) => ({ at: s.foot, text: String(i + 1) })) ?? [],
      goal: !chosen && guide.goal && !guide.tour ? guide.goal.foot : null,
      chosen: chosen?.goal ? endOf(chosen.goal, chosen.mode) : null,
      units: settings.get('units'),
      credit,
      inset,
      textScale: settings.get('textSize') / 100,
    });
    if (root.ownerDocument.activeElement === town) {
      const [x, y] = middle();
      for (const [w, h] of [[11, 1.2], [1.2, 11]]) commands.push({ op: 'poly', pts: [[x - w, y - h], [x - w, y + h], [x + w, y + h], [x + w, y - h]], fill: MAP.text, stroke: MAP.halo, width: 1 });
    }
    paint(view, commands, ratio);
  }

  return {
    box,
    get isOpen() {
      return !box.hidden;
    },

    open(p) {
      player = p;
      chosen = null;
      tab = 'places';
      wanted = '';
      search.value = '';
      box.hidden = false;
      measureBox();
      view = limit(centre(view, p.x, p.z, view.scale, inset), scene.box, inset);
      refresh();
      tabs.places.focus();
    },

    close() {
      box.hidden = true;
      grab = null;
      town.classList.remove('drag');
    },

    /** Once per frame while open. */
    update() {
      measureBox();
      if (dirty) draw();
    },

    /** The Odia letters have arrived: names have other widths now. */
    fontReady() {
      measure.forget?.();
      scene.forget();
      dirty = true;
    },

    choose,

    /** Every key press while the map is open. */
    key(event, isMapKey) {
      const typing = event.target === search;
      if (event.key === 'Escape' || (isMapKey && !typing)) {
        event.preventDefault();
        act.close();
      } else if (event.key === 'Tab') {
        if (trapTab(box, event)) event.preventDefault();
      } else if (event.target === town && KEYS[event.key] && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        KEYS[event.key]();
      }
      return true;
    },

    pad(step) {
      const all = focusables(box);
      const i = all.indexOf(root.ownerDocument.activeElement);
      if (step === 0) all[i]?.click();
      else all[(i + step + all.length) % all.length]?.focus();
    },
  };
}
