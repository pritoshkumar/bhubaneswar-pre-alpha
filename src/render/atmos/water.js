// Still and slow water. One shader for all kinds: ripples, what they reflect, and the green light that comes back out of the water.
//
// On `high` and `medium` the nearest tank gets a real mirror picture (mirror.js) of everything above it; the sky is never part of that
// picture, the shader adds it where the mirror is empty. Other waters, and all waters on `low`, reflect the sky above a dark bank.
// MODELLED: the colour of the water (algae, no measurement of its clarity was found) and the strength of the ripples (Cox and Munk
// 1954 for the slopes, less than half of it because the wind has only a few hundred metres to work on the tank).
import {
  Color, DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, PerspectiveCamera, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, ShaderMaterial, UnsignedByteType, WebGLRenderTarget,
} from '../../../vendor/three/build/three.module.js';
import { AIR } from './glsl.js';
import { clipFromWorld, coverDisc, cropProjection, cutAtWater, mirrorLookup, mirrorPose } from './mirror.js';
import { SIZE, WAVE_FADE, wavePicture } from './patterns.js';
import { HEAVEN } from './sky.js';

/**
 * body    share of the light that comes back out of the water, linear red, green, blue
 * bank    sine of the elevation up to which the surroundings hide the sky where there is no mirror picture
 * waves   share of the wind that reaches the surface;  mirror: a mirror picture is worth it
 */
export const WATERS = Object.freeze({
  tank: { body: [0.04, 0.071, 0.018], bank: 0.07, waves: 1, mirror: true },
  pond: { body: [0.041, 0.063, 0.017], bank: 0.3, waves: 0.5, mirror: true },
  stream: { body: [0.04, 0.044, 0.026], bank: 0.4, waves: 0.35, mirror: false },
  canal: { body: [0.042, 0.043, 0.027], bank: 0.4, waves: 0.35, mirror: false },
  drain: { body: [0.02, 0.02, 0.016], bank: 0.65, waves: 0.12, mirror: false },
});

const STILL = 1.6e-5; // variance of the slopes that never goes away: fish, bathers, the last of yesterday's wind
const LEAST_WIND = 1.1; // m/s; below it no ripples form
const PER_WIND = 0.0022; // variance of the slope per axis for each m/s above it
/** The wind over the water is patchy: factor for a cloud picture value of 0..1. Weak wind ripples the water only here and there. */
const GUSTS = [0.35, 1.5];
/** Variance of the surface slope per axis for a local wind speed in m/s. */
export const slopeVariance = (speed) => PER_WIND * Math.max(0, speed - LEAST_WIND);

// Four sheets of ripples: size of the tile in metres, angle to the wind, share of the variance in wind and in calm.
const SHEETS = [
  { size: 1.9, turn: 0.35, wind: 0.34, calm: 0.02 },
  { size: 4.7, turn: -0.5, wind: 0.28, calm: 0.1 },
  { size: 10.3, turn: 0.75, wind: 0.22, calm: 0.33 },
  { size: 27, turn: -0.2, wind: 0.16, calm: 0.55 },
];
/** Line of the ripples: with the winter wind, from the north-north-east (x east, z south). */
const BASE = [-0.26, 0.966];
// Water waves of an eighth of the tile: speed = sqrt(g L / 2 pi).
const PACE = SHEETS.map(({ size }) => Math.sqrt((9.81 * (size / 8)) / (2 * Math.PI)) / size); // tiles per second

export const WATER_VERTEX = /* glsl */ `
varying vec3 vAt;
void main() {
	vAt = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	gl_Position = projectionMatrix * ( modelViewMatrix * vec4( position, 1.0 ) );
}
`;

