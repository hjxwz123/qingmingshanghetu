// MakeHuman (CC0) data access: base mesh, targets, skeleton, weights, proxies.  Units: decimetres in, metres out.
import fs from 'fs';
import path from 'path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
export const DATA = `${ROOT}/raw/mh/mhrepo/makehuman/data`;
export const SYS = `${ROOT}/raw/mh/sys`;

// ---------------------------------------------------------------- OBJ
export function loadObj(file) {
  const v = [], vt = [], faces = []; let g = '', mtl = '';
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('v ')) { const p = line.split(/\s+/); v.push(+p[1], +p[2], +p[3]); }
    else if (line.startsWith('vt ')) { const p = line.split(/\s+/); vt.push(+p[1], +p[2]); }
    else if (line.startsWith('f ')) {
      const p = line.trim().split(/\s+/).slice(1); const fv = [], ft = [];
      for (const q of p) { const [a, b] = q.split('/'); fv.push(+a - 1); ft.push(b ? +b - 1 : -1); }
      faces.push({ v: fv, t: ft, g, mtl });
    } else if (line.startsWith('g ')) g = line.slice(2).trim();
    else if (line.startsWith('usemtl ')) mtl = line.slice(7).trim();
  }
  return { v: new Float32Array(v), vt: new Float32Array(vt), faces, n: v.length / 3 };
}

// ---------------------------------------------------------------- targets
const tcache = new Map();
export function loadTarget(rel) {
  if (tcache.has(rel)) return tcache.get(rel);
  const f = `${DATA}/targets/${rel}.target`;
  if (!fs.existsSync(f)) { tcache.set(rel, null); return null; }
  const idx = [], d = [];
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue; const p = line.trim().split(/\s+/); if (p.length < 4) continue;
    idx.push(+p[0]); d.push(+p[1], +p[2], +p[3]);
  }
  const t = { idx: Int32Array.from(idx), d: Float32Array.from(d) }; tcache.set(rel, t); return t;
}

// MakeHuman macro modifier weighting (apps/humanmodifier.py)
export function macroTargets({ gender = 1, age = 0.5, muscle = 0.5, weight = 0.5, height = 0.5, prop = 0.5, race = { asian: 1 } }) {
  const G = { female: 1 - gender, male: gender };
  let A;
  if (age < 0.5) { const young = Math.max(0, (age - 0.1875) * 3.2); A = { baby: Math.max(0, 1 - age * 5.333), child: Math.max(0, Math.min(1, 5.333 * age) - young), young, old: 0 }; }
  else { const old = Math.max(0, age * 2 - 1); A = { baby: 0, child: 0, young: 1 - old, old }; }
  const tri = (x, lo, mid, hi) => x < 0.5 ? { [lo]: 1 - x * 2, [mid]: x * 2, [hi]: 0 } : { [lo]: 0, [mid]: 2 - x * 2, [hi]: x * 2 - 1 };
  const M = tri(muscle, 'minmuscle', 'averagemuscle', 'maxmuscle'), W = tri(weight, 'minweight', 'averageweight', 'maxweight');
  const H = { maxheight: Math.max(0, height * 2 - 1), minheight: Math.max(0, 1 - height * 2) };
  const P = { idealproportions: Math.max(0, prop * 2 - 1), uncommonproportions: Math.max(0, 1 - prop * 2) };
  const out = [];
  for (const g in G) for (const a in A) {
    const ga = G[g] * A[a]; if (ga <= 1e-5) continue;
    for (const r in race) if (race[r] > 0) out.push([`macrodetails/${r}-${g}-${a}`, race[r] * ga]);
    for (const m in M) for (const w in W) {
      const k = ga * M[m] * W[w]; if (k <= 1e-5) continue;
      out.push([`macrodetails/universal-${g}-${a}-${m}-${w}`, k]);
      for (const h in H) if (H[h] > 0) out.push([`macrodetails/height/${g}-${a}-${m}-${w}-${h}`, k * H[h]]);
      for (const p in P) if (P[p] > 0) out.push([`macrodetails/proportions/${g}-${a}-${m}-${w}-${p}`, k * P[p]]);
    }
  }
  return out;
}

