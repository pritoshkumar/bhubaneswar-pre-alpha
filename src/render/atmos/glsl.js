// Shader side of the air: the same arithmetic as light.js, and its way into every material of the scene.
//
// Importing this module changes three's fog chunks and adds the lamps to its light loop. A material takes part when it has fog switched on
// (the default) and the scene has a fog object; nobody has to do anything else. Every number travels in two arrays that all materials
// share by reference. three uploads the uniforms of a material whenever it is drawn, so writing into the arrays is enough.
import { ShaderChunk, ShaderLib, UniformsLib } from '../../../vendor/three/build/three.module.js';
import { COLS, HAZE_LOBES, ROWS } from './air.js';
import { MIST } from './light.js';

/** Lamps that light the scene at the same time. */
export const LAMPS = 8;

/** vec4[9], see AIR below. Filled by writeAir(). */
export const airData = new Float32Array(9 * 4);
/** vec4[1 + 2 * LAMPS]: number of lamps; then position and range, colour and share of light that goes upwards. */
export const lampData = new Float32Array((1 + 2 * LAMPS) * 4);

const f = (x) => {
  const s = String(Math.fround(x) === x ? x : Number(x.toPrecision(9)));
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const vec = (list) => `vec${list.length}( ${list.map(f).join(', ')} )`;

/**
 * atmosHaze( cosine )           phase function of haze
 * atmosThrough( ray, y, ... )   what is left of a colour after its way along `ray` (from the eye, metres) and what the air adds
 */
export const AIR = /* glsl */ `
uniform vec4 uAtmosAir[ 9 ];
#define ATMOS_LIGHT vec3( uAtmosAir[ 0 ].w, uAtmosAir[ 1 ].w, uAtmosAir[ 2 ].w )

float atmosHaze( float c ) {
	vec3 r = inversesqrt( ${vec(HAZE_LOBES.map(([g]) => 1 + g * g))} - ${vec(HAZE_LOBES.map(([g]) => 2 * g))} * c );
	return dot( ${vec(HAZE_LOBES.map(([g, w]) => (w * (1 - g * g)) / (4 * Math.PI)))}, r * r * r );
}

// Cosine of the azimuth between a direction and the light.
float atmosAzimuth( vec3 v ) {
	return dot( v.xz, vec2( uAtmosAir[ 4 ].w, uAtmosAir[ 5 ].w ) ) / max( length( v.xz ), 1e-4 );
}

// Mist lies on the water and is mirrored below it, for rays that come from the mirrored eye.
float atmosMist( float y0, float y1, float d ) {
	float a = ( y0 - uAtmosAir[ 6 ].w ) * ${f(1 / MIST.depth)};
	float b = ( y1 - uAtmosAir[ 6 ].w ) * ${f(1 / MIST.depth)};
	float ea = exp( - abs( a ) );
	float share = abs( b - a ) < 1e-3 ? ea : ( sign( b ) * ( 1.0 - exp( - abs( b ) ) ) - sign( a ) * ( 1.0 - ea ) ) / ( b - a );
	return uAtmosAir[ 3 ].w * d * share;
}

void atmosThrough( vec3 ray, float eye, out vec3 keep, out vec3 light ) {
	float d = max( length( ray ), 1e-4 );
	vec3 v = ray / d;
	float p = atmosHaze( dot( v, ATMOS_LIGHT ) );
	float a = atmosAzimuth( v );
	keep = exp( - uAtmosAir[ 2 ].rgb * d - atmosMist( eye, eye + ray.y, d ) );
	vec3 near = uAtmosAir[ 0 ].rgb + uAtmosAir[ 1 ].rgb * p;
	vec3 far = uAtmosAir[ 3 ].rgb + ( uAtmosAir[ 4 ].rgb + uAtmosAir[ 5 ].rgb * a ) * a + ( uAtmosAir[ 6 ].rgb + ( uAtmosAir[ 7 ].rgb + uAtmosAir[ 8 ].rgb * a ) * a ) * p;
	light = mix( near, far, 1.0 - keep ) * ( 1.0 - keep );
}
`;

/** atmosSky( direction ): the cloudless sky; below the horizon it repeats the horizon. Needs AIR. */
export const SKY = /* glsl */ `
uniform sampler2D uAtmosSky;
vec3 atmosSky( vec3 v ) {
	vec3 up = vec3( v.x, max( v.y, 0.0 ), v.z );
	vec2 t = vec2( 0.5 + 0.5 * atmosAzimuth( v ), sqrt( min( up.y, 1.0 ) ) ) * ${vec([COLS - 1, ROWS - 1])} + 0.5;
	// Without derivatives: the water calls this in a loop that neighbouring pixels leave at different times.
	vec3 even = textureLod( uAtmosSky, t * ${vec([1 / (2 * COLS), 1 / ROWS])}, 0.0 ).rgb;
	vec3 haze = textureLod( uAtmosSky, vec2( t.x + ${f(COLS)}, t.y ) * ${vec([1 / (2 * COLS), 1 / ROWS])}, 0.0 ).rgb;
	return even + haze * atmosHaze( dot( up, ATMOS_LIGHT ) );
}
`;

const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
	// From the camera to this point, in the axes of the world.
	vAtmosRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	vec3 atmosKeep;
	vec3 atmosAdd;
	atmosThrough( vAtmosRay, cameraPosition.y, atmosKeep, atmosAdd );
	gl_FragColor.rgb *= atmosKeep;
	#if defined( BT_MATERIALS ) && ! defined( BT_FOLIAGE ) && ! defined( BT_GLASS )
		// Solid surfaces of src/render/core write 1 - share of ambient light into alpha; light added by the air must not be occluded.
		gl_FragColor.a = 1.0 - ( 1.0 - gl_FragColor.a ) * gl_FragColor.g / max( gl_FragColor.g + atmosAdd.g, 1e-6 );
	#endif
	gl_FragColor.rgb += atmosAdd;
#endif
`;

/** Lamps come after three's own lights, as one loop whose length is a uniform: nothing is compiled again when they go on. */
const LAMP_LOOP = /* glsl */ `
#if defined( RE_Direct )
	for ( int i = 0; i < int( uAtmosLamp[ 0 ].x ); i ++ ) {
		vec4 atmosAt = uAtmosLamp[ 1 + 2 * i ];
		vec4 atmosGlow = uAtmosLamp[ 2 + 2 * i ];
		vec3 atmosTo = ( viewMatrix * vec4( atmosAt.xyz, 1.0 ) ).xyz - geometryPosition;
		float atmosD2 = dot( atmosTo, atmosTo );
		float atmosEdge = 1.0 - atmosD2 * atmosD2 / ( atmosAt.w * atmosAt.w * atmosAt.w * atmosAt.w );
		if ( atmosEdge <= 0.0 ) continue;
		directLight.direction = atmosTo * inversesqrt( max( atmosD2, 1e-4 ) );
		directLight.color = atmosGlow.rgb * ( atmosEdge * atmosEdge / max( atmosD2, 0.3 ) );
		// A street lamp throws its light down.
		directLight.color *= mix( atmosGlow.w, 1.0, smoothstep( - 0.15, 0.3, dot( directLight.direction, viewMatrix[ 1 ].xyz ) ) );
		directLight.visible = true;
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
#endif
`;

const MARK = '// atmosphere';
const MIRRORED = 'return envMapColor.rgb * envMapIntensity;';

function install() {
  if (ShaderChunk.fog_fragment.startsWith(MARK)) return;
  for (const name of ['fog_vertex', 'fog_pars_vertex', 'fog_fragment', 'fog_pars_fragment', 'lights_pars_begin', 'lights_fragment_begin', 'envmap_physical_pars_fragment']) {
    if (typeof ShaderChunk[name] !== 'string') throw new Error(`three.js has no shader chunk "${name}"`);
  }
  ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying vec3 vAtmosRay;\n#endif';
  ShaderChunk.fog_vertex = FOG_VERTEX;
  ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n\tvarying vec3 vAtmosRay;\n${AIR}\n#endif`;
  ShaderChunk.fog_fragment = `${MARK}\n${FOG_FRAGMENT}`;
  ShaderChunk.lights_pars_begin += `\nuniform vec4 uAtmosLamp[ ${1 + 2 * LAMPS} ];\n`;
  ShaderChunk.lights_fragment_begin += LAMP_LOOP;
  // The factor `lift` of light.js reaches three as the intensity of the surroundings. It is meant for light that falls on things; the sky
  // that a wet street or a window mirrors has to stay as bright as the sky above it.
  if (!ShaderChunk.envmap_physical_pars_fragment.includes(MIRRORED)) throw new Error('three.js looks up mirrored surroundings in a new way');
  ShaderChunk.envmap_physical_pars_fragment = ShaderChunk.envmap_physical_pars_fragment.replaceAll(MIRRORED, 'return envMapColor.rgb;');

  // three copies these lists when it builds a program; a typed array is handed on by reference.
  const air = { value: airData };
  const lamps = { value: lampData };
  UniformsLib.fog.uAtmosAir = air;
  UniformsLib.lights.uAtmosLamp = lamps;
  for (const { uniforms } of Object.values(ShaderLib)) {
    if ('fogColor' in uniforms) uniforms.uAtmosAir = air;
    if ('ambientLightColor' in uniforms) uniforms.uAtmosLamp = lamps;
  }
}
install();

/** Brings the state of light.js into the shared array. */
export function writeAir(now) {
  const o = airData;
  const flat = Math.hypot(now.dir[0], now.dir[2]);
  for (let k = 0; k < 3; k++) {
    o[k] = now.fogSmooth[k];
    o[4 + k] = now.fogHaze[k];
    o[8 + k] = now.extinction[k];
    o[12 + k] = now.farSmooth[k];
    o[16 + k] = now.farSmooth[3 + k];
    o[20 + k] = now.farSmooth[6 + k];
    o[24 + k] = now.farHaze[k];
    o[28 + k] = now.farHaze[3 + k];
    o[32 + k] = now.farHaze[6 + k];
    o[3 + k * 4] = now.dir[k];
  }
  o[15] = now.mist[0];
  o[27] = now.foot;
  o[19] = flat > 1e-6 ? now.dir[0] / flat : 0;
  o[23] = flat > 1e-6 ? now.dir[2] / flat : 0;
}
