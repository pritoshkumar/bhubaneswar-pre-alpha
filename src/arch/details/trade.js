// Which goods stand in a shop. `signs` draws the trade of each board from the building alone; the same draw is repeated here so that no
// board for cloth hangs over brass pots. Static imports between content folders are avoided (docs/CONTRACT.md), hence the copy of weights and
// map tags from src/signs/catalog.js; worker_tests/shop_goods.test.mjs compares both over every shop building and fails when they drift apart.
import { makeRng } from '../../shared/rng.js';

/** [trade, weight, OSM tags], in the order and with the weights of the trades that signs may draw. */
export const BOARD_TRADES = [
  ['tea', 5, []],
  ['sweets', 4, ['shop=confectionery', 'shop=pastry']],
  ['medicine', 3, ['amenity=pharmacy', 'shop=chemist']],
  ['cloth', 3, ['shop=clothes', 'shop=fabric']],
  ['flowers', 3, ['shop=florist']],
  ['utensils', 2, ['shop=houseware']],
  ['tailor', 2, ['shop=tailor', 'craft=tailor']],
  ['eatery', 3, ['amenity=restaurant', 'amenity=fast_food', 'amenity=cafe']],
  ['fruit', 2, ['shop=greengrocer']],
  ['books', 2, ['shop=books', 'shop=stationery']],
];
const BOARD_SHARE = { shop: 0.95, mixed: 0.75 };

/** Goods of the k-th shop of a building (the k of its sign slot `${building.id}:shop${k}`). 'grocery' where no board can hang. */
export function tradeOf(world, building, k) {
  if (!(building.use in BOARD_SHARE) || building.backdrop) return 'grocery';
  const pick = makeRng('sign', building.id, building.seed).fork(`${building.id}:shop${k}`);
  if (!pick.chance(BOARD_SHARE[building.use])) return 'grocery'; // no board here
  const box = building.ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  for (const poi of world.query('pois', ...box)) {
    if (poi.building !== building.id) continue;
    const hit = BOARD_TRADES.find(([, , tags]) => tags.some((tag) => poi.tags?.[tag.split('=')[0]] === tag.split('=')[1]));
    if (hit) return hit[0];
  }
  return pick.weighted(BOARD_TRADES.map(([id, weight]) => [id, weight]));
}
