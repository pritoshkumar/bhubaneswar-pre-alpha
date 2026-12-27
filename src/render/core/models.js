// Everything that is drawn many times, as three.js objects: one InstancedMesh per model, level and material bucket, for the camera
// and once more for the shadow maps. The lists behind them are filled by instances.js and actors.js.
import { BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4 } from '../../../vendor/three/build/three.module.js';
import { stillGroup } from './town.js';
import { geometryOf } from './upload.js';

/** Second geometry with the same vertex buffers, for lists that bring their own per-instance attributes. Dispose both together. */
function twin(geometry) {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
  g.setIndex(geometry.index);
  g.boundingSphere = geometry.boundingSphere;
  return g;
}

/** Shows one InstanceList through one or more meshes that share its matrix buffer. */
class View {
  constructor(list, meshes) {
    this.list = list;
    this.meshes = meshes;
    this.array = null;
    this.attributes = [];
  }

  sync() {
    const { list, meshes } = this;
    const n = list.count;
    for (const m of meshes) {
      m.count = n;
      m.visible = n > 0;
    }
    if (!n) return;
    if (this.array !== list.matrices) this.connect();
    for (const { attribute, range, size } of this.attributes) {
      range.count = n * size;
      attribute.clearUpdateRanges();
      attribute.updateRanges.push(range);
      attribute.needsUpdate = true;
    }
  }

  /** New buffers: at the first use and after the list has grown. */
  connect() {
    const { list, meshes } = this;
    const make = (array, size) => {
      const attribute = new InstancedBufferAttribute(array, size);
      attribute.setUsage(DynamicDrawUsage);
      this.attributes.push({ attribute, size, range: { start: 0, count: 0 } });
      return attribute;
    };
    for (const m of meshes) m.dispose(); // frees the old buffer
    this.attributes.length = 0;
    this.array = list.matrices;
    const matrix = make(list.matrices, 16);
    for (const m of meshes) m.instanceMatrix = matrix;
    if (!list.pose) return;
    // Lists of people have a fixed size, so this happens only once and the attributes can live in the geometry.
    const pose = make(list.pose, 4);
    const dye = make(list.dye, 4);
    for (const m of meshes) m.geometry.setAttribute('aPose', pose).setAttribute('aDye', dye);
  }
}

export function createModels({ scene, shadowScene, movingScene, materials, uploader }) {
  const groups = { scene: stillGroup('models'), unmirrored: stillGroup('models-unmirrored'), shadow: stillGroup('models-shadows'), moving: stillGroup('actors-shadows') };
  scene.add(groups.scene, groups.unmirrored);
  shadowScene.add(groups.shadow);
  movingScene.add(groups.moving);
  const still = []; // views that change only when the camera or the town does
  const stillCasts = []; // and the lists for the shadow maps of still things
  const alive = []; // views of vehicles, people, animals
  const geometries = [];
  const places = { still: new Matrix4(), alive: new Matrix4() };
  let bytes = 0;

  function meshes(parent, pieces, shapes, place, materialOf) {
    const out = [];
    pieces.forEach((piece, i) => {
      const material = materialOf(piece);
      if (!material) return;
      const mesh = new InstancedMesh(shapes[i], material, 0);
      mesh.name = piece.bucket;
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.matrixWorld = place; // one matrix for all: instances are placed relative to a common origin near the camera
      mesh.frustumCulled = false; // the lists hold only what can be seen
      mesh.visible = false;
      parent.add(mesh);
      out.push(mesh);
    });
    return out;
  }

  const casts = (piece) => piece.bucket === 'solid' || piece.bucket === 'foliage';

  return {
    /**
     * Adds a model. pieces come from the worker with their own origin (Packer local).
     * seen, cast   InstanceList for the camera and for the shadow maps (cast may be null)
     * moving       belongs to vehicles or people
     * mirrored     false: nobody will miss it in the mirror picture of the water
     * body         { key, texture, vertices } for vertex animation
     * done()       called when its buffers are on the graphics card
     */
    add(pieces, { seen, cast, moving = false, mirrored = true, body = null, done = () => {} }) {
      const shapes = pieces.map(geometryOf);
      const place = moving ? places.alive : places.still;
      const views = moving ? alive : still;
      const surface = body ? () => materials.body(body.key, body) : (piece) => (piece.bucket === 'water' ? null : materials.instanced(piece.bucket, piece.texture));
      views.push(new View(seen, meshes(mirrored ? groups.scene : groups.unmirrored, pieces, shapes, place, surface)));
      if (cast) {
        const depth = body ? () => materials.bodyDepth(body.key, body) : (piece) => (casts(piece) ? materials.instancedDepth(piece.bucket) : null);
        const own = body ? shapes.map(twin) : shapes;
        if (body) geometries.push(...own);
        const list = meshes(moving ? groups.moving : groups.shadow, pieces, own, place, depth);
        if (list.length) (moving ? alive : stillCasts).push(new View(cast, list));
      }
      geometries.push(...shapes);
      for (const p of pieces) bytes += p.vertices * 24 + p.index.byteLength;
      uploader.add(shapes, done);
    },

    /** Sends the lists to the graphics card. origin: what the positions in them are relative to. casts: a shadow map is due. */
    syncStill(origin, shadows) {
      places.still.setPosition(origin[0], origin[1], origin[2]);
      for (let i = 0; i < still.length; i++) still[i].sync();
      if (shadows) for (let i = 0; i < stillCasts.length; i++) stillCasts[i].sync();
    },
    syncMoving(origin) {
      places.alive.setPosition(origin[0], origin[1], origin[2]);
      for (let i = 0; i < alive.length; i++) alive[i].sync();
    },

    showUnmirrored(yes) {
      groups.unmirrored.visible = yes;
    },

    get bytes() {
      return bytes;
    },

    dispose() {
      for (const v of [...still, ...stillCasts, ...alive]) for (const m of v.meshes) m.dispose();
      for (const g of geometries) g.dispose();
      scene.remove(groups.scene, groups.unmirrored);
      shadowScene.remove(groups.shadow);
      movingScene.remove(groups.moving);
    },
  };
}
