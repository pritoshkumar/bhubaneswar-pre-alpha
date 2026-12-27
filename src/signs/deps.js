// The only file that knows where the shared code lives. On adoption into src/signs/ change '../../../../src/' to '../'
// here, and ROOT to '../../'. Nothing else in this folder refers to a path outside it.
export { MeshBuilder, mergeMeshes, checkMesh, meshBounds, trs } from '../shared/mesh.js';
export { cyl, wall, checkColliders } from '../shared/colliders.js';
export { hash32, makeRng } from '../shared/rng.js';
export { contains, triangulate, closestOnRing, closestOnSegment, convexHull, outwardNormal } from '../shared/poly.js';
export const ROOT = new URL('../../', import.meta.url);
