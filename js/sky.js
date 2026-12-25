import * as THREE from './three.js';
import { RNG, lerp, clamp, smoothstep } from './util.js';

// A clear spring sky. Air: Rayleigh, aerosol and ozone scattering integrated on the CPU into a small
// table (two colours per direction, phase functions applied in the shader), which also gives the
// fog, ambient and water their colours. Clouds: ray-marched cumulus kept in a panorama that is
// redrawn a strip at a time, so the dome, its reflection and the light probe share one cheap lookup.

// ---------------------------------------------------------------- air
const R0 = 6360, R1 = 6460; // km
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], MIE = 1.7e-3, OZONE = [0.65e-3, 1.881e-3, 0.085e-3]; // per km
const GAIN = 11.5; // sunlight above the air, in scene units: chosen for the brightness of the sky beside sunlit walls
const TN = 48, TM = 24, trans = new Float32Array(TN * TM * 3);
const dens = (h) => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
const topOf = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + R1 * R1));
for (let j = 0; j < TM; j++) for (let i = 0; i < TN; i++) {
  // transmittance from height h toward the cosine mu; both axes are denser near the ground and the horizon
  const h = 100 * (j / (TM - 1)) ** 2, s = i / (TN - 1) * 2 - 1, mu = Math.sign(s) * s * s, r = R0 + h, L = topOf(r, mu), n = 40; const od = [0, 0, 0]; let hit = false;
  for (let k = 0; k < n; k++) { const t = L * ((k + 0.5) / n) ** 2, dt = L * (((k + 1) / n) ** 2 - (k / n) ** 2), hh = Math.sqrt(r * r + t * t + 2 * r * mu * t) - R0; if (hh < 0) hit = true; const d = dens(Math.max(hh, 0)); for (let c = 0; c < 3; c++) od[c] += dt * (RAY[c] * d[0] + MIE * 1.11 * d[1] + OZONE[c] * d[2]); }
  for (let c = 0; c < 3; c++) trans[(j * TN + i) * 3 + c] = hit ? 0 : Math.exp(-od[c]);
}
function sunThrough(h, mu, out) {
  const x = clamp((Math.sign(mu) * Math.sqrt(Math.abs(mu)) + 1) / 2, 0, 1) * (TN - 1), y = clamp(Math.sqrt(Math.max(h, 0) / 100), 0, 1) * (TM - 1);
  const i = Math.min(TN - 2, x | 0), j = Math.min(TM - 2, y | 0), u = x - i, v = y - j;
  for (let c = 0; c < 3; c++) { const a = (j * TN + i) * 3 + c, b = a + TN * 3; out[c] = lerp(lerp(trans[a], trans[a + 3], u), lerp(trans[b], trans[b + 3], u), v); }
  return out;
}
const _t = [0, 0, 0];
// In-scattered light toward (sin elevation, azimuth from the sun): [rayleigh rgb, aerosol rgb], phases not yet applied.
function scatter(up, az, sunY, out) {
  const n = 22, cosE = Math.sqrt(Math.max(0, 1 - up * up)), sunH = Math.sqrt(Math.max(0, 1 - sunY * sunY)), nu = cosE * Math.cos(az) * sunH + up * sunY;
  const r = R0 + 0.05, L = Math.min(topOf(r, up), 420), od = [0, 0, 0]; out.fill(0);
  for (let k = 0; k < n; k++) {
    const t = L * ((k + 0.5) / n) ** 2, dt = L * (((k + 1) / n) ** 2 - (k / n) ** 2), rr = Math.sqrt(r * r + t * t + 2 * r * up * t), h = Math.max(0, rr - R0), d = dens(h), muS = (r * sunY + t * nu) / rr;
    sunThrough(h, muS, _t); const lit = [_t[0], _t[1], _t[2]]; sunThrough(h + 9, Math.min(1, muS + 0.12), _t); // light that has already bounced arrives from higher air
    for (let c = 0; c < 3; c++) {
      const ext = RAY[c] * d[0] + MIE * 1.11 * d[1] + OZONE[c] * d[2], T = Math.exp(-od[c] - ext * dt * 0.5), again = _t[c] * 0.5;
      out[c] += T * dt * (RAY[c] * d[0] * (lit[c] + again) + MIE * d[1] * again * 0.8); out[3 + c] += T * dt * MIE * d[1] * lit[c]; od[c] += ext * dt;
    }
  }
  // dust in the lowest air warms the horizon while the sun is low
  const warm = smoothstep(0.34, 0.04, sunY) * smoothstep(-0.16, -0.02, sunY) * Math.exp(-up * 4.5) * (0.62 + 0.38 * Math.cos(az)), W = [1 + 0.75 * warm, 1 - 0.1 * warm, 1 - 0.48 * warm];
  for (let c = 0; c < 6; c++) out[c] *= GAIN * W[c % 3];
  return out;
}
const phaseR = (m) => 0.0597 * (1 + m * m), phaseM = (m, g = 0.76) => 0.1194 * (1 - g * g) * (1 + m * m) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * m, 1.5));
// the eye compresses the bright band above the horizon; the dome shader does the same
const film = (out) => { const f = (c) => c * 1.2 / (1 + c * 0.9); out.setRGB(f(out.r), f(out.g), f(out.b)); const l = out.r * 0.2126 + out.g * 0.7152 + out.b * 0.0722, k = 1.28; return out.setRGB(Math.max(0, l + (out.r - l) * k), Math.max(0, l + (out.g - l) * k), l + (out.b - l) * k); };
const _o = new Float32Array(6);
// Colour of the clear sky in a direction, for fog, ambient light and water.
export function skyColor(dir, sun, out) {
  const az = Math.atan2(dir.x * sun.z - dir.z * sun.x, dir.x * sun.x + dir.z * sun.z), up = Math.max(dir.y, 0.004); scatter(up, az, sun.y, _o);
  const m = clamp(dir.dot(sun), -1, 1), a = phaseR(m), b = phaseM(m); return film(out.setRGB(_o[0] * a + _o[3] * b, _o[1] * a + _o[4] * b, _o[2] * a + _o[5] * b));
}
// Sunlight after its way through the air, white at 1.
export function sunTint(sunY, out) { sunThrough(0.05, sunY, _t); return out.setRGB(_t[0], _t[1], _t[2]); }

