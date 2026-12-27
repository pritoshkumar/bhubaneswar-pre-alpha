// GLSL that turns three's MeshStandardMaterial into the town's surface material. All names start with "bt" / "vBt" / "u".
//
// Variants are chosen with defines on the material:
//   BT_INSTANCED  many copies through instance matrices           BT_BODY   vertex animation (people, animals)
//   BT_FOLIAGE    leaf cards                                      BT_SIGN   one page of painted signs
//   BT_FADE       dithered cross-fade of a whole mesh             BT_GLASS  thin clear glass
//   BT_DEPTH      depth only, for the shadow maps                 BT_TAPS   samples of the shadow filter
//   BT_PATCHES    surfaces without courses or joints show their picture shifted from patch to patch
// No `flat` varyings: Direct3D would need a geometry shader for them. Constant values survive interpolation and are rounded.
//
// The bottom row of an instance matrix is always 0 0 0 1. The renderer stores other things there, see InstanceList in instances.js:
//   [0].w  paint, r + 256 g + 65536 b      [1].w  fade code 0..255      [2].w  sway / height of the plant

/** Attributes, uniforms and functions shared by the lit and the depth-only vertex shaders. */
export const VERTEX_PARS = /* glsl */ `
attribute vec4 aPos;
#if defined( BT_FOLIAGE ) || ! defined( BT_DEPTH )
	attribute vec4 aNor;
	attribute vec2 aUv;
	varying vec4 vBtA;
	varying vec2 vBtUv;
#endif
#ifndef BT_DEPTH
	attribute vec4 aCol;
	uniform vec4 uMatA[ BT_MATERIALS ];
	uniform vec4 uMatB[ BT_MATERIALS ];
	varying vec4 vBtB;
	varying vec4 vBtCol;
	varying vec3 vBtWorld;
	#ifdef BT_INSTANCED
		varying vec2 vBtFade;
	#endif
#endif
#ifdef BT_BODY
	attribute vec4 aPose;
	attribute vec4 aDye;
	uniform highp sampler2D uVat;
	uniform float uVatVertices;
#endif
uniform vec4 uWind;

vec3 btPosition;
vec3 btNormal;

#if defined( BT_INSTANCED ) || defined( BT_BODY )
vec3 btUnpack( float f ) {
	float z = floor( f / 65536.0 );
	float y = floor( ( f - z * 65536.0 ) / 256.0 );
	return vec3( f - z * 65536.0 - y * 256.0, y, z );
}
#endif

#ifdef BT_BODY
vec4 btRow( float row ) {
	int i = int( row + 0.5 ) * int( uVatVertices + 0.5 ) + gl_VertexID;
	return texelFetch( uVat, ivec2( i % BT_VAT_WIDTH, i / BT_VAT_WIDTH ), 0 );
}
#endif

vec3 btLinear( vec3 c ) {
	return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) );
}

void btBegin() {
	btPosition = aPos.xyz;
	#ifdef BT_BODY
		vec4 a = btRow( aPose.x );
		vec4 b = btRow( aPose.y );
		btPosition = mix( a.xyz, b.xyz, aPose.z ) + aPos.w * 1e-9; // keeps a per-vertex attribute in use
	#endif
	#if defined( BT_FOLIAGE ) || ! defined( BT_DEPTH )
		int id = int( aNor.w * 127.0 + 0.5 );
		vBtUv = aUv;
		#ifdef BT_FOLIAGE
			vBtA = vec4( float( id ), 0.0, 1.0, 0.0 );
		#else
			vBtA = uMatA[ id ];
		#endif
	#endif
	#ifndef BT_DEPTH
		btNormal = aNor.xyz;
		vec3 paint = aCol.rgb;
		#ifdef BT_BODY
			btNormal = mix( btUnpack( a.w ), btUnpack( b.w ), aPose.z ) / 127.5 - 1.0;
			int slot = int( aPos.w * 32767.0 + 0.5 );
			if ( slot > 0 ) {
				float dye = slot == 1 ? aDye.x : slot == 2 ? aDye.y : slot == 3 ? aDye.z : slot == 4 ? aDye.w : aPose.w;
				paint *= btUnpack( dye ) / 255.0;
			}
		#endif
		#ifdef BT_INSTANCED
			paint *= btUnpack( instanceMatrix[ 0 ].w ) / 255.0;
			float code = instanceMatrix[ 1 ].w;
			vBtFade = code > 127.5 ? vec2( ( code - 128.0 ) / 127.0, 1.0 ) : vec2( 1.0 - code / 127.0, - 1.0 );
		#endif
		vBtCol = vec4( btLinear( paint ), aCol.a );
		vBtB = uMatB[ id ];
	#endif
}

#ifdef BT_INSTANCED
// Displacement by the wind. h: height above the root, world: position, k: sway / height of the plant.
vec3 btBend( float h, float k, vec3 world, vec3 root ) {
	float phase = dot( root.xz, vec2( 0.13, 0.17 ) );
	float gust = 0.65 + 0.35 * sin( uWind.w * 0.6 + phase ) * sin( uWind.w * 0.23 + phase * 2.0 );
	float lean = k * h * h * uWind.z * ( gust + 0.3 * sin( uWind.w * 1.9 + phase * 7.0 ) );
	vec3 d = vec3( uWind.x, 0.0, uWind.y ) * lean;
	#ifdef BT_FOLIAGE
		d += vec3( 1.0, 0.6, 1.0 ) * sin( uWind.w * vec3( 5.1, 4.3, 5.7 ) + dot( world, vec3( 1.7, 2.3, 1.1 ) ) ) * 0.025 * min( 1.0, uWind.z );
	#endif
	return d;
}
#endif

// Position in the space of the object. Instances are placed relative to an origin near the camera (modelMatrix moves it into the
// world), which keeps the numbers small enough for 32 bits.
vec4 btLocal() {
	#ifdef BT_INSTANCED
		vec3 root = instanceMatrix[ 3 ].xyz;
		vec3 arm = mat3( instanceMatrix ) * btPosition;
		float k = instanceMatrix[ 2 ].w;
		if ( k > 0.0 ) arm += btBend( max( 0.0, arm.y ), k, root + arm + modelMatrix[ 3 ].xyz, root + modelMatrix[ 3 ].xyz );
		return vec4( root + arm, 1.0 );
	#else
		return vec4( btPosition, 1.0 );
	#endif
}
`;

