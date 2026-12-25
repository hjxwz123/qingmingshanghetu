import * as THREE from './three.js';
import { Rig, bakeRig, skinPatch } from './skin.js';
import { makeOrnament, attachOrnament } from './costume.js';
import { walkingClips, isWalk } from './gait.js';
import { HUMAN_CLIPS, socialPose } from './humans.js';
import { shrink } from './pbr.js';

// Realistic people: MakeHuman (CC0) bodies posed into the scene rig, Song-dynasty garments, baked offline (tools/mh).
const BASE0 = 'assets/people/';
export const MAT = { skin: 0, c1: 1, c2: 2, c3: 3, hair: 4, straw: 5, gauze: 6, eye: 7, brow: 8, cord: 9, sole: 10 };

function geometry(buf, L) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float16BufferAttribute(new Uint16Array(buf, L.p, L.n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, L.nr, L.n * 4), 4, true));
  g.setAttribute('uv', new THREE.Float16BufferAttribute(new Uint16Array(buf, L.uv, L.n * 2), 2));
  g.setAttribute('aBoneIdx', new THREE.BufferAttribute(new Uint8Array(buf, L.bi, L.n * 4), 4));
  g.setAttribute('aBoneW', new THREE.BufferAttribute(new Uint8Array(buf, L.bw, L.n * 4), 4, true));
  g.setAttribute('aDroop', new THREE.BufferAttribute(new Int8Array(buf, L.dr, L.n * 4), 4, true)); // xyz droop, w material id
  g.setIndex(new THREE.BufferAttribute(L.i32 ? new Uint32Array(buf, L.i, L.ni) : new Uint16Array(buf, L.i, L.ni), 1));
  g.computeBoundingSphere();
  return g;
}

// Mark the cloth that hangs below the hips (skirts, robe and tunic hems, belt pendants) for the
// drape in skin.js, and measure the legs it has to clear.
function markCloth(geoms, T, female) {
  const at = Object.fromEntries(T.rig.map(([n], i) => [n, i])), pos = Object.fromEntries(T.rig.map(([n, , p]) => [n, p]));
  const body = new Set([at.hips, at.spine, at.lThigh, at.rThigh]), hang = new Set(female ? [1, 2, 3, 9, 11, 12, 13] : [1, 3, 9, 11, 12, 13]);
  const top = pos.hips[1] + 0.03; let rx = 0.2, rz = 0.15;
  for (const g of geoms) {
    const { position: P, aDroop: D, aBoneIdx: I, aBoneW: W } = g.attributes;
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i); if (y > top || !hang.has(D.array[i * 4 + 3])) continue;
      let w = 0; for (let k = 0; k < 4; k++) if (body.has(I.array[i * 4 + k])) w += W.array[i * 4 + k];
      if (w < 250) continue;
      D.array[i * 4 + 3] += 32; rx = Math.max(rx, Math.abs(P.getX(i))); rz = Math.max(rz, Math.abs(P.getZ(i)));
    }
  }
  const k = T.hipH / 0.92;
  return new THREE.Vector4(0.112 * k, 0.106 * k, 0.074 * k, (rx * rx) / (rz * rz));
}

// Where this garment is belted and where it ends, for the fold pattern.
function cutOf(g, T) {
  const pos = Object.fromEntries(T.rig.map(([n, , p]) => [n, p])), { position: P, aDroop: D } = g.attributes; let hem = pos.hips[1];
  for (let i = 0; i < P.count; i++) if ((D.array[i * 4 + 3] & 31) === 1) hem = Math.min(hem, P.getY(i));
  return new THREE.Vector4(pos.spine[1], hem, pos.lUp[0], pos.lUp[1]);
}

