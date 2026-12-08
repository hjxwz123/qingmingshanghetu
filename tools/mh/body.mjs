// Build a posed, rigged MakeHuman body for the scene's 21-bone rig.
import * as THREE from '../../lib/three.module.js';
import { loadObj, macroTargets, modTargets, applyTargets, loadSkel, boneHeadsTails, loadProxy, fitProxy, DATA, SYS } from './mh.mjs';

export const BASE = loadObj(`${DATA}/3dobjs/base.obj`);
export const SKEL = loadSkel();
const NV = BASE.n;

// MakeHuman bone -> scene bone
const OURS = ['hips', 'spine', 'chest', 'neck', 'head', 'lClav', 'lUp', 'lLo', 'lHand', 'rClav', 'rUp', 'rLo', 'rHand', 'lThigh', 'lShin', 'lFoot', 'lToe', 'rThigh', 'rShin', 'rFoot', 'rToe'];
export const OUR_PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', lClav: 'chest', lUp: 'lClav', lLo: 'lUp', lHand: 'lLo', rClav: 'chest', rUp: 'rClav', rLo: 'rUp', rHand: 'rLo', lThigh: 'hips', lShin: 'lThigh', lFoot: 'lShin', lToe: 'lFoot', rThigh: 'hips', rShin: 'rThigh', rFoot: 'rShin', rToe: 'rFoot' };
export const OUR_INDEX = Object.fromEntries(OURS.map((n, i) => [n, i]));
export { OURS };
function mapBone(n) {
  const s = n.endsWith('.L') ? 'l' : n.endsWith('.R') ? 'r' : '';
  const b = n.replace(/\.[LR]$/, '');
  if (b === 'root' || b === 'pelvis' || b === 'spine05' || b === 'spine04') return [['hips', 1]];
  if (b === 'spine03') return [['spine', 0.7], ['hips', 0.3]];
  if (b === 'spine02') return [['spine', 0.6], ['chest', 0.4]];
  if (b === 'spine01' || b === 'breast') return [['chest', 1]];
  if (b === 'neck01') return [['neck', 0.75], ['chest', 0.25]];
  if (b === 'neck02' || b === 'neck03') return [['neck', 1]];
  if (b === 'clavicle') return [[s + 'Clav', 1]];
  if (b === 'shoulder01') return [[s + 'Clav', 0.45], [s + 'Up', 0.55]];
  if (b.startsWith('upperarm')) return [[s + 'Up', 1]];
  if (b === 'lowerarm01') return [[s + 'Lo', 1]];
  if (b === 'lowerarm02') return [[s + 'Lo', 0.85], [s + 'Hand', 0.15]];
  if (b === 'wrist' || b.startsWith('metacarpal') || b.startsWith('finger')) return [[s + 'Hand', 1]];
  if (b.startsWith('upperleg')) return [[s + 'Thigh', 1]];
  if (b.startsWith('lowerleg')) return [[s + 'Shin', 1]];
  if (b === 'foot') return [[s + 'Foot', 1]];
  if (b.startsWith('toe')) return [[s + 'Toe', 1]];
  return [['head', 1]]; // head, jaw, eyes, tongue, facial muscles
}

// per-vertex MakeHuman weights
const PERV = Array.from({ length: NV }, () => []);
for (const [b, list] of Object.entries(SKEL.weights)) for (const [v, w] of list) PERV[v].push([b, w]);
const CHILDREN = {}; for (const [n, b] of Object.entries(SKEL.bones)) { if (b.parent) (CHILDREN[b.parent] ||= []).push(n); }
function subtree(n, out = new Set()) { out.add(n); for (const c of CHILDREN[n] || []) subtree(c, out); return out; }
function chainW(root) { const S = subtree(root); const w = new Float32Array(NV); for (let i = 0; i < NV; i++) for (const [b, x] of PERV[i]) if (S.has(b)) w[i] += x; return w; }
const CHAIN = new Map(); const chain = (n) => { if (!CHAIN.has(n)) CHAIN.set(n, chainW(n)); return CHAIN.get(n); };

