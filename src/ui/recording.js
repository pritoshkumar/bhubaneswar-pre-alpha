// The route recording of the review (F3): one row per fixed step in the format of the review, with every load, restart and unstick marked.
// It only writes down what src/mobility reports. Nothing is left out or smoothed; lengths are rounded to a tenth of a millimetre.
export const FIELDS = ['time_s', 'tick', 'x', 'y', 'z', 'speed_mps', 'mode', 'vehicle_id', 'zone_id', 'sprint_requested', 'sprint_allowed', 'event'];

const plain = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null) : v ?? null);

/** Text of the file. full = the recording was too long and the end is missing. */
export function recordingReport({ rows, full, step, world, quality, agent, when }) {
  return JSON.stringify({
    what: 'route recording of the Old Town Bhubaneswar model', when, agent, quality, map: world.meta.snapshot, build: world.meta.buildId ?? null,
    complete: !full, step_s: step, fields: FIELDS, rows: rows.map((r) => FIELDS.map((f) => plain(r[f]))),
  });
}