/** Replaces #include <project_vertex>. three computes modelViewMatrix in double precision, so nothing trembles close to the eye. */
export const VERTEX_PROJECT = /* glsl */ `
	vec4 btAt = btLocal();
	vBtWorld = ( modelMatrix * btAt ).xyz;
	vec4 mvPosition = modelViewMatrix * btAt;
	gl_Position = projectionMatrix * mvPosition;
`;

const DITHER = /* glsl */ `
float btNoise( vec2 p ) {
	return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
}
`;

export const SHADOW_PARS = /* glsl */ `
uniform highp sampler2DShadow uShadowNear;
uniform highp sampler2DShadow uShadowFar;
uniform highp sampler2DShadow uShadowMove;
uniform mat4 uShadowM[ 3 ];
uniform vec4 uShadowT[ 3 ];
uniform vec3 uSunDir;

// c.xy in 0..1, c.z the receiver's depth, r the filter radius in the same units as c.xy
float btFilter( highp sampler2DShadow map, vec3 c, float r, float turn ) {
	#if BT_TAPS == 1
		return textureLod( map, c, 0.0 );
	#else
		float lit = 0.0;
		for ( int i = 0; i < BT_TAPS; i ++ ) {
			float d = sqrt( ( float( i ) + 0.5 ) / float( BT_TAPS ) ) * r;
			float a = float( i ) * 2.399963 + turn;
			lit += textureLod( map, vec3( c.xy + vec2( cos( a ), sin( a ) ) * d, c.z ), 0.0 );
		}
		return lit / float( BT_TAPS );
	#endif
}

vec3 btShadowPoint( mat4 m, vec4 t, vec3 world, vec3 n ) {
	float slope = 1.0 - clamp( dot( n, uSunDir ), 0.0, 1.0 );
	vec3 c = ( m * vec4( world + n * t.y * ( 0.7 + 2.0 * slope ), 1.0 ) ).xyz;
	c.z -= t.z;
	return c;
}

// Share of the sun (or moon) that reaches a point: fine map near the player, coarse map around it, moving things on top.
float btSunlight( vec3 world, vec3 n, vec2 pixel ) {
	float turn = btNoise( pixel ) * 6.2831853;
	float lit = 1.0;
	vec3 c = btShadowPoint( uShadowM[ 0 ], uShadowT[ 0 ], world, n );
	vec2 e = abs( c.xy - 0.5 );
	float inner = uShadowT[ 0 ].w * ( 1.0 - smoothstep( 0.43, 0.49, max( e.x, e.y ) ) );
	if ( inner > 0.0 ) lit = btFilter( uShadowNear, c, uShadowT[ 0 ].x * 1.6, turn );
	if ( inner < 1.0 ) {
		c = btShadowPoint( uShadowM[ 1 ], uShadowT[ 1 ], world, n );
		e = abs( c.xy - 0.5 );
		float outer = uShadowT[ 1 ].w * ( 1.0 - smoothstep( 0.4, 0.49, max( e.x, e.y ) ) );
		float far = 1.0;
		if ( outer > 0.0 ) far = mix( 1.0, btFilter( uShadowFar, c, uShadowT[ 1 ].x * 1.3, turn ), outer );
		lit = mix( far, lit, inner );
	}
	if ( uShadowT[ 2 ].w > 0.0 ) {
		c = btShadowPoint( uShadowM[ 2 ], uShadowT[ 2 ], world, n );
		e = abs( c.xy - 0.5 );
		if ( max( e.x, e.y ) < 0.495 ) lit = min( lit, btFilter( uShadowMove, c, uShadowT[ 2 ].x * 1.6, turn ) );
	}
	return lit;
}
`;

