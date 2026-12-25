import * as THREE from './three.js';
import { mulberry32 } from './util.js';

// Pictures for the tree cards: sprays of small leaves, hanging willow shoots, twigs in bud and spring
// blossom. About 1.5 mm a pixel, so a leaf keeps its real size next to a person.

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const css = (c, k = 1) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Canvas to texture. Clear pixels take the mean foliage colour: left black they would darken every
// smaller mip level and trees would turn black with distance.
function toTexture(c, srgb, fill, repeatY = false) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, a = src[i + 3];
    if (a < 8) { out[o] = fill[0]; out[o + 1] = fill[1]; out[o + 2] = fill[2]; } else { out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2]; }
    out[o + 3] = a;
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeatY) t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}

// A branching shoot growing up from the middle of the lower edge.
function grow(rnd, w, { levels, side, spread, height = 0.86, thick = 1 / 95, stems = [[0, 0, 1]] }) {
  const seg = [];
  const go = (x, y, a, len, wd, d) => {
    const n = Math.max(3, Math.round(len / (w * 0.045))), bend = (rnd() - 0.5) * 0.9 / n; let px = x, py = y, dir = a;
    for (let i = 1; i <= n; i++) {
      dir += bend + (rnd() - 0.5) * 0.17; const qx = px + Math.cos(dir) * len / n, qy = py + Math.sin(dir) * len / n;
      seg.push({ x0: px, y0: py, x1: qx, y1: qy, w: wd * (1 - i / n * 0.55), d, a: dir, t: i / n }); px = qx; py = qy;
      if (d < levels && i < n && i >= (d ? 1 : 2) && rnd() < side) go(px, py, dir + (i % 2 ? 1 : -1) * (spread + rnd() * 0.35), len * (0.64 - 0.34 * i / n) * (0.75 + rnd() * 0.45), wd * 0.58, d + 1);
    }
  };
  for (const [dx, a, l] of stems) go(w * (0.5 + dx), w, a - Math.PI / 2, w * height * l, w * thick, 0); return seg;
}
function drawTwigs(x, seg, w, dark, light) {
  x.lineCap = 'round';
  for (const s of seg) {
    const wd = Math.max(s.w, w / 900); x.strokeStyle = css(dark, 1 + s.d * 0.08); x.lineWidth = wd; x.beginPath(); x.moveTo(s.x0, s.y0); x.lineTo(s.x1, s.y1); x.stroke();
    if (wd > w / 500) { x.strokeStyle = css(light); x.lineWidth = wd * 0.35; x.beginPath(); x.moveTo(s.x0 - wd * 0.2, s.y0); x.lineTo(s.x1 - wd * 0.2, s.y1); x.stroke(); }
  }
}
const leafPath = (x, L, W) => { x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(L * 0.22, -W * 1.2, L * 0.68, -W * 0.95, L, 0); x.bezierCurveTo(L * 0.68, W * 0.95, L * 0.22, W * 1.2, 0, 0); x.closePath(); };
// One leaf into the colour picture and its two tilted halves into the surface-direction picture.
function leaf(x, nx, rnd, px, py, a, L, W, col, shade) {
  x.save(); x.translate(px, py); x.rotate(a);
  const g = x.createLinearGradient(0, -W, 0, W); g.addColorStop(0, css(col, 0.84 * shade)); g.addColorStop(0.5, css(col, 1.04 * shade)); g.addColorStop(1, css(col, 0.94 * shade)); x.fillStyle = g; leafPath(x, L, W); x.fill();
  if (shade > 0.8) { x.strokeStyle = css(mix(col, [225, 230, 175], 0.4), shade); x.lineWidth = Math.max(0.5, L * 0.022); x.beginPath(); x.moveTo(0, 0); x.lineTo(L * 0.9, 0); x.stroke(); }
  x.restore(); if (!nx) return;
  const tx = (rnd() - 0.5) * 1.1, ty = (rnd() - 0.5) * 1.1;
  nx.save(); nx.translate(px, py); nx.rotate(a);
  for (const s of [-1, 1]) { // a leaf folds a little along its rib
    const lx = tx - Math.sin(a) * s * 0.35, ly = ty - Math.cos(a) * s * 0.35, l = Math.hypot(lx, ly, 1); nx.fillStyle = `rgb(${(lx / l * 0.5 + 0.5) * 255 | 0},${(ly / l * 0.5 + 0.5) * 255 | 0},${(1 / l * 0.5 + 0.5) * 255 | 0})`;
    nx.save(); nx.beginPath(); nx.rect(0, s < 0 ? -W * 2 : 0, L, W * 2); nx.clip(); leafPath(nx, L, W); nx.fill(); nx.restore();
  }
  nx.restore();
}
const flat = (w, h) => { const c = canvas(w, h), x = c.getContext('2d'); x.fillStyle = 'rgb(128,128,255)'; x.fillRect(0, 0, w, h); return [c, x]; };

