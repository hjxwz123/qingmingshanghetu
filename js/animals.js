import * as THREE from './three.js';
import { Rig, bakeRig, packWeights, skinPatch } from './skin.js';
import { mulberry32, clamp, lerp, smoothstep } from './util.js';

// Quadrupeds facing +z. Lengths in meters. Each species gets its own rig (same bone layout, different proportions).
const SP = {
  donkey: { L: 1.12, H: 1.12, legW: 0.115, neckLen: 0.5, neckAng: 42, headLen: 0.47, headAng: -58, ears: 0.24, tail: 0.6, tuft: 1, mane: 0.06, body: 1.0, stride: 0.66, legR: 1.0 },
  horse: { L: 1.5, H: 1.45, legW: 0.14, neckLen: 0.78, neckAng: 48, headLen: 0.58, headAng: -62, ears: 0.13, tail: 0.9, tuft: 0, mane: 0.1, body: 0.95, stride: 0.86, legR: 1.0 },
  ox: { L: 1.6, H: 1.32, legW: 0.19, neckLen: 0.46, neckAng: 14, headLen: 0.54, headAng: -42, ears: 0.12, tail: 0.85, tuft: 1, mane: 0, body: 1.26, stride: 0.76, legR: 1.25, horns: 1, dewlap: 1, hump: 0.13 },
  camel: { L: 1.55, H: 1.85, legW: 0.17, neckLen: 0.95, neckAng: 20, headLen: 0.5, headAng: -10, ears: 0.06, tail: 0.5, tuft: 1, mane: 0, body: 0.92, stride: 1.06, legR: 0.95, humps: 1 },
  pig: { L: 0.95, H: 0.6, legW: 0.11, neckLen: 0.12, neckAng: 0, headLen: 0.3, headAng: -12, ears: 0.09, tail: 0.15, tuft: 0, mane: 0, body: 1.5, stride: 0.36, legR: 1.2, snout: 1 },
  dog: { L: 0.6, H: 0.5, legW: 0.07, neckLen: 0.2, neckAng: 50, headLen: 0.22, headAng: -20, ears: 0.07, tail: 0.3, tuft: 0, mane: 0, body: 0.85, stride: 0.3, legR: 0.8, curl: 1 },
};
export const ANIMAL_TYPES = { donkey: ['donkey', 'saddle'], donkeyC: ['donkey', 'charcoal'], donkeyP: ['donkey', 'packs'], horse: ['horse', 'saddle'], ox: ['ox', null], camel: ['camel', 'camel'], pig: ['pig', null], dog: ['dog', null] };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function frame(d, side = [1, 0, 0]) { const w = norm(d); let u = sub(side, mul(w, side[0] * w[0] + side[1] * w[1] + side[2] * w[2])); if (Math.hypot(...u) < 1e-4) u = [0, 1, 0]; u = norm(u); return { u, v: norm(cross(w, u)), w }; }
function bez(a, b, c, t) { return lerp3(lerp3(a, b, t), lerp3(b, c, t), t); }

function skeleton(s) {
  const { L, H } = s;
  const zf = L * 0.36, zh = -L * 0.36, w = s.legW;
  const neckBase = [0, H * 0.84, L * 0.44];
  const a = (s.neckAng * Math.PI) / 180;
  const poll = s.curl ? [0, neckBase[1] + s.neckLen * Math.sin(a), neckBase[2] + s.neckLen * Math.cos(a)] : [0, neckBase[1] + s.neckLen * Math.sin(a), neckBase[2] + s.neckLen * Math.cos(a)];
  if (s.humps) { poll[1] = H * 1.08; poll[2] = L * 0.95; }
  const J = {
    pelvis: [0, H * 0.72, zh * 0.9], spine: [0, H * 0.74, -L * 0.02], chest: [0, H * 0.76, L * 0.3],
    neck1: neckBase, neck2: lerp3(neckBase, poll, 0.55), head: poll,
    tail1: [0, H * 0.74, -L * 0.52], tail2: [0, H * 0.5, -L * 0.6],
    FLu: [w, H * 0.6, zf], FLl: [w, H * 0.27, zf - 0.01], FLf: [w, H * 0.075, zf + 0.0],
    FRu: [-w, H * 0.6, zf], FRl: [-w, H * 0.27, zf - 0.01], FRf: [-w, H * 0.075, zf + 0.0],
    HLu: [w * 0.95, H * 0.68, zh], HLl: [w * 0.95, H * 0.3, zh - L * 0.06], HLf: [w * 0.95, H * 0.075, zh - L * 0.04],
    HRu: [-w * 0.95, H * 0.68, zh], HRl: [-w * 0.95, H * 0.3, zh - L * 0.06], HRf: [-w * 0.95, H * 0.075, zh - L * 0.04],
  };
  const par = { pelvis: null, spine: 'pelvis', chest: 'spine', neck1: 'chest', neck2: 'neck1', head: 'neck2', tail1: 'pelvis', tail2: 'tail1', FLu: 'chest', FLl: 'FLu', FLf: 'FLl', FRu: 'chest', FRl: 'FRu', FRf: 'FRl', HLu: 'pelvis', HLl: 'HLu', HLf: 'HLl', HRu: 'pelvis', HRl: 'HRu', HRf: 'HRl' };
  return { rig: new Rig(Object.keys(par).map((n) => ({ name: n, parent: par[n], pos: J[n] }))), J };
}

