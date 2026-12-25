import * as THREE from './three.js';
import { MeshBuilder, RNG, lin, mixc, mulc, jitter, clamp, lerp, smoothstep, TAU } from './util.js';
import { WARE_MATERIAL, wareGeometries, tradeOf, fitRoom, valance, banner, paintBeam, scroll } from './shopfit.js';
import { parasol, stallAwning, vendorBench, wares, bambooBlind } from './market.js';
import { WATER_Y } from './layout.js';

// texture repeats per meter for each material
const UVS = { roof: 1 / 1.6, thatch: 0.55, wood: 0.75, plaster: 0.45, earth: 0.4, brick: 1.0, cloth: 0.7, mat: 0.6, lattice: 1, sign: 1, dark: 0.5, glow: 1, glaze: 1, banner: 1, lining: 0.45 };
// seconds, for cloth that moves in the wind
export const WIND = { value: 0 };
export const MAT_KEYS = Object.keys(UVS);

// lanterns and lit interiors: positions of every light source, for the dynamic light pool
export const LIGHTS = [];
export function lantern(K, x, y, z, col = [1.0, 0.84, 0.55], r = 0.2, cord = 0.35) {
  K.wood.cyl([x, y + r * 1.22, z], [x, y + r * 1.22 + cord, z], 0.007, 0.007, 3, [0.3, 0.26, 0.22]);
  K.wood.cyl([x, y + r * 1.02, z], [x, y + r * 1.24, z], r * 0.42, r * 0.42, 8, [0.25, 0.2, 0.17]);
  K.wood.cyl([x, y - r * 1.24, z], [x, y - r * 1.02, z], r * 0.38, r * 0.38, 8, [0.25, 0.2, 0.17]);
  K.glow.sphere(x, y, z, r, 16, 10, col, 1.25);
  if (r >= 0.14) {
    const detail = Kit.detail(K);
    const frame = [0.71, 0.48, 0.28];
    for (let i = 0; i < 8; i++) {
      const angle = TAU * i / 8;
      const rib = [];
      for (let k = 0; k <= 8; k++) {
        const phi = 0.38 + (Math.PI - 0.76) * k / 8;
        const breadth = r * Math.sin(phi);
        rib.push([x + Math.cos(angle)*breadth, y + r*1.25*Math.cos(phi), z + Math.sin(angle)*breadth, r*0.026]);
      }
      detail.wood.tube(rib, 4, frame);
    }
    detail.cloth.lathe(x, y - r*2.0, z, [[r*0.14, 0], [r*0.12, r*0.22], [r*0.048, r*0.61],
      [r*0.105, r*0.65], [r*0.048, r*0.77]], 8, [0.60, 0.14, 0.07]);
  }
  const v = new THREE.Vector3(x, y, z); if (K.glow.m) v.applyMatrix4(new THREE.Matrix4().fromArray(K.glow.m)); LIGHTS.push({ x: v.x, y: v.y, z: v.z, c: col, radius: r });
}
// ---------------------------------------------------------------- surface shading
// Song roof tiles: rows of half-round barrel tiles (筒瓦) laid over concave pan
// tiles (板瓦), each course overlapping the one below. Shaded per pixel from
// the roof's own uv (u across the slope, v up it, 1.6 m per unit), so every
// roof gets real tile relief, cavities, per-tile colour and grime without the
// geometry cost. The relief fades out before it gets small enough to shimmer.
const ROOF_COMMON = `
uniform sampler2D uQMacro;
float qmH1(float n) { return fract(sin(n * 127.1 + 31.7) * 43758.5453); }
float qmH2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
const float QM_BAY = 0.38, QM_CRS = 0.27, QM_BW = 0.40;
// m in metres (x across, y up-slope). Returns height; t = (barrel 0..1 profile, inside-barrel flag, pan 0..1 from centre, course phase)
float qmRoofH(vec2 m, out vec4 t) {
  float cu = m.x / QM_BAY;
  float xb = abs(fract(cu) - 0.5) * 2.0;
  float bi = floor(cu + 0.5), pi = floor(cu);
  float tb = clamp((xb - (1.0 - QM_BW)) / QM_BW, 0.0, 1.0);
  float prof = sqrt(max(0.0, 1.0 - (1.0 - tb) * (1.0 - tb)));
  float xp = clamp(xb / (1.0 - QM_BW), 0.0, 1.0);
  float fb = fract(m.y / QM_CRS + qmH1(bi) * 0.9);
  float fp = fract(m.y / QM_CRS + qmH1(pi + 17.0) * 0.9 + 0.5);
  float inB = step(1e-4, tb);
  float hPan = 0.034 * xp * xp + 0.022 * (1.0 - fp);
  float hBar = 0.05 + 0.055 * prof + 0.011 * (1.0 - fb);
  t = vec4(prof, inB, xp, mix(fp, fb, inB));
  return mix(hPan, hBar, inB);
}`;
const ROOF_MAP = `
vec2 qmM = vMapUv * 1.6;
vec4 qmT; float qmH0 = qmRoofH(qmM, qmT);
vec4 qmTx; float qmHx = qmRoofH(qmM + vec2(0.006, 0.0), qmTx);
vec4 qmTy; float qmHy = qmRoofH(qmM + vec2(0.0, 0.006), qmTy);
float qmAA = 1.0 - smoothstep(0.16, 0.5, max(fwidth(qmM.x / QM_BAY), fwidth(qmM.y / QM_CRS) * 0.7));
vec2 qmGrad = clamp(vec2(qmHx - qmH0, qmHy - qmH0) / 0.006, -2.6, 2.6) * qmAA;
vec3 qmN = normalize(vec3(-qmGrad, 1.0));
float qmInB = qmT.y, qmProf = qmT.x, qmXp = qmT.z, qmF = qmT.w;
// cavities: pan channels against the barrels, under each course's lip, barrel joints
float qmAO = mix(1.0, 0.34, smoothstep(0.3, 1.0, qmXp) * (1.0 - qmInB));
qmAO *= 1.0 - 0.34 * smoothstep(0.72, 1.0, qmF);
qmAO *= mix(1.0, mix(0.5, 1.0, smoothstep(0.0, 0.7, qmProf)), qmInB);
qmAO = mix(0.82, qmAO, qmAA);
// reduced-fired grey clay, tile by tile
float qmCu = qmM.x / QM_BAY;
vec2 qmId = qmInB > 0.5 ? vec2(floor(qmCu + 0.5), floor(qmM.y / QM_CRS + qmH1(floor(qmCu + 0.5)) * 0.9)) : vec2(floor(qmCu) + 31.0, floor(qmM.y / QM_CRS + qmH1(floor(qmCu) + 17.0) * 0.9 + 0.5));
float qmV = qmH2(qmId);
vec3 qmClay = vec3(0.168, 0.168, 0.166) * mix(1.0, 0.84 + 0.32 * qmV, qmAA);
qmClay *= mix(vec3(1.0), mix(vec3(1.04, 1.0, 0.95), vec3(0.96, 1.0, 1.05), qmH2(qmId * 1.7 + 3.1)), qmAA);
qmClay *= mix(1.0, mix(0.8 - 0.16 * smoothstep(0.2, 1.0, qmXp), 0.86 + 0.34 * qmProf, qmInB), qmAA); // worn crowns, dark channels
// grime and moss settle in the channels; rain streaks run down the slope
float qmStreak = texture2D(uQMacro, vec2(qmM.x * 0.55, qmM.y * 0.06)).b;
float qmMoss = smoothstep(0.5, 0.82, texture2D(uQMacro, qmM * 0.21 + 0.37).r) * (1.0 - qmInB * 0.7) * smoothstep(0.2, 0.9, qmXp + 0.3 * (1.0 - qmAA));
qmClay = mix(qmClay, qmClay * vec3(0.74, 0.82, 0.6), qmMoss * 0.55);
qmClay *= 0.84 + 0.3 * qmStreak;
qmClay *= 0.92 + 0.16 * texture2D(uQMacro, qmM * 0.031).g;
float qmGrain = dot(texture2D(map, vMapUv * 2.7).rgb, vec3(0.3, 0.59, 0.11));
qmClay *= clamp(1.0 + 1.3 * (qmGrain - 0.113), 0.75, 1.25);
diffuseColor.rgb *= qmClay * mix(1.0, qmAO, 0.45);`;

// Shared weathering for walls, timber, earth and brick: mud splashed up the
// foot of everything that stands on the ground, rain streaks down vertical
// faces, and a slow tonal drift that breaks up texture repetition.
function weather(mat, ground, macro, grime, streak, key, lift = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uQMacro = { value: macro }; sh.uniforms.uGroundH = { value: ground.tex }; sh.uniforms.uGroundR = { value: ground.rect };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vQW; varying vec3 vQN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 qwp = vec4(transformed, 1.0); vec3 qwn = objectNormal;
        #ifdef USE_INSTANCING
          qwp = instanceMatrix * qwp; qwn = mat3(instanceMatrix) * qwn;
        #endif
        vQW = (modelMatrix * qwp).xyz; vQN = normalize(mat3(modelMatrix) * qwn);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vQW; varying vec3 vQN; uniform sampler2D uQMacro, uGroundH; uniform vec4 uGroundR;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float qmGrime = 0.0;
{
  vec3 qn = normalize(vQN);
  float vert = 1.0 - abs(qn.y);
  vec2 along = vec2(dot(vQW.xz, vec2(-qn.z, qn.x)), vQW.y);
  float up = vQW.y - texture2D(uGroundH, (vQW.xz - uGroundR.xy) * uGroundR.zw).r;
  float n1 = texture2D(uQMacro, along * vec2(0.31, 0.47) + vQW.xz * 0.013).r;
  float drift = texture2D(uQMacro, vQW.xz * 0.037 + vec2(vQW.y * 0.021)).g;
  float st = texture2D(uQMacro, vec2(along.x * 0.57, along.y * 0.043)).b;
  qmGrime = (1.0 - smoothstep(0.02, 0.32 + 0.6 * n1, up)) * ${grime.toFixed(2)};
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.56, 0.5, 0.43), qmGrime);
  diffuseColor.rgb *= 1.0 - ${streak.toFixed(2)} * vert * smoothstep(0.48, 0.86, st) * smoothstep(0.25, 1.4, up);
  diffuseColor.rgb *= (0.87 + 0.26 * drift) * ${lift === 1 ? '1.0' : `vec3(${(lift * 1.06).toFixed(2)}, ${(lift * 0.97).toFixed(2)}, ${(lift * 0.84).toFixed(2)})`};
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = min(1.0, roughnessFactor + qmGrime * 0.12);');
  };
  mat.customProgramCacheKey = () => 'qmweather-' + key;
  return mat;
}
// Walls of rooms open to the street catch the lamplight after dark.
function lamplit(mat, uGlow) {
  const inner = mat.__qmHook; // the hook weather() installed (see atmosphere.js)
  mat.onBeforeCompile = (sh) => { inner.call(mat, sh); sh.uniforms.uGlow = uGlow; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.22) * uGlow * 0.55;'); };
  mat.customProgramCacheKey = () => 'qmlining'; return mat;
}
// Banners swing from their upper edge; the blue channel of the vertex colour says how freely.
function windy(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = WIND; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor = vec3(color.r);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  { float k = color.b, ph = uWind * 1.7 + position.x * 0.31 + position.z * 0.23; transformed += normal * (k * k * (0.3 * sin(ph) + 0.12) + k * 0.05 * sin(ph * 2.7 - k * 6.0)); transformed.y += k * k * 0.04 * abs(sin(ph)); }`);
  };
  mat.customProgramCacheKey = () => 'qmbanner'; return mat;
}
let _flatGround = null;
function flatGround() {
  if (!_flatGround) { const t = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; _flatGround = { tex: t, rect: new THREE.Vector4(0, 0, 0, 0) }; }
  return _flatGround;
}

export function makeMaterials(T, signTex, uGlow = { value: 0 }, ground = null) {
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...o });
  ground = ground || flatGround();
  const glow = std({ roughness: 0.55, side: THREE.DoubleSide });
  glow.onBeforeCompile = (sh) => { sh.uniforms.uGlow = uGlow; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vColor.rgb * vec3(1.0, 0.8, 0.6) * uGlow * 1.7;'); };
  glow.customProgramCacheKey = () => 'qmglow';
  const lat = std({ map: T.lattice, roughness: 0.85 });
  lat.onBeforeCompile = (sh) => { sh.uniforms.uGlow = uGlow; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.6, 0.28) * uGlow * 0.5;'); };
  lat.customProgramCacheKey = () => 'qmlattice';
  const roof = std({ map: T.roof.map, normalMap: T.roof.normalMap, roughness: 0.8 });
  roof.onBeforeCompile = (sh) => {
    sh.uniforms.uQMacro = { value: T.macro };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + ROOF_COMMON)
      .replace('#include <map_fragment>', ROOF_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.9, 0.76, qmProf * qmInB * qmAA) - 0.06 * qmMoss;')
      .replace('#include <normal_fragment_maps>', `
  vec3 qmD = texture2D(normalMap, vNormalMapUv * 2.7).xyz * 2.0 - 1.0;
  vec3 mapN = normalize(vec3(qmN.xy + qmD.xy * 0.22 * qmAA, qmN.z));
  vec3 qmW = tbn * mapN; float qmL = dot(qmW, qmW); normal = qmL > 1e-8 && qmL < 1e8 ? qmW * inversesqrt(qmL) : vec3(0.0, 0.0, 1.0); // hip roofs end in points without a direction`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= qmAO; reflectedLight.indirectSpecular *= qmAO;');
  };
  roof.customProgramCacheKey = () => 'qmroof';
  return {
    glow,
    glaze: std({ roughness: 0.25 }),
    roof,
    thatch: std({ map: T.thatch.map, normalMap: T.thatch.normalMap, roughnessMap: T.thatch.arm || null, aoMap: T.thatch.arm || null, roughness: T.thatch.arm ? 1 : 0.97, normalScale: new THREE.Vector2(1.5, 1.5) }),
    wood: weather(std({ map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.arm || null, aoMap: T.wood.arm || null, aoMapIntensity: 0.7, roughness: T.wood.arm ? 1 : 0.78 }), ground, T.macro, 0.5, 0.08, 'wood', 1.55),
    plaster: weather(std({ map: T.plaster.map, normalMap: T.plaster.normalMap, roughnessMap: T.plaster.arm || null, roughness: T.plaster.arm ? 1 : 0.93 }), ground, T.macro, 0.72, 0.17, 'plaster'),
    lining: lamplit(weather(std({ map: T.plaster.map, normalMap: T.plaster.normalMap, roughness: 0.93 }), ground, T.macro, 0.2, 0.1, 'plaster'), uGlow),
    earth: weather(std({ map: (T.rammed || T.earth).map, normalMap: (T.rammed || T.earth).normalMap, roughnessMap: (T.rammed || T.earth).arm || null, aoMap: (T.rammed || T.earth).arm || null, roughness: 1 }), ground, T.macro, 0.45, 0.1, 'earth'),
    brick: weather(std({ map: T.brick.map, normalMap: T.brick.normalMap, roughness: 0.9 }), ground, T.macro, 0.6, 0.12, 'brick'),
    cloth: std({ map: T.cloth.map, normalMap: T.cloth.normalMap, roughness: 0.92, side: THREE.DoubleSide }),
    mat: std({ map: T.mat.map, normalMap: T.mat.normalMap, roughness: 0.92, side: THREE.DoubleSide }),
    lattice: lat,
    sign: std({ map: signTex, roughness: 0.75 }),
    dark: std({ roughness: 1 }),
    pot: std({ roughness: 0.5 }),
    banner: windy(std({ map: signTex, roughness: 0.85, side: THREE.DoubleSide })),
  };
}