export const FRAGMENT_PARS = /* glsl */ `
varying vec4 vBtA;
varying vec4 vBtB;
varying vec4 vBtCol;
varying vec2 vBtUv;
varying vec3 vBtWorld;
#ifdef BT_INSTANCED
	varying vec2 vBtFade;
#endif
uniform vec4 uWet;
uniform float uLamp;
uniform float uCover; // 1 while the mirror picture of the water is drawn: alpha then says where something is
#ifdef BT_FADE
	uniform vec2 uFade;
#endif
#ifdef BT_FOLIAGE
	uniform sampler2DArray uLeaf;
#elif defined( BT_SIGN )
	uniform sampler2D uPage;
#else
	uniform sampler2DArray uAlbedoL;
	uniform sampler2DArray uNormalL;
	uniform sampler2DArray uAlbedoS;
	uniform sampler2DArray uNormalS;
	uniform sampler2D uMacro;

	// Colour and relief of a material from the pair of arrays it lives in. Explicit gradients, because implicit ones are undefined
	// inside a branch.
	void btPicture( vec3 at, vec2 gx, vec2 gy, bool small, out vec4 tex, out vec4 nrm ) {
		if ( small ) {
			tex = textureGrad( uAlbedoS, at, gx, gy );
			nrm = textureGrad( uNormalS, at, gx, gy );
		} else {
			tex = textureGrad( uAlbedoL, at, gx, gy );
			nrm = textureGrad( uNormalL, at, gx, gy );
		}
	}
#endif
${DITHER}
${SHADOW_PARS}

// Fade x: progress, y: 1 comes in and keeps the pixels below x, -1 goes out and keeps the others.
void btDissolve() {
	float n = btNoise( gl_FragCoord.xy );
	#ifdef BT_FADE
		if ( ( n < uFade.x ) != ( uFade.y > 0.0 ) ) discard;
	#endif
	#ifdef BT_INSTANCED
		if ( ( n < vBtFade.x ) != ( vBtFade.y > 0.0 ) ) discard;
	#endif
}

// View-space normal bent by the tangent-space slope t, with the tangent frame taken from the screen derivatives of position and uv.
vec3 btBumped( vec3 n, vec3 p, vec2 uv, vec2 t ) {
	vec3 q0 = dFdx( p );
	vec3 q1 = dFdy( p );
	vec2 s0 = dFdx( uv );
	vec2 s1 = dFdy( uv );
	vec3 a = cross( q1, n );
	vec3 b = cross( n, q0 );
	vec3 tu = a * s0.x + b * s1.x;
	vec3 tv = a * s0.y + b * s1.y;
	float len = max( dot( tu, tu ), dot( tv, tv ) );
	float k = len == 0.0 ? 0.0 : inversesqrt( len );
	return normalize( ( tu * t.x + tv * t.y ) * k + n * sqrt( max( 0.05, 1.0 - dot( t, t ) ) ) );
}
`;

