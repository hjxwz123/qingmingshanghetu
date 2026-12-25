import * as THREE from './three.js';
import { lerp } from './util.js';

// Aerial perspective for every fogged material: exponential height haze that
// thins with altitude, a near zone of clear air, a forward-scattering glow
// toward the sun, and a far colour that matches the sky's horizon. Replaces
// three's fog chunks so the planar water reflection is hazed the same way.
export const ATMO = {
  uAtmoSun: { value: new THREE.Vector3(0.6, 0.5, 0.3).normalize() },
  uAtmoSunCol: { value: new THREE.Color(0, 0, 0) },
  uAtmoFar: { value: new THREE.Color(0.68, 0.74, 0.76) },
  // x: height falloff (1/m)  y: haze base height (m)  z: uniform (blue) density  w: clear-air distance (m)
  uAtmoP: { value: new THREE.Vector4(1 / 42, 0, 0.0005, 45) },
};

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorld;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorld = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorld;
	uniform vec3 uAtmoSun, uAtmoSunCol, uAtmoFar;
	uniform vec4 uAtmoP;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
{
	vec3 fRay = vFogWorld - cameraPosition;
	float fD = length( fRay );
	vec3 fDir = fRay / max( fD, 1e-3 );
	#ifdef FOG_EXP2
		// optical depth through haze whose density falls off exponentially with height
		float fDe = fD * fD / ( fD + uAtmoP.w );
		float fk = uAtmoP.x;
		float fh = clamp( cameraPosition.y - uAtmoP.y, -20.0, 2000.0 );
		float fkd = fk * fRay.y;
		float fShape = abs( fkd ) > 1e-3 ? ( 1.0 - exp( - fkd ) ) / fkd : 1.0 - 0.5 * fkd;
		float fOd = fogDensity * fDe * exp( - fk * fh ) * fShape + uAtmoP.z * fDe / ( 1.0 + max( fh, 0.0 ) / 140.0 );
		float fogFactor = 1.0 - exp( - fOd );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	float fMu = dot( fDir, uAtmoSun );
	float fG = 0.62;
	float fHG = ( 1.0 - fG * fG ) / pow( max( 1.0 + fG * fG - 2.0 * fG * fMu, 1e-4 ), 1.5 ) * 0.0796;
	vec3 fFar = dot( uAtmoFar, vec3( 1.0 ) ) > 0.0 ? uAtmoFar : fogColor;
	vec3 fHaze = mix( fogColor * 0.88, fFar, smoothstep( 40.0, 520.0, fD ) ) + uAtmoSunCol * ( fHG + 0.04 * max( fMu, 0.0 ) );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fHaze, fogFactor );
}
#endif`;

// Every material gets the shared atmosphere uniforms when it compiles. The
// hook wraps whatever onBeforeCompile a material sets, so existing shader
// patches keep working; the program cache key still follows that patch.
const proto = THREE.Material.prototype;
const hook = function (shader, renderer) {
  const own = this.__qmHook;
  if (own && own !== hook && !this.__qmIn) { this.__qmIn = true; try { own.call(this, shader, renderer); } finally { this.__qmIn = false; } }
  for (const k in ATMO) shader.uniforms[k] = ATMO[k];
};
Object.defineProperty(proto, 'onBeforeCompile', { configurable: true, get() { return hook; }, set(f) { this.__qmHook = f; } });
proto.customProgramCacheKey = function () { const f = this.__qmHook; return f ? f.toString() : ''; };

// Keep the haze in step with the clock: D is the DayNight state. Returns the ground-level density.
export function updateAtmosphere(D, light = false) {
  const u = ATMO;
  u.uAtmoSun.value.copy(D.light);
  // forward scattering is strongest in low, warm light and nearly gone at night
  const k = (D.lightI / 3.3) * (0.2 + 0.75 * D.gold + 0.5 * D.mist) * (1 - 0.85 * D.night);
  u.uAtmoSunCol.value.copy(D.lightCol).multiplyScalar(k);
  u.uAtmoFar.value.copy(D.horizon);
  // clear air; the sunrise mist lies within a few metres of the river and fields
  u.uAtmoP.value.set(1 / lerp(90, 11, Math.min(1, D.mist * 1.6)), 0, 0.00012 + 0.0002 * D.mist + 0.0001 * D.gold, lerp(60, 22, D.mist));
  return 0.00016 + 0.0052 * D.mist + 0.00022 * D.gold + (light ? 0.0003 : 0);
}