const _instM = new THREE.Matrix4();
export class Kit {
  constructor(cellX = 120, cellZ = 200) {
    this.cx = cellX; this.cz = cellZ;
    this.cells = new Map();
    this.steamSources = [];
    this.detailCells = new Map();
    this.instCells = new Map();
  }
  // A fitting repeated across town, placed by a matrix in the cell's current local space.
  static instance(c, kind, local, tint = null) {
    const m = _instM; if (c.wood.m) m.fromArray(c.wood.m).multiply(local); else m.copy(local);
    const e = m.elements; const key = Math.floor(e[12] / 32) + ',' + Math.floor(e[14] / 32);
    let cell = c.kit.instCells.get(key); if (!cell) c.kit.instCells.set(key, cell = {});
    const arr = cell[kind] || (cell[kind] = []); for (let i = 0; i < 16; i++) arr.push(e[i]);
    if (tint) (arr.tint || (arr.tint = [])).push(tint[0], tint[1], tint[2]);
  }
  at(x, z) {
    const i = Math.floor((x + 520) / this.cx), j = Math.floor((z + 320) / this.cz); const k = i * 100 + j;
    let c = this.cells.get(k);
    if (!c) { c = { kit: this }; for (const m of MAT_KEYS) { const b = new MeshBuilder(null, 256); b.uvScale = UVS[m]; c[m] = b; } this.cells.set(k, c); }
    return c;
  }
  static push(c, x, y, z, ry) { for (const m of MAT_KEYS) c[m].pushTR(x, y, z, ry); }
  static pushM(c, m4) { for (const m of MAT_KEYS) c[m].push(m4); }
  static pop(c) { for (const m of MAT_KEYS) c[m].pop(); }
  // Close-up fittings share material batches within a small area of town.
  static detail(c) {
    const matrix = c.wood.m;
    const key = Math.floor((matrix?.[12] || 0)/32) + ',' + Math.floor((matrix?.[14] || 0)/32);
    const cells = c.kit.detailCells;
    let cell = cells.get(key);
    if (!cell) {
      cell = {};
      for (const material of ['wood', 'cloth', 'mat', 'dark', 'glaze', 'sign']) {
        cell[material] = new MeshBuilder(null, 64);
        cell[material].uvScale = UVS[material];
      }
      cells.set(key, cell);
    }
    for (const b of Object.values(cell)) b.m = matrix;
    return cell;
  }
  build(materials, group, details = []) {
    let tris = 0;
    // Static geometry never changes once on the GPU: drop each builder as soon
    // as its geometry exists, and the CPU-side arrays once they are uploaded.
    const release = function () { this.array = null; };
    const addCell = (cell, parent) => {
      for (const m of MAT_KEYS) {
        const b = cell[m];
        if (!b) continue;
        cell[m] = null;
        if (b.empty) continue;
        const geometry = b.toGeometry();
        for (const k in geometry.attributes) geometry.attributes[k].onUpload(release);
        geometry.index.onUpload(release);
        const mesh = new THREE.Mesh(geometry, materials[m]);
        mesh.castShadow = !['sign', 'lattice', 'dark', 'glow'].includes(m);
        mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        tris += b.ni / 3; parent.add(mesh);
      }
    };
    for (const cell of this.cells.values()) addCell(cell, group);
    for (const cell of this.detailCells.values()) {
      const batch = new THREE.Group();
      addCell(cell, batch);
      if (batch.children.length === 0) continue;
      group.add(batch);
      details.push({ batch, bounds: new THREE.Box3().setFromObject(batch) });
    }
    const geos = instGeometries(), matFor = { tile: materials.dark, rafter: materials.wood, base: materials.dark };
    for (const k in WARE_MATERIAL) matFor[k] = materials[WARE_MATERIAL[k]];
    const v = new THREE.Vector3();
    for (const cell of this.instCells.values()) {
      const batch = new THREE.Group(), bounds = new THREE.Box3();
      for (const kind in cell) {
        const arr = cell[kind], n = arr.length / 16;
        const mesh = new THREE.InstancedMesh(geos[kind], matFor[kind], n);
        mesh.instanceMatrix.array.set(arr); mesh.instanceMatrix.needsUpdate = true; if (arr.tint) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(arr.tint), 3);
        for (let i = 0; i < n; i++) bounds.expandByPoint(v.set(arr[i * 16 + 12], arr[i * 16 + 13], arr[i * 16 + 14]));
        mesh.castShadow = kind === 'tile' || kind === 'rafter'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.computeBoundingSphere();
        tris += (geos[kind].index.count / 3) * n; batch.add(mesh);
      }
      group.add(batch); bounds.expandByScalar(1.5); details.push({ batch, bounds });
    }
    this.instCells.clear(); this.cells.clear(); this.detailCells.clear();
    return tris;
  }
}

// ---------------------------------------------------------------- palette
const C = {
  roof: lin(0xffffff, 0.92), ridge: lin(0x3a3a38), wood: [0.95, 0.9, 0.84], woodDark: [0.62, 0.55, 0.5], red: [0.98, 0.37, 0.36], green: [0.42, 0.75, 0.6],
  plaster: [0.95, 0.93, 0.9], dado: [0.62, 0.55, 0.46], interior: [0.32, 0.29, 0.26], soffit: [0.6, 0.52, 0.45], earth: [1, 1, 1], brick: [0.95, 0.95, 0.95],
  thatchUnder: [0.45, 0.4, 0.33], dark: lin(0x120e0b), mud: [1.0, 0.94, 0.86], white: [1, 1, 1],
};

// ---------------------------------------------------------------- roofs
// Barrel tile ends expose a hollow half-round lip above the rafter tails.
// Tile ends and rafter tails along a tiled eave, placed as instances of one
// shared shape each (see Kit.instance). The tile ends sit on the barrel rows of
// the roof shader: every 0.38 m from the roof's centre line.
const _im = new THREE.Matrix4(), _ix = new THREE.Vector3(), _iy = new THREE.Vector3(), _iz = new THREE.Vector3(), _iup = new THREE.Vector3(0, 1, 0);
function placeAlong(K, kind, a, b) {
  _iz.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = _iz.length(); if (len < 0.03) return; _iz.multiplyScalar(1 / len);
  _ix.crossVectors(_iup, _iz).normalize(); _iy.crossVectors(_iz, _ix);
  _im.set(_ix.x, _iy.x, _iz.x * len, a[0], _ix.y, _iy.y, _iz.y * len, a[1], _ix.z, _iy.z, _iz.z * len, a[2], 0, 0, 0, 1);
  Kit.instance(K, kind, _im);
}
function eaveTiles(K, halfWidth, halfDepth, sign, heightAt, inset) {
  const kmax = Math.floor((halfWidth - 0.25) / 0.38);
  for (let i = 0; i <= 2 * kmax; i++) {
    const x = (i - kmax) * 0.38;
    // Shorten the outer tiles where the hip turns.
    const run = Math.min(inset, halfWidth - Math.abs(x) - 0.08);
    if (run < 0.08) continue;
    placeAlong(K, 'tile', [x, heightAt(x, -0.11), sign * (halfDepth + 0.11)], [x, heightAt(x, run), sign * (halfDepth - run)]);
    if (i % 2 === 0) placeAlong(K, 'rafter', [x, heightAt(x, 0) - 0.23, sign * halfDepth], [x, heightAt(x, run) - 0.23, sign * (halfDepth - run)]);
  }
}
// shared shapes for the instanced fittings, in their own unit space
let _instGeo = null;
function instGeometries() {
  if (_instGeo) return _instGeo;
  const t = new MeshBuilder(null, 128); t.uvScale = 1;
  const clay = lin(0x4e5254), lipC = lin(0x656967), R = 0.076, r = 0.056;
  const P = (a, rad, z) => [Math.cos(a) * rad, Math.sin(a) * rad + 0.015, z];
  for (let j = 0; j < 6; j++) {
    const a = j * Math.PI / 6, b = (j + 1) * Math.PI / 6;
    t.quad(P(a, R, 0), P(b, R, 0), P(b, R, 1), P(a, R, 1), clay);   // barrel shell, z = 0 at the eave end
    t.quad(P(b, r, 0), P(b, R, 0), P(a, R, 0), P(a, r, 0), lipC);   // end ring facing out over the eave
    t.tri([0, 0.015, 0.006], P(b, r, 0.006), P(a, r, 0.006), mulc(clay, 0.8)); t.tri([0, 0.015, 0], P(b, 0.022, 0), P(a, 0.022, 0), lipC); // 瓦当: closed end with a raised boss
  }
  const w = new MeshBuilder(null, 64); w.uvScale = 0.75;
  w.box(0, -0.06, 0.5, 0.095, 0.12, 1, C.woodDark);
  const s = new MeshBuilder(null, 128); s.uvScale = 1;
  s.lathe(0, 0, 0, [[0.192, 0], [0.19, 0.03], [0.169, 0.08], [0.146, 0.12], [0.138, 0.14], [0, 0.14]], 10, [0.2, 0.195, 0.18]);
  _instGeo = { tile: t.toGeometry(), rafter: w.toGeometry(), base: s.toGeometry(), ...wareGeometries(MeshBuilder) };
  return _instGeo;
}

