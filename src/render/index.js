// The renderer. Only src/render/ may import three.js.
//
//   const renderer = await createRenderer({ canvas, world, content, quality: 'auto', onProgress });
//   renderer.colliderSource                 { chunk(cx, cz), site(key) } -> Promise<Collider[]>, answered by the workers
//   await renderer.warmup(eye, onProgress)
//   renderer.frame(session.state, session.state.env, dt)
//   renderer.resize(width, height, pixelRatio); setQuality(name); setFov(degrees); stats(); resetStats(); capture(); dispose()
export { createRenderer } from './core/renderer.js';
