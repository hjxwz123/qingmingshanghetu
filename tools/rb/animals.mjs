// node tools/rb/animals.mjs -> assets/animals/animals.{json,bin} + textures
// Microsoft Rocketbox animals (MIT): photo-textured, skinned to 3ds Max biped-style quadruped skeletons, no animation.
// We keep their skeleton, map our procedural gait onto it at runtime, and add Song-era loads (saddle cloth, packs, charcoal).
import fs from 'fs';
import { createRequire } from 'module';
import * as THREE from '../../lib/three.module.js';
import { readTGA } from './tga.mjs';
import { ROOT } from '../mh/mh.mjs';
import { MeshoptSimplifier } from '../node/node_modules/meshoptimizer/index.js';
await MeshoptSimplifier.ready;
const require = createRequire(import.meta.url);
const sharp = require('/home/ubuntu/sea/node_modules/sharp');
THREE.TextureLoader.prototype.load = function () { return new THREE.Texture(); };
const _w = console.warn; console.warn = (...a) => { if (String(a[0]).includes('TGA loader')) return; _w(...a); };
const { FBXLoader } = await import('../vendor/three/FBXLoader.js');

const SRC = `${ROOT}/raw/rocketbox/src/Assets/Animals`, OUT = `${ROOT}/assets/animals`; fs.mkdirSync(OUT, { recursive: true });
// species -> model, withers height (m) of a Song-era animal (smaller than modern breeds), loads per type
const SPECIES = {
  donkey: { model: 'Donkey_Grey_01', withers: 1.08 }, horse: { model: 'Horse_Brown_01', withers: 1.38 }, ox: { model: 'Bull_Brown_01', withers: 1.25 },
  camel: { model: 'Camel_TwoHump_01', withers: 1.75 }, pig: { model: 'Pig_Pink_01', withers: 0.58 }, dog: { model: 'Dog_GermanShepard_01', withers: 0.5 },
};
const TYPES = { donkey: ['donkey', 'saddle'], donkeyC: ['donkey', 'charcoal'], donkeyP: ['donkey', 'packs'], horse: ['horse', 'saddle'], ox: ['ox', null], camel: ['camel', 'camel'], pig: ['pig', null], dog: ['dog', null] };

const chunks = []; let off = 0;
const push = (t) => { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } const b = Buffer.from(t.buffer, t.byteOffset, t.byteLength); chunks.push(b); const o = off; off += b.length; return o; };
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const half = (v) => { f32[0] = v; const x = u32[0]; const s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15; const m = x & 0x7fffff; if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >>> 13); };

function heightToNormal(gray, w, h, k) {
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const H = (xx, yy) => gray[((yy + h) % h) * w + ((xx + w) % w)] / 255;
    const dx = (H(x + 1, y) - H(x - 1, y)) * k, dy = (H(x, y + 1) - H(x, y - 1)) * k; const l = Math.hypot(dx, dy, 1);
    const o = (y * w + x) * 3; out[o] = (-dx / l * 0.5 + 0.5) * 255; out[o + 1] = (dy / l * 0.5 + 0.5) * 255; out[o + 2] = (1 / l * 0.5 + 0.5) * 255;
  }
  return out;
}

