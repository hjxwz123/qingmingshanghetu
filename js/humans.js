import * as THREE from './three.js';
import { Rig, bakeRig, packWeights, skinPatch } from './skin.js';
import { mulberry32, clamp, lerp, smoothstep } from './util.js';

// ============================================================================ skeleton
// Facing +z, character's left = +x. Bind pose: standing, arms hanging slightly away from the body.
const HB = [
  ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 1.07, 0]], ['chest', 'spine', [0, 1.24, 0.005]], ['neck', 'chest', [0, 1.43, -0.008]], ['head', 'neck', [0, 1.525, 0]],
  ['lClav', 'chest', [0.03, 1.40, -0.005]], ['lUp', 'lClav', [0.172, 1.385, -0.012]], ['lLo', 'lUp', [0.213, 1.108, -0.016]], ['lHand', 'lLo', [0.238, 0.858, 0.004]],
  ['rClav', 'chest', [-0.03, 1.40, -0.005]], ['rUp', 'rClav', [-0.172, 1.385, -0.012]], ['rLo', 'rUp', [-0.213, 1.108, -0.016]], ['rHand', 'rLo', [-0.238, 0.858, 0.004]],
  ['lThigh', 'hips', [0.092, 0.925, 0]], ['lShin', 'lThigh', [0.098, 0.505, 0.012]], ['lFoot', 'lShin', [0.1, 0.085, -0.012]], ['lToe', 'lFoot', [0.102, 0.022, 0.118]],
  ['rThigh', 'hips', [-0.092, 0.925, 0]], ['rShin', 'rThigh', [-0.098, 0.505, 0.012]], ['rFoot', 'rShin', [-0.1, 0.085, -0.012]], ['rToe', 'rFoot', [-0.102, 0.022, 0.118]],
];
export const HUMAN_RIG = new Rig(HB.map(([name, parent, pos]) => ({ name, parent, pos })));
const BI = HUMAN_RIG.index;
const BP = (n) => HUMAN_RIG.bones[BI[n]].pos;

// ============================================================================ geometry builder
class CB {
  constructor() { this.P = []; this.N = []; this.UV = []; this.M = []; this.BI = []; this.BW = []; this.I = []; }
  vert(p, n, uv, mat, w) { const [bi, bw] = packWeights(w); this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.UV.push(uv[0], uv[1]); this.M.push(mat); this.BI.push(...bi); this.BW.push(...bw); return this.P.length / 3 - 1; }
  // generic grid surface: get(j,i) -> {p, uv, mat, w}; rows j=0..R, cols i=0..C (wrap: col C == col 0 positions)
  surface(R, C, get, center, wrap = true, flipHint = 0) {
    const pts = [];
    for (let j = 0; j <= R; j++) { const row = []; for (let i = 0; i <= C; i++) row.push(get(j, i)); pts.push(row); }
    const base = this.P.length / 3;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let flip = null;
    for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) {
      const im = wrap ? (i === 0 ? C - 1 : i - 1) : Math.max(0, i - 1), ip = wrap ? (i === C ? 1 : i + 1) : Math.min(C, i + 1);
      const jm = Math.max(0, j - 1), jp = Math.min(R, j + 1);
      const du = sub(pts[j][ip].p, pts[j][im].p), dv = sub(pts[jp][i].p, pts[jm][i].p);
      let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
      const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
      if (flip === null) { const c = center(j, i); const o = sub(pts[j][i].p, c); flip = flipHint > 0 ? false : n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0; if (flipHint < 0) flip = !flip; }
      if (flip) n = [-n[0], -n[1], -n[2]];
      const q = pts[j][i]; this.vert(q.p, n, q.uv || [0, 0], q.mat, q.w);
    }
    const W = C + 1;
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      const a = base + j * W + i, b = a + 1, c = a + W + 1, d = a + W;
      if (flip) this.I.push(a, c, b, a, d, c); else this.I.push(a, b, c, a, c, d);
    }
    return pts;
  }
  // loft through rings: ring = {c:[x,y,z], u:[...], v:[...], rx, rz, f(th)=>mult, off(th)=>[dx,dy,dz]}
  loft(rings, seg, matFn, wFn, opt = {}) {
    const pts = this.surface(rings.length - 1, seg, (j, i) => {
      const r = rings[j]; const th = (i % seg) / seg * Math.PI * 2; const ct = Math.cos(th), st = Math.sin(th);
      const k = r.f ? r.f(th) : 1; const o = r.off ? r.off(th) : [0, 0, 0];
      const p = [r.c[0] + (r.u[0] * ct * r.rx + r.v[0] * st * r.rz) * k + o[0], r.c[1] + (r.u[1] * ct * r.rx + r.v[1] * st * r.rz) * k + o[1], r.c[2] + (r.u[2] * ct * r.rx + r.v[2] * st * r.rz) * k + o[2]];
      if (opt.floor != null && p[1] < opt.floor) p[1] = opt.floor;
      return { p, uv: opt.uv ? opt.uv(j, i, p) : [i / seg, j / (rings.length - 1)], mat: typeof matFn === 'function' ? matFn(j, th, p) : matFn, w: wFn(j, th, p) };
    }, (j) => rings[j].c, true, opt.flipHint || 0);
    const cap = (j, outward) => {
      const r = rings[j]; const c = r.c; const n = outward; const ci = this.vert(c, n, [0.5, 0.5], typeof matFn === 'function' ? matFn(j, 0, c) : matFn, wFn(j, 0, c));
      const base = this.P.length / 3;
      for (let i = 0; i <= seg; i++) { const q = pts[j][i]; this.vert(q.p, n, [0, 0], q.mat, q.w); }
      for (let i = 0; i < seg; i++) { const dirOk = true; this.I.push(ci, base + i, base + i + 1); }
      // orient: check triangle normal vs outward
      const k = this.I.length - seg * 3; const a = this.I[k], b = this.I[k + 1], d = this.I[k + 2];
      const P = (x) => [this.P[x * 3], this.P[x * 3 + 1], this.P[x * 3 + 2]]; const pa = P(a), pb = P(b), pd = P(d);
      const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [pd[0] - pa[0], pd[1] - pa[1], pd[2] - pa[2]];
      const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (nn[0] * n[0] + nn[1] * n[1] + nn[2] * n[2] < 0) for (let t = k; t < this.I.length; t += 3) { const x = this.I[t + 1]; this.I[t + 1] = this.I[t + 2]; this.I[t + 2] = x; }
    };
    if (opt.capStart) cap(0, opt.capStart);
    if (opt.capEnd) cap(rings.length - 1, opt.capEnd);
    return pts;
  }
  // inner lining (reversed) for open garment ends
  lining(rings, seg, mat, wFn, shrink = 0.94) {
    const rr = rings.map((r) => ({ ...r, rx: r.rx * shrink, rz: r.rz * shrink }));
    this.loft(rr, seg, mat, wFn, { flipHint: -1 });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.M, 1));
    g.setAttribute('aBoneIdx', new THREE.Float32BufferAttribute(this.BI, 4));
    g.setAttribute('aBoneW', new THREE.Float32BufferAttribute(this.BW, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.P.length).fill(1), 3));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere(); g.boundingSphere.radius = Math.max(g.boundingSphere.radius, 1.2);
    return g;
  }
}

// ---- vector helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// frame perpendicular to direction d, with u biased toward 'side'
function frame(d, side = [1, 0, 0]) { const w = norm(d); let u = sub(side, mul(w, side[0] * w[0] + side[1] * w[1] + side[2] * w[2])); if (Math.hypot(...u) < 1e-4) u = [0, 0, 1]; u = norm(u); const v = cross(w, u); return { u, v: norm(v), w }; }
const W1 = (b) => [[BI[b], 1]];
const blend = (a, b, s) => [[BI[a], 1 - s], [BI[b], s]];
// materials (vertex groups)
const M = { skin: 0, c1: 1, c2: 2, c3: 3, hair: 4, straw: 5, shoe: 6, face: 7, gold: 8, white: 9 };

// ============================================================================ parts
function torsoW(y, x, legPull = 0, z = null) {
  const w = [];
  if (y > 1.32) { w.push([BI.chest, 1]); const s = smoothstep(1.38, 1.45, y); if (s > 0) w.push([BI.neck, s * 0.6]); }
  else if (y > 1.12) { const s = smoothstep(1.12, 1.3, y); w.push([BI.chest, s], [BI.spine, 1 - s]); }
  else if (y > 0.97) { const s = smoothstep(0.97, 1.12, y); w.push([BI.spine, s], [BI.hips, 1 - s]); }
  else w.push([BI.hips, 1]);
  if (legPull > 0 && y < 0.92) {
    const fz = z == null ? 1 : smoothstep(-0.12, 0.1, z) * 0.55 + 0.45;
    const k = smoothstep(0.92, 0.45, y) * Math.min(0.9, legPull * fz * 1.6); const sl = smoothstep(-0.08, 0.1, x), sr = smoothstep(0.08, -0.1, x);
    if (sl > 0) w.push([BI.lThigh, k * sl]); if (sr > 0) w.push([BI.rThigh, k * sr]);
    if (y < 0.55) { const k2 = smoothstep(0.55, 0.2, y) * legPull * 0.6; if (sl > 0) w.push([BI.lShin, k2 * sl]); if (sr > 0) w.push([BI.rShin, k2 * sr]); }
  }
  // shoulders follow the clavicles a little
  if (y > 1.3 && Math.abs(x) > 0.1) { const s = smoothstep(0.1, 0.19, Math.abs(x)) * smoothstep(1.3, 1.39, y) * 0.5; w.push([x > 0 ? BI.lUp : BI.rUp, s * 0.5], [x > 0 ? BI.lClav : BI.rClav, s]); }
  return w;
}

