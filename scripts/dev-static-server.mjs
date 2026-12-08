// Локальный статик-сервер для Lighthouse-замеров: brotli/gzip + cache headers,
// приближённо как nginx на проде (HTML — no-cache, /_astro и медиа — immutable).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.argv[2] || 'dist/client');
const PORT = Number(process.argv[3] || 4810);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8',
};

const COMPRESSIBLE = /text|javascript|json|xml|svg|manifest|font\/ttf/;

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  let file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  else if (!fs.existsSync(file)) {
    // try_files $uri $uri/ $uri/index.html
    if (fs.existsSync(file + '.html')) file = file + '.html';
    else if (fs.existsSync(path.join(file, 'index.html'))) file = path.join(file, 'index.html');
    else return null;
  }
  return fs.existsSync(file) ? file : null;
}

// Кэш сжатых буферов — brotli на 440KB синхронно жрёт ~800мс CPU и искажает TTFB.
const cache = new Map(); // file -> { buf, br, gz, mtimeMs }

http.createServer((req, res) => {
  const file = resolveFile(req.url || '/');
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('404');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';
  const headers = { 'content-type': type, 'x-content-type-options': 'nosniff' };
  if (isHtml) headers['cache-control'] = 'public, max-age=0, must-revalidate';
  else headers['cache-control'] = 'public, max-age=31536000, immutable';

  const st = fs.statSync(file);
  let entry = cache.get(file);
  if (!entry || entry.mtimeMs !== st.mtimeMs) {
    const buf = fs.readFileSync(file);
    entry = { buf, mtimeMs: st.mtimeMs, br: null, gz: null };
    cache.set(file, entry);
    if (cache.size > 500) cache.clear();
  }
  const accept = String(req.headers['accept-encoding'] || '');
  if (COMPRESSIBLE.test(type) && entry.buf.length > 860) {
    if (/\bbr\b/.test(accept)) {
      entry.br ??= zlib.brotliCompressSync(entry.buf);
      headers['content-encoding'] = 'br';
      res.writeHead(200, headers);
      res.end(entry.br);
      return;
    }
    if (/gzip/.test(accept)) {
      entry.gz ??= zlib.gzipSync(entry.buf, { level: 6 });
      headers['content-encoding'] = 'gzip';
      res.writeHead(200, headers);
      res.end(entry.gz);
      return;
    }
  }
  headers['content-length'] = entry.buf.length;
  res.writeHead(200, headers);
  res.end(entry.buf);
}).listen(PORT, () => console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}`));
