import * as THREE from './three.js';
import { WORLD, WATER_Y } from './layout.js';
import { fbm, smoothstep, clamp, lerp, mulberry32, makeNoise2D } from './util.js';

// Everything beyond the walkable area, out to the haze: farmland in spring, tree lines, villages, the Bian river and
// its canals running on, the city of Kaifeng west of its wall (roofs, the wall itself, the Iron Pagoda).
const EXT = { x0: -2400, x1: 2400, z0: -2300, z1: 2300 };
const CITY_X = -257;

function meander(start, dir, len, step, amp, seed) {
  const r = mulberry32(seed); const pts = [start.slice()]; let [x, z] = start; let a = Math.atan2(dir[1], dir[0]);
  for (let s = 0; s < len; s += step) { a += (r() - 0.5) * amp; const a0 = Math.atan2(dir[1], dir[0]); a = a0 + clamp(a - a0, -0.5, 0.5); x += Math.cos(a) * step; z += Math.sin(a) * step; pts.push([x, z]); }
  return pts;
}
function segDist(px, pz, segs) {
  let best = 1e9;
  for (const s of segs) { const dx = s[2] - s[0], dz = s[3] - s[1]; const l2 = dx * dx + dz * dz || 1; const t = clamp(((px - s[0]) * dx + (pz - s[1]) * dz) / l2, 0, 1); const ex = s[0] + dx * t - px, ez = s[1] + dz * t - pz; const d = ex * ex + ez * ez - 0; if (d < best) best = d; }
  return Math.sqrt(best);
}
const inRect = (x, z, m = 0) => x > WORLD.x0 + m && x < WORLD.x1 - m && z > WORLD.z0 + m && z < WORLD.z1 - m;

