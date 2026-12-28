// The sheets: start, pause, settings, controls, save and load, new walk, about, quit. Native controls throughout, so every
// page works with the keyboard alone and with a screen reader. What the buttons do is in index.js (`act`).
import { aboutSections } from './about.js';
import { eligibleDestination } from './direct.js';
import { focusables, setText, trapTab } from './dom.js';
import { clock, longDate, stamp } from './format.js';
import { ACTIONS, keyLabel } from './input.js';
import { AUTO } from './saves.js';
import { SETTINGS } from './settings.js';
import { T } from './strings.js';

const SLOTS = 2;

/**
 * act: { resume, start(id), restart(id), openMap, recover, quit, save(place), load(place), remove(place), exportSave(place),
 *        importFile(file), licences() } - functions that may return { ok, text }.
 * facts(): { started, canRecover, layout, canSetFov }
 */
export function createMenus({ dom, root, world, session, settings, input, saves, act, facts, places }) {
  const { el, button, name } = dom;
  const veil = el('div.veil');
  const sheet = el('section.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'otb-title' });
  const box = el('div.menus', { hidden: true }, veil, sheet);
  root.append(box);

  let trail = []; // pages behind the open one: [{ page, focus }]
  let page = null;
  let waiting = null; // { id, slot } while a new key is being chosen
  let ask = null; // { what, place }: a question that is open on the save page
  let said = { text: '', bad: false };

  const heading = (text) => el('h2', { id: 'otb-title' }, text);
  const back = () => button(T.menu.back, goBack, { quiet: true });
  const message = () => el(`p.said${said.bad ? '.bad' : ''}`, { role: 'status' }, said.text);

  // ---- pages --------------------------------------------------------------------------------------------------------
  const menu = (...items) => el('ul.menu', {}, items.filter(Boolean).map((b) => el('li', {}, b)));
  const link = (text, to) => button(text, () => open(to));

  /** Public places from which a visit can begin. */
  function startChoice(go, text) {
    let chosen = session.starts[0]?.id;
    const radios = session.starts.map((s, i) => {
      const box = el('input', { type: 'radio', name: 'otb-start', value: s.id, checked: i === 0, on: { change: () => (chosen = s.id) } });
      return el('label.choice', {}, box, s.name);
    });
    return [el('fieldset', {}, el('legend', {}, T.menu.where), radios), el('div.bar', {}, button(text, () => go(chosen), { main: true }), trail.length ? back() : null)];
  }

  const pages = {
    start() {
      const newest = saves.newest();
      const last = newest && saves.read(newest).body;
      const carryOn = last && button([T.menu.carryOn, el('small', {}, [last.place, stamp(last.savedAt)].filter(Boolean).join(', '))], () => act.load(newest), { main: true });
      return [
        heading(T.title), el('p.lead', {}, T.tagline), message(),
        carryOn ? el('div.bar', {}, carryOn) : null,
        el('div.bar', {}, link('Choose a destination', 'direct'), link('Weather / Day & Night', 'weather')),
        ...startChoice(act.start, T.menu.start),
        menu(link(T.menu.settings, 'settings'), link(T.menu.controls, 'controls'), link(T.menu.saves, 'saves'), link(T.menu.about, 'about'), button(T.menu.quit, act.quit)),
        el('p.foot', {}, T.menu.silent),
      ];
    },

    pause: () => [
      heading(T.menu.pause), message(),
      menu(
        button(T.menu.resume, act.resume, { main: true }),
        link('Weather / Day & Night', 'weather'),
        button([T.map.title, el('small', {}, 'Directions and quick travel')], act.openMap),
        facts().canRecover ? button([T.menu.stuck, el('small', {}, T.menu.stuckNote)], () => tell(act.recover())) : null,
        link(T.menu.saves, 'saves'), link(T.menu.settings, 'settings'), link(T.menu.controls, 'controls'), link(T.menu.restart, 'restart'), link(T.menu.about, 'about'),
        button(T.menu.quit, act.quit),
      ),
    ],

    direct() {
      const buttons = places.goals.map(({ id, en, or }) => {
        const dest = eligibleDestination(world, session.nav, id);
        const p = dest && act.arrival(id);
        if (!p) return null;
        const distance = Math.round(Math.hypot(p.x - dest.at[0], p.z - dest.at[1]));
        return button([...name(en, or), el('small', {}, `${distance} m from the map marker`)], () => {
          if (eligibleDestination(world, session.nav, id)) return act.direct(id);
          tell({ ok: false, text: 'This destination is unavailable.' });
        });
      });
      return [
        heading('Choose a destination'),
        el('p', {}, 'Choose a place to start walking immediately on a nearby street or path. Distances are straight lines to map markers.'),
        message(), el('div.bar', {}, back()), menu(...buttons),
        el('p.foot', {}, 'Only places with a verified outdoor start are listed.'), el('div.bar', {}, back()),
      ];
    },

    restart: () => [heading(T.menu.restart), el('p', {}, T.menu.restartNote), message(), ...startChoice(act.restart, T.menu.again)],

    weather() {
      const env = session.env;
      const modelDate = () => isoDate(env.state.date);
      const mode = env.state.weather.held === false ? 'auto' : env.state.weather.kind;
      const chooseHour = (hour) => { env.set({ hour, date: modelDate() }); draw(); };
      const chooseWeather = (kind) => { env.set({ weather: kind, date: modelDate(), over: 0 }); draw(); };
      return [
        heading('Weather / Day & Night'),
        el('p', {}, 'Illustrative model conditions, not a real-weather forecast. Day and Night retain the model date and selected weather.'),
        el('p', { role: 'status' }, 'Model: ' + longDate(modelDate()) + ' · ' + clock(env.state.hour)),
        el('div.bar', {}, button('Day (12:00)', () => chooseHour(12)), button('Night (22:00)', () => chooseHour(22))),
        row('Illustrative weather', choice(T.settings.weatherOptions, mode, chooseWeather)),
        el('div.bar', {}, back()),
      ];
    },

    settings() {
      const env = session.env;
      const date = el('p.foot');
      const showDate = () => setText(date, 'Model date: ' + longDate(isoDate(env.state.date)) + '. Weather is illustrative and does not change the selected date.');
      showDate();
      const weather = env.state.weather.held === false ? 'auto' : env.state.weather.kind;
      return [
        heading(T.menu.settings),
        el('h3', {}, T.settings.day),
        row(T.settings.hour, slider({ min: 0, max: 23.75, step: 0.25, value: Math.round(env.state.hour * 4) / 4 }, clock, (hour) => env.set({ hour }))),
        // The world stands still behind this page, so a new weather has to arrive at once to be seen.
        row(T.settings.weather, choice(T.settings.weatherOptions, weather, (kind) => {
          env.set({ weather: kind, date: isoDate(env.state.date), over: 0 });
          showDate();
        })),
        date,
        el('h3', {}, T.settings.picture), setting('quality'), facts().canSetFov ? setting('fov', T.settings.fovValue) : null, setting('headBob'),
        el('h3', {}, T.settings.reading), setting('textSize', (v) => `${v}%`), setting('hud'), facts().canSetFov ? setting('markers') : null, setting('units'), setting('motion'),
        el('h3', {}, T.settings.steering), setting('mouseSpeed', (v) => v.toFixed(1)), setting('invertY'), setting('sprint'),
        el('div.bar', {}, button(T.settings.reset, () => {
          settings.reset();
          draw();
        }), back()),
      ];
    },

    controls() {
      const { bindings } = input;
      const label = (code) => (code ? keyLabel(code, facts().layout) : T.controls.none);
      const keyButton = (id, slot) => {
        const busy = waiting?.id === id && waiting.slot === slot;
        const node = button(busy ? T.controls.press : label(bindings[id][slot]), () => {
          waiting = { id, slot };
          said = { text: '', bad: false };
          draw(`${id}:${slot}`);
        }, { 'aria-label': `${T.controls.change(T.actions[id], slot + 1)}: ${busy ? T.controls.press : label(bindings[id][slot])}`, 'data-focus': `${id}:${slot}` });
        return node;
      };
      const groups = Object.entries(T.controls.groups).flatMap(([group, title]) => [
        el('h3', {}, title),
        ...ACTIONS.filter((a) => a.group === group).map((a) => el('div.row.keys', {}, el('span', {}, T.actions[a.id]), el('span.value', {}, Array.from({ length: SLOTS }, (_, s) => keyButton(a.id, s))))),
      ]);
      return [
        heading(T.menu.controls), el('p', {}, T.controls.note), message(), ...groups,
        el('p.foot', {}, T.controls.mouse), el('p.foot', {}, T.controls.pad),
        el('div.bar', {}, button(T.controls.reset, () => {
          input.setBindings(null);
          settings.keys = null;
          draw();
        }), back()),
      ];
    },

    saves() {
      const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, on: {
        change: async () => {
          if (file.files?.[0]) await tell(await act.importFile(file.files[0]));
        },
      } });
      const rows = saves.list().map((s) => {
        const title = s.place === AUTO ? T.saves.auto : T.saves.slot(s.place);
        const ok = s.state === 'ok';
        const what = ok ? [el('span', {}, name(s.name ?? T.title, s.nameOr)), el('span.when', {}, stamp(s.savedAt))] : [el('span', {}, s.state === 'empty' ? T.saves.empty : T.saves.errors[s.state])];
        const label = (text) => ({ 'aria-label': `${text}: ${title}` });
        const run = (fn) => async () => {
          ask = null;
          await tell(await fn(s.place));
        };
        const question = ask?.place === s.place && [
          el('p', {}, ask.what === 'save' ? T.saves.replace : T.saves.deleteAsk),
          el('div.bar', {}, button(T.saves.yes, run(ask.what === 'save' ? act.save : act.remove), { main: true, 'data-focus': 'yes' }), button(T.saves.no, () => {
            ask = null;
            draw();
          })),
        ];
        const wonder = (what) => () => {
          ask = { what, place: s.place };
          draw('yes');
        };
        return el('div.slot', {}, el('b', {}, title), el('div.what', {}, what), question || el('div.bar', {},
          s.place !== AUTO && facts().started ? button(T.saves.save, s.state === 'empty' ? run(act.save) : wonder('save'), label(T.saves.save)) : null,
          ok ? button(T.saves.load, run(act.load), label(T.saves.load)) : null,
          ok ? button(T.saves.export, run(act.exportSave), label(T.saves.export)) : null,
          s.state === 'empty' ? null : button(T.saves.remove, wonder('remove'), label(T.saves.remove))));
      });
      return [heading(T.menu.saves), message(), ...rows, file, el('div.bar', {}, button(T.saves.import, () => file.click()), back())];
    },

    about: () => [
      heading(T.menu.about),
      ...aboutSections(world, act.licences()).flatMap((s) => [el('h3', {}, s.title), ...s.blocks.map(factBlock)]),
      el('div.bar', {}, back()),
    ],

    quit: () => [heading(T.menu.quit), message(), el('div.bar', {}, button(T.menu.resume, act.resume))],
  };
  const WIDE = new Set(['about', 'controls', 'settings', 'saves']);

  function factBlock(b) {
    if (b.type === 'list') return el('ul.facts', {}, b.items.map((i) => el('li', {}, i.text ?? i)));
    if (b.type !== 'licence') return el('p', {}, b.text);
    return el('div.slot', {},
      el('b', {}, b.title), el('p', {}, b.use),
      b.attribution ? el('p', {}, b.attribution) : null,
      el('p.foot', {}, `${b.author}. `, b.url ? el('a', { href: b.url, target: '_blank', rel: 'noopener' }, b.licence) : b.licence, `. ${b.obtained}. ${b.changes}.`));
  }

  // ---- controls of the settings page --------------------------------------------------------------------------------
  let ids = 0;
  /** make(id) -> nodes; the label belongs to the first control. */
  function row(text, make) {
    const id = `otb-s${ids++}`;
    return el('div.row', {}, el('label', { for: id }, text), el('div.value', {}, make(id)));
  }

  const slider = ({ min, max, step, value }, show, change) => (id) => {
    const out = el('output', { for: id }, show(value));
    const node = el('input', { type: 'range', id, min, max, step, value, 'aria-valuetext': show(value), on: {
      input: () => {
        const v = Number(node.value);
        change(v);
        setText(out, show(v));
        node.setAttribute('aria-valuetext', show(v));
      },
    } });
    node.value = value; // again: min and max may have been set after it
    return [node, out];
  };

  const choice = (options, value, change) => (id) => {
    const node = el('select', { id, on: { change: () => change(node.value) } }, Object.entries(options).map(([v, text]) => el('option', { value: v, selected: v === value }, text)));
    node.value = value;
    return node;
  };

  /** One row for an entry of settings.js. */
  function setting(id, show = String) {
    const s = SETTINGS[id];
    const value = settings.get(id);
    const change = (v) => settings.set(id, v);
    if (s.bool) return row(T.settings[id], (key) => el('input', { type: 'checkbox', id: key, checked: value, on: { change: (e) => change(e.target.checked) } }));
    if (s.options) return row(T.settings[id], choice(T.settings[`${id}Options`], value, change));
    return row(T.settings[id], slider({ ...s, value }, show, change));
  }

  // ---- opening, closing, focus --------------------------------------------------------------------------------------
  /** Builds the open page. focus = data-focus of the control that gets the focus; the first control otherwise. */
  function draw(focus = null) {
    ids = 0;
    sheet.className = WIDE.has(page) ? 'sheet wide' : 'sheet';
    sheet.replaceChildren(...pages[page]().filter(Boolean));
    const list = focusables(sheet);
    const target = (focus && list.find((n) => n.getAttribute('data-focus') === focus)) || list.find((n) => n.classList.contains('main')) || list[0];
    target?.focus();
  }

  function show(next, focus) {
    page = next;
    waiting = null;
    ask = null;
    box.hidden = page === null;
    if (page === null) sheet.replaceChildren();
    else {
      draw(focus);
      sheet.scrollTop = 0;
    }
  }

  /** Opens a page on top of the present one. */
  function open(next) {
    const at = focusables(sheet).indexOf(root.ownerDocument.activeElement);
    trail.push({ page, at });
    said = { text: '', bad: false };
    show(next);
  }

  function goBack() {
    const before = trail.pop();
    said = { text: '', bad: false };
    if (!before) return false;
    show(before.page);
    focusables(sheet)[before.at]?.focus();
    return true;
  }

  /** Shows the outcome of an action on the open page: { ok, text }. */
  function tell(result) {
    if (!result?.text) return;
    said = { text: result.text, bad: result.ok === false };
    if (page) draw();
  }

  return {
    box,
    get page() {
      return page;
    },
    /** Opens a page as the only one: 'start', 'pause' or 'quit'. */
    open(next, text = '', bad = false) {
      trail = [];
      said = { text, bad };
      show(next);
    },
    close() {
      trail = [];
      show(null);
    },
    back: goBack,
    tell,

    /** Every key press while a page is open. Returns true when the press was used up here. */
    key(event) {
      if (page === null) return false;
      if (waiting) {
        event.preventDefault();
        const { id, slot } = waiting;
        waiting = null;
        if (event.code !== 'Escape') {
          const r = input.rebind(id, slot, event.code);
          const key = keyLabel(event.code, facts().layout);
          if (r.ok) settings.keys = input.bindings;
          said = r.ok ? { text: r.moved ? T.controls.taken(key, T.actions[r.moved]) : '', bad: false } : { text: T.controls.refused(key), bad: true };
        }
        draw(`${id}:${slot}`);
        return true;
      }
      if (event.key === 'Tab') {
        if (trapTab(sheet, event)) event.preventDefault();
        return true;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (ask) {
          ask = null;
          draw();
        } else if (!goBack() && page === 'pause') act.resume();
        return true;
      }
      return true;
    },

    /** Gamepad in a menu: -1 / 1 moves the focus, 0 presses. */
    pad(move) {
      const list = focusables(sheet);
      const at = list.indexOf(root.ownerDocument.activeElement);
      if (move === 0) list[at]?.click();
      else list[(at + move + list.length) % list.length]?.focus();
    },
  };
}

const isoDate = ({ year, month, day }) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
