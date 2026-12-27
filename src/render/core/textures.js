// Surface textures: two pairs of texture arrays (1024 and 512 texels), the stain map, leaf cards and sign pages.
//
// The arrays are allocated empty and filled layer by layer straight from decoded images, so no layer ever exists as a pixel array on
// the main thread. Layers whose file is missing or broken get the material's mean colour, so a picture always comes out.
import {
  ClampToEdgeWrapping, Data3DTexture, DataArrayTexture, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture,
  UnsignedByteType, Vector3,
} from '../../../vendor/three/build/three.module.js';
import { MATERIALS } from '../../shared/materials.js';

const MIPS = 4 / 3;

function setup(t, { srgb, anisotropy = 1, repeat = true, mips = true }) {
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.wrapT = t.wrapS;
  t.magFilter = LinearFilter;
  t.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
  t.generateMipmaps = mips;
  t.anisotropy = anisotropy;
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.unpackAlignment = 1;
  return t;
}

/** Array whose storage is allocated on the graphics card without any content. */
function emptyArray(renderer, size, layers, options) {
  const t = setup(new DataArrayTexture(null, size, size, layers), options);
  t.source.dataReady = false; // allocate only
  t.needsUpdate = true;
  renderer.initTexture(t);
  t.mipmapsAutoUpdate = false; // one pass at the end instead of one per layer
  return t;
}

function plain(size, r, g, b, a) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return data;
}

/** How a material takes part in the weather: [weight of the stain map and rain, water it soaks up, dust it holds, glow at night]. */
function character(m) {
  if (m.bucket === 'lamp') return [0, 0, 0, 1];
  const built = m.id <= 33 ? 1 : 0; // stone, walls, ground, roofs; not cloth, skin, vehicles
  const soak = Math.max(0, Math.min(1, (m.rough - 0.4) * 1.8)) * (1 - m.metal);
  return [built, soak, built ? 0.5 : 0, 0];
}

/** Runs jobs with a limited number in flight. */
async function inParallel(jobs, limit) {
  let next = 0;
  const run = async () => {
    while (next < jobs.length) await jobs[next++]();
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, run));
}

/** Vertex table of a body (vat.js) as a texture that the vertex shader reads with texelFetch. */
export function tableTexture(renderer, { width, height, data }) {
  const t = new DataTexture(data, width, height, RGBAFormat, FloatType);
  t.minFilter = NearestFilter;
  t.magFilter = NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  renderer.initTexture(t);
  t.image.data = null; // the card has it now
  return t;
}

/**
 * base   URL of the assets folder, ending in '/'
 * files  { json(url), image(url, options) }; image() resolves with something WebGL can upload, decoded without colour conversion
 */
