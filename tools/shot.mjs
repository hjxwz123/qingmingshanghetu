// node tools/shot.mjs "<query>" out.png [w h waitSec]
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
const [,, q = '', out = 'shot.png', w = '960', h = '540', wait = '240'] = process.argv;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', `--window-size=${w},${h}`],
  protocolTimeout: (+wait + 120) * 1000 });
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
const logs = []; page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`)); page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
const t0 = Date.now();
await page.goto(q.startsWith('http') ? q : `http://127.0.0.1:8091/${q}`, { waitUntil: 'load', timeout: 120000 });
const needWorld = q.includes('at=') || q.includes('chars') || q.includes('mh.html') || q.includes('walk.html');
try {
  if (needWorld) await page.waitForFunction('(window.__frames||0) >= 3', { timeout: +wait * 1000, polling: 1000 });
  else await new Promise((r) => setTimeout(r, 4000));
} catch (e) { logs.push('[timeout] ' + e.message); }
if (process.env.EXTRA) { await page.evaluate(process.env.EXTRA); await page.waitForFunction(`(window.__frames||0) >= ${+(process.env.FR || 6)}`, { timeout: +wait * 1000, polling: 1000 }).catch(() => {}); }
await page.screenshot({ path: out });
console.log('stats', await page.evaluate(() => JSON.stringify(window.__stats || null)), 'frames', await page.evaluate(() => window.__frames || 0));
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log([...new Set(logs)].slice(0, 40).join('\n').slice(0, process.env.LOGMAX ? +process.env.LOGMAX : 8000));
await browser.close();
