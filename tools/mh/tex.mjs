// skins -> assets/people/skin_<name>.jpg (2048), parts atlas -> parts.png
import fs from 'fs'; import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const sharp = require('/home/ubuntu/sea/node_modules/sharp');
import { SYS, ROOT } from './mh.mjs';
const OUT = `${ROOT}/assets/people`;
const skins = ['young_asian_male', 'middleage_asian_male', 'old_asian_male', 'young_asian_female', 'middleage_asian_female', 'old_asian_female'];
for (const s of skins) {
  const dir = `${SYS}/skins/${s}`; const png = fs.readdirSync(dir).find((f) => f.endsWith('.png'));
  await sharp(`${dir}/${png}`).jpeg({ quality: 82, mozjpeg: true }).toFile(`${OUT}/skin_${s}.jpg`);
  console.log(s, fs.statSync(`${OUT}/skin_${s}.jpg`).size);
}
const comp = []; const cell = async (f, c, r) => comp.push({ input: await sharp(f).resize(256, 256).toBuffer(), left: c * 256, top: r * 256 });
{ // East-Asian dark brown iris
  const { data, info } = await sharp(`${SYS}/eyes/materials/brown_eye.png`).resize(256, 256).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < info.width * info.height; i++) { const o = i * 4; const r = data[o], g = data[o + 1], b = data[o + 2]; const sat = r - (g + b) / 2; if (sat > 25 || r + g + b < 200) { const k = 0.42; data[o] = r * k * 0.9; data[o + 1] = g * k * 0.85; data[o + 2] = b * k * 0.8; } }
  comp.push({ input: await sharp(data, { raw: info }).png().toBuffer(), left: 0, top: 0 });
}
await cell(`${SYS}/eyebrows/eyebrow001/eyebrow001.png`, 1, 0); await cell(`${SYS}/eyebrows/eyebrow002/eyebrow002.png`, 2, 0); await cell(`${SYS}/eyebrows/eyebrow006/eyebrow006.png`, 3, 0); await cell(`${SYS}/eyebrows/eyebrow009/eyebrow009.png`, 2, 1);
await cell(`${SYS}/eyelashes/eyelashes01/eyelashes01.png`, 0, 1); await cell(`${SYS}/eyelashes/eyelashes02/eyelashes02.png`, 1, 1);
await sharp({ create: { width: 1024, height: 512, channels: 4, background: { r: 40, g: 30, b: 25, alpha: 0 } } }).composite(comp).png({ compressionLevel: 9 }).toFile(`${OUT}/parts.png`);
console.log('parts', fs.statSync(`${OUT}/parts.png`).size);
// fabric detail (Poly Haven CC0): grey albedo detail + normal, 512px tiles
for (const [id, name] of [['rough_linen', 'linen'], ['hessian_230', 'hemp'], ['crepe_satin', 'silk']]) {
  await sharp(`${ROOT}/raw/ph/${id}_Diffuse.jpg`).resize(512, 512).greyscale().normalise().jpeg({ quality: 82, mozjpeg: true }).toFile(`${OUT}/fab_${name}_d.jpg`);
  await sharp(`${ROOT}/raw/ph/${id}_nor_gl.jpg`).resize(512, 512).jpeg({ quality: 88, mozjpeg: true }).toFile(`${OUT}/fab_${name}_n.jpg`);
  console.log('fabric', name, fs.statSync(`${OUT}/fab_${name}_d.jpg`).size + fs.statSync(`${OUT}/fab_${name}_n.jpg`).size);
}
