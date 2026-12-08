// painting segment at 1400x1050 with a labelled 100px grid, for annotation
const sharp = require('/home/ubuntu/sea/node_modules/sharp');
const [,, src, out, kStr] = process.argv; const k = +kStr;
(async () => {
  const W = 38414, H = 1800; const left = Math.round(k * W / 16), w = Math.round((k + 1) * W / 16) - left;
  const base = await sharp(src, { limitInputPixels: false }).extract({ left, top: 0, width: w, height: H }).resize(1400, 1050).toBuffer();
  let svg = `<svg width="1400" height="1050" xmlns="http://www.w3.org/2000/svg">`;
  for (let x = 0; x <= 1400; x += 100) svg += `<line x1="${x}" y1="0" x2="${x}" y2="1050" stroke="#ff2a2a" stroke-opacity="0.55" stroke-width="1.5"/><text x="${x + 3}" y="16" fill="#ff2a2a" font-size="15" font-family="sans-serif">${x}</text>`;
  for (let y = 0; y <= 1050; y += 100) svg += `<line x1="0" y1="${y}" x2="1400" y2="${y}" stroke="#2a6bff" stroke-opacity="0.55" stroke-width="1.5"/><text x="3" y="${y - 3}" fill="#2a6bff" font-size="15" font-family="sans-serif">${y}</text>`;
  svg += `</svg>`;
  await sharp(base).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 80 }).toFile(out);
})();
