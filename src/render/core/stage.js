// Everything of the town that lives on the graphics card, and what happens in one frame. After a lost context the whole stage is
// thrown away and built again; the worker pool, the statistics and the settings belong to renderer.js and stay.
import { Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Scene, Vector3 } from '../../../vendor/three/build/three.module.js';
import { createEnv } from '../../env/index.js';
import { BodyList, createActors } from './actors.js';
import { createInstances } from './instances.js';
import { createMaterials } from './materials.js';
import { createModels } from './models.js';
import { Packer } from './pack.js';
import { createPlainAir } from './plain-air.js';
import { createPost } from './post.js';
import { createShadows } from './shadows.js';
import { createSight } from './sight.js';
import { createStream } from './stream.js';
import { createTextures, tableTexture } from './textures.js';
import { cellsOf, createTown, stillGroup } from './town.js';
import { createUploader, geometryOf } from './upload.js';

const LEAF_CARD = 256; // texels
const MIRROR_LEAST = 1.2; // metres: radius below which things are left out of the mirror picture, which is half as fine as the view
const MIRROR_REST = 4; // frames without a mirror picture after which nobody looks into the water any more
const MOVING_SHADOWS = 40; // metres around the player in which vehicles and people cast shadows
const JUMP = 30; // metres between two frames that nobody travels: the view starts afresh there

const NOBODY = Object.freeze({ tick: 0, alpha: 1, time: 0 }); // a session in which nothing moves

/** Lets the browser paint and take messages. Not a timer: those tick once a second while the tab is hidden. */
const pause = () => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

/**
 * gl           WebGLRenderer
 * ask          (message) -> Promise<reply>, see worker-core.js;  pool: tells when there is room for more work, see pool.js
 * settings     quality.js preset;  size { width, height } of the canvas in real pixels
 * makeAir      createAtmosphere of src/render/atmos/, or null when it does not load
 */
