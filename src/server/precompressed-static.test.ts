import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { selectAcceptedEncodings, tryServePrecompressedStatic } from './precompressed-static';

describe('selectAcceptedEncodings', () => {
  it('enforces RFC 9110 qvalues and sticky q=0', () => {
    expect(selectAcceptedEncodings('gzip, deflate, br')).toEqual(['br', 'gzip']);
    expect(selectAcceptedEncodings('gzip;q=1.0, br;q=0.5')).toEqual(['gzip', 'br']);
    expect(selectAcceptedEncodings('br;q=0, gzip')).toEqual(['gzip']);
    expect(selectAcceptedEncodings('br;q=0, br;q=1')).toEqual([]);
    expect(selectAcceptedEncodings('br;q=bogus, gzip')).toEqual(['gzip']);
    expect(selectAcceptedEncodings('br;q=0.5;q=0.8, gzip')).toEqual(['gzip']);
    expect(selectAcceptedEncodings('*')).toEqual(['br', 'gzip']);
    expect(selectAcceptedEncodings('identity')).toEqual([]);
  });
});

describe('tryServePrecompressedStatic', () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidacamp-precomp-'));
    fs.mkdirSync(path.join(tmpDir, '_astro'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'portal', 'login'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.secret'), { recursive: true });

    const html = Buffer.from('<!doctype html><html><body>' + 'AidaCamp '.repeat(50) + '</body></html>');
    const js = Buffer.from('export const x = "' + 'abc'.repeat(100) + '";');
    fs.writeFileSync(path.join(tmpDir, 'index.html'), html);
    fs.writeFileSync(path.join(tmpDir, 'index.html.br'), zlib.brotliCompressSync(html));
    fs.writeFileSync(path.join(tmpDir, 'index.html.gz'), zlib.gzipSync(html));

    fs.writeFileSync(path.join(tmpDir, '_astro', 'icons-sprite.12345678.svg'), '<svg/>');
    fs.writeFileSync(path.join(tmpDir, '_astro', 'icons-sprite.12345678.svg.br'), zlib.brotliCompressSync(Buffer.from('<svg/>')));
    fs.writeFileSync(path.join(tmpDir, '_astro', 'app.js'), js);
    fs.writeFileSync(path.join(tmpDir, '_astro', 'app.js.br'), zlib.brotliCompressSync(js));

    fs.writeFileSync(path.join(tmpDir, 'portal', 'login', 'index.html.br'), zlib.brotliCompressSync(html));
    fs.writeFileSync(path.join(tmpDir, '.secret', 'leak.html.br'), zlib.brotliCompressSync(html));

    server = http.createServer((req, res) => {
      if (tryServePrecompressedStatic(req, res, { clientDir: tmpDir })) return;
      res.statusCode = 200;
      res.end('FALLBACK');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function rawReq(urlPath: string, headers: Record<string, string> = {}, method = 'GET') {
    return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      const req = http.request(`${baseUrl}${urlPath}`, { method, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  it('serves br, gz, 304, HEAD, immutable _astro assets, bypasses Range/SSR/dotfiles', async () => {
    const rBr = await rawReq('/', { 'Accept-Encoding': 'gzip, br' });
    expect(rBr.status).toBe(200);
    expect(rBr.headers['content-encoding']).toBe('br');
    expect(rBr.headers.vary).toBe('Accept-Encoding');
    expect(rBr.headers['cache-control']).toBe('no-cache');
    expect(zlib.brotliDecompressSync(rBr.body).toString()).toContain('AidaCamp');

    const r304 = await rawReq('/', { 'Accept-Encoding': 'br', 'If-None-Match': String(rBr.headers.etag) });
    expect(r304.status).toBe(304);
    expect(r304.body.length).toBe(0);

    const rHead = await rawReq('/', { 'Accept-Encoding': 'br' }, 'HEAD');
    expect(rHead.status).toBe(200);
    expect(rHead.headers['content-encoding']).toBe('br');
    expect(rHead.body.length).toBe(0);

    const rGz = await rawReq('/', { 'Accept-Encoding': 'gzip' });
    expect(rGz.headers['content-encoding']).toBe('gzip');

    const rRange = await rawReq('/', { 'Accept-Encoding': 'br', Range: 'bytes=0-10' });
    expect(rRange.body.toString()).toBe('FALLBACK');
    expect(rRange.headers.vary).toBe('Accept-Encoding');

    const rAsset = await rawReq('/_astro/app.js', { 'Accept-Encoding': 'br' });
    expect(rAsset.status).toBe(200);
    expect(rAsset.headers['content-encoding']).toBe('br');
    expect(rAsset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const r406 = await rawReq('/', { 'Accept-Encoding': 'identity;q=0, br;q=0, gzip;q=0' });
    expect(r406.status).toBe(406);
    expect(r406.headers.vary).toBe('Accept-Encoding');

    const rRange406 = await rawReq('/', { 'Accept-Encoding': 'identity;q=0, br;q=0, gzip;q=0', Range: 'bytes=0-10' });
    expect(rRange406.status).toBe(406);
    expect(rRange406.headers.vary).toBe('Accept-Encoding');

    // SSR routes & dotfiles always bypass precompressed static serving
    const rPortal = await rawReq('/portal/login', { 'Accept-Encoding': 'br' });
    expect(rPortal.body.toString()).toBe('FALLBACK');

    const rDot = await rawReq('/.secret/leak.html', { 'Accept-Encoding': 'br' });
    expect(rDot.body.toString()).toBe('FALLBACK');
  });
});
