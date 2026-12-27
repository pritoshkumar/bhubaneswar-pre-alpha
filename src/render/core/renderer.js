// The renderer as the rest of the application sees it: createRenderer() of src/render/index.js.
//
// It owns the WebGL context, the worker pool and the statistics. What lives on the graphics card belongs to a stage (stage.js), which
// is built again after a lost context.
import { NoToneMapping, PerspectiveCamera, REVISION, WebGLRenderer } from '../../../vendor/three/build/three.module.js';
import { createGpuTimer } from './gpu-timer.js';
import { PITCH, Track, X, Y, YAW, Z } from './motion.js';
import { createPool } from './pool.js';
import { createGovernor, preset, QUALITY_NAMES } from './quality.js';
import { createStage } from './stage.js';
import { createStats } from './stats.js';

// Where the camera begins to draw. The depth buffer has 24 bits, and its steps grow with 1 / near: 1 mm at 50 m and 4 mm at 100 m with a plane at 0.15 m.
// Paint and frames a few millimetres before a wall flicker as soon as a step is larger than that, so the plane moves out as far as the air is empty.
const NEAR_AT_LEAST = 0.07; // touching a carved wall, getting on and off a ride: door posts and handlebars are this close
const NEAR_AT_MOST = 0.4; // leaves and hanging cloth have no colliders, nobody can promise more
const FAR = 3000;
const MOST_PIXELS = 2560 * 1440; // of the scene picture at scale 1; a 4K screen gets an enlarged picture
const SETTLE = 3000; // milliseconds after loading in which the governor does not judge frame times

/** Files over HTTP. Tests bring their own. */
const browserFiles = {
  async json(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
  async image(url, options) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...options });
  },
};

const browserWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'town-geometry' });

/** Each worker holds the whole map, so there are few; some cores stay free for the page, the browser and the driver. */
const workerCount = () => Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) / 3)));

/** The work of a worker on this thread, for browsers that refuse module workers. */
async function localCore(world, content) {
  const [{ createWorkerCore }, ecology] = await Promise.all([import('./worker-core.js'), import('../../ecology/index.js').catch(() => null)]);
  return createWorkerCore({ world, content, ecology });
}

/**
 * canvas, world, content  the page, src/world, src/content.js
 * quality                 'auto' | 'low' | 'medium' | 'high'
 * onProgress(share, text) while the pictures and the coarse level of the whole town are loaded
 * parts                   replacements for tests: context, spawn, workers, local, files { json, image }, atmosphere, assets, worldBase
 */