class AB {
  constructor(rig) { this.rig = rig; this.P = []; this.N = []; this.M = []; this.BI = []; this.BW = []; this.I = []; }
  loft(rings, seg, mat, wFn, opt = {}) {
    const R = rings.length - 1, C = seg; const pts = [];
    for (let j = 0; j <= R; j++) { const r = rings[j]; const row = []; for (let i = 0; i <= C; i++) { const th = (i % C) / C * Math.PI * 2; const k = r.f ? r.f(th) : 1; const ct = Math.cos(th), st = Math.sin(th); const p = [r.c[0] + (r.u[0] * ct * r.rx + r.v[0] * st * r.rz) * k, r.c[1] + (r.u[1] * ct * r.rx + r.v[1] * st * r.rz) * k, r.c[2] + (r.u[2] * ct * r.rx + r.v[2] * st * r.rz) * k]; if (opt.floor != null) p[1] = Math.max(opt.floor, p[1]); row.push(p); } pts.push(row); }
    const base = this.P.length / 3; let flip = null;
    for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) {
      const im = i === 0 ? C - 1 : i - 1, ip = i === C ? 1 : i + 1, jm = Math.max(0, j - 1), jp = Math.min(R, j + 1);
      const du = sub(pts[j][ip], pts[j][im]), dv = sub(pts[jp][i], pts[jm][i]);
      let n = norm(cross(du, dv));
      if (flip === null) { const o = sub(pts[j][i], rings[j].c); flip = n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0; }
      if (flip) n = mul(n, -1);
      const m = typeof mat === 'function' ? mat(j, (i % C) / C * Math.PI * 2, pts[j][i]) : mat;
      const [bi, bw] = packWeights(wFn(j, pts[j][i]));
      this.P.push(...pts[j][i]); this.N.push(...n); this.M.push(m); this.BI.push(...bi); this.BW.push(...bw);
    }
    const W = C + 1;
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const a = base + j * W + i, b = a + 1, c = a + W + 1, d = a + W; if (flip) this.I.push(a, c, b, a, d, c); else this.I.push(a, b, c, a, c, d); }
    const cap = (j, dir) => { const r = rings[j]; const m = typeof mat === 'function' ? mat(j, 0, r.c) : mat; const [bi, bw] = packWeights(wFn(j, r.c)); const ci = this.P.length / 3; this.P.push(...r.c); this.N.push(...dir); this.M.push(m); this.BI.push(...bi); this.BW.push(...bw); const b0 = this.P.length / 3; for (let i = 0; i <= C; i++) { this.P.push(...pts[j][i]); this.N.push(...dir); this.M.push(m); this.BI.push(...bi); this.BW.push(...bw); } const k0 = this.I.length; for (let i = 0; i < C; i++) this.I.push(ci, b0 + i, b0 + i + 1); const pa = r.c, pb = pts[j][0], pc = pts[j][1]; const nn = cross(sub(pb, pa), sub(pc, pa)); if (nn[0] * dir[0] + nn[1] * dir[1] + nn[2] * dir[2] < 0) for (let t = k0; t < this.I.length; t += 3) { const x = this.I[t + 1]; this.I[t + 1] = this.I[t + 2]; this.I[t + 2] = x; } };
    if (opt.capStart) cap(0, opt.capStart); if (opt.capEnd) cap(R, opt.capEnd);
  }
  // loft along a polyline of [point, rx, rz] with frames perpendicular to the path
  tube(path, seg, mat, wFn, side = [1, 0, 0], opt = {}) {
    const rings = path.map((q, k) => { const a = path[Math.max(0, k - 1)][0], b = path[Math.min(path.length - 1, k + 1)][0]; const F = frame(sub(b, a), side); return { c: q[0], u: F.u, v: F.v, rx: q[1], rz: q[2] ?? q[1], f: q[3] }; });
    this.loft(rings, seg, mat, (j, p) => wFn(j, p, path[j]), opt);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.M, 1)); g.setAttribute('aBoneIdx', new THREE.Float32BufferAttribute(this.BI, 4)); g.setAttribute('aBoneW', new THREE.Float32BufferAttribute(this.BW, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.P.length).fill(1), 3));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere(); g.boundingSphere.radius = Math.max(g.boundingSphere.radius, 2.5); return g;
  }
}
const AM = { body: 0, dark: 1, light: 2, hoof: 3, eye: 4, load: 5, wood: 6, horn: 7 };