export function createTextures({ renderer, files, base, anisotropy = 8, onProblem = () => {} }) {
  const solid = MATERIALS.filter((m) => m.bucket === 'solid');
  // Bucket 'lamp' has no texture of its own and uses the untextured layer.
  const flat = solid.find((m) => m.name === 'flat');
  const uniforms = {
    uAlbedoL: { value: null },
    uNormalL: { value: null },
    uAlbedoS: { value: null },
    uNormalS: { value: null },
    uMacro: { value: null },
    uLeaf: { value: null },
    uMatA: { value: new Float32Array(64 * 4) },
    uMatB: { value: new Float32Array(64 * 4) },
  };
  const pages = new Map(); // 'sign:0' -> uniform { value: Texture }, so that a page may arrive after the material that shows it
  let bytes = 0;

  function pageUniform(name) {
    if (!pages.has(name)) pages.set(name, { value: null });
    return pages.get(name);
  }

  const count = (size, layers, mips = true) => {
    bytes += size * size * 4 * layers * (mips ? MIPS : 1);
  };

  /** Rows of the material table: [layer, 1 = small array + 2 = loose, 1 / tile, weight] and [metal, soak, dust, glow]. */
  function table(place) {
    const A = uniforms.uMatA.value;
    const B = uniforms.uMatB.value;
    for (const m of MATERIALS) {
      const { layer, small } = place.get(m.id) ?? place.get(flat.id) ?? { layer: 0, small: false };
      const [weight, soak, dust, glow] = character(m);
      A.set([layer, (small ? 1 : 0) + (m.loose ? 2 : 0), 1 / m.tile, weight], m.id * 4);
      B.set([m.metal, soak, dust, glow], m.id * 4);
    }
  }

  /** Copies an image or raw pixels into one layer. Mipmaps are made when `last` is set. */
  function put(target, source, size, layer, last) {
    const isPixels = source instanceof Uint8Array;
    const t = setup(isPixels ? new DataTexture(source, size, size) : new Texture(source), { srgb: target.colorSpace === SRGBColorSpace, mips: false });
    target.mipmapsAutoUpdate = last;
    renderer.copyTextureToTexture(t, target, null, new Vector3(0, 0, layer));
    target.mipmapsAutoUpdate = false;
    t.dispose();
    if (!isPixels) source.close?.();
  }

  const meanOf = (m) => (m.tint ? [255, 255, 255] : m.color);

  /** Small arrays with mean colours only: what the first frame uses and what remains if no textures were baked. */
  function fallback() {
    const size = 4;
    const albedo = new Uint8Array(size * size * 4 * solid.length);
    const normal = new Uint8Array(albedo.length);
    const place = new Map();
    solid.forEach((m, i) => {
      albedo.set(plain(size, ...meanOf(m), 128), i * size * size * 4);
      normal.set(plain(size, 128, 128, Math.round(m.rough * 255), 255), i * size * size * 4);
      place.set(m.id, { layer: i, small: true });
    });
    const make = (data, srgb) => {
      const t = setup(new DataArrayTexture(data, size, size, solid.length), { srgb });
      t.needsUpdate = true;
      return t;
    };
    uniforms.uAlbedoS.value = make(albedo, true);
    uniforms.uNormalS.value = make(normal, false);
    // Both pairs must exist: a sampler without a complete texture of the right kind is an error in some drivers.
    uniforms.uAlbedoL.value = make(albedo, true);
    uniforms.uNormalL.value = make(normal, false);
    const macro = setup(new DataTexture(plain(4, 128, 128, 128, 0), 4, 4), { srgb: false });
    macro.needsUpdate = true;
    uniforms.uMacro.value = macro;
    const leaf = setup(new DataArrayTexture(plain(4, 200, 200, 200, 255), 4, 4, 1), { srgb: true, repeat: false });
    leaf.needsUpdate = true;
    uniforms.uLeaf.value = leaf;
    table(place);
  }

  function replace(name, texture) {
    uniforms[name].value?.dispose();
    uniforms[name].value = texture;
  }

  /** Loads assets/textures. progress(done, total). Without a manifest the mean colours stay. */
  async function loadSurfaces(progress = () => {}) {
    let manifest;
    try {
      manifest = await files.json(`${base}textures/manifest.json`);
    } catch (error) {
      onProblem(`no baked surface textures (${error.message}); mean colours are used`);
      return false;
    }
    const layers = readManifest(manifest);
    const sizes = [...new Set(layers.map((l) => l.size))].sort((a, b) => b - a);
    if (sizes.length > 2) throw new Error(`textures come in ${sizes.length} sizes (${sizes}); the renderer has room for two`);
    const place = new Map();
    const jobs = [];
    let done = 0;
    const made = sizes.map((size, k) => {
      const group = layers.filter((l) => l.size === size);
      const albedo = emptyArray(renderer, size, group.length, { srgb: true, anisotropy });
      const normal = emptyArray(renderer, size, group.length, { srgb: false, anisotropy });
      count(size, group.length * 2);
      const left = new Map([[albedo, group.length], [normal, group.length]]);
      group.forEach((l, layer) => {
        place.set(l.id, { layer, small: k === 1 });
        for (const [target, file, spare] of [[albedo, l.albedo, [...meanOf(MATERIALS[l.id]), 128]], [normal, l.normal, [128, 128, Math.round(MATERIALS[l.id].rough * 255), 255]]]) {
          jobs.push(async () => {
            let picture;
            try {
              picture = await files.image(`${base}textures/${file}`);
              if (picture.width !== size || picture.height !== size) throw new Error(`${file} is ${picture.width} x ${picture.height}, the manifest says ${size}`);
            } catch (error) {
              onProblem(`texture ${file}: ${error.message}`);
              picture = plain(size, ...spare);
            }
            left.set(target, left.get(target) - 1);
            put(target, picture, size, layer, left.get(target) === 0);
            progress(++done, jobs.length);
          });
        }
      });
      return { albedo, normal };
    });
    await inParallel(jobs, 8);
    replace('uAlbedoL', made[0].albedo);
    replace('uNormalL', made[0].normal);
    if (made[1]) {
      replace('uAlbedoS', made[1].albedo);
      replace('uNormalS', made[1].normal);
    }
    table(place);
    if (manifest.macro) await loadMacro(manifest.macro.file);
    return true;
  }

  async function loadMacro(file) {
    try {
      const t = setup(new Texture(await files.image(`${base}textures/${file}`)), { srgb: false, anisotropy });
      t.needsUpdate = true;
      renderer.initTexture(t);
      count(t.image.width, 1);
      replace('uMacro', t);
    } catch (error) {
      onProblem(`stain map ${file}: ${error.message}`);
    }
  }

  /** Reply of the worker to the request `leaves`. The levels are made there, because they must keep the covered area. */
  function setLeaves({ layers, levels }) {
    const { size } = levels[0];
    const t = emptyArray(renderer, size, layers, { srgb: true, repeat: false, anisotropy });
    levels.forEach((l, level) => {
      // copyTextureToTexture accepts several layers at once only from a 3D texture.
      const source = setup(new Data3DTexture(l.data, l.size, l.size, layers), { srgb: true, mips: false });
      renderer.copyTextureToTexture(source, t, null, null, 0, level);
    });
    count(size, layers);
    replace('uLeaf', t);
  }

  /** Loads assets/signs. The first row of a page is its top, v = 0 its bottom, hence the flip while decoding. */
  async function loadSigns(progress = () => {}) {
    let manifest;
    try {
      manifest = await files.json(`${base}signs/manifest.json`);
    } catch (error) {
      onProblem(`no sign pages (${error.message})`);
      return false;
    }
    let done = 0;
    await inParallel(
      manifest.pages.map((page) => async () => {
        try {
          const t = setup(new Texture(await files.image(`${base}signs/${page.file}`, { imageOrientation: manifest.uvOrigin === 'top-left' ? 'none' : 'flipY' })), { srgb: true, repeat: false, anisotropy });
          t.needsUpdate = true;
          renderer.initTexture(t);
          count(page.width, page.height / page.width);
          pageUniform(page.texture).value = t;
        } catch (error) {
          onProblem(`sign page ${page.file}: ${error.message}`);
        }
        progress(++done, manifest.pages.length);
      }),
      3,
    );
    return true;
  }

  fallback();

  return {
    uniforms,
    pageUniform,
    /** Names of all sign pages that are known so far. */
    pageNames: () => [...pages.keys()],
    loadSurfaces,
    loadSigns,
    setLeaves,
    get bytes() {
      return bytes;
    },
    dispose() {
      for (const u of ['uAlbedoL', 'uNormalL', 'uAlbedoS', 'uNormalS', 'uMacro', 'uLeaf']) uniforms[u].value?.dispose();
      for (const u of pages.values()) u.value?.dispose();
      pages.clear();
    },
  };
}

/** Layers of the manifest written by src/materials/bake.mjs, checked against the material list. */
export function readManifest(manifest) {
  return manifest.layers
    .filter((l) => MATERIALS[l.id]?.bucket === 'solid')
    .map((l) => {
      if (MATERIALS[l.id].name !== l.name) throw new Error(`texture manifest: id ${l.id} is "${l.name}", expected "${MATERIALS[l.id].name}"`);
      return { id: l.id, name: l.name, size: l.size, albedo: l.files.albedo, normal: l.files.normal };
    });
}
