import * as THREE from './three.js';
import { BandField, smoothstep, lerp, clamp, fbm, rectCorners } from './util.js';
import { WORLD, WATER_Y } from './layout.js';

const RES = 2;

export function buildTerrain(plan, T, Q) {
  const { noise } = plan;
  // separate fields so river and streams get different depths
  const rivF = new BandField(WORLD.x0, WORLD.z0, WORLD.x1, WORLD.z1, 1); rivF.addPath(plan.river, 30);
  const strF = new BandField(WORLD.x0, WORLD.z0, WORLD.x1, WORLD.z1, 1); for (const s of plan.streams) strF.addPath(s.pts, 20);
  const revetted = (x, z) => (x > -50 && x < 64 && z < 20) || (x > 146 && x < 202 && z < 12);
  plan.revetted = revetted;

  const heightFn = (x, z) => {
    const country = smoothstep(140, 260, x) + smoothstep(-60, -200, z) * 0.6 * smoothstep(-260, -150, x);
    let h = fbm(noise, x * 0.007, z * 0.007, 3) * 1.1 * Math.min(1, country) + fbm(noise, x * 0.05 + 50, z * 0.05, 2) * 0.1;
    // distant low rises frame the horizon
    const edge = Math.max(smoothstep(200, 290, Math.abs(z)), smoothstep(440, 500, Math.abs(x)));
    h += edge * (2.5 + fbm(noise, x * 0.01 + 9, z * 0.01, 3) * 3);
    // gentle levee along the river
    const er = rivF.sample(x, z);
    h += 0.35 * smoothstep(14, 4, er) * smoothstep(-1, 3, er);
    // water carving
    const W = WATER_Y;
    const carve = (e, bed, rev) => {
      const top = h;
      if (rev) {
        if (e > 1.2) return top;
        if (e > 0) return lerp(W - 0.6, top, smoothstep(0.0, 1.2, e));
        return lerp(W - 0.6, bed, smoothstep(0, -4, e));
      }
      if (e > 3.5) return top;
      if (e > 0) return lerp(W - 0.18, top, smoothstep(0, 3.5, e) ** 1.1);
      return lerp(W - 0.18, bed, smoothstep(0, -6, e));
    };
    let out = h;
    if (er < 4) out = Math.min(out, carve(er, -3.4, revetted(x, z)));
    const es = strF.sample(x, z);
    if (es < 4) out = Math.min(out, carve(es, -2.2, false));
    return out;
  };

  const nx = Math.round((WORLD.x1 - WORLD.x0) / RES) + 1, nz = Math.round((WORLD.z1 - WORLD.z0) / RES) + 1;
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = heightFn(WORLD.x0 + i * RES, WORLD.z0 + j * RES);
  // flatten pads under the gate, wall, and building platforms are handled by geometry bases
  const heightAt = (x, z) => {
    const fx = (x - WORLD.x0) / RES, fz = (z - WORLD.z0) / RES;
    const i = clamp(Math.floor(fx), 0, nx - 2), j = clamp(Math.floor(fz), 0, nz - 2);
    const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1); const k = j * nx + i;
    // match triangle split used by the mesh (diagonal from (i,j) to (i+1,j+1))
    if (tx > tz) return H[k] + (H[k + 1] - H[k]) * tx + (H[k + nx + 1] - H[k + 1]) * tz;
    return H[k] + (H[k + nx + 1] - H[k + nx]) * tx + (H[k + nx] - H[k]) * tz;
  };

  // ---------------- splat map (1 m/px): R road, G grass, B field, A crop greenness
  const sw = Math.round(WORLD.x1 - WORLD.x0), sh = Math.round(WORLD.z1 - WORLD.z0);
  const sp = new Uint8Array(sw * sh * 4);
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
    const x = WORLD.x0 + i + 0.5, z = WORLD.z0 + j + 0.5; const k = (j * sw + i) * 4;
    const rd = plan.roadF.sample(x, z); const n1 = noise(x * 0.11, z * 0.11), n2 = fbm(noise, x * 0.02, z * 0.02, 3);
    const road = 1 - smoothstep(-0.6 + n1 * 0.5, 1.4 + n1 * 0.8, rd);
    const ew = Math.min(rivF.sample(x, z), strF.sample(x, z));
    const country = smoothstep(120, 240, x), city = smoothstep(-250, -275, x);
    let grass = smoothstep(-0.1, 0.55, n2 - 0.05 * country - 0.35 * city) * (0.35 + 0.65 * smoothstep(1, 6, rd)) * 0.85;
    grass = Math.max(grass, smoothstep(9, 3, ew) * smoothstep(0.5, 2.5, ew) * 0.85); // grassy banks
    sp[k] = road * 255; sp[k + 1] = clamp(grass * (1 - road), 0, 1) * 255; sp[k + 2] = 0; sp[k + 3] = 0;
  }
  for (const f of plan.fields) {
    const cs = rectCorners(f.x, f.z, f.hw, f.hd, f.ry);
    const xs = cs.map((c) => c[0]), zs = cs.map((c) => c[1]);
    const i0 = Math.max(0, Math.floor(Math.min(...xs) - WORLD.x0)), i1 = Math.min(sw - 1, Math.ceil(Math.max(...xs) - WORLD.x0));
    const j0 = Math.max(0, Math.floor(Math.min(...zs) - WORLD.z0)), j1 = Math.min(sh - 1, Math.ceil(Math.max(...zs) - WORLD.z0));
    const c = Math.cos(f.ry), s = Math.sin(f.ry);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = WORLD.x0 + i + 0.5 - f.x, dz = WORLD.z0 + j + 0.5 - f.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ex = f.hw - Math.abs(lx), ez = f.hd - Math.abs(lz);
      if (ex < 0 || ez < 0) continue;
      const m = smoothstep(0, 1.2, Math.min(ex, ez)); const k = (j * sw + i) * 4;
      sp[k + 2] = Math.max(sp[k + 2], m * 255); sp[k + 3] = f.kind === 'green' ? 255 : 40; sp[k + 1] *= 1 - m;
    }
  }
  // ---------------- baked ambient occlusion on the ground: contact darkening along walls, under trees and the city wall
  const ao = new Uint8Array(sw * sh).fill(255);
  const aoRect = (cx, cz, hw, hd, ry, reach, minV) => {
    const c = Math.cos(ry), s = Math.sin(ry); const R = Math.hypot(hw, hd) + reach;
    const i0 = Math.max(0, Math.floor(cx - R - WORLD.x0)), i1 = Math.min(sw - 1, Math.ceil(cx + R - WORLD.x0)), j0 = Math.max(0, Math.floor(cz - R - WORLD.z0)), j1 = Math.min(sh - 1, Math.ceil(cz + R - WORLD.z0));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = WORLD.x0 + i + 0.5 - cx, dz = WORLD.z0 + j + 0.5 - cz; const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ex = Math.max(Math.abs(lx) - hw, 0), ez = Math.max(Math.abs(lz) - hd, 0); const d = Math.hypot(ex, ez);
      const v = (minV + (1 - minV) * smoothstep(0, reach, d)) * 255; const k = j * sw + i; if (v < ao[k]) ao[k] = v;
    }
  };
  for (const b of plan.buildings) aoRect(b.x, b.z, b.w / 2 + 0.35, b.d / 2 + 0.35, b.rot || 0, 1.8, 0.5);
  for (const t of plan.trees) aoRect(t.x, t.z, 0.2, 0.2, 0, 3.2 * t.scale, 0.72);
  aoRect(plan.wall.x, 0, plan.wall.w / 2, 300, 0, 3, 0.55);
  const aoTex = new THREE.DataTexture(ao, sw, sh, THREE.RedFormat); aoTex.needsUpdate = true; aoTex.magFilter = THREE.LinearFilter; aoTex.minFilter = THREE.LinearMipmapLinearFilter; aoTex.generateMipmaps = true; aoTex.flipY = false;
  const splat = new THREE.DataTexture(sp, sw, sh, THREE.RGBAFormat); splat.needsUpdate = true;
  splat.magFilter = THREE.LinearFilter; splat.minFilter = THREE.LinearMipmapLinearFilter; splat.generateMipmaps = true; splat.flipY = false;

  // ---------------- material
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  const U = {
    uAO: { value: aoTex }, uSplat: { value: splat }, uRect: { value: new THREE.Vector4(WORLD.x0, WORLD.z0, 1 / sw, 1 / sh) },
    uSoil: { value: T.soil.map }, uRoad: { value: T.road.map }, uGrass: { value: T.grass.map }, uGrass2: { value: (T.grass2 || T.grass).map }, uField: { value: T.field.map }, uPhoto: { value: T.photo ? 1 : 0 },
    uMacro: { value: T.macro }, uSoilN: { value: T.soil.normalMap }, uFieldN: { value: T.field.normalMap }, uRoadN: { value: T.road.normalMap },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position,1.0)).xyz; vWNor = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWNor;