function ridgeFinial(K, x, y, sign) {
  // The flared, notched tail is a closed relief with a raised centre rib.
  const outline = [[-0.43, 0.05], [0.26, 0.05], [0.43, 0.32], [0.41, 0.60],
    [0.23, 0.89], [0.32, 1.26], [0.51, 1.49], [0.16, 1.39], [-0.08, 1.12],
    [-0.19, 0.81], [-0.32, 0.97], [-0.36, 0.69], [-0.27, 0.43], [-0.49, 0.35]];
  const points = outline.map(([u, v]) => new THREE.Vector2(u, v));
  const triangles = THREE.ShapeUtils.triangulateShape(points, []);
  const P = (i, side) => [x + sign*outline[i][0], y + outline[i][1], side*0.155];
  const glaze = lin(0x4e5551), edge = lin(0x686f66);
  for (const side of [-1, 1]) {
    for (const [a, b, c] of triangles) {
      if (sign*side > 0) K.dark.tri(P(a, side), P(b, side), P(c, side), glaze);
      else K.dark.tri(P(c, side), P(b, side), P(a, side), glaze);
    }
    const rib = [[-0.24, 0.28, 0.065], [0.09, 0.49, 0.074], [0.02, 0.86, 0.046], [0.21, 1.27, 0.018]];
    K.dark.tube(rib.map(([u,v,r]) => [x + sign*u, y + v, side*0.16, r]), 7, edge);
  }
  for (let i = 0; i < outline.length; i++) {
    const j = (i+1) % outline.length;
    const p = [P(i, -1), P(j, -1), P(j, 1), P(i, 1)];
    K.dark.quad(...(sign > 0 ? p : p.reverse()), edge);
  }
}
// Builds a curved roof in local coords. w,d = wall rectangle; type gable|hip|xieshan; mat roof|thatch.
export function roof(K, r) {
  const thatch = r.mat === 'thatch';
  const B = K[r.mat]; const Bu = thatch ? K.thatch : K.wood;
  const X = r.w / 2 + r.o, Z = r.d / 2 + r.o;
  const H = r.pitch * Z;
  const prof = (t) => 0.36 * t + 0.64 * t * t;
  const yq = (q) => r.eaveY + H * prof(clamp(q / Z, 0, 1));
  const type = r.type;
  const g = type === 'xieshan' ? Math.min(Z * 0.5, X * 0.36) : 0;
  const Rr = type === 'hip' ? Math.max(0, X - Z) : type === 'xieshan' ? X - g : X;
  const Lc = thatch ? 0 : type === 'gable' ? (r.lift ?? 0.6) * 0.25 : (r.lift ?? 0.6);
  const lift = (x, z) => { const a = Math.abs(x) / X, b = Math.abs(z) / Z; return Lc * a * a * a * b * b * b; };
  const xm = (q) => (type === 'gable' ? X : Math.max(X - q, Rr));
  const uvs = B.uvScale; const th = thatch ? 0.34 : 0.17;
  const tint = r.tint || C.roof; const soff = thatch ? C.thatchUnder : C.soffit;
  const NQ = thatch ? 5 : 7;
  const qs = []; for (let i = 0; i <= NQ; i++) qs.push(Z * i / NQ);
  if (g > 0) { let k = 0; while (k < qs.length && qs[k] < g) k++; if (Math.abs(qs[k] - g) > 0.05 && Math.abs(qs[k - 1] - g) > 0.05) qs.splice(k, 0, g); else if (Math.abs(qs[k] - g) <= 0.05) qs[k] = g; else qs[k - 1] = g; }
  const arc = [0]; for (let i = 1; i < qs.length; i++) arc.push(arc[i - 1] + Math.hypot(qs[i] - qs[i - 1], yq(qs[i]) - yq(qs[i - 1])));
  const NU = Math.max(4, Math.round((2 * X) / 1.5));
  const rows = qs.length - 1;
  const eaveDark = (j) => (thatch ? 1 : 1 - 0.18 * (1 - j / rows));
  for (const sz of [1, -1]) {
    const P = (i, j, o, dy) => { const q = qs[j]; const m = xm(q); const x = -m + (2 * m * i) / NU; const z = sz * (Z - q); o[0] = x; o[1] = yq(q) + lift(x, z) + dy; o[2] = z; o[3] = x * uvs * sz; o[4] = arc[j] * uvs; };
    B.grid(NU, rows, (i, j, o) => P(i, j, o, 0), tint, sz < 0, (i, j) => mulc(tint, eaveDark(j)));
    Bu.grid(NU, rows, (i, j, o) => P(i, j, o, -th), soff, sz > 0);
    // eave fascia
    const a = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0];
    for (let i = 0; i < NU; i++) {
      P(i, 0, a, 0); P(i + 1, 0, b, 0);
      if (sz > 0) Bu.quad([a[0], a[1] - th, a[2]], [b[0], b[1] - th, b[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], thatch ? soff : C.woodDark);
      else Bu.quad([b[0], b[1] - th, b[2]], [a[0], a[1] - th, a[2]], [a[0], a[1], a[2]], [b[0], b[1], b[2]], thatch ? soff : C.woodDark);
    }
    if (!thatch) { // tile ends and rafter tails along every tiled eave (close-range detail batch)
      eaveTiles(K, X, Z, sz, (x, q) => yq(q) + lift(x, sz*(Z-q)), Math.min(0.95, r.o));
    }
    // gable / xieshan side edge strip along x = ±m (rows whose edge is vertical-ish)
    if (type !== 'hip') {
      for (const sx of [1, -1]) for (let j = 0; j < rows; j++) {
        const q0 = qs[j], q1 = qs[j + 1]; if (type === 'xieshan' && q0 < g - 1e-3) continue;
        const x0 = sx * xm(q0), x1 = sx * xm(q1), z0 = sz * (Z - q0), z1 = sz * (Z - q1);
        const y0 = yq(q0) + lift(x0, z0), y1 = yq(q1) + lift(x1, z1);
        const p0 = [x0, y0, z0], p1 = [x1, y1, z1], p2 = [x1, y1 - th - 0.12, z1], p3 = [x0, y0 - th - 0.12, z0];
        if (sx * sz > 0) Bu.quad(p3, p2, p1, p0, thatch ? soff : C.woodDark); else Bu.quad(p2, p3, p0, p1, thatch ? soff : C.woodDark);
      }
    }
  }
  if (type !== 'gable') {
    const pTop = type === 'hip' ? Math.min(Z, X) : g;
    const ps = qs.filter((q) => q <= pTop + 1e-4);
    const parc = arc.slice(0, ps.length);
    const NZ = Math.max(3, Math.round((2 * Z) / 1.5));
    for (const sx of [1, -1]) {
      const P = (k, j, o, dy) => { const p = ps[j]; const zm = Z - p; const z = -zm + (2 * zm * k) / NZ; const x = sx * (X - p); o[0] = x; o[1] = yq(p) + lift(x, z) + dy; o[2] = z; o[3] = -z * uvs * sx; o[4] = parc[j] * uvs; };
      B.grid(NZ, ps.length - 1, (k, j, o) => P(k, j, o, 0), tint, sx > 0, (k, j) => mulc(tint, eaveDark(j * rows / Math.max(1, ps.length - 1))));
      Bu.grid(NZ, ps.length - 1, (k, j, o) => P(k, j, o, -th), soff, sx < 0);
      const a = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0];
      for (let k = 0; k < NZ; k++) {
        P(k, 0, a, 0); P(k + 1, 0, b, 0);
        if (sx < 0) Bu.quad([a[0], a[1] - th, a[2]], [b[0], b[1] - th, b[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], thatch ? soff : C.woodDark);
        else Bu.quad([b[0], b[1] - th, b[2]], [a[0], a[1] - th, a[2]], [a[0], a[1], a[2]], [b[0], b[1], b[2]], thatch ? soff : C.woodDark);
      }
    }
  }
  // pediment (山花) for xieshan
  if (type === 'xieshan') {
    const Xg = X - g;
    for (const sx of [1, -1]) {
      const xp = sx * (Xg - 0.3); const top = [];
      const up = qs.filter((q) => q >= g - 1e-4);
      for (const q of up) top.push([xp, yq(q) - th, Z - q]);
      for (let i = up.length - 2; i >= 0; i--) top.push([xp, yq(up[i]) - th, -(Z - up[i])]);
      const base = [xp, yq(g) - th, 0];
      for (let i = 0; i < top.length - 1; i++) {
        if (sx > 0) K.wood.tri(base, top[i + 1], top[i], [0.82, 0.76, 0.7]); else K.wood.tri(base, top[i], top[i + 1], [0.82, 0.76, 0.7]);
      }
      // base sill
      K.wood.box(xp, yq(g) - th - 0.25, 0, 0.18, 0.25, 2 * (Z - g), C.woodDark);
    }
  }
  // gable barge boards (博风板)
  if (type === 'gable') {
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) for (let j = 0; j < rows; j++) {
        const q0 = qs[j], q1 = qs[j + 1]; const x = sx * (X + 0.03);
        const z0 = sz * (Z - q0), z1 = sz * (Z - q1); const y0 = yq(q0) + lift(x, z0) + 0.04, y1 = yq(q1) + lift(x, z1) + 0.04;
        const p0 = [x, y0, z0], p1 = [x, y1, z1], p2 = [x, y1 - 0.42, z1], p3 = [x, y0 - 0.42, z0];
        if (sx * sz > 0) Bu.quad(p3, p2, p1, p0, thatch ? soff : C.woodDark); else Bu.quad(p2, p3, p0, p1, thatch ? soff : C.woodDark);
      }
    }
  }
  // ridges
  const yR = yq(Z);
  if (thatch) {
    if (Rr > 0.2) K.thatch.cyl([-Rr - 0.1, yR - 0.05, 0], [Rr + 0.1, yR - 0.05, 0], 0.34, 0.34, 7, mulc(C.thatchUnder, 1.4), true);
    else K.thatch.sphere(0, yR, 0, 0.45, 6, 4, mulc(C.thatchUnder, 1.4));
  } else {
    const rc = C.ridge;
    if (Rr > 0.2) {
      const length = 2*Rr + (type === 'gable' ? 0.20 : 0.50);
      K.dark.box(0, yR-0.15, 0, length, 0.31, 0.35, lin(0x4c504e));
      K.dark.cyl([-length/2, yR+0.16, 0], [length/2, yR+0.16, 0], 0.18, 0.18, 12, lin(0x626665), true);
    }
    // ridge-end ornaments
    for (const sx of [1, -1]) {
      const xe = sx * (Rr + (type === 'gable' ? 0.0 : 0.15));
      if (r.chiwen) ridgeFinial(K, xe, yR, sx);
      else { // 蝎子尾: the ridge's end tiles sweep up and curl outward
        const tail = [[-0.45, 0.02, 0.17], [-0.15, 0.06, 0.17], [0.08, 0.14, 0.16], [0.26, 0.3, 0.14], [0.36, 0.48, 0.11], [0.37, 0.6, 0.085], [0.31, 0.68, 0.06]];
        K.dark.tube(tail.map(([u, v, rr]) => [xe + sx * u, yR + v, 0, rr]), 7, lin(0x4a4e4c), 0.5, lin(0x5b5f5c));
        K.dark.box(xe - sx * 0.2, yR - 0.02, 0, 0.5, 0.22, 0.34, lin(0x4c504e));
      }
    }
    // hip ridges
    if (type !== 'gable') {
      const qEnd = type === 'hip' ? Math.min(Z, X) : g;
      const hq = qs.filter((q) => q <= qEnd + 1e-4);
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        for (let j = 0; j < hq.length - 1; j++) {
          const q0 = hq[j], q1 = hq[j + 1];
          const x0 = sx * (X - q0), x1 = sx * (X - q1), z0 = sz * (Z - q0), z1 = sz * (Z - q1);
          K.roof.beam([x0, yq(q0) + lift(x0, z0) + 0.13, z0], [x1, yq(q1) + lift(x1, z1) + 0.13, z1], 0.26, 0.26, rc);
        }
        // upturned tip
        const xa = sx * X, za = sz * Z; K.roof.beam([xa, yq(0) + lift(xa, za) + 0.13, za], [xa + sx * 0.25, yq(0) + lift(xa, za) + 0.38, za + sz * 0.25], 0.2, 0.2, rc);
      }
      if (type === 'xieshan') {
        const Xg = X - g; const up = qs.filter((q) => q >= g - 1e-4);
        for (const sx of [1, -1]) for (const sz of [1, -1]) for (let j = 0; j < up.length - 1; j++) {
          const x = sx * (Xg - 0.05);
          K.roof.beam([x, yq(up[j]) + 0.12, sz * (Z - up[j])], [x, yq(up[j + 1]) + 0.12, sz * (Z - up[j + 1])], 0.24, 0.24, rc);
        }
      }
    }
  }
  return { ridgeY: yR, X, Z, yq, th };
}

// ---------------------------------------------------------------- signs
export function signQuad(K, atlas, id, cx, cy, cz, width, ry = 0, both = true) {
  const s = atlas.map[id]; if (!s) return 0;
  const h = width / s.aspect; const [u0, v0, u1, v1] = s.uv;
  const c = Math.cos(ry), sn = Math.sin(ry);
  const P = (lx, ly, lz) => [cx + lx * c + lz * sn, cy + ly, cz - lx * sn + lz * c];
  const hw = width / 2;
  K.sign.quad(P(-hw, 0, 0.035), P(hw, 0, 0.035), P(hw, h, 0.035), P(-hw, h, 0.035), C.white, [u0, v0, u1, v1]);
  if (both) K.sign.quad(P(hw, 0, -0.035), P(-hw, 0, -0.035), P(-hw, h, -0.035), P(hw, h, -0.035), C.white, [u0, v0, u1, v1]);
  K.wood.boxR(cx, cy - 0.03, cz, width + 0.08, h + 0.06, 0.06, ry, C.woodDark);
  return h;
}

// ---------------------------------------------------------------- small furniture & props (local coords)
export function table(K, x, z, ry, rng, withBench = true) {
  const c = Math.cos(ry), s = Math.sin(ry); const T = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const wc = mulc(C.wood, rng.range(0.6, 0.85));
  K.wood.boxR(x, 0.74, z, 1.25, 0.06, 0.72, ry, wc);
  for (const [lx, lz] of [[-0.55, -0.3], [0.55, -0.3], [0.55, 0.3], [-0.55, 0.3]]) { const p = T(lx, lz); K.wood.box(p[0], 0, p[1], 0.06, 0.74, 0.06, wc); }
  if (withBench) for (const lz of [-0.62, 0.62]) { const p = T(0, lz); K.wood.boxR(p[0], 0.43, p[1], 1.2, 0.05, 0.24, ry, wc); for (const lx of [-0.5, 0.5]) { const q = T(lx, lz); K.wood.box(q[0], 0, q[1], 0.05, 0.43, 0.18, wc); } }
  // a bowl or jug
  if (withBench && rng.chance(0.7)) {
    Kit.push(K, x, 0.8, z, ry);
    wares(Kit.detail(K), 0, 0, 0, 1.15, 0.64, rng, 'tea');
    Kit.pop(K);
  }
}
function jar(K, x, y, z, s, col) { K.earth.lathe(x, y, z, [[0, 0], [0.18 * s, 0.02], [0.27 * s, 0.25 * s], [0.25 * s, 0.5 * s], [0.13 * s, 0.62 * s], [0.14 * s, 0.7 * s], [0, 0.7 * s]], 8, col || [0.55, 0.42, 0.32]); }
function basket(K, x, y, z, r, h, col) { K.mat.lathe(x, y, z, [[0, 0], [r * 0.8, 0.01], [r, h], [r * 0.95, h], [0, h * 0.7]], 8, col || [0.9, 0.85, 0.7]); }
function goods(K, x, y, z, w, d, rng) {
  const n = rng.int(3, 7);
  for (let i = 0; i < n; i++) {
    const px = x + rng.range(-w / 2 + 0.15, w / 2 - 0.15), pz = z + rng.range(-d / 2 + 0.12, d / 2 - 0.12); const k = rng.next();
    if (k < 0.35) basket(K, px, y, pz, rng.range(0.12, 0.2), rng.range(0.1, 0.2), jitter([0.85, 0.78, 0.6], rng, 0.15));
    else if (k < 0.6) jar(K, px, y, pz, rng.range(0.4, 0.6));
    else if (k < 0.8) K.cloth.box(px, y, pz, rng.range(0.15, 0.3), rng.range(0.08, 0.2), rng.range(0.15, 0.3), jitter(rng.pick([[0.8, 0.75, 0.6], [0.5, 0.3, 0.2], [0.35, 0.45, 0.55], [0.7, 0.2, 0.15]]), rng, 0.15));
    else K.dark.sphere(px, y + 0.08, pz, 0.09, 5, 3, rng.pick([[0.5, 0.25, 0.1], [0.45, 0.4, 0.15], [0.6, 0.5, 0.3]]));
  }
}
export { goods, jar, basket };

