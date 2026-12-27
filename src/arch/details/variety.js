// Keeps neighbours apart. Choices depend only on data (seed, style, what adjoins), never on the order buildings are drawn in.
import { Rng, hash32 } from '../../shared/rng.js';
import { lookFor } from './core.js';
import { neighboursOf } from './site.js';
import { STYLES } from './style.js';

const styleOf = (b) => STYLES[b.style] ?? STYLES.plaster_modern;

/** All paints of the building's style in this building's own order of preference. */
export function paintOrder(b) {
  const r = new Rng(hash32(b.seed, 'details:paint'));
  const out = [...styleOf(b).palette];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** First preference that no adjoining house has as ITS first preference; two houses that both step aside can still meet by chance. */
export function paintFor(world, b, within = 3) {
  const taken = new Set(neighboursOf(world, b, within).filter((o) => !o.landmark).map((o) => paintOrder(o)[0].name));
  const order = paintOrder(b);
  return order.find((p) => !taken.has(p.name)) ?? order[0];
}

/** lookFor() with the neighbour-aware wall paint: pass this as `look` to every part of the building. */
export function buildingLook(world, b) {
  const look = lookFor(b.style, b.seed);
  return look.wall.mat === 'tin_sheet' ? look : { ...look, wall: { ...look.wall, rgb: paintFor(world, b).rgb } };
}

/** Split a front of length L into bays of slightly unequal width: [{ s0, s1 }]. */
export function splitBays(L, [lo, hi], seed, pad = 0) {
  const r = new Rng(hash32(seed, 'details:bays'));
  const room = L - 2 * pad;
  if (room < 0.9) return [];
  const n = Math.max(1, Math.round(room / r.range(lo, hi)));
  const parts = Array.from({ length: n }, () => r.range(0.88, 1.12));
  const k = room / parts.reduce((a, v) => a + v, 0);
  let at = pad;
  return parts.map((v) => ({ s0: at, s1: (at += v * k) }));
}

/** Shop units on a wide front: groups of one or two bays, each with its own seed, some with their own paint. */
export function shopUnits(bays, b) {
  const r = new Rng(hash32(b.seed, 'details:units'));
  const painted = !['laterite', 'brick', 'tin_sheet', 'limewash_stone'].includes(lookFor(b.style, b.seed).wall.mat);
  const units = [];
  for (let k = 0; k < bays.length; ) {
    const n = k + 1 < bays.length && r.chance(0.35) ? 2 : 1;
    const seed = hash32(b.seed, 'unit', k);
    units.push({ s0: bays[k].s0, s1: bays[k + n - 1].s1, seed, paint: painted && r.chance(0.5) ? r.pick(styleOf(b).palette).rgb : null });
    k += n;
  }
  return units;
}
