const sharp = require('/home/ubuntu/sea/node_modules/sharp');
(async () => {
  const src = process.argv[2];
  // downscale to 1/4 and compute per-column mean brightness and saturation
  const W = 38414, H = 1800, f = 4;
  const { data, info } = await sharp(src, { limitInputPixels: false }).resize(Math.round(W / f), Math.round(H / f)).raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, ch = info.channels;
  const col = (x) => { let b = 0, s = 0; for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y++) { const i = (y * w + x) * ch; const r = data[i], g = data[i + 1], bb = data[i + 2]; b += (r + g + bb) / 3; s += Math.max(r, g, bb) - Math.min(r, g, bb); } const n = Math.floor(h * 0.6); return [b / n, s / n]; };
  let out = [];
  for (let x = 150; x < 260; x++) { const [b, s] = col(x); out.push(`${x * f}:${b.toFixed(0)}/${s.toFixed(0)}`); }
  console.log('LEFT', out.join(' '));
  out = [];
  for (let x = 9340; x < 9460; x++) { const [b, s] = col(x); out.push(`${x * f}:${b.toFixed(0)}/${s.toFixed(0)}`); }
  console.log('RIGHT', out.join(' '));
  // top/bottom rows
  const row = (y) => { let b = 0; for (let x = 1000; x < 8000; x++) { const i = (y * w + x) * ch; b += (data[i] + data[i + 1] + data[i + 2]) / 3; } return b / 7000; };
  out = []; for (let y = 0; y < 14; y++) out.push(`${y * f}:${row(y).toFixed(0)}`); console.log('TOP', out.join(' '));
  out = []; for (let y = h - 14; y < h; y++) out.push(`${y * f}:${row(y).toFixed(0)}`); console.log('BOT', out.join(' '));
})();
