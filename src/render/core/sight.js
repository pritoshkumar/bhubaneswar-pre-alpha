// Which still waters are worth a mirror picture? The picture that the atmosphere draws for them costs as much as the town itself, while
// most tanks in front of the camera stand behind houses or are a line of three pixels in the distance.
//
// Hidden: water is drawn after everything that can hide it. A query of the graphics card around each draw tells, two or three frames
// later, whether any pixel of it was left.
// Small: the height in the picture follows from the distances to the near and the far bank and from the height of the eye.
//
// The atmosphere learns about water through onBeforeRender of its materials (it takes note of what three draws for the player's eye);
// what is not worth it is kept from it. The water itself is always drawn, so only its mirror picture can come late.
const HIDDEN_AFTER = 3; // answers in a row without a pixel; a passing cart does not switch the mirror off
const LARGE = 0.012; // share of the height of the picture; below, the shader's sky above a dark bank looks the same
const SMALL = 0.009;

/** gl: the WebGL 2 context; camera: the player's eye */
export function createSight(gl, camera) {
  const TARGET = gl.ANY_SAMPLES_PASSED_CONSERVATIVE;
  const pieces = new Map(); // mesh -> { box, surface, query, waiting, misses }
  const surfaces = new Map(); // height in cm -> { y, near, far, large }; the parts of one tank belong together
  const gated = new WeakSet();
  let running = null;

  function begin(_renderer, _scene, eye) {
    if (eye !== camera) return;
    const piece = pieces.get(this);
    if (!piece || piece.waiting) return;
    gl.beginQuery(TARGET, piece.query);
    running = piece;
  }

  function end() {
    if (!running) return;
    gl.endQuery(TARGET);
    running.waiting = true;
    running = null;
  }

  function answer(piece) {
    if (!piece.waiting || !gl.getQueryParameter(piece.query, gl.QUERY_RESULT_AVAILABLE)) return;
    piece.waiting = false;
    piece.misses = gl.getQueryParameter(piece.query, gl.QUERY_RESULT) ? 0 : piece.misses + 1;
  }

  return {
    /** Watches a mesh of water. box: [x0, y0, z0, x1, y1, z1] in the world. */
    watch(mesh, box) {
      const cm = Math.round((box[1] + box[4]) * 50);
      if (!surfaces.has(cm)) surfaces.set(cm, { y: cm / 100, near: Infinity, far: 0, large: false });
      pieces.set(mesh, { box, surface: surfaces.get(cm), query: gl.createQuery(), waiting: false, misses: 0 });
      mesh.renderOrder = 10;
      mesh.onBeforeRender = begin;
      mesh.onAfterRender = end;
    },

    forget(mesh) {
      const piece = pieces.get(mesh);
      if (piece) gl.deleteQuery(piece.query);
      pieces.delete(mesh);
    },

    /** Lets the hook of a water material hear only of what is watched, in sight and large enough. Returns the material. */
    gate(material) {
      if (gated.has(material)) return material;
      gated.add(material);
      const heard = material.onBeforeRender;
      material.onBeforeRender = (renderer, scene, eye, geometry, mesh, group) => {
        const piece = pieces.get(mesh);
        if (piece && piece.surface.large && piece.misses < HIDDEN_AFTER) heard.call(material, renderer, scene, eye, geometry, mesh, group);
      };
      return material;
    },

    /** Collects answers and measures the surfaces. Once per frame, before anything is drawn. */
    poll() {
      const at = camera.matrixWorld.elements;
      const [x, y, z] = [at[12], at[13], at[14]];
      for (const s of surfaces.values()) {
        s.near = Infinity;
        s.far = 0;
      }
      for (const piece of pieces.values()) {
        answer(piece);
        if (piece.misses >= HIDDEN_AFTER) continue;
        const { box: b, surface: s } = piece;
        s.near = Math.min(s.near, Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[2] - z, 0, z - b[5])));
        s.far = Math.max(s.far, Math.hypot(Math.max(x - b[0], b[3] - x), Math.max(z - b[2], b[5] - z)));
      }
      for (const s of surfaces.values()) {
        const share = s.near < s.far ? (camera.projectionMatrix.elements[5] / 2) * (y - s.y) * (1 / Math.max(1, s.near) - 1 / Math.max(1, s.far)) : 0;
        s.large = share > (s.large ? SMALL : LARGE);
      }
    },

    /** After a jump of the player old answers mean nothing: everything counts as seen. */
    reset() {
      for (const p of pieces.values()) p.misses = 0;
    },

    dispose() {
      for (const p of pieces.values()) gl.deleteQuery(p.query);
      pieces.clear();
    },
  };
}
