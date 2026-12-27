// Sun and moon shadows. Three orthographic depth maps:
//   near  fine, the still town around the player        drawn again only when something about it changes
//   far   coarse, the still town in a wide circle        the same
//   move  vehicles, people, animals                      drawn every frame
// Every map moves in whole texels of its own grid, so edges do not crawl while the player walks. three's shadow system is not used:
// it would draw the whole town into every map in every frame.
import { DepthTexture, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, RedFormat, UnsignedByteType, UnsignedIntType, Vector3, Vector4, WebGLRenderTarget } from '../../../vendor/three/build/three.module.js';

/** radius: half the edge of the covered square; step: how far the player may walk before the map is drawn again (metres). */
export const MAPS = Object.freeze([
  { name: 'near', radius: 36, step: 6 },
  { name: 'far', radius: 230, step: 40 },
  { name: 'move', radius: 40, step: 0 },
]);
const BACK = 420; // metres towards the sun in which something can still cast a shadow into the map
const FRONT = 140;
const TURN = Math.cos((0.04 * Math.PI) / 180); // the maps follow the sun in steps of this size; at a low sun even that moves long shadows by decimetres
const PAUSE = 0.25; // seconds between two updates of the far map while things keep changing

const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/**
 * Light-space frame for a direction. Writes the snapped centre and returns it as { right, up, dir, centre }.
 * Pure arithmetic on plain vectors; exported for the tests.
 */
export function snapCentre(frame, dir, x, y, z, texel) {
  const { right, up, centre } = frame;
  frame.dir.copy(dir);
  // Light frame: right is horizontal, up completes it. A sun in the zenith needs another reference.
  if (Math.abs(dir.y) > 0.999) right.set(-dir.y, dir.x, 0).normalize();
  else right.set(dir.z, 0, -dir.x).normalize();
  up.crossVectors(dir, right).normalize();
  const u = Math.round((x * right.x + y * right.y + z * right.z) / texel) * texel;
  const v = Math.round((x * up.x + y * up.y + z * up.z) / texel) * texel;
  const w = Math.round(x * dir.x + y * dir.y + z * dir.z);
  centre.set(0, 0, 0).addScaledVector(right, u).addScaledVector(up, v).addScaledVector(dir, w);
  return frame;
}

export function createShadows({ renderer, sizes }) {
  const uniforms = {
    uShadowNear: { value: null },
    uShadowFar: { value: null },
    uShadowMove: { value: null },
    uShadowM: { value: [new Matrix4(), new Matrix4(), new Matrix4()] },
    uShadowT: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uSunDir: { value: new Vector3(0, 1, 0) },
  };
  const slots = [uniforms.uShadowNear, uniforms.uShadowFar, uniforms.uShadowMove];
  const sun = new Vector3(0, 1, 0);
  let lit = false;
  let sinceFar = Infinity;

  const maps = MAPS.map((spec, i) => ({
    ...spec,
    index: i,
    size: 0,
    target: null,
    camera: new OrthographicCamera(-spec.radius, spec.radius, spec.radius, -spec.radius, 0, BACK + FRONT),
    frame: { right: new Vector3(), up: new Vector3(), dir: new Vector3(), centre: new Vector3() },
    x: Infinity,
    z: Infinity,
    dirty: true,
    drawn: false,
  }));
  for (const m of maps) {
    m.camera.matrixAutoUpdate = false;
    m.camera.updateProjectionMatrix();
  }

  function allocate(map, size) {
    if (map.size === size) return;
    map.target?.depthTexture.dispose();
    map.target?.dispose();
    const depth = new DepthTexture(size, size, UnsignedIntType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = LinearFilter;
    depth.magFilter = LinearFilter;
    // WebGL needs a colour attachment here; one byte per texel is the smallest there is.
    map.target = new WebGLRenderTarget(size, size, { format: RedFormat, type: UnsignedByteType, depthTexture: depth, generateMipmaps: false });
    map.target.texture.name = `bt-shadow-${map.name}`;
    map.size = size;
    map.dirty = true;
    map.drawn = false;
    // Every surface shader has all three maps bound, also before the first one is drawn: they have to exist as depth textures.
    renderer.initRenderTarget(map.target);
    slots[map.index].value = depth;
    uniforms.uShadowT.value[map.index].w = 0; // nothing in it yet
  }

  function resize(next) {
    allocate(maps[0], next.shadowNear);
    allocate(maps[1], next.shadowFar);
    allocate(maps[2], next.shadowMoving);
  }
  resize(sizes);

  /** Puts the camera of a map around a point and publishes its matrix to the shaders. */
  function place(map, x, y, z) {
    const texel = (2 * map.radius) / map.size;
    const { right, up, dir, centre } = snapCentre(map.frame, sun, x, y, z, texel);
    const { camera } = map;
    camera.matrix.makeBasis(right, up, dir);
    camera.matrix.setPosition(centre.x + dir.x * BACK, centre.y + dir.y * BACK, centre.z + dir.z * BACK);
    camera.matrixWorld.copy(camera.matrix);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    uniforms.uShadowM.value[map.index].multiplyMatrices(BIAS, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    uniforms.uShadowT.value[map.index].set(1 / map.size, texel, 0.02 / (BACK + FRONT), 1);
    map.x = x;
    map.z = z;
  }

  function draw(map, scene) {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(map.target);
    renderer.render(scene, map.camera);
    renderer.setRenderTarget(before);
    map.dirty = false;
    map.drawn = true;
  }

  return {
    uniforms,
    maps,

    /** dir points to the light. Without light (null, or below the horizon) nothing is drawn and nothing is shaded. */
    setLight(dir) {
      lit = dir !== null && dir.y > 0.01;
      if (!lit) {
        for (const m of maps) m.drawn = false;
        for (const t of uniforms.uShadowT.value) t.w = 0;
        return;
      }
      uniforms.uSunDir.value.copy(dir);
      if (sun.dot(dir) < TURN) {
        sun.copy(dir);
        maps[0].dirty = true;
        maps[1].dirty = true;
      }
    },

    /** Something still was added, removed or changed inside a circle. */
    touch(x, z, r) {
      for (let i = 0; i < 2; i++) {
        const m = maps[i];
        if (Math.abs(x - m.x) < m.radius + r + 60 && Math.abs(z - m.z) < m.radius + r + 60) m.dirty = true;
      }
    },

    /** The still map that should be drawn in this frame, or null. At most one per frame. */
    due(x, z, dt) {
      if (!lit) return null;
      sinceFar += dt;
      const [near, far] = maps;
      const away = (m) => Math.max(Math.abs(x - m.x), Math.abs(z - m.z)) > m.step;
      if (!near.drawn || near.dirty || away(near)) return near;
      if (!far.drawn || ((far.dirty || away(far)) && sinceFar > PAUSE)) return far;
      return null;
    },

    drawStill(map, scene, x, y, z) {
      place(map, x, y, z);
      if (map.index === 1) sinceFar = 0;
      draw(map, scene);
    },

    drawMoving(scene, x, y, z, any) {
      const map = maps[2];
      if (!lit || !any) {
        uniforms.uShadowT.value[2].w = 0;
        return;
      }
      place(map, x, y, z);
      draw(map, scene);
    },

    resize,

    get lit() {
      return lit;
    },

    get bytes() {
      return maps.reduce((s, m) => s + m.size * m.size * 5, 0);
    },

    dispose() {
      for (const m of maps) {
        m.target?.depthTexture.dispose();
        m.target?.dispose();
      }
    },
  };
}