/** Replaces #include <map_fragment>: everything about the surface that does not depend on light. */
export const FRAGMENT_SURFACE = /* glsl */ `
	btDissolve();
	vec3 btNv = normalize( vNormal );
	vec3 btNw = normalize( ( vec4( btNv, 0.0 ) * viewMatrix ).xyz );
	vec3 btAlbedo = vBtCol.rgb;
	vec2 btSlope = vec2( 0.0 );
	float btRough = 0.8;
	float btMetal = 0.0;
	float btOcc = vBtCol.a;
	float btHeight = 0.5;
	float btSoak = 0.5;
	vec3 btGlow = vec3( 0.0 );
	#if defined( BT_FOLIAGE )
		vec3 btAt = vec3( vBtUv, floor( vBtA.x + 0.5 ) );
		vec4 btTex = texture( uLeaf, btAt );
		// The mip levels keep the covered area (see leaves.js); here the edge only becomes one pixel wide.
		diffuseColor.a = clamp( ( btTex.a - 0.5 ) / max( fwidth( btTex.a ), 0.05 ) + 0.5, 0.0, 1.0 );
		if ( diffuseColor.a < mix( 0.05, 0.5, uCover ) ) discard;
		diffuseColor.a = max( diffuseColor.a, uCover );
		btAlbedo *= btTex.rgb;
		btRough = 0.7;
		btSoak = 0.15;
	#elif defined( BT_SIGN )
		vec4 btTex = texture2D( uPage, vBtUv );
		if ( btTex.a < 0.5 ) discard;
		btAlbedo *= btTex.rgb;
		btRough = 0.6;
		btSoak = 0.1;
	#else
		// Stains and hue drift over tens of metres. Walls use the horizontal distance along the wall and the height. On round things the
		// direction of the wall turns from pixel to pixel, and far from the origin that distance would race through the map. The 2 mm are
		// for flat walls right in front of the eye: 1 km from the origin 32 bits are not enough for steps as small as a pixel there.
		bool btFlat = abs( btNw.y ) > 0.7;
		float btAlong = vBtWorld.x * btNw.z - vBtWorld.z * btNw.x;
		vec2 btPace = fwidth( vBtWorld.xz );
		if ( fwidth( btAlong ) > 4.0 * ( btPace.x + btPace.y ) + 0.002 ) btAlong = vBtWorld.x + vBtWorld.z;
		vec4 btMacro = texture2D( uMacro, ( btFlat ? vBtWorld.xz : vec2( btAlong, vBtWorld.y ) ) / 32.0 );
		btMacro.rgb *= 1.9921875; // 128 of 255 changes nothing

		vec2 btUv = vBtUv * vBtA.z;
		vec2 btGx = dFdx( btUv );
		vec2 btGy = dFdy( btUv );
		vec3 btAt = vec3( btUv, floor( vBtA.x + 0.5 ) );
		bool btSmall = mod( vBtA.y + 0.5, 2.0 ) > 1.0; // 1: small array, 2: loose, 3: both
		vec4 btTex;
		vec4 btNrm;
		#ifdef BT_PATCHES
			// The map also cuts large surfaces into patches of a few metres. Each shows the picture with a shift of its own, so that no stain
			// comes back in step; on walls only sideways, because damp belongs to the foot. No rotation: the relief keeps its directions.
			float btPatch = btMacro.g * 17.0;
			float btNext = vBtA.y > 1.5 ? smoothstep( 0.35, 0.65, fract( btPatch ) ) : 0.0;
			vec3 btShift = vBtA.y > 1.5 ? vec3( 0.381966, btFlat ? 0.618034 : 0.0, 0.0 ) : vec3( 0.0 );
			btAt += btShift * ( floor( btPatch ) + floor( btNext ) );
		#endif
		btPicture( btAt, btGx, btGy, btSmall, btTex, btNrm );
		#ifdef BT_PATCHES
			if ( btNext > 0.0 && btNext < 1.0 ) {
				vec4 tex;
				vec4 nrm;
				btPicture( btAt + btShift, btGx, btGy, btSmall, tex, nrm );
				btTex = mix( btTex, tex, btNext );
				btNrm = mix( btNrm, nrm, btNext );
			}
		#endif
		btAlbedo *= btTex.rgb;
		btHeight = btTex.a;
		btSlope = ( btNrm.xy * 255.0 - 128.0 ) / 127.5;
		btRough = btNrm.b;
		btMetal = vBtB.x;
		btOcc *= btNrm.a;
		btSoak = vBtB.y;
		btAlbedo *= mix( vec3( 1.0 ), btMacro.rgb, vBtA.w );
		float btUp = clamp( btNw.y, 0.0, 1.0 );
		float btDust = uWet.y * vBtB.z * btUp * ( 0.35 + 0.65 * btMacro.a ) * ( 1.0 - 0.6 * btHeight );
		btAlbedo = mix( btAlbedo, vec3( 0.40, 0.27, 0.17 ), btDust );
		btRough = mix( btRough, 0.97, btDust );
		if ( uWet.x > 0.002 ) {
			// Baked occlusion is low under eaves and in corners, which is where rain does not reach.
			float btRain = uWet.x * smoothstep( 0.3, 0.75, vBtCol.a ) * vBtA.w * ( 0.35 + 0.65 * btUp );
			float btPool = smoothstep( 0.55, 0.8, uWet.x * btUp * btUp * 0.9 + 0.35 * btMacro.a - 0.5 * btHeight ) * vBtA.w * step( 0.9, btUp );
			btAlbedo *= mix( 1.0, 0.5, btRain * btSoak ) * mix( 1.0, 0.7, btPool );
			btRough = mix( mix( btRough, min( btRough, 0.32 ), btRain ), 0.05, btPool );
			btSlope *= 1.0 - btPool;
			btOcc = mix( btOcc, max( btOcc, 0.8 ), btPool );
		}
		btGlow = btAlbedo * vBtB.w * uLamp;
	#endif
	#ifdef BT_GLASS
		btRough = 0.04;
		btMetal = 0.0;
	#endif
	diffuseColor.rgb = btAlbedo;
`;

