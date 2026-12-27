// The still parts of the town as three.js objects: chunks at two finer levels, the coarse level of everything in tiles, landmarks.
// stream.js decides what is shown; this file only carries it out.
import { Group, Mesh } from '../../../vendor/three/build/three.module.js';
import { CHUNK, chunkBounds } from '../../world/world.js';
import { fadeIn, fadeOut } from './instances.js';
import { pieceBytes } from './pack.js';
import { ASKED, NONE } from './stream.js';
import { CHUNK_NEAR, fadeIndex, PER_TILE, slotInTile, tileKey, tileOf, writeGroups } from './tiles.js';
import { geometryOf, plainGeometryOf } from './upload.js';

/** Stream cells of a world: every chunk that has data and every landmark site. */
export function cellsOf(world, sites) {
  const chunks = world.chunks().map(([cx, cz]) => ({ key: `c${cx},${cz}`, chunk: [cx, cz], ...chunkBounds(cx, cz), near: [...CHUNK_NEAR] }));
  const places = sites.map((s) => ({ key: `s${s.key}`, site: s.key, ...s.bounds, near: s.lods.slice(0, -1).map((l) => l.maxDist) }));
  return [...chunks, ...places];
}

/** An object whose matrices are set once and never looked at again by updateMatrixWorld(). */
function still(object) {
  object.matrixAutoUpdate = false;
  object.matrixWorldAutoUpdate = false;
  return object;
}

/** Group that keeps three.js from walking over hundreds of children that never move. */
export function stillGroup(name) {
  const g = still(new Group());
  g.name = name;
  g.updateMatrixWorld = () => {};
  return g;
}

/**
 * scene, shadowScene    parents of what the camera and the shadow maps see
 * water(kind)           material for water, from the atmosphere
 * sight                 watches the water of chunks and landmarks, see sight.js; that of the tiles is too far away for a mirror
 * touched(x, z, r)      something that casts shadows has changed inside a circle
 */
