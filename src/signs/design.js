// A design is one distinct board face: its texts, style and proportions. Placements refer to designs by key, so a face that is
// used forty times is baked once. Everything here is plain data; drawing is in typeset.js and atlas.js.
import { INFO, LANDMARKS, NOTICES, TRADES, drawableOdia } from './catalog.js';
import { makeRng } from './deps.js';
import { SHOP_STYLES } from './styles.js';

/** Width : height classes for shop boards. A slot takes the widest class that fits. */
export const SHOP_ASPECTS = Object.freeze([2, 3, 4.5]);

const make = (key, kind, style, aspect, lines) => Object.freeze({ key, kind, style, aspect, lines: lines.filter((l) => l.text) });
const odia = (text) => ({ text, lang: 'or' });
const english = (text) => ({ text, lang: 'en' });

export function shopDesign(tradeId, style, aspect) {
  const t = TRADES[tradeId];
  if (!drawableOdia(t)) throw new Error(`trade ${tradeId} has no cited Odia text`);
  return make(`shop/${tradeId}/${style}/${aspect}`, 'fascia', style, aspect, [odia(t.or), english(t.en)]);
}

/** English only when the map has no Odia name: spellings of streets are never invented. */
export function streetDesign(name, nameOr) {
  const longest = Math.max(name?.length ?? 0, nameOr?.length ?? 0);
  const aspect = longest > 16 ? 6 : longest > 12 ? 4.6 : 3.4;
  return make(`street/${name ?? ''}/${nameOr ?? ''}`, 'street', 'street_blue', aspect, [odia(nameOr), english(name)]);
}

export function landmarkDesign(key) {
  const l = LANDMARKS[key];
  return make(`landmark/${key}`, 'landmark', l.style, l.or.length > 16 ? 4 : 3, [odia(drawableOdia(l)), english(l.en)]);
}

export function noticeDesign(id) {
  const n = NOTICES[id];
  return make(`notice/${id}`, id === 'edge' ? 'edge' : 'notice', n.style, id === 'edge' ? 3.4 : 2.6, [odia(drawableOdia(n)), english(n.en), english(n.en2)]);
}

export function infoDesign(key) {
  const l = LANDMARKS[key];
  return make(`info/${key}`, 'info', 'enamel_blue', 1.5, [odia(drawableOdia(l)), english(l.en), ...INFO[key].lines.map(english)]);
}

/** Two looks per trade keep the atlas small; which two is fixed by the trade's name. */
export function tradeStyles(tradeId) {
  const rng = makeRng('trade-style', tradeId);
  const first = rng.weighted(SHOP_STYLES);
  return [first, rng.weighted(SHOP_STYLES.filter(([s]) => s !== first))];
}

/** Faces that do not depend on the map. */
export function fixedDesigns() {
  const trades = Object.keys(TRADES).filter((id) => drawableOdia(TRADES[id]));
  return [
    ...trades.flatMap((id) => tradeStyles(id).flatMap((s) => SHOP_ASPECTS.map((a) => shopDesign(id, s, a)))),
    ...Object.keys(LANDMARKS).map(landmarkDesign),
    ...Object.keys(INFO).map(infoDesign),
    ...Object.keys(NOTICES).map(noticeDesign),
  ];
}