const LW = 48, LH = 40;
export class SkyTable {
  constructor() {
    this.data = new Uint16Array(LW * LH * 2 * 4); this.tex = new THREE.DataTexture(this.data, LW, LH * 2, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter; this.row = LH; this.sunY = 9; this.next = 9;
  }
  _fill(j) {
    const f = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < LW; i++) { scatter(Math.max(0.0015, (j / (LH - 1)) ** 2), i / (LW - 1) * Math.PI, this.next, _o); for (let p = 0; p < 2; p++) { const k = ((j + p * LH) * LW + i) * 4; for (let c = 0; c < 3; c++) this.data[k + c] = f(_o[p * 3 + c]); this.data[k + 3] = 15360; } }
  }
  // Rebuild when the sun has moved; a few rows a frame unless told to finish now.
  update(sunY, now = false) {
    if (this.row >= LH && Math.abs(sunY - this.sunY) > 0.003) { this.next = sunY; this.row = 0; }
    if (this.row >= LH) return;
    const n = now ? LH : 4; for (let k = 0; k < n && this.row < LH; k++) this._fill(this.row++);
    if (this.row >= LH) { this.sunY = this.next; this.tex.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- noise
// Tileable 2D field: cloud groups, high wisps, and the river mist.
let field2;
export function cloudMap() {
  if (field2) return field2;
  const size = 512, seed = new RNG(714), lattice = Float32Array.from({ length: 128 * 128 }, () => seed.next());
  const noise = (x, y, period) => {
    const ix = Math.floor(x), iy = Math.floor(y), mask = period - 1; let u = x - ix, v = y - iy; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const at = (i, j) => lattice[(i & mask) + 128 * (j & mask)]; return lerp(lerp(at(ix, iy), at(ix + 1, iy), u), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u), v);
  };
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let u = x / size, v = y / size; const wx = noise(u * 4 + 1.4, v * 4 + 2, 4), wy = noise(u * 4 + 3.1, v * 4 + 0.8, 4); u += 0.12 * wx; v += 0.12 * wy;
    let sum = 0, amp = 0.5; for (let f = 4; f <= 128; f *= 2) { sum += amp * noise(u * f + 11.7, v * f + 21.6, f); amp *= 0.52; }
    data[y * size + x] = Math.round(255 * Math.min(1, sum));
  }
  field2 = new THREE.DataTexture(data, size, size, THREE.RedFormat); field2.wrapS = field2.wrapT = THREE.RepeatWrapping;
  field2.magFilter = THREE.LinearFilter; field2.minFilter = THREE.LinearMipmapLinearFilter; field2.generateMipmaps = true; field2.needsUpdate = true;
  return field2;
}
// Tileable volume: r = rounded billows (inverted cellular noise over smooth noise), g = finer billows for the edges.
function cloudVolume(n = 64) {
  const rng = new RNG(902), data = new Uint8Array(n * n * n * 2);
  const cells = (m) => { const p = new Float32Array(m * m * m * 3); for (let i = 0; i < p.length; i++) p[i] = rng.next(); return (x, y, z) => { x *= m; y *= m; z *= m; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let best = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const i = (((X + a + m) % m) + m * (((Y + b + m) % m) + m * ((Z + c + m) % m))) * 3, dx = X + a + p[i] - x, dy = Y + b + p[i + 1] - y, dz = Z + c + p[i + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
    return 1 - Math.min(1, Math.sqrt(best)); }; };
  const w3 = cells(3), w6 = cells(6), w12 = cells(12), w20 = cells(20);
  for (let z = 0, k = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, k += 2) {
    const u = x / n, v = y / n, w = z / n, a = w6(u, v, w), b = w12(u, v, w); data[k] = 255 * clamp(w3(u, v, w) * 0.58 + a * 0.29 + b * 0.13, 0, 1); data[k + 1] = 255 * clamp(b * 0.62 + w20(u, v, w) * 0.38, 0, 1);
  }
  const t = new THREE.Data3DTexture(data, n, n, n); t.format = THREE.RGFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- clouds
const CLOUD_FS = /* glsl */`
precision highp float; precision highp sampler3D;
uniform sampler3D volume; uniform sampler2D field; uniform vec3 sunDir, sunCol, skyTop, skyLow, ground; uniform vec2 wind; uniform float cover, night;
varying vec2 vUv;
const float BASE = 1100.0, TOP = 2300.0, RE = 6360000.0;
float shell(float up, float h) { return -RE * up + sqrt(RE * RE * up * up + 2.0 * RE * h + h * h); }
// density at a point; q is relative to the viewer, h is the height within the layer, 0 to 1
float dens(vec3 q, float h, float fine) {
  vec2 w = q.xz + wind;
  float g = texture2D(field, w / 15000.0).r + 0.42 * (texture2D(field, w / 5200.0 + 0.37).r - 0.45);
  float c = smoothstep(cover, cover + 0.19, g); if (c <= 0.0) return 0.0;
  float top = 0.24 + 0.72 * c * c; // the middle of a cloud towers over its edges
  float shape = smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(top * 0.45, top, h));
  float n = texture(volume, vec3(w.x, q.y * 1.15, w.y) / 2300.0).r;
  float d = n - (1.0 - 0.74 * shape * (0.45 + 0.55 * c)); if (d <= 0.0) return 0.0;
  if (fine > 0.5) d -= (1.0 - smoothstep(0.0, 0.3, d)) * 0.17 * texture(volume, vec3(w.x + 40.0 * h, q.y, w.y) / 620.0).g;
  return max(d, 0.0);
}
float hg(float m, float g) { return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * m, 1.5)); }
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float up = max(sin(pow(vUv.y, 1.6129) * 1.5707963), 0.0016), az = (vUv.x - 0.5) * 6.2831853, c = sqrt(1.0 - up * up);
  vec3 d = vec3(cos(az) * c, up, sin(az) * c);
  float t0 = shell(up, BASE), t1 = min(shell(up, TOP), t0 + 9000.0);
  float mu = dot(d, sunDir), phase = mix(hg(mu, 0.72), hg(mu, -0.18), 0.45) * 2.5 + 0.24;
  const int N = 60; float dt = (t1 - t0) / float(N), t = t0 + dt * mix(0.5, hash(gl_FragCoord.xy), smoothstep(14.0, 60.0, dt)), T = 1.0, far = 0.0, seen = 0.0; vec3 L = vec3(0.0);
  float ds = dt * 0.0125;
  for (int i = 0; i < N; i++, t += dt) {
    vec3 q = d * t; float alt = sqrt(RE * RE + 2.0 * RE * q.y + t * t) - RE, h = (alt - BASE) / (TOP - BASE);
    float k = dens(q, h, 1.0); if (k <= 0.0) continue;
    // light through the cloud toward the sun
    float od = 0.0, st = 55.0; vec3 s = q; float hs = h;
    for (int j = 0; j < 5; j++) { s += sunDir * st; hs += sunDir.y * st / (TOP - BASE); od += dens(s, hs, j < 2 ? 1.0 : 0.0) * st; st *= 1.75; }
    od *= 0.034;
    float beam = max(exp(-od), 0.55 * exp(-od * 0.27)) * (1.0 - 0.55 * exp(-k * 26.0)) + 0.10 * exp(-od * 0.08);
    vec3 amb = mix(mix(ground, skyLow, 0.55), skyTop * 1.25 + skyLow * 0.25, smoothstep(0.0, 0.65, h)) * 0.72;
    vec3 S = sunCol * beam * phase + amb;
    float a = 1.0 - exp(-k * ds * 4.6);
    L += T * a * S; far += T * a * t; seen += T * a; T *= 1.0 - a; if (T < 0.015) break;
  }
  T = smoothstep(0.015, 1.0, T); seen = max(seen, 1e-4);
  // distance softens clouds into the sky behind them; the lowest ones melt into the horizon
  float keep = exp(-max(far / seen - 6000.0, 0.0) / 30000.0) * smoothstep(0.004, 0.05, up);
  gl_FragColor = vec4(L * keep, mix(1.0, T, keep));
}`;
const QUAD = new THREE.BufferGeometry(); QUAD.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

export class CloudPanorama {
  constructor(Q = 1) {
    this.size = Q >= 1 ? [2048, 512] : [1024, 256]; this.strips = Q >= 1 ? 48 : 32;
    this.rt = [0, 1, 2].map(() => { const r = new THREE.WebGLRenderTarget(this.size[0], this.size[1], { type: THREE.HalfFloatType, depthBuffer: false }); r.texture.wrapS = THREE.RepeatWrapping; return r; });
    this.material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: CLOUD_FS,
      uniforms: { volume: { value: cloudVolume() }, field: { value: cloudMap() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, skyTop: { value: new THREE.Color() }, skyLow: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, wind: { value: new THREE.Vector2() }, cover: { value: 0.645 }, night: { value: 0 } } });
    const mesh = new THREE.Mesh(QUAD, this.material); mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(mesh); this.camera = new THREE.Camera();
    this.strip = -1; this.shared = { cloudA: { value: this.rt[0].texture }, cloudB: { value: this.rt[1].texture }, cloudMix: { value: 1 } };
  }
  _begin(D, t) {
    const u = this.material.uniforms, el = D.elev;
    u.sunDir.value.copy(D.light); u.wind.value.set(t * 7 + 9000, t * 2.4 + 4000);
    // sunlit cloud tops go gold, then rose; at night only the moon touches them
    u.sunCol.value.copy(D.cloudCol); u.skyTop.value.copy(D.zenith); u.skyLow.value.copy(D.horizon); u.ground.value.copy(D.fog).multiplyScalar(0.55 * smoothstep(-6, 10, el) + 0.08);
    this.strip = 0;
  }
  _draw(renderer, from, to) {
    const H = this.size[1], y0 = Math.floor(H * from / this.strips), y1 = Math.floor(H * to / this.strips), target = this.rt[2], old = renderer.getRenderTarget(), auto = renderer.autoClear;
    target.scissorTest = true; target.scissor.set(0, y0, this.size[0], y1 - y0); renderer.autoClear = false; renderer.setRenderTarget(target); renderer.render(this.scene, this.camera); renderer.setRenderTarget(old); renderer.autoClear = auto;
  }
  _swap() { this.rt.push(this.rt.shift()); this.shared.cloudA.value = this.rt[0].texture; this.shared.cloudB.value = this.rt[1].texture; this.shared.cloudMix.value = 0; this.strip = -1; }
  // Draw everything at once (first frame, or after the clock jumps).
  fill(renderer, D, t) {
    this._begin(D, t); this._draw(renderer, 0, this.strips); const [a, b, c] = this.rt; this.rt = [a, c, b];
    this.shared.cloudA.value = this.shared.cloudB.value = c.texture; this.shared.cloudMix.value = 0; this.strip = -1; this.hours = D.hours;
  }
  update(renderer, D, t) {
    if (this.hours == null || Math.abs(D.hours - this.hours) > 0.6) { this.fill(renderer, D, t); return; }
    this.hours = D.hours; if (this.strip < 0) this._begin(D, t);
    this._draw(renderer, this.strip, this.strip + 1); this.strip++; this.shared.cloudMix.value = this.strip / this.strips;
    if (this.strip >= this.strips) this._swap();
  }
}

// ---------------------------------------------------------------- dome
export function makeSky(sunDir, shared = null) {
  const table = shared ? shared.table : new SkyTable(), panorama = shared ? shared.panorama : null;
  const uniforms = {
    cloudField: { value: cloudMap() }, table: { value: table.tex }, sunDir: { value: sunDir.clone() }, time: { value: 0 }, sunCol: { value: new THREE.Color(1, 1, 1) },
    zenith: { value: new THREE.Color(0.06, 0.15, 0.36) }, horizon: { value: new THREE.Color(0.4, 0.52, 0.64) }, ground: { value: new THREE.Color(0.4, 0.4, 0.36) },
    moonDir: { value: new THREE.Vector3(-0.5, 0.4, 0.3).normalize() }, night: { value: 0 }, dusk: { value: 0 }, noStars: { value: 0 },
    ...(panorama ? panorama.shared : { cloudA: { value: null }, cloudB: { value: null }, cloudMix: { value: 0 } }), hasClouds: { value: panorama ? 1 : 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
uniform vec3 sunDir, sunCol, zenith, horizon, ground, moonDir; uniform float time, night, dusk, noStars, cloudMix, hasClouds;
uniform sampler2D table, cloudA, cloudB, cloudField;
varying vec3 vDir;
#include <common>
float h31(vec3 p){ return fract(sin(dot(p, vec3(41.3, 289.1, 117.7))) * 43758.5453); }
// Smooth (cubic B-spline) lookup in four fetches: no visible texels or ray-march grain when the panorama is magnified.
vec4 soft(sampler2D s, vec2 p, vec2 size){
  vec2 q = p * size - 0.5, f = fract(q); q -= f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (q - 0.5 + w1 / g0) / size, b = (q + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * texture2D(s, a, -8.0) + g1.x * texture2D(s, vec2(b.x, a.y), -8.0)) + g1.y * (g0.x * texture2D(s, vec2(a.x, b.y), -8.0) + g1.x * texture2D(s, b, -8.0));
}
void main(){
  vec3 d = normalize(vDir); float h = d.y, up = max(h, 0.0);
  float mu = dot(d, sunDir), g = 0.76;
  vec2 a = normalize(d.xz + 1e-5), b = normalize(sunDir.xz + 1e-5);
  vec2 uv = vec2((acos(clamp(dot(a, b), -1.0, 1.0)) / PI * ${(LW - 1).toFixed(1)} + 0.5) / ${LW.toFixed(1)}, (sqrt(up) * ${(LH - 1).toFixed(1)} + 0.5) / ${(LH * 2).toFixed(1)});
  float pr = 0.0597 * (1.0 + mu * mu), pm = 0.1194 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 col = texture2D(table, uv).rgb * pr + texture2D(table, uv + vec2(0.0, 0.5)).rgb * min(pm, 1.6);
  col = col * 1.2 / (1.0 + col * 0.9); col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.28), 0.0);
  col += mix(vec3(0.0048, 0.0085, 0.0215), vec3(0.016, 0.022, 0.038), exp(-up * 5.0)) * night;
  if (h > 0.0 && night > 0.01 && noStars < 0.5) {
    vec3 sp = d * 300.0; vec3 cell = floor(sp); float r = h31(cell);
    if (r > 0.985) { vec3 c = cell + 0.5 + (vec3(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5) * 0.6; float dd = length(sp - c), tw = 0.75 + 0.25 * sin(time * (1.5 + r * 4.0) + r * 60.0);
      col += vec3(0.85, 0.9, 1.0) * smoothstep(0.42, 0.0, dd) * (r - 0.985) * 70.0 * tw * night * smoothstep(0.0, 0.25, h); }
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.55, -0.78))) * 3.2, 2.0)); col += vec3(0.05, 0.055, 0.07) * band * texture2D(cloudField, d.xz * 1.1 / (h + 0.3)).r * night;
  }
  float md = max(dot(d, moonDir), 0.0);
  if (moonDir.y > -0.05) {
    float disc = smoothstep(0.99975, 0.99985, md);
    vec3 mcol = vec3(0.95, 0.93, 0.85) * (0.72 + 0.42 * texture2D(cloudField, d.xy * 17.0).r);
    col = mix(col, max(col, mcol * mix(0.45, 2.6, night)), disc * (0.35 + 0.65 * night));
    col += (vec3(0.4, 0.45, 0.6) * pow(md, 300.0) * 0.6 + vec3(0.25, 0.3, 0.42) * pow(md, 12.0) * 0.12) * night;
  }
  // high ice cloud: thin combed streaks, brightest around the sun
  if (h > 0.0) {
    vec2 q = d.xz / (h + 0.13); q = mat2(0.86, 0.5, -0.5, 0.86) * q + vec2(time * 0.00012, 0.0);
    float streak = texture2D(cloudField, vec2(q.x * 0.045, q.y * 0.21) + 0.23).r * 0.62 + texture2D(cloudField, vec2(q.x * 0.17, q.y * 0.83) + 0.61).r * 0.38;
    float thin = smoothstep(0.5, 0.8, streak) * smoothstep(0.04, 0.35, h) * smoothstep(0.42, 0.66, texture2D(cloudField, q * 0.03 + 0.7).r) * 0.16;
    col += (sunCol * (0.16 + 0.5 * min(pm, 1.2)) + horizon * 0.25) * thin * (1.0 - night * 0.93);
  }
  float disk = smoothstep(0.99990, 0.99995, mu) * smoothstep(-0.012, 0.004, h);
  col += sunCol * (disk * 26.0 + pow(max(mu, 0.0), 2600.0) * 1.3);
  if (hasClouds > 0.5 && h > 0.0) {
    vec2 p = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, pow(asin(min(h, 1.0)) / 1.5707963, 0.62));
    // a little full-resolution turbulence keeps the panorama's edges crisp up close
    vec2 n = vec2(texture2D(cloudField, p * vec2(23.0, 7.0)).r, texture2D(cloudField, p * vec2(23.0, 7.0) + 0.5).r) - 0.47; p += n * vec2(0.0012, 0.005);
    vec2 cs = vec2(textureSize(cloudA, 0)); vec4 c = mix(soft(cloudA, p, cs), soft(cloudB, p, cs), cloudMix);
    col = col * c.a + c.rgb;
  }
  col = mix(col, ground, 1.0 - smoothstep(-0.06, 0.0, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, uniforms, table, panorama };
}
