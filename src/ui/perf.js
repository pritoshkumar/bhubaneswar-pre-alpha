// The performance panel (F3): shows what renderer.stats() reports and writes it to a file. It measures nothing itself.
import { count } from './format.js';

const number = (v) => (Number.isInteger(v) || Math.abs(v) >= 100 ? count(v) : v.toFixed(1));

/** One line of text for a figure or a group of figures; nothing for lists, which nobody reads on a panel. */
function words(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? number(v) : '-';
  if (typeof v === 'string' || typeof v === 'boolean') return String(v);
  if (!v || typeof v !== 'object' || Array.isArray(v) || ArrayBuffer.isView(v)) return '';
  return Object.entries(v).map(([k, x]) => [k, words(x)]).filter(([, text]) => text).map(([k, text]) => `${k} ${text}`).join('  ');
}

/** Rows [name, text] for any statistics object. Of a list at the top, such as `problems`, the panel shows the length. */
export const perfRows = (stats) => Object.entries(stats ?? {}).map(([key, v]) => [key, Array.isArray(v) ? count(v.length) : words(v)]).filter(([, text]) => text);

/** Text of the file, with every list. Fractions are rounded to thousandths; a missing number becomes null. */
export function perfReport({ stats, player, world, settings, screen, agent, when }) {
  const plain = (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
  const at = { x: player.x, z: player.z, yaw: player.yaw, mode: player.mode, ride: player.ride?.kind ?? null };
  return JSON.stringify({ what: 'performance figures of the Old Town Bhubaneswar model', when, agent, screen, settings, map: world.meta.snapshot, at, stats }, plain, 1);
}
