import * as THREE from './three.js';
import { MeshBuilder, RNG, lerp, clamp, mixc, mulc } from './util.js';

const V3 = THREE.Vector3;
const VARIANTS = { willow: 3, oldWillow: 2, bare: 3, leafy: 2, tall: 1 };
const FOL = { willow: 'willow', oldWillow: 'twigs', bare: 'twigs', leafy: 'leaves', tall: 'twigs' };

const PARAMS = {
  willow: { trunkH: [2.6, 3.8], trunkR: [0.26, 0.36], depth: 3, kids: [5, 4, 3], start: [0.72, 0.3, 0.3], angle: [0.7, 0.85, 0.75], len: [0, 4.2, 2.6, 1.6], rad: [0, 0.15, 0.065, 0.028], wig: 0.12, grav: [0, 0.02, -0.16, -0.26], crown: 6.2 },
  leafy: { trunkH: [2.8, 3.8], trunkR: [0.26, 0.36], depth: 3, kids: [5, 3, 3], start: [0.7, 0.3, 0.3], angle: [0.7, 0.62, 0.6], len: [0, 3.6, 2.2, 1.3], rad: [0, 0.15, 0.07, 0.03], wig: 0.16, grav: [0, 0.02, 0.0, -0.02], crown: 6.4 },
  bare: { trunkH: [3.2, 5.0], trunkR: [0.26, 0.38], depth: 3, kids: [4, 3, 3], start: [0.62, 0.3, 0.3], angle: [0.72, 0.66, 0.6], len: [0, 4.2, 2.5, 1.5], rad: [0, 0.16, 0.075, 0.035], wig: 0.3, grav: [0, 0.03, 0.0, 0.0], crown: 7.0 },
  oldWillow: { depth: 0, kids: [0], start: [0], angle: [0], len: [0], rad: [0], wig: 0.06, grav: [0], crown: 5 },
  tall: { trunkH: [11, 15], trunkR: [0.24, 0.32], depth: 2, kids: [11, 3], start: [0.35, 0.4], angle: [0.48, 0.5], len: [0, 3.2, 1.6], rad: [0, 0.09, 0.04], wig: 0.06, grav: [0, 0.06, 0.04], crown: 10 },
};

function perp(d) { const a = Math.abs(d.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0); return new V3().crossVectors(d, a).normalize(); }
function childDir(d, el, az) {
  const p = perp(d); p.applyAxisAngle(d, az);
  return new V3().copy(d).multiplyScalar(Math.cos(el)).addScaledVector(p, Math.sin(el)).normalize();
}

