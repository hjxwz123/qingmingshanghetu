import * as THREE from './three.js';
import { MeshBuilder, RNG, lerp, clamp, mixc, mulc } from './util.js';
import { TreeCards } from './treecards.js';

const V3 = THREE.Vector3;
const VARIANTS = { willow: 3, oldWillow: 2, bare: 3, leafy: 2, tall: 1, bloom: 3 };
const FOL = { willow: 'willow', oldWillow: 'twigs', bare: 'twigs', leafy: 'leaves', tall: 'twigs', bloom: 'blossom' };

const PARAMS = {
  willow: { trunkH: [2.6, 3.8], trunkR: [0.26, 0.36], depth: 3, kids: [5, 4, 3], start: [0.72, 0.3, 0.3], angle: [0.7, 0.85, 0.75], len: [0, 4.2, 2.6, 1.6], rad: [0, 0.15, 0.065, 0.028], wig: 0.12, grav: [0, 0.02, -0.16, -0.26], crown: 6.2 },
  leafy: { trunkH: [2.8, 3.8], trunkR: [0.26, 0.36], depth: 3, kids: [6, 4, 3], start: [0.62, 0.3, 0.3], angle: [0.74, 0.66, 0.6], len: [0, 3.6, 2.2, 1.3], rad: [0, 0.15, 0.07, 0.03], wig: 0.16, grav: [0, 0.02, 0.0, -0.02], crown: 6.4 },
  bloom: { trunkH: [1.4, 2.1], trunkR: [0.15, 0.22], depth: 3, kids: [5, 4, 3], start: [0.6, 0.25, 0.25], angle: [0.88, 0.72, 0.6], len: [0, 2.5, 1.5, 0.9], rad: [0, 0.1, 0.05, 0.024], wig: 0.26, grav: [0, 0.05, 0.02, 0.0], crown: 4.2 },
  bare: { trunkH: [3.2, 5.0], trunkR: [0.26, 0.38], depth: 3, kids: [5, 4, 3], start: [0.55, 0.3, 0.3], angle: [0.7, 0.62, 0.55], len: [0, 4.2, 2.5, 1.5], rad: [0, 0.16, 0.075, 0.035], wig: 0.3, grav: [0, 0.03, 0.0, 0.0], crown: 7.0 },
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
  const shade = (p) => {
    const r = clamp(Math.hypot(p.x - crownC.x, (p.y - crownC.y) * 1.2, p.z - crownC.z) / crownR, 0, 1.2), up = clamp((p.y - crownC.y) / crownR * 0.5 + 0.5, 0, 1);
    return type === 'leafy' || type === 'bloom' ? lerp(0.4, 1.08, clamp((r - 0.2) / 0.8, 0, 1)) * lerp(0.7, 1.05, up) : lerp(0.75, 1.05, clamp(r, 0, 1));
  };
  const pale = seed % 3 === 0; // white apricot or pink peach
  const fcol = (p) => {
    const k = rng.next(), c = type === 'leafy' ? [0.96 + k * 0.08, 0.98 + k * 0.05, 0.86] : type === 'bloom' ? (pale ? [1, 0.97 + k * 0.03, 0.95] : [1, 0.8 + k * 0.1, 0.84 + k * 0.07]) : type === 'willow' || type === 'oldWillow' ? [0.94 + k * 0.12, 0.96, 0.8] : [0.95 + k * 0.12, 0.95 + k * 0.1, 0.92];
    return mulc(c, shade(p));
  };
  const outN = (p) => { const n = new V3().subVectors(p, crownC); n.y += crownR * 0.5; return n.normalize(); };

  const strand = (p, L, w, a, drift) => {
    const out = new V3(p.x - crownC.x, 0, p.z - crownC.z); if (out.lengthSq() < 1e-4) out.set(1, 0, 0); out.normalize();
    if (type === 'willow' || type === 'oldWillow') {
      const N = lod ? 4 : 6; const seg = L / N; const c = fcol(p), reps = Math.max(1, Math.round(L / (w * 8)));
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
          fol.v(q.x - side.x * ww, q.y - side.y * ww, q.z - side.z * ww, n.x, n.y, n.z, 0, 1 - t * reps, c);
          fol.v(q.x + side.x * ww, q.y + side.y * ww, q.z + side.z * ww, n.x, n.y, n.z, 1, 1 - t * reps, c);
        }
        for (let k = 0; k < N; k++) { const b = base + k * 2; fol.q(b, b + 1, b + 3, b + 2); }
      };
      ribbon(0); if (!lod && rng.chance(0.55)) ribbon(Math.PI / 2);
      return;
    }
    const cx = Math.cos(a) * w / 2, cz = Math.sin(a) * w / 2; const n = outN(p); const c = fcol(p); const R = lod ? 1 : 3;
    const base = fol.nv;
    for (let r = 0; r <= R; r++) {
      const t = r / R; const off = drift * t * t; const y = p.y - L * t;
      const x = p.x + out.x * off, z = p.z + out.z * off;
      fol.v(x - cx, y, z - cz, n.x, n.y, n.z, 0, 1 - t, c); fol.v(x + cx, y, z + cz, n.x, n.y, n.z, 1, 1 - t, c);
    }
    for (let r = 0; r < R; r++) { const k = base + r * 2; fol.q(k, k + 1, k + 3, k + 2); }
  };
  // a spray of foliage: along direction d, or at any angle; shaded corner by corner from its place in the crown
  const card = (p, s, d = null, cross = true) => {
    let u, v, o;
    if (d) { v = d.clone(); u = perp(v).applyAxisAngle(v, rng.range(0, Math.PI)); o = p.clone().addScaledVector(v, -0.15); }
    else { const r = new V3(rng.range(-1, 1), rng.range(-0.4, 1), rng.range(-1, 1)).normalize(); u = perp(r); v = new V3().crossVectors(r, u); o = p.clone().addScaledVector(v, -s / 2); }
    const hw = s * 0.5, k = fcol(p), e = shade(p), q = new V3();
    const quad = (uu) => {
      const i0 = fol.nv;
      for (const [a, b] of [[-hw, 0], [hw, 0], [hw, s], [-hw, s]]) { q.copy(o).addScaledVector(uu, a).addScaledVector(v, b); const n = outN(q), c = mulc(k, shade(q) / e); fol.v(q.x, q.y, q.z, n.x, n.y, n.z, a < 0 ? 0 : 1, b ? 1 : 0, c); }
      fol.q(i0, i0 + 1, i0 + 2, i0 + 3);
    };
    quad(u); if (d && !lod && cross) quad(new V3().crossVectors(v, u).normalize());
  };

  const foliageAt = (p, d, depth, last) => {
    if (type === 'willow') {
      const n = lod ? 2 : rng.int(2, 3);
      for (let k = 0; k < n; k++) strand(p.clone().add(new V3(rng.range(-0.25, 0.25), rng.range(-0.15, 0.1), rng.range(-0.25, 0.25))), rng.range(1.2, 2.9) * (lod ? 1.1 : 1), lod ? 0.2 : 0.11, rng.range(0, Math.PI), 0);
    } else if (type === 'oldWillow') {
      if (rng.chance(0.7)) strand(p, rng.range(0.9, 2.0), lod ? 0.2 : 0.11, rng.range(0, Math.PI), 0.2);
      if (!lod || rng.chance(0.5)) card(p, rng.range(1.2, 1.9) * (lod ? 1.4 : 1), d);
    } else if (type === 'leafy') {
      const n = lod ? 3 : rng.int(10, 13), w = lod ? 0.6 : 0.75;
      for (let k = 0; k < n; k++) card(p.clone().add(new V3(rng.range(-w, w), rng.range(-w * 0.7, w * 0.8), rng.range(-w, w))), rng.range(0.65, 1.15) * (lod ? 1.7 : 1), k < 3 && !lod ? childDir(d, rng.range(0.1, 0.8), rng.range(0, 6.28)) : null, false);
    } else if (type === 'bloom') {
      const n = lod ? 2 : rng.int(4, 5);
      for (let k = 0; k < n; k++) card(p.clone().add(new V3(rng.range(-0.3, 0.3), rng.range(-0.25, 0.3), rng.range(-0.3, 0.3))), rng.range(0.6, 1.0) * (lod ? 1.6 : 1), childDir(d, k ? rng.range(0.2, 1.0) : 0, rng.range(0, 6.28)), k < 1);
    } else {
      if (last || lod || rng.chance(0.55)) card(p, rng.range(1.3, 2.0) * (lod ? 1.4 : 1), d);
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
        card(tip, rng.range(1.2, 1.8) * (lod ? 1.4 : 1), sd);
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
        .replace('#include <alphatest_fragment>', `
        #ifdef USE_MAP
          #if defined(QM_HAZE) || defined(QM_SHOOT)
            vec2 tsz = vec2(textureSize(map, 0)); vec2 dxu = dFdx(vMapUv * tsz), dyu = dFdy(vMapUv * tsz); float mipL = max(0.5 * log2(max(dot(dxu, dxu), dot(dyu, dyu))), 0.0);
          #endif
          #ifdef QM_SHOOT
            diffuseColor.a *= 1.0 + mipL * 0.34;
          #endif
          float cutA = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
          #ifdef QM_HAZE
            cutA = mix(cutA, min(diffuseColor.a * QM_HAZE, 1.0), smoothstep(0.6, 2.2, mipL));
          #endif
          diffuseColor.a = cutA;
          if (diffuseColor.a < 0.02) discard;
          float qmNear = smoothstep(0.7, 2.2, length(vViewPosition)); if (qmNear < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > qmNear) discard;
        #endif`)
        // a spray is lit by its place in the crown, whichever side of the card is seen
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 sV = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float tr = pow(max(dot(-normalize(vViewPosition), sV), 0.0), 3.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * (tr * 0.45 * QM_FILL + 0.11 * QM_FILL); }`);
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
          float hang = min((1.0 - uv.y) * 0.4, 1.1);
          transformed.x += hang * hang * 0.32 * sin(uTime * 1.8 + ip.x * 0.31 + position.y * 0.6 + position.x);
          transformed.z += hang * hang * 0.26 * cos(uTime * 1.5 + ip.z * 0.27 + position.z);
        #endif` : ''}`);
    };
    return mat;
  };
  const leafMat = (tex, willow, haze = false) => {
    const map = tex.map || tex, normalMap = tex.normalMap || null;
    const m = wind(new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.8, 0.8), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.6, vertexColors: true }), willow, true);
    if (haze) m.defines.QM_HAZE = haze.toFixed(2); if (willow) m.defines.QM_SHOOT = 1; m.defines.QM_FILL = map === T.twigs.map ? '0.25' : '1.0'; // thin leaves glow with light from behind, bare twigs do not
    m.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: willow ? 0.2 : 0.35, side: THREE.DoubleSide });
    return m;
  };
  return {
    bark: wind(new THREE.MeshStandardMaterial({ map: (T.barkW || T.bark).map, normalMap: (T.barkW || T.bark).normalMap, roughnessMap: T.barkW ? T.barkW.arm : null, aoMap: T.barkW ? T.barkW.arm : null, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 1, vertexColors: true }), false),
    barkB: wind(new THREE.MeshStandardMaterial({ map: (T.barkB || T.bark).map, normalMap: (T.barkB || T.bark).normalMap, roughnessMap: T.barkB ? T.barkB.arm : null, aoMap: T.barkB ? T.barkB.arm : null, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 1, vertexColors: true }), false),
    willow: leafMat(T.willow, true), leaves: leafMat(T.leaves, false, 1.2), twigs: leafMat(T.twigs, false, 1.15), blossom: leafMat(T.blossom, false, 1.3),
  };
}

// Every tree is one entry in a list. Around the viewer trees are full models, taken from a small
// pool per model and refilled as the viewer moves; the rest of the country is drawn as cards.
const NEAR = [70, 105], POOL = 44, GRID = 35;
const SIZE = { willow: 1.35, oldWillow: 1.2, bare: 1.25, leafy: 1.3, tall: 1.0, bloom: 1.35 };
export class Trees {
  constructor(plan, T, scene, ctx, Q) {
    this.uTime = { value: 0 }; this.uSun = { value: new THREE.Vector3(0.7, 0.5, 0.4) }; this.uSunCol = { value: new THREE.Color(1, 0.93, 0.82) };
    this.mats = makeTreeMaterials(T, this.uTime, this.uSun, this.uSunCol); this.scene = scene; this.reach = NEAR[Q >= 1 ? 1 : 0];
    this.models = []; this.byType = {}; let seed = 11;
    for (const type in VARIANTS) {
      this.byType[type] = [];
      for (let v = 0; v < VARIANTS[type]; v++) {
        seed += 17; const { bark, fol, folKey } = genTree(type, seed, Q < 1), old = type === 'willow' || type === 'oldWillow';
        const M = { type, id: this.models.length, bark, fol, mats: [old ? this.mats.bark : this.mats.barkB, this.mats[folKey]], tris: (bark.index.count + fol.index.count) / 3 };
        M.pool = [bark, fol].map((g, k) => { const m = new THREE.InstancedMesh(g, M.mats[k], POOL); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; if (M.mats[k].userData.depth) m.customDepthMaterial = M.mats[k].userData.depth; scene.add(m); return m; });
        this.models.push(M); this.byType[type].push(M);
      }
    }
    this.list = []; this.grid = new Map(); this.last = new THREE.Vector3(1e9, 0, 0); this.tris = 0;
    for (const t of plan.trees) {
      const models = this.byType[t.type]; if (!models) continue; const y = ctx.heightAt(t.x, t.z), M = models[t.seed % models.length];
      this.add(t.x, y - 0.15, t.z, t.rot, t.scale * (SIZE[t.type] || 1), M); this.tris += M.tris;
      ctx.solids.push({ x: t.x, z: t.z, hw: 0.35 * t.scale, hd: 0.35 * t.scale, ry: 0, y0: -10, y1: y + 3.5, kind: 'tree' });
    }
  }
  add(x, y, z, rot, scale, model, tint = [1, 1, 1]) {
    const t = { x, y, z, rot, scale, model, tint }; this.list.push(t);
    const k = Math.floor(x / GRID) * 4096 + Math.floor(z / GRID); let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(t);
  }
  // Photograph the models and lay out the cards once all trees, near and far, are known.
  finish(renderer) {
    const fringe = { willow: [0.5, 0.55, 0.32], leaves: [0.45, 0.5, 0.3], twigs: [0.42, 0.38, 0.33], blossom: [0.86, 0.72, 0.73] };
    this.cards = new TreeCards(renderer, this.models.map((M) => ({ fringe: fringe[FOL[M.type]], parts: [{ geometry: M.bark, map: M.mats[0].map, solid: true }, { geometry: M.fol, map: M.mats[1].map, cut: FOL[M.type] === 'willow' ? 0.14 : FOL[M.type] === 'twigs' ? 0.22 : 0.4 }] })), this);
    this.cards.uniforms.uNear.value = this.reach;
    this.cards.build(this.list.map((t) => ({ x: t.x, y: t.y, z: t.z, scale: t.scale, cell: t.model.id, flip: Math.sin(t.rot * 91.7) > 0, tint: t.tint })), this.scene);
  }
  setSun(dir, col) { this.uSun.value.copy(dir); this.uSunCol.value.copy(col).multiplyScalar(0.8); }
  update(t, cam) {
    this.uTime.value = t; if (!this.cards) return;
    const p = cam.position; if (Math.hypot(p.x - this.last.x, p.z - this.last.z) < 2.5) return; this.last.copy(p); this.cards.uniforms.uEye.value.copy(p);
    const R = this.reach, near = this.models.map(() => []), g0 = Math.floor((p.x - R) / GRID), g1 = Math.floor((p.x + R) / GRID), h0 = Math.floor((p.z - R) / GRID), h1 = Math.floor((p.z + R) / GRID);
    for (let i = g0; i <= g1; i++) for (let j = h0; j <= h1; j++) for (const q of this.grid.get(i * 4096 + j) || []) { const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < R * R) near[q.model.id].push([d, q]); }
    const o = this._o || (this._o = new THREE.Object3D());
    this.models.forEach((M, k) => {
      const list = near[k]; if (list.length > POOL) list.sort((a, b) => a[0] - b[0]).length = POOL;
      list.forEach(([, q], i) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.rot, 0); o.scale.setScalar(q.scale); o.updateMatrix(); for (const m of M.pool) m.setMatrixAt(i, o.matrix); });
      for (const m of M.pool) { m.count = list.length; m.visible = list.length > 0; m.instanceMatrix.needsUpdate = true; }
    });
  }
}
