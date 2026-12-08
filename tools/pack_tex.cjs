const sharp = require('/home/ubuntu/sea/node_modules/sharp'); const fs = require('fs');
const src = 'raw/ph', out = 'assets/tex';
(async () => {
  for (const f of fs.readdirSync(src)) {
    const m = f.match(/^(.*)_(Diffuse|nor_gl|arm)\.jpg$/); if (!m) continue;
    const suf = { Diffuse: 'd', nor_gl: 'n', arm: 'a' }[m[2]];
    await sharp(`${src}/${f}`).jpeg({ quality: suf === 'n' ? 86 : 80, mozjpeg: true }).toFile(`${out}/${m[1]}_${suf}.jpg`);
  }
})();
