import * as THREE from './three.js';

// Sky dome for any hour: horizon haze, zenith, sun glow, dusk afterglow, moon, stars and slow procedural clouds.
export function makeSky(sunDir) {
  const uniforms = {
    sunDir: { value: sunDir.clone() }, time: { value: 0 },
    zenith: { value: new THREE.Color(0.17, 0.31, 0.58) }, horizon: { value: new THREE.Color(0.66, 0.7, 0.72) }, ground: { value: new THREE.Color(0.55, 0.52, 0.46) },
    moonDir: { value: new THREE.Vector3(-0.5, 0.4, 0.3).normalize() }, night: { value: 0 }, dusk: { value: 0 }, noStars: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
uniform vec3 sunDir; uniform float time; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground;
uniform vec3 moonDir; uniform float night; uniform float dusk; uniform float noStars;
varying vec3 vDir;
#include <common>
float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float h31(vec3 p){ return fract(sin(dot(p, vec3(41.3, 289.1, 117.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, ground, smoothstep(0.0, -0.2, h));
  float sd = max(dot(d, sunDir), 0.0); float sunUp = smoothstep(-0.12, 0.02, sunDir.y);
  // sun glow, warmer and wider near the horizon (dusk / dawn afterglow toward the sun's azimuth)
  vec3 glowC = mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.5, 0.25), dusk);
  col += glowC * (pow(sd, 5.0) * (0.32 + 0.5 * dusk) + pow(sd, 48.0) * 0.7) * sunUp;
  float az = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
  col += vec3(0.9, 0.42, 0.2) * dusk * pow(az, 3.0) * exp(-max(h, 0.0) * 7.0) * 0.55 * smoothstep(-0.25, 0.0, sunDir.y);
  col = mix(col, horizon * 1.06, exp(-abs(h) * 10.0) * 0.45);
  // stars and moon
  if (h > 0.0 && night > 0.01 && noStars < 0.5) {
    vec3 sp = d * 300.0; vec3 cell = floor(sp); float r = h31(cell);
    if (r > 0.985) { vec3 c = cell + 0.5 + (vec3(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5) * 0.6; float dd = length(sp - c); float tw = 0.75 + 0.25 * sin(time * (1.5 + r * 4.0) + r * 60.0);
      col += vec3(0.85, 0.9, 1.0) * smoothstep(0.42, 0.0, dd) * (r - 0.985) * 70.0 * tw * night * smoothstep(0.0, 0.25, h); }
    // the Milky Way: a faint band
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.55, -0.78))) * 3.2, 2.0)); col += vec3(0.05, 0.055, 0.07) * band * fbm(d.xz * 9.0 / (h + 0.3)) * night;
  }
  float md = max(dot(d, moonDir), 0.0);
  if (moonDir.y > -0.05) {
    float disc = smoothstep(0.99975, 0.99985, md);
    vec3 mcol = vec3(0.95, 0.93, 0.85) * (0.9 + 0.1 * vn(d.xy * 900.0));
    col = mix(col, mcol * (1.0 + night * 2.0), disc * (0.25 + 0.75 * night));
    col += vec3(0.4, 0.45, 0.6) * pow(md, 300.0) * 0.6 * night + vec3(0.25, 0.3, 0.42) * pow(md, 12.0) * 0.12 * night;
  }
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 0.9 + vec2(time * 0.003, time * 0.001);
    float c = fbm(uv * 1.4); c = smoothstep(0.5, 0.9, c) * smoothstep(0.0, 0.3, h);
    vec3 cc = mix(vec3(0.82, 0.83, 0.85), vec3(1.05, 1.0, 0.94), sd * 0.6 + 0.3);
    cc = mix(cc, vec3(1.0, 0.6, 0.4), dusk * 0.6 * sunUp);
    cc = mix(cc, vec3(0.05, 0.06, 0.09) + vec3(0.1, 0.11, 0.14) * pow(md, 6.0), night);
    col = mix(col, cc, c * 0.6);
  }
  col += vec3(1.0, 0.95, 0.85) * smoothstep(0.99955, 0.9998, sd) * 25.0 * sunUp;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, uniforms };
}