export function leaves(Q) {
  const w = Q >= 1 ? 1024 : 384, c = canvas(w, w), x = c.getContext('2d'), [nc, nx] = flat(w, w), rnd = mulberry32(21);
  // several shoots of unequal length fanning out: the outline stays ragged, so a card never reads as one big leaf
  const seg = grow(rnd, w, { levels: 2, side: 0.62, spread: 0.8, stems: [[0, 0.06, 0.92], [-0.02, -0.52, 0.8], [0.02, 0.6, 0.66], [-0.03, -0.98, 0.5], [0.03, 1.05, 0.52]] }); drawTwigs(x, seg, w, [86, 72, 54], [128, 112, 86]);
  const list = [];
  for (const s of seg) { if (s.d < 2 && s.t < 0.45) continue; const lush = 0.5 + 0.5 * Math.sin(s.x0 / w * 17 + 1.3) * Math.sin(s.y0 / w * 14); if (rnd() < 0.3 + 0.6 * lush) list.push([s, rnd(), rnd() < 0.5 ? -1 : 1, rnd()]); }
  // underside of the spray first and in shade, sunlit young leaves last
  list.sort((a, b) => a[3] - b[3]);
  for (const [s, f, side, z] of list) {
    const px = s.x0 + (s.x1 - s.x0) * f, py = s.y0 + (s.y1 - s.y0) * f, L = w * (0.038 + rnd() * 0.026) * (0.8 + z * 0.3), young = rnd() < 0.3;
    leaf(x, nx, rnd, px, py, s.a + side * (0.5 + rnd() * 0.75), L, L * (0.24 + rnd() * 0.05), mix(young ? [160, 166, 92] : [104, 122, 64], young ? [180, 180, 112] : [134, 146, 80], rnd()), 0.5 + 0.55 * z);
  }
  return { map: toTexture(c, true, [116, 130, 70]), normalMap: toTexture(nc, false, [128, 128, 255]) };
}

// One length of hanging willow shoot; it repeats along longer shoots.
export function willow(Q) {
  const w = Q >= 1 ? 128 : 48, h = w * 8, c = canvas(w, h), x = c.getContext('2d'), [nc, nx] = flat(w, h), rnd = mulberry32(33), stem = (t) => w / 2 + Math.sin(t * Math.PI * 2) * w * 0.02;
  x.strokeStyle = 'rgb(134,118,66)'; x.lineWidth = w * 0.022; x.beginPath(); for (let i = 0; i <= 40; i++) x[i ? 'lineTo' : 'moveTo'](stem(i / 40), i / 40 * h); x.stroke();
  const n = 46;
  for (let i = 0; i < n; i++) {
    const t = i / n, side = i % 2 ? 1 : -1, L = w * (0.3 + rnd() * 0.13), a = Math.PI / 2 - side * (0.6 + rnd() * 0.4), col = mix(rnd() < 0.4 ? [184, 192, 92] : [132, 154, 62], [196, 206, 112], rnd() * 0.5);
    for (const o of [0, h, -h]) { const y = t * h + o; if (y > -L && y < h + L) leaf(x, nx, rnd, stem(t), y, a, L, L * 0.105, col, 0.8 + rnd() * 0.25); }
  }
  for (let i = 0; i < 4; i++) { const t = 0.1 + rnd() * 0.8; x.fillStyle = 'rgb(212,206,128)'; x.beginPath(); x.ellipse(stem(t) + (rnd() - 0.5) * w * 0.08, t * h, w * 0.022, w * 0.08, 0, 0, 7); x.fill(); } // catkins
  return { map: toTexture(c, true, [148, 164, 76], true), normalMap: toTexture(nc, false, [128, 128, 255], true) };
}

