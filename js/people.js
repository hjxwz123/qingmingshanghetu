import * as THREE from './three.js';
import { Rig, bakeRig, skinPatch } from './skin.js';
import { HUMAN_CLIPS } from './humans.js';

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

const loadTex = (url, srgb = true) => new Promise((res, rej) => new THREE.TextureLoader().load(url, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));

// ---------------------------------------------------------------- material
const VERT = /* glsl */`varying vec3 vCol; varying vec3 vObjN; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat; varying vec3 vObjP; varying vec4 vMisc;`;
const AFTER_COLOR = /* glsl */`
  float aMat = floor(aDroop.w * 127.0 + 0.5);
  vMat = aMat; vObjP = position; vObjN = normal.xyz; vMisc = iMisc;
  vec3 vColor = vec3(1.0);
  if (aMat > 0.5 && aMat < 1.5) vColor.rgb = iCol1;
  else if (aMat > 1.5 && aMat < 2.5) vColor.rgb = iCol2;
  else if (aMat > 2.5 && aMat < 3.5) vColor.rgb = iCol3;
  else if (aMat > 3.5 && aMat < 4.5) vColor.rgb = vec3(0.022, 0.018, 0.016);
  else if (aMat > 4.5 && aMat < 5.5) vColor.rgb = vec3(0.46, 0.36, 0.2) * (0.85 + 0.3 * iMisc.z);
  else if (aMat > 5.5 && aMat < 6.5) vColor.rgb = vec3(0.018, 0.017, 0.018);
  else if (aMat > 8.5 && aMat < 9.5) vColor.rgb = vec3(0.3, 0.24, 0.16);
  else if (aMat > 10.5) vColor.rgb = vec3(0.7, 0.67, 0.58);
  else if (aMat > 9.5) vColor.rgb = vec3(0.09, 0.075, 0.06);
  vCol = vColor;`;
const FRAG_PARS = /* glsl */`varying vec3 vCol; varying vec3 vObjN; uniform sampler2D uFabD, uFabN, uSkinN; uniform float uFabK, uSkinNK; varying float vMat; varying vec3 vObjP; varying vec4 vMisc; uniform sampler2D uParts; float gMetal; float gSkin;
  float ph(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float vnoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(ph(i), ph(i + vec3(1,0,0)), f.x), mix(ph(i + vec3(0,1,0)), ph(i + vec3(1,1,0)), f.x), f.y), mix(mix(ph(i + vec3(0,0,1)), ph(i + vec3(1,0,1)), f.x), mix(ph(i + vec3(0,1,1)), ph(i + vec3(1,1,1)), f.x), f.y), f.z); }
  vec2 fabUV(out float fade) { vec3 a = abs(vObjN); vec2 uv = a.x > a.y && a.x > a.z ? vObjP.zy : a.y > a.z ? vObjP.xz : vObjP.xy; uv *= 4.2; fade = 1.0 - smoothstep(0.08, 0.35, length(fwidth(uv))); return uv; }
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
  } else if (vMat > 6.5 && vMat < 7.5) {
    vec4 t = texture2D(uParts, vMapUv); if (t.a < 0.5) discard; diffuseColor.rgb = t.rgb * 0.9;
  } else if (vMat > 7.5 && vMat < 8.5) {
    vec4 t = texture2D(uParts, vMapUv); if (t.a < 0.06) discard; diffuseColor.rgb = t.rgb * 0.8; diffuseColor.a = t.a;
  } else if ((vMat > 0.5 && vMat < 3.5) || vMat > 10.5) {
    // woven hemp / ramie / silk: thread grid + slubs + low-frequency wear
    vec2 wv = vMapUv * vec2(900.0, 900.0);
    float weave = 0.5 + 0.25 * sin(wv.x) * sin(wv.y) + 0.25 * sin(wv.x * 0.37 + wv.y * 0.11);
    float slub = vnoise(vec3(vMapUv * vec2(160.0, 40.0), 1.0));
    float wear = vnoise(vObjP * 13.0) * 0.5 + vnoise(vObjP * 47.0) * 0.5;
    float fw = clamp(1.0 - length(fwidth(wv)) * 0.35, 0.0, 1.0); float ffade; vec2 fuv = fabUV(ffade); float fab = texture2D(uFabD, fuv).r; diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * fab, ffade * uFabK);
    diffuseColor.rgb *= (0.93 + fw * (0.06 * weave - 0.03) + 0.06 * (slub - 0.5)) * (0.95 + 0.07 * wear);
    // dust toward the hem
    float dust = smoothstep(0.55, 0.05, vObjP.y) * vMisc.w; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.28), dust * 0.35);
  } else if (vMat > 3.5 && vMat < 4.5) {
    float strand = sin(vMapUv.x * 1400.0 + sin(vMapUv.y * 60.0) * 3.0) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.7 + 0.6 * strand;
  } else if (vMat > 4.5 && vMat < 5.5) {
    vec2 sv = vMapUv * vec2(260.0, 90.0);
    diffuseColor.rgb *= 0.78 + 0.32 * abs(sin(sv.x + sin(sv.y) * 0.8)) * (0.8 + 0.4 * vnoise(vObjP * 40.0));
  } else if (vMat > 5.5 && vMat < 6.5) {
    vec2 gv = vMapUv * 1400.0; diffuseColor.rgb *= 0.8 + 0.4 * step(0.5, fract(gv.x)) * step(0.5, fract(gv.y));
  }`;