// ---------------------------------------------------------------- 彩楼欢门 (decorated gateway of poles)
export function caiLou(K, W, H, zf, rng) {
  const nP = Math.max(5, Math.round(W / 0.85));
  const pole = (a, b, c, w = 0.09) => K.wood.beam(a, b, w, w, c);
  const reds = [[1.5, 0.35, 0.3], [0.35, 0.75, 0.5], [1.3, 1.0, 0.35]];
  const heights = [];
  for (let i = 0; i <= nP; i++) { const x = -W / 2 + (i * W) / nP; const t = 1 - Math.abs(x) / (W / 2); heights.push(H * (0.62 + 0.38 * Math.pow(t, 0.6)) + rng.range(-0.25, 0.25)); }
  for (const pz of [zf, zf + 1.05]) {
    for (let i = 0; i <= nP; i++) {
      const x = -W / 2 + (i * W) / nP, h = heights[i];
      const col = i % 3 === 0 ? mulc(C.red, 0.85) : C.wood;
      pole([x, Math.abs(x) < W/2-1 ? 3.50 : -0.30, pz], [x, h, pz], col, i === 0 || i === nP ? 0.14 : 0.08);
      // decorated tips
      K.cloth.box(x, h - 0.1, pz, 0.22, 0.32, 0.22, reds[(i + (pz > zf ? 1 : 0)) % 3]);
      pole([x, h + 0.2, pz], [x + rng.range(-0.15, 0.15), h + 0.75, pz], C.woodDark, 0.04);
    }
    // horizontal bars
    for (let y = 0.7; y < H; y += 0.72) {
      const door = y < 3.4; let a = -1;
      for (let i = 0; i <= nP; i++) {
        const x = -W / 2 + (i * W) / nP; const ok = heights[i] > y + 0.2 && !(door && Math.abs(x) < W / 2 - 1.0);
        if (ok && a < 0) a = i;
        if ((!ok || i === nP) && a >= 0) { const e = ok ? i : i - 1; if (e > a) pole([-W / 2 + (a * W) / nP, y, pz], [-W / 2 + (e * W) / nP, y, pz], C.wood, 0.06); a = -1; }
      }
    }
    // diagonal braces in upper tiers
    for (let i = 0; i < nP; i++) {
      const x0 = -W / 2 + (i * W) / nP, x1 = -W / 2 + ((i + 1) * W) / nP; const hm = Math.min(heights[i], heights[i + 1]) - 0.4;
      if (hm > 4) pole([x0, 3.6, pz], [x1, hm, pz], C.woodDark, 0.045);
    }
  }
  // tie the two planes
  for (let i = 0; i <= nP; i += 2) { const x = -W / 2 + (i * W) / nP; for (let y = 3.6; y < heights[i] - 0.3; y += 1.44) pole([x, y, zf], [x, y, zf + 1.05], C.wood, 0.06); }
  // Silk swags drape from the upright poles. Keep the centre clear for
  // the wine shop's suspended plaque and the doorway beneath it.
  const silk = lin(0xb35a44), lining = lin(0xdbb780), green = lin(0x53776b);
  for (const side of [-1, 1]) {
    for (let tier = 0; tier < 2; tier++) {
      const dye = tier ? green : silk;
      const point = (t, v) => {
        const dip = Math.sin(Math.PI*t);
        return [side*W*(0.055 + t*0.445),
          lerp(H*(0.84-tier*0.16), H*(0.60-tier*0.11), t) - dip*(0.9+0.28*v) - 0.22*v,
          zf+1.15 + dip*(0.13+0.05*Math.sin(t*Math.PI*10)) + 0.04*v];
      };
      for (let i = 0; i < 16; i++) {
        const a = i/16, b = (i+1)/16;
        K.cloth.quad(point(a,0.82), point(b,0.82), point(b,0), point(a,0), dye);
        K.cloth.quad(point(a,1), point(b,1), point(b,0.82), point(a,0.82), lining);
      }
    }
    const x = side*(W/2-0.28), top = H*0.60;
    for (let j = 0; j < 6; j++) {
      const tail = (k, end) => [x+side*(0.19*Math.sin(k*0.75)+end*0.26),
        top-k*0.32-end*(k/6)*0.14, zf+1.18+0.12*Math.sin(k*1.0)];
      K.cloth.quad(tail(j+1,0),tail(j+1,1),tail(j,1),tail(j,0),silk);
    }
    lantern(K, x-side*0.21, 4.1, zf+1.07, [1.0,0.69,0.30],0.28,0.33);
  }
  K.wood.box(0,3.35,zf+1.05,W+0.12,0.18,0.17,C.red);
  return heights;
}

// ---------------------------------------------------------------- generic Song timber building
// ---------------------------------------------------------------- interiors: furniture by kind of building (ground floor, local coords, y0 = floor)
function stool(K, x, y0, z, c) { K.wood.box(x, y0 + 0.42, z, 0.36, 0.04, 0.36, c); for (const [dx, dz] of [[-0.14, -0.14], [0.14, -0.14], [0.14, 0.14], [-0.14, 0.14]]) K.wood.box(x + dx, y0, z + dz, 0.04, 0.42, 0.04, c); }
function sqTable(K, x, y0, z, sz, c) { K.wood.box(x, y0 + 0.74, z, sz, 0.05, sz, c); for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.wood.box(x + dx * (sz / 2 - 0.06), y0, z + dz * (sz / 2 - 0.06), 0.06, 0.74, 0.06, c); }
function furnish(K, b, y0, w, d, xDoor, rng, woodC, solids, gy) {
  const add = (lx, lz, hw, hd, h) => solids && solids.push(world(b, lx, lz, hw, hd, gy + y0, h));
  const wc = mulc(C.wood, rng.range(0.55, 0.75)), dark = mulc(C.woodDark, 0.7);
  const L = -w / 2 + 0.35, Rr = w / 2 - 0.35, Bk = -d / 2 + 0.3, Fr = d / 2 - 0.45;
  const farSide = xDoor > 0 ? -1 : 1; // furniture goes on the side away from the door
  const lamp = (x, y, z) => lantern(K, x, y + 0.16, z, [1.0, 0.8, 0.5], 0.07, 0.0);
  if (b.type === 'farm') {
    // earthen kang bed, stove with pot, water jars, a low table, baskets
    const kx = farSide * (w / 2 - 1.1); K.earth.box(kx, y0, Bk + 0.9, 2.0, 0.55, 1.6, [0.62, 0.52, 0.4]); K.mat.box(kx, y0 + 0.55, Bk + 0.9, 1.9, 0.03, 1.5, [0.75, 0.66, 0.46]); add(kx, Bk + 0.9, 1.0, 0.8, 0.6);
    const sx = -farSide * (w / 2 - 0.8); K.brick.box(sx, y0, Bk + 0.5, 1.1, 0.75, 0.8, [0.55, 0.5, 0.46]); jar(K, sx, y0 + 0.75, Bk + 0.5, 0.55, [0.25, 0.22, 0.2]); add(sx, Bk + 0.5, 0.55, 0.4, 0.8);
    for (let i = 0; i < 2; i++) { jar(K, sx + (i ? 0.5 : -0.1), y0, Bk + 1.3 + i * 0.05, 1.0); }
    sqTable(K, kx, y0 + 0.55, Bk + 0.9, 0.6, wc); basket(K, sx - farSide * 0.9, y0, Fr - 0.3, 0.25, 0.3); lamp(kx + 0.2, y0 + 0.55 + 0.79, Bk + 0.9);
  } else if (b.type === 'warehouse') {
    for (let i = 0; i < 10; i++) { const x = rng.range(L + 0.5, Rr - 0.5), z = rng.range(Bk + 0.5, Fr - 1.6); if (Math.abs(x - xDoor) < 1.0 && z > 0) continue; const h = rng.range(0.4, 1.2);
      if (rng.chance(0.5)) { K.cloth.box(x, y0, z, 0.9, h, 0.6, jitter([0.78, 0.7, 0.52], rng, 0.1)); } else K.wood.box(x, y0, z, 0.8, h, 0.8, jitter(dark, rng, 0.1)); add(x, z, 0.45, 0.4, h); }
    for (let i = 0; i < 4; i++) jar(K, L + 0.4 + i * 0.7, y0, Fr - 0.3, 1.1);
  } else if (b.type === 'hall') {
    // altar table with incense burner and candles, offering bowls, a plaque on the back wall
    K.wood.box(0, y0, Bk + 0.6, Math.min(3.2, w * 0.4), 0.95, 0.9, C.red); add(0, Bk + 0.6, Math.min(1.6, w * 0.2), 0.45, 1.0);
    K.earth.lathe(0, y0 + 0.95, Bk + 0.6, [[0, 0], [0.22, 0.02], [0.26, 0.18], [0.2, 0.26], [0, 0.26]], 10, [0.3, 0.26, 0.2]);
    for (const sx of [-1, 1]) { K.wood.cyl([sx * 0.9, y0 + 0.95, Bk + 0.6], [sx * 0.9, y0 + 1.2, Bk + 0.6], 0.03, 0.03, 6, [0.8, 0.2, 0.15]); lantern(K, sx * 0.9, y0 + 1.27, Bk + 0.6, [1.0, 0.75, 0.4], 0.04, 0); }
    K.wood.box(0, y0 + 2.1, -d / 2 + 0.2, 1.8, 0.7, 0.06, [0.1, 0.1, 0.12]);
    for (const sx of [-1, 1]) { K.cloth.box(sx * 1.5, y0, Bk + 2.2, 0.6, 0.12, 0.6, [0.55, 0.2, 0.15]); }
  } else if (b.type === 'gatehouse') {
    for (const sx of [-1, 1]) { K.wood.box(sx * (w / 2 - 0.5), y0 + 0.42, 0, 0.4, 0.05, d - 1.2, wc); add(sx * (w / 2 - 0.5), 0, 0.2, d / 2 - 0.6, 0.47); }
  } else {
    const shop = b.type === 'shop' || b.type === 'shed';
    if (b.front !== 'open' && b.front !== 'shutters') {
      if (shop) { // shelves of goods and a counter
        const sw = Math.min(w * 0.6, 5); K.wood.box(farSide * (w / 2 - sw / 2 - 0.3) * 0.4, y0, Bk + 0.3, sw, 1.8, 0.45, dark); for (const yy of [0.6, 1.2, 1.8]) goods(K, farSide * (w / 2 - sw / 2 - 0.3) * 0.4, y0 + yy, Bk + 0.3, sw - 0.2, 0.35, rng); add(farSide * (w / 2 - sw / 2 - 0.3) * 0.4, Bk + 0.3, sw / 2, 0.25, 1.8);
        const cw = Math.min(w * 0.35, 3); const cx = farSide * (w / 2 - cw / 2 - 0.4); K.wood.box(cx, y0, Fr - 0.6, cw, 0.95, 0.55, woodC); goods(K, cx, y0 + 0.95, Fr - 0.6, cw, 0.4, rng); add(cx, Fr - 0.6, cw / 2, 0.3, 1.0); lamp(cx + cw * 0.3, y0 + 0.95, Fr - 0.6);
      } else { // a dwelling: bed with curtains, table and stools, cabinet, screen
        const bx = farSide * (w / 2 - 1.15); K.wood.box(bx, y0, Bk + 0.75, 2.0, 0.45, 1.3, dark); K.cloth.box(bx, y0 + 0.45, Bk + 0.75, 1.9, 0.08, 1.2, jitter([0.78, 0.72, 0.6], rng, 0.1)); K.cloth.box(bx - farSide * 0.7, y0 + 0.53, Bk + 0.35, 0.4, 0.12, 0.25, [0.6, 0.3, 0.25]); add(bx, Bk + 0.75, 1.0, 0.65, 0.6);
        for (const [cx, cz] of [[bx - 1, Bk + 1.4], [bx + 1, Bk + 1.4], [bx - 1, Bk + 0.1], [bx + 1, Bk + 0.1]]) K.wood.cyl([cx, y0, cz], [cx, y0 + 2.2, cz], 0.03, 0.03, 4, dark);
        K.cloth.box(bx, y0 + 2.15, Bk + 0.75, 2.05, 0.05, 1.35, [0.85, 0.82, 0.74]); K.cloth.box(bx, y0 + 0.55, Bk + 1.42, 2.0, 1.6, 0.02, [0.8, 0.76, 0.66]);
        const tx = -farSide * Math.min(w / 2 - 1.2, 1.6); sqTable(K, tx, y0, -0.2, 0.8, wc); stool(K, tx - 0.65, y0, -0.2, wc); stool(K, tx + 0.65, y0, -0.2, wc); add(tx, -0.2, 0.42, 0.42, 0.8); lamp(tx, y0 + 0.79, -0.2);
        K.wood.box(-farSide * (w / 2 - 0.55), y0, Bk + 0.25, 0.9, 1.7, 0.45, dark); add(-farSide * (w / 2 - 0.55), Bk + 0.25, 0.45, 0.25, 1.7);
        K.wood.box(0, y0, Bk + 0.1, Math.min(2.2, w * 0.3), 1.9, 0.05, [0.72, 0.62, 0.48]); // painted screen
      }
    }
  }
}

