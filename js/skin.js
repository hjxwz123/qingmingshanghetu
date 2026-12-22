import * as THREE from './three.js';

// GPU instanced skinning: bone matrices for every animation frame are baked into a float texture.
// Each instance picks a clip row range + phase; the vertex shader blends two frames and up to 4 bone influences.

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const D2R = Math.PI / 180;

export class Rig {
  // bones: [{ name, parent: name|null, pos: [x,y,z] }] in bind pose (world space, no rotations)
  constructor(bones) {
    this.bones = bones.map((b, i) => ({ ...b, i }));
    this.index = Object.fromEntries(this.bones.map((b) => [b.name, b.i]));
    for (const b of this.bones) b.p = b.parent == null || this.index[b.parent] == null ? -1 : this.index[b.parent];
    this.n = this.bones.length;
    // evaluate parents before children whatever order the bones come in
    this.order = []; const seen = new Set(); const visit = (b) => { if (seen.has(b.i)) return; if (b.p >= 0) visit(this.bones[b.p]); seen.add(b.i); this.order.push(b); }; for (const b of this.bones) visit(b);
    this.world = this.bones.map(() => new THREE.Matrix4());
  }
  // rot: {boneName: [xDeg, yDeg, zDeg]}, root: [dx,dy,dz] offset applied at the first bone
  pose(rot = {}, root = [0, 0, 0]) {
    for (const b of this.order) {
      const r = rot[b.name];
      if (r) _q.setFromEuler(_e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'YXZ')); else _q.identity();
      if (b.p < 0) _v.set(b.pos[0] + root[0], b.pos[1] + root[1], b.pos[2] + root[2]);
      else { const pp = this.bones[b.p].pos; _v.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]); }
      _m.compose(_v, _q, _s);
      if (b.p < 0) this.world[b.i].copy(_m); else this.world[b.i].multiplyMatrices(this.world[b.p], _m);
    }
    // skinning matrix = world * inverse(bind)  (bind is a pure translation)
    return this.world.map((w, i) => { const p = this.bones[i].pos; return w.clone().multiply(_m.makeTranslation(-p[0], -p[1], -p[2])); });
  }
}

// clips: [{ name, frames, fn(t in [0,1)) -> { rot, root } }]
export function bakeRig(rig, clips) {
  const rows = clips.reduce((a, c) => a + c.frames, 0);
  const W = rig.n * 4; const data = new Float32Array(W * rows * 4);
  const map = {}; let row = 0;
  for (const c of clips) {
    map[c.name] = { row, frames: c.frames };
    if (c.stride) map[c.name].stride = c.stride;
    for (let f = 0; f < c.frames; f++) {
      const { rot, root } = c.fn(f / c.frames);
      const mats = rig.pose(rot, root || [0, 0, 0]);
      for (let b = 0; b < rig.n; b++) {
        const e = mats[b].elements; // column-major: column k = e[4k..4k+3]
        for (let k = 0; k < 4; k++) { const o = ((row * W) + b * 4 + k) * 4; data[o] = e[k * 4]; data[o + 1] = e[k * 4 + 1]; data[o + 2] = e[k * 4 + 2]; data[o + 3] = e[k * 4 + 3]; }
      }
      row++;
    }
  }
  const tex = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { tex, clips: map, rig };
}

const SKIN_PARS = /* glsl */`
attribute vec4 aBoneIdx; attribute vec4 aBoneW;
attribute vec4 iClip; // row, frames, phase, rate
#ifdef QM_WALK_BLEND
attribute vec2 iFrom; // outgoing frame and its remaining weight
#endif
uniform highp sampler2D uBones; uniform float uTime;
mat4 qmBone(int b, int r) { int x = b * 4; return mat4(texelFetch(uBones, ivec2(x, r), 0), texelFetch(uBones, ivec2(x + 1, r), 0), texelFetch(uBones, ivec2(x + 2, r), 0), texelFetch(uBones, ivec2(x + 3, r), 0)); }
mat4 qmSkin() {
  float fr = fract(iClip.z + uTime * iClip.w) * iClip.y;
  float f0 = floor(fr); float f1 = mod(f0 + 1.0, iClip.y); float ft = fr - f0;
  int r0 = int(iClip.x + f0), r1 = int(iClip.x + f1);
  mat4 S = mat4(0.0);
  for (int k = 0; k < 4; k++) {
    float w = aBoneW[k]; if (w <= 0.0) continue; int b = int(aBoneIdx[k] + 0.5);
    mat4 pose = qmBone(b, r0) * (1.0 - ft) + qmBone(b, r1) * ft;
    #ifdef QM_WALK_BLEND
    if (iFrom.y > 0.0) pose = pose * (1.0 - iFrom.y) + qmBone(b, int(iFrom.x)) * iFrom.y;
    #endif
    S += w * pose;
  }
  return S;
}`;

// Patch a material (MeshStandardMaterial or MeshDepthMaterial) for instanced skinning.
// extraPars / extraColor let the human material select colours per vertex group.
export function skinPatch(mat, uniforms, { extraPars = '', afterColor = '', fragPars = '', fragMap = '', fragRough = '', fragLights = '', fragNormal = '', key = '', droop = false, afterBegin = '', walkBlend = false } = {}) {
  if (walkBlend) {
    mat.defines = { ...mat.defines, QM_WALK_BLEND: 1 };
    mat.defaultAttributeValues = { ...mat.defaultAttributeValues, iFrom: [0, 0] };
  }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${SKIN_PARS}\n${extraPars}\nmat4 gSkin;${droop ? '\nattribute vec4 aDroop;' : ''}`);
    const DROOP = (droop ? '\ntransformed += -mat3(gSkin) * (aDroop.xyz * 0.25) + vec3(0.0, -length(aDroop.xyz) * 0.25, 0.0);' : '') + (afterBegin ? '\n' + afterBegin : '');
    const depthLike = mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial;
    if (!depthLike && sh.vertexShader.includes('#include <beginnormal_vertex>')) {
      sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `gSkin = qmSkin();\nvec3 objectNormal = normalize(mat3(gSkin) * normal);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif`);
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = (gSkin * vec4(position, 1.0)).xyz;${DROOP}`);
    } else {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `gSkin = qmSkin();\nvec3 transformed = (gSkin * vec4(position, 1.0)).xyz;${DROOP}`);
    }
    if (afterColor) sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>\n${afterColor}`);
    if (fragPars) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${fragPars}`);
    if (fragMap) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', fragMap);
    if (fragNormal) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', fragNormal);
    if (fragLights) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + fragLights);
    if (fragRough) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', fragRough).replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;');
  };
  mat.customProgramCacheKey = () => key || ('qmskin' + (fragMap ? 'h' : '') + (afterColor ? 'c' : ''));
  return mat;
}

// helper: weights from (bone, weight) pairs -> top-4 normalized
export function packWeights(pairs) {
  const m = new Map(); for (const [b, w] of pairs) if (w > 1e-4) m.set(b, (m.get(b) || 0) + w);
  const arr = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const s = arr.reduce((a, x) => a + x[1], 0) || 1;
  const idx = [0, 0, 0, 0], w = [0, 0, 0, 0]; arr.forEach(([b, ww], k) => { idx[k] = b; w[k] = ww / s; });
  if (!arr.length) { w[0] = 1; }
  return [idx, w];
}
