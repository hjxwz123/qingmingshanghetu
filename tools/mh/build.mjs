// node tools/mh/build.mjs  ->  assets/people/people.json + people.bin + textures
import fs from 'fs';
import { MeshoptSimplifier } from '../node/node_modules/meshoptimizer/index.js';
await MeshoptSimplifier.ready;
import { makeBody, MeshOut, addProxy, PX, srcFromBase, srcFromProxy, addSrcFaces } from './body.mjs';
import { dressUp, OUTFITS } from './garments.mjs';
import { ROOT, SYS } from './mh.mjs';
import { TEMPLATES, BODIES, RB_TEMPLATES } from './templates.mjs';
import { loadAvatar, packTextures } from '../rb/avatar.mjs';

const OUT = `${ROOT}/assets/people`; fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null;

// parts atlas (1024x512): eye 0..512 | brows 512..1024 x 0..256 (4 x 256) | lashes 512..1024 x 256..512 (2 x 256)
const BROWS = ['001', '002', '006', '009']; const LASHES = [1, 2];
const atlasUV = (x0, y0, w, h) => (u, v) => [(x0 + u * w) / 1024, 1 - (y0 + (1 - v) * h) / 512];
// 256px cells: row0 eye, brow001, brow002, brow006 | row1 lash1, lash2, brow009
const CELL = (c, r) => atlasUV(c * 256, r * 256, 256, 256);
const UV_EYE = CELL(0, 0);
const UV_BROW = (k) => [CELL(1, 0), CELL(2, 0), CELL(3, 0), CELL(2, 1)][k];
const UV_LASH = (k) => CELL(k, 1);
export const MAT = { skin: 0, c1: 1, c2: 2, c3: 3, hair: 4, straw: 5, gauze: 6, eye: 7, brow: 8, cord: 9, sole: 10 };

const chunks = []; let off = 0;
function push(typed) { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); chunks.push(b); const o = off; off += b.length; return o; }
// float -> IEEE half
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function half(v) { f32[0] = v; const x = u32[0]; const s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15; let m = x & 0x7fffff; if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | ((m + 0x1000) >>> 13 > 0x3ff ? (e++, 0) : (m + 0x1000) >>> 13); }
// decimate cloth/hair (and lightly the skin) of the close-up LOD, keeping seams between parts locked
function simplify(m, lod, ratios = null) {
  if (lod > 0 && !ratios) return;
  const P = Float32Array.from(m.P); const [rs, rc] = ratios || [0.62, 0.34]; const groups = [[(k) => k === 0, rs, 0.0007 * (rs < 0.3 ? 4 : 1)], [(k) => k !== 0 && k !== 7 && k !== 8, rc, 0.0022 * (rc < 0.2 ? 3 : 1)]];
  let out = []; const tris = m.I.length / 3; const keep = new Array(tris).fill(true);
  for (const [sel, ratio, err] of groups) {
    const idx = []; for (let t = 0; t < tris; t++) if (sel(m.M[m.I[t * 3]])) { idx.push(m.I[t * 3], m.I[t * 3 + 1], m.I[t * 3 + 2]); keep[t] = false; }
    if (!idx.length) continue;
    const [res] = MeshoptSimplifier.simplify(Uint32Array.from(idx), P, 3, Math.floor(idx.length * ratio / 3) * 3, err, ['LockBorder']);
    out.push(...res);
  }
  for (let t = 0; t < tris; t++) if (keep[t]) out.push(m.I[t * 3], m.I[t * 3 + 1], m.I[t * 3 + 2]);
  // compact vertices
  const remap = new Map(); const NP = [], NUV = [], NBI = [], NBW = [], NM = [], NR = [], ND = [];
  const I = out.map((v) => { if (!remap.has(v)) { remap.set(v, NM.length); NP.push(m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2]); NUV.push(m.UV[v * 2], m.UV[v * 2 + 1]); for (let k = 0; k < 4; k++) { NBI.push(m.BI[v * 4 + k]); NBW.push(m.BW[v * 4 + k]); } NM.push(m.M[v]); NR.push(m.ref[v]); ND.push(m.D[v * 3], m.D[v * 3 + 1], m.D[v * 3 + 2]); } return remap.get(v); });
  m.P = NP; m.UV = NUV; m.BI = NBI; m.BW = NBW; m.M = NM; m.ref = NR; m.D = ND; m.I = I; m.N = [];
}
function packMesh(m, lod, ratios = null) {
  simplify(m, lod, ratios); m.normals(); const n = m.n;
  const P = Uint16Array.from(m.P, half), UV = Uint16Array.from(m.UV, half);
  const N = new Int8Array(n * 4); for (let i = 0; i < n; i++) { N[i * 4] = Math.round(m.N[i * 3] * 127); N[i * 4 + 1] = Math.round(m.N[i * 3 + 1] * 127); N[i * 4 + 2] = Math.round(m.N[i * 3 + 2] * 127); }
  const BI = Uint8Array.from(m.BI); const BW = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { let s = 0; const w = [0, 1, 2, 3].map((k) => Math.round(m.BW[i * 4 + k] * 255)); s = w[0] + w[1] + w[2] + w[3]; w[0] += 255 - s; BW.set(w, i * 4); }
  // xyz: gravity droop offset (metres / 0.25), w: material id
  const DR = new Int8Array(n * 4); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) DR[i * 4 + k] = Math.max(-127, Math.min(127, Math.round(m.D[i * 3 + k] / 0.25 * 127))); DR[i * 4 + 3] = m.M[i]; }
  const M = Uint8Array.from(m.M); const I = n > 65535 ? Uint32Array.from(m.I) : Uint16Array.from(m.I);
  return { n, ni: m.I.length, i32: n > 65535, p: push(P), nr: push(N), uv: push(UV), bi: push(BI), bw: push(BW), dr: push(DR), i: push(I) };
}

