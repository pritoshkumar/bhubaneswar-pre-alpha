// Falling rain close to the eye and the small splashes it makes on the ground. Every drop follows from its number and the clock, so
// nothing is stored or updated per drop. Rain further away is haze (light.js), rings on water are part of the water, puddles are in
// puddles.js, and wet ground belongs to the surfaces themselves (env.weather.wet). Not a sound.
import {
  BufferAttribute, CustomBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SrcAlphaFactor, ZeroFactor,
} from '../../../vendor/three/build/three.module.js';
import { makeRng } from '../../shared/rng.js';

const BOX = [22, 13, 22]; // metres around the eye that are filled with drops
const FALL = 8.2; // m/s, drops of three to four millimetres
const SHUTTER = 1 / 45; // seconds that a drop is smeared over
const FIELD = 14; // metres, edge of the square with splashes
const POPS = 5; // splashes per second at each place: they are gone in a fifth of a second
const OPACITY = { streak: 0.6, splash: 0.75 };
const LAMPLIT = [0.0022, 0.0019, 0.0015]; // light of the lamps in the drops

export const STREAK_VERTEX = /* glsl */ `
attribute vec3 aDrop;
uniform vec3 uMoved; // distance fallen and drifted, in boxes
uniform vec3 uVelocity;
uniform vec2 uLook; // angle of one pixel, opacity
varying vec2 vStreak;
varying float vSeen;
const vec3 BOX = vec3( ${BOX.map((x) => x.toFixed(1)).join(', ')} );
void main() {
	vec3 p = fract( aDrop + uMoved - cameraPosition / BOX ) - 0.5;
	// Few drops are large; the small ones leave short and faint lines.
	float size = fract( aDrop.x * 57.0 );
	size = 0.45 + 0.55 * size * sqrt( size );
	vec3 way = uVelocity * ( ${SHUTTER.toFixed(5)} * ( 0.5 + 0.5 * size ) );
	vec4 head = viewMatrix * vec4( cameraPosition + p * BOX, 1.0 );
	vec3 along = mat3( viewMatrix ) * way;
	float far = - head.z;
	vec2 across = vec2( - along.y, along.x );
	across /= max( length( across ), 1e-5 );
	// Never thinner than a pixel; what is too thin gets fainter instead.
	float real = 0.0016 * size;
	float wide = max( real, 0.55 * uLook.x * far );
	vec3 at = head.xyz - along * position.y + vec3( across * position.x * wide, 0.0 );
	vStreak = position.xy;
	vSeen = uLook.y * size * min( 1.0, 0.15 + real / wide ) * smoothstep( 0.5, 1.4, far ) * ( 1.0 - smoothstep( 0.36, 0.5, length( p.xz ) ) );
	gl_Position = projectionMatrix * vec4( at, 1.0 );
}
`;

export const STREAK_FRAGMENT = /* glsl */ `
uniform vec3 uGlow;
varying vec2 vStreak;
varying float vSeen;
void main() {
	float a = vSeen * ( 1.0 - vStreak.x * vStreak.x ) * smoothstep( 0.0, 0.25, vStreak.y ) * ( 1.0 - smoothstep( 0.6, 1.0, vStreak.y ) );
	gl_FragColor = vec4( uGlow, a );
}
`;

export const SPLASH_VERTEX = /* glsl */ `
attribute vec3 aDrop;
uniform vec4 uGround; // height of the ground below the eye, clock, opacity, angle of one pixel
uniform vec2 uTilt; // slope of the ground along x and z
varying vec2 vSplash;
varying vec2 vOwn; // age 0..1, a number that differs from splash to splash
varying float vSeen;
void main() {
	float clock = uGround.y * ${POPS.toFixed(1)} + aDrop.z;
	float turn = floor( clock );
	vOwn = vec2( clock - turn, fract( aDrop.x * 91.0 + turn * 0.618 ) );
	vec2 spot = fract( aDrop.xy + turn * vec2( 0.7548, 0.5698 ) );
	vec2 p = fract( spot - cameraPosition.xz / ${FIELD.toFixed(1)} ) - 0.5;
	vec2 off = p * ${FIELD.toFixed(1)};
	vec3 at = vec3( cameraPosition.x + off.x, uGround.x + dot( off, uTilt ), cameraPosition.z + off.y );
	vec4 eye = viewMatrix * vec4( at, 1.0 );
	float size = 0.014 + 0.026 * vOwn.y;
	// Never smaller than a pixel; what is too small gets fainter instead.
	float drawn = max( size, - 0.8 * uGround.w * eye.z );
	eye.xy += position.xy * drawn;
	vSplash = position.xy;
	vSeen = uGround.z * ( size * size ) / ( drawn * drawn ) * ( 1.0 - smoothstep( 0.3, 0.5, length( p ) ) );
	gl_Position = projectionMatrix * eye;
}
`;

