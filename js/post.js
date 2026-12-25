import * as THREE from './three.js';

// HDR post chain. The scene renders once into a half-float target with its
// depth; then screen-space ambient occlusion at two scales, a mip-chain bloom,
// sun shafts from the sky behind silhouettes, colour grading, filmic tone
// mapping, vignette and grain. Falls back to a direct render without
// float colour buffers or on the light preset.
const FS_TRI = new THREE.BufferGeometry();
FS_TRI.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const VS = `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function pass(fragmentShader, uniforms, toneMapped = false) {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped });
  const mesh = new THREE.Mesh(FS_TRI, material); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  return { material, scene, uniforms };
}
const rt = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });

// 13-tap downsample (Jimenez 2014); the first level also thresholds and uses
// a Karis average so single bright pixels (sun glints) do not flicker.
const DOWN = `
uniform sampler2D src; uniform vec2 texel; uniform float first, threshold, knee;
varying vec2 vUv;
vec3 pre(vec3 c){
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, br - threshold) / max(br, 1e-4);
  return c * w;
}
vec3 tap(vec2 uv){ vec3 c = texture2D(src, uv).rgb; return all(lessThan(abs(c), vec3(3000.0))) ? c : vec3(0.15); }
float karis(vec3 c){ return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main(){
  vec2 t = texel;
  vec3 a = tap( vUv + t * vec2(-2.0, 2.0)), b = tap( vUv + t * vec2(0.0, 2.0)), c = tap( vUv + t * vec2(2.0, 2.0));
  vec3 d = tap( vUv + t * vec2(-2.0, 0.0)), e = tap( vUv), f = tap( vUv + t * vec2(2.0, 0.0));
  vec3 g = tap( vUv + t * vec2(-2.0, -2.0)), h = tap( vUv + t * vec2(0.0, -2.0)), i = tap( vUv + t * vec2(2.0, -2.0));
  vec3 j = tap( vUv + t * vec2(-1.0, 1.0)), k = tap( vUv + t * vec2(1.0, 1.0));
  vec3 l = tap( vUv + t * vec2(-1.0, -1.0)), m = tap( vUv + t * vec2(1.0, -1.0));
  vec3 col;
  if (first > 0.5) {
    vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (d + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
    g0 = pre(min(g0, vec3(60.0))); g1 = pre(min(g1, vec3(60.0))); g2 = pre(min(g2, vec3(60.0))); g3 = pre(min(g3, vec3(60.0))); g4 = pre(min(g4, vec3(60.0)));
    float w0 = karis(g0), w1 = karis(g1), w2 = karis(g2), w3 = karis(g3), w4 = karis(g4);
    col = (g0 * w0 * 0.125 + g1 * w1 * 0.125 + g2 * w2 * 0.125 + g3 * w3 * 0.125 + g4 * w4 * 0.5) / (w0 * 0.125 + w1 * 0.125 + w2 * 0.125 + w3 * 0.125 + w4 * 0.5);
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(col, 1.0);
}`;
// tent upsample of the coarser level added to this level
const UP = `
uniform sampler2D src, base; uniform vec2 texel; uniform float radius;
varying vec2 vUv;
void main(){
  vec2 t = texel * radius;
  vec3 s = texture2D(src, vUv).rgb * 4.0;
  s += (texture2D(src, vUv + vec2(t.x, 0.0)).rgb + texture2D(src, vUv - vec2(t.x, 0.0)).rgb + texture2D(src, vUv + vec2(0.0, t.y)).rgb + texture2D(src, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  s += texture2D(src, vUv + t).rgb + texture2D(src, vUv - t).rgb + texture2D(src, vUv + vec2(t.x, -t.y)).rgb + texture2D(src, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(texture2D(base, vUv).rgb + s / 16.0, 1.0);
}`;
// sky seen past silhouettes near the sun, the source for the shafts
const RAY_MASK = `
uniform sampler2D colorMap, depthMap; uniform vec2 sunUV; uniform float aspect;
varying vec2 vUv;
void main(){
  float d = texture2D(depthMap, vUv).x;
  vec3 c = texture2D(colorMap, vUv).rgb;
  vec2 o = (vUv - sunUV) * vec2(aspect, 1.0);
  float fall = exp(-dot(o, o) * 9.0);
  float sky = step(0.99999, d);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(vec3(sky * fall * min(l, 3.0)), 1.0);
}`;
const RAY_BLUR = `
uniform sampler2D src; uniform vec2 sunUV; uniform float decay, density, jitter;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  const int N = 40;
  vec2 delta = (vUv - sunUV) * density / float(N);
  vec2 p = vUv - delta * hash(vUv * 917.0 + jitter);
  float w = 1.0, acc = 0.0, norm = 0.0;
  for (int i = 0; i < N; i++) { acc += texture2D(src, p).r * w; norm += w; w *= decay; p -= delta; }
  gl_FragColor = vec4(vec3(acc / norm), 1.0);
}`;
const FINAL = `
uniform sampler2D colorMap, depthMap, bloomMap, raysMap;
uniform vec2 projectionScale, nearFar, resolution;
uniform float sharpen, bloomStrength, raysStrength, aoStrength, aoOn, vignette, grain, time, saturation, contrast;
uniform vec3 raysColor, shadowTint, highTint;
varying vec2 vUv;
vec3 viewPosition(vec2 uv){
  float depth = texture2D(depthMap, uv).x;
  float eye = nearFar.x * nearFar.y / (nearFar.y - depth * (nearFar.y - nearFar.x));
  return vec3((uv * 2.0 - 1.0) / projectionScale, -1.0) * eye;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 tap(vec2 uv){ vec3 c = texture2D(colorMap, uv).rgb; return all(lessThan(abs(c), vec3(3000.0))) ? c : vec3(0.15); }
vec3 squash(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); }
void main(){
  vec3 color = tap( vUv);
  { // contrast-limited sharpening: brings back the texture detail that filtering and scaling soften
    vec2 px = 1.0 / vec2(textureSize(colorMap, 0)); vec3 c = squash(color);
    vec3 a = squash(tap( vUv + vec2(px.x, 0.0))), b = squash(tap( vUv - vec2(px.x, 0.0))), d = squash(tap( vUv + vec2(0.0, px.y))), e = squash(tap( vUv - vec2(0.0, px.y)));
    vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
    c = clamp(c + (c - 0.25 * (a + b + d + e)) * sharpen, lo * 0.97, min(hi * 1.03, 0.985)); color = c / (1.0 - max(c.r, max(c.g, c.b)));
  }
  if (aoOn > 0.5) {
    vec3 p = viewPosition(vUv);
    if (p.z > -60.0) {
      vec3 n = cross(dFdx(p), dFdy(p)); n *= inversesqrt(max(dot(n, n), 1e-12));
      vec2 scale = projectionScale / max(-2.0 * p.z, 0.01);
      float rot = hash(gl_FragCoord.xy) * 6.2831;
      float bias = 0.012 - 0.00045 * p.z;
      // contact scale: crevices, feet, the bases of posts and goods
      float occ = 0.0;
      for (int i = 0; i < 10; i++) {
        float s = (float(i) + 0.5) / 10.0; float a = float(i) * 2.39996 + rot;
        vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * scale * (0.07 + 0.72 * s), 0.0, 1.0);
        vec3 dl = viewPosition(uv) - p; float len = length(dl);
        occ += max(dot(n, dl) - bias, 0.0) / max(0.03, len) * (1.0 - smoothstep(0.18, 0.92, len));
      }
      // room scale: under the eaves, inside open shop fronts, corners between houses
      float occ2 = 0.0;
      for (int i = 0; i < 8; i++) {
        float s = (float(i) + 0.5) / 8.0; float a = float(i) * 2.39996 + rot + 1.3;
        vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * scale * (0.9 + 2.6 * s), 0.0, 1.0);
        vec3 dl = viewPosition(uv) - p; float len = length(dl);
        occ2 += max(dot(n, dl) - bias * 3.0, 0.0) / max(0.3, len) * (1.0 - smoothstep(1.2, 3.8, len));
      }
      // the room-scale term fades out sooner: at range it mostly finds foliage, not eaves
      float ao = (1.0 - min(occ * 0.14, 0.32)) * (1.0 - min(occ2 * 0.075, 0.24) * (1.0 - smoothstep(14.0, 32.0, -p.z)));
      color *= mix(1.0, ao, aoStrength * (1.0 - smoothstep(30.0, 60.0, -p.z)));
    }
  }
  color += texture2D(bloomMap, vUv).rgb * bloomStrength;
  color += texture2D(raysMap, vUv).r * raysColor * raysStrength;
  // grade in scene-linear light: cool shadows, warm highlights, gentle saturation and contrast
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color *= mix(shadowTint, highTint, smoothstep(0.02, 0.9, l));
  l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(mix(vec3(l), color, saturation), 0.0);
  color = 0.18 * pow(max(color, 1e-5) / 0.18, vec3(contrast));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec2 vc = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  gl_FragColor.rgb *= 1.0 - vignette * smoothstep(0.35, 1.05, length(vc));
  gl_FragColor.rgb += (hash(vUv * resolution + fract(time * 7.13) * 91.0) - 0.5) * grain;
}`;

export class Post {
  constructor(renderer) {
    this.available = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    this.target = null; this.size = new THREE.Vector2(); this.levels = [];
    this.sunDir = new THREE.Vector3(0, 1, 0); this.sunColor = new THREE.Color(1, 0.9, 0.75); this.sunStrength = 1; this.time = 0;
    this.grade = { shadowTint: new THREE.Color(0.94, 0.98, 1.06), highTint: new THREE.Color(1.05, 1.0, 0.93), saturation: 1.06, contrast: 1.08 };
    this.down = pass(DOWN, { src: { value: null }, texel: { value: new THREE.Vector2() }, first: { value: 0 }, threshold: { value: 1.1 }, knee: { value: 0.7 } });
    this.up = pass(UP, { src: { value: null }, base: { value: null }, texel: { value: new THREE.Vector2() }, radius: { value: 1.0 } });
    this.mask = pass(RAY_MASK, { colorMap: { value: null }, depthMap: { value: null }, sunUV: { value: new THREE.Vector2() }, aspect: { value: 1 } });
    this.blur = pass(RAY_BLUR, { src: { value: null }, sunUV: { value: new THREE.Vector2() }, decay: { value: 0.965 }, density: { value: 0.85 }, jitter: { value: 0 } });
    this.final = pass(FINAL, {
      colorMap: { value: null }, depthMap: { value: null }, bloomMap: { value: null }, raysMap: { value: null },
      projectionScale: { value: new THREE.Vector2() }, nearFar: { value: new THREE.Vector2() }, resolution: { value: new THREE.Vector2(1, 1) },
      sharpen: { value: 0.55 }, bloomStrength: { value: 0.05 }, raysStrength: { value: 0 }, raysColor: { value: new THREE.Color() }, aoStrength: { value: 1 }, aoOn: { value: 1 },
      vignette: { value: 0.17 }, grain: { value: 0.012 }, time: { value: 0 },
      saturation: { value: 1.06 }, contrast: { value: 1.08 }, shadowTint: { value: new THREE.Color() }, highTint: { value: new THREE.Color() },
    }, true);
    this.camera = new THREE.Camera();
    this._v = new THREE.Vector3();
  }
  resize(renderer, enabled) {
    if (!this.available || !enabled) { this.dispose(); return; }
    renderer.getDrawingBufferSize(this.size);
    const W = this.size.x, H = this.size.y;
    if (!this.target) {
      const depth = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
      this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthTexture: depth, samples: Math.min(4, renderer.capabilities.maxSamples) });
    } else this.target.setSize(W, H);
    for (const l of this.levels) { l.down.dispose(); l.up.dispose(); }
    this.levels = [];
    let w = W, h = H;
    for (let i = 0; i < 6; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); this.levels.push({ down: rt(w, h), up: rt(w, h), w, h }); }
    if (this.rayA) { this.rayA.dispose(); this.rayB.dispose(); }
    this.rayA = rt(Math.max(2, W >> 2), Math.max(2, H >> 2)); this.rayB = rt(Math.max(2, W >> 2), Math.max(2, H >> 2));
    this.final.uniforms.resolution.value.set(W, H);
  }
  dispose() {
    if (this.target) { this.target.depthTexture.dispose(); this.target.dispose(); this.target = null; }
    for (const l of this.levels) { l.down.dispose(); l.up.dispose(); }
    this.levels = [];
    if (this.rayA) { this.rayA.dispose(); this.rayB.dispose(); this.rayA = this.rayB = null; }
  }
  // sun direction, colour and how much its light should show (0 at night)
  setSun(dir, color, strength) { this.sunDir.copy(dir); this.sunColor.copy(color); this.sunStrength = strength; }
  _draw(renderer, p, target) { renderer.setRenderTarget(target); renderer.render(p.scene, this.camera); }
  render(renderer, scene, camera, dt = 0.016) {
    if (!this.target) { renderer.render(scene, camera); return; }
    this.time += dt;
    const projection = camera.projectionMatrix.elements;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    const color = this.target.texture, depth = this.target.depthTexture;
    // bloom: threshold + downsample chain, then tent upsample back up
    const D = this.down.uniforms;
    let src = color, sw = this.size.x, sh = this.size.y;
    this.levels.forEach((l, i) => {
      D.src.value = src; D.texel.value.set(1 / sw, 1 / sh); D.first.value = i === 0 ? 1 : 0;
      this._draw(renderer, this.down, l.down); src = l.down.texture; sw = l.w; sh = l.h;
    });
    const U = this.up.uniforms; let up = this.levels[this.levels.length - 1].down.texture;
    for (let i = this.levels.length - 2; i >= 0; i--) {
      const l = this.levels[i], c = this.levels[i + 1];
      U.src.value = up; U.base.value = l.down.texture; U.texel.value.set(1 / c.w, 1 / c.h);
      this._draw(renderer, this.up, l.up); up = l.up.texture;
    }
    // sun shafts, only while the sun is up and in front of the camera
    const F = this.final.uniforms;
    const v = this._v.copy(this.sunDir).multiplyScalar(1000).add(camera.position).project(camera);
    const facing = this._v.copy(this.sunDir).dot(camera.getWorldDirection(new THREE.Vector3()));
    const onScreen = facing > 0 && Math.abs(v.x) < 2.2 && Math.abs(v.y) < 2.2;
    let rays = 0;
    if (onScreen && this.sunStrength > 0.02) {
      const sun = new THREE.Vector2(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
      const M = this.mask.uniforms; M.colorMap.value = color; M.depthMap.value = depth; M.sunUV.value.copy(sun); M.aspect.value = this.size.x / this.size.y;
      this._draw(renderer, this.mask, this.rayA);
      const B = this.blur.uniforms; B.src.value = this.rayA.texture; B.sunUV.value.copy(sun); B.density.value = 0.9; B.jitter.value = (this.time * 13.7) % 1;
      this._draw(renderer, this.blur, this.rayB);
      B.src.value = this.rayB.texture; B.density.value = 0.32; B.jitter.value = (this.time * 7.9 + 0.5) % 1;
      this._draw(renderer, this.blur, this.rayA);
      rays = this.sunStrength * Math.min(1, facing * 1.6) * (1 - Math.max(0, Math.max(Math.abs(v.x), Math.abs(v.y)) - 1) / 1.2);
    }
    F.colorMap.value = color; F.depthMap.value = depth; F.bloomMap.value = up; F.raysMap.value = this.rayA.texture;
    F.raysStrength.value = rays * 0.55; F.raysColor.value.copy(this.sunColor);
    F.projectionScale.value.set(projection[0], projection[5]); F.nearFar.value.set(camera.near, camera.far);
    F.time.value = this.time;
    const G = this.grade; F.shadowTint.value.copy(G.shadowTint); F.highTint.value.copy(G.highTint); F.saturation.value = G.saturation; F.contrast.value = G.contrast;
    renderer.setRenderTarget(null);
    renderer.render(this.final.scene, this.camera);
  }
}
