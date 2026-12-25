import * as THREE from './three.js';

// Sunlight with two shadow maps: a sharp one that follows the viewer (about 2 cm a texel) and a wide
// one for the rest of the street, redrawn less often. The second directional light only carries the
// near map; the patched light loop shades with the first light and blends the two maps.
{
  const C = THREE.ShaderChunk, a = C.lights_fragment_begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), b = C.lights_fragment_begin.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  const tap = (i) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`;
  C.lights_fragment_begin = C.lights_fragment_begin.slice(0, a) + `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	getDirectionalLightInfo( directionalLights[ 0 ], directLight );
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
	if ( directLight.visible && receiveShadow ) {
		vec2 qmC = abs( vDirectionalShadowCoord[ 1 ].xy / vDirectionalShadowCoord[ 1 ].w - 0.5 );
		float qmK = smoothstep( 0.42, 0.485, max( qmC.x, qmC.y ) ), qmS = 0.0;
		if ( qmK < 1.0 ) qmS += ( 1.0 - qmK ) * ${tap(1)};
		if ( qmK > 0.0 ) qmS += qmK * ${tap(0)};
		directLight.color *= qmS;
	}
	#elif defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	directLight.color *= ( directLight.visible && receiveShadow ) ? ${tap(0)} : 1.0;
	#endif
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
` + C.lights_fragment_begin.slice(b);
}

export class SunShadow {
  constructor(scene, Q) {
    this.wide = new THREE.DirectionalLight(0xffffff, 3); this.near = new THREE.DirectionalLight(0xffffff, 1e-4);
    for (const l of [this.wide, this.near]) { l.castShadow = true; l.shadow.autoUpdate = false; l.shadow.camera.near = 1; scene.add(l, l.target); }
    this.age = 1e9; this.at = new THREE.Vector3(1e9, 0, 0); this.dir = new THREE.Vector3(); this.setQuality(Q);
  }
  setQuality(Q) {
    this.Q = Q; this.halfWide = Q >= 1 ? 80 : 60; this.halfNear = Q >= 1 ? 19 : 16; this.every = Q >= 1 ? 3 : 5;
    for (const [l, n] of [[this.wide, Q >= 1 ? 2048 : 1024], [this.near, Q >= 1 ? 2048 : 1024]]) if (l.shadow.mapSize.x !== n) { l.shadow.mapSize.set(n, n); l.shadow.map?.dispose(); l.shadow.map = null; }
    this.age = 1e9; this.nearHalf = 0; this.wideHalf = 0;
  }
  // Centre a light's shadow box on a point, in whole texels so edges do not crawl.
  _place(l, x, y, z, half, dir, depth) {
    const c = l.shadow.camera, n = l.shadow.mapSize.x; if (c.right !== half || c.far !== depth) { c.left = c.bottom = -half; c.right = c.top = half; c.far = depth; c.updateProjectionMatrix(); }
    const X = this._x || (this._x = new THREE.Vector3()), Y = this._y || (this._y = new THREE.Vector3()), P = this._p || (this._p = new THREE.Vector3()); X.set(0, 1, 0).cross(dir).normalize(); Y.crossVectors(dir, X); P.set(x, y, z);
    const t = 2 * half / n, u = P.dot(X), v = P.dot(Y); P.addScaledVector(X, Math.round(u / t) * t - u).addScaledVector(Y, Math.round(v / t) * t - v);
    l.target.position.copy(P); l.position.copy(P).addScaledVector(dir, depth * 0.55); l.target.updateMatrixWorld(); l.updateMatrixWorld();
    l.shadow.normalBias = 0.35 * t + 0.008; l.shadow.bias = -0.00004 - 0.02 * t / depth; l.shadow.needsUpdate = true;
  }
  // focus: the point on the ground the viewer stands over; ahead: view direction; alt: height above ground
  update(focus, ahead, alt, dir) {
    const wide = Math.min(650, this.halfWide + alt * 1.7), k = Math.min(wide * 0.6, alt * 1.2 + 22), moved = Math.hypot(focus.x - this.at.x, focus.z - this.at.z) > wide * 0.08, step = Math.abs(wide - this.wideHalf) > wide * 0.08;
    if (step) this.wideHalf = wide;
    if (++this.age >= this.every || moved || step || this.dir.dot(dir) < 0.99996) { this.age = 0; this.at.copy(focus); this.dir.copy(dir); this._place(this.wide, focus.x + ahead.x * k, focus.y, focus.z + ahead.z * k, this.wideHalf, dir, 420 + alt * 3); }
    const near = Math.min(120, this.halfNear * (1 + alt / 14)); if (Math.abs(near - this.nearHalf) > near * 0.1) this.nearHalf = near;
    const n = this.nearHalf * 0.72; this._place(this.near, focus.x + ahead.x * n, focus.y, focus.z + ahead.z * n, this.nearHalf, dir, 160 + alt * 3);
  }
}
