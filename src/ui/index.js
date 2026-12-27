// The interface: input, HUD, map, guidance, menus, saves. See docs/CONTRACT.md sections 7 and 9 and workers/ui/HANDOFF.md.
//
//   const ui = createUi({ root, world, nav, session, renderer, storage });
//   while (!ui.paused) session.advance(dt, () => ui.input.next());   one input object per fixed step
//   ui.update(session.state, dt);                                     once per frame, also while paused
//
// The interface reads session.state and calls session.save, load, restart, recover, setHeadBob and env.set. It never writes
// a position or a mode.
import { installStyle } from './css.js';
import { createDom, download, setText } from './dom.js';
import { directStart, goDirect } from './direct.js';
import { createGuide } from './guide.js';
import { createHud } from './hud.js';
import { createHudModel } from './hud_model.js';
import { attachInput, createInput, keyLabel } from './input.js';
import { createMapScreen } from './map_screen.js';
import { createEye, paintMarks } from './marks.js';
import { createMenus } from './menus.js';
import { perfReport, perfRows } from './perf.js';
import { createPlaces, createTracker, endOf } from './places.js';
import { recordingReport } from './recording.js';
import { AUTO, createSaves, loadInto, MAX_BYTES } from './saves.js';
import { createSettings } from './settings.js';
import { T } from './strings.js';

const AUTOSAVE = 60; // seconds of walking between two automatic saves
const PERF_EVERY = 0.5; // seconds
const STEP = 1 / 60; // seconds between two rows of a recording
const LEDGER = new URL('../../LICENSES/ledger.json', import.meta.url).href;
const ECHO = 250; // ms in which the Esc that freed the mouse must not close the menu it has just opened
const PATIENCE = 0.7; // seconds the ground ahead may still be loading before a word about it
const LOOSE = 0.8; // seconds without the mouse before the hint how to get it back