// garment ring profile [y, rx, rz, zOff]
function garment(B, q, kind, rng) {
  const seg = [32, 16, 9][q];
  const top = [[1.468, 0.056, 0.054, -0.004], [1.442, 0.098, 0.078, -0.006], [1.41, 0.152, 0.097, -0.008], [1.37, 0.174, 0.108, -0.004], [1.3, 0.178, 0.118, 0.004], [1.22, 0.172, 0.122, 0.012], [1.13, 0.162, 0.118, 0.012], [1.05, 0.152, 0.112, 0.008], [0.995, 0.148, 0.108, 0.004]];
  let low;
  if (kind === 'robe') low = [[0.93, 0.172, 0.124, 0], [0.82, 0.196, 0.146, 0.004], [0.66, 0.222, 0.168, 0.008], [0.48, 0.245, 0.188, 0.012], [0.3, 0.262, 0.202, 0.014], [0.16, 0.27, 0.21, 0.016], [0.095, 0.274, 0.214, 0.016]];
  else if (kind === 'jacket') low = [[0.93, 0.17, 0.122, 0], [0.82, 0.188, 0.138, 0.004], [0.7, 0.203, 0.152, 0.008], [0.6, 0.212, 0.16, 0.01]];
  else if (kind === 'short') low = [[0.93, 0.168, 0.12, 0], [0.82, 0.182, 0.134, 0.004], [0.7, 0.193, 0.144, 0.006]];
  else /* beizi */ low = [[0.93, 0.176, 0.128, 0.004], [0.82, 0.204, 0.154, 0.008], [0.7, 0.232, 0.178, 0.012], [0.58, 0.25, 0.194, 0.014]];
  let prof = top.concat(low);
  if (q === 2) prof = prof.filter((_, k) => k % 2 === 0 || k === prof.length - 1);
  const ph1 = rng() * 6, ph2 = rng() * 6, nf = kind === 'robe' ? 9 : 7;
  const rings = prof.map(([y, rx, rz, zo]) => {
    const amp = smoothstep(0.98, kind === 'robe' ? 0.1 : 0.58, y) * (kind === 'robe' ? 0.07 : 0.05);
    const chestFlat = y > 1.1 && y < 1.36 ? 0.06 : 0;
    return { c: [0, y, zo], u: [1, 0, 0], v: [0, 0, 1], rx, rz, f: (th) => {
      let k = 1 + amp * (0.55 * Math.sin(nf * th + ph1) + 0.35 * Math.sin(2.3 * nf * th + ph2) + 0.25 * Math.sin(5.1 * th));
      if (chestFlat && Math.sin(th) > 0) k *= 1 - chestFlat * Math.sin(th) ** 4; // flatter chest front
      if (Math.sin(th) < -0.6 && y > 1.15) k *= 1 + 0.04 * (-Math.sin(th) - 0.6); // shoulder blades
      return k;
    } };
  });
  const hemY = prof[prof.length - 1][0];
  const legPull = kind === 'robe' ? 0.55 : kind === 'beizi' ? 0.35 : 0.28;
  const mat = (j, th, p) => (p[1] < hemY + 0.035 ? M.c3 : M.c1);
  B.loft(rings, seg, mat, (j, th, p) => torsoW(p[1], p[0], legPull, p[2]));
  // inner lining at the hem
  const last = rings.slice(-2);
  B.lining(last, seg, M.c2, (j, th, p) => torsoW(p[1], p[0], legPull, p[2]), 0.95);
  return { rings, seg, hemY };
}

// crossed collar (交领右衽): band from the left neck down to the right side, plus the neck band
function collar(B, q, garmentRings) {
  if (q === 2) return;
  const surf = (y, th, out = 0.006) => {
    // find ring radius at height y by interpolation
    const R = garmentRings; let k = 0; while (k < R.length - 1 && R[k + 1].c[1] > y) k++;
    const a = R[k], b = R[Math.min(R.length - 1, k + 1)]; const t = clamp((a.c[1] - y) / Math.max(1e-4, a.c[1] - b.c[1]), 0, 1);
    const rx = lerp(a.rx, b.rx, t), rz = lerp(a.rz, b.rz, t), zo = lerp(a.c[2], b.c[2], t); const k1 = a.f ? a.f(th) : 1;
    return [Math.cos(th) * (rx * k1 + out), y, zo + Math.sin(th) * (rz * k1 + out)];
  };
  const N = q === 0 ? 14 : 7; const wd = 0.034;
  // path in (y, theta): from left neck front (th ~ 60deg) down to right underarm (th ~ 165deg)
  const path = []; for (let i = 0; i <= N; i++) { const t = i / N; path.push([lerp(1.455, 1.13, t), lerp(1.2, 2.75, t ** 0.85)]); }
  const rows = path.map(([y, th]) => [surf(y + wd * 0.5, th), surf(y - wd * 0.5, th + 0.05)]);
  B.surface(N, 1, (j, i) => ({ p: rows[j][i], mat: M.c3, w: torsoW(rows[j][i][1], rows[j][i][0]) }), (j) => [0, rows[j][0][1], 0], false, 0);
  // neck band
  const nb = []; const S = q === 0 ? 16 : 10;
  for (let i = 0; i <= S; i++) { const th = (i / S) * Math.PI * 2; nb.push([surf(1.47, th, 0.008), surf(1.435, th, 0.01)]); }
  B.surface(S, 1, (j, i) => ({ p: nb[j][i], mat: M.c3, w: torsoW(nb[j][i][1], nb[j][i][0]) }), (j) => [0, 1.44, 0], false, 0);
}

function belt(B, q, y = 0.985, mat = M.c3) {
  const seg = [24, 14, 8][q];
  const rings = [{ c: [0, y + 0.022, 0.004], u: [1, 0, 0], v: [0, 0, 1], rx: 0.156, rz: 0.116 }, { c: [0, y - 0.022, 0.004], u: [1, 0, 0], v: [0, 0, 1], rx: 0.158, rz: 0.118 }];
  B.loft(rings, seg, mat, () => W1('hips'));
  if (q < 2) { // hanging sash ends
    for (const dx of [-0.03, 0.025]) B.loft([{ c: [dx, y - 0.01, 0.125], u: [1, 0, 0], v: [0, 0, 1], rx: 0.016, rz: 0.004 }, { c: [dx * 1.2, y - 0.2, 0.135], u: [1, 0, 0], v: [0, 0, 1], rx: 0.02, rz: 0.004 }], 4, mat, (j, th, p) => [[BI.hips, 1 - j * 0.3], [dx > 0 ? BI.lThigh : BI.rThigh, j * 0.3]]);
  }
}

function skirt(B, q, rng) {
  const seg = [32, 18, 10][q]; const ph = rng() * 6;
  const prof = [[1.0, 0.15, 0.112], [0.9, 0.17, 0.128], [0.7, 0.198, 0.152], [0.5, 0.236, 0.186], [0.3, 0.262, 0.21], [0.12, 0.28, 0.224], [0.035, 0.287, 0.23]];
  const rings = (q === 2 ? prof.filter((_, k) => k % 2 === 0) : prof).map(([y, rx, rz]) => ({ c: [0, y, 0.01], u: [1, 0, 0], v: [0, 0, 1], rx, rz, f: (th) => 1 + smoothstep(0.95, 0.1, y) * 0.05 * Math.abs(Math.sin(12 * th + ph)) }));
  B.loft(rings, seg, (j, th, p) => (p[1] < 0.08 ? M.c3 : M.c2), (j, th, p) => torsoW(p[1], p[0], 0.45, p[2]));
  B.lining(rings.slice(-2), seg, M.c2, (j, th, p) => torsoW(p[1], p[0], 0.45, p[2]), 0.96);
}

function legs(B, q, style) {
  // style: 'trousers' | 'wraps' (行縢) | 'rolled' (calf bare) | 'plain'
  const seg = [12, 8, 5][q];
  for (const s of [1, -1]) {
    const T = BP(s > 0 ? 'lThigh' : 'rThigh'), K = BP(s > 0 ? 'lShin' : 'rShin'), A = BP(s > 0 ? 'lFoot' : 'rFoot');
    const th = s > 0 ? 'lThigh' : 'rThigh', sh = s > 0 ? 'lShin' : 'rShin';
    const loose = style === 'plain' ? 0.0 : 0.014;
    const prof = [[0.0, 0.096], [0.15, 0.088], [0.32, 0.077], [0.48, 0.064], [0.55, 0.06], [0.64, 0.064], [0.74, 0.06], [0.86, 0.05], [0.97, 0.043]];
    const rings = (q === 2 ? prof.filter((_, k) => k % 2 === 0 || k === prof.length - 1) : prof).map(([t, r]) => {
      const c = t < 0.5 ? lerp3(T, K, t / 0.5) : lerp3(K, A, (t - 0.5) / 0.5); const d = t < 0.5 ? sub(K, T) : sub(A, K); const F = frame(d, [1, 0, 0]);
      let rr = r + (t < 0.6 ? loose : style === 'wraps' ? -0.004 : style === 'rolled' ? -0.002 : loose * 0.8);
      return { c, u: F.u, v: F.v, rx: rr, rz: rr * 1.05, t };
    });
    const mat = (j, a, p) => { const t = rings[j].t; if (style === 'wraps' && t > 0.56) return M.white; if (style === 'rolled' && t > 0.66) return M.skin; return M.c2; };
    B.loft(rings, seg, mat, (j) => { const t = rings[j].t; const w = blend(th, sh, smoothstep(0.42, 0.58, t)); if (t < 0.08) w.push([BI.hips, 0.35 * (1 - t / 0.08)]); return w; });
    // wrap ridges
    if (style === 'wraps' && q === 0) for (let k = 0; k < 5; k++) { const t = 0.6 + k * 0.075; const c = lerp3(K, A, (t - 0.5) / 0.5); const F = frame(sub(A, K)); const r = 0.058 - k * 0.003; B.loft([{ c: add(c, mul(F.w, -0.008)), u: F.u, v: F.v, rx: r * 0.98, rz: r }, { c: add(c, mul(F.w, 0.008)), u: F.u, v: F.v, rx: r * 0.98, rz: r }], seg, M.white, () => W1(sh)); }
  }
}

