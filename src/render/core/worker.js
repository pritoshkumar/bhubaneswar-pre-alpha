// Web Worker shell around worker-core.js. Each worker loads the world and the content modules once.
import { loadContent, MODULE_NAMES } from '../../content.js';
import { fetchWorld } from '../../world/world.js';
import { createWorkerCore, loadTolerant } from './worker-core.js';

let core = null;

async function start({ worldBase }) {
  const [world, { content, errors }, ecology] = await Promise.all([fetchWorld(worldBase), loadTolerant(loadContent, MODULE_NAMES), import('../../ecology/index.js').catch(() => null)]);
  core = createWorkerCore({ world, content, ecology });
  return errors;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      self.postMessage({ type: 'ready', errors: await start(data) });
    } catch (error) {
      self.postMessage({ type: 'failed', message: String(error?.message ?? error) });
    }
    return;
  }
  const { reply, transfer } = await core.handle(data);
  self.postMessage(reply, transfer);
};
