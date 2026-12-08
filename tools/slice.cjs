const sharp = require('/home/ubuntu/sea/node_modules/sharp');
sharp.cache(false); sharp.concurrency(1);
const [,, src, outDir, nStr, wStr] = process.argv;
(async () => {
  const meta = await sharp(src, { limitInputPixels: false }).metadata();
  console.log(meta.width, meta.height);
  const n = +nStr, W = meta.width, H = meta.height;
  for (let i = 0; i < n; i++) {
    const left = Math.round(i * W / n), w = Math.round((i + 1) * W / n) - left;
    await sharp(src, { limitInputPixels: false }).extract({ left, top: 0, width: w, height: H })
      .resize({ width: +wStr }).jpeg({ quality: 80 }).toFile(`${outDir}/seg_${String(i).padStart(2, '0')}.jpg`);
  }
})();
