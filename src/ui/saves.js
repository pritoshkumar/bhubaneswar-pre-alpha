// Saved walks: several places plus one automatic, export and import as a JSON file. Runs in Node.
//
// This file only wraps what session.save() returns. It never looks into positions or modes, let alone changes them;
// the session works those out again when it loads. Every record carries a checksum, and each place keeps the record
// before the last one, so a damaged entry costs at most one save.
import { hash32 } from '../shared/rng.js';

export const FORMAT = 'bhubaneswar-old-town-walk';
const SCHEMA = 1;
export const AUTO = 'auto';
export const PLACES = Object.freeze([AUTO, '1', '2', '3', '4', '5']);
export const MAX_BYTES = 2_000_000;

/** MIGRATIONS[n] turns the body of schema n into the body of schema n + 1. Schema 1 is the first one in use. */
const MIGRATIONS = Object.freeze({});

const keyOf = (place) => `bbsr.walk.${place}`;
const plain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (error) => ({ ok: false, error });

/** Record -> text. The body goes through JSON first, so the checksum describes exactly what a reader gets back. */
export function encodeRecord(body, schema = SCHEMA) {
  const text = JSON.stringify(body);
  return JSON.stringify({ format: FORMAT, schema, check: hash32(text), body: JSON.parse(text) });
}

/** Text -> { ok, body } or { ok: false, error: 'empty' | 'damaged' | 'foreign' | 'newer' | 'older' | 'large' }. Never throws. */
export function decodeRecord(text, { schema = SCHEMA, migrations = MIGRATIONS } = {}) {
  if (text === null || text === undefined || text === '') return fail('empty');
  if (typeof text !== 'string') return fail('damaged');
  if (text.length > MAX_BYTES) return fail('large');
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return fail('damaged');
  }
  if (!plain(record) || record.format !== FORMAT) return fail('foreign');
  if (!Number.isInteger(record.schema) || record.schema < 1 || !plain(record.body)) return fail('damaged');
  if (record.schema > schema) return fail('newer');
  if (hash32(JSON.stringify(record.body)) !== record.check) return fail('damaged');
  let { body } = record;
  for (let v = record.schema; v < schema; v++) {
    if (!migrations[v]) return fail('older');
    try {
      body = migrations[v](body);
    } catch {
      return fail('damaged');
    }
  }
  return plain(body?.data) ? { ok: true, body } : fail('damaged');
}

/**
 * storage: localStorage or a stand-in with getItem, setItem, removeItem. now(): epoch milliseconds.
 * A body is { savedAt, place, placeOr, mode, guide, data } with data = session.save().
 */
export function createSaves({ storage, now = Date.now, schema = SCHEMA, migrations = MIGRATIONS }) {
  const get = (key) => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };

  function put(place, text) {
    const key = keyOf(place);
    try {
      const old = get(key);
      // Only a readable record may replace the reserve copy.
      if (old && decodeRecord(old, { schema, migrations }).ok) storage.setItem(`${key}.before`, old);
      storage.setItem(key, text);
      return { ok: true };
    } catch {
      return fail('storage');
    }
  }

  /** { ok, body, recovered } where recovered = the last record was damaged and the one before it is used. */
  function read(place) {
    const last = decodeRecord(get(keyOf(place)), { schema, migrations });
    if (last.ok) return { ...last, recovered: false };
    if (last.error !== 'damaged' && last.error !== 'foreign') return last;
    const before = decodeRecord(get(`${keyOf(place)}.before`), { schema, migrations });
    return before.ok ? { ...before, recovered: true } : last;
  }

  return {
    read,

    /** Everything the menu shows about the places, newest information first in each row. */
    list: () =>
      PLACES.map((place) => {
        const r = read(place);
        if (!r.ok) return { place, state: r.error };
        const { savedAt, place: name, placeOr, mode } = r.body;
        return { place, state: 'ok', recovered: r.recovered, savedAt, name: name ?? null, nameOr: placeOr ?? null, mode: mode ?? null };
      }),

    /** The place with the newest readable save, or null. */
    newest() {
      let best = null;
      for (const place of PLACES) {
        const r = read(place);
        if (r.ok && (!best || (r.body.savedAt ?? 0) > best.savedAt)) best = { place, savedAt: r.body.savedAt ?? 0 };
      }
      return best?.place ?? null;
    },

    write: (place, body) => put(place, encodeRecord({ savedAt: now(), ...body }, schema)),

    remove(place) {
      try {
        storage.removeItem(keyOf(place));
        storage.removeItem(`${keyOf(place)}.before`);
        return { ok: true };
      } catch {
        return fail('storage');
      }
    },

    /** Text for a file with the walk in this place. */
    exportText(place) {
      const r = read(place);
      return r.ok ? { ok: true, text: encodeRecord(r.body, schema) } : r;
    },

    /** Puts a file's text into the first empty place: { ok, place }. The walk on screen does not change. */
    importText(text) {
      const r = decodeRecord(text, { schema, migrations });
      if (!r.ok) return r.error === 'empty' ? fail('foreign') : r;
      const free = PLACES.find((p) => p !== AUTO && read(p).error === 'empty');
      if (!free) return fail('full');
      const done = put(free, encodeRecord(r.body, schema));
      return done.ok ? { ok: true, place: free } : done;
    },
  };
}

/**
 * Loads a saved body into the session. The walk on screen survives a save that cannot be opened: it is saved first and put
 * back. Resolves to { ok, notes } or { ok: false, error: 'session' }.
 */
export async function loadInto(session, body) {
  let before = null;
  try {
    before = session.save();
  } catch {
    // Nothing worth keeping yet.
  }
  try {
    const result = await session.load(body.data);
    if (result?.ok === false) throw new Error((result.notes ?? []).join('; '));
    return { ok: true, notes: result?.notes ?? [] };
  } catch {
    if (before) await session.load(before);
    return fail('session');
  }
}
