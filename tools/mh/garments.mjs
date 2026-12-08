// Song-dynasty garments fitted to a MakeHuman body: shells offset from the body surface (smoothed like cloth),
// lofted skirts / wide sleeves stitched to shell openings, ribbons for collars, belts, straps; caps, hats and hair.
import * as THREE from '../../lib/three.module.js';
import { OUR_INDEX as B } from './body.mjs';

const M = { skin: 0, c1: 1, c2: 2, c3: 3, hair: 4, straw: 5, gauze: 6, cord: 9, sole: 10, inner: 11 };
const V3 = THREE.Vector3;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
export const OUTFITS = {};

// ---------------------------------------------------------------- context: joints, vertex classes, arm parameter
function context(body, src, lod) {
  const J = Object.fromEntries(body.rig.map(([n, , p]) => [n, new V3(...p)]));
  const n = src.P.length / 3; const used = new Uint8Array(n); for (const f of src.F) for (const v of f.v) used[v] = 1;
  const G = { torso: [B.hips, B.spine, B.chest, B.neck, B.lClav, B.rClav], head: [B.head], armL: [B.lUp, B.lLo, B.lHand], armR: [B.rUp, B.rLo, B.rHand], legL: [B.lThigh, B.lShin, B.lFoot, B.lToe], legR: [B.rThigh, B.rShin, B.rFoot, B.rToe] };
  const names = Object.keys(G); const cls = new Uint8Array(n); const armT = new Float32Array(n).fill(-1);
  const wOf = (v, list) => src.W[v].reduce((a, [b, w]) => a + (list.includes(b) ? w : 0), 0);
  const p = new V3();
  const segT = (q, S, E, R) => {
    const se = E.clone().sub(S), er = R.clone().sub(E);
    const a = Math.min(1, Math.max(0, q.clone().sub(S).dot(se) / se.lengthSq())); const da = q.distanceTo(S.clone().addScaledVector(se, a));
    const bU = q.clone().sub(E).dot(er) / er.lengthSq(); const b = Math.max(0, bU); const db = q.distanceTo(E.clone().addScaledVector(er, Math.min(1, b)));
    return da < db ? a * 0.5 : 0.5 + b * 0.5;
  };
  for (let v = 0; v < n; v++) {
    if (!used[v]) continue; let best = 0, bw = -1;
    names.forEach((k, i) => { const w = wOf(v, G[k]); if (w > bw) { bw = w; best = i; } }); cls[v] = best;
    p.fromArray(src.P, v * 3);
    if (best === 2) armT[v] = segT(p, J.lUp, J.lLo, J.lHand); else if (best === 3) armT[v] = segT(p, J.rUp, J.rLo, J.rHand);
  }
  // head landmarks
  let yTop = -1, zMin = 9, zMax = -9, xMax = 0;
  for (let v = 0; v < n; v++) if (used[v] && cls[v] === 1) { yTop = Math.max(yTop, src.P[v * 3 + 1]); }
  for (let v = 0; v < n; v++) if (used[v] && cls[v] === 1 && src.P[v * 3 + 1] > yTop - 0.09) { zMin = Math.min(zMin, src.P[v * 3 + 2]); zMax = Math.max(zMax, src.P[v * 3 + 2]); xMax = Math.max(xMax, Math.abs(src.P[v * 3])); }
  const eyeY = body.J['eye.L'].head[1], eyeZ = body.J['eye.L'].head[2];
  const head = { yTop, zc: (zMin + zMax) / 2, zFront: zMax, zBack: zMin, halfW: xMax, eyeY, eyeZ, cy: yTop - 0.1 };
  return { body, src, lod, J, n, used, cls, armT, head, P: src.P, N: src.N, W: src.W, iters: src.dense ? 14 : 4, margin: src.dense ? 2 : 1, segs: [44, 24, 12][lod] };
}
const CLS = ['torso', 'head', 'armL', 'armR', 'legL', 'legR'];
const pos = (c, v) => new V3(c.P[v * 3], c.P[v * 3 + 1], c.P[v * 3 + 2]);
const nor = (c, v) => new V3(c.N[v * 3], c.N[v * 3 + 1], c.N[v * 3 + 2]);
const isArm = (c, v) => c.cls[v] === 2 || c.cls[v] === 3;
const isLeg = (c, v) => c.cls[v] === 4 || c.cls[v] === 5;
const isHead = (c, v) => c.cls[v] === 1;
function mixW(list) { const m = new Map(); for (const [w, k] of list) for (const [b, x] of w) m.set(b, (m.get(b) || 0) + x * k); const a = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = a.reduce((q, x) => q + x[1], 0) || 1; return a.map(([b, x]) => [b, x / s]); }
const wOne = (b) => [[b, 1]];

// ---------------------------------------------------------------- surfaces for ribbon projection
class Surface {
  constructor() { this.T = []; }
  add(a, b, c, wa, wb, wc, tag = '') { this.T.push({ t: new THREE.Triangle(a.clone(), b.clone(), c.clone()), w: [wa, wb, wc], tag }); }
  ray(o, d, tags = null) {
    const r = new THREE.Ray(o, d); const hit = new V3(); let best = null, bd = 1e9;
    for (const T of this.T) { if (tags && !tags.includes(T.tag)) continue; const h = r.intersectTriangle(T.t.a, T.t.b, T.t.c, false, hit); if (h) { const dd = h.distanceTo(o); if (dd < bd) { bd = dd; best = h.clone(); } } }
    return best;
  }
  closest(q, tags = null) {
    let best = null, bd = 1e9; const tmp = new V3();
    for (const T of this.T) { if (tags && !tags.includes(T.tag)) continue; T.t.closestPointToPoint(q, tmp); const d = tmp.distanceToSquared(q); if (d < bd) { bd = d; best = { p: tmp.clone(), T }; } }
    if (!best) return null;
    const bc = new V3(); best.T.t.getBarycoord(best.p, bc); const n = new V3(); best.T.t.getNormal(n);
    return { p: best.p, n, w: mixW([[best.T.w[0], bc.x], [best.T.w[1], bc.y], [best.T.w[2], bc.z]]) };
  }
}