function shoes(B, q, kind) {
  const seg = [10, 7, 5][q];
  for (const s of [1, -1]) {
    const A = BP(s > 0 ? 'lFoot' : 'rFoot'); const x = A[0];
    const f = s > 0 ? 'lFoot' : 'rFoot', t = s > 0 ? 'lToe' : 'rToe';
    const up = kind === 'upturned';
    const prof = [[-0.072, 0.03, 0.03, 0.055], [-0.045, 0.043, 0.055, 0.07], [0.0, 0.046, 0.05, 0.06], [0.06, 0.048, 0.034, 0.042], [0.12, 0.042, 0.026, 0.032], [0.165, 0.028, 0.018, up ? 0.04 : 0.028], [0.19, 0.01, 0.01, up ? 0.055 : 0.028]];
    const rings = (q === 2 ? prof.filter((_, k) => k % 2 === 0 || k === prof.length - 1) : prof).map(([z, rx, ry, cy]) => ({ c: [x, cy, A[2] + z + 0.012], u: [1, 0, 0], v: [0, 1, 0], rx, rz: ry, z }));
    const mat = kind === 'straw' ? M.straw : M.shoe;
    B.loft(rings, seg, mat, (j) => blend(f, t, smoothstep(0.06, 0.12, rings[j].z)), { floor: 0.004, capStart: [0, 0, -1], capEnd: [0, 0, 1] });
    if (kind === 'straw') { // bare foot top + ankle
      B.loft([{ c: [x, 0.12, A[2] - 0.01], u: [1, 0, 0], v: [0, 0, 1], rx: 0.038, rz: 0.04 }, { c: [x, 0.07, A[2] + 0.0], u: [1, 0, 0], v: [0, 0, 1], rx: 0.042, rz: 0.05 }], seg, M.skin, () => W1(f));
    }
  }
}

function arms(B, q, sleeve, rng) {
  // sleeve: 'narrow' | 'rolled' | 'wide' | 'medium'
  const seg = [12, 8, 5][q];
  for (const s of [1, -1]) {
    const S0 = BP(s > 0 ? 'lUp' : 'rUp'), E = BP(s > 0 ? 'lLo' : 'rLo'), H = BP(s > 0 ? 'lHand' : 'rHand');
    const up = s > 0 ? 'lUp' : 'rUp', lo = s > 0 ? 'lLo' : 'rLo', hand = s > 0 ? 'lHand' : 'rHand', clav = s > 0 ? 'lClav' : 'rClav';
    const start = add(S0, [-s * 0.05, -0.012, 0.0]);
    const P = (t) => (t < 0.5 ? lerp3(start, E, t / 0.5) : lerp3(E, H, (t - 0.5) / 0.5));
    const D = (t) => (t < 0.5 ? sub(E, start) : sub(H, E));
    let prof;
    if (sleeve === 'wide') prof = [[0.0, 0.055, 0.06, 0], [0.18, 0.07, 0.072, 0], [0.4, 0.076, 0.08, 0.0], [0.55, 0.088, 0.092, 0.008], [0.75, 0.104, 0.11, 0.028], [0.92, 0.118, 0.124, 0.05], [1.02, 0.122, 0.128, 0.058]];
    else if (sleeve === 'medium') prof = [[0.0, 0.055, 0.06, 0], [0.2, 0.064, 0.066, 0], [0.45, 0.062, 0.064, 0], [0.7, 0.07, 0.075, 0.01], [0.9, 0.085, 0.09, 0.025], [1.0, 0.09, 0.095, 0.03]];
    else if (sleeve === 'rolled') prof = [[0.0, 0.055, 0.058, 0], [0.2, 0.062, 0.064, 0], [0.42, 0.058, 0.06, 0], [0.56, 0.062, 0.062, 0]];
    else prof = [[0.0, 0.055, 0.058, 0], [0.2, 0.062, 0.064, 0], [0.45, 0.056, 0.058, 0], [0.6, 0.054, 0.056, 0], [0.85, 0.05, 0.052, 0], [0.97, 0.05, 0.052, 0]];
    if (q === 2) prof = prof.filter((_, k) => k % 2 === 0 || k === prof.length - 1);
    const rings = prof.map(([t, rx, rz, drop]) => { const tt = Math.min(1, t); const F = frame(D(tt), [0, 0, 1]); const c = add(P(tt), [0, -drop, drop * 0.15]); if (t > 1) { const ext = add(c, mul(norm(D(1)), (t - 1) * 0.3)); return { c: ext, u: F.u, v: F.v, rx, rz, t }; } return { c, u: F.u, v: F.v, rx, rz, t }; });
    const wf = (j) => { const t = rings[j].t; const w = blend(up, lo, smoothstep(0.44, 0.58, t)); if (t < 0.15) { const k = 1 - t / 0.15; w.push([BI[clav], 0.45 * k], [BI.chest, 0.25 * k]); } if (sleeve === 'wide' && t > 0.85) w.push([BI[hand], 0.15]); return w; };
    B.loft(rings, seg, (j) => (rings[j].t > (sleeve === 'rolled' ? 0.5 : 0.9) ? M.c3 : M.c1), wf);
    if (sleeve !== 'rolled') {
      const last = rings[rings.length - 1]; const wr = sleeve === 'narrow' ? 0.03 : 0.036; const F = frame(D(1), [0, 0, 1]);
      const inner = { c: add(P(Math.min(1, last.t) - 0.02), [0, 0, 0]), u: F.u, v: F.v, rx: wr, rz: wr * 1.1, t: last.t };
      const mid = { c: lerp3(last.c, inner.c, 0.55), u: last.u, v: last.v, rx: lerp(last.rx, wr, 0.6), rz: lerp(last.rz, wr * 1.1, 0.6), t: last.t };
      B.loft([last, mid, inner], seg, M.c2, () => wf(rings.length - 1), { flipHint: 0 });
    } else B.lining(rings.slice(-2), seg, M.c1, (j) => wf(j + rings.length - 2), 0.92);
    if (sleeve === 'rolled') { // bare forearm
      const fr = [[0.53, 0.046], [0.7, 0.042], [0.86, 0.034], [0.98, 0.028]].map(([t, r]) => { const F = frame(D(t), [0, 0, 1]); return { c: P(t), u: F.u, v: F.v, rx: r, rz: r * 1.15, t }; });
      B.loft(fr, seg, M.skin, (j) => blend(lo, hand, smoothstep(0.9, 1.0, fr[j].t)));
    } else if (sleeve === 'narrow') {
      const fr = [[0.9, 0.034], [0.99, 0.027]].map(([t, r]) => { const F = frame(D(t), [0, 0, 1]); return { c: P(t), u: F.u, v: F.v, rx: r, rz: r * 1.15, t }; });
      B.loft(fr, seg, M.skin, () => W1(lo));
    }
    if (q < 2) hand3(B, q, s, H, norm(D(1)), hand);
  }
}

function hand3(B, q, s, H, dir, bone) {
  // palm faces the thigh (normal ~ -s*x); width along z; fingers curl slightly inward
  const seg = q === 0 ? 8 : 5;
  const side = [-s, 0, 0];
  const pts = [[0.0, 0.024, 0.03, 0], [0.04, 0.024, 0.044, 0.002], [0.085, 0.02, 0.046, 0.006], [0.12, 0.016, 0.042, 0.016], [0.155, 0.011, 0.034, 0.03], [0.175, 0.006, 0.022, 0.042]];
  const rings = (q === 0 ? pts : [pts[0], pts[2], pts[4], pts[5]]).map(([t, rx, rz, curl]) => {
    const c = add(add(H, mul(dir, t)), mul(side, curl)); const F = frame(dir, side);
    return { c, u: F.u, v: F.v, rx, rz };
  });
  B.loft(rings, seg, M.skin, () => W1(bone), { capEnd: dir });
  // thumb
  const F = frame(dir, side); const base = add(add(H, mul(dir, 0.035)), mul(F.v, 0.028));
  const tdir = norm(add(mul(dir, 0.8), add(mul(F.v, 0.45), mul(side, 0.35))));
  const tf = frame(tdir, side);
  B.loft([{ c: base, u: tf.u, v: tf.v, rx: 0.012, rz: 0.013 }, { c: add(base, mul(tdir, 0.035)), u: tf.u, v: tf.v, rx: 0.011, rz: 0.011 }, { c: add(base, mul(tdir, 0.06)), u: tf.u, v: tf.v, rx: 0.007, rz: 0.008 }], q === 0 ? 6 : 4, M.skin, () => W1(bone), { capEnd: tdir });
}