// Twigs in early spring: fine branching with buds and the first tiny leaves.
export function twigs(Q) {
  const w = Q >= 1 ? 1024 : 384, c = canvas(w, w), x = c.getContext('2d'), rnd = mulberry32(44), seg = grow(rnd, w, { levels: 3, side: 0.82, spread: 0.5, height: 0.9 });
  drawTwigs(x, seg, w, [104, 88, 70], [156, 140, 116]);
  for (const s of seg) {
    if (s.d < 2) continue; const k = rnd();
    if (k < 0.5) leaf(x, null, rnd, s.x1, s.y1, s.a + (rnd() - 0.5) * 1.6, w * (0.012 + rnd() * 0.012), w * 0.004, mix([150, 156, 84], [176, 164, 98], rnd()), 0.8 + rnd() * 0.3);
    else if (k < 0.75) { x.fillStyle = css([146, 104, 76]); x.beginPath(); x.ellipse(s.x1, s.y1, w * 0.0035, w * 0.0055, s.a, 0, 7); x.fill(); }
  }
  return { map: toTexture(c, true, [122, 110, 82]), normalMap: null };
}

// Apricot and peach blossom: five-petalled flowers crowding bare twigs.
export function blossom(Q) {
  const w = Q >= 1 ? 1024 : 384, c = canvas(w, w), x = c.getContext('2d'), [nc, nx] = flat(w, w), rnd = mulberry32(57), seg = grow(rnd, w, { levels: 2, side: 0.9, spread: 0.58 });
  drawTwigs(x, seg, w, [84, 62, 54], [128, 102, 90]); const list = [];
  for (const s of seg) { if (!s.d && s.t < 0.35) continue; for (let k = 0; k < 2; k++) if (rnd() < 0.8) list.push([s, rnd(), rnd()]); }
  list.sort((a, b) => a[2] - b[2]);
  for (const [s, f, z] of list) {
    const r = w * (0.0115 + rnd() * 0.005), px = s.x0 + (s.x1 - s.x0) * f + (rnd() - 0.5) * w * 0.02, py = s.y0 + (s.y1 - s.y0) * f + (rnd() - 0.5) * w * 0.02, shade = 0.62 + 0.42 * z, turn = rnd() * 6.28, flatten = 0.6 + rnd() * 0.4;
    const lx = (rnd() - 0.5) * 1.2, ly = (rnd() - 0.5) * 1.2, l = Math.hypot(lx, ly, 1); nx.fillStyle = `rgb(${(lx / l * 0.5 + 0.5) * 255 | 0},${(ly / l * 0.5 + 0.5) * 255 | 0},${(1 / l * 0.5 + 0.5) * 255 | 0})`; nx.beginPath(); nx.arc(px, py, r * 1.1, 0, 7); nx.fill();
    x.save(); x.translate(px, py); x.rotate(turn); x.scale(1, flatten);
    if (rnd() < 0.16) { x.fillStyle = css([214, 128, 142], shade); x.beginPath(); x.arc(0, 0, r * 0.5, 0, 7); x.fill(); x.restore(); continue; } // bud
    const col = mix([246, 214, 216], [252, 240, 236], rnd());
    for (let p = 0; p < 5; p++) { const a = p / 5 * Math.PI * 2; x.fillStyle = css(col, shade * (0.93 + 0.07 * (p % 2))); x.beginPath(); x.ellipse(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56, r * 0.56, r * 0.46, a, 0, 7); x.fill(); }
    x.fillStyle = css([206, 112, 124], shade); x.beginPath(); x.arc(0, 0, r * 0.2, 0, 7); x.fill(); x.fillStyle = css([240, 210, 120], shade); for (let p = 0; p < 5; p++) { const a = p * 1.2566 + 0.6; x.fillRect(Math.cos(a) * r * 0.34, Math.sin(a) * r * 0.34, r * 0.1, r * 0.1); }
    x.restore();
  }
  for (const s of seg) if (s.d === 2 && s.t > 0.8 && rnd() < 0.5) leaf(x, nx, rnd, s.x1, s.y1, s.a, w * 0.022, w * 0.005, [150, 164, 80], 1);
  return { map: toTexture(c, true, [226, 190, 190]), normalMap: toTexture(nc, false, [128, 128, 255]) };
}
