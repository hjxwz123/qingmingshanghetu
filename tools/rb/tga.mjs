// minimal TGA reader (uncompressed true-colour, 24/32 bpp) -> { width, height, channels, data } top-down RGB(A)
import fs from 'fs';
export function readTGA(file) {
  const b = fs.readFileSync(file); const idLen = b[0], type = b[2], w = b.readUInt16LE(12), h = b.readUInt16LE(14), bpp = b[16], desc = b[17];
  if (type !== 2 && type !== 10) throw new Error('unsupported TGA type ' + type);
  const ch = bpp / 8, out = Buffer.alloc(w * h * ch); const topDown = (desc & 0x20) !== 0; let p = 18 + idLen;
  const px = new Uint8Array(w * h * ch);
  if (type === 2) b.copy(px, 0, p, p + w * h * ch);
  else { let i = 0; while (i < w * h) { const c = b[p++]; const n = (c & 0x7f) + 1; if (c & 0x80) { for (let k = 0; k < n; k++) for (let q = 0; q < ch; q++) px[(i + k) * ch + q] = b[p + q]; p += ch; } else { for (let k = 0; k < n * ch; k++) px[i * ch + k] = b[p + k]; p += n * ch; } i += n; } }
  for (let y = 0; y < h; y++) { const sy = topDown ? y : h - 1 - y; for (let x = 0; x < w; x++) { const s = (sy * w + x) * ch, d = (y * w + x) * ch; out[d] = px[s + 2]; out[d + 1] = px[s + 1]; out[d + 2] = px[s]; if (ch === 4) out[d + 3] = px[s + 3]; } }
  return { width: w, height: h, channels: ch, data: out };
}