export async function createRenderer({ canvas, world, content, quality = 'auto', onProgress = () => {}, parts = {} }) {
  const { context, spawn = typeof Worker === 'function' ? browserWorker : null, workers = workerCount(), local = () => localCore(world, content), files = browserFiles, assets = new URL('../../../assets/', import.meta.url).href, worldBase = new URL('../../../data/world/', import.meta.url).href } = parts;
  if (!QUALITY_NAMES.includes(quality)) throw new Error(`unknown quality "${quality}"; use ${QUALITY_NAMES.join(', ')}`);

  const problems = new Map(); // text -> how often
  const onProblem = (text) => {
    if (!problems.has(text)) console.warn(`[render] ${text}`);
    problems.set(text, (problems.get(text) ?? 0) + 1);
  };

  const gl = new WebGLRenderer({ canvas, context, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  gl.toneMapping = NoToneMapping; // post.js does it
  gl.info.autoReset = false; // a frame is several passes
  gl.debug.onShaderError = (g, program, vertex, fragment) => onProblem(`a shader does not compile: ${[g.getProgramInfoLog(program), g.getShaderInfoLog(vertex), g.getShaderInfoLog(fragment)].map((s) => s?.trim()).filter(Boolean).join(' | ')}`);

  const pool = createPool({ spawn, size: workers, init: { worldBase }, local, onProblem });
  const stats = createStats();
  let timer = createGpuTimer(gl.getContext());
  const governor = createGovernor();
  const camera = new PerspectiveCamera(60, 16 / 9, NEAR_AT_LEAST, FAR);
  camera.rotation.order = 'YXZ';
  const player = new Track();

  let name = quality;
  let rung = 0;
  const canvasSize = { width: canvas.clientWidth || canvas.width || 1280, height: canvas.clientHeight || canvas.height || 720 };
  let resized = true;
  let retuned = true;
  let stage = null;
  let lost = false;
  let losses = 0;
  let gone = false;
  let settleUntil = Infinity;
  let latest = null; // arguments of the last frame, for capture()
  const counted = { calls: 0, triangles: 0 };

  function settings() {
    const s = preset(name, rung);
    s.scale *= Math.min(1, Math.sqrt(MOST_PIXELS / (canvasSize.width * canvasSize.height)));
    return s;
  }

  async function ask(message) {
    const reply = await pool.request(message);
    for (const e of reply.errors ?? []) onProblem(`${e.module}: ${e.message}`);
    return reply;
  }

  async function colliders(message) {
    const reply = await ask(message);
    if (!reply.ok) throw new Error(reply.errors.map((e) => e.message).join('; '));
    return reply.colliders;
  }

  let makeAir = parts.atmosphere;
  if (makeAir === undefined) {
    try {
      makeAir = (await import('../atmos/index.js')).createAtmosphere;
    } catch (error) {
      onProblem(`src/render/atmos does not load, plain light is used: ${error.message}`);
      makeAir = null;
    }
  }

  const newStage = () => createStage({ gl, camera, world, content, ask, pool, files, assets, settings: settings(), size: { ...canvasSize }, makeAir, onProblem });

  /** The canvas and everything that depends on size or quality, at the start of a frame and never in the middle of one. */
  function tune() {
    if (resized) {
      gl.setPixelRatio(1);
      gl.setSize(canvasSize.width, canvasSize.height, false);
      camera.aspect = canvasSize.width / canvasSize.height;
      camera.updateProjectionMatrix();
    }
    if (resized || retuned) stage.apply(settings(), { ...canvasSize });
    resized = false;
    retuned = false;
  }

  // ---- loss and return of the graphics context ---------------------------------------------------------------------

  const onLost = () => {
    lost = true;
    losses++;
    stats.pause();
  };
  const onRestored = async () => {
    const mine = losses;
    try {
      timer = createGpuTimer(gl.getContext()); // queries and extensions belong to the old context
      stage?.dispose();
      stage = null;
      const { x, y, z } = camera.position;
      const next = await newStage();
      await next.load(x, z);
      await next.warmup([x, y, z]);
      if (gone || mine !== losses) {
        next.dispose(); // lost again in the meantime
        return;
      }
      stage = next;
      lost = false;
      resized = true;
      settle();
    } catch (error) {
      onProblem(`the picture could not be restored: ${error.message}`);
    }
  };
  canvas.addEventListener?.('webglcontextlost', onLost);
  canvas.addEventListener?.('webglcontextrestored', onRestored);
  const page = globalThis.document;
  const onVisibility = () => stats.pause();
  page?.addEventListener('visibilitychange', onVisibility);

  /** Loading is over: earlier frame times say nothing about walking. */
  function settle() {
    stats.pause();
    settleUntil = performance.now() + SETTLE;
  }

  // ---- frames ------------------------------------------------------------------------------------------------------

  const eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  function aim(state) {
    const p = state.player;
    eye.x = p.eye[0];
    eye.y = p.eye[1];
    eye.z = p.eye[2];
    eye.yaw = p.yaw;
    eye.pitch = p.pitch;
    player.sample(eye, state.tick);
    const now = player.at(state.tick, state.alpha);
    camera.position.set(now[X], now[Y], now[Z]);
    camera.rotation.set(now[PITCH], now[YAW], 0);
    const up = Math.tan((camera.fov * Math.PI) / 360);
    const corner = Math.hypot(1, up, up * camera.aspect); // the corners of the plane are this many times as far away as its middle
    const near = Math.min(NEAR_AT_MOST, Math.max(NEAR_AT_LEAST, (p.air ?? 0) / corner));
    if (Math.abs(camera.near - near) > 1e-3) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }

  const motion = { vx: 0, vz: 0, slice: 3, instant: false };
  function draw(state, env, dt) {
    tune();
    aim(state);
    const steps = player.tb - player.ta;
    motion.vx = ((player.b[X] - player.a[X]) / steps) * 60;
    motion.vz = ((player.b[Z] - player.a[Z]) / steps) * 60;
    gl.info.reset();
    stage.frame(state, env, dt, motion);
    counted.calls = gl.info.render.calls;
    counted.triangles = gl.info.render.triangles;
  }

  function frame(state, env, dt) {
    if (lost || !stage) return;
    const cadence = stats.begin();
    const gpu = timer.poll();
    if (Number.isFinite(gpu)) stats.gpu(gpu);
    timer.begin();
    draw(state, env, dt);
    timer.end();
    const cpu = stats.end();
    latest = { state, env };
    if (name !== 'auto' || !Number.isFinite(cadence) || performance.now() < settleUntil) return;
    const next = governor.sample({ cadence, cpu, gpu });
    if (next !== rung) {
      rung = next;
      retuned = true;
    }
  }

  // ---- start -------------------------------------------------------------------------------------------------------

  stage = await newStage();
  tune();
  await stage.load(0, 0, (share) => onProgress(share, 'Building the town'));

  const g = gl.getContext();
  const debugInfo = g.getExtension('WEBGL_debug_renderer_info');
  const card = String(debugInfo ? g.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER));

  return {
    /** Colliders from the workers, for src/game/colliders.js. */
    colliderSource: {
      chunk: (cx, cz) => colliders({ type: 'colliders', cx, cz }),
      site: (key) => colliders({ type: 'siteColliders', key }),
    },

    /** Loads everything around a place in full detail and builds all shaders. Call again after a jump of the player. */
    async warmup(eye, progress = () => {}) {
      if (!stage) return;
      await stage.warmup(eye, progress);
      settle();
    },

    /** Draws one frame. dt: seconds since the last one. */
    frame,

    /** Size of the canvas in CSS pixels and the pixel ratio of the screen. Takes effect with the next frame. */
    resize(width, height, pixelRatio = 1) {
      const w = Math.max(1, Math.round(width * pixelRatio));
      const h = Math.max(1, Math.round(height * pixelRatio));
      if (w === canvasSize.width && h === canvasSize.height) return;
      canvasSize.width = w;
      canvasSize.height = h;
      resized = true;
    },

    setQuality(next) {
      if (!QUALITY_NAMES.includes(next)) throw new Error(`unknown quality "${next}"; use ${QUALITY_NAMES.join(', ')}`);
      name = next;
      rung = 0;
      governor.reset();
      retuned = true;
      settle();
    },

    /** Vertical field of view in degrees. */
    setFov(degrees) {
      camera.fov = degrees;
      camera.updateProjectionMatrix();
    },

    /**
     * Numbers for the performance panel and for a report (plain data, ready for JSON).
     * cadence = what the viewer sees, cpu = time in frame() on the main thread, gpu = time on the graphics card. All in milliseconds, low1 in
     * frames per second. `series` holds the single values, oldest first.
     */
    stats() {
      const s = preset(name, rung);
      return {
        renderer: card,
        three: REVISION,
        quality: { name, rung, scale: s.scale, reach: s.reach, msaa: s.msaa },
        canvas: `${canvasSize.width} x ${canvasSize.height}`,
        ...stats.report(),
        gpuTimer: timer.available,
        drawCalls: counted.calls,
        triangles: counted.triangles,
        programs: gl.info.programs?.length ?? 0,
        ...(stage?.report ?? {}),
        workers: pool.mode,
        problems: [...problems].map(([text, count]) => ({ text, count })),
        series: stats.raw(),
      };
    },

    /** Starts the statistics afresh, for example before a measured walk. */
    resetStats: () => stats.reset(),

    /** The current picture as a PNG blob. It is drawn again, because a canvas forgets its content after it was shown. */
    capture() {
      if (lost || !stage || !latest) return Promise.resolve(null);
      draw(latest.state, latest.env, 0);
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    },

    /** The stage, for tests and the console. */
    get stage() {
      return stage;
    },

    dispose() {
      gone = true;
      canvas.removeEventListener?.('webglcontextlost', onLost);
      canvas.removeEventListener?.('webglcontextrestored', onRestored);
      page?.removeEventListener('visibilitychange', onVisibility);
      pool.dispose();
      stage?.dispose();
      stage = null;
      gl.dispose();
    },
  };
}