const meta = { version: 2, atlas: 'parts.png', skins: {}, templates: {} };
for (const [name, T] of Object.entries(TEMPLATES)) {
  if (only && !only.has(name)) continue;
  const t0 = Date.now();
  const bodyCfg = BODIES[T.body];
  const body = makeBody(bodyCfg);
  const lods = [];
  for (let lod = 0; lod < 3; lod++) {
    const out = new MeshOut();
    const src = lod === 0 ? srcFromBase(body) : srcFromProxy(body, lod === 2 ? PX.p741 : bodyCfg.macro.gender > 0.5 || bodyCfg.macro.age < 0.3 ? PX.male1591 : PX.female1605);
    const dress = dressUp(body, src, T, lod);
    addSrcFaces(out, src, { keep: (f) => dress.keepFace(f), mat: MAT.skin });
    if (lod < 2) {
      addProxy(out, body, lod === 0 ? PX.eyes : PX.eyesLo, { mat: MAT.eye, uvT: UV_EYE });
      addProxy(out, body, PX.brow(BROWS[bodyCfg.brow ?? 0]), { mat: MAT.brow, uvT: UV_BROW(bodyCfg.brow ?? 0) });
      if (lod === 0) addProxy(out, body, PX.lash(LASHES[bodyCfg.lash ?? 0]), { mat: MAT.brow, uvT: UV_LASH(bodyCfg.lash ?? 0) });
    }
    dress.build(out);
    lods.push(packMesh(out, lod));
  }
  meta.templates[name] = { rig: body.rig, skin: bodyCfg.skin, hipH: body.rig[0][2][1], height: body.height, lods, tris: lods.map((l) => l.ni / 3) };
  meta.skins[bodyCfg.skin] = 1;
  console.log(name, 'tris', lods.map((l) => l.ni / 3).join('/'), 'verts', lods.map((l) => l.n).join('/'), `${Date.now() - t0}ms`);
}
// Rocketbox avatars: one dressed LOD0, simplified for the far LODs
const cloneOut = (m) => { const o = new MeshOut(); for (const k of ['P', 'UV', 'BI', 'BW', 'M', 'I', 'ref', 'D']) o[k] = m[k].slice(); return o; };
for (const [name, T] of Object.entries(RB_TEMPLATES)) {
  if (only && !only.has(name)) continue;
  const t0 = Date.now(); const av = loadAvatar(T.rb, { height: T.height }); const body = av.body;
  const out = new MeshOut(); const dress = dressUp(body, av.src, T, 0);
  addSrcFaces(out, av.src, { keep: (f) => dress.keepFace(f), mat: MAT.skin });
  for (const c of av.lashes) { const ids = c.map((q) => out.vert(q.p, q.uv, q.w, MAT.brow)); out.tri(ids[0], ids[1], ids[2]); }
  dress.build(out);
  const key = 'rb_' + T.rb.split('/').pop().toLowerCase(); const tex = await packTextures(av, key, OUT);
  const lods = [packMesh(cloneOut(out), 0, [1.0, 0.34]), packMesh(cloneOut(out), 1, [0.3, 0.12]), packMesh(cloneOut(out), 2, [0.1, 0.05])];
  meta.templates[name] = { rig: body.rig, skin: null, skinFile: tex.skin, skinNFile: tex.skinN, partsFile: tex.parts, hipH: body.rig[0][2][1], height: T.height, lods, tris: lods.map((l) => l.ni / 3), rb: true };
  console.log(name, 'tris', lods.map((l) => l.ni / 3).join('/'), 'verts', lods.map((l) => l.n).join('/'), `${Date.now() - t0}ms`);
}
fs.writeFileSync(`${OUT}/people.bin`, Buffer.concat(chunks));
fs.writeFileSync(`${OUT}/people.json`, JSON.stringify(meta));
console.log('bin', (off / 1048576).toFixed(2), 'MB');