function buildAnimal(species, load, q) {
  const s = SP[species]; const { rig, J } = skeleton(s); const B = new AB(rig); const ix = rig.index; const { L, H } = s;
  const seg = q === 0 ? 16 : 9, lseg = q === 0 ? 9 : 5;
  const Wb = (n) => [[ix[n], 1]]; const bl = (a, b, t) => [[ix[a], 1 - t], [ix[b], t]];
  // ---- one continuous skin from rump through barrel, chest, neck and head (no seams between body, neck and head)
  const bodyProf = species === 'pig'
    ? [[0, 0.6, 0.12, 0.14], [0.08, 0.64, 0.25, 0.27], [0.3, 0.66, 0.31, 0.32], [0.6, 0.66, 0.32, 0.33], [0.82, 0.68, 0.28, 0.3]]
    : [[0, 0.66, 0.08, 0.1], [0.05, 0.7, 0.145, 0.155], [0.18, 0.72, 0.178, 0.185], [0.4, 0.705, 0.19, 0.2], [0.6, 0.71, 0.185, 0.2], [0.78, 0.74, 0.17, 0.205]];
  const z0 = -L * 0.52, z1 = L * 0.5;
  const nb = J.neck1, poll = J.head;
  const ctrl = species === 'camel' ? [0, H * 0.7, L * 0.78] : species === 'horse' ? lerp3(nb, poll, 0.5).map((v, k) => v + (k === 1 ? 0.12 : k === 2 ? -0.05 : 0)) : lerp3(nb, poll, 0.5);
  const nr0 = species === 'ox' ? 0.2 : species === 'pig' ? 0.24 : 0.135, nr1 = species === 'ox' ? 0.12 : species === 'pig' ? 0.16 : 0.075;
  const ha = (s.headAng * Math.PI) / 180; const nd = norm(sub(poll, ctrl)); const fwd = [0, Math.sin(ha), Math.cos(ha)]; const hdir = norm(add(mul(fwd, 0.85), mul(nd, 0.15)));
  const hl = s.headLen; const hp = (t) => add(poll, mul(hdir, t * hl));
  let hprof;
  if (species === 'ox') hprof = [[0.1, 0.15, 0.15], [0.32, 0.135, 0.12], [0.6, 0.112, 0.098], [0.86, 0.122, 0.092], [1.0, 0.11, 0.08]];
  else if (species === 'pig') hprof = [[0.25, 0.13, 0.13], [0.6, 0.085, 0.085], [0.88, 0.062, 0.06], [1.0, 0.06, 0.058]];
  else if (species === 'dog') hprof = [[0.2, 0.075, 0.072], [0.5, 0.05, 0.048], [0.82, 0.034, 0.034], [1.0, 0.026, 0.026]];
  else if (species === 'camel') hprof = [[0.15, 0.085, 0.1], [0.5, 0.066, 0.078], [0.82, 0.06, 0.07], [1.0, 0.052, 0.058]];
  else if (species === 'donkey') hprof = [[0.14, 0.092, 0.125], [0.4, 0.074, 0.098], [0.68, 0.062, 0.08], [0.9, 0.064, 0.078], [1.0, 0.046, 0.058]];
  else hprof = [[0.15, 0.085, 0.112], [0.42, 0.066, 0.085], [0.72, 0.052, 0.066], [0.92, 0.054, 0.066], [1.0, 0.038, 0.048]];
  const hs = H / 1.3; const pg = species === 'pig' ? 1.6 : 1;
  // spine samples: [center, width radius, depth radius, part, param, shapeFn]
  const sp = [];
  for (const [t, cy, rx, ry] of bodyProf) sp.push({ c: [0, H * cy, lerp(z0, z1, t)], rx: H * rx * s.body, rz: H * ry * (species === 'ox' ? 1.15 : 1), part: 'body', t });
  // shoulder → neck root blend
  const chestEnd = sp[sp.length - 1];
  const nr0w = H * nr0 * 0.95, nr0h = H * nr0 * 1.25;
  sp.push({ c: lerp3(chestEnd.c, add(nb, [0, -H * 0.05, -L * 0.04]), 0.55), rx: lerp(chestEnd.rx, nr0w, 0.45), rz: lerp(chestEnd.rz, nr0h, 0.35), part: 'neck', t: -0.05 });
  const NN = q === 0 ? 7 : 4;
  for (let k = 0; k <= NN; k++) { const t = k / NN; sp.push({ c: bez(nb, ctrl, poll, t), rx: H * lerp(nr0 * 0.82, nr1 * 0.9, t), rz: H * lerp(nr0 * 1.18, nr1 * 1.15, t) * (s.dewlap ? 1 + 0.35 * Math.sin(t * Math.PI) : 1), part: 'neck', t, dew: s.dewlap ? 1 - t : 0 }); }
  for (const [t, rx, rz] of hprof) sp.push({ c: hp(t), rx: rx * hs * pg, rz: rz * hs * pg, part: 'head', t });
  { const [tl, rxl, rzl] = hprof[hprof.length - 1]; for (const [dt, k] of [[0.035, 0.82], [0.065, 0.5], [0.08, 0.18]]) sp.push({ c: hp(tl + dt), rx: rxl * hs * pg * k, rz: rzl * hs * pg * k, part: 'head', t: tl + dt }); }
  const rings = sp.map((r, k) => {
    const a = sp[Math.max(0, k - 1)].c, b = sp[Math.min(sp.length - 1, k + 1)].c; const F = frame(sub(b, a), [1, 0, 0]);
    return { c: r.c, u: F.u, v: F.v, rx: r.rx, rz: r.rz, part: r.part, t: r.t,
      f: (th) => { let kk = 1; const st = Math.sin(th);
        if (r.part === 'body') {
          const g = (a, w) => Math.exp(-(a * a) / (w * w)); const dth = (c0) => { let d = th - c0; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; return d; };
          if (st < 0) kk *= 1 + (species === 'ox' ? 0.07 : 0.06) * st * (species === 'ox' && r.t > 0.3 && r.t < 0.65 ? -1.2 : 1); // round belly for cattle
          if (s.hump && r.t > 0.6 && st > 0.7) kk *= 1 + s.hump * 2 * (st - 0.7);
          kk *= 1 + 0.035 * g(dth(Math.PI / 2), 0.18);                                                   // spine ridge
          if (r.t < 0.3 && r.t > 0.05) kk *= 1 + (species === 'ox' ? 0.12 : 0.05) * (g(dth(Math.PI / 2 - 0.85), 0.28) + g(dth(Math.PI / 2 + 0.85), 0.28)); // hook bones / croup
          if (r.t > 0.62) kk *= 1 + 0.07 * (g(dth(0.45), 0.4) + g(dth(Math.PI - 0.45), 0.4)) * Math.min(1, (r.t - 0.62) * 6); // shoulder muscles
        }
        if (r.dew && st < -0.2) kk *= 1 + 0.25 * r.dew;
        if (r.part === 'head' && st > 0.3) kk *= 1 - 0.08 * (st - 0.3); // flatter forehead/nasal bone
        return kk; } };
  });
  const partW = (r) => {
    if (r.part === 'body') { const t = r.t; if (t < 0.35) return Wb('pelvis'); if (t < 0.55) return bl('pelvis', 'spine', smoothstep(0.35, 0.55, t)); if (t < 0.7) return Wb('spine'); return bl('spine', 'chest', smoothstep(0.7, 0.8, t)); }
    if (r.part === 'neck') { const t = r.t; if (t < 0.15) return bl('chest', 'neck1', smoothstep(-0.05, 0.15, t)); if (t < 0.7) return bl('neck1', 'neck2', smoothstep(0.2, 0.7, t)); return bl('neck2', 'head', smoothstep(0.7, 1.0, t)); }
    return Wb('head');
  };
  const muzzle = species === 'ox' || species === 'donkey' || species === 'horse' || species === 'camel' ? AM.light : AM.body;
  const skinMat = (j, th) => { const r = rings[j]; const st = Math.sin(th);
    if (r.part === 'head' && r.t > 0.8) return muzzle;
    if (species === 'donkey' && r.part === 'body' && st < -0.55) return AM.light;
    if (species === 'donkey' && r.part === 'body' && st > 0.97) return AM.dark;
    return AM.body; };
  B.loft(rings, seg + 4, skinMat, (j) => partW(rings[j]), { capStart: [0, 0, -1], capEnd: hdir });
  // camel humps
  if (s.humps) for (const t of [0.3, 0.68]) { const z = lerp(z0, z1, t); const y0 = H * 0.86; B.loft([[0, 0.17], [0.08, 0.15], [0.17, 0.1], [0.24, 0.04]].map(([dy, r]) => ({ c: [0, y0 + H * dy * 0.7, z], u: [1, 0, 0], v: [0, 0, 1], rx: r * H * 0.55, rz: r * H * 0.75 })), seg, AM.dark, (j) => (t < 0.5 ? bl('pelvis', 'spine', 0.6) : bl('spine', 'chest', 0.5)), { capEnd: [0, 1, 0] }); }
  // mane
  if (s.mane) { const mp = []; for (let k = 0; k <= NN; k++) { const t = k / NN; const c = bez(nb, ctrl, poll, t); const F = frame(sub(bez(nb, ctrl, poll, Math.min(1, t + 0.05)), bez(nb, ctrl, poll, Math.max(0, t - 0.05))), [1, 0, 0]); mp.push([add(c, mul(F.v, H * lerp(nr0 * 1.12, nr1 * 1.1, t) + s.mane * 0.35)), 0.018, s.mane * 0.6, null, t]); } B.tube(mp, 5, AM.dark, (j, p, q2) => bl('neck1', 'neck2', smoothstep(0.2, 0.8, q2[4])), [1, 0, 0]); }
  const side = norm(cross([0, 1, 0], hdir)); const upH = norm(cross(hdir, side));
  // eyes
  for (const sx of [1, -1]) { const e = add(add(hp(0.22), mul([1, 0, 0], sx * hs * 0.085)), mul(upH, hs * 0.03)); B.loft([[-0.012, 0.004], [0, 0.017], [0.012, 0.004]].map(([d, r]) => ({ c: add(e, [sx * d * hs, 0, 0]), u: [0, 1, 0], v: [0, 0, 1], rx: r * hs, rz: r * hs * 1.2 })), 6, AM.eye, () => Wb('head')); }
  // ears
  for (const sx of [1, -1]) {
    const base = add(add(poll, mul(upH, hs * (species === 'ox' ? 0.04 : 0.07))), [sx * hs * (species === 'ox' ? 0.15 : 0.05), 0, -0.01]);
    const dir = species === 'ox' || species === 'pig' ? norm([sx * 1, 0.1, -0.2]) : norm([sx * 0.35, 1, species === 'donkey' ? -0.25 : -0.1]);
    const ep = [[base, s.ears * 0.16, s.ears * 0.08, null, 0], [add(base, mul(dir, s.ears * 0.45)), s.ears * 0.2, s.ears * 0.07, null, 0.5], [add(base, mul(dir, s.ears)), s.ears * 0.02, s.ears * 0.02, null, 1]];
    B.tube(ep, 6, (j) => (j === 2 && species === 'donkey' ? AM.dark : AM.body), () => Wb('head'), [0, 0, 1]);
  }
  if (s.horns) for (const sx of [1, -1]) { const base = add(add(poll, mul(upH, hs * 0.12)), [sx * hs * 0.12, 0, 0.02]); const hp2 = [[add(base, [-sx * 0.03, -0.01, 0]), 0.05, 0.05], [add(base, [sx * 0.1, 0.03, 0.01]), 0.042, 0.04], [add(base, [sx * 0.2, 0.1, 0.05]), 0.03, 0.03], [add(base, [sx * 0.25, 0.2, 0.11]), 0.018, 0.018], [add(base, [sx * 0.22, 0.28, 0.17]), 0.005, 0.005]]; B.tube(hp2, 8, AM.horn, () => Wb('head'), [0, 1, 0]); }
  if (s.snout) { const sn = hp(1.0); B.loft([{ c: sn, u: [1, 0, 0], v: [0, 1, 0], rx: 0.06, rz: 0.05 }, { c: add(sn, mul(hdir, 0.04)), u: [1, 0, 0], v: [0, 1, 0], rx: 0.058, rz: 0.048 }], 10, AM.light, () => Wb('head'), { capEnd: hdir }); }
  // ---- legs
  const legs = [['FL', 1, true], ['FR', -1, true], ['HL', 1, false], ['HR', -1, false]];
  const R = (v) => v * H * s.legR;
  for (const [n, sx, front] of legs) {
    const u = J[n + 'u'], l = J[n + 'l'], f = J[n + 'f'];
    const hoof = [f[0], 0.0, f[2] + (front ? 0.03 : 0.035)];
    let path;
    if (front) {
      const top = add(u, [0, H * 0.08, 0.02]); const elbow = [u[0], H * 0.47, u[2] - 0.04];
      path = [[top, R(0.085), R(0.11), null, 'u'], [u, R(0.075), R(0.1), null, 'u'], [elbow, R(0.06), R(0.072), null, 'u'], [lerp3(elbow, l, 0.55), R(0.045), R(0.05), null, 'u'], [l, R(0.04), R(0.046), null, 'k'], [lerp3(l, f, 0.5), R(0.027), R(0.03), null, 'l'], [f, R(0.034), R(0.038), null, 'f'], [lerp3(f, hoof, 0.5), R(0.028), R(0.032), null, 'f'], [add(hoof, [0, 0.045, -0.005]), R(0.034), R(0.038), null, 'h'], [hoof, R(0.038), R(0.044), null, 'h']];
    } else {
      const top = add(u, [0, H * 0.06, 0.06]); const stifle = [u[0] * 1.05, H * 0.5, u[2] + L * 0.1];
      path = [[top, R(0.1), R(0.14), null, 'u'], [u, R(0.095), R(0.14), null, 'u'], [stifle, R(0.07), R(0.1), null, 'u'], [lerp3(stifle, l, 0.6), R(0.05), R(0.07), null, 'u'], [l, R(0.04), R(0.06), null, 'k'], [lerp3(l, f, 0.5), R(0.028), R(0.032), null, 'l'], [f, R(0.034), R(0.038), null, 'f'], [lerp3(f, hoof, 0.5), R(0.028), R(0.032), null, 'f'], [add(hoof, [0, 0.045, -0.005]), R(0.034), R(0.038), null, 'h'], [hoof, R(0.038), R(0.044), null, 'h']];
    }
    if (q > 0) path = path.filter((_, k) => k !== 3 && k !== 7);
    const dark = species === 'horse' || species === 'donkey';
    B.tube(path, lseg, (j) => (path[j][4] === 'h' ? AM.hoof : dark && (path[j][4] === 'l' || path[j][4] === 'f') ? AM.dark : AM.body), (j, p, q2) => {
      const k = q2[4];
      if (k === 'u') return j === 0 ? [[ix[n + 'u'], 0.5], [ix[front ? 'chest' : 'pelvis'], 0.5]] : Wb(n + 'u');
      if (k === 'k') return bl(n + 'u', n + 'l', 0.5);
      if (k === 'l') return Wb(n + 'l');
      return Wb(n + 'f');
    }, [1, 0, 0], { floor: 0, capEnd: [0, -1, 0] });
  }
  // ---- tail
  const tr = J.tail1; const tl = s.tail;
  const tp = s.curl ? [[tr, 0.03, 0.03, null, 0], [add(tr, [0, 0.12, -0.1]), 0.025, 0.025, null, 0.5], [add(tr, [0, 0.22, 0.0]), 0.012, 0.012, null, 1]]
    : [[tr, 0.035 * H, 0.035 * H, null, 0], [add(tr, [0, -tl * 0.35, -0.05]), 0.02 * H, 0.02 * H, null, 0.4], [add(tr, [0, -tl * 0.75, -0.06]), 0.016 * H, 0.016 * H, null, 0.8], [add(tr, [0, -tl, -0.05]), 0.01, 0.01, null, 1]];
  B.tube(tp, 6, (j) => (j >= 2 && s.tuft ? AM.dark : species === 'horse' ? AM.dark : AM.body), (j, p, q2) => bl('tail1', 'tail2', q2[4]), [1, 0, 0]);
  if (s.tuft || species === 'horse') { const e = add(tr, [0, -tl * (species === 'horse' ? 0.35 : 0.8), -0.06]); const len = species === 'horse' ? tl * 0.75 : tl * 0.3; const wdt = species === 'horse' ? 0.09 : 0.045; B.tube([[e, 0.02, 0.02, null, 0], [add(e, [0, -len * 0.5, -0.02]), wdt, wdt * 0.7, null, 0.5], [add(e, [0, -len, -0.02]), wdt * 0.4, wdt * 0.3, null, 1]], 6, AM.dark, () => Wb('tail2'), [1, 0, 0]); }
  // ---- loads
  const back = [0, H * (0.72 + 0.2) * 1.0, -L * 0.02]; const bw2 = H * 0.2 * s.body;
  const chestW = (j, p) => bl('spine', p[2] > 0 ? 'chest' : 'pelvis', 0.3);
  if (load === 'saddle') {
    B.loft([[-0.25, 0.9], [-0.12, 1.0], [0.12, 1.0], [0.25, 0.9]].map(([dz, k]) => ({ c: [0, back[1] - 0.02, back[2] + dz + 0.05], u: [1, 0, 0], v: [0, 1, 0], rx: bw2 * 1.08 * k, rz: H * 0.07, f: (th) => (Math.sin(th) < -0.2 ? 0.0 : 1) })), seg, AM.load, chestW);
    B.loft([{ c: [0, back[1] - H * 0.2, back[2] + 0.05], u: [1, 0, 0], v: [0, 1, 0], rx: bw2 * 1.06, rz: H * 0.205 }, { c: [0, back[1] - H * 0.2, back[2] + 0.11], u: [1, 0, 0], v: [0, 1, 0], rx: bw2 * 1.06, rz: H * 0.205 }], seg, AM.wood, chestW);
  } else if (load === 'charcoal') {
    for (const sx of [1, -1]) B.loft([[-0.3, 0.13], [-0.25, 0.17], [0.25, 0.17], [0.3, 0.13]].map(([dz, r]) => ({ c: [sx * (bw2 + 0.16), back[1] - 0.12, back[2] + dz], u: [1, 0, 0], v: [0, 1, 0], rx: r, rz: r * 1.1 })), seg, AM.dark, chestW, { capStart: [0, 0, -1], capEnd: [0, 0, 1] });
    B.loft([[-0.32, 1], [0.32, 1]].map(([dz]) => ({ c: [0, back[1] - 0.02, back[2] + dz], u: [1, 0, 0], v: [0, 1, 0], rx: bw2 + 0.06, rz: 0.04 })), 8, AM.wood, chestW);
  } else if (load === 'packs' || load === 'camel') {
    const y = load === 'camel' ? H * 0.92 : back[1] - 0.05, w2 = load === 'camel' ? H * 0.25 : bw2 + 0.13;
    for (const sx of [1, -1]) B.loft([[-0.32, 0.1, 0.18], [-0.25, 0.15, 0.22], [0.25, 0.15, 0.22], [0.32, 0.1, 0.18]].map(([dz, rx, rz]) => ({ c: [sx * w2, y - 0.15, back[2] + dz], u: [1, 0, 0], v: [0, 1, 0], rx, rz })), seg, AM.load, chestW, { capStart: [0, 0, -1], capEnd: [0, 0, 1] });
    B.loft([[-0.25, 0.12], [0, 0.16], [0.25, 0.12]].map(([dz, r]) => ({ c: [0, y + 0.08, back[2] + dz], u: [1, 0, 0], v: [0, 1, 0], rx: r * 2.2, rz: r })), seg, AM.load, chestW, { capStart: [0, 0, -1], capEnd: [0, 0, 1] });
  }
  return { geom: B.geometry(), rig };
}