// detail modifier "group/target" with value in [-1,1] (two-sided) or [0,1] (one-sided)
export function modTargets(mods) {
  const out = [];
  for (const [name, val, lo, hi] of mods) {
    const grp = name.split('/')[0];
    if (lo) { if (val < 0) out.push([`${grp}/${name.split('/')[1]}-${lo}`, -val]); else if (val > 0) out.push([`${grp}/${name.split('/')[1]}-${hi}`, val]); }
    else if (val) out.push([name, val]);
  }
  return out;
}

export function applyTargets(base, list) {
  const V = Float32Array.from(base);
  for (const [rel, w] of list) {
    const t = loadTarget(rel); if (!t) { if (!rel.includes('proportions/') && !rel.includes('/baby')) console.warn('missing target', rel); continue; }
    const { idx, d } = t;
    for (let i = 0; i < idx.length; i++) { const o = idx[i] * 3; V[o] += d[i * 3] * w; V[o + 1] += d[i * 3 + 1] * w; V[o + 2] += d[i * 3 + 2] * w; }
  }
  return V;
}

// ---------------------------------------------------------------- skeleton
export function loadSkel() {
  const s = JSON.parse(fs.readFileSync(`${DATA}/rigs/default.mhskel`, 'utf8'));
  const w = JSON.parse(fs.readFileSync(`${DATA}/rigs/default_weights.mhw`, 'utf8')).weights;
  return { bones: s.bones, joints: s.joints, weights: w };
}
export function jointPos(V, skel, name) {
  const ids = skel.joints[name]; let x = 0, y = 0, z = 0;
  for (const i of ids) { x += V[i * 3]; y += V[i * 3 + 1]; z += V[i * 3 + 2]; }
  return [x / ids.length, y / ids.length, z / ids.length];
}
export function boneHeadsTails(V, skel) {
  const out = {};
  for (const [n, b] of Object.entries(skel.bones)) out[n] = { head: jointPos(V, skel, b.head), tail: jointPos(V, skel, b.tail), parent: b.parent };
  return out;
}

// ---------------------------------------------------------------- proxies (.mhclo / .proxy)
export function loadProxy(file) {
  const dir = path.dirname(file); const refs = []; const scale = {}; let objFile = null, material = null, inVerts = false; const deleteVerts = [];
  let inDel = false;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim(); if (!line || line[0] === '#') continue; const p = line.split(/\s+/);
    if (p[0] === 'verts') { inVerts = true; inDel = false; continue; }
    if (p[0] === 'delete_verts') { inDel = true; inVerts = false; continue; }
    if (inVerts && /^-?\d/.test(p[0])) {
      if (p.length >= 9) refs.push([+p[0], +p[1], +p[2], +p[3], +p[4], +p[5], +p[6], +p[7], +p[8]]);
      else refs.push([+p[0], +p[0], +p[0], 1, 0, 0, 0, 0, 0]);
      continue;
    }
    if (inDel && /^\d/.test(p[0])) { for (const q of p) { if (q.includes('-')) { const [a, b] = q.split('-').map(Number); for (let i = a; i <= b; i++) deleteVerts.push(i); } else deleteVerts.push(+q); } continue; }
    inVerts = false; inDel = false;
    if (p[0] === 'obj_file') objFile = `${dir}/${p[1]}`;
    else if (p[0] === 'material') material = `${dir}/${p[1]}`;
    else if (p[0] === 'x_scale' || p[0] === 'y_scale' || p[0] === 'z_scale') scale[p[0][0]] = [+p[1], +p[2], +p[3]];
  }
  return { refs, scale, obj: objFile ? loadObj(objFile) : null, material, deleteVerts };
}
export function fitProxy(V, px) {
  const ax = { x: 0, y: 1, z: 2 }; const sc = [1, 1, 1];
  for (const k of ['x', 'y', 'z']) { const s = px.scale[k]; if (s) { const a = ax[k]; sc[a] = Math.abs(V[s[0] * 3 + a] - V[s[1] * 3 + a]) / s[2]; } }
  const out = new Float32Array(px.refs.length * 3);
  px.refs.forEach(([a, b, c, wa, wb, wc, dx, dy, dz], i) => {
    for (let k = 0; k < 3; k++) out[i * 3 + k] = wa * V[a * 3 + k] + wb * V[b * 3 + k] + wc * V[c * 3 + k] + [dx, dy, dz][k] * sc[k];
  });
  return out;
}