// our weights per base vertex: [[boneIndex, w] x<=4]
export const OURW = PERV.map((list) => {
  const m = new Map(); for (const [b, w] of list) for (const [o, k] of mapBone(b)) m.set(o, (m.get(o) || 0) + w * k);
  const arr = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const s = arr.reduce((a, x) => a + x[1], 0) || 1;
  return arr.map(([o, w]) => [OUR_INDEX[o], w / s]);
});

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// rotate the subtree of MH bone `bone` about `pivot` by quaternion q (weights blend partial influence)
function rotate(V, J, bone, pivot, q) {
  const w = chain(bone); const p = pivot.clone(); const t = new THREE.Vector3();
  for (let i = 0; i < NV; i++) {
    const k = w[i]; if (k <= 0) continue;
    t.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]).sub(p).applyQuaternion(q).add(p);
    V[i * 3] += (t.x - V[i * 3]) * k; V[i * 3 + 1] += (t.y - V[i * 3 + 1]) * k; V[i * 3 + 2] += (t.z - V[i * 3 + 2]) * k;
  }
  for (const n of subtree(bone)) for (const key of ['head', 'tail']) { const a = v3(J[n][key]).sub(p).applyQuaternion(q).add(p); J[n][key] = [a.x, a.y, a.z]; }
}
const qFrom = (a, b) => new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

// pose the base mesh into the scene's bind pose: arms hanging, palms in, fingers relaxed, feet under the hips
function bindPose(V, J, opt) {
  for (const [s, S] of [[1, 'L'], [-1, 'R']]) {
    // upper arm down to ~8 degrees from vertical
    let sh = v3(J[`upperarm01.${S}`].head), el = v3(J[`lowerarm01.${S}`].head);
    rotate(V, J, `upperarm01.${S}`, sh, qFrom(el.clone().sub(sh), new THREE.Vector3(s * Math.sin(0.15), -Math.cos(0.15), -0.03)));
    // forearm nearly straight, a little forward
    el = v3(J[`lowerarm01.${S}`].head); let wr = v3(J[`wrist.${S}`].head);
    rotate(V, J, `lowerarm01.${S}`, el, qFrom(wr.clone().sub(el), new THREE.Vector3(s * 0.06, -1, 0.16)));
    // forearm twist so the thumb points forward and the palm faces the thigh
    el = v3(J[`lowerarm01.${S}`].head); wr = v3(J[`wrist.${S}`].head); const ax = wr.clone().sub(el).normalize();
    const th = v3(J[`finger1-2.${S}`].head).sub(wr); const proj = (v) => v.clone().sub(ax.clone().multiplyScalar(v.dot(ax))).normalize();
    const want = proj(new THREE.Vector3(s * 0.12, 0, 1)); const have = proj(th);
    let ang = Math.acos(THREE.MathUtils.clamp(have.dot(want), -1, 1)); if (have.clone().cross(want).dot(ax) < 0) ang = -ang;
    rotate(V, J, `lowerarm02.${S}`, wr, new THREE.Quaternion().setFromAxisAngle(ax, ang));
    // relaxed finger curl toward the palm (palm normal ~ medial)
    const palmN = new THREE.Vector3(-s, 0, 0.15).normalize();
    for (let f = 2; f <= 5; f++) for (const [k, deg] of [[1, 14 + f * 3], [2, 28 + f * 3], [3, 16]]) {
      const n = `finger${f}-${k}.${S}`; const hd = v3(J[n].head), tl = v3(J[n].tail); const d = tl.clone().sub(hd).normalize();
      const axis = d.clone().cross(palmN).normalize(); rotate(V, J, n, hd, new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180));
    }
    { const n = `finger1-2.${S}`; const hd = v3(J[n].head), tl = v3(J[n].tail); const d = tl.clone().sub(hd).normalize(); const axis = d.clone().cross(palmN).normalize(); rotate(V, J, n, hd, new THREE.Quaternion().setFromAxisAngle(axis, 0.25)); }
    // legs: ankles under the hip joints (slight A stance)
    const hp = v3(J[`upperleg01.${S}`].head), an = v3(J[`foot.${S}`].head);
    const tgt = new THREE.Vector3(hp.x + s * (opt.stance ?? 0.12), an.y, an.z);
    rotate(V, J, `upperleg01.${S}`, hp, qFrom(an.clone().sub(hp), tgt.sub(hp)));
  }
}