export function buildOutskirts({ plan, terr, T, mats, water, Q, scene, trees }) {
  const group = new THREE.Group(); group.name = 'outskirts';
  const noise = makeNoise2D(91); const R = mulberry32(5150);
  // ---------------------------------------------------------------- rivers running on beyond the map
  const riv = plan.river; const a0 = riv[0], a1 = riv[3], b0 = riv[riv.length - 1], b1 = riv[riv.length - 4];
  const rivers = [
    { pts: meander([a0[0], a0[1]], [a0[0] - a1[0], a0[1] - a1[1]], 2200, 40, 0.18, 3), w: 46 },
    { pts: meander([b0[0], b0[1]], [b0[0] - b1[0], b0[1] - b1[1]], 2200, 40, 0.18, 4), w: 50 },
  ];
  for (const s of plan.streams) { const p = s.pts; const e = p[p.length - 1], f = p[Math.max(0, p.length - 4)]; if (!inRect(e[0], e[1], 30)) rivers.push({ pts: meander([e[0], e[1]], [e[0] - f[0], e[1] - f[1]], 2200, 40, 0.12, 7 + rivers.length), w: Math.max(8, (s.width || e[2] || 10) * 0.9) }); }
  const segs = []; for (const r of rivers) for (let i = 0; i + 1 < r.pts.length; i++) segs.push([r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1], r.w]);
  const rivDist = (x, z) => { let best = 1e9; for (const s of segs) { const dx = s[2] - s[0], dz = s[3] - s[1]; const l2 = dx * dx + dz * dz || 1; const t = clamp(((x - s[0]) * dx + (z - s[1]) * dz) / l2, 0, 1); const ex = s[0] + dx * t - x, ez = s[1] + dz * t - z; const d = Math.sqrt(ex * ex + ez * ez) - s[4] / 2; if (d < best) best = d; } return best; };
  const edgeH = (x, z) => terr.heightAt(clamp(x, WORLD.x0 + 1, WORLD.x1 - 1), clamp(z, WORLD.z0 + 1, WORLD.z1 - 1));
  const rectDist = (x, z) => Math.hypot(Math.max(WORLD.x0 - x, 0, x - WORLD.x1), Math.max(WORLD.z0 - z, 0, z - WORLD.z1));
  const isCity = (x, z) => x < CITY_X - 8;
  const heightAt = (x, z) => {
    if (inRect(x, z)) return terr.heightAt(x, z);
    const d = rectDist(x, z);
    let h = 1.7 + fbm(noise, x * 0.0016, z * 0.0016, 3) * 2.2 + fbm(noise, x * 0.012 + 40, z * 0.012, 2) * 0.35;
    if (isCity(x, z)) h = 1.9 + fbm(noise, x * 0.004, z * 0.004, 2) * 0.4;
    h = lerp(edgeH(x, z), h, smoothstep(0, 160, d));
    const e = rivDist(x, z);
    if (e < 10) h = lerp(WATER_Y - 2.2, h, smoothstep(-3, 10, e)); else h = Math.max(h, WATER_Y + 0.6);
    return h;
  };
  // ---------------------------------------------------------------- terrain
  {
    const S = Q >= 1 ? 20 : 30; const nx = Math.round((EXT.x1 - EXT.x0) / S) + 1, nz = Math.round((EXT.z1 - EXT.z0) / S) + 1;
    const pos = new Float32Array(nx * nz * 3); const keepV = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = EXT.x0 + i * S, z = EXT.z0 + j * S; const k = j * nx + i;
      let y; if (inRect(x, z)) y = terr.heightAt(x, z) - 0.6; else y = heightAt(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    }
    const idx = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const x = EXT.x0 + i * S, z = EXT.z0 + j * S; if (inRect(x, z, 4) && inRect(x + S, z + S, 4)) continue;
      const k = j * nx + i; idx.push(k, k + nx + 1, k + 1, k, k + nx, k + nx + 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97 });
    const U = { uField: { value: T.field.map }, uGrass: { value: T.grass.map }, uGrass2: { value: (T.grass2 || T.grass).map }, uRoad: { value: T.road.map }, uSoil: { value: T.soil.map } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; uniform sampler2D uField, uGrass, uGrass2, uRoad, uSoil;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `
  vec2 w = vW.xz; float ca = 0.9938, sa = 0.1104; vec2 r = vec2(ca * w.x - sa * w.y, sa * w.x + ca * w.y);
  vec2 cellSz = vec2(46.0, 120.0); vec2 c = floor(r / cellSz); vec2 f = fract(r / cellSz) * cellSz;
  float t = hh(c); float edge = min(min(f.x, cellSz.x - f.x), min(f.y, cellSz.y - f.y));
  vec2 uv = w * 0.18;
  vec3 wheat = texture2D(uGrass2, uv).rgb * vec3(0.78, 1.05, 0.62);
  vec3 young = texture2D(uGrass2, uv * 1.3).rgb * vec3(0.95, 1.1, 0.7);
  vec3 soil = texture2D(uField, uv * 0.6).rgb;
  vec3 fallow = texture2D(uGrass, uv).rgb;
  vec3 col = t < 0.45 ? wheat : t < 0.62 ? young : t < 0.85 ? soil * 0.82 : fallow * vec3(0.72, 0.74, 0.6);
  // furrows / crop rows
  float rows = 0.5 + 0.5 * sin(f.x * 6.2832 / 1.1); col *= t < 0.85 ? 0.9 + 0.12 * rows : 1.0;
  // field ridges and the odd cart track
  vec3 ridge = texture2D(uGrass, uv * 1.7).rgb * 0.95; col = mix(ridge, col, smoothstep(0.6, 1.6, edge));
  if (mod(c.y, 3.0) < 0.5) col = mix(texture2D(uRoad, uv).rgb * 1.05, col, smoothstep(1.2, 2.6, f.y));
  // city lanes
  if (vW.x < ${(CITY_X - 8).toFixed(1)}) col = mix(texture2D(uRoad, uv).rgb, texture2D(uSoil, uv).rgb, vn(w * 0.05));
  col *= 0.86 + 0.24 * vn(w * 0.004) + 0.08 * vn(w * 0.05);
  diffuseColor.rgb *= col;`);
    };
    mat.customProgramCacheKey = () => 'qmouter';
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; group.add(m);
  }
  // ---------------------------------------------------------------- water surfaces of the outer rivers
  if (water) {
    const pos = [], idx = [];
    for (const r of rivers) {
      const P = r.pts; const hw = r.w / 2 + 6;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const k = pos.length / 3; pos.push(P[i][0] - dz * hw, WATER_Y, P[i][1] + dx * hw, P[i][0] + dz * hw, WATER_Y, P[i][1] - dx * hw);
        if (i > 0) idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, water.material); m.matrixAutoUpdate = false; m.frustumCulled = false; group.add(m); water.meshes.push(m); // hidden during its own reflection pass
  }
  // ---------------------------------------------------------------- instanced props in spatial chunks (so camera & shadow culling work)
  const CH = 400; const chunks = new Map();
  const blocks = new Map(); const BK = (x, z) => Math.floor(x / 40) * 10007 + Math.floor(z / 40);
  const block = (x, z, hw, hd, ry, h, y) => { const r = Math.hypot(hw, hd); for (let ix = Math.floor((x - r) / 40); ix <= Math.floor((x + r) / 40); ix++) for (let iz = Math.floor((z - r) / 40); iz <= Math.floor((z + r) / 40); iz++) { const k = ix * 10007 + iz; let L = blocks.get(k); if (!L) blocks.set(k, (L = [])); L.push({ x, z, hw, hd, c: Math.cos(ry), s: Math.sin(ry), top: y + h }); } };
  const put = (kind, x, z, m4, color) => { const key = `${kind}|${Math.floor(x / CH)}|${Math.floor(z / CH)}`; let c = chunks.get(key); if (!c) chunks.set(key, (c = { kind, list: [] })); c.list.push([m4, color]); };
  const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(), E3 = new THREE.Euler();
  const mk = (x, y, z, ry, sx, sy, sz) => { E3.set(0, ry, 0); Q4.setFromEuler(E3); return M4.compose(V3.set(x, y, z), Q4, S3.set(sx, sy, sz)).clone(); };
  // geometry kits
  const vc = (g, col) => { const n = g.attributes.position.count; const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  const merge = (list) => { const geos = list.map((g) => g.index ? g.toNonIndexed() : g); let n = 0; for (const g of geos) n += g.attributes.position.count; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0; for (const g of geos) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; } const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(N, 3)); r.setAttribute('color', new THREE.BufferAttribute(C, 3)); return r; };
  const GEO = {};
  // a distant house: plastered walls with dark bays, and a sweeping two-slope roof with a ridge
  const house = (thatch) => {
    const P = [], C = [], tri = (a, b, c, out, col) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; const d = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2]; P.push(...a, ...(d > 0 ? b : c), ...(d > 0 ? c : b)); for (let i = 0; i < 3; i++) C.push(...col); };
    const quad = (a, b, c, d, out, col) => { tri(a, b, c, out, col); tri(a, c, d, out, col); };
    const wall = thatch ? [0.27, 0.2, 0.125] : [0.36, 0.32, 0.26], dark = [0.035, 0.025, 0.018], tile = thatch ? [0.17, 0.135, 0.08] : [0.058, 0.061, 0.066], prof = [[0, 1], [0.27, 0.8], [0.63, 0.63]], hw = 0.56, e = 0.05;
    for (const s of [-1, 1]) {
      quad([-0.5, 0, 0.5 * s], [0.5, 0, 0.5 * s], [0.5, 0.68, 0.5 * s], [-0.5, 0.68, 0.5 * s], [0, 0, s], wall); quad([0.5 * s, 0, -0.5], [0.5 * s, 0, 0.5], [0.5 * s, 0.68, 0.5], [0.5 * s, 0.68, -0.5], [s, 0, 0], wall); tri([0.5 * s, 0.68, -0.5], [0.5 * s, 0.68, 0.5], [0.5 * s, 0.98, 0], [s, 0, 0], wall);
      for (let k = -1; k <= 1; k++) quad([k * 0.31 - 0.12, 0.1, 0.506 * s], [k * 0.31 + 0.12, 0.1, 0.506 * s], [k * 0.31 + 0.12, 0.54, 0.506 * s], [k * 0.31 - 0.12, 0.54, 0.506 * s], [0, 0, s], dark);
      for (let k = 0; k < 2; k++) { const [z0, y0] = prof[k], [z1, y1] = prof[k + 1]; quad([-hw, y0, z0 * s], [hw, y0, z0 * s], [hw, y1, z1 * s], [-hw, y1, z1 * s], [0, 1, 0.3 * s], tile); }
      quad([-hw, 0.63, 0.63 * s], [hw, 0.63, 0.63 * s], [hw, 0.63 - e, 0.63 * s], [-hw, 0.63 - e, 0.63 * s], [0, 0, s], [0.03, 0.027, 0.024]);
      quad([-hw, 1.045, 0.035 * s], [hw, 1.045, 0.035 * s], [hw, 0.96, 0.05 * s], [-hw, 0.96, 0.05 * s], [0, 0, s], mulTile(tile)); quad([hw * s, 1.045, -0.035], [hw * s, 1.045, 0.035], [hw * s, 0.96, 0.05], [hw * s, 0.96, -0.05], [s, 0, 0], mulTile(tile));
    }
    quad([-hw, 1.045, -0.035], [hw, 1.045, -0.035], [hw, 1.045, 0.035], [-hw, 1.045, 0.035], [0, 1, 0], mulTile(tile));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
  };
  const mulTile = (c) => c.map((v) => v * 0.75);
  GEO.hut = house(true); GEO.home = house(false);
  GEO.wallSeg = vc(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), [0.36, 0.3, 0.22]);
  // ---------------------------------------------------------------- placement
  const N = Q >= 1 ? 1 : 0.5; let nTrees = 0; const maxTrees = Math.round(7000 * N);
  const okLand = (x, z, m = 6) => !inRect(x, z, -m) && rivDist(x, z) > 4 && x > EXT.x0 + 30 && x < EXT.x1 - 30 && z > EXT.z0 + 30 && z < EXT.z1 - 30;
  const tree = (x, z, kind, s = 1) => {
    if (nTrees >= maxTrees || !okLand(x, z, 2)) return; nTrees++;
    const y = heightAt(x, z) - 0.15; const sc = s * (0.75 + R() * 0.6);
    const tint = kind === 'willow' ? [0.95 + R() * 0.1, 1, 0.85 + R() * 0.15] : [0.8 + R() * 0.3, 0.85 + R() * 0.25, 0.75 + R() * 0.25];
    const type = kind === 'willow' ? (R() < 0.8 ? 'willow' : 'oldWillow') : kind === 'bare' ? (R() < 0.6 ? 'bare' : 'tall') : R() < 0.62 ? 'leafy' : R() < 0.55 ? 'bloom' : 'willow', models = trees.byType[type];
    trees.add(x, y, z, R() * 6.28, sc * 1.05, models[Math.floor(R() * models.length)], tint);
  };
  // willows along every river bank
  for (const r of rivers) for (let i = 0; i + 1 < r.pts.length; i++) {
    const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1]; const dx = x1 - x0, dz = z1 - z0; const l = Math.hypot(dx, dz);
    for (let s = 0; s < l; s += 9 + R() * 10) for (const side of [-1, 1]) { if (R() < 0.25) continue; const t = s / l; const off = r.w / 2 + 5 + R() * 4; tree(x0 + dx * t - dz / l * off * side, z0 + dz * t + dx / l * off * side, 'willow'); }
  }
  // villages: clusters of courtyard houses ringed by trees
  const villages = [];
  for (let k = 0; k < 400 && villages.length < 70 * N + 10; k++) {
    const x = EXT.x0 + 150 + R() * (EXT.x1 - EXT.x0 - 300), z = EXT.z0 + 150 + R() * (EXT.z1 - EXT.z0 - 300);
    if (isCity(x, z) || !okLand(x, z, 90) || rivDist(x, z) < 30 || villages.some((v) => Math.hypot(v[0] - x, v[1] - z) < 260)) continue;
    villages.push([x, z]);
    const ry = R() * 0.6 - 0.3 + (R() < 0.5 ? 0 : Math.PI / 2); const c = Math.cos(ry), s = Math.sin(ry); const n = 6 + Math.floor(R() * 12);
    for (let i = 0; i < n; i++) {
      const lx = (i % 4 - 1.5) * 22 + (R() - 0.5) * 6, lz = (Math.floor(i / 4) - 1.5) * 20 + (R() - 0.5) * 6; const hx = x + lx * c + lz * s, hz = z - lx * s + lz * c;
      if (!okLand(hx, hz, 10)) continue; const y = heightAt(hx, hz); const w = 7 + R() * 5, d = 5 + R() * 3, h = 3.6 + R() * 1.2; const thatch = R() < 0.7;
      const hr = ry + (R() < 0.3 ? Math.PI / 2 : 0); put(thatch ? 'hut' : 'home', hx, hz, mk(hx, y - 0.1, hz, hr, w, h, d), [0.9 + R() * 0.15, 0.9 + R() * 0.12, 0.9 + R() * 0.1]); block(hx, hz, w / 2 + 0.1, d / 2 + 0.1, hr, h, y);
      // courtyard wall
      const cw = w + 6; for (const [ax, az, len, rot] of [[0, -d / 2 - 4, cw, 0], [cw / 2, 0, d + 8, Math.PI / 2], [-cw / 2, 0, d + 8, Math.PI / 2]]) { const wx = hx + ax * c + az * s, wz = hz - ax * s + az * c; put('wallSeg', wx, wz, mk(wx, heightAt(wx, wz) - 0.1, wz, ry + rot, len, 1.6, 0.35), [1, 1, 1]); block(wx, wz, len / 2, 0.25, ry + rot, 1.6, heightAt(wx, wz)); }
      for (let t = 0; t < 2; t++) tree(hx + (R() - 0.5) * 26, hz + (R() - 0.5) * 26, R() < 0.5 ? 'tree' : 'bare');
    }
  }
  // tree lines along field boundaries and scattered groves
  for (let k = 0; nTrees < maxTrees && k < 30000; k++) {
    const x = EXT.x0 + R() * (EXT.x1 - EXT.x0), z = EXT.z0 + R() * (EXT.z1 - EXT.z0); if (isCity(x, z)) continue;
    const grove = fbm(noise, x * 0.004, z * 0.004, 2) > 0.25;
    if (grove) { tree(x, z, R() < 0.2 ? 'bare' : 'tree'); continue; }
    // snap to a field-boundary line (same rotated grid as the shader) and plant a short row
    const ca = 0.9938, sa = 0.1104; const rx = ca * x - sa * z, rz = sa * x + ca * z; const lx = Math.round(rx / 46) * 46; if (R() < 0.6) continue;
    for (let i = 0; i < 4; i++) { const qz = rz + i * (6 + R() * 4); const wx = ca * lx + sa * qz, wz = -sa * lx + ca * qz; tree(wx, wz, R() < 0.15 ? 'willow' : 'tree', 0.9); }
  }
  // the city west of the wall: lanes of tile roofs, the odd two-storey house, the Iron Pagoda
  const cityN = Math.round(9000 * N);
  for (let k = 0, n = 0; n < cityN && k < cityN * 4; k++) {
    const x = CITY_X - 20 - R() * 1900, z = EXT.z0 + 120 + R() * (EXT.z1 - EXT.z0 - 240); if (inRect(x, z, -8)) continue;
    const bx = Math.round(x / 9) * 9, bz = Math.round(z / 9) * 9; if (Math.abs(bz % 72) < 9 || Math.abs(bx % 81) < 9) continue; // streets
    const y = heightAt(bx, bz); const tall = R() < 0.12; const w = 7 + R() * 2.5, d = 6 + R() * 2;
    const cr = R() < 0.5 ? 0 : Math.PI / 2; put('home', bx, bz, mk(bx, y - 0.1, bz, cr, w, tall ? 6.6 : 4.2, d), [0.85 + R() * 0.2, 0.85 + R() * 0.15, 0.85 + R() * 0.12]); block(bx, bz, w / 2, d / 2, cr, tall ? 6.6 : 4.2, y); n++;
    if (R() < 0.04) tree(bx + 4, bz + 4, 'tree');
  }
  // ---------------------------------------------------------------- build instanced chunks
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.35 });
  const shadowKinds = new Set(['hut', 'home', 'wallSeg']);
  let tris = 0;
  for (const c of chunks.values()) {
    const g = GEO[c.kind]; const im = new THREE.InstancedMesh(g, mat, c.list.length);
    c.list.forEach(([m4, col], i) => { im.setMatrixAt(i, m4); im.setColorAt(i, new THREE.Color(col[0], col[1], col[2])); });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    im.castShadow = shadowKinds.has(c.kind) && Q >= 1; im.receiveShadow = true; im.layers.set(1); group.add(im);
    tris += (g.attributes.position.count / 3) * c.list.length;
  }
  // ---------------------------------------------------------------- the city wall running on north and south, with bastions
  {
    const W = plan.wall; const list = [];
    for (const [za, zb] of [[EXT.z0 + 200, W.z0 + 1], [W.z1 - 1, EXT.z1 - 200]]) {
      const zc = (za + zb) / 2, len = Math.abs(zb - za); list.push([W.x, zc, W.w, W.h, len]);
      for (let z = Math.min(za, zb) + 60; z < Math.max(za, zb); z += 90) list.push([W.x + W.w / 2 + 3, z, 6, W.h, 10]);
    }
    for (const [x, z, sx, sy, sz] of list) { const y = heightAt(x, z) - 0.5; const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy + 0.5, sz).translate(0, (sy + 0.5) / 2, 0), mats.earth); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; m.updateMatrix(); m.matrixAutoUpdate = false; m.layers.set(1); group.add(m); }
  }
  // the Iron Pagoda of Kaifeng (开宝寺塔), a landmark rising over the roofs to the north-west
  {
    const px = -980, pz = -760, y = heightAt(px, pz); const parts = [];
    for (let i = 0; i < 13; i++) { const r = 5.2 - i * 0.22, h = 3.6 - i * 0.06, y0 = 2 + i * 4.1; parts.push(vc(new THREE.CylinderGeometry(r * 0.92, r, h, 8, 1).translate(0, y0 + h / 2, 0), [0.42, 0.33, 0.27])); parts.push(vc(new THREE.CylinderGeometry(r * 1.32, r * 1.05, 0.6, 8, 1).translate(0, y0 + h + 0.3, 0), [0.3, 0.26, 0.22])); }
    parts.push(vc(new THREE.CylinderGeometry(6.4, 7.2, 2, 8, 1).translate(0, 1, 0), [0.6, 0.58, 0.54])); parts.push(vc(new THREE.ConeGeometry(1.4, 6, 8).translate(0, 2 + 13 * 4.1 + 3, 0), [0.3, 0.26, 0.2]));
    const m = new THREE.Mesh(merge(parts), mat); m.position.set(px, y, pz); m.castShadow = true; m.receiveShadow = true; m.layers.set(1); group.add(m);
  }
  // walls and the pagoda block too
  { const W = plan.wall; block(W.x, (EXT.z0 + 200 + W.z0) / 2, W.w / 2, Math.abs(W.z0 - EXT.z0 - 200) / 2, 0, W.h, 0); block(W.x, (W.z1 + EXT.z1 - 200) / 2, W.w / 2, Math.abs(EXT.z1 - 200 - W.z1) / 2, 0, W.h, 0); block(-980, -760, 7.5, 7.5, 0, 60, 0); }
  const blocked = (x, z, feetY) => { if (inRect(x, z)) return false; const L = blocks.get(BK(x, z)); if (!L) return false; for (const b of L) { const dx = x - b.x, dz = z - b.z; const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c; if (Math.abs(lx) < b.hw + 0.3 && Math.abs(lz) < b.hd + 0.3 && feetY < b.top - 0.3) return true; } return false; };
  // faint ranges of hills on the horizon, as in the background of a landscape scroll; they keep their distance from the viewer
  const hills = new THREE.Group(); hills.matrixAutoUpdate = true;
  [[2700, 95, 0.0016, 3], [3400, 210, 0.0011, 11], [4100, 330, 0.0008, 29]].forEach(([rad, top, f, seed], l) => {
    const n = 420, pos = [], nor = [], col = [], idx = [], c = [[0.1, 0.13, 0.08], [0.09, 0.13, 0.11], [0.09, 0.13, 0.14]][l];
    const h = (a) => { let v = 0, amp = 1; const p = a * rad * f; for (let o = 0; o < 6; o++) { const k = Math.round(p / a * 1.0 * 2 ** o) || 1; v += amp * Math.abs(Math.sin(a * k * 0.5 + seed * (o + 1) * 1.7)); amp *= 0.52; } return top * (0.12 + 0.88 * Math.pow(v / 2.05, 2.1) * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(a * 2 + seed)))); };
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2 + 1e-4, x = Math.cos(a), z = Math.sin(a), y = h(a), s = Math.sin(i * 2.4) * 0.35; for (const [r, yy, k] of [[rad, -60, 0.8], [rad + 60, y * 0.55, 0.9], [rad + 160, y, 1]]) { pos.push(x * r, yy, z * r); nor.push(-x * 0.6 - z * s, 0.75, -z * 0.6 + x * s); col.push(c[0] * k, c[1] * k, c[2] * k); } if (i) for (let j = 0; j < 2; j++) { const q = (i - 1) * 3 + j; idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.5, side: THREE.DoubleSide })); m.frustumCulled = false; hills.add(m);
  });
  group.add(hills);
  scene.add(group);
  return { group, hills, heightAt, blocked, tris: Math.round(tris), trees: nTrees, villages: villages.length };
}
