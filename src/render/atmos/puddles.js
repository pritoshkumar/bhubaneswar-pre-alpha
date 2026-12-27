// Puddles: rain that stands in the low spots of the streets until they have dried. A film over the road that mirrors sky, roofs, sun and
// lamps, and shows the silty ground where one looks down into it. src/ground says where the low spots are; which of them hold water
// follows from the slope of the street there.
// MODELLED: the colour of the water and what is mirrored above it. That is the roof line of the houses and walls around each puddle in
// 32 directions, in one colour, without trees and poles.
import {
  BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, LinearFilter, Mesh, NoColorSpace, OneFactor, RedFormat, RepeatWrapping, ShaderMaterial, SrcAlphaFactor, UnsignedByteType, ZeroFactor,
} from '../../../vendor/three/build/three.module.js';
import * as ground from '../../ground/index.js';
import { CHUNK, chunkKey } from '../../world/world.js';
import { AIR, lampData, LAMPS } from './glsl.js';
import { SIZE } from './patterns.js';
import { HEAVEN } from './sky.js';
import { SURFACE } from './water.js';

const AROUND = 32; // directions of a roof line
const SIGHT = 50; // metres; what stands further away hides little of the sky
const MOST = 64; // puddles in nine chunks; the town of December 2026 has 44 at most
const CORNERS = 12;
const FULL = 0.82; // height of the water in a full hollow, as a share of its depth: the outline itself stays dry
const TOO_STEEP = 1.1; // drop of the street from the middle to the lowest rim, in depths of the hollow, that lets all water run off
/** Nine chunks around the eye reach at least 64 m far, where a puddle is thinner than a pixel. The middle one comes first. */
const NEAR = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

export const PUDDLE_VERTEX = /* glsl */ `
attribute vec4 aHollow;
varying vec3 vAt;
varying vec4 vHollow;
void main() {
	vAt = position; // already in the world
	vHollow = aHollow;
	gl_Position = projectionMatrix * ( viewMatrix * vec4( position, 1.0 ) );
}
`;

export const PUDDLE_FRAGMENT = /* glsl */ `
varying vec3 vAt;
varying vec4 vHollow; // 0 in the middle and 1 at the outline; depth in metres; lowest rim above the street here; row in uRoofs
uniform float uPixel;
uniform float uFill; // 0 dry, 1 full
uniform vec3 uShade; // light of the sky on level ground / pi
uniform vec3 uBeam; // sun or moon on a facing surface
uniform sampler2D uRoofs; // sine of the height up to which houses hide the sky, all around from east over south
uniform vec4 uAtmosLamp[ ${1 + 2 * LAMPS} ];
${AIR}
${HEAVEN}
${SURFACE}
float atmosOpen( vec3 v, float soft ) {
	float roof = textureLod( uRoofs, vec2( atan( v.z, v.x + 1e-6 ) * 0.1591549 + ${(0.5 / AROUND).toFixed(6)}, vHollow.w ), 0.0 ).r;
	return smoothstep( roof - soft, roof + soft, v.y );
}

void main() {
	vec3 ray = vAt - cameraPosition;
	float d = length( ray );
	vec3 view = - ray / d;
	float along = uPixel * d / max( view.y, 0.004 ); // metres that a pixel covers along the line of sight

	// ---- how deep it is here ----
	vec4 worn = textureLod( uAtmosCloud, vAt.xz * 0.8, log2( max( 1.0, along * ${(SIZE * 0.8).toFixed(1)} ) ) );
	float rough = mix( worn.g, worn.r, 0.6 ); // small teeth and larger bays, both 0..1
	float deep = vHollow.y * ( uFill - ${(1 - FULL).toFixed(2)} - vHollow.x * vHollow.x + 0.35 * ( rough - 0.5 ) ) + vHollow.z;
	float cover = smoothstep( 0.0, 0.0015 + 1.5 * vHollow.y * along, deep ) * ( 1.0 - smoothstep( 46.0, 60.0, d ) );
	if ( cover < 0.004 ) discard;

	// ---- the surface ----
	vec2 slope = vec2( 0.0 );
	float lost = 0.0;
	if ( uRain.x > 0.01 ) {
		float close = 1.0 - smoothstep( 0.015, 0.06, along );
		if ( close > 0.0 ) slope = atmosRings( vAt.xz ) * ( 0.7 * close );
		lost = 0.0023 * uRain.x * ( 1.0 - close * close );
	}
	vec3 normal = normalize( vec3( - slope.x, 1.0, - slope.y ) );
	vec3 up = reflect( - view, normal );
	// Of the rings that are too fine to be drawn, those that lean towards the eye count most.
	float lean = 1.2 * sqrt( lost );
	up = normalize( vec3( up.x, length( vec2( up.y, 2.0 * lean ) ), up.z ) );
	float mirrored = atmosFresnel( min( 1.0, length( vec2( max( dot( view, normal ), 0.0 ), lean ) ) ) );

	// ---- what it mirrors ----
	vec3 house = uShade * vec3( 0.3, 0.27, 0.23 ) * ( 0.6 + 0.8 * textureLod( uAtmosCloud, up.xz * 0.8 + vAt.xz * 0.003, 2.0 ).g );
	vec3 sum = mix( house, atmosHeaven( up, uPixel * 2.0 + lean ), atmosOpen( up, 0.012 + 2.0 * lean ) ) * mirrored;
	vec3 light = ATMOS_LIGHT;
	// A pixel sees a good part of the slope of a ring: its light is a glow, not a spark that comes and goes.
	float spread = lost + 0.2 * dot( slope, slope );
	float lit = light.y > 0.0 ? atmosOpen( light, 0.01 ) : 0.0;
	sum += uBeam * ( lit > 0.0 ? lit * atmosGlint( view, light, slope, spread + 6e-6 ) : 0.0 );
	for ( int i = 0; i < int( uAtmosLamp[ 0 ].x ); i ++ ) {
		vec3 to = uAtmosLamp[ 1 + 2 * i ].xyz - vAt;
		float far2 = dot( to, to );
		// So bright that the picture is white out to three standard deviations: they make up the 12 cm from its middle to its edge.
		sum += uAtmosLamp[ 2 + 2 * i ].rgb * ( atmosGlint( view, to * inversesqrt( far2 ), slope, spread + 0.0005 / far2 ) / far2 );
	}

	// ---- the silty water and the ground below it ----
	vec3 keep;
	vec3 add;
	atmosThrough( ray, cameraPosition.y, keep, add );
	float clear = exp( - max( deep, 0.0 ) * 40.0 );
	vec3 silt = vec3( 0.1, 0.081, 0.06 ) * ( uShade + uBeam * ( 0.3183 * max( light.y, 0.0 ) * lit ) );
	vec3 body = ( 1.0 - mirrored ) * ( 1.0 - clear ) * ( silt * keep + add );
	// Alpha: what is left of the street, which looks darker under water.
	gl_FragColor = vec4( cover * ( sum + body ), 1.0 - cover * ( 1.0 - 0.62 * ( 1.0 - mirrored ) * clear ) );
}
`;

