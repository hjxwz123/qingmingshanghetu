// side-by-side: painting segment (top) vs 3D render (bottom)
const sharp = require('/home/ubuntu/sea/node_modules/sharp');
const [,, segDir, cmpDir, outDir] = process.argv; const fs = require('fs');
(async () => {
  for (let k = 0; k < 16; k++) {
    const kk = String(k).padStart(2, '0'); const r = `${cmpDir}/cmp_${kk}.png`; if (!fs.existsSync(r)) continue;
    const top = await sharp(`${segDir}/seg_${kk}.jpg`).resize(700, 525).toBuffer();
    const bot = await sharp(r).resize(700, 525).toBuffer();
    await sharp({ create: { width: 700, height: 1056, channels: 3, background: '#111' } }).composite([{ input: top, top: 0, left: 0 }, { input: bot, top: 531, left: 0 }]).jpeg({ quality: 82 }).toFile(`${outDir}/pair_${kk}.jpg`);
  }
})();