// anatomical head: deformed sphere with nose, brow, sockets, cheekbones, lips, chin; planar face UVs
const HC = [0, 1.605, 0.012];
function headShape(nx, ny, nz) {
  let x = nx * 0.077, y = ny * 0.113, z = nz * 0.096;
  if (y < -0.02) { const k = (-y - 0.02) / 0.095; x *= 1 - 0.3 * k * k; z *= z > 0 ? 1 - 0.1 * k : 1 - 0.42 * k; }
  if (z < 0 && y > -0.03) z *= 1.07;
  if (y > 0.05 && z > 0) z *= 0.97;
  const f = smoothstep(0.03, 0.075, z), ax = Math.abs(x);
  const g = (a, b) => Math.exp(-a * a - b * b);
  let dz = 0;
  dz += 0.021 * g(x / 0.011, (y + 0.016) / 0.028);           // nose bridge+tip
  dz += 0.006 * g(x / 0.02, (y + 0.037) / 0.01);             // nostril wings
  dz += 0.0055 * g(ax < 0.06 ? 0 : (ax - 0.06) / 0.01, (y - 0.032) / 0.011); // brow ridge
  dz -= 0.0085 * g((ax - 0.031) / 0.014, (y - 0.012) / 0.011); // eye sockets
  dz += 0.0045 * g(x / 0.022, (y + 0.055) / 0.007);          // upper lip
  dz += 0.004 * g(x / 0.02, (y + 0.066) / 0.007);            // lower lip
  dz -= 0.002 * g(x / 0.03, (y + 0.06) / 0.003);             // mouth line
  dz += 0.006 * g(x / 0.02, (y + 0.09) / 0.012);             // chin
  z += dz * f;
  const cheek = 0.006 * g((ax - 0.05) / 0.018, (y + 0.004) / 0.02) * smoothstep(0.0, 0.05, z);
  x += Math.sign(x) * cheek;
  return [x * 1.05, y * 1.05, z * 1.05];
}
function head(B, q, faceUV = true) {
  const R = [24, 11, 7][q], C = [36, 18, 10][q];
  B.surface(R, C, (j, i) => {
    const ph = 0.03 + (j / R) * (Math.PI - 0.06), th = (i / C) * Math.PI * 2;
    const nx = Math.sin(ph) * Math.cos(th), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(th);
    const [x, y, z] = headShape(nx, ny, nz);
    const p = [HC[0] + x, HC[1] + y, HC[2] + z];
    const front = z > -0.005;
    const uv = front ? [clamp(0.5 + x / 0.17, 0.01, 0.99), clamp(0.5 + (y + 0.01) / 0.25, 0.01, 0.99)] : [x > 0 ? 0.99 : 0.01, clamp(0.5 + (y + 0.01) / 0.25, 0.01, 0.99)];
    const w = y < -0.075 ? [[BI.head, 0.75], [BI.neck, 0.25]] : W1('head');
    return { p, uv, mat: faceUV ? M.face : M.skin, w };
  }, () => HC, true);
  // ears
  if (q < 2) for (const s of [1, -1]) {
    const c = [HC[0] + s * 0.079, HC[1] + 0.0, HC[2] - 0.006];
    const rings = [[-0.028, 0.006, 0.012], [-0.01, 0.009, 0.019], [0.012, 0.008, 0.017], [0.028, 0.004, 0.01]].map(([dy, rx, rz]) => ({ c: [c[0] + s * 0.004, c[1] + dy, c[2]], u: [1, 0, 0], v: [0, 0, 1], rx, rz }));
    B.loft(rings, q === 0 ? 8 : 5, M.skin, () => W1('head'), { capStart: [0, -1, 0], capEnd: [0, 1, 0] });
  }
  // neck
  const nr = [[1.405, 0.05], [1.46, 0.047], [1.52, 0.046]].map(([y, r]) => ({ c: [0, y, -0.006], u: [1, 0, 0], v: [0, 0, 1], rx: r, rz: r * 1.05 }));
  B.loft(nr, [12, 8, 6][q], M.skin, (j) => (j === 0 ? [[BI.neck, 0.6], [BI.chest, 0.4]] : j === 1 ? W1('neck') : [[BI.neck, 0.5], [BI.head, 0.5]]));
}

// hair cap over the skull (hairline lower at the back)
function hair(B, q, style) {
  const R = [9, 6, 4][q], C = [24, 14, 9][q];
  B.surface(R, C, (j, i) => {
    const th = (i / C) * Math.PI * 2; const frontness = Math.max(0, Math.sin(th));
    const phMax = lerp(2.15, 1.05, frontness ** 0.8) + (style === 'woman' ? 0.05 : 0);
    const ph = 0.03 + (j / R) * (phMax - 0.03);
    const nx = Math.sin(ph) * Math.cos(th), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(th);
    const [x, y, z] = headShape(nx, ny, nz); const k = 1.06 + (style === 'woman' ? 0.03 : 0);
    return { p: [HC[0] + x * k, HC[1] + y * k + 0.004, HC[2] + z * k - 0.002], uv: [i / C, j / R], mat: M.hair, w: W1('head') };
  }, () => HC, true);
  if (style === 'woman') {
    // high bun (高髻) with hairpins
    const c = [HC[0], HC[1] + 0.15, HC[2] - 0.02];
    const rings = [[-0.04, 0.045, 0.05], [-0.01, 0.07, 0.065], [0.03, 0.068, 0.06], [0.07, 0.05, 0.045], [0.095, 0.02, 0.02]].map(([dy, rx, rz]) => ({ c: [c[0], c[1] + dy, c[2]], u: [1, 0, 0], v: [0, 0, 1], rx, rz }));
    B.loft(rings, [14, 9, 6][q], M.hair, () => W1('head'), { capEnd: [0, 1, 0] });
    if (q < 2) for (const s of [1, -1]) B.loft([{ c: [c[0] - s * 0.1, c[1] + 0.0, c[2] + 0.01], u: [0, 1, 0], v: [0, 0, 1], rx: 0.004, rz: 0.004 }, { c: [c[0] + s * 0.1, c[1] + 0.03, c[2] - 0.01], u: [0, 1, 0], v: [0, 0, 1], rx: 0.003, rz: 0.003 }], 4, M.gold, () => W1('head'), { capStart: [-s, 0, 0], capEnd: [s, 0, 0] });
  } else {
    // topknot (髻)
    const c = [HC[0], HC[1] + 0.12, HC[2] - 0.025];
    B.loft([[-0.02, 0.028], [0.01, 0.034], [0.035, 0.02], [0.045, 0.004]].map(([dy, r]) => ({ c: [c[0], c[1] + dy, c[2]], u: [1, 0, 0], v: [0, 0, 1], rx: r, rz: r })), [10, 6, 5][q], M.hair, () => W1('head'));
  }
}

function headwear(B, q, kind) {
  const hc = HC;
  if (kind === 'futou') {
    // 展脚幞头: rounded black cap with a raised back and two long straight wings
    const seg = [22, 14, 8][q];
    const prof = [[0.05, 0.086, 0.104], [0.075, 0.087, 0.105], [0.1, 0.083, 0.1], [0.118, 0.074, 0.09], [0.128, 0.05, 0.062]];
    B.loft(prof.map(([dy, rx, rz]) => ({ c: [hc[0], hc[1] + dy, hc[2] - 0.006], u: [1, 0, 0], v: [0, 0, 1], rx, rz })), seg, M.hair, () => W1('head'), { capEnd: [0, 1, 0] });
    // raised back part (巾子)
    const bc = [hc[0], hc[1] + 0.13, hc[2] - 0.045];
    B.loft([[-0.02, 0.068, 0.044], [0.015, 0.07, 0.044], [0.045, 0.062, 0.036], [0.062, 0.035, 0.02]].map(([dy, rx, rz]) => ({ c: [bc[0], bc[1] + dy, bc[2]], u: [1, 0, 0], v: [0, 0, 1], rx, rz, f: (th) => 1 - 0.12 * Math.abs(Math.cos(th)) })), seg, M.hair, () => W1('head'), { capEnd: [0, 1, 0] });
    for (const s of [1, -1]) {
      const a = [hc[0] + s * 0.06, hc[1] + 0.135, hc[2] - 0.08], b = [hc[0] + s * 0.46, hc[1] + 0.145, hc[2] - 0.085];
      const F = frame(sub(b, a), [0, 1, 0]);
      B.loft([{ c: a, u: F.u, v: F.v, rx: 0.006, rz: 0.017 }, { c: b, u: F.u, v: F.v, rx: 0.005, rz: 0.019 }], 4, M.hair, () => W1('head'), { capEnd: F.w });
    }
  } else if (kind === 'kerchief') {
    // soft 幞头 / head cloth: cap + knot + two hanging tails at the back
    const seg = [22, 14, 8][q];
    const prof = [[0.045, 0.09, 0.108], [0.075, 0.091, 0.109], [0.105, 0.083, 0.1], [0.128, 0.064, 0.077], [0.143, 0.03, 0.036]];
    B.loft(prof.map(([dy, rx, rz]) => ({ c: [hc[0], hc[1] + dy, hc[2] - 0.006], u: [1, 0, 0], v: [0, 0, 1], rx, rz, f: (th) => 1 + 0.015 * Math.sin(th * 5) })), seg, M.hair, () => W1('head'), { capEnd: [0, 1, 0] });
    B.loft([[0.0, 0.03], [0.025, 0.035], [0.05, 0.015]].map(([dy, r]) => ({ c: [hc[0], hc[1] + 0.13 + dy, hc[2] - 0.035], u: [1, 0, 0], v: [0, 0, 1], rx: r, rz: r * 0.8 })), [8, 6, 4][q], M.hair, () => W1('head'));
    if (q < 2) for (const s of [1, -1]) B.loft([{ c: [hc[0] + s * 0.025, hc[1] + 0.03, hc[2] - 0.1], u: [1, 0, 0], v: [0, 0, 1], rx: 0.016, rz: 0.003 }, { c: [hc[0] + s * 0.04, hc[1] - 0.13, hc[2] - 0.115], u: [1, 0, 0], v: [0, 0, 1], rx: 0.02, rz: 0.003 }], 4, M.hair, (j) => (j ? [[BI.head, 0.5], [BI.neck, 0.5]] : W1('head')));
  } else if (kind === 'douli') {
    // 斗笠 conical straw hat
    const seg = [26, 16, 9][q];
    const prof = [[0.045, 0.34, 0.34], [0.07, 0.25, 0.25], [0.12, 0.13, 0.13], [0.17, 0.03, 0.03], [0.18, 0.004, 0.004]];
    const rings = prof.map(([dy, rx, rz]) => ({ c: [hc[0], hc[1] + dy, hc[2] - 0.004], u: [1, 0, 0], v: [0, 0, 1], rx, rz }));
    B.loft(rings, seg, M.straw, () => W1('head'));
    B.loft([rings[0], { ...rings[0], c: [hc[0], hc[1] + 0.06, hc[2]], rx: 0.1, rz: 0.1 }], seg, M.straw, () => W1('head'), { flipHint: -1 });
  }
}