export function buildHouse(kit, b, ctx) {
  const { heightAt, atlas } = ctx;
  const rng = new RNG(Math.floor((b.x * 131 + b.z * 977) * 13) | 0);
  const K = kit.at(b.x, b.z);
  const w = b.w, d = b.d;
  // ground
  let gy = b.y0;
  if (gy == null) {
    const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); let mx = -1e9, mn = 1e9;
    for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) { const h = heightAt(b.x + dx * w / 2 * c + dz * d / 2 * s, b.z - dx * w / 2 * s + dz * d / 2 * c); mx = Math.max(mx, h); mn = Math.min(mn, h); }
    gy = b.stilts ? Math.max(mx, 0.1) : mx; b._gmin = mn;
  }
  b.gy = gy;
  Kit.push(K, b.x, gy, b.z, b.rot || 0);
  const farm = b.type === 'farm';
  const thatchRoof = b.roof === 'thatch' || b.roof === 'thatchHip';
  const bh = b.base ?? 0.4; const colH = b.colH ?? 3.3; const stories = b.stories || 1;
  const signText = (b.signs || []).map((g) => ctx.signText[g.id] || '').join(''), shopFront = b.type === 'shop' || b.type === 'shed';
  const trade = shopFront ? tradeOf(b, signText) : null; b.lacquer = b.caiLou || (trade === 'wine' && rng.chance(0.55)) || (b.district === 'city' && shopFront && rng.chance(0.22));
  const postC = b.red || b.lacquer ? jitter(C.red, rng, 0.08) : null; // earth-red lacquer on posts, rails and lattice
  const woodC = b.red ? postC : b.lacquer ? jitter(mulc(C.woodDark, 1.05), rng, 0.06) : farm ? mulc(C.wood, rng.range(0.65, 0.8)) : jitter(rng.chance(0.3) ? C.woodDark : C.wood, rng, 0.08);
  const plasterC = jitter(C.plaster, rng, 0.05); const roofT = mulc(C.roof, rng.range(0.82, 1.02));
  const wallMat = farm ? 'earth' : 'plaster'; const wallC = farm ? jitter(C.mud, rng, 0.06) : plasterC;
  const drop = (b._gmin != null ? gy - b._gmin : 0) + 0.5;
  const nb0 = Math.max(1, Math.round(w / (farm ? 3.0 : 3.4))); const openFront = !b.front || b.front === 'open';
  const stepX = openFront || b.type === 'pavilion' ? 0 : -w / 2 + (Math.floor(nb0 / 2) + 0.5) * (w / nb0);
  // platform
  if (b.stilts) {
    K.wood.box(0, bh - 0.18, 0, w + 0.6, 0.18, d + 0.6, C.woodDark);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.max(2, Math.round(w / 2.5))) for (let z = -d / 2; z <= d / 2 + 0.01; z += d / 2) K.wood.cyl([x, WATER_Y - 2.2 - gy, z], [x, bh - 0.18, z], 0.13, 0.12, 6, C.woodDark);
  } else if (bh > 0.05) {
    K[farm ? 'earth' : 'brick'].box(0, -drop, 0, w + 0.7, bh + drop, d + 0.7, farm ? C.earth : mulc(C.brick, 0.9), '', farm ? C.earth : [0.75, 0.72, 0.68]);
    if (bh > 0.3) { for (let k = 1, n = Math.max(1, Math.ceil(bh / 0.42) - 1); k <= n; k++) K[farm ? 'earth' : 'brick'].box(stepX, -drop, d / 2 + 0.35 + 0.35 * k, 1.8, bh * (1 - k / (n + 1)) + drop, 0.7, mulc(C.brick, 0.85 - k * 0.04)); }
  }
  const Y0 = bh;
  let floorTop = Y0, roofBase;
  const nb = Math.max(1, Math.round(w / (farm ? 3.0 : 3.4))); const bw = w / nb;
  const halls = b.type === 'hall' || b.dougong;
  const rc = halls ? 0.18 : farm ? 0.11 : 0.13;

  const storey = (y0, ch, front, isTop) => {
    const yT = y0 + ch;
    // columns
    const ns = Math.max(1, Math.round(d / 3.6));
    const colAt = (x, z) => {
      K.wood.cyl([x, y0, z], [x, yT, z], rc * 1.06, rc * 0.94, halls ? 10 : 8, postC || woodC);
      if (!farm && y0 === Y0) {
        K.brick.box(x, y0 - 0.02, z, rc * 3.2, 0.08, rc * 3.2, [0.7, 0.68, 0.64]);
        // 覆盆柱础: a low stone drum swelling out from the plinth (close-range instance)
        const k = rc / 0.13; Kit.instance(K, 'base', _im.makeScale(k, k, k).setPosition(x, y0 + 0.06, z));
      }
    };
    for (let i = 0; i <= nb; i++) { const x = -w / 2 + i * bw; colAt(x, d / 2); colAt(x, -d / 2); }
    for (let k = 1; k < ns; k++) { const z = -d / 2 + (k * d) / ns; colAt(-w / 2, z); colAt(w / 2, z); }
    // beams
    K.wood.box(0, yT - 0.34, d / 2, w + 0.42, 0.34, 0.24, woodC); K.wood.box(0, yT - 0.34, -d / 2, w + 0.42, 0.34, 0.24, woodC);
    K.wood.box(w / 2, yT - 0.34, 0, 0.24, 0.34, d + 0.42, woodC); K.wood.box(-w / 2, yT - 0.34, 0, 0.24, 0.34, d + 0.42, woodC);
    if (halls) K.wood.box(0, yT, 0, w + 0.6, 0.12, d + 0.6, woodC);
    const wh = ch - 0.34;
    // back & side walls (with dado)
    const wallT = farm ? 0.34 : 0.2;
    const dadoH = farm ? 0 : 0.75;
    const wall = (cx, cz, sx, sz) => {
      if (dadoH > 0) { K.plaster.box(cx, y0, cz, sx + (sx > sz ? 0 : 0.03), dadoH, sz + (sz > sx ? 0 : 0.03), C.dado); }
      K[wallMat].box(cx, y0 + dadoH, cz, sx, wh - dadoH, sz, wallC);
    };
    const openAll = b.type === 'pavilion';
    if (openAll) {
      // low railings all round
      for (const [ax, az, bx2, bz2] of [[-w / 2, -d / 2, w / 2, -d / 2], [w / 2, -d / 2, w / 2, d / 2], [-w / 2, d / 2, -w / 2, -d / 2]]) {
        K.wood.beam([ax, y0 + 0.85, az], [bx2, y0 + 0.85, bz2], 0.09, 0.09, woodC); K.wood.beam([ax, y0 + 0.4, az], [bx2, y0 + 0.4, bz2], 0.05, 0.05, woodC);
      }
      K.wood.box(0, y0, 0, w - 0.3, 0.05, d - 0.3, mulc(C.woodDark, 0.7));
      return yT;
    }
    wall(0, -d / 2, w, wallT);
    const sideWin = !farm && rng.chance(0.5);
    if (y0 === Y0) b._side = {};
    for (const sx of [1, -1]) {
      if (b.type === 'shed' && rng.chance(0.6)) continue;
      if (y0 === Y0) b._side[sx] = true;
      wall(sx * w / 2, 0, wallT, d);
      if (sideWin) K.lattice.quad([sx * (w / 2 + 0.12), y0 + 1.0, sx * 0.7], [sx * (w / 2 + 0.12), y0 + 1.0, -sx * 0.7], [sx * (w / 2 + 0.12), y0 + 2.0, -sx * 0.7], [sx * (w / 2 + 0.12), y0 + 2.0, sx * 0.7], C.white, [0.5, 0, 1, 1]);
    }
    // front
    const zF = d / 2;
    const latt = (x0, x1, ya, yb, paper) => {
      K.lattice.quad([x0, ya, zF + 0.13], [x1, ya, zF + 0.13], [x1, yb, zF + 0.13], [x0, yb, zF + 0.13], C.white, paper ? [0.5, 0, 1, 1] : [0, 0, 0.5, 1]);
      const detail = Kit.detail(K);
      for (const x of [x0, (x0 + x1)/2, x1]) detail.wood.box(x, ya, zF + 0.14, 0.065, yb-ya, 0.075, postC || woodC);
      detail.wood.box((x0+x1)/2, ya + (yb-ya)*0.7, zF + 0.15, x1-x0, 0.048, 0.075, postC || woodC);
    };
    if (front === 'open' || front === 'shutters') {
      K.wood.box(0, y0, 0, w - 0.3, 0.05, d - 0.3, mulc(C.wood, 0.72));
      const put = (kind, x, y, z, sx, sy, sz, ry, c) => { const k = Math.cos(ry), n = Math.sin(ry); _im.set(k * sx, 0, n * sz, x, 0, sy, 0, y, -n * sx, 0, k * sz, z, 0, 0, 0, 1); Kit.instance(K, kind, _im, c); };
      const seat = (K2, x, z, y, r) => { Kit.push(K2, 0, y, 0, 0); table(K2, x, z, 0, r); Kit.pop(K2); Kit.detail(K2); };
      b._trade = fitRoom(K, Kit.detail(K), b, { y0: y0 + 0.05, w, d, wh, rng, woodC, atlas, trade, put, table: seat });
      if (front === 'open' && rng.chance(b.caiLou ? 0 : 0.5)) valance(Kit.detail(K), w, nb, yT - 0.32, zF + 0.16, rng, b._trade);
      if (front === 'shutters') {
        for (let i = 0; i < nb; i++) {
          if (i === Math.floor(nb / 2)) continue;
          const x = -w / 2 + (i + 0.5) * bw; const hh = rng.chance(0.5) ? wh : wh * 0.45;
          K.wood.box(x, y0, zF, bw - 0.12, hh, 0.07, mulc(woodC, 0.85));
        }
      }
    } else {
      const doorBay = Math.floor(nb / 2);
      for (let i = 0; i < nb; i++) {
        const x0 = -w / 2 + i * bw + 0.12, x1 = -w / 2 + (i + 1) * bw - 0.12, xc = (x0 + x1) / 2;
        if (i === doorBay && y0 === Y0) {
          // an open doorway: both leaves swung into the room
          const narrow = front === 'wall' || farm; const ow = narrow ? Math.min(1.5, bw - 0.7) : Math.min(2.4, bw - 0.3); const dh = narrow ? 2.15 : 2.45;
          const sideW = (bw - 0.18 - ow) / 2;
          if (narrow) { for (const sx of [-1, 1]) K[wallMat].box(xc + sx * (ow / 2 + sideW / 2), y0, zF, sideW, wh, wallT, wallC); K[wallMat].box(xc, y0 + dh, zF, ow, wh - dh, wallT, wallC); }
          else { K.wood.box(xc, y0 + dh, zF, bw - 0.2, wh - dh, 0.14, woodC); if (sideW > 0.08) for (const sx of [-1, 1]) K.wood.box(xc + sx * (ow / 2 + sideW / 2), y0, zF, sideW, dh, 0.12, mulc(woodC, 0.85)); }
          for (const sx of [-1, 1]) K.wood.box(xc + sx * (ow / 2 + 0.05), y0, zF, 0.1, dh, 0.22, woodC);
          K.wood.box(xc, y0 - 0.02, zF, ow + 0.2, 0.12, 0.3, mulc(woodC, 0.8)); // threshold
          const lw = ow / 2; for (const sx of [-1, 1]) K.wood.boxR(xc + sx * (ow / 2 - 0.05), y0 + 0.02, zF - 0.08 - lw / 2, lw, dh - 0.06, 0.06, Math.PI / 2, mulc(woodC, 0.72));
          b._door = { x: xc, w: ow };
        } else if (i === doorBay && front !== 'wall') {
          // upper storey: a closed door
          K.wood.box(xc, y0 + 2.45, zF, bw - 0.2, wh - 2.45, 0.14, woodC);
          K.dark.box(xc, y0, zF - 0.05, bw - 0.25, 2.45, 0.06, C.dark);
          const lw = (bw - 0.3) / 2;
          K.wood.box(xc - lw / 2 - 0.02, y0, zF + 0.04, lw, 2.4, 0.07, mulc(woodC, 0.75));
          K.wood.boxR(xc + lw * 0.9, y0, zF - lw * 0.45, lw, 2.4, 0.07, -1.2, mulc(woodC, 0.75));
        } else if (front === 'wall' || farm) {
          K[wallMat].box(xc, y0, zF, bw - 0.18, wh, wallT, wallC);
          if (farm && i !== doorBay && rng.chance(0.6)) K.lattice.quad([xc - 0.4, y0 + 1.1, zF + 0.19], [xc + 0.4, y0 + 1.1, zF + 0.19], [xc + 0.4, y0 + 1.8, zF + 0.19], [xc - 0.4, y0 + 1.8, zF + 0.19], C.white, [0, 0, 0.5, 1]);

        } else {
          K.plaster.box(xc, y0, zF, bw - 0.18, 0.85, 0.18, C.dado);
          K.wood.box(xc, y0 + 0.85, zF, bw - 0.14, 0.08, 0.22, woodC);
          latt(x0, x1, y0 + 0.93, y0 + wh - 0.25, rng.chance(0.4));
          if (y0 === Y0) { const zi = zF - 0.06; K.lattice.quad([x1, y0 + 0.93, zi], [x0, y0 + 0.93, zi], [x0, y0 + wh - 0.25, zi], [x1, y0 + wh - 0.25, zi], C.white, [0.5, 0, 1, 1]); K.plaster.box(xc, y0, zF - 0.1, bw - 0.18, 0.85, 0.04, C.interior); }
          else K.dark.box(xc, y0 + 0.93, zF - 0.04, bw - 0.2, wh - 1.18, 0.05, C.dark);
          K.wood.box(xc, y0 + wh - 0.25, zF, bw - 0.14, 0.25, 0.2, woodC);
        }
      }
      if (y0 === Y0) {
        // interior: floor and lime-washed (or earthen) wall linings, so the inside reads as a room
        if (farm) K.earth.box(0, y0 - 0.02, 0, w - 0.3, 0.05, d - 0.3, [0.56, 0.48, 0.38]); else K.wood.box(0, y0 - 0.02, 0, w - 0.3, 0.05, d - 0.3, mulc(C.woodDark, 0.62));
        const lin2 = farm ? [0.8, 0.68, 0.52] : [0.92, 0.82, 0.66];
        if (!farm && b.type !== 'warehouse') { scroll(Kit.detail(K), atlas, w * 0.22, y0 + wh - 0.35, -d / 2 + wallT / 2 + 0.06, 0.62, rng); scroll(Kit.detail(K), atlas, w * 0.22 + 0.85, y0 + wh - 0.35, -d / 2 + wallT / 2 + 0.06, 0.62, rng); }
        K[farm ? 'earth' : 'plaster'].box(0, y0, -d / 2 + wallT / 2 + 0.02, w - wallT - 0.1, wh, 0.03, lin2);
        for (const sx of [1, -1]) if (b._side?.[sx]) K[farm ? 'earth' : 'plaster'].box(sx * (w / 2 - wallT / 2 - 0.02), y0, 0, 0.03, wh, d - wallT - 0.1, lin2);
      }
    }
    if (y0 === Y0 && stories === 2) K.wood.box(0, yT - 0.42, 0, w - 0.3, 0.06, d - 0.3, mulc(C.woodDark, 0.7)); // ceiling of the ground floor
    return yT;
  };

  const frontLow = b.front || 'open';
  let yTop = storey(Y0, colH, frontLow, stories === 1);
  if (b.type !== 'pavilion' && !b.noInterior) furnish(K, b, Y0, w, d, b._door ? b._door.x : 0, rng, woodC, ctx.solids, gy);
  // dougong bracket sets
  const dgH = halls ? 0.75 : 0.18;
  if (halls) {
    // underside of the sweeping eave, e metres out from the columns: brackets and eave beam stay below the tiles
    const ov = b.over ?? 1.6, Zq = d / 2 + ov, sag = (t) => 0.36 * t + 0.64 * t * t, under = (e) => yTop + dgH + 0.05 - (b.pitch ?? 0.5) * Zq * (sag(ov / Zq) - sag(Math.max(0, ov - e) / Zq));
    const dg = (x, z, sz) => {
      K.wood.box(x, yTop, z, 0.42, 0.2, 0.42, woodC);
      K.wood.box(x, yTop + 0.2, z + sz * 0.12, 0.85, 0.16, 0.32, C.green);
      K.wood.box(x, yTop + 0.36, z + sz * 0.28, 1.2, 0.16, 0.28, woodC);
      K.wood.box(x, yTop + 0.26, z + sz * 0.45, 0.2, 0.2, 1.0, woodC);
      K.wood.box(x, Math.min(yTop + 0.52, under(0.76) - 0.17), z + sz * 0.62, 0.9, 0.16, 0.26, C.green);
    };
    for (let i = 0; i <= nb; i++) { const x = -w / 2 + i * bw; dg(x, d / 2, 1); dg(x, -d / 2, -1); if (i < nb) { dg(x + bw / 2, d / 2, 1); dg(x + bw / 2, -d / 2, -1); } }
    const yE = Math.min(yTop + 0.62, under(0.86) - 0.2); K.wood.box(0, yE, d / 2 + 0.75, w + 1.6, 0.18, 0.2, woodC); K.wood.box(0, yE, -d / 2 - 0.75, w + 1.6, 0.18, 0.2, woodC);
  }
  if (stories === 2) {
    // skirt roof & balcony (平坐)
    const yb = yTop + 0.1;
    K.roof.grid(Math.max(4, Math.round(w / 1.5)), 1, (i, j, o) => { const x = -w / 2 - 0.9 + (w + 1.8) * i / Math.max(4, Math.round(w / 1.5)); const z = d / 2 + 1.25 - j * 1.25; o[0] = x; o[1] = yb - 0.55 + j * 0.62; o[2] = z; o[3] = x * UVS.roof; o[4] = j * 1.4 * UVS.roof; }, roofT, false);
    K.wood.box(0, yb + 0.1, 0, w + 0.5, 0.3, d + 0.5, mulc(woodC, 0.9));
    floorTop = yb + 0.4;
    // railing on the balcony front
    const zR = d / 2 + 0.2;
    for (let x = -w / 2; x <= w / 2 + 0.01; x += 1.1) K.wood.box(x, floorTop, zR, 0.08, 0.95, 0.08, postC || woodC);
    K.wood.box(0, floorTop + 0.9, zR, w + 0.1, 0.08, 0.1, postC || woodC); K.wood.box(0, floorTop + 0.45, zR, w + 0.1, 0.05, 0.06, postC || woodC);
    yTop = storey(floorTop, colH * 0.86, 'lattice', true);
  }
  const beamTop = yTop + dgH;
  if (halls || b.caiLou) for (let i = 0; i < nb; i++) { const x = -w / 2 + i * bw; paintBeam(Kit.detail(K), x + 0.2, x + bw - 0.2, Y0 + colH - 0.34, d / 2 + 0.12, 0.34); }
  if (trade === 'wine' && !b.caiLou && b.front !== 'wall') banner(K, atlas, rng.pick(['flag0', 'flag1', 'flag2']), rng.sign() * (w / 2 - 0.7), Y0 + colH - 0.25, d / 2 + 0.2, 1);
  // roof
  const overhang = b.over ?? (thatchRoof ? 0.6 : halls ? 1.6 : rng.range(1.0, 1.3));
  const pitch = b.pitch ?? (thatchRoof ? rng.range(0.78, 0.95) : halls ? 0.5 : rng.range(0.52, 0.62));
  let rtype = b.roof === 'thatch' ? 'gable' : b.roof === 'thatchHip' ? 'hip' : b.roof === 'gableZ' ? 'gable' : b.roof;
  const rmat = thatchRoof ? 'thatch' : 'roof';
  const swap = b.roof === 'gableZ' || ((rtype === 'hip' || rtype === 'xieshan') && w < d);
  const rw = swap ? d : w, rd = swap ? w : d;
  const th = thatchRoof ? 0.34 : 0.17;
  const Zr = rd / 2 + overhang; const Hr = pitch * Zr; const pr = (t) => 0.36 * t + 0.64 * t * t;
  const eaveY = beamTop + 0.05 + th - Hr * pr(overhang / Zr);
  if (swap) Kit.push(K, 0, 0, 0, Math.PI / 2);
  const R = roof(K, { w: rw, d: rd, o: overhang, eaveY, pitch, type: rtype, mat: rmat, tint: roofT, chiwen: halls || b.caiLou, lift: halls ? 0.85 : 0.6 });
  // gable infill triangles under gable roofs (both faces)
  if (rtype === 'gable') {
    for (const sx of [1, -1]) {
      const x = sx * rw / 2; const N = 8; const pts = [];
      for (let i = 0; i <= N; i++) { const z = -rd / 2 + (rd * i) / N; pts.push([x, R.yq(Zr - Math.abs(z)) - th - 0.02, z]); }
      const base = [x, beamTop, 0];
      const gm = farm ? 'earth' : 'plaster';
      for (let i = 0; i < N; i++) { K[gm].tri(base, sx > 0 ? pts[i] : pts[i + 1], sx > 0 ? pts[i + 1] : pts[i], farm ? wallC : mulc(plasterC, 0.92)); K[gm].tri(base, sx > 0 ? pts[i + 1] : pts[i], sx > 0 ? pts[i] : pts[i + 1], C.interior); }
      K[gm].quad([x, beamTop - 0.4, -rd / 2], [x, beamTop - 0.4, rd / 2], [x, beamTop, rd / 2], [x, beamTop, -rd / 2], farm ? wallC : plasterC);
    }
  }
  if (swap) Kit.pop(K);
  // ceiling under roof (keeps interiors dark when seen through open fronts)
  K.wood.box(0, beamTop - 0.04, 0, w - 0.2, 0.05, d - 0.2, [0.3, 0.24, 0.19], 't'); // plank ceiling (rafters above)
  for (let x = -w / 2 + 1.0; x < w / 2 - 0.5; x += 1.1) K.wood.box(x, beamTop - 0.16, 0, 0.12, 0.12, d - 0.3, [0.26, 0.2, 0.16]);

  // ---------------- extras
  const solids = ctx.solids;
  if (b.awning) {
    const aw = rng.range(2.2, 3.0); const xa = -w / 2 + 0.2, xb = w / 2 - 0.2; const ya = Y0 + colH - 0.45, yb = bh + 2.25;
    const N = Math.max(3, Math.round(w / 1.6));
    K.mat.grid(N, 2, (i, j, o) => { const t = j / 2; const x = lerp(xa, xb, i / N); o[0] = x; o[2] = d / 2 + 0.1 + aw * t; o[1] = lerp(ya, yb, t) - Math.sin(t * Math.PI) * 0.07; o[3] = x * 0.6; o[4] = t * aw * 0.6; }, jitter([0.95, 0.9, 0.82], rng, 0.08));
    const np = w > 9 ? 3 : 2;
    for (let i = 0; i < np; i++) { const x = lerp(xa + 0.1, xb - 0.1, i / (np - 1)); K.wood.cyl([x, -drop, d / 2 + aw], [x, yb, d / 2 + aw], 0.05, 0.045, 5, C.woodDark); }
  }
  if (b.id && b.tables > 0 && (openFront || b.type === 'pavilion') && nb >= 3) {
    const top = Y0+colH-0.31;
    for (const side of [-1,1]) {
      const x = side*(w-bw)/2;
      bambooBlind(K,x,top,d/2+0.16,bw-0.27,Math.min(colH-2.03,side>0 ? 0.92 : 0.49));
    }
  }
  if (b.tables > 0) {
    const inside = b.front === 'open' && !b.awning && rng.chance(0.5); b._tablesInside = inside || b.type === 'pavilion'; b._floorTop = floorTop;
    for (let i = 0; i < b.tables; i++) {
      const x = -w / 2 + 1.2 + (i % Math.max(1, Math.floor((w - 1.6) / 2.2))) * 2.2;
      const row = Math.floor(i / Math.max(1, Math.floor((w - 1.6) / 2.2)));
      if (x > w / 2 - 1) continue;
      if (inside || b.type === 'pavilion') { Kit.push(K, 0, floorTop, 0, 0); table(K, x, d / 2 - 1.4 - row * 1.8, 0, rng); Kit.pop(K); }
      else { table(K, x, d / 2 + 1.5 + row * 1.6, 0, rng); }
    }
  }
  if (b.umbrella) { const ux = rng.range(-w / 4, w / 4), uz = d / 2 + 2.2; umbrellaAt(K, ux, uz, rng, -drop); }
  if (b.wheels) { for (let i = 0; i < 3; i++) wheel(K, -w / 2 + 1.5 + i * 1.8, 0.0, d / 2 + 1.0, 0.75, i === 1 ? 0 : Math.PI / 2 - 0.15, rng); }
  // night: lanterns under the front eaves and a lamp-lit back wall for shops, taverns and tea houses
  const shopLike = (b.type === 'shop' || b.tables > 0 || (b.signs && b.signs.length)) && b.front !== 'wall' && b.front !== 'door' && b.type !== 'warehouse';
  if (shopLike && b.type !== 'pavilion') {
    const red = (b.tables > 0 || /酒|店|正店|脚店|香醪/.test((b.signs || []).map((g) => ctx.signText[g.id] || '').join(''))) && rng.chance(0.6);
    const col = red ? [1.0, 0.36, 0.2] : [1.0, 0.84, 0.55];
    for (const sx of w > 7 ? [-1, 1] : [rng.sign ? rng.sign() : 1]) lantern(K, sx * (w / 2 - 0.9), Y0 + colH - 0.78, d / 2 + 0.42, col, 0.19, 0.3);
    if (b.front === 'open' || b.front === 'shutters') {
      const v = new THREE.Vector3(0, Y0 + colH * 0.6, d / 2 - 1.2); if (K.glow.m) v.applyMatrix4(new THREE.Matrix4().fromArray(K.glow.m)); LIGHTS.push({ x: v.x, y: v.y, z: v.z, c: [1.0, 0.62, 0.3], room: true }); }
  } else if (b.type === 'pavilion' && b.tables > 0) lantern(K, 0, Y0 + colH - 0.8, 0, [1.0, 0.84, 0.55], 0.22, 0.3);
  // signs
  for (const sg of b.signs || []) {
    const s = atlas.map[sg.id]; if (!s) continue;
    if (sg.mount === 'stand') {
      const side = sg.side || 1; const x = side * (w / 2 - 0.5), z = d / 2 + (b.awning ? 3.4 : 1.1);
      const width = s.vertical ? 0.5 : 1.4; const ry = s.vertical ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : 0;
      K.brick.box(x, -drop, z, 0.55, drop + 0.3, 0.4, [0.7, 0.68, 0.64]);
      const h = signQuad(K, atlas, sg.id, x, 0.32, z, width, ry);
      K.wood.box(x, 0.32 + h, z, 0.12, 0.3, 0.12, C.woodDark);
      solids && solids.push(world(b, x, z, 0.35, 0.35, gy));
    } else if (sg.mount === 'plaque') {
      const width = Math.min(w * 0.55, s.vertical ? 0.55 : 0.48 * [...(ctx.signText[sg.id] || 'xx')].length + 0.3);
      const h = width / s.aspect;
      signQuad(K, atlas, sg.id, 0, Math.max(Y0 + 2.5, Y0 + colH - 0.42 - h), d / 2 + 0.2, width, 0, false);
    } else if (sg.mount === 'plaque2') {
      const width = 1.5; signQuad(K, atlas, sg.id, 0, b.caiLou ? 5.2 : Y0 + colH + 0.8, d / 2 + (b.caiLou ? 1.55 : 0.4), width, 0, true);
    } else if (sg.mount === 'hang') {
      const x = (sg.side || 1) * w * 0.25, z = d / 2 + 0.9; const width = 0.7;
      K.wood.beam([x, Y0 + colH - 0.3, d / 2], [x, Y0 + colH - 0.3, z + 0.1], 0.08, 0.08, C.woodDark);
      signQuad(K, atlas, sg.id, x, Y0 + colH - 1.15, z, width, Math.PI / 2);
    }
  }
  if (b.caiLou) {
    const W = Math.min(w * 0.62, 9.5), Hc = (stories === 2 ? 3.3 : 2.85) * colH + 1.2;
    Kit.push(K, 0, 0, 0, 0); caiLou(K, W, Hc, d / 2 + 1.4, rng); Kit.pop(K);
    solids && solids.push(world(b, -W / 2, d / 2 + 1.9, 0.3, 0.7, gy), world(b, W / 2, d / 2 + 1.9, 0.3, 0.7, gy));
    // 栀子灯 lanterns
    for (const sx of [-1, 1]) lantern(K, sx * (W / 2 - 1.2), 3.0, d / 2 + 1.2, [1.0, 0.86, 0.6], 0.32, 0.5);
  }
  Kit.pop(K);
  if (solids && !b.noSolid) {
    // walkable platform + steps, thin walls with a gap at the door, a roof slab (camera & rooftop landing), and a nav-only block for the crowd
    const R0 = b.rot || 0; const wy = gy + bh, whh = beamTop - bh;
    solids.push({ x: b.x, z: b.z, hw: w / 2 + 0.35, hd: d / 2 + 0.35, ry: R0, y0: gy - 3, y1: gy + bh, kind: 'plat' });
    if (bh > 0.3) { const n = Math.max(1, Math.ceil(bh / 0.42) - 1); for (let k = 1; k <= n; k++) solids.push(world(b, stepX, d / 2 + 0.35 + 0.35 * k, 0.9, 0.18 + 0.01, gy - 3 + 0.05, 3 + bh * (1 - k / (n + 1)) - 0.05, 'plat')); }
    if (b.type === 'pavilion') {
      for (const [lx, lz, hw, hd] of [[0, -d / 2, w / 2, 0.08], [w / 2, 0, 0.08, d / 2], [-w / 2, 0, 0.08, d / 2]]) solids.push(world(b, lx, lz, hw, hd, wy, 0.95, 'prop'));
    } else {
      solids.push(world(b, 0, -d / 2, w / 2 + 0.15, 0.2, wy, whh, 'wall'));
      for (const sx of [1, -1]) if (!b._side || b._side[sx]) solids.push(world(b, sx * w / 2, 0, 0.2, d / 2 + 0.15, wy, whh, 'wall'));
      const fr = b.front || 'open';
      if (fr !== 'open') {
        const dx = b._door ? b._door.x : 0, dw = b._door ? b._door.w : (fr === 'shutters' ? w / nb0 : 1.6);
        const aL = -w / 2, aR = dx - dw / 2, bL = dx + dw / 2, bR = w / 2;
        if (aR - aL > 0.1) solids.push(world(b, (aL + aR) / 2, d / 2, (aR - aL) / 2 + 0.1, 0.2, wy, whh, 'wall'));
        if (bR - bL > 0.1) solids.push(world(b, (bL + bR) / 2, d / 2, (bR - bL) / 2 + 0.1, 0.2, wy, whh, 'wall'));
      }
      if (stories === 2) solids.push({ x: b.x, z: b.z, hw: w / 2 + 0.2, hd: d / 2 + 0.2, ry: R0, y0: gy + Y0 + colH - 0.45, y1: gy + floorTop, kind: 'wall' });
    }
    solids.push({ x: b.x, z: b.z, hw: w / 2 + 0.5, hd: d / 2 + 0.5, ry: R0, y0: gy + beamTop - 0.05, y1: gy + beamTop + Hr + 0.6, kind: 'bldg' });
    solids.push({ x: b.x, z: b.z, hw: w / 2 + 0.45, hd: d / 2 + 0.45, ry: R0, y0: gy - 3, y1: gy + beamTop + Hr, kind: 'nav', navOnly: true });
  }
  if (b.tables > 0 && solids && !(b.front === 'open' && !b.awning)) {
    // tables outside: one solid strip
    solids.push(world(b, 0, d / 2 + 1.5 + 0.8 * Math.floor(b.tables / 4), w / 2 - 0.6, 0.7 + 0.8 * Math.floor(b.tables / 4), gy));
  }
  return b;
}
function world(b, lx, lz, hw, hd, gy, h = null, kind = 'prop') {
  const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0);
  return { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c, hw, hd, ry: b.rot || 0, y0: h == null ? gy - 3 : gy - 0.05, y1: h == null ? gy + 3 : gy + h, kind };
}

