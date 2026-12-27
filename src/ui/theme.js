// Every colour of the interface and of the map, plus the contrast maths that the tests run on the colours that ship.
// The stylesheet (css.js) and the map (map/scene.js) take colours from here only.

/** Menus and sheets: ink on paper. */
export const PAPER = Object.freeze({
  bg: '#f8f3e9',
  bg2: '#ede5d5',
  line: '#c9bda6',
  control: '#8a7c66', // outlines of buttons, sliders and boxes: at least 3:1 against the paper
  ink: '#2a231a',
  ink2: '#5a4f40',
  accent: '#8b3a1e', // laterite
  onAccent: '#ffffff',
  focus: '#14587f',
  warn: '#8f2a12',
  good: '#35602b',
});

/** The street view behind the HUD can be anything from black to white, so HUD text always sits on this scrim. */
export const HUD = Object.freeze({
  scrim: '#17140f',
  scrimAlpha: 0.74,
  text: '#fffaf0',
  text2: '#eadfc9',
  accent: '#ffd28a',
  focus: '#ffd28a',
});

export const MAP = Object.freeze({
  outside: '#ddd5c6',
  land: '#f3ede1',
  plaza: '#e9dfcd',
  building: '#ddd1bd',
  buildingLine: '#c4b69d',
  backdrop: '#e4dccb',
  park: '#d3deba',
  parkLine: '#a9bb86',
  parkText: '#34491b',
  water: '#a9cbd2',
  waterLine: '#6f9fa9',
  waterText: '#154653',
  precinct: '#f0d7b2',
  precinctLine: '#8f5a34',
  monument: '#a9562f',
  monumentLine: '#6e3216',
  street: '#ffffff',
  mainStreet: '#ffe9ad',
  casing: '#c2b397',
  mainCasing: '#c39c4e',
  footOnly: '#f6e3ec',
  footCasing: '#b57b98',
  privateStreet: '#e8e1d4',
  privateCasing: '#cfc4b0',
  beyond: '#ebe4d7',
  beyondCasing: '#c9bfab',
  path: '#8c6f4b',
  text: '#2a231a',
  text2: '#4d4335',
  halo: '#fbf7ef',
  edge: '#7a6a52',
  route: '#14587f',
  routeDone: '#7fa3b8',
  routeCasing: '#ffffff',
  me: '#b32c14',
  meGlow: '#ffffff',
  meLine: '#ffffff',
  pin: '#8b3a1e',
});

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const channel = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG 2 contrast ratio of two opaque colours, each '#rrggbb' or [r, g, b]. */
export function contrast(a, b) {
  const [la, lb] = [a, b].map((c) => luminance(typeof c === 'string' ? rgb(c) : c));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Colour that results from painting `top` with the given opacity over `below`. */
export function over(top, alpha, below) {
  const [t, b] = [top, below].map((c) => (typeof c === 'string' ? rgb(c) : c));
  return t.map((v, i) => v * alpha + b[i] * (1 - alpha));
}

export const rgba = (hex, alpha) => `rgba(${rgb(hex).join(', ')}, ${alpha})`;

/** Lowest contrast a HUD text colour can reach over any scene behind the scrim (the extremes are black and white). */
export const hudContrast = (color) =>
  Math.min(...['#000000', '#ffffff'].map((scene) => contrast(color, over(HUD.scrim, HUD.scrimAlpha, scene))));

/** Text pairs in use: [what, text colour, background]. All need 4.5:1. */
export const TEXT_PAIRS = Object.freeze([
  ['menu text', PAPER.ink, PAPER.bg],
  ['menu text on a list row', PAPER.ink, PAPER.bg2],
  ['menu secondary text', PAPER.ink2, PAPER.bg],
  ['menu secondary text on a list row', PAPER.ink2, PAPER.bg2],
  ['main button', PAPER.onAccent, PAPER.accent],
  ['link and heading accent', PAPER.accent, PAPER.bg],
  ['warning', PAPER.warn, PAPER.bg],
  ['confirmation', PAPER.good, PAPER.bg],
  ['map label halo', MAP.text, MAP.halo],
  ['map label on land', MAP.text, MAP.land],
  ['map label on a building', MAP.text, MAP.building],
  ['map label on a precinct', MAP.text, MAP.precinct],
  ['map label on a main street', MAP.text, MAP.mainStreet],
  ['map secondary label on a building', MAP.text2, MAP.building],
  ['map secondary label halo', MAP.text2, MAP.halo],
  ['water name on water', MAP.waterText, MAP.water],
  ['park name on park', MAP.parkText, MAP.park],
  ['map label outside the model', MAP.text, MAP.outside],
]);

/** Shapes that carry meaning on their own: [what, colour, neighbour]. All need 3:1. */
export const SHAPE_PAIRS = Object.freeze([
  ['focus ring on paper', PAPER.focus, PAPER.bg],
  ['focus ring on a list row', PAPER.focus, PAPER.bg2],
  ['button outline', PAPER.control, PAPER.bg],
  ['route on land', MAP.route, MAP.land],
  ['route on a building', MAP.route, MAP.building],
  ['route casing', MAP.route, MAP.routeCasing],
  ['you are here', MAP.me, MAP.meLine],
  ['you are here on land', MAP.me, MAP.land],
  ['precinct wall on land', MAP.precinctLine, MAP.land],
  ['precinct wall on precinct', MAP.precinctLine, MAP.precinct],
  ['monument on precinct', MAP.monument, MAP.precinct],
  ['edge of the model', MAP.edge, MAP.land],
]);
