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
  // rot: {boneName: [xDeg, yDeg, zDeg]}, root: [dx,dy,dz] offset applied at the first bone. Fills this.world.
  solve(rot = {}, root = [0, 0, 0]) {
    for (const b of this.order) {
      const r = rot[b.name];
      if (r) _q.setFromEuler(_e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'YXZ')); else _q.identity();
      if (b.p < 0) _v.set(b.pos[0] + root[0], b.pos[1] + root[1], b.pos[2] + root[2]);
      else { const pp = this.bones[b.p].pos; _v.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]); }
      _m.compose(_v, _q, _s);
      if (b.p < 0) this.world[b.i].copy(_m); else this.world[b.i].multiplyMatrices(this.world[b.p], _m);
    }
    return this.world;
  }
  // skinning matrices = world * inverse(bind)  (bind is a pure translation)
  pose(rot, root) {
    return this.solve(rot, root).map((w, i) => { const p = this.bones[i].pos; return w.clone().multiply(_m.makeTranslation(-p[0], -p[1], -p[2])); });
  }
}

// clips: [{ name, frames, fn(t in [0,1)) -> { rot, root } }]
// Each bone takes three texels (the rows of its 3x4 matrix). Rigs with legs add six more a row:
// the posed hip, knee and ankle of both legs, which the cloth shader collides with.
const LEG_JOINTS = ['lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot'];
export function bakeRig(rig, clips) {
  const rows = clips.reduce((a, c) => a + c.frames, 0);
  const legs = LEG_JOINTS.every((n) => n in rig.index) ? LEG_JOINTS.map((n) => rig.index[n]) : [];
  const W = rig.n * 3 + legs.length; const data = new Float32Array(W * rows * 4);
  const map = {}; let row = 0;
  for (const c of clips) {
    map[c.name] = { row, frames: c.frames };
    if (c.stride) Object.assign(map[c.name], { stride: c.stride, speed: c.speed });
    for (let f = 0; f < c.frames; f++) {
      const { rot, root } = c.fn(f / c.frames);
      const world = rig.solve(rot, root || [0, 0, 0]); let o = row * W * 4;
      for (let b = 0; b < rig.n; b++) {
        const e = world[b].elements, p = rig.bones[b].pos;
        for (let k = 0; k < 3; k++) {
          data[o++] = e[k]; data[o++] = e[4 + k]; data[o++] = e[8 + k];
          data[o++] = e[12 + k] - e[k] * p[0] - e[4 + k] * p[1] - e[8 + k] * p[2];
        }
      }
      for (const b of legs) { const e = world[b].elements; data[o++] = e[12]; data[o++] = e[13]; data[o++] = e[14]; o++; }
      row++;
    }
  }
  const tex = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { tex, clips: map, rig, legs: legs.length ? rig.n * 3 : -1 };
}

const SKIN_PARS = /* glsl */`
attribute vec4 aBoneIdx; attribute vec4 aBoneW;
attribute vec4 iClip; // row, frames, phase, rate
#ifdef QM_WALK_BLEND
attribute vec2 iFrom; // outgoing frame and its remaining weight
#endif
uniform highp sampler2D uBones; uniform float uTime;
mat3x4 qmBone(int b, int r) { int x = b * 3; return mat3x4(texelFetch(uBones, ivec2(x, r), 0), texelFetch(uBones, ivec2(x + 1, r), 0), texelFetch(uBones, ivec2(x + 2, r), 0)); }
int qmR0, qmR1; float qmF;
void qmFrame() {
  float fr = fract(iClip.z + uTime * iClip.w) * iClip.y; float f0 = floor(fr);
  qmR0 = int(iClip.x + f0); qmR1 = int(iClip.x + mod(f0 + 1.0, iClip.y)); qmF = fr - f0;
}
vec3 qmJoint(int x) {
  vec3 p = mix(texelFetch(uBones, ivec2(x, qmR0), 0).xyz, texelFetch(uBones, ivec2(x, qmR1), 0).xyz, qmF);
  #ifdef QM_WALK_BLEND
  if (iFrom.y > 0.0) p = mix(p, texelFetch(uBones, ivec2(x, int(iFrom.x)), 0).xyz, iFrom.y);
  #endif
  return p;
}
mat4 qmSkin() {
  qmFrame();
  mat3x4 S = mat3x4(0.0);
  for (int k = 0; k < 4; k++) {
    float w = aBoneW[k]; if (w <= 0.0) continue; int b = int(aBoneIdx[k] + 0.5);
    mat3x4 pose = qmBone(b, qmR0) * (1.0 - qmF) + qmBone(b, qmR1) * qmF;
    #ifdef QM_WALK_BLEND
    if (iFrom.y > 0.0) pose = pose * (1.0 - iFrom.y) + qmBone(b, int(iFrom.x)) * iFrom.y;
    #endif
    S += w * pose;
  }
  return mat4(vec4(S[0].x, S[1].x, S[2].x, 0.0), vec4(S[0].y, S[1].y, S[2].y, 0.0), vec4(S[0].z, S[1].z, S[2].z, 0.0), vec4(S[0].w, S[1].w, S[2].w, 1.0));
}`;