export const SPLASH_FRAGMENT = /* glsl */ `
uniform vec3 uGlow;
varying vec2 vSplash;
varying vec2 vOwn;
varying float vSeen;
void main() {
	// Droplets thrown up and outwards: a fan of uneven rays whose front runs away from the point of impact.
	float angle = atan( vSplash.x, vSplash.y + 0.05 );
	// The phase keeps away from multiples of pi, where both sides would be alike.
	float phase = 0.8 + 1.5 * fract( vOwn.y * 7.0 ) + 3.1416 * floor( vOwn.y * 2.0 );
	float ray = 0.5 + 0.5 * cos( angle * ( 7.0 + 5.0 * vOwn.y ) + phase );
	float r = length( vSplash );
	float front = 0.25 + 0.65 * sqrt( vOwn.x );
	float fan = smoothstep( front - 0.5, front, r ) * ( 1.0 - smoothstep( front, front + 0.1, r ) ) * ( 1.0 - smoothstep( 0.7, 1.2, abs( angle ) ) );
	float left = 1.0 - vOwn.x;
	gl_FragColor = vec4( uGlow, vSeen * fan * ( 0.12 + 0.88 * ray * ray ) * left * left );
}
`;

export function createRain() {
  const rng = makeRng(77);
  const drops = (n) => new InstancedBufferAttribute(Float32Array.from({ length: n * 3 }, () => rng.next()), 3);
  const quad = (n, corners) => {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aDrop', drops(n));
    g.instanceCount = 1;
    return g;
  };
  const MOST = { streaks: 14000, splashes: 2600 };
  const glow = { value: [0, 0, 0] };
  const material = (name, vertexShader, fragmentShader, uniforms) =>
    new ShaderMaterial({
      name, vertexShader, fragmentShader, uniforms: { ...uniforms, uGlow: glow }, transparent: true, depthWrite: false, side: DoubleSide, fog: false, toneMapped: false,
      // Alpha of the picture tells the occlusion pass about surfaces: leave it alone.
      blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    });
  const falling = { uMoved: { value: [0, 0, 0] }, uVelocity: { value: [0, -FALL, 0] }, uLook: { value: [0.001, 0] } };
  const landing = { uGround: { value: [0, 0, 0, 0] }, uTilt: { value: [0, 0] } };
  const streaks = new Mesh(quad(MOST.streaks, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), material('atmos-rain', STREAK_VERTEX, STREAK_FRAGMENT, falling));
  const splashes = new Mesh(quad(MOST.splashes, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), material('atmos-splash', SPLASH_VERTEX, SPLASH_FRAGMENT, landing));
  for (const mesh of [streaks, splashes]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.onAfterRender = () => {
      mesh.userData.built = true;
    };
    mesh.renderOrder = 1002;
  }
  streaks.name = 'atmos-rain';
  splashes.name = 'atmos-splash';
  let density = 1;

  return {
    meshes: [streaks, splashes],

    /** share: part of the drops of the best quality */
    setDensity(share) {
      density = share;
    },

    /** rain 0..1, wind [x, z] m/s, now: of light.js, ground: [height below the eye, slope along x, slope along z]. */
    write(now, rain, wind, ground, pixel, time, dt) {
      const on = rain > 0.01;
      // Drawn once in any case, with next to nothing in it, so that the first shower does not have to wait for its programs.
      streaks.visible = on || !streaks.userData.built;
      splashes.visible = on || !splashes.userData.built;
      falling.uLook.value[1] = on ? OPACITY.streak : 0;
      landing.uGround.value[2] = on ? OPACITY.splash : 0;
      if (!on) return;
      streaks.geometry.instanceCount = Math.ceil(MOST.streaks * density * Math.min(1, rain * 1.15));
      splashes.geometry.instanceCount = Math.ceil(MOST.splashes * density * Math.min(1, rain * 1.15));
      const v = falling.uVelocity.value;
      v[0] = wind[0] * 0.8;
      v[2] = wind[1] * 0.8;
      const m = falling.uMoved.value;
      for (let k = 0; k < 3; k++) m[k] = (((m[k] + (v[k] * dt) / BOX[k]) % 1) + 1) % 1;
      falling.uLook.value[0] = pixel;
      const g = landing.uGround.value;
      g[0] = ground[0] + 0.01;
      g[1] = time % 1000;
      g[3] = pixel;
      landing.uTilt.value[0] = ground[1];
      landing.uTilt.value[1] = ground[2];
      // A drop shows the whole sky and the darker ground at once: brighter than walls and streets, not brighter than the sky behind it.
      // At night the lamps light it, too.
      for (let k = 0; k < 3; k++) glow.value[k] = (now.skylight[k] / Math.PI) * 0.95 + now.lamps * LAMPLIT[k];
    },

    dispose() {
      for (const mesh of [streaks, splashes]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