uniform sampler2D uAO, uSplat, uSoil, uRoad, uGrass, uGrass2, uField, uMacro, uSoilN, uFieldN, uRoadN; uniform vec4 uRect; uniform float uPhoto;
float gFar, gMix;
// the same picture twice, turned and scaled, swapped in drifting patches; from afar only its mean colour is left, so no grid shows
vec4 qmTile(sampler2D s, vec2 uv) { vec4 t = mix(texture2D(s, uv), texture2D(s, mat2(0.8, 0.6, -0.6, 0.8) * uv * 0.67 + 0.37), gMix); return vec4(mix(t.rgb, texture2D(s, uv, 9.0).rgb, gFar), mix(t.a, 0.5, gFar * 0.6)); }
vec4 gSplat; float gWet; float gW_G, gW_F, gW_R; float gPud, gDamp;`)
      .replace('#include <map_fragment>', `
vec2 wuv = vec2(vWPos.x, -vWPos.z);
gSplat = texture2D(uSplat, (vWPos.xz - uRect.xy) * uRect.zw);
float m1 = texture2D(uMacro, wuv * 0.0045).r, m2 = texture2D(uMacro, wuv * 0.0011).g, m3 = texture2D(uMacro, wuv * 0.021).b;
float camD = length(vWPos - cameraPosition); gFar = 0.8 * smoothstep(25.0, 150.0, camD) + 0.17 * smoothstep(150.0, 420.0, camD); gMix = smoothstep(0.4, 0.6, texture2D(uMacro, wuv * 0.037 + 0.4).g); float nearF = 1.0 - smoothstep(5.0, 32.0, camD);
float tsS = mix(0.31, 0.42, uPhoto), tsR = mix(0.23, 0.36, uPhoto), tsG = mix(0.37, 0.4, uPhoto);
vec4 soilT = qmTile(uSoil, wuv * tsS); vec4 soilD = texture2D(uSoil, wuv * 1.43 + 0.37);
vec4 roadT = qmTile(uRoad, wuv * tsR); vec4 roadD = texture2D(uRoad, wuv * 1.17 + 0.21);
vec4 grassT = mix(qmTile(uGrass, wuv * tsG), qmTile(uGrass2, wuv * tsG * 0.9 + 0.31), smoothstep(0.35, 0.75, m2 * 0.6 + m3 * 0.4) * 0.75);
vec4 fieldT = texture2D(uField, vec2(wuv.x * 0.17, wuv.y * 0.2));
vec3 soil = soilT.rgb * (0.8 + 0.42 * m1); soil = mix(soil, soil * vec3(1.06, 0.98, 0.86), m2);
soil *= mix(1.0, 0.72 + 0.56 * soilD.a, nearF * 0.7);
vec3 road = roadT.rgb * (0.86 + 0.28 * m3) * mix(1.0, 1.18, uPhoto); road *= mix(1.0, 0.8 + 0.4 * roadD.a, nearF * 0.6);
vec3 grass = grassT.rgb * (0.82 + 0.36 * m1) * vec3(0.66, 0.84, 0.48); grass = mix(grass, grass * vec3(0.84, 0.95, 0.78), smoothstep(40.0, 260.0, camD)); // spring green, not straw-white from afar
vec3 plowed = fieldT.rgb * vec3(1.04, 0.92, 0.82) * 0.9; vec3 fieldC = mix(plowed, fieldT.rgb, gSplat.a);
// height-aware blending: grass in tufts, roads settle into hollows
gW_G = smoothstep(0.32, 0.68, gSplat.g * (0.75 + 0.35 * m3) + (grassT.a - 0.5) * 0.6 + (0.5 - soilT.a) * 0.15);
// thin spring growth over open ground beyond the walls
float gThin = smoothstep(0.42, 0.62, m3 * 0.5 + m1 * 0.3 + m2 * 0.2 + (grassT.a - 0.5) * 0.35) * mix(0.55, 1.0, smoothstep(8.0, 45.0, camD)) * mix(0.3, 0.76, smoothstep(${(plan.wall?.x ?? -234).toFixed(1)}, ${((plan.wall?.x ?? -234) + 14).toFixed(1)}, vWPos.x));
gW_G = max(gW_G * mix(1.0, 0.82 + 0.3 * m3, gFar), gThin);
gW_F = smoothstep(0.3, 0.7, gSplat.b + (fieldT.a - 0.5) * 0.35);
gW_R = smoothstep(0.28, 0.72, gSplat.r + (0.5 - roadT.a) * 0.3 + (0.5 - grassT.a) * 0.25 * gSplat.g);
vec3 gcol = mix(soil, grass, gW_G); gcol = mix(gcol, fieldC, gW_F); gcol = mix(gcol, road, gW_R);
gWet = 1.0 - smoothstep(${(WATER_Y - 0.05).toFixed(2)}, ${(WATER_Y + 0.75).toFixed(2)}, vWPos.y);
gcol *= mix(1.0, 0.48, gWet);
// after spring rain: damp patches and shallow puddles collect in the hollows of the roads
float pudN = texture2D(uMacro, wuv * 0.043 + 0.17).r * 0.62 + texture2D(uMacro, wuv * 0.19 + 0.53).b * 0.38 + (0.5 - roadT.a) * 0.22;
float onRoad = gW_R * (1.0 - gW_G) * (1.0 - gWet);
gDamp = smoothstep(0.58, 0.7, pudN) * onRoad;
gPud = smoothstep(0.7, 0.725, pudN) * onRoad;
gcol *= mix(1.0, 0.66, gDamp);
gcol = mix(gcol, gcol * vec3(0.42, 0.42, 0.40), gPud);
float gAO = texture2D(uAO, (vWPos.xz - uRect.xy) * uRect.zw).r; gcol *= gAO;
diffuseColor.rgb *= gcol;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(mix(roughness, 0.45, gWet), 0.7, gDamp), 0.1, gPud);')
      .replace('#include <normal_fragment_maps>', `
{
  vec2 wuv2 = vec2(vWPos.x, -vWPos.z);
  float tsS2 = mix(0.31, 0.42, uPhoto), tsR2 = mix(0.23, 0.36, uPhoto);
  vec3 nA = texture2D(uSoilN, wuv2 * tsS2).xyz * 2.0 - 1.0;
  vec3 nD = texture2D(uSoilN, wuv2 * 1.43 + 0.37).xyz * 2.0 - 1.0;
  vec3 nF = texture2D(uFieldN, vec2(wuv2.x * 0.17, wuv2.y * 0.2)).xyz * 2.0 - 1.0;
  vec3 nR = texture2D(uRoadN, wuv2 * tsR2).xyz * 2.0 - 1.0;
  float camD2 = length(vWPos - cameraPosition); float nearF2 = 1.0 - smoothstep(5.0, 32.0, camD2);
  vec3 nt = nA + nD * nearF2 * 0.8; nt = mix(nt, nF, gW_F); nt = mix(nt, nR, gW_R * 0.85); nt.xy *= 1.0 - gW_G * 0.4;
  vec3 nw = normalize(normalize(vWNor) + vec3(nt.x, 0.0, -nt.y) * 1.1 * (1.0 - gPud * 0.97) * (1.0 - gDamp * 0.35));
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
}`);
  };

  // ---------------- chunked mesh
  const group = new THREE.Group(); group.name = 'terrain';
  const CX = 8, CZ = 4; const ci = Math.ceil((nx - 1) / CX), cj = Math.ceil((nz - 1) / CZ);
  for (let a = 0; a < CX; a++) for (let b = 0; b < CZ; b++) {
    const i0 = a * ci, i1 = Math.min(nx - 1, (a + 1) * ci), j0 = b * cj, j1 = Math.min(nz - 1, (b + 1) * cj);
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    const pos = new Float32Array(w * h * 3), nor = new Float32Array(w * h * 3);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = ((j - j0) * w + (i - i0)) * 3; const hv = H[j * nx + i];
      pos[k] = WORLD.x0 + i * RES; pos[k + 1] = hv; pos[k + 2] = WORLD.z0 + j * RES;
      const hl = H[j * nx + Math.max(0, i - 1)], hr = H[j * nx + Math.min(nx - 1, i + 1)], hu = H[Math.max(0, j - 1) * nx + i], hd = H[Math.min(nz - 1, j + 1) * nx + i];
      let n0 = hl - hr, n1 = 2 * RES, n2 = hu - hd; const l = Math.hypot(n0, n1, n2); nor[k] = n0 / l; nor[k + 1] = n1 / l; nor[k + 2] = n2 / l;
    }
    const idx = new Uint32Array((w - 1) * (h - 1) * 6); let p = 0;
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const k = j * w + i; idx[p++] = k; idx[p++] = k + w + 1; idx[p++] = k + 1; idx[p++] = k; idx[p++] = k + w; idx[p++] = k + w + 1;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; group.add(m);
  }
  // ground height as a texture, for weathering on anything that stands on the ground
  const groundTex = new THREE.DataTexture(THREE.DataUtils ? Uint16Array.from(H, (v) => THREE.DataUtils.toHalfFloat(v)) : H, nx, nz, THREE.RedFormat, THREE.DataUtils ? THREE.HalfFloatType : THREE.FloatType);
  groundTex.magFilter = groundTex.minFilter = THREE.LinearFilter; groundTex.generateMipmaps = false; groundTex.flipY = false; groundTex.needsUpdate = true;
  const ground = { tex: groundTex, rect: new THREE.Vector4(WORLD.x0 - RES / 2, WORLD.z0 - RES / 2, 1 / (RES * nx), 1 / (RES * nz)) };
  return { group, heightAt, heightFn, H, nx, nz, splat, material: mat, rivF, strF, splatData: sp, splatW: sw, splatH: sh, ground };
}

