import * as THREE from './three.js';
import { smoothstep } from './util.js';

// Willow catkins (柳絮) drifting on the spring air around the camera. A box of
// points wraps with the camera so the air is always full but never ends.
// Lit by the sun from behind (they glow when backlit) and by the sky.
export class Motes {
  constructor(scene, Q) {
    const N = Q >= 1 ? 650 : 220, BOX = 34;
    const seed = new Float32Array(N * 4);
    for (let i = 0; i < N * 4; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4));
    this.uniforms = {
      time: { value: 0 }, box: { value: BOX }, origin: { value: new THREE.Vector3() }, wind: { value: new THREE.Vector2(0.55, 0.22) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, skyCol: { value: new THREE.Color() }, amount: { value: 0 },
      pxScale: { value: 500 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: `
        attribute vec4 seed;
        uniform float time, box, amount, pxScale; uniform vec3 origin; uniform vec2 wind;
        varying float vA; varying vec3 vView;
        void main() {
          // each tuft drifts downwind, bobbing and slowly sinking
          vec3 drift = vec3(wind.x, -0.035 - 0.03 * seed.w, wind.y) * time * (0.6 + 0.8 * seed.w);
          drift += vec3(sin(time * 0.7 + seed.x * 40.0), 0.6 * sin(time * 0.9 + seed.y * 30.0), cos(time * 0.6 + seed.z * 50.0)) * 0.6;
          vec3 p = mod(seed.xyz * box + drift - origin + box * 0.5, box) - box * 0.5 + origin;
          p.y = origin.y + mod(seed.y * 9.0 + drift.y + 50.0, 9.0) - 2.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp((0.022 + 0.018 * seed.z) * pxScale / max(d, 0.3), 0.0, 14.0);
          vA = amount * smoothstep(box * 0.5, box * 0.25, length(p.xz - origin.xz)) * smoothstep(0.4, 1.4, d) * (0.45 + 0.55 * seed.x);
          vView = normalize(p - cameraPosition);
        }`,
      fragmentShader: `
        uniform vec3 sunDir, sunCol, skyCol;
        varying float vA; varying vec3 vView;
        void main() {
          vec2 c = gl_PointCoord - 0.5; float r = length(c);
          float a = smoothstep(0.5, 0.08, r) * vA;
          if (a < 0.004) discard;
          float back = pow(max(dot(vView, sunDir), 0.0), 6.0);
          vec3 col = skyCol * 0.9 + sunCol * (0.35 + 2.2 * back);
          gl_FragColor = vec4(col, a * 0.8);
        }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 5; this.points.layers.set(1);
    scene.add(this.points);
  }
  update(t, camera, D, height) {
    const u = this.uniforms; u.time.value = t;
    u.origin.value.set(camera.position.x, camera.position.y, camera.position.z);
    u.sunDir.value.copy(D.sun); u.sunCol.value.copy(D.lightCol).multiplyScalar(D.lightI / 3);
    u.skyCol.value.copy(D.hemiSky).multiplyScalar(D.hemiI * 1.2);
    // daytime only, and only near the ground among the willows
    const alt = Math.max(0, height);
    u.amount.value = D.day * (1 - D.night) * smoothstep(5.5, 8, D.hours) * (1 - smoothstep(17.5, 19, D.hours)) * (1 - smoothstep(12, 40, alt));
    u.pxScale.value = camera.projectionMatrix.elements[5] * (window.innerHeight * Math.min(devicePixelRatio, 1.5)) / 2;
    this.points.visible = u.amount.value > 0.01;
  }
}
