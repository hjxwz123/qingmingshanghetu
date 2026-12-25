import * as THREE from './three.js';
import { MeshBuilder, RNG, Polyline, lin, lerp, clamp, mulc } from './util.js';
import { WATER_Y } from './layout.js';
import { humanLibrary, HUMAN_TYPES } from './humans.js';
import { animalLibrary, ANIMAL_TYPES } from './animals.js';
import { strideFor } from './gait.js';

// Rigid props (carts, sedan chairs) keep a simple vertex-coloured mesh; people and animals are skinned (humans.js / animals.js).
const DK = lin(0x1c1815), WD = lin(0x7a6048), WH = [1, 1, 1];
function newB() { const b = new MeshBuilder({ aBone: 1, aPiv: 1, aMat: 1 }, 1024); b.uvScale = 1; return b; }
function set(B, bone, piv, mat) { B.cur.aBone = bone; B.cur.aPiv = piv; B.cur.aMat = mat; }
// carts are built facing +z with the axle at z = 0; wheel vertices carry aBone 5 (spun on the CPU by distance travelled)
const WOODC = lin(0x86684a), WOODD = lin(0x5c4632), IRON = lin(0x2c2a28), MAT = lin(0xbcab86);
function spokedWheel(B, x, r, spokes, w, piv) {
  set(B, 5, piv, 4);
  const N = spokes * 2, rimT = 0.09;
  for (let i = 0; i < N; i++) { // felloe as thick segments with an iron tyre
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const P = (a, rr) => [x, piv + Math.sin(a) * rr, Math.cos(a) * rr];
    B.beam(P(a0, r - rimT / 2), P(a1, r - rimT / 2), w, rimT, WOODC);
    B.beam(P(a0, r + 0.012), P(a1, r + 0.012), w * 0.9, 0.025, IRON);
  }
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2; B.cyl([x, piv + Math.sin(a) * 0.12, Math.cos(a) * 0.12], [x, piv + Math.sin(a) * (r - rimT), Math.cos(a) * (r - rimT)], 0.026, 0.02, 5, WOODC); }
  B.cyl([x - w * 1.4, piv, 0], [x + w * 1.4, piv, 0], 0.13, 0.11, 10, WOODD, true);
  B.cyl([x + w * 1.4, piv, 0], [x + w * 1.9, piv, 0], 0.06, 0.05, 6, IRON, true);
  set(B, 0, 0, 4);
}
export function cart(kind) {
  const B = newB(); set(B, 0, 0, 4);
  if (kind === 'oxcart') {
    // 太平车: big two-wheeled wagon with a tunnel of woven matting, drawn by oxen between long shafts
    const r = 0.86, piv = r + 0.02;
    spokedWheel(B, -1.12, r, 16, 0.08, piv); spokedWheel(B, 1.12, r, 16, 0.08, piv);
    set(B, 0, 0, 4);
    B.cyl([-1.25, piv, 0], [1.25, piv, 0], 0.07, 0.07, 8, WOODD);                     // axle
    for (const sx of [-1, 1]) {                                                       // side beams running forward into the shafts
      B.beam([sx * 0.78, 1.0, -1.9], [sx * 0.78, 1.0, 1.8], 0.14, 0.16, WOODD);
      B.beam([sx * 0.78, 1.0, 1.8], [sx * 0.5, 1.12, 5.1], 0.11, 0.12, WOODD);
      B.beam([sx * 0.5, 1.12, 5.1], [sx * 0.5, 1.3, 5.3], 0.08, 0.08, WOODD);
    }
    B.beam([-0.62, 1.32, 5.05], [0.62, 1.32, 5.05], 0.1, 0.1, WOODD);                  // yoke bar over the wheel ox
    for (const sx of [-0.25, 0.25]) B.beam([sx, 1.32, 5.05], [sx, 1.0, 5.05], 0.05, 0.05, WOODD);
    B.box(0, 1.0, -0.05, 1.7, 0.08, 3.7, WOODC);                                       // floor
    for (let z = -1.8; z <= 1.71; z += 0.45) for (const sx of [-1, 1]) B.box(sx * 0.84, 1.0, z, 0.07, 0.62, 0.07, WOODD); // stakes
    for (const sx of [-1, 1]) { B.box(sx * 0.84, 1.18, -0.05, 0.05, 0.08, 3.7, WOODC); B.box(sx * 0.84, 1.52, -0.05, 0.06, 0.1, 3.7, WOODC); B.box(sx * 0.82, 1.06, -0.05, 0.04, 0.4, 3.6, MAT); }
    // matting tunnel: ribs + woven skin, longer than the body, with a flap hanging at the back
    set(B, 0, 0, 1);
    const NB = 12, z0 = -2.15, z1 = 1.95, rw = 0.92, rise = 1.25, y0 = 1.55;
    B.grid(NB, 6, (i, j, o) => { const t = (i / NB) * Math.PI; const z = z0 + (z1 - z0) * j / 6; const sag = 0.035 * Math.sin((j / 6) * Math.PI * 6); o[0] = Math.cos(t) * rw; o[1] = y0 + Math.sin(t) * (rise - sag); o[2] = z; o[3] = t * 0.9; o[4] = z * 0.9; }, WH, false);
    B.grid(NB, 6, (i, j, o) => { const t = (i / NB) * Math.PI; const z = z0 + (z1 - z0) * j / 6; o[0] = Math.cos(t) * (rw - 0.03); o[1] = y0 + Math.sin(t) * (rise - 0.03); o[2] = z; o[3] = t; o[4] = z; }, [0.7, 0.62, 0.48], true);
    set(B, 0, 0, 4);
    for (let k = 0; k <= 6; k++) { const z = z0 + (z1 - z0) * k / 6; for (let i = 0; i < NB; i++) { const t0 = (i / NB) * Math.PI, t1 = ((i + 1) / NB) * Math.PI; B.beam([Math.cos(t0) * (rw + 0.02), y0 + Math.sin(t0) * (rise + 0.02), z], [Math.cos(t1) * (rw + 0.02), y0 + Math.sin(t1) * (rise + 0.02), z], 0.035, 0.035, WOODD); } }
    set(B, 0, 0, 2); B.grid(6, 2, (i, j, o) => { const t = (i / 6) * Math.PI; o[0] = Math.cos(t) * rw * 0.96; o[1] = y0 + Math.sin(t) * rise * 0.96 - j * 0.7; o[2] = z0 - 0.02 - j * 0.12; o[3] = t; o[4] = j; }, WH, false);
    set(B, 0, 0, 3); for (const z of [-1.2, 0, 1.2]) B.beam([-0.95, 1.55, z], [0.95, 1.55, z], 0.02, 0.02, [0.3, 0.25, 0.2]); // lashing ropes
  } else if (kind === 'barrow') {
    // 独轮车: central wheel, frame with long handles behind, load under matting
    const r = 0.44, piv = r;
    spokedWheel(B, 0, r, 10, 0.07, piv);
    set(B, 0, 0, 4);
    for (const sx of [-1, 1]) { B.beam([sx * 0.12, piv, 0.05], [sx * 0.42, 0.66, -0.5], 0.06, 0.07, WOODD); B.beam([sx * 0.42, 0.66, -0.5], [sx * 0.36, 0.74, -1.75], 0.055, 0.06, WOODD); B.cyl([sx * 0.4, 0.66, -1.0], [sx * 0.4, 0.0, -1.05], 0.03, 0.025, 5, WOODD); }
    B.box(0, 0.66, -0.6, 0.86, 0.06, 1.0, WOODC);
    B.box(0, 0.66, -0.2, 0.18, 0.5, 0.5, WOODD); // wheel guard
    set(B, 0, 0, 2); for (const sx of [-1, 1]) B.lathe(sx * 0.3, 0.72, -0.6, [[0, 0], [0.2, 0.02], [0.25, 0.3], [0.22, 0.5], [0, 0.55]], 8, WH);
    set(B, 0, 0, 1); B.grid(6, 2, (i, j, o) => { const t = (i / 6) * Math.PI; o[0] = Math.cos(t) * 0.5; o[1] = 0.9 + Math.sin(t) * 0.45; o[2] = -1.05 + j * 0.45; o[3] = t; o[4] = j; }, WH, false);
    set(B, 0, 0, 3); B.beam([0, 0.8, 0.1], [0, 1.05, 1.6], 0.02, 0.02, [0.3, 0.25, 0.2]); // rope to the animal ahead
  } else if (kind === 'sedan' || kind === 'sedanW') {
    set(B, 0, 0, 1);
    B.box(0, 0.42, 0, 0.84, 1.3, 1.04, WH, 't');                                   // cloth-covered cabin
    set(B, 0, 0, 4);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(sx * 0.43, 0.38, sz * 0.53, 0.07, 1.42, 0.07, WOODD);
    B.box(0, 0.38, 0, 0.92, 0.08, 1.12, WOODD); B.box(0, 1.72, 0, 0.92, 0.08, 1.12, WOODD);
    set(B, 0, 0, 3); B.box(0, 0.85, 0.53, 0.5, 0.62, 0.02, DK); for (const sx of [-1, 1]) B.box(sx * 0.43, 1.0, 0, 0.02, 0.36, 0.4, DK); // door & windows
    set(B, 0, 0, 2); B.grid(4, 4, (i, j, o) => { const x = -0.62 + 1.24 * i / 4, z = -0.75 + 1.5 * j / 4; o[0] = x; o[1] = 1.8 + 0.28 * (1 - Math.max(Math.abs(x) / 0.62, 0) ** 1.5) - 0.05 * Math.abs(z); o[2] = z; o[3] = x; o[4] = z; }, WH, true); // curved roof
    set(B, 0, 0, 4); B.cyl([0, 2.08, 0], [0, 2.22, 0], 0.07, 0.03, 6, [0.7, 0.55, 0.25], true);
    for (const sx of [-1, 1]) { B.cyl([sx * 0.5, 1.05, -1.75], [sx * 0.5, 1.05, 1.75], 0.04, 0.04, 6, WOODD); B.box(sx * 0.47, 1.0, 0, 0.08, 0.06, 1.0, WOODD); }
    if (kind === 'sedanW') { set(B, 0, 0, 2); for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2; const L = 0.8 + (i % 3) * 0.25; B.cyl([Math.cos(a) * 0.2, 2.1, Math.sin(a) * 0.3], [Math.cos(a) * (0.35 + L * 0.45), 2.1 + L, Math.sin(a) * (0.4 + L * 0.5)], 0.03, 0.008, 3, [0.5, 0.62, 0.3]); } } // willow sprays
  }
  return B.toGeometry();
}

