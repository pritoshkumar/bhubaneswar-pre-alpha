// The sky as it is drawn: the table of light.js with clouds in front of it, sun, moon and stars.
import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, CustomBlending, DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix3, Mesh, NoColorSpace, OneFactor, Points,
  RepeatWrapping, RGBAFormat, ShaderMaterial, UnsignedByteType, ZeroFactor,
} from '../../../vendor/three/build/three.module.js';
import { siderealTime } from '../../env/moon.js';
import { ORIGIN } from '../../shared/geo.js';
import { makeRng } from '../../shared/rng.js';
import { COLS, ROWS } from './air.js';
import { toHalf } from './environment.js';
import { AIR, airData, SKY } from './glsl.js';
import { cloudPicture, SIZE } from './patterns.js';
import { BRIGHT_STARS } from './stars.js';

const CLOUD_HEIGHT = 3500; // metres above the town
const CLOUD_TILE = 12000; // metres covered by the cloud picture
const REACH = CLOUD_HEIGHT / CLOUD_TILE;
const SUN_RADIUS = 0.00465; // radians
const MOON_RADIUS = 0.0045;

/**
 * atmosHeaven( direction, pixel )   sky with clouds, without the discs of sun and moon; pixel = angle covered by one sample, radians
 * uAtmosClouds: drift u, v, heaps, streaks | lit rgb, veil | shaded rgb, deck | step towards the light u, v, 0, 0
 */
export const HEAVEN = /* glsl */ `
${SKY}
uniform sampler2D uAtmosCloud;
uniform vec4 uAtmosClouds[ 4 ];
vec3 atmosHeaven( vec3 v, float pixel ) {
	vec3 sky = atmosSky( v );
	float y = max( v.y, 0.0 );
	float air = y + 0.025 * exp( - 11.0 * y ); // reciprocal of the air mass
	float seen = exp( - uAtmosClouds[ 1 ].w / air );
	if ( v.y < 0.01 || seen < 0.004 || uAtmosClouds[ 0 ].z + uAtmosClouds[ 0 ].w + uAtmosClouds[ 2 ].w < 0.004 ) return sky;
	vec2 at = v.xz * ( ${REACH.toFixed(5)} / air ) + uAtmosClouds[ 0 ].xy;
	float lod = log2( max( 1.0, ${(SIZE * REACH).toFixed(3)} * pixel / ( air * air ) ) );
	vec4 t = textureLod( uAtmosCloud, at, lod );
	vec4 fine = textureLod( uAtmosCloud, at * 5.0 + 0.37, lod + 2.32 );
	float fray = fine.g;
	float ahead = textureLod( uAtmosCloud, at + uAtmosClouds[ 3 ].xy, lod + 1.0 ).r;
	// A closed layer is not perfectly even.
	sky *= 1.0 + uAtmosClouds[ 2 ].w * 0.34 * seen * ( 0.6 * t.r + 0.4 * fray - 0.5 );
	float heap = clamp( ( t.r + 0.16 * fray - 0.08 - 1.0 + uAtmosClouds[ 0 ].z ) / 0.2, 0.0, 1.0 ) * step( 0.004, uAtmosClouds[ 0 ].z );
	float ice = 0.45 * smoothstep( 0.0, 0.55, t.b + 0.24 * ( fine.b - 0.5 ) - 1.0 + uAtmosClouds[ 0 ].w );
	float cover = 1.0 - ( 1.0 - ( 1.0 - exp( - 4.0 * heap ) ) ) * ( 1.0 - ice );
	// Lit where the cloud gets thinner towards the light; thin parts glow around it.
	float lit = clamp( 0.55 + 2.2 * ( t.r - ahead ) + 0.5 * ( 1.0 - heap ), 0.0, 1.0 );
	float halo = 1.0 + 1.4 * pow( max( dot( v, ATMOS_LIGHT ), 0.0 ), 10.0 ) * ( 1.0 - 0.7 * heap );
	vec3 cloud = mix( uAtmosClouds[ 2 ].rgb, uAtmosClouds[ 1 ].rgb * halo, lit );
	return mix( sky, cloud, cover * seen * ( 1.0 - uAtmosClouds[ 2 ].w ) );
}
`;

