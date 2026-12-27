// Player settings: one table that says what exists, what is valid and what it is worth at first. Runs in Node.

const KEY = 'bbsr.settings';

export const SETTINGS = Object.freeze({
  quality: { options: ['auto', 'low', 'medium', 'high'], value: 'auto' },
  fov: { min: 45, max: 85, step: 5, value: 60 }, // vertical degrees, as three.js counts; 60 is about 91 across on a 16:9 screen
  headBob: { bool: true, value: true },
  mouseSpeed: { min: 0.2, max: 3, step: 0.1, value: 1 },
  invertY: { bool: true, value: false },
  sprint: { options: ['hold', 'toggle'], value: 'hold' },
  textSize: { min: 90, max: 170, step: 10, value: 100 }, // percent
  units: { options: ['metric', 'imperial'], value: 'metric' },
  hud: { options: ['quiet', 'always'], value: 'quiet' },
  motion: { options: ['system', 'reduced', 'full'], value: 'system' },
  markers: { bool: true, value: false },
});

/** The nearest valid value, or undefined when there is none. */
export function valid(id, value) {
  const s = SETTINGS[id];
  if (!s) return undefined;
  if (s.bool) return typeof value === 'boolean' ? value : undefined;
  if (s.options) return s.options.includes(value) ? value : undefined;
  const n = Number(value);
  if (value === null || value === '' || !Number.isFinite(n)) return undefined;
  const stepped = s.min + Math.round((n - s.min) / s.step) * s.step;
  return Number(Math.min(s.max, Math.max(s.min, stepped)).toFixed(3));
}

const defaults = () => Object.fromEntries(Object.entries(SETTINGS).map(([id, s]) => [id, s.value]));

/** storage: localStorage or anything with getItem and setItem; it may be missing, full or hold garbage. */
export function createSettings(storage) {
  const values = defaults();
  let keys = null; // key bindings as input.js exports them
  const listeners = new Set();

  try {
    const saved = JSON.parse(storage.getItem(KEY)) ?? {};
    for (const id of Object.keys(SETTINGS)) {
      const v = valid(id, saved.values?.[id]);
      if (v !== undefined) values[id] = v;
    }
    if (saved.keys && typeof saved.keys === 'object') keys = saved.keys;
  } catch {
    // Unreadable settings are not worth a message: the originals are a good start.
  }

  function store() {
    try {
      storage.setItem(KEY, JSON.stringify({ values, keys }));
    } catch {
      // Without storage the settings last for this visit.
    }
  }
  const tell = (id) => {
    for (const f of listeners) f(id, values[id]);
  };

  return {
    get: (id) => values[id],
    all: () => ({ ...values }),
    /** Returns the value now in force. */
    set(id, value) {
      const v = valid(id, value);
      if (v !== undefined && v !== values[id]) {
        values[id] = v;
        store();
        tell(id);
      }
      return values[id];
    },
    reset() {
      const first = defaults();
      for (const id of Object.keys(first)) {
        if (values[id] === first[id]) continue;
        values[id] = first[id];
        tell(id);
      }
      store();
    },
    get keys() {
      return keys;
    },
    set keys(next) {
      keys = next;
      store();
    },
    /** fn(id, value) after every change. Returns a function that ends the subscription. */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