export function umbrellaAt(K, x, z, rng, y0 = 0, r = 1.7) {
  parasol(K, x, y0, z, 2.30, r, rng);
}
export function wheel(K, x, y, z, r, ry, rng) {
  const c = Math.cos(ry), s = Math.sin(ry); const N = 12;
  const P = (a, rr) => [x + Math.cos(a) * rr * c, y + r + Math.sin(a) * rr, z - Math.cos(a) * rr * s];
  for (let i = 0; i < N; i++) { const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU; K.wood.beam(P(a0, r), P(a1, r), 0.09, 0.07, C.woodDark); if (i % 2 === 0) K.wood.beam(P(a0, 0.1), P(a0, r), 0.04, 0.04, C.woodDark); }
  K.wood.cyl([x - s * 0.15, y + r, z - c * 0.15], [x + s * 0.15, y + r, z + c * 0.15], 0.12, 0.12, 6, C.woodDark, true);
}

// ---------------------------------------------------------------- stalls
export function buildStall(kit, st, ctx) {
  const K = kit.at(st.x, st.z); const rng = new RNG((st.x * 1000 + st.z * 37) | 0);
  const gy = ctx.heightAt(st.x, st.z);
  Kit.push(K, st.x, gy, st.z, st.rot || 0);
  if (st.kind === 'umbrella') {
    umbrellaAt(K, 0, -0.34, rng, -0.3, rng.range(1.5, 2.0));
    vendorBench(K, 0.5, 0, 0.2, 1.3, 0.7, 0.75, rng, st.wares);
  } else if (st.kind === 'awning') {
    for (const px of [-1.2, 1.2]) for (const pz of [-0.9, 0.9]) {
      K.wood.cyl([px, -0.3, pz], [px, pz < 0 ? 2.49 : 2.18, pz], 0.05, 0.04, 8, C.woodDark);
    }
    stallAwning(K, 2.8, 2.0, 2.52, 2.20, rng);
    vendorBench(K, 0, 0, 0.2, 2.2, 0.8, 0.78, rng, st.wares);
  } else {
    vendorBench(K, 0, 0, 0, 1.25, 0.72, 0.80, rng, st.wares);
    basket(K, 0.9, 0, 0.5, 0.25, 0.3);
  }
  if (st.x < -200 && rng.chance(0.45)) { K.wood.cyl([-0.9, -0.3, -0.5], [-0.9, 2.2, -0.5], 0.03, 0.03, 4, C.woodDark); K.wood.beam([-0.9, 2.2, -0.5], [-0.4, 2.2, -0.5], 0.03, 0.03, C.woodDark); lantern(K, -0.4, 1.85, -0.5, [1.0, 0.84, 0.55], 0.14, 0.2); st.night = true; }
  Kit.pop(K);
  ctx.solids.push({ x: st.x, z: st.z, hw: 0.8, hd: 0.6, ry: st.rot || 0, y0: gy - 2, y1: gy + 2, kind: 'prop' });
}