/** Sines (0..255) of the heights up to which houses and walls hide the sky around a point of the street. Pure. */
export function skyline(world, x, y, z) {
  const out = new Uint8Array(AROUND);
  const step = (2 * Math.PI) / AROUND;
  const hide = (a, b, top) => {
    if (top <= 0) return;
    const ax = a[0] - x;
    const az = a[1] - z;
    const bx = b[0] - x;
    const bz = b[1] - z;
    const turn = ax * bz - az * bx;
    if (Math.abs(turn) < 1e-9) return;
    // Directions between the two ends, which are never more than half a turn apart.
    let from = Math.atan2(az, ax);
    let to = Math.atan2(bz, bx);
    if (turn < 0) [from, to] = [to, from];
    if (to < from) to += 2 * Math.PI;
    for (let k = Math.ceil(from / step); k * step <= to; k++) {
      const away = turn / (Math.cos(k * step) * (bz - az) - Math.sin(k * step) * (bx - ax));
      const i = ((k % AROUND) + AROUND) % AROUND;
      out[i] = Math.max(out[i], Math.round((255 * top) / Math.hypot(top, away)));
    }
  };
  const box = [x - SIGHT, z - SIGHT, x + SIGHT, z + SIGHT];
  for (const { ring, baseY, height } of world.query('buildings', ...box)) {
    for (let i = 0; i < ring.length; i++) hide(ring[i], ring[(i + 1) % ring.length], baseY + height - y);
  }
  for (const { kind, pts, height } of world.query('barriers', ...box)) {
    if (kind === 'wall') for (let i = 1; i < pts.length; i++) hide(pts[i - 1], pts[i], world.terrainAt(...pts[i]) + height - y);
  }
  return out;
}

/**
 * A low spot as it is drawn: a fan that follows the street, or null where the street is so steep that no water stays.
 * spot: { x, z, y, depth, ring } of src/ground. Pure.
 */
export function hollowOf(world, { x, z, y, depth, ring }) {
  const above = y - world.terrainAt(x, z);
  const points = [[x, y, z]];
  for (let k = 0; k < CORNERS; k++) {
    const [a, b] = ring[Math.floor((k * ring.length) / CORNERS)];
    points.push([a, world.terrainAt(a, b) + above, b]);
  }
  const rim = Math.min(...points.slice(1).map((p) => p[1]));
  if (y - rim > TOO_STEEP * depth) return null;
  return { at: Float32Array.from(points.flat()), hollow: points.map((p, i) => [i ? 1 : 0, depth, rim - p[1]]), roofs: skyline(world, x, y, z) };
}