function porterGear(B, q) {
  // 扁担 on the right shoulder with two baskets
  const sh = [-0.13, 1.455, 0.0];
  const a = [sh[0], sh[1], -0.88], b = [sh[0], sh[1], 0.88]; const F = frame(sub(b, a), [1, 0, 0]);
  const wP = () => [[BI.chest, 0.6], [BI.rClav, 0.4]];
  B.loft([{ c: a, u: F.u, v: F.v, rx: 0.022, rz: 0.028 }, { c: [sh[0], sh[1] + 0.01, 0], u: F.u, v: F.v, rx: 0.024, rz: 0.03 }, { c: b, u: F.u, v: F.v, rx: 0.022, rz: 0.028 }], 6, M.straw, wP, { capStart: [0, 0, -1], capEnd: [0, 0, 1] });
  for (const sz of [-1, 1]) {
    const top = [sh[0], sh[1], sz * 0.8];
    const seg = [14, 9, 6][q];
    const bc = [sh[0] - 0.0, 0.36, sz * 0.8];
    const prof = [[0.0, 0.16], [0.03, 0.2], [0.2, 0.235], [0.26, 0.24], [0.28, 0.225]];
    B.loft(prof.map(([dy, r]) => ({ c: [bc[0], bc[1] + dy, bc[2]], u: [1, 0, 0], v: [0, 0, 1], rx: r, rz: r })), seg, M.straw, wP, { capStart: [0, -1, 0] });
    // contents
    B.loft([[0.24, 0.21], [0.3, 0.17], [0.33, 0.06]].map(([dy, r]) => ({ c: [bc[0], bc[1] + dy, bc[2]], u: [1, 0, 0], v: [0, 0, 1], rx: r, rz: r })), seg, M.c3, wP, { capEnd: [0, 1, 0] });
    if (q < 2) for (let k = 0; k < 3; k++) { const ang = (k / 3) * Math.PI * 2; const p0 = [bc[0] + Math.cos(ang) * 0.23, bc[1] + 0.27, bc[2] + Math.sin(ang) * 0.23]; const Fr = frame(sub(top, p0)); B.loft([{ c: p0, u: Fr.u, v: Fr.v, rx: 0.004, rz: 0.004 }, { c: top, u: Fr.u, v: Fr.v, rx: 0.004, rz: 0.004 }], 3, M.straw, wP); }
  }
}
function bundle(B, q) {
  const c = [0.0, 1.2, -0.2];
  const seg = [12, 8, 5][q];
  B.loft([[-0.14, 0.05], [-0.1, 0.13], [0.0, 0.16], [0.1, 0.13], [0.14, 0.05]].map(([dy, r]) => ({ c: [c[0], c[1] + dy, c[2]], u: [1, 0, 0], v: [0, 0, 1], rx: r * 1.2, rz: r * 0.7 })), seg, M.c3, () => W1('chest'), { capStart: [0, -1, 0], capEnd: [0, 1, 0] });
}

// ============================================================================ character types
export const HUMAN_TYPES = ['man', 'laborer', 'scholar', 'porter', 'hat', 'woman'];
export function buildHuman(type, q, seed = 1) {
  const B = new CB(); const rng = mulberry32(seed * 31 + q);
  const robe = type === 'scholar', woman = type === 'woman';
  // lower body
  if (woman) { skirt(B, q, rng); legs(B, q, 'plain'); }
  else legs(B, q, robe ? 'plain' : type === 'laborer' || type === 'porter' ? 'rolled' : 'wraps');
  shoes(B, q, robe ? 'upturned' : type === 'laborer' || type === 'porter' ? 'straw' : 'cloth');
  // garment
  const G = garment(B, q, robe ? 'robe' : woman ? 'beizi' : type === 'laborer' || type === 'porter' ? 'short' : 'jacket', rng);
  collar(B, q, G.rings);
  if (!woman) belt(B, q, 0.985, robe ? M.c3 : M.c2);
  arms(B, q, robe ? 'wide' : woman ? 'medium' : type === 'laborer' || type === 'porter' ? 'rolled' : 'narrow', rng);
  head(B, q, true);
  hair(B, q, woman ? 'woman' : 'man');
  if (robe) headwear(B, q, 'futou');
  else if (type === 'hat') { headwear(B, q, 'douli'); }
  else if (!woman) headwear(B, q, type === 'laborer' || type === 'porter' ? 'kerchief' : 'kerchief');
  if (type === 'porter') porterGear(B, q);
  if (type === 'hat') bundle(B, q);
  return B.geometry();
}

// ============================================================================ motion
const wrap = (x) => x - Math.round(x);
const bump = (p, c, w) => { const d = wrap(p - c) / w; return Math.exp(-d * d); };
const S = (t) => Math.sin(t * Math.PI * 2), Cc = (t) => Math.cos(t * Math.PI * 2);