// The scanned hands are posed with the thumb held out; let it hang beside the fingers.
function relaxHands(geoms, T) {
  const at = Object.fromEntries(T.rig.map(([n], i) => [n, i])), pos = Object.fromEntries(T.rig.map(([n, , p]) => [n, p])), k = T.hipH / 0.92;
  for (const g of geoms) {
    const { position: P, normal: N, aDroop: D, aBoneIdx: I, aBoneW: W } = g.attributes, half = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < P.count; i++) {
      if (D.array[i * 4 + 3] !== 0) continue;
      for (const b of ['lHand', 'rHand']) {
        let w = 0; for (let j = 0; j < 4; j++) if (I.array[i * 4 + j] === at[b]) w += W.array[i * 4 + j] / 255;
        const y = P.getY(i) - pos[b][1] + 0.03 * k, z = P.getZ(i) - pos[b][2] - 0.028 * k; if (w < 0.6 || z < 0) continue;
        const t = Math.min(1, z / (0.032 * k)), a = 0.62 * t * t * (3 - 2 * t), c = Math.cos(a), s = Math.sin(a);
        P.array[i * 3 + 1] = half(pos[b][1] - 0.03 * k + y * c - z * s); P.array[i * 3 + 2] = half(pos[b][2] + 0.028 * k + y * s + z * c);
        const ny = N.array[i * 4 + 1], nz = N.array[i * 4 + 2]; N.array[i * 4 + 1] = ny * c - nz * s; N.array[i * 4 + 2] = ny * s + nz * c;
      }
    }
  }
}

