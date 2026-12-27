// The heads-up information on the page. What it says is decided in hud_model.js; this file only shows it.
import { createPainter, fitCanvas } from './map/canvas.js';
import { setText, toggle } from './dom.js';
import { compassIcon, iconView, turnIcon } from './icons.js';

const ICON = 46;
const DIAL = 70;

export function createHud({ dom, root, win }) {
  const { el } = dom;
  const placeEn = el('span.en');
  const placeOr = el('span.or', { lang: 'or' });
  const tag = el('span.tag');
  const place = el('div.place.plate', {}, el('div.names', {}, placeEn, placeOr), tag);

  const arrow = el('canvas', { 'aria-hidden': 'true' });
  const title = el('b');
  const more = el('span.more');
  const rest = el('span.rest');
  const way = el('div.way.plate', {}, arrow, el('div', {}, title, more, rest));

  const dial = el('canvas.compass', { role: 'img' });
  const pace = el('div.pace.plate');
  const note = el('div.note.plate', { role: 'status', 'aria-live': 'polite' });
  const box = el('div.hud', {}, place, way, dial, pace, note);
  root.append(box);

  const paint = new Map();
  /** Draws an icon at the text size in use; a canvas without a 2D context (tests, no graphics) stays empty. */
  function draw(canvas, commands, base, scale) {
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const size = Math.round(base * scale);
    const { ratio } = fitCanvas(canvas, size, size, win.devicePixelRatio || 1);
    if (!paint.has(canvas)) paint.set(canvas, createPainter(ctx, () => new win.Path2D()));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paint.get(canvas)(iconView(size), commands(size), ratio);
  }

  let last = {}; // what is on the page now, so that only changes are written

  return {
    box,

    show(on) {
      box.hidden = !on;
    },

    /** view = result of the HUD model, scale = text size as a factor. */
    update(view, scale) {
      toggle(place, 'on', view.place.shown);
      toggle(place, 'small', view.place.small);
      setText(placeEn, view.place.en);
      setText(placeOr, view.place.or ?? '');
      setText(tag, view.place.tag ?? '');

      toggle(pace, 'on', view.pace.shown);
      if (view.pace.shown) setText(pace, view.pace.text);

      toggle(note, 'on', Boolean(view.note));
      const key = view.note ? view.note.parts.map((p) => `${p.key ?? ''}|${p.text}`).join('#') : '';
      if (view.note && key !== last.note) {
        note.replaceChildren(...view.note.parts.map((p) => dom.el('span', {}, p.key ? dom.el('kbd', {}, p.key) : null, p.text)));
      }
      last.note = key;

      const g = view.way;
      toggle(way, 'on', Boolean(g?.shown));
      if (g?.shown) {
        setText(title, g.title);
        const words = `${g.more ?? ''}|${g.moreOr ?? ''}`;
        if (words !== last.more) more.replaceChildren(...(g.more ? dom.name(g.more, g.moreOr) : []).filter(Boolean));
        last.more = words;
        setText(rest, g.rest);
        const icon = `${g.icon}|${scale}`;
        if (icon !== last.icon) draw(arrow, (s) => turnIcon(g.icon, s), ICON, scale);
        last.icon = icon;
      }

      toggle(dial, 'on', view.compass.shown);
      if (view.compass.shown) {
        // Drawn again only when it would look different.
        const shown = `${Math.round(view.compass.heading)}|${view.compass.way === null ? '' : Math.round(view.compass.way)}|${scale}`;
        if (shown !== last.dial) draw(dial, (s) => compassIcon(view.compass.heading, view.compass.way, s), DIAL, scale);
        last.dial = shown;
        if (dial.getAttribute('aria-label') !== view.compass.text) dial.setAttribute('aria-label', view.compass.text);
      }
    },

    /** After a change of the text size or the window. */
    redraw() {
      last = {};
    },
  };
}