const FRAG_ROUGH = /* glsl */`
  float roughnessFactor = 0.88; gMetal = 0.0;
  if (vMat < 0.5) roughnessFactor = 0.52 + 0.12 * vnoise(vObjP * 260.0);
  else if (vMat > 6.5 && vMat < 7.5) roughnessFactor = 0.12;
  else if (vMat > 3.5 && vMat < 4.5) roughnessFactor = 0.42;
  else if (vMat > 5.5 && vMat < 6.5) roughnessFactor = 0.55;`;
const FRAG_NORMAL = /* glsl */`
  #include <normal_fragment_maps>
  if (vMat < 0.5) {
    // pores / fine skin relief, only noticeable up close
    vec3 q = vObjP * 900.0; float e = 0.6;
    vec3 gpn = vec3(vnoise(q + vec3(e,0,0)) - vnoise(q - vec3(e,0,0)), vnoise(q + vec3(0,e,0)) - vnoise(q - vec3(0,e,0)), vnoise(q + vec3(0,0,e)) - vnoise(q - vec3(0,0,e)));
    normal = normalize(normal - (mat3(viewMatrix) * gpn) * (uSkinNK > 0.0 ? 0.03 : 0.08));
    if (uSkinNK > 0.0) { vec3 sn = texture2D(uSkinN, vMapUv).xyz * 2.0 - 1.0; sn.xy *= uSkinNK; normal = perturbUV(normal, -vViewPosition, vMapUv, normalize(sn)); }
  } else if ((vMat > 0.5 && vMat < 3.5) || vMat > 10.5) {
    vec3 q = vObjP * 40.0; float e = 0.35;
    vec3 gpn = vec3(vnoise(q + vec3(e,0,0)) - vnoise(q - vec3(e,0,0)), vnoise(q + vec3(0,e,0)) - vnoise(q - vec3(0,e,0)), vnoise(q + vec3(0,0,e)) - vnoise(q - vec3(0,0,e)));
    normal = normalize(normal - (mat3(viewMatrix) * gpn) * 0.25);
    float ffade; vec2 fuv = fabUV(ffade);
    if (ffade > 0.01) { vec3 mn = texture2D(uFabN, fuv).xyz * 2.0 - 1.0; mn.xy *= 1.1 * ffade; normal = perturbUV(normal, -vViewPosition, fuv, normalize(mn)); }
  }`;
const FRAG_LIGHTS = /* glsl */`
  {
    vec3 Vv = normalize(vViewPosition); float ndv = clamp(dot(normal, Vv), 0.0, 1.0);
    if (gSkin > 0.5) {
      // subsurface: red light bleeding through thin flesh, softened terminator, faint peach fuzz at grazing angles
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.16, 0.055, 0.03) * (0.5 + 0.5 * (1.0 - ndv));
      reflectedLight.directDiffuse *= vec3(1.0, 0.96, 0.93);
      reflectedLight.indirectSpecular += vec3(0.02, 0.016, 0.014) * pow(1.0 - ndv, 4.0);
    } else if ((vMat > 0.5 && vMat < 3.5) || vMat > 10.5) {
      reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(1.0 - ndv, 3.0) * 0.3;
    } else if (vMat > 3.5 && vMat < 4.5) {
      reflectedLight.indirectSpecular += vec3(0.05, 0.045, 0.04) * pow(1.0 - ndv, 2.0);
    }
  }`;