const n = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** What all water has in common: the share of light that it mirrors (c = cosine of the angle), rings of drops, the glint of a light. */
export const SURFACE = /* glsl */ `
uniform vec2 uRain; // strength, time
float atmosFresnel( float c ) {
	float g = sqrt( 0.7689 + c * c ); // 1.33 squared - 1
	float a = ( g - c ) / ( g + c );
	float b = ( c * ( g + c ) - 1.0 ) / ( c * ( g - c ) + 1.0 );
	return 0.5 * a * a * ( 1.0 + b * b );
}

float atmosHash( vec2 p ) {
	return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

// Slope of the rings that drops make: one ring per cell and second.
vec2 atmosRings( vec2 p ) {
	vec2 sum = vec2( 0.0 );
	for ( int i = 0; i < 2; i ++ ) {
		vec2 q = p * ( i == 0 ? 6.1 : 4.2 ) + float( i ) * 17.3;
		vec2 cell = floor( q );
		float clock = uRain.y * 1.1 + atmosHash( cell + 0.5 );
		float turn = floor( clock );
		float age = clock - turn;
		vec2 spot = 0.3 + 0.4 * vec2( atmosHash( cell + turn * 0.37 ), atmosHash( cell - turn * 0.73 ) );
		if ( atmosHash( cell + turn * 1.91 ) > uRain.x * 1.2 ) continue;
		vec2 e = q - cell - spot;
		float r = length( e );
		float w = r - age * 0.45;
		sum += e / max( r, 1e-3 ) * sin( w * 42.0 ) * exp( - 160.0 * w * w ) * ( 1.0 - age ) * ( 1.0 - age ) * smoothstep( 0.0, 0.05, 0.5 - max( abs( q.x - cell.x - 0.5 ), abs( q.y - cell.y - 0.5 ) ) );
	}
	return sum;
}

// Share of a small light, sun or lamp, that this place throws to the eye. slope: of the water here; spread: variance of the slopes that
// are too fine to be drawn, with the size of the light.
float atmosGlint( vec3 view, vec3 light, vec2 slope, float spread ) {
	vec3 h = normalize( view + light );
	vec2 e = - h.xz / h.y - slope;
	float odds = exp( - 0.5 * dot( e, e ) / spread ) / ( 6.2832 * spread );
	if ( odds < 1e-3 ) return 0.0;
	return min( odds * atmosFresnel( dot( view, h ) ) / ( 4.0 * h.y * h.y * h.y * h.y * max( view.y, 0.03 ) ), 60.0 );
}
`;