function animalClips(s) {
  const wrapf = (x) => x - Math.floor(x);
  const leg = (p, front, A) => {
    p = wrapf(p); const st = 0.62;
    const sw = p < st ? lerp(A, -A, p / st) : lerp(-A, A, smoothstep(0, 1, (p - st) / (1 - st)));
    const flex = p < st ? 0 : Math.sin(((p - st) / (1 - st)) * Math.PI);
    return { up: -sw, lo: front ? 58 * flex : -38 * flex, ft: (front ? 45 : 40) * flex + (p < st ? 8 * Math.sin((p / st) * Math.PI) : 0) };
  };
  const walk = (t) => {
    const A = 17; const ph = { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 }; const rot = {};
    for (const n in ph) { const g = leg(t + ph[n], n[0] === 'F', n[0] === 'F' ? A : A * 1.05); rot[n + 'u'] = [g.up, 0, 0]; rot[n + 'l'] = [g.lo, 0, 0]; rot[n + 'f'] = [g.ft, 0, 0]; }
    const nod = Math.sin(t * Math.PI * 4);
    rot.pelvis = [0.8 * Math.sin(t * Math.PI * 4), 2 * Math.sin(t * Math.PI * 2), 1.5 * Math.sin(t * Math.PI * 2)];
    rot.chest = [0, -2 * Math.sin(t * Math.PI * 2), -1.2 * Math.sin(t * Math.PI * 2)];
    rot.neck1 = [3 * nod, 0, 0]; rot.neck2 = [2 * nod, 2 * Math.sin(t * Math.PI * 2), 0]; rot.head = [-3 * nod, 0, 0];
    rot.tail1 = [-6, 8 * Math.sin(t * Math.PI * 2), 0]; rot.tail2 = [4, 10 * Math.sin(t * Math.PI * 2 + 1), 0];
    return { rot, root: [0, 0.012 * Math.sin(t * Math.PI * 4), 0] };
  };
  const idle = (t) => {
    const S = (x) => Math.sin(x * Math.PI * 2);
    const graze = Math.max(0, S(t) * 1.3 - 0.3);
    return { rot: { neck1: [10 * graze, 0, 0], neck2: [8 * graze, 6 * S(t * 2), 0], head: [6 * graze + 2 * S(t * 3), 4 * S(t), 0], tail1: [-4, 14 * S(t * 3), 0], tail2: [4, 16 * S(t * 3 + 0.5), 0], HLl: [3 + 3 * S(t), 0, 0], HLf: [2, 0, 0], pelvis: [0, 0, 1 * S(t)] }, root: [0, 0, 0] };
  };
  return [{ name: 'walk', frames: 24, fn: walk }, { name: 'idle', frames: 32, fn: idle }];
}