function legGait(p, k = 1) {
  // p = 0 heel strike, ~0.62 toe off, swing until 1
  const thigh = (8 + 20 * Cc(p - 0.04)) * k; // + forward
  const knee = (6 + 14 * bump(p, 0.13, 0.08) + 56 * bump(p, 0.73, 0.13)) * k;
  const ankle = (-6 * bump(p, 0.0, 0.05) + 4 * bump(p, 0.08, 0.05) - 6 * bump(p, 0.4, 0.12) + 18 * bump(p, 0.62, 0.07) - 6 * bump(p, 0.8, 0.08)) * k; // + toes down
  const toe = -22 * bump(p, 0.58, 0.07) * k;
  return { thigh, knee, ankle, toe };
}
function walkPose(t, o = {}) {
  const k = o.stride ?? 1; const lean = o.lean ?? 0;
  const L = legGait(t, k), R = legGait(t + 0.5, k);
  const armAmp = (o.arm ?? 1) * 17 * k;
  const r = {
    hips: [lean * 0.4, -5 * Cc(t) * k, 1.6 * S(2 * t)],
    spine: [lean * 0.4 + 1.5, 2 * Cc(t) * k, 0], chest: [lean * 0.3 + 1, 3 * Cc(t) * k, -1.2 * S(2 * t)],
    neck: [-lean * 0.5 - 2, 2 * S(t), 0], head: [-lean * 0.4 + 2, 1.5 * S(t), 0],
    lThigh: [-L.thigh, 0, 1], lShin: [L.knee, 0, 0], lFoot: [L.ankle, 0, 0], lToe: [L.toe, 0, 0],
    rThigh: [-R.thigh, 0, -1], rShin: [R.knee, 0, 0], rFoot: [R.ankle, 0, 0], rToe: [R.toe, 0, 0],
    lUp: [armAmp * Cc(t) - 3, 0, 4], lLo: [-(12 + 12 * Math.max(0, -Cc(t))) * k, 0, 0], lHand: [0, 0, 6],
    rUp: [-armAmp * Cc(t) - 3, 0, -4], rLo: [-(12 + 12 * Math.max(0, Cc(t))) * k, 0, 0], rHand: [0, 0, -6],
    lClav: [0, 0, 1.5 * S(t)], rClav: [0, 0, -1.5 * S(t)],
  };
  const root = [0.012 * S(t), -0.012 * k + 0.014 * k * Cc(2 * t - 0.5), 0];
  return { rot: r, root };
}
function runPose(t) {
  const leg = (p) => {
    const thigh = 14 + 34 * Cc(p - 0.06);
    const knee = 22 + 26 * bump(p, 0.12, 0.07) + 100 * bump(p, 0.66, 0.15);
    const ankle = -8 * bump(p, 0.0, 0.05) + 26 * bump(p, 0.4, 0.07) - 10 * bump(p, 0.8, 0.1);
    return { thigh, knee, ankle, toe: -26 * bump(p, 0.36, 0.06) };
  };
  const L = leg(t), R = leg(t + 0.5);
  return {
    rot: {
      hips: [8, -9 * Cc(t), 2.5 * S(2 * t)], spine: [5, 5 * Cc(t), 0], chest: [4, 9 * Cc(t), 0], neck: [-9, -3 * Cc(t), 0], head: [-4, -2 * Cc(t), 0],
      lThigh: [-L.thigh, 0, 2], lShin: [L.knee, 0, 0], lFoot: [L.ankle, 0, 0], lToe: [L.toe, 0, 0],
      rThigh: [-R.thigh, 0, -2], rShin: [R.knee, 0, 0], rFoot: [R.ankle, 0, 0], rToe: [R.toe, 0, 0],
      lUp: [38 * Cc(t) - 8, 0, 10], lLo: [-85 - 12 * Cc(t), 0, 0], lHand: [0, 0, 10],
      rUp: [-38 * Cc(t) - 8, 0, -10], rLo: [-85 + 12 * Cc(t), 0, 0], rHand: [0, 0, -10],
    },
    root: [0.015 * S(t), -0.04 + 0.05 * Math.abs(Cc(2 * t - 0.3)), 0],
  };
}
function idlePose(t, o = {}) {
  const look = o.look ?? 1;
  const br = S(t * 2) * 0.8;
  return {
    rot: {
      hips: [0, 2 * S(t), 1.2 * S(t)], spine: [1 + br * 0.4, 0, 0], chest: [br, -1.5 * S(t), -0.8 * S(t)], neck: [-1, 0, 0],
      head: [2 + 2 * S(t * 2 + 0.2), look * 18 * S(t), look * 2 * S(t * 2)],
      lUp: [-2, 0, 5 + br], lLo: [-10, 0, 0], lHand: [0, 0, 8], rUp: [-2, 0, -5 - br], rLo: [-12, 0, 0], rHand: [0, 0, -8],
      lThigh: [-1, 0, 2 + 1.2 * S(t)], lShin: [3 + 2 * Math.max(0, S(t)), 0, 0], lFoot: [-1, 0, 0],
      rThigh: [-1, 0, -2 + 1.2 * S(t)], rShin: [3 + 2 * Math.max(0, -S(t)), 0, 0], rFoot: [-1, 0, 0],
    },
    root: [0.012 * S(t), -0.003, 0],
  };
}
function sitPose(t) {
  const br = S(t * 2) * 0.8;
  return {
    rot: {
      hips: [0, 0, 0], spine: [6 + br * 0.5, 0, 0], chest: [6 + br, 3 * S(t), 0], neck: [-6, 0, 0], head: [-2 + 3 * S(t * 2), 15 * S(t), 0],
      lThigh: [-88, 0, 4], lShin: [88, 0, 0], lFoot: [-2, 0, 0], rThigh: [-88, 0, -4], rShin: [88, 0, 0], rFoot: [-2, 0, 0],
      lUp: [-28, 0, 6], lLo: [-62 + 6 * S(t), 0, 0], lHand: [0, 0, 10], rUp: [-30, 0, -6], rLo: [-66 - 8 * S(t + 0.3), 0, 0], rHand: [0, 0, -10],
    },
    root: [0, -0.46, -0.02],
  };
}
function ridePose(t) {
  const b = Math.abs(S(t * 2)) * 0.012;
  return {
    rot: {
      hips: [-4, 0, 0], spine: [4, 0, 0], chest: [3, 4 * S(t), 0], neck: [-3, 0, 0], head: [0, 12 * S(t), 0],
      lThigh: [-62, 0, 24], lShin: [72, 0, 0], lFoot: [-10, 0, 0], rThigh: [-62, 0, -24], rShin: [72, 0, 0], rFoot: [-10, 0, 0],
      lUp: [-32, 0, 8], lLo: [-55, 0, 0], rUp: [-32, 0, -8], rLo: [-55, 0, 0],
    },
    root: [0, b, 0],
  };
}
function merge(base, over) { const r = { ...base.rot }; for (const k in over) r[k] = over[k]; return { rot: r, root: base.root }; }

export const HUMAN_CLIPS = [
  { name: 'walk', frames: 24, fn: (t) => walkPose(t) },
  { name: 'run', frames: 20, fn: runPose },
  { name: 'idle', frames: 32, fn: (t) => idlePose(t) },
  { name: 'talk', frames: 32, fn: (t) => merge(idlePose(t, { look: 0.4 }), { rUp: [-16 + 6 * S(t * 2), 0, -8], rLo: [-48 + 16 * S(t * 3), 0, 0], rHand: [0, 0, -12], lUp: [-6, 0, 6], lLo: [-24, 0, 0], head: [3 + 4 * S(t * 4), 8 * S(t), 2 * S(t * 2)], neck: [-1 + 2 * S(t * 4 + 0.5), 0, 0] }) },
  { name: 'sit', frames: 32, fn: sitPose },
  { name: 'ride', frames: 16, fn: ridePose },
  { name: 'carry', frames: 24, fn: (t) => merge(walkPose(t, { stride: 0.85, lean: 4, arm: 0.8 }), { rUp: [-38, 0, -22], rLo: [-118, 0, 0], rHand: [0, 0, -15] }) },
  { name: 'pull', frames: 24, fn: (t) => merge(walkPose(t, { stride: 0.8, lean: 26, arm: 0 }), { lUp: [-22, 0, 14], lLo: [-95, 0, 0], rUp: [-30, 0, -10], rLo: [-105, 0, 0] }) },
  { name: 'push', frames: 24, fn: (t) => merge(walkPose(t, { stride: 0.8, lean: 12, arm: 0 }), { lUp: [-34, 0, 14], lLo: [-24, 0, 0], lHand: [0, 0, 20], rUp: [-34, 0, -14], rLo: [-24, 0, 0], rHand: [0, 0, -20] }) },
  { name: 'bearer', frames: 24, fn: (t) => merge(walkPose(t, { stride: 0.75, arm: 0 }), { lUp: [-25, 0, 18], lLo: [-110, 0, 0], rUp: [-20, 0, -8], rLo: [-25, 0, 0] }) },
  { name: 'pole', frames: 32, fn: (t) => { const p = 0.5 - 0.5 * Cc(t); return { rot: { hips: [8 + 10 * p, 0, 0], spine: [8 + 10 * p, 0, 0], chest: [6 + 8 * p, -10, 0], head: [-10 - 8 * p, 0, 0], lThigh: [-18 - 8 * p, 0, 4], lShin: [14 + 10 * p, 0, 0], rThigh: [16, 0, -4], rShin: [6, 0, 0], lUp: [-70 + 45 * p, 0, -6], lLo: [-40 + 25 * p, 0, 0], rUp: [-55 + 45 * p, 0, 8], rLo: [-50 + 30 * p, 0, 0] }, root: [0, -0.04 - 0.05 * p, 0] }; } },
  { name: 'scull', frames: 32, fn: (t) => ({ rot: { hips: [4, 12 * S(t), 0], spine: [6, 8 * S(t), 0], chest: [4, 8 * S(t), 0], head: [-4, -12 * S(t), 0], lThigh: [-12, 0, 6], lShin: [10, 0, 0], rThigh: [10, 0, -6], rShin: [6, 0, 0], lUp: [-55 - 12 * Cc(t), 0, 10], lLo: [-45, 0, 0], rUp: [-58 - 12 * Cc(t), 0, -10], rLo: [-40, 0, 0] }, root: [0.03 * S(t), -0.02, 0] }) },
  { name: 'wave', frames: 24, fn: (t) => merge(idlePose(t, { look: 0.3 }), { rUp: [-150, 0, -20], rLo: [-20 + 25 * S(t * 2), 0, 0], rHand: [0, 0, -10], lUp: [-75, 0, 10], lLo: [-15, 0, 0], head: [-10, 0, 0], chest: [-4, 8, 0] }) },
  { name: 'lean', frames: 32, fn: (t) => merge(idlePose(t, { look: 0.5 }), { spine: [10, 0, 0], chest: [10 + S(t * 2), 4 * S(t), 0], neck: [-12, 0, 0], lUp: [-60, 0, 10], lLo: [-55, 0, 0], rUp: [-58, 0, -10], rLo: [-60, 0, 0] }) },
];

