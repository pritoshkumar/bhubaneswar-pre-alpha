// From the high-range scene picture to the screen: ambient occlusion at half resolution, a little glare around bright things,
// exposure, film-like tone curve, sharpening when the scene is drawn smaller than the canvas.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Camera, DepthFormat, DepthTexture, HalfFloatType, LinearFilter, Mesh, NearestFilter, NoBlending, NoColorSpace, RGBAFormat, RGFormat, Scene,
  ShaderMaterial, UnsignedIntType, Vector2, Vector4, WebGLRenderTarget,
} from '../../../vendor/three/build/three.module.js';

const LEVELS = 5; // of the glare pyramid

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

/** Distance from the eye plane for a depth value; uLens = 1 / P00, 1 / P11, near, far. */
const LENS = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec4 uLens;
uniform vec2 uRes;
float btDistance( float d ) {
	return uLens.z * uLens.w / ( uLens.w - d * ( uLens.w - uLens.z ) );
}
`;

export const OCCLUSION = /* glsl */ `
varying vec2 vUv;
${LENS}
const int SAMPLES = 10;
const float RADIUS = 0.7;
vec3 btAt( ivec2 p ) {
	p = clamp( p, ivec2( 0 ), ivec2( uRes ) - 1 );
	float z = btDistance( texelFetch( tDepth, p, 0 ).x );
	vec2 ndc = ( vec2( p ) + 0.5 ) / uRes * 2.0 - 1.0;
	return vec3( ndc * uLens.xy * z, - z );
}
void main() {
	ivec2 p = ivec2( vUv * uRes );
	vec3 c = btAt( p );
	float z = - c.z;
	float fade = 1.0 - smoothstep( 60.0, 110.0, z );
	float reach = min( 0.5 * uRes.y * RADIUS / ( uLens.y * z ), 0.1 * uRes.y );
	if ( fade <= 0.0 || reach < 1.5 ) {
		gl_FragColor = vec4( 1.0, z, 0.0, 1.0 );
		return;
	}
	// The smaller of two differences stays on the surface at an edge.
	vec3 r = btAt( p + ivec2( 1, 0 ) ) - c;
	vec3 l = c - btAt( p - ivec2( 1, 0 ) );
	vec3 u = btAt( p + ivec2( 0, 1 ) ) - c;
	vec3 b = c - btAt( p - ivec2( 0, 1 ) );
	vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
	float turn = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
	float sum = 0.0;
	for ( int i = 0; i < SAMPLES; i ++ ) {
		float k = ( float( i ) + 0.5 ) / float( SAMPLES );
		float a = float( i ) * 2.399963 + turn;
		vec3 v = btAt( p + ivec2( vec2( cos( a ), sin( a ) ) * reach * k ) ) - c;
		float d2 = dot( v, v );
		float near = max( 0.0, 1.0 - d2 / ( RADIUS * RADIUS ) );
		sum += near * near * max( 0.0, dot( v, n ) - 0.01 - 0.0015 * z ) / ( sqrt( d2 ) + 0.02 );
	}
	float open = max( 0.0, 1.0 - 2.4 * sum / float( SAMPLES ) );
	gl_FragColor = vec4( mix( 1.0, open, fade ), z, 0.0, 1.0 );
}
`;

export const OCCLUSION_BLUR = /* glsl */ `
uniform sampler2D tOcclusion;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
	vec2 c = texture2D( tOcclusion, vUv ).xy;
	float sum = c.x;
	float all = 1.0;
	for ( int i = - 3; i <= 3; i ++ ) {
		if ( i == 0 ) continue;
		vec2 s = texture2D( tOcclusion, vUv + float( i ) * uStep ).xy;
		float w = max( 0.0, 1.0 - abs( s.y - c.y ) / ( 0.03 * c.y + 0.05 ) );
		sum += s.x * w;
		all += w;
	}
	gl_FragColor = vec4( sum / all, c.y, 0.0, 1.0 );
}
`;

export const GLARE_DOWN = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uFirst;
varying vec2 vUv;
vec3 btTap( float x, float y ) {
	return min( texture2D( tSource, vUv + vec2( x, y ) * uTexel ).rgb, vec3( 200.0 ) );
}
void main() {
	vec3 centre = btTap( 0.0, 0.0 );
	vec3 inner = btTap( - 1.0, - 1.0 ) + btTap( 1.0, - 1.0 ) + btTap( - 1.0, 1.0 ) + btTap( 1.0, 1.0 );
	vec3 cross4 = btTap( - 2.0, 0.0 ) + btTap( 2.0, 0.0 ) + btTap( 0.0, - 2.0 ) + btTap( 0.0, 2.0 );
	vec3 corner = btTap( - 2.0, - 2.0 ) + btTap( 2.0, - 2.0 ) + btTap( - 2.0, 2.0 ) + btTap( 2.0, 2.0 );
	vec3 c = centre * 0.125 + inner * 0.125 + cross4 * 0.0625 + corner * 0.03125;
	// A single very bright pixel would make the whole glare flicker while the camera moves.
	if ( uFirst > 0.5 ) c /= 1.0 + 0.02 * max( c.r, max( c.g, c.b ) );
	gl_FragColor = vec4( c, 1.0 );
}
`;