export async function createStage({ gl, camera, world, content, ask, pool, files, assets, settings: first, size: firstSize, makeAir, onProblem }) {
  let settings = first;
  let size = firstSize;
  const scene = new Scene();
  const shadowScene = new Scene();
  const movingScene = new Scene();
  const textures = createTextures({ renderer: gl, files, base: assets, anisotropy: Math.min(settings.anisotropy, gl.capabilities.getMaxAnisotropy()), onProblem });
  const shadows = createShadows({ renderer: gl, sizes: settings });
  const materials = createMaterials({ textures, shadows, taps: settings.taps, patches: settings.patches });
  const uploader = createUploader({ renderer: gl, material: materials.upload });
  const post = createPost({ renderer: gl });
  const stream = createStream({ cells: cellsOf(world, content.sites), reach: settings.reach, cap: settings.cache * 1e6, slots: materials.slots });

  const queue = []; // models and base level, [{ message, take, always }]: sent when the view lacks nothing
  let flying = 0; // requests on their way
  let alive = true;
  const instances = createInstances({ archetypes: content.archetypes, reach: settings.reach, need: (name, level) => queue.push(archetypeJob(name, level)) });
  const actors = createActors({ rigs: content.rigs, bodies: content.bodies, reach: settings.reach, need: (type, name, level) => queue.push(type === 'rig' ? rigJob(name, level) : bodyJob(name, level)) });
  const models = createModels({ scene, shadowScene, movingScene, materials, uploader });
  const tables = []; // vertex tables of bodies
  const lamps = [];

  let air = null;
  try {
    air = (await makeAir?.({ scene, renderer: gl, camera, quality: settings.air, world })) ?? null;
  } catch (error) {
    onProblem(`the atmosphere does not start: ${error.message}`);
  }
  air ??= createPlainAir({ scene });

  const sight = createSight(gl.getContext(), camera);
  const town = createTown({ stream, materials, instances, uploader, scene, shadowScene, water: (kind) => sight.gate(air.waterMaterial(kind)), sight, touched: shadows.touch });

  // ---- models ---------------------------------------------------------------------------------------------------------

  function archetypeJob(name, level) {
    const take = ({ pieces, same, ...size }) => {
      if (same) {
        instances.share(name, level, same, size);
        stale = true;
        return;
      }
      let radius = 0;
      let height = 0;
      for (const { sphere: [x, y, z, r], box } of pieces) {
        radius = Math.max(radius, Math.hypot(x, y, z) + r);
        height = Math.max(height, box[4]);
      }
      const kind = instances.kindOf(name);
      const done = () => {
        instances.modelReady(name, level, { radius, height, grid: pieces[0]?.scale ?? 1 });
        stale = true;
      };
      models.add(pieces, { seen: kind.seen[level], cast: kind.castShadow ? kind.cast[level] : null, mirrored: radius >= MIRROR_LEAST, done });
    };
    return { message: { type: 'archetype', name, level }, take };
  }

  function rigJob(name, level) {
    const take = ({ parts }) => {
      const lists = actors.listsOf('rig', name, level);
      const grids = parts.map((p) => p.pieces[0]?.scale ?? 0);
      let left = 1;
      const done = () => {
        if (--left === 0) actors.modelReady('rig', name, level, { grids });
      };
      parts.forEach(({ pieces }, i) => {
        if (!pieces.length) return;
        left++;
        models.add(pieces, { seen: lists.seen[i], cast: lists.cast[i], moving: true, mirrored: false, done }); // a draw call per part, for traffic behind the parapet of a tank
      });
      done();
    };
    return { message: { type: 'rig', name, level }, take };
  }

  function bodyJob(name, level) {
    const take = ({ pieces, vat }) => {
      const table = { texture: tableTexture(gl, vat), bytes: vat.width * vat.height * 16 };
      tables.push(table);
      const lists = actors.listsOf('body', name, level);
      const [x, y, z, r] = vat.sphere;
      const done = () => actors.modelReady('body', name, level, { clips: vat.clips, radius: Math.hypot(x, y - 0.8, z) + r });
      models.add(pieces, { seen: lists.seen, cast: lists.cast, moving: true, body: { key: `${name}/${level}`, texture: table.texture, vertices: pieces[0].vertices }, done });
    };
    return { message: { type: 'body', name, level }, take };
  }

  // ---- work for the pool ----------------------------------------------------------------------------------------------

  /** always: take() also gets a reply that reports a failure. */
  function send(message, take, always) {
    flying++;
    ask(message).then((reply) => {
      flying--;
      if (alive && (reply.ok || always)) take(reply);
    });
  }

  /** Sends what the view lacks, then models and base level, as long as the workers have room. */
  function feed() {
    while (pool.room > 0) {
      const r = stream.next(view);
      if (r) {
        const { cell, level } = r;
        send(town.message(cell, level), (reply) => town.receive(cell, level, reply), true);
      } else if (queue.length) {
        const job = queue.shift();
        send(job.message, job.take, job.always);
      } else return;
    }
  }

  /** Levels of detail for the current view, and what follows from them in the scene. */
  function settle(dt, instant) {
    stream.update(view, dt, instant);
    town.apply();
    if (stream.changed.length) stale = true;
  }

  // ---- one frame ------------------------------------------------------------------------------------------------------

  const view = { x: 0, y: 1.6, z: 0, vx: 0, vz: 0, dx: 0, dz: -1 };
  // What has to be in the instance lists: the view of the camera, and that of the mirrored eye while the atmosphere draws a mirror
  // picture of the water, in which trees and people appear that stand outside the first one.
  const views = new Float32Array(48);
  const ownView = views.subarray(0, 24);
  const mirrorPlanes = new Float32Array(24);
  let mirrorAge = Infinity; // frames since the last mirror picture
  let mirrorPause = 0; // and between the last two: 1 where every frame has one
  const mirrored = new Matrix4();
  const frustum = new Frustum();
  const matrix = new Matrix4(); // projection x view
  const collected = new Matrix4(); // the same when the instance lists were filled
  const lightDir = new Vector3();
  const lightTarget = new Vector3();
  if (!air.light) onProblem('the atmosphere shows no light, so nothing casts a shadow');
  const caster = { x: 0, z: 0, r: 0, min: 0 };
  const movingCaster = { x: 0, z: 0, r: 0 };
  const focus = [0, 0];
  let stale = true; // the instance lists have to be filled again

  /** Moves the view; the camera has been placed by the caller. velocity in m/s. */
  function lookFrom(vx, vz) {
    const jumped = Math.hypot(camera.position.x - view.x, camera.position.z - view.z) > JUMP;
    view.x = camera.position.x;
    view.y = camera.position.y;
    view.z = camera.position.z;
    view.vx = jumped ? 0 : vx;
    view.vz = jumped ? 0 : vz;
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const flat = Math.hypot(e[8], e[10]) || 1;
    view.dx = -e[8] / flat;
    view.dz = -e[10] / flat;
    planesOf(camera, matrix, ownView);
    return jumped;
  }

  /** Writes the six planes of a view and its matrix projection x view. */
  function planesOf(eye, whole, out) {
    whole.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    frustum.setFromProjectionMatrix(whole, eye.coordinateSystem, eye.reversedDepth);
    for (let i = 0; i < 6; i++) {
      const { normal, constant } = frustum.planes[i];
      out[i * 4] = normal.x;
      out[i * 4 + 1] = normal.y;
      out[i * 4 + 2] = normal.z;
      out[i * 4 + 3] = constant;
    }
  }

  // Called by three before each picture of the scene. Any eye but the player's is that of a mirror.
  scene.onBeforeRender = (_renderer, _scene, eye) => {
    const own = eye === camera;
    materials.shared.uCover.value = own ? 0 : 1;
    models.showUnmirrored(own);
    town.showSigns(own);
    if (own) return;
    mirrorPause = mirrorAge;
    mirrorAge = 0;
    planesOf(eye, mirrored, mirrorPlanes);
    for (let i = 0; i < 24; i++) if (views[24 + i] !== mirrorPlanes[i]) stale = true;
    views.set(mirrorPlanes, 24);
  };

  /** Direction to the sun or moon, or null. Its shadows are drawn here and not by three. */
  function readLight() {
    const { light } = air;
    if (!light || light.intensity <= 0) return null;
    light.updateWorldMatrix(true, false);
    light.target.updateWorldMatrix(true, false);
    return lightDir.setFromMatrixPosition(light.matrixWorld).sub(lightTarget.setFromMatrixPosition(light.target.matrixWorld)).normalize();
  }

  /**
   * One frame of a walk. The camera stands where it should.
   * state, env  of the session;  dt seconds;  slice: milliseconds for new buffers;  instant: nothing dissolves
   */
  function frame(state, env, dt, { vx = 0, vz = 0, slice = 3, instant = false } = {}) {
    const jumped = lookFrom(vx, vz) || instant;
    feed();
    if (pool.mode === 'main thread') pool.pump();
    uploader.run(slice);
    settle(dt, jumped);
    town.evictOne();
    draw(state, env, dt, jumped);
  }

  /** Light, instance lists, shadow maps, the scene, the finished picture. */
  function draw(state, env, dt, jumped) {
    focus[0] = view.x;
    focus[1] = view.z;
    if (jumped) sight.reset();
    sight.poll();
    air.update(env, focus, dt); // may draw the mirror picture, with the lists of the last frame
    // Where only every other frame has a mirror picture, the still shadow maps wait for the frames between.
    const busy = mirrorAge === 0 && mirrorPause > 1 && mirrorPause < MIRROR_REST && !jumped;
    const planes = mirrorAge++ < MIRROR_REST ? views : ownView;
    materials.setWeather(env, env?.time ?? state.time ?? 0, air.lampLevel?.() ?? 0);

    shadows.setLight(readLight());
    const map = busy ? null : shadows.due(view.x, view.z, dt);
    if (map) {
      caster.x = view.x;
      caster.z = view.z;
      caster.r = map.radius * 1.5; // the map is a square, and long shadows reach into it from outside
      caster.min = map.index === 1 ? 0.5 : 0; // a basket is smaller than a texel of the far map
    }
    if (stale || map || !matrix.equals(collected)) {
      instances.collect(view.x, view.y, view.z, planes, map ? caster : null);
      models.syncStill(instances.origin, map !== null);
      collected.copy(matrix);
      stale = false;
    }
    movingCaster.x = view.x;
    movingCaster.z = view.z;
    movingCaster.r = shadows.lit ? MOVING_SHADOWS : 0;
    actors.update(state, view, planes, movingCaster, dt, jumped);
    models.syncMoving(actors.origin);

    const ground = view.y - 1.5;
    if (map) shadows.drawStill(map, shadowScene, view.x, ground, view.z);
    shadows.drawMoving(movingScene, view.x, ground, view.z, actors.casting > 0);

    gl.setRenderTarget(post.target);
    gl.render(scene, camera);
    post.present(camera, air.exposure?.() ?? 1);
  }

  // ---- loading --------------------------------------------------------------------------------------------------------

  /** Requests, models and uploads that have not ended yet. */
  const underWay = () => queue.length + flying + uploader.waiting;

  /** Works until lacking() is 0. What arrives is uploaded without regard to frame times. */
  async function work(lacking, onProgress) {
    let left = lacking();
    let most = 1;
    let share = 0;
    while (left > 0 && alive) {
      most = Math.max(most, left);
      share = Math.max(share, 1 - left / most); // one reply can turn into several uploads, the bar does not go back for that
      onProgress(share);
      feed();
      if (underWay() === 0 && pool.room > 0 && lacking() > 0) {
        onProblem(`loading ends with ${left} parts missing that nobody asks for`); // better an incomplete town than an endless bar
        break;
      }
      const built = await pool.pump();
      const sent = uploader.run(30);
      await (built || sent || !pool.waiting ? pause() : pool.reply());
      left = lacking();
    }
    onProgress(1);
  }

  /** Pictures and the coarse level of the whole town, nearest to x, z first. */
  async function load(x, z, onProgress = () => {}) {
    let pictures = 0;
    const attempt = (what, promise) => promise.catch((error) => onProblem(`${what}: ${error.message}`));
    const loading = Promise.all([
      attempt('surface textures', textures.loadSurfaces((done, all) => { pictures = done / all; })),
      attempt('sign pages', textures.loadSigns()),
      attempt('leaf cards', ask({ type: 'leaves', size: LEAF_CARD }).then((reply) => { if (reply.ok && alive) textures.setLeaves(reply); })),
    ]);
    for (const { message, cell, tile } of town.baseJobs(x, z)) {
      const take = cell
        ? (reply) => town.receive(cell, cell.base, reply)
        : (reply) => {
          for (const { list } of reply.lamps ?? []) lamps.push(...list);
          town.receiveTile(tile, reply);
        };
      queue.push({ message, take, always: true });
    }
    await work(underWay, (share) => onProgress(0.75 * share + 0.25 * pictures));
    await loading;
    if (!alive) return;
    air.setLamps?.(lamps);
    onProgress(1);
  }

  let compiled = false;

  /** Everything around a place in full detail; the first time also all models and shaders. The camera is moved there. */
  async function warmup(eye, onProgress = () => {}) {
    camera.position.set(eye[0], eye[1], eye[2]);
    lookFrom(0, 0);
    const lacking = () => {
      settle(0, true);
      const { need, have } = stream.progress();
      return need - have + underWay();
    };
    await work(lacking, (share) => onProgress(0.65 * share));
    instances.askAll();
    actors.askAll();
    await work(underWay, (share) => onProgress(0.65 + 0.2 * share));
    if (!compiled && alive) {
      compiled = true;
      const env = createEnv().state; // the session has not started yet; any daylight will do
      await compile(env);
      onProgress(0.95);
      await prime(env);
    }
    stale = true;
    onProgress(1);
  }

  /** Looks once in every direction, so that the driver has met all buffers, textures and passes before the first real frame. */
  async function prime(env) {
    for (let i = 0; i < 4 && alive; i++) {
      camera.rotation.set(0, (i * Math.PI) / 2, 0);
      lookFrom(0, 0);
      settle(0, true);
      draw(NOBODY, env, 0, true);
      await pause();
    }
  }

  /**
   * Builds every shader variant and draws each once, so that no variant is met for the first time in the middle of a walk.
   * The seeds are one tiny triangle under the ground each.
   */
  async function compile(env) {
    // The atmosphere may add its environment map with its first update, and that belongs to every program.
    focus[0] = view.x;
    focus[1] = view.z;
    air.update(env, focus, 0);
    const seeds = stillGroup('seeds');
    const depthSeeds = stillGroup('seeds-depth');
    const triangle = new Packer({ local: true });
    triangle.add({
      positions: new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0, 0.001]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uvs: new Float32Array(6), colors: new Uint8Array(12).fill(255), mats: new Uint8Array(3),
      indices: new Uint32Array([0, 1, 2]),
    });
    const piece = triangle.finish()[0];
    const fresh = () => geometryOf({ ...piece, pos: piece.pos.slice(), nor: piece.nor.slice(), uv: piece.uv.slice(), col: piece.col.slice(), index: piece.index.slice() });
    const geometry = fresh();
    const bodyGeometry = fresh();
    const list = new BodyList();
    bodyGeometry.setAttribute('aPose', new InstancedBufferAttribute(list.pose, 4)).setAttribute('aDye', new InstancedBufferAttribute(list.dye, 4));
    const put = (parent, material, instanced, shape = geometry) => {
      const mesh = instanced ? new InstancedMesh(shape, material, 1) : new Mesh(shape, material);
      mesh.matrixWorld.setPosition(view.x, -200, view.z);
      if (instanced) mesh.setMatrixAt(0, new Matrix4());
      mesh.frustumCulled = false;
      parent.add(mesh);
      return mesh;
    };
    const table = tableTexture(gl, { width: 1, height: 1, data: new Float32Array(4) });
    const body = { key: 'seed', texture: table, vertices: 1 };
    for (const [bucket, page] of [['solid', null], ['foliage', null], ['glass', null], ...textures.pageNames().map((n) => ['sign', n])]) {
      for (const m of materials.meshList(bucket, page)) put(seeds, m, false);
      if (!page) put(seeds, materials.instanced(bucket), true);
    }
    put(seeds, materials.body(body.key, body), true, bodyGeometry);
    for (const bucket of ['solid', 'foliage']) {
      put(depthSeeds, materials.meshDepth(bucket), false);
      put(depthSeeds, materials.instancedDepth(bucket), true);
    }
    put(depthSeeds, materials.bodyDepth(body.key, body), true, bodyGeometry);

    // The kind of the target is part of a program, so the real one has to be bound.
    gl.setRenderTarget(post.target);
    const lit = gl.compileAsync(seeds, camera, scene);
    gl.setRenderTarget(shadows.maps[0].target);
    const dark = gl.compileAsync(depthSeeds, shadows.maps[0].camera, depthSeeds);
    gl.setRenderTarget(null);
    await Promise.all([lit, dark]);
    if (alive) {
      scene.add(seeds);
      gl.setRenderTarget(post.target);
      gl.render(scene, camera);
      gl.setRenderTarget(shadows.maps[0].target);
      gl.render(depthSeeds, shadows.maps[0].camera);
      gl.setRenderTarget(null);
      scene.remove(seeds);
    }
    for (const g of [seeds, depthSeeds]) for (const m of g.children) if (m.isInstancedMesh) m.dispose();
    geometry.dispose();
    bodyGeometry.dispose();
    table.dispose();
  }

  function apply(next, nextSize) {
    if (next.air !== settings.air) air.setQuality?.(next.air);
    settings = next;
    size = nextSize;
    const w = Math.max(16, Math.round(size.width * settings.scale));
    const h = Math.max(16, Math.round(size.height * settings.scale));
    post.resize(w, h, { msaa: Math.min(settings.msaa, gl.capabilities.maxSamples), ao: settings.ao, bloom: settings.bloom }, settings.scale < 0.99);
    shadows.resize(settings);
    materials.setDetail(settings);
    stream.setReach(settings.reach);
    stream.setCap(settings.cache * 1e6);
    instances.setReach(settings.reach);
    actors.setReach(settings.reach);
    stale = true;
  }
  apply(settings, size);

  return {
    load,
    warmup,
    frame,
    apply,
    get preset() {
      return settings;
    },
    /** Parts for tests and for looking around in the console. */
    inside: { scene, shadowScene, movingScene, textures, shadows, materials, uploader, post, stream, instances, actors, models, air, town, sight, view, lamps, queue },

    get report() {
      const { target } = post;
      let shown = [0, 0, 0];
      for (const c of stream.cells) if (c.shown >= 0) shown[Math.min(2, c.shown)]++;
      const mb = (n) => Math.round(n / 1e5) / 10;
      const memory = { geometry: mb(stream.used + stream.baseBytes + models.bytes), bodies: mb(tables.reduce((s, t) => s + t.bytes, 0)), textures: mb(textures.bytes), shadows: mb(shadows.bytes), targets: mb(post.bytes) };
      memory.total = mb(1e6 * Object.values(memory).reduce((a, b) => a + b, 0));
      return {
        picture: `${target.width} x ${target.height}`,
        memoryMB: memory,
        streaming: { level0: shown[0], level1: shown[1], level2: shown[2], missingWithin60m: stream.missing(60), onTheWay: underWay(), fades: stream.fades, instances: instances.total, movingThings: actors.drawn },
      };
    },

    dispose() {
      alive = false;
      queue.length = 0;
      town.dispose();
      sight.dispose();
      models.dispose();
      uploader.dispose();
      for (const t of tables) t.texture.dispose();
      air.dispose?.();
      materials.dispose();
      shadows.dispose();
      textures.dispose();
      post.dispose();
    },
  };
}
