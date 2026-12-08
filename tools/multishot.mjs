// node tools/multishot.mjs views.json outdir [w h]
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import fs from 'node:fs';
const [,, vf, outDir, w = '960', h = '540'] = process.argv; const views = JSON.parse(fs.readFileSync(vf, 'utf8'));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', `--window-size=${w},${h}`], protocolTimeout: 900000 });
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
const logs = []; page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`)); page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
const v0 = views[0];
await page.goto(`http://127.0.0.1:8091/?at=${v0.s},${v0.v}&instant${v0.q ? '&q=' + v0.q : ''}`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('(window.__frames||0) >= 2', { timeout: 600000, polling: 1000 });
for (const v of views) {
  const t0 = Date.now();
  await page.evaluate((v) => {
    const W = window.__qm.world; const P = W.player;
    if (v.x != null) P.teleport(v.x, v.z, (v.yaw || 0) * Math.PI / 180, !!v.high);
    else { window.__qm.state.mode = 'world'; window.__qm.arrive(v.s, v.v, { instant: true, yaw: (v.yaw || 0) * Math.PI / 180 }); }
    P.pitch = (v.pitch || 0) * Math.PI / 180; if ((v.view || 'fp') !== P.mode) P.toggleView(); if (v.dist) P.tpDist = v.dist;
    if (v.cam) { P.enabled = false; W.camOverride = v.cam; W.crowd.radius = 1e5; } else { W.camOverride = null; W.crowd.radius = 200; }
    for (const sel of ['#place', '.btns', '#mini']) document.querySelector(sel).style.display = v.hud === false ? 'none' : '';
    window.__f0 = window.__frames;
  }, v);
  await page.waitForFunction('window.__frames >= window.__f0 + 3', { timeout: 600000, polling: 500 });
  await page.screenshot({ path: `${outDir}/${v.name}.png` });
  console.log(v.name, ((Date.now() - t0) / 1000).toFixed(1) + 's', await page.evaluate(() => { const p = window.__qm.world.player.pos; return `pos ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`; }));
}
console.log([...new Set(logs)].filter((l) => !l.includes('AudioContext') && !l.includes('404')).slice(0, 30).join('\n'));
await browser.close();