// one MakeHuman character
export function makeBody(cfg) {
  const list = [...macroTargets(cfg.macro), ...modTargets(cfg.mods || [])];
  const V = applyTargets(BASE.v, list);
  const J = boneHeadsTails(V, SKEL);
  bindPose(V, J, cfg);
  // ground: soles at y=0; metres
  let minY = 1e9; for (const f of BASE.faces) if (f.g === 'body') for (const i of f.v) minY = Math.min(minY, V[i * 3 + 1]);
  for (let i = 0; i < NV; i++) { V[i * 3] *= 0.1; V[i * 3 + 1] = (V[i * 3 + 1] - minY) * 0.1; V[i * 3 + 2] *= 0.1; }
  for (const n in J) for (const k of ['head', 'tail']) { const a = J[n][k]; J[n][k] = [a[0] * 0.1, (a[1] - minY) * 0.1, a[2] * 0.1]; }
  // scene rig joints
  const H = (n, k = 'head') => J[n][k];
  const P = {
    hips: H('spine05'), spine: H('spine03'), chest: H('spine01'), neck: H('neck01'), head: H('head'),
    lClav: H('clavicle.L'), lUp: H('upperarm01.L'), lLo: H('lowerarm01.L'), lHand: H('wrist.L'),
    rClav: H('clavicle.R'), rUp: H('upperarm01.R'), rLo: H('lowerarm01.R'), rHand: H('wrist.R'),
    lThigh: H('upperleg01.L'), lShin: H('lowerleg01.L'), lFoot: H('foot.L'), lToe: H('toe3-1.L'),
    rThigh: H('upperleg01.R'), rShin: H('lowerleg01.R'), rFoot: H('foot.R'), rToe: H('toe3-1.R'),
  };
  const rig = OURS.map((n) => [n, OUR_PARENT[n], P[n].map((x) => +x.toFixed(4))]);
  return { V, J, rig, cfg };
}

// ---------------------------------------------------------------- mesh assembly helpers
export class MeshOut {
  constructor() { this.P = []; this.N = []; this.UV = []; this.BI = []; this.BW = []; this.M = []; this.I = []; this.ref = []; this.D = []; }
  get n() { return this.P.length / 3; }
  vert(p, uv, w, mat, ref = -1) {
    this.P.push(p[0], p[1], p[2]); this.UV.push(uv[0], uv[1]); this.M.push(mat); this.ref.push(ref); this.D.push(0, 0, 0);
    const bi = [0, 0, 0, 0], bw = [0, 0, 0, 0]; w.slice(0, 4).forEach(([b, x], k) => { bi[k] = b; bw[k] = x; });
    const s = bw[0] + bw[1] + bw[2] + bw[3] || 1; this.BI.push(...bi); this.BW.push(...bw.map((x) => x / s));
    return this.n - 1;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  // gravity-corrected offset: the part of the vertex position that should always hang straight down (sleeve bags)
  droop(i, d) { this.D[i * 3] = d[0]; this.D[i * 3 + 1] = d[1]; this.D[i * 3 + 2] = d[2]; }
  // smooth normals, welding by position so UV seams stay shaded continuously
  normals() {
    const n = this.n; const N = new Float32Array(n * 3); const key = new Map(); const grp = new Int32Array(n);
    for (let i = 0; i < n; i++) { const k = `${Math.round(this.P[i * 3] * 1e5)},${Math.round(this.P[i * 3 + 1] * 1e5)},${Math.round(this.P[i * 3 + 2] * 1e5)},${this.M[i] === 0 ? 0 : this.M[i]}`; if (!key.has(k)) key.set(k, i); grp[i] = key.get(k); }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < this.I.length; t += 3) {
      const [i0, i1, i2] = [this.I[t], this.I[t + 1], this.I[t + 2]];
      a.fromArray(this.P, i0 * 3); b.fromArray(this.P, i1 * 3); c.fromArray(this.P, i2 * 3);
      const fn = b.sub(a).cross(c.sub(a)); // area weighted
      for (const i of [i0, i1, i2]) { const g = grp[i]; N[g * 3] += fn.x; N[g * 3 + 1] += fn.y; N[g * 3 + 2] += fn.z; }
    }
    for (let i = 0; i < n; i++) { const g = grp[i]; const x = N[g * 3], y = N[g * 3 + 1], z = N[g * 3 + 2]; const l = Math.hypot(x, y, z) || 1; this.N[i * 3] = x / l; this.N[i * 3 + 1] = y / l; this.N[i * 3 + 2] = z / l; }
    return this;
  }
}

// add base-mesh faces of a group to the output (keep(faceIndex) filters), uv transform optional
export function addBaseFaces(out, body, { group = 'body', keep = () => true, mat = 0, uvT = (u, v) => [u, v] } = {}) {
  const map = new Map();
  BASE.faces.forEach((f, fi) => {
    if (f.g !== group || !keep(fi, f)) return;
    const ids = f.v.map((vi, k) => {
      const ti = f.t[k]; const key = vi * 100000 + ti;
      if (!map.has(key)) map.set(key, out.vert([body.V[vi * 3], body.V[vi * 3 + 1], body.V[vi * 3 + 2]], uvT(BASE.vt[ti * 2], BASE.vt[ti * 2 + 1]), OURW[vi], mat, vi));
      return map.get(key);
    });
    for (let k = 1; k + 1 < ids.length; k++) out.tri(ids[0], ids[k], ids[k + 1]);
  });
  return out;
}