// ---------------------------------------------------------------- shell: offset copy of a body region, smoothed like cloth
function shell(c, { pred, ease, minEase = ease, iters = c.iters, lam = 0.5, mat = M.c1, keepCov = true }) {
  const faces = []; c.src.F.forEach((f, fi) => { if (f.v.every(pred)) faces.push(fi); });
  const nb = new Map(); const ec = new Map(); const ek = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (const fi of faces) { const v = c.src.F[fi].v; for (let k = 0; k < v.length; k++) { const a = v[k], b = v[(k + 1) % v.length]; ec.set(ek(a, b), (ec.get(ek(a, b)) || 0) + 1); if (!nb.has(a)) nb.set(a, new Set()); if (!nb.has(b)) nb.set(b, new Set()); nb.get(a).add(b); nb.get(b).add(a); } }
  const bnd = new Set(); const bnb = new Map();
  for (const [k, cnt] of ec) if (cnt === 1) { const a = Math.floor(k / 1e6), b = k % 1e6; bnd.add(a); bnd.add(b); if (!bnb.has(a)) bnb.set(a, []); if (!bnb.has(b)) bnb.set(b, []); bnb.get(a).push(b); bnb.get(b).push(a); }
  const P = new Map(), P0 = new Map(), N0 = new Map(), ME = new Map();
  for (const v of nb.keys()) { const p0 = pos(c, v), n0 = nor(c, v); const e = typeof ease === 'function' ? ease(v, p0) : ease; P0.set(v, p0); N0.set(v, n0); P.set(v, p0.clone().addScaledVector(n0, e)); ME.set(v, typeof minEase === 'function' ? minEase(v, p0) : Math.min(e, minEase)); }
  // Taubin (lambda/mu) smoothing: removes body detail without shrinking openings up the limbs or the skull
  for (let it = 0; it < iters * 2; it++) {
    const nx = new Map(); const k = it % 2 === 0 ? lam : -(lam + 0.04);
    for (const [v, p] of P) {
      const list = bnd.has(v) ? (bnb.get(v) || []) : [...nb.get(v)]; if (!list.length) { nx.set(v, p.clone()); continue; }
      const avg = new V3(); for (const u of list) avg.add(P.get(u)); avg.multiplyScalar(1 / list.length);
      const q = p.clone().lerp(avg, k);
      const d = q.clone().sub(P0.get(v)).dot(N0.get(v)); const m = ME.get(v); if (d < m) q.addScaledVector(N0.get(v), m - d);
      nx.set(v, q);
    }
    for (const [v, q] of nx) P.set(v, q);
  }
  // topological distance from the opening, for culling the skin underneath
  const dist = new Map(); let front = [...bnd]; for (const v of front) dist.set(v, 0);
  for (let d = 1; front.length && d <= 3; d++) { const nf = []; for (const v of front) for (const u of nb.get(v)) if (!dist.has(u)) { dist.set(u, d); nf.push(u); } front = nf; }
  const covered = new Set(); if (keepCov) for (const v of nb.keys()) if ((dist.get(v) ?? 99) >= c.margin) covered.add(v);
  // boundary loops
  const loops = []; const seen = new Set();
  for (const s of bnd) { if (seen.has(s)) continue; const loop = [s]; seen.add(s); let prev = -1, cur = s;
    for (;;) { const nxt = (bnb.get(cur) || []).find((u) => u !== prev && !seen.has(u)); if (nxt == null) break; loop.push(nxt); seen.add(nxt); prev = cur; cur = nxt; }
    if (loop.length > 3) loops.push(loop); }
  return { faces, P, covered, loops, mat, c, hidden: null };
}
function emitShell(out, surf, S, hideBy = []) {
  const { c } = S; const map = new Map();
  for (const fi of S.faces) {
    const f = c.src.F[fi];
    if (hideBy.length && f.v.every((v) => hideBy.some((H) => H.covered.has(v)))) continue;
    const cen = new V3(); for (const v of f.v) cen.add(S.P.get(v)); cen.multiplyScalar(1 / f.v.length);
    const m = typeof S.mat === 'function' ? S.mat(cen, f) : S.mat;
    const ids = f.v.map((v, k) => { const t = f.t[k]; const key = `${v}|${t}|${m}`; if (!map.has(key)) map.set(key, out.vert(S.P.get(v).toArray(), [c.src.UV[t * 2], c.src.UV[t * 2 + 1]], c.W[v], m)); return map.get(key); });
    for (let k = 1; k + 1 < ids.length; k++) {
      out.tri(ids[0], ids[k], ids[k + 1]);
      if (surf) { const cnt = [0, 0, 0, 0, 0, 0]; for (const v of f.v) cnt[c.cls[v]]++; const tag = CLS[cnt.indexOf(Math.max(...cnt))]; surf.add(S.P.get(f.v[0]), S.P.get(f.v[k]), S.P.get(f.v[k + 1]), c.W[f.v[0]], c.W[f.v[k]], c.W[f.v[k + 1]], tag); }
    }
  }
}
// pick the opening loop whose centroid best matches a predicate score
function pickLoop(S, score) { let best = null, bs = -1e9; for (const L of S.loops) { const cen = new V3(); for (const v of L) cen.add(S.P.get(v)); cen.multiplyScalar(1 / L.length); const s = score(cen, L); if (s > bs) { bs = s; best = L; } } return best; }