export const FRAGMENT_NORMAL = /* glsl */ `
	#ifdef BT_FOLIAGE
		normal = btNv; // leaf cards carry the normals of the crown and are lit alike from both sides
	#elif !defined( BT_SIGN ) && !defined( BT_GLASS )
		normal = btBumped( normal, - vViewPosition, btUv, btSlope );
	#endif
`;

/** Goes before the light loops. */
export const FRAGMENT_SUN = /* glsl */ `
	float btSun = btSunlight( vBtWorld, btNw, gl_FragCoord.xy );
`;

/** Goes after each fetch of the sun or moon light inside the loops. */
export const FRAGMENT_SUN_APPLY = /* glsl */ `
		directLight.color *= btSun;
		#ifdef BT_FOLIAGE
			// Sunlight that shines through the leaf. The last layer is for trunks, which let nothing through.
			if ( vBtA.x < 126.5 ) reflectedLight.directDiffuse += material.diffuseContribution * RECIPROCAL_PI * directLight.color * vec3( 0.75, 0.85, 0.3 ) * clamp( - dot( normal, directLight.direction ), 0.0, 1.0 );
		#endif
`;

/**
 * Replaces #include <aomap_fragment>. The share of ambient light decides how much the screen-space occlusion pass may darken a
 * pixel: it takes away ambient light, never the sun.
 */
export const FRAGMENT_OCCLUSION = /* glsl */ `
	reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion( btOcc, material.diffuseContribution );
	float btFacing = saturate( dot( geometryNormal, geometryViewDir ) );
	reflectedLight.indirectSpecular *= computeMultiBounceOcclusion( computeSpecularOcclusion( btFacing, btOcc, material.roughness ), material.specularColorBlended );
	const vec3 btLuma = vec3( 0.2126, 0.7152, 0.0722 );
	float btAmbient = dot( reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, btLuma );
	float btTotal = btAmbient + dot( reflectedLight.directDiffuse + reflectedLight.directSpecular + totalEmissiveRadiance, btLuma );
	float btShare = btAmbient / max( btTotal, 1e-5 );
`;

