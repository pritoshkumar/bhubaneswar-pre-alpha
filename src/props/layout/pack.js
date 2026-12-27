// Works out one chunk from the world and from what the other modules build, as the rows that workers/props/tools/place.mjs writes to disk.
import { homesIn } from '../animals/homes.js';
import { ACTS, CLIPS, NAMES, WIRES } from '../rows.js';
import { hungIn, itemsIn, wiresOut } from './index.js';
import { spotsIn } from './spots.js';

const cm = (v) => Math.round(v * 100);
const mm = (v) => Math.round(v * 1000);
const itemRow = (it) => [NAMES.indexOf(it.archetype), cm(it.x), cm(it.y), cm(it.z), mm(it.yaw)];

/**
 * One chunk as rows of whole numbers: [items, wires, homes, spots, hung]; lengths in centimetres, angles and sags in thousandths.
 *   items  flat: name, x, y, z, yaw      hung   flat: the same and roll, for things on top of a wall
 *   wires  flat: kind, a (x, y, z), b (x, y, z), sag, roof edge or 0
 *   homes  [act, body, x, y, z, yaw, side, pts, perches]      spots  [clip, x, z, yaw, y or 0 for the ground, partner's x, z, yaw]
 */
export const pack = (world, cx, cz) => [
  itemsIn(world, cx, cz).filter((it) => !it.wall).flatMap(itemRow),
  wiresOut(world, cx, cz).flatMap((w) => [WIRES.indexOf(w.kind), ...w.a.map(cm), ...w.b.map(cm), mm(w.sag), cm(w.roof ?? 0)]),
  homesIn(world, cx, cz).map((h) => [ACTS.indexOf(h.act), h.body, cm(h.x), cm(h.y), cm(h.z), cm(h.yaw), h.side ?? 0, (h.pts ?? []).flat().map(cm), (h.perches ?? []).flat().map(cm)]),
  spotsIn(world, cx, cz).map((s) => [CLIPS.indexOf(s.clip), cm(s.x), cm(s.z), mm(s.yaw), cm(s.y ?? 0), ...(s.partner ? [cm(s.partner.x), cm(s.partner.z), mm(s.partner.yaw)] : [])]),
  hungIn(world, cx, cz).flatMap((it) => [...itemRow(it), mm(it.roll)]),
];