export function figureMaterial(uTime, quad) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aBone; attribute float aPiv; attribute float aMat;
attribute vec3 iCol1; attribute vec3 iCol2; attribute vec4 iAnim;
uniform float uTime; float gAng;`)
      .replace('#include <beginnormal_vertex>', `
float ph = iAnim.x + uTime * iAnim.z; float sw = sin(ph) * iAnim.y; gAng = 0.0;
${quad ? `
if (aBone > 0.5 && aBone < 1.5) gAng = sw * 0.5; else if (aBone > 1.5 && aBone < 2.5) gAng = -sw * 0.5;
else if (aBone > 2.5 && aBone < 3.5) gAng = -sw * 0.5; else if (aBone > 3.5 && aBone < 4.5) gAng = sw * 0.5;` : `
if (aBone > 0.5 && aBone < 1.5) gAng = sw * 0.55; else if (aBone > 1.5 && aBone < 2.5) gAng = -sw * 0.55;
else if (aBone > 2.5 && aBone < 3.5) gAng = -sw * 0.45 - iAnim.w; else if (aBone > 3.5 && aBone < 4.5) gAng = sw * 0.45 - iAnim.w * (1.0 + 0.6 * sin(uTime * 2.0 + iAnim.x));`}
if (aBone > 4.5) gAng = iAnim.x;
vec3 objectNormal = vec3(normal);
{ float c = cos(gAng), s = sin(gAng); objectNormal = vec3(objectNormal.x, objectNormal.y * c - objectNormal.z * s, objectNormal.y * s + objectNormal.z * c); }
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif`)
      .replace('#include <begin_vertex>', `
vec3 transformed = vec3(position);
{ float c = cos(gAng), s = sin(gAng); float dy = transformed.y - aPiv; float z = transformed.z;
  transformed.y = aPiv + dy * c - z * s; transformed.z = dy * s + z * c; }
transformed.y += abs(cos(ph)) * 0.035 * iAnim.y;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
vObjP = position; vMatF = aMat;
if (aMat > 0.5 && aMat < 1.5) vColor.rgb = iCol1; else if (aMat > 1.5 && aMat < 2.5) vColor.rgb = iCol2;`)
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjP; varying float vMatF;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObjP; varying float vMatF;
float fh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fh(i), fh(i + vec3(1,0,0)), f.x), mix(fh(i + vec3(0,1,0)), fh(i + vec3(1,1,0)), f.x), f.y), mix(mix(fh(i + vec3(0,0,1)), fh(i + vec3(1,0,1)), f.x), mix(fh(i + vec3(0,1,1)), fh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
if (vMatF > 3.5) { float g = fn(vec3(vObjP.x * 6.0, vObjP.y * 6.0, vObjP.z * 60.0) + fn(vObjP * 3.0) * 2.0); diffuseColor.rgb *= 0.78 + 0.32 * g; }
else if (vMatF > 0.5 && vMatF < 1.5) { float w = sin(vObjP.x * 180.0) * sin(vObjP.z * 180.0 + vObjP.y * 120.0); diffuseColor.rgb *= 0.9 + 0.08 * w + 0.08 * (fn(vObjP * 8.0) - 0.5); }`);
  };
  m.customProgramCacheKey = () => 'qmrigid' + (quad ? 'q' : 'h');
  return m;
}


// ---------------------------------------------------------------- palettes (muted plant & mineral dyes, undyed hemp)
const PAL = {
  jacket: [0xcfc4a8, 0xb5a98e, 0x8c8577, 0x5d6670, 0x6b5b48, 0x9a8a6a, 0x6f7f82, 0x46536a, 0xd8cfb8, 0x7b6a52, 0x8e7a5a, 0x5a6458],
  trousers: [0x4a4642, 0x6b6253, 0x8a8170, 0x3d4652, 0x5c5345, 0xbdb39b, 0x55504a],
  trim: [0x2f3846, 0x3d342a, 0x5a4636, 0x2a2a2a, 0x4a3a2c, 0x6e3b2c, 0x384a3c],
  robe: [0xe4ded0, 0xd6d1c2, 0xa6b0b4, 0x4e5d72, 0x6a6458, 0xcbc2a8, 0x7e8b80, 0x9a8f7a, 0x3e4a5e],
  beizi: [0xc98f84, 0xd7c7a1, 0x9fb19b, 0xe0d6c4, 0xb3796e, 0x8fa3b5, 0xc6a77a, 0xa77f8e],
  skirt: [0x7f4a44, 0x546b5e, 0x8b7d5c, 0x5e5458, 0xa98a6a, 0x5c4a3e, 0x8a3e36],
  donkey: [0x6d625a, 0x55504a, 0x8a7d70, 0x7a6e64], horse: [0x6b4a32, 0x8b6a4a, 0xcfc6b8, 0x3e2e22, 0x5a3a26], ox: [0x8a6a44, 0x9c7b52, 0x6e5438, 0xa8875c], camel: [0xb89a70, 0xa88a62, 0xc4a87e], pig: [0x2a2624, 0x3a3430], dog: [0x8a7458, 0xc8b8a0, 0x4a3e34],
  load: [0xc8b48a, 0xb8a47a, 0x9a8a68, 0x8a7a5a, 0x6e5a48], cover: [0xc8b48a, 0xb8a47a, 0x9a8a68], sedan: [0x6b2a20, 0x4a3a2a, 0x7a4a2a],
};
const col = (rng, list) => lin(rng.pick(list));
const PEOPLE = new Set(HUMAN_TYPES);
const BODY_LEN = { donkey: 1.15, donkeyC: 1.15, donkeyP: 1.15, horse: 1.6, ox: 1.7, camel: 1.6, pig: 0.9, dog: 0.6, oxcart: 2.2, barrow: 1.2, sedan: 1.2, sedanW: 1.2 };
const CARTS = new Set(['oxcart', 'barrow', 'sedan', 'sedanW']);

// Blend briefly from the last displayed pose when setting off or stopping.
// Steady walking only samples the current clip, including on distant LODs.
function blendPose(attr, slot, state, previous, phase, clip, dt) {
  if (previous && previous !== clip) {
    state.fromRow = previous.row + Math.round(phase * previous.frames) % previous.frames;
    state.fade = 1;
  }
  const w = state.fade || 0;
  attr.setXY(slot, state.fromRow || 0, w*w*(3 - 2*w));
  state.fade = Math.max(0, w - dt/0.18);
}

