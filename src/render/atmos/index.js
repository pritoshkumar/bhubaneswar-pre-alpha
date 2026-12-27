// Sky, light, air, water, rain and lamps as one part of the scene. The interface that src/render/core works with:
//
//   const air = createAtmosphere({ scene, renderer, camera, quality, world });     world is optional: mist and darker edges for the big tank,
//                                  puddles in the low spots of the streets
//   air.update(env, focus, dt)     once per frame after the camera has been placed; draws the mirror picture of the water
//   air.waterMaterial(kind)        tank, pond, stream, canal, drain; for flat geometry whose surface faces up
//   air.lampLevel()                0..1, how far the street lamps are on
//   air.exposure()                 factor for the tone curve
//   air.setLamps(list)             [{ x, y, z, kind, range, power }]; the nearest eight light the scene
//   air.setQuality(name)           after a change of the settings
//   air.light                      three's DirectionalLight: sun or moon, position - target is the way to it; never casts shadows itself
//   air.dispose()
//
// Rules for the rest of the renderer: exactly one directional light (this one); materials keep `fog` switched on and get the air by
// themselves; the scene is drawn into a linear picture and the tone curve comes later; what glows or blends must not write alpha.
import { CubeTexture, DataTexture, DirectionalLight, Fog, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, PlaneGeometry, RGBAFormat, Vector2, Vector4 } from '../../../vendor/three/build/three.module.js';
import { createSurroundings, LEVELS } from './environment.js';
import { createFooting } from './footing.js';
import { lampData, LAMPS, writeAir } from './glsl.js';
import { createLamps } from './lamps.js';
import { apparentAltitude, createLight } from './light.js';
import { createPuddles } from './puddles.js';
import { createRain } from './rain.js';
import { averageClouds, createDome, createSkyUniforms, createStars } from './sky.js';
import { luminance } from './spectrum.js';
import { createWater } from './water.js';

/** mirror: edge of the mirror picture relative to the canvas; every: draw it in every n-th frame; rain: share of the drops. */
const QUALITY = {
  low: { mirror: 0, every: 1, rain: 0.4 },
  medium: { mirror: 0.34, every: 2, rain: 0.7 },
  high: { mirror: 0.5, every: 1, rain: 1 },
};
const LOOKS_PER_FRAME = 700; // of the surroundings, about 0.3 ms
const ENOUGH = 0.015; // relative change of the light that makes new surroundings worth while

/** Cube texture in the form that three expects from its own prefilter, filled by environment.js. */
function createCube(surroundings) {
  const faces = surroundings.levels[0].map((data) => {
    const t = new DataTexture(data, LEVELS[0], LEVELS[0], RGBAFormat, HalfFloatType);
    t.needsUpdate = true;
    return t;
  });
  const cube = new CubeTexture(faces);
  cube.format = RGBAFormat;
  cube.type = HalfFloatType;
  cube.colorSpace = NoColorSpace;
  cube.generateMipmaps = false;
  cube.minFilter = LinearMipmapLinearFilter;
  cube.magFilter = LinearFilter;
  // The levels below the first. three derives the number of roughness steps from this list (see environment.js).
  cube.mipmaps = LEVELS.slice(1).map((size, l) => ({ width: size, height: size, image: surroundings.levels[l + 1].map((data) => ({ image: { width: size, height: size, data } })) }));
  cube.isPMREMTexture = true;
  cube.name = 'atmos-surroundings';
  cube.needsUpdate = true;
  return cube;
}