/**
 * Replaces #include <opaque_fragment>. Alpha = 1 - share of ambient light, so everything that knows nothing about it (sky, water,
 * leaves, whose alpha is needed for the coverage) counts as "do not touch". No occlusion pass follows a mirror picture; there the
 * water shader wants to know where the sky is covered.
 */
export const FRAGMENT_OUTPUT = /* glsl */ `
	#if defined( BT_GLASS )
		float btEdge = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 5.0 );
		gl_FragColor = vec4( outgoingLight, mix( 0.12, 0.9, btEdge ) );
	#elif defined( BT_FOLIAGE )
		gl_FragColor = vec4( outgoingLight, diffuseColor.a );
	#else
		gl_FragColor = vec4( outgoingLight, max( 1.0 - btShare, uCover ) );
	#endif
`;

/** Depth-only pair for the shadow maps. */
export const DEPTH_VERTEX = /* glsl */ `
#include <common>
${VERTEX_PARS}
void main() {
	btBegin();
	gl_Position = projectionMatrix * ( modelViewMatrix * btLocal() );
	// Roofs and trees between the sun and the near plane are pressed onto the plane instead of being cut off.
	gl_Position.z = max( gl_Position.z, - gl_Position.w );
}
`;

export const DEPTH_FRAGMENT = /* glsl */ `
#ifdef BT_FOLIAGE
	varying vec4 vBtA;
	varying vec2 vBtUv;
	uniform sampler2DArray uLeaf;
#endif
void main() {
	#ifdef BT_FOLIAGE
		if ( texture( uLeaf, vec3( vBtUv, floor( vBtA.x + 0.5 ) ) ).a < 0.4 ) discard;
	#endif
	gl_FragColor = vec4( 1.0 );
}
`;

/** Reads every attribute once so that a tiny draw outside the picture makes the driver create all buffers. */
export const UPLOAD_VERTEX = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aNor;
attribute vec2 aUv;
attribute vec4 aCol;
void main() {
	gl_Position = vec4( 4.0, 4.0, 4.0, 1.0 ) + 1e-6 * ( aPos + aNor + aUv.xyxy * 1e-6 + aCol );
}
`;

export const UPLOAD_FRAGMENT = /* glsl */ `
void main() {
	gl_FragColor = vec4( 0.0 );
}
`;

/** [chunk name, replacement] for the vertex and fragment shader of MeshStandardMaterial. */
export const VERTEX_PATCH = [
  ['common', (chunk) => `${chunk}\n${VERTEX_PARS}`],
  ['uv_vertex', () => '\tbtBegin();'],
  ['beginnormal_vertex', () => '\tvec3 objectNormal = btNormal;'],
  ['begin_vertex', () => '\tvec3 transformed = btPosition;'],
  ['project_vertex', () => VERTEX_PROJECT],
];

export const FRAGMENT_PATCH = [
  ['common', (chunk) => `${chunk}\n${FRAGMENT_PARS}`],
  ['map_fragment', () => FRAGMENT_SURFACE],
  ['roughnessmap_fragment', () => '\tfloat roughnessFactor = btRough;'],
  ['metalnessmap_fragment', () => '\tfloat metalnessFactor = btMetal;'],
  ['normal_fragment_maps', () => FRAGMENT_NORMAL],
  ['emissivemap_fragment', () => '\ttotalEmissiveRadiance += btGlow;'],
  ['lights_fragment_begin', (chunk) => FRAGMENT_SUN + chunk.replace(SUN_FETCH, (m) => `${m}\n${FRAGMENT_SUN_APPLY}`)],
  ['aomap_fragment', () => FRAGMENT_OCCLUSION],
  ['opaque_fragment', () => FRAGMENT_OUTPUT],
];

export const SUN_FETCH = /get(?:Directional|Sun)LightInfo\( \w+, directLight \);/g;

/** Applies a patch list to a shader. Throws when an include is missing or not unique, so a library update cannot fail silently. */
export function patchShader(source, patch, chunks) {
  let out = source;
  for (const [name, make] of patch) {
    const line = `#include <${name}>`;
    if (chunks[name] === undefined) throw new Error(`three.js has no shader chunk "${name}"`);
    if (out.split(line).length !== 2) throw new Error(`${line} is not present exactly once in the shader`);
    out = out.replace(line, () => make(chunks[name]));
  }
  return out;
}