export class Crowd {
  constructor(plan, ctx, scene, boats, Q, people = null) {
    this.plan = plan; this.ctx = ctx; this.boats = boats; this.uTime = { value: 0 }; this.Q = Q; this.P = people;
    const rng = this.rng = new RNG(4242);
    this.H = people ? null : humanLibrary(Q, this.uTime); this.A = animalLibrary(Q, this.uTime);
    this.agents = [];
    this.buildPaths();
    this.populate(rng, Q);
    this.addNightFolk(rng);
    this.validateStatics();
    this.classify();
    this.computeCorridors();
    // instanced meshes: people (3 LODs), animals (2 LODs), rigid carts (1)
    const count = {}; for (const a of this.agents) count[a.type] = (count[a.type] || 0) + 1;
    this.meshes = {};
    const mk = (key, geom, mat, cap, skinned) => {
      const g = geom.clone();
      g.setAttribute('iCol1', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
      g.setAttribute('iCol2', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
      if (skinned) {
        g.setAttribute('iCol3', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
        if (mat.defines?.QM_WALK_BLEND) g.setAttribute('iFrom', new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2));
        g.setAttribute('iClip', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
        g.setAttribute('iMisc', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
      } else g.setAttribute('iAnim', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
      const m = new THREE.InstancedMesh(g, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.layers.set(1);
      if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
      scene.add(m); this.meshes[key] = m; m.userData.skinned = skinned;
    };
    if (people) { const tc = {}; for (const a of this.agents) if (a.tpl) tc[a.tpl] = (tc[a.tpl] || 0) + 1; for (const [n, T] of Object.entries(people.templates)) { const cap = Math.max(1, tc[n] || 0); for (let l = 0; l < 4; l++) mk(`${n}|${l}`, T.geoms[l], T.material, cap, true);
        mk(`${n}|s`, T.geoms[2], T.material, cap, true); this.meshes[`${n}|3`].castShadow = false;
        // the sharp near map needs people close by, the wide map those further off; people outside the view only cast shadows
        const only = (key, near, wide, main = true) => { const m = this.meshes[key]; m.userData.shadowOnly = !main; m.onBeforeShadow = (r, o, c, sc) => { m.userData.n = m.userData.shadowOnly ? m.userData.count : m.count; m.count = (sc.right < 60 ? near : wide) ? m.userData.n : 0; }; m.onAfterShadow = () => { m.count = m.userData.shadowOnly ? 0 : m.userData.n; }; };
        only(`${n}|0`, true, false); only(`${n}|2`, false, true); only(`${n}|s`, true, true, false); } }
    else for (const t of HUMAN_TYPES) { const cap = Math.max(1, count[t] || 0); for (let l = 0; l < 3; l++) mk(`${t}|${l}`, this.H.geoms[t][l], this.H.material, cap, true); }
    for (const t in ANIMAL_TYPES) { const cap = Math.max(1, count[t] || 0); const sp = ANIMAL_TYPES[t][0]; for (let l = 0; l < 2; l++) mk(`${t}|${l}`, this.A.geoms[t][l], this.A.species[sp].material, cap, true); mk(`${t}|m`, this.A.geoms[t][0], this.A.species[sp].material, cap, true); }
    // shell fur on the nearest animals: extra passes sharing the near mesh's geometry and instance transforms
    this.furShells = [];
    for (const t in ANIMAL_TYPES) { const base = this.meshes[`${t}|0`]; const sp = ANIMAL_TYPES[t][0]; for (const fm of this.A.species[sp].fur || []) { const fmesh = new THREE.InstancedMesh(base.geometry, fm, base.instanceMatrix.count); fmesh.instanceMatrix = base.instanceMatrix; fmesh.count = 0; fmesh.frustumCulled = false; fmesh.castShadow = false; fmesh.receiveShadow = true; fmesh.layers.set(1); scene.add(fmesh); this.furShells.push([fmesh, base]); } }
    const cartMat = figureMaterial(this.uTime, false);
    for (const t of CARTS) mk(`${t}|0`, cart(t === 'sedanW' ? 'sedanWillow' : t), cartMat, Math.max(1, count[t] || 0), false);
    this.radius = Q >= 1 ? 200 : 120; this.lod0 = Q >= 1 ? 13 : 8; this.lod1 = Q >= 1 ? 38 : 26; this.lod2 = Q >= 1 ? 85 : 60; this.view = new THREE.Frustum(); this._ball = new THREE.Sphere();
    { const lg = new THREE.SphereGeometry(0.12, 10, 8); lg.scale(1, 1.25, 1); const lm = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, emissive: 0xff9a48, emissiveIntensity: 1.8, roughness: 0.6 });
      this.lanternMesh = new THREE.InstancedMesh(lg, lm, 64); this.lanternMesh.count = 0; this.lanternMesh.frustumCulled = false; this.lanternMesh.layers.set(1); this.lanternMesh.visible = false; scene.add(this.lanternMesh); this.lanterns = []; }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._e = new THREE.Euler();
    const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 4, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 1 }));
    tl.layers.set(1); scene.add(tl); this.towLine = tl;
  }

  buildPaths() {
    const P = this.plan, R = P.road, B = P.bridge;
    const pts = (r) => r.smooth.map((p) => [p[0], p[1], p[2]]);
    // straight across the bridge, continuing 7 m beyond each end before turning (keeps the rounded turns clear of the railings)
    const bridgePts = []; for (let k = 0; k <= 12; k++) { const t = k / 12; bridgePts.push([lerp(B.south[0], B.north[0], t), lerp(B.south[1], B.north[1], t), 6.6]); }
    const near = (arr, q) => { let kc = 0, bd = 1e9; arr.forEach((r, k) => { const d = Math.hypot(r[0] - q[0], r[1] - q[1]); if (d < bd) { bd = d; kc = k; } }); return kc; };
    // north bank road runs on past the turn-off; cut it where the country road (cB) begins so the route stays continuous
    const nbE = pts(R.nbE), cB = pts(R.cB), sub = pts(R.sub); const kc = near(nbE, cB[0]);
    // approach and leave the bridge straight along its axis (7.5 m), so the rounded turns happen on the open plazas, clear of the railings
    const ext = 7.5; const S0 = [B.south[0] - B.ax * ext, B.south[1] - B.az * ext, 8], N0 = [B.north[0] + B.ax * ext, B.north[1] + B.az * ext, 8];
    let ks = sub.length - 1; while (ks > 1 && Math.hypot(sub[ks][0] - B.south[0], sub[ks][1] - B.south[1]) < 10) ks--;
    let kn = 1; while (kn < kc && Math.hypot(nbE[kn][0] - B.north[0], nbE[kn][1] - B.north[1]) < 10) kn++;
    const main = [...pts(R.city), ...pts(R.gate).slice(1), ...sub.slice(1, ks + 1), S0, ...bridgePts, N0, ...nbE.slice(kn, kc + 1), ...cB.slice(1)];
    // resample at 0.5 m and round every corner (moving average), so lateral offsets never jump at vertices
    const round = (arr) => {
      const L0 = new Polyline(arr); const n = Math.max(2, Math.ceil(L0.length / 0.5)); const r = []; const o = {};
      for (let k = 0; k <= n; k++) { L0.at((k / n) * L0.length, o); r.push([o.x, o.z, o.w ?? arr[0][2] ?? 4]); }
      const W = 14; const out = r.map((q, k) => { const a0 = Math.max(0, k - W), a1 = Math.min(r.length - 1, k + W); const h = Math.min(k - a0, a1 - k); let sx = 0, sz = 0, sw = 0, c = 0; for (let j = k - h; j <= k + h; j++) { sx += r[j][0]; sz += r[j][1]; sw += r[j][2]; c++; } return [sx / c, sz / c, sw / c]; });
      return out;
    };
    const mk = (arr, w) => { const L = new Polyline(round(arr)); L.width = w; return L; };
    this.paths = {
      main: mk(main, 0), cityN: mk(pts(R.cityN), 9), cityS: mk(pts(R.cityS), 8), cityN2: mk(pts(R.cityN2), 8), cityS2: mk(pts(R.cityS2), 8),
      subN1: mk(pts(R.subN1), 6), subN2: mk(pts(R.subN2), 6), subS1: mk(pts(R.subS1), 6), subS2: mk(pts(R.subS2), 5), nbW: mk(pts(R.nbW), 7), sbE: mk(pts(R.sbE), 6),
      cA: mk(pts(R.cA), 4), village: mk(pts(R.village), 4), ditch: mk(pts(R.ditchPath), 3),
    };
  }

  // free lateral corridor along every walk path: no water, no solids (houses, stalls, tables, trees, signs, fences)
  freeFn() {
    const G = this.ctx.solidGrid, H = this.ctx.heightAt, S = this.ctx.surfaceY;
    return (x, z, r = 0.3) => { const s = S(x, z), h = H(x, z); const dry = s > h + 0.05 || h > WATER_Y + 0.15; return dry && !(G && G.blocked(x, z, s, r, 1.7)); };
  }
  computeCorridors() {
    const base = this.freeFn(); const seen = new Set();
    const sh = new Map(); const K = (x, z) => Math.floor(x / 2) * 100003 + Math.floor(z / 2);
    for (const a of this.agents) if (a.mode === 'static') { const k = K(a.x, a.z); if (!sh.has(k)) sh.set(k, []); sh.get(k).push(a); }
    const free = (x, z, r = 0.3) => {
      if (!base(x, z, r)) return false;
      const gx = Math.floor(x / 2), gz = Math.floor(z / 2);
      for (let i = gx - 1; i <= gx + 1; i++) for (let j = gz - 1; j <= gz + 1; j++) { const L = sh.get(i * 100003 + j); if (!L) continue; for (const b of L) { const rr = (PEOPLE.has(b.type) ? 0.32 : 0.6) + r; if ((b.x - x) ** 2 + (b.z - z) ** 2 < rr * rr) return false; } }
      return true;
    };
    for (const a of this.agents) if (a.path && !seen.has(a.path)) { seen.add(a.path); this.corridor(a.path, free); }
    const RAD = { oxcart: 1.0, barrow: 0.55, sedan: 0.55, sedanW: 0.55, camel: 0.45, ox: 0.45, horse: 0.35, donkey: 0.3, donkeyC: 0.45, donkeyP: 0.45 };
    for (const a of this.agents) a.rad = RAD[a.type] || 0;
  }
  corridor(L, free) {
    const n = Math.ceil(L.length) + 1; const lo = new Float32Array(n), hi = new Float32Array(n), kapA = new Float32Array(n); const tmp = {}; let blocked = 0;
    for (let k = 0; k < n; k++) {
      const a = L.at(k, tmp); const W = Math.max(1.2, (a.w || L.width || 4) / 2 + 0.5); const nx = -a.dz, nz = a.dx; const step = 0.25; const N = Math.ceil(W / step);
      const ok = []; for (let i = -N; i <= N; i++) { const l = i * step; ok.push(free(a.x + nx * l, a.z + nz * l)); }
      let best = null, i = 0; const pl = k > 0 && lo[k - 1] <= hi[k - 1] ? [lo[k - 1], hi[k - 1]] : null;
      while (i < ok.length) {
        if (!ok[i]) { i++; continue; } let j = i; while (j + 1 < ok.length && ok[j + 1]) j++; const l0 = (i - N) * step, l1 = (j - N) * step; const len = l1 - l0;
        // prefer the interval that continues the previous one (no sudden side switch), else the one nearest the centerline
        const ov = pl ? Math.min(l1, pl[1]) - Math.max(l0, pl[0]) : -1;
        const d = ov > 0 ? -ov : l0 <= 0 && l1 >= 0 ? 0 : Math.min(Math.abs(l0), Math.abs(l1));
        if (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) < 1e-6 && len > best.len)) best = { l0, l1, d, len }; i = j + 1;
      }
      if (best) { lo[k] = best.l0; hi[k] = best.l1; } else { lo[k] = 1; hi[k] = -1; blocked++; }
      // inside of a bend: never offset further than ~70% of the bend radius (the offset curve would fold back)
      if (k > 1 && k < n - 2) {
        const p0 = L.at(k - 1.5, {}), p2 = L.at(k + 1.5, {});
        const t1x = a.x - p0.x, t1z = a.z - p0.z, t2x = p2.x - a.x, t2z = p2.z - a.z; const l1 = Math.hypot(t1x, t1z) || 1, l2 = Math.hypot(t2x, t2z) || 1;
        const kx = (t2x / l2 - t1x / l1) / 1.5, kz = (t2z / l2 - t1z / l1) / 1.5; const kap = Math.hypot(kx, kz);
        const side = kx * nx + kz * nz > 0 ? 1 : -1; kapA[k] = kap * side;
        if (kap > 1e-3) { const R = 0.7 / kap; if (side > 0) hi[k] = Math.min(hi[k], R); else lo[k] = Math.max(lo[k], -R); }
      }
    }
    L.corr = { lo, hi }; L.kap = kapA; L.blocked = blocked;
  }
  validateStatics() {
    const free = this.freeFn(); let moved = 0, removed = 0;
    this.agents = this.agents.filter((a) => {
      if (a.mode !== 'static' || a.clip === 'sit' || a.yAbs != null || a.onDeck) return true;
      const r = PEOPLE.has(a.type) ? 0.22 : 0.4;
      if (free(a.x, a.z, r)) return true;
      for (let rad = 0.4; rad <= 2.8; rad += 0.3) for (let k = 0; k < 10; k++) { const ang = (k / 10) * Math.PI * 2 + rad; const x = a.x + Math.cos(ang) * rad, z = a.z + Math.sin(ang) * rad; if (free(x, z, r)) { a.x = x; a.z = z; moved++; return true; } }
      removed++; return false;
    });
    // relax standing people apart so nobody shares the same spot
    const st = this.agents.filter((a) => a.mode === 'static' && a.clip !== 'sit');
    for (let it = 0; it < 14; it++) for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
      const a = st[i], b = st[j]; const dx = b.x - a.x, dz = b.z - a.z; const d2 = dx * dx + dz * dz; const lim = (PEOPLE.has(a.type) ? 0.3 : 0.6) + (PEOPLE.has(b.type) ? 0.3 : 0.6);
      if (d2 >= lim * lim || d2 > 9) continue; const d = Math.sqrt(d2) || 0.01; const push = (lim - d) / 2 + 0.01;
      const nb = [b.x + (dx / d) * push, b.z + (dz / d) * push], na = [a.x - (dx / d) * push, a.z - (dz / d) * push];
      if (free(nb[0], nb[1], 0.2) || b.onDeck || b.yAbs != null) { b.x = nb[0]; b.z = nb[1]; } if (free(na[0], na[1], 0.2) || a.onDeck || a.yAbs != null) { a.x = na[0]; a.z = na[1]; }
    }
    this.staticFix = { moved, removed };
  }

  add(a) { this.agents.push(a); return a; }
  // appearance for a person of a given type
  person(rng, t = null) {
    const r = rng.next();
    const type = t || (r < 0.28 ? 'man' : r < 0.44 ? 'laborer' : r < 0.56 ? 'porter' : r < 0.66 ? 'hat' : r < 0.81 ? 'scholar' : r < 0.93 ? 'woman' : 'man');
    let c1, c2, c3;
    if (type === 'scholar') { c1 = col(rng, PAL.robe); c2 = mulc(c1, 0.8); c3 = col(rng, PAL.trim); }
    else if (type === 'woman') { c1 = col(rng, PAL.beizi); c2 = col(rng, PAL.skirt); c3 = col(rng, [0xe8e0cc, 0x9fb19b, 0x7a3a34, 0x3e4a5e]); }
    else { c1 = col(rng, PAL.jacket); c2 = col(rng, PAL.trousers); c3 = col(rng, type === 'porter' || type === 'laborer' ? [0x6a5a40, 0x5a4a34, 0x8a7a5a] : PAL.trim); }
    const child = type === 'man' && rng.chance(0.07);
    const old = rng.chance(0.18);
    const face = type === 'woman' ? (old ? 5 : 4) : child ? 6 : type === 'laborer' || type === 'porter' ? rng.pick([7, 0, 1, 7]) : old ? 3 : rng.pick([0, 1, 2, 0, 1]);
    const tone = type === 'woman' || type === 'scholar' ? rng.range(0.98, 1.12) : rng.range(0.78, 1.0);
    if (this.P) {
      const has = (n) => !!this.P.templates[n]; const pk = (list) => rng.pick(list.filter(has).length ? list.filter(has) : list);
      const tpl = type === 'man' ? (child ? 'child' : old ? pk(['merchant', 'elder', 'rbMerchant']) : pk(['man', 'man2', 'man3', 'merchant', 'rbMan', 'rbMerchant', 'rbMan'])) : type === 'laborer' ? pk(['laborer', 'laborer2', 'laborer3', 'rbLaborer', 'rbLaborer']) : type === 'porter' ? 'porter' : type === 'hat' ? 'hat'
        : type === 'scholar' ? (old ? 'elder' : pk(['scholar', 'merchant', 'rbScholar', 'rbScholar'])) : old ? 'woman2' : pk(['woman', 'woman3', 'woman2', 'rbWoman', 'rbWoman2', 'rbWoman3']);
      // colours by garment role: c1 main garment, c2 trousers / skirt, c3 trim, belt, cap
      if (type === 'woman') { c3 = col(rng, [0x5a3a34, 0x3e4a5e, 0x7a3a34, 0x4a5a4a, 0x8a6a4a]); }
      else if (type === 'scholar' || tpl === 'merchant' || tpl === 'elder') { c2 = col(rng, PAL.trousers); c3 = col(rng, [0x2a2a2a, 0x3a342c, 0x4a3e34, 0x2e3440]); }
      const base = tpl.replace(/^rb/, '').toLowerCase(); const R2 = rng.next(); const gait = base === 'elder' ? (R2 < 0.7 ? 'walk_old' : 'walk_proud') : tpl === 'child' ? (R2 < 0.6 ? 'walk_childish' : 'walk_happy') : type === 'woman' ? (base === 'woman2' && R2 < 0.45 ? 'walk_old' : 'walk_feminine')
        : type === 'porter' ? (R2 < 0.6 ? 'walk_tired' : 'walk_masculinity') : type === 'laborer' ? (R2 < 0.55 ? 'walk_masculinity' : R2 < 0.8 ? 'walk_tired' : 'walk_normal') : type === 'hat' ? (R2 < 0.5 ? 'walk_tired' : 'walk_normal')
        : base === 'merchant' ? (R2 < 0.6 ? 'walk_proud' : 'walk_normal') : type === 'scholar' ? (R2 < 0.45 ? 'walk_proud' : 'walk_scholar')
        : R2 < 0.5 ? 'walk_normal' : R2 < 0.7 ? 'walk_happy' : R2 < 0.82 ? 'walk_active' : R2 < 0.92 ? 'walk_notconfident' : 'walk_sad';
      const bow = base === 'elder' || gait === 'walk_old' ? 'bow_old' : type === 'woman' ? 'bow_feminine' : base === 'merchant' ? 'bow_proud' : 'bow_normal';
      const guide = base === 'elder' || gait === 'walk_old' ? 'guide_old' : type === 'woman' ? 'guide_feminine' : 'guide_normal';
      return { type, tpl, gait, bow, guide, c1, c2, c3, face: 0, tone: type === 'woman' ? rng.range(0.98, 1.08) : type === 'scholar' ? rng.range(0.92, 1.04) : rng.range(0.74, 0.95), straw: rng.next(), dirt: type === 'laborer' || type === 'porter' ? rng.range(0.5, 1) : rng.range(0, 0.4), scale: rng.range(0.96, 1.04) };
    }
    return { type, c1, c2, c3, face, tone, straw: rng.next(), scale: child ? 0.66 : rng.range(0.95, 1.05) };
  }
  beast(rng, type, pal, pal2 = 'load') { return { type, c1: col(rng, PAL[pal] || PAL.donkey), c2: lin(0x2a2420), c3: col(rng, PAL[pal2] || PAL.load), face: 0, tone: 1, straw: 0, scale: rng.range(0.95, 1.05) }; }
  walker(path, s, dir, lat, speed, look, extra = {}) { return this.add({ mode: 'walk', path, s, dir, lat, speed, ...look, phase: this.rng.range(0, 1), ...extra }); }
  stand(x, z, ry, look, clip = 'idle', extra = {}) { return this.add({ mode: 'static', x, z, ry, ...look, clip, phase: this.rng.range(0, 1), ...extra }); }

  populate(rng, Q) {
    const P = this.plan, B = P.bridge; const k = Q >= 1 ? 1 : 0.6; const paths = this.paths;
    // ---- walkers on the main route
    const main = paths.main;
    for (let s = 0; s < main.length; s += 1) {
      const a = main.at(s); const x = a.x;
      const dens = (x < -262 ? 0.42 : x < -10 ? 0.36 : x < 9 && a.z > B.north[1] - 1 ? 0.95 : x < 205 ? 0.24 : 0.035) * k;
      if (!rng.chance(dens)) continue;
      const dir = rng.sign(); const hw = (a.w || 6) / 2 - 0.6;
      this.walker(main, s, dir, dir * rng.range(0.3, Math.max(0.5, hw)) * (rng.chance(0.85) ? 1 : -1), rng.range(0.9, 1.45), this.person(rng));
    }
    for (const [name, d] of [['cityN', 0.22], ['cityS', 0.22], ['cityN2', 0.12], ['cityS2', 0.12], ['subN1', 0.08], ['subN2', 0.1], ['subS1', 0.06], ['subS2', 0.06], ['nbW', 0.14], ['sbE', 0.12], ['cA', 0.025], ['village', 0.06], ['ditch', 0.12]]) {
      const p = paths[name];
      for (let s = 0; s < p.length; s += 1) { if (!rng.chance(d * k)) continue; const dir = rng.sign(); this.walker(p, s, dir, dir * rng.range(0.2, p.width / 2 - 0.5), rng.range(0.9, 1.4), this.person(rng)); }
    }
    // ---- convoys
    let gid = 0;
    const convoy = (path, s, dir, speed, members) => {
      let off = 0; gid++; let leader = null; const lane = path.width && path.width < 6 ? 0.9 : 1.5;
      for (const m of members) {
        off += m.gap || 0;
        const look = PEOPLE.has(m.type) ? this.person(rng, m.type) : this.beast(rng, m.type, m.pal, m.pal2);
        // whole train keeps to the right-hand lane, so trains meeting head-on (or turning back) pass side by side
        const a = this.walker(path, s - dir * off, dir, dir * lane + (m.lat || 0), speed, look, { group: gid, leader, clip: m.clip });
        if (!leader) leader = a;
        if (m.rider) { const rl = this.person(rng, m.riderType || rng.pick(['scholar', 'man', 'woman', 'hat'])); this.add({ mode: 'ride', mount: a, h: m.saddle, ...rl, clip: 'ride', phase: rng.range(0, 1) }); }
        if (m.type === 'sedan' || m.type === 'sedanW') { a.noAnim = true; for (const dz of [-1.55, 1.55]) this.add({ mode: 'follow', ref: a, dz, ...this.person(rng, 'laborer'), clip: 'bearer', phase: rng.range(0, 1) }); }
        if (CARTS.has(m.type)) a.noAnim = true;
      }
    };
    const sAtX = (path, x, z = null) => { let best = 0, bd = 1e9; for (let s = 0; s < path.length; s += 1) { const a = path.at(s); const d = Math.abs(a.x - x) + (z == null ? 0 : Math.abs(a.z - z) * 0.5); if (d < bd) { bd = d; best = s; } } return best; };
    const SAD = this.A.saddle;
    const camels = [{ type: 'man' }, { type: 'camel', pal: 'camel', gap: 2.6 }, { type: 'camel', pal: 'camel', gap: 2.9 }, { type: 'camel', pal: 'camel', gap: 2.9 }, { type: 'camel', pal: 'camel', gap: 2.9 }, { type: 'laborer', gap: 2.4 }];
    convoy(main, sAtX(main, -272), 1, 0.7, camels);
    const oxcart = [{ type: 'laborer', lat: 0.9 }, { type: 'ox', pal: 'ox', gap: 1.3 }, { type: 'ox', pal: 'ox', gap: 2.4 }, { type: 'oxcart', pal: 'cover', pal2: 'cover', gap: 4.4 }, { type: 'man', gap: 3.0, lat: -0.6 }];
    for (const [x, d] of [[-207, -1], [-190, 1], [-201, 1], [-127, -1], [-330, 1], [120, -1]]) convoy(main, sAtX(main, x), d, 0.65, oxcart);
    const sedan = [{ type: 'man' }, { type: 'sedan', pal: 'sedan', pal2: 'cover', gap: 2.2 }, { type: 'scholar', gap: 2.4 }];
    for (const [x, d] of [[-178, 1], [-172, 1], [-315, -1], [-60, 1]]) convoy(main, sAtX(main, x), d, 0.95, sedan);
    for (const x of [-372, -300, -230, -150, -40, 60, 150]) convoy(main, sAtX(main, x), rng.sign(), 1.0, [{ type: 'donkey', pal: 'donkey', rider: true, saddle: SAD.donkey }, { type: 'man', gap: 1.7, lat: 0.6 }]);
    for (const x of [-345, -282, -200, 30]) convoy(main, sAtX(main, x), rng.sign(), 0.9, [{ type: 'man' }, { type: 'donkeyP', pal: 'donkey', gap: 1.9 }, { type: 'donkeyP', pal: 'donkey', gap: 1.8 }]);
    for (const x of [-388, -240, -105]) convoy(main, sAtX(main, x), rng.sign(), 1.1, [{ type: 'horse', pal: 'horse', pal2: 'sedan', rider: true, saddle: SAD.horse, riderType: 'scholar' }, { type: 'man', gap: 2.0, lat: 0.5 }, { type: 'porter', gap: 1.4, lat: -0.4 }]);
    for (const x of [-356, -160, 15, -230]) convoy(main, sAtX(main, x), rng.sign(), 0.8, [{ type: 'donkey', pal: 'donkey' }, { type: 'barrow', pal: 'cover', pal2: 'cover', gap: 2.15 }, { type: 'laborer', gap: 1.85, clip: 'push' }]);
    convoy(main, sAtX(main, 370), -1, 0.75, [{ type: 'donkeyC', pal: 'donkey' }, { type: 'donkeyC', pal: 'donkey', gap: 2.0 }, { type: 'donkeyC', pal: 'donkey', gap: 2.0 }, { type: 'donkeyC', pal: 'donkey', gap: 2.0 }, { type: 'donkeyC', pal: 'donkey', gap: 2.0 }, { type: 'hat', gap: 1.8 }]);
    convoy(main, sAtX(main, 242, 16), -1, 0.85, [{ type: 'donkey', pal: 'donkey', rider: true, saddle: SAD.donkey, riderType: 'woman' }, { type: 'man', gap: 1.7 }, { type: 'donkey', pal: 'donkey', gap: 1.9, rider: true, saddle: SAD.donkey, riderType: 'hat' }, { type: 'porter', gap: 1.7 }]);
    const pa = paths.cA;
    convoy(pa, sAtX(pa, 256), -1, 0.9, [{ type: 'horse', pal: 'horse', rider: true, saddle: SAD.horse, riderType: 'scholar' }, { type: 'porter', gap: 2.2 }, { type: 'man', gap: 1.3 }, { type: 'sedanW', pal: 'sedan', pal2: 'cover', gap: 2.2 }, { type: 'woman', gap: 2.2 }, { type: 'donkey', pal: 'donkey', gap: 1.7, rider: true, saddle: SAD.donkey, riderType: 'man' }, { type: 'porter', gap: 1.7 }, { type: 'hat', gap: 1.3 }]);

    // donkeys and a cart going up the north street at the crossroads (s≈0.07); barrel cart on the south street
    convoy(paths.cityN, 18, 1, 0.8, [{ type: 'donkeyP', pal: 'donkey' }, { type: 'donkeyP', pal: 'donkey', gap: 1.9 }, { type: 'man', gap: 1.5 }, { type: 'barrow', pal: 'cover', pal2: 'cover', gap: 2.3 }, { type: 'laborer', gap: 1.85, clip: 'push' }]);
    convoy(paths.cityS, 22, -1, 0.7, [{ type: 'donkey', pal: 'donkey' }, { type: 'donkey', pal: 'donkey', gap: 1.7 }, { type: 'barrow', pal: 'cover', pal2: 'load', gap: 2.15 }, { type: 'laborer', gap: 1.85, clip: 'push' }]);
    // ---- static people
    const look = (t) => this.person(rng, t);
    const onDeck = (u, lx) => [B.cx + lx * B.az + u * B.ax, B.cz - lx * B.ax + u * B.az];
    for (let i = 0; i < 34 * k; i++) {
      const u = rng.range(-14, 12); const side = rng.chance(0.75) ? 1 : -1; const lx = side * rng.range(3.0, 3.5);
      const [x, z] = onDeck(u, lx); const face = B.rot + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + rng.range(-0.35, 0.35);
      this.stand(x, z, face, look(), rng.pick(['lean', 'lean', 'wave', 'talk', 'idle']));
    }
    for (const [u, sx] of [[-12, 1], [-9, -1], [-6, 1], [4, -1], [8, 1], [11, -1], [14, 1], [-15, -1]]) { const [x, z] = onDeck(u, sx * 2.3); this.stand(x, z, B.rot + (sx > 0 ? Math.PI / 2 : -Math.PI / 2), look(), 'talk'); }
    for (const st of P.stalls) {
      const c = Math.cos(st.rot || 0), s = Math.sin(st.rot || 0);
      this.stand(st.x + 0.5 * c - 0.6 * s, st.z - 0.5 * s - 0.6 * c, st.rot || 0, look(rng.pick(['man', 'laborer', 'woman'])), 'talk');
      const n = rng.int(0, 3); for (let i = 0; i < n; i++) { const a = rng.range(-1, 1); this.stand(st.x + Math.sin(a) * 1.5 + s * 1.3, st.z + Math.cos(a) * 1.2 + c * 1.3, (st.rot || 0) + Math.PI + rng.range(-0.6, 0.6), look(), 'idle'); }
    }
    { const cx = -325.5, cz = -5.5; this.stand(cx, cz, 0, look('scholar'), 'talk');
      for (let i = 0; i < 18 * k; i++) { const a = rng.range(0, Math.PI * 2), r = rng.range(1.6, 3.0); this.stand(cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.atan2(-Math.cos(a), -Math.sin(a)), look(), 'idle'); } }
    for (let i = 0; i < 3; i++) { const a = i * 2.1; this.stand(-362 + Math.cos(a) * 1.7, -2.5 + Math.sin(a) * 1.7, Math.atan2(-Math.cos(a), -Math.sin(a)), look(i === 0 ? 'woman' : null), i === 0 ? 'talk' : 'idle'); }
    for (const b of P.buildings) {
      if (Math.abs(b.z) > 70) continue;
      const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); const L = (lx, lz) => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
      if ((b.front === 'open' || b.front === 'shutters') && rng.chance(0.55)) { const [x, z] = L(rng.range(-b.w / 4, b.w / 4), b.d / 2 - 1.0); this.stand(x, z, b.rot || 0, look(rng.pick(['man', 'woman', 'man'])), 'talk', { yAbs: (b.gy || 0) + (b.base ?? 0.4) }); }
      if (b.tables > 0) {
        const inside = !!b._tablesInside; const n = Math.min(10, b.tables * 2);
        for (let i = 0; i < n; i++) {
          if (!rng.chance(0.6)) continue;
          const ti = Math.floor(i / 2); const per = Math.max(1, Math.floor((b.w - 1.6) / 2.2)); const x0 = -b.w / 2 + 1.2 + (ti % per) * 2.2; const row = Math.floor(ti / per);
          if (x0 > b.w / 2 - 1) continue;
          const side = i % 2 === 0 ? 1 : -1; const tz = inside ? b.d / 2 - 1.4 - row * 1.8 : b.d / 2 + 1.5 + row * 1.6;
          const [x, z] = L(x0 + rng.range(-0.3, 0.3), tz + side * 0.72);
          this.stand(x, z, (b.rot || 0) + (side > 0 ? Math.PI : 0), look(rng.pick(['man', 'laborer', 'man', 'hat'])), 'sit', inside ? { yAbs: (b.gy || 0) + (b._floorTop ?? b.base ?? 0.4) } : {});
        }
      }
    }
    for (let [x0, z0, x1, z1] of [[186, -7, 180, -24], [190, -5, 194, -22], [112, -18, 108, -26], [156, -14, 160, -26]]) {
      const dryP = (x, z) => this.ctx.heightAt(x, z) > WATER_Y + 0.35;
      for (let k = 0; k < 40 && !dryP(x0, z0); k++) { x0 += (x1 - x0) * 0.05; z0 += (z1 - z0) * 0.05; }
      for (let k = 0; k < 40 && !dryP(x1, z1); k++) { x1 += (x0 - x1) * 0.05; z1 += (z0 - z1) * 0.05; }
      const G = this.ctx.solidGrid; const clear = (x, z) => !G || !G.blocked(x, z, this.ctx.heightAt(x, z), 0.45, 1.7);
      for (let k = 0; k < 40 && !clear(x0, z0); k++) { x0 += (x1 - x0) * 0.04; z0 += (z1 - z0) * 0.04; }
      for (let k = 0; k < 40 && !clear(x1, z1); k++) { x1 += (x0 - x1) * 0.04; z1 += (z0 - z1) * 0.04; }
      const L = new Polyline([[x0, z0], [x1, z1]]); for (let i = 0; i < 3; i++) this.walker(L, rng.range(0, L.length), rng.sign(), 0, rng.range(0.7, 1.0), look('porter'), { bounce: true });
    }
    for (const f of P.fields.filter((f) => f.x > 205 && Math.abs(f.z) < 120).slice(0, 10)) this.stand(f.x + rng.range(-f.hw * 0.5, f.hw * 0.5), f.z + rng.range(-f.hd * 0.5, f.hd * 0.5), rng.range(0, 6.28), look('hat'), 'pole');
    this.stand(217, -12, 1.2, this.beast(rng, 'ox', 'ox'), 'idle'); this.stand(219.5, -15, 2.0, this.beast(rng, 'ox', 'ox'), 'idle');
    // pack donkeys resting in front of 孙羊正店 (s≈0.12), facing west, with handlers
    for (const [x, z] of [[-297.5, -1.1], [-294.6, -2.6], [-292.4, 2.1], [-290.2, -3.4], [-288, 0.5], [-285.8, 3.7]]) this.stand(x, z, -Math.PI / 2 + rng.range(-0.25, 0.25), this.beast(rng, 'donkeyP', 'donkey'), 'idle');
    for (const [x, z] of [[-296, 1.6], [-289, -5.6], [-284, 1.2]]) this.stand(x, z, rng.range(0, 6.28), look('laborer'), 'talk');
    for (const [x, z] of [[-275, -40], [-273, -41.2]]) this.stand(x, z, rng.range(0, 6.28), this.beast(rng, 'pig', 'pig'), 'idle');
    // parked carts read off the painting (s≈0.33, 0.67, 0.79)
    this.stand(-134, 6, Math.PI / 2, this.beast(rng, 'oxcart', 'cover', 'cover'), 'idle');
    this.stand(108.6, -38.8, -Math.PI / 2, this.beast(rng, 'barrow', 'cover', 'cover'), 'idle');
    this.stand(223, -14, 0.3, this.beast(rng, 'barrow', 'cover', 'cover'), 'idle');
    this.stand(230.5, -9.7, 1.0, this.beast(rng, 'dog', 'dog'), 'idle'); this.stand(60, 28, -2.6, look('hat'), 'idle');
    this.stand(318, -9.5, 0.4, this.beast(rng, 'pig', 'pig'), 'idle'); this.stand(320, -10, 2.4, { ...this.beast(rng, 'pig', 'pig'), scale: 0.8 }, 'idle');
    for (const [x, z] of [[-24, 3], [-340, 8], [-210, 12], [175, -18], [330, -8]]) this.stand(x, z, rng.range(0, 6), this.beast(rng, 'dog', 'dog'), 'idle');
    for (const [x, z, r] of [[-155, -18.6, 0], [-159, -18.4, 0], [-247, 4.4, Math.PI / 2], [-247, 11.6, Math.PI / 2]]) this.stand(x, z, r, look('man'), 'idle');
    for (let i = 0; i < 7; i++) this.stand(-229 + i * 2.6 + rng.range(-0.4, 0.4), 25.0, 0, look(), 'lean', { onDeck: true });
    // ---- boat crews
    for (const g of this.boats.items) for (const c of g.userData.crew) {
      const clip = c.pose === 'pole' ? 'pole' : c.pose === 'wave' ? 'wave' : c.pose === 'scull' ? 'scull' : c.pose === 'sit' ? 'sit' : 'idle';
      this.add({ mode: 'boat', boat: g, lx: c.x, ly: c.y, lz: c.z, lry: c.ry, ...look(rng.pick(['laborer', 'laborer', 'hat', 'man'])), clip, phase: rng.range(0, 1) });
    }
    const towed = this.boats.items.find((g) => g.userData.spec.towed);
    if (towed) { this.towed = towed; for (let i = 0; i < 6; i++) this.add({ mode: 'tow', boat: towed, idx: i, ...look('laborer'), clip: 'pull', phase: i * 0.17 }); }
  }

  // night watchmen and late walkers carrying paper lanterns through the city
  addNightFolk(rng) {
    const P = this.paths; const routes = [P.cityN, P.cityS, P.cityN2, P.cityS2].filter(Boolean);
    const look = (t) => this.person(rng, t);
    routes.forEach((L, i) => { const a = this.walker(L, rng.range(0, L.length), rng.sign(), 0.4, 0.85, look('man'), { kind: 'watch', lantern: true }); if (a.tpl && this.P.templates.man2) a.tpl = 'man2'; a.c1 = lin(0x3a3a3e); a.c3 = lin(0x1e1c1a); });
    const main = P.main; for (let i = 0; i < 6; i++) { const L = routes[i % routes.length] || main; this.walker(L, rng.range(0, L.length), rng.sign(), rng.range(-1, 1), rng.range(0.9, 1.15), look(rng.pick(['man', 'scholar', 'man', 'woman'])), { kind: 'night', lantern: true }); }
  }
  // which kind of daily rhythm an agent follows
  classify() {
    const R = new RNG(77); const gu = new Map();
    for (const a of this.agents) {
      a.u = R.next(); if (a.group) { if (!gu.has(a.group)) gu.set(a.group, a.u); a.u = gu.get(a.group); }
      if (a.kind) continue;
      const x = a.x ?? (a.path ? a.path.at(a.s || 0, {}).x : a.boat ? a.boat.position.x : 0);
      if (a.mode === 'boat') a.kind = 'boat';
      else if (a.mode === 'tow') a.kind = 'work';
      else if (a.mode === 'follow' || a.mode === 'ride') a.kind = 'inherit';
      else if (a.mode === 'static') a.kind = a.clip === 'pole' ? 'country' : a.yAbs != null || a.clip === 'sit' ? 'eat' : x < -257 ? 'city' : x < 80 ? (R.chance(0.3) ? 'city' : 'market') : 'country';
      else if (a.bounce) a.kind = 'work';
      else if (a.group) a.kind = 'country';
      else a.kind = x < 80 ? 'city' : 'country';
      // walk at the pace that suits the person's gait (an old man shuffles, a porter trudges)
      const M = this.P && this.P.motion;
      if (M && a.mode === 'walk' && !a.group) { const C = this.P.templates[a.tpl].clips, own = a.type === 'porter' ? C.carry : C[a.gait]; if (own) a.speed = own.speed * a.scale * (0.9 + R.next() * 0.18); }
      if (M && a.mode === 'static' && a.tpl && a.clip === 'talk' && R.chance(0.3)) a.idleClip = a.kind === 'market' || a.kind === 'night' ? 'call_normal' : 'respond_normal';
      // some townsfolk walking about in the evening carry their own lanterns
      if (a.kind === 'city' && a.mode === 'walk' && R.chance(0.25)) a.lantern = 'evening';
    }
  }
  schedule(dt, cam, DN) {
    this._sch = (this._sch || 0) - dt; if (this._sch > 0 && this._schInit) return; this._sch = 0.5;
    const pres = {}; for (const k of ['country', 'work', 'market', 'night', 'eat', 'boat', 'watch', 'city']) pres[k] = DN.presence(k);
    const cx = cam.position.x, cz = cam.position.z; const fx = -Math.sin(cam.rotation.y), fz = -Math.cos(cam.rotation.y);
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    for (const a of this.agents) {
      let want;
      if (a.kind === 'inherit') { const r = a.ref || a.mount; want = r ? r.on !== false : true; }
      else want = a.u < (pres[a.kind] ?? 1);
      if (a.lantern === 'evening' || a.lantern === true) a.lanternOn = DN.uGlow.value > 0.2;
      if (a.on === undefined || !this._schInit) { a.on = want; continue; }
      if (want === a.on) continue;
      // only appear / leave where nobody is looking, or at the end of a walk (as if entering a house)
      const x = a.x ?? 0, z = a.z ?? 0; const dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz;
      const behind = (dx * dir.x + dz * dir.z) < 0;
      const atEnd = a.mode === 'walk' && a.path && (a.s < 2 || a.s > a.path.length - 2);
      if (d2 > 3600 || (behind && d2 > 100) || atEnd || a.x == null) a.on = want;
    }
    this._schInit = true;
  }

  surface(x, z) { return this.ctx.surfaceY(x, z); }

  update(dt, t, cam, player, DN = null) {
    this.uTime.value = t;
    if (DN) this.schedule(dt, cam, DN);
    const night = DN ? DN.night : 0, glow = DN ? DN.uGlow.value : 0; const lan = this.lanterns; lan.length = 0;
    const R2 = this.radius * this.radius; const cx = cam.position.x, cz = cam.position.z;
    const meshes = this.meshes; const cnt = {}; for (const k in meshes) cnt[k] = 0;
    const m = this._m, q = this._q, p = this._p, sc = this._s, e = this._e; const tmp = {};
    this.view.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const AS = this.A.species;
    let towLead = null;
    // spatial hash of last positions for local avoidance
    const hash = this._hash || (this._hash = new Map()); hash.clear();
    const HK = (x, z) => Math.floor(x / 2) * 100003 + Math.floor(z / 2);
    for (const a of this.agents) { if (a.x == null || a.mode === 'boat' || a.mode === 'ride' || a.on === false) continue; const ddx = a.x - cx, ddz = a.z - cz; if (ddx * ddx + ddz * ddz > R2) continue; const k = HK(a.x, a.z); let L = hash.get(k); if (!L) hash.set(k, (L = [])); L.push(a); }
    const decay = Math.exp(-dt * 0.6);
    for (const a of this.agents) {
      if (a.on === false) continue;
      let x, z, ry, y, moving = false, rate = 0;
      if (a.mode === 'walk') {
        const L = a.path; let slow = 1;
        if (a.pause > 0) { a.pause -= dt; slow = 0; }
        else if (!a.group && !a.bounce && Math.random() < dt * 0.01) { a.pause = 2 + Math.random() * 4; a.slowF = 0.3; } // stop for a moment, look around
        else {
          const toEnd = a.dir > 0 ? L.length - a.s : a.s; if (toEnd < 1.6) a.slowF = Math.min(a.slowF ?? 1, 0.35 + 0.65 * toEnd / 1.6);
          // advance so that the ground speed stays constant on both sides of a bend
          const kk = L.kap ? L.kap[Math.min(L.kap.length - 1, Math.max(0, Math.round(a.s)))] : 0; const f = clamp(1 - (a.latCur || 0) * kk, 0.35, 3);
          a.s += a.dir * a.speed * (a.slowF ?? 1) * dt / f;
          if (a.s > L.length || a.s < 0) { a.s = clamp(a.s, 0, L.length); a.dir = -a.dir; if (!a.bounce) a.lat = -a.lat; a.pause = a.group ? 0.6 : 0.7 + (a.phase || 0) * 1.2; }
        }
        const at = L.at(a.s, tmp);
        // local avoidance: drift sideways away from people ahead and from the player
        const lead = a.leader && a.leader.dir === a.dir && !(a.leader.pause > 0) ? a.leader : null;
        if (lead) { a.bias = lead.bias || 0; a.slowF = lead.slowF ?? 1; }
        else if (a.x != null && !(a.pause > 0)) {
          const hx = at.dx * a.dir, hz = at.dz * a.dir, nx = -at.dz, nz = at.dx; let push = 0; slow = 1;
          const gx = Math.floor(a.x / 2), gz = Math.floor(a.z / 2);
          for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) {
            const C = hash.get(ix * 100003 + iz); if (!C) continue;
            for (const b of C) { if (b === a || (b.group && b.group === a.group)) continue; const rx = b.x - a.x, rz = b.z - a.z; const d2 = rx * rx + rz * rz; const lim = 1.1 + (a.rad || 0) + (b.rad || 0); const ahead = rx * hx + rz * hz; if (d2 > lim * lim || ahead < -0.2) continue; const c = rx * nx + rz * nz; const w = 1 - Math.sqrt(d2) / lim; push += (c > 0 ? -1 : 1) * w; if (Math.abs(c) < 0.55 && ahead > 0 && ahead < 0.9) slow = Math.min(slow, 0.35 + ahead * 0.5); }
          }
          if (player) { const rx = player.pos.x - a.x, rz = player.pos.z - a.z; const d2 = rx * rx + rz * rz; if (d2 < 2.4 && rx * hx + rz * hz > -0.3) { const c = rx * nx + rz * nz; push += (c > 0 ? -2 : 2) * (1 - Math.sqrt(d2) / 1.55); } }
          a.bias = clamp(((a.bias || 0) + push * dt * 4) * decay, -2.5, 2.5);
          a.slowF = (a.slowF ?? 1) + (slow - (a.slowF ?? 1)) * Math.min(1, dt * 2.5);
        }
        let lat = a.lat + (a.bias || 0);
        const cr = L.corr; let hardLo = -1e9, hardHi = 1e9;
        if (cr) {
          const n = cr.lo.length; const k0 = Math.min(n - 1, Math.max(0, Math.round(a.s)));
          let lo = cr.lo[k0], hi = cr.hi[k0];
          if (lo <= hi) { const m0 = (lo + hi) / 2, rr0 = Math.min(a.rad || 0, (hi - lo) / 2); hardLo = Math.min(lo + rr0, m0); hardHi = Math.max(hi - rr0, m0); }
          if (lo <= hi) for (let q2 = 1; q2 <= 4; q2++) { const k = Math.min(n - 1, Math.max(0, k0 + a.dir * q2)); const l2 = cr.lo[k], h2 = cr.hi[k]; if (l2 > h2) break; const nl = Math.max(lo, l2), nh = Math.min(hi, h2); if (nl > nh - 0.2) break; lo = nl; hi = nh; }
          if (lo <= hi) { const m = (lo + hi) / 2, rr = a.rad || 0; lat = clamp(lat, Math.min(lo + rr, m), Math.max(hi - rr, m)); }
        }
        if (a.latCur == null) a.latCur = lat; else { const dl = clamp(lat - a.latCur, -0.7 * dt, 0.7 * dt); a.latCur += dl; }
        a.latCur = clamp(a.latCur, hardLo, hardHi);
        x = at.x - at.dz * a.latCur; z = at.z + at.dx * a.latCur;
        // chase the path target with a speed cap: position stays continuous and speed never spikes, even at sharp bends
        if (a.x != null) {
          const ddx = x - a.x, ddz = z - a.z, dd = Math.hypot(ddx, ddz); const cap = ((a.pause > 0 ? 0 : a.speed * (a.slowF ?? 1)) * 1.35 + 0.2) * dt;
          if (dd > cap && dd < 6) { x = a.x + (ddx / dd) * cap; z = a.z + (ddz / dd) * cap; }
        }
        // heading follows the actual direction of travel, turned smoothly
        let tgt = Math.atan2(at.dx * a.dir, at.dz * a.dir);
        if (a.x != null) { const vx = x - a.x, vz = z - a.z; if (vx * vx + vz * vz > 1e-6) tgt = Math.atan2(vx, vz); }
        if (a.ryCur == null) a.ryCur = tgt; else { let d = tgt - a.ryCur; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; a.ryCur += clamp(d, -dt * 3.2, dt * 3.2); }
        ry = a.ryCur;
        const travel = a.x == null ? 0 : Math.hypot(x - a.x, z - a.z), turn = a.ry == null ? 0 : Math.abs(ry - a.ry);
        // turning on the spot is done with small steps too
        a.vel = dt > 0 && travel < 6 ? Math.max(travel, turn * 0.17) / dt : 0;
        moving = a.stepping = !a.noAnim && a.vel > (a.stepping ? 0.1 : 0.2); a.x = x; a.z = z; a.ry = ry;
      } else if (a.mode === 'static') { x = a.x; z = a.z; ry = a.ry; }
      else if (a.mode === 'ride') { const mt = a.mount; x = mt.x; z = mt.z; ry = mt.ry; }
      else if (a.mode === 'follow') { const r = a.ref; x = r.x + Math.sin(r.ry) * a.dz; z = r.z + Math.cos(r.ry) * a.dz; ry = r.ry; }
      else if (a.mode === 'boat') { const g = a.boat; p.set(a.lx, a.ly, a.lz).applyMatrix4(g.matrixWorld); x = p.x; z = p.z; ry = g.rotation.y + a.lry; a._y = p.y; }
      else if (a.mode === 'tow') {
        const g = a.boat; const L = this.plan.riverLine;
        const n = L.nearest(g.position.x, g.position.z); const at = L.at(Math.max(0, n.s - 20 - a.idx * 1.5), tmp);
        let off = (at.w || 30) / 2 + 2.4 + (a.idx % 2) * 0.8;
        for (let k = 0; k < 12 && this.ctx.heightAt(at.x + at.dz * off, at.z - at.dx * off) < WATER_Y + 0.25; k++) off += 0.7;
        x = at.x + at.dz * off; z = at.z - at.dx * off; ry = Math.atan2(-at.dx, -at.dz);
        if (a.idx === 5) towLead = [x, z];
      }
      if (x == null) continue;
      if (a.mode === 'follow' || a.mode === 'tow') {
        const travel = a.motionX == null ? 0 : Math.hypot(x - a.motionX, z - a.motionZ);
        a.vel = dt > 0 && travel < 6 ? travel / dt : 0;
        a.motionX = x; a.motionZ = z;
        moving = a.vel > 0.05;
      }
      a._talk = a.talkT > 0 && !!player;
      if (a._talk) {
        a.talkT -= dt;
        if (a.mode === 'walk') a.pause = Math.max(a.pause || 0, 0.4);
        moving = false;
      }
      if (a._talk || a.talkYaw != null) {
        const target = a._talk ? Math.atan2(player.pos.x-x,player.pos.z-z) : ry;
        const from = a.talkYaw ?? ry;
        const delta = Math.atan2(Math.sin(target-from), Math.cos(target-from));
        ry = from + clamp(delta, -2.8*dt, 2.8*dt);
        a.talkYaw = !a._talk && Math.abs(delta) <= 2.8*dt ? null : ry;
      }
      const dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz; if (d2 > R2) continue;
      if (player && a.mode !== 'boat' && a.mode !== 'ride') {
        const px = x - player.pos.x, pz = z - player.pos.z; const dd = px * px + pz * pz; const rr = a.type === 'oxcart' || a.type === 'camel' || a.type === 'horse' || a.type === 'ox' ? 1.4 : 0.45;
        if (dd < rr * rr) { const d = Math.sqrt(dd) || 0.01; const kk = rr / d; x = player.pos.x + px * kk; z = player.pos.z + pz * kk; if (a.mode === 'walk') { a.x = x; a.z = z; } }
      }
      const isP = PEOPLE.has(a.type), isC = CARTS.has(a.type);
      if (a.mode === 'boat') y = a._y;
      else if (a.mode === 'ride') y = this.surface(x, z) + a.h - (a.tpl ? this.P.templates[a.tpl].hipH : 0.95);
      else if (a.yAbs != null) y = a.yAbs;
      else { y = this.surface(x, z); if (a.onDeck) y = this.ctx.surfaceY(x, z - 1.0); }
      const d = Math.sqrt(d2), ball = this._ball; ball.center.set(x, y + 1, z); ball.radius = isP ? 1.4 : 3.2;
      const seen = this.view.intersectsSphere(ball); if (!seen && d > 28) continue;
      let lod = isC ? 0 : isP ? (d < this.lod0 ? 0 : d < this.lod1 ? 1 : d < this.lod2 || !a.tpl ? 2 : 3) : (d < 16 ? 0 : d < 38 ? 'm' : 1);
      if (!seen && a.tpl) lod = 's';
      const key = `${isP && a.tpl ? a.tpl : a.type}|${lod}`; const mesh = meshes[key]; if (!mesh) continue;
      const i = cnt[key]++;
      let pitch = 0;
      if (!isP && a.mode !== 'boat' && a.yAbs == null) {
        const hl = (BODY_LEN[a.type] || 1) * 0.5 * (a.scale || 1); const sx = Math.sin(ry) * hl, sz = Math.cos(ry) * hl;
        const yF = this.surface(x + sx, z + sz), yB = this.surface(x - sx, z - sz); pitch = Math.atan2(yB - yF, 2 * hl); y = Math.max(y, (yF + yB) / 2);
      }
      p.set(x, y, z); e.set(pitch, ry, 0, 'YXZ'); q.setFromEuler(e); sc.setScalar(a.scale || 1); m.compose(p, q, sc); mesh.setMatrixAt(i, m);
      const g = mesh.geometry; const at = g.attributes;
      at.iCol1.array.set(a.c1, i * 3); at.iCol2.array.set(a.c2, i * 3);
      if (mesh.userData.skinned) {
        at.iCol3.array.set(a.c3 || a.c2, i * 3);
        const previous = a.clipName, previousPhase = a.ph || 0;
        let clip, gesture = false;
        if (isP) {
          const HC = a.tpl ? this.P.templates[a.tpl].clips : this.H.clips;
          const loco = moving || a.mode === 'tow';
          const name = a._talk ? 'talk' : loco ? (a.mode === 'tow' ? 'pull' : a.mode === 'follow' ? 'bearer' : a.clip === 'pull' || a.clip === 'bearer' || a.clip === 'push' ? a.clip : a.type === 'porter' ? 'carry' : 'walk') : a.mode === 'follow' ? 'idle' : a.clip || 'idle';
          const nm = night > 0.5 && a.mode === 'boat' && (name === 'pole' || name === 'scull' || name === 'wave') ? 'sit' : name;
          let style = nm;
          if (loco) {
            // own manner of walking unless hurried past it; stride length follows the pace
            const v = (a.vel || 0) / (a.scale || 1), own = HC[a.gait];
            a.pace = a.pace == null ? v : a.pace + (v - a.pace) * Math.min(1, dt * 5);
            if (nm === 'walk') { a.hurry = own ? a.pace > own.speed * (a.hurry ? 1.15 : 1.35) : true; style = !a.hurry ? a.gait : a.pace > 1.32 && HC.walkFast ? 'walkFast' : 'walk'; }
            clip = strideFor(HC, HC[style] ? style : 'walk', a.pace, a.clipName);
          } else clip = HC[style] || HC.idle;
          if (a.lantern && a.lanternOn && glow > 0.05 && lan.length < 60 && d < 90) { const ox = -0.28, oz = 0.32; const c0 = Math.cos(ry), s0 = Math.sin(ry); lan.push({ x: x + ox * c0 + oz * s0, y: y + 0.82, z: z - ox * s0 + oz * c0 }); }
          if (a.mode === 'ride') { a.ph = a.mount.ph || 0; rate = 0; }
          else if (clip.stride) rate = (a.vel || 0) / (clip.stride * (a.scale || 1));
          else rate = ['idle','talk','sit','lean'].includes(name) ? 0.11 + (a.phase || 0) * 0.04 : 0.33;
          const M = this.P && this.P.motion;
          if (M) {
            if (!loco && !a._talk && a.idleClip && HC[a.idleClip]) { clip = HC[a.idleClip]; rate = 1 / (M.seconds[a.idleClip] || 6); }
            // one-off gestures: a bow when greeted, pointing the way when asked
            if (a.gestureT > 0 && HC[a.gesture]) { gesture = true; clip = HC[a.gesture]; rate = 1 / (a.gestureDuration || M.seconds[a.gesture] || 3); a.gestureT -= dt; }
          }
        } else {
          const S = AS[ANIMAL_TYPES[a.type][0]]; clip = S.bake.clips[moving ? 'walk' : 'idle']; rate = moving ? (a.vel || 0) / (S.stride * (a.scale || 1)) : 0.1;
        }
        if (a.clipName !== clip) {
          if (gesture) a.ph = 0;
          else if (a.mode !== 'ride' && !(a.clipName?.stride && clip.stride)) a.ph = a.phase || 0;
          a.clipName = clip;
        }
        a.ph = (a.ph ?? a.phase ?? 0) + rate * dt; a.ph -= Math.floor(a.ph);
        if (isP) blendPose(at.iFrom, i, a, previous, previousPhase, clip, dt);
        at.iClip.array[i * 4] = clip.row; at.iClip.array[i * 4 + 1] = clip.frames; at.iClip.array[i * 4 + 2] = a.ph; at.iClip.array[i * 4 + 3] = 0;
        at.iMisc.array[i * 4] = a.face || 0; at.iMisc.array[i * 4 + 1] = a.tone || 1; at.iMisc.array[i * 4 + 2] = a.straw || 0.5; at.iMisc.array[i * 4 + 3] = a.dirt || 0;
      } else { a.wheel = ((a.wheel || 0) + (a.vel || 0) * dt / (a.type === 'oxcart' ? 0.86 : a.type === 'barrow' ? 0.44 : 1)) % (Math.PI * 2); at.iAnim.array[i * 4] = a.wheel; at.iAnim.array[i * 4 + 1] = 0; at.iAnim.array[i * 4 + 2] = 0; at.iAnim.array[i * 4 + 3] = 0; }
    }
    if (this.lanternMesh) { const lm = this.lanternMesh; lm.count = lan.length; for (let i = 0; i < lan.length; i++) { p.set(lan[i].x, lan[i].y, lan[i].z); q.identity(); sc.setScalar(1); m.compose(p, q, sc); lm.setMatrixAt(i, m); } lm.instanceMatrix.needsUpdate = true; }
    for (const key in meshes) {
      const mesh = meshes[key]; mesh.userData.count = cnt[key]; mesh.count = mesh.userData.shadowOnly ? 0 : cnt[key]; if (!cnt[key]) { mesh.visible = false; continue; } mesh.visible = true; mesh.instanceMatrix.needsUpdate = true;
      const at = mesh.geometry.attributes; at.iCol1.needsUpdate = true; at.iCol2.needsUpdate = true;
      if (at.iFrom) at.iFrom.needsUpdate = true;
      if (mesh.userData.skinned) { at.iCol3.needsUpdate = true; at.iClip.needsUpdate = true; at.iMisc.needsUpdate = true; } else at.iAnim.needsUpdate = true;
    }
    for (const [fm, base] of this.furShells) { fm.count = base.count; fm.visible = base.visible && base.count > 0; }
    if (this.towed && towLead) {
      const g = this.towed; const sp = g.userData.spec; const from = new THREE.Vector3(0, 7.0, sp.len * 0.4).applyMatrix4(g.matrixWorld);
      const to = new THREE.Vector3(towLead[0], this.surface(towLead[0], towLead[1]) + 1.25, towLead[1]);
      this.towLine.position.copy(from); this.towLine.lookAt(to); this.towLine.scale.set(1, 1, from.distanceTo(to)); this.towLine.visible = true;
    }
  }
}

