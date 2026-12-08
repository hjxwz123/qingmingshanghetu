// verifies double-tap Space flight through the public URL
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
const url = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=640,360'], protocolTimeout: 900000 });
const page = await browser.newPage(); await page.setViewport({ width: 640, height: 360 });
const logs = []; page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
await page.goto(url + '?at=0.45,0.6&instant', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('(window.__frames||0) >= 2', { timeout: 600000, polling: 1000 });
const st = () => page.evaluate(() => { const P = window.__qm.world.player; return { fly: !!P.fly, y: +P.pos.y.toFixed(2), photo: !!window.__qm.world.terrain.material }; });
console.log('before', JSON.stringify(await st()));
await page.keyboard.down('Space'); await page.keyboard.up('Space'); await new Promise((r) => setTimeout(r, 120)); await page.keyboard.down('Space'); await page.keyboard.up('Space');
await page.evaluate(() => { window.__f0 = window.__frames; });
await page.keyboard.down('Space'); await page.waitForFunction('window.__frames >= window.__f0 + 4', { timeout: 600000, polling: 500 }); await page.keyboard.up('Space');
console.log('after double-tap + hold Space', JSON.stringify(await st()));
console.log(logs.filter((l) => !l.includes('AudioContext')).slice(0, 10).join('\n'));
await browser.close();