export function createUi({ root, world, nav, session, renderer = null, storage = null }) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const dom = createDom(doc);
  const { el, button } = dom;

  const box = el('div.otb');
  root.append(box);

  const settings = createSettings(storage);
  const saves = createSaves({ storage: storage ?? emptyStorage() });
  const places = createPlaces(world, nav);
  const guide = createGuide({ nav, world });
  const tracker = createTracker(places);
  const model = createHudModel();
  const canSetFov = typeof renderer?.setFov === 'function';

  let started = false;
  let busy = 0;
  let sinceSave = 0;
  let freedAt = -Infinity;
  let loose = 0; // seconds without the mouse; -1 = the hint about it was given
  let halted = 0; // seconds for which the ground ahead has been loading
  let afresh = false; // the figures start again with the next step on the street
  let licences = null;
  let layout = null; // printed letters of the keyboard in use, where the browser tells
  const player = () => session.state.player;

  // ---- layers, from the street upwards --------------------------------------------------------------------------------
  const marks = el('canvas.marks', { 'aria-hidden': 'true', hidden: true });
  box.append(marks);
  const hud = createHud({ dom, root: box, win });
  const perfTable = el('table');
  const record = session.telemetry ? button(T.perf.record, toggleRecording) : null;
  // A press on the panel is not a press on the street: it must not capture the mouse.
  const perf = el('div.perf', { hidden: true, role: 'group', 'aria-label': T.perf.title, on: { mousedown: (e) => e.stopPropagation() } },
    perfTable, button(T.perf.save, savePerf), renderer?.resetStats ? button(T.perf.afresh, () => (afresh = true)) : null, record);
  const preparing = el('div.busy', { hidden: true, role: 'status' }, T.menu.preparing);

  const input = createInput({ onCommand: command });
  input.setBindings(settings.keys);
  const map = createMapScreen({ dom, root: box, win, world, nav, places, guide, settings, act: { close: resume, guideTo, travel, follow: followTour, skip: () => guide.skip(player()), stop: () => guide.stop() } });
  const menus = createMenus({
    dom, root: box, world, session, settings, input, saves, places,
    facts: () => ({ started, canRecover: Boolean(player().canRecover), layout, canSetFov }),
    act: {
      resume, quit, openMap,
      start: (id) => begin(id),
      restart: (id) => begin(id),
      arrival: (id) => directStart(world, session, id),
      direct: async (id) => {
        if (!await travel(id)) menus.tell({ ok: false, text: 'Quick travel unavailable. Choose another place or try again on foot.' });
      },
      recover: () => (session.recover().ok ? { ok: true, text: T.menu.unstuck } : { ok: false, text: T.menu.stillStuck }),
      save: (place) => outcome(store(place), T.saves.saved),
      load: loadWalk,
      remove: (place) => outcome(saves.remove(place), T.saves.removed),
      exportSave,
      importFile,
      licences: () => licences,
    },
  });
  box.append(perf, preparing);

  const removeStyle = installStyle(doc, () => map.fontReady());
  const mouse = attachInput({ input, surface: doc.body, win, onKey, onAway, onFreed });

  // ---- open and closed ------------------------------------------------------------------------------------------------
  const isPaused = () => !started || busy > 0 || menus.page !== null || map.isOpen;

  /** After every opening and closing: the game listens only while nothing lies over the street. */
  function settle() {
    const paused = isPaused();
    input.setActive(!paused);
    hud.show(!paused);
    if (paused) {
      mouse.free();
      return;
    }
    doc.activeElement?.blur?.(); // the space bar brakes now; it must not press a button that still has the focus
    if (afresh) renderer.resetStats();
    afresh = false;
  }

  /** Back to the street, or to the first page as long as no walk has begun. */
  function resume() {
    map.close();
    if (started) menus.close();
    else menus.open('start');
    settle();
    loose = 0;
    if (started) mouse.capture();
  }

  function pause() {
    if (!started || isPaused()) return;
    autosave();
    menus.open('pause');
    settle();
  }

  function openMap() {
    menus.close();
    map.open(player());
    settle();
  }

  function command(id) {
    if (id === 'pause') pause();
    else if (id === 'map') openMap();
    else if (id === 'guide') model.recall();
    else if (id === 'perf') perf.hidden = !perf.hidden;
    else if (id === 'use') askDriver();
  }

  /** Seated and going nowhere, with a place already chosen: the "use" key tells the driver. */
  function askDriver() {
    const p = player();
    if (p.mode === 'passenger' && guide.goal && !['driving', 'arrived'].includes(p.trip?.status)) input.sendTo(endOf(guide.goal, p.ride.kind));
  }

  // ---- keys and mouse -------------------------------------------------------------------------------------------------
  function onKey(event) {
    if (busy) return true;
    // Some browsers report the Esc that freed the mouse as a key press as well.
    if (event.key === 'Escape' && win.performance.now() - freedAt < ECHO) return true;
    if (isPaused() && input.bindings.perf.includes(event.code) && menus.page !== 'controls' && event.target?.type !== 'search') {
      event.preventDefault();
      command('perf');
      return true;
    }
    if (map.isOpen) return map.key(event, input.bindings.map.includes(event.code));
    return menus.key(event);
  }

  function onAway() {
    if (started) pause();
  }

  function onFreed() {
    freedAt = win.performance.now();
    pause();
  }

  /** Gamepad in menus and on the map: up and down move the focus, A presses, B goes back. */
  let padBefore = null;
  function padMenus(pad) {
    const was = padBefore;
    padBefore = pad;
    if (!pad || !was || !isPaused() || busy) return;
    const on = (p, i) => p.buttons[i] > 0.5;
    const press = (i) => on(pad, i) && !on(was, i);
    const target = map.isOpen ? map : menus;
    const lean = (p) => (p.axes[1] > 0.6 ? 1 : p.axes[1] < -0.6 ? -1 : 0);
    if (press(12) || (lean(pad) === -1 && lean(was) !== -1)) target.pad(-1);
    if (press(13) || (lean(pad) === 1 && lean(was) !== 1)) target.pad(1);
    if (press(0)) target.pad(0);
    if (press(1)) {
      if (map.isOpen) resume();
      else if (!menus.back() && menus.page === 'pause') resume();
    }
  }

  // ---- guidance -------------------------------------------------------------------------------------------------------
  function guideTo(goal) {
    guide.go(goal, player());
    if (player().mode === 'passenger') input.sendTo(endOf(goal, player().ride.kind));
    resume();
  }

  function followTour(tour) {
    guide.follow(tour, player());
    resume();
  }

  function restoreGuidance(saved) {
    guide.stop();
    const tour = saved?.tour && places.tours.find((t) => t.id === saved.tour);
    if (tour?.stops[saved.index]) guide.follow(tour, player(), saved.index);
    else if (saved?.goal && places.goal(saved.goal)) guide.go(places.goal(saved.goal), player());
  }

  // ---- walks: new, saved, loaded --------------------------------------------------------------------------------------
  const outcome = (r, text) => (r.ok ? { ok: true, text } : { ok: false, text: T.saves.errors[r.error] ?? T.saves[r.error] });

  /** Everything that moves the walker to another place: the streets there have to be ready before the sheet opens. */
  async function whilePreparing(work) {
    busy++;
    preparing.hidden = false;
    settle();
    try {
      const result = await work();
      // Only for the eye: a street that is not ready in time appears a moment later, the walk itself is not affected.
      await Promise.resolve(renderer?.warmup?.(player().eye)).catch((e) => win.console?.warn('warmup', e));
      return result;
    } finally {
      busy--;
      preparing.hidden = busy === 0;
      settle();
    }
  }

  async function travel(id) {
    if (busy) return false;
    const r = await whilePreparing(() => goDirect(world, session, id)).catch(() => null);
    if (!r?.ok) return false;
    guide.stop();
    if (!started) enter();
    else {
      model.reset();
      tracker.reset();
      resume();
    }
    return true;
  }

  async function begin(id) {
    const r = await whilePreparing(() => session.restart(id)).catch(() => ({ ok: false }));
    if (r?.ok === false) {
      menus.tell({ ok: false, text: T.menu.startRefused });
      return;
    }
    guide.stop();
    enter();
  }

  /** The walk on screen has begun or was exchanged for another one. */
  function enter() {
    started = true;
    sinceSave = 0;
    model.reset();
    tracker.reset();
    resume();
  }

  function store(place) {
    const p = player();
    const here = places.at(p.x, p.z, p.zone);
    return saves.write(place, { place: here.en, placeOr: here.or, mode: p.mode, guide: guide.save(), data: session.save() });
  }

  function autosave() {
    sinceSave = 0;
    return started ? store(AUTO) : { ok: true };
  }

  async function loadWalk(place) {
    const r = saves.read(place);
    if (!r.ok) return outcome(r);
    const done = await whilePreparing(() => loadInto(session, r.body));
    if (!done.ok) return outcome(done);
    enter();
    restoreGuidance(r.body.guide);
    const news = r.recovered ? T.saves.recovered : done.notes.includes('ride_became_walk') ? T.saves.onFoot : null;
    model.say(news ?? T.saves.loaded, news ? 6 : 3);
    return null;
  }

  function exportSave(place) {
    const r = saves.exportText(place);
    if (r.ok) download(doc, win, `old-town-walk-${place}.json`, r.text);
    return outcome(r, T.saves.exported);
  }

  async function importFile(file) {
    if (file.size > MAX_BYTES) return outcome({ ok: false, error: 'large' });
    let text = null;
    try {
      text = await file.text();
    } catch {
      return { ok: false, text: T.saves.errors.damaged };
    }
    const r = saves.importText(text);
    return outcome(r, T.saves.imported(T.saves.slot(r.place)));
  }

  function quit() {
    const r = autosave();
    menus.open('quit', !r.ok ? T.menu.quitUnsaved : started ? T.menu.quitDone : T.menu.quitPlain, !r.ok);
    settle();
    if (r.ok) win.close(); // works in a window of its own; in an ordinary tab the page says that it can be closed
  }

  // ---- performance ----------------------------------------------------------------------------------------------------
  let perfAge = Infinity;
  function showPerf(dt) {
    perfAge += dt;
    if (perf.hidden || perfAge < PERF_EVERY) return;
    perfAge = 0;
    const rows = perfRows(renderer?.stats?.());
    if (perfTable.childNodes.length !== rows.length) perfTable.replaceChildren(...rows.map(() => el('tr', {}, el('td'), el('td'))));
    rows.forEach((r, i) => r.forEach((text, k) => setText(perfTable.childNodes[i].childNodes[k], text)));
    if (!rows.length) perfTable.replaceChildren(el('tr', {}, el('td', {}, T.perf.none)));
    showRecording();
  }

  /** The button says how long the walk is that would be saved. */
  function showRecording() {
    if (!record) return;
    const { on, full, rows } = session.telemetry;
    const seconds = Math.floor(rows.length * STEP);
    setText(record, !on ? T.perf.record : full ? T.perf.recordingFull : T.perf.recording(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`));
  }

  /** First press: from now on every step is written down, also with the panel closed. Second press: the file. */
  function toggleRecording() {
    const { telemetry } = session;
    if (telemetry.on) {
      const { full } = telemetry;
      const text = recordingReport({ rows: telemetry.stop(), full, step: STEP, world, quality: settings.get('quality'), agent: win.navigator.userAgent, when: new Date().toISOString() });
      download(doc, win, `old-town-route-${Date.now()}.json`, text);
    } else telemetry.start();
    showRecording();
  }

  function savePerf() {
    const text = perfReport({
      stats: renderer?.stats?.() ?? null, player: player(), world, settings: settings.all(),
      screen: { width: win.innerWidth, height: win.innerHeight, ratio: win.devicePixelRatio }, agent: win.navigator.userAgent, when: new Date().toISOString(),
    });
    download(doc, win, `old-town-performance-${Date.now()}.json`, text);
  }

  // ---- settings in force ----------------------------------------------------------------------------------------------
  const still = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const apply = {
    quality: (v) => renderer?.setQuality?.(v),
    fov: (v) => canSetFov && renderer.setFov(v),
    headBob: (v) => session.setHeadBob(v && !calm()),
    mouseSpeed: (v) => input.configure({ mouseSpeed: v }),
    invertY: (v) => input.configure({ invertY: v }),
    sprint: (v) => input.configure({ sprint: v }),
    textSize(v) {
      box.style.setProperty('--text', String(v / 100));
      hud.redraw();
      map.fontReady();
    },
    motion() {
      box.classList.toggle('calm', calm());
      apply.headBob(settings.get('headBob'));
    },
  };
  const calm = () => (settings.get('motion') === 'system' ? Boolean(still?.matches) : settings.get('motion') === 'reduced');
  for (const [id, value] of Object.entries(settings.all())) apply[id]?.(value);
  const unsubscribe = settings.subscribe((id, value) => apply[id]?.(value));
  const onStill = () => apply.motion();
  still?.addEventListener?.('change', onStill);

  // ---- the page itself ------------------------------------------------------------------------------------------------
  const onHide = () => autosave();
  win.addEventListener('pagehide', onHide);
  win.navigator.keyboard?.getLayoutMap?.().then((m) => (layout = m), () => {});
  win.fetch?.(LEDGER).then((r) => (r.ok ? r.json() : null)).then((d) => (licences = d?.shipped ? d : null)).catch(() => {});

  const keyOf = (id) => (input.bindings[id][0] ? keyLabel(input.bindings[id][0], layout) : T.controls.none);

  const eyeOf = createEye();
  function drawMarks(state) {
    const camera = eyeOf(state);
    const on = canSetFov && settings.get('markers') && !isPaused() && guide.active;
    if (marks.hidden === on) marks.hidden = !on;
    const ctx = on && marks.getContext?.('2d');
    if (!ctx) return;
    const [w, h] = [win.innerWidth, win.innerHeight];
    if (marks.width !== w) marks.width = w;
    if (marks.height !== h) marks.height = h;
    paintMarks(ctx, { ...camera, fov: settings.get('fov'), width: w, height: h }, world, guide.marks());
  }

  menus.open('start');
  settle();

  return {
    input,

    /** True while a menu or the map is open: the simulation stands still then. */
    get paused() {
      return isPaused();
    },

    update(state, dt) {
      const p = state.player;
      padMenus(mouse.poll());
      if (map.isOpen) map.update();
      showPerf(dt);
      drawMarks(state);
      if (isPaused()) return;

      input.setRiding(p.mode !== 'foot');
      guide.update(p, dt);
      if (loose >= 0) loose = mouse.captured() || padBefore ? 0 : loose + dt;
      if (loose > LOOSE) {
        model.say(T.hud.look, 5);
        loose = -1;
      }
      halted = state.ready === false ? halted + dt : 0;
      if (halted > PATIENCE) model.say(T.menu.preparing, 0.4);
      hud.update(model.update({ player: p, where: tracker.update(p, dt), hint: guide.hint(p), dt, settings: settings.all(), keys: keyOf, streetName: places.streetName }), settings.get('textSize') / 100);

      sinceSave += dt;
      if (sinceSave > AUTOSAVE) autosave();
    },

    dispose() {
      autosave();
      mouse.dispose();
      unsubscribe();
      still?.removeEventListener?.('change', onStill);
      win.removeEventListener('pagehide', onHide);
      removeStyle();
      box.remove();
    },
  };
}

/** Private windows may forbid storage: the interface works without it and says so when something is to be saved. */
const emptyStorage = () => ({
  getItem: () => null,
  setItem() {
    throw new Error('no storage');
  },
  removeItem() {},
});