// ---------------------------------------------------------------- water with planar reflection
// Pack depth from the carved bank and the channel tangent in a small linear
// texture. The same field covers the side streams and the city ditch.
function channelMap(plan) {
  const step = 3, width = Math.ceil((WORLD.x1-WORLD.x0)/step), height = Math.ceil((WORLD.z1-WORLD.z0)/step);
  const data = new Uint8Array(width*height*4);
  const lines = [plan.riverLine,...plan.streams.map(s=>s.line)];
  for (let j=0; j<height; j++) for (let i=0; i<width; i++) {
    const x = WORLD.x0+(i+0.5)*(WORLD.x1-WORLD.x0)/width;
    const z = WORLD.z0+(j+0.5)*(WORLD.z1-WORLD.z0)/height;
    const depth = Math.max(0,-plan.water.sample(x,z));
    let dx=1, dz=0;
    if (depth>0) {
      let best=Infinity;
      for (const line of lines) {
        const n=line.nearest(x,z), a=line.at(n.s), edge=n.d-a.w/2;
        if (edge<best) { best=edge; dx=a.dx; dz=a.dz; }
      }
    }
    const k=(i+j*width)*4;
    data[k]=Math.round(255*Math.min(1,depth/18)); data[k+1]=Math.round(127.5*(dx+1));
    data[k+2]=Math.round(127.5*(dz+1)); data[k+3]=255;
  }
  const texture = new THREE.DataTexture(data,width,height);
  texture.magFilter=texture.minFilter=THREE.LinearFilter; texture.needsUpdate=true;
  return texture;
}

