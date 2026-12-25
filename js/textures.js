import * as THREE from './three.js';
import * as foliage from './foliage.js';
import { makeTileNoise, tileFbm, mulberry32, clamp, smoothstep, fract } from './util.js';

// All textures are generated procedurally on canvas at load time.

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function heightToNormal(H, w, h, strength, flipV = false) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xl = H[y * w + ((x - 1 + w) % w)], xr = H[y * w + ((x + 1) % w)];
    const yu = H[((y - 1 + h) % h) * w + x], yd = H[((y + 1) % h) * w + x];
    let nx = (xl - xr) * strength, ny = (flipV ? yu - yd : yd - yu) * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4; out[i] = (nx * 0.5 + 0.5) * 255; out[i + 1] = (ny * 0.5 + 0.5) * 255; out[i + 2] = (nz * 0.5 + 0.5) * 255; out[i + 3] = 255;
  }
  return out;
}

function toTex(data, w, h, srgb = true, repeat = true) {
  const c = canvas(w, h); const ctx = c.getContext('2d');
  const id = ctx.createImageData(w, h); id.data.set(data); ctx.putImageData(id, 0, 0);
  return canvasTex(c, srgb, repeat);
}
export function canvasTex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function dataTex(data, w, h, srgb) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}
// high quality pass: albedo RGB + height in alpha (DataTexture, no premultiply), plus normal map
function genHQ(w, h, fn, nStrength = 2) {
  const col = new Uint8Array(w * h * 4); const H = new Float32Array(w * h); const o = [0, 0, 0, 0];
  let hmin = 1e9, hmax = -1e9;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { fn(x / w, y / h, o, x, y); const i = (y * w + x) * 4; col[i] = clamp(o[0], 0, 255); col[i + 1] = clamp(o[1], 0, 255); col[i + 2] = clamp(o[2], 0, 255); H[y * w + x] = o[3]; hmin = Math.min(hmin, o[3]); hmax = Math.max(hmax, o[3]); }
  const k = 1 / (hmax - hmin || 1); for (let i = 0; i < w * h; i++) col[i * 4 + 3] = (H[i] - hmin) * k * 255;
  const nrm = heightToNormal(H, w, h, nStrength, true);
  return { map: dataTex(col, w, h, true), normalMap: dataTex(new Uint8Array(nrm.buffer), w, h, false), H };
}
// generic albedo+height pass: fn(u,v) -> [r,g,b,height] with u,v in [0,1)
function genPair(w, h, fn, nStrength = 2) {
  const col = new Uint8ClampedArray(w * h * 4); const H = new Float32Array(w * h); const o = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    fn(x / w, y / h, o, x, y);
    const i = (y * w + x) * 4; col[i] = o[0]; col[i + 1] = o[1]; col[i + 2] = o[2]; col[i + 3] = 255; H[y * w + x] = o[3];
  }
  return { map: toTex(col, w, h, true), normalMap: toTex(heightToNormal(H, w, h, nStrength), w, h, false), H };
}