export function genTree(type, seed, lod) {
  const rng = new RNG(seed * 7 + 3);
  const bark = new MeshBuilder(null, lod ? 512 : 2048); bark.uvScale = 1;
  const fol = new MeshBuilder(null, lod ? 256 : 1024); fol.uvScale = 1;
  const barkC = (dp) => mulc([0.96, 0.92, 0.87], dp === 0 ? 0.95 : 0.8 - dp * 0.04);
  const crownC = new V3(0, 0, 0); let crownR = 4;
  const fcol = () => { const k = rng.next(); if (type === 'willow' || type === 'oldWillow') return [0.92 + k * 0.1, 0.9, 0.7]; if (type === 'leafy') return [0.8 + k * 0.15, 0.85 + k * 0.08, 0.75]; return [0.9 + k * 0.15, 0.9 + k * 0.1, 0.9]; };
  const outN = (p) => { const n = new V3().subVectors(p, crownC); n.y += crownR * 0.5; return n.normalize(); };

  const strand = (p, L, w, a, drift) => {
    const out = new V3(p.x - crownC.x, 0, p.z - crownC.z); if (out.lengthSq() < 1e-4) out.set(1, 0, 0); out.normalize();
    if (type === 'willow' || type === 'oldWillow') {
      const N = lod ? 4 : 6; const seg = L / N; const c = fcol();
      const dir = new V3(out.x * 0.7 + rng.range(-0.3, 0.3), rng.range(0.15, 0.5), out.z * 0.7 + rng.range(-0.3, 0.3)).normalize();
      const pts = [p.clone()]; const cur = p.clone();
      for (let k = 0; k < N; k++) { dir.y -= (k === 0 ? 0.55 : 0.42); dir.normalize(); cur.addScaledVector(dir, seg); pts.push(cur.clone()); }
      const twist0 = a, twist = rng.range(0.8, 2.2) * rng.sign(); const wHalf = (lod ? w * 1.5 : w) / 2;
      const ribbon = (rot) => {
        const base = fol.nv;
        for (let k = 0; k <= N; k++) {
          const q = pts[k], t = k / N; const tg = k < N ? pts[k + 1].clone().sub(q) : q.clone().sub(pts[k - 1]); tg.normalize();
          const side = perp(tg).applyAxisAngle(tg, twist0 + rot + twist * t); const n = outN(q);
          const ww = wHalf * (k === 0 ? 0.6 : 1) * (1 - t * 0.25);
          fol.v(q.x - side.x * ww, q.y - side.y * ww, q.z - side.z * ww, n.x, n.y, n.z, 0, 1 - t, c);
          fol.v(q.x + side.x * ww, q.y + side.y * ww, q.z + side.z * ww, n.x, n.y, n.z, 1, 1 - t, c);
        }
        for (let k = 0; k < N; k++) { const b = base + k * 2; fol.q(b, b + 1, b + 3, b + 2); }
      };
      ribbon(0); if (!lod && rng.chance(0.55)) ribbon(Math.PI / 2);
      return;
    }
    const cx = Math.cos(a) * w / 2, cz = Math.sin(a) * w / 2; const n = outN(p); const c = fcol(); const R = lod ? 1 : 3;
    const base = fol.nv;
    for (let r = 0; r <= R; r++) {
      const t = r / R; const off = drift * t * t; const y = p.y - L * t;
      const x = p.x + out.x * off, z = p.z + out.z * off;
      fol.v(x - cx, y, z - cz, n.x, n.y, n.z, 0, 1 - t, c); fol.v(x + cx, y, z + cz, n.x, n.y, n.z, 1, 1 - t, c);
    }
    for (let r = 0; r < R; r++) { const k = base + r * 2; fol.q(k, k + 1, k + 3, k + 2); }
  };
  const card = (p, s, d = null) => {
    // leaf cluster card (random orientation) or twig card aligned with direction d
    const n = outN(p); const c = fcol();
    let u, v, o;
    if (d) { v = d.clone(); u = perp(v).applyAxisAngle(v, rng.range(0, Math.PI)); o = p.clone().addScaledVector(v, -0.15); }
    else { const r = new V3(rng.range(-1, 1), rng.range(-0.4, 1), rng.range(-1, 1)).normalize(); u = perp(r); v = new V3().crossVectors(r, u); o = p.clone().addScaledVector(v, -s / 2); }
    const hw = s * 0.5;
    const P = (a, b) => [o.x + u.x * a + v.x * b, o.y + u.y * a + v.y * b, o.z + u.z * a + v.z * b];
    const quad = (uu) => {
      const a = fol.v(...P(-hw, 0).map((x, i) => x), n.x, n.y, n.z, 0, 0, c);
      const pp = [P(-hw, 0), P(hw, 0), P(hw, s), P(-hw, s)];
      const i0 = fol.nv - 1;
      fol.v(pp[1][0], pp[1][1], pp[1][2], n.x, n.y, n.z, 1, 0, c); fol.v(pp[2][0], pp[2][1], pp[2][2], n.x, n.y, n.z, 1, 1, c); fol.v(pp[3][0], pp[3][1], pp[3][2], n.x, n.y, n.z, 0, 1, c);
      fol.q(i0, i0 + 1, i0 + 2, i0 + 3);
    };
    quad(u);
    if (d && !lod) { u = new V3().crossVectors(v, u).normalize(); quad(u); }
  };

  const foliageAt = (p, d, depth, last) => {
    if (type === 'willow') {
      const n = lod ? 2 : rng.int(2, 3);
      for (let k = 0; k < n; k++) strand(p.clone().add(new V3(rng.range(-0.25, 0.25), rng.range(-0.15, 0.1), rng.range(-0.25, 0.25))), rng.range(1.2, 2.9) * (lod ? 1.1 : 1), lod ? 0.2 : 0.11, rng.range(0, Math.PI), 0);
    } else if (type === 'oldWillow') {
      if (rng.chance(0.7)) strand(p, rng.range(0.9, 2.0), lod ? 0.2 : 0.11, rng.range(0, Math.PI), 0.2);
      if (!lod || rng.chance(0.5)) card(p, rng.range(1.2, 1.9) * (lod ? 1.4 : 1), d);
    } else if (type === 'leafy') {
      const n = lod ? 1 : rng.int(2, 4);
      for (let k = 0; k < n; k++) card(p.clone().add(new V3(rng.range(-0.6, 0.6), rng.range(-0.4, 0.5), rng.range(-0.6, 0.6))), rng.range(1.4, 2.1) * (lod ? 1.7 : 1));
    } else {
      if (last || lod || rng.chance(0.4)) card(p, rng.range(0.9, 1.4) * (lod ? 1.5 : 1), d);
    }
  };

  const P = PARAMS[type];
  const branch = (p, dir, len, rad, depth, maxDepth) => {
    const segs = depth === 0 ? (lod ? 3 : 6) : (lod ? 2 : depth === 1 ? 4 : 3);
    const pts = []; const cur = p.clone(); const d = dir.clone(); const dirs = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; const knob = type === 'oldWillow' && depth === 0 ? 1 + 0.22 * Math.sin(t * 17 + seed) + 0.15 * Math.sin(t * 41) : 1;
      pts.push([cur.x, cur.y, cur.z, Math.max(rad * (1 - t * 0.55) * knob, 0.012)]); dirs.push(d.clone());
      if (i < segs) {
        d.x += rng.range(-1, 1) * P.wig; d.z += rng.range(-1, 1) * P.wig; d.y += rng.range(-0.5, 0.5) * P.wig + (P.grav[depth] || 0); d.normalize();
        cur.addScaledVector(d, len / segs);
      }
    }
    if (rad > (lod ? 0.035 : 0.014)) { if (depth === 0) { for (const q of pts) { q[4] = 0.07 + (q[1] < 0.6 ? 0.18 * (0.6 - q[1]) : 0); q[3] *= 1 + 0.45 * Math.max(0, 0.5 - q[1]); } bark.tube(pts, lod ? 6 : 16, [0.72, 0.74, 0.62], 1 / 1.1, barkC(0), 0.8, seed); } else bark.tube(pts, lod ? 4 : depth === 1 ? 8 : 5, barkC(depth), 1 / 0.9, null, 0.45); }
    const at = (t) => { const f = t * segs; const i = Math.min(segs - 1, Math.floor(f)); const k = f - i; const a = pts[i], b = pts[i + 1]; return [new V3(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)), lerp(a[3], b[3], k), dirs[i]]; };
    if (depth < maxDepth) {
      const n = Math.max(1, Math.round(P.kids[depth] * (lod && depth > 0 ? 0.6 : 1)));
      for (let k = 0; k < n; k++) {
        const t = lerp(P.start[depth], 0.98, (k + rng.next() * 0.7) / n);
        const [pp, rr, dd] = at(t);
        const cd = childDir(dd, P.angle[depth] + rng.range(-0.18, 0.18), k * 2.39996 + rng.range(-0.5, 0.5));
        branch(pp, cd, P.len[depth + 1] * rng.range(0.75, 1.2), Math.min(rr * 0.75, P.rad[depth + 1] * rng.range(0.8, 1.2)), depth + 1, maxDepth);
      }
    }
    if (type === 'willow' && depth >= maxDepth - 1 && depth > 0) {
      // branchlets hang all along the outer limbs
      const step = lod ? 0.55 : 0.42; const Lb = len;
      for (let dd = 0.25; dd < Lb - 0.2; dd += step * rng.range(0.7, 1.3)) { const [pp] = at(dd / Lb); strand(pp, rng.range(1.0, 2.6), lod ? 0.26 : 0.11, rng.range(0, Math.PI), 0); }
    }
    if (depth >= maxDepth - 1) {
      const tip = new V3(pts[segs][0], pts[segs][1], pts[segs][2]);
      foliageAt(tip, dirs[segs], depth, depth === maxDepth);
      if (depth === maxDepth && !lod && type !== 'tall') { const [mp, , md] = at(0.5); foliageAt(mp, md, depth, false); }
    }
  };

  if (type === 'oldWillow') {
    // pollarded old willow: short massive knobby trunk, a gnarled head of thick stubs, a broom of long thin shoots
    const H = rng.range(2.5, 3.3), R = rng.range(0.6, 0.8);
    crownC.set(0, H + 3.2, 0); crownR = 5;
    const lean = new V3(rng.range(-0.18, 0.18), 1, rng.range(-0.18, 0.18)).normalize();
    const segs = lod ? 5 : 16; const tp = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; const knob = 1 + 0.09 * Math.sin(t * 9 + seed) + 0.06 * Math.sin(t * 23 + seed * 0.3) + 0.28 * Math.pow(Math.max(0, 1 - t / 0.18), 2);
      const wob = 0.1 * Math.sin(t * 4 + seed);
      tp.push([lean.x * H * t + wob, -0.3 + lean.y * (H + 0.3) * t, lean.z * H * t + wob * 0.6, R * knob * (1 - t * 0.12), 0, t * 2.2]);
    }
    for (const q of tp) q[4] = 0.16; bark.tube(tp, lod ? 7 : 20, [0.72, 0.73, 0.62], 1 / 1.1, barkC(0), 0.8, seed);
    const top = new V3(tp[segs][0], tp[segs][1], tp[segs][2]);
    bark.sphere(top.x, top.y, top.z, R * 1.15, lod ? 6 : 10, lod ? 4 : 7, barkC(0), 0.75);
    const limbs = lod ? 3 : rng.int(4, 5);
    for (let l = 0; l < limbs; l++) {
      const ld = childDir(lean, rng.range(0.45, 0.95), (l / limbs) * Math.PI * 2 + rng.range(-0.3, 0.3));
      const lp = top.clone().addScaledVector(ld, rng.range(0.7, 1.4));
      bark.tube([[top.x, top.y, top.z, R * 0.55, 0.1], [lp.x, lp.y, lp.z, R * 0.38, 0.1]], lod ? 5 : 10, barkC(0), 1 / 0.9, null, 0.45, seed + l);
      bark.sphere(lp.x, lp.y, lp.z, R * 0.45, lod ? 5 : 8, lod ? 3 : 5, barkC(0));
      const shoots = lod ? 4 : rng.int(10, 14);
      for (let k = 0; k < shoots; k++) {
        const sd = childDir(new V3(ld.x * 0.4, 1, ld.z * 0.4).normalize(), rng.range(0.1, 0.75), rng.range(0, Math.PI * 2));
        const len = rng.range(3.0, 5.8); const mid = lp.clone().addScaledVector(sd, len * 0.5); mid.y += 0.15; const tip = lp.clone().addScaledVector(sd, len); tip.y -= len * 0.06;
        bark.tube([[lp.x, lp.y, lp.z, 0.034], [mid.x, mid.y, mid.z, 0.02], [tip.x, tip.y, tip.z, 0.008]], lod ? 3 : 4, barkC(2), 0.6);
        card(tip, rng.range(1.0, 1.6) * (lod ? 1.4 : 1), sd);
        if (!lod && rng.chance(0.5)) card(mid, rng.range(0.9, 1.3), sd);
        if (rng.chance(0.35)) strand(tip, rng.range(0.6, 1.4), lod ? 0.2 : 0.11, rng.range(0, Math.PI), 0.15);
      }
    }
  } else {
    const H = rng.range(P.trunkH[0], P.trunkH[1]), R = rng.range(P.trunkR[0], P.trunkR[1]);
    crownC.set(0, H + P.crown * 0.35, 0); crownR = P.crown * 0.6;
    const lean = new V3(rng.range(-0.12, 0.12), 1, rng.range(-0.12, 0.12)).normalize();
    // trunk length param is P.len[0] := H
    P.len[0] = H;
    branch(new V3(0, -0.3, 0), lean, H + 0.3, R, 0, P.depth - (lod ? 1 : 0));
    // root flare
  }
  return { bark: bark.toGeometry(), fol: fol.toGeometry(), folKey: FOL[type] };
}