export function createAtmosphere({ scene, renderer, camera, quality = 'high', world = null }) {
  const shore = world ? bigTank(world) : null;
  const land = world?.groundAt ? world : null; // a world may know its water and nothing else, as in tests of src/render/core
  const light = createLight(shore?.y);
  const { now } = light;
  const surroundings = createSurroundings();
  const cube = createCube(surroundings);
  const sky = createSkyUniforms();
  const dome = createDome(sky);
  const stars = createStars();
  const rain = createRain();
  const footing = createFooting(land);
  const puddles = createPuddles({ sky, world: land });
  const lamps = createLamps(LAMPS);
  const water = createWater({ renderer, scene, camera, sky, hidden: [dome.mesh, stars.points, puddles.mesh, ...rain.meshes], shore });

  const sun = new DirectionalLight(0xffffff, 0);
  sun.name = 'atmos-light';
  sun.castShadow = false;
  // Everything that may appear later (rain, stars, water behind the next corner) takes part in one picture right at the start, so that
  // its programs are built while the town is loading and not in the middle of a walk.
  const seed = new Mesh(new PlaneGeometry(0.01, 0.01), water.material('tank')); // with normals and uv like real water: they are part of three's key
  seed.position.y = -500;
  seed.frustumCulled = false;
  seed.onAfterRender = () => {
    seed.visible = false;
  };
  const objects = [sun, sun.target, dome.mesh, stars.points, puddles.mesh, ...rain.meshes, seed];
  const before = { fog: scene.fog, environment: scene.environment, environmentIntensity: scene.environmentIntensity, background: scene.background };
  scene.add(...objects);
  // Both have to be there before the first shader is built; from then on only their contents change.
  scene.fog = new Fog(0x000000, 0, 1);
  scene.environment = cube;
  scene.background = null;

  let settings = QUALITY.high;
  const clouds = averageClouds(now);
  let lit = -1; // brightness for which the surroundings were made
  let shape = -1; // and the height of the light
  let version = -1;
  const sunAt = [0, 1, 0];
  const moonAt = [0, -1, 0];
  const gaze = [0, 0, -1];
  const size = new Vector2();
  const viewport = new Vector4();
  let lines = 0; // height in pixels of the picture that the scene is drawn into: on weak cards it is smaller than the canvas
  dome.mesh.onBeforeRender = () => {
    lines = renderer.getCurrentViewport(viewport).w;
  };

  function setQuality(name) {
    settings = QUALITY[name] ?? QUALITY.high;
    water.setMirror(settings.mirror, settings.every);
    rain.setDensity(settings.rain);
  }
  setQuality(quality);

  function apparent(body, out) {
    const a = apparentAltitude(body.altitude);
    const flat = Math.cos(a);
    out[0] = Math.sin(body.azimuth) * flat;
    out[1] = Math.sin(a);
    out[2] = -Math.cos(body.azimuth) * flat;
  }

  /** Renews the light from all around in small portions whenever the sky has changed enough. */
  function refresh(all) {
    const level = luminance(now.skylight[0], now.skylight[1], now.skylight[2]) + luminance(now.ground[0], now.ground[1], now.ground[2]) * 3;
    if (!surroundings.busy && (all || Math.abs(level / lit - 1) > ENOUGH || Math.abs(now.dir[1] - shape) > 0.02)) {
      lit = level;
      shape = now.dir[1];
      surroundings.begin(now, clouds);
    }
    if (surroundings.busy && surroundings.work(all ? Infinity : LOOKS_PER_FRAME)) cube.needsUpdate = true;
  }

  function update(env, focus, dt) {
    if (!env?.sun || !env.weather) return;
    const w = env.weather;
    const starting = version < 0;
    const wasExposure = now.exposure;
    const c = camera.matrixWorld.elements;
    for (let k = 0; k < 3; k++) gaze[k] = -c[8 + k];
    light.update(env, dt, gaze);
    const fresh = version !== now.version;
    // The light jumps when somebody sets the clock: then everything that follows from it has to jump as well.
    const jumped = starting || (fresh && Math.abs(now.exposure / wasExposure - 1) > 0.25);
    version = now.version;
    apparent(env.sun, sunAt);
    if (env.moon) apparent(env.moon, moonAt);

    writeAir(now);
    sky.write(now, w.wind, dt, fresh);
    refresh(jumped);

    const beam = Math.max(now.direct[0], now.direct[1], now.direct[2]);
    sun.position.set(now.dir[0] * 100, now.dir[1] * 100, now.dir[2] * 100);
    sun.intensity = beam > 1e-7 ? beam * now.lift : 0;
    if (beam > 1e-7) sun.color.setRGB(now.direct[0] / beam, now.direct[1] / beam, now.direct[2] / beam);

    scene.environmentIntensity = now.lift;

    const time = env.time ?? 0;
    lamps.write(c[12], c[13], c[14], now.lamps, lampData);

    renderer.getDrawingBufferSize(size);
    const pixel = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, lines || size.y));
    dome.write(now, sunAt, moonAt, pixel);
    stars.write(now, env.epochMs ?? 0, time, Math.max(2, 0.0022 / pixel));
    rain.write(now, w.rain, w.wind, footing(c[12], c[13], c[14]), pixel, time, dt);
    puddles.write(now, w.wet, w.rain, c[12], c[14], pixel, time);
    water.write(now, w.wind, w.rain, pixel, time);
    water.reflect(size.x, size.y);
  }

  return {
    update,
    waterMaterial: water.material,
    lampLevel: () => now.lamps,
    exposure: () => now.exposure,
    setLamps: lamps.set,
    setQuality,
    light: sun,
    /** For tests and the console. */
    inside: { now, light, surroundings, cube, sky, dome, stars, rain, puddles, lamps, water },

    dispose() {
      scene.remove(...objects);
      seed.geometry.dispose();
      scene.fog = before.fog;
      scene.environment = before.environment;
      scene.environmentIntensity = before.environmentIntensity;
      scene.background = before.background;
      lampData[0] = 0;
      water.dispose();
      rain.dispose();
      puddles.dispose();
      stars.dispose();
      dome.dispose();
      sky.dispose();
      cube.dispose();
      sun.dispose();
    },
  };
}

/** The landmark tank, or the largest one. */
function bigTank(world) {
  const list = (world.water ?? []).filter((w) => w.kind === 'tank');
  const area = (ring) => Math.abs(ring.reduce((s, [x, z], i) => s + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0)) / 2;
  return list.find((w) => w.landmark) ?? list.sort((a, b) => area(b.outer) - area(a.outer))[0] ?? null;
}
