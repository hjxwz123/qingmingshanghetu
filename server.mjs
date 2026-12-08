// Self-hosted server for 步入清明上河图. Usage: node server.mjs [port] [secretPath]
// Serves only under /<secretPath>/ so the page is reachable just by whoever has the full link.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const port = +(process.argv[2] || 8888); const secret = (process.argv[3] || '').replace(/[^A-Za-z0-9_-]/g, '');
const allow = /^\/(index\.html|js\/[a-z]+\.js|lib\/[a-zA-Z]+(\.module)?\.js|lib\/postprocessing\/[A-Za-z]+\.js|assets\/scroll_(lo|hi_[0-3])\.jpg|assets\/tex\/[a-z0-9_]+\.jpg|assets\/people\/(people\.(json|bin)|mocap\.json|skin_[a-z_]+\.jpg|fab_[a-z]+_[dn]\.jpg|parts\.png|rb_[a-z0-9_]+_(skin|skinN)\.jpg|rb_[a-z0-9_]+_parts\.png)|assets\/animals\/(animals\.(json|bin)|[a-z]+_[dn]\.jpg)|fonts\/[a-z-]+\.(css|woff2))$/;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.bin': 'application/octet-stream' };
const cache = new Map();
http.createServer((req, res) => {
  let u; try { u = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const pre = secret ? `/${secret}` : '';
  if (secret && u === pre) { res.writeHead(301, { location: pre + '/' }); return res.end(); }
  if (!u.startsWith(pre + '/')) { res.writeHead(404); return res.end('not found'); }
  u = u.slice(pre.length); if (u === '/') u = '/index.html';
  if (!allow.test(u)) { res.writeHead(404); return res.end('not found'); }
  const f = path.join(root, u); const ext = path.extname(f);
  fs.stat(f, (err, st) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const key = f + st.mtimeMs; let ent = cache.get(key);
    if (!ent) {
      let body = fs.readFileSync(f);
      if (u === '/index.html' && !/^<!doctype/i.test(body)) body = Buffer.from(`<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>${body}</body></html>`);
      const text = /\.(html|js|css|json|bin)$/.test(ext);
      ent = { body, gz: text ? zlib.gzipSync(body, { level: 9 }) : null, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"` };
      cache.set(key, ent);
    }
    if (req.headers['if-none-match'] === ent.etag) { res.writeHead(304); return res.end(); }
    const h = { 'content-type': types[ext] || 'application/octet-stream', etag: ent.etag, 'cache-control': ext === '.html' ? 'no-cache' : ext === '.jpg' || ext === '.woff2' ? 'public, max-age=604800' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    const useGz = ent.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (useGz) h['content-encoding'] = 'gzip';
    res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : useGz ? ent.gz : ent.body);
  });
}).listen(port, '0.0.0.0', () => console.log(`serving on http://0.0.0.0:${port}/${secret}${secret ? '/' : ''}`));
