// Browser entry: loads the data, joins simulation, renderer and interface, and runs the frame loop.
import { loadContent } from '../content.js';
import { createRenderer } from '../render/index.js';
import { createUi } from '../ui/index.js';
import { fetchWorld } from '../world/world.js';
import { createSession, createTownNav } from './session.js';

const boot = document.getElementById('boot');
const say = (text, share) => {
  document.getElementById('boot-text').textContent = text;
  if (share !== undefined) document.getElementById('boot-bar').value = share;
};

function fail(error) {
  console.error(error);
  boot.classList.remove('done');
  boot.classList.add('failed');
  say(`The model could not be started. ${error.message}`);
}

async function main() {
  const canvas = document.getElementById('view');
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('This browser does not offer WebGL 2. A current version of Edge or Chrome with graphics acceleration is needed.');
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  say('Reading the map', 0.02);
  const [world, content] = await Promise.all([fetchWorld(), loadContent()]);
  const nav = createTownNav(world, content);

  say('Preparing the drawing', 0.1);
  const renderer = await createRenderer({ canvas, world, content, quality: 'auto', onProgress: (share, text) => say(text ?? 'Building the streets', 0.1 + 0.6 * share) });
  const session = await createSession({ world, content, nav, colliderSource: renderer.colliderSource });

  say('Building the neighbourhood', 0.7);
  await renderer.warmup(session.state.player.eye, (share) => say('Building the neighbourhood', 0.7 + 0.3 * share));

  const ui = createUi({ root: document.getElementById('ui'), world, nav, session, renderer, storage: window.localStorage });
  const fit = () => renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  window.addEventListener('resize', fit);
  fit();
  // Only for the review, with ?review at the end of the address: a script can then draw the town from the viewpoints whose cost was counted.
  if (new URLSearchParams(window.location.search).has('review')) window.oldTown = { world, session, renderer };

  let last = performance.now();
  let stopped = false;
  function frame(now) {
    if (stopped) return;
    requestAnimationFrame(frame);
    try {
      const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      if (!ui.paused) session.advance(dt, () => ui.input.next());
      renderer.frame(session.state, session.state.env, dt);
      ui.update(session.state, dt);
    } catch (error) {
      stopped = true;
      fail(error);
    }
  }
  requestAnimationFrame(frame);
  boot.classList.add('done');
}

main().catch(fail);
