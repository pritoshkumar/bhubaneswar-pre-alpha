// All materials of the town, built from one patched MeshStandardMaterial and one depth-only shader.
//
// three.js uploads the uniforms of a shared material once per change of material, never per object. Values that differ between
// objects therefore live in instance attributes, or in a small set of materials that share one compiled program (fades).
import { DoubleSide, FrontSide, MeshStandardMaterial, ShaderChunk, ShaderMaterial, Vector2, Vector4 } from '../../../vendor/three/build/three.module.js';
import { MATERIALS } from '../../shared/materials.js';
import { DEPTH_FRAGMENT, DEPTH_VERTEX, FRAGMENT_PATCH, patchShader, UPLOAD_FRAGMENT, UPLOAD_VERTEX, VERTEX_PATCH } from './glsl.js';
import { fadeIndex } from './tiles.js';
import { VAT_WIDTH } from './vat.js';

export const SLOTS = 24; // cross-fades that can run at the same time
const TABLE = 64; // rows of the material table in the shader
if (MATERIALS.length > TABLE) throw new Error(`the renderer has room for ${TABLE} materials, src/shared/materials.js lists ${MATERIALS.length}`);

const DEFINE = { instanced: 'BT_INSTANCED', body: 'BT_BODY', foliage: 'BT_FOLIAGE', sign: 'BT_SIGN', fade: 'BT_FADE', glass: 'BT_GLASS', depth: 'BT_DEPTH' };

/**
 * textures  result of createTextures()
 * shadows   { uniforms } of createShadows()
 * taps, patches: see quality.js
 */
