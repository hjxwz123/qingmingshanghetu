const sharp = require('/home/ubuntu/sea/node_modules/sharp'); const fs = require('fs');
const [,, dir, out] = process.argv; const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
(async () => {
  const cols = 6, cw = 200, ch = 220; const rows = Math.ceil(files.length / cols); const comps = [];
  for (let i = 0; i < files.length; i++) {
    const img = await sharp(`${dir}/${files[i]}`).resize(cw, 200, { fit: 'cover' }).flatten({ background: '#222' }).toBuffer();
    const label = Buffer.from(`<svg width="${cw}" height="20"><rect width="100%" height="100%" fill="#111"/><text x="4" y="14" font-size="12" fill="#fff" font-family="sans-serif">${files[i].replace('.png', '')}</text></svg>`);
    comps.push({ input: img, left: (i % cols) * cw, top: Math.floor(i / cols) * ch }, { input: label, left: (i % cols) * cw, top: Math.floor(i / cols) * ch + 200 });
  }
  await sharp({ create: { width: cols * cw, height: rows * ch, channels: 3, background: '#000' } }).composite(comps).jpeg({ quality: 80 }).toFile(out);
})();
