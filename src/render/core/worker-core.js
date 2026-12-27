// What a geometry worker does, without knowing whether it runs in a Web Worker, in node:worker_threads or on the main thread.
//
// Requests carry an id and a type; every request gets exactly one reply with the same id:
//   { type: 'chunk', cx, cz, level }      -> { pieces, instances }
//   { type: 'tile', tx, tz }              -> { pieces (with ranges), instances: [{ slot, ... }], lamps: [{ slot, list }], boxes }
//   { type: 'site', key, level }          -> { pieces, instances? }            instances only with the coarsest level
//   { type: 'archetype', name, level }    -> { pieces }                        model space
//                                         or { same, radius, height }          draw the coarsest level with that of archetype `same`
//   { type: 'rig', name, level }          -> { parts: [{ pieces }] }
//   { type: 'body', name, level }         -> { pieces: [one], vat }
//   { type: 'leaves', size }              -> { layers, levels: [{ size, data }] }  all leaf cards and a white one, see leaves.js
//   { type: 'colliders', cx, cz }         -> { colliders }                     contract section 6
//   { type: 'siteColliders', key }        -> { colliders }
// A content module that throws spoils only its own part of the reply; the error is listed in reply.errors.
import { leafLevels } from './leaves.js';
import { Packer, transferOf } from './pack.js';
import { CHUNK_NEAR, chunksOfTile } from './tiles.js';
import { bakeClips } from './vat.js';

/**
 * Loads content so that one broken module does not take the others down. Returns { content, errors }.
 * The modules that work are loaded together, because some of them need each other: signs ask arch where a facade has room.
 */
export async function loadTolerant(loadContent, names) {
  const errors = [];
  const load = async (only) => {
    try {
      return await loadContent({ ...(only && { only }), allowMissing: true });
    } catch (error) {
      errors.push({ module: only ? only.at(-1) : 'content', message: String(error?.message ?? error) });
      return null;
    }
  };
  let content = await load(null);
  if (content) return { content, errors };
  const good = [];
  for (const name of names) {
    const next = await load([...good, name]);
    if (!next) continue;
    good.push(name);
    content = next;
  }
  return { content: content ?? { chunkModules: [], sites: [], archetypes: {}, rigs: {}, bodies: {}, systems: {}, missing: [] }, errors };
}

/** Mean tint and occlusion (0..255), height and width of a model in metres. */
function looksOf({ positions: p, colors: c }) {
  const n = p.length / 3;
  const out = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    for (let q = 0; q < 4; q++) out[q] += c[k * 4 + q] / n;
    out[4] = Math.max(out[4], p[k * 3 + 1]);
    out[5] = Math.max(out[5], Math.hypot(p[k * 3], p[k * 3 + 2]));
  }
  return out;
}

/** Are two models the same from afar? Same leaf card and materials, nearly the same colour, up to a fifth in size. */
export function alike(a, b) {
  if (a.texture !== b.texture || a.indices.length !== b.indices.length || a.mats.some((m, k) => m !== b.mats[k])) return false;
  const other = looksOf(b);
  return looksOf(a).every((v, i) => Math.abs(v - other[i]) <= (i < 4 ? 3 : 0.2 * Math.max(v, other[i])));
}

const familyOf = (name) => /^(.+)_\d+$/.exec(name)?.[1];