export function makePeopleMaterial(bake, skinTex, partsTex, uTime, fab = null, fabK = 1, skinN = null) {
  const U = { uBones: { value: bake.tex }, uTime, uParts: { value: partsTex }, uFabD: { value: fab ? fab.d : partsTex }, uFabN: { value: fab ? fab.n : partsTex }, uFabK: { value: fab ? fabK : 0 }, uSkinN: { value: skinN || partsTex }, uSkinNK: { value: skinN ? 1.0 : 0.0 } };
  const mat = new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  skinPatch(mat, U, { extraPars: VERT, afterColor: AFTER_COLOR, fragPars: FRAG_PARS, fragMap: FRAG_MAP, fragRough: FRAG_ROUGH, fragLights: FRAG_LIGHTS, fragNormal: FRAG_NORMAL, key: 'qmpeople', droop: true });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  skinPatch(depth, U, { key: 'qmpeopleD', droop: true });
  mat.userData.depth = depth;
  return mat;
}

let _lib = null;
export async function peopleLibrary(Q, uTime, onProgress) {
  const BASE = globalThis.__peopleBase || BASE0;
  if (_lib) return _lib;
  const [meta, buf] = await Promise.all([fetch(BASE + 'people.json').then((r) => r.json()), fetch(BASE + 'people.bin').then((r) => r.arrayBuffer())]);
  onProgress && onProgress(0.5);
  const parts = await loadTex(BASE + meta.atlas);
  const fabs = {}; await Promise.all(['linen', 'hemp', 'silk'].map(async (f) => { try { const [d, n] = await Promise.all([loadTex(`${BASE}fab_${f}_d.jpg`, false), loadTex(`${BASE}fab_${f}_n.jpg`, false)]); for (const t of [d, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } fabs[f] = { d, n }; } catch (e) { /* optional */ } }));
  const fabricOf = (n) => (/laborer|porter|hat|child/.test(n) ? 'hemp' : /scholar|woman$|woman3/.test(n) ? 'silk' : 'linen');
  const skins = {}; await Promise.all(Object.keys(meta.skins).map(async (s) => { skins[s] = await loadTex(`${BASE}skin_${s}.jpg`); }));
  // per-template textures (Rocketbox: face|body atlas, normal atlas, eyelash alpha)
  const own = {}; await Promise.all(Object.entries(meta.templates).filter(([, T]) => T.skinFile).map(async ([n, T]) => { own[n] = { skin: await loadTex(BASE + T.skinFile), skinN: T.skinNFile ? await loadTex(BASE + T.skinNFile, false) : null, parts: T.partsFile ? await loadTex(BASE + T.partsFile) : null }; }));
  // real motion capture (CMU) for walking, standing and talking; the other clips stay procedural
  let mocap = null; try { mocap = (await fetch(BASE + 'mocap.json').then((r) => r.json())).clips; } catch (e) { mocap = null; }
  const mc = (c) => (t) => { const F = c.frames; return F[Math.min(F.length - 1, Math.floor(t * F.length + 1e-6))]; };
  const over = (base, o, lean = 0) => (t) => { const r = base(t); const rot = { ...r.rot, ...o }; if (lean) { for (const [k, v] of [['spine', lean * 0.55], ['chest', lean * 0.45], ['neck', -lean * 0.4]]) { const q = rot[k] || [0, 0, 0]; rot[k] = [q[0] + v, q[1], q[2]]; } } return { rot, root: r.root }; };
  let CLIPS = HUMAN_CLIPS;
  if (mocap && mocap.walkSlow && mocap.idle && mocap.talk) {
    const W = mocap.walkSlow, wf = mc(W), n = W.frames.length;
    const def = { walk: { frames: n, fn: wf }, idle: { frames: mocap.idle.frames.length, fn: mc(mocap.idle) }, talk: { frames: mocap.talk.frames.length, fn: mc(mocap.talk) },
      carry: { frames: n, fn: over(wf, { rUp: [-38, 0, -22], rLo: [-118, 0, 0], rHand: [0, 0, -15] }, 4) },
      pull: { frames: n, fn: over(wf, { lUp: [-22, 0, 14], lLo: [-95, 0, 0], rUp: [-30, 0, -10], rLo: [-105, 0, 0] }, 24) },
      push: { frames: n, fn: over(wf, { lUp: [-34, 0, 14], lLo: [-24, 0, 0], lHand: [0, 0, 20], rUp: [-34, 0, -14], rLo: [-24, 0, 0], rHand: [0, 0, -20] }, 10) },
      bearer: { frames: n, fn: over(wf, { lUp: [-25, 0, 18], lLo: [-110, 0, 0], rUp: [-20, 0, -8], rLo: [-25, 0, 0] }) } };
    CLIPS = HUMAN_CLIPS.map((c) => (def[c.name] ? { name: c.name, ...def[c.name] } : c));
    if (mocap.walk) CLIPS.push({ name: 'walkFast', frames: mocap.walk.frames.length, fn: mc(mocap.walk) });
    // Bandai Namco styles and gestures
    for (const [nm, c] of Object.entries(mocap)) if (/^(walk_|bow_|guide_|call_|respond_)/.test(nm)) CLIPS.push({ name: nm, frames: c.frames.length, fn: mc(c) });
  }
  const walkStride = mocap && mocap.walkSlow ? mocap.walkSlow.stride : 1.0;
  // clips are authored for the reference rig ('man'); correct each bone so the same motion fits a body whose bind directions differ
  const refRig = (meta.templates.man || Object.values(meta.templates)[0]).rig;
  const DIRC = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', lClav: 'lUp', lUp: 'lLo', lLo: 'lHand', rClav: 'rUp', rUp: 'rLo', rLo: 'rHand', lThigh: 'lShin', lShin: 'lFoot', lFoot: 'lToe', rThigh: 'rShin', rShin: 'rFoot', rFoot: 'rToe' };
  const D2R = Math.PI / 180, _e = new THREE.Euler(), _q = new THREE.Quaternion();
  const corrector = (rig) => {
    const P = (R) => Object.fromEntries(R.map(([n, , p]) => [n, new THREE.Vector3(...p)])); const A = P(refRig), B = P(rig);
    const C = {}; for (const [n] of rig) { const c = DIRC[n]; C[n] = c && A[n] && A[c] ? new THREE.Quaternion().setFromUnitVectors(B[c].clone().sub(B[n]).normalize(), A[c].clone().sub(A[n]).normalize()) : null; }
    if (Object.values(C).every((q) => !q || q.angleTo(new THREE.Quaternion()) < 0.01)) return null;
    const order = rig.map(([n]) => n), parent = Object.fromEntries(rig.map(([n, p]) => [n, p]));
    return (r) => {
      const W = {}, W2 = {}, rot = {};
      for (const n of order) { const e = r.rot[n]; const lq = e ? _q.setFromEuler(_e.set(e[0] * D2R, e[1] * D2R, e[2] * D2R, 'YXZ')).clone() : new THREE.Quaternion(); W[n] = parent[n] ? W[parent[n]].clone().multiply(lq) : lq; W2[n] = C[n] ? W[n].clone().multiply(C[n]) : W[n].clone(); }
      for (const n of order) { const l = parent[n] ? W2[parent[n]].clone().invert().multiply(W2[n]) : W2[n]; _e.setFromQuaternion(l, 'YXZ'); rot[n] = [_e.x / D2R, _e.y / D2R, _e.z / D2R]; }
      return { rot, root: r.root };
    };
  };
  const templates = {};
  for (const [name, T] of Object.entries(meta.templates)) {
    const rig = new Rig(T.rig.map(([n, p, pos]) => ({ name: n, parent: p, pos })));
    const k = T.hipH / 0.95;
    const corr = corrector(T.rig);
    const clips = CLIPS.map((c) => ({ ...c, fn: (t) => { let r = c.fn(t); if (corr) r = corr(r); return { rot: r.rot, root: (r.root || [0, 0, 0]).map((x) => x * k) }; } }));
    const bake = bakeRig(rig, clips);
    const fk = fabricOf(name.replace(/^rb/, '').toLowerCase()); const O = own[name]; const material = makePeopleMaterial(bake, O ? O.skin : skins[T.skin], O && O.parts ? O.parts : parts, uTime, fabs[fk] || null, fk === 'silk' ? 0.55 : 1, O ? O.skinN : null);
    templates[name] = { name, bake, clips: bake.clips, material, geoms: T.lods.map((L) => geometry(buf, L)), hipH: T.hipH, tris: T.tris };
  }
  const motion = mocap ? { stride: Object.fromEntries(Object.entries(mocap).map(([k, c]) => [k, c.stride])), seconds: Object.fromEntries(Object.entries(mocap).map(([k, c]) => [k, c.seconds])) } : null;
  _lib = { templates, names: Object.keys(templates), meta, motion, walkStride: mocap ? walkStride : 0, fastStride: mocap && mocap.walk ? mocap.walk.stride : 0 };
  return _lib;
}
