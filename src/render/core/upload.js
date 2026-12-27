// Brings vertex buffers to the graphics card in small portions.
//
// The browser creates the real buffers when they are first drawn with. A new mesh that simply appears would do that in the middle
// of a frame, so each one is first drawn once, with three indices, into a picture of one pixel, inside a time slice.
import { BufferAttribute, BufferGeometry, Camera, Mesh, Scene, Sphere, Vector3, WebGLRenderTarget } from '../../../vendor/three/build/three.module.js';

/** The copy in the main memory is not needed once the card has one. After a lost context everything is built again by the workers. */
function release() {
  this.array = null;
}

function attribute(array, size, normalized) {
  const a = new BufferAttribute(array, size, normalized);
  a.onUpload(release);
  return a;
}

/** Geometry of a piece from pack.js in the coordinates of its grid. */
export function geometryOf(piece) {
  const g = new BufferGeometry();
  g.setAttribute('aPos', attribute(piece.pos, 4, true));
  g.setAttribute('aNor', attribute(piece.nor, 4, true));
  g.setAttribute('aUv', attribute(piece.uv, 2, false));
  g.setAttribute('aCol', attribute(piece.col, 4, true));
  // three.js switches a lit material to flat shading when a geometry has no attribute of this name. The shaders read aNor.
  g.setAttribute('normal', g.attributes.aNor);
  g.setIndex(attribute(piece.index, 1, false));
  const [x, y, z, r] = piece.sphere;
  const [ox, oy, oz] = piece.origin;
  g.boundingSphere = new Sphere(new Vector3((x - ox) / piece.scale, (y - oy) / piece.scale, (z - oz) / piece.scale), r / piece.scale);
  return g;
}

/** Ordinary position, normal, uv in metres from the origin of the piece: for water, whose material belongs to the atmosphere. */
export function plainGeometryOf(piece) {
  const n = piece.vertices;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    for (let q = 0; q < 3; q++) {
      position[k * 3 + q] = (Math.max(-32767, piece.pos[k * 4 + q]) / 32767) * piece.scale;
      normal[k * 3 + q] = piece.nor[k * 4 + q] / 127;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', attribute(position, 3, false));
  g.setAttribute('normal', attribute(normal, 3, false));
  g.setAttribute('uv', attribute(piece.uv, 2, false));
  g.setIndex(attribute(piece.index, 1, false));
  const [x, y, z, r] = piece.sphere;
  g.boundingSphere = new Sphere(new Vector3(x - piece.origin[0], y - piece.origin[1], z - piece.origin[2]), r);
  return g;
}

export function createUploader({ renderer, material, now = () => performance.now() }) {
  const scene = new Scene();
  const camera = new Camera();
  const probe = new Mesh(new BufferGeometry(), material);
  probe.frustumCulled = false;
  scene.add(probe);
  const target = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const queue = [];

  function send(geometry) {
    probe.geometry = geometry;
    geometry.setDrawRange(0, 3);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before);
    geometry.setDrawRange(0, Infinity);
  }

  return {
    /** geometries: [BufferGeometry]; done() is called after the last one. */
    add(geometries, done) {
      queue.push({ geometries, next: 0, done });
    },

    /** Works until the slice (milliseconds) is used up, but always finishes at least one buffer set. */
    run(slice) {
      if (!queue.length) return 0;
      const end = now() + slice;
      let n = 0;
      while (queue.length) {
        const job = queue[0];
        while (job.next < job.geometries.length) {
          if (n && now() >= end) return n;
          send(job.geometries[job.next++]);
          n++;
        }
        queue.shift();
        job.done();
      }
      return n;
    },

    get waiting() {
      return queue.length;
    },

    dispose() {
      queue.length = 0;
      target.dispose();
    },
  };
}