// ---------------------------------------------------------------- lofts and stitching
function frameAngle(p, cen, u, w) { const d = p.clone().sub(cen); return Math.atan2(d.dot(w), d.dot(u)); }
// rings: [{ pts: V3[], w: weights[] }] all with the same count, closed; returns vertex id grid
function loft(out, surf, rings, { mat, uvScale = 1, outward, tag = '' }) {
  const S = rings[0].pts.length; const ids = [];
  let vacc = 0;
  for (let j = 0; j < rings.length; j++) {
    if (j > 0) { let d = 0; for (let i = 0; i < S; i++) d += rings[j].pts[i].distanceTo(rings[j - 1].pts[i]); vacc += d / S; }
    const row = [];
    for (let i = 0; i <= S; i++) { const k = i % S; const id = out.vert(rings[j].pts[k].toArray(), [i / S * uvScale, vacc * 0.7], rings[j].w[k], typeof mat === 'function' ? mat(j, k) : mat); if (rings[j].dr) out.droop(id, rings[j].dr[k]); row.push(id); }
    ids.push(row);
  }
  // orientation from the first quad
  const a = rings[0].pts[0], b = rings[0].pts[1 % S], d = rings[Math.min(1, rings.length - 1)].pts[0];
  const fn = b.clone().sub(a).cross(d.clone().sub(a)); const flip = outward ? fn.dot(outward(a)) < 0 : false;
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < S; i++) {
    const q0 = ids[j][i], q1 = ids[j][i + 1], q2 = ids[j + 1][i + 1], q3 = ids[j + 1][i];
    if (flip) { out.tri(q0, q2, q1); out.tri(q0, q3, q2); } else { out.tri(q0, q1, q2); out.tri(q0, q2, q3); }
    if (surf) { const A = rings[j].pts[i], Bp = rings[j].pts[(i + 1) % S], C = rings[j + 1].pts[(i + 1) % S], D = rings[j + 1].pts[i]; surf.add(A, Bp, C, rings[j].w[i], rings[j].w[(i + 1) % S], rings[j + 1].w[(i + 1) % S], tag); surf.add(A, C, D, rings[j].w[i], rings[j + 1].w[(i + 1) % S], rings[j + 1].w[i], tag); }
  }
  return ids;
}
// zipper-stitch an irregular opening loop to the first ring of a loft (ring point i sits at angle 2*pi*i/S in frame u,w)
function stitch(out, S, loop, ring, cen, u, w, mat, outward) {
  let L = loop.map((v) => ({ p: S.P.get(v), w: S.c.W[v], a: frameAngle(S.P.get(v), cen, u, w) }));
  let turn = 0; for (let i = 0; i < L.length; i++) { let d = L[(i + 1) % L.length].a - L[i].a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; turn += d; }
  if (turn < 0) L.reverse();
  const norm = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let s0 = 0; for (let i = 1; i < L.length; i++) if (norm(L[i].a) < norm(L[s0].a)) s0 = i;
  L = [...L.slice(s0), ...L.slice(0, s0)];
  const ang = [norm(L[0].a)];
  for (let i = 1; i < L.length; i++) { let d = L[i].a - L[i - 1].a; if (d < -Math.PI) d += 2 * Math.PI; if (d > Math.PI) d -= 2 * Math.PI; ang.push(ang[i - 1] + Math.max(d, 1e-6)); }
  ang.push(ang[0] + 2 * Math.PI);
  const lid = L.map((q) => out.vert(q.p.toArray(), [0, 0], q.w, mat)); lid.push(lid[0]);
  const Sg = ring.pts.length; const step = 2 * Math.PI / Sg;
  let j0 = Math.ceil(ang[0] / step - 1e-9); // first ring index at/after the loop start
  const rid = [], rang = [];
  for (let k = -1; k < Sg; k++) { const jj = (((j0 + k) % Sg) + Sg) % Sg; rid.push(out.vert(ring.pts[jj].toArray(), [0, 0], ring.w[jj], mat)); rang.push((j0 + k) * step); }
  rid.push(rid[0]); rang.push(rang[0] + 2 * Math.PI);
  const nL = L.length, nR = Sg; let i = 0, j = 0; const tris = [];
  while (i < nL || j < nR) {
    if (j >= nR || (i < nL && ang[i + 1] <= rang[j + 1])) { tris.push([lid[i], rid[j], lid[i + 1]]); i++; }
    else { tris.push([lid[i], rid[j], rid[j + 1]]); j++; }
  }
  for (const [a, b, c2] of tris) {
    const pa = new V3().fromArray(out.P, a * 3), pb = new V3().fromArray(out.P, b * 3), pc = new V3().fromArray(out.P, c2 * 3);
    const fn = pb.clone().sub(pa).cross(pc.clone().sub(pa)); if (fn.dot(outward(pa)) < 0) out.tri(a, c2, b); else out.tri(a, b, c2);
  }
}

// convex hull radii of a horizontal body slab, sampled at S angles around cen (frame u = +x, w = +z ... angle 0 = +x)
function hull2(pts) { pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } up.pop(); lo.pop(); return lo.concat(up); }
function slabRadii(c, y, h, S, filt, cx = 0, cz = null) {
  const pts = []; for (let v = 0; v < c.n; v++) { if (!c.used[v]) continue; const py = c.P[v * 3 + 1]; if (Math.abs(py - y) > h || !filt(v)) continue; pts.push([c.P[v * 3], c.P[v * 3 + 2]]); }
  if (pts.length < 3) return null;
  const H = hull2(pts); if (cz == null) { cz = 0; for (const p of H) cz += p[1]; cz /= H.length; }
  const r = []; for (let i = 0; i < S; i++) { const a = 2 * Math.PI * i / S; const dx = Math.cos(a), dz = Math.sin(a); let best = 0;
    for (let k = 0; k < H.length; k++) { const p = H[k], q = H[(k + 1) % H.length]; // ray-segment intersection
      const ex = q[0] - p[0], ez = q[1] - p[1]; const den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue; const ox = p[0] - cx, oz = p[1] - cz;
      const t = (ox * ez - oz * ex) / den, s = (ox * dz - oz * dx) / den; if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.max(best, t); }
    r.push(best || 0.1); }
  return { r, cx, cz };
}