export const WATER_FRAGMENT = /* glsl */ `
varying vec3 vAt;
uniform float uPixel;
uniform vec3 uBody;
uniform vec4 uKind; // bank, waves, mirror allowed, 0
uniform vec3 uFalling; // light on level ground / pi
uniform vec3 uBankLight;
uniform vec3 uBeam; // sun or moon on a facing surface
uniform vec2 uWaves; // wind in m/s; variance of the slopes in calm
uniform vec4 uSheets[ 4 ]; // direction x, z of the sheet, drift u, 0
uniform sampler2D uRipples;
uniform sampler2D uMirror;
uniform mat4 uMirrorFrom;
uniform vec4 uMirrorAt; // height of the surface it belongs to, 1 if there is one, angle of one texel, 0
uniform sampler2D uShore;
uniform vec4 uShoreFrame; // corner x, z, 1 / width, 1 / depth
${AIR}
${HEAVEN}
${SURFACE}
const float BEHIND = 110.0; // metres from the water to the things that are seen in it

// spread: half the angle over which the ripples of one pixel scatter the reflection. No ripple shows what is below the horizon, where
// the mirror picture is empty: the lookup keeps that distance from it.
vec4 atmosMirror( vec3 direction, float spread, float lod ) {
	vec3 to = vec3( direction.x, sqrt( direction.y * direction.y + spread * spread ), direction.z );
	// What is reflected stands some hundred metres away; for an undisturbed ray the distance does not matter.
	vec4 q = uMirrorFrom * vec4( vAt + to * BEHIND, 1.0 );
	if ( q.w < 0.1 ) return vec4( 0.0 );
	vec2 at = q.xy / q.w;
	vec2 rim = min( at, 1.0 - at );
	return textureLod( uMirror, at, lod ) * smoothstep( 0.0, 0.015, min( rim.x, rim.y ) );
}

void main() {
	vec3 ray = vAt - cameraPosition;
	float d = length( ray );
	vec3 view = - ray / d;
	float steep = max( view.y, 0.004 );
	vec2 ahead = ray.xz / max( length( ray.xz ), 1e-4 );
	float across = uPixel * d;
	float along = across / steep;

	// ---- the surface ----
	float gust = textureLod( uAtmosCloud, vAt.xz / 170.0 + uAtmosClouds[ 0 ].xy * 9.0, log2( max( 1.0, along * 1.5 ) ) ).a;
	float inWind = ${n(PER_WIND)} * max( 0.0, uWaves.x * uKind.y * ( ${n(GUSTS[0])} + ${n(GUSTS[1])} * gust ) - ${n(LEAST_WIND)} ) * ( 1.0 - 0.7 * uRain.x ); // rain beats the short waves flat
	vec2 slope = vec2( 0.0 );
	float lost = 0.0;
	vec4 share = inWind * vec4( ${SHEETS.map((s) => n(s.wind)).join(', ')} ) + uWaves.y * vec4( ${SHEETS.map((s) => n(s.calm)).join(', ')} );
	const vec4 size = vec4( ${SHEETS.map((s) => n(s.size)).join(', ')} );
	for ( int i = 0; i < 4; i ++ ) {
		vec2 u = uSheets[ i ].xy;
		vec2 v = vec2( - u.y, u.x );
		float s = 1.0 / size[ i ];
		vec2 at = vec2( dot( vAt.xz, u ), dot( vAt.xz, v ) ) * s + vec2( uSheets[ i ].z, 0.0 );
		vec2 side = vec2( - ahead.y, ahead.x ) * across * s;
		vec2 deep = ahead * along * s;
		vec2 t = textureGrad( uRipples, at, vec2( dot( side, u ), dot( side, v ) ), vec2( dot( deep, u ), dot( deep, v ) ) ).xy;
		slope += ( u * t.x + v * t.y ) * sqrt( share[ i ] );
		float a = along * s * ${n(WAVE_FADE)};
		float q = 1.0 + a * a;
		lost += share[ i ] * ( 1.0 - 1.0 / ( q * sqrt( q ) ) );
	}
	if ( uRain.x > 0.01 ) {
		// Rings as long as a pixel can show them, further away the same roughness without them.
		float close = 1.0 - smoothstep( 0.015, 0.06, along );
		if ( close > 0.0 ) slope += atmosRings( vAt.xz ) * ( 0.7 * close );
		lost += 0.0023 * uRain.x * ( 1.0 - close * close );
	}

	// ---- what it reflects ----
	// Ripples too fine for this pixel spread the reflection along the line of sight. Slopes that face the eye count more.
	float sigma = sqrt( lost );
	float mirrored = uMirrorAt.y * uKind.z * step( abs( vAt.y - uMirrorAt.x ), 0.06 );
	// Seen from the mirrored eye, things right behind far water spread less than things high above near water.
	float lod = max( 0.0, log2( max( 1e-3, 1.9 * sigma * BEHIND / ( BEHIND + d ) / uMirrorAt.z ) ) );
	int reach = sigma > 0.0012 ? 2 : 0;
	vec3 sum = vec3( 0.0 );
	float thrown = 0.0;
	float all = 0.0;
	for ( int i = - reach; i <= reach; i ++ ) {
		float t = float( i ) * 0.95;
		vec2 s = slope + ahead * ( t * sigma );
		vec3 normal = normalize( vec3( - s.x, 1.0, - s.y ) );
		float c = dot( view, normal );
		float weight = exp( - 0.5 * t * t ) * max( c, 0.0 );
		if ( weight <= 0.0 ) continue;
		vec3 up = reflect( - view, normal );
		up.y = abs( up.y ); // a second wave turns it upwards
		float f = atmosFresnel( c );
		vec3 seen = atmosHeaven( up, uPixel * 2.0 + sigma );
		if ( mirrored > 0.5 ) {
			vec4 m = atmosMirror( up, sigma, lod );
			seen = seen * ( 1.0 - m.a ) + m.rgb;
		} else {
			float rough = textureLod( uAtmosCloud, up.xz * 0.8 + vAt.xz * 0.003, 2.0 ).g;
			seen = mix( uBankLight, seen, smoothstep( 0.5, 1.0, up.y / ( uKind.x * ( 0.55 + 0.9 * rough ) ) ) );
		}
		sum += seen * f * weight;
		thrown += f * weight;
		all += weight;
	}
	all = max( all, 1e-5 );
	sum /= all;
	thrown /= all;

	// ---- the sun or moon in it ----
	vec3 light = ATMOS_LIGHT;
	if ( light.y > 0.0 && uBeam.g > 0.0 ) {
		float glint = atmosGlint( view, light, slope, lost + 6e-6 );
		if ( glint > 0.0 ) {
			float hidden = mirrored > 0.5 ? atmosMirror( light, 0.0, 2.0 ).a : 1.0 - smoothstep( 0.5, 1.0, light.y / uKind.x );
			sum += uBeam * glint * ( 1.0 - hidden );
		}
	}

	// ---- the water itself ----
	vec2 onShore = ( vAt.xz - uShoreFrame.xy ) * uShoreFrame.zw;
	float shore = max( abs( onShore.x - 0.5 ), abs( onShore.y - 0.5 ) ) < 0.5 ? textureLod( uShore, onShore, 0.0 ).r * 12.0 : 12.0; // metres
	float deep = smoothstep( 0.0, 1.0, shore * 0.28 + 0.15 * gust );
	vec3 body = uBody * mix( vec3( 0.75, 0.62, 0.5 ), vec3( 1.0 ), deep ) * uFalling * ( 0.88 + 0.24 * gust );

	vec3 keep;
	vec3 add;
	atmosThrough( ray, cameraPosition.y, keep, add );
	// Mirror and sky hold the air of the whole way, also the part in front of the water.
	gl_FragColor = vec4( sum + ( 1.0 - thrown ) * ( body * keep + add ), 1.0 );
}
`;