export const DOME_VERTEX = /* glsl */ `
varying vec3 vRay;
void main() {
	// Through this corner of the picture, in the axes of the world.
	vec3 eye = vec3( ( position.x + projectionMatrix[ 2 ][ 0 ] ) / projectionMatrix[ 0 ][ 0 ], ( position.y + projectionMatrix[ 2 ][ 1 ] ) / projectionMatrix[ 1 ][ 1 ], - 1.0 );
	vRay = ( vec4( eye, 0.0 ) * viewMatrix ).xyz;
	gl_Position = vec4( position.xy, 1.0, 1.0 ); // behind everything
}
`;

export const DOME_FRAGMENT = /* glsl */ `
varying vec3 vRay;
uniform float uPixel;
uniform vec3 uGround;
uniform vec3 uSunAt;
uniform vec3 uSunDisc;
uniform vec3 uMoonAt;
uniform vec3 uMoonDisc;
${AIR}
${HEAVEN}
void main() {
	vec3 v = normalize( vRay );
	vec3 c;
	if ( v.y < 0.0 ) {
		// Where the world ends, hazy ground runs on to the horizon.
		c = mix( atmosSky( v ), uGround, exp( uAtmosAir[ 2 ].rgb * 12.0 / min( v.y, - 1e-4 ) ) );
	} else {
		c = atmosHeaven( v, uPixel );
		float clear = exp( - uAtmosClouds[ 1 ].w * 0.3 / ( v.y + 0.02 ) );
		vec3 e = v - uSunAt;
		float r = length( e );
		float edge = 1.0 - smoothstep( ${SUN_RADIUS} - uPixel, ${SUN_RADIUS} + uPixel, r );
		if ( edge > 0.0 ) c += uSunDisc * edge * ( 0.45 + 0.55 * sqrt( max( 0.0, 1.0 - r * r / ${(SUN_RADIUS * SUN_RADIUS).toExponential(5)} ) ) );
		e = ( v - uMoonAt ) / ${MOON_RADIUS};
		r = length( e );
		edge = 1.0 - smoothstep( 1.0 - uPixel / ${MOON_RADIUS}, 1.0 + uPixel / ${MOON_RADIUS}, r );
		if ( edge > 0.0 ) {
			vec3 n = e - uMoonAt * sqrt( max( 0.0, 1.0 - r * r ) );
			float day = smoothstep( - 0.03, 0.12, dot( n, uSunAt ) );
			// The dark seas of the near side, roughly.
			float sea = 1.0 - smoothstep( 0.25, 0.75, length( n - uMoonAt * - 0.8 - vec3( - 0.2, 0.35, 0.1 ) ) );
			c += uMoonDisc * clear * edge * ( 0.008 + day * ( 1.0 - 0.35 * sea ) );
		}
	}
	gl_FragColor = vec4( c, 1.0 );
}
`;

export const STAR_VERTEX = /* glsl */ `
attribute float aBright;
attribute vec3 aTint;
uniform mat3 uTurn;
uniform vec4 uStars; // brightness, veil, size in pixels, time
varying vec3 vStar;
void main() {
	vec3 v = uTurn * position;
	float air = max( v.y, 0.0 ) + 0.025 * exp( - 11.0 * max( v.y, 0.0 ) );
	float twinkle = 1.0 + 0.35 * sin( uStars.w * ( 5.0 + 3.0 * fract( aBright * 91.7 ) ) + position.x * 431.0 ) * exp( - 4.0 * v.y );
	vStar = aTint * ( aBright * uStars.x * twinkle * exp( - uStars.y / air ) * step( 0.0, v.y ) );
	vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * v, 0.0 );
	gl_Position = vec4( p.xy, p.w, p.w );
	gl_PointSize = uStars.z;
}
`;

export const STAR_FRAGMENT = /* glsl */ `
varying vec3 vStar;
void main() {
	vec2 p = gl_PointCoord * 2.0 - 1.0;
	gl_FragColor = vec4( vStar * max( 0.0, 1.0 - dot( p, p ) ), 1.0 );
}
`;