export function generateTextures(Q = 1) {
  const S = Q >= 1 ? 1024 : 256; const T = {};
  // Surfaces that photographs normally replace are only drawn if something still asks for them.
  const lazy = (name, make) => Object.defineProperty(T, name, { configurable: true, enumerable: true, get() { const value = make(); T[name] = value; return value; },
    set(value) { Object.defineProperty(T, name, { value, writable: true, configurable: true, enumerable: true }); } });
  const tn = makeTileNoise(7), tn2 = makeTileNoise(19), tn3 = makeTileNoise(31);
  const hash = (a, b) => { const r = mulberry32((a * 374761393 + b * 668265263) | 0); return r(); };

  // ---------------- roof tiles: rows of tube tiles (筒瓦) over pan tiles (板瓦); texture = 1.2m x 1.2m
  lazy('roof', () => genPair(S, S, (u, v, o) => {
    const cols = 4, rows = 5;
    const cu = u * cols, ci = Math.floor(cu), fu = cu - ci;
    const rv = v * rows, ri = Math.floor(rv + (ci % 2) * 0.5), fv = fract(rv + (ci % 2) * 0.5);
    let h, base, tint = hash(ci, ri) * 0.16 - 0.08;
    const dc = Math.abs(fu - 0.2) / 0.19;
    const lip = 1 - smoothstep(0.0, 0.1, fv);
    if (dc < 1) { // tube tile
      h = 0.55 + 0.45 * Math.sqrt(1 - dc * dc) + lip * 0.06; base = 0.40 + 0.10 * Math.sqrt(1 - dc * dc);
    } else {
      const pu = (fu - 0.39) / 0.61 * 2 - 1; // -1..1 across pan
      const fv2 = fract(rv + 0.37); const lip2 = 1 - smoothstep(0.0, 0.12, fv2);
      h = 0.18 + 0.2 * pu * pu + lip2 * 0.08; base = 0.30 + 0.05 * pu * pu - (1 - pu * pu) * 0.04;
      tint *= 0.6;
    }
    const n = tileFbm(tn, u * 16, v * 16, 16, 3), moss = smoothstep(0.62, 0.8, tileFbm(tn2, u * 6, v * 6, 6, 3)) * (dc < 1 ? 0.4 : 1);
    let r = base + tint + (n - 0.5) * 0.08, g = r, b = r * 1.0;
    r = r * (1 - moss) + 0.27 * moss; g = g * (1 - moss) + 0.30 * moss; b = b * (1 - moss) + 0.2 * moss;
    const ao = dc < 1 ? 1 : 0.82 + 0.18 * Math.min(1, Math.abs(fu - 0.69) * 4);
    o[0] = clamp(r * ao * 255 * 0.98, 0, 255); o[1] = clamp(g * ao * 255, 0, 255); o[2] = clamp(b * ao * 255 * 1.03, 0, 255); o[3] = h * 6 + n * 0.3;
  }, 2.5));

  // ---------------- thatch: straw strands running down-slope (v), in bundles
  lazy('thatch', () => {
    const w = S, h = S; const c = canvas(w, h), x = c.getContext('2d'); const hc = canvas(w, h), hx = hc.getContext('2d');
    x.fillStyle = '#6e6250'; x.fillRect(0, 0, w, h); hx.fillStyle = '#303030'; hx.fillRect(0, 0, w, h);
    const rnd = mulberry32(5);
    const n = Q >= 1 ? 30000 : 3500;
    for (let i = 0; i < n; i++) {
      const px = rnd() * w, py = rnd() * h, len = (0.06 + rnd() * 0.12) * h, ang = (rnd() - 0.5) * 0.25;
      const shade = rnd(); const k = 0.75 + rnd() * 0.5; const lwk = w / 512;
      const r = (130 + shade * 60) * k, g = (114 + shade * 52) * k, b = (80 + shade * 40) * k * (0.9 + rnd() * 0.15);
      x.strokeStyle = `rgba(${r | 0},${g | 0},${b | 0},0.85)`; x.lineWidth = (0.8 + rnd() * 1.4) * lwk;
      const gg = (90 + rnd() * 150) | 0; hx.strokeStyle = `rgb(${gg},${gg},${gg})`; hx.lineWidth = x.lineWidth;
      for (const [cx, ox] of [[x, 0], [hx, 0]]) {
        for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
          if (px + dx < -len || px + dx > w + len || py + dy < -len || py + dy > h + len) continue;
          cx.beginPath(); cx.moveTo(px + dx, py + dy); cx.lineTo(px + dx + Math.sin(ang) * len, py + dy + Math.cos(ang) * len); cx.stroke();
        }
      }
    }
    // bundle course shadows
    for (let r = 0; r < 4; r++) {
      const y = (r / 4) * h; const gr = x.createLinearGradient(0, y, 0, y + h * 0.08);
      gr.addColorStop(0, 'rgba(30,24,16,0.45)'); gr.addColorStop(1, 'rgba(30,24,16,0)'); x.fillStyle = gr; x.fillRect(0, y, w, h * 0.08);
      const g2 = hx.createLinearGradient(0, y, 0, y + h * 0.1); g2.addColorStop(0, 'rgba(0,0,0,0.6)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); hx.fillStyle = g2; hx.fillRect(0, y, w, h * 0.1);
    }
    // weathering: gray-green aging
    const id = x.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      const k = (y * w + xx) * 4; const a = tileFbm(tn3, xx / w * 5, y / h * 5, 5, 3);
      const t = smoothstep(0.45, 0.75, a) * 0.5;
      id.data[k] = id.data[k] * (1 - t) + 95 * t; id.data[k + 1] = id.data[k + 1] * (1 - t) + 92 * t; id.data[k + 2] = id.data[k + 2] * (1 - t) + 80 * t;
    }
    x.putImageData(id, 0, 0);
    const hd = hx.getImageData(0, 0, w, h).data; const H = new Float32Array(w * h); for (let i = 0; i < w * h; i++) H[i] = hd[i * 4] / 255;
    return { map: canvasTex(c), normalMap: toTex(heightToNormal(H, w, h, 3), w, h, false) };
  });

  // ---------------- wood planks (vertical boards, 8 per texture => 1m)
  lazy('wood', () => genPair(S, S, (u, v, o) => {
    const p = u * 6, pi = Math.floor(p), fp = p - pi;
    const off = hash(pi, 3) * 10;
    const g = tileFbm(tn, u * 24 + off, v * 2, 24, 3);
    const kx = (fp - 0.5) * 6, ky = fract(v * 1.7 + hash(pi, 4)) * 8 - 4; const knot = Math.exp(-(kx * kx + ky * ky * 0.25)) * (hash(pi, 5) > 0.55 ? 1 : 0);
    const ring = 0.5 + 0.5 * Math.sin((g * 9 + u * 40 + off + knot * 3 / (0.3 + Math.hypot(kx, ky * 0.5))) * 3.0);
    const fibre = tileFbm(tn3, u * 160, v * 6, 160, 2);
    const gap = smoothstep(0.0, 0.03, fp) * smoothstep(1.0, 0.97, fp);
    const t = hash(pi, 9) * 0.18;
    const k = (0.76 + ring * 0.12 + t + (fibre - 0.5) * 0.1 - knot * 0.25) * (0.5 + 0.5 * gap);
    o[0] = 150 * k; o[1] = 112 * k; o[2] = 80 * k; o[3] = gap * 0.6 + ring * 0.12 + g * 0.2 + fibre * 0.08 - knot * 0.2;
  }, 2));

  // ---------------- plaster (white-washed lime over earth), texture = 2m
  lazy('plaster', () => genPair(S, S, (u, v, o) => {
    const n = tileFbm(tn, u * 8, v * 8, 8, 5), n2 = tileFbm(tn2, u * 3, v * 3, 3, 3);
    const stain = smoothstep(0.6, 0.9, n2) * 0.1;
    const streak = smoothstep(0.6, 0.9, tileFbm(tn3, u * 40, v * 3, 40, 2)) * 0.08;
    const cr = Math.abs(tileFbm(tn, u * 14, v * 14, 14, 4) - 0.5); const crack = smoothstep(0.012, 0.0, cr) * smoothstep(0.55, 0.7, n2) * 0.5;
    const flake = smoothstep(0.85, 0.88, tileFbm(tn3, u * 6 + 7, v * 6, 6, 4)) * 0.7;
    const fine = tileFbm(tn2, u * 90, v * 90, 90, 2);
    let k = 0.86 + (n - 0.5) * 0.12 - stain - streak - crack + (fine - 0.5) * 0.05;
    let r = 228 * k, g = 220 * k, b = 202 * k;
    if (flake > 0) { r = r * (1 - flake) + 150 * flake; g = g * (1 - flake) + 126 * flake; b = b * (1 - flake) + 94 * flake; }
    o[0] = r; o[1] = g; o[2] = b; o[3] = n * 0.6 - crack * 1.5 - flake * 0.5 + fine * 0.1;
  }, 1.2));

  // ---------------- rammed earth (夯土) layers, texture = 1.6m
  lazy('earth', () => genPair(S, S, (u, v, o) => {
    const layer = v * 12, li = Math.floor(layer), lf = layer - li;
    const lt = hash(li, 1) * 0.12;
    const n = tileFbm(tn, u * 10, v * 10, 10, 4), pits = smoothstep(0.7, 0.8, tileFbm(tn2, u * 40, v * 40, 40, 2));
    const seam = 1 - smoothstep(0.0, 0.08, lf) * smoothstep(1.0, 0.9, lf);
    const k = 0.78 + lt + (n - 0.5) * 0.18 - seam * 0.1 - pits * 0.12;
    o[0] = 176 * k; o[1] = 152 * k; o[2] = 114 * k; o[3] = n * 0.5 - seam * 0.4 - pits * 0.3;
  }, 2));

  // ---------------- gray brick, texture = 1m (8 courses)
  T.brick = genPair(S, S, (u, v, o) => {
    const rows = 10, cols = 4; const rv = v * rows, ri = Math.floor(rv), fv = rv - ri;
    const cu = u * cols + (ri % 2) * 0.5, ci = Math.floor(cu), fu = cu - ci;
    const m = smoothstep(0, 0.06, fv) * smoothstep(1, 0.94, fv) * smoothstep(0, 0.03, fu) * smoothstep(1, 0.97, fu);
    const t = hash(ci, ri) * 0.16 - 0.08; const n = tileFbm(tn, u * 20, v * 20, 20, 3);
    const k = m > 0.5 ? 0.55 + t + (n - 0.5) * 0.12 : 0.7 + (n - 0.5) * 0.1;
    o[0] = 175 * k; o[1] = 172 * k; o[2] = 165 * k; o[3] = m * 0.8 + n * 0.2;
  }, 3);

  // ---------------- ground: soil, packed road, spring grass, field furrows
  const GS = Q >= 1 ? 1024 : 512;
  // loess soil: fine grain, clods, scattered pebbles with contact shadow, dry cracks
  const worley = (u, v, n, seed) => { // tileable cellular distance (F1, F2)
    const x = u * n, y = v * n; const xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j; const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n;
      const h1 = hash(wx * 7 + seed, wy * 13 + seed), h2 = hash(wx * 11 + seed + 3, wy * 5 + seed + 1);
      const d = Math.hypot(cx + h1 - x, cy + h2 - y); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return [f1, f2];
  };
  lazy('soil', () => genHQ(GS, GS, (u, v, o) => {
    const n = tileFbm(tn, u * 8, v * 8, 8, 6), fine = tileFbm(tn2, u * 64, v * 64, 64, 3);
    const [p1, p2] = worley(u, v, 36, 5); const peb = smoothstep(0.26, 0.14, p1) * (hash(Math.floor(u * 36), Math.floor(v * 36)) > 0.85 ? 1 : 0);
    const [c1, c2] = worley(u, v, 9, 9); const crack = smoothstep(0.03, 0.0, c2 - c1) * smoothstep(0.62, 0.78, tileFbm(tn3, u * 4, v * 4, 4, 3)) * 0.35;
    const clod = smoothstep(0.55, 0.75, tileFbm(tn3, u * 20, v * 20, 20, 3));
    let k = 0.8 + (n - 0.5) * 0.32 + (fine - 0.5) * 0.12 + clod * 0.06 - crack * 0.35;
    let r = 152 * k, g = 130 * k, b = 98 * k;
    if (peb > 0) { const pc = 0.75 + hash(Math.floor(u * 36) + 1, Math.floor(v * 36)) * 0.4; r = r * (1 - peb) + 150 * pc * peb; g = g * (1 - peb) + 145 * pc * peb; b = b * (1 - peb) + 132 * pc * peb; }
    const ao = 1 - smoothstep(0.34, 0.42, p1) * smoothstep(0.5, 0.42, p1) * 0.25 * (peb > 0 ? 0 : 1);
    o[0] = r * ao; o[1] = g * ao; o[2] = b * ao; o[3] = n * 0.8 + fine * 0.25 + peb * (1 - p1 * 3) * 1.4 + clod * 0.2 - crack * 0.8;
  }, 3.2));
  // packed road: lighter, smoother, worn ruts, hoof/foot prints, small embedded stones
  lazy('road', () => genHQ(GS, GS, (u, v, o) => {
    const n = tileFbm(tn3, u * 6, v * 6, 6, 5), fine = tileFbm(tn, u * 80, v * 80, 80, 2);
    const wob = tileFbm(tn, u * 2, v * 2, 2, 3) * 0.12;
    const rut = Math.pow(Math.abs(Math.sin((u + wob) * Math.PI * 4)), 10) * 0.9 + Math.pow(Math.abs(Math.sin((u + wob + 0.06) * Math.PI * 4)), 14) * 0.5;
    const [p1] = worley(u, v, 50, 21); const st = smoothstep(0.22, 0.12, p1) * (hash(Math.floor(u * 50), Math.floor(v * 50) + 7) > 0.7 ? 1 : 0);
    const [q1] = worley(u, v, 14, 33); const print = smoothstep(0.16, 0.06, q1) * (hash(Math.floor(u * 14) + 3, Math.floor(v * 14)) > 0.6 ? 1 : 0);
    let k = 0.92 + (n - 0.5) * 0.18 + (fine - 0.5) * 0.08 - rut * 0.07 - print * 0.06;
    let r = 176 * k, g = 157 * k, b = 124 * k;
    if (st) { r = r * 0.4 + 140 * 0.6; g = g * 0.4 + 136 * 0.6; b = b * 0.4 + 125 * 0.6; }
    o[0] = r; o[1] = g; o[2] = b; o[3] = n * 0.5 + fine * 0.15 - rut * 0.9 - print * 0.6 + st * 0.8;
  }, 2.6));
  lazy('grass', () => {
    // spring grass: dense blades of mixed greens and last year's straw over soil, clover patches
    const w = GS, h = GS; const c = canvas(w, h), x = c.getContext('2d');
    const id = x.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const n = tileFbm(tn, xx / w * 8, y / h * 8, 8, 4); const k = (y * w + xx) * 4; const kk = 0.62 + (n - 0.5) * 0.3; id.data[k] = 112 * kk; id.data[k + 1] = 100 * kk; id.data[k + 2] = 70 * kk; id.data[k + 3] = 255; }
    x.putImageData(id, 0, 0);
    const rnd = mulberry32(11); const n = Q >= 1 ? 70000 : 22000; const sc = w / 512;
    for (let i = 0; i < n; i++) {
      const px = rnd() * w, py = rnd() * h; const cl = tileFbm(tn2, px / w * 4, py / h * 4, 4, 3);
      if (rnd() > 0.3 + cl * 0.9) continue;
      const dry = rnd() < 0.42; const L = (4 + rnd() * 9) * sc; const a = -Math.PI / 2 + (rnd() - 0.5) * 1.3; const bend = (rnd() - 0.5) * L * 0.5;
      const g0 = dry ? [158 + rnd() * 32, 144 + rnd() * 26, 92 + rnd() * 22] : [92 + rnd() * 40, 116 + rnd() * 44, 52 + rnd() * 24];
      x.strokeStyle = `rgba(${g0[0] | 0},${g0[1] | 0},${g0[2] | 0},0.92)`; x.lineWidth = (0.9 + rnd() * 1.1) * sc; x.lineCap = 'round';
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * L * 0.5 + bend, py + Math.sin(a) * L * 0.5, px + Math.cos(a) * L + bend * 1.6, py + Math.sin(a) * L); x.stroke();
    }
    for (let i = 0; i < 260; i++) { const px = rnd() * w, py = rnd() * h; for (let k = 0; k < 3; k++) { x.fillStyle = `rgba(${60 + rnd() * 30 | 0},${100 + rnd() * 40 | 0},${40 + rnd() * 20 | 0},0.85)`; x.beginPath(); x.arc(px + (rnd() - 0.5) * 6 * sc, py + (rnd() - 0.5) * 6 * sc, 2.4 * sc, 0, 7); x.fill(); } }
    const d = x.getImageData(0, 0, w, h).data; const out = new Uint8Array(d.length); const Hh = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { out[i * 4] = d[i * 4]; out[i * 4 + 1] = d[i * 4 + 1]; out[i * 4 + 2] = d[i * 4 + 2]; const gr = d[i * 4 + 1] - (d[i * 4] + d[i * 4 + 2]) / 2; Hh[i] = clamp(0.35 + gr / 90, 0, 1); out[i * 4 + 3] = Hh[i] * 255; }
    return { map: dataTex(out, w, h, true), normalMap: dataTex(new Uint8Array(heightToNormal(Hh, w, h, 2.2, true).buffer), w, h, false) };
  });
  lazy('field', () => genHQ(Q >= 1 ? 1024 : 512, Q >= 1 ? 1024 : 512, (u, v, o) => {
    const rows = 10; const fr = fract(v * rows); const ridge = Math.sin(fr * Math.PI);
    const n = tileFbm(tn, u * 12, v * 12, 12, 4), fine = tileFbm(tn2, u * 70, v * 70, 70, 2);
    const sprout = ridge > 0.72 ? smoothstep(0.35, 0.6, tileFbm(tn2, u * 140, v * 40, 140, 2)) : 0;
    const k = 0.6 + ridge * 0.26 + (n - 0.5) * 0.2 + (fine - 0.5) * 0.1;
    let r = 130 * k, g = 112 * k, b = 82 * k;
    r = r * (1 - sprout) + 92 * sprout; g = g * (1 - sprout) + 132 * sprout; b = b * (1 - sprout) + 50 * sprout;
    o[0] = r; o[1] = g; o[2] = b; o[3] = ridge * 1.3 + n * 0.3 + fine * 0.1 + sprout * 0.4;
  }, 3));
  // macro noise (grayscale) for breaking tiling
  {
    const w = 256; const d = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const n = tileFbm(tn3, x / w * 6, y / w * 6, 6, 5); const n2 = tileFbm(tn, x / w * 3, y / w * 3, 3, 3); const i = (y * w + x) * 4; d[i] = n * 255; d[i + 1] = n2 * 255; d[i + 2] = tileFbm(tn2, x / w * 12, y / w * 12, 12, 3) * 255; d[i + 3] = 255; }
    T.macro = toTex(d, w, w, false);
  }

  // ---------------- bark (vertical fissures), texture 0.6m x 1.2m
  lazy('bark', () => genHQ(Q >= 1 ? 512 : 256, Q >= 1 ? 1024 : 512, (u, v, o) => {
    const warp = tileFbm(tn, u * 4, v * 2, 4, 4) * 1.6;
    const a = Math.abs(Math.sin((u * 9 + warp + v * 1.3) * Math.PI)), b = Math.abs(Math.sin((u * 9 + warp - v * 1.3 + 0.37) * Math.PI));
    const ridge = Math.pow(Math.min(a, b) * 0.6 + Math.max(a, b) * 0.4, 0.55);
    const [f1, f2] = worley(u, v * 0.5, 10, 41); const plate = smoothstep(0.0, 0.18, f2 - f1);
    const fine = tileFbm(tn2, u * 40, v * 20, 40, 3);
    const hgt = ridge * 0.75 + plate * 0.25 + fine * 0.15;
    const moss = smoothstep(0.55, 0.78, tileFbm(tn3, u * 5, v * 3, 5, 4)) * smoothstep(0.35, 0.0, hgt - 0.35);
    const lichen = smoothstep(0.7, 0.85, tileFbm(tn, u * 18 + 3, v * 9, 18, 3)) * 0.6;
    const cav = Math.pow(hgt, 0.8);
    let r = (78 + 84 * cav) * (0.9 + fine * 0.2), g = (70 + 74 * cav) * (0.9 + fine * 0.2), bb = (60 + 62 * cav) * (0.9 + fine * 0.2);
    r = r * (1 - moss) + 72 * moss; g = g * (1 - moss) + 86 * moss; bb = bb * (1 - moss) + 44 * moss;
    r = r * (1 - lichen) + 150 * lichen; g = g * (1 - lichen) + 152 * lichen; bb = bb * (1 - lichen) + 138 * lichen;
    o[0] = r; o[1] = g; o[2] = bb; o[3] = hgt;
  }, 5.5));

  // ---------------- foliage cards (alpha)
  T.leaves = foliage.leaves(Q); T.willow = foliage.willow(Q); T.twigs = foliage.twigs(Q); T.blossom = foliage.blossom(Q);

  // ---------------- bamboo / reed mat (席)
  T.mat = genPair(256, 256, (u, v, o) => {
    const n = 12; const a = u * n, b = v * n; const ia = Math.floor(a), ib = Math.floor(b);
    const over = ((ia + ib) % 2 === 0);
    const fa = a - ia, fb = b - ib; const s = over ? Math.sin(fa * Math.PI) : Math.sin(fb * Math.PI);
    const k = 0.62 + s * 0.3 + (hash(ia, ib) - 0.5) * 0.12;
    o[0] = 172 * k; o[1] = 146 * k; o[2] = 98 * k; o[3] = s;
  }, 2);

  // ---------------- cloth (plain weave), near white, tinted by vertex color
  T.cloth = genPair(256, 256, (u, v, o) => {
    const n = tileFbm(tn, u * 10, v * 10, 10, 3); const wv = 0.5 + 0.5 * Math.sin(u * 256 * 1.3) * Math.sin(v * 256 * 1.3);
    const k = 0.84 + wv * 0.06 + (n - 0.5) * 0.14; o[0] = 235 * k; o[1] = 230 * k; o[2] = 218 * k; o[3] = wv * 0.3 + n * 0.3;
  }, 1);

  // ---------------- lattice windows: left half = bars over dark interior, right half = bars over paper
  {
    const w = 256, h = 256; const c = canvas(w, h), x = c.getContext('2d');
    x.fillStyle = '#1a1510'; x.fillRect(0, 0, w / 2, h); x.fillStyle = '#d8ceb5'; x.fillRect(w / 2, 0, w / 2, h);
    // paper stains
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(120,100,70,${Math.random() * 0.08})`; x.beginPath(); x.arc(w / 2 + Math.random() * w / 2, Math.random() * h, 4 + Math.random() * 14, 0, 7); x.fill(); }
    for (const ox of [0, w / 2]) {
      x.fillStyle = '#4a3324';
      x.fillRect(ox, 0, w / 2, 10); x.fillRect(ox, h - 10, w / 2, 10); x.fillRect(ox, 0, 8, h); x.fillRect(ox + w / 2 - 8, 0, 8, h);
      for (let i = 1; i < 9; i++) { const bx = ox + 8 + i * ((w / 2 - 16) / 9) - 3; x.fillStyle = '#5a3f2c'; x.fillRect(bx, 0, 6, h); x.fillStyle = 'rgba(255,230,190,0.12)'; x.fillRect(bx, 0, 2, h); }
      x.fillStyle = '#4a3324'; x.fillRect(ox, h * 0.48, w / 2, 7);
    }
    T.lattice = canvasTex(c);
  }

  // ---------------- water ripples are procedural in the shader
  return T;
}

// grass blades for 3D tufts (alpha)
export function grassBlades(Q) {
  const w = Q >= 1 ? 256 : 128, h = w; const c = canvas(w, h), x = c.getContext('2d'); const rnd = mulberry32(55); const sc = w / 128;
  for (let i = 0; i < 46; i++) {
    const bx = w * (0.06 + rnd() * 0.88), L = h * (0.35 + rnd() * 0.62), bend = (rnd() - 0.5) * w * 0.4; const dry = rnd() < 0.3; const k = rnd();
    const c0 = dry ? [170 + k * 34, 156 + k * 28, 104 + k * 22] : [118 + k * 40, 140 + k * 40, 66 + k * 24];
    const wd = (0.8 + rnd() * 0.9) * sc;
    const gr = x.createLinearGradient(0, h, 0, h - L); gr.addColorStop(0, `rgb(${c0[0] * 0.55 | 0},${c0[1] * 0.55 | 0},${c0[2] * 0.5 | 0})`); gr.addColorStop(1, `rgb(${c0[0] * 1.1 | 0},${c0[1] * 1.08 | 0},${c0[2] * 0.95 | 0})`);
    x.fillStyle = gr; x.beginPath(); x.moveTo(bx - wd, h); x.quadraticCurveTo(bx - wd * 0.6 + bend * 0.4, h - L * 0.55, bx + bend, h - L); x.quadraticCurveTo(bx + wd * 0.6 + bend * 0.4, h - L * 0.55, bx + wd, h); x.closePath(); x.fill();
  }
  return canvasTex(c, true, false);
}

// A hanging scroll on aged silk: ink mountains, bamboo, plum blossom or a line of old verse.
const VERSES = ['疏影横斜水清浅', '春江水暖鸭先知', '梨花院落溶溶月'];
export const SCROLLS = ['hill', 'hill', 'hill', 'bamboo', 'plum', 'verse', 'verse', 'verse'].map((art, i) => ({ id: 'scroll' + i, text: art, dir: 'v', style: 'scroll', n: i }));
function paintScroll(x, X, Y, w, h, s, font) {
  const rnd = mulberry32(700 + s.n * 13), art = s.text, m = 13, top = 58, bot = h - 40; x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); x.translate(X, Y);
  x.fillStyle = ['#5c6652', '#6e5a44', '#4e5a68'][s.n % 3]; x.fillRect(0, 0, w, h); x.fillStyle = '#a58d5c'; x.fillRect(0, 24, w, 5); x.fillRect(0, h - 22, w, 4); // mounting
  const g = x.createLinearGradient(0, top, 0, bot); g.addColorStop(0, '#d9c69c'); g.addColorStop(1, '#c9b07e'); x.fillStyle = g; x.fillRect(m, top, w - 2 * m, bot - top); x.beginPath(); x.rect(m, top, w - 2 * m, bot - top); x.clip();
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(110,80,40,${rnd() * 0.05})`; x.beginPath(); x.arc(rnd() * w, top + rnd() * (bot - top), 3 + rnd() * 16, 0, 7); x.fill(); }
  x.lineCap = 'round'; const ink = (a) => `rgba(38,34,30,${a})`;
  if (art === 'hill') {
    for (let l = 0; l < 4; l++) {
      const base = top + (bot - top) * (0.4 + l * 0.17), amp = (bot - top) * (0.3 - l * 0.045), c0 = w * (0.25 + rnd() * 0.5), wide = w * (0.2 + rnd() * 0.14), ridge = (u) => base - amp * Math.exp(-(((u - c0) / wide) ** 2)) - amp * 0.35 * Math.exp(-(((u - c0 - wide * 1.6) / wide) ** 2)) + Math.sin(u * 0.21 + l * 3) * 3 + Math.sin(u * 0.63 + l) * 2;
      x.beginPath(); x.moveTo(0, base + 60); for (let u = 0; u <= w; u += 3) x.lineTo(u, ridge(u)); x.lineTo(w, base + 60); const f = x.createLinearGradient(0, base - amp, 0, base + 30); f.addColorStop(0, ink(0.26 + l * 0.13)); f.addColorStop(1, ink(0)); x.fillStyle = f; x.fill();
      x.strokeStyle = ink(0.3 + l * 0.14); x.lineWidth = 1.3; x.beginPath(); for (let u = 0; u <= w; u += 3) x[u ? 'lineTo' : 'moveTo'](u, ridge(u)); x.stroke();
      for (let i = 0; i < 46; i++) { const u = rnd() * w, y = ridge(u) + rnd() * amp * 0.6, k = u < c0 ? -1 : 1; x.strokeStyle = ink(0.05 + rnd() * 0.16); x.lineWidth = 0.8 + rnd(); x.beginPath(); x.moveTo(u, y); x.lineTo(u + k * (2 + rnd() * 5), y + 5 + rnd() * 10); x.stroke(); }
    }
    for (let i = 0; i < 5; i++) { const u = w * (0.2 + rnd() * 0.6), y = bot - 14 - rnd() * 16; x.strokeStyle = ink(0.8); x.lineWidth = 1.6; x.beginPath(); x.moveTo(u, y + 10); x.lineTo(u + 2, y - 16); x.stroke(); for (let k = 0; k < 12; k++) { x.fillStyle = ink(0.35 + rnd() * 0.3); x.beginPath(); x.ellipse(u + (rnd() - 0.5) * 18, y - 12 - rnd() * 14, 4, 1.6, 0, 0, 7); x.fill(); } }
  } else if (art === 'verse') {
    x.fillStyle = '#1e1a17'; x.textAlign = 'center'; x.textBaseline = 'middle'; const t = [...VERSES[s.n % VERSES.length]], k = (bot - top - 26) / t.length; x.font = `${k * 1.02}px ${font}`; t.forEach((ch, i) => x.fillText(ch, w * 0.53, top + 12 + k * (i + 0.5)));
  } else {
    const bamboo = art === 'bamboo';
    for (let j = 0; j < (bamboo ? 4 : 2); j++) {
      let u = bamboo ? w * (0.25 + j * 0.17) : w * 0.2, y = bot, a = bamboo ? -1.55 + (rnd() - 0.5) * 0.16 : -1.0 - j * 0.35; const L = bamboo ? 38 : 24;
      for (let i = 0; i < (bamboo ? 9 : 13); i++) {
        const nu = u + Math.cos(a) * L, ny = y + Math.sin(a) * L; x.strokeStyle = ink(0.45 + rnd() * 0.4); x.lineWidth = bamboo ? 4.2 - j * 0.6 : Math.max(1, 6 - i * 0.45); x.beginPath(); x.moveTo(u, y); x.lineTo(nu, ny + (bamboo ? 2.5 : 0)); x.stroke(); u = nu; y = ny; a += bamboo ? 0 : (rnd() - 0.45) * 0.7;
        if (bamboo) { if (i > 2) for (let k = 0; k < 5; k++) { const b = 0.4 + rnd() * 2.3; x.fillStyle = ink(0.4 + rnd() * 0.45); x.save(); x.translate(u, y); x.rotate(b); x.beginPath(); x.ellipse(13, 0, 13, 2.3, 0, 0, 7); x.fill(); x.restore(); } }
        else for (let k = 0; k < 3; k++) { const fu = u + (rnd() - 0.5) * 26, fy = y + (rnd() - 0.5) * 26; x.fillStyle = `rgba(${170 + rnd() * 40 | 0},70,66,0.8)`; for (let q = 0; q < 5; q++) { x.beginPath(); x.arc(fu + Math.cos(q * 1.257) * 2.6, fy + Math.sin(q * 1.257) * 2.6, 2.2, 0, 7); x.fill(); } }
      }
    }
  }
  x.fillStyle = 'rgba(168,44,30,0.9)'; x.fillRect(m + 8, bot - 26, 11, 11); x.restore();
}

