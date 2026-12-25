import * as THREE from './three.js';

// Photo-scanned CC0 PBR sets (Poly Haven), 1k: <id>_d (albedo), <id>_n (OpenGL normal), <id>_a (AO / roughness / metal)
const BASE = 'assets/tex/';
// Weak machines get smaller textures: set `limit.size` before loading and larger images are scaled down.
export const limit = { size: 4096 };
export function shrink(i) {
  const k = limit.size / Math.max(i.width, i.height); if (k >= 1) return i;
  const c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return c;
}
const img = (url) => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(shrink(i)); i.onerror = () => rej(new Error('texture failed: ' + url)); i.src = url; });

export async function loadPBR(ids, onProgress) {
  const out = {}; let done = 0; const total = ids.length * 3;
  await Promise.all(ids.map(async (id) => {
    const [d, n, a] = await Promise.all(['d', 'n', 'a'].map((k) => img(`${BASE}${id}_${k}.jpg`).then((x) => { done++; onProgress && onProgress(done / total); return x; })));
    out[id] = { d, n, a };
  }));
  return out;
}

function finish(t, srgb) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
export function tex(image, srgb) { return finish(new THREE.Texture(image), srgb); }

// albedo RGB + a height proxy (ambient occlusion, i.e. cavities low) in alpha, for height-aware blending
export function withHeight(dImg, aImg) {
  const w = dImg.width, h = dImg.height; const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(dImg, 0, 0); const D = x.getImageData(0, 0, w, h).data;
  x.drawImage(aImg, 0, 0, w, h); const A = x.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  // rows written bottom-up so the result matches image textures uploaded with flipY
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const k = (y * w + xx) * 4, o = ((h - 1 - y) * w + xx) * 4; out[o] = D[k]; out[o + 1] = D[k + 1]; out[o + 2] = D[k + 2]; const lum = D[k] * 0.3 + D[k + 1] * 0.55 + D[k + 2] * 0.15; out[o + 3] = Math.min(255, A[k] * 0.7 + lum * 0.45); }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType); t.flipY = false;
  return finish(t, true);
}

export function set(P, id) { const s = P[id]; return { map: tex(s.d, true), normalMap: tex(s.n, false), arm: tex(s.a, false) }; }
export function ground(P, id) { const s = P[id]; return { map: withHeight(s.d, s.a), normalMap: tex(s.n, false), arm: tex(s.a, false) }; }

export const PBR_IDS = ['grey_roof_tiles', 'thatch_roof_angled', 'plastered_wall', 'clay_plaster', 'old_planks_02', 'dirt', 'brown_mud_dry', 'withered_grass', 'sparse_grass', 'farm_soil', 'bark_willow', 'chinese_hackberry_bark', 'clay_block_wall'];