// coat parameters per species: roughness, fuzz (soft rim of fine hair), streak length (hair direction along the body)
const COAT = { donkey: [0.88, 0.55, 1.0], horse: [0.5, 0.18, 1.0], ox: [0.78, 0.3, 1.0], camel: [0.95, 0.75, 0.6], pig: [0.6, 0.35, 1.2], dog: [0.85, 0.5, 0.8] };
export function makeAnimalMaterial(bake, uTime, species = 'donkey') {
  const U = { uBones: { value: bake.tex }, uTime };
  const [rough, fuzz, streak] = COAT[species] || COAT.donkey;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 });
  skinPatch(mat, U, {
    extraPars: `attribute float aMat; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat; varying vec3 vObjP;`,
    afterColor: `vMat = aMat; vObjP = position;
      if (aMat < 0.5) vColor.rgb = iCol1;
      else if (aMat < 1.5) vColor.rgb = iCol2;
      else if (aMat < 2.5) vColor.rgb = mix(iCol1, vec3(0.62, 0.56, 0.48), 0.65);
      else if (aMat < 3.5) vColor.rgb = vec3(0.05, 0.045, 0.04);
      else if (aMat < 4.5) vColor.rgb = vec3(0.012, 0.01, 0.01);
      else if (aMat < 5.5) vColor.rgb = iCol3;
      else if (aMat < 6.5) vColor.rgb = vec3(0.2, 0.13, 0.08);
      else vColor.rgb = vec3(0.6, 0.55, 0.45);`,
    fragPars: `varying float vMat; varying vec3 vObjP; float gMetal;
      float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`,
    fragMap: `
      if (vMat < 2.5 || (vMat > 4.5 && vMat < 5.5)) {
        // hair grain running along the body, fine fibres, and broad mottling
        vec3 q = vObjP;
        float fib = n3(vec3(q.x * 140.0, q.y * 140.0, q.z * ${(140 * 0.25 / 1).toFixed(1)} * ${streak.toFixed(2)}));
        float fib2 = n3(vec3(q.x * 320.0, q.y * 320.0, q.z * 70.0));
        float mott = n3(q * 5.0);
        float k = 0.86 + 0.16 * fib + 0.07 * fib2 + 0.1 * (mott - 0.5);
        if (vMat > 4.5) { // hemp sacking: coarse weave, folds, and the ropes that bite into the load
          float rope = abs(fract(q.z * 4.4 + 0.5) - 0.5) / 4.4, seen = 1.0 - smoothstep(0.004, 0.02, fwidth(q.z) + fwidth(q.y));
          k = 0.62 + 0.1 * sin(q.z * 420.0) * sin(q.y * 420.0) * seen + 0.3 * n3(q * vec3(16.0, 7.0, 16.0));
          k *= 0.6 + 0.4 * smoothstep(0.0, 0.055, rope); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.29, 0.17), 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.13, 0.07), 1.0 - smoothstep(0.007, 0.011, rope));
        }
        diffuseColor.rgb *= k;
      }`,
    fragLights: `
      {
        float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        if (vMat < 2.5) reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(1.0 - ndv, 2.0) * ${fuzz.toFixed(2)};
      }`,
    fragRough: `float roughnessFactor = ${rough.toFixed(2)}; gMetal = 0.0; if (vMat > 3.5 && vMat < 4.5) roughnessFactor = 0.12; else if (vMat > 2.5 && vMat < 3.5) roughnessFactor = 0.45; else if (vMat > 0.5 && vMat < 1.5) roughnessFactor = 0.7; else if (vMat > 6.5) roughnessFactor = 0.4;`,
  });
  mat.customProgramCacheKey = () => 'qmanimal' + species;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); skinPatch(depth, U, {});
  mat.userData.depth = depth;
  return mat;
}

