import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { canonicalTrailingSlashLocation, resolveClientDir } from './canonical-static';
import { createGracefulShutdown } from './graceful-shutdown';
import { tryServePrecompressedStatic } from './precompressed-static';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';

const { handler, options } = await import('@astrojs/node/server.js');

function hostOptions(host: string | boolean): string {
  if (typeof host === 'boolean') return host ? '0.0.0.0' : 'localhost';
  return host;
}

const clientDir = resolveClientDir(options, import.meta.url);
const port = process.env.PORT ? Number(process.env.PORT) : options.port ?? 8080;
const host = process.env.HOST ?? hostOptions(options.host);

const listener: http.RequestListener = (req, res) => {
  try {
    decodeURI(req.url ?? '');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request.');
    return;
  }

  const location = canonicalTrailingSlashLocation(req.url ?? '/', clientDir, req.method ?? 'GET');
  if (location) {
    res.statusCode = 301;
    res.setHeader('Location', location);
    res.end();
    return;
  }

  if (tryServePrecompressedStatic(req, res, { clientDir })) {
    return;
  }

  void handler(req, res);
};

const server = process.env.SERVER_CERT_PATH && process.env.SERVER_KEY_PATH
  ? https.createServer(
      {
        key: fs.readFileSync(process.env.SERVER_KEY_PATH),
        cert: fs.readFileSync(process.env.SERVER_CERT_PATH),
      },
      listener,
    )
  : http.createServer(listener);

server.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  const address = server.address();
  const shownPort = typeof address === 'object' && address ? address.port : port;
  console.log(`Server listening on ${process.env.SERVER_CERT_PATH ? 'https' : 'http'}://${host}:${shownPort}`);
});

const shutdown = createGracefulShutdown(server);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