// ---------------------------------------------------------------- props
export function buildProp(kit, p, ctx) {
  const K = kit.at(p.x, p.z); const rng = new RNG((p.x * 733 + p.z * 91) | 0); const gy = ctx.heightAt(p.x, p.z);
  const S = ctx.solids;
  if (p.type === 'well') {
    Kit.push(K, p.x, gy, p.z, 0.3);
    for (const [x, z, sx, sz] of [[0, 0.75, 1.8, 0.3], [0, -0.75, 1.8, 0.3], [0.75, 0, 0.3, 1.2], [-0.75, 0, 0.3, 1.2]]) K.brick.box(x, -0.2, z, sx, 0.75, sz, [0.8, 0.78, 0.74]);
    K.dark.box(0, 0.3, 0, 1.2, 0.02, 1.2, C.dark, 'b');
    for (const x of [-1.1, 1.1]) K.wood.cyl([x, 0, 0], [x, 2.1, 0], 0.08, 0.07, 6, C.woodDark);
    K.wood.cyl([-1.2, 2.0, 0], [1.2, 2.0, 0], 0.08, 0.08, 6, C.woodDark);
    K.wood.cyl([0.3, 0.55, 0.0], [0.3, 0.9, 0.0], 0.18, 0.2, 7, C.woodDark, true);
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 1.2, hd: 1.2, ry: 0.3, y0: gy - 2, y1: gy + 3, kind: 'prop' });
  } else if (p.type === 'jarPile') {
    Kit.push(K, p.x, gy, p.z, 0.2);
    for (let l = 0; l < 4; l++) for (let i = 0; i < 6 - l; i++) for (let j = 0; j < 3 - (l > 1 ? 1 : 0); j++) jar(K, -2.6 + i * 1.0 + l * 0.5, l * 0.62, -1 + j * 0.95 + l * 0.3, 1.25, jitter([0.5, 0.38, 0.28], rng, 0.1));
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 3.2, hd: 1.8, ry: 0.2, y0: gy - 2, y1: gy + 4, kind: 'prop' });
  } else if (p.type === 'sacks') {
    Kit.push(K, p.x, gy, p.z, rng.range(0, 3));
    for (let l = 0; l < 3; l++) for (let i = 0; i < 5 - l; i++) K.cloth.sphere(-1.4 + i * 0.7 + l * 0.35, 0.22 + l * 0.38, rng.range(-0.1, 0.1), 0.42, 7, 4, jitter([0.82, 0.76, 0.62], rng, 0.08), 0.55, 1, 0.72);
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 2.0, hd: 0.7, ry: 0, y0: gy - 2, y1: gy + 2, kind: 'prop' });
  } else if (p.type === 'haystack') {
    Kit.push(K, p.x, gy, p.z, 0);
    K.thatch.lathe(0, -0.2, 0, [[1.9, 0], [2.1, 0.8], [1.8, 2.0], [1.0, 3.0], [0.25, 3.5], [0, 3.6]], 12, [1.05, 1.0, 0.85]);
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 1.9, hd: 1.9, ry: 0, y0: gy - 2, y1: gy + 4, kind: 'prop' });
  } else if (p.type === 'wheels') {
    for (let i = 0; i < 3; i++) wheel(K, p.x - 1 + i * 1.1, gy, p.z + i * 0.2, 0.7, 1.3 + i * 0.2, rng);
  } else if (p.type === 'flagpole') {
    Kit.push(K, p.x, gy, p.z, 0.4);
    K.wood.cyl([0, -0.3, 0], [0, 8.5, 0], 0.09, 0.06, 6, C.woodDark);
    K.wood.cyl([0, 8.2, 0], [1.9, 8.2, 0], 0.04, 0.04, 5, C.woodDark);
    signQuad(K, ctx.atlas, p.text, 1.0, 5.3, 0, 1.1, 0, true);
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 0.3, hd: 0.3, ry: 0, y0: gy - 2, y1: gy + 9, kind: 'prop' });
  } else if (p.type === 'crowPole') {
    // 相风乌: tall pole with a cross arm and a bird vane
    Kit.push(K, p.x, gy, p.z, 0.6);
    K.wood.cyl([0, -0.3, 0], [0, 9, 0], 0.12, 0.08, 7, C.woodDark);
    K.wood.box(0, 7.6, 0, 1.6, 0.12, 0.12, C.woodDark); K.wood.box(0, 7.6, 0, 0.12, 0.12, 1.6, C.woodDark);
    K.dark.sphere(0, 9.15, 0, 0.18, 6, 4, [0.12, 0.1, 0.09], 0.8, 1.6, 0.7); K.dark.box(0.2, 9.1, 0, 0.4, 0.05, 0.5, [0.12, 0.1, 0.09]);
    Kit.pop(K); S.push({ x: p.x, z: p.z, hw: 0.3, hd: 0.3, ry: 0, y0: gy - 2, y1: gy + 9, kind: 'prop' });
  }
}

export function buildFence(kit, pts, ctx) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1]; const L = Math.hypot(x1 - x0, z1 - z0); const n = Math.max(1, Math.round(L / 1.2));
    const K = kit.at(x0, z0);
    for (let k = 0; k <= n; k++) { const x = lerp(x0, x1, k / n), z = lerp(z0, z1, k / n); const y = ctx.heightAt(x, z); K.wood.cyl([x, y - 0.2, z], [x, y + 1.25, z], 0.05, 0.04, 4, [0.6, 0.55, 0.48]); }
    const ya = ctx.heightAt(x0, z0), yb = ctx.heightAt(x1, z1);
    for (const h of [0.45, 1.0]) K.wood.beam([x0, ya + h, z0], [x1, yb + h, z1], 0.05, 0.05, [0.55, 0.5, 0.44]);
    // wattle
    K.mat.quad([x0, ya + 0.1, z0], [x1, yb + 0.1, z1], [x1, yb + 1.1, z1], [x0, ya + 1.1, z0], [0.62, 0.55, 0.45]);
    ctx.solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: L / 2, hd: 0.15, ry: -Math.atan2(z1 - z0, x1 - x0), y0: Math.min(ya, yb) - 2, y1: Math.max(ya, yb) + 1.3, kind: 'fence' });
  }
}
export function buildWallSeg(kit, x0, z0, x1, z1, ctx, h = 2.3) {
  const L = Math.hypot(x1 - x0, z1 - z0); const K = kit.at(x0, z0); const ry = -Math.atan2(z1 - z0, x1 - x0);
  const y = Math.min(ctx.heightAt(x0, z0), ctx.heightAt(x1, z1));
  K.plaster.boxR((x0 + x1) / 2, y - 0.4, (z0 + z1) / 2, L + 0.4, h + 0.4, 0.4, ry, C.plaster);
  K.roof.boxR((x0 + x1) / 2, y + h, (z0 + z1) / 2, L + 0.6, 0.18, 0.75, ry, C.ridge);
  ctx.solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: L / 2 + 0.2, hd: 0.3, ry, y0: y - 2, y1: y + h + 0.3, kind: 'wall' });
}