/** Distance to the shore for one body of water as a small picture, 0 at the edge and 255 at 12 m. Pure. */
export function shorePicture(water, step = 1.5) {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of water.outer) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  const width = Math.max(2, Math.min(256, Math.ceil((x1 - x0) / step)));
  const height = Math.max(2, Math.min(512, Math.ceil((z1 - z0) / step)));
  const data = new Uint8Array(width * height).fill(255);
  const rings = [water.outer, ...(water.holes ?? [])];
  const sx = (x1 - x0) / width;
  const sz = (z1 - z0) / height;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const dx = bx - ax;
      const dz = bz - az;
      const long = dx * dx + dz * dz || 1;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - 12 - x0) / sx));
      const c1 = Math.min(width - 1, Math.ceil((Math.max(ax, bx) + 12 - x0) / sx));
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - 12 - z0) / sz));
      const r1 = Math.min(height - 1, Math.ceil((Math.max(az, bz) + 12 - z0) / sz));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = x0 + (c + 0.5) * sx - ax;
          const z = z0 + (r + 0.5) * sz - az;
          const t = Math.min(1, Math.max(0, (x * dx + z * dz) / long));
          const d = Math.hypot(x - dx * t, z - dz * t);
          const v = Math.round((d / 12) * 255);
          if (v < data[r * width + c]) data[r * width + c] = v;
        }
      }
    }
  }
  return { width, height, data, frame: [x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)] };
}

const MOST_PIECES = 96;

/**
 * camera    of the player
 * sky       createSkyUniforms()
 * hidden    objects that do not belong into the mirror picture: dome, stars, rain
 * shore     body of water whose edges get darker (the big tank), or null
 */