// shell fur: the near LOD is redrawn a few times, pushed out along the normal, with a strand pattern cut out by alpha test
const FUR = { donkey: 0.013, horse: 0.0055, ox: 0.009, camel: 0.022, pig: 0.004, dog: 0.014 };
export function makeFurMaterial(bake, uTime, species, k) {
  const U = { uBones: { value: bake.tex }, uTime };
  const len = FUR[species] || 0.01;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  skinPatch(mat, U, {
    extraPars: `attribute float aMat; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat; varying vec3 vObjP;`,
    afterColor: `vMat = aMat; vObjP = position;
      if (aMat < 0.5) vColor.rgb = iCol1; else if (aMat < 1.5) vColor.rgb = iCol2; else if (aMat < 2.5) vColor.rgb = mix(iCol1, vec3(0.62, 0.56, 0.48), 0.65); else vColor.rgb = vec3(0.05, 0.045, 0.04);
      vColor.rgb *= ${(0.7 + 0.35 * k).toFixed(3)};`,
    afterBegin: `transformed += normalize(objectNormal) * ${(len * k).toFixed(5)} + vec3(0.0, ${(-len * k * k * 0.35).toFixed(5)}, 0.0);`,
    fragPars: `varying float vMat; varying vec3 vObjP; float gMetal; float hh3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`,
    fragMap: `
      if (vMat > 2.5 && vMat < 3.5 && ${k.toFixed(3)} > 0.5) discard;
      if (vMat > 3.5) discard;
      { vec3 q = vObjP * vec3(1100.0, 1100.0, 600.0); float strand = hh3(floor(q)); float coarse = hh3(floor(vObjP * 260.0)) * 0.35;
        if (strand * 0.8 + coarse < ${k.toFixed(3)} * 0.95 + 0.04) discard; }`,
    fragRough: `float roughnessFactor = 0.95; gMetal = 0.0;`,
  });
  mat.customProgramCacheKey = () => 'qmfur' + species + k.toFixed(2);
  return mat;
}
export const FUR_SHELLS = [0.2, 0.36, 0.52, 0.68, 0.84, 1.0];