const meta = { species: {}, types: {} };
for (const [sp, S] of Object.entries(SPECIES)) {
  const buf = fs.readFileSync(`${SRC}/${S.model}/Export/${S.model}.fbx`);
  const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), ''); root.updateMatrixWorld(true);
  let mesh = null; root.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  const g = mesh.geometry, bones = mesh.skeleton.bones, pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight; const nV = pos.count;
  const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const P = new Float32Array(nV * 3), N = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).multiplyScalar(0.01); P.set([v.x, v.y, v.z], i * 3); v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize(); N.set([v.x, v.y, v.z], i * 3); }
  const BJ = bones.map((b) => b.getWorldPosition(new THREE.Vector3()).multiplyScalar(0.01));
  const find = (suffix) => bones.findIndex((b) => b.name.endsWith(suffix));
  // facing: the head must point to +z
  const flip = BJ[find('_Head')].z < BJ[find('_Pelvis')].z;
  if (flip) { for (let i = 0; i < nV; i++) { P[i * 3] *= -1; P[i * 3 + 2] *= -1; N[i * 3] *= -1; N[i * 3 + 2] *= -1; } for (const b of BJ) { b.x *= -1; b.z *= -1; } }
  // scale to the wanted withers height (shoulder ~ the Spine2 / clavicle level), ground at 0
  let minY = 1e9; for (let i = 0; i < nV; i++) minY = Math.min(minY, P[i * 3 + 1]);
  const wi = find('_L_Clavicle') >= 0 ? find('_L_Clavicle') : find('_Spine2') >= 0 ? find('_Spine2') : find('_Spine1');
  const sc = S.withers / (BJ[wi].y - minY);
  for (let i = 0; i < nV; i++) { P[i * 3] *= sc; P[i * 3 + 1] = (P[i * 3 + 1] - minY) * sc; P[i * 3 + 2] *= sc; }
  for (const b of BJ) { b.x *= sc; b.y = (b.y - minY) * sc; b.z *= sc; }
  const parent = bones.map((b) => { let a = b.parent; while (a && bones.indexOf(a) < 0) a = a.parent; return a ? bones.indexOf(a) : -1; });
  const rig = bones.map((b, i) => [b.name, parent[i] >= 0 ? bones[parent[i]].name : null, BJ[i].toArray().map((x) => +x.toFixed(4))]);
  // mesh arrays: material 0 = textured coat, 5 = load cloth (iCol3), 6 = wood/leather
  const OP = Array.from(P), ON = Array.from(N), OUV = [], OBI = [], OBW = [], OM = [];
  for (let i = 0; i < nV; i++) { OUV.push(uv.getX(i), uv.getY(i)); for (let k = 0; k < 4; k++) { OBI.push(si.getComponent(i, k)); OBW.push(sw.getComponent(i, k)); } OM.push(0); }
  const I = Array.from(g.index ? g.index.array : Uint32Array.from({ length: nV }, (_, i) => i));
  const spineB = find('_Spine1') >= 0 ? find('_Spine1') : find('_Spine'), backY = BJ[wi].y;
  // back line height at z from the mesh (top of the torso)
  const backAt = (z) => { let top = 0; for (let i = 0; i < nV; i++) if (Math.abs(P[i * 3 + 2] - z) < 0.06 && Math.abs(P[i * 3]) < 0.08) top = Math.max(top, P[i * 3 + 1]); return top || backY; };
  const halfWidth = (z, y) => { let w = 0; for (let i = 0; i < nV; i++) if (Math.abs(P[i * 3 + 2] - z) < 0.06 && Math.abs(P[i * 3 + 1] - y) < 0.08) w = Math.max(w, Math.abs(P[i * 3])); return w || 0.18; };
  const box = (out, cx, cy, cz, sx, sy, sz, mat, bone) => { // a soft box (rounded by normals) skinned rigidly to one bone
    const b = out.P.length / 3; const V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
    const F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];
    for (const f of F) { const nb = out.P.length / 3; const fn = new THREE.Vector3(); for (const k of f) fn.add(new THREE.Vector3(...V[k])); fn.normalize();
      for (const k of f) { const p = V[k]; out.P.push(cx + p[0] * sx / 2, cy + p[1] * sy / 2, cz + p[2] * sz / 2); const n = new THREE.Vector3(...p).normalize().lerp(fn, 0.5).normalize(); out.N.push(n.x, n.y, n.z); out.UV.push(0, 0); out.BI.push(bone, 0, 0, 0); out.BW.push(1, 0, 0, 0); out.M.push(mat); }
      out.I.push(nb, nb + 1, nb + 2, nb, nb + 2, nb + 3); }
    void b;
  };
  // a soft, slightly lumpy sack: subdivided cube pushed toward a superellipsoid
  const sack = (out, cx, cy, cz, sx, sy, sz, mat, bone, round = 0.75, lump = 0.06, seg = 5) => {
    const faces = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (const [ax, au, av] of faces) for (const sgn of [1, -1]) {
      const base = out.P.length / 3;
      for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
        const q = [0, 0, 0]; q[ax] = sgn; q[au] = (i / seg) * 2 - 1; q[av] = (j / seg) * 2 - 1;
        const l = Math.hypot(q[0], q[1], q[2]); const r = q.map((c) => c * (1 - round) + (c / l) * round);
        const n = 1 + lump * Math.sin(r[0] * 7 + r[1] * 5 + cx * 9) * Math.sin(r[2] * 6 + cz * 7);
        const p = [cx + r[0] * sx / 2 * n, cy + r[1] * sy / 2 * n, cz + r[2] * sz / 2 * n];
        const nn = new THREE.Vector3(r[0] / sx, r[1] / sy, r[2] / sz).normalize();
        out.P.push(...p); out.N.push(nn.x, nn.y, nn.z); out.UV.push(0, 0); out.BI.push(bone, 0, 0, 0); out.BW.push(1, 0, 0, 0); out.M.push(mat);
      }
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + 1, c = a + seg + 2, d = a + seg + 1; const flipT = (sgn > 0) !== ([0, 2, 1].includes(au) && ax === 1 ? true : (ax + 1) % 3 === au); if (flipT) out.I.push(a, c, b, a, d, c); else out.I.push(a, b, c, a, c, d); }
    }
  };
  // a cloth draped over the back: an arc around the barrel, extruded along the spine
  const drape = (out, zc, len, yb, hw, mat, bone, down = 1.15) => {
    const base = out.P.length / 3; const NA = 12, NZ = 4; const r = hw * 1.08, cy = yb - r * 0.98;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NA; i++) {
      const th = (i / NA * 2 - 1) * down * 1.57; const z = zc - len / 2 + len * j / NZ; const sag = 0.015 * Math.sin(j / NZ * Math.PI);
      const x = Math.sin(th) * r, y = cy + Math.cos(th) * r - sag; out.P.push(x, y, z); out.N.push(Math.sin(th), Math.cos(th), 0); out.UV.push(0, 0); out.BI.push(bone, 0, 0, 0); out.BW.push(1, 0, 0, 0); out.M.push(mat);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) { const a = base + j * (NA + 1) + i, b = a + 1, c = a + NA + 2, d = a + NA + 1; out.I.push(a, b, c, a, c, d, a, c, b, a, d, c); }
  };
  const tex = `${sp}`;
  let hasNormal;
  { // textures: colour 1024 jpg, normals from the bump map
    const dir = `${SRC}/${S.model}/Textures`; const files = fs.readdirSync(dir); const fc = files.find((f) => /color/.test(f)), fb = files.find((f) => /bump/.test(f));
    const tc = readTGA(`${dir}/${fc}`); await sharp(tc.data, { raw: { width: tc.width, height: tc.height, channels: tc.channels } }).resize(1024, 1024).removeAlpha().jpeg({ quality: 86, mozjpeg: true }).toFile(`${OUT}/${tex}_d.jpg`);
    hasNormal = Boolean(fb);
    if (fb) { const tb = readTGA(`${dir}/${fb}`); const gray = await sharp(tb.data, { raw: { width: tb.width, height: tb.height, channels: tb.channels } }).resize(1024, 1024).greyscale().raw().toBuffer(); await sharp(heightToNormal(gray, 1024, 1024, 3.5), { raw: { width: 1024, height: 1024, channels: 3 } }).jpeg({ quality: 88, mozjpeg: true }).toFile(`${OUT}/${tex}_n.jpg`); }
  }
  meta.species[sp] = { rig, tex, ...(hasNormal ? {} : { hasNormal }), withers: S.withers, back: +backAt(BJ[spineB].z).toFixed(3), flip };
  for (const [type, [s2, load]] of Object.entries(TYPES)) {
    if (s2 !== sp) continue;
    const out = { P: OP.slice(), N: ON.slice(), UV: OUV.slice(), BI: OBI.slice(), BW: OBW.slice(), M: OM.slice(), I: I.slice() };
    const zc = BJ[spineB].z; const yb = backAt(zc); const hw = halfWidth(zc, yb - 0.12);
    if (load === 'saddle') { drape(out, zc, 0.5, yb + 0.012, hw, 5, spineB, 0.62); sack(out, 0, yb + 0.05, zc + 0.02, hw * 1.5, 0.09, 0.36, 6, spineB, 0.55, 0.0, 4); }
    else if (load === 'charcoal') { drape(out, zc, 0.6, yb + 0.01, hw, 6, spineB, 0.4); for (const sx of [1, -1]) sack(out, sx * (hw + 0.13), yb - 0.14, zc, 0.26, 0.34, 0.58, 1, spineB, 0.6, 0.1); }
    else if (load === 'packs') { drape(out, zc, 0.6, yb + 0.012, hw, 5, spineB, 0.55); for (const sx of [1, -1]) sack(out, sx * (hw + 0.15), yb - 0.16, zc, 0.28, 0.36, 0.56, 5, spineB, 0.8, 0.07); sack(out, 0, yb + 0.09, zc, hw * 2 + 0.24, 0.17, 0.42, 5, spineB, 0.85, 0.05); }
    else if (load === 'camel') { const zb = (BJ[find('_Pelvis')].z + BJ[wi].z) / 2; const y2 = backAt(zb); const hw2 = halfWidth(zb, y2 - 0.3); for (const sx of [1, -1]) sack(out, sx * (hw2 + 0.17), y2 - 0.3, zb, 0.32, 0.46, 0.72, 5, spineB, 0.8, 0.07); sack(out, 0, y2 + 0.05, zb, 0.62, 0.2, 0.52, 5, spineB, 0.85, 0.05); }
    const pack = (M, ratio) => {
      let idx = M.I;
      if (ratio < 1) { const [res] = MeshoptSimplifier.simplify(Uint32Array.from(M.I), Float32Array.from(M.P), 3, Math.floor(M.I.length * ratio / 3) * 3, 0.01, ['LockBorder']); idx = Array.from(res); }
      const remap = new Map(); const nP = [], nN = [], nU = [], nBI = [], nBW = [], nM = [];
      const II = idx.map((i) => { if (!remap.has(i)) { remap.set(i, nM.length); nP.push(M.P[i * 3], M.P[i * 3 + 1], M.P[i * 3 + 2]); nN.push(M.N[i * 3], M.N[i * 3 + 1], M.N[i * 3 + 2]); nU.push(M.UV[i * 2], M.UV[i * 2 + 1]); for (let k = 0; k < 4; k++) { nBI.push(M.BI[i * 4 + k]); nBW.push(M.BW[i * 4 + k]); } nM.push(M.M[i]); } return remap.get(i); });
      const n = nM.length; const NN = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) NN[i * 4 + k] = Math.round(nN[i * 3 + k] * 127);
      const BW = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const w = [0, 1, 2, 3].map((k) => Math.round(nBW[i * 4 + k] * 255)); w[0] += 255 - (w[0] + w[1] + w[2] + w[3]); BW.set(w, i * 4); }
      return { n, ni: II.length, p: push(Uint16Array.from(nP, half)), nr: push(NN), uv: push(Float32Array.from(nU)), bi: push(Uint8Array.from(nBI)), bw: push(BW), m: push(Uint8Array.from(nM)), i: push(n > 65535 ? Uint32Array.from(II) : Uint16Array.from(II)), i32: n > 65535 };
    };
    meta.types[type] = { species: sp, load, lods: [pack(out, 1), pack(out, 0.45)], saddle: +(yb + 0.08).toFixed(3) };
    console.log(type, sp, 'tris', meta.types[type].lods.map((l) => l.ni / 3).join('/'), 'flip', flip, 'back', yb.toFixed(2));
  }
}
fs.writeFileSync(`${OUT}/animals.bin`, Buffer.concat(chunks)); fs.writeFileSync(`${OUT}/animals.json`, JSON.stringify(meta));
console.log('bin', (off / 1024).toFixed(0), 'KB');