// ---------------------------------------------------------------- city gate, tower and walls
function frustum(B, bx0, bx1, bz0, bz1, tx0, tx1, tz0, tz1, y0, y1, col) {
  const b = [[bx0, y0, bz0], [bx1, y0, bz0], [bx1, y0, bz1], [bx0, y0, bz1]], t = [[tx0, y1, tz0], [tx1, y1, tz0], [tx1, y1, tz1], [tx0, y1, tz1]];
  B.quad(t[3], t[2], t[1], t[0], col, [tx0 * B.uvScale, tz1 * B.uvScale, tx1 * B.uvScale, tz0 * B.uvScale]);
  const side = (a, c, d, e) => { const L = Math.hypot(c[0] - a[0], c[2] - a[2]); const hgt = Math.hypot(e[1] - a[1], e[0] - a[0], e[2] - a[2]); B.quad(a, c, d, e, col, [0, y0 * B.uvScale, L * B.uvScale, (y0 + hgt) * B.uvScale]); };
  side(b[3], b[2], t[2], t[3]); side(b[1], b[0], t[0], t[1]); side(b[2], b[1], t[1], t[2]); side(b[0], b[3], t[3], t[0]);
}

export function buildGate(kit, plan, ctx) {
  const G = plan.gate, Wl = plan.wall; const S = ctx.solids;
  const gx = G.x, gz = G.z, hx = G.sx / 2, hz = G.sz / 2, H = G.h, bat = 1.2;
  const gy = ctx.heightAt(gx, gz);
  const K = kit.at(gx, gz);
  const zp0 = gz - G.passW / 2, zp1 = gz + G.passW / 2;
  const y0 = gy - 1.5, yT = gy + H;
  const ph = G.passH, pv = 4.5; // passage top, vertical wall height
  const E = K.earth;
  // north & south blocks
  frustum(E, gx - hx, gx + hx, gz - hz, zp0, gx - hx + bat, gx + hx - bat, gz - hz + bat, zp0, y0, yT, C.earth);
  frustum(E, gx - hx, gx + hx, zp1, gz + hz, gx - hx + bat, gx + hx - bat, zp1, gz + hz - bat, y0, yT, C.earth);
  // over passage
  const bx = (y) => bat * (y - y0) / (yT - y0);
  frustum(E, gx - hx + bx(gy + ph), gx + hx - bx(gy + ph), zp0, zp1, gx - hx + bat, gx + hx - bat, zp0, zp1, gy + ph, yT, C.earth);
  E.quad([gx - hx + bx(gy + ph), gy + ph, zp0], [gx + hx - bx(gy + ph), gy + ph, zp0], [gx + hx - bx(gy + ph), gy + ph, zp1], [gx - hx + bx(gy + ph), gy + ph, zp1], mulc(C.earth, 0.5));
  // trapezoid shoulders inside the passage
  for (const s of [1, -1]) {
    const zw = s > 0 ? zp0 : zp1;
    const xa = gx - hx + bx(gy + pv), xb = gx + hx - bx(gy + pv);
    const p = (x, y, z) => [x, y, z];
    if (s > 0) { K.wood.quad(p(xb, gy + pv, zw), p(xa, gy + pv, zw), p(xa, gy + ph, zw + 1.0), p(xb, gy + ph, zw + 1.0), C.woodDark); }
    else { K.wood.quad(p(xa, gy + pv, zw), p(xb, gy + pv, zw), p(xb, gy + ph, zw - 1.0), p(xa, gy + ph, zw - 1.0), C.woodDark); }
    // 排叉柱 posts and struts
    for (let x = gx - hx + 1.6; x < gx + hx - 1.4; x += 1.05) {
      K.wood.box(x, gy, zw + s * 0.12, 0.26, pv, 0.24, C.woodDark);
      K.wood.beam([x, gy + pv, zw + s * 0.12], [x, gy + ph, zw + s * 1.0], 0.22, 0.22, C.woodDark);
    }
    K.wood.box(gx, gy + pv - 0.25, zw + s * 0.15, G.sx - 3, 0.3, 0.3, C.woodDark);
  }
  K.wood.box(gx, gy + ph - 0.25, gz, G.sx - 2.6, 0.25, G.passW - 1.8, C.woodDark);
  // brick facing at the base of all outer faces
  K.brick.box(gx, gy - 0.6, gz - hz + (zp0 - gz + hz) / 2, G.sx + 0.2, 2.0, zp0 - (gz - hz) + 0.2, mulc(C.brick, 0.8), 't');
  K.brick.box(gx, gy - 0.6, zp1 + (gz + hz - zp1) / 2, G.sx + 0.2, 2.0, gz + hz - zp1 + 0.2, mulc(C.brick, 0.8), 't');
  // gate leaves, swung open
  // gate leaves swung fully open, folded back flat against the passage walls (the passage stays clear)
  for (const s of [1, -1]) { const zw = s > 0 ? zp0 + 0.32 : zp1 - 0.32; const lw = G.passW / 2 - 0.05;
    K.wood.box(gx - hx + 2.0 + lw / 2, gy, zw, lw, pv - 0.15, 0.16, mulc(C.red, 0.7));
    for (const yy of [0.6, 1.8, 3.0]) K.wood.box(gx - hx + 2.0 + lw / 2, gy + yy, zw + s * 0.1, lw - 0.1, 0.12, 0.05, mulc(C.woodDark, 0.6)); // iron straps
  }
  // parapets on top
  const par = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0); K.brick.boxR((x0 + x1) / 2, yT, (z0 + z1) / 2, L, 1.0, 0.5, -Math.atan2(z1 - z0, x1 - x0), mulc(C.brick, 0.85)); };
  const tx0 = gx - hx + bat, tx1 = gx + hx - bat, tz0 = gz - hz + bat, tz1 = gz + hz - bat;
  par(tx1 - 0.25, tz0, tx1 - 0.25, tz1); par(tx0 + 0.25, tz0, tx0 + 0.25, gz - 2.5); par(tx0 + 0.25, gz + 2.5, tx0 + 0.25, tz1);
  // tower on top
  ctx.buildHouse({ x: gx, z: gz, y0: yT, rot: Math.PI / 2, w: 17.5, d: 8.4, type: 'hall', roof: 'hip', front: 'lattice', base: 0.5, colH: 4.3, red: true, dougong: true, over: 1.9, pitch: 0.52, noSolid: true, signs: [] });
  // tower balcony railing (red)
  const rx0 = gx - 5.3, rx1 = gx + 5.3, rz0 = gz - 10.2, rz1 = gz + 10.2;
  for (const [a, b] of [[[rx0, rz0], [rx1, rz0]], [[rx1, rz0], [rx1, rz1]], [[rx1, rz1], [rx0, rz1]], [[rx0, rz1], [rx0, rz0]]]) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.round(L / 1.3);
    for (let i = 0; i <= n; i++) K.wood.box(lerp(a[0], b[0], i / n), yT + 0.5, lerp(a[1], b[1], i / n), 0.1, 1.0, 0.1, C.red);
    K.wood.beam([a[0], yT + 1.45, a[1]], [b[0], yT + 1.45, b[1]], 0.1, 0.1, C.red);
  }
  K.wood.box(gx, yT, gz, 11, 0.5, 21, mulc(C.woodDark, 0.8));
  // solids
  S.push({ x: gx, z: (gz - hz + zp0) / 2, hw: hx - 0.6, hd: (zp0 - gz + hz) / 2, ry: 0, y0: gy - 3, y1: yT, kind: 'gate' });
  S.push({ x: gx, z: (zp1 + gz + hz) / 2, hw: hx - 0.6, hd: (gz + hz - zp1) / 2, ry: 0, y0: gy - 3, y1: yT, kind: 'gate' });
  S.push({ x: gx, z: gz, hw: hx - 0.6, hd: G.passW / 2, ry: 0, y0: gy + ph, y1: yT, kind: 'gate' });
  S.push({ x: gx, z: gz, hw: 4.6, hd: 9.2, ry: 0, y0: yT + 0.4, y1: yT + 20, kind: 'bldg' });
  S.push({ x: gx, z: gz, hw: 5.5, hd: 10.5, ry: 0, y0: yT, y1: yT + 0.5, kind: 'deck' });
  for (const [x, z, hw, hd] of [[tx1 - 0.25, gz, 0.3, hz - bat], [tx0 + 0.25, (tz0 + gz - 2.5) / 2, 0.3, (gz - 2.5 - tz0) / 2], [tx0 + 0.25, (gz + 2.5 + tz1) / 2, 0.3, (tz1 - gz - 2.5) / 2]]) S.push({ x, z, hw, hd, ry: 0, y0: yT, y1: yT + 1.0, kind: 'wall' });

  // ---- city walls running north and south
  const wb = Wl.w / 2, wbat = 2.6;
  const seg = (z0, z1) => {
    const n = Math.ceil(Math.abs(z1 - z0) / 60);
    for (let i = 0; i < n; i++) {
      const a = lerp(z0, z1, i / n), b = lerp(z0, z1, (i + 1) / n); const za = Math.min(a, b), zb = Math.max(a, b);
      const yb = Math.min(ctx.heightAt(gx, za), ctx.heightAt(gx, zb)) - 1.5; const yt = gy + H;
      const KK = kit.at(gx, (za + zb) / 2);
      frustum(KK.earth, gx - wb, gx + wb, za, zb, gx - wb + wbat, gx + wb - wbat, za, zb, yb, yt, C.earth);
      // crenellated parapet on the outer (east) edge, low wall on the inner edge
      for (let z = za + 1.5; z < zb - 1; z += 3) KK.brick.box(gx + wb - wbat - 0.3, yt, z, 0.6, 1.7, 1.8, mulc(C.brick, 0.82));
      KK.brick.box(gx + wb - wbat - 0.3, yt, (za + zb) / 2, 0.6, 0.9, zb - za, mulc(C.brick, 0.82));
      KK.brick.box(gx - wb + wbat + 0.25, yt, (za + zb) / 2, 0.5, 0.75, zb - za, mulc(C.brick, 0.82));
      S.push({ x: gx, z: (za + zb) / 2, hw: wb - 1.2, hd: (zb - za) / 2, ry: 0, y0: yb - 2, y1: yt, kind: 'gate' });
      S.push({ x: gx + wb - wbat - 0.3, z: (za + zb) / 2, hw: 0.35, hd: (zb - za) / 2, ry: 0, y0: yt, y1: yt + 1.7, kind: 'wall' });
      S.push({ x: gx - wb + wbat + 0.25, z: (za + zb) / 2, hw: 0.3, hd: (zb - za) / 2, ry: 0, y0: yt, y1: yt + 0.9, kind: 'wall' });
    }
  };
  seg(Wl.z0, gz - hz); seg(gz + hz, Wl.z1);
  // stair (马道) up the inner face north of the gate
  const sx0 = gx - wb - 3.2, sx1 = gx - wb + 0.4; const zs0 = gz - hz - 34, zs1 = gz - hz - 3; const steps = 34;
  const KS = kit.at(sx0, (zs0 + zs1) / 2);
  for (let i = 0; i < steps; i++) {
    const z = lerp(zs0, zs1, i / steps), z2 = lerp(zs0, zs1, (i + 1) / steps); const y = gy + (H * (i + 1)) / steps;
    KS.brick.box((sx0 + sx1) / 2, gy - 1, (z + z2) / 2, sx1 - sx0, y - gy + 1, z2 - z + 0.02, mulc(C.brick, 0.88));
  }
  KS.brick.box(sx0 - 0.25, gy - 1, (zs0 + zs1) / 2, 0.5, H + 1.6, zs1 - zs0, mulc(C.brick, 0.8)); // outer side wall rising with the stair (approx)
  S.push({ x: (sx0 + sx1) / 2, z: (zs0 + zs1) / 2, hw: (sx1 - sx0) / 2, hd: (zs1 - zs0) / 2, ry: 0, y0: gy - 2, ramp: { axis: 'z', a: zs0, b: zs1, ya: gy, yb: gy + H }, kind: 'ramp' });
  S.push({ x: sx0 - 0.25, z: (zs0 + zs1) / 2, hw: 0.3, hd: (zs1 - zs0) / 2, ry: 0, y0: gy - 2, y1: gy + H + 1.6, kind: 'wall' });
}

// ---------------------------------------------------------------- timber revetments along busy river banks
export function buildRevetments(kit, plan, ctx) {
  const L = plan.riverLine;
  for (let s = 0; s < L.length; s += 0.75) {
    const a = L.at(s);
    for (const side of [-1, 1]) {
      const off = a.w / 2 - 0.15; const x = a.x - a.dz * side * off, z = a.z + a.dx * side * off;
      if (!plan.revetted(x, z)) continue;
      const B = plan.bridge; if (Math.hypot(x - B.cx, z - B.cz) < 9) continue;
      const K = kit.at(x, z); const top = Math.max(ctx.heightAt(x - a.dz * side * 1.5, z + a.dx * side * 1.5), WATER_Y + 0.6);
      K.wood.cyl([x, WATER_Y - 2.4, z], [x, top + 0.12, z], 0.13, 0.12, 5, [0.5, 0.44, 0.38]);
      if (Math.round(s / 0.75) % 4 === 0) {
        const s2 = Math.min(L.length, s + 3); const b2 = L.at(s2); const x2 = b2.x - b2.dz * side * (b2.w / 2 - 0.15), z2 = b2.z + b2.dx * side * (b2.w / 2 - 0.15);
        for (const y of [WATER_Y - 0.6, WATER_Y + 0.1, top - 0.25]) K.wood.beam([x - a.dz * side * 0.1, y, z + a.dx * side * 0.1], [x2 - b2.dz * side * 0.1, y, z2 + b2.dx * side * 0.1], 0.14, 0.32, [0.48, 0.42, 0.36]);
      }
    }
  }
}