export class Water {
  constructor(renderer, scene, plan, sun, opts = {}) {
    this.renderer = renderer; this.scene = scene; this.enabled = opts.reflect !== false;
    const scale = opts.scale || 0.5;
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 });
    this.mirror = new THREE.PerspectiveCamera();
    this.texMat = new THREE.Matrix4();
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights, {
      tRefl: { value: null }, texMat: { value: new THREE.Matrix4() }, time: { value: 0 },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color(1, 1, 1) },
      deep: { value: new THREE.Color(0x354b44) }, shallow: { value: new THREE.Color(0x646e56) },
      channel: { value: null }, wakes: { value: [] }, wakeActivity: { value: 1 }, keyStrength: { value: 1 },
      skyTop: { value: new THREE.Color(0x8aa0b8) }, skyHor: { value: new THREE.Color(0xc8ccc4) }, useRefl: { value: this.enabled ? 1 : 0 }, amb: { value: 1.0 },
    }]);
    uniforms.channel.value = channelMap(plan);
    uniforms.wakes.value = Array.from({length:4},()=>new THREE.Vector4(0,0,0,0));
    this.material = new THREE.ShaderMaterial({ uniforms, lights: true, fog: true, vertexShader: WATER_VS, fragmentShader: WATER_FS });
    this.material.uniforms.tRefl.value = this.rt.texture;
    this.meshes = [];
    const mk = (x0, x1, z0, z1) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, WATER_Y, (z0 + z1) / 2);
      const m = new THREE.Mesh(g, this.material); m.receiveShadow = true; m.matrixAutoUpdate = false; m.layers.set(0); scene.add(m); this.meshes.push(m);
    };
    mk(-140, 520, -300, 300); mk(-232, -208, 8, 300);
    this.channelBounds = [];
    for (const line of [plan.riverLine,...plan.streams.map(stream=>stream.line)]) {
      for (let d=0; d<line.length; d+=24) {
        const a=line.at(d), b=line.at(Math.min(d+24,line.length)), pad=Math.max(a.w,b.w)/2+2;
        this.channelBounds.push(new THREE.Box3(
          new THREE.Vector3(Math.min(a.x,b.x)-pad,WATER_Y-0.1,Math.min(a.z,b.z)-pad),
          new THREE.Vector3(Math.max(a.x,b.x)+pad,WATER_Y+0.1,Math.max(a.z,b.z)+pad)));
      }
    }
    this.frustum = new THREE.Frustum(); this.viewProjection = new THREE.Matrix4();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y);
    this._v = { cw: new THREE.Vector3(), rot: new THREE.Matrix4(), look: new THREE.Vector3(), view: new THREE.Vector3(), target: new THREE.Vector3(), mw: new THREE.Vector3(0, WATER_Y, 0), n: new THREE.Vector3(0, 1, 0), clip: new THREE.Vector4(), q: new THREE.Vector4(), pl: new THREE.Plane() };
  }
  setSize(w, h) { this.rt.setSize(Math.max(64, Math.round(w * this.scale)), Math.max(64, Math.round(h * this.scale))); }
  update(camera, time, sunDir, sunColor, boats) {
    if (!this.movingBoats) this.movingBoats = boats.items.filter(g=>g.userData.spec.move);
    this.movingBoats.sort((a,b)=>a.position.distanceToSquared(camera.position)-b.position.distanceToSquared(camera.position));
    const wakes = this.material.uniforms.wakes.value;
    for (let i=0; i<wakes.length; i++) {
      const boat=this.movingBoats[i];
      if (!boat || boat.userData.travel>=boat.userData.reach || boat.position.distanceToSquared(camera.position)>160*160) { wakes[i].set(0,0,0,0); continue; }
      const len=boat.userData.spec.len;
      wakes[i].set(boat.position.x,boat.position.z,len*Math.sin(boat.rotation.y),len*Math.cos(boat.rotation.y));
    }
    const u = this.material.uniforms; u.time.value = time; u.sunDir.value.copy(sunDir); u.sunColor.value.copy(sunColor);
    if (this.enabled) {
      this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      this.enabled=this.channelBounds.some(box=>this.frustum.intersectsBox(box) && box.distanceToPoint(camera.position)<145);
    }
    if (!this.enabled) { u.useRefl.value = 0; return; }
    u.useRefl.value = 1;
    const V = this._v; const cam = camera; const mirror = this.mirror;
    V.cw.setFromMatrixPosition(cam.matrixWorld);
    V.rot.extractRotation(cam.matrixWorld);
    V.look.set(0, 0, -1).applyMatrix4(V.rot).add(V.cw);
    V.mw.set(V.cw.x, WATER_Y, V.cw.z);
    V.view.subVectors(V.mw, V.cw); if (V.view.dot(V.n) > 0) return;
    V.view.reflect(V.n).negate().add(V.mw);
    V.target.subVectors(V.mw, V.look).reflect(V.n).negate().add(V.mw);
    mirror.position.copy(V.view); mirror.up.set(0, 1, 0).applyMatrix4(V.rot).reflect(V.n); mirror.lookAt(V.target);
    mirror.far = cam.far; mirror.near = cam.near; mirror.updateMatrixWorld(); mirror.projectionMatrix.copy(cam.projectionMatrix);
    mirror.layers.mask = 1; // layer 0 only (people/props on layer 1 are not reflected)
    this.texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMat.multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    u.texMat.value.copy(this.texMat);
    V.pl.setFromNormalAndCoplanarPoint(V.n, V.mw); V.pl.applyMatrix4(mirror.matrixWorldInverse);
    V.clip.set(V.pl.normal.x, V.pl.normal.y, V.pl.normal.z, V.pl.constant);
    const pm = mirror.projectionMatrix.elements;
    V.q.x = (Math.sign(V.clip.x) + pm[8]) / pm[0]; V.q.y = (Math.sign(V.clip.y) + pm[9]) / pm[5]; V.q.z = -1; V.q.w = (1 + pm[10]) / pm[14];
    V.clip.multiplyScalar(2 / V.clip.dot(V.q));
    pm[2] = V.clip.x; pm[6] = V.clip.y; pm[10] = V.clip.z + 1 - 0.003; pm[14] = V.clip.w;
    // render
    const r = this.renderer; const prevT = r.getRenderTarget(); const prevXr = r.xr.enabled; const prevSh = r.shadowMap.autoUpdate;
    for (const m of this.meshes) m.visible = false;
    r.xr.enabled = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt); r.state.buffers.depth.setMask(true); if (r.autoClear === false) r.clear();
    r.render(this.scene, mirror);
    r.setRenderTarget(prevT); r.xr.enabled = prevXr; r.shadowMap.autoUpdate = prevSh;
    for (const m of this.meshes) m.visible = true;
  }
}