/** ecology: { CARDS, cardKey, buildLeafCard } of src/ecology/index.js, or null when it does not load. */
export function createWorkerCore({ world, content, ecology = null }) {
  const waterKind = (mesh, k) => world.waterAt?.(mesh.positions[k * 3], mesh.positions[k * 3 + 2])?.kind ?? 'tank';
  const layers = new Map((ecology?.CARDS ?? []).map((name, layer) => [ecology.cardKey(name), layer]));
  const leafLayer = (texture) => layers.get(texture) ?? 0;

  /** Copies, because a module may keep and reuse its arrays and a transferred buffer is gone for good. */
  function copyInstances(list, out, errors, module, extra) {
    for (const b of list ?? []) {
      if (!b.count) continue;
      if (!content.archetypes[b.archetype]) {
        errors.push({ module, message: `unknown archetype "${b.archetype}"` });
        continue;
      }
      out.push({ ...extra, archetype: b.archetype, count: b.count, matrices: Float32Array.from(b.matrices.subarray(0, b.count * 16)), tints: b.tints ? Uint8Array.from(b.tints.subarray(0, b.count * 3)) : null });
    }
  }

  function addChunk(packer, cx, cz, level, instances, errors, extra) {
    for (const mod of content.chunkModules) {
      try {
        const made = mod.chunkMeshes(world, cx, cz, level);
        for (const mesh of made.meshes ?? []) packer.add(mesh);
        copyInstances(made.instances, instances, errors, mod.name, extra);
      } catch (error) {
        errors.push({ module: mod.name, message: `chunk ${cx},${cz} level ${level}: ${error.message ?? error}` });
      }
    }
  }

  const site = (key) => {
    const s = content.sites.find((q) => q.key === key);
    if (!s) throw new Error(`unknown landmark site "${key}"`);
    return s;
  };

  const local = (mesh, joined = false) => {
    const packer = new Packer({ local: true, leafLayer, joined });
    packer.add(mesh);
    return packer.finish();
  };

  const farModels = new Map(); // archetype -> MeshData of its coarsest level
  function farModel(name) {
    if (!farModels.has(name)) farModels.set(name, content.archetypes[name].lods.at(-1).build());
    return farModels.get(name);
  }

  /**
   * The first variant of the same plant (neem_0 for neem_2) if both look alike at the coarsest level, else null. Variants differ in how the
   * branches stand. Far away nobody sees that, but every model costs a draw call in every picture.
   */
  function twinOf(name) {
    const family = familyOf(name);
    if (!family) return null;
    const own = content.archetypes[name];
    const rules = (a) => JSON.stringify([a.castShadow !== false, a.sway ?? 0, a.lods.map((l) => String(l.maxDist))]);
    for (const [other, spec] of Object.entries(content.archetypes)) {
      if (other === name) return null;
      if (familyOf(other) === family && rules(spec) === rules(own) && alike(farModel(other), farModel(name))) return other;
    }
    return null;
  }

  /**
   * Trees that are never too far away to be seen become part of the coarse level: thousands of them would otherwise be looked at
   * one by one in every frame. What has vanished long before a chunk shows this level is left out. Returns what is neither.
   */
  const settleFar = (packer, instances) => instances.filter((b) => {
    const { maxDist = Infinity } = content.archetypes[b.archetype].lods.at(-1);
    if (maxDist <= CHUNK_NEAR.at(-1)) return false;
    if (maxDist < Infinity) return true;
    packer.addCopies(farModel(b.archetype), b);
    return false;
  });

  const answer = {
    chunk({ cx, cz, level }, errors) {
      const packer = new Packer({ waterKind, leafLayer });
      const instances = [];
      addChunk(packer, cx, cz, level, instances, errors);
      return { pieces: packer.finish(), instances };
    },

    tile({ tx, tz, level = 2 }, errors) {
      const packer = new Packer({ waterKind, leafLayer });
      const instances = [];
      const lamps = [];
      const { bounds } = world.meta;
      chunksOfTile(tx, tz).forEach(([cx, cz], slot) => {
        if (cx * 64 >= bounds.maxX || cz * 64 >= bounds.maxZ || (cx + 1) * 64 <= bounds.minX || (cz + 1) * 64 <= bounds.minZ) return;
        packer.mark(slot);
        const placed = [];
        addChunk(packer, cx, cz, level, placed, errors, { slot });
        instances.push(...settleFar(packer, placed));
        for (const mod of content.chunkModules) {
          try {
            const list = mod.lamps?.(world, cx, cz) ?? [];
            if (list.length) lamps.push({ slot, list: structuredClone(list) });
          } catch (error) {
            errors.push({ module: mod.name, message: `lamps ${cx},${cz}: ${error.message ?? error}` });
          }
        }
      });
      return { pieces: packer.finish(), instances, lamps };
    },

    site({ key, level }, errors) {
      const s = site(key);
      const packer = new Packer({ waterKind, leafLayer });
      for (const mesh of s.lods[level].build(world)) packer.add(mesh);
      const instances = [];
      if (level === s.lods.length - 1) copyInstances(s.instances?.(world), instances, errors, s.module);
      return { pieces: packer.finish(), instances };
    },

    archetype({ name, level }) {
      const { lods } = content.archetypes[name];
      const same = level > 0 && level === lods.length - 1 ? twinOf(name) : null;
      if (!same) return { pieces: local(lods[level].build(), level > 0) };
      const [height, width] = looksOf(farModel(name)).slice(4);
      return { same, radius: Math.hypot(height, width), height };
    },

    rig: ({ name, level }) => ({ parts: content.rigs[name].parts.map((part) => ({ pieces: local(part.build(level)) })) }),

    body({ name, level }) {
      const body = content.bodies[name];
      const mesh = body.lods[level].build(level);
      const pieces = local(mesh);
      if (pieces.length !== 1 || pieces[0].bucket !== 'solid') throw new Error(`body "${name}" must use solid materials only`);
      return { pieces, vat: bakeClips(body.clips, level, mesh.mats.length) };
    },

    leaves({ size }) {
      if (!ecology) throw new Error('src/ecology is missing, there are no leaf cards');
      const plain = { size, rgba: new Uint8Array(size * size * 4).fill(255) }; // the last layer, see PLAIN_LAYER in pack.js
      return { layers: ecology.CARDS.length + 1, levels: leafLevels([...ecology.CARDS.map((name) => ecology.buildLeafCard(name, size)), plain]) };
    },

    colliders({ cx, cz }, errors) {
      const colliders = [];
      for (const mod of content.chunkModules) {
        try {
          colliders.push(...mod.chunkColliders(world, cx, cz));
        } catch (error) {
          errors.push({ module: mod.name, message: `colliders ${cx},${cz}: ${error.message ?? error}` });
        }
      }
      return { colliders };
    },

    siteColliders: ({ key }) => ({ colliders: site(key).colliders(world) }),
  };

  /** Buffers of a result that can move instead of being copied. */
  function buffers(result) {
    const out = [];
    if (result.pieces) transferOf(result.pieces, out);
    for (const p of result.parts ?? []) transferOf(p.pieces, out);
    for (const b of result.instances ?? []) {
      out.push(b.matrices.buffer);
      if (b.tints) out.push(b.tints.buffer);
    }
    if (result.vat) out.push(result.vat.data.buffer);
    for (const l of result.levels ?? []) out.push(l.data.buffer);
    return out;
  }

  /** Returns { reply, transfer }. Never throws. */
  async function handle(message) {
    const { id, type } = message;
    const errors = [];
    const began = performance.now();
    try {
      if (!Object.hasOwn(answer, type)) throw new Error(`unknown request "${type}"`);
      const made = answer[type](message, errors);
      const result = made instanceof Promise ? await made : made;
      return { reply: { id, ok: true, ...result, errors, ms: performance.now() - began }, transfer: buffers(result) };
    } catch (error) {
      return { reply: { id, ok: false, errors: [...errors, { module: type, message: String(error?.message ?? error) }], ms: performance.now() - began }, transfer: [] };
    }
  }

  return { handle };
}