// ellipsoid / bun / lump
function blob(out, surf, cen, rad, mat, w, segs = 14, rings = 8, squashBottom = 0) {
  const R = []; for (let j = 0; j <= rings; j++) { const th = Math.PI * j / rings; const pts = [], ww = []; for (let i = 0; i < segs; i++) { const ph = 2 * Math.PI * i / segs; let y = Math.cos(th); if (y < 0) y *= 1 - squashBottom; pts.push(new V3(cen.x + Math.sin(th) * Math.cos(ph) * rad.x, cen.y + y * rad.y, cen.z + Math.sin(th) * Math.sin(ph) * rad.z)); ww.push(w); } R.push({ pts, w: ww }); }
  loft(out, surf, R, { mat, outward: (p) => p.clone().sub(cen) });
}
// ribbon along projected curve points on a surface
function ribbon(out, surf, ctrl, { width = 0.03, lift = 0.004, mat = M.c2, samples = 40, closed = false, twistUp = null, wOverride = null, hang = false, tags = null }) {
  if (!hang && surf) ctrl = ctrl.map((q) => {
    if (Math.abs(q.z) >= 0.3) { const s = Math.sign(q.z); const h = surf.ray(new V3(q.x, q.y, s), new V3(0, 0, -s), tags); if (h) return h.add(new V3(0, 0, s * 0.01)); }
    const h = surf.closest(q, tags); return h ? h.p.clone().addScaledVector(h.n, 0.01) : q; });
  const curve = new THREE.CatmullRomCurve3(ctrl, closed, 'centripetal'); const pts = curve.getSpacedPoints(samples);
  if (closed) pts.pop();
  const P = pts.map((q) => { if (hang) return { p: q, n: null, w: wOverride }; const h = surf.closest(q, tags); return h ? { p: h.p.clone().addScaledVector(h.n, lift), n: h.n, w: wOverride || h.w } : { p: q, n: new V3(0, 0, 1), w: wOverride }; });
  const ids = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[(i - 1 + P.length) % P.length].p, b = P[(i + 1) % P.length].p; const tg = (closed ? b.clone().sub(a) : (i === 0 ? P[1].p.clone().sub(P[0].p) : i === P.length - 1 ? P[i].p.clone().sub(P[i - 1].p) : b.clone().sub(a))).normalize();
    const n = P[i].n || twistUp || new V3(0, 0, -1); const side = hang ? (twistUp || new V3(1, 0, 0)).clone() : tg.clone().cross(n).normalize();
    const p0 = P[i].p.clone().addScaledVector(side, -width / 2), p1 = P[i].p.clone().addScaledVector(side, width / 2);
    ids.push([out.vert(p0.toArray(), [0, i / P.length], P[i].w, mat), out.vert(p1.toArray(), [1, i / P.length], P[i].w, mat)]);
  }
  const N = closed ? P.length : P.length - 1;
  for (let i = 0; i < N; i++) { const a = ids[i], b = ids[(i + 1) % P.length]; out.tri(a[0], a[1], b[1]); out.tri(a[0], b[1], b[0]); }
}