// Player avatar: a scholar in a long robe with the winged cap, using the same skinned rig.
export function makeAvatar(scene, uTime, people = null) {
  const H = people ? { clips: people.templates.scholar.clips, material: people.templates.scholar.material } : humanLibrary(1, uTime);
  const g = (people ? people.templates.scholar.geoms[0] : H.geoms.scholar[0]).clone();
  g.setAttribute('iCol1', new THREE.InstancedBufferAttribute(new Float32Array(lin(0x9fb0b4)), 3));
  g.setAttribute('iCol2', new THREE.InstancedBufferAttribute(new Float32Array(lin(0x7e8f94)), 3));
  g.setAttribute('iCol3', new THREE.InstancedBufferAttribute(new Float32Array(lin(0x2f3846)), 3));
  g.setAttribute('iClip', new THREE.InstancedBufferAttribute(new Float32Array([H.clips.idle.row, H.clips.idle.frames, 0, 0.12]), 4));
  g.setAttribute('iMisc', new THREE.InstancedBufferAttribute(new Float32Array([1, 1.04, 0.5, 0]), 4));
  g.setAttribute('iFrom', new THREE.InstancedBufferAttribute(new Float32Array(2), 2));
  const transition = { clip: H.clips.idle, phase: 0 };
  const m = new THREE.InstancedMesh(g, H.material, 1); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.customDepthMaterial = H.material.userData.depth;
  scene.add(m);
  const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  return {
    mesh: m,
    // length of the stride that suits a speed; the player moves the phase on by distance over it
    strideAt(speed) { const n = speed > 1.2 && H.clips.walkFast ? 'walkFast' : H.clips.walk_scholar ? 'walk_scholar' : 'walk'; this.gait = strideFor(H.clips, n, speed, this.gait); return this.gait.stride; },
    set(x, y, z, ry, amp, rate, phase, dt = 0.016) {
      e.set(0, ry, 0); q.setFromEuler(e); mat4.compose(v.set(x, y, z), q, s); m.setMatrixAt(0, mat4); m.instanceMatrix.needsUpdate = true;
      const a = g.attributes.iClip.array; const c = (rate === 'walk' && this.gait) || H.clips[rate] || H.clips.idle;
      blendPose(g.attributes.iFrom, 0, transition, transition.clip, transition.phase, c, dt);
      g.attributes.iFrom.needsUpdate = true;
      transition.clip = c; transition.phase = phase;
      a[0] = c.row; a[1] = c.frames; a[2] = phase - Math.floor(phase); a[3] = 0; g.attributes.iClip.needsUpdate = true;
    },
  };
}