/** Values that sky and water share. */
export function createSkyUniforms() {
  const table = new DataTexture(new Uint16Array(2 * COLS * ROWS * 4), 2 * COLS, ROWS, RGBAFormat, HalfFloatType);
  table.minFilter = LinearFilter;
  table.magFilter = LinearFilter;
  table.wrapS = ClampToEdgeWrapping;
  table.wrapT = ClampToEdgeWrapping;
  table.colorSpace = NoColorSpace;
  table.name = 'atmos-sky';
  table.needsUpdate = true;

  const picture = cloudPicture();
  const clouds = new DataTexture(picture[0].data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  clouds.mipmaps = picture;
  clouds.generateMipmaps = false;
  clouds.minFilter = LinearMipmapLinearFilter;
  clouds.magFilter = LinearFilter;
  clouds.wrapS = RepeatWrapping;
  clouds.wrapT = RepeatWrapping;
  clouds.colorSpace = NoColorSpace;
  clouds.name = 'atmos-clouds';
  clouds.needsUpdate = true;

  const uniforms = {
    uAtmosAir: { value: airData },
    uAtmosSky: { value: table },
    uAtmosCloud: { value: clouds },
    uAtmosClouds: { value: new Float32Array(16) },
  };
  const c = uniforms.uAtmosClouds.value;
  let driftU = 0;
  let driftV = 0;
  return {
    uniforms,

    /** now: of light.js; wind [x, z] in m/s near the ground; dt seconds; fresh: the table has changed. */
    write(now, wind, dt, fresh) {
      if (fresh) {
        const to = table.image.data;
        for (let row = 0; row < ROWS; row++) {
          for (let col = 0; col < COLS; col++) {
            const from = (row * COLS + col) * 3;
            const a = (row * 2 * COLS + col) * 4;
            for (let k = 0; k < 3; k++) {
              to[a + k] = toHalf(now.smooth[from + k]);
              to[a + COLS * 4 + k] = toHalf(now.haze[from + k]);
            }
          }
        }
        table.needsUpdate = true;
      }
      // Up there the wind is about three times as strong as in the streets.
      driftU = (((driftU - (wind[0] * dt * 3) / CLOUD_TILE) % 1) + 1) % 1;
      driftV = (((driftV - (wind[1] * dt * 3) / CLOUD_TILE) % 1) + 1) % 1;
      c[0] = driftU;
      c[1] = driftV;
      c[2] = now.heaps[0];
      c[3] = now.ice[0];
      for (let k = 0; k < 3; k++) {
        c[4 + k] = now.cloudLit[k];
        c[8 + k] = now.cloudDark[k];
      }
      c[7] = now.veil[0];
      c[11] = now.deck[0];
      const flat = Math.hypot(now.dir[0], now.dir[2]) || 1;
      const step = (0.03 * Math.min(1, flat * 1.5)) / flat;
      c[12] = now.dir[0] * step;
      c[13] = now.dir[2] * step;
    },

    dispose() {
      table.dispose();
      clouds.dispose();
    },
  };
}

/** Average clouds in front of the sky, for the light that surfaces receive from all around. Same thinning by haze as in the shader. */
export function averageClouds(now) {
  return (x, y, z, c) => {
    const seen = Math.exp(-now.veil[0] / (y + 0.025 * Math.exp(-11 * y)));
    const a = Math.min(0.9, now.heaps[0] * 0.85 + now.ice[0] * 0.2) * seen * (1 - now.deck[0]);
    if (a <= 0) return;
    for (let k = 0; k < 3; k++) c[k] += ((now.cloudLit[k] + now.cloudDark[k]) / 2 - c[k]) * a;
  };
}

/** One triangle that covers the picture. */
export function wholePicture() {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
}

/** Sun, moon and sky behind everything else. */
export function createDome(sky) {
  const uniforms = {
    ...sky.uniforms,
    uPixel: { value: 0.001 },
    uGround: { value: [0, 0, 0] },
    uSunAt: { value: [0, 1, 0] },
    uSunDisc: { value: [0, 0, 0] },
    uMoonAt: { value: [0, -1, 0] },
    uMoonDisc: { value: [0, 0, 0] },
  };
  const material = new ShaderMaterial({ name: 'atmos-dome', vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT, uniforms, depthWrite: false, fog: false, toneMapped: false });
  const mesh = new Mesh(wholePicture(), material);
  mesh.name = 'atmos-dome';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1000; // after all solid things, which then hide most of it
  return {
    mesh,
    uniforms,
    /** sun, moon: apparent directions; pixel: angle of one pixel in radians. */
    write(now, sun, moon, pixel) {
      uniforms.uPixel.value = pixel;
      for (let k = 0; k < 3; k++) {
        uniforms.uGround.value[k] = now.ground[k] * now.lift;
        uniforms.uSunAt.value[k] = sun[k];
        uniforms.uSunDisc.value[k] = now.sunDisc[k];
        uniforms.uMoonAt.value[k] = moon[k];
        uniforms.uMoonDisc.value[k] = now.moonDisc[k];
      }
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

const FAINT = 420;

/** Unit vector of a star: x towards the vernal equinox, z towards the celestial north pole. */
export function starDirection(rightAscension, declination) {
  const c = Math.cos(declination);
  return [c * Math.cos(rightAscension), c * Math.sin(rightAscension), Math.sin(declination)];
}

/** Rows of the matrix from star coordinates to east, up, south for a local sidereal time (radians) and a latitude. */
export function starFrame(sidereal, latitude) {
  const st = Math.sin(sidereal);
  const ct = Math.cos(sidereal);
  const sp = Math.sin(latitude);
  const cp = Math.cos(latitude);
  return [[-st, ct, 0], [cp * ct, cp * st, sp], [sp * ct, sp * st, -cp]];
}

export function createStars() {
  const rng = makeRng(2026);
  const n = BRIGHT_STARS.length + FAINT;
  const position = new Float32Array(n * 3);
  const bright = new Float32Array(n);
  const tint = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let ra;
    let dec;
    let magnitude;
    let warm;
    if (i < BRIGHT_STARS.length) [ra, dec, magnitude, warm] = BRIGHT_STARS[i];
    else {
      // MODELLED: evenly scattered faint stars; their number grows as in the real sky, about fourfold per magnitude.
      ra = rng.range(0, 360);
      dec = (Math.asin(rng.range(-1, 1)) * 180) / Math.PI;
      magnitude = 4.4 + Math.log10(Math.max(0.08, rng.next())) / 0.55;
      warm = rng.range(-0.5, 1);
    }
    position.set(starDirection((ra * Math.PI) / 180, (dec * Math.PI) / 180), i * 3);
    bright[i] = 10 ** (-0.4 * Math.max(magnitude, -0.5) * 0.8); // the brightest are held back a little
    tint.set([1 + 0.15 * warm, 1, 1 - 0.25 * warm], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('aBright', new BufferAttribute(bright, 1));
  geometry.setAttribute('aTint', new BufferAttribute(tint, 3));
  const uniforms = { uTurn: { value: new Matrix3() }, uStars: { value: new Float32Array(4) } };
  const material = new ShaderMaterial({
    name: 'atmos-stars', vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, uniforms, depthWrite: false, transparent: true, fog: false, toneMapped: false,
    // Adds light and leaves the alpha of the picture alone.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  const points = new Points(geometry, material);
  points.name = 'atmos-stars';
  points.frustumCulled = false;
  points.matrixAutoUpdate = false;
  points.renderOrder = 1001;
  let built = false;
  points.onAfterRender = () => {
    built = true;
  };
  let turnedAt = NaN;
  return {
    points,
    write(now, epochMs, time, size) {
      points.visible = now.stars > 0.01 || !built;
      if (!points.visible) return;
      if (!(Math.abs(epochMs - turnedAt) < 1000)) {
        turnedAt = epochMs;
        const [a, b, c] = starFrame(siderealTime(epochMs, ORIGIN.lon), (ORIGIN.lat * Math.PI) / 180);
        uniforms.uTurn.value.set(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
      const s = uniforms.uStars.value;
      s[0] = 0.09 * now.stars;
      s[1] = now.veil[0];
      s[2] = size;
      s[3] = time % 600;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