export function createWater({ renderer, scene, camera: player, sky, hidden, shore = null }) {
  const levels = wavePicture();
  const ripples = new DataTexture(levels[0].data, SIZE, SIZE, RGFormat, HalfFloatType);
  ripples.mipmaps = levels;
  ripples.generateMipmaps = false;
  ripples.minFilter = LinearMipmapLinearFilter;
  ripples.magFilter = LinearFilter;
  ripples.wrapS = RepeatWrapping;
  ripples.wrapT = RepeatWrapping;
  ripples.colorSpace = NoColorSpace;
  ripples.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); // eight look the same and cost a quarter of the water
  ripples.name = 'atmos-ripples';
  ripples.needsUpdate = true;

  const edge = shore ? shorePicture(shore) : { width: 1, height: 1, data: new Uint8Array([255]), frame: [0, 0, 0, 0] };
  const edges = new DataTexture(edge.data, edge.width, edge.height, RedFormat, UnsignedByteType);
  edges.minFilter = LinearFilter;
  edges.magFilter = LinearFilter;
  edges.unpackAlignment = 1;
  edges.colorSpace = NoColorSpace;
  edges.name = 'atmos-shore';
  edges.needsUpdate = true;

  const kept = new Color();
  const target = new WebGLRenderTarget(2, 2, { format: RGBAFormat, type: HalfFloatType, colorSpace: NoColorSpace, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
  target.texture.name = 'atmos-mirror';
  wipe();

  /** Empty mirror: the sky fills it. */
  function wipe() {
    const before = renderer.getRenderTarget();
    renderer.getClearColor(kept);
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.setClearColor(kept, alpha);
    renderer.setRenderTarget(before);
  }

  const shared = {
    ...sky.uniforms,
    uPixel: { value: 0.001 },
    uFalling: { value: [0, 0, 0] },
    uBankLight: { value: [0, 0, 0] },
    uBeam: { value: [0, 0, 0] },
    uWaves: { value: new Float32Array([0, STILL]) },
    uSheets: { value: Float32Array.from(SHEETS.flatMap(({ turn }) => [BASE[0] * Math.cos(turn) - BASE[1] * Math.sin(turn), BASE[0] * Math.sin(turn) + BASE[1] * Math.cos(turn), 0, 0])) },
    uRipples: { value: ripples },
    uMirror: { value: target.texture },
    uMirrorFrom: { value: new Float32Array(16) },
    uMirrorAt: { value: new Float32Array([0, 0, 0.002, 0]) },
    uRain: { value: new Float32Array(2) },
    uShore: { value: edges },
    uShoreFrame: { value: new Float32Array(edge.frame) },
  };

  // Pieces of water in the last picture, noted while three draws them: they decide which surface gets the mirror and how much of it.
  const seen = { n: 0, x: new Float64Array(MOST_PIECES), y: new Float64Array(MOST_PIECES), z: new Float64Array(MOST_PIECES), r: new Float64Array(MOST_PIECES) };
  let lastSeen = null;
  function note(_renderer, _scene, camera, geometry, object) {
    if (camera !== player || object === lastSeen || seen.n === MOST_PIECES) return;
    lastSeen = object;
    const s = geometry.boundingSphere;
    if (!s) return;
    const m = object.matrixWorld.elements;
    const { x, y, z } = s.center;
    seen.x[seen.n] = m[0] * x + m[4] * y + m[8] * z + m[12];
    seen.y[seen.n] = m[1] * x + m[5] * y + m[9] * z + m[13];
    seen.z[seen.n] = m[2] * x + m[6] * y + m[10] * z + m[14];
    seen.r[seen.n] = s.radius;
    seen.n++;
  }

  const materials = new Map();
  function material(kind) {
    const name = WATERS[kind] ? kind : 'tank';
    let m = materials.get(name);
    if (!m) {
      const { body, bank, waves, mirror } = WATERS[name];
      m = new ShaderMaterial({
        name: 'atmos-water', // part of three's key for programs, so the same for all kinds
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        uniforms: { ...shared, uBody: { value: body }, uKind: { value: [bank, waves, mirror ? 1 : 0, 0] } },
        fog: false,
        toneMapped: false,
      });
      if (mirror) m.onBeforeRender = note;
      materials.set(name, m);
    }
    return m;
  }

  const eye = new PerspectiveCamera();
  eye.matrixAutoUpdate = false;
  eye.matrixWorldAutoUpdate = false;
  const pose = eye.matrixWorld.elements;
  const clip = new Float64Array(16);
  const box = new Float64Array(4);
  const wasVisible = [];
  let surface = NaN; // height of the mirrored surface
  let share = 0; // edge of the mirror picture relative to the canvas; 0: no mirror
  let every = 1;
  let frame = 0;

  /** Which surface to mirror: the one that fills most of the view. Changes only for a clearly better one. */
  function choose() {
    const c = player.matrixWorld.elements;
    let best = NaN;
    let score = 0;
    let current = 0;
    for (let i = 0; i < seen.n; i++) {
      const d = Math.max(4, Math.hypot(seen.x[i] - c[12], seen.z[i] - c[14]) - seen.r[i]);
      const s = (seen.r[i] / d) ** 2;
      if (Math.abs(seen.y[i] - surface) < 0.05) current = Math.max(current, s);
      if (s > score) {
        score = s;
        best = seen.y[i];
      }
    }
    if (!(current > 0 && score < current * 1.5)) surface = best;
    if (score === 0) surface = NaN;
  }

  function drawMirror(width, height) {
    const at = shared.uMirrorAt.value;
    choose();
    const world = player.matrixWorld.elements;
    if (!(world[13] > surface + 0.05)) {
      at[1] = 0;
      return false;
    }
    const w = Math.max(2, Math.round(width * share));
    const h = Math.max(2, Math.round(height * share));
    if (target.width !== w || target.height !== h) target.setSize(w, h);

    const projection = player.projectionMatrix.elements;
    mirrorPose(world, surface, pose);
    clipFromWorld(projection, pose, clip);
    box[0] = Infinity;
    box[1] = Infinity;
    box[2] = -Infinity;
    box[3] = -Infinity;
    for (let i = 0; i < seen.n; i++) if (Math.abs(seen.y[i] - surface) < 0.05) coverDisc(clip, seen.x[i], surface, seen.z[i], seen.r[i], box);
    // Whole texels, so that the picture does not crawl when the box changes; a margin for the taps of rough water and for a turning head.
    const x0 = Math.max(0, Math.floor(((box[0] + 1) / 2 - 0.04) * w));
    const y0 = Math.max(0, Math.floor(((box[1] + 1) / 2 - 0.04) * h));
    const x1 = Math.min(w, Math.ceil(((box[2] + 1) / 2 + 0.04) * w));
    const y1 = Math.min(h, Math.ceil(((box[3] + 1) / 2 + 0.04) * h));
    if (!(x1 - x0 >= 2 && y1 - y0 >= 2)) {
      at[1] = 0;
      return false;
    }
    box[0] = (x0 / w) * 2 - 1;
    box[1] = (y0 / h) * 2 - 1;
    box[2] = (x1 / w) * 2 - 1;
    box[3] = (y1 / h) * 2 - 1;
    cropProjection(projection, box, eye.projectionMatrix.elements);
    cutAtWater(eye.projectionMatrix.elements, pose, surface - 0.03);
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    eye.near = player.near;
    eye.far = player.far;

    for (const m of materials.values()) m.visible = false;
    for (let i = 0; i < hidden.length; i++) {
      wasVisible[i] = hidden[i].visible;
      hidden[i].visible = false;
    }
    const before = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    renderer.getClearColor(kept);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    target.viewport.set(x0, y0, x1 - x0, y1 - y0);
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
    renderer.setRenderTarget(before, face, level);
    renderer.setClearColor(kept, alpha);
    for (const m of materials.values()) m.visible = true;
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = wasVisible[i];

    mirrorLookup(clip, shared.uMirrorFrom.value);
    at[0] = surface;
    at[1] = 1;
    at[2] = 2 / (projection[5] * h);
    return true;
  }

  return {
    material,
    shared,
    target,
    seen,

    /** share: edge of the mirror picture relative to the canvas (0: none); every: draw it in every n-th frame. */
    setMirror(nextShare, nextEvery) {
      share = nextShare;
      every = nextEvery;
      if (!share) shared.uMirrorAt.value[1] = 0;
    },

    /** pixel: angle of one pixel; time: seconds, for the animation. */
    write(now, wind, rain, pixel, time) {
      const u = shared;
      u.uPixel.value = pixel;
      const up = Math.max(0, now.dir[1]);
      for (let k = 0; k < 3; k++) {
        u.uFalling.value[k] = (now.skylight[k] + now.direct[k] * up) / Math.PI;
        u.uBankLight.value[k] = now.ground[k] * now.lift * 0.55;
        u.uBeam.value[k] = now.direct[k];
      }
      u.uWaves.value[0] = Math.hypot(wind[0], wind[1]);
      // The ripples run with the wind but keep their line: turning them with every gust would sweep them across the whole tank.
      const course = wind[0] * BASE[0] + wind[1] * BASE[1] < 0 ? 1 : -1;
      for (let i = 0; i < SHEETS.length; i++) u.uSheets.value[i * 4 + 2] = course * ((time * PACE[i]) % 1);
      u.uRain.value[0] = rain;
      u.uRain.value[1] = time % 1000;
    },

    /** Draws the mirror picture for the coming frame. width, height: of the canvas. */
    reflect(width, height) {
      const due = share > 0 && frame++ % every === 0;
      if (due) drawMirror(width, height);
      if (due || !share) seen.n = 0;
      lastSeen = null;
    },

    dispose() {
      for (const m of materials.values()) m.dispose();
      materials.clear();
      ripples.dispose();
      edges.dispose();
      target.dispose();
    },
  };
}