// fit a proxy (eyes/brows/lashes/low-poly body) and add it
const PXC = new Map();
export function proxy(file) { if (!PXC.has(file)) PXC.set(file, loadProxy(file)); return PXC.get(file); }
export function addProxy(out, body, file, { mat = 0, uvT = (u, v) => [u, v], keepFace = () => true, weightOverride = null } = {}) {
  const px = proxy(file); const P = fitProxy(body.V, px);
  // proxies are authored in decimetres relative to the unposed base; fitProxy uses posed metres directly, offsets scale with the mesh
  const W = px.refs.map(([a, b, c, wa, wb, wc]) => {
    if (weightOverride) return weightOverride;
    const m = new Map(); for (const [vi, k] of [[a, wa], [b, wb], [c, wc]]) for (const [bi, w] of OURW[vi]) m.set(bi, (m.get(bi) || 0) + w * k);
    return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  });
  const o = px.obj; const map = new Map();
  o.faces.forEach((f, fi) => {
    if (!keepFace(fi, f, px)) return;
    const ids = f.v.map((vi, k) => {
      const ti = f.t[k]; const key = vi * 100000 + ti;
      if (!map.has(key)) map.set(key, out.vert([P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]], uvT(o.vt[ti * 2], o.vt[ti * 2 + 1]), W[vi], mat, -2 - vi));
      return map.get(key);
    });
    for (let k = 1; k + 1 < ids.length; k++) out.tri(ids[0], ids[k], ids[k + 1]);
  });
  return { P, px };
}
export const PX = {
  eyes: `${SYS}/eyes/high-poly/high-poly.mhclo`, eyesLo: `${SYS}/eyes/low-poly/low-poly.mhclo`,
  brow: (n) => `${SYS}/eyebrows/eyebrow${n}/eyebrow${n}.mhclo`, lash: (n) => `${SYS}/eyelashes/eyelashes0${n}/eyelashes0${n}.mhclo`,
  male1591: `${SYS}/proxymeshes/male1591/male1591.proxy`, female1605: `${SYS}/proxymeshes/female1605/female1605.proxy`, p741: `${SYS}/proxymeshes/proxy741/proxy741.proxy`,
};

// ---------------------------------------------------------------- source meshes for a LOD (base body or a fitted low-poly proxy)
function vertexNormals(P, F) {
  const n = P.length / 3; const N = new Float32Array(n * 3); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const f of F) for (let k = 1; k + 1 < f.v.length; k++) {
    const i0 = f.v[0], i1 = f.v[k], i2 = f.v[k + 1];
    a.fromArray(P, i0 * 3); b.fromArray(P, i1 * 3); c.fromArray(P, i2 * 3); const fn = b.sub(a).cross(c.sub(a));
    for (const i of [i0, i1, i2]) { N[i * 3] += fn.x; N[i * 3 + 1] += fn.y; N[i * 3 + 2] += fn.z; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
  return N;
}
export function srcFromBase(body) {
  const F = BASE.faces.filter((f) => f.g === 'body');
  return { P: body.V, F, UV: BASE.vt, W: OURW, N: vertexNormals(body.V, F), dense: true };
}
export function srcFromProxy(body, file) {
  const px = proxy(file); const P = fitProxy(body.V, px);
  const W = px.refs.map(([a, b, c, wa, wb, wc]) => {
    const m = new Map(); for (const [vi, k] of [[a, wa], [b, wb], [c, wc]]) for (const [bi, w] of OURW[vi]) m.set(bi, (m.get(bi) || 0) + w * k);
    const arr = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = arr.reduce((q, x) => q + x[1], 0) || 1; return arr.map(([bi, w]) => [bi, w / s]);
  });
  return { P, F: px.obj.faces, UV: px.obj.vt, W, N: vertexNormals(P, px.obj.faces), dense: false };
}
export function addSrcFaces(out, src, { keep = () => true, mat = 0 } = {}) {
  const map = new Map();
  src.F.forEach((f, fi) => {
    if (!keep(f, fi)) return;
    const ids = f.v.map((vi, k) => { const ti = f.t[k]; const key = `${vi}|${Math.round(src.UV[ti * 2] * 8192)}|${Math.round(src.UV[ti * 2 + 1] * 8192)}`; if (!map.has(key)) map.set(key, out.vert([src.P[vi * 3], src.P[vi * 3 + 1], src.P[vi * 3 + 2]], [src.UV[ti * 2], src.UV[ti * 2 + 1]], src.W[vi], mat, vi)); return map.get(key); });
    for (let k = 1; k + 1 < ids.length; k++) out.tri(ids[0], ids[k], ids[k + 1]);
  });
}
