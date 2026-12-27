// Every content module in one place. The same function runs on the main thread, inside web workers and in Node.
//
//   const content = await loadContent();
//   content.chunkModules  [{ name, chunkMeshes, chunkColliders, lamps? }]
//   content.sites         [{ module, key, bounds, lods, colliders, instances? }]   landmarks
//   content.archetypes    { name: { castShadow, lods } }                            names are unique across modules
//   content.rigs, content.bodies                                                    vehicles; people and animals
//   content.systems       { createTraffic, createCrowd, createAnimals }             simulation factories
//   content.spots(world)  places where people linger, from the modules that own them   [{ x, z, yaw, clip, y? }]
//   content.missing       names of modules that do not exist yet (only with { allowMissing: true })

import { createObstacles } from './shared/obstacles.js';

const MODULES = [
  { name: 'ground', load: () => import('./ground/index.js') },
  { name: 'arch', load: () => import('./arch/index.js') },
  { name: 'props', load: () => import('./props/index.js') },
  {
    name: 'ecology',
    load: () => import('./ecology/index.js'),
    // Plants keep clear of garden walls, their gates and temples.
    setup: (ecology, modules, content) =>
      ecology.configure({ plotWalls: modules.get('arch')?.plotWalls, plotGates: modules.get('arch')?.plotGates, temples: templeSolids(content) }),
  },
  {
    name: 'signs',
    load: () => import('./signs/index.js'),
    // The atlas says where each board's picture is, the slots where a facade has room for one, the obstacles where nothing may hang.
    // Order of placing: landmarks, plants, signs, props. Props ask signs where the posts are, so signs must never ask props.
    async setup(signs, modules, content) {
      const [{ default: manifest }, { default: placements }] = await Promise.all([
        import('../assets/signs/manifest.json', { with: { type: 'json' } }),
        import('../assets/signs/placements.json', { with: { type: 'json' } }), // finished places of all public boards
      ]);
      signs.configure({
        manifest, placements, obstacles: signObstacles(content),
        slots: modules.get('arch')?.signSlots,
        gateSlots: modules.get('landmarks/lingaraj')?.gateSignSlots,
      });
    },
  },
  { name: 'landmarks/lingaraj', load: () => import('./landmarks/lingaraj/index.js') },
  { name: 'landmarks/east', load: () => import('./landmarks/east/index.js') },
  { name: 'landmarks/ananta', load: () => import('./landmarks/ananta/index.js') },
  { name: 'landmarks/minor', load: () => import('./landmarks/minor/index.js') },
  { name: 'landmarks/tank', load: () => import('./landmarks/tank/index.js') },
  { name: 'traffic', load: () => import('./traffic/index.js') },
  { name: 'people', load: () => import('./people/index.js') },
];

export const MODULE_NAMES = MODULES.map((m) => m.name);

/** Everything solid of the temples. The banks of the tanks are left out: src/ecology knows their edges itself. */
const templeSolids = (content) =>
  createObstacles({
    chunkColliders: content.chunkModules.filter((m) => m.name.startsWith('landmarks/') && m.name !== 'landmarks/tank').map((m) => m.chunkColliders),
    sites: content.sites.filter((s) => s.module !== 'landmarks/tank'),
  });

/** What sign boards keep clear of: landmarks and plants. The bake tool of the signs has to use the same set. */
export const signObstacles = (content) =>
  createObstacles({ chunkColliders: content.chunkModules.filter((m) => m.name === 'ecology' || m.name.startsWith('landmarks/')).map((m) => m.chunkColliders), sites: content.sites });

const SYSTEMS = ['createTraffic', 'createCrowd', 'createAnimals'];

/** True only when the module's own file is absent. A broken import inside an existing module is still an error. */
function isAbsent(error, name) {
  const file = `/src/${name}/index.js`;
  if (error?.code === 'ERR_MODULE_NOT_FOUND') return decodeURIComponent(String(error.url ?? '')).replaceAll('\\', '/').endsWith(file);
  return error instanceof TypeError && String(error.message).includes(file);
}

function mergeUnique(target, extra, kind, name) {
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (key in target) throw new Error(`${kind} "${key}" is defined twice; second definition in src/${name}`);
    target[key] = value;
  }
}

/** Joins already loaded module namespaces: [[name, namespace], ...]. */
export function assembleContent(loaded, missing = []) {
  const linger = loaded.flatMap(([, mod]) => (mod.spots ? [mod.spots] : []));
  const content = { chunkModules: [], sites: [], archetypes: {}, rigs: {}, bodies: {}, systems: {}, spots: (world) => linger.flatMap((f) => f(world)), missing };
  for (const [name, mod] of loaded) {
    if (mod.chunkMeshes) {
      content.chunkModules.push({ name, chunkMeshes: mod.chunkMeshes, chunkColliders: mod.chunkColliders ?? (() => []), ...(mod.lamps && { lamps: mod.lamps }) });
    }
    for (const site of mod.sites ?? []) {
      if (content.sites.some((s) => s.key === site.key)) throw new Error(`landmark site "${site.key}" is defined twice; second definition in src/${name}`);
      content.sites.push({ module: name, ...site });
    }
    mergeUnique(content.archetypes, mod.archetypes, 'archetype', name);
    mergeUnique(content.rigs, mod.rigs, 'rig', name);
    mergeUnique(content.bodies, mod.bodies, 'body', name);
    for (const system of SYSTEMS) if (mod[system]) mergeUnique(content.systems, { [system]: mod[system] }, 'system', name);
  }
  return content;
}

export async function loadContent({ only, allowMissing = false } = {}) {
  const wanted = only ? MODULES.filter((m) => only.includes(m.name)) : MODULES;
  const missing = [];
  const results = await Promise.all(
    wanted.map(async ({ name, load }) => {
      try {
        return [name, await load()];
      } catch (error) {
        if (allowMissing && isAbsent(error, name)) {
          missing.push(name);
          return null;
        }
        throw new Error(`src/${name} does not load: ${error.message}`, { cause: error });
      }
    }),
  );
  const loaded = new Map(results.filter(Boolean));
  const content = assembleContent([...loaded], missing);
  for (const { name, setup } of wanted) if (setup && loaded.has(name)) await setup(loaded.get(name), loaded, content);
  return content;
}
