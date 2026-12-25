// node tools/multishot.mjs views.json outdir [w h]
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import fs from 'node:fs';
const [,, vf, outDir, w = '960', h = '540'] = process.argv; const views = JSON.parse(fs.readFileSync(vf, 'utf8'));
import { execSync } from 'node:child_process';
const mem = () => execSync("ps -eo rss,args | awk '/chrome/ && !/awk/ {s+=$1; if (/type=gpu/) g+=$1; if (/type=renderer/) r+=$1} END {printf \"chrome %d MB (gpu %d, page %d)\", s/1024, g/1024, r/1024}'; free -m | awk 'NR==2{printf \" free %d\", $7}'").toString();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--js-flags=--expose-gc', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--renderer-process-limit=1', `--window-size=${w},${h}`], protocolTimeout: 900000 });
browser.process().on('exit', (code, signal) => { if (!done) console.log('BROWSER EXIT code', code, 'signal', signal, mem()); });
let err = ''; browser.process().stderr?.on('data', (d) => { err = (err + d).slice(-3000); });
let done = false; process.on('uncaughtException', (e) => { console.log(String(e.message).slice(0, 200)); console.log(err.split('\n').filter((l) => /ERROR|FATAL|WARN|crash|signal/i.test(l)).slice(-12).join('\n').slice(0, 2400)); process.exit(4); });
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
const logs = []; page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`)); page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
page.on('error', (e) => { console.log('PAGE CRASH', e.message); process.exit(3); });
const v0 = views[0], T0 = Date.now();
await page.goto(`http://127.0.0.1:8091/?at=${v0.s},${v0.v}&instant&paused${v0.q ? '&q=' + v0.q : ''}${process.env.PARAMS || ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
{ let last = ''; const t = setInterval(async () => { try { const p = await page.evaluate(() => (document.querySelector('#load span') || {}).textContent); if (p !== last) { last = p; console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', p, mem()); } } catch (e) {} }, 2000);
  await page.waitForFunction('(window.__frames||0) >= 1', { timeout: 600000, polling: 1000 }); clearInterval(t); }
console.log('ready', ((Date.now() - T0) / 1000).toFixed(1) + 's');
await page.evaluate(() => { window.gc?.(); }); console.log('after gc', mem());
for (const v of views) {
  const t0 = Date.now();
  await page.evaluate((v) => {
    const W = window.__qm.world; const P = W.player;
    if (v.time != null && window.__dn) { window.__dn.hours = v.time; window.__dn.speed = 0; }
    if (v.x != null) P.teleport(v.x, v.z, (v.yaw || 0) * Math.PI / 180, !!v.high);
    else { window.__qm.state.mode = 'world'; window.__qm.arrive(v.s, v.v, { instant: true, yaw: (v.yaw || 0) * Math.PI / 180 }); }
    P.pitch = (v.pitch || 0) * Math.PI / 180; if ((v.view || 'fp') !== P.mode) P.toggleView(); if (v.dist) P.tpDist = v.dist;
    if (v.cam) { P.enabled = false; W.camOverride = v.cam; W.crowd.radius = 1e5; } else { W.camOverride = null; W.crowd.radius = 200; }
    for (const sel of ['#place', '.btns', '#mini']) document.querySelector(sel).style.display = v.hud === false ? 'none' : '';
  }, v);
  const r = await page.evaluate((n) => window.__qm.shot(n), v.frames || 2);
  fs.writeFileSync(`${outDir}/${v.name}.png`, Buffer.from(r.url.split(',')[1], 'base64')); console.log(`  ${r.ms} ms, ${r.calls} calls in the last pass, ${mem()}`);
  console.log(v.name, ((Date.now() - t0) / 1000).toFixed(1) + 's', await page.evaluate(() => { const p = window.__qm.world.player.pos; return `pos ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`; }));
}
console.log([...new Set(logs)].filter((l) => !l.includes('AudioContext') && !l.includes('404')).slice(0, 30).join('\n'));
done = true; await browser.close();
