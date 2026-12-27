// Stand-in for src/render/atmos/: sun, sky light and a sky colour from the sun's height, nothing more. It is used only when the real
// atmosphere is missing or fails to start, so that the town can still be seen; stats().problems says so.
import { Color, DirectionalLight, HemisphereLight, MeshStandardMaterial } from '../../../vendor/three/build/three.module.js';

export function createPlainAir({ scene }) {
  const sun = new DirectionalLight(0xffffff, 3);
  const sky = new HemisphereLight(0xbcd4f0, 0x8a7460, 1);
  const water = new MeshStandardMaterial({ color: 0x4c6048, roughness: 0.12 });
  water.name = 'plain-water';
  scene.add(sun, sun.target, sky);
  scene.background = new Color(0.5, 0.6, 0.75);
  let lamps = 0;
  let exposure = 1;
  return {
    light: sun,
    update(env) {
      const [x, y, z] = env?.sun?.dir ?? [0.5, 0.6, 0.4];
      const day = Math.max(0, Math.min(1, (y + 0.08) / 0.3));
      // Below the horizon a weak light from high up takes over; the number of lights stays the same, so no shader is built again.
      if (y > 0.02) sun.position.set(x, y, z);
      else sun.position.set(-0.4, 0.8, -0.3);
      sun.intensity = 0.05 + 3.2 * day;
      sun.color.setRGB(1, 0.72 + 0.25 * day, 0.48 + 0.42 * day);
      sky.intensity = 0.12 + 1.1 * day;
      scene.background.setRGB(0.012 + 0.45 * day, 0.018 + 0.58 * day, 0.035 + 0.75 * day);
      lamps = Math.max(0, Math.min(1, (0.1 - y) / 0.12));
      exposure = 1 + 3 * (1 - day);
    },
    waterMaterial: () => water,
    lampLevel: () => lamps,
    exposure: () => exposure,
    dispose() {
      scene.remove(sun, sun.target, sky);
      scene.background = null;
      water.dispose();
    },
  };
}