// ---------------------------------------------------------------- the outfit builder
export function dressUp(body, src, T, lod) {
  const c = context(body, src, lod); const J = c.J; const Hd = c.head;
  const yHip = (J.lThigh.y + J.rThigh.y) / 2, yKnee = J.lShin.y, yAnkle = J.lFoot.y, yNeck = J.neck.y, yChest = J.chest.y, yWaist = J.spine.y;
  const tall = J.head.y / 1.48;
  const shells = []; const builders = []; const coverPreds = [];
  const sh = (o) => { const s = shell(c, o); shells.push(s); if (globalThis.__dbg) globalThis.__dbg(s); return s; };

  // ---------- upper garment
  const outfit = T.outfit; const long = outfit === 'robe' || outfit === 'roundrobe';
  const hemY = { short: yKnee + (yHip - yKnee) * 0.45, jacket: yKnee + (yHip - yKnee) * 0.12, robe: yAnkle + 0.07 * tall, roundrobe: yAnkle + 0.06 * tall, beizi: yKnee - 0.04 * tall, ru: yHip }[outfit];
  const sleeve = T.sleeves || (outfit === 'roundrobe' ? 'wide' : 'narrow');
  const cuffT = sleeve === 'rolled' ? 0.6 : sleeve === 'wide' ? 0.5 : 0.965;
  const yCut = outfit === 'ru' ? yChest - 0.09 : yHip + 0.035 * tall;
  const neckTop = yNeck + (outfit === 'roundrobe' ? 0.03 : 0.022) * tall;
  const upperEase = (v, p) => {
    if (isArm(c, v)) { const t = c.armT[v]; return 0.009 + t * (sleeve === 'narrow' ? 0.012 : 0.02); }
    const belly = sstep(yChest, yCut, p.y); const back = p.z < -0.02 ? 0.7 : 1;
    const blouse = T.belt !== 'none' ? Math.exp(-(((p.y - (yWaist + 0.04)) / 0.05) ** 2)) * 0.01 : 0;
    return (0.008 + belly * 0.02 * back + blouse) * (long ? 1.1 : 1);
  };
  const vNeck = (p) => { // inner layer (white undershirt) visible inside the cross collar
    if (p.z < 0.02 || p.y < yNeck - 0.19 * tall || outfit === 'roundrobe') return false;
    const f = (p.y - (yNeck - 0.19 * tall)) / (0.21 * tall); const xl = lerp(-0.01, 0.065, f), xr = lerp(-0.01, -0.06, f);
    if (outfit === 'beizi') return Math.abs(p.x) < 0.045;
    return p.x > xr && p.x < xl;
  };
  const upper = sh({
    pred: (v) => { if (isHead(c, v)) return false; const p = pos(c, v); if (isArm(c, v)) return c.armT[v] < cuffT; if (p.y > neckTop) return false; return p.y > yCut; },
    ease: upperEase, mat: (cen) => (vNeck(cen) ? M.inner : M.c1),
  });
  const surfU = new Surface();
  builders.push((out) => emitShell(out, surfU, upper));

  // skirt part (hem below the hip line), stitched to the hip opening
  const skirtRings = (y0, y1, e0, e1, legMax, flare, folds, matF = M.c1, startLoop = null, shellRef = upper, S = c.segs) => (out) => {
    const nR = Math.max(2, Math.round((y0 - y1) / [0.045, 0.09, 0.16][lod]) + 1); const rings = []; let prev = null, prevBase = null;
    const filt = (v) => !isArm(c, v) && !isHead(c, v);
    const ph = [1.3, 2.9, 0.4, 5.1];
    for (let j = 0; j < nR; j++) {
      const f = j / (nR - 1); const y = lerp(y0, y1, f);
      let sr = slabRadii(c, Math.max(y, yAnkle + 0.03), c.src.dense && c.n > 12000 ? 0.025 : 0.05, S, filt, 0, null);
      if (!sr) sr = prevBase ? { r: prevBase.r.slice(), cx: prevBase.cx, cz: prevBase.cz } : slabRadii(c, Math.max(y, yAnkle + 0.03), 0.12, S, filt, 0, null);
      prevBase = { r: sr.r.slice(), cx: sr.cx, cz: sr.cz };
      const r = sr.r.map((x, i) => x + lerp(e0, e1, Math.pow(f, 1.2)) + flare * f * f);
      if (prev) for (let i = 0; i < S; i++) r[i] = Math.max(r[i], prev.r[i] * (1 + 0.004)); // cloth hangs: never tucks back in
      // round the shape toward the hem, then folds
      const avg = r.reduce((a, x) => a + x, 0) / S; for (let i = 0; i < S; i++) r[i] = lerp(r[i], Math.max(r[i], avg * 0.92), sstep(0.2, 1, f) * 0.6);
      const amp = folds * Math.pow(f, 1.4);
      const pts = [], ww = [];
      for (let i = 0; i < S; i++) {
        const a = 2 * Math.PI * i / S; const fold = 1 + amp * (0.6 * Math.sin(a * 11 + ph[0] + f * 1.5) + 0.4 * Math.sin(a * 17 + ph[1]) + 0.25 * Math.sin(a * 5 + ph[2]));
        const rr = r[i] * fold; const p = new V3(sr.cx + Math.cos(a) * rr, y, sr.cz + Math.sin(a) * rr);
        const q = Math.min(1, Math.max(0, 0.5 + p.x / 0.14)); const leg = legMax * sstep(yHip + 0.02, yKnee - 0.12 * tall, y);
        pts.push(p); ww.push(mixW([[wOne(B.hips), 1 - leg], [wOne(B.lThigh), leg * q], [wOne(B.rThigh), leg * (1 - q)]]));
      }
      rings.push({ pts, w: ww, cx: sr.cx, cz: sr.cz, r: sr.r.map((x, i) => r[i]) }); prev = { r, cx: sr.cx, cz: sr.cz };
    }
    const cen0 = new V3(rings[0].cx, y0, rings[0].cz);
    const outward = (p) => new V3(p.x - cen0.x, 0, p.z - cen0.z);
    loft(out, surfU, rings, { mat: matF, uvScale: 3, outward, tag: 'skirt' });
    if (startLoop) stitch(out, shellRef, startLoop, rings[0], cen0, new V3(1, 0, 0), new V3(0, 0, 1), typeof matF === 'function' ? matF(0, 0) : matF, outward);
  };
  const hipLoop = pickLoop(upper, (cen) => -Math.abs(cen.y - yCut) * 10 - Math.abs(cen.x));
  if (outfit !== 'ru' && hipLoop) {
    const legMax = long || outfit === 'beizi' ? 0.62 : 0.86;
    builders.push(skirtRings(yCut - 0.012, hemY, long ? 0.032 : 0.03, long ? 0.07 : 0.075, legMax, long ? 0.05 : 0.045, long ? 0.05 : 0.035, M.c1, hipLoop));
    const hm = hemY + 0.03;
    coverPreds.push((v, p) => (isLeg(c, v) || c.cls[v] === 0) && p.y < yCut - 0.02 && p.y > hm);
  }
  // collar ribbons
  builders.push((out) => {
        const nb = yNeck + 0.012 * tall; const yX = yNeck - 0.19 * tall;
    const ribS = [40, 18, 8][lod];
    if (outfit === 'roundrobe') {
      const ring = []; for (let i = 0; i < 12; i++) { const a = 2 * Math.PI * i / 12; ring.push(new V3(Math.cos(a) * 0.085, nb + 0.004 + (Math.sin(a) > 0 ? -0.014 : 0.006), J.neck.z + Math.sin(a) * 0.075)); }
      ribbon(out, surfU, ring, { width: 0.028, lift: 0.004, mat: M.c3, samples: ribS, closed: true, tags: ['torso'] });
    } else if (outfit === 'beizi') {
      for (const s of [1, -1]) ribbon(out, surfU, [new V3(s * 0.07, nb + 0.01, 0.0), new V3(s * 0.06, nb - 0.02, 0.3), new V3(s * 0.05, yChest, 0.4), new V3(s * 0.05, yCut, 0.4), new V3(s * 0.055, (yCut + hemY) / 2, 0.5), new V3(s * 0.06, hemY + 0.02, 0.5)], { width: 0.045, lift: 0.004, mat: M.c3, samples: ribS * 2, tags: ['torso', 'skirt'] });
    } else {
      // visible (left over right) edge: left neck -> crossing -> wearer's right side under the arm
      ribbon(out, surfU, [new V3(0.075, nb + 0.012, 0.0), new V3(0.055, nb - 0.01, 0.4), new V3(0.028, (nb + yX) / 2, 0.4), new V3(-0.015, yX, 0.4), new V3(-0.09, yX - 0.07 * tall, 0.4), new V3(-0.16, yX - 0.12 * tall, 0.2)], { width: 0.034, lift: 0.004, mat: M.c3, samples: ribS, tags: ['torso'] });
      ribbon(out, surfU, [new V3(0.075, nb + 0.012, 0.0), new V3(0.05, nb + 0.016, -0.3), new V3(0, nb + 0.018, -0.4), new V3(-0.05, nb + 0.016, -0.3), new V3(-0.075, nb + 0.012, 0.0)], { width: 0.034, lift: 0.004, mat: M.c3, samples: Math.round(ribS * 0.5), tags: ['torso'] });
      ribbon(out, surfU, [new V3(-0.075, nb + 0.012, 0.0), new V3(-0.055, nb - 0.01, 0.4), new V3(-0.032, (nb + yX) / 2 + 0.01, 0.4), new V3(-0.012, yX + 0.012, 0.4)], { width: 0.03, lift: 0.0035, mat: M.c3, samples: Math.round(ribS * 0.6), tags: ['torso'] });
    }
    // cuffs / sleeve rolls
    if (sleeve !== 'wide') for (const s of ['l', 'r']) {
      const E = J[s + 'Lo'], R = J[s + 'Hand'], Sh = J[s + 'Up']; const t = cuffT - 0.015; const at = t < 0.5 ? Sh.clone().lerp(E, t * 2) : E.clone().lerp(R, (t - 0.5) * 2);
      const ax = (t < 0.5 ? E.clone().sub(Sh) : R.clone().sub(E)).normalize(); const u = new V3(0, 0, 1).sub(ax.clone().multiplyScalar(ax.z)).normalize(); const w = ax.clone().cross(u);
      const ring = []; for (let i = 0; i < 10; i++) { const a = 2 * Math.PI * i / 10; ring.push(at.clone().addScaledVector(u, Math.cos(a) * 0.07).addScaledVector(w, Math.sin(a) * 0.07)); }
      ribbon(out, surfU, ring, { width: sleeve === 'rolled' ? 0.055 : 0.03, lift: sleeve === 'rolled' ? 0.009 : 0.003, mat: sleeve === 'rolled' ? M.c1 : M.c3, samples: [24, 12, 8][lod], closed: true, tags: [s === 'l' ? 'armL' : 'armR'] });
    }
    // belt / sash
    if (T.belt !== 'none' && outfit !== 'beizi') {
      const yb = outfit === 'ru' ? yChest - 0.06 : yWaist + 0.01; const ring = []; for (let i = 0; i < 16; i++) { const a = 2 * Math.PI * i / 16; ring.push(new V3(Math.cos(a) * 0.4, yb, Math.sin(a) * 0.4)); }
      ribbon(out, surfU, ring, { width: T.belt === 'sash' ? 0.06 : 0.035, lift: 0.006, mat: M.c3, samples: [48, 20, 10][lod], closed: true, tags: ['torso'] });
      if (lod < 2) { const h = surfU.closest(new V3(0.03, yb, 0.4), ['torso']); if (h) { const k = h.p.clone().addScaledVector(h.n, 0.012); blob(out, null, k, new V3(0.022, 0.018, 0.012), M.c3, h.w, 8, 5);
        for (const s of [1, -1]) ribbon(out, null, [k.clone(), k.clone().add(new V3(s * 0.025, -0.08, 0.01)), k.clone().add(new V3(s * 0.035, -0.2, 0.0))], { width: 0.03, mat: M.c3, samples: 6, hang: true, wOverride: mixW([[h.w, 1]]), twistUp: new V3(1, 0, 0.2).normalize() }); } }
    }
  });
  // wide sleeves: lofted bag from the elbow opening, drooping below the forearm
  if (sleeve === 'wide') for (const s of ['l', 'r']) {
    const E = J[s + 'Lo'], R = J[s + 'Hand']; const ax = R.clone().sub(E).normalize();
    const dn = new V3(0, -1, 0).sub(ax.clone().multiplyScalar(-ax.y)).normalize(); const sd = ax.clone().cross(dn).normalize();
    const loop = pickLoop(upper, (cen) => -cen.distanceTo(E));
    builders.push((out) => {
      const S = Math.max(10, Math.round(c.segs * 0.6)); const nR = [7, 4, 3][lod]; const rings = [];
      const bLo = s === 'l' ? B.lLo : B.rLo, bUp = s === 'l' ? B.lUp : B.rUp;
      for (let j = 0; j < nR; j++) {
        const f = j / (nR - 1); const cen = E.clone().lerp(R, f * 1.12 - 0.02);
        const r0 = lerp(0.065, 0.1, f) * tall; const droop = lerp(0.02, 0.16, Math.pow(f, 0.8)) * tall;
        const pts = [], ww = [], dr = [];
        for (let i = 0; i < S; i++) { const a = 2 * Math.PI * i / S; const dir = sd.clone().multiplyScalar(Math.cos(a)).addScaledVector(dn, Math.sin(a)); const dd = droop * Math.pow(Math.max(0, Math.sin(a)), 1.5); const rr = r0 + dd + 0.006 * Math.sin(a * 7 + j);
          pts.push(cen.clone().addScaledVector(dir, rr)); ww.push(f < 0.2 ? mixW([[wOne(bLo), 0.6 + f * 2], [wOne(bUp), 0.4 - f * 2]]) : wOne(bLo)); dr.push(dir.clone().multiplyScalar(dd).toArray()); }
        rings.push({ pts, w: ww, dr });
      }
      // trim band at the opening (duplicated ring splits the colour cleanly)
      { const A = rings[nR - 2], Z = rings[nR - 1]; const T = { pts: Z.pts.map((p, i) => A.pts[i].clone().lerp(p, 0.78)), w: Z.w, dr: Z.dr.map((d, i) => A.dr[i].map((x, k) => x + (d[k] - x) * 0.78)) };
        rings.splice(nR - 1, 0, T, { ...T, pts: T.pts.map((p) => p.clone()), trim: true }); rings[rings.length - 1].trim = true; }
      const cen0 = E.clone().lerp(R, -0.02); const outward = (p) => { const d = p.clone().sub(cen0); return d.sub(ax.clone().multiplyScalar(d.dot(ax))); };
      loft(out, surfU, rings, { mat: (j) => (rings[j].trim ? M.c3 : M.c1), uvScale: 2, outward, tag: 'sleeve' + s });
      if (loop) stitch(out, upper, loop, rings[0], cen0, sd, dn, M.c1, outward);
    });
    coverPreds.push((v) => isArm(c, v) && c.armT[v] > 0.52 && c.armT[v] < 0.95 && (s === 'l' ? c.cls[v] === 2 : c.cls[v] === 3));
  }

  // ---------- lower garment
  const legs = T.legs;
  if (legs === 'trousers' || legs === 'rolled' || legs === 'wraps') {
    const yEnd = legs === 'trousers' ? yAnkle + 0.03 * tall : legs === 'rolled' ? yKnee - 0.05 * tall : yKnee - 0.08 * tall;
    const yTopT = outfit === 'ru' ? yWaist : hemY + (long ? 0.1 : 0.07) * tall;
    const tr = sh({
      pred: (v) => { if (isArm(c, v) || isHead(c, v)) return false; const p = pos(c, v); return p.y < yTopT && p.y > yEnd && (isLeg(c, v) || c.cls[v] === 0); },
      ease: (v, p) => { const f = Math.min(1, Math.max(0, (p.y - yEnd) / (yWaist - yEnd))); if (long) return 0.008; return 0.007 + 0.014 * Math.sin(Math.PI * Math.min(1, f * 1.08)) + (legs === 'trousers' ? 0 : 0.008 * (1 - f)); },
      mat: M.c2,
    });
    builders.push((out) => emitShell(out, surfU, tr));
    if (legs === 'rolled') builders.push((out) => { for (const s of ['l', 'r']) { const K = J[s + 'Shin']; const ring = []; for (let i = 0; i < 10; i++) { const a = 2 * Math.PI * i / 10; ring.push(new V3(K.x + Math.cos(a) * 0.1, yEnd + 0.02, K.z + Math.sin(a) * 0.1)); } ribbon(out, surfU, ring, { width: 0.05, lift: 0.008, mat: M.c2, samples: [20, 10, 8][lod], closed: true, tags: [s === 'l' ? 'legL' : 'legR'] }); } });
    if (legs === 'wraps') {
      const wr = sh({ pred: (v) => isLeg(c, v) && pos(c, v).y < yKnee - 0.03 * tall && pos(c, v).y > yAnkle + 0.02 * tall, ease: 0.007, mat: M.inner });
      builders.push((out) => emitShell(out, null, wr));
    }
  }
  if (legs === 'skirt') {
    const y0 = outfit === 'ru' ? yChest - 0.05 : yWaist + 0.03; const y1 = 0.035 * tall;
    builders.push(skirtRings(y0, y1, outfit === 'ru' ? 0.03 : 0.012, 0.075, 0.62, 0.05, 0.06, M.c2, null));
    builders.push((out) => { const ring = []; for (let i = 0; i < 16; i++) { const a = 2 * Math.PI * i / 16; ring.push(new V3(Math.cos(a) * 0.4, y0 - 0.015, Math.sin(a) * 0.4)); } ribbon(out, surfU, ring, { width: 0.045, lift: 0.004, mat: M.c3, samples: [40, 16, 10][lod], closed: true, tags: ['skirt', 'torso'] }); });
    coverPreds.push((v, p) => (isLeg(c, v) || c.cls[v] === 0) && p.y < y0 - 0.03 && p.y > yAnkle - 0.02);
  }

  // ---------- feet
  const feet = T.feet;
  if (feet === 'cloth' || feet === 'boots') {
    const top = feet === 'boots' ? (yKnee + yAnkle) / 2 : yAnkle + 0.025 * tall;
    const fs = sh({ pred: (v) => isLeg(c, v) && pos(c, v).y < top, ease: (v, p) => (p.y < 0.01 ? 0.004 : 0.006), minEase: 0.003, iters: Math.round(c.iters * 0.5), mat: M.sole });
    builders.push((out) => emitShell(out, null, fs));
  } else if (feet === 'straw') {
    const so = sh({ pred: (v) => isLeg(c, v) && pos(c, v).y < 0.025 && nor(c, v).y < -0.3, ease: 0.008, iters: 2, mat: M.straw, keepCov: false });
    builders.push((out) => emitShell(out, null, so));
    builders.push((out) => { const surfF = new Surface(); c.src.F.forEach((f) => { if (f.v.every((v) => isLeg(c, v) && pos(c, v).y < yAnkle + 0.05)) for (let k = 1; k + 1 < f.v.length; k++) surfF.add(pos(c, f.v[0]), pos(c, f.v[k]), pos(c, f.v[k + 1]), c.W[f.v[0]], c.W[f.v[k]], c.W[f.v[k + 1]], CLS[c.cls[f.v[0]]]); });
      for (const s of ['l', 'r']) { const F = J[s + 'Foot'], Tt = J[s + 'Toe']; const mid = F.clone().lerp(Tt, 0.55);
        for (const [cen, hgt] of [[mid, 0.02], [F.clone().lerp(Tt, 0.15), 0.035]]) { const ring = []; for (let i = 0; i < 10; i++) { const a = 2 * Math.PI * i / 10; ring.push(new V3(cen.x + Math.cos(a) * 0.07, hgt + 0.03, cen.z + Math.sin(a) * 0.07)); } ribbon(out, surfF, ring, { width: 0.012, lift: 0.003, mat: M.straw, samples: [16, 8, 6][lod], closed: true, tags: [s === 'l' ? 'legL' : 'legR'] }); } } });
  }

  // ---------- head: hair, caps, hats
  const hairline = (p, lift = 0) => { // y threshold of the hairline around the head
    const ang = Math.atan2(Math.abs(p.x), p.z - Hd.zc); // 0 front .. pi back
    const k = [[0, 0.072], [0.6, 0.05], [1.2, 0.042], [1.55, 0.04], [2.0, -0.035], [3.15, -0.08]];
    let y = k[k.length - 1][1]; for (let i = 0; i + 1 < k.length; i++) if (ang <= k[i + 1][0]) { const t = (ang - k[i][0]) / (k[i + 1][0] - k[i][0]); y = lerp(k[i][1], k[i + 1][1], 0.5 - 0.5 * Math.cos(Math.PI * t)); break; }
    return Hd.eyeY + (y + lift) * tall;
  };
  const headOrNeck = (v) => isHead(c, v) || (c.cls[v] === 0 && pos(c, v).y > yNeck + 0.02);
  const hair = sh({ pred: (v) => headOrNeck(v) && pos(c, v).y > hairline(pos(c, v), -(T.hairDrop || 0)), ease: (v, p) => 0.004 + 0.006 * sstep(Hd.eyeY + 0.04, Hd.yTop, p.y), iters: Math.round(c.iters * 0.6), mat: M.hair });
  const head = T.head; const hb = wOne(B.head);
  let cap = null;
  if (head === 'kerchief' || head === 'futou' || head === 'futouWing' || head === 'douli' || head === 'bunScarf') {
    const gauze = head.startsWith('futou');
    cap = sh({ pred: (v) => headOrNeck(v) && pos(c, v).y > hairline(pos(c, v), gauze ? -0.03 : -0.026), ease: (v, p) => (gauze ? 0.009 : 0.006) + 0.006 * sstep(Hd.eyeY + 0.05, Hd.yTop, p.y), minEase: 0.004, iters: c.iters, lam: 0.55, mat: gauze ? M.gauze : M.c3 });
    builders.push((out) => {
      emitShell(out, null, hair, [cap]); emitShell(out, null, cap);
      const top = new V3(0, Hd.yTop + 0.012, Hd.zc - 0.012);
      blob(out, null, top.clone().add(new V3(0, gauze ? 0.035 : head === 'bunScarf' ? 0.04 : 0.02, -0.01)), new V3(gauze ? 0.052 : 0.05, gauze ? 0.05 : 0.04, gauze ? 0.055 : 0.052).multiplyScalar(tall), gauze ? M.gauze : M.c3, hb, [16, 10, 8][lod], [9, 6, 4][lod], 0.4);
      const knot = new V3(0, Hd.eyeY + 0.025 * tall, Hd.zBack - 0.012);
      if (head === 'futou' || head === 'kerchief' || head === 'bunScarf') for (const s of [1, -1]) ribbon(out, null, [knot.clone().add(new V3(s * 0.012, 0, 0)), knot.clone().add(new V3(s * 0.03, -0.08, -0.03)), knot.clone().add(new V3(s * 0.04, head === 'futou' ? -0.24 : -0.14, -0.02))], { width: head === 'futou' ? 0.04 : 0.03, mat: gauze ? M.gauze : M.c3, samples: 6, hang: true, wOverride: mixW([[hb, 0.7], [wOne(B.neck), 0.3]]), twistUp: new V3(1, 0, 0) });
      if (head === 'futouWing') for (const s of [1, -1]) { const a = new V3(s * 0.05, Hd.eyeY + 0.045 * tall, Hd.zBack - 0.006); ribbon(out, null, [a, a.clone().add(new V3(s * 0.1, 0.004, -0.005)), a.clone().add(new V3(s * 0.22, 0.01, 0))], { width: 0.03, mat: M.gauze, samples: 6, hang: true, wOverride: hb, twistUp: new V3(0, 1, 0) }); }
      if (head === 'douli') {
        const apex = new V3(0, Hd.yTop + 0.13 * tall, Hd.zc); const brimY = Hd.yTop - 0.035 * tall; const S = [28, 16, 10][lod]; const rings = [];
        for (let j = 0; j <= 5; j++) { const f = j / 5; const r = 0.27 * tall * Math.pow(f, 0.85); const y = lerp(apex.y, brimY, f) - 0.015 * Math.sin(f * Math.PI); const pts = [], ww = []; for (let i = 0; i < S; i++) { const a = 2 * Math.PI * i / S; pts.push(new V3(apex.x + Math.cos(a) * Math.max(r, 0.002), y, apex.z + Math.sin(a) * Math.max(r, 0.002))); ww.push(hb); } rings.push({ pts, w: ww }); }
        loft(out, null, rings, { mat: M.straw, uvScale: 6, outward: (p) => new V3(p.x - apex.x, 0.6, p.z - apex.z) });
      }
    });
  } else {
    builders.push((out) => {
      emitShell(out, null, hair);
      const top = new V3(0, Hd.yTop, Hd.zc);
      if (head === 'bun') { blob(out, null, top.clone().add(new V3(0, 0.05 * tall, -0.005)), new V3(0.055, 0.055, 0.05).multiplyScalar(tall), M.hair, hb, [16, 10, 8][lod], [10, 6, 4][lod]); blob(out, null, top.clone().add(new V3(0, 0.1 * tall, -0.01)), new V3(0.04, 0.04, 0.035).multiplyScalar(tall), M.hair, hb, [14, 8, 6][lod], [8, 5, 4][lod]);
        if (lod < 2) { const a = top.clone().add(new V3(-0.09, 0.06 * tall, 0)); ribbon(out, null, [a, a.clone().add(new V3(0.18, 0.02, 0))], { width: 0.006, mat: M.cord, samples: 3, hang: true, wOverride: hb, twistUp: new V3(0, 1, 0) }); } }
      else if (head === 'topknot') { blob(out, null, top.clone().add(new V3(0, 0.022 * tall, 0.0)), new V3(0.03, 0.032, 0.03).multiplyScalar(tall), M.hair, hb, [12, 8, 6][lod], [8, 5, 4][lod]); if (lod < 2) blob(out, null, top.clone().add(new V3(0, 0.005, 0)), new V3(0.033, 0.01, 0.033).multiplyScalar(tall), M.c3, hb, 10, 4); }
      else if (head === 'tufts') { for (const s of [1, -1]) blob(out, null, top.clone().add(new V3(s * 0.045, -0.01, 0.0)), new V3(0.026, 0.028, 0.026).multiplyScalar(tall), M.hair, hb, [10, 8, 6][lod], [6, 5, 4][lod]); }
    });
  }

  // ---------- culling of covered skin
  const covered = new Uint8Array(c.n);
  for (const s of shells) if (s.mat !== M.hair || true) for (const v of s.covered) covered[v] = 1;
  for (let v = 0; v < c.n; v++) if (c.used[v] && !covered[v]) { const p = pos(c, v); if (coverPreds.some((f) => f(v, p))) covered[v] = 1; }
  return {
    keepFace: (f) => !f.v.every((v) => covered[v]),
    build: (out) => { for (const b of builders) b(out); },
  };
}