export function makeTreeMaterials(T, uTime, uSun, uSunCol) {
  const wind = (mat, willow, leaf = false) => {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime; sh.uniforms.uSun = uSun; sh.uniforms.uSunCol = uSunCol;
      if (leaf) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSun; uniform vec3 uSunCol;')
        // keep alpha-tested foliage from thinning out in distant mip levels (coverage-preserving alpha)
        .replace('#include <alphatest_fragment>', `
        #ifdef USE_MAP
          vec2 tsz = vec2(textureSize(map, 0)); vec2 dxu = dFdx(vMapUv * tsz), dyu = dFdy(vMapUv * tsz);
          float mipL = max(0.5 * log2(max(dot(dxu, dxu), dot(dyu, dyu))), 0.0);
          diffuseColor.a *= 1.0 + mipL * 0.32;
          diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
          if (diffuseColor.a < 0.02) discard;
        #endif`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 sV = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float tr = pow(max(dot(-normalize(vViewPosition), sV), 0.0), 3.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * (tr * 0.45 + 0.04); }`);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float ph = uTime * 1.25 + ip.x * 0.13 + ip.z * 0.09;
        float hh = max(transformed.y - 1.2, 0.0);
        float sw = hh * hh * 0.0022 * (sin(ph) + 0.45 * sin(ph * 2.3 + 1.1));
        transformed.x += sw; transformed.z += sw * 0.7;
        ${willow ? `
        #ifdef USE_UV
          float hang = 1.0 - uv.y;
          transformed.x += hang * hang * 0.32 * sin(uTime * 1.8 + ip.x * 0.31 + position.y * 0.6 + position.x);
          transformed.z += hang * hang * 0.26 * cos(uTime * 1.5 + ip.z * 0.27 + position.z);
        #endif` : ''}`);
    };
    return mat;
  };
  const leafMat = (tex, willow) => {
    const map = tex.map || tex, normalMap = tex.normalMap || null;
    const m = wind(new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.8, 0.8), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.86, envMapIntensity: 0.25, vertexColors: true }), willow, true);
    m.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.3, side: THREE.DoubleSide });
    return m;
  };
  return {
    bark: wind(new THREE.MeshStandardMaterial({ map: (T.barkW || T.bark).map, normalMap: (T.barkW || T.bark).normalMap, roughnessMap: T.barkW ? T.barkW.arm : null, aoMap: T.barkW ? T.barkW.arm : null, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 1, vertexColors: true }), false),
    barkB: wind(new THREE.MeshStandardMaterial({ map: (T.barkB || T.bark).map, normalMap: (T.barkB || T.bark).normalMap, roughnessMap: T.barkB ? T.barkB.arm : null, aoMap: T.barkB ? T.barkB.arm : null, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 1, vertexColors: true }), false),
    willow: leafMat(T.willow, true), leaves: leafMat(T.leaves, false), twigs: leafMat(T.twigs, false),
  };
}