export function createTown({ stream, materials, instances, uploader, scene, shadowScene, water, sight, touched = () => {} }) {
  const seen = stillGroup('town');
  const signs = stillGroup('town-signs');
  const casting = stillGroup('town-shadows');
  scene.add(seen, signs);
  shadowScene.add(casting);
  const tiles = new Map();
  const dirty = new Set();

  for (const cell of stream.cells) {
    cell.parts = new Array(cell.base + 1).fill(null);
    cell.drawn = -1;
    cell.reach = Math.hypot(cell.maxX - cell.minX, cell.maxZ - cell.minZ) / 2;
    if (!cell.chunk) continue;
    const [tx, tz] = tileOf(...cell.chunk);
    const key = tileKey(tx, tz);
    if (!tiles.has(key)) tiles.set(key, { key, tx, tz, cells: new Array(PER_TILE), parts: null, meshes: [], cx: (tx + 0.5) * 4 * CHUNK, cz: (tz + 0.5) * 4 * CHUNK });
    cell.tile = tiles.get(key);
    cell.tile.cells[slotInTile(...cell.chunk)] = cell;
  }

  function place(mesh, piece, grid) {
    still(mesh);
    mesh.matrix.makeScale(grid, grid, grid).setPosition(...piece.origin);
    mesh.matrixWorld.copy(mesh.matrix);
    return mesh;
  }

  const castMaterial = { solid: materials.meshDepth('solid'), foliage: materials.meshDepth('foliage') };
  /** The same material wherever a chunk is shown or coming; a chunk that is going no longer casts. */
  const castList = {};
  for (const bucket of ['solid', 'foliage']) {
    castList[bucket] = [castMaterial[bucket]];
    for (let slot = 0; slot < materials.slots; slot++) castList[bucket][fadeIndex(slot, true)] = castMaterial[bucket];
  }
  const waterLists = new Map();
  /** Water is swapped at once: both levels have the same surface, and its material knows nothing about fades. */
  function waterList(kind) {
    if (!waterLists.has(kind)) {
      const m = water(kind);
      const list = [m];
      for (let slot = 0; slot < materials.slots; slot++) list[fadeIndex(slot, true)] = m;
      waterLists.set(kind, list);
    }
    return waterLists.get(kind);
  }

  /** Objects for a list of pieces. asList: material lists for draw groups (tiles) instead of single materials. */
  function build(pieces, asList) {
    const part = { meshes: [], casts: [], geometries: [], sends: [], bytes: 0 };
    for (const piece of pieces) {
      part.bytes += pieceBytes(piece);
      const isWater = piece.bucket === 'water';
      const geometry = isWater ? plainGeometryOf(piece) : geometryOf(piece);
      const list = isWater ? waterList(piece.texture) : materials.meshList(piece.bucket, piece.texture);
      const mesh = place(new Mesh(geometry, asList ? list : list[0]), piece, isWater ? 1 : piece.scale);
      mesh.name = piece.bucket;
      mesh.visible = false;
      mesh.userData.list = list;
      mesh.userData.ranges = piece.ranges;
      (piece.bucket === 'sign' ? signs : seen).add(mesh);
      part.meshes.push(mesh);
      part.geometries.push(geometry);
      if (!isWater) part.sends.push(geometry);
      else if (!asList) sight.watch(mesh, piece.box);
      if (!castMaterial[piece.bucket]) continue;
      const cast = place(new Mesh(geometry, asList ? castList[piece.bucket] : castMaterial[piece.bucket]), piece, piece.scale);
      cast.visible = false;
      casting.add(cast);
      part.casts.push(cast);
    }
    return part;
  }

  function destroy(part) {
    for (const m of part.meshes) {
      m.removeFromParent();
      sight.forget(m);
    }
    for (const m of part.casts) casting.remove(m);
    for (const g of part.geometries) g.dispose();
  }

  const owner = (cell, level) => `${cell.key}|${level}`;

  /** Reply of a worker for one level of a chunk or site. */
  function receive(cell, level, reply) {
    if (!reply.ok) {
      stream.fail(cell, level);
      return;
    }
    if (!stream.wanted(cell, level)) {
      stream.drop(cell, level);
      return;
    }
    const part = build(reply.pieces, false);
    uploader.add(part.sends, () => {
      cell.parts[level] = part;
      if (reply.instances.length) {
        // A site delivers its loose objects once, with the coarsest level, and they always stay.
        instances.add(owner(cell, level), reply.instances);
        instances.setFade(owner(cell, level), cell.site ? 255 : 0);
        if (cell.site) touched(cell.cx, cell.cz, cell.reach);
      }
      stream.ready(cell, level, part.bytes);
    });
  }

  function receiveTile(tile, reply) {
    if (!reply.ok) {
      for (const cell of tile.cells) if (cell) stream.fail(cell, cell.base);
      return;
    }
    const part = build(reply.pieces, true);
    uploader.add(part.sends, () => {
      tile.parts = part;
      tile.meshes = part.meshes.map((mesh, i) => ({ mesh, cast: part.casts.find((c) => c.geometry === mesh.geometry), ranges: reply.pieces[i].ranges, pool: [] }));
      const cells = tile.cells.filter(Boolean);
      for (const cell of cells) {
        const own = reply.instances.filter((b) => tile.cells[b.slot] === cell);
        if (own.length) {
          instances.add(owner(cell, cell.base), own);
          instances.setFade(owner(cell, cell.base), 0);
        }
        stream.ready(cell, cell.base, part.bytes / cells.length);
      }
      dirty.add(tile);
    });
  }

  function drop(cell, level) {
    const part = cell.parts[level];
    if (part) destroy(part);
    cell.parts[level] = null;
    instances.remove(owner(cell, level));
    stream.drop(cell, level);
  }

  function show(cell, level) {
    const incoming = cell.t < 1 && cell.from >= 0;
    const on = level === cell.shown;
    const going = level === cell.from;
    if (!cell.site) instances.setFade(owner(cell, level), on ? (incoming ? fadeIn(cell.t) : 255) : going ? fadeOut(cell.t) : 0);
    const part = cell.parts[level];
    if (!part) return;
    const index = on ? (incoming ? fadeIndex(cell.slot, true) : 0) : going ? fadeIndex(cell.slot, false) : -1;
    for (const mesh of part.meshes) {
      const material = index < 0 ? undefined : mesh.userData.list[index];
      mesh.visible = material !== undefined;
      if (material) mesh.material = material;
    }
    for (const mesh of part.casts) mesh.visible = on;
  }

  /** Carries out what stream.update() has changed. */
  function apply() {
    for (const cell of stream.changed) {
      if (cell.slot >= 0) materials.setFade(cell.slot, cell.t);
      for (let level = 0; level <= cell.base; level++) show(cell, level);
      if (cell.tile) dirty.add(cell.tile);
      if (cell.drawn !== cell.shown) {
        cell.drawn = cell.shown;
        touched(cell.cx, cell.cz, cell.reach);
      }
    }
    for (const tile of dirty) {
      for (const { mesh, cast, ranges, pool } of tile.meshes) {
        const groups = writeGroups(mesh.geometry.groups, pool, ranges, tile.cells);
        mesh.visible = groups.length > 0;
        if (cast) cast.visible = mesh.visible;
      }
    }
    dirty.clear();
  }

  return {
    tiles: [...tiles.values()],
    receive,
    receiveTile,
    apply,

    /** Frees at most one level per call. */
    evictOne() {
      const v = stream.evict();
      if (v) drop(v.cell, v.level);
      return Boolean(v);
    },

    /** Coarsest levels that are not there yet, nearest first: [{ tile } | { cell }]. Marks them as asked for. */
    baseJobs(x, z) {
      const jobs = [];
      for (const tile of tiles.values()) {
        const open = tile.cells.filter((c) => c && c.state[c.base] === NONE);
        for (const cell of open) cell.state[cell.base] = ASKED;
        if (open.length) jobs.push({ tile, d: Math.hypot(tile.cx - x, tile.cz - z), message: { type: 'tile', tx: tile.tx, tz: tile.tz } });
      }
      for (const cell of stream.cells) {
        if (!cell.site || cell.state[cell.base] !== NONE) continue;
        cell.state[cell.base] = ASKED;
        jobs.push({ cell, d: Math.hypot(cell.cx - x, cell.cz - z) - 200, message: { type: 'site', key: cell.site, level: cell.base } }); // landmarks are seen from afar
      }
      return jobs.sort((a, b) => a.d - b.d);
    },

    showSigns(yes) {
      signs.visible = yes;
    },

    /** Message for the worker that builds a level. */
    message: (cell, level) => (cell.site ? { type: 'site', key: cell.site, level } : { type: 'chunk', cx: cell.chunk[0], cz: cell.chunk[1], level }),

    dispose() {
      for (const cell of stream.cells) for (const part of cell.parts) if (part) destroy(part);
      for (const tile of tiles.values()) if (tile.parts) destroy(tile.parts);
      scene.remove(seen, signs);
      shadowScene.remove(casting);
    },
  };
}
