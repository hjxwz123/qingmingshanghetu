const sharp = require('/home/ubuntu/sea/node_modules/sharp');
sharp.cache(false); sharp.concurrency(1);
const src = process.argv[2], out = process.argv[3];
const L = 816, R = 37604, T = 26, B = 1766, W = R - L, H = B - T;
(async () => {
  const crop = () => sharp(src, { limitInputPixels: false }).extract({ left: L, top: T, width: W, height: H });
  await crop().resize({ height: 284 }).jpeg({ quality: 82, mozjpeg: true }).toFile(`${out}/scroll_lo.jpg`);
  const HH = 1200, n = 4;
  for (let i = 0; i < n; i++) {
    const l = Math.round(i * W / n), r = Math.round((i + 1) * W / n);
    await sharp(src, { limitInputPixels: false }).extract({ left: L + l, top: T, width: r - l, height: H })
      .resize({ height: HH }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/scroll_hi_${i}.jpg`);
  }
  console.log('W', W, 'H', H);
})();
