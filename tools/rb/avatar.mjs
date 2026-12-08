// Microsoft Rocketbox avatars (MIT) -> the scene's rig: parse FBX, weld, re-pose T-pose to arms-down bind,
// map the 81 biped bones onto our 21, pack face/body textures into an atlas. The result feeds the same
// Song-garment generator as the MakeHuman bodies.
import fs from 'fs';
import { createRequire } from 'module';
import * as THREE from '../../lib/three.module.js';
import { readTGA } from './tga.mjs';
import { ROOT } from '../mh/mh.mjs';
const require = createRequire(import.meta.url);
const sharp = require('/home/ubuntu/sea/node_modules/sharp');
THREE.TextureLoader.prototype.load = function () { return new THREE.Texture(); };
const { FBXLoader } = await import('../vendor/three/FBXLoader.js');
const _warn = console.warn; console.warn = (...a) => { if (String(a[0]).includes('TGA loader')) return; _warn(...a); };

export const RB_DIR = `${ROOT}/raw/rocketbox/src/Assets/Avatars`;
const OURS = ['hips', 'spine', 'chest', 'neck', 'head', 'lClav', 'lUp', 'lLo', 'lHand', 'rClav', 'rUp', 'rLo', 'rHand', 'lThigh', 'lShin', 'lFoot', 'lToe', 'rThigh', 'rShin', 'rFoot', 'rToe'];
const OUR_PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', lClav: 'chest', lUp: 'lClav', lLo: 'lUp', lHand: 'lLo', rClav: 'chest', rUp: 'rClav', rLo: 'rUp', rHand: 'rLo', lThigh: 'hips', lShin: 'lThigh', lFoot: 'lShin', lToe: 'lFoot', rThigh: 'hips', rShin: 'rThigh', rFoot: 'rShin', rToe: 'rFoot' };
const OI = Object.fromEntries(OURS.map((n, i) => [n, i]));
// biped bone -> [[our bone, share]]
function mapBone(n) {
  const b = n.replace(/^Bip01_?/, ''); const s = /^L_|^L[A-Z]/.test(b) ? 'l' : /^R_|^R[A-Z]/.test(b) ? 'r' : '';
  if (b === '' || b === 'Pelvis') return [['hips', 1]];
  if (b === 'Spine') return [['hips', 0.4], ['spine', 0.6]];
  if (b === 'Spine1') return [['spine', 1]];
  if (b === 'Spine2') return [['chest', 1]];
  if (b === 'Neck') return [['neck', 1]];
  if (/_Clavicle$/.test(b)) return [[s + 'Clav', 1]];
  if (/_UpperArm$/.test(b)) return [[s + 'Up', 1]];
  if (/_Forearm$/.test(b)) return [[s + 'Lo', 1]];
  if (/_Hand$/.test(b) || /_Finger/.test(b)) return [[s + 'Hand', 1]];
  if (/_Thigh$/.test(b)) return [[s + 'Thigh', 1]];
  if (/_Calf$/.test(b)) return [[s + 'Shin', 1]];
  if (/_Foot$/.test(b)) return [[s + 'Foot', 1]];
  if (/_Toe/.test(b)) return [[s + 'Toe', 1]];
  return [['head', 1]]; // head, eyes, jaw, lips, brows ...
}