// ============================================================================ face atlas (8 faces)
export function buildFaceAtlas() {
  const cw = 512, W = cw * 4, H = cw * 2; const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const k = cw / 256; // drawing scale (sizes below are authored for 256px cells)
  const rnd = mulberry32(77);
  x.fillStyle = '#e6c6a8'; x.fillRect(0, 0, W, H);
  // fine skin grain everywhere
  const id = x.getImageData(0, 0, W, H); const d = id.data;
  for (let i = 0; i < W * H; i++) { const n = (rnd() - 0.5) * 7; d[i * 4] += n; d[i * 4 + 1] += n * 0.9; d[i * 4 + 2] += n * 0.8; }
  x.putImageData(id, 0, 0);
  const faces = [
    { sex: 'm', age: 'y' }, { sex: 'm', age: 'm', beard: 'mustache' }, { sex: 'm', age: 'm', beard: 'full' }, { sex: 'm', age: 'o', beard: 'gray' },
    { sex: 'f', age: 'y' }, { sex: 'f', age: 'm' }, { sex: 'm', age: 'c' }, { sex: 'm', age: 'y', beard: 'stubble' },
  ];
  faces.forEach((f, i) => {
    const ox = (i % 4) * cw, oy = Math.floor(i / 4) * cw;
    // uv mapping: u = 0.5 + X/0.17, v = 0.5 + (Y + 0.01)/0.25 (X, Y in head-local meters, before the 1.05 head scale)
    const P = (X, Y) => [ox + (0.5 + X / 0.17) * cw, oy + (1 - (0.5 + (Y + 0.01) / 0.25)) * cw];
    const rg = (X, Y, r, col0, col1, sy = 1) => { const [px, py] = P(X, Y); x.save(); x.translate(px, py); x.scale(1, sy); const g = x.createRadialGradient(0, 0, 0, 0, 0, r * k); g.addColorStop(0, col0); g.addColorStop(1, col1); x.fillStyle = g; x.beginPath(); x.arc(0, 0, r * k, 0, 7); x.fill(); x.restore(); };
    x.save(); x.beginPath(); x.rect(ox, oy, cw, cw); x.clip();
    // --- soft modelling: sockets, nose sides, cheeks, under-lip, jaw, temples
    for (const s of [1, -1]) {
      rg(s * 0.031, 0.016, 26, 'rgba(120,70,50,0.24)', 'rgba(120,70,50,0)', 0.7);
      rg(s * 0.011, -0.02, 13, 'rgba(120,68,50,0.18)', 'rgba(120,68,50,0)', 1.6);
      rg(s * 0.046, -0.028, 30, f.sex === 'f' ? 'rgba(225,115,105,0.18)' : 'rgba(205,115,95,0.06)', 'rgba(200,110,90,0)');
      rg(s * 0.06, 0.03, 22, 'rgba(110,70,50,0.12)', 'rgba(110,70,50,0)');
      rg(s * 0.055, -0.07, 30, 'rgba(100,60,45,0.12)', 'rgba(100,60,45,0)');
    }
    rg(0, 0.0, 10, 'rgba(255,235,215,0.22)', 'rgba(255,235,215,0)', 2.2); // nose bridge highlight
    rg(0, 0.055, 26, 'rgba(255,235,215,0.12)', 'rgba(255,235,215,0)', 0.6); // forehead
    rg(0, -0.078, 16, 'rgba(110,60,45,0.15)', 'rgba(110,60,45,0)', 0.5); // under lower lip
    rg(0, -0.092, 18, 'rgba(255,230,210,0.12)', 'rgba(255,230,210,0)'); // chin highlight
    if (f.age === 'o' || f.age === 'm') {
      x.strokeStyle = f.age === 'o' ? 'rgba(110,70,55,0.38)' : 'rgba(110,70,55,0.18)'; x.lineWidth = 1.1 * k;
      for (const s of [1, -1]) { const [a, b] = P(s * 0.02, -0.03), [c2, d2] = P(s * 0.036, -0.062); x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + s * 5 * k, (b + d2) / 2, c2, d2); x.stroke(); }
      if (f.age === 'o') { for (let q = 0; q < 3; q++) { const [a, b] = P(-0.028, 0.05 + q * 0.007), [c2] = P(0.028, 0); x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo((a + c2) / 2, b - 2 * k, c2, b); x.stroke(); } for (const s of [1, -1]) for (let q = 0; q < 3; q++) { const [a, b] = P(s * 0.05, 0.012 - q * 0.005); x.beginPath(); x.moveTo(a, b); x.lineTo(a + s * 7 * k, b + (q - 1) * 2 * k); x.stroke(); } }
    }
    // --- eyes: almond shape, epicanthic inner corner, dark iris, catch-light, lash line, crease
    for (const s of [1, -1]) {
      const [ex, ey] = P(s * 0.031, 0.012); const ew = (f.age === 'c' ? 15 : 17) * k, eh = (f.sex === 'f' ? 5.4 : 4.8) * k;
      const inner = [ex - s * ew, ey + 0.5 * k], outer = [ex + s * ew, ey - 1.2 * k];
      const eye = () => { x.beginPath(); x.moveTo(inner[0], inner[1]); x.bezierCurveTo(ex - s * ew * 0.4, ey - eh * 1.35, ex + s * ew * 0.5, ey - eh * 1.3, outer[0], outer[1]); x.bezierCurveTo(ex + s * ew * 0.4, ey + eh * 0.95, ex - s * ew * 0.45, ey + eh * 1.0, inner[0], inner[1]); x.closePath(); };
      x.save(); eye(); x.clip();
      x.fillStyle = '#ece3d8'; x.fillRect(ex - ew * 1.2, ey - eh * 2, ew * 2.4, eh * 4);
      const ig = x.createRadialGradient(ex + s * 0.5 * k, ey, 0, ex + s * 0.5 * k, ey, eh * 1.15); ig.addColorStop(0, '#120b07'); ig.addColorStop(0.45, '#2a1a10'); ig.addColorStop(0.85, '#3d2817'); ig.addColorStop(1, '#1a110b');
      x.fillStyle = ig; x.beginPath(); x.arc(ex + s * 0.5 * k, ey + 0.3 * k, eh * 1.15, 0, 7); x.fill();
      x.fillStyle = 'rgba(40,25,18,0.35)'; x.fillRect(ex - ew * 1.2, ey - eh * 1.6, ew * 2.4, eh * 0.75); // lid shadow on the eyeball
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.arc(ex + s * 0.5 * k - 1.8 * k, ey - 1.4 * k, 1.1 * k, 0, 7); x.fill();
      x.restore();
      x.strokeStyle = '#140d09'; x.lineWidth = (f.sex === 'f' ? 2.4 : 2.0) * k; x.lineCap = 'round';
      x.beginPath(); x.moveTo(inner[0], inner[1]); x.bezierCurveTo(ex - s * ew * 0.4, ey - eh * 1.35, ex + s * ew * 0.5, ey - eh * 1.3, outer[0] + s * 1.5 * k, outer[1] - 0.6 * k); x.stroke();
      x.strokeStyle = 'rgba(90,55,40,0.45)'; x.lineWidth = 0.9 * k; x.beginPath(); x.moveTo(inner[0] + s * 3 * k, inner[1] + 1.5 * k); x.bezierCurveTo(ex - s * ew * 0.4, ey + eh * 1.05, ex + s * ew * 0.45, ey + eh * 0.95, outer[0], outer[1] + 0.5 * k); x.stroke();
      if (f.sex === 'f' || i === 0) { x.strokeStyle = 'rgba(100,60,45,0.3)'; x.lineWidth = 0.9 * k; x.beginPath(); x.moveTo(ex - s * ew * 0.3, ey - eh * 1.75); x.quadraticCurveTo(ex + s * ew * 0.2, ey - eh * 2.1, outer[0], outer[1] - eh * 0.7); x.stroke(); }
      // brows: individual hair strokes along the arch
      const [bx, by] = P(s * 0.032, 0.035); const browCol = f.age === 'o' ? [150, 145, 138] : [26, 19, 14];
      const nb = f.sex === 'f' ? 26 : 40;
      for (let q = 0; q < nb; q++) {
        const t = q / (nb - 1); const px = bx + s * (-14 + 30 * t) * k; const arch = f.sex === 'f' ? -5 * Math.sin(t * Math.PI) : -3.5 * Math.sin(t * Math.PI * 0.9);
        const py = by + (arch + 2 * (1 - t)) * k; const thick = f.sex === 'f' ? 1.4 : f.age === 'c' ? 2 : 2.8 - t * 1.2;
        x.strokeStyle = `rgba(${browCol[0]},${browCol[1]},${browCol[2]},${0.55 + rnd() * 0.35})`; x.lineWidth = 0.9 * k;
        x.beginPath(); x.moveTo(px, py + thick * k * (rnd() - 0.5)); x.lineTo(px + s * (3 + rnd() * 2) * k, py - (1 + rnd()) * k + thick * k * (rnd() - 0.5)); x.stroke();
      }
    }
    // --- nose: alar shading and nostrils
    { const [nx, ny] = P(0, -0.037); x.fillStyle = 'rgba(105,55,42,0.5)'; for (const s of [1, -1]) { x.beginPath(); x.ellipse(nx + s * 5.2 * k, ny + 1 * k, 2.4 * k, 1.4 * k, s * 0.4, 0, 7); x.fill(); }
      x.strokeStyle = 'rgba(120,70,52,0.3)'; x.lineWidth = 1 * k; for (const s of [1, -1]) { x.beginPath(); x.arc(nx + s * 6.5 * k, ny - 1 * k, 4 * k, s > 0 ? -1.2 : Math.PI + 0.2, s > 0 ? 0.6 : Math.PI + 2.0); x.stroke(); } }
    // --- mouth: philtrum, gradient lips, corners
    { const [mx, my] = P(0, -0.061); const mw = (f.sex === 'f' ? 9.5 : 12) * k;
      rg(0, -0.05, 5, 'rgba(110,60,45,0.18)', 'rgba(110,60,45,0)', 2.2);
      const lip = f.sex === 'f' ? ['#b4473f', '#8e2f2a'] : f.age === 'o' ? ['#a87266', '#8a5a50'] : ['#b07163', '#8e5548'];
      let g = x.createLinearGradient(0, my - 5 * k, 0, my); g.addColorStop(0, lip[0]); g.addColorStop(1, lip[1]);
      x.fillStyle = g; x.beginPath(); x.moveTo(mx - mw, my); x.bezierCurveTo(mx - mw * 0.5, my - 4.5 * k, mx - 2 * k, my - 4 * k, mx, my - 2.6 * k); x.bezierCurveTo(mx + 2 * k, my - 4 * k, mx + mw * 0.5, my - 4.5 * k, mx + mw, my); x.closePath(); x.fill();
      g = x.createLinearGradient(0, my, 0, my + 6 * k); g.addColorStop(0, lip[1]); g.addColorStop(1, lip[0]);
      x.fillStyle = g; x.beginPath(); x.moveTo(mx - mw, my); x.quadraticCurveTo(mx, my + (f.sex === 'f' ? 7 : 6) * k, mx + mw, my); x.closePath(); x.fill();
      x.fillStyle = 'rgba(255,220,210,0.25)'; x.beginPath(); x.ellipse(mx, my + 3 * k, mw * 0.35, 1.2 * k, 0, 0, 7); x.fill();
      x.strokeStyle = 'rgba(70,30,25,0.75)'; x.lineWidth = 1.2 * k; x.beginPath(); x.moveTo(mx - mw, my); x.quadraticCurveTo(mx, my + 1.2 * k, mx + mw, my); x.stroke(); }
    // --- facial hair drawn hair by hair
    const hairStroke = (X0, Y0, ang, len, col) => { const [px, py] = P(X0, Y0); x.strokeStyle = col; x.lineWidth = 0.9 * k; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(ang) * len * 0.5 * k + (rnd() - 0.5) * 2 * k, py + Math.sin(ang) * len * 0.5 * k, px + Math.cos(ang) * len * k, py + Math.sin(ang) * len * k); x.stroke(); };
    const bc = f.beard === 'gray' ? () => `rgba(${200 + rnd() * 30 | 0},${196 + rnd() * 28 | 0},${186 + rnd() * 25 | 0},0.9)` : () => `rgba(${18 + rnd() * 20 | 0},${13 + rnd() * 14 | 0},${10 + rnd() * 10 | 0},0.85)`;
    if (f.beard === 'mustache' || f.beard === 'full' || f.beard === 'gray') {
      for (const s of [1, -1]) for (let q = 0; q < 70; q++) { const t = rnd(); hairStroke(s * (0.003 + t * 0.016), -0.049 - t * 0.003 + (rnd() - 0.5) * 0.003, Math.PI / 2 - s * (0.9 - t * 0.5), 6 + rnd() * 5, bc()); }
      if (f.beard === 'mustache') for (let q = 0; q < 80; q++) hairStroke((rnd() - 0.5) * 0.012, -0.08 - rnd() * 0.006, Math.PI / 2 + (rnd() - 0.5) * 0.3, 8 + rnd() * 10, bc());
      else for (let q = 0; q < 520; q++) { const a = rnd() * Math.PI, r = 0.03 + rnd() * 0.04; const X0 = Math.cos(a) * r * 1.05, Y0 = -0.058 - Math.sin(a) * r * 0.9; if (Math.abs(X0) < 0.013 && Y0 > -0.07) continue; hairStroke(X0, Y0, Math.PI / 2 + X0 * -6, 10 + rnd() * 16, bc()); }
    }
    if (f.beard === 'stubble') { for (let q = 0; q < 1600; q++) { const a = rnd() * Math.PI, r = 0.02 + rnd() * 0.065; const [px, py] = P(Math.cos(a) * r * 0.95, -0.05 - Math.sin(a) * r * 0.72); x.fillStyle = 'rgba(40,30,25,0.16)'; x.fillRect(px, py, 1.1 * k, 1.1 * k); } }
    if (f.sex === 'f') { const [hx, hy] = P(0, 0.058); x.fillStyle = '#c0392b'; x.beginPath(); x.moveTo(hx, hy - 4 * k); x.quadraticCurveTo(hx + 3 * k, hy, hx, hy + 4 * k); x.quadraticCurveTo(hx - 3 * k, hy, hx, hy - 4 * k); x.fill(); } // 花钿
    x.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// ============================================================================ material
export function makeHumanMaterial(bake, faceTex, uTime) {
  const U = { uBones: { value: bake.tex }, uTime };
  const mat = new THREE.MeshStandardMaterial({ map: faceTex, vertexColors: true, roughness: 0.85, metalness: 0 });
  skinPatch(mat, U, {
    extraPars: `attribute float aMat; attribute vec3 iCol1; attribute vec3 iCol2; attribute vec3 iCol3; attribute vec4 iMisc; varying float vMat; varying float vFace;`,
    afterColor: `
      vMat = aMat; vFace = iMisc.x;
      vec3 skinC = vec3(0.6, 0.41, 0.29) * iMisc.y;
      if (aMat < 0.5) vColor.rgb = skinC;
      else if (aMat < 1.5) vColor.rgb = iCol1;
      else if (aMat < 2.5) vColor.rgb = iCol2;
      else if (aMat < 3.5) vColor.rgb = iCol3;
      else if (aMat < 4.5) vColor.rgb = vec3(0.016, 0.015, 0.016);
      else if (aMat < 5.5) vColor.rgb = vec3(0.42, 0.33, 0.18) * (0.9 + 0.2 * iMisc.z);
      else if (aMat < 6.5) vColor.rgb = vec3(0.028, 0.025, 0.024);
      else if (aMat < 7.5) vColor.rgb = skinC;
      else if (aMat < 8.5) vColor.rgb = vec3(0.75, 0.52, 0.2);
      else vColor.rgb = vec3(0.72, 0.69, 0.62);`,
    fragPars: `varying float vMat; varying float vFace; float gMetal;`,
    fragMap: `
      #ifdef USE_MAP
      if (vMat > 6.5 && vMat < 7.5) {
        float cell = floor(vFace + 0.5); float col = mod(cell, 4.0); float row = floor(cell / 4.0);
        vec2 fuv = vec2((col + clamp(vMapUv.x, 0.0, 1.0)) * 0.25, 1.0 - (row + 1.0) * 0.5 + clamp(vMapUv.y, 0.0, 1.0) * 0.5);
        diffuseColor.rgb *= texture2D(map, fuv).rgb / vec3(0.79, 0.565, 0.39);
      } else if (vMat > 0.5 && vMat < 3.5) {
        vec2 wv = vMapUv * vec2(260.0, 150.0);
        float weave = 0.5 + 0.25 * sin(wv.x) * sin(wv.y) + 0.25 * sin(wv.x * 0.37 + wv.y * 0.11);
        float slub = fract(sin(dot(floor(vMapUv * vec2(90.0, 60.0)), vec2(12.9898, 78.233))) * 43758.5453);
        diffuseColor.rgb *= 0.9 + 0.08 * weave + 0.05 * (slub - 0.5);
      } else if (vMat > 3.5 && vMat < 4.5) {
        float strand = sin(vMapUv.x * 900.0 + sin(vMapUv.y * 40.0) * 3.0) * 0.5 + 0.5;
        diffuseColor.rgb *= 0.75 + 0.5 * strand;
      } else if (vMat > 4.5 && vMat < 5.5) {
        vec2 sv = vMapUv * vec2(120.0, 60.0);
        diffuseColor.rgb *= 0.85 + 0.25 * abs(sin(sv.x + sin(sv.y) * 0.6));
      }
      #endif`,
    fragLights: `
      {
        vec3 Vv = normalize(vViewPosition); float ndv = clamp(dot(normal, Vv), 0.0, 1.0);
        if (vMat < 0.5 || (vMat > 6.5 && vMat < 7.5)) {
          // skin: light bleeding through thin flesh (warm), softer terminator
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.1, 0.04, 0.025) * (0.6 + 0.4 * (1.0 - ndv));
        } else if (vMat > 0.5 && vMat < 3.5) {
          // woven cloth: soft sheen at grazing angles
          float rim = pow(1.0 - ndv, 3.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * 0.35;
        } else if (vMat > 3.5 && vMat < 4.5) {
          float st = sin(vMapUv.x * 900.0 + sin(vMapUv.y * 40.0) * 3.0) * 0.5 + 0.5;
          reflectedLight.indirectSpecular += vec3(0.06, 0.055, 0.05) * pow(1.0 - ndv, 2.0) * (0.4 + 0.6 * st);
        }
      }`,
    fragRough: `
      float roughnessFactor = 0.9; gMetal = 0.0;
      if (vMat < 0.5 || (vMat > 6.5 && vMat < 7.5)) roughnessFactor = 0.5;
      else if (vMat > 3.5 && vMat < 4.5) roughnessFactor = 0.38;
      else if (vMat > 4.5 && vMat < 5.5) roughnessFactor = 0.85;
      else if (vMat > 5.5 && vMat < 6.5) roughnessFactor = 0.6;
      else if (vMat > 7.5 && vMat < 8.5) { roughnessFactor = 0.3; gMetal = 1.0; }`,
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  skinPatch(depth, U, {});
  mat.userData.depth = depth;
  return mat;
}

let _lib = null;
export function humanLibrary(Q, uTime) {
  if (_lib) return _lib;
  const bake = bakeRig(HUMAN_RIG, HUMAN_CLIPS);
  const faceTex = buildFaceAtlas();
  const material = makeHumanMaterial(bake, faceTex, uTime);
  const geoms = {};
  for (const t of HUMAN_TYPES) geoms[t] = [0, 1, 2].map((q) => buildHuman(t, Q >= 1 ? q : Math.max(1, q), 7 + HUMAN_TYPES.indexOf(t)));
  _lib = { bake, faceTex, material, geoms, clips: bake.clips };
  return _lib;
}