const loadTex = (url, srgb = true) => new Promise((res, rej) => new THREE.TextureLoader().load(url, (t) => { t.image = shrink(t.image); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));

// ---------------------------------------------------------------- material
const VERT = /* glsl */`varying vec3 vCol; varying vec3 vObjN; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat, vHang; varying vec3 vObjP; varying vec4 vMisc;`;
const AFTER_COLOR = /* glsl */`
  float aMat = mod(floor(aDroop.w * 127.0 + 0.5), 32.0);
  vHang = aMat < 1.5 || aDroop.w > 0.248 ? 1.0 : 0.0; // trousers, wraps and collars stay smooth
  vMat = aMat; vObjP = position; vObjN = normal.xyz; vMisc = iMisc;
  vec3 vColor = vec3(1.0);
  if (aMat > 0.5 && aMat < 1.5) vColor.rgb = iCol1;
  else if (aMat > 1.5 && aMat < 2.5) vColor.rgb = iCol2;
  else if (aMat > 2.5 && aMat < 3.5) vColor.rgb = iCol3;
  else if (aMat > 3.5 && aMat < 4.5) vColor.rgb = vec3(0.022, 0.018, 0.016);
  else if (aMat > 4.5 && aMat < 5.5) vColor.rgb = vec3(0.46, 0.36, 0.2) * (0.85 + 0.3 * iMisc.z);
  else if (aMat > 5.5 && aMat < 6.5) vColor.rgb = vec3(0.018, 0.017, 0.018);
  else if (aMat > 8.5 && aMat < 9.5) vColor.rgb = vec3(0.3, 0.24, 0.16);
  else if (aMat > 14.5) vColor.rgb = vec3(0.115,0.077,0.061);
  else if (aMat > 13.5) vColor.rgb = iCol3 * 0.72;
  else if (aMat > 12.5) vColor.rgb = vec3(0.57, 0.34, 0.13);
  else if (aMat > 11.5) vColor.rgb = vec3(0.30, 0.53, 0.40);
  else if (aMat > 10.5) vColor.rgb = vec3(0.7, 0.67, 0.58);
  else if (aMat > 9.5) vColor.rgb = vec3(0.09, 0.075, 0.06);
  vCol = vColor;`;
const FRAG_PARS = /* glsl */`varying vec3 vCol; varying vec3 vObjN; uniform sampler2D uFabD, uFabN, uSkinN; uniform float uFabK, uSkinNK; varying float vMat, vHang; varying vec3 vObjP; varying vec4 vMisc; uniform sampler2D uParts; float gMetal; float gSkin; float gFold = 0.0, gFoldH = 0.0;
  float ph(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float vnoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(ph(i), ph(i + vec3(1,0,0)), f.x), mix(ph(i + vec3(0,1,0)), ph(i + vec3(1,1,0)), f.x), f.y), mix(mix(ph(i + vec3(0,0,1)), ph(i + vec3(1,0,1)), f.x), mix(ph(i + vec3(0,1,1)), ph(i + vec3(1,1,1)), f.x), f.y), f.z); }
  vec2 fabUV(out float fade) { vec3 a = abs(vObjN); vec2 uv = a.x > a.y && a.x > a.z ? vObjP.zy : a.y > a.z ? vObjP.xz : vObjP.xy; uv *= 4.2; fade = 1.0 - smoothstep(0.08, 0.35, length(fwidth(uv))); return uv; }
  // Folds of hanging cloth in metres, from the resting garment: gathers that open toward the hem, slack
  // above the belt, and slanted creases down the sleeves. The crease mask darkens the valleys.
  uniform vec4 uCut; // belt height, hem height, shoulder half width, shoulder height
  float ridge(float x) { return 1.0 - abs(2.0 * fract(x) - 1.0); }
  float folds(vec3 p, float seed, out float crease) {
    float a = atan(p.x, p.z * 1.35), sx = abs(p.x), arm = smoothstep(-0.085, -0.03, sx - uCut.z - 0.15 * max(uCut.w - p.y, 0.0));
    float drop = clamp((uCut.x - p.y) / max(uCut.x - uCut.y, 0.05), 0.0, 1.0), below = smoothstep(uCut.x + 0.01, uCut.x - 0.05, p.y);
    float w = vnoise(vec3(a * 1.6, p.y * 2.3, seed * 9.0));
    float g1 = ridge(a * 1.75 + 0.9 * w + seed), g2 = ridge(a * 3.3 - 0.7 * w + p.y * 0.5 + seed * 3.0);
    float skirt = (0.35 + 0.65 * drop) * (0.0125 * smoothstep(0.05, 0.95, g1) + 0.004 * smoothstep(0.1, 0.95, g2));
    float slack = vnoise(vec3(p.x * 10.0, p.y * 12.0 - sx * 11.0, p.z * 7.0 + seed * 5.0));
    float torso = 0.016 * smoothstep(0.25, 0.8, slack) + 0.006 * vnoise(vec3(a * 6.0, p.y * 9.0, seed));
    float u = uCut.w - p.y, tw = atan(p.z, sx - uCut.z - 0.15 * u);
    float s1 = ridge(u * 7.5 + tw * 0.2 + 0.7 * vnoise(vec3(tw, u * 6.0, seed * 7.0))), bend = exp(-pow((u - 0.3) * 6.5, 2.0)) + 0.8 * exp(-pow((u - 0.52) * 9.0, 2.0));
    float sleeve = (0.25 + bend) * 0.0085 * smoothstep(0.1, 0.9, s1) + 0.005 * vnoise(vec3(tw * 1.7, u * 5.0, seed * 3.0));
    float h = mix(mix(torso, skirt, below), sleeve, arm);
    crease = mix(mix(1.0 - smoothstep(0.1, 0.55, slack), (1.0 - smoothstep(0.0, 0.55, g1)) * (0.3 + 0.7 * drop), below), (1.0 - smoothstep(0.0, 0.5, s1)) * min(bend, 1.0), arm);
    return h;
  }
  vec3 bumpH(vec3 N, vec3 p, float h, float face) { vec3 sx = dFdx(p), sy = dFdy(p), r1 = cross(sy, N), r2 = cross(N, sx); float det = dot(sx, r1) * face; vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); float d = abs(det); g *= min(1.0, 1.1 * d / max(length(g), 1e-9)); return normalize(d * N - g + N * 1e-9); }
  vec3 perturbUV(vec3 N, vec3 p, vec2 uv, vec3 mapN) { vec3 q0 = dFdx(p), q1 = dFdy(p); vec2 st0 = dFdx(uv), st1 = dFdy(uv); vec3 q1p = cross(q1, N), q0p = cross(N, q0); vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y; float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det); return normalize(T * (mapN.x * sc) + B * (mapN.y * sc) + N * mapN.z); } `;
const FRAG_MAP = /* glsl */`
  gSkin = 0.0; diffuseColor.rgb *= vCol;
  if (vMat < 0.5) {
    vec3 sk = texture2D(map, vMapUv).rgb;
    // weathered complexion: sun tan (iMisc.y < 1 darker), slightly desaturated, warm
    float tone = vMisc.y; vec3 tan = vec3(0.84, 0.72, 0.6);
    sk = mix(sk, sk * tan, clamp((1.08 - tone) * 2.0, 0.0, 1.0)) * (0.8 + 0.2 * tone);
    float l = dot(sk, vec3(0.3, 0.59, 0.11)); sk = mix(vec3(l), sk, 0.78) * vec3(1.0, 0.97, 0.94);
    diffuseColor.rgb = sk; gSkin = 1.0;
  } else if (vMat > 14.5) {
    float edge = sin(3.14159*clamp(vMapUv.y,0.0,1.0));
    float hairs = sin(145.0*vMapUv.x-3.1*vMapUv.y);
    diffuseColor.a = 0.30 + 0.55*edge + 0.12*hairs;
  } else if (vMat > 6.5 && vMat < 7.5) {
    vec4 t = texture2D(uParts, vMapUv); if (t.a < 0.5) discard; diffuseColor.rgb = t.rgb * 0.9;
  } else if (vMat > 7.5 && vMat < 8.5) {
    vec4 t = texture2D(uParts, vMapUv); if (t.a < 0.06) discard; diffuseColor.rgb = t.rgb * 0.8; diffuseColor.a = t.a;
  } else if ((vMat > 0.5 && vMat < 3.5) || (vMat > 10.5 && vMat < 11.5)) {
    // woven hemp / ramie / silk: thread grid + slubs + low-frequency wear
    vec2 wv = vMapUv * vec2(900.0, 900.0);
    float weave = 0.5 + 0.25 * sin(wv.x) * sin(wv.y) + 0.25 * sin(wv.x * 0.37 + wv.y * 0.11);
    float slub = vnoise(vec3(vMapUv * vec2(160.0, 40.0), 1.0));
    float wear = vnoise(vObjP * 13.0) * 0.5 + vnoise(vObjP * 47.0) * 0.5;
    float fw = clamp(1.0 - length(fwidth(wv)) * 0.35, 0.0, 1.0); float ffade; vec2 fuv = fabUV(ffade); float fab = texture2D(uFabD, fuv).r; diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * fab, ffade * uFabK);
    diffuseColor.rgb *= (0.93 + fw * (0.06 * weave - 0.03) + 0.06 * (slub - 0.5)) * (0.95 + 0.07 * wear);
    // Ribbon UVs run across the width of Song collars, belts and cuffs.
    // Dyed silk gets a paired selvage and a woven lozenge between the borders.
    if (vMat > 2.5 && vMat < 3.5) {
      float across = min(vMapUv.x, 1.0-vMapUv.x);
      float edge = 1.0-smoothstep(0.018,0.043,abs(across-0.13));
      float stripe = 1.0-smoothstep(0.013,0.032,abs(across-0.055));
      vec2 cell = abs(fract(vMapUv*vec2(1.0,14.0))-0.5);
      float motif = 1.0-smoothstep(0.025,0.078,abs(cell.x*1.8+cell.y-0.39));
      float visible = 1.0-smoothstep(0.04,0.17,fwidth(vMapUv.x)+fwidth(vMapUv.y)*5.0);
      vec3 thread = mix(vCol,vec3(0.67,0.48,0.26),0.61);
      diffuseColor.rgb = mix(diffuseColor.rgb,thread,visible*(0.62*edge+0.42*stripe+0.34*motif));
    }
    // folds: the height drives the normal later, the valleys lose light here
    gFold = vHang * (1.0 - smoothstep(14.0, 38.0, vViewPosition.z));
    if (gFold > 0.01) { float cr; gFoldH = folds(vObjP, vMisc.z, cr); diffuseColor.rgb *= 1.0 - 0.3 * cr * gFold; }
    // dust toward the hem
    float dust = (1.0 - smoothstep(0.05, 0.55, vObjP.y)) * vMisc.w; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.28), dust * 0.35);
  } else if (vMat > 3.5 && vMat < 4.5) {
    float strand = sin(vMapUv.x * 1400.0 + sin(vMapUv.y * 60.0) * 3.0) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.97 + (strand-0.5)*0.20*(1.0-smoothstep(0.1,1.4,fwidth(vMapUv.x)*1400.0));
  } else if (vMat > 4.5 && vMat < 5.5) {
    vec2 sv = vMapUv * vec2(260.0, 90.0);
    diffuseColor.rgb *= 0.78 + 0.32 * abs(sin(sv.x + sin(sv.y) * 0.8)) * (0.8 + 0.4 * vnoise(vObjP * 40.0));
  } else if (vMat > 5.5 && vMat < 6.5) {
    vec2 gv = vMapUv * 1400.0; float yarn = sin(gv.x)*sin(gv.y); diffuseColor.rgb *= 0.98 + 0.10*yarn*(1.0-smoothstep(0.1,1.4,length(fwidth(gv))));
  }`;
const FRAG_ROUGH = /* glsl */`
  float roughnessFactor = 0.88; gMetal = 0.0;
  if (vMat < 0.5) roughnessFactor = 0.52 + 0.12 * vnoise(vObjP * 260.0);
  else if (vMat > 6.5 && vMat < 7.5) roughnessFactor = 0.12;
  else if (vMat > 3.5 && vMat < 4.5) roughnessFactor = 0.62;
  else if (vMat > 5.5 && vMat < 6.5) roughnessFactor = 0.81;
  else if (vMat > 13.5) roughnessFactor = 0.92;
  else if (vMat > 12.5) { roughnessFactor = 0.34; gMetal = 0.72; }
  else if (vMat > 11.5) roughnessFactor = 0.27;`;
const FRAG_NORMAL = /* glsl */`
  #include <normal_fragment_maps>
  if (vMat < 0.5) {
    // pores / fine skin relief, only noticeable up close
    vec3 q = vObjP * 900.0; float e = 0.6;
    vec3 gpn = vec3(vnoise(q + vec3(e,0,0)) - vnoise(q - vec3(e,0,0)), vnoise(q + vec3(0,e,0)) - vnoise(q - vec3(0,e,0)), vnoise(q + vec3(0,0,e)) - vnoise(q - vec3(0,0,e)));
    normal = normalize(normal - (mat3(viewMatrix) * gpn) * (uSkinNK > 0.0 ? 0.03 : 0.08));
    if (uSkinNK > 0.0) { vec3 sn = texture2D(uSkinN, vMapUv).xyz * 2.0 - 1.0; sn.xy *= uSkinNK; normal = perturbUV(normal, -vViewPosition, vMapUv, normalize(sn)); }
  } else if ((vMat > 0.5 && vMat < 3.5) || (vMat > 10.5 && vMat < 11.5)) {
    if (gFold > 0.01) normal = bumpH(normal, -vViewPosition, gFoldH * gFold, faceDirection);
    vec3 q = vObjP * 40.0; float e = 0.35;
    vec3 gpn = vec3(vnoise(q + vec3(e,0,0)) - vnoise(q - vec3(e,0,0)), vnoise(q + vec3(0,e,0)) - vnoise(q - vec3(0,e,0)), vnoise(q + vec3(0,0,e)) - vnoise(q - vec3(0,0,e)));
    normal = normalize(normal - (mat3(viewMatrix) * gpn) * 0.085);
    float ffade; vec2 fuv = fabUV(ffade);
    if (ffade > 0.01) { vec3 mn = texture2D(uFabN, fuv).xyz * 2.0 - 1.0; mn.xy *= 0.58 * ffade; normal = perturbUV(normal, -vViewPosition, fuv, normalize(mn)); }
  }`;
const FRAG_LIGHTS = /* glsl */`
  {
    vec3 Vv = normalize(vViewPosition); float ndv = clamp(dot(normal, Vv), 0.0, 1.0);
    if (gSkin > 0.5) {
      // subsurface: red light bleeding through thin flesh, softened terminator, faint peach fuzz at grazing angles
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.16, 0.055, 0.03) * (0.5 + 0.5 * (1.0 - ndv));
      reflectedLight.directDiffuse *= vec3(1.0, 0.96, 0.93);
      reflectedLight.indirectSpecular += vec3(0.02, 0.016, 0.014) * pow(1.0 - ndv, 4.0);
    } else if ((vMat > 0.5 && vMat < 3.5) || (vMat > 10.5 && vMat < 11.5)) {
      reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(1.0 - ndv, 3.0) * 0.3;
    } else if (vMat > 3.5 && vMat < 4.5) {
      reflectedLight.indirectSpecular += vec3(0.05, 0.045, 0.04) * pow(1.0 - ndv, 2.0);
    }
  }`;

export function makePeopleMaterial(bake, skinTex, partsTex, uTime, fab = null, fabK = 1, skinN = null, legR = null, cut = null, hipY = 0.86) {
  const U = { uBones: { value: bake.tex }, uTime, uParts: { value: partsTex }, uFabD: { value: fab ? fab.d : partsTex }, uFabN: { value: fab ? fab.n : partsTex }, uFabK: { value: fab ? fabK : 0 }, uSkinN: { value: skinN || partsTex }, uSkinNK: { value: skinN ? 1.0 : 0.0 }, uLegR: { value: legR }, uHipY: { value: hipY }, uCut: { value: cut || new THREE.Vector4(0.95, 0.5, 0.17, 1.36) } };
  const cloth = legR && bake.legs >= 0 ? bake.legs : -1;
  const mat = new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  skinPatch(mat, U, { extraPars: VERT, afterColor: AFTER_COLOR, fragPars: FRAG_PARS, fragMap: FRAG_MAP, fragRough: FRAG_ROUGH, fragLights: FRAG_LIGHTS, fragNormal: FRAG_NORMAL, key: 'qmpeople', droop: true, walkBlend: true, cloth });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  skinPatch(depth, U, { key: 'qmpeopleD', droop: true, walkBlend: true, cloth });
  mat.userData.depth = depth;
  return mat;
}

// A coarse model for people far down the street: vertices of the same material that fall into one
// small cube are merged and the triangles this flattens are dropped.
function thin(g, cell) {
  const P = g.attributes.position, D = g.attributes.aDroop.array, idx = g.index.array, first = new Map(), to = new Int32Array(P.count), used = [];
  for (let i = 0; i < P.count; i++) {
    const k = Math.round(P.getX(i) / cell) + 64 + 128 * (Math.round(P.getY(i) / cell) + 128 * 2) * 128 + (Math.round(P.getZ(i) / cell) + 64) * 128 + (D[i * 4 + 3] & 31) * 2 ** 34;
    let j = first.get(k); if (j === undefined) { first.set(k, j = used.length); used.push(i); } to[i] = j;
  }
  const out = []; for (let i = 0; i < idx.length; i += 3) { const a = to[idx[i]], b = to[idx[i + 1]], c = to[idx[i + 2]]; if (a !== b && b !== c && a !== c) out.push(a, b, c); }
  const r = new THREE.BufferGeometry();
  for (const n in g.attributes) { const A = g.attributes[n], s = A.itemSize, src = A.array, arr = new src.constructor(used.length * s); used.forEach((v, i) => { for (let c = 0; c < s; c++) arr[i * s + c] = src[v * s + c]; }); const B = new A.constructor(arr, s, A.normalized); B.normalized = A.normalized; r.setAttribute(n, B); }
  r.setIndex(new THREE.BufferAttribute(new Uint16Array(out), 1)); r.boundingSphere = g.boundingSphere; return r;
}

// How each kind of person carries themselves; only these are baked for a template.
function walksOf(name) {
  const b = name.replace(/^rb/, '').toLowerCase();
  if (b === 'child') return ['walk_childish', 'walk_happy'];
  if (b === 'porter') return ['carry'];
  if (b.startsWith('laborer')) return ['walk_masculinity', 'walk_tired', 'walk_normal', 'push', 'pull', 'bearer'];
  if (b === 'hat') return ['walk_tired', 'walk_normal'];
  if (b === 'elder') return ['walk_old', 'walk_proud'];
  if (b === 'merchant') return ['walk_proud', 'walk_normal'];
  if (b === 'scholar') return ['walk_proud', 'walk_scholar'];
  if (b.startsWith('woman')) return ['walk_feminine', 'walk_old'];
  return ['walk_normal', 'walk_happy', 'walk_active', 'walk_notconfident', 'walk_sad'];
}
const GESTURE_SECONDS = { bow_normal: 4.6, bow_old: 5.7, bow_feminine: 5.6, bow_proud: 4.5, guide_normal: 3.2, guide_old: 6, guide_feminine: 5.5, call_normal: 5.7, respond_normal: 3.5 };
const gesturesOf = (name) => { const k = /elder/i.test(name) ? 'old' : /woman/i.test(name) ? 'feminine' : /merchant/i.test(name) ? 'proud' : 'normal';
  return [...new Set([`bow_${k}`, `guide_${k === 'proud' ? 'normal' : k}`, 'bow_old', 'guide_old', 'call_normal', 'respond_normal'])]; };

let _lib = null;
export async function peopleLibrary(Q, uTime, onProgress) {
  const BASE = globalThis.__peopleBase || BASE0;
  if (_lib) return _lib;
  const [meta, buf] = await Promise.all([fetch(BASE + 'people.json').then((r) => r.json()), fetch(BASE + 'people.bin').then((r) => r.arrayBuffer())]);
  // look-dev pages load a few templates instead of the whole cast
  if (globalThis.__peopleOnly) {
    meta.templates = Object.fromEntries(Object.entries(meta.templates).filter(([n]) => globalThis.__peopleOnly.includes(n)));
    const used = new Set(Object.values(meta.templates).map((T) => T.skin)); meta.skins = Object.fromEntries(Object.entries(meta.skins).filter(([k]) => used.has(k)));
  }
  onProgress && onProgress(0.5);
  const parts = await loadTex(BASE + meta.atlas);
  const fabs = {}; await Promise.all(['linen', 'hemp', 'silk'].map(async (f) => { try { const [d, n] = await Promise.all([loadTex(`${BASE}fab_${f}_d.jpg`, false), loadTex(`${BASE}fab_${f}_n.jpg`, false)]); for (const t of [d, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } fabs[f] = { d, n }; } catch (e) { /* optional */ } }));
  const fabricOf = (n) => (/laborer|porter|hat|child/.test(n) ? 'hemp' : /scholar|woman$|woman3/.test(n) ? 'silk' : 'linen');
  const skins = {}; await Promise.all(Object.keys(meta.skins).map(async (s) => { skins[s] = await loadTex(`${BASE}skin_${s}.jpg`); }));
  // per-template textures (Rocketbox: face|body atlas, normal atlas, eyelash alpha)
  const own = {}; await Promise.all(Object.entries(meta.templates).filter(([, T]) => T.skinFile).map(async ([n, T]) => { own[n] = { skin: await loadTex(BASE + T.skinFile), skinN: T.skinNFile ? await loadTex(BASE + T.skinNFile, false) : null, parts: T.partsFile ? await loadTex(BASE + T.partsFile) : null }; }));
  const templates = {};
  for (const [name, T] of Object.entries(meta.templates)) {
    const rig = new Rig(T.rig.map(([n, p, pos]) => ({ name: n, parent: p, pos })));
    const k = T.hipH / 0.95;
    const geoms = T.lods.map(L => geometry(buf, L));
    relaxHands(geoms, T);
    const makeWalk = walkingClips(rig, geoms[0]);
    const clips = [...HUMAN_CLIPS.filter(c => !isWalk(c.name)), ...gesturesOf(name).map(n => ({ name: n, frames: 36, fn: t => socialPose(t, n) }))]
      .map(c => ({ ...c, fn: t => { const pose = c.fn(t); return { rot: pose.rot, root: (pose.root || [0, 0, 0]).map(x => x * k) }; } }));
    for (const n of new Set(['walk', 'walkFast', ...walksOf(name)])) clips.push(...makeWalk({ name: n }));
    const bake = bakeRig(rig, clips);
    const fk = fabricOf(name.replace(/^rb/, '').toLowerCase()); const O = own[name];
    const ornament = makeOrnament(name, geoms[0], T);
    if (ornament) attachOrnament(geoms[0], ornament);
    const legR = markCloth(geoms, T, /woman/i.test(name));
    const material = makePeopleMaterial(bake, O ? O.skin : skins[T.skin], O && O.parts ? O.parts : parts, uTime, fabs[fk] || null, fk === 'silk' ? 0.55 : 1, O ? O.skinN : null, legR, cutOf(geoms[0], T), T.rig.find(([n]) => n === 'lThigh')[2][1]);
    geoms.push(thin(geoms[2], 0.07));
    templates[name] = { name, bake, clips: bake.clips, material, geoms, hipH: T.hipH,
      tris: geoms.map(g => g.index.count / 3) };
  }
  _lib = { templates, names: Object.keys(templates), meta, motion: { seconds: GESTURE_SECONDS } };
  return _lib;
}