// Hanging cloth (vertices flagged with +32 in their material id) never lets a leg through: each
// point slides along its outward direction until it clears the posed thighs and shins. Wide soft
// shoulders around a leg make the cloth hang from it like a drape instead of wrapping it.
const CLOTH_PARS = /* glsl */`
uniform float uHipY; // rest height of the hip joints
uniform vec4 uLegR; // leg radius at hip, knee and ankle; squared width/depth ratio of the garment
vec3 qmJ[6]; float qmLayer; // outer layers keep clear of the skirt under them
float qmClear(vec3 p, vec3 d, vec3 a, vec3 b, float ra, float rb) {
  vec3 ab = b - a, w = p - a; float L2 = dot(ab, ab), k = dot(d, ab), e = dot(d, w);
  float s = clamp((dot(ab, w) - k * e) / max(L2 - k * k, L2 * 0.03), 0.0, 1.0), t = s * k - e;
  float r = mix(ra, rb, s), m = length(w + t * d - s * ab) / r;
  return max(t + r * exp(-0.9 * m * m) + qmLayer, 0.0) * (1.0 - smoothstep(1.2, 2.5, m));
}
float qmPush(vec3 p, vec3 d) {
  float l = max(qmClear(p, d, qmJ[0], qmJ[1], uLegR.x, uLegR.y), qmClear(p, d, qmJ[1], qmJ[2], uLegR.y, uLegR.z));
  float r = max(qmClear(p, d, qmJ[3], qmJ[4], uLegR.x, uLegR.y), qmClear(p, d, qmJ[4], qmJ[5], uLegR.y, uLegR.z));
  return min(max(l, r), 0.34);
}
vec3 qmDrape(inout vec3 n, vec3 p, vec3 rest, float tilt) {
  for (int i = 0; i < 6; i++) qmJ[i] = qmJoint(QM_CLOTH + i);
  float mat = floor(aDroop.w * 127.0 + 0.5) - 32.0; qmLayer = mat == 2.0 ? 0.0 : mat == 1.0 ? 0.014 : mat == 11.0 ? 0.01 : 0.02;
  vec3 d = normalize(mat3(gSkin) * vec3(rest.x, 0.0, rest.z * uLegR.w) + vec3(0.0, 0.0, 1e-4));
  float k = smoothstep(0.0, 0.2, uHipY - rest.y); // nothing to clear right at the hip joint
  float h = k * qmPush(p, d);
  if (tilt > 0.5) { // the surface normal follows the drape
    vec3 u = normalize(cross(d, vec3(0.0, 1.0, 0.001))), v = cross(u, d); const float e = 0.025;
    n = normalize(n - u * ((k * qmPush(p + u * e, d) - h) / e) - v * ((k * qmPush(p + v * e, d) - h) / e));
  }
  return p + d * h + vec3(0.0, 1.2 * h * h, 0.0);
}`;

// Patch a material (MeshStandardMaterial or MeshDepthMaterial) for instanced skinning.
// extraPars / extraColor let the human material select colours per vertex group.
export function skinPatch(mat, uniforms, { extraPars = '', afterColor = '', fragPars = '', fragMap = '', fragRough = '', fragLights = '', fragNormal = '', key = '', droop = false, afterBegin = '', walkBlend = false, cloth = -1 } = {}) {
  if (cloth >= 0) mat.defines = { ...mat.defines, QM_CLOTH: cloth };
  if (walkBlend) {
    mat.defines = { ...mat.defines, QM_WALK_BLEND: 1 };
    mat.defaultAttributeValues = { ...mat.defaultAttributeValues, iFrom: [0, 0] };
  }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${SKIN_PARS}\n${extraPars}\nmat4 gSkin;${droop ? '\nattribute vec4 aDroop;' : ''}${cloth >= 0 ? CLOTH_PARS : ''}`);
    const DRAPE = (tilt) => (cloth >= 0 ? `\nif (aDroop.w > 0.248) qmPos = qmDrape(objectNormal, qmPos, position, ${tilt});` : '');
    const DROOP = (droop ? '\ntransformed += -mat3(gSkin) * (aDroop.xyz * 0.25) + vec3(0.0, -length(aDroop.xyz) * 0.25, 0.0);' : '') + (afterBegin ? '\n' + afterBegin : '');
    const depthLike = mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial;
    if (!depthLike && sh.vertexShader.includes('#include <beginnormal_vertex>')) {
      sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `gSkin = qmSkin();\nvec3 objectNormal = normalize(mat3(gSkin) * normal);\nvec3 qmPos = (gSkin * vec4(position, 1.0)).xyz;${DRAPE('1.0')}\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif`);
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = qmPos;${DROOP}`);
    } else {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `gSkin = qmSkin();\nvec3 qmPos = (gSkin * vec4(position, 1.0)).xyz;${cloth >= 0 ? '\nvec3 objectNormal = vec3(0.0);' : ''}${DRAPE('0.0')}\nvec3 transformed = qmPos;${DROOP}`);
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
