// Plants as 12 bytes each, in base64: the form in which src/ecology/planted_baked.js keeps the plants of the published world.
//
//   0 species   1 variant (3 bits), platform (1 bit)   2 setting (4 bits), shelter (4 bits)   3 tint / 255
//   4 x, 6 z  millimetres from the corner of the chunk   8 scale / 20000   10 yaw / 65536 of a turn        (four numbers of 16 bits)
//
// Plants that are worked out afresh are rounded to the same steps by settle(), so both ways give the same numbers. The height is not kept:
// it is the height of the ground.
import { CHUNK } from '../world/world.js';
import { SPECIES } from './species.js';

const NAMES = Object.keys(SPECIES);
const SETTINGS = ['street', 'open', 'house', 'shrine', 'park', 'medicinal', 'bank'];
const SHELTERS = [null, 'wall', 'fence', 'parapet', 'tree', 'heap'];
const SIZE = 12;
const TURN = Math.PI * 2;

const corner = (v) => Math.floor(v / CHUNK) * CHUNK;
const steps = ({ x, z, scale, yaw, tint }) => [
  Math.floor((x - corner(x)) * 1000 + 1e-6), Math.floor((z - corner(z)) * 1000 + 1e-6), Math.round(scale * 20000), Math.round((yaw / TURN) * 65536) % 65536, Math.round(tint * 255),
];
const fromSteps = (x0, z0, [x, z, scale, yaw, tint]) => ({ x: x0 + x / 1000, z: z0 + z / 1000, scale: scale / 20000, yaw: (yaw / 65536) * TURN, tint: tint / 255 });

/** Position, size, direction and tint in the steps of the file; everything else stays. */
export const settle = (p) => ({ ...p, ...fromSteps(corner(p.x), corner(p.z), steps(p)) });

const place = (list, what, name) => {
  const i = list.indexOf(name);
  if (i < 0) throw new Error(`unknown ${what} "${name}"`);
  return i;
};

/** Modelled plants of one chunk as text. */
export function pack(plants) {
  const bytes = new Uint8Array(plants.length * SIZE);
  const view = new DataView(bytes.buffer);
  plants.forEach((p, i) => {
    const [x, z, scale, yaw, tint] = steps(p);
    const o = i * SIZE;
    bytes[o] = place(NAMES, 'species', p.species);
    bytes[o + 1] = p.variant | (p.platform ? 8 : 0);
    bytes[o + 2] = place(SETTINGS, 'setting', p.setting) | (place(SHELTERS, 'shelter', p.shelter ?? null) << 4);
    bytes[o + 3] = tint;
    [x, z, scale, yaw].forEach((v, k) => view.setUint16(o + 4 + 2 * k, v, true));
  });
  let text = '';
  for (let i = 0; i < bytes.length; i += 3 * SIZE) text += btoa(String.fromCharCode(...bytes.subarray(i, i + 3 * SIZE)));
  return text;
}

/** The plants again, standing on the ground of the world: [{ species, variant, x, y, z, scale, yaw, tint, src, setting, ... }]. */
export function unpack(text, world, cx, cz) {
  const raw = atob(text ?? '');
  const u16 = (o) => raw.charCodeAt(o) | (raw.charCodeAt(o + 1) << 8);
  return Array.from({ length: raw.length / SIZE }, (_, i) => {
    const o = i * SIZE;
    const [species, flags, kinds, tint] = [0, 1, 2, 3].map((k) => raw.charCodeAt(o + k));
    const p = fromSteps(cx * CHUNK, cz * CHUNK, [u16(o + 4), u16(o + 6), u16(o + 8), u16(o + 10), tint]);
    return { ...p, y: world.groundAt(p.x, p.z).y, species: NAMES[species], variant: flags & 7, platform: Boolean(flags & 8), setting: SETTINGS[kinds & 15], shelter: SHELTERS[kinds >> 4], src: 'modelled' };
  });
}
