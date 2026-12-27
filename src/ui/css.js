// The stylesheet. Colours come from theme.js, where the contrast tests look at them. All sizes hang on --text, the
// player's text size, so nothing is cut off when it grows: boxes grow with it and long pages scroll.
import { HUD, PAPER, rgba } from './theme.js';
import { ODIA_FONT, TEXT_FONT } from './map/canvas.js';

const scrim = rgba(HUD.scrim, HUD.scrimAlpha);

export const CSS = `
.otb { --text: 1; position: fixed; inset: 0; z-index: 10; pointer-events: none; font: calc(16px * var(--text))/1.45 ${TEXT_FONT}; color: ${PAPER.ink}; text-align: left; }
.otb *, .otb *::before { box-sizing: border-box; }
.otb [hidden] { display: none !important; }
.otb .or { font-family: ${ODIA_FONT}, ${TEXT_FONT}; line-height: 1.5; }
.otb .en + .or { margin-left: 0.5em; }
.otb p { margin: 0 0 0.8em; }
.otb h2 { font: 600 1.7em/1.2 Georgia, "Times New Roman", serif; margin: 0 0 0.35em; }
.otb h3 { font: 600 1.12em/1.3 Georgia, "Times New Roman", serif; margin: 1.5em 0 0.5em; }

/* Heads-up information: small plates at the edges, the middle of the view stays free. */
.otb .plate { position: absolute; max-width: min(24em, 44vw); padding: 0.45em 0.8em 0.5em; border-radius: 0.4em; background: ${scrim}; color: ${HUD.text}; opacity: 0; visibility: hidden; transition: opacity 0.45s, visibility 0s 0.45s; }
.otb .plate.on { opacity: 1; visibility: visible; transition: opacity 0.25s; }
.otb .place { left: 1.4em; top: 1.3em; }
.otb .place .names { font-size: 1.15em; font-weight: 600; }
.otb .place .or { display: block; margin: 0; font-size: 0.98em; }
.otb .place .tag { display: block; color: ${HUD.text2}; font-size: 0.9em; }
.otb .place.small .names { display: none; }
.otb .compass { position: absolute; right: 1.4em; top: 1.3em; width: 4.4em; height: 4.4em; opacity: 0; transition: opacity 0.45s; }
.otb .compass.on { opacity: 1; }
.otb .way { right: 6.4em; top: 1.3em; display: flex; gap: 0.75em; align-items: center; min-height: 4.4em; }
.otb .way canvas { flex: none; width: 2.9em; height: 2.9em; }
.otb .way b { display: block; font-size: 1.1em; font-weight: 600; }
.otb .way .more, .otb .way .rest { display: block; color: ${HUD.text2}; font-size: 0.92em; }
.otb .pace { left: 1.4em; bottom: 1.3em; font-size: 0.95em; }
.otb .note { left: 50%; bottom: 9vh; transform: translateX(-50%); max-width: min(34em, 80vw); width: max-content; text-align: center; }
.otb .note span + span { margin-left: 1.1em; }
.otb kbd { display: inline-block; min-width: 1.7em; padding: 0 0.45em; margin-right: 0.45em; border: 1px solid currentColor; border-radius: 0.3em; font: 600 0.88em/1.5 ${TEXT_FONT}; text-align: center; }
.otb .marks { position: absolute; inset: 0; width: 100%; height: 100%; }

/* Menus: a sheet of paper at the left, the town stays in view. */
.otb .veil { position: absolute; inset: 0; pointer-events: auto; background: ${rgba(HUD.scrim, 0.28)}; }
.otb .sheet { position: absolute; left: 0; top: 0; bottom: 0; width: min(31em, 100%); padding: 2.1em 2.2em 1.4em; overflow-y: auto; overscroll-behavior: contain; pointer-events: auto; background: ${PAPER.bg}; border-right: 0.3em solid ${PAPER.accent}; }
.otb .sheet.wide { width: min(46em, 100%); }
.otb .sheet .lead { color: ${PAPER.ink2}; margin-bottom: 1.3em; }
.otb .sheet .foot { color: ${PAPER.ink2}; font-size: 0.92em; margin-top: 1.6em; }
.otb .menu { display: flex; flex-direction: column; gap: 0.5em; margin: 0; padding: 0; list-style: none; }
.otb .menu > li > button { width: 100%; text-align: left; }
.otb button, .otb select, .otb input[type="search"] { font: inherit; color: ${PAPER.ink}; background: ${PAPER.bg2}; border: 1px solid ${PAPER.control}; border-radius: 0.35em; padding: 0.42em 0.85em; min-height: 2.5em; }
.otb button { cursor: pointer; }
.otb button:hover { background: ${PAPER.line}; }
.otb button.main { background: ${PAPER.accent}; border-color: ${PAPER.accent}; color: ${PAPER.onAccent}; font-weight: 600; }
.otb button.main:hover { text-decoration: underline; }
.otb button.quiet { background: none; }
.otb button:disabled { color: ${PAPER.ink2}; background: none; border-style: dashed; cursor: default; }
.otb button small { display: block; color: ${PAPER.ink2}; font-size: 0.88em; }
.otb button.main small { color: ${PAPER.onAccent}; }
.otb button[aria-pressed="true"], .otb [role="tab"][aria-selected="true"] { background: ${PAPER.accent}; border-color: ${PAPER.accent}; color: ${PAPER.onAccent}; }
.otb :focus-visible { outline: 3px solid ${PAPER.focus}; outline-offset: 2px; }
.otb a { color: ${PAPER.accent}; }
.otb .row { display: grid; grid-template-columns: minmax(9em, 1fr) minmax(12em, 1.3fr); gap: 0.3em 1em; align-items: center; padding: 0.5em 0; border-top: 1px solid ${PAPER.line}; }
.otb .row .value { display: flex; align-items: center; gap: 0.7em; }
.otb .row select { width: 100%; }
.otb input[type="range"] { flex: 1; min-width: 6em; accent-color: ${PAPER.accent}; }
.otb input[type="checkbox"], .otb input[type="radio"] { width: 1.25em; height: 1.25em; accent-color: ${PAPER.accent}; }
.otb output { min-width: 3.6em; text-align: right; }
.otb .bar { display: flex; flex-wrap: wrap; gap: 0.5em; margin: 0.7em 0; }
.otb .slot { padding: 0.8em 0; border-top: 1px solid ${PAPER.line}; }
.otb .slot .what { display: flex; justify-content: space-between; gap: 1em; flex-wrap: wrap; }
.otb .slot .when { color: ${PAPER.ink2}; }
.otb .said { min-height: 1.5em; font-weight: 600; color: ${PAPER.good}; }
.otb .said.bad { color: ${PAPER.warn}; }
.otb fieldset { border: 0; margin: 0 0 1.2em; padding: 0; }
.otb legend { font-weight: 600; margin-bottom: 0.4em; padding: 0; }
.otb .choice { display: flex; gap: 0.6em; align-items: center; padding: 0.28em 0; cursor: pointer; }
.otb .keys button { min-width: 6.4em; }
.otb .facts li { margin-bottom: 0.45em; }
.otb .facts { padding-left: 1.2em; margin: 0 0 0.9em; }
.otb .busy { position: absolute; inset: 0; display: grid; place-content: center; pointer-events: auto; background: ${PAPER.bg}; font: 600 1.25em Georgia, serif; }

/* Map screen */
.otb .map { position: absolute; inset: 0; pointer-events: auto; background: ${PAPER.bg}; }
.otb .map canvas.town { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
.otb .map canvas.town.drag { cursor: grabbing; }
.otb .map canvas.town:focus-visible { outline-offset: -4px; }
.otb .side { position: absolute; left: 0; top: 0; bottom: 0; width: min(22em, 46vw); display: flex; flex-direction: column; background: ${PAPER.bg}; border-right: 0.3em solid ${PAPER.accent}; }
.otb .side header { padding: 1.1em 1.2em 0.6em; }
.otb .side .list { flex: 1; overflow-y: auto; margin: 0; padding: 0 1.2em 1em; list-style: none; }
.otb .side .list button { width: 100%; text-align: left; margin-bottom: 0.4em; }
.otb .side .list .or { display: block; margin: 0; }
.otb .side input[type="search"] { width: 100%; background: #ffffff; }
.otb .card { padding: 0.9em 1.2em 1em; border-top: 1px solid ${PAPER.control}; background: ${PAPER.bg2}; }
.otb .card h3 { margin: 0 0 0.3em; }
.otb .card p { margin-bottom: 0.5em; }
.otb .zoom { position: absolute; right: 1em; top: 4.4em; display: flex; flex-direction: column; gap: 0.4em; }
.otb .zoom button { width: 2.7em; height: 2.7em; padding: 0; font-size: 1.05em; font-weight: 700; background: ${PAPER.bg}; }
.otb .legend { position: absolute; right: 4.6em; top: 1em; max-height: 80%; overflow-y: auto; padding: 0.7em 1em; background: ${PAPER.bg}; border: 1px solid ${PAPER.control}; border-radius: 0.35em; }
.otb .legend summary { cursor: pointer; font-weight: 600; }
.otb .legend ul { list-style: none; margin: 0.6em 0 0; padding: 0; }
.otb .legend li { display: flex; gap: 0.7em; align-items: center; padding: 0.12em 0; }
.otb .legend canvas { width: 34px; height: 18px; flex: none; }

.otb .perf { position: absolute; right: 1em; bottom: 1em; max-width: calc(100% - 2em); max-height: calc(100% - 2em); overflow: auto; pointer-events: auto; padding: 0.7em 0.9em; background: ${rgba(HUD.scrim, 0.9)}; color: ${HUD.text}; border-radius: 0.4em; font: 0.82em/1.5 Consolas, monospace; }
.otb .perf table { border-spacing: 0; }
.otb .perf td { padding: 0 1.2em 0 0; vertical-align: top; }
.otb .perf button { margin: 0.5em 0.5em 0 0; }

.otb.calm *, .otb.calm *::before { transition: none !important; scroll-behavior: auto !important; }
@media (max-width: 760px) {
  .otb .side { width: 100%; top: auto; height: 46%; border-right: 0; border-top: 0.3em solid ${PAPER.accent}; }
  .otb .plate { max-width: 60vw; }
  .otb .way { right: 1.4em; top: 6.2em; }
}
@media (forced-colors: active) {
  .otb .plate, .otb .sheet, .otb .side, .otb button { border: 1px solid; }
}
`;

/** Adds the stylesheet and the bundled Odia font. ready() is called once the font can be drawn. Returns a clean-up. */
export function installStyle(doc, ready = () => {}) {
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.append(style);
  const win = doc.defaultView;
  let face = null;
  if (win?.FontFace && doc.fonts) {
    const url = new URL('../../vendor/fonts/NotoSansOriya-Bold.ttf', import.meta.url).href;
    // One weight is bundled; it stands for all, so that the browser does not thicken it a second time.
    face = new win.FontFace('Old Town Odia', `url("${url}")`, { weight: '100 900', unicodeRange: 'U+0B00-0B7F, U+0964-0965, U+200C-200D, U+25CC' });
    doc.fonts.add(face);
    face.load().then(ready, () => {}); // without the font the system's own Odia letters are used
  }
  return () => {
    style.remove();
    if (face) doc.fonts.delete(face);
  };
}
