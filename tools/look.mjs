// Keeps one built world open and draws pictures on request, so a look can be checked in seconds.
//   node tools/look.mjs [port] [w] [h]        PARAMS="&slice=…" adds to the page address
//   curl -s localhost:8092 -d '{"out":"/tmp/a.png","x":-300,"z":4,"yaw":0,"time":9}'
//   PAGE='/test/trees.html?types=bloom' shows a look-dev page instead of the world
//   curl -s localhost:8092 -d '{"js":"window.__qm.world.sun.intensity"}'
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import http from 'node:http'; import fs from 'node:fs'; import { execSync } from 'node:child_process';
const [,, port = '8092', w = '960', h = '540'] = process.argv, FLOOR = +(process.env.FLOOR || 110);
const free = () => +execSync("free -m | awk 'NR==2{print $7}'").toString();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', handleSIGTERM: false, handleSIGINT: false, protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--js-flags=--expose-gc', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--renderer-process-limit=1', `--window-size=${w},${h}`] });
setInterval(() => { const m = free(); if (m < FLOOR) { console.log(`only ${m} MB left, closing`); browser.process().kill('SIGKILL'); process.exit(5); } }, 1000);
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
let logs = []; page.on('console', (m) => { const t = m.text(); if (!/AudioContext|404|GL Driver Message|GPU stall/.test(t)) logs.push(`[${m.type()}] ${t.slice(0, 1500)}`); }); let built = false; page.on('pageerror', (e) => { const m = `[pageerror] ${e.message}\n${String(e.stack).slice(0, 900)}`; if (built) logs.push(m); else { console.log('Error', m, '\n', [...new Set(logs)].join('\n')); browser.process().kill('SIGKILL'); process.exit(6); } });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { browser.process().kill('SIGKILL'); process.exit(0); });
page.on('response', (r) => { if (r.status() >= 400 && /\.js$/.test(r.url())) { console.log('Error', r.status(), r.url()); browser.process().kill('SIGKILL'); process.exit(7); } });
const T0 = Date.now(), sec = () => ((Date.now() - T0) / 1000).toFixed(0) + 's';
await page.goto(`http://127.0.0.1:8091${process.env.PAGE || '/?at=0.115,0.6&instant&paused'}${process.env.PARAMS || ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction('(window.__frames||0) >= 1', { timeout: 600000, polling: 1000 }); await page.evaluate(() => window.gc?.());
built = true; console.log('built', sec(), free(), 'MB free', [...new Set(logs)].join('\n')); logs = [];
const place = (v) => {
  if (window.__place) return window.__place(v);
  const Q = window.__qm, W = Q.world, P = W.player; Q.state.mode = 'world';
  if (v.time != null && window.__dn) { window.__dn.hours = v.time; window.__dn.speed = 0; }
  if (v.x != null) P.teleport(v.x, v.z, (v.yaw || 0) * Math.PI / 180, !!v.high); else if (v.s != null) Q.arrive(v.s, v.v, { instant: true, yaw: (v.yaw || 0) * Math.PI / 180 });
  P.pitch = (v.pitch || 0) * Math.PI / 180; if ((v.view || 'fp') !== P.mode) P.toggleView(); if (v.dist) P.tpDist = v.dist;
  if (v.cam) { P.enabled = false; W.camOverride = v.cam; } else W.camOverride = null;
  for (const sel of ['#place', '.btns', '#mini']) document.querySelector(sel).style.display = 'none';
};
http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', async () => {
  const t0 = Date.now(); let out;
  try {
    const v = JSON.parse(b); if (v.js) out = await page.evaluate((s) => { const r = (0, eval)(s); return typeof r === 'object' ? JSON.stringify(r) : String(r); }, v.js);
    if (v.out) { await page.evaluate(place, v); const r = await page.evaluate((n) => window.__qm.shot(n), v.frames || 1); fs.writeFileSync(v.out, Buffer.from(r.url.split(',')[1], 'base64')); out = `${v.out} ${r.ms} ms`; }
  } catch (e) { out = 'ERROR ' + String(e.message).slice(0, 1500); }
  const extra = [...new Set(logs)].slice(0, 12).join('\n'); logs = []; res.end(`${out}  (${((Date.now() - t0) / 1000).toFixed(1)}s, ${free()} MB free)\n${extra ? extra + '\n' : ''}`);
}); }).listen(+port, '127.0.0.1', () => console.log('ready', sec()));
