// Which of the many street lamps really light the scene: the nearest few, faded in and out by distance so that none switches visibly.
// Pure, no three.js.

/** Colour of the light on a facing surface at one metre, per unit of power. MODELLED: warm white LED on the streets, warmer bulbs at the stalls. */
const COLOUR = { mast: [1.06, 1, 0.86], street: [1.12, 0.98, 0.78], stall: [1.3, 0.95, 0.58] };
/** Strength at one metre for power 1. A street lamp (power 0.4, seven metres up) gives about 0.03 units on the road below. */
const STRENGTH = { mast: 9, street: 3.6, stall: 3.2 };
/** Share of the light that leaves the lamp upwards. */
const UPWARDS = { mast: 0.05, street: 0.08, stall: 0.7 };

/**
 * const lamps = createLamps(most);
 * lamps.set(list)                    [{ x, y, z, kind, range, power }], src/props/chunks.js
 * lamps.write(x, y, z, level, out)   out: Float32Array(4 * (1 + 2 * most)) as glsl.js expects it; level 0..1 = how far they are on
 */
export function createLamps(most) {
  let list = [];
  const index = new Int32Array(most + 1);
  const distance = new Float64Array(most + 1);

  function nearest(x, y, z) {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      const d = Math.sqrt((l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2) / l.weight;
      if (n === most + 1 && d >= distance[n - 1]) continue;
      let at = Math.min(n, most);
      while (at > 0 && distance[at - 1] > d) {
        distance[at] = distance[at - 1];
        index[at] = index[at - 1];
        at--;
      }
      distance[at] = d;
      index[at] = i;
      if (n < most + 1) n++;
    }
    return n;
  }

  return {
    get count() {
      return list.length;
    },

    set(next) {
      list = next.map((l) => {
        const kind = COLOUR[l.kind] ? l.kind : 'street';
        const strength = STRENGTH[kind] * l.power;
        // A mast matters from further away than a bulb over a stall.
        return { x: l.x, y: l.y, z: l.z, range: l.range, colour: COLOUR[kind].map((c) => c * strength), upwards: UPWARDS[kind], weight: Math.sqrt(l.range) };
      });
    },

    write(x, y, z, level, out) {
      if (level <= 0.001 || !list.length) {
        out[0] = 0;
        return 0;
      }
      const n = nearest(x, y, z);
      const edge = n > most ? distance[most] : Infinity;
      const used = Math.min(n, most);
      for (let i = 0; i < used; i++) {
        const l = list[index[i]];
        const t = edge === Infinity ? 1 : Math.min(1, Math.max(0, (1 - distance[i] / edge) / 0.25));
        const k = level * t * t * (3 - 2 * t);
        const o = 4 + i * 8;
        out[o] = l.x;
        out[o + 1] = l.y;
        out[o + 2] = l.z;
        out[o + 3] = l.range;
        out[o + 4] = l.colour[0] * k;
        out[o + 5] = l.colour[1] * k;
        out[o + 6] = l.colour[2] * k;
        out[o + 7] = l.upwards;
      }
      out[0] = used;
      return used;
    },
  };
}