// ---------------------------------------------------------------- Rocketbox animals (MIT): photo-textured meshes on their own skeletons
let _rb = null;
export async function loadRBAnimals(base = 'assets/animals/') {
  try {
    const [meta, buf] = await Promise.all([fetch(base + 'animals.json').then((r) => r.json()), fetch(base + 'animals.bin').then((r) => r.arrayBuffer())]);
    const tl = (u, srgb) => new Promise((res) => new THREE.TextureLoader().load(u, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; res(t); }, undefined, () => res(null)));
    const tex = {}; await Promise.all(Object.entries(meta.species).map(async ([sp, S]) => { tex[sp] = { d: await tl(`${base}${S.tex}_d.jpg`, true), n: S.hasNormal === false ? null : await tl(`${base}${S.tex}_n.jpg`, false) }; }));
    _rb = { meta, buf, tex };
  } catch (e) { _rb = null; }
  return _rb;
}
function rbGeometry(buf, L) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float16BufferAttribute(new Uint16Array(buf, L.p, L.n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, L.nr, L.n * 4), 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, L.uv, L.n * 2), 2));
  g.setAttribute('aBoneIdx', new THREE.BufferAttribute(new Uint8Array(buf, L.bi, L.n * 4), 4));
  g.setAttribute('aBoneW', new THREE.BufferAttribute(new Uint8Array(buf, L.bw, L.n * 4), 4, true));
  g.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(buf, L.m, L.n), 1));
  g.setIndex(new THREE.BufferAttribute(L.i32 ? new Uint32Array(buf, L.i, L.ni) : new Uint16Array(buf, L.i, L.ni), 1)); g.computeBoundingSphere();
  return g;
}
// our gait bones -> biped quadruped bones (front knee = carpus at the 'Hand', hind = hock at the 'Foot')
const RB_MAP = { pelvis: ['_Pelvis'], chest: ['_Spine2', '_Spine1'], neck1: ['_Neck'], neck2: ['_Neck1'], head: ['_Head'], tail1: ['_Tail'], tail2: ['_Tail1'],
  FLu: ['_L_UpperArm'], FLl: ['_L_Hand'], FLf: ['_L_Finger0'], FRu: ['_R_UpperArm'], FRl: ['_R_Hand'], FRf: ['_R_Finger0'],
  HLu: ['_L_Thigh'], HLl: ['_L_Foot'], HLf: ['_L_Toe0'], HRu: ['_R_Thigh'], HRl: ['_R_Foot'], HRf: ['_R_Toe0'] };