export function createMaterials({ textures, shadows, taps = 6, patches = true }) {
  // Values every material shares. Assigned by reference in onBeforeCompile, so changing .value reaches all of them.
  const shared = {
    ...textures.uniforms,
    ...shadows.uniforms,
    uWind: { value: new Vector4(1, 0, 0.1, 0) }, // direction x, z, strength (1 = fresh wind, 8 m/s), time s
    uWet: { value: new Vector4(0, 0.4, 0, 0) }, // wetness, dust
    uLamp: { value: 0 },
    uCover: { value: 0 },
  };
  const all = new Set();
  const cache = new Map();
  const detail = { BT_TAPS: taps, BT_PATCHES: patches }; // three.js leaves out a define whose value is false

  const definesOf = (traits) => {
    const defines = { BT_MATERIALS: TABLE, BT_VAT_WIDTH: VAT_WIDTH, ...detail };
    for (const [trait, name] of Object.entries(DEFINE)) if (traits[trait]) defines[name] = '';
    return defines;
  };

  function surface(traits, own = {}) {
    const m = new MeshStandardMaterial({ roughness: 1, metalness: 0, side: traits.foliage ? DoubleSide : FrontSide });
    m.name = `bt-${Object.keys(DEFINE).filter((k) => traits[k]).join('-') || 'solid'}`;
    m.defines = { ...m.defines, ...definesOf(traits) };
    m.index0AttributeName = 'aPos'; // attribute 0 must not be an instanced one
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = patchShader(shader.vertexShader, VERTEX_PATCH, ShaderChunk);
      shader.fragmentShader = patchShader(shader.fragmentShader, FRAGMENT_PATCH, ShaderChunk);
    };
    m.customProgramCacheKey = () => 'bt-surface-1'; // everything that differs is in the defines
    if (traits.foliage) m.alphaToCoverage = true;
    if (traits.glass) {
      m.transparent = true;
      m.depthWrite = false;
    }
    all.add(m);
    return m;
  }

  function depth(kind, own = {}) {
    const traits = { ...kind, depth: true };
    const m = new ShaderMaterial({
      name: `bt-depth-${Object.keys(DEFINE).filter((k) => traits[k]).join('-') || 'solid'}`,
      defines: definesOf(traits),
      uniforms: { ...shared, ...own },
      vertexShader: DEPTH_VERTEX,
      fragmentShader: DEPTH_FRAGMENT,
      side: DoubleSide, // walls have no inside, so the side that faces the sun must cast
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 2,
    });
    m.index0AttributeName = 'aPos'; // not accepted by the constructor
    all.add(m);
    return m;
  }

  /** Materials of the same traits are shared. key must describe `own`. */
  function get(kind, traits, key = '', own) {
    const id = `${kind}|${Object.keys(DEFINE).map((k) => (traits[k] ? 1 : 0)).join('')}|${key}`;
    let m = cache.get(id);
    if (!m) {
      m = kind === 'depth' ? depth(traits, own?.()) : surface(traits, own?.());
      cache.set(id, m);
    }
    return m;
  }

  const bucketTraits = (bucket) => {
    if (bucket === 'solid') return {};
    if (bucket === 'foliage' || bucket === 'sign' || bucket === 'glass') return { [bucket]: true };
    throw new Error(`bucket "${bucket}" is not drawn with a surface material`);
  };
  const pageOf = (texture) => (texture ? { uPage: textures.pageUniform(texture) } : {});

  const upload = new ShaderMaterial({ name: 'bt-upload', vertexShader: UPLOAD_VERTEX, fragmentShader: UPLOAD_FRAGMENT, depthTest: false, depthWrite: false, colorWrite: false });
  upload.index0AttributeName = 'aPos';

  // One pair of fade values per slot, shared by all materials of that slot.
  const fades = Array.from({ length: SLOTS }, () => ({ in: { value: new Vector2(1, 1) }, out: { value: new Vector2(0, -1) } }));
  const fadeLists = new Map();

  return {
    shared,
    slots: SLOTS,

    /**
     * Material list for meshes that are drawn in place, indexed like the draw groups of tiles.js:
     * [plain, slot 0 coming, slot 0 going, slot 1 coming, ...]. Entries are made when they are first used.
     */
    meshList(bucket, texture = null) {
      const key = `${bucket}|${texture ?? ''}`;
      let list = fadeLists.get(key);
      if (!list) {
        const traits = bucketTraits(bucket);
        list = [get('surface', traits, texture ?? '', () => pageOf(texture))];
        for (let slot = 0; slot < SLOTS; slot++) {
          for (const incoming of [true, false]) {
            const uFade = incoming ? fades[slot].in : fades[slot].out;
            list[fadeIndex(slot, incoming)] = get('surface', { ...traits, fade: true }, `${texture ?? ''}#${slot}${incoming ? 'i' : 'o'}`, () => ({ uFade, ...pageOf(texture) }));
          }
        }
        fadeLists.set(key, list);
      }
      return list;
    },

    /** t: progress of the cross-fade in a slot, 0..1. */
    setFade(slot, t) {
      fades[slot].in.value.x = t;
      fades[slot].out.value.x = t;
    },

    /** For everything drawn through instance lists. */
    instanced: (bucket, texture = null) => get('surface', { ...bucketTraits(bucket), instanced: true }, texture ?? '', () => pageOf(texture)),
    instancedDepth: (bucket) => get('depth', { foliage: bucket === 'foliage', instanced: true }),
    meshDepth: (bucket) => get('depth', { foliage: bucket === 'foliage' }),

    /** vat: { texture, vertices }. A material per body and level, because the vertex table is a uniform. */
    body: (key, vat) => get('surface', { instanced: true, body: true }, key, () => ({ uVat: { value: vat.texture }, uVatVertices: { value: vat.vertices } })),
    bodyDepth: (key, vat) => get('depth', { instanced: true, body: true }, key, () => ({ uVat: { value: vat.texture }, uVatVertices: { value: vat.vertices } })),

    upload,

    /** Both values are part of the shaders: a change builds all of them again. */
    setDetail({ taps, patches }) {
      if (taps === detail.BT_TAPS && patches === detail.BT_PATCHES) return;
      detail.BT_TAPS = taps;
      detail.BT_PATCHES = patches;
      for (const m of all) {
        Object.assign(m.defines, detail);
        m.needsUpdate = true;
      }
    },

    /** env of contract section 8, seconds of real time, 0..1 lamp level. */
    setWeather(env, time, lamp) {
      const w = env?.weather;
      const [x, z] = w?.wind ?? [1, 0];
      const speed = Math.hypot(x, z);
      shared.uWind.value.set(speed ? x / speed : 1, speed ? z / speed : 0, Math.min(1.6, (speed / 8) ** 1.3), time);
      const wet = Math.max(0, Math.min(1, w?.wet ?? 0));
      shared.uWet.value.set(wet, 0.55 * (1 - wet), 0, 0);
      shared.uLamp.value = lamp;
    },

    dispose() {
      for (const m of all) m.dispose();
      upload.dispose();
      all.clear();
      cache.clear();
      fadeLists.clear();
    },
  };
}