// Sign atlas: draws all shop signs into one texture; returns {tex, uv(name) -> [u0,v0,u1,v1], aspect}
export function buildSignAtlas(signs, font) {
  const W = 2048, H = 2048; const c = canvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#2a2018'; x.fillRect(0, 0, W, H);
  const map = {}; let cx = 0, cy = 0, rowH = 0;
  const pad = 6;
  // one picture per distinct sign, tallest first, so that every shop in town finds room
  const size = (s) => { const n = [...s.text].length, cell = s.style === 'flag' ? 110 : 84; return s.style === 'scroll' ? [156, 384, 0] : s.dir === 'v' ? [cell + (s.style === 'flag' ? 70 : 24), cell * n + (s.style === 'flag' ? 110 : 32), cell] : [cell * n + 32, cell + 24, cell]; };
  const groups = new Map(); for (const s of signs) { const k = s.style === 'scroll' ? s.id : [s.text, s.dir, s.style].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  for (const group of [...groups.values()].sort((a, b) => size(b[0])[1] - size(a[0])[1])) {
    const s = group[0], vertical = s.dir === 'v';
    const n = [...s.text].length;
    const [w, h, cell] = size(s);
    if (cx + w + pad > W) { cx = 0; cy += rowH + pad; rowH = 0; }
    if (cy + h > H) { console.warn('sign picture is full'); break; }
    if (s.style === 'scroll') { paintScroll(x, cx, cy, w, h, s, font); for (const g of group) map[g.id] = { uv: [cx / W, 1 - (cy + h) / H, (cx + w) / W, 1 - cy / H], aspect: w / h, vertical: true }; cx += w + pad; rowH = Math.max(rowH, h); continue; }
    const st = s.style || 'board';
    // background
    if (st === 'board') { x.fillStyle = '#1e1712'; x.fillRect(cx, cy, w, h); x.strokeStyle = '#6b4a2a'; x.lineWidth = 8; x.strokeRect(cx + 4, cy + 4, w - 8, h - 8); }
    else if (st === 'light') { x.fillStyle = '#e9dfc6'; x.fillRect(cx, cy, w, h); x.strokeStyle = '#3a2a1c'; x.lineWidth = 8; x.strokeRect(cx + 4, cy + 4, w - 8, h - 8); }
    else if (st === 'flag') { x.fillStyle = '#e6dcc2'; x.fillRect(cx, cy, w, h); x.fillStyle = s.dye || '#2f4a6b'; const e = w * 0.2; x.fillRect(cx, cy, e, h); x.fillRect(cx + w - e, cy, e, h); x.fillRect(cx, cy, w, 26); x.fillRect(cx, cy + h - 44, w, 44); }
    else if (st === 'red') { x.fillStyle = '#7a2a1e'; x.fillRect(cx, cy, w, h); x.strokeStyle = '#c9a25a'; x.lineWidth = 6; x.strokeRect(cx + 5, cy + 5, w - 10, h - 10); }
    // grain
    for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(${st === 'light' || st === 'flag' ? '80,60,40' : '255,230,200'},${Math.random() * 0.04})`; x.fillRect(cx + Math.random() * w, cy, 1 + Math.random() * 3, h); }
    x.fillStyle = st === 'board' ? '#e8d9b0' : st === 'red' ? '#f0d79a' : '#1c1814';
    x.font = `${cell * 0.78}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    const chars = [...s.text];
    chars.forEach((ch, i) => {
      if (vertical) x.fillText(ch, cx + w / 2, cy + (st === 'flag' ? 44 : 16) + cell * (i + 0.5) + 2);
      else x.fillText(ch, cx + 16 + cell * (i + 0.5), cy + h / 2 + 2);
    });
    for (const g of group) map[g.id] = { uv: [cx / W, 1 - (cy + h) / H, (cx + w) / W, 1 - cy / H], aspect: w / h, vertical };
    cx += w + pad; rowH = Math.max(rowH, h);
  }
  const tex = canvasTex(c, true, false); tex.anisotropy = 8;
  return { tex, map };
}