/**
 * sky       createSkyUniforms()
 * world     null: no puddles
 * lowSpots  (world, cx, cz) -> [{ x, z, y, depth, ring }]
 */
export function createPuddles({ sky, world, lowSpots = ground.puddles }) {
  const at = new BufferAttribute(new Float32Array(MOST * (CORNERS + 1) * 3), 3);
  const hollow = new BufferAttribute(new Float32Array(MOST * (CORNERS + 1) * 4), 4);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', at);
  geometry.setAttribute('aHollow', hollow);
  geometry.setIndex(Array.from({ length: MOST * CORNERS }, (_, i) => {
    const first = Math.floor(i / CORNERS) * (CORNERS + 1);
    return [first, first + 1 + (i % CORNERS), first + 1 + ((i + 1) % CORNERS)];
  }).flat());
  geometry.setDrawRange(0, 0);

  const roofs = new DataTexture(new Uint8Array(AROUND * MOST), AROUND, MOST, RedFormat, UnsignedByteType);
  roofs.minFilter = LinearFilter;
  roofs.magFilter = LinearFilter;
  roofs.wrapS = RepeatWrapping;
  roofs.unpackAlignment = 1;
  roofs.colorSpace = NoColorSpace;
  roofs.name = 'atmos-roofs';
  roofs.needsUpdate = true;

  const uniforms = {
    ...sky.uniforms,
    uPixel: { value: 0.001 },
    uFill: { value: 0 },
    uShade: { value: [0, 0, 0] },
    uBeam: { value: [0, 0, 0] },
    uRain: { value: new Float32Array(2) },
    uRoofs: { value: roofs },
    uAtmosLamp: { value: lampData },
  };
  const material = new ShaderMaterial({
    name: 'atmos-puddles', vertexShader: PUDDLE_VERTEX, fragmentShader: PUDDLE_FRAGMENT, uniforms, transparent: true, depthWrite: false, side: DoubleSide, fog: false, toneMapped: false,
    // Marks on the road may lie at the same height.
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    // Adds its own light and lets alpha of the street through. The alpha of the picture stays as it is.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'atmos-puddles';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -1; // below everything else that lets light through
  let built = false;
  mesh.onAfterRender = () => {
    built = true;
  };

  const known = new Map(); // chunk -> hollows
  let middle = null;
  let count = 0;

  /** Brings the hollows of the nine chunks around the eye into the buffers. Looks at one new chunk per call, about a millisecond. */
  function gather(cx, cz) {
    const key = chunkKey(cx, cz);
    if (key === middle) return;
    for (const [i, j] of NEAR) {
      const k = chunkKey(cx + i, cz + j);
      if (known.has(k)) continue;
      known.set(k, lowSpots(world, cx + i, cz + j).map((spot) => hollowOf(world, spot)).filter(Boolean));
      return;
    }
    middle = key;
    count = 0;
    for (const [i, j] of NEAR) {
      for (const h of known.get(chunkKey(cx + i, cz + j))) {
        if (count === MOST) break;
        at.array.set(h.at, count * h.at.length);
        h.hollow.forEach((p, n) => hollow.array.set([...p, (count + 0.5) / MOST], (count * (CORNERS + 1) + n) * 4));
        roofs.image.data.set(h.roofs, count * AROUND);
        count++;
      }
    }
    at.needsUpdate = true;
    hollow.needsUpdate = true;
    roofs.needsUpdate = true;
    geometry.setDrawRange(0, count * CORNERS * 3);
  }

  return {
    mesh,
    uniforms,

    /** now: of light.js; wet, rain 0..1; x, z: of the eye; pixel: angle of one pixel; time: seconds. */
    write(now, wet, rain, x, z, pixel, time) {
      const on = world !== null && wet > 0.01;
      if (on) gather(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
      // Drawn once in any case, empty, so that the first shower does not have to wait for its program.
      mesh.visible = (on && count > 0) || !built;
      if (!mesh.visible) return;
      uniforms.uPixel.value = pixel;
      uniforms.uFill.value = on ? Math.sqrt(wet) : 0; // the street dries before its puddles do
      for (let k = 0; k < 3; k++) {
        uniforms.uShade.value[k] = (now.skylight[k] * now.lift) / Math.PI;
        uniforms.uBeam.value[k] = now.direct[k];
      }
      uniforms.uRain.value[0] = rain;
      uniforms.uRain.value[1] = time % 1000;
    },

    dispose() {
      geometry.dispose();
      material.dispose();
      roofs.dispose();
    },
  };
}