export function loadAvatar(rel, { height = 1.68 } = {}) {
  const name = rel.split('/').pop();
  const buf = fs.readFileSync(`${RB_DIR}/${rel}/Export/${name}.fbx`);
  const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  root.updateMatrixWorld(true);
  let mesh = null; root.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  const g = mesh.geometry; const bones = mesh.skeleton.bones; const nB = bones.length;
  const pos = g.attributes.position, uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m.name);
  const triMat = new Int8Array((g.index ? g.index.count : pos.count) / 3);
  for (const gr of g.groups) for (let t = gr.start / 3; t < (gr.start + gr.count) / 3; t++) triMat[t] = gr.materialIndex;
  // world-space bind positions (cm -> m)
  const v = new THREE.Vector3(); const nV = pos.count; const P = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).multiplyScalar(0.01); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  const BJ = bones.map((b) => b.getWorldPosition(new THREE.Vector3()).multiplyScalar(0.01));
  const bIdx = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const parent = bones.map((b) => (b.parent && b.parent.isBone ? bIdx[b.parent.name] : -1));
  // per-vertex source weights
  const VW = Array.from({ length: nV }, (_, i) => { const r = []; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > 1e-4) r.push([si.getComponent(i, k), w]); } return r; });
  const kids = Array.from({ length: nB }, () => []); parent.forEach((p, i) => { if (p >= 0) kids[p].push(i); });
  const subtree = (i, s = new Set()) => { s.add(i); for (const c of kids[i]) subtree(c, s); return s; };
  const rotate = (bone, q) => { // rotate a bone's subtree about its joint, blending by skin weight
    const S = subtree(bIdx[bone]); const piv = BJ[bIdx[bone]].clone(); const t = new THREE.Vector3();
    for (let i = 0; i < nV; i++) { let k = 0; for (const [b, w] of VW[i]) if (S.has(b)) k += w; if (k <= 0) continue; t.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).sub(piv).applyQuaternion(q).add(piv); P[i * 3] += (t.x - P[i * 3]) * k; P[i * 3 + 1] += (t.y - P[i * 3 + 1]) * k; P[i * 3 + 2] += (t.z - P[i * 3 + 2]) * k; }
    for (const b of S) BJ[b].sub(piv).applyQuaternion(q).add(piv);
  };
  const J = (n) => BJ[bIdx['Bip01_' + n] ?? bIdx[n]];
  const qFrom = (a, b) => new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  // T-pose -> arms hanging, palms to the thighs, fingers relaxed
  for (const [s, S] of [[1, 'L'], [-1, 'R']]) {
    let sh = J(`${S}_UpperArm`).clone(), el = J(`${S}_Forearm`).clone();
    rotate(`Bip01_${S}_UpperArm`, qFrom(el.clone().sub(sh), new THREE.Vector3(s * Math.sin(0.15), -Math.cos(0.15), -0.03)));
    el = J(`${S}_Forearm`).clone(); let wr = J(`${S}_Hand`).clone();
    rotate(`Bip01_${S}_Forearm`, qFrom(wr.clone().sub(el), new THREE.Vector3(s * 0.06, -1, 0.16)));
    el = J(`${S}_Forearm`); wr = J(`${S}_Hand`); const ax = wr.clone().sub(el).normalize();
    const th = J(`${S}_Finger01`).clone().sub(wr); const proj = (x) => x.clone().sub(ax.clone().multiplyScalar(x.dot(ax))).normalize();
    const want = proj(new THREE.Vector3(s * 0.12, 0, 1)), have = proj(th); let ang = Math.acos(THREE.MathUtils.clamp(have.dot(want), -1, 1)); if (have.clone().cross(want).dot(ax) < 0) ang = -ang;
    rotate(`Bip01_${S}_Hand`, new THREE.Quaternion().setFromAxisAngle(ax, ang));
    const palmN = new THREE.Vector3(-s, 0, 0.15).normalize();
    for (let f = 1; f <= 4; f++) for (const [k, deg] of [['', 14 + f * 3], ['1', 28 + f * 3], ['2', 16]]) {
      const n = `Bip01_${S}_Finger${f}${k}`; if (bIdx[n] == null) continue; const c = kids[bIdx[n]][0]; if (c == null) continue;
      const d = BJ[c].clone().sub(BJ[bIdx[n]]).normalize(); rotate(n, new THREE.Quaternion().setFromAxisAngle(d.clone().cross(palmN).normalize(), deg * Math.PI / 180));
    }
  }
  // ground at y = 0, scale to the wanted height (Song people were shorter than the modern models)
  let minY = 1e9, maxY = -1e9; for (let i = 0; i < nV; i++) { minY = Math.min(minY, P[i * 3 + 1]); maxY = Math.max(maxY, P[i * 3 + 1]); }
  const sc = height / (maxY - minY);
  for (let i = 0; i < nV; i++) { P[i * 3] *= sc; P[i * 3 + 1] = (P[i * 3 + 1] - minY) * sc; P[i * 3 + 2] *= sc; }
  for (const b of BJ) { b.x *= sc; b.y = (b.y - minY) * sc; b.z *= sc; }
  // our rig
  const at = { hips: 'Pelvis', spine: 'Spine1', chest: 'Spine2', neck: 'Neck', head: 'Head', lClav: 'L_Clavicle', lUp: 'L_UpperArm', lLo: 'L_Forearm', lHand: 'L_Hand', rClav: 'R_Clavicle', rUp: 'R_UpperArm', rLo: 'R_Forearm', rHand: 'R_Hand', lThigh: 'L_Thigh', lShin: 'L_Calf', lFoot: 'L_Foot', lToe: 'L_Toe0', rThigh: 'R_Thigh', rShin: 'R_Calf', rFoot: 'R_Foot', rToe: 'R_Toe0' };
  const rig = OURS.map((n) => [n, OUR_PARENT[n], J(at[n]).toArray().map((x) => +x.toFixed(4))]);
  const ourW = VW.map((list) => { const m = new Map(); for (const [b, w] of list) for (const [o, k] of mapBone(bones[b].name)) m.set(OI[o], (m.get(OI[o]) || 0) + w * k); const a = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = a.reduce((q, x) => q + x[1], 0) || 1; return a.map(([b, w]) => [b, w / s]); });
  // weld corners by position so the garment shells see a connected surface
  const key = new Map(); const weld = new Int32Array(nV); const WP = [], WW = [];
  for (let i = 0; i < nV; i++) { const k = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`; if (!key.has(k)) { key.set(k, WP.length / 3); WP.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); WW.push(ourW[i]); } weld[i] = key.get(k); }
  const idx = g.index ? g.index.array : Uint32Array.from({ length: nV }, (_, i) => i);
  const matName = (t) => (mats[triMat[t]] || '').toLowerCase();
  const faces = [], lashes = [];
  const eyeL = J('LEye'), eyeR = J('REye');
  for (let t = 0; t < idx.length / 3; t++) {
    const c = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]; const m = matName(t);
    if (m.includes('opacity')) { // hair cards are dropped (caps and buns replace modern hair); keep the eyelashes
      const cy = c.reduce((s, i) => s + P[i * 3 + 1], 0) / 3, cx = c.reduce((s, i) => s + P[i * 3], 0) / 3, cz = c.reduce((s, i) => s + P[i * 3 + 2], 0) / 3;
      const dE = Math.min(Math.hypot(cx - eyeL.x, cy - eyeL.y, cz - eyeL.z), Math.hypot(cx - eyeR.x, cy - eyeR.y, cz - eyeR.z));
      if (dE < 0.032) lashes.push(c); continue;
    }
    faces.push({ v: c.map((i) => weld[i]), t: c, head: m.includes('head') });
  }
  // texture atlas: head | body (left/right halves); our skin shader samples one map
  const UV = new Float32Array(nV * 2); const headCorner = new Uint8Array(nV);
  for (const f of faces) for (const i of f.t) headCorner[i] = f.head ? 1 : 2;
  for (let i = 0; i < nV; i++) { const u = uv.getX(i), w = uv.getY(i); const uu = u - Math.floor(u), vv = w - Math.floor(w); UV[i * 2] = headCorner[i] === 1 ? uu * 0.5 : 0.5 + uu * 0.5; UV[i * 2 + 1] = vv; }
  const LUV = new Float32Array(nV * 2); for (const c of lashes) for (const i of c) { LUV[i * 2] = uv.getX(i); LUV[i * 2 + 1] = uv.getY(i); }
  const WPf = Float32Array.from(WP);
  const src = { P: WPf, F: faces, UV, W: WW, N: normalsOf(WPf, faces), dense: true };
  const body = { rig, J: { 'eye.L': { head: eyeL.toArray() }, 'eye.R': { head: eyeR.toArray() } }, height, name };
  return { body, src, lashes: lashes.map((c) => c.map((i) => ({ p: [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], uv: [LUV[i * 2], LUV[i * 2 + 1]], w: ourW[i] }))), mats, texDir: `${RB_DIR}/${rel}/Textures`, tris: idx.length / 3 };
}
function normalsOf(P, F) {
  const n = P.length / 3; const N = new Float32Array(n * 3); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const f of F) { a.fromArray(P, f.v[0] * 3); b.fromArray(P, f.v[1] * 3); c.fromArray(P, f.v[2] * 3); const fn = b.sub(a).cross(c.sub(a)); for (const i of f.v) { N[i * 3] += fn.x; N[i * 3 + 1] += fn.y; N[i * 3 + 2] += fn.z; } }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
  return N;
}
// textures -> assets/people/<key>_skin.jpg (head|body colour), <key>_skinN.jpg (normals), <key>_parts.png (eyelash alpha)
export async function packTextures(av, key, out) {
  const files = fs.readdirSync(av.texDir); const find = (re) => files.find((f) => re.test(f));
  const load = (f, size) => { const t = readTGA(`${av.texDir}/${f}`); return sharp(t.data, { raw: { width: t.width, height: t.height, channels: t.channels } }).resize(size, size).removeAlpha().toBuffer(); };
  const atlas = async (reHead, reBody, file, q) => { const h = find(reHead), b = find(reBody); if (!h || !b) return false; const L = [{ input: await load(h, 1024), raw: { width: 1024, height: 1024, channels: 3 }, left: 0, top: 0 }, { input: await load(b, 1024), raw: { width: 1024, height: 1024, channels: 3 }, left: 1024, top: 0 }]; await sharp({ create: { width: 2048, height: 1024, channels: 3, background: '#000' } }).composite(L).jpeg({ quality: q, mozjpeg: true }).toFile(`${out}/${file}`); return true; };
  await atlas(/head_color/, /body_color/, `${key}_skin.jpg`, 86);
  const hasN = await atlas(/head_normal/, /body_normal/, `${key}_skinN.jpg`, 88);
  const op = find(/opacity/); if (op) { const t = readTGA(`${av.texDir}/${op}`); await sharp(t.data, { raw: { width: t.width, height: t.height, channels: t.channels } }).resize(512, 256).png({ compressionLevel: 9 }).toFile(`${out}/${key}_parts.png`); }
  return { skin: `${key}_skin.jpg`, skinN: hasN ? `${key}_skinN.jpg` : null, parts: op ? `${key}_parts.png` : null };
}
