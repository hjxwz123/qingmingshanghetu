// node tools/interacttest.mjs out.png  — teleports next to a stall vendor, presses E, prints the dialogue
import puppeteer from '/home/ubuntu/sea/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
const [,, out = 'it.png', time = '10'] = process.argv;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--window-size=1000,620'], protocolTimeout: 900000 });
const page = await browser.newPage(); await page.setViewport({ width: 1000, height: 620 });
const logs = []; page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`)); page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://127.0.0.1:8091/?at=0.105,0.6&instant&time=${time}&tspeed=0&view=tp`, { waitUntil: 'load', timeout: 300000 });
await page.waitForFunction('(window.__frames||0) >= 2', { timeout: 600000, polling: 1000 });
const r = await page.evaluate(() => {
  const W = window.__qm.world; const P = W.player; const I = W.interact;
  // nearest talkable person
  let best = null, bd = 1e9; for (const a of W.crowd.agents) { if (a.on === false || a.x == null || !a.tpl || a.mode !== 'static') continue; const d = Math.hypot(a.x - P.pos.x, a.z - P.pos.z); if (d < bd) { bd = d; best = a; } }
  P.teleport(best.x + 1.4, best.z + 0.0); P.yaw = Math.atan2(1, 0) ; // face -x
  return { tpl: best.tpl, kind: best.kind, d: bd.toFixed(1), active: W.crowd.agents.filter((a) => a.on !== false).length, total: W.crowd.agents.length };
});
await page.waitForFunction('window.__frames >= 4', { timeout: 600000, polling: 500 });
await page.evaluate(() => { window.__qm.world.interact.t = 0; window.__qm.world.interact.update(0.2); });
const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
await page.keyboard.press('KeyE');
await new Promise((res) => setTimeout(res, 500));
const dlg = await page.evaluate(() => ({ who: document.querySelector('#talk .who').textContent, say: document.querySelector('#talk .say').textContent, opts: [...document.querySelectorAll('#talk .opts button')].map((b) => b.textContent) }));
await page.keyboard.press('Digit2'); await new Promise((res) => setTimeout(res, 300));
const dlg2 = await page.evaluate(() => ({ who: document.querySelector('#talk .who').textContent, say: document.querySelector('#talk .say').textContent, opts: [...document.querySelectorAll('#talk .opts button')].map((b) => b.textContent) }));
await page.evaluate(() => { window.__f0 = window.__frames; }); await page.waitForFunction('window.__frames >= window.__f0 + 2', { timeout: 600000, polling: 500 });
await page.screenshot({ path: out });
console.log(JSON.stringify({ r, prompt, dlg, dlg2 }, null, 1));
console.log([...new Set(logs)].filter((l) => !l.includes('AudioContext') && !l.includes('404')).slice(0, 20).join('\n'));
await browser.close();