export const GLARE_UP = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 btTap( float x, float y ) {
	return texture2D( tSource, vUv + vec2( x, y ) * uTexel ).rgb;
}
void main() {
	vec3 c = btTap( 0.0, 0.0 ) * 4.0;
	c += ( btTap( - 1.0, 0.0 ) + btTap( 1.0, 0.0 ) + btTap( 0.0, - 1.0 ) + btTap( 0.0, 1.0 ) ) * 2.0;
	c += btTap( - 1.0, - 1.0 ) + btTap( 1.0, - 1.0 ) + btTap( - 1.0, 1.0 ) + btTap( 1.0, 1.0 );
	gl_FragColor = vec4( c / 16.0, 1.0 );
}
`;

export const COMPOSITE = /* glsl */ `
#include <tonemapping_pars_fragment>
uniform sampler2D tScene;
uniform sampler2D tOcclusion;
uniform sampler2D tGlare;
uniform vec2 uHalf;
uniform vec4 uMix; // share of glare, strength of the occlusion, sharpening, exposure
uniform vec2 uLook; // contrast, saturation
varying vec2 vUv;
${LENS}
float btLuma( vec3 c ) {
	return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
}
// k times the contrast around a middle tone. A straight line would turn everything below 10 of 255 black, and a night has a lot down
// there; the power curve leaves the middle tone with the same slope and ends at zero.
vec3 btContrast( vec3 c, float k ) {
	return mix( 0.45 * pow( c / 0.45, vec3( k ) ), 0.45 + k * ( c - 0.45 ), step( 0.45, c ) );
}
#ifdef BT_AO
float btOcclusion() {
	float z = btDistance( texelFetch( tDepth, clamp( ivec2( vUv * uRes ), ivec2( 0 ), ivec2( uRes ) - 1 ), 0 ).x );
	vec2 g = vUv * uHalf - 0.5;
	ivec2 p = ivec2( floor( g ) );
	vec2 f = fract( g );
	float sum = 0.0;
	float all = 0.0;
	for ( int i = 0; i < 4; i ++ ) {
		ivec2 o = ivec2( i & 1, i >> 1 );
		vec2 s = texelFetch( tOcclusion, clamp( p + o, ivec2( 0 ), ivec2( uHalf ) - 1 ), 0 ).xy;
		float w = ( o.x == 1 ? f.x : 1.0 - f.x ) * ( o.y == 1 ? f.y : 1.0 - f.y ) + 0.01;
		w /= 0.02 + abs( s.y - z ) / z;
		sum += s.x * w;
		all += w;
	}
	return sum / all;
}
#endif
void main() {
	vec4 picture = texture2D( tScene, vUv );
	vec3 c = max( picture.rgb, vec3( 0.0 ) );
	#ifdef BT_SHARPEN
		vec2 t = 1.0 / uRes;
		float m = btLuma( c );
		float a = btLuma( texture2D( tScene, vUv + vec2( t.x, 0.0 ) ).rgb );
		float b = btLuma( texture2D( tScene, vUv - vec2( t.x, 0.0 ) ).rgb );
		float d = btLuma( texture2D( tScene, vUv + vec2( 0.0, t.y ) ).rgb );
		float e = btLuma( texture2D( tScene, vUv - vec2( 0.0, t.y ) ).rgb );
		float lo = min( m, min( min( a, b ), min( d, e ) ) );
		float hi = max( m, max( max( a, b ), max( d, e ) ) );
		float wanted = clamp( m + uMix.z * ( m - 0.25 * ( a + b + d + e ) ), lo, hi );
		c *= ( wanted + 1e-4 ) / ( m + 1e-4 );
	#endif
	#ifdef BT_AO
		c *= 1.0 - uMix.y * clamp( 1.0 - picture.a, 0.0, 1.0 ) * ( 1.0 - btOcclusion() );
	#endif
	#ifdef BT_GLARE
		c = mix( c, texture2D( tGlare, vUv ).rgb / float( BT_GLARE ), uMix.x ); // the pyramid holds the sum of its levels
	#endif
	c = AgXToneMapping( c * uMix.w );
	c = sRGBTransferOETF( vec4( c, 1.0 ) ).rgb;
	c = btContrast( c, uLook.x );
	c = mix( vec3( btLuma( c ) ), c, uLook.y );
	// Breaks up the steps of an 8-bit sky.
	c += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
	gl_FragColor = vec4( c, 1.0 );
}
`;

export function createPost({ renderer }) {
  const scene = new Scene();
  const camera = new Camera();
  const triangle = new BufferGeometry();
  triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  triangle.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const quad = new Mesh(triangle);
  quad.frustumCulled = false;
  scene.add(quad);

  const lens = { tDepth: { value: null }, uLens: { value: new Vector4(1, 1, 0.1, 1000) }, uRes: { value: new Vector2(1, 1) } };
  const pass = (name, fragmentShader, uniforms, extra) =>
    new ShaderMaterial({ name: `bt-${name}`, vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false, ...extra });

  const occlusion = pass('occlusion', OCCLUSION, { ...lens });
  const blur = pass('occlusion-blur', OCCLUSION_BLUR, { tOcclusion: { value: null }, uStep: { value: new Vector2() } });
  const down = pass('glare-down', GLARE_DOWN, { tSource: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } });
  const up = pass('glare-up', GLARE_UP, { tSource: { value: null }, uTexel: { value: new Vector2() } }, { blending: AdditiveBlending, premultipliedAlpha: true, transparent: true });
  const composite = pass('composite', COMPOSITE, {
    ...lens,
    tScene: { value: null },
    tOcclusion: { value: null },
    tGlare: { value: null },
    uHalf: { value: new Vector2(1, 1) },
    uMix: { value: new Vector4(0.035, 0.9, 0.5, 1) },
    uLook: { value: new Vector2(1.1, 1.12) },
  });

  let main = null;
  let occlusionA = null;
  let occlusionB = null;
  let glare = [];
  let settings = { msaa: 0, ao: false, bloom: false };

  const picture = (w, h, format, type, filter = LinearFilter) =>
    new WebGLRenderTarget(w, h, { format, type, minFilter: filter, magFilter: filter, colorSpace: NoColorSpace, depthBuffer: false, generateMipmaps: false });

  function free() {
    main?.depthTexture.dispose();
    main?.dispose();
    occlusionA?.dispose();
    occlusionB?.dispose();
    for (const g of glare) g.dispose();
    main = null;
    occlusionA = null;
    occlusionB = null;
    glare = [];
  }

  /** width, height: of the scene picture. next: { msaa, ao, bloom }. sharpen: the canvas is larger than the picture. */
  function resize(width, height, next, sharpen) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const same = main && main.width === w && main.height === h && next.msaa === settings.msaa && next.ao === settings.ao && next.bloom === settings.bloom;
    if (!same) {
      free();
      settings = { msaa: next.msaa, ao: next.ao, bloom: next.bloom };
      const depth = new DepthTexture(w, h, UnsignedIntType);
      depth.format = DepthFormat;
      depth.minFilter = NearestFilter;
      depth.magFilter = NearestFilter;
      main = new WebGLRenderTarget(w, h, { format: RGBAFormat, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, colorSpace: NoColorSpace, generateMipmaps: false, samples: next.msaa, depthBuffer: true, depthTexture: depth });
      main.texture.name = 'bt-scene';
      const [hw, hh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
      if (next.ao) {
        occlusionA = picture(hw, hh, RGFormat, HalfFloatType, NearestFilter);
        occlusionB = picture(hw, hh, RGFormat, HalfFloatType, NearestFilter);
      }
      if (next.bloom) for (let i = 0, a = hw, b = hh; i < LEVELS; i++, a = Math.max(1, a >> 1), b = Math.max(1, b >> 1)) glare.push(picture(a, b, RGBAFormat, HalfFloatType));
      composite.uniforms.uHalf.value.set(hw, hh);
      lens.tDepth.value = depth;
      lens.uRes.value.set(w, h);
      composite.uniforms.tScene.value = main.texture;
    }
    toggle('BT_AO', next.ao);
    toggle('BT_GLARE', next.bloom, LEVELS);
    toggle('BT_SHARPEN', sharpen);
  }

  function toggle(name, on, value = '') {
    if (on === (name in composite.defines)) return;
    if (on) composite.defines[name] = value;
    else delete composite.defines[name];
    composite.needsUpdate = true;
  }

  function draw(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  }

  function drawOcclusion() {
    draw(occlusion, occlusionA);
    blur.uniforms.tOcclusion.value = occlusionA.texture;
    blur.uniforms.uStep.value.set(1 / occlusionA.width, 0);
    draw(blur, occlusionB);
    blur.uniforms.tOcclusion.value = occlusionB.texture;
    blur.uniforms.uStep.value.set(0, 1 / occlusionA.height);
    draw(blur, occlusionA);
    composite.uniforms.tOcclusion.value = occlusionA.texture;
  }

  function drawGlare() {
    let source = main;
    for (let i = 0; i < glare.length; i++) {
      down.uniforms.tSource.value = source.texture;
      down.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      draw(down, glare[i]);
      source = glare[i];
    }
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = glare.length - 1; i > 0; i--) {
      up.uniforms.tSource.value = glare[i].texture;
      up.uniforms.uTexel.value.set(1 / glare[i].width, 1 / glare[i].height);
      draw(up, glare[i - 1]);
    }
    renderer.autoClear = clear;
    composite.uniforms.tGlare.value = glare[0].texture;
  }

  return {
    resize,

    /** Target of the scene pass. */
    get target() {
      return main;
    },

    /** Draws the finished picture on the canvas. */
    present(view, exposure) {
      const e = view.projectionMatrix.elements;
      lens.uLens.value.set(1 / e[0], 1 / e[5], view.near, view.far);
      composite.uniforms.uMix.value.w = exposure;
      if (settings.ao) drawOcclusion();
      if (settings.bloom) drawGlare();
      draw(composite, null);
    },

    get bytes() {
      if (!main) return 0;
      const area = main.width * main.height;
      let n = area * (8 + 4) * (1 + settings.msaa);
      if (settings.ao) n += (area / 4) * 4 * 2;
      if (settings.bloom) n += (area / 4) * 8 * 1.34;
      return n;
    },

    dispose() {
      free();
      triangle.dispose();
      for (const m of [occlusion, blur, down, up, composite]) m.dispose();
    },
  };
}