export class Trees {
  constructor(plan, T, scene, ctx, Q) {
    this.uTime = { value: 0 }; this.uSun = { value: new THREE.Vector3(0.7, 0.5, 0.4) }; this.uSunCol = { value: new THREE.Color(1, 0.93, 0.82) };
    this.mats = makeTreeMaterials(T, this.uTime, this.uSun, this.uSunCol);
    // templates
    const tpl = {};
    let seed = 11;
    for (const type in VARIANTS) {
      tpl[type] = [];
      for (let v = 0; v < VARIANTS[type]; v++) { seed += 17; tpl[type].push({ hi: genTree(type, seed, false), lo: genTree(type, seed, true) }); }
    }
    this.templates = tpl;
    // bucket instances by chunk + template
    const CX = 200, CZ = 290; const buckets = new Map();
    const dummy = new THREE.Object3D();
    for (const t of plan.trees) {
      const list = tpl[t.type]; if (!list) continue;
      const vi = t.seed % list.length; const ci = Math.floor((t.x + 520) / CX), cj = Math.floor((t.z + 320) / CZ);
      const key = `${t.type}|${vi}|${ci}|${cj}`;
      if (!buckets.has(key)) buckets.set(key, { type: t.type, vi, cx: (ci + 0.5) * CX - 520, cz: (cj + 0.5) * CZ - 320, mats: [] });
      const sz = t.scale * ({ willow: 1.35, oldWillow: 1.2, bare: 1.25, leafy: 1.3, tall: 1.0 }[t.type] || 1); dummy.position.set(t.x, ctx.heightAt(t.x, t.z) - 0.15, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.setScalar(sz); dummy.updateMatrix();
      buckets.get(key).mats.push(dummy.matrix.clone());
      ctx.solids.push({ x: t.x, z: t.z, hw: 0.35 * t.scale, hd: 0.35 * t.scale, ry: 0, y0: -10, y1: ctx.heightAt(t.x, t.z) + 3.5, kind: 'tree' });
    }
    this.chunks = [];
    this.tris = 0;
    for (const b of buckets.values()) {
      const T2 = tpl[b.type][b.vi]; const n = b.mats.length;
      const mk = (geom, mat, cast) => {
        const m = new THREE.InstancedMesh(geom, mat, n); for (let i = 0; i < n; i++) m.setMatrixAt(i, b.mats[i]);
        m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = cast; m.receiveShadow = true;
        if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
        scene.add(m); return m;
      };
      const ch = {
        cx: b.cx, cz: b.cz,
        hi: [mk(T2.hi.bark, b.type === 'willow' || b.type === 'oldWillow' ? this.mats.bark : this.mats.barkB, true), mk(T2.hi.fol, this.mats[T2.hi.folKey], true)],
        lo: [mk(T2.lo.bark, b.type === 'willow' || b.type === 'oldWillow' ? this.mats.bark : this.mats.barkB, false), mk(T2.lo.fol, this.mats[T2.lo.folKey], false)],
      };
      this.tris += n * (T2.hi.bark.index.count + T2.hi.fol.index.count) / 3;
      this.chunks.push(ch);
    }
    this.hiDist = Q >= 1 ? 130 : 90; this.maxDist = Q >= 1 ? 700 : 420;
  }
  setSun(dir, col) { this.uSun.value.copy(dir); this.uSunCol.value.copy(col).multiplyScalar(0.8); }
  update(t, cam) {
    this.uTime.value = t;
    for (const ch of this.chunks) {
      const d = Math.hypot(cam.position.x - ch.cx, cam.position.z - ch.cz) - 150;
      const hi = d < this.hiDist; const vis = d < this.maxDist;
      ch.hi[0].visible = ch.hi[1].visible = vis && hi; ch.lo[0].visible = ch.lo[1].visible = vis && !hi;
    }
  }
}