function makeRBAnimalMaterial(bake, uTime, T) {
  const U = { uBones: { value: bake.tex }, uTime };
  const mat = new THREE.MeshStandardMaterial({ map: T.d, normalMap: T.n || null, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.82, metalness: 0 });
  skinPatch(mat, U, {
    extraPars: `attribute float aMat; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat; varying vec3 vTint;`,
    afterColor: `vMat = aMat; float lum = max(dot(iCol1, vec3(0.333)), 0.03);
      vTint = aMat < 0.5 ? mix(vec3(1.0), iCol1 / lum, 0.22) * (0.8 + 0.4 * clamp(lum / 0.35, 0.0, 1.0)) : aMat < 1.5 ? vec3(0.05, 0.045, 0.04) : aMat > 5.5 ? vec3(0.24, 0.17, 0.11) : iCol3;`,
    fragPars: `varying float vMat; varying vec3 vTint; float gMetal;`,
    fragMap: `#include <map_fragment>
      if (vMat > 0.5) diffuseColor.rgb = vTint * (0.92 + 0.08 * fract(sin(dot(floor(vMapUv * 300.0), vec2(12.9898, 78.233))) * 43758.5)); else diffuseColor.rgb *= vTint;`,
    fragRough: `float roughnessFactor = vMat > 0.5 ? 0.9 : 0.8; gMetal = 0.0;`,
    key: 'qmrbanimal',
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); skinPatch(depth, U, { key: 'qmrbanimalD' });
  mat.userData.depth = depth;
  return mat;
}

let _alib = null;
export function animalLibrary(Q, uTime) {
  if (_alib) return _alib;
  if (_rb) {
    const species = {}; const geoms = {}; const M = _rb.meta;
    for (const name in SP) {
      const R = M.species[name];
      if (!R) { const { rig } = skeleton(SP[name]); const bake = bakeRig(rig, animalClips(SP[name])); species[name] = { bake, material: makeAnimalMaterial(bake, uTime, name), fur: [], stride: SP[name].stride, H: SP[name].H }; continue; }
      const rig = new Rig(R.rig.map(([n, p, pos]) => ({ name: n, parent: p, pos })));
      const names = R.rig.map(([n]) => n); const map = {};
      for (const [ours, cands] of Object.entries(RB_MAP)) for (const sfx of cands) { const hit = names.find((n) => n.endsWith(sfx)); if (hit) { map[ours] = hit; break; } }
      const clips = animalClips(SP[name]).map((c) => ({ ...c, fn: (t) => { const r = c.fn(t); const rot = {}; for (const k in r.rot) if (map[k]) rot[map[k]] = r.rot[k]; return { rot, root: r.root }; } }));
      const bake = bakeRig(rig, clips);
      species[name] = { bake, material: makeRBAnimalMaterial(bake, uTime, _rb.tex[name]), fur: [], stride: SP[name].stride * (R.withers / SP[name].H), H: R.withers };
    }
    for (const t in ANIMAL_TYPES) { const T = M.types[t]; geoms[t] = T ? T.lods.map((L) => rbGeometry(_rb.buf, L)) : [0, 1].map((q) => buildAnimal(ANIMAL_TYPES[t][0], ANIMAL_TYPES[t][1], Q >= 1 ? q : 1).geom); }
    const sad = (t, f) => (M.types[t] ? M.types[t].saddle : f);
    _alib = { species, geoms, saddle: { donkey: sad('donkey', SP.donkey.H * 0.92 + 0.05), horse: sad('horse', SP.horse.H * 0.92 + 0.05), camel: sad('camel', SP.camel.H * 1.12) } };
    return _alib;
  }
  const species = {}; const geoms = {};
  for (const name in SP) {
    const { rig } = skeleton(SP[name]);
    const bake = bakeRig(rig, animalClips(SP[name]));
    species[name] = { bake, material: makeAnimalMaterial(bake, uTime, name), fur: Q >= 1 ? FUR_SHELLS.map((k) => makeFurMaterial(bake, uTime, name, k)) : [], stride: SP[name].stride, H: SP[name].H };
  }
  for (const t in ANIMAL_TYPES) { const [sp, load] = ANIMAL_TYPES[t]; geoms[t] = [0, 1].map((q) => buildAnimal(sp, load, Q >= 1 ? q : 1).geom); }
  _alib = { species, geoms, saddle: { donkey: SP.donkey.H * 0.92 + 0.05, horse: SP.horse.H * 0.92 + 0.05, camel: SP.camel.H * 1.12 } };
  return _alib;
}