const WATER_VS = /* glsl */`
uniform mat4 texMat;
varying vec4 vUvR; varying vec3 vWPos;
#include <common>
#include <shadowmap_pars_vertex>
#include <fog_pars_vertex>
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 worldPosition = wp;
  vec3 transformedNormal = normalize(viewMatrix[1].xyz);
  #include <shadowmap_vertex>
  vWPos = wp.xyz; vUvR = texMat * wp;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const WATER_FS = /* glsl */`
uniform sampler2D tRefl; uniform float time; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 deep; uniform vec3 shallow;
uniform vec3 skyTop; uniform vec3 skyHor; uniform float useRefl; uniform float amb;
varying vec4 vUvR; varying vec3 vWPos;
#include <common>
#include <fog_pars_fragment>
#include <packing>
#include <shadowmap_pars_fragment>
#include <lights_pars_begin>
#include <shadowmask_pars_fragment>
uniform sampler2D channel; uniform vec4 wakes[4]; uniform float keyStrength, wakeActivity;

// Sum wave slopes analytically. Filter sub-pixel crests before they reach
// the normal so that the sun path fades into the distance without shimmer.
vec2 wave(vec2 p, vec2 k, float speed, float amp) {
  float phase = dot(p,k)-time*speed;
  return k*(amp*cos(phase)*(1.0-smoothstep(0.65,2.6,fwidth(phase))));
}
void main(){
  vec2 p = vWPos.xz;
  vec2 uvBank = (p-vec2(${WORLD.x0.toFixed(1)},${WORLD.z0.toFixed(1)}))/vec2(${(WORLD.x1-WORLD.x0).toFixed(1)},${(WORLD.z1-WORLD.z0).toFixed(1)});
  vec3 bed = texture2D(channel,uvBank).rgb;
  if (any(lessThan(uvBank,vec2(0.0))) || any(greaterThan(uvBank,vec2(1.0)))) bed=vec3(0.9,0.65,0.96);
  vec2 flow = normalize(bed.gb*2.0-1.0+vec2(0.0001));
  vec2 crossFlow=vec2(-flow.y,flow.x);
  vec2 q=vec2(dot(p,flow),dot(p,crossFlow));
  float bend=1.1*sin(p.x*0.21+p.y*0.19-time*0.24)+0.72*sin(p.y*0.31-p.x*0.23-time*0.15);
  q+=vec2(bend,bend*0.54);
  vec2 slope=wave(q,vec2(0.85,1.5),0.82,0.025)+wave(q,vec2(2.13,-1.32),1.25,0.017)
    +wave(q,vec2(3.84,2.69),2.3,0.008)+wave(q,vec2(6.72,-3.20),3.14,0.007)
    +wave(q+0.23*sin(q.yx),vec2(9.7,4.25),4.3,0.004);
  vec2 gradient=(flow*slope.x+crossFlow*slope.y)*(0.55+0.45*bed.r);
  float foam=0.0;
  for (int i=0; i<4; i++) {
    vec4 hull=wakes[i]; float len=length(hull.zw);
    if (len<1.0) continue;
    vec2 offset=p-hull.xy, heading=hull.zw/len, side=vec2(-heading.y,heading.x);
    float astern=-dot(offset,heading), across=dot(offset,side);
    float trail=astern+len*0.40;
    float reach=len*1.2;
    float band=abs(across)-(min(trail,len*0.65)*0.18+trail*0.16+0.22);
    float envelope=wakeActivity*exp(-abs(band)*1.6)*smoothstep(0.0,1.6,trail)*(1.0-smoothstep(len*0.3,reach,trail));
    float phase=band*6.2+sin(trail*0.6-time*0.65)*0.33;
    gradient+=side*sign(across)*cos(phase)*envelope*0.09;
    foam+=envelope*pow(0.5+0.5*cos(phase),5.0)*0.11;
  }
  vec3 V=normalize(cameraPosition-vWPos);
  vec3 N=normalize(vec3(-gradient.x,1.0,-gradient.y));
  float facing=clamp(dot(N,V),0.0,1.0);
  float fres=0.032+0.93*pow(1.0-facing,4.1);
  vec3 R=reflect(-V,N);
  vec3 sky=mix(skyHor,skyTop,clamp(R.y*1.6,0.0,1.0));
  vec3 refl=sky;
  if (useRefl>0.5) {
    vec2 screenNormal=mat2(viewMatrix[0].xy,viewMatrix[2].xy)*N.xz;
    vec2 uv=vUvR.xy/vUvR.w + screenNormal*(0.041+0.030*facing);
    vec2 fade=smoothstep(vec2(0.0),vec2(0.025),uv)*(1.0-smoothstep(vec2(0.975),vec2(1.0),uv));
    refl=mix(sky,texture2D(tRefl,clamp(uv,0.002,0.998)).rgb,fade.x*fade.y);
  }
  float shadow=getShadowMask();
  vec3 body=mix(shallow,deep,smoothstep(0.0,0.75,bed.r))*(0.73+0.27*sunDir.y)*amb;
  body*=mix(0.50,1.0,shadow);
  vec3 H=normalize(sunDir+V);
  float nh=max(dot(N,H),0.0);
  float spec=pow(nh,390.0)*0.62+pow(nh,2900.0)*2.1;
  vec3 col=mix(body,refl,fres)+sunColor*keyStrength*shadow*spec + foam*amb*vec3(0.7,0.74,0.66);
  #if NUM_POINT_LIGHTS > 0
    if (amb<0.7) {
      vec3 pv=(viewMatrix*vec4(vWPos,1.0)).xyz;
      vec3 nv=mat3(viewMatrix)*N, vv=normalize(-pv);
      for (int i=0; i<NUM_POINT_LIGHTS; i++) {
        vec3 toLamp=pointLights[i].position-pv;
        float dist=length(toLamp);
        vec3 halfway=normalize(vv+toLamp/max(dist,0.01));
        float fade=getDistanceAttenuation(dist,pointLights[i].distance,pointLights[i].decay);
        col+=pointLights[i].color*fade*(0.12+1.7*pow(max(dot(halfway,nv),0.0),96.0));
      }
    }
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
